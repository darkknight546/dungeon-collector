// Moves the player. The "rig" is the play space: the headset and controllers sit inside it,
// and walking, turning and falling all work by moving the rig.
import { Vector3 } from 'three';
import { pushOut, sweep } from './collide.js';

export const TUNING = {
  gravity: 9.8,
  walkSpeed: 2.5,        // m/s with the stick fully forward
  stepHeight: 0.3,       // tallest ledge the joystick walks up
  deadzone: 0.15,
  snapDegrees: 45,
  smoothDegrees: 120,    // per second
  handRadius: 0.055,
  armLength: 1.0,        // furthest a hand can get from the head
  unstick: 0.8,          // a planted hand lets go when the real hand is this far away
  launchSpeed: 0.4,      // slower pushes than this don't throw you
  launchBoost: 1.1,
  maxLaunch: 6.5,
  velocityWindow: 0.08,  // seconds of motion averaged for a launch
};
const BODY_R = 0.15;
const UP = new Vector3(0, 1, 0);

export class Locomotion {
  constructor(boxes, settings) {
    this.boxes = boxes;
    this.settings = settings; // { move:'joystick'|'hands', turn:'snap'|'smooth', height }
    this.pos = new Vector3();
    this.yaw = 0;
    this.vel = new Vector3();
    this.head = new Vector3();       // world
    this.headLocal = new Vector3(0, 1.6, 0);
    this.hands = {};
    for (const side of ['left', 'right']) {
      this.hands[side] = { local: new Vector3(), last: new Vector3(), shown: new Vector3(), valid: false, touching: false, justTouched: false };
    }
    this.history = [];
    this.snapReady = true;
    this.grounded = false;
    this.mode = null;
  }

  toWorld(local, out) { return out.copy(local).applyAxisAngle(UP, this.yaw).add(this.pos); }

  // In hands mode the eyes ride a fixed height above whatever the body rests on, however tall
  // the player is and whether they sit or stand. In joystick mode the real height is used.
  eyeHeight() { return this.settings.move === 'hands' ? this.settings.height : this.headLocal.y; }

  placeFeet(y) {
    this.pos.y = y + this.eyeHeight() - this.headLocal.y;
    this.toWorld(this.headLocal, this.head);
    this.vel.set(0, 0, 0);
    this.history.length = 0;
    this.releaseHands();
  }

  respawn() {
    this.yaw = 0;
    this.pos.set(-this.headLocal.x, 0, -this.headLocal.z);
    this.mode = this.settings.move;
    this.placeFeet(0);
  }

  releaseHands() {
    for (const h of Object.values(this.hands)) {
      h.touching = h.justTouched = h.tracked = false;
    }
  }

  // input: { head:Vector3, hands:{left:Vector3|null,right:Vector3|null}, move:{x,y}, turn:number, menuOpen }
  update(dt, input) {
    dt = Math.min(dt, 0.05);
    if (dt <= 0) return;
    const feet = this.head.y - (this.mode === 'hands' ? this.bodyHeight : this.headLocal.y);
    this.headLocal.copy(input.head);
    if (this.mode === null) this.respawn();
    else if (this.mode !== this.settings.move || (this.mode === 'hands' && this.bodyHeight !== this.settings.height)) {
      this.mode = this.settings.move;
      this.placeFeet(feet);
    }
    this.bodyHeight = this.settings.height;

    for (const side of ['left', 'right']) {
      const h = this.hands[side];
      h.valid = !!input.hands[side];
      h.justTouched = false;
      if (h.valid) h.local.copy(input.hands[side]);
    }

    if (!input.menuOpen) this.turn(dt, input.turn);
    if (this.mode === 'hands') this.updateHands(dt, input.menuOpen);
    else this.updateJoystick(dt, input.menuOpen ? { x: 0, y: 0 } : input.move);

    if (this.head.y < -5) this.respawn();
  }

  turn(dt, x) {
    let angle = 0;
    if (this.settings.turn === 'snap') {
      if (Math.abs(x) < 0.4) this.snapReady = true;
      else if (Math.abs(x) > 0.7 && this.snapReady) {
        this.snapReady = false;
        angle = -Math.sign(x) * TUNING.snapDegrees;
      }
    } else {
      this.snapReady = false; // switching to snap with the stick held must not turn at once
      if (Math.abs(x) > TUNING.deadzone) {
        const amount = (Math.abs(x) - TUNING.deadzone) / (1 - TUNING.deadzone);
        angle = -Math.sign(x) * amount * TUNING.smoothDegrees * dt;
      }
    }
    if (!angle) return;
    angle *= Math.PI / 180;
    // Turn around the head, not the middle of the play space.
    this.toWorld(this.headLocal, this.head);
    this.pos.sub(this.head).applyAxisAngle(UP, angle).add(this.head);
    this.yaw += angle;
    for (const h of Object.values(this.hands)) {
      if (!h.tracked) continue;
      const turned = h.last.clone().sub(this.head).applyAxisAngle(UP, angle).add(this.head);
      sweep(this.head, turned, TUNING.handRadius, this.boxes, h.last);
    }
  }

  // --- Joystick -----------------------------------------------------------

