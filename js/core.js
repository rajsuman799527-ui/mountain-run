// core.js - game logic with NO three.js dependency (so it can be unit-tested in node)

export const ROAD_WIDEN = 1.4;         // drivable road half-width multiplier (raise it to drive closer to the road edge)
export const SPEED_CAP_KMH = 260;     // no car can ever go faster than this (nitro adds a short boost on top)

export const CARS = {
  'giulia-gtam': {
    name: 'Giulia GTAm', year: 2021, file: 'assets/cars/2021_alfa_romeo_giulia_gtam_centro_stile.glb', len: 4.55, mb: 14,
    tag: 'Track-bred sedan, carbon wings',
    maxKmh: 215, accel: 10.8, grip: 25, brake: 28,
    cls: 'A', hp: 540, t100: 3.6, handling: 86, country: 'ITALY', drive: 'RWD', cat: 'TRACK SEDANS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  '33-stradale': {
    name: '33 Stradale', year: 2024, file: 'assets/cars/2024_alfa_romeo_33_stradale_ice.glb', len: 4.40, mb: 21,
    tag: 'Modern V6 supercar',
    maxKmh: 240, accel: 11.4, grip: 27, brake: 30,
    cls: 'S', hp: 630, t100: 3.3, handling: 90, country: 'ITALY', drive: 'RWD', cat: 'SUPERCARS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  '4c-spider': {
    name: '4C Spider', year: 2016, file: 'assets/cars/2016_alfa_romeo_4c_spider.glb', len: 3.99, mb: 11,
    tag: 'Light carbon-tub roadster',
    maxKmh: 185, accel: 8.8, grip: 23, brake: 25,
    cls: 'B', hp: 240, t100: 4.5, handling: 80, country: 'ITALY', drive: 'RWD', cat: 'SPORTS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  '4c-launch': {
    name: '4C Launch Edition', year: 2014, file: 'assets/cars/2014_alfa_romeo_4c_launch_edition_my15.glb', len: 3.99, mb: 10,
    tag: 'Mid-engine coupe',
    maxKmh: 185, accel: 8.8, grip: 23, brake: 25,
    cls: 'B', hp: 240, t100: 4.5, handling: 80, country: 'ITALY', drive: 'RWD', cat: 'SPORTS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'stradale-1967': {
    name: '33 Stradale', year: 1967, file: 'assets/cars/alfa_romeo_stradale_1967.glb', len: 3.97, mb: 23,
    tag: 'The original classic',
    maxKmh: 165, accel: 7.2, grip: 19, brake: 21,
    cls: 'C', hp: 230, t100: 5.5, handling: 62, country: 'ITALY', drive: 'RWD', cat: 'CLASSICS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'arash-imperium': {
    name: 'Imperium', year: 2021, file: 'assets/cars/2021_arash_imperium.glb', len: 4.70, mb: 5,
    tag: 'British hybrid hypercar',
    maxKmh: 258, accel: 12.2, grip: 28, brake: 31,
    cls: 'S', hp: 1000, t100: 2.7, handling: 91, country: 'UK', drive: 'AWD', cat: 'HYPERCARS',
    model: { yaw: -Math.PI / 2, scaleMul: 1, yOffset: 0 },   // model faces +X
  },
  'terzo-millennio': {
    name: 'Terzo Millennio', year: 2017, file: 'assets/cars/2017_lamborghini_terzo_millennio.glb', len: 4.80, mb: 9,
    tag: 'Electric concept, wild shape',
    maxKmh: 245, accel: 11.8, grip: 27, brake: 30,
    cls: 'S', hp: 820, t100: 2.8, handling: 88, country: 'ITALY', drive: 'AWD', cat: 'CONCEPTS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'dbr22': {
    name: 'DBR22', year: 2023, file: 'assets/cars/2023_aston_martin_dbr22.glb', len: 4.60, mb: 11,
    tag: 'V12 open-top speedster',
    maxKmh: 225, accel: 11.2, grip: 26, brake: 29,
    cls: 'A', hp: 715, t100: 3.4, handling: 85, country: 'UK', drive: 'RWD', cat: 'SPEEDSTERS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'aeon-e': {
    name: 'Aeon E', year: 2027, file: 'assets/cars/2027_tushek_aeon_e.glb', len: 4.90, mb: 6,
    tag: 'Electric hypercar',
    maxKmh: 250, accel: 12.0, grip: 28, brake: 31,
    cls: 'S', hp: 1200, t100: 2.5, handling: 89, country: 'SLOVENIA', drive: 'AWD', cat: 'HYPERCARS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'lotus-er9': {
    name: 'E-R9', year: 2021, file: 'assets/cars/2021__lotus_e-r9_concept.glb', len: 4.80, mb: 3,
    tag: 'Electric Le Mans concept',
    maxKmh: 230, accel: 11.6, grip: 28, brake: 31,
    cls: 'S', hp: 900, t100: 2.6, handling: 90, country: 'UK', drive: 'AWD', cat: 'CONCEPTS',
    model: { yaw: Math.PI, scaleMul: 1, yOffset: 0 },   // model faces -Z
  },
  'audi-r18': {
    name: 'R18 Ultra', year: 2011, file: 'assets/cars/2011_audi_r18_ultra.glb', len: 4.65, mb: 24,
    tag: 'Le Mans prototype',
    maxKmh: 235, accel: 11.4, grip: 30, brake: 33,
    cls: 'A', hp: 550, t100: 2.8, handling: 93, country: 'GERMANY', drive: 'RWD', cat: 'RACE CARS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'mazda-furai': {
    name: 'Furai', year: 2008, file: 'assets/cars/2008_mazda_furai.glb', len: 4.59, mb: 21,
    tag: 'Rotary concept racer',
    maxKmh: 210, accel: 10.2, grip: 26, brake: 29,
    cls: 'A', hp: 450, t100: 3.5, handling: 87, country: 'JAPAN', drive: 'RWD', cat: 'CONCEPTS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'jesko': {
    name: 'Jesko', year: 2020, file: 'assets/cars/2020_koenigsegg_jesko.glb', len: 4.60, mb: 9,
    tag: 'Swedish megacar',
    maxKmh: 260, accel: 12.4, grip: 29, brake: 32,
    cls: 'S', hp: 1600, t100: 2.5, handling: 92, country: 'SWEDEN', drive: 'RWD', cat: 'HYPERCARS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'apollo-evo': {
    name: 'Project Evo', year: 2022, file: 'assets/cars/2022_apollo_project_evo.glb', len: 4.70, mb: 22,
    tag: 'V12 track weapon',
    maxKmh: 255, accel: 11.8, grip: 29, brake: 32,
    cls: 'S', hp: 780, t100: 2.9, handling: 91, country: 'GERMANY', drive: 'RWD', cat: 'HYPERCARS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
  'cts-v-race': {
    name: 'CTS-V Race Car', year: 2004, file: 'assets/cars/2004_cadillac_cts-v_race_car.glb', len: 4.85, mb: 19,
    tag: 'Touring car racer',
    maxKmh: 200, accel: 9.6, grip: 25, brake: 28,
    cls: 'B', hp: 470, t100: 4.0, handling: 80, country: 'USA', drive: 'RWD', cat: 'RACE CARS',
    model: { yaw: 0, scaleMul: 1, yOffset: 0 },
  },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
export const wrapAngle = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

/* ------------------------------------------------------------------ */
export class Track {
  constructor(d, margin = 1.0) {
    this.n = d.n; this.x = d.x; this.z = d.z; this.y = d.y; this.hw = Float32Array.from(d.hw, (v) => v * ROAD_WIDEN); this.yl = d.yl; this.yr = d.yr;
    this.margin = margin;
    const n = this.n;
    this.s = new Float32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.s[i + 1] = this.s[i] + Math.hypot(this.x[j] - this.x[i], this.z[j] - this.z[i]);
    }
    this.length = this.s[n]; this._tmp = {};
  }
  _best(px, pz, from, to) {
    const n = this.n, X = this.x, Z = this.z; let bi = 0, bd = Infinity, bt = 0;
    for (let k = from; k <= to; k++) {
      const i = ((k % n) + n) % n, j = i + 1 === n ? 0 : i + 1;
      const ex = X[j] - X[i], ez = Z[j] - Z[i], l2 = ex * ex + ez * ez || 1e-6;
      let t = ((px - X[i]) * ex + (pz - Z[i]) * ez) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - (X[i] + ex * t), dz = pz - (Z[i] + ez * t), dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; bi = i; bt = t; }
    }
    this._bi = bi; this._bd = bd; this._bt = bt;
  }
  /** project point onto the closed polyline; hint = previous index (or -1 for global search). Pass `out` to avoid allocating. */
  project(px, pz, hint = -1, out = null) {
    const n = this.n;
    if (hint >= 0) this._best(px, pz, hint - 25, hint + 25);
    if (hint < 0 || this._bd > 40 * 40) this._best(px, pz, 0, n - 1);
    const i = this._bi, t = this._bt, j = (i + 1) % n;
    const ex = this.x[j] - this.x[i], ez = this.z[j] - this.z[i], el = Math.sqrt(ex * ex + ez * ez) || 1e-6;
    const tx = ex / el, tz = ez / el, nx = -tz, nz = tx;
    const dx = px - (this.x[i] + ex * t), dz = pz - (this.z[i] + ez * t);
    const d = dx * nx + dz * nz;
    const hw = lerp(this.hw[i], this.hw[j], t), lim = hw - this.margin;
    const yc = lerp(this.y[i], this.y[j], t), yl = lerp(this.yl[i], this.yl[j], t), yr = lerp(this.yr[i], this.yr[j], t);
    const k = clamp(Math.abs(d) / Math.max(lim, 1), 0, 1);
    const r = out || {};
    r.i = i; r.t = t; r.d = d; r.tx = tx; r.tz = tz; r.nx = nx; r.nz = nz; r.hw = hw; r.lim = lim;
    r.y = d >= 0 ? lerp(yc, yl, k) : lerp(yc, yr, k); r.s = this.s[i] + (this.s[i + 1] - this.s[i]) * t;
    return r;
  }
  heightAt(px, pz, hint = -1) { return this.project(px, pz, hint, this._tmp).y; }
  /** world position / heading at a given sample index, with lateral offset */
  pose(i, lateral = 0) {
    const n = this.n; i = ((i % n) + n) % n;
    const j = (i + 1) % n;
    const ex = this.x[j] - this.x[i], ez = this.z[j] - this.z[i];
    const l = Math.hypot(ex, ez);
    const tx = ex / l, tz = ez / l;
    return { x: this.x[i] - tz * lateral, z: this.z[i] + tx * lateral, y: this.y[i], yaw: Math.atan2(tx, tz), tx, tz, i };
  }
}

