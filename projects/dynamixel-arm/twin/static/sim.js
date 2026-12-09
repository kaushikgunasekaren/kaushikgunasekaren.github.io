// In-browser digital twin: a JavaScript port of kinematics.py and the server's
// control loop, exposed as a WebSocket look-alike so the GUI runs unchanged with
// no server and no robot (e.g. embedded on a static website).
// Keep in sync with kinematics.py / server.py. tests/test_sim_js.py checks it against Python.
//
// Matrices are plain nested arrays (row-major): a 4x4 transform is T[row][col],
// rotation = T[0..2][0..2], translation = column 3. Metres and radians throughout.

// ---------------------------------------------------------------- small linear algebra
const I3 = () => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];                                 // 3x3 identity
const I4 = () => [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];         // 4x4 identity
// matrix x matrix (any compatible sizes)
const mm = (A, B) => A.map((r, i) => B[0].map((_, j) => r.reduce((s, _, k) => s + A[i][k] * B[k][j], 0)));
const T3 = A => A[0].map((_, j) => A.map(r => r[j]));                              // transpose
const mv = (A, v) => A.map(r => r.reduce((s, a, k) => s + a * v[k], 0));           // matrix x vector
const sub = (a, b) => a.map((x, i) => x - b[i]);                                   // vector a - b
const norm = v => Math.hypot(...v);                                                // vector length
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const rotOf = T => T.slice(0, 3).map(r => r.slice(0, 3));                          // 3x3 part of a transform
const posOf = T => [T[0][3], T[1][3], T[2][3]];                                    // translation part

// Build a 4x4 transform from a rotation and a translation (kinematics.make_T)
export function makeT(R = I3(), p = [0, 0, 0]) {
  return [[...R[0], p[0]], [...R[1], p[1]], [...R[2], p[2]], [0, 0, 0, 1]];
}

// Fixed-axis roll-pitch-yaw, URDF convention: R = Rz(y) Ry(p) Rx(r)  (kinematics.rpy_to_R)
export function rpyToR(r, p, y) {
  const [cr, sr, cp, sp, cy, sy] = [Math.cos(r), Math.sin(r), Math.cos(p), Math.sin(p), Math.cos(y), Math.sin(y)];
  return [[cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr],
          [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr],
          [-sp, cp * sr, cp * cr]];
}

// Inverse of rpyToR; at gimbal lock (pitch = ±90°) roll is set to 0 and folded into yaw
export function RToRpy(R) {
  const sp = -R[2][0];
  if (Math.abs(sp) < 1 - 1e-9)
    return [Math.atan2(R[2][1], R[2][2]), Math.asin(sp), Math.atan2(R[1][0], R[0][0])];
  return [0, Math.sign(sp) * Math.PI / 2, Math.atan2(-R[0][1], R[1][1])];
}

// Rodrigues' formula: rotation by angle th about unit axis k
function axisAngleR(k, th) {
  const K = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]];   // cross-product matrix of k
  const K2 = mm(K, K), s = Math.sin(th), c = 1 - Math.cos(th);
  return I3().map((r, i) => r.map((x, j) => x + s * K[i][j] + c * K2[i][j]));
}

// Orientation error as a rotation vector: the rotation (axis * angle) taking Rc to Rg
export function rotError(Rc, Rg) {
  const E = mm(Rg, T3(Rc));                                            // remaining rotation
  const ang = Math.acos(clamp((E[0][0] + E[1][1] + E[2][2] - 1) / 2, -1, 1));
  const v = [E[2][1] - E[1][2], E[0][2] - E[2][0], E[1][0] - E[0][1]]; // = 2 sin(ang) * axis
  if (ang < 1e-9) return v.map(x => 0.5 * x);
  if (Math.PI - ang < 1e-6) {
    // 180°: sin(ang) ~ 0, so read the axis from the symmetric part instead
    const B = E.map((r, i) => r.map((x, j) => (x + (i === j)) / 2));
    const d = [B[0][0], B[1][1], B[2][2]], i = d.indexOf(Math.max(...d));
    const a = [B[0][i], B[1][i], B[2][i]], n = norm(a);
    return a.map(x => ang * x / n);
  }
  return v.map(x => ang / (2 * Math.sin(ang)) * x);
}

