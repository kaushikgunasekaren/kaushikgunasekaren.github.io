// In-browser digital twin: a JavaScript port of kinematics.py and the server's
// control loop, exposed as a WebSocket look-alike so the GUI runs unchanged with
// no server and no robot (e.g. embedded on a static website).
// Keep in sync with kinematics.py / server.py. tests/test_sim_js.py checks it against Python.

// ---------------------------------------------------------------- small linear algebra
const I3 = () => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const I4 = () => [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const mm = (A, B) => A.map((r, i) => B[0].map((_, j) => r.reduce((s, _, k) => s + A[i][k] * B[k][j], 0)));
const T3 = A => A[0].map((_, j) => A.map(r => r[j]));
const mv = (A, v) => A.map(r => r.reduce((s, a, k) => s + a * v[k], 0));
const sub = (a, b) => a.map((x, i) => x - b[i]);
const norm = v => Math.hypot(...v);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const rotOf = T => T.slice(0, 3).map(r => r.slice(0, 3));
const posOf = T => [T[0][3], T[1][3], T[2][3]];

export function makeT(R = I3(), p = [0, 0, 0]) {
  return [[...R[0], p[0]], [...R[1], p[1]], [...R[2], p[2]], [0, 0, 0, 1]];
}

export function rpyToR(r, p, y) {
  const [cr, sr, cp, sp, cy, sy] = [Math.cos(r), Math.sin(r), Math.cos(p), Math.sin(p), Math.cos(y), Math.sin(y)];
  return [[cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr],
          [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr],
          [-sp, cp * sr, cp * cr]];
}

export function RToRpy(R) {
  const sp = -R[2][0];
  if (Math.abs(sp) < 1 - 1e-9)
    return [Math.atan2(R[2][1], R[2][2]), Math.asin(sp), Math.atan2(R[1][0], R[0][0])];
  return [0, Math.sign(sp) * Math.PI / 2, Math.atan2(-R[0][1], R[1][1])];
}

function axisAngleR(k, th) {
  const K = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]];
  const K2 = mm(K, K), s = Math.sin(th), c = 1 - Math.cos(th);
  return I3().map((r, i) => r.map((x, j) => x + s * K[i][j] + c * K2[i][j]));
}

export function rotError(Rc, Rg) {
  const E = mm(Rg, T3(Rc));
  const ang = Math.acos(clamp((E[0][0] + E[1][1] + E[2][2] - 1) / 2, -1, 1));
  const v = [E[2][1] - E[1][2], E[0][2] - E[2][0], E[1][0] - E[0][1]];
  if (ang < 1e-9) return v.map(x => 0.5 * x);
  if (Math.PI - ang < 1e-6) {
    const B = E.map((r, i) => r.map((x, j) => (x + (i === j)) / 2));
    const d = [B[0][0], B[1][1], B[2][2]], i = d.indexOf(Math.max(...d));
    const a = [B[0][i], B[1][i], B[2][i]], n = norm(a);
    return a.map(x => ang * x / n);
  }
  return v.map(x => ang / (2 * Math.sin(ang)) * x);
}

// Solve (A) x = b for a small dense symmetric positive-definite system
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

// Damped least-squares step: dq = J^T (J J^T + lam^2 I)^-1 e
function dlsStep(J, e, lam) {
  const JJt = J.map(a => J.map(b => a.reduce((s, x, k) => s + x * b[k], 0)));
  JJt.forEach((r, i) => r[i] += lam * lam);
  const y = solve(JJt, e);
  return J[0].map((_, j) => J.reduce((s, r, i) => s + r[j] * y[i], 0));
}

// Deterministic RNG so IK restarts behave the same on every load
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ----------------------------------------------------------------- arm model
export class Arm {
  constructor(joints, toolXyz = [0, 0, 0], toolRpy = [0, 0, 0]) {
    this.n = joints.length;
    this.names = joints.map(j => j.name);
    this.origins = joints.map(j => makeT(rpyToR(...j.origin_rpy), j.origin_xyz));
    this.axes = joints.map(j => { const n = norm(j.axis); return j.axis.map(x => x / n); });
    this.lo = joints.map(j => j.limits[0]);
    this.hi = joints.map(j => j.limits[1]);
    this.Ttool = makeT(rpyToR(...toolRpy), toolXyz);
  }
  clip(q) { return q.map((x, i) => clamp(x, this.lo[i], this.hi[i])); }

