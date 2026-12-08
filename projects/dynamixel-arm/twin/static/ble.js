// Bluetooth teleoperation: drive the real arm from the GUI over Web Bluetooth.
//
//   GUI (phone/laptop browser) --BLE--> XIAO ESP32-S3 "DXL-Arm" --UART--> OpenRB-150 --> servos
//
// The page keeps running the in-browser twin (sim.js SimSocket): it turns every GUI command
// (sliders, gizmo drags, jogs, IK targets) into a speed-limited joint trajectory, exactly as
// server.py does. This module streams that trajectory to the arm as `Q` commands and reads the
// measured joint angles back (`R`), so the GUI's solid arm shows the real robot and the ghost
// shows the target - the same picture as with the USB server.
//
// Text protocol: see firmware/openrb_ble_bridge (angles in degrees, 0 = arm pointing straight up).
// Web Bluetooth needs a secure page (https:// or http://localhost) and a supporting browser:
// Chrome/Edge on Android, Windows, macOS, ChromeOS, Linux (with a flag); on iPhone use "Bluefy".

const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';      // Nordic UART Service
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';   // we write commands here
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';   // replies arrive here as notifications
const D = Math.PI / 180;
const STREAM_MS = 66;     // send the trajectory ~15 times per second
const READ_MS = 200;      // read measured positions ~5 times per second
import { RToRpy } from './sim.js';

const enc = new TextEncoder(), dec = new TextDecoder();

export const supported = () => !!navigator.bluetooth && window.isSecureContext;

// ------------------------------------------------------------------ the raw BLE serial link
class BleLink {
  constructor() {
    this.buf = '';            // partial reply line
    this.waiters = [];        // pending ask() calls, answered in order
    this.queue = Promise.resolve();   // writes are chained: the browser allows one at a time
    this.pending = 0;                 // writes queued or in progress
    this.connected = false;
    this.ondisconnect = null;
    this.onerror = null;      // asynchronous errors ("ERR Q ...")
  }

  async connect() {
    // shows the browser's device picker; only devices named DXL-Arm are listed
    this.dev = await navigator.bluetooth.requestDevice({ filters: [{ name: 'DXL-Arm' }], optionalServices: [NUS] });
    this.dev.addEventListener('gattserverdisconnected', () => {
      this.connected = false;
      this.waiters.splice(0).forEach(w => w.reject(new Error('Bluetooth disconnected')));
      this.ondisconnect?.();
    });
    const service = await (await this.dev.gatt.connect()).getPrimaryService(NUS);
    this.rx = await service.getCharacteristic(NUS_RX);
    const tx = await service.getCharacteristic(NUS_TX);
    tx.addEventListener('characteristicvaluechanged', e => this._data(e.target.value));
    await tx.startNotifications();
    this.connected = true;
  }

  disconnect() { this.dev?.gatt.disconnect(); }

  // Bytes arrive in small notification packets: rebuild whole lines
  _data(dv) {
    this.buf += dec.decode(dv);
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (line) this._line(line);
    }
  }

  _line(line) {
    // the UART can deliver a junk byte when the link comes up: drop anything before the reply word
    line = line.replace(/^[^A-Z]+/, '');
    if (!line) return;
    // "ERR Q ..." belongs to a streamed Q (which has no reply on success), not to ask()
    if (line.startsWith('ERR Q')) { this.onerror?.(line.slice(6)); return; }
    const w = this.waiters.shift();
    if (w) { clearTimeout(w.timer); w.resolve(line); }
  }

  get busy() { return this.pending > 0; }

  // Queue one command line. BLE packets are 20 bytes by default, so long lines are split;
  // the chain keeps a line's packets together and never overlaps two writes.
  send(line) {
    const bytes = enc.encode(line + '\n');
    this.pending++;
    const job = this.queue.then(async () => {
      for (let i = 0; i < bytes.length; i += 20)
        await this.rx.writeValueWithoutResponse(bytes.slice(i, i + 20));
    }).finally(() => this.pending--);
    this.queue = job.catch(() => {});   // one failed write must not block the ones after it
    return job;
  }

  // Send a command and wait for its one-line reply (OK / ERR ... / POS ... / PONG)
  async ask(line, timeoutMs = 1500) {
    const reply = new Promise((resolve, reject) => {
      const w = { resolve, reject };
      w.timer = setTimeout(() => {
        this.waiters = this.waiters.filter(x => x !== w);
        reject(new Error(`no reply to "${line}"`));
      }, timeoutMs);
      this.waiters.push(w);
    });
    await this.send(line);
    return reply;
  }
}

