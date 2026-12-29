# Dungeon Collector

A VR game that runs in the headset browser (WebXR). Right now it is a grid room for testing movement.

## Controls

| Control | What it does |
| --- | --- |
| X (left controller) | Open or close the menu. Point and pull the trigger to choose. |
| Left stick | Move, in Joystick mode |
| Right stick | Turn, snap or smooth |
| Hands | In Hands mode, plant them on a surface and pull or push yourself along |

## Files

- `js/locomotion.js`: both movement modes. The numbers to tweak are in `TUNING` at the top.
- `js/collide.js`: collision
- `js/world.js`: the grid room and its blocks
- `js/menu.js`: the in-headset menu
- `js/main.js`: input, hands and the Enter VR button
- `vendor/`: three.js 0.188.0 (MIT)
- `test/`: movement tests, run with a simulated headset

There is no build step. Run it locally with `python3 -m http.server` and open http://localhost:8000.
To run the tests: `npm install --no-save iwer@2.10.0 playwright-core`, then
`CHROME=/path/to/chrome node test/vr.mjs joystick` and the same with `hands`.
