import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CARS, Track, CarPhysics, wrapAngle } from './core.js';

/* ============================== helpers / ui ============================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
const START_INDEX = 4;          // spawn a few metres past the start/finish line
const MAP_URL = 'assets/smtnorth.glb';

function showError(msg) {
  const e = $('err'); e.style.display = 'block';
  e.textContent = 'Error: ' + msg;
  console.error(msg);
}
window.addEventListener('error', (ev) => showError(ev.message || String(ev.error)));
window.addEventListener('unhandledrejection', (ev) => showError(String(ev.reason && ev.reason.message || ev.reason)));

function fmtTime(t) {
  if (!t) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

/* ============================== renderer / scene ============================== */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
{ // warm dusk gradient behind the mountain backdrop
  const g = document.createElement('canvas'); g.width = 4; g.height = 256;
  const x = g.getContext('2d'); const gr = x.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#5d6a86'); gr.addColorStop(0.55, '#b98a63'); gr.addColorStop(1, '#d9a56f');
  x.fillStyle = gr; x.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(g); tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
}
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
if ('environmentIntensity' in scene) scene.environmentIntensity = 0.85;
const hemi = new THREE.HemisphereLight(0xffe6c0, 0x3a2c20, 0.7); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd7a0, 2.2); sun.position.set(-120, 200, 80); scene.add(sun); scene.add(sun.target);

const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 6000);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

/* ============================== loading ============================== */
const gltfLoader = new GLTFLoader();
function loadGLB(url, onProgress) {
  return new Promise((res, rej) => {
    gltfLoader.load(url, res, (xhr) => {
      if (onProgress) onProgress(xhr.lengthComputable ? clamp(xhr.loaded / xhr.total, 0, 1) : clamp(xhr.loaded / 8e6, 0, 0.95));
    }, (e) => rej(new Error('Could not load ' + url + ' (' + (e && e.message || e) + ')')));
  });
}
function setLoading(p, text) { $('loadbar').style.width = (p * 100).toFixed(0) + '%'; if (text) $('loadtext').textContent = text; }

/* ============================== world ============================== */
let track, mapRoot;
async function loadWorld() {
  setLoading(0, 'Loading track…');
  const trackData = await (await fetch('assets/track.json')).json();
  track = new Track(trackData);
  const gltf = await loadGLB(MAP_URL, (p) => setLoading(p * 0.95, 'Loading mountain map… ' + (p * 100).toFixed(0) + '%'));
  mapRoot = gltf.scene;
  mapRoot.traverse((o) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        m.toneMapped = false;                       // keep the authored (unlit) colours
        if (m.map) { m.map.anisotropy = 4; }
      }
    }
    o.matrixAutoUpdate = false; o.updateMatrix();
  });
  scene.add(mapRoot);
  setLoading(1, 'Ready');
}

/* ============================== cars ============================== */
const carCache = {};
let carGroup = null, currentCarId = null;
const shadowTex = (() => {
  const g = document.createElement('canvas'); g.width = g.height = 64;
  const x = g.getContext('2d'); const gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(g); return t;
})();

function prepareCar(gltf, spec) {
  const root = gltf.scene;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;                        // skinned parts have unreliable bounds
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.transmission > 0) {                     // glass: cheap transparency instead of a 2nd render pass
        m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.38); m.depthWrite = false;
      }
      if (m.envMapIntensity !== undefined) m.envMapIntensity = 1.0;
    }
  });
  const inner = new THREE.Group(); inner.add(root);
  inner.rotation.y = spec.model.yaw || 0;
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  // length is the longest horizontal dimension
  const L = Math.max(size.x, size.z) || 1;
  let sc = (spec.len / L) * (spec.model.scaleMul || 1);
  if (!isFinite(sc) || L < 1e-4) { console.warn('Car bounding box looks wrong, using scale 1'); sc = 1; }
  root.scale.multiplyScalar(sc);
  root.position.set(-ctr.x * sc, -box.min.y * sc + (spec.model.yOffset || 0), -ctr.z * sc);
  const group = new THREE.Group(); group.rotation.order = 'YXZ';
  group.add(inner);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(spec.len * 1.35, spec.len * 0.72),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.04; group.add(shadow);
  group.userData.size = { x: size.x * sc, y: size.y * sc, z: size.z * sc };
  console.log('car', spec.name, 'size (m):', group.userData.size.x.toFixed(2), group.userData.size.y.toFixed(2), group.userData.size.z.toFixed(2));
  return group;
}

