// Sphere-against-box collision used by both movement modes.
import { Vector3 } from 'three';

const SKIN = 1e-5;
const closest = new Vector3();
const probe = new Vector3();

export function overlaps(p, r, boxes) {
  for (const b of boxes) {
    closest.copy(p).clamp(b.min, b.max);
    if (closest.distanceToSquared(p) < r * r) return true;
  }
  return false;
}

// Moves p out of any box it is inside. Calls onPush(normal) for each surface it was pushed off.
export function pushOut(p, r, boxes, onPush) {
  const n = new Vector3();
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const b of boxes) {
      closest.copy(p).clamp(b.min, b.max);
      n.subVectors(p, closest);
      const d = n.length();
      if (d >= r) continue;
      if (d > 1e-9) {
        n.divideScalar(d);
        p.addScaledVector(n, r - d + SKIN);
      } else {
        // The centre is inside the box: leave through the nearest face.
        let best = Infinity, axis = 'y', sign = 1;
        for (const a of ['x', 'y', 'z']) {
          if (p[a] - b.min[a] < best) { best = p[a] - b.min[a]; axis = a; sign = -1; }
          if (b.max[a] - p[a] < best) { best = b.max[a] - p[a]; axis = a; sign = 1; }
        }
        n.set(0, 0, 0)[axis] = sign;
        p.addScaledVector(n, best + r + SKIN);
      }
      onPush?.(n);
      moved = true;
    }
    if (!moved) return;
  }
}

// Slides a sphere from `from` to `to` and stops dead at the first surface.
// Writes the resting point to `out` and returns true if something was hit.
export function sweep(from, to, r, boxes, out) {
  out.copy(from);
  pushOut(out, r, boxes);
  const start = out.clone();
  const steps = Math.max(1, Math.ceil(start.distanceTo(to) / (r * 0.5)));
  let free = 0;
  for (let i = 1; i <= steps; i++) {
    let blocked = i / steps;
    if (!overlaps(probe.lerpVectors(start, to, blocked), r, boxes)) { free = blocked; continue; }
    for (let k = 0; k < 14; k++) {
      const mid = (free + blocked) / 2;
      if (overlaps(probe.lerpVectors(start, to, mid), r, boxes)) blocked = mid; else free = mid;
    }
    out.lerpVectors(start, to, free);
    return true;
  }
  out.copy(to);
  return false;
}