  fkAll(q) {
    let T = I4();
    const frames = [];
    for (let i = 0; i < this.n; i++) {
      T = mm(mm(T, this.origins[i]), makeT(axisAngleR(this.axes[i], q[i])));
      frames.push(T);
    }
    frames.push(mm(T, this.Ttool));
    return frames;
  }
  fk(q) { return this.fkAll(q).at(-1); }

  jacobian(q, frames = this.fkAll(q)) {   // 6 x n, rows [v; w]
    const pe = posOf(frames.at(-1));
    const J = Array.from({ length: 6 }, () => new Array(this.n).fill(0));
    for (let i = 0; i < this.n; i++) {
      const z = mv(rotOf(frames[i]), this.axes[i]);
      const v = cross(z, sub(pe, posOf(frames[i])));
      for (let k = 0; k < 3; k++) { J[k][i] = v[k]; J[3 + k][i] = z[k]; }
    }
    return J;
  }

  _err(Tg, T, orientation, w) {
    const ep = sub(posOf(Tg), posOf(T));
    return orientation ? [...ep, ...rotError(rotOf(T), rotOf(Tg)).map(x => w * x)] : ep;
  }

  ik(Tg, q0, { orientation = true, posTol = 1e-4, rotTol = 1e-3, maxIter = 200,
               restarts = 8, rotWeight = 0.2, seed = 1 } = {}) {
    const rand = rng(seed);
    let best = null, bestErr = Infinity;
    q0 = this.clip(q0);
    for (let a = 0; a <= restarts; a++) {
      let q = a === 0 ? [...q0] : this.lo.map((lo, i) => lo + rand() * (this.hi[i] - lo));
      let lam = 1e-2, e = null;
      for (let it = 0; it < maxIter; it++) {
        const frames = this.fkAll(q), T = frames.at(-1);
        const ep = sub(posOf(Tg), posOf(T)), er = rotError(rotOf(T), rotOf(Tg));
        if (norm(ep) < posTol && (!orientation || norm(er) < rotTol))
          return { q, ok: true, info: { pos_err: norm(ep), rot_err: norm(er), attempts: a + 1 } };
        e = this._err(Tg, T, orientation, rotWeight);
        let J = this.jacobian(q, frames);
        J = orientation ? [...J.slice(0, 3), ...J.slice(3).map(r => r.map(x => rotWeight * x))] : J.slice(0, 3);
        let dq = dlsStep(J, e, lam);
        const s = Math.max(...dq.map(Math.abs));
        if (s > 0.3) dq = dq.map(x => x * 0.3 / s);
        const qn = this.clip(q.map((x, i) => x + dq[i]));
        if (norm(this._err(Tg, this.fk(qn), orientation, rotWeight)) < norm(e)) { q = qn; lam = Math.max(lam / 2, 1e-4); }
        else lam = Math.min(lam * 4, 1);
      }
      const err = norm(e);
      if (err < bestErr) { bestErr = err; best = [...q]; }
    }
    return { q: best, ok: false, info: { err: bestErr, attempts: restarts + 1 } };
  }

  // Position must be reached; orientation matched as closely as the arm allows
  ikSoft(Tg, q0, { posTol = 5e-4, maxIter = 80, rotWeight = 0.1 } = {}) {
    let q = this.clip(q0), lam = 1e-2;
    for (let it = 0; it < maxIter; it++) {
      const frames = this.fkAll(q);
      const e = this._err(Tg, frames.at(-1), true, rotWeight);
      let J = this.jacobian(q, frames);
      J = [...J.slice(0, 3), ...J.slice(3).map(r => r.map(x => rotWeight * x))];
      let dq = dlsStep(J, e, lam);
      const s = Math.max(...dq.map(Math.abs));
      if (s > 0.3) dq = dq.map(x => x * 0.3 / s);
      const qn = this.clip(q.map((x, i) => x + dq[i]));
      if (norm(this._err(Tg, this.fk(qn), true, rotWeight)) < norm(e)) { q = qn; lam = Math.max(lam / 2, 1e-4); }
      else lam = Math.min(lam * 4, 1);
      if (s < 1e-6) break;
    }
    const r = this.ik(Tg, q, { orientation: false, posTol, maxIter: 40, restarts: 0 });
    const T = this.fk(r.q);
    return { q: r.q, ok: r.ok, info: { pos_err: norm(sub(posOf(Tg), posOf(T))),
                                       rot_err: norm(rotError(rotOf(T), rotOf(Tg))) } };
  }
}