async function ensureCar(id, onProgress) {
  if (carCache[id]) return carCache[id];
  const spec = CARS[id];
  const gltf = await loadGLB(spec.file, onProgress);
  carCache[id] = prepareCar(gltf, spec);
  return carCache[id];
}

function showCar(group) {
  if (carGroup) scene.remove(carGroup);
  carGroup = group; scene.add(carGroup);
}

/* ============================== input ============================== */
const keys = {};
const touch = { left: false, right: false, gas: false, brake: false, hb: false };
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (state === 'drive') {
    if (e.code === 'KeyR') resetCar();
    if (e.code === 'KeyC') cycleCamera();
    if (e.code === 'Escape') toMenu();
  }
  if (e.code === 'KeyM') toggleMute();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function bindHold(id, key) {
  const el = $(id); if (!el) return;
  const on = (e) => { e.preventDefault(); touch[key] = true; el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (_) {} };
  const off = (e) => { e.preventDefault(); touch[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off); el.addEventListener('pointercancel', off); el.addEventListener('lostpointercapture', off);
}
bindHold('tLeft', 'left'); bindHold('tRight', 'right'); bindHold('tGas', 'gas'); bindHold('tBrake', 'brake'); bindHold('tHb', 'hb');
$('tReset').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'drive') resetCar(); });
$('tCam').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'drive') cycleCamera(); });
$('tMenu').addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'drive') toMenu(); });

function readInput() {
  let steer = 0, throttle = 0, brake = 0, hb = false;
  if (keys.ArrowLeft || keys.KeyA || touch.left) steer += 1;
  if (keys.ArrowRight || keys.KeyD || touch.right) steer -= 1;
  if (keys.ArrowUp || keys.KeyW || touch.gas) throttle = 1;
  if (keys.ArrowDown || keys.KeyS || touch.brake) brake = 1;
  if (keys.Space || touch.hb) hb = true;
  const gp = (navigator.getGamepads && navigator.getGamepads()[0]) || null;
  if (gp) {
    const ax = gp.axes[0] || 0; if (Math.abs(ax) > 0.12) steer = -ax;
    const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
    if (rt > 0.05) throttle = Math.max(throttle, rt);
    if (lt > 0.05) brake = Math.max(brake, lt);
    if (gp.buttons[0] && gp.buttons[0].pressed) hb = true;
    if (gp.buttons[3] && gp.buttons[3].pressed && !readInput._y) { cycleCamera(); } readInput._y = gp.buttons[3] && gp.buttons[3].pressed;
    if (gp.buttons[2] && gp.buttons[2].pressed && !readInput._x) { resetCar(); } readInput._x = gp.buttons[2] && gp.buttons[2].pressed;
  }
  return { steer, throttle, brake, handbrake: hb };
}

/* ============================== sound ============================== */
const sound = {
  ctx: null, muted: false,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.22; this.master.connect(ctx.destination);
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
  update(on, rpm, throttle, slip, speed, hit) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = (rpm / 60) * 2;
    this.o1.frequency.setTargetAtTime(f, t, 0.03); this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    this.lp.frequency.setTargetAtTime(500 + throttle * 1300 + rpm * 0.18, t, 0.05);
    this.eg.gain.setTargetAtTime(on ? 0.35 + 0.5 * throttle : 0, t, 0.06);
    this.tire.g.gain.setTargetAtTime(on ? clamp((slip - 2.5) / 9, 0, 1) * 0.5 : 0, t, 0.05);
    this.wind.g.gain.setTargetAtTime(on ? clamp(speed / 90, 0, 1) * 0.18 : 0, t, 0.1);
    this.thud.g.gain.setTargetAtTime(on ? hit * 1.3 : 0, t, 0.02);
  },
};
function toggleMute() {
  sound.muted = !sound.muted;
  if (sound.master) sound.master.gain.value = sound.muted ? 0 : 0.22;
  $('mute').textContent = sound.muted ? '🔇' : '🔊';
}
$('mute').addEventListener('click', toggleMute);

