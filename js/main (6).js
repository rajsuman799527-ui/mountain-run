import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CARS, SPEED_CAP_KMH, Track, CarPhysics, wrapAngle } from './core.js';

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';   // your Supabase keys live in js/config.js

/* ============================== helpers / storage ============================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const START_INDEX = 4;
const MAP_URL = 'assets/smtnorth.glb';
const GARAGE_URL = 'assets/modern_garage.glb';
const GX = 0, GZ = 8.5;                 // where the car stands inside the garage model
const RACE_LAPS = 2;

const store = {
  get(k, d) { try { const v = localStorage.getItem('mr_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('mr_' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(16).slice(2) + Date.now().toString(16));
const S = {
  control: store.get('control', 'buttons'), units: store.get('units', 'kmh'), gfx: store.get('gfx', 'med'),
  sound: store.get('sound', true), fps: store.get('fps', false), music: store.get('music', true), smoke: store.get('smoke', true),
  name: store.get('name', 'Player' + Math.floor(100 + Math.random() * 900)), pid: store.get('pid', null),
  coins: store.get('coins', 300), xp: store.get('xp', 0), daily: store.get('daily', ''), best: store.get('best', {}), car: store.get('car', 'giulia-gtam'),
};
const ID_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function shortId() { const a = new Uint32Array(8); if (crypto.getRandomValues) crypto.getRandomValues(a); else for (let i = 0; i < 8; i++) a[i] = Math.random() * 4e9; let r = ''; for (let i = 0; i < 8; i++) r += ID_CH[a[i] % 32]; return r; }
if (!S.pid || S.pid.length !== 8) { S.pid = shortId(); store.set('pid', S.pid); }
S.friends = store.get('friends', {});
const save = (k) => store.set(k, S[k]);

function showError(msg) { const e = $('err'); e.style.display = 'block'; e.textContent = 'Error: ' + msg; console.error(msg); }
window.addEventListener('error', (ev) => showError(ev.message || String(ev.error)));
window.addEventListener('unhandledrejection', (ev) => showError(String(ev.reason && ev.reason.message || ev.reason)));
function fmtTime(t) { if (!t) return '--:--.---'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(3).padStart(6, '0')}`; }

/* ============================== renderer / scene ============================== */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
let dprScale = 1;
function applyGfx() {
  const dpr = window.devicePixelRatio || 1;
  const caps = isTouch ? { low: 0.75, med: 1, high: 1.5 } : { low: 1, med: 1.5, high: 2 };
  renderer.setPixelRatio(Math.max(0.5, Math.min(dpr, caps[S.gfx] || 1) * dprScale));
}
applyGfx();
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
{
  const g = document.createElement('canvas'); g.width = 4; g.height = 256;
  const x = g.getContext('2d'); const gr = x.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#5d6a86'); gr.addColorStop(0.55, '#b98a63'); gr.addColorStop(1, '#d9a56f');
  x.fillStyle = gr; x.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(g); tex.colorSpace = THREE.SRGBColorSpace; scene.background = tex;
}
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
if ('environmentIntensity' in scene) scene.environmentIntensity = 0.85;
const hemi = new THREE.HemisphereLight(0xffe6c0, 0x3a2c20, 0.7); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd7a0, 2.2); sun.position.set(-120, 200, 80); scene.add(sun); scene.add(sun.target);

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 6000);
const viewOff = { x: 0, y: 0 };     // fraction of the screen the picture is shifted left / up
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  if (viewOff.x || viewOff.y) camera.setViewOffset(w, h, w * viewOff.x, h * viewOff.y, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
function setViewOffset(x, y = 0) { if (viewOff.x === x && viewOff.y === y) return; viewOff.x = x; viewOff.y = y; resize(); }
window.addEventListener('resize', resize); resize();

/* ============================== loading ============================== */
const gltfLoader = new GLTFLoader();
function loadGLB(url, onProgress) {
  return new Promise((res, rej) => {
    gltfLoader.load(url, res, (xhr) => {
      if (onProgress) onProgress(xhr.lengthComputable ? clamp(xhr.loaded / xhr.total, 0, 1) : 0.5);
    }, (e) => rej(new Error('Could not load ' + url + ' (' + (e && e.message || e) + ')')));
  });
}
function setLoading(p, text) { $('loadbar').style.width = (p * 100).toFixed(0) + '%'; if (text) $('loadtext').textContent = text; }

/* ============================== world: track, map, garage ============================== */
let track, mapRoot, garageRoot;
function prepMap(gltf) {
  mapRoot = gltf.scene;
  mapRoot.traverse((o) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) { m.toneMapped = false; if (m.map) m.map.anisotropy = 4; }
    }
    o.matrixAutoUpdate = false; o.updateMatrix();
  });
  mapRoot.visible = false; scene.add(mapRoot);
}
function prepGarage(gltf) {
  garageRoot = gltf.scene;
  garageRoot.traverse((o) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) { m.side = THREE.DoubleSide; if (m.envMapIntensity !== undefined) m.envMapIntensity = 0.8; }
    }
  });
  scene.add(garageRoot);
}
function fallbackGarage() {                                   // if the garage model is missing
  garageRoot = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x5b6168, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, GZ); garageRoot.add(floor); scene.add(garageRoot);
}
const garageLight = new THREE.PointLight(0xfff2dd, 40, 30, 1.6); garageLight.position.set(0, 3.0, GZ); scene.add(garageLight);
function showWorld(drive) {
  if (mapRoot) mapRoot.visible = drive;
  if (garageRoot) garageRoot.visible = !drive;
  garageLight.visible = !drive; hemi.intensity = drive ? 0.7 : 0.9;
  if (typeof coinMesh !== 'undefined' && coinMesh) coinMesh.visible = drive;
  if (startLine) startLine.visible = drive;
}
let startLine = null;
function prepStartLine(gltf) {
  if (!track) return;
  const root = gltf.scene; root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), sz = box.getSize(new THREE.Vector3());
  const k = (track.hw[0] * 2 + 2) / sz.x;                         // gantry as wide as the road
  root.traverse((o) => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.side = THREE.DoubleSide; m.toneMapped = false; } } });
  const g = new THREE.Group(); g.add(root);
  root.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2); g.scale.setScalar(k);
  const p = track.pose(0, 0); g.position.set(p.x, track.heightAt(p.x, p.z, 0), p.z); g.rotation.y = p.yaw;
  g.visible = false; scene.add(g); startLine = g;
}

/* ============================== cars + wheels ============================== */
const carCache = {};
let carGroup = null;
const shadowTex = (() => {
  const g = document.createElement('canvas'); g.width = g.height = 64;
  const x = g.getContext('2d'); const gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(g);
})();
const glowTex = (() => {
  const g = document.createElement('canvas'); g.width = g.height = 64;
  const x = g.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(g);
})();

const WHEELISH = /tire|tyre|rim|wheel|disc|brake|break|hub|alloy|spoke|rezin|dvorn/i;
const TIREISH = /tire|tyre|rezin/i;
const NOTWHEEL = /caliper|window|glass|light|lamp|logo|badge|mirror|mirrior|plate|number/i;
const matName = (m) => { const t = m.material; return Array.isArray(t) ? t.map((x) => x.name).join(' ') : (t && t.name) || ''; };
const fullName = (m) => m.name + ' ' + (m.parent ? m.parent.name : '') + ' ' + matName(m);

/** Finds the four wheels (by tyre geometry), splits wheel triangles out of the car meshes and
 *  puts them in spin/steer pivots. Works in the raw model space, before scaling. Returns null if unsure. */
function setupWheels(root, yaw) {
  root.updateMatrixWorld(true);
  const f = new THREE.Vector3(-Math.sin(yaw), 0, Math.cos(yaw));     // car front, in raw model space
  const l = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));      // car left
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && o.geometry && o.geometry.attributes.position && !(o.geometry.groups && o.geometry.groups.length > 1)) meshes.push(o); });
  const all = new THREE.Box3().setFromObject(root); const ctr = all.getCenter(new THREE.Vector3()); const asz = all.getSize(new THREE.Vector3());
  const carLen = Math.max(asz.x, asz.z);
  let cand = meshes.filter((m) => TIREISH.test(fullName(m)));
  if (!cand.length) cand = meshes.filter((m) => /wheel/i.test(fullName(m)) && !NOTWHEEL.test(fullName(m)));
  if (!cand.length) return null;
  const boxes = [0, 1, 2, 3].map(() => new THREE.Box3()); const cnt = [0, 0, 0, 0];
  const v = new THREE.Vector3();
  for (const m of cand) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const dl = (v.x - ctr.x) * l.x + (v.z - ctr.z) * l.z, df = (v.x - ctr.x) * f.x + (v.z - ctr.z) * f.z;
      const k = (dl > 0 ? 1 : 0) + (df > 0 ? 2 : 0); boxes[k].expandByPoint(v); cnt[k]++;
    }
  }
  const wheels = [];
  for (let k = 0; k < 4; k++) {
    if (cnt[k] < 20) return null;
    const sz = boxes[k].getSize(new THREE.Vector3()); const c = boxes[k].getCenter(new THREE.Vector3());
    const D = sz.y, ratio = D / carLen;
    if (ratio < 0.09 || ratio > 0.32) return null;
    const R = D / 2, lat = Math.abs(sz.x * l.x + sz.z * l.z), lenE = Math.abs(sz.x * f.x + sz.z * f.z);
    if (Math.abs(lenE - D) > 0.3 * D || lat > 0.85 * D) return null;
    wheels.push({ c, R, R2: (R * 1.12) * (R * 1.12), hl: lat * 0.5 + R * 0.3, left: (k & 1) === 1, front: (k & 2) === 2 });
  }
  const objs = wheels.map((w) => {
    const steer = new THREE.Group(), spin = new THREE.Group();
    steer.position.copy(w.c); steer.add(spin); root.add(steer);
    return { steer, spin, front: w.front, left: w.left, Rraw: w.R, ang: 0 };
  });
  const parts = meshes.filter((m) => { const n = fullName(m); return WHEELISH.test(n) && !NOTWHEEL.test(n); });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c3 = new THREE.Vector3(), cen = new THREE.Vector3();
  for (const m of parts) {
    const g = m.geometry, pos = g.attributes.position, idx = g.index ? g.index.array : null;
    const triN = idx ? idx.length / 3 : pos.count / 3; const mw = m.matrixWorld;
    const buckets = [[], [], [], []], rest = [];
    for (let t = 0; t < triN; t++) {
      const i0 = idx ? idx[3 * t] : 3 * t, i1 = idx ? idx[3 * t + 1] : 3 * t + 1, i2 = idx ? idx[3 * t + 2] : 3 * t + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(mw); b.fromBufferAttribute(pos, i1).applyMatrix4(mw); c3.fromBufferAttribute(pos, i2).applyMatrix4(mw);
      cen.copy(a).add(b).add(c3).multiplyScalar(1 / 3);
      let hit = -1;
      for (let k = 0; k < 4; k++) {
        const w = wheels[k]; const dx = cen.x - w.c.x, dy = cen.y - w.c.y, dz = cen.z - w.c.z;
        const dl = dx * l.x + dz * l.z, df = dx * f.x + dz * f.z;
        if (dy * dy + df * df <= w.R2 && Math.abs(dl) <= w.hl) { hit = k; break; }
      }
      (hit < 0 ? rest : buckets[hit]).push(i0, i1, i2);
    }
    const moved = buckets[0].length + buckets[1].length + buckets[2].length + buckets[3].length;
    if (!moved) continue;
    const mk = (arr) => {
      const ng = new THREE.BufferGeometry();
      for (const name in g.attributes) ng.setAttribute(name, g.attributes[name]);
      ng.setIndex(new THREE.BufferAttribute(pos.count > 65535 ? new Uint32Array(arr) : new Uint16Array(arr), 1));
      return ng;
    };
    for (let k = 0; k < 4; k++) {
      if (!buckets[k].length) continue;
      const nm = new THREE.Mesh(mk(buckets[k]), m.material); nm.frustumCulled = false;
      mw.decompose(nm.position, nm.quaternion, nm.scale); nm.position.sub(wheels[k].c);
      objs[k].spin.add(nm);
    }
    if (rest.length) { m.geometry = mk(rest); } else { m.visible = false; }
  }
  return { list: objs, axis: new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), f).normalize() };
}