  updateJoystick(dt, stick) {
    this.toWorld(this.headLocal, this.head);
    const size = Math.min(1, Math.hypot(stick.x, stick.y));
    if (size > TUNING.deadzone) {
      const speed = TUNING.walkSpeed * (size - TUNING.deadzone) / (1 - TUNING.deadzone);
      const dir = new Vector3(stick.x, 0, stick.y).normalize().applyAxisAngle(UP, this.yaw + (this.headYaw ?? 0));
      this.pos.addScaledVector(dir, speed * dt);
    }

    // Body: a column of spheres from just above step height to the eyes.
    const r = 0.2;
    const c = new Vector3();
    for (let y = TUNING.stepHeight + r + 0.01; ; y += r) {
      const top = Math.max(this.headLocal.y, TUNING.stepHeight + r + 0.01);
      const at = Math.min(y, top);
      this.toWorld(this.headLocal, c);
      c.y = this.pos.y + at;
      const x = c.x, z = c.z;
      pushOut(c, r, this.boxes);
      this.pos.x += c.x - x;
      this.pos.z += c.z - z;
      if (at === top) break;
    }

    // Floor under the feet.
    this.toWorld(this.headLocal, this.head);
    let floor = -Infinity;
    for (const b of this.boxes) {
      const dx = this.head.x - Math.min(Math.max(this.head.x, b.min.x), b.max.x);
      const dz = this.head.z - Math.min(Math.max(this.head.z, b.min.z), b.max.z);
      if (dx * dx + dz * dz < 0.12 * 0.12 && b.max.y <= this.pos.y + TUNING.stepHeight + 0.01) floor = Math.max(floor, b.max.y);
    }
    this.vel.x = this.vel.z = 0;
    this.vel.y -= TUNING.gravity * dt;
    this.pos.y += this.vel.y * dt;
    this.grounded = this.pos.y <= floor;
    if (this.grounded) {
      this.vel.y = 0;
      this.pos.y = Math.min(floor, this.pos.y + 0.02 + 2.5 * dt); // ease up steps
    }
    this.toWorld(this.headLocal, this.head);
    for (const h of Object.values(this.hands)) if (h.valid) this.toWorld(h.local, h.shown);
  }

  // --- Hands --------------------------------------------------------------
  // Each hand is a small ball. When it meets a surface it stays planted there, and the body
  // moves instead, by however far the real hand has gone past the planted one.

  handTarget(h, out) {
    this.toWorld(h.local, out);
    const reach = out.distanceTo(this.head);
    if (reach > TUNING.armLength) out.lerp(this.head, 1 - TUNING.armLength / reach);
    return out;
  }

  updateHands(dt, paused) {
    const before = this.pos.clone();
    this.vel.y -= TUNING.gravity * dt;
    this.moveBody(this.vel.clone().multiplyScalar(dt));

    const target = new Vector3(), rest = new Vector3(), aim = new Vector3();
    const active = [];
    for (const h of Object.values(this.hands)) {
      if (!h.valid || paused) { h.touching = h.tracked = false; continue; }
      if (!h.tracked) { // first frame: start from the head so a hand never begins behind a wall
        sweep(this.head, this.handTarget(h, target), TUNING.handRadius, this.boxes, h.last);
        h.tracked = true;
      }
      active.push(h);
    }

    // How far does each hand want to push the body?
    const push = new Vector3();
    let planted = 0;
    for (const h of active) {
      this.handTarget(h, target);
      aim.copy(target);
      aim.y -= 2 * TUNING.gravity * dt * dt; // tiny downward nudge keeps a resting hand planted
      h.hit = sweep(h.last, aim, TUNING.handRadius, this.boxes, rest);
      if (h.hit) { push.add(rest).sub(target); planted++; }
    }
    if (planted === 2) push.multiplyScalar(0.5);
    if (planted) this.vel.set(0, 0, 0);
    if (planted) this.moveBody(push);

    // Settle the hands where they end up after the body has moved.
    for (const h of active) {
      this.handTarget(h, target);
      const blocked = sweep(h.last, target, TUNING.handRadius, this.boxes, rest);
      let touching = h.hit || blocked;
      if (rest.distanceTo(target) > TUNING.unstick) {
        sweep(this.head, target, TUNING.handRadius, this.boxes, rest);
        touching = false;
      }
      h.last.copy(rest);
      h.justTouched = touching && !h.touching;
      h.touching = touching;
    }

    // Average recent motion, so letting go of a push throws you.
    this.history.push({ dt, move: this.pos.clone().sub(before) });
    let time = this.history.reduce((t, s) => t + s.dt, 0);
    while (this.history.length > 1 && time - this.history[0].dt >= TUNING.velocityWindow) time -= this.history.shift().dt;
    if (planted) {
      const avg = this.history.reduce((v, s) => v.add(s.move), new Vector3()).divideScalar(time);
      if (avg.length() > TUNING.launchSpeed) this.vel.copy(avg).multiplyScalar(TUNING.launchBoost).clampLength(0, TUNING.maxLaunch);
    } else if (this.grounded) {
      const drag = Math.exp(-6 * dt);
      this.vel.x *= drag;
      this.vel.z *= drag;
    }

    for (const h of Object.values(this.hands)) {
      if (h.valid) h.shown.copy(h.tracked ? h.last : this.toWorld(h.local, target));
    }
  }

  // Moves the body by delta, sliding along anything solid.
  moveBody(delta) {
    const steps = Math.max(1, Math.ceil(delta.length() / (BODY_R * 0.5)));
    const c = new Vector3();
    this.grounded = false;
    const onPush = (n) => {
      const into = this.vel.dot(n);
      if (into < 0) this.vel.addScaledVector(n, -into);
      if (n.y > 0.6) this.grounded = true;
    };
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(delta, 1 / steps);
      const low = this.settings.height - BODY_R;
      for (const drop of [low, low / 2, 0]) {
        this.toWorld(this.headLocal, this.head);
        c.copy(this.head);
        c.y -= drop;
        const start = c.clone();
        pushOut(c, BODY_R, this.boxes, onPush);
        this.pos.add(c).sub(start);
      }
    }
    this.toWorld(this.headLocal, this.head);
  }
}