// ------------------------------------------------------------------ hook the link into the twin
// sock: the page's SimSocket. Resolves once connected and synced to the real arm.
// onChange() is called when the connection state changes so the page can update its buttons.
export async function attach(sock, onChange = () => {}) {
  const link = new BleLink();
  await link.connect();

  // The bridge starts every connection locked (firmware/esp32_ble_bridge): unlock it with the
  // PIN. It is remembered for this browser tab only, so a refresh doesn't ask again.
  const KEY = 'dxl-ble-pin';
  const pin = (sessionStorage.getItem(KEY) || prompt('Bluetooth PIN for the arm:') || '').trim();
  if (!pin) { link.disconnect(); throw new Error('no PIN entered'); }
  const answer = await link.ask('PIN ' + pin);
  if (answer !== 'OK') {
    sessionStorage.removeItem(KEY);
    link.disconnect();
    throw new Error(`Bluetooth PIN refused (${answer})`);
  }
  sessionStorage.setItem(KEY, pin);

  let torque = false;        // servo torque as last commanded over Bluetooth
  let qMeas = null;          // measured angles (radians), from the latest R reply
  let error = '';            // shown in the GUI's status pill (refreshed by every position read)
  let torqueMsg = '';        // why torque was refused; stays until the next torque attempt
  let lastSent = '';         // last Q line, to skip re-sending an unchanged pose
  let reading = false;

  // R -> "POS d1 ... d6" (a "?" marks a servo that didn't answer)
  async function readPositions() {
    const r = await link.ask('R');
    if (!r.startsWith('POS')) throw new Error(r);
    const v = r.split(/\s+/).slice(1);
    if (v.length !== sock.target.length) throw new Error(`bad reply: ${r}`);
    const missing = v.map((x, i) => x === '?' ? sock.cfg.joints[i].name : null).filter(Boolean);
    error = missing.length ? `no answer from: ${missing.join(', ')}` : '';
    return v.map((x, i) => x === '?' ? (qMeas?.[i] ?? 0) : +x * D);
  }

  // Make the twin start exactly where the real arm is, so enabling torque or the first
  // streamed pose never makes the arm jump.
  async function syncTwin() {
    const q = sock.clipAll(await readPositions());
    qMeas = q;
    sock.q = [...q];
    sock.target = [...q];
    sock.v = q.map(() => 0);          // start the smoothed trajectory at rest
    lastSent = '';
  }
  await syncTwin();

  // Commands that switch the hardware go over Bluetooth; everything else (motion) stays
  // in the twin, whose trajectory is streamed below.
  const twinHandle = sock.handle.bind(sock);
  sock.handle = msg => {
    if (msg.cmd === 'torque') {
      (async () => {
        try {
          torqueMsg = '';
          if (msg.on) {
            // Safety: a joint reading outside its limits would be dragged back into range at
            // full stream speed the moment torque comes on. Refuse instead (usually this means
            // zero_tick isn't calibrated yet in robot_config.py / the OpenRB firmware).
            const q = await readPositions();
            const bad = q.map((x, i) => {
              const [lo, hi] = sock.cfg.joints[i].limits, j = sock.cfg.joints[i];
              return x < lo - 2 * D || x > hi + 2 * D ? `${j.name} at ${(x / D).toFixed(0)}° (limits ${(lo / D).toFixed(0)}…${(hi / D).toFixed(0)})` : null;
            }).filter(Boolean);
            if (bad.length) { torqueMsg = 'torque refused, outside limits: ' + bad.join('; '); return; }
            await syncTwin();
            const r = await link.ask('T 1'); torque = r === 'OK'; if (!torque) error = r;
          }
          else { await link.ask('T 0'); torque = false; }
        } catch (e) { error = e.message; }
      })();
      return;
    }
    if (msg.cmd === 'estop') {
      // torque off immediately (the arm goes limp) and forget any motion in progress
      torque = false;
      sock.target = [...sock.q];
      sock.v = sock.q.map(() => 0);
      link.send('T 0').catch(e => error = e.message);
      return;
    }
    if (!torque && ['joints', 'home', 'gripper', 'teleop', 'pose', 'jog'].includes(msg.cmd)) return;
    return twinHandle(msg);
  };

  // State sent to the GUI: the solid arm is the MEASURED robot, the ghost is the target
  const twinSnapshot = sock.snapshot.bind(sock);
  sock.snapshot = () => {
    const s = twinSnapshot();
    if (qMeas) {
      s.q = [...qMeas];
      s.frames = sock.arm.fkAll(qMeas.slice(0, sock.n));
      const T = s.frames.at(-1);
      s.tcp = { xyz: [T[0][3], T[1][3], T[2][3]], rpy: RToRpy(T.slice(0, 3).map(r => r.slice(0, 3))) };
    }
    return Object.assign(s, { torque, demo: false, sim: false, ble: link.connected ? 'connected' : 'lost', error: error || torqueMsg });
  };

  // Stream loop: send the twin's current trajectory point while torque is on
  const streamTimer = setInterval(() => {
    if (!link.connected || !torque || link.busy) return;
    // 0.01 deg: coarser rounding makes slow steps uneven, which shakes the arm at starts/stops
    const line = 'Q ' + sock.q.map(x => (x / D).toFixed(2)).join(' ');
    if (line === lastSent) return;
    lastSent = line;
    link.send(line).catch(e => error = e.message);
  }, STREAM_MS);

  // Feedback loop: read the measured angles (also while torque is off, so moving the arm by
  // hand shows up live - handy for calibration). With torque off the twin follows the arm.
  const readTimer = setInterval(async () => {
    if (!link.connected || reading) return;
    reading = true;
    try {
      qMeas = await readPositions();
      if (!torque) { sock.q = sock.clipAll(qMeas); sock.target = [...sock.q]; sock.v = sock.q.map(() => 0); }
    } catch (e) { error = e.message; }
    finally { reading = false; }
  }, READ_MS);

  link.onerror = e => { error = e; if (/busy/.test(e)) torque = false; };
  link.ondisconnect = () => {
    // The servos keep their last state (still holding position if torque was on)
    torque = false;
    error = 'Bluetooth disconnected - the arm holds its last pose';
    clearInterval(streamTimer); clearInterval(readTimer);
    onChange(false);
  };
  onChange(true);
  return link;
}