function prepareCar(gltf, spec) {
  const root = gltf.scene;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.38); m.depthWrite = false; }
      if (m.envMapIntensity !== undefined) m.envMapIntensity = 1.0;
    }
  });
  let wheelData = null;
  try { wheelData = setupWheels(root, spec.model.yaw || 0); } catch (e) { console.warn('wheel setup failed for', spec.name, e); wheelData = null; }
  const inner = new THREE.Group(); inner.add(root);
  inner.rotation.y = spec.model.yaw || 0;
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const L = Math.max(size.x, size.z) || 1;
  let sc = (spec.len / L) * (spec.model.scaleMul || 1);
  if (!isFinite(sc) || L < 1e-4) sc = 1;
  inner.scale.setScalar(sc);
  inner.position.set(-ctr.x * sc, -box.min.y * sc + (spec.model.yOffset || 0), -ctr.z * sc);
  inner.updateMatrix();
  const group = new THREE.Group(); group.rotation.order = 'YXZ'; group.add(inner);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(spec.len * 1.35, spec.len * 0.72),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.04; group.add(shadow);
  const sz = { x: size.x * sc, y: size.y * sc, z: size.z * sc };
  group.userData.size = sz;
  if (wheelData) {
    for (const w of wheelData.list) {
      w.R = w.Rraw * sc;
      w.pos = new THREE.Vector3().copy(w.steer.position).applyMatrix4(inner.matrix);   // wheel centre in car space
    }
    group.userData.wheels = wheelData;
  }
  // head / tail light glow sprites (only visible while driving)
  const lights = new THREE.Group(); lights.visible = false;
  const mkSprite = (color, x, y, z, s) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    sp.position.set(x, y, z); sp.scale.set(s, s, 1); lights.add(sp); return sp;
  };
  const hx = sz.x * 0.33, hy = sz.y * 0.42, hz = sz.z * 0.5;
  group.userData.head = [mkSprite(0xfff1c8, hx, hy, hz, 0.9), mkSprite(0xfff1c8, -hx, hy, hz, 0.9)];
  group.userData.tail = [mkSprite(0xff2418, hx, hy, -hz, 0.55), mkSprite(0xff2418, -hx, hy, -hz, 0.55)];
  group.add(lights); group.userData.lights = lights;
  const flame = new THREE.Group(); flame.visible = false; group.userData.flameSprites = [];
  for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: k === 0 ? 0xdff3ff : 0x2f8cff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    sp.position.set(sx * sz.x * 0.2, sz.y * 0.3, -sz.z * 0.5 - 0.05 - k * 0.42); sp.userData.base = 1.0 - k * 0.14;
    flame.add(sp); group.userData.flameSprites.push(sp);
  }
  group.add(flame); group.userData.flame = flame;
  return group;
}

const lru = [];
function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) { for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } m.dispose(); }
  });
}
function touchCar(key) {
  const i = lru.indexOf(key); if (i >= 0) lru.splice(i, 1); lru.push(key);
  while (lru.length > 5) {                                        // keep at most 5 car models in memory
    const k = lru.find((x) => carCache[x] && x !== S.car && carCache[x] !== carGroup && !(remote && remote.group === carCache[x]) && !carPromises[x] && x !== shownKey());
    if (!k) break;
    disposeGroup(carCache[k]); delete carCache[k]; lru.splice(lru.indexOf(k), 1);
  }
}
const shownKey = () => (typeof AVAILABLE_ALL !== 'undefined' ? AVAILABLE_ALL[shIdx] : null);
const carPromises = {};
async function ensureCar(id, onProgress, key = id) {
  if (carCache[key]) { touchCar(key); return carCache[key]; }
  if (carPromises[key]) return carPromises[key];
  const spec = CARS[id];
  carPromises[key] = (async () => {
    const gltf = await loadGLB(spec.file, onProgress);
    carCache[key] = prepareCar(gltf, spec); touchCar(key);
    return carCache[key];
  })();
  try { return await carPromises[key]; } finally { delete carPromises[key]; }
}
function showCar(group) { if (carGroup === group) return; if (carGroup) scene.remove(carGroup); carGroup = group; scene.add(carGroup); }
function setFlame(g, on) {
  const f = g && g.userData.flame; if (!f) return; f.visible = on; if (!on) return;
  for (const sp of g.userData.flameSprites) { const sc = sp.userData.base * (0.8 + Math.random() * 0.5) * 1.25; sp.scale.set(sc, sc, 1); }
}
function animateWheels(g, vl, steer, dt) {
  const wd = g.userData.wheels; if (!wd) return;
  const st = steer * 0.55 / (1 + Math.abs(vl) / 30);
  for (const w of wd.list) {
    w.ang += (vl * dt) / Math.max(w.R, 0.1);
    w.spin.quaternion.setFromAxisAngle(wd.axis, w.ang);
    w.steer.rotation.y = w.front ? st : 0;
  }
}

/* ============================== effects: tyre smoke ============================== */
const smokeTex = (() => {
  const g = document.createElement('canvas'); g.width = g.height = 64;
  const x = g.getContext('2d'); const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(235,235,235,.85)'); gr.addColorStop(0.5, 'rgba(210,210,210,.35)'); gr.addColorStop(1, 'rgba(200,200,200,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(g);
})();
const smoke = [];
for (let i = 0; i < 90; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }));
  sp.visible = false; sp.userData = { life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1 };
  scene.add(sp); smoke.push(sp);
}
let smokeI = 0, smokeAcc = 0;
function emitSmoke(x, y, z, vx, vz, amt) {
  const sp = smoke[smokeI]; smokeI = (smokeI + 1) % smoke.length;
  const u = sp.userData; u.life = 0; u.max = 0.7 + Math.random() * 0.7; u.s0 = 0.5 + amt * 0.6;
  u.vx = vx * 0.25 + (Math.random() - 0.5) * 0.8; u.vz = vz * 0.25 + (Math.random() - 0.5) * 0.8; u.vy = 0.5 + Math.random() * 0.8;
  sp.position.set(x + (Math.random() - 0.5) * 0.3, y + 0.15, z + (Math.random() - 0.5) * 0.3); sp.visible = true; sp.material.opacity = 0.5;
}
const _wp = new THREE.Vector3();
function updateSmoke(dt, p, g) {
  if (p && g && S.smoke) {
    const wd = g.userData.wheels;
    const sliding = p.slip > 4.2 && p.speed > 4;
    const hbSlide = p.handbrakeOn && p.speed > 8;
    const hardBrake = p.braking > 0.8 && p.speed > 16;
    const spinUp = p.throttle > 0.9 && p.speed < 7 && p.speed > 0.5;
    const amt = sliding ? clamp((p.slip - 3) / 9, 0.3, 1) : (hbSlide || hardBrake) ? 0.6 : spinUp ? 0.4 : 0;
    if (amt > 0) {
      smokeAcc += dt * (22 + amt * 40);
      while (smokeAcc >= 1) {
        smokeAcc -= 1;
        const rears = wd ? wd.list.filter((w) => !w.front) : null;
        const w = rears ? rears[(Math.random() * rears.length) | 0] : null;
        if (w) _wp.copy(w.pos); else _wp.set((Math.random() < 0.5 ? -1 : 1) * 0.8, 0, -g.userData.size.z * 0.3);
        _wp.y = Math.max(0, _wp.y - (w ? w.R : 0.3));
        g.localToWorld(_wp);
        emitSmoke(_wp.x, _wp.y, _wp.z, p.vx, p.vz, amt);
      }
    }
  }
  for (const sp of smoke) {
    if (!sp.visible) continue; const u = sp.userData; u.life += dt;
    if (u.life >= u.max) { sp.visible = false; continue; }
    const t = u.life / u.max;
    sp.position.x += u.vx * dt; sp.position.y += u.vy * dt; sp.position.z += u.vz * dt;
    const s = u.s0 * (1 + t * 3.2); sp.scale.set(s, s, 1); sp.material.opacity = 0.5 * (1 - t);
  }
}
function clearSmoke() { for (const sp of smoke) sp.visible = false; }