/* ============================== HUD / minimap ============================== */
const mm = $('minimap'), mmc = mm.getContext('2d');
const mmBase = document.createElement('canvas'); mmBase.width = mm.width; mmBase.height = mm.height;
let mmT = null;
function buildMinimap() {
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
  for (let i = 0; i < track.n; i++) { minx = Math.min(minx, track.x[i]); maxx = Math.max(maxx, track.x[i]); minz = Math.min(minz, track.z[i]); maxz = Math.max(maxz, track.z[i]); }
  const pad = 10, W = mm.width - pad * 2, H = mm.height - pad * 2;
  const sc = Math.min(W / (maxx - minx), H / (maxz - minz));
  const ox = pad + (W - (maxx - minx) * sc) / 2, oz = pad + (H - (maxz - minz) * sc) / 2;
  mmT = (x, z) => [ox + (x - minx) * sc, oz + (z - minz) * sc];
  const c = mmBase.getContext('2d');
  c.lineJoin = 'round'; c.lineCap = 'round';
  c.strokeStyle = 'rgba(0,0,0,0.65)'; c.lineWidth = 7; c.beginPath();
  for (let i = 0; i <= track.n; i++) { const [px, pz] = mmT(track.x[i % track.n], track.z[i % track.n]); i ? c.lineTo(px, pz) : c.moveTo(px, pz); }
  c.stroke();
  c.strokeStyle = '#e8e0d0'; c.lineWidth = 3.5; c.beginPath();
  for (let i = 0; i <= track.n; i++) { const [px, pz] = mmT(track.x[i % track.n], track.z[i % track.n]); i ? c.lineTo(px, pz) : c.moveTo(px, pz); }
  c.stroke();
  const [sx, sz] = mmT(track.x[0], track.z[0]); c.fillStyle = '#ff3b30'; c.fillRect(sx - 4, sz - 2, 8, 4);
}
function drawMinimap(phys) {
  mmc.clearRect(0, 0, mm.width, mm.height); mmc.drawImage(mmBase, 0, 0);
  const [x, z] = mmT(phys.x, phys.z);
  mmc.fillStyle = '#ffcc00'; mmc.strokeStyle = '#000'; mmc.lineWidth = 2;
  mmc.beginPath(); mmc.arc(x, z, 5, 0, 7); mmc.fill(); mmc.stroke();
}
const hud = { speed: $('speed'), gear: $('gear'), rpm: $('rpmfill'), lap: $('lap'), time: $('time'), best: $('best'), last: $('last'), wrong: $('wrong'), toast: $('toast') };
let toastT = 0;
function toast(msg, sec = 2.2) { hud.toast.textContent = msg; hud.toast.style.opacity = 1; toastT = sec; }
let hudAcc = 0;
function updateHud(dt, phys) {
  toastT -= dt; if (toastT <= 0) hud.toast.style.opacity = 0;
  hudAcc += dt; if (hudAcc < 0.05) return; hudAcc = 0;
  hud.speed.textContent = Math.round(phys.speed * 3.6);
  hud.gear.textContent = phys.gear < 0 ? 'R' : (phys.speed < 0.5 && phys.throttle === 0 ? 'N' : phys.gear);
  hud.rpm.style.width = clamp((phys.rpm - 1000) / 7000, 0, 1) * 100 + '%';
  hud.rpm.style.background = phys.rpm > 7200 ? '#ff3b30' : '#ffcc00';
  hud.lap.textContent = 'LAP ' + (phys.lap + 1);
  hud.time.textContent = fmtTime(phys.lapTime);
  hud.best.textContent = fmtTime(phys.bestTime);
  hud.last.textContent = fmtTime(phys.lastTime);
  hud.wrong.style.display = phys.wrongWay ? 'block' : 'none';
  drawMinimap(phys);
}

