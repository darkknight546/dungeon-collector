import * as THREE from 'three';
import { boxes, buildWorld } from './world.js';
import { Locomotion } from './locomotion.js';
import { Menu } from './menu.js';

// --- Settings, remembered between visits ---
const SAVE_KEY = 'dungeon-collector-settings';
const CHOICES = { move: ['joystick', 'hands'], turn: ['snap', 'smooth'], height: [0.55, 0.65, 0.75] };
const settings = { move: 'joystick', turn: 'snap', height: 0.65 };
try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY)) ?? {};
  for (const k in CHOICES) if (CHOICES[k].includes(saved[k])) settings[k] = saved[k];
} catch { /* first visit, or storage is blocked */ }
const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(settings)); } catch { /* keep playing */ } };

// --- Scene ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
buildWorld(scene);
scene.add(new THREE.HemisphereLight(0xdff5ee, 0x4a3f33, 2.5));

const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(70, 1, 0.03, 100);
rig.add(camera);

function flatView() { // what the web page shows behind the text
  rig.position.set(0, 0, 0);
  rig.rotation.set(0, 0, 0);
  camera.position.set(-1.5, 2.6, 5);
  camera.rotation.set(-0.25, 0, 0);
  camera.fov = 70;
  resize();
}
function resize() {
  if (renderer.xr.isPresenting) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);

const loco = new Locomotion(boxes, settings);
const menu = new Menu(settings, save);
rig.add(menu.mesh);

// --- Hands and pointers ---
const handViews = {};
for (const side of ['left', 'right']) {
  const mirror = side === 'left' ? 1 : -1;
  const hand = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: side === 'left' ? 0x6fb7ad : 0xe8b64c });
  const part = (geometry, x, y, z) => {
    const m = new THREE.Mesh(geometry, skin);
    m.position.set(x, y, z);
    hand.add(m);
    return m;
  };
  part(new THREE.SphereGeometry(0.05, 16, 12), 0, 0, 0).scale.set(0.65, 1, 1);
  for (let i = 0; i < 4; i++) part(new THREE.CapsuleGeometry(0.011, 0.045, 4, 8), 0, 0.034 - i * 0.023, -0.058).rotation.x = Math.PI / 2;
  part(new THREE.CapsuleGeometry(0.013, 0.035, 4, 8), mirror * 0.025, 0.04, -0.02).rotation.x = Math.PI / 3;
  hand.visible = false;
  scene.add(hand);

  const pointer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0015, 0.0025, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.5),
    new THREE.MeshBasicMaterial({ color: 0xe6efe9, depthTest: false, transparent: true }),
  );
  pointer.renderOrder = 11;
  pointer.visible = false;
  rig.add(pointer);
  handViews[side] = { hand, pointer, trigger: false };
}

// --- One frame in the headset ---
const headPos = new THREE.Vector3();
const headQuat = new THREE.Quaternion();
const forward = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
let xDown = false;
let lastTime = 0;
let needsRespawn = true;

function pulse(source, strength, ms) {
  source.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch?.(() => {});
}