/* ============================== coins on the road ============================== */
let coinGeo = null, coinMat = null, coinMesh = null, coinPts = [], coinSpin = 0, coinRun = 0;
const _cM = new THREE.Matrix4(), _cQ = new THREE.Quaternion(), _cS = new THREE.Vector3(1, 1, 1), _cP = new THREE.Vector3(), _cE = new THREE.Euler(), _cZ = new THREE.Matrix4().makeScale(0, 0, 0);
function prepCoin(gltf) {
  const root = gltf.scene; root.updateMatrixWorld(true);
  let m = null; root.traverse((o) => { if (!m && o.isMesh) m = o; });
  if (!m) return;
  const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); g.computeBoundingBox();
  const bb = g.boundingBox, c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  const ax = [sz.x, sz.y, sz.z], ti = ax.indexOf(Math.min(...ax)), diam = Math.max(...ax);
  const n = new THREE.Vector3(); n.setComponent(ti, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(1, 0, 0)));   // coin face looks sideways, spins around Y
  const k = 1.15 / diam; g.scale(k, k, k);
  coinGeo = g;
  coinMat = new THREE.MeshStandardMaterial({ color: 0xffc21a, metalness: 0.85, roughness: 0.28, emissive: 0x7a5200, emissiveIntensity: 0.7 });
}
function idxAt(d) { let lo = 0, hi = track.n - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (track.s[mid] <= d) lo = mid; else hi = mid - 1; } return lo; }
function buildCoins() {
  if (!coinGeo || !track) return;
  if (coinMesh) { scene.remove(coinMesh); coinMesh.dispose(); coinMesh = null; }
  coinPts = [];
  const lats = [0, 2.6, -2.6, 1.4, -1.4];
  for (let s = 70, gI = 0; s < track.length - 40; s += 95, gI++) {
    const lat = lats[gI % lats.length];
    for (let k = 0; k < 5; k++) {
      const i = idxAt(s + k * 7), p = track.pose(i, lat);
      coinPts.push({ x: p.x, z: p.z, y: track.heightAt(p.x, p.z, i) + 0.95, a: (gI * 5 + k) * 0.7, got: false });
    }
  }
  coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, coinPts.length); coinMesh.frustumCulled = false; coinMesh.visible = false;
  resetCoins(); scene.add(coinMesh);
}
function resetCoins() {
  if (!coinMesh) return;
  coinPts.forEach((c, i) => { c.got = false; _cP.set(c.x, c.y, c.z); _cQ.identity(); _cM.compose(_cP, _cQ, _cS); coinMesh.setMatrixAt(i, _cM); });
  coinMesh.instanceMatrix.needsUpdate = true;
}
function updateCoins(dt, px, py, pz) {
  if (!coinMesh) return;
  coinSpin += dt * 3.2; let changed = false;
  for (let i = 0; i < coinPts.length; i++) {
    const c = coinPts[i]; if (c.got) continue;
    const dx = c.x - px, dz = c.z - pz, d2 = dx * dx + dz * dz;
    if (d2 < 6 && Math.abs(c.y - py - 0.9) < 2.4) {
      c.got = true; coinMesh.setMatrixAt(i, _cZ); changed = true;
      S.coins += 10; coinRun += 10; sound.coin(); const h = document.querySelector('.hcoins'); h.classList.remove('bump'); void h.offsetWidth; h.classList.add('bump');
      continue;
    }
    if (d2 < 22500) { _cE.set(0, coinSpin + c.a, 0); _cQ.setFromEuler(_cE); _cP.set(c.x, c.y, c.z); _cM.compose(_cP, _cQ, _cS); coinMesh.setMatrixAt(i, _cM); changed = true; }
  }
  if (changed) coinMesh.instanceMatrix.needsUpdate = true;
}

/* ============================== nitro ============================== */
const NITRO_DUR = 4, NITRO_COOL = 14;
const nitro = { st: 'ready', t: 0 };              // ready -> active (4 s) -> cool (14 s) -> ready
function nitroPress() {
  if (state !== 'drive' || paused || !phys || nitro.st !== 'ready') return;
  if (race && race.phase !== 'go') return;
  nitro.st = 'active'; nitro.t = NITRO_DUR; toast('NITRO!', 1);
}
function nitroTick(dt, frozen) {
  if (frozen || nitro.st === 'ready') return;
  nitro.t -= dt;
  if (nitro.t <= 0) {
    if (nitro.st === 'active') { nitro.st = 'cool'; nitro.t = NITRO_COOL; }
    else { nitro.st = 'ready'; nitro.t = 0; toast('Nitro ready', 1.2); }
  }
}
function nitroProgress() { return nitro.st === 'ready' ? 1 : nitro.st === 'active' ? nitro.t / NITRO_DUR : 1 - nitro.t / NITRO_COOL; }

/* ============================== input ============================== */
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, hb: false, wheel: 0 };
const gy = { on: false, steer: 0, ready: false };
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (state === 'drive') {
    if (e.code === 'KeyR') resetCar();
    if (e.code === 'KeyC') cycleCamera();
    if (e.code === 'KeyL') cycleLight();
    if (e.code === 'KeyT') toggleTc();
    if (e.code === 'KeyN' || e.code === 'ShiftLeft') nitroPress();
    if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
  }
  if (e.code === 'KeyM') { S.sound = !S.sound; save('sound'); applySound(); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'drive' && !paused && !(race && race.active)) togglePause(); });

function bindHold(id, key) {
  const el = $(id); if (!el) return;
  const on = (e) => { e.preventDefault(); touch[key] = true; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (_) { /* */ } };
  const off = (e) => { e.preventDefault(); touch[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on); el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
}
$('tNitro').addEventListener('pointerdown', (e) => { e.preventDefault(); nitroPress(); });
bindHold('tLeft', 'left'); bindHold('tRight', 'right'); bindHold('tGas', 'gas'); bindHold('tBrake', 'brake'); bindHold('tHb', 'hb');

// steering wheel (drag to rotate, springs back to centre)
let wheelPtr = null, wheelAng = 0, wheelLast = 0;
{
  const el = $('tWheel');
  const angOf = (e) => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (wheelPtr !== null) return; wheelPtr = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch (_) { /* */ } wheelLast = angOf(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId !== wheelPtr) return; const a = angOf(e); wheelAng = clamp(wheelAng + wrapAngle(a - wheelLast), -2.0, 2.0); wheelLast = a; });
  const up = (e) => { if (e.pointerId === wheelPtr) wheelPtr = null; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
}
// gyro steering (tilt the phone like a steering wheel)
const _q = new THREE.Quaternion(), _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), _q0 = new THREE.Quaternion(), _eu = new THREE.Euler(), _zee = new THREE.Vector3(0, 0, 1), _rt = new THREE.Vector3();
function onOrient(ev) {
  if (ev.beta === null || ev.beta === undefined) return;
  const d = Math.PI / 180;
  _eu.set(ev.beta * d, (ev.alpha || 0) * d, -(ev.gamma || 0) * d, 'YXZ'); _q.setFromEuler(_eu); _q.multiply(_q1);
  const ang = (screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : (window.orientation || 0)) * d;
  _q.multiply(_q0.setFromAxisAngle(_zee, -ang));
  _rt.set(1, 0, 0).applyQuaternion(_q);
  const roll = Math.asin(clamp(_rt.y, -1, 1));                    // + = tilted counter-clockwise = steer left
  let s = clamp(roll / 0.55, -1, 1); if (Math.abs(s) < 0.04) s = 0;
  gy.steer += (s - gy.steer) * 0.35; gy.ready = true;
}
async function enableGyro() {
  if (gy.on) return true;
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') { toast('Gyro permission denied', 2); return false; }
    }
    window.addEventListener('deviceorientation', onOrient); gy.on = true; return true;
  } catch (e) { toast('Gyro not available', 2); return false; }
}

function readInput(dt = 0.016) {
  let steer = 0, throttle = 0, brake = 0, hb = false, analog = false;
  if (keys.ArrowLeft || keys.KeyA || touch.left) steer += 1;
  if (keys.ArrowRight || keys.KeyD || touch.right) steer -= 1;
  readInput._w = (readInput._w || 0) + (wheelAng - (readInput._w || 0)) * Math.min(1, dt * 22);
  if (S.control === 'wheel' && Math.abs(readInput._w) > 0.02) { steer = clamp(-readInput._w / 1.3, -1, 1); analog = true; }
  if (S.control === 'gyro' && gy.ready && steer === 0) { steer = gy.steer; analog = true; }
  if (keys.ArrowUp || keys.KeyW || touch.gas) throttle = 1;
  if (keys.ArrowDown || keys.KeyS || touch.brake) brake = 1;
  if (keys.Space || touch.hb) hb = true;
  const gp = (navigator.getGamepads && navigator.getGamepads()[0]) || null;
  if (gp) {
    const ax = gp.axes[0] || 0; if (Math.abs(ax) > 0.12) { steer = -ax; analog = true; }
    const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
    if (rt > 0.05) throttle = Math.max(throttle, rt);
    if (lt > 0.05) brake = Math.max(brake, lt);
    if (gp.buttons[0] && gp.buttons[0].pressed) hb = true;
    if (gp.buttons[3] && gp.buttons[3].pressed && !readInput._y) { cycleCamera(); } readInput._y = gp.buttons[3] && gp.buttons[3].pressed;
    if (gp.buttons[2] && gp.buttons[2].pressed && !readInput._x) { resetCar(); } readInput._x = gp.buttons[2] && gp.buttons[2].pressed;
  }
  const sm = readInput._sm || (readInput._sm = { thr: 0, brk: 0 });
  sm.thr += clamp(throttle - sm.thr, -dt * 10, dt * 6); sm.brk += clamp(brake - sm.brk, -dt * 12, dt * 8);
  return { steer, throttle: sm.thr, brake: sm.brk, handbrake: hb, tc: tcOn, analog, nitro: false };
}
function applyTouchLayout() {
  const t = $('touch'); t.classList.remove('lay-buttons', 'lay-wheel', 'lay-gyro'); t.classList.add('lay-' + S.control);
  if (S.control === 'gyro' && !(typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function')) enableGyro();
}

/* ============================== music ============================== */
const music = {
  els: {}, cur: null, want: null, duck: 1, unlocked: false,
  el(n) {
    if (!this.els[n]) { const a = new Audio('assets/music_' + n + '.mp3'); a.loop = true; a.preload = 'auto'; a.volume = 0; a.addEventListener('error', () => { a.dead = true; }); this.els[n] = a; }
    return this.els[n];
  },
  set(n) { this.want = n; this.sync(); },
  sync() {
    const name = S.music && !document.hidden ? this.want : null;
    if (name && name !== this.cur) { const a = this.el(name); if (!a.dead && this.unlocked) a.play().catch(() => {}); }
    this.cur = name;
  },
  unlock() {
    if (this.unlocked) return; this.unlocked = true;
    if (this.cur) { const a = this.el(this.cur); if (!a.dead) a.play().catch(() => {}); }
  },
  tick() {
    for (const n in this.els) {
      const a = this.els[n], base = n === 'race' ? 0.38 : 0.55, target = n === this.cur ? base * this.duck : 0;
      const v = clamp(a.volume + clamp(target - a.volume, -0.04, 0.03), 0, 1);
      a.volume = v;
      if (n !== this.cur && v <= 0.003 && !a.paused) a.pause();
      if (n === this.cur && a.paused && this.unlocked && !a.dead) a.play().catch(() => {});
    }
  },
};
setInterval(() => music.tick(), 80);
window.addEventListener('pointerdown', () => music.unlock(), true);
window.addEventListener('keydown', () => music.unlock(), true);
document.addEventListener('visibilitychange', () => music.sync());

/* ============================== sound ============================== */
const sound = {
  ctx: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = S.sound ? 0.22 : 0; this.master.connect(ctx.destination);
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 800;
    this.eg = ctx.createGain(); this.eg.gain.value = 0;
    this.g2 = ctx.createGain(); this.g2.gain.value = 0.35;
    this.o1.connect(this.lp); this.o2.connect(this.g2); this.g2.connect(this.lp); this.lp.connect(this.eg); this.eg.connect(this.master);
    this.o1.start(); this.o2.start();
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const mk = (freq, q) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0; s.connect(bp); bp.connect(g); g.connect(this.master); s.start(); return { g, bp };
    };
    this.tire = mk(1500, 1.2); this.wind = mk(500, 0.4); this.thud = mk(180, 0.8);
  },
  coin() {
    if (!this.ctx || !S.sound) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(900, t); o.frequency.setValueAtTime(1350, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g); g.connect(this.ctx.destination); o.start(t); o.stop(t + 0.26);
  },
  update(on, rpm, throttle, slip, speed, hit) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, f = (rpm / 60) * 2;
    this.o1.frequency.setTargetAtTime(f, t, 0.03); this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.lp.frequency.setTargetAtTime(500 + throttle * 1300 + rpm * 0.18, t, 0.05);
    this.eg.gain.setTargetAtTime(on ? 0.35 + 0.5 * throttle : 0, t, 0.06);
    this.tire.g.gain.setTargetAtTime(on ? clamp((slip - 2.5) / 9, 0, 1) * 0.5 : 0, t, 0.05);
    this.wind.g.gain.setTargetAtTime(on ? clamp(speed / 90, 0, 1) * 0.18 : 0, t, 0.1);
    this.thud.g.gain.setTargetAtTime(on ? hit * 1.3 : 0, t, 0.02);
  },
};
function applySound() { if (sound.master) sound.master.gain.value = S.sound ? 0.22 : 0; }

