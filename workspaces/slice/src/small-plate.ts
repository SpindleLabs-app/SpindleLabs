// Which plates SliceLab slices by itself as it opens: the small ones, whose time and plastic are ready in a second or two
// (measured from the press of "SliceLab" to the numbers, in Chromium on four shared cores).
// A bigger one waits for a press of "Work out time and plastic", since the engine works on the kernel's thread and
// DesignLab would wait behind it. Pure; read from the very files the slice is given.

import { PRINT_DEFAULTS } from "@fission/print";

/** The most triangles of the bodies' print files together: a ball of 2,302 took 1.1 s, one of 7,486 over 2 s. */
export const SMALL_TRIANGLES = 2_500;
/** The most triangles times layers: 43,000 (a round bar 30 mm tall) took 1.4 s, 58,000 filled solid 2.7 s, 171,000 (four bars) 3.2 s. */
export const SMALL_WORK = 45_000;
/**
 * The most room the bodies take together, mm³ (a litre, the box round them), at the default 0.2 mm layers and 15 % infill:
 * 99 × 99 × 99 mm took 1.4 s, 200 × 200 × 200 mm 4 s. Finer layers and more infill are as much more plastic to lay out, so
 * they lower it: that same block at 0.12 mm and 100 % took 6 s.
 */
export const SMALL_BOX_MM3 = 1_000_000;

/** What decides it: how many triangles, how tall and how big the box round them (mm, mm³). */
export interface PlateSize {
  triangles: number;
  height: number;
  box: number;
}

/** The size of the bodies' binary STL files together (80-byte header, a count, then 50 bytes a triangle: normal, three corners, 2 spare). */
export function plateSize(files: readonly Uint8Array[]): PlateSize {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const stl of files) {
    const view = new DataView(stl.buffer, stl.byteOffset, stl.byteLength);
    const count = stl.length >= 84 ? Math.min(view.getUint32(80, true), Math.floor((stl.length - 84) / 50)) : 0;
    triangles += count;
    for (let t = 0; t < count; t++) {
      for (let k = 0; k < 9; k++) {
        const v = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
        lo[k % 3] = Math.min(lo[k % 3], v);
        hi[k % 3] = Math.max(hi[k % 3], v);
      }
    }
  }
  if (triangles === 0) return { triangles: 0, height: 0, box: 0 };
  const [x, y, z] = [0, 1, 2].map((k) => hi[k] - lo[k]);
  return { triangles, height: z, box: x * y * z };
}

/** Whether a plate of this size is sliced by itself with these layers (mm) and infill (%). A size that is no number is never small. */
export function smallPlate(size: PlateSize, { layerHeight, infill }: { layerHeight: number; infill: number }): boolean {
  const layers = Math.ceil(size.height / layerHeight - 1e-6); // 20 mm of 0.2 mm layers is 100, not 101 for a rounding
  const lines = (PRINT_DEFAULTS.layerHeight / layerHeight) * Math.max(1, infill / PRINT_DEFAULTS.infill);
  return size.triangles <= SMALL_TRIANGLES && size.triangles * layers <= SMALL_WORK && size.box * lines <= SMALL_BOX_MM3 * (1 + 1e-9);
}