/* ============================== game state ============================== */
let state = 'loading';
let phys = null;
let camMode = 0, camYaw = 0, camInit = false;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let menuAngle = 0;
let selectedId = null;
const CAM_NAMES = ['Chase', 'Far', 'Hood'];

function cycleCamera() { camMode = (camMode + 1) % 3; toast('Camera: ' + CAM_NAMES[camMode], 1.2); camInit = false; }

function resetCar() {
  if (!phys) return;
  phys.respawn(); toast('Back on track', 1.2);
}

function placeCarGroup(p) {
  carGroup.position.set(p.x, p.y, p.z);
  carGroup.rotation.set(-p.pitch, p.yaw, p.roll);
}

function enterMenu() {
  state = 'menu';
  $('menu').style.display = 'flex'; $('hudwrap').style.display = 'none'; $('touch').style.display = 'none';
  if (carGroup) placeCarGroup({ ...track.pose(START_INDEX, 0), pitch: 0, roll: 0 });
}
function toMenu() { enterMenu(); }

function startDrive() {
  if (!selectedId || !carCache[selectedId]) return;
  sound.init();
  showCar(carCache[selectedId]);
  phys = new CarPhysics(CARS[selectedId], track);
  phys.reset(START_INDEX);
  state = 'drive';
  $('menu').style.display = 'none'; $('hudwrap').style.display = 'block';
  $('touch').style.display = isTouch ? 'block' : 'none';
  camInit = false; camPos.set(0, 0, 0);
  toast('Go! Stay on the road — R resets the car', 3);
}

/* ============================== menu ============================== */
function buildMenu() {
  const list = $('cars'); list.innerHTML = '';
  for (const [id, spec] of Object.entries(CARS)) {
    const el = document.createElement('button'); el.className = 'card'; el.dataset.id = id;
    const bar = (v) => `<i style="width:${clamp(v, 0, 1) * 100}%"></i>`;
    el.innerHTML = `<div class="yr">${spec.year}</div><div class="nm">${spec.name}</div><div class="tg">${spec.tag}</div>
      <div class="st"><span>Speed</span><b>${bar(spec.maxKmh / 340)}</b></div>
      <div class="st"><span>Accel</span><b>${bar(spec.accel / 12)}</b></div>
      <div class="st"><span>Grip</span><b>${bar(spec.grip / 28)}</b></div><div class="ld"></div>`;
    el.addEventListener('click', () => selectCar(id));
    list.appendChild(el);
  }
}
async function selectCar(id) {
  selectedId = id;
  document.querySelectorAll('.card').forEach((c) => c.classList.toggle('sel', c.dataset.id === id));
  const card = document.querySelector(`.card[data-id="${id}"]`);
  const btn = $('start'); btn.disabled = true;
  if (!carCache[id]) { btn.textContent = 'Loading car…'; card.classList.add('loading'); }
  try {
    const g = await ensureCar(id, (p) => { card.querySelector('.ld').style.width = (p * 100) + '%'; btn.textContent = 'Loading car… ' + Math.round(p * 100) + '%'; });
    card.classList.remove('loading'); card.classList.add('ready');
    if (selectedId !== id) return;               // user picked another one meanwhile
    showCar(g); placeCarGroup({ ...track.pose(START_INDEX, 0), pitch: 0, roll: 0 });
    btn.disabled = false; btn.textContent = 'START ▶';
  } catch (e) { card.classList.remove('loading'); btn.textContent = 'Failed – tap to retry'; btn.disabled = false; retryId = id; showError(e.message); }
}
let retryId = null;
$('start').addEventListener('click', () => {
  if (retryId) { const id = retryId; retryId = null; $('err').style.display = 'none'; selectCar(id); return; }
  startDrive();
});