/* ============================== HUD / minimap ============================== */
const mm = $('minimap'), mmc = mm.getContext('2d');
let mmPath = null;
function buildMinimap() {
  mmPath = new Path2D();
  const stp = Math.max(1, Math.floor(track.n / 260));
  for (let i = 0; i <= track.n; i += stp) { const k = i % track.n; i ? mmPath.lineTo(track.x[k], track.z[k]) : mmPath.moveTo(track.x[k], track.z[k]); }
  mmPath.lineTo(track.x[0], track.z[0]);
}
const MM_R = 170;
function drawMinimap(p, opp) {
  mmc.setTransform(1, 0, 0, 1, 0, 0); mmc.clearRect(0, 0, mm.width, mm.height);
  const half = mm.width / 2, s = half / MM_R;
  mmc.translate(half, half); mmc.rotate(p.yaw + Math.PI); mmc.scale(s, s); mmc.translate(-p.x, -p.z);
  mmc.lineJoin = 'round'; mmc.lineCap = 'round';
  mmc.strokeStyle = 'rgba(0,0,0,.55)'; mmc.lineWidth = 10 / s; mmc.stroke(mmPath);
  mmc.strokeStyle = '#d9dee6'; mmc.lineWidth = 5 / s; mmc.stroke(mmPath);
  mmc.fillStyle = '#ff3b30'; mmc.beginPath(); mmc.arc(track.x[0], track.z[0], 9 / s, 0, 7); mmc.fill();
  if (opp) { mmc.fillStyle = '#3df07a'; mmc.strokeStyle = '#000'; mmc.lineWidth = 3 / s; mmc.beginPath(); mmc.arc(opp.x, opp.z, 11 / s, 0, 7); mmc.fill(); mmc.stroke(); }
  mmc.setTransform(1, 0, 0, 1, 0, 0); mmc.translate(half, half);
  mmc.fillStyle = '#fff'; mmc.strokeStyle = '#000'; mmc.lineWidth = 3;
  mmc.beginPath(); mmc.moveTo(0, -22); mmc.lineTo(15, 16); mmc.lineTo(0, 8); mmc.lineTo(-15, 16); mmc.closePath(); mmc.fill(); mmc.stroke();
}
const hud = { speed: $('speed'), gear: $('gear'), lap: $('lap'), time: $('time'), best: $('best'), last: $('last'), wrong: $('wrong'), toast: $('toast'), unit: $('unit') };
let toastT = 0;
function toast(msg, sec = 2.2) { hud.toast.textContent = msg; hud.toast.style.opacity = 1; toastT = sec; }
let hudAcc = 0, hudTick = 0;
function updateHud(dt, p) {
  toastT -= dt; if (toastT <= 0) hud.toast.style.opacity = 0;
  hudAcc += dt; if (hudAcc < 0.05) return; hudAcc = 0;
  const v = S.units === 'mph' ? p.speed * 2.23694 : p.speed * 3.6;
  hud.speed.textContent = String(Math.round(v)).padStart(3, '0');
  hud.unit.textContent = S.units === 'mph' ? 'MPH' : 'KM/H';
  hud.gear.textContent = p.gear < 0 ? 'R' : (p.speed < 0.5 && p.throttle === 0 ? 'N' : p.gear);
  hud.lap.textContent = race && race.active ? `LAP ${Math.min(p.lap + 1, RACE_LAPS)}/${RACE_LAPS}` : 'LAP ' + (p.lap + 1);
  hud.time.textContent = fmtTime(p.lapTime);
  hud.best.textContent = fmtTime(p.bestTime); hud.last.textContent = fmtTime(p.lastTime);
  hud.wrong.style.display = p.wrongWay ? 'block' : 'none';
  const nb = $('tNitro'); nb.style.setProperty('--p', nitroProgress().toFixed(3)); nb.classList.toggle('rdy', nitro.st === 'ready'); nb.classList.toggle('on', nitro.st === 'active');
  $('hcoinN').textContent = S.coins;
  if ((hudTick++ & 1) === 0) drawMinimap(p, remote && remote.group ? remote.cur : null);
}

/* ============================== game state ============================== */
let state = 'loading';          // loading | home | showroom | settings | drive
let prevState = 'home';
let phys = null, paused = false, tcOn = true, lightMode = 0;      // lightMode 0 = AUTO, 1 = ON, 2 = OFF
let camMode = 0, camYaw = 0, camInit = false, camInitLook = false;
let race = null, remote = null;
const AVAILABLE_ALL = Object.keys(CARS);
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camLookS = new THREE.Vector3(), _cf = new THREE.Vector3(), _cw = new THREE.Vector3();
const CAM_NAMES = ['Chase', 'Door', 'Bonnet'];
let xpSave = 0;

function cycleCamera() { camMode = (camMode + 1) % 3; toast('Camera: ' + CAM_NAMES[camMode], 1.2); camInit = false; }
function cycleLight() { lightMode = (lightMode + 1) % 3; $('lightTxt').textContent = ['AUTO', 'ON', 'OFF'][lightMode]; $('bLight').classList.toggle('act', lightMode !== 2); }
function toggleTc() { tcOn = !tcOn; $('bTc').classList.toggle('act', tcOn); toast('Traction control ' + (tcOn ? 'ON' : 'OFF'), 1.2); }
function resetCar() { if (!phys || (race && race.phase !== 'go')) return; phys.respawn(); toast('Back on track', 1.2); }

function placeCarGroup(p) { carGroup.position.set(p.x, p.y + (p.fh || 0), p.z); carGroup.rotation.set(-p.pitch, p.yaw, p.roll + (p.fr || 0)); }
function setOv(id, on) { $(id).classList.toggle('on', !!on); }

/* ============================== screens ============================== */
function setState(s) {
  if (s === 'settings') prevState = state === 'settings' ? prevState : state;
  state = s;
  for (const id of ['home', 'showroom', 'settings']) $(id).classList.toggle('on', id === s);
  $('hudwrap').style.display = s === 'drive' ? 'block' : 'none';
  $('touch').style.display = s === 'drive' && isTouch ? 'block' : 'none';
  showWorld(s === 'drive');
  if (s === 'showroom') setViewOffset(0.13, 0.0); else if (s === 'drive') setViewOffset(0, 0); else setViewOffset(0, 0.075);
  const inGarage = s === 'home' || s === 'showroom' || s === 'settings';
  $('friends').classList.toggle('on', friendsOpen && s === 'home');
  $('roombar').classList.toggle('on', inGarage && !!net.room);
  if (!inGarage) { gc.vaz = 0; }
  music.set(s === 'drive' ? 'race' : s === 'loading' ? null : 'home');
}
let friendsOpen = false;

function level() { return Math.floor(S.xp / 180) + 1; }
function refreshHome() {
  $('coinNum').textContent = S.coins;
  const into = S.xp % 180; $('lvlNum').textContent = level(); $('xpTxt').textContent = Math.floor(into) + '/180';
  $('lvlRing').style.setProperty('--p', (into / 180 * 100).toFixed(1) + '%');
  const today = new Date().toDateString(), got = S.daily === today;
  $('dailyBig').textContent = got ? 'claimed' : 'reward'; $('dailySub').textContent = got ? 'Come back tomorrow' : 'Free reward every day'; $('dailyBtn').textContent = got ? 'Done' : '+300';
  $('carsCount').textContent = `Cars: ${AVAILABLE_ALL.length}/${AVAILABLE_ALL.length}`;
  $('cardDaily').classList.toggle('img', got);
  const b = S.best[S.car]; $('bestHome').textContent = 'Best lap: ' + fmtTime(b);
}