// ------------------------------------------------- server stand-in (same protocol)
export class SimSocket {
  constructor(cfg, hz = 50) {
    this.cfg = cfg;
    this.arm = new Arm(cfg.joints, cfg.tool_xyz, cfg.tool_rpy);
    this.q = this.arm.clip(cfg.home);       // the twin is always exactly where it was commanded
    this.target = [...this.q];
    this.speed = 0.5;
    this.readyState = 0;
    this.onmessage = this.onopen = this.onclose = null;
    const dt = 1 / hz;
    this._loop = setInterval(() => {
      const step = cfg.max_joint_speed * this.speed * dt;
      this.q = this.q.map((x, i) => x + clamp(this.target[i] - x, -step, step));
    }, 1000 * dt);
    this._pump = setInterval(() => this._emit(this.snapshot()), 50);
    setTimeout(() => { this.readyState = 1; this.onopen?.({}); });
  }
  _emit(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
  close() { clearInterval(this._loop); clearInterval(this._pump); this.readyState = 3; }

  snapshot() {
    const frames = this.arm.fkAll(this.q), T = frames.at(-1);
    return {
      type: 'state', q: [...this.q], q_target: [...this.target],
      frames, target_frames: this.arm.fkAll(this.target),
      tcp: { xyz: posOf(T), rpy: RToRpy(rotOf(T)) },
      torque: true, sim: true, demo: true, speed: this.speed, status: [], error: '',
    };
  }

  send(text) {
    const reply = this.handle(JSON.parse(text));
    if (reply) setTimeout(() => this._emit(reply));
  }

  handle(msg) {
    const arm = this.arm, set = q => { this.target = arm.clip(q); };
    switch (msg.cmd) {
      case 'speed': this.speed = clamp(+msg.value, 0.05, 1); return;
      case 'joints': set(msg.q); return;
      case 'home': set(this.cfg.home); return;
      case 'stop': this.target = [...this.q]; return;
      case 'torque': case 'estop': return;      // nothing to switch off in the demo
      case 'teleop': {
        const Tg = makeT(msg.R, msg.xyz);
        let r, exact;
        if (msg.orientation ?? true) {
          r = arm.ik(Tg, this.target, { restarts: 0, maxIter: 60, posTol: 5e-4, rotTol: 1e-2 });
          exact = r.ok;
          if (!r.ok) r = arm.ikSoft(Tg, this.target);
        } else {
          r = arm.ik(Tg, this.target, { orientation: false, restarts: 0, maxIter: 60, posTol: 5e-4 });
          exact = r.ok;
        }
        if (r.ok) set(r.q);
        return { type: 'teleop', ok: r.ok, exact, seq: msg.seq, rot_err: r.info.rot_err ?? null };
      }
      case 'pose': case 'jog': {
        const seed = [...this.target];
        let Tg;
        if (msg.cmd === 'pose') Tg = makeT(rpyToR(...msg.rpy), msg.xyz);
        else {
          Tg = arm.fk(seed);
          const d = msg.dxyz ?? [0, 0, 0];
          Tg = makeT(rotOf(Tg), sub(posOf(Tg), d.map(x => -x)));
          Tg = mm(Tg, makeT(rpyToR(...(msg.drpy ?? [0, 0, 0]))));
        }
        const r = arm.ik(Tg, seed, { orientation: msg.orientation ?? true, restarts: msg.cmd === 'jog' ? 0 : 8 });
        if (r.ok) set(r.q);
        return { type: 'ik', ok: r.ok, info: r.info, q: r.q };
      }
      default: return { type: 'error', msg: `unknown cmd ${msg.cmd}` };
    }
  }
}