/* ============================== camera ============================== */
function updateCamera(dt, p) {
  const f = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  const carPos = new THREE.Vector3(p.x, p.y, p.z);
  if (camMode === 2) {                                   // hood / bumper cam
    const q = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    camera.position.set(p.x + q.x * 0.45, p.y + 1.12, p.z + q.z * 0.45);
    camera.rotation.order = 'YXZ'; camera.rotation.set(p.pitch * 0.6, p.yaw + Math.PI, 0);
    camera.fov += (74 + p.speed * 0.1 - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
    camInit = false; return;
  }
  const dist = camMode === 0 ? 6.4 : 10.5, height = camMode === 0 ? 2.1 : 3.8;
  // follow a blend of heading and velocity direction (nicer in drifts)
  let target = p.yaw;
  if (p.speed > 6) { const vyaw = Math.atan2(p.vx, p.vz); target = p.yaw + wrapAngle(vyaw - p.yaw) * 0.45; }
  if (!camInit) { camYaw = p.yaw; camInit = true; }
  camYaw = wrapAngle(camYaw + wrapAngle(target - camYaw) * Math.min(1, dt * 4.5));
  const d = dist + p.speed * 0.018;
  const cx = p.x - Math.sin(camYaw) * d, cz = p.z - Math.cos(camYaw) * d;
  const gy = track.heightAt(cx, cz, p.idx);
  const cy = Math.max(p.y + height, gy + 1.0);
  const want = new THREE.Vector3(cx, cy, cz);
  if (camPos.lengthSq() === 0 || !isFinite(camPos.x)) camPos.copy(want);
  camPos.lerp(want, Math.min(1, dt * 9));
  camera.position.copy(camPos);
  camLook.set(p.x + f.x * 4, p.y + 1.0, p.z + f.z * 4);
  camera.lookAt(camLook);
  const shake = p.hit * 0.08; if (shake > 0) camera.position.y += (Math.random() - 0.5) * shake;
  const fov = 60 + clamp(p.speed / 90, 0, 1) * 16;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
}
function updateMenuCamera(dt) {
  menuAngle += dt * 0.35;
  const p = track.pose(START_INDEX, 0), r = 7.2;
  camera.fov = 45; camera.updateProjectionMatrix();
  camera.position.set(p.x + Math.sin(menuAngle) * r, p.y + 2.1, p.z + Math.cos(menuAngle) * r);
  camera.lookAt(p.x, p.y + 0.55, p.z);
}

/* ============================== main loop ============================== */
const STEP = 1 / 120;
let acc = 0, last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (state === 'drive' && phys) {
    const inp = readInput();
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 20) { phys.step(STEP, inp); acc -= STEP; n++; if (phys.lapEvent) { toast('LAP ' + phys.lap + '  ' + fmtTime(phys.lastTime) + (phys.lastTime <= phys.bestTime ? '  ★ best' : ''), 3.5); } }
    placeCarGroup(phys);
    updateCamera(dt, phys);
    sun.position.set(phys.x - 120, phys.y + 200, phys.z + 80); sun.target.position.set(phys.x, phys.y, phys.z);
    sound.update(true, phys.rpm, phys.throttle, phys.slip, phys.speed, phys.hit);
    updateHud(dt, phys);
  } else if (state === 'menu' && carGroup) {
    updateMenuCamera(dt);
    sound.update(false, 1000, 0, 0, 0, 0);
  }
  renderer.render(scene, camera);
}

/* ============================== boot ============================== */
(async function boot() {
  try {
    await loadWorld();
    buildMinimap(); buildMenu();
    $('loading').style.display = 'none';
    enterMenu(); state = 'menu';
    camPos.set(0, 0, 0);
    requestAnimationFrame(frame);
    await selectCar('giulia-gtam');
  } catch (e) { showError(e.message || String(e)); $('loadtext').textContent = 'Failed to load: ' + (e.message || e); }
})();