/* ---------- garage camera & orbit ---------- */
const gc = { az: -0.65, el: 0.17, dist: 5.0, vaz: 0, idle: 0 };
const pointers = new Map(); const ptr = { down: false, sx: 0, sy: 0, t: 0, moved: 0, lt: 0, pinch: 0 };
const garageState = () => state === 'home' || state === 'showroom';
const orbit = { yaw: 0, pitch: 0, hold: 0, id: null, x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => {
  if (state === 'drive') {
    if (orbit.id === null) { orbit.id = e.pointerId; orbit.x = e.clientX; orbit.y = e.clientY; try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* */ } }
    return;
  }
  if (!garageState()) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); ptr.down = true; ptr.sx = e.clientX; ptr.sy = e.clientY; ptr.t = performance.now(); ptr.lt = ptr.t; ptr.moved = 0; gc.idle = 0; gc.vaz = 0;
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; ptr.pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* */ }
});
canvas.addEventListener('pointermove', (e) => {
  if (state === 'drive') {
    if (e.pointerId === orbit.id) { orbit.yaw -= (e.clientX - orbit.x) * 0.008; orbit.pitch = clamp(orbit.pitch + (e.clientY - orbit.y) * 0.004, -0.15, 0.8); orbit.x = e.clientX; orbit.y = e.clientY; }
    return;
  }
  const p = pointers.get(e.pointerId); if (!p || !garageState()) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; gc.idle = 0;
  if (pointers.size >= 2) {
    const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    gc.dist = clamp(gc.dist - (d - ptr.pinch) * 0.012, 3.6, 5.2); ptr.pinch = d; ptr.moved = 99; return;
  }
  ptr.moved += Math.abs(dx) + Math.abs(dy);
  const now = performance.now(), dtm = Math.max((now - ptr.lt) / 1000, 0.008); ptr.lt = now;
  const da = -dx * 0.0085; gc.az += da; gc.vaz = lerp(gc.vaz, da / dtm, 0.5);
  gc.el = clamp(gc.el + dy * 0.004, 0.03, 0.62);
});
const endPtr = (e) => {
  if (e.pointerId === orbit.id) { orbit.id = null; orbit.hold = 0.9; orbit.yaw = wrapAngle(orbit.yaw); return; }
  if (!pointers.has(e.pointerId)) return; pointers.delete(e.pointerId); if (!pointers.size) ptr.down = false;
  if (e.type === 'pointerup' && state === 'home' && ptr.moved < 12 && performance.now() - ptr.t < 380 && !net.room && hitCar(e.clientX, e.clientY)) enterShowroom();
  if (performance.now() - ptr.lt > 90) gc.vaz = 0;
};
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => { if (garageState()) { gc.dist = clamp(gc.dist + e.deltaY * 0.004, 3.6, 5.2); gc.idle = 0; } }, { passive: true });
const _ray = new THREE.Raycaster(), _box = new THREE.Box3(), _ndc = new THREE.Vector2();
function hitCar(x, y) {
  if (!carGroup) return false;
  _ndc.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1); _ray.setFromCamera(_ndc, camera);
  carGroup.updateMatrixWorld(true); _box.setFromObject(carGroup, false); _box.expandByScalar(0.25);
  return _ray.ray.intersectsBox(_box);
}
function updateGarageCamera(dt) {
  const room = !!(net.room && remote && remote.group);
  gc.idle += dt;
  if (!ptr.down) {
    gc.az += gc.vaz * dt; gc.vaz *= Math.pow(0.05, dt);
    if (gc.idle > 2.5 && Math.abs(gc.vaz) < 0.05) gc.az += (state === 'showroom' ? 0.3 : 0.1) * dt;
  }
  const dist = room ? 5.2 : gc.dist, tx = GX, ty = 0.6, tz = GZ, ce = Math.cos(gc.el);
  camera.position.set(tx + Math.sin(gc.az) * ce * dist, ty + 0.3 + Math.sin(gc.el) * dist, tz + Math.cos(gc.az) * ce * dist);
  camera.position.x = clamp(camera.position.x, -5.3, 5.3); camera.position.z = clamp(camera.position.z, -5, 19.5);
  camera.lookAt(tx, ty, tz);
  const fov = room ? 58 : 45; if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  garageLight.position.set(0, 3.0, GZ);
  sun.position.set(-6, 10, GZ + 6); sun.target.position.set(0, 0, GZ);
}
function showGarageCar(id) {
  const g = carCache[id]; if (!g) return;
  showCar(g); g.userData.lights.visible = false;
  const room = !!(net.room && remote && remote.group);
  g.position.set(room ? -1.7 : GX, 0, GZ); g.rotation.set(0, 0, 0);
  if (room) { remote.group.position.set(1.7, 0, GZ); remote.group.rotation.set(0, 0, 0); remote.group.userData.lights.visible = false; if (remote.group.parent !== scene) scene.add(remote.group); }
}

/* ---------- showroom ---------- */
let shIdx = 0;
function enterShowroom() { shIdx = Math.max(0, AVAILABLE_ALL.indexOf(S.car)); setState('showroom'); renderShowroom(); }
let shToken = 0;
function renderShowroom() {
  const id = AVAILABLE_ALL[shIdx], sp = CARS[id], tok = ++shToken;
  const mph = S.units === 'mph';
  $('sName').textContent = sp.name; $('sCls').textContent = sp.cls; $('sRate').textContent = Math.round(sp.hp / 6 + sp.maxKmh / 3 + sp.handling);
  $('sCat').textContent = sp.cat;
  const full = { S: 5, A: 4, B: 3, C: 2 }[sp.cls] || 1;
  $('sStars').innerHTML = '<b>' + '★'.repeat(full) + '</b>' + '★'.repeat(5 - full);
  $('sYear').textContent = sp.year; $('sCountry').textContent = sp.country; $('sDrive').textContent = sp.drive;
  const top = Math.min(sp.maxKmh, SPEED_CAP_KMH);
  $('vSpeed').textContent = mph ? Math.round(top * 0.621371) + ' mph' : top + ' km/h';
  $('vPower').textContent = sp.hp + ' hp'; $('vAcc').textContent = sp.t100.toFixed(1) + ' s'; $('vHan').textContent = sp.handling + '/100';
  $('bSpeed').style.width = clamp(top / 300, 0, 1) * 100 + '%'; $('bPower').style.width = clamp(sp.hp / 1650, 0, 1) * 100 + '%';
  $('bAcc').style.width = clamp((6.5 - sp.t100) / 4.5, 0.05, 1) * 100 + '%'; $('bHan').style.width = sp.handling + '%';
  const btn = $('btnDriveIt'), lab = btn.querySelector('span');
  if (carCache[id]) {
    S.car = id; save('car'); showGarageCar(id); btn.disabled = !!net.room; lab.textContent = 'Drive it now'; prefetchNeighbours();
  } else {
    btn.disabled = true; lab.textContent = 'Loading… 0%';
    ensureCar(id, (p) => { if (tok === shToken) lab.textContent = 'Loading… ' + Math.round(p * 100) + '%'; })
      .then(() => { if (tok === shToken) renderShowroom(); })
      .catch((e) => { if (tok === shToken) { lab.textContent = 'Could not load'; showError('Could not load ' + sp.name + ': ' + (e.message || e)); } });
  }
}
let prefTimer = 0;
function prefetchNeighbours() {
  clearTimeout(prefTimer);
  prefTimer = setTimeout(() => {
    if (state !== 'showroom') return;
    const n = AVAILABLE_ALL.length;
    const next = AVAILABLE_ALL[(shIdx + 1) % n];
    if (!carCache[next]) ensureCar(next).catch(() => {});
  }, 800);
}
$('arrL').addEventListener('click', () => { shIdx = (shIdx - 1 + AVAILABLE_ALL.length) % AVAILABLE_ALL.length; renderShowroom(); });
$('arrR').addEventListener('click', () => { shIdx = (shIdx + 1) % AVAILABLE_ALL.length; renderShowroom(); });
$('btnShowBack').addEventListener('click', () => { setState('home'); refreshHome(); });
$('btnDriveIt').addEventListener('click', () => startDrive());

/* ---------- home ---------- */
$('btnSettings').addEventListener('click', () => { refreshSettings(); setState('settings'); });
$('cardGarage').addEventListener('click', () => { if (!net.room) enterShowroom(); });
$('cardDrive').addEventListener('click', () => { if (!net.room) startDrive(); });
$('cardDaily').addEventListener('click', () => {
  const today = new Date().toDateString();
  if (S.daily === today) { toast('Come back tomorrow for another reward', 2); return; }
  S.daily = today; S.coins += 300; save('daily'); save('coins'); refreshHome(); toast('+300 coins', 2);
});
$('btnOnline').addEventListener('click', () => { friendsOpen = !friendsOpen; $('friends').classList.toggle('on', friendsOpen && state === 'home'); renderFriends(); });
$('fClose').addEventListener('click', () => { friendsOpen = false; $('friends').classList.remove('on'); });

/* ---------- settings ---------- */
function refreshSettings() {
  document.querySelectorAll('[data-ctl]').forEach((b) => b.classList.toggle('on', b.dataset.ctl === S.control));
  $('selUnits').value = S.units;
  const seg = (id, v) => document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
  seg('segGfx', S.gfx); seg('segSnd', S.sound ? 1 : 0); seg('segMusic', S.music ? 1 : 0); seg('segFps', S.fps ? 1 : 0); $('fpsb').style.display = S.fps ? 'block' : 'none'; seg('segSmoke', S.smoke ? 1 : 0);
  $('inName').value = S.name; $('pid').textContent = S.pid;
  const bad = Object.keys(loadErr); $('diag').textContent = bad.length ? 'Problem loading: ' + bad.map((k) => k + ' (' + loadErr[k].slice(0, 60) + ')').join(', ') : '';
  $('onNote').textContent = net.status === 'on' ? 'Online: connected' : (SUPABASE_URL ? 'Online: ' + net.status : 'Online: not set up yet (see js/config.js)');
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
  $('tabGame').style.display = t.dataset.tab === 'game' ? 'block' : 'none'; $('tabGfx').style.display = t.dataset.tab === 'gfx' ? 'block' : 'none'; $('tabAcc').style.display = t.dataset.tab === 'acc' ? 'block' : 'none';
}));
document.querySelectorAll('[data-ctl]').forEach((b) => b.addEventListener('click', () => { setControl(b.dataset.ctl); refreshSettings(); }));
function setControl(c) { S.control = c; save('control'); applyTouchLayout(); if (c === 'gyro') enableGyro(); }
$('selUnits').addEventListener('change', (e) => { S.units = e.target.value; save('units'); });
$('segGfx').addEventListener('click', (e) => { const v = e.target.dataset && e.target.dataset.v; if (!v) return; S.gfx = v; save('gfx'); applyGfx(); resize(); refreshSettings(); });
$('segSnd').addEventListener('click', (e) => { const v = e.target.dataset && e.target.dataset.v; if (v === undefined) return; S.sound = v === '1'; save('sound'); applySound(); refreshSettings(); });
$('segMusic').addEventListener('click', (e) => { const v = e.target.dataset && e.target.dataset.v; if (v === undefined) return; S.music = v === '1'; save('music'); music.sync(); refreshSettings(); });
$('segFps').addEventListener('click', (e) => { const v = e.target.dataset && e.target.dataset.v; if (v === undefined) return; S.fps = v === '1'; save('fps'); $('fpsb').style.display = S.fps ? 'block' : 'none'; refreshSettings(); });
$('segSmoke').addEventListener('click', (e) => { const v = e.target.dataset && e.target.dataset.v; if (v === undefined) return; S.smoke = v === '1'; save('smoke'); refreshSettings(); });
let nameT = 0;
$('inName').addEventListener('input', (e) => { S.name = (e.target.value.trim() || 'Player').slice(0, 14); save('name'); clearTimeout(nameT); nameT = setTimeout(netTrack, 600); });
$('btnReset').addEventListener('click', () => {
  if (!confirm('Reset coins, XP, best laps and daily reward?')) return;
  S.coins = 300; S.xp = 0; S.best = {}; S.daily = ''; save('coins'); save('xp'); save('best'); save('daily'); refreshHome(); toast('Progress reset', 2);
});
$('pid').addEventListener('click', () => { try { navigator.clipboard.writeText(S.pid); toast('ID copied', 1.5); } catch (_) { /* */ } });
$('btnSetBack').addEventListener('click', () => { setState(prevState === 'showroom' ? 'showroom' : 'home'); refreshHome(); });

