// The room the part is lit by, as a photographer would set it: a big soft lamp up and to the right of the front, a tall cool
// window at the left, a lighter ceiling and a dark blue floor. The part mirrors it faintly, so a flat side shades from
// one end to the other and turns as the view does, instead of being one flat grey. A picture made here in a few
// thousand sums, once: nothing to load, nothing drawn behind the part (backdrop.ts and stage.ts are what is seen).
import * as THREE from "three";

type V3 = readonly [number, number, number];

/** A lamp in the room: where it hangs (from the part), its colour as light (linear, more than 1 is brighter than white) and how wide it is (the cosine at which it has faded out). */
export interface Lamp {
  at: V3;
  colour: V3;
  edge: number;
}

const unit = (v: V3): V3 => {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
};

/** The lamps: the main soft box, the window at the left, and a strip behind that draws a line round the far side. */
export const LAMPS: readonly Lamp[] = [
  { at: unit([1.1, -1.7, 2.2]), colour: [5.2, 4.8, 4.2], edge: 0.8 },
  { at: unit([-2.6, -1.1, 0.7]), colour: [0.8, 1.2, 2.0], edge: 0.7 },
  { at: unit([0.8, 2.6, 1.1]), colour: [1.8, 2.2, 2.6], edge: 0.86 },
];
const CEILING: V3 = [0.84, 0.9, 1];
const WALL: V3 = [0.15, 0.19, 0.27];
const FLOOR: V3 = [0.4, 0.41, 0.46]; // light come back up off it: an underside is in shade, but its colour (a support's red, a pick's blue) still reads

const ease = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** The light coming from direction `d` (unit, z up), linear: the floor, the walls and the ceiling eased into one another, then the lamps. */
export function studioLight(d: V3): [number, number, number] {
  const up = d[2] >= 0;
  const share = ease(Math.abs(d[2]));
  const to = up ? CEILING : FLOOR;
  const out: [number, number, number] = [0, 1, 2].map((i) => WALL[i] + (to[i] - WALL[i]) * share) as [number, number, number];
  for (const lamp of LAMPS) {
    const near = d[0] * lamp.at[0] + d[1] * lamp.at[1] + d[2] * lamp.at[2];
    const lit = ease((near - lamp.edge) / (1 - lamp.edge) / 0.45); // full over its middle, soft at its edge
    if (lit > 0) for (let i = 0; i < 3; i++) out[i] += lamp.colour[i] * lit;
  }
  return out;
}

export const STUDIO_WIDTH = 256;

/** The direction the middle of texel (`x`, `y`) of a `w` × `w`/2 picture of the whole room looks in, as three.js reads such a picture (its "equirectangular" mapping). */
export function texelDirection(x: number, y: number, w: number): V3 {
  const around = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
  const above = ((y + 0.5) / (w / 2) - 0.5) * Math.PI;
  return [Math.cos(above) * Math.cos(around), Math.sin(above), Math.cos(above) * Math.sin(around)];
}

/** The room as the picture three.js lights a scene by (each renderer makes its own copy of it). */
export function studioRoom(w = STUDIO_WIDTH): THREE.DataTexture {
  const h = w / 2;
  const data = new Uint16Array(4 * w * h);
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const light = studioLight(texelDirection(x, y, w));
      const at = 4 * (y * w + x);
      for (let i = 0; i < 3; i++) data[at + i] = THREE.DataUtils.toHalfFloat(light[i]);
      data[at + 3] = one;
    }
  const room = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
  room.colorSpace = THREE.LinearSRGBColorSpace;
  room.minFilter = room.magFilter = THREE.LinearFilter;
  room.needsUpdate = true;
  return room;
}