// Solve (A) x = b for a small dense symmetric positive-definite system
// (Gaussian elimination with partial pivoting, then back-substitution)
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);   // augmented matrix [A | b]
  for (let c = 0; c < n; c++) {
    let p = c;                                             // pick the largest pivot in this column
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {                      // eliminate below the pivot
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {                       // back-substitution
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

// Damped least-squares step: dq = J^T (J J^T + lam^2 I)^-1 e
// (like a pseudo-inverse step, but lam keeps it bounded near singularities)
function dlsStep(J, e, lam) {
  const JJt = J.map(a => J.map(b => a.reduce((s, x, k) => s + x * b[k], 0)));
  JJt.forEach((r, i) => r[i] += lam * lam);
  const y = solve(JJt, e);
  return J[0].map((_, j) => J.reduce((s, r, i) => s + r[j] * y[i], 0));
}

// Deterministic RNG so IK restarts behave the same on every load
// (a linear congruential generator; quality doesn't matter, repeatability does)
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ----------------------------------------------------------------- arm model
// Mirror of kinematics.Arm: a serial chain of revolute joints plus a fixed tool transform.
export class Arm {
  constructor(joints, toolXyz = [0, 0, 0], toolRpy = [0, 0, 0]) {
    this.n = joints.length;
    this.names = joints.map(j => j.name);
    // fixed offset from the previous joint frame, and the unit rotation axis, per joint
    this.origins = joints.map(j => makeT(rpyToR(...j.origin_rpy), j.origin_xyz));
    this.axes = joints.map(j => { const n = norm(j.axis); return j.axis.map(x => x / n); });
    this.lo = joints.map(j => j.limits[0]);
    this.hi = joints.map(j => j.limits[1]);
    this.Ttool = makeT(rpyToR(...toolRpy), toolXyz);
  }
  clip(q) { return q.map((x, i) => clamp(x, this.lo[i], this.hi[i])); }

  // [T_joint1, ..., T_jointN, T_tool] in the base frame
  fkAll(q) {
    let T = I4();
    const frames = [];
    for (let i = 0; i < this.n; i++) {
      // fixed offset to joint i, then rotation by q[i] about its axis
      T = mm(mm(T, this.origins[i]), makeT(axisAngleR(this.axes[i], q[i])));
      frames.push(T);
    }
    frames.push(mm(T, this.Ttool));
    return frames;
  }
  fk(q) { return this.fkAll(q).at(-1); }

  // Geometric Jacobian: column i = [z_i x (p_tool - p_i); z_i]
  jacobian(q, frames = this.fkAll(q)) {   // 6 x n, rows [v; w]
    const pe = posOf(frames.at(-1));
    const J = Array.from({ length: 6 }, () => new Array(this.n).fill(0));
    for (let i = 0; i < this.n; i++) {
      const z = mv(rotOf(frames[i]), this.axes[i]);          // joint axis in world coordinates
      const v = cross(z, sub(pe, posOf(frames[i])));
      for (let k = 0; k < 3; k++) { J[k][i] = v[k]; J[3 + k][i] = z[k]; }
    }
    return J;
  }

  // Error vector between goal and current pose: position, plus weighted orientation if asked
  _err(Tg, T, orientation, w) {
    const ep = sub(posOf(Tg), posOf(T));
    return orientation ? [...ep, ...rotError(rotOf(T), rotOf(Tg)).map(x => w * x)] : ep;
  }

  // Damped-least-squares IK with Levenberg-Marquardt damping and random restarts
  // (same algorithm and defaults as kinematics.Arm.ik; see the comments there)
  ik(Tg, q0, { orientation = true, posTol = 1e-4, rotTol = 1e-3, maxIter = 200,
               restarts = 8, rotWeight = 0.2, seed = 1 } = {}) {
    const rand = rng(seed);
    let best = null, bestErr = Infinity;
    q0 = this.clip(q0);
    for (let a = 0; a <= restarts; a++) {
      // attempt 0 starts at q0 (stays on the current solution branch); others start randomly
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
        if (s > 0.3) dq = dq.map(x => x * 0.3 / s);              // cap the step at 0.3 rad/joint
        const qn = this.clip(q.map((x, i) => x + dq[i]));
        // accept the step if it reduced the error (and trust the model more); else damp harder
        if (norm(this._err(Tg, this.fk(qn), orientation, rotWeight)) < norm(e)) { q = qn; lam = Math.max(lam / 2, 1e-4); }
        else lam = Math.min(lam * 4, 1);
      }
      const err = norm(e);
      if (err < bestErr) { bestErr = err; best = [...q]; }        // keep the closest failed attempt
    }
    return { q: best, ok: false, info: { err: bestErr, attempts: restarts + 1 } };
  }

  // Position must be reached; orientation matched as closely as the arm allows
  // (for teleop on a 5-joint arm, where an exact 6D pose usually doesn't exist)
  ikSoft(Tg, q0, { posTol = 5e-4, maxIter = 80, rotWeight = 0.1 } = {}) {
    let q = this.clip(q0), lam = 1e-2;
    // stage 1: best compromise between position and (lightly weighted) orientation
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
    // stage 2: polish position only so the tool tip lands exactly
    const r = this.ik(Tg, q, { orientation: false, posTol, maxIter: 40, restarts: 0 });
    const T = this.fk(r.q);
    return { q: r.q, ok: r.ok, info: { pos_err: norm(sub(posOf(Tg), posOf(T))),
                                       rot_err: norm(rotError(rotOf(T), rotOf(Tg))) } };
  }
}

// ------------------------------------------------- server stand-in (same protocol)
// Behaves like the WebSocket to server.py: the GUI calls send(JSON) and receives
// onmessage({data: JSON}) events, including a 'state' message every 50 ms.
// Motion smoothing, a copy of motion.py (tests/test_sim_js.py keeps them in step):
// one tick of an acceleration-limited trajectory. Each joint speeds up at most amax,
// cruises at most vmax and brakes early enough to stop exactly on its target.
export function smoothStep(q, v, target, vmax, amax, dt) {
  const qn = [], vn = [];
  for (let i = 0; i < q.length; i++) {
    // vmax / amax: one number for every joint, or one per joint (from syncLimits)
    const vm = Array.isArray(vmax) ? vmax[i] : vmax, am = Array.isArray(amax) ? amax[i] : amax;
    const e = target[i] - q[i];
    const u = am * dt;     // braking from v = k*u covers dt*u*k(k+1)/2: solve for the fastest k
    const vBrake = u > 0 ? u * (Math.sqrt(1 + 8 * Math.abs(e) / (u * dt)) - 1) / 2 : 0;
    const vWant = Math.sign(e) * Math.min(vm, vBrake, Math.abs(e) / dt);
    let vi = v[i] + clamp(vWant - v[i], -am * dt, am * dt);
    let qi = q[i] + vi * dt;
    if (Math.abs(target[i] - qi) < 1e-4 && Math.abs(vi) <= am * dt) { qi = target[i]; vi = 0; }
    qn.push(qi); vn.push(vi);
  }
  return [qn, vn];
}

// Joint synchronisation, a copy of motion.sync_limits: per-joint limits scaled by each
// joint's share of the largest remaining move, so joints [0, n) start and arrive together.
export function syncLimits(q, v, target, vmax, amax, n = q.length, minShare = null) {
  const vm = q.map(() => vmax), am = q.map(() => amax);
  let emax = 0;
  for (let i = 0; i < n; i++) emax = Math.max(emax, Math.abs(target[i] - q[i]));
  if (emax < 1e-6) return [vm, am];
  let lead = 0;
  for (let i = 1; i < n; i++) if (Math.abs(target[i] - q[i]) > Math.abs(target[lead] - q[lead])) lead = i;
  const leadSpeed = Math.abs(v[lead]);
  for (let i = 0; i < n; i++) {
    const err = target[i] - q[i], e = Math.abs(err);
    // per-joint floor on the slow-down (the XL-320s jitter when crawling; see motion.py)
    const s = minShare ? Math.min(Math.max(e / emax, minShare[i] || 0), 1) : e / emax;
    vm[i] = vmax * s;
    am[i] = amax * s;
    // moving away from its target, or faster than its share: give it the deceleration it
    // needs to stop in time (up to the global limit); proportional joints keep the scaled profile
    if (v[i] * err < 0) am[i] = amax;
    else if (Math.abs(v[i]) > s * leadSpeed + 1e-9)
      am[i] = Math.min(Math.max(am[i], v[i] * v[i] / (2 * Math.max(e, 1e-9))), amax);
  }
  return [vm, am];
}

// Where each joint comes to rest if it brakes as hard as allowed from (q, v) now
export function stoppingPoint(q, v, amax, dt) {
  return q.map((x, i) => x + Math.sign(v[i]) * (v[i] * v[i] / (2 * amax) + Math.abs(v[i]) * dt / 2));
}

export class SimSocket {
  // cfg: the GUI config (cfg.joints = every servo incl. the gripper, cfg.n_arm = IK chain length)
  // plus cfg.kin = {joints, tool_xyz, tool_rpy} with the arm's kinematic description.
  constructor(cfg, hz = 50) {
    this.cfg = cfg;
    this.arm = new Arm(cfg.kin.joints, cfg.kin.tool_xyz, cfg.kin.tool_rpy);
    this.n = cfg.n_arm;
    this.lo = cfg.joints.map(j => j.limits[0]);
    this.hi = cfg.joints.map(j => j.limits[1]);
    this.q = this.clipAll(cfg.home);        // the twin is always exactly where it was commanded
    this.target = [...this.q];
    this.v = this.q.map(() => 0);           // joint speeds of the smoothed trajectory
    this.speed = 0.5;                       // same default as the server's speed slider
    this.readyState = 0;                    // WebSocket-style: 0 connecting, 1 open, 3 closed
    this.onmessage = this.onopen = this.onclose = null;
    const dt = this.dt = 1 / hz;
    // the "control loop": follow the target along the smoothed trajectory, like the server
    this._loop = setInterval(() => {
      let [vmax, amax] = this.limits();
      if (cfg.sync_joints)       // arm joints start and finish together (gripper on its own)
        [vmax, amax] = syncLimits(this.q, this.v, this.target, vmax, amax, this.n, this.cfg.sync_min_share);
      [this.q, this.v] = smoothStep(this.q, this.v, this.target, vmax, amax, dt);
      this.q = this.clipAll(this.q);
    }, 1000 * dt);
    this._pump = setInterval(() => this._emit(this.snapshot()), 50);     // state stream
    setTimeout(() => { this.readyState = 1; this.onopen?.({}); });      // "connect" asynchronously
  }
  clipAll(q) { return q.map((x, i) => clamp(x, this.lo[i], this.hi[i])); }
  // speed/acceleration limits scaled by the speed slider (same as server.Controller.limits)
  limits() {
    const a = this.cfg.max_joint_accel ?? 3 * this.cfg.max_joint_speed;
    return [this.cfg.max_joint_speed * this.speed, a * this.speed];
  }
  // q may be the full servo vector or just the arm joints (gripper unchanged)
  setTarget(q) { const t = [...this.target]; q.forEach((x, i) => t[i] = x); this.target = this.clipAll(t); }
  _emit(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
  close() { clearInterval(this._loop); clearInterval(this._pump); this.readyState = 3; }

  // Same shape as server.Controller.snapshot(); torque is always "on" in the demo
  snapshot() {
    const frames = this.arm.fkAll(this.q.slice(0, this.n)), T = frames.at(-1);
    return {
      type: 'state', q: [...this.q], q_target: [...this.target],
      frames, target_frames: this.arm.fkAll(this.target.slice(0, this.n)),
      tcp: { xyz: posOf(T), rpy: RToRpy(rotOf(T)) },
      torque: true, sim: true, demo: true, speed: this.speed, status: [], error: '',
    };
  }

  send(text) {
    const reply = this.handle(JSON.parse(text));
    if (reply) setTimeout(() => this._emit(reply));     // reply asynchronously, like a socket
  }

  // Same commands as server.handle(); see the comments there
  handle(msg) {
    const arm = this.arm, set = q => this.setTarget(q), seedOf = () => this.target.slice(0, this.n);
    switch (msg.cmd) {
      case 'speed': this.speed = clamp(+msg.value, 0.05, 1); return;
      case 'joints': set(msg.q); return;
      case 'home': set(this.cfg.home); return;
      case 'stop': this.target = this.clipAll(stoppingPoint(this.q, this.v, this.limits()[1], this.dt)); return;
      case 'gripper': {
        // {action: 'open'|'close'} or {value: radians}; only the gripper entry changes
        const g = this.cfg.meshes.gripper;
        const v = msg.action === 'open' ? g.open : msg.action === 'close' ? g.closed : +msg.value;
        const t = [...this.target]; t[this.n] = v; this.target = this.clipAll(t); return;
      }
      case 'torque': case 'estop': return;      // nothing to switch off in the demo
      case 'teleop': {
        // dragged gizmo pose -> exact IK if possible, otherwise exact position + closest orientation
        const Tg = makeT(msg.R, msg.xyz);
        let r, exact;
        if (msg.orientation ?? true) {
          r = arm.ik(Tg, seedOf(), { restarts: 0, maxIter: 60, posTol: 5e-4, rotTol: 1e-2 });
          exact = r.ok;
          if (!r.ok) r = arm.ikSoft(Tg, seedOf());
        } else {
          r = arm.ik(Tg, seedOf(), { orientation: false, restarts: 0, maxIter: 60, posTol: 5e-4 });
          exact = r.ok;
        }
        if (r.ok) set(r.q);
        return { type: 'teleop', ok: r.ok, exact, seq: msg.seq, rot_err: r.info.rot_err ?? null };
      }
      case 'pose': case 'jog': {
        const seed = seedOf();
        let Tg;
        if (msg.cmd === 'pose') Tg = makeT(rpyToR(...msg.rpy), msg.xyz);     // typed Cartesian target
        else {
          // jog: translate in world axes, rotate about the tool's own axes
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