/* ------------------------------------------------------------------ */
const TOP_FIX = 1.07;   // makes the speed a car really reaches match the number shown in the showroom
export class CarPhysics {
  constructor(spec, track) {
    this.spec = spec; this.track = track;
    this.vmax = (Math.min(spec.maxKmh, SPEED_CAP_KMH) / 3.6) * TOP_FIX; this.nitroK = 0; this.flip = false; this.flipT = 0; this.flipRoll = 0; this.flipH = 0; this.flipCool = 0;
    this.reset(0);
  }
  reset(index, lateral = 0) {
    const p = this.track.pose(index, lateral);
    this.x = p.x; this.z = p.z; this.yaw = p.yaw; this.y = p.y + 0.0;
    this.vx = 0; this.vz = 0; this.nitroK = 0;
    this.flip = false; this.flipT = 0; this.flipRoll = 0; this.flipH = 0; this.flipCool = 0; this.lastVn = 0;
    this.steer = 0; this.yawRate = 0;
    this.pitch = 0; this.roll = 0;
    this.idx = p.i;
    this.hit = 0; this.slip = 0; this.speed = 0; this.vl = 0; this.vt = 0;
    this.throttle = 0; this.braking = 0; this.rpm = 1000; this.gear = 1;
    this.lap = 0; this.lapTime = 0; this.bestTime = 0; this.lastTime = 0; this.running = false;
    this.halfway = false; this.progress = 0; this.wrongWay = false;
    this.prevIdx = p.i; this.lapEvent = 0;
    this._proj = this.track.project(this.x, this.z, -1);
    this.y = this._proj.y;
  }
  /** respawn on the road centre at current progress, facing track direction */
  respawn() {
    const p = this.track.pose(this._proj.i, 0);
    this.x = p.x; this.z = p.z; this.yaw = p.yaw; this.vx = 0; this.vz = 0; this.yawRate = 0; this.steer = 0;
    this.y = p.y; this.flip = false; this.flipRoll = 0; this.flipH = 0; this.flipCool = 2;
  }
  /** input: {steer:-1..1 (+left), throttle:0..1, brake:0..1, handbrake:bool} */
  step(dt, input) {
    const sp = this.spec, tr = this.track;
    if (this.flip) input = { steer: 0, throttle: 0, brake: 0, handbrake: false, tc: false, nitro: false };
    this.flipCool = Math.max(0, this.flipCool - dt);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const lx = Math.cos(this.yaw), lz = -Math.sin(this.yaw);
    let vl = this.vx * fx + this.vz * fz;
    let vt = this.vx * lx + this.vz * lz;
    const av = Math.abs(vl);
    let throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const nit = input.nitro ? 1 : 0;
    this.nitroK += (nit - this.nitroK) * Math.min(1, dt * 2.5);
    if (nit) throttle = 1;
    const vm = this.vmax * (1 + 0.28 * this.nitroK);
    if (input.tc && throttle > 0 && !nit) throttle *= 1 - clamp((this.slip - 3) / 14, 0, 0.55); // traction control
    const hb = !!input.handbrake;

    // --- longitudinal
    let a = 0;
    if (throttle > 0) {
      if (vl >= -0.5) a += sp.accel * (1 + 1.1 * this.nitroK) * throttle * (1 - Math.pow(clamp(vl / vm, 0, 1), 2.4));
      else a += sp.brake * throttle; // throttle while reversing = brake
    }
    if (brake > 0) {
      if (vl > 0.6) a -= sp.brake * brake;
      else a -= 6.5 * brake * (1 - clamp(-vl / 14, 0, 1)); // reverse
    }
    const drag = 0.0005 * vl * av + (av > 0.05 ? 0.25 * Math.sign(vl) : 0);
    a -= drag;
    if (hb) a -= 4 * Math.sign(vl) * Math.min(av, 1);
    const oldvl = vl;
    vl += a * dt;
    // don't flip sign from friction/drag alone
    if (throttle === 0 && brake === 0 && Math.sign(oldvl) !== Math.sign(vl)) vl = 0;

    // --- steering (bicycle-ish, speed sensitive)
    const target = clamp(input.steer, -1, 1);
    let rate;
    if (input.analog) rate = 14;                                                  // wheel / gyro: follow the finger closely
    else if (Math.abs(target) < 0.01) rate = 5.0 + 3.0 * Math.abs(this.steer);    // let go: wheel returns to centre
    else if (target * this.steer < 0) rate = 8.5;                                 // quick counter-steer
    else rate = 2.4 + 5.6 * (1 - Math.abs(this.steer));                           // quick start, soft near full lock
    rate /= 1 + av / 55;                                                          // calmer steering at high speed
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);
    const dmax = 0.58 / (1 + Math.pow(av / 17, 1.35));
    const delta = this.steer * dmax;
    let yawRate = (vl / 2.6) * Math.tan(delta);
    const maxLat = sp.grip * (hb ? 0.42 : 1) * (input.tc && !hb ? 1.08 : 1);
    const capYaw = (maxLat * (hb ? 1.9 : 1.12)) / Math.max(av, 6);
    yawRate = clamp(yawRate, -capYaw, capYaw);
    if (av < 0.3) yawRate = 0;
    this.yawRate += (yawRate - this.yawRate) * Math.min(1, dt * 14);
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);

    // --- lateral grip (saturating)
    const K = 13;
    let dvt = clamp(vt * K, -maxLat, maxLat) * dt;
    if (Math.abs(dvt) > Math.abs(vt)) dvt = vt;
    vt -= dvt;
    vl -= Math.abs(dvt) * 0.12 * Math.sign(vl); // scrub
    this.slip = Math.abs(vt);

    // --- rebuild velocity with the (rotated) basis
    // vl, vt were expressed in the OLD basis; velocity is physical so keep world velocity from old basis
    this.vx = fx * vl + lx * vt;
    this.vz = fz * vl + lz * vt;
    this.x += this.vx * dt; this.z += this.vz * dt;

    // --- track limits (walls)
    const pr = tr.project(this.x, this.z, this.idx, this._pr || (this._pr = {}));
    this.idx = pr.i;
    const lim = pr.lim - 1.0; // car half width
    this.hit = Math.max(0, this.hit - dt * 3);
    if (Math.abs(pr.d) > lim) {
      const side = Math.sign(pr.d);
      const over = Math.abs(pr.d) - lim;
      this.x -= pr.nx * side * over; this.z -= pr.nz * side * over;
      const vn = (this.vx * pr.nx + this.vz * pr.nz) * side; // outward speed
      if (vn > 0) {
        this.lastVn = vn;
        this.vx -= pr.nx * side * vn * 1.25; this.vz -= pr.nz * side * vn * 1.25;
        this.hit = Math.max(this.hit, clamp(vn / 12, 0.15, 1));
        const k = 1 - clamp(vn * 0.012, 0.02, 0.25);
        this.vx *= k; this.vz *= k;
      }
      // scrape: gently align with road tangent
      const dyaw = wrapAngle(Math.atan2(pr.tx, pr.tz) - this.yaw);
      if (Math.abs(dyaw) < 1.6) this.yaw = wrapAngle(this.yaw + dyaw * Math.min(1, dt * 2.5));
    }
    // final basis speeds for HUD
    this.vl = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    this.vt = this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw);
    this.speed = Math.hypot(this.vx, this.vz);
    this._proj = tr.project(this.x, this.z, this.idx, this._pj || (this._pj = {}));

    // --- crash: a hard hit or a violent spin makes the car roll over, then it lands back on its wheels
    if (!this.flip && this.flipCool <= 0) {
      if ((this.lastVn > 13 && this.speed > 30) || (this.slip > 28 && this.speed > 38)) {
        this.flip = true; this.flipT = 0; this.flipDir = Math.sign(vt) || 1; this.flipCool = 6; this.hit = 1;
      }
    }
    this.lastVn = 0;
    if (this.flip) {
      this.flipT += dt; const u = Math.min(1, this.flipT / 1.6);
      this.flipRoll = this.flipDir * Math.PI * 2 * (u * u * (3 - 2 * u));
      this.flipH = 2.4 * Math.sin(Math.PI * u);
      this.vx *= 1 - dt * 0.5; this.vz *= 1 - dt * 0.5;
      if (u >= 1) {
        this.flip = false; this.flipRoll = 0; this.flipH = 0; this.vx *= 0.5; this.vz *= 0.5;
        const pj = this._proj; this.yaw = Math.atan2(pj.tx, pj.tz); this.yawRate = 0; this.steer = 0;
      }
    }

    // --- ground height / attitude from 4 corner samples
    const pf = 1.35, ps = 0.85;
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), cx = Math.cos(this.yaw), cz = -Math.sin(this.yaw);
    const h = (ax, az) => tr.heightAt(this.x + sx * ax + cx * az, this.z + sz * ax + cz * az, this.idx);
    const hFL = h(pf, ps), hFR = h(pf, -ps), hRL = h(-pf, ps), hRR = h(-pf, -ps);
    const hC = h(0, 0);
    const avg = (hFL + hFR + hRL + hRR) / 4;
    const yy = Math.max(avg, hC, Math.max(hFL, hFR, hRL, hRR) - 0.05) + 0.09;   // lift a touch, never below road
    const pitchT = Math.atan2(((hFL + hFR) - (hRL + hRR)) / 2, pf * 2);
    const rollT = Math.atan2(((hFL + hRL) - (hFR + hRR)) / 2, ps * 2);
    const k = Math.min(1, dt * 12);
    this.y += (yy - this.y) * Math.min(1, dt * 16);
    if (this.y < yy - 0.05) this.y = yy - 0.05;   // soft follow, but never sunk into the road
    this.pitch += (pitchT - this.pitch) * k;
    this.roll += (rollT - this.roll) * k;

    // --- engine model for HUD / sound
    const frac = clamp(Math.abs(this.vl) / vm, 0, 1);
    const bps = [0, 0.12, 0.24, 0.38, 0.54, 0.74, 1.0001];
    let g = 1; for (let k2 = 1; k2 < bps.length - 1; k2++) if (frac >= bps[k2]) g = k2 + 1;
    const gl = bps[g - 1], gh = bps[g];
    const rpmT = 1400 + 6400 * clamp((frac - gl) / (gh - gl), 0, 1) * (0.78 + 0.22 * throttle);
    this.gear = this.vl < -0.5 ? -1 : g;
    this.rpm += (rpmT - this.rpm) * Math.min(1, dt * 9);
    this.throttle = throttle; this.braking = brake;

    // --- lap logic
    const pi = this._proj.i, n = tr.n;
    this.progress = this._proj.s / tr.length;
    this.wrongWay = (this._proj.tx * Math.sin(this.yaw) + this._proj.tz * Math.cos(this.yaw)) < -0.3 && this.speed > 3;
    if (!this.running && (throttle > 0 || this.speed > 1)) this.running = true;
    if (this.running) this.lapTime += dt;
    if (pi > n * 0.45 && pi < n * 0.55) this.halfway = true;
    this.lapEvent = 0;
    if (this.prevIdx > n * 0.75 && pi < n * 0.25) {
      if (this.halfway) {
        this.lap++; this.lastTime = this.lapTime;
        if (!this.bestTime || this.lapTime < this.bestTime) this.bestTime = this.lapTime;
        this.lapEvent = 1;
      }
      this.halfway = false; this.lapTime = 0;
    } else if (this.prevIdx < n * 0.25 && pi > n * 0.75) {
      this.halfway = false; // went backwards over the line
    }
    this.prevIdx = pi;
  }
}
