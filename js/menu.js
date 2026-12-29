// The in-headset menu: a canvas on a flat panel, used by pointing a controller and pulling the trigger.
import * as THREE from 'three';

const W = 1024, H = 860, WIDTH_M = 0.95;

const ROWS = [
  { key: 'move', label: 'Movement', options: [['joystick', 'Joystick'], ['hands', 'Hands']] },
  { key: 'turn', label: 'Turning', options: [['snap', 'Snap'], ['smooth', 'Smooth']] },
  { key: 'height', label: 'Head height in Hands mode', options: [[0.55, 'Low'], [0.65, 'Medium'], [0.75, 'High']] },
];

export class Menu {
  constructor(settings, onChange) {
    this.settings = settings;
    this.onChange = onChange;
    this.open = false;
    this.hover = null;
    this.canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH_M, WIDTH_M * H / W),
      new THREE.MeshBasicMaterial({ map: this.texture, depthTest: false, transparent: true, toneMapped: false }),
    );
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;

    this.buttons = [];
    ROWS.forEach((row, i) => {
      const gap = 20, w = (W - 120 - gap * (row.options.length - 1)) / row.options.length;
      row.options.forEach(([value, text], j) => {
        this.buttons.push({ key: row.key, value, text, x: 60 + j * (w + gap), y: 180 + i * 185, w, h: 100 });
      });
    });
    this.buttons.push({ key: 'close', text: 'Close', x: 60, y: 715, w: W - 120, h: 90 });
    this.draw();
  }

  // head: {position, yaw} in the rig's space. The menu rides with the rig, so it stays put as you move.
  toggle(head) {
    this.open = !this.open;
    this.mesh.visible = this.open;
    this.hover = null;
    if (!this.open) return;
    this.mesh.position.set(0, -0.05, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), head.yaw).add(head.position);
    this.mesh.rotation.set(0, head.yaw, 0);
    this.draw();
  }

  // Returns {button, distance} for a ray, or null if it misses the panel.
  hit(raycaster) {
    const [h] = raycaster.intersectObject(this.mesh);
    if (!h) return null;
    const x = h.uv.x * W, y = (1 - h.uv.y) * H;
    const button = this.buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ?? null;
    return { button, distance: h.distance };
  }

  setHover(button) {
    if (button === this.hover) return;
    this.hover = button;
    this.draw();
  }

  press(button, head) {
    if (button.key === 'close') return this.toggle(head);
    this.settings[button.key] = button.value;
    this.onChange();
    this.draw();
  }

  draw() {
    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#0d1a1c';
    c.strokeStyle = '#4f9a91';
    c.lineWidth = 4;
    c.beginPath(); c.roundRect(4, 4, W - 8, H - 8, 20); c.fill(); c.stroke();
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = '#e6efe9';
    c.font = '700 56px Georgia, serif';
    c.fillText('Menu', 60, 72);
    c.font = '500 34px system-ui, sans-serif';
    c.fillStyle = '#9db5b0';
    ROWS.forEach((row, i) => c.fillText(row.label, 60, 150 + i * 185));
    c.textAlign = 'center';
    for (const b of this.buttons) {
      const on = b.key !== 'close' && this.settings[b.key] === b.value;
      c.fillStyle = on ? '#e8b64c' : b === this.hover ? '#2f5f5b' : '#1b3335';
      c.beginPath(); c.roundRect(b.x, b.y, b.w, b.h, 12); c.fill();
      if (b === this.hover) { c.strokeStyle = '#e6efe9'; c.lineWidth = 5; c.stroke(); }
      c.fillStyle = on ? '#1d1503' : '#e6efe9';
      c.font = '600 42px system-ui, sans-serif';
      c.fillText(b.text, b.x + b.w / 2, b.y + b.h / 2 + 2);
    }
    this.texture.needsUpdate = true;
  }
}