/* ============================== driving ============================== */
function startDrive(opts = {}) {
  const g = carCache[S.car]; if (!g || !track) return;
  sound.init(); applySound(); if (S.control === 'gyro') enableGyro();
  showCar(g); g.userData.lights.visible = true;
  phys = new CarPhysics(CARS[S.car], track); phys.reset(START_INDEX, opts.lateral || 0);
  orbit.id = null; orbit.yaw = 0; orbit.pitch = 0;
  phys.handbrakeOn = false; snapPrev(phys); driveT = 0; nitro.st = 'ready'; nitro.t = 0; coinRun = 0; readInput._sm = null; resetCoins(); setFlame(g, false);
  paused = false; camInit = false; camPos.set(0, 0, 0); clearSmoke();
  setState('drive'); applyTouchLayout();
  $('lightTxt').textContent = ['AUTO', 'ON', 'OFF'][lightMode]; $('bTc').classList.toggle('act', tcOn);
  $('posb').style.display = race ? 'block' : 'none';
  if (!race) toast('Go! Stay on the road', 2.5);
  hudAcc = 1;
}
function saveProgress() { save('xp'); save('coins'); }
function toGarage() {
  saveProgress(); $('nitroFx').style.opacity = 0; $('ntag').style.display = 'none';
  if (coinRun > 0) { toast('+' + coinRun + ' coins collected', 2.5); coinRun = 0; }
  setOv('pause', false); setOv('quick', false); setOv('result', false); $('count').classList.remove('on');
  if (race) { race = null; }
  paused = false; phys = null; clearSmoke(); $('posb').style.display = 'none';
  if (remote && remote.group && !net.room) { scene.remove(remote.group); }
  setState('home'); showGarageCar(S.car); refreshHome();
  if (net.room && remote) { if (remote.group) showGarageCar(S.car); updateRoomBar(); }
}
function togglePause() {
  if (state !== 'drive') return;
  const on = !$('pause').classList.contains('on');
  setOv('pause', on); paused = on && !(race && race.active);
  $('pReset').style.display = race ? 'none' : 'block'; $('pGarage').textContent = race ? 'Leave race' : 'Garage';
}
$('bPause').addEventListener('click', togglePause);
$('bReset').addEventListener('click', resetCar);
$('bCam').addEventListener('click', cycleCamera);
$('bLight').addEventListener('click', cycleLight);
$('bTc').addEventListener('click', toggleTc);
$('bWrench').addEventListener('click', () => { setOv('quick', true); paused = !(race && race.active); document.querySelectorAll('[data-qc]').forEach((b) => b.classList.toggle('y', b.dataset.qc === S.control)); });
document.querySelectorAll('[data-qc]').forEach((b) => b.addEventListener('click', () => { setControl(b.dataset.qc); document.querySelectorAll('[data-qc]').forEach((x) => x.classList.toggle('y', x === b)); }));
$('qClose').addEventListener('click', () => { setOv('quick', false); paused = false; });
$('pResume').addEventListener('click', () => { setOv('pause', false); paused = false; });
$('pReset').addEventListener('click', () => { setOv('pause', false); paused = false; resetCar(); });
$('pGarage').addEventListener('click', () => { if (race) leaveRoom(true); toGarage(); });
$('resOk').addEventListener('click', () => { cfRun++; $('confetti').style.display = 'none'; leaveRoom(true); toGarage(); });

function updateLights(p) {
  const g = carGroup; if (!g) return; const on = lightMode !== 2;
  for (const s of g.userData.head) { s.visible = on; s.material.opacity = 0.85; }
  const br = p && p.braking > 0.05;
  for (const s of g.userData.tail) { s.visible = on || br; s.material.opacity = br ? 1 : 0.45; const k = br ? 0.85 : 0.5; s.scale.set(k, k, 1); }
}

/* ============================== camera ============================== */
function updateCamera(dt, p) {
  if (orbit.id === null && (orbit.yaw !== 0 || orbit.pitch !== 0)) {          // after letting go the view slides back by itself
    orbit.hold -= dt;
    if (orbit.hold < 0) { const k = 1 - Math.exp(-dt * 3.5); orbit.yaw -= orbit.yaw * k; orbit.pitch -= orbit.pitch * k; if (Math.abs(orbit.yaw) < 0.003 && Math.abs(orbit.pitch) < 0.003) { orbit.yaw = 0; orbit.pitch = 0; } }
  }
  const f = _cf.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  if (camMode === 2) {
    camera.position.set(p.x + f.x * 0.45, p.y + 1.12, p.z + f.z * 0.45);
    camera.rotation.order = 'YXZ'; camera.rotation.set(p.pitch * 0.6 - orbit.pitch * 0.5, p.yaw + Math.PI + orbit.yaw, 0);
    camera.fov += (74 + p.speed * 0.1 - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); camInit = false; return;
  }
  const dist = camMode === 0 ? 6.4 : 3.9, height = camMode === 0 ? 2.1 : 1.15;
  let target = p.yaw;
  if (p.speed > 6) { const vyaw = Math.atan2(p.vx, p.vz); target = p.yaw + wrapAngle(vyaw - p.yaw) * (camMode === 0 ? 0.45 : 0.3); }
  if (!camInit) { camYaw = p.yaw; camInit = true; camInitLook = false; }
  camYaw = wrapAngle(camYaw + wrapAngle(target - camYaw) * (1 - Math.exp(-dt * 4.5)));
  const d = dist + p.speed * 0.018;
  const ay = camYaw + orbit.yaw;
  const cx = p.x - Math.sin(ay) * d, cz = p.z - Math.cos(ay) * d;
  const gyd = track.heightAt(cx, cz, p.idx);
  const cy = Math.max(p.y + height + orbit.pitch * d * 0.9, gyd + 0.9);
  const want = _cw.set(cx, cy, cz);
  if (camPos.lengthSq() === 0 || !isFinite(camPos.x)) camPos.copy(want);
  camPos.lerp(want, 1 - Math.exp(-dt * 9)); camera.position.copy(camPos);
  const look = clamp(1 - Math.abs(orbit.yaw) * 0.9, 0, 1);
  camLook.set(p.x + f.x * 4 * look, p.y + (camMode === 0 ? 1.0 : 0.8), p.z + f.z * 4 * look);
  if (!camInitLook) { camLookS.copy(camLook); camInitLook = true; }
  camLookS.lerp(camLook, 1 - Math.exp(-dt * 12)); camera.lookAt(camLookS);
  const shake = p.hit * 0.08 + (p.nitroK || 0) * 0.05; if (shake > 0) camera.position.y += (Math.random() - 0.5) * shake;
  const fov = (camMode === 0 ? 60 : 66) + clamp(p.speed / 90, 0, 1) * 16 + (p.nitroK || 0) * 12;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
}

