// Plays the game in Chrome with a simulated Quest 3.
// Usage: node test/vr.mjs joystick   or   node test/vr.mjs hands   (they can run side by side)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const iwer = path.join(path.dirname(require.resolve('iwer/package.json')), 'build/iwer.min.js');
const root = path.join(import.meta.dirname, '..');
const shots = process.env.SHOTS;
const group = process.argv[2];
if (!['joystick', 'hands'].includes(group)) { console.error('Say which part to test: joystick or hands'); process.exit(2); }

const types = { '.html': 'text/html', '.js': 'text/javascript' };
const server = http.createServer(async (req, res) => {
  const file = path.join(root, req.url === '/' ? 'index.html' : path.normalize(req.url));
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'text/plain' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript({ path: iwer });
await page.addInitScript(() => {
  window.xr = new IWER.XRDevice(IWER.metaQuest3);
  xr.installRuntime({ forceInstall: true });
  xr.stereoEnabled = false;
  // What a player who picked the old Low head height still has saved
  localStorage.setItem('dungeon-collector-settings', '{"move":"joystick","turn":"snap","height":0.55}');
  window.frames = (n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); });
  window.wait = async (ms) => { const t = performance.now(); while (performance.now() - t < ms) await frames(1); };
  window.tap = async (hand, id) => { xr.controllers[hand].updateButtonValue(id, 1); await frames(4); xr.controllers[hand].updateButtonValue(id, 0); await frames(4); };
  window.place = (hand, x, y, z) => xr.controllers[hand].position.set(x, y, z);
  // Moves both hands in a straight line, in play-space metres
  window.glide = async (from, to, ms) => {
    const t = performance.now();
    for (let k = 0; k < 1;) {
      k = Math.min(1, (performance.now() - t) / ms);
      const p = from.map((v, i) => v + (to[i] - v) * k);
      place('left', -0.2 + p[0], p[1], p[2]); place('right', 0.2 + p[0], p[1], p[2]);
      await frames(1);
    }
  };
  window.state = () => ({ x: game.loco.head.x, y: game.loco.head.y, z: game.loco.head.z, yaw: game.loco.yaw * 180 / Math.PI });
});
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForSelector('#enter:not([disabled])');
if (shots && group === 'joystick') await page.screenshot({ path: `${shots}/page.png` });

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${JSON.stringify(detail)}`); };
const near = (a, b, e) => Math.abs(a - b) <= e;

await page.click('#enter');
await page.evaluate(async () => { xr.position.set(0, 1.65, 0); place('left', -0.2, 1.2, -0.3); place('right', 0.2, 1.2, -0.3); await wait(500); });

let r;
// Point the right controller at a menu button and pull the trigger, as a player would.
await page.evaluate(() => {
  window.choose = async (key, value) => {
    if (!game.menu.open) await tap('left', 'x-button');
    const b = game.menu.buttons.find((b) => b.key === key && (value === undefined || b.value === value));
    const m = game.menu.mesh, P = m.position.constructor, Q = m.quaternion.constructor;
    const { canvas } = game.menu, panel = m.geometry.parameters;
    const spot = new P(((b.x + b.w / 2) / canvas.width - 0.5) * panel.width, (0.5 - (b.y + b.h / 2) / canvas.height) * panel.height, 0).applyQuaternion(m.quaternion).add(m.position);
    const c = xr.controllers.right;
    const o = game.camera.position.clone(); o.y -= 0.3; c.position.set(o.x, o.y, o.z);
    const q = new Q().setFromUnitVectors(new P(0, 0, -1), spot.sub(o).normalize());
    c.quaternion.set(q.x, q.y, q.z, q.w);
    // The ray is offset from the grip on a real controller; correct the aim using the actual pointer.
    await frames(4);
    window.lastHover = game.menu.hover && [game.menu.hover.key, game.menu.hover.value];
    await tap('right', 'trigger');
    c.quaternion.set(0, 0, 0, 1);
  };
});

if (group === 'joystick') {
  r = await page.evaluate(() => state());
  check('joystick mode starts at real head height', near(r.y, 1.65, 0.02), r);

  r = await page.evaluate(async () => { const a = state(); const t = performance.now(); xr.controllers.left.updateAxes('thumbstick', 0, -1); await wait(1000); xr.controllers.left.updateAxes('thumbstick', 0, 0); await frames(3); return { a, b: state() }; });
  check('left stick walks forward', r.b.z < r.a.z - 1 && near(r.b.x, r.a.x, 0.01) && near(r.b.y, r.a.y, 0.01), r);

  r = await page.evaluate(async () => { const a = state(); xr.controllers.right.updateAxes('thumbstick', 1, 0); await wait(400); const b = state(); xr.controllers.right.updateAxes('thumbstick', 0, 0); await frames(4); return { a, b }; });
  check('snap turn moves once, 45 degrees right, head stays put', near(r.b.yaw - r.a.yaw, -45, 0.01) && near(r.a.x, r.b.x, 0.001) && near(r.a.z, r.b.z, 0.001), r);

  r = await page.evaluate(() => game.menu.buttons.map((b) => b.text));
  check('menu offers movement and turning, nothing else', r.join() === 'Joystick,Hands,Snap,Smooth,Close', r);

  r = await page.evaluate(async () => { await tap('left', 'x-button'); const open = game.menu.open; await tap('left', 'x-button'); return { open, after: game.menu.open }; });
  check('X opens and closes the menu', r.open && !r.after, r);

  r = await page.evaluate(async () => { await choose('turn', 'smooth'); return { turn: game.settings.turn, lastHover, saved: localStorage.getItem('dungeon-collector-settings') }; });
  check('menu switches to smooth turn and saves it', r.turn === 'smooth' && r.saved.includes('smooth'), r);
  if (shots) await page.screenshot({ path: `${shots}/menu.png` });
  r = await page.evaluate(async () => { await choose('close'); const open = game.menu.open; const a = state(); xr.controllers.right.updateAxes('thumbstick', -1, 0); await wait(500); xr.controllers.right.updateAxes('thumbstick', 0, 0); await frames(3); return { open, a, b: state() }; });
  check('smooth turn rotates steadily left, head stays put', !r.open && r.b.yaw - r.a.yaw > 30 && r.b.yaw - r.a.yaw < 90 && near(r.a.x, r.b.x, 0.001), r);

  r = await page.evaluate(async () => { game.loco.yaw = 0; game.loco.pos.x = 10; xr.controllers.left.updateAxes('thumbstick', 1, 0); await wait(3000); xr.controllers.left.updateAxes('thumbstick', 0, 0); return state(); });
  check('walls stop you', r.x < 15 && r.x > 10, r);

  r = await page.evaluate(async () => { game.loco.yaw = 0; game.loco.pos.set(-5, 0, -3); xr.controllers.left.updateAxes('thumbstick', 0, -1); await wait(1700); xr.controllers.left.updateAxes('thumbstick', 0, 0); await wait(300); return state(); });
  check('joystick walks up the steps', near(r.y, 1.65 + 0.75, 0.02), r);
} else {
  r = await page.evaluate(async () => { await choose('move', 'hands'); await choose('close'); game.loco.mode = null; place('left', -0.2, 1.4, -0.3); place('right', 0.2, 1.4, -0.3); await wait(400); return { move: game.settings.move, ...state() }; });
  check('hands mode puts the eyes 0.65 m off the floor', r.move === 'hands' && near(r.y, 0.65, 0.01), r);

  r = await page.evaluate(async () => { const a = state(); xr.controllers.left.updateAxes('thumbstick', 0, -1); await wait(300); xr.controllers.left.updateAxes('thumbstick', 0, 0); return { a, b: state() }; });
  check('left stick does nothing in hands mode', near(r.a.z, r.b.z, 0.01), r);

  // Hands reach the floor with arms comfortably bent: 0.6 m below the eyes and 0.35 m ahead.
  r = await page.evaluate(async () => { let a; await glide([0, 1.3, -0.4], [0, 0.98, -0.4], 200); await wait(600); a = state(); const touching = game.loco.hands.left.touching && game.loco.hands.right.touching; await glide([0, 0.98, -0.4], [0, 0.98, 0], 500); const mid = state(); await wait(300); const b = state(); await glide([0, 0.98, 0], [0, 1.4, -0.4], 200); return { a, touching, mid, b, later: state() }; });
  check('planting hands and pulling back moves you forward by the same distance', r.touching && near(r.a.z - r.b.z, 0.4, 0.06), r);
  if (shots) await page.screenshot({ path: `${shots}/hands.png` });

  r = await page.evaluate(async () => { await wait(800); await glide([0, 1.2, -0.2], [0, 1.0, -0.2], 150); const a = state(); let top = 0; const run = glide([0, 1.0, -0.2], [0, 0.65, -0.1], 120); for (let i = 0; i < 90; i++) { await frames(1); top = Math.max(top, state().y); } await run; place('left', -0.2, 1.4, -0.3); place('right', 0.2, 1.4, -0.3); await wait(1500); return { a, top, end: state() }; });
  check('a hard push off the floor jumps, then lands back at 0.65 m', r.top > 1.1 && near(r.end.y, 0.65, 0.01), r);

  r = await page.evaluate(async () => { // turning with hands planted must not fling the player
    await choose('turn', 'snap'); await choose('close'); await glide([0, 1.3, -0.3], [0, 0.98, -0.3], 200); const a = state(); xr.controllers.right.updateAxes('thumbstick', 1, 0); await wait(300); xr.controllers.right.updateAxes('thumbstick', 0, 0); const b = state(); place('left', -0.2, 1.4, -0.3); place('right', 0.2, 1.4, -0.3); await wait(300); return { a, b }; });
  check('snap turn works with hands planted', near(Math.abs(r.b.yaw - r.a.yaw), 45, 0.01) && Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z) < 0.05, r);

  r = await page.evaluate(async () => { xr.position.set(0, 1.1, 0); await wait(400); const seated = state(); xr.position.set(0, 1.65, 0); await wait(600); return { seated, standing: state() }; });
  check('sitting down keeps the same height in hands mode', near(r.seated.y, 0.65, 0.01) && near(r.standing.y, 0.65, 0.01), r);

  r = await page.evaluate(async () => { game.loco.mode = null; place('left', -0.2, 1.5, -0.3); place('right', 0.2, 1.5, -0.3); await wait(200); place('left', -0.2, 1.05, -0.4); await wait(500); const a = state(); const t = performance.now(); for (let k = 0; k < 1;) { k = Math.min(1, (performance.now() - t) / 500); place('left', -0.2, 1.05, -0.4 + 0.4 * k); await frames(1); } return { a, b: state() }; });
  check('one hand can pull you along by itself', near(r.a.z - r.b.z, 0.4, 0.06), r);

  r = await page.evaluate(async () => { game.loco.mode = null; await frames(2); game.loco.pos.set(4, game.loco.pos.y, -3.9); game.loco.releaseHands(); await glide([0, 1.8, -0.55], [0, 1.6, -0.55], 200); await glide([0, 1.6, -0.55], [0, 1.0, -0.55], 900); await glide([0, 1.0, -0.55], [0, 1.0, 0.1], 900); await wait(200); place('left', -0.2, 1.6, -0.3); place('right', 0.2, 1.6, -0.3); await wait(500); return state(); });
  check('hands can climb onto the half-metre block', near(r.y, 1.15, 0.01) && r.z < -4.25, r);

  r = await page.evaluate(async () => { await choose('move', 'joystick'); await choose('close'); await wait(300); return state(); });
  check('switching to joystick on top of the block restores real height', near(r.y, 1.65 + 0.5, 0.02), r);
}

check('no errors on the page', errors.length === 0, errors);
await browser.close();
server.close();
process.exitCode = failed ? 1 : 0;
