// The grid room. Every solid thing is an axis-aligned box, so what you see is exactly what you collide with.
import * as THREE from 'three';

export const ROOM = 15; // half-width in metres

const box = (x, y, z, w, h, d, kind) => ({
  min: new THREE.Vector3(x - w / 2, y, z - d / 2),
  max: new THREE.Vector3(x + w / 2, y + h, z + d / 2),
  kind,
});

export const boxes = [
  box(0, -1, 0, ROOM * 2 + 2, 1, ROOM * 2 + 2, 'floor'),
  box(0, 0, -ROOM - 0.5, ROOM * 2 + 2, 4, 1, 'wall'),
  box(0, 0, ROOM + 0.5, ROOM * 2 + 2, 4, 1, 'wall'),
  box(-ROOM - 0.5, 0, 0, 1, 4, ROOM * 2, 'wall'),
  box(ROOM + 0.5, 0, 0, 1, 4, ROOM * 2, 'wall'),
  // Steps, low enough to walk up with the joystick
  box(-5, 0, -5, 2, 0.25, 1, 'block'),
  box(-5, 0, -6, 2, 0.5, 1, 'block'),
  box(-5, 0, -7.5, 2, 0.75, 2, 'block'),
  // Blocks to climb and jump between with your hands
  box(4, 0, -5, 1.5, 0.5, 1.5, 'block'),
  box(6.5, 0, -6, 1.5, 1, 1.5, 'block'),
  box(9, 0, -7.5, 2, 1.6, 2, 'block'),
  // Two facing walls to push off between
  box(-6, 0, 6, 0.5, 3, 4, 'block'),
  box(-4.4, 0, 6, 0.5, 3, 4, 'block'),
];

const LOOK = {
  floor: { base: 0x14282a, line: 0x4f9a91 },
  wall: { base: 0x102022, line: 0x35706a },
  block: { base: 0x4a3f33, line: 0xc79c4a },
};

// Half-metre grid with a bold line every metre, drawn in world space so all surfaces line up.
function gridMaterial({ base, line }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      base: { value: new THREE.Color(base) },
      line: { value: new THREE.Color(line) },
      fogColor: { value: new THREE.Color(0x0d1a1c) },
    },
    vertexShader: `
      varying vec3 vPos; varying vec3 vNormal2; varying float vDepth;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vPos = w.xyz; vNormal2 = normal;
        vec4 v = viewMatrix * w; vDepth = length(v.xyz);
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform vec3 base, line, fogColor;
      varying vec3 vPos; varying vec3 vNormal2; varying float vDepth;
      float grid(vec2 p, float cell, float width) {
        vec2 q = p / cell, fw = max(fwidth(q), vec2(1e-5));
        vec2 w = vec2(width / cell);
        vec2 d = abs(fract(q - 0.5) - 0.5);
        vec2 a = (1.0 - smoothstep(w, w + fw * 1.5, d)) * clamp(1.2 - fw * 2.0, 0.0, 1.0);
        return max(a.x, a.y);
      }
      void main() {
        vec3 n = abs(vNormal2);
        vec2 p = n.y > 0.5 ? vPos.xz : (n.x > 0.5 ? vPos.zy : vPos.xy);
        float g = max(grid(p, 1.0, 0.008), 0.35 * grid(p, 0.5, 0.004));
        float shade = n.y > 0.5 ? 1.0 : (n.x > 0.5 ? 0.72 : 0.85);
        vec3 c = mix(base * shade, line, g);
        c = mix(c, fogColor, smoothstep(8.0, 34.0, vDepth) * 0.75);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

export function buildWorld(scene) {
  scene.background = new THREE.Color(0x0d1a1c);
  const mats = {};
  for (const b of boxes) {
    mats[b.kind] ??= gridMaterial(LOOK[b.kind]);
    const size = new THREE.Vector3().subVectors(b.max, b.min);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mats[b.kind]);
    mesh.position.addVectors(b.min, b.max).multiplyScalar(0.5);
    scene.add(mesh);
  }
}