/* ============================== online (Supabase realtime) ============================== */
const net = { sb: null, lobby: null, room: null, roomId: null, host: false, status: SUPABASE_URL && SUPABASE_ANON_KEY ? 'connecting…' : 'off', pending: null, subscribed: false };
async function netInit() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) { renderFriends(); return; }
  try {
    const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    net.sb = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { realtime: { params: { eventsPerSecond: 25 } } });
    net.lobby = net.sb.channel('mr-lobby', { config: { presence: { key: S.pid }, broadcast: { self: false } } });
    net.lobby.on('presence', { event: 'sync' }, renderFriends)
      .on('broadcast', { event: 'invite' }, ({ payload }) => onInvite(payload))
      .on('broadcast', { event: 'friend-add' }, ({ payload }) => onFriendAdd(payload))
      .on('broadcast', { event: 'invite-no' }, ({ payload }) => { if (payload.to === S.pid) { toast(payload.name + ' declined', 2.5); if (net.room && !(remote && remote.id)) leaveRoom(false); } })
      .subscribe((st) => {
        if (st === 'SUBSCRIBED') { net.subscribed = true; net.status = 'on'; netTrack(); renderFriends(); }
        else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { net.status = 'error'; renderFriends(); }
      });
  } catch (e) { net.status = 'error'; console.warn('online init failed', e); renderFriends(); }
}
function netTrack() { if (net.lobby && net.subscribed) net.lobby.track({ id: S.pid, name: S.name, car: S.car, busy: !!net.room }).catch(() => {}); }
function netPlayers() {
  if (!net.lobby) return [];
  const st = net.lobby.presenceState(), out = [];
  for (const k in st) { if (k === S.pid) continue; const m = st[k][st[k].length - 1]; if (m && m.id) out.push(m); }
  return out;
}
function renderFriends() {
  const list = $('flist'); list.innerHTML = '';
  const others = netPlayers(), byId = {}; others.forEach((o) => { byId[o.id] = o; });
  $('onCount').textContent = others.length; $('onDot').classList.toggle('off', net.status !== 'on'); $('myIdTxt').textContent = S.pid;
  const note = (t) => { const d = document.createElement('div'); d.className = 'fnote'; d.textContent = t; list.appendChild(d); };
  const head = (t) => { const d = document.createElement('div'); d.className = 'fh'; d.textContent = t; list.appendChild(d); };
  const btn = (label, fn, dis, cls) => { const b = document.createElement('button'); b.textContent = label; b.disabled = !!dis; if (cls) b.className = cls; b.addEventListener('click', fn); return b; };
  const row = (name, sub, on, buttons) => {
    const r = document.createElement('div'); r.className = 'fr';
    const d = document.createElement('i'); d.className = 'dot' + (on ? ' on' : ''); r.appendChild(d);
    const n = document.createElement('div'); n.className = 'n'; n.textContent = name; const sm = document.createElement('small'); sm.textContent = sub; n.appendChild(sm); r.appendChild(n);
    buttons.forEach((b) => r.appendChild(b)); list.appendChild(r);
  };
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) { note('Online is not set up yet. Add your Supabase URL and key in js/config.js.'); }
  else if (net.status !== 'on') { note(net.status === 'error' ? 'Could not connect to the online server.' : 'Connecting…'); }
  const ids = Object.keys(S.friends);
  head('Friends (' + ids.length + ')');
  if (!ids.length) note('Type a friend\'s ID above and tap Add.');
  for (const id of ids) {
    const o = byId[id]; if (o && o.name && o.name !== S.friends[id]) { S.friends[id] = o.name; save('friends'); }
    const sub = o ? (o.busy ? 'in a room' : 'online · ' + (CARS[o.car] ? CARS[o.car].name : '')) : 'offline';
    const bs = []; if (o) bs.push(btn('Invite', () => sendInvite(id), o.busy || net.room));
    bs.push(btn('✕', () => { delete S.friends[id]; save('friends'); renderFriends(); }, false, 'x'));
    row(S.friends[id] || 'Friend', sub, !!o, bs);
  }
  const strangers = others.filter((o) => !S.friends[o.id]);
  if (net.status === 'on') {
    head('Online now');
    if (!strangers.length) note('No one else is online right now.');
    for (const o of strangers) row(o.name || 'Player', (CARS[o.car] ? CARS[o.car].name : '') + (o.busy ? ' · in a room' : ''), true, [btn('+ Friend', () => addFriend(o.id, o.name)), btn('Invite', () => sendInvite(o.id), o.busy || net.room)]);
  }
}
function addFriend(id, name) {
  id = String(id || '').trim().toUpperCase();
  if (id.length !== 8) { toast('Friend ID has 8 characters', 2); return false; }
  if (id === S.pid) { toast('That is your own ID', 2); return false; }
  S.friends[id] = name || S.friends[id] || 'Friend'; save('friends');
  if (net.lobby && net.subscribed) net.lobby.send({ type: 'broadcast', event: 'friend-add', payload: { to: id, from: S.pid, name: S.name } });
  renderFriends(); toast('Friend added', 1.8); return true;
}
function onFriendAdd(p) {
  if (!p || p.to !== S.pid || !p.from) return;
  if (!S.friends[p.from]) { S.friends[p.from] = p.name || 'Friend'; save('friends'); toast((p.name || 'Someone') + ' added you as a friend', 3); }
  renderFriends();
}
$('fAdd').addEventListener('click', () => { if (addFriend($('fInput').value)) $('fInput').value = ''; });
$('fInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('fAdd').click(); });
$('myId').addEventListener('click', () => { try { navigator.clipboard.writeText(S.pid); toast('ID copied', 1.5); } catch (_) { /* */ } });
function sendInvite(toId) {
  if (!net.lobby || net.room) return;
  const roomId = rid().slice(0, 12);
  joinRoom(roomId, true);
  net.lobby.send({ type: 'broadcast', event: 'invite', payload: { to: toId, from: S.pid, name: S.name, roomId, car: S.car } });
  toast('Invite sent', 2);
}
let invT = 0;
function onInvite(p) {
  if (!p || p.to !== S.pid) return;
  if (net.room || state === 'drive' || state === 'loading') { net.lobby.send({ type: 'broadcast', event: 'invite-no', payload: { to: p.from, name: S.name } }); return; }
  net.pending = p; $('invTxt').textContent = p.name + ' invites you to race'; setOv('invite', true);
  clearTimeout(invT); invT = setTimeout(() => { if (net.pending === p) { setOv('invite', false); net.pending = null; } }, 25000);
}
$('invYes').addEventListener('click', () => {
  const p = net.pending; net.pending = null; setOv('invite', false); if (!p) return;
  if (state === 'showroom' || state === 'settings') { setState('home'); }
  joinRoom(p.roomId, false);
});
$('invNo').addEventListener('click', () => {
  const p = net.pending; net.pending = null; setOv('invite', false);
  if (p && net.lobby) net.lobby.send({ type: 'broadcast', event: 'invite-no', payload: { to: p.from, name: S.name } });
});
function joinRoom(roomId, host) {
  net.roomId = roomId; net.host = host; remote = null;
  net.room = net.sb.channel('mr-room-' + roomId, { config: { broadcast: { self: false } } });
  net.room.on('broadcast', { event: 'hello' }, ({ payload }) => onHello(payload))
    .on('broadcast', { event: 'start' }, () => { if (remote && !race) beginRace(false); })
    .on('broadcast', { event: 'state' }, ({ payload }) => { if (remote) { remote.tgt = payload; } })
    .on('broadcast', { event: 'finish' }, () => onOppFinish())
    .on('broadcast', { event: 'leave' }, () => onOppLeave())
    .subscribe((st) => { if (st === 'SUBSCRIBED') sendHello(false); });
  netTrack(); updateRoomBar(); setState(state === 'settings' ? 'home' : state);
}
function sendHello(reply) { if (net.room) net.room.send({ type: 'broadcast', event: 'hello', payload: { id: S.pid, name: S.name, car: S.car, reply } }); }
async function onHello(p) {
  if (!p || p.id === S.pid || !net.room) return;
  if (remote && remote.id === p.id) { if (!p.reply) sendHello(true); return; }
  remote = { id: p.id, name: p.name, car: p.car, group: null, cur: null, tgt: null };
  if (!p.reply) sendHello(true);
  try {
    const key = p.car === S.car || (carGroup && carCache[p.car] === carGroup) ? p.car + '#r' : p.car;
    remote.group = await ensureCar(p.car, null, key);
    remote.cur = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vl: 0, st: 0 };
  } catch (e) { showError('Could not load ' + p.name + "'s car"); }
  if (state === 'home' || state === 'showroom') { if (state === 'showroom') setState('home'); showGarageCar(S.car); }
  updateRoomBar(); toast(p.name + ' joined', 2);
}
function updateRoomBar() {
  const bar = $('roombar'); bar.classList.toggle('on', !!net.room && (state === 'home' || state === 'showroom' || state === 'settings'));
  const ready = !!(remote && remote.group);
  $('roomTxt').textContent = ready ? 'Room: you vs ' + remote.name : 'Waiting for player…';
  const st = $('roomStart'); st.style.display = net.host ? 'inline-block' : 'none'; st.disabled = !ready;
  if (!net.host && ready) $('roomTxt').textContent += ' · waiting for host';
}
$('roomStart').addEventListener('click', () => {
  if (!net.host || !remote || !remote.group || race) return;
  net.room.send({ type: 'broadcast', event: 'start', payload: {} }); beginRace(true);
});
$('roomLeave').addEventListener('click', () => { leaveRoom(true); toGarage(); });
function leaveRoom(notify) {
  if (net.room) {
    try { if (notify) net.room.send({ type: 'broadcast', event: 'leave', payload: {} }); } catch (_) { /* */ }
    try { net.sb.removeChannel(net.room); } catch (_) { /* */ }
  }
  net.room = null; net.roomId = null; net.host = false;
  if (remote && remote.group && remote.group.parent) remote.group.parent.remove(remote.group);
  remote = null; race = null; netTrack(); $('roombar').classList.remove('on'); renderFriends();
  if (state === 'home') showGarageCar(S.car);
}
function onOppLeave() {
  const nm = remote ? remote.name : 'Player';
  toast(nm + ' left', 2.5);
  const driving = state === 'drive'; leaveRoom(false);
  if (driving) toGarage(); else { updateRoomBar(); showGarageCar(S.car); }
}
function beginRace(isHost) {
  if (!remote || !remote.group) return;
  setState('home');
  race = { active: true, phase: 'count', count: 3.99, clock: 0, myDone: false, oppDone: false, sendT: 0, lastN: 4 };
  startDrive({ lateral: isHost ? 2.2 : -2.2 });
  const rp = track.pose(START_INDEX, isHost ? -2.2 : 2.2);
  remote.cur = { x: rp.x, y: rp.y, z: rp.z, yaw: rp.yaw, pitch: 0, roll: 0, vl: 0, st: 0 }; remote.tgt = { ...remote.cur, lap: 0, pr: 0 };
  remote.group.userData.lights.visible = true;
  if (remote.group.parent !== scene) scene.add(remote.group);
  remote.group.position.set(rp.x, rp.y, rp.z); remote.group.rotation.set(0, rp.yaw, 0);
  $('posb').style.display = 'block'; $('posb').innerHTML = 'P<b>1</b>/2';
  setOv('pause', false);
}
function onOppFinish() {
  if (!race || race.oppDone) return; race.oppDone = true;
  if (!race.myDone) showResult(false);
}
let cfRun = 0;
function celebrate() {
  const cv = $('confetti'), c = cv.getContext('2d'); cv.width = window.innerWidth; cv.height = window.innerHeight; cv.style.display = 'block';
  const cols = ['#ffd23a', '#ff3b30', '#34c759', '#38a0ff', '#ff7ad9', '#ffffff'];
  const P = Array.from({ length: 170 }, () => ({ x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.6, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, w: 6 + Math.random() * 8, h: 4 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: cols[(Math.random() * cols.length) | 0] }));
  const id = ++cfRun, t0 = performance.now();
  (function step(now) {
    if (id !== cfRun) return;
    c.clearRect(0, 0, cv.width, cv.height);
    for (const p of P) { p.x += p.vx + Math.sin(p.y * 0.02) ; p.y += p.vy; p.r += p.vr; c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); c.restore(); }
    if (now - t0 < 6000) requestAnimationFrame(step); else { c.clearRect(0, 0, cv.width, cv.height); cv.style.display = 'none'; }
  })(t0);
}
function showResult(win) {
  if (!race) return; race.phase = 'done';
  $('resTxt').textContent = win ? 'You win!' : 'You lose'; $('resTxt').className = win ? 'win' : '';
  if (win) { S.coins += 500; save('coins'); celebrate(); } $('resSub').textContent = (win ? '+500 coins · finished in ' + fmtTime(race.clock) : 'Opponent finished first · ' + (remote ? remote.name : ''));
  setOv('result', true); $('count').classList.remove('on');
}
function carCollide(p, r) {                                         // cars bump into each other instead of passing through
  if (!r.cur || !r.tgt) return;
  const L = CARS[S.car].len, L2 = CARS[r.car] ? CARS[r.car].len : 4.6, rad = 0.95, offs = [-0.28, 0, 0.28];
  const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), gx = Math.sin(r.cur.yaw), gz = Math.cos(r.cur.yaw);
  let best = 0, nx = 0, nz = 0;
  for (const a of offs) for (const b of offs) {
    const dx = (p.x + fx * a * L) - (r.cur.x + gx * b * L2), dz = (p.z + fz * a * L) - (r.cur.z + gz * b * L2);
    const d = Math.hypot(dx, dz), pen = 2 * rad - d;
    if (pen > best && d > 1e-4) { best = pen; nx = dx / d; nz = dz / d; }
  }
  if (best <= 0) return;
  p.x += nx * best * 0.55; p.z += nz * best * 0.55;
  const vn = (p.vx - (r.tgt.vx || 0)) * nx + (p.vz - (r.tgt.vz || 0)) * nz;
  if (vn < 0) { const j = -1.35 * vn * 0.5; p.vx = (p.vx + nx * j) * 0.985; p.vz = (p.vz + nz * j) * 0.985; p.hit = Math.max(p.hit, clamp(-vn / 10, 0.2, 0.9)); }
}
function netRaceTick(dt) {
  if (!race || !net.room || !remote) return;
  const p = phys;
  race.sendT += dt;
  if (race.sendT >= 0.066) {
    race.sendT = 0;
    net.room.send({ type: 'broadcast', event: 'state', payload: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, roll: p.roll, vl: p.vl, st: p.steer, lap: p.lap, pr: p.progress, n: nitro.st === 'active' ? 1 : 0, vx: p.vx, vz: p.vz, fr: p.flipRoll, fh: p.flipH } });
  }
  if (race.phase === 'go' && !race.myDone && p.lap >= RACE_LAPS) {
    race.myDone = true; net.room.send({ type: 'broadcast', event: 'finish', payload: {} });
    if (!race.oppDone) showResult(true);
  }
  // remote car smoothing
  const r = remote, k = 1 - Math.exp(-dt * 12);
  if (r.tgt && r.cur) {
    r.cur.x = lerp(r.cur.x, r.tgt.x, k); r.cur.y = lerp(r.cur.y, r.tgt.y, k); r.cur.z = lerp(r.cur.z, r.tgt.z, k);
    r.cur.yaw = wrapAngle(r.cur.yaw + wrapAngle(r.tgt.yaw - r.cur.yaw) * k);
    r.cur.pitch = lerp(r.cur.pitch, r.tgt.pitch || 0, k); r.cur.roll = lerp(r.cur.roll, r.tgt.roll || 0, k);
    r.group.position.set(r.cur.x, r.cur.y + (r.tgt.fh || 0), r.cur.z); r.group.rotation.set(-r.cur.pitch, r.cur.yaw, r.cur.roll + (r.tgt.fr || 0));
    carCollide(phys, r);
    animateWheels(r.group, r.tgt.vl || 0, r.tgt.st || 0, dt); setFlame(r.group, !!r.tgt.n);
    if (race.phase === 'go') {
      const mine = p.lap + p.progress, theirs = (r.tgt.lap || 0) + (r.tgt.pr || 0);
      $('posb').innerHTML = 'P<b>' + (mine >= theirs ? 1 : 2) + '</b>/2'; race.oppPos = mine >= theirs ? 2 : 1;
    }
  }
}

