import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const root = document.querySelector('#game-root');
const video = document.querySelector('#camera');
const startButton = document.querySelector('#start-button');
const menu = document.querySelector('#menu');
const hud = document.querySelector('#hud');
const statusEl = document.querySelector('#status');
const handStateEl = document.querySelector('#hand-state');
const countEl = document.querySelector('#object-count');
const errorEl = document.querySelector('#error');
const spawnButton = document.querySelector('#spawn-button');
const resetButton = document.querySelector('#reset-button');
const vrButton = document.querySelector('#vr-button');

let scene, renderer, cameraLeft, cameraRight, world;
let running = false;
let splitView = true;
let handsDetector = null;
let lastHandSeen = 0;
let handTarget = new THREE.Vector3(0, 1.35, -1.0);
let handVelocity = new THREE.Vector3();
let previousHand = null;
let pinching = false;
let heldBody = null;
let heldMesh = null;
let heldOffset = new CANNON.Vec3(0, 0, 0);
const objects = [];
const clock = new THREE.Clock();

function setStatus(message) { statusEl.textContent = message; }
function showError(message) { errorEl.textContent = message; errorEl.classList.remove('hidden'); }

function initScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a1020);
  scene.fog = new THREE.Fog(0x0a1020, 5, 18);
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  cameraLeft = new THREE.PerspectiveCamera(72, aspect / 2, 0.05, 100);
  cameraRight = new THREE.PerspectiveCamera(72, aspect / 2, 0.05, 100);
  cameraLeft.position.set(-0.032, 1.6, 3.6);
  cameraRight.position.set(0.032, 1.6, 3.6);
  cameraLeft.lookAt(0, 1.2, -2);
  cameraRight.lookAt(0, 1.2, -2);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.domElement.id = 'game-canvas';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  root.insertBefore(renderer.domElement, root.firstChild);

  scene.add(new THREE.HemisphereLight(0x9dbdff, 0x263044, 1.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 7, 4); key.castShadow = true; scene.add(key);
  const glow = new THREE.PointLight(0x36cfff, 18, 9); glow.position.set(-2, 2.7, -2); scene.add(glow);

  world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true;
  world.defaultContactMaterial.friction = 0.45;
  world.defaultContactMaterial.restitution = 0.28;

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x17243a, roughness: 0.88 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(12, 0.2, 12), floorMat);
  floor.position.set(0, -0.12, -2); floor.receiveShadow = true; scene.add(floor);
  addStaticBox(0, -0.12, -2, 12, 0.2, 12);
  const grid = new THREE.GridHelper(12, 24, 0x3c6685, 0x253a55); grid.position.set(0, 0.001, -2); scene.add(grid);
  addStaticBox(0, 1.5, -8, 12, 3, 0.2);
  addStaticBox(-6, 1.5, -2, 0.2, 3, 12);
  addStaticBox(6, 1.5, -2, 0.2, 3, 12);

  createHandVisual();
  for (let i = 0; i < 5; i++) spawnObject((Math.random() - 0.5) * 2, 1 + i * 0.35, -1.5 - Math.random() * 2, i % 2 === 0 ? 'box' : 'ball');
  window.addEventListener('resize', onResize);
}

let handGroup;
function createHandVisual() {
  handGroup = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshStandardMaterial({ color: 0x51ddff, roughness: 0.35, metalness: 0.1 }));
  palm.scale.set(1.0, 0.65, 1.25); palm.castShadow = true; handGroup.add(palm);
  const tipGeo = new THREE.SphereGeometry(0.035, 10, 8);
  for (let i = 0; i < 5; i++) { const f = new THREE.Mesh(tipGeo, new THREE.MeshStandardMaterial({ color: 0xc7f7ff })); f.position.set((i - 2) * 0.055, 0.02, -0.16); handGroup.add(f); }
  scene.add(handGroup);
}

function addStaticBox(x, y, z, sx, sy, sz) {
  const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2)), position: new CANNON.Vec3(x, y, z) });
  world.addBody(body);
}

function spawnObject(x = 0, y = 1.7, z = -1.6, type = 'box') {
  const color = new THREE.Color().setHSL(Math.random(), 0.72, 0.58);
  let mesh, shape;
  if (type === 'ball') {
    const r = 0.16;
    mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.12 }));
    shape = new CANNON.Sphere(r);
  } else {
    const s = 0.28;
    mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.08 }));
    shape = new CANNON.Box(new CANNON.Vec3(s / 2, s / 2, s / 2));
  }
  mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  const body = new CANNON.Body({ mass: 0.7, shape, position: new CANNON.Vec3(x, y, z), linearDamping: 0.08, angularDamping: 0.12 });
  body.allowSleep = true; world.addBody(body); objects.push({ mesh, body });
  countEl.textContent = `วัตถุ: ${objects.length}`;
}

function removeAllObjects() {
  for (const item of objects) { scene.remove(item.mesh); world.removeBody(item.body); }
  objects.length = 0; heldBody = null; heldMesh = null;
  countEl.textContent = 'วัตถุ: 0';
}