function vrFrame(time, frame) {
  const dt = lastTime ? (time - lastTime) / 1000 : 0;
  lastTime = time;
  const space = renderer.xr.getReferenceSpace();
  const viewer = frame.getViewerPose(space);
  if (!viewer) return;

  headPos.copy(viewer.transform.position);
  headQuat.copy(viewer.transform.orientation);
  forward.set(0, 0, -1).applyQuaternion(headQuat);
  // Looking almost straight up or down, "forward" is unreliable: keep the last good direction.
  if (Math.hypot(forward.x, forward.z) > 0.1) loco.headYaw = Math.atan2(-forward.x, -forward.z);
  const head = { position: headPos, yaw: loco.headYaw ?? 0 };

  const input = { head: headPos, hands: { left: null, right: null }, move: { x: 0, y: 0 }, turn: 0 };
  const sources = {};
  for (const source of renderer.xr.getSession().inputSources) {
    const side = source.handedness;
    if (!handViews[side] || !source.gripSpace || !source.gamepad) continue;
    const { axes, buttons } = source.gamepad;
    const grip = frame.getPose(source.gripSpace, space);
    sources[side] = { source, grip, trigger: !!buttons[0]?.pressed };
    if (grip) input.hands[side] = new THREE.Vector3().copy(grip.transform.position);
    if (side === 'left') {
      input.move = { x: axes[2] ?? 0, y: axes[3] ?? 0 };
      const x = !!buttons[4]?.pressed; // X on Quest Touch controllers
      if (x && !xDown) { menu.toggle(head); pulse(source, 0.4, 25); }
      xDown = x;
    } else {
      input.turn = axes[2] ?? 0;
    }
  }

  // Menu pointing. Positions here are in the rig's own space, where the menu lives.
  let hover = null, pressed = null;
  menu.mesh.updateMatrixWorld();
  rig.updateMatrixWorld();
  for (const side of ['left', 'right']) {
    const view = handViews[side], s = sources[side];
    const ray = menu.open && s && frame.getPose(s.source.targetRaySpace, space);
    view.pointer.visible = !!ray;
    if (ray) {
      view.pointer.position.copy(ray.transform.position);
      view.pointer.quaternion.copy(ray.transform.orientation);
      raycaster.ray.origin.copy(view.pointer.position).applyMatrix4(rig.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyQuaternion(view.pointer.quaternion).transformDirection(rig.matrixWorld);
      const hit = menu.hit(raycaster);
      view.pointer.scale.z = hit?.distance ?? 1.5;
      if (hit?.button) {
        hover = hit.button;
        if (s.trigger && !view.trigger) { pressed = hit.button; pulse(s.source, 0.5, 30); }
      }
    }
    view.trigger = !!s?.trigger;
  }
  if (menu.open) menu.setHover(hover);
  if (pressed) menu.press(pressed, head);

  if (needsRespawn) { loco.mode = null; needsRespawn = false; }
  input.menuOpen = menu.open;
  loco.update(dt || 1 / 72, input);
  rig.position.copy(loco.pos);
  rig.rotation.y = loco.yaw;

  for (const side of ['left', 'right']) {
    const view = handViews[side], h = loco.hands[side], s = sources[side];
    view.hand.visible = h.valid;
    if (!h.valid) continue;
    view.hand.position.copy(h.shown);
    view.hand.quaternion.copy(rig.quaternion).multiply(headQuat.copy(s.grip.transform.orientation));
    if (h.justTouched) pulse(s.source, 0.5, 35);
  }
}

renderer.setAnimationLoop((time, frame) => {
  if (renderer.xr.isPresenting && frame) vrFrame(time, frame);
  renderer.render(scene, camera);
});
flatView();

// --- Enter VR ---
const page = document.getElementById('page');
const enter = document.getElementById('enter');
const status = document.getElementById('status');

async function checkHeadset() {
  const ok = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  enter.disabled = !ok;
  status.textContent = ok ? 'Headset ready.' : 'No VR headset found. Open this page in the browser on your headset.';
}
navigator.xr?.addEventListener?.('devicechange', checkHeadset);
checkHeadset();

enter.addEventListener('click', async () => {
  enter.disabled = true;
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
    session.addEventListener('end', () => {
      if (menu.open) menu.toggle();
      for (const v of Object.values(handViews)) v.hand.visible = v.pointer.visible = false;
      page.hidden = false;
      checkHeadset();
      setTimeout(flatView);
    });
    lastTime = 0;
    xDown = false;
    needsRespawn = true;
    await renderer.xr.setSession(session);
    page.hidden = true;
  } catch (error) {
    status.textContent = `VR could not start: ${error.message}`;
    enter.disabled = false;
  }
});

window.game = { loco, menu, settings, renderer, camera, rig }; // handy in the browser console, and used by the tests