/* ============================== main loop ============================== */
const STEP = 1 / 90;
let frameN = 0, fpsC = 0, fpsT2 = 0, wasFlip = false, acc = 0, last = performance.now(), fpsAvg = 16, fpsT = 0, driveT = 0;
const ps = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
const rs = { fh: 0, fr: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vz: 0, speed: 0, hit: 0, idx: 0, nitroK: 0 };
function snapPrev(p) { ps.x = p.x; ps.y = p.y; ps.z = p.z; ps.yaw = p.yaw; ps.pitch = p.pitch; ps.roll = p.roll; }
function buildRender(p, a) {                                       // smooth in-between pose of the fixed physics steps
  rs.x = lerp(ps.x, p.x, a); rs.y = lerp(ps.y, p.y, a); rs.z = lerp(ps.z, p.z, a);
  rs.yaw = ps.yaw + wrapAngle(p.yaw - ps.yaw) * a; rs.pitch = lerp(ps.pitch, p.pitch, a); rs.roll = lerp(ps.roll, p.roll, a);
  rs.vx = p.vx; rs.vz = p.vz; rs.speed = p.speed; rs.hit = p.hit; rs.idx = p.idx; rs.nitroK = p.nitroK || 0; rs.fh = p.flipH || 0; rs.fr = p.flipRoll || 0;
  return rs;
}
function adaptQuality(dt) {                                        // lowers resolution automatically if the phone struggles
  fpsAvg += (dt * 1000 - fpsAvg) * 0.05; fpsT += dt;
  if (driveT < 3 || fpsT < 2) return; fpsT = 0;
  if (fpsAvg > 24 && dprScale > 0.55) { dprScale = Math.max(0.55, dprScale * 0.85); applyGfx(); resize(); }
}
function showCount(n) { const c = $('count'); c.textContent = n; c.classList.add('on'); }
const _tp = new THREE.Vector3();
function updateTag() {
  const t = $('ntag');
  if (!race || !remote || !remote.group) { t.style.display = 'none'; return; }
  camera.updateMatrixWorld();
  _tp.set(remote.group.position.x, remote.group.position.y + 1.9, remote.group.position.z).project(camera);
  if (_tp.z > 1 || _tp.z < -1) { t.style.display = 'none'; return; }
  t.style.display = 'block';
  t.style.transform = `translate(${(_tp.x * 0.5 + 0.5) * window.innerWidth}px,${(-_tp.y * 0.5 + 0.5) * window.innerHeight}px) translate(-50%,-100%)`;
  t.innerHTML = '<b>' + (race.oppPos === 1 ? '1st' : '2nd') + '</b>';
  t.appendChild(document.createTextNode(remote.name));
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (state === 'drive' && phys) {
    driveT += dt; music.duck = paused ? 0.35 : 1;
    const inp = readInput(dt);
    let frozen = paused;
    if (race) {
      if (race.phase === 'count') {
        frozen = true; race.count -= dt; const n = Math.ceil(race.count);
        if (n !== race.lastN) { race.lastN = n; if (n > 0) showCount(n); }
        if (race.count <= 0) { race.phase = 'go'; showCount('GO'); setTimeout(() => $('count').classList.remove('on'), 800); }
      } else if (race.phase === 'go') race.clock += dt;
      else if (race.phase === 'done') { inp.throttle = 0; inp.steer = 0; inp.brake = 0.4; }
    }
    if (phys.flip && !wasFlip) { toast('CRASH!', 1.5); }
    wasFlip = phys.flip;
    nitroTick(dt, frozen);
    inp.nitro = nitro.st === 'active' && !frozen && !(race && race.phase === 'done');
    phys.handbrakeOn = inp.handbrake;
    let alpha = 0;
    if (!frozen) {
      acc += dt; let n = 0;
      while (acc >= STEP && n < 5) {
        snapPrev(phys); phys.step(STEP, inp); acc -= STEP; n++;
        if (phys.lapEvent) {
          const raceMode = race && race.active;
          S.xp += 25; resetCoins(); toast('LAP ' + phys.lap + '  ' + fmtTime(phys.lastTime) + (phys.lastTime <= phys.bestTime ? '  ★ best' : ''), 3.5);
          if (!raceMode && (!S.best[S.car] || phys.lastTime < S.best[S.car])) { S.best[S.car] = phys.lastTime; save('best'); }
        }
      }
      if (acc >= STEP) acc = 0;
      alpha = acc / STEP;
      S.xp += phys.speed * dt * 0.01; xpSave += dt; if (xpSave > 8) { xpSave = 0; saveProgress(); }
      updateCoins(dt, phys.x, phys.y, phys.z);
    } else acc = 0;
    const r = buildRender(phys, alpha);
    placeCarGroup(r); carGroup.updateMatrixWorld(true);
    animateWheels(carGroup, phys.vl, phys.steer, dt);
    updateSmoke(dt, phys, carGroup); updateLights(phys); setFlame(carGroup, inp.nitro);
    $('nitroFx').style.opacity = (phys.nitroK * 0.9).toFixed(2);
    updateCamera(dt, r);
    sun.position.set(phys.x - 120, phys.y + 200, phys.z + 80); sun.target.position.set(phys.x, phys.y, phys.z);
    if ((frameN++ % 3) === 0) sound.update(!paused, phys.rpm, phys.throttle, phys.slip, phys.speed, phys.hit);
    if (race) netRaceTick(dt);
    updateTag(); updateHud(dt, phys); adaptQuality(dt);
  } else if (state === 'home' || state === 'showroom' || state === 'settings') {
    updateGarageCamera(dt); updateSmoke(dt);
    sound.update(false, 1000, 0, 0, 0, 0);
  }
  renderer.render(scene, camera);
  if (S.fps) { fpsC++; fpsT2 += dt; if (fpsT2 >= 0.5) { $('fpsb').textContent = Math.round(fpsC / fpsT2) + ' fps · ' + renderer.info.render.calls + ' calls · ' + Math.round(renderer.info.render.triangles / 1000) + 'k tris · res ' + (renderer.getPixelRatio()).toFixed(2); fpsC = 0; fpsT2 = 0; } }
}

/* ============================== boot ============================== */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const loadErr = {};
async function loadAll() {
  setLoading(0, 'Loading track…');
  track = new Track(await (await fetch('assets/track.json')).json()); buildMinimap();
  if (!CARS[S.car]) S.car = AVAILABLE_ALL[0];
  const jobs = [
    { id: 'map', mb: 8, fatal: true, run: async (cb) => prepMap(await loadGLB(MAP_URL, cb)) },
    { id: 'garage', mb: 7, run: async (cb) => prepGarage(await loadGLB(GARAGE_URL, cb)) },
    { id: 'coin', mb: 0.3, run: async (cb) => prepCoin(await loadGLB('assets/coin.glb', cb)) },
    { id: 'start line', mb: 0.5, run: async (cb) => prepStartLine(await loadGLB('assets/starting_line.glb', cb)) },
    { id: S.car, mb: CARS[S.car].mb || 10, run: (cb) => ensureCar(S.car, cb) },
  ];
  const prog = jobs.map(() => 0), total = jobs.reduce((a, j) => a + j.mb, 0);
  const report = () => { const d = jobs.reduce((a, j, i) => a + j.mb * prog[i], 0) / total; setLoading(d, 'Loading… ' + Math.round(d * 100) + '%'); };
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++, j = jobs[i]; let ok = false, err = null;
      for (let a = 0; a < 3 && !ok; a++) {
        try { await j.run((p) => { prog[i] = p; report(); }); ok = true; } catch (e) { err = e; await sleep(500 * (a + 1)); }
      }
      if (!ok) { loadErr[j.id] = String(err && err.message || err); if (j.fatal) throw err; console.warn('failed to load', j.id, err); }
      prog[i] = 1; report();
    }
  };
  await Promise.all([worker(), worker()]);
  if (!garageRoot) fallbackGarage();
  if (!carCache[S.car]) {                                          // selected car failed: fall back to any other car
    for (const id of AVAILABLE_ALL) { if (id === S.car) continue; try { await ensureCar(id); S.car = id; save('car'); break; } catch (e) { loadErr[id] = String(e && e.message || e); } }
  }
  if (!carCache[S.car]) throw new Error('No car model could be loaded (check assets/cars/ on GitHub)');
  buildCoins();
}

(async function boot() {
  try {
    await loadAll();
    setLoading(1, 'Ready');
    refreshHome(); refreshSettings(); applyTouchLayout(); cycleLight(); cycleLight(); cycleLight();   // reset label to AUTO
    $('myIdTxt').textContent = S.pid;
    $('loading').style.display = 'none';
    setState('home'); showGarageCar(S.car);
    requestAnimationFrame(frame);
    const bad = Object.keys(loadErr); if (bad.length) toast('Could not load: ' + bad.join(', '), 6);
    netInit();
  } catch (e) { showError(e.message || String(e)); $('loadtext').textContent = 'Failed to load: ' + (e.message || e); }
})();
window.addEventListener('pagehide', saveProgress);
