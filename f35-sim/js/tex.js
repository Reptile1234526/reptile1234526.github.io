// Soft textures built from numbers instead of a 2D canvas. Some browsers add tiny random noise to canvas
// pictures to block tracking, and on see-through textures like clouds that noise shows up as rainbow speckles.
import * as THREE from 'three';

// size x size texture: colour from colorFn(u, v) as [r, g, b] (0..255), see-through amount from alphaFn(u, v) (0..1)
export function makeTex(w, h, alphaFn, colorFn) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, i = (y * w + x) * 4;
    const [r, g, b] = colorFn ? colorFn(u, v) : [255, 255, 255];
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, alphaFn(u, v))));
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// a round glow: full in the middle, fading to nothing at the edge, with a knee at `knee` of the radius
export function glowTex(size = 64, knee = 0.25, kneeAlpha = 0.55) {
  return makeTex(size, size, (u, v) => {
    const d = Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2);
    return d < knee ? 1 - (1 - kneeAlpha) * d / knee : kneeAlpha * (1 - (d - knee) / (1 - knee));
  });
}