async function startCameraAndTracking() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง กรุณาใช้ Chrome และเปิดผ่าน HTTPS');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = stream;
  await video.play();
  if (!window.Hands) throw new Error('โหลดระบบ Hand Tracking ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วรีเฟรชหน้า');
  handsDetector = new window.Hands({ locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}` });
  handsDetector.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.62, minTrackingConfidence: 0.58 });
  handsDetector.onResults(onHandResults);
  processCameraFrames();
}

async function processCameraFrames() {
  if (!running || !handsDetector || video.readyState < 2) { if (running) requestAnimationFrame(processCameraFrames); return; }
  try { await handsDetector.send({ image: video }); } catch (e) { console.warn('Hand tracking frame failed', e); }
  requestAnimationFrame(processCameraFrames);
}

function onHandResults(results) {
  const list = results.multiHandLandmarks;
  if (!list || !list.length) {
    if (Date.now() - lastHandSeen > 250) { handStateEl.textContent = 'ไม่พบมือ — ยกมือให้กล้องเห็น'; if (heldBody) releaseHeld(); }
    return;
  }
  lastHandSeen = Date.now();
  const lm = list[0];
  const palmX = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5;
  const palmY = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;
  // Convert camera image coordinates to a reachable point in front of the player.
  const target = new THREE.Vector3((0.5 - palmX) * 3.2, 2.35 - palmY * 2.5, -1.05);
  if (previousHand) handVelocity.copy(target).sub(previousHand).multiplyScalar(1 / Math.max(clock.getDelta(), 0.016));
  previousHand = target.clone();
  handTarget.lerp(target, 0.42);
  handGroup.position.copy(handTarget);
  handGroup.rotation.y = (palmX - 0.5) * 0.6;
  const pinchDistance = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
  const nowPinching = pinchDistance < 0.055;
  handStateEl.textContent = nowPinching ? 'กำลังจับ / หนีบนิ้ว' : 'พบมือ — แบมือเพื่อปล่อย';
  if (nowPinching && !pinching) tryGrab();
  if (!nowPinching && pinching) releaseHeld();
  pinching = nowPinching;
}

function tryGrab() {
  let nearest = null, nearestDist = 0.48;
  for (const item of objects) {
    const p = item.mesh.position;
    const d = p.distanceTo(handTarget);
    if (d < nearestDist) { nearest = item; nearestDist = d; }
  }
  if (!nearest) return;
  heldBody = nearest.body; heldMesh = nearest.mesh;
  heldBody.wakeUp();
  heldBody.collisionResponse = false;
  heldBody.velocity.set(0, 0, 0); heldBody.angularVelocity.set(0, 0, 0);
  heldOffset.set(0, 0, 0);
}

function releaseHeld() {
  if (!heldBody) return;
  heldBody.collisionResponse = true;
  heldBody.velocity.set(handVelocity.x * 0.8, handVelocity.y * 0.8, handVelocity.z * 0.8);
  heldBody.wakeUp(); heldBody = null; heldMesh = null;
}

function updatePhysics(dt) {
  world.step(1 / 60, Math.min(dt, 0.05), 3);
  if (heldBody) {
    const p = handTarget;
    heldBody.position.set(p.x, p.y, p.z);
    heldBody.velocity.set(0, 0, 0);
    heldBody.quaternion.set(0, 0, 0, 1);
  }
  for (const item of objects) {
    item.mesh.position.set(item.body.position.x, item.body.position.y, item.body.position.z);
    item.mesh.quaternion.set(item.body.quaternion.x, item.body.quaternion.y, item.body.quaternion.z, item.body.quaternion.w);
  }
}

function render() {
  requestAnimationFrame(render);
  if (!running) return;
  const dt = clock.getDelta(); updatePhysics(dt);
  const w = renderer.domElement.width, h = renderer.domElement.height;
  renderer.setScissorTest(true);
  if (splitView) {
    renderer.setViewport(0, 0, w / 2, h); renderer.setScissor(0, 0, w / 2, h); renderer.render(scene, cameraLeft);
    renderer.setViewport(w / 2, 0, w / 2, h); renderer.setScissor(w / 2, 0, w / 2, h); renderer.render(scene, cameraRight);
  } else {
    renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h); renderer.render(scene, cameraLeft);
  }
  renderer.setScissorTest(false);
}

function onResize() {
  if (!renderer) return;
  renderer.setSize(window.innerWidth, window.innerHeight);
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  cameraLeft.aspect = splitView ? aspect / 2 : aspect; cameraRight.aspect = aspect / 2;
  cameraLeft.updateProjectionMatrix(); cameraRight.updateProjectionMatrix();
}

startButton.addEventListener('click', async () => {
  startButton.disabled = true; startButton.textContent = 'กำลังเปิดกล้อง...';
  try {
    initScene(); running = true; menu.classList.add('hidden'); hud.classList.remove('hidden');
    setStatus('กำลังเริ่ม Hand Tracking...');
    await startCameraAndTracking();
    setStatus('พร้อมเล่น — หนีบนิ้วโป้งกับนิ้วชี้เพื่อจับ');
    render();
  } catch (error) {
    console.error(error); showError(error.message || 'เริ่มเกมไม่สำเร็จ');
    startButton.disabled = false; startButton.textContent = 'ลองอีกครั้ง';
    menu.classList.remove('hidden'); hud.classList.add('hidden'); running = false;
  }
});
spawnButton.addEventListener('click', () => spawnObject((Math.random() - 0.5) * 1.4, 2.1, -1.4, Math.random() > 0.5 ? 'ball' : 'box'));
resetButton.addEventListener('click', () => { removeAllObjects(); for (let i = 0; i < 5; i++) spawnObject((Math.random() - 0.5) * 2, 1 + i * 0.35, -1.5 - Math.random() * 2, i % 2 === 0 ? 'box' : 'ball'); });
vrButton.addEventListener('click', () => { splitView = !splitView; vrButton.textContent = splitView ? 'VR: แบ่งจอ' : 'จอปกติ'; onResize(); });
