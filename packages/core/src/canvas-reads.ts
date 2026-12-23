// Whether this browser gives back the pixels it drew. Firefox's resistFingerprinting (off by default, on in some privacy
// browsers) answers with noise and throws nothing, so Save picture saved coloured stripes and an opened image showed as
// stripes, with nothing said (bug-reports #53).

/** What Save picture and Open say then. */
export const CANVAS_BLOCKED = "This browser's privacy setting that blocks pages from reading pictures (resist fingerprinting) is on, so the picture would come out as coloured stripes. Allow it for this site, or use another browser.";

/** The part of a 2D context the check uses. */
export interface PatternCanvas {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
  getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
}

/** Side of the pattern, in pixels: 64 of them, so noise can't match by chance. */
export const PATTERN_SIDE = 8;
/** Pixel (x, y)'s colour: opaque and well apart from its neighbours', so nothing is lost to rounding. */
const colourAt = (x: number, y: number): [number, number, number] => [x * 36, y * 36, ((x + y) % 2) * 255];

/** Draws the pattern on `c` (a canvas at least `PATTERN_SIDE` each way) and says whether the same numbers come back. */
export function canvasReads(c: PatternCanvas): boolean {
  for (let y = 0; y < PATTERN_SIDE; y++)
    for (let x = 0; x < PATTERN_SIDE; x++) {
      c.fillStyle = `rgb(${colourAt(x, y).join(", ")})`;
      c.fillRect(x, y, 1, 1);
    }
  let got: ArrayLike<number>;
  try {
    got = c.getImageData(0, 0, PATTERN_SIDE, PATTERN_SIDE).data;
  } catch {
    return false; // refused outright
  }
  for (let y = 0; y < PATTERN_SIDE; y++)
    for (let x = 0; x < PATTERN_SIDE; x++) {
      const at = (y * PATTERN_SIDE + x) * 4;
      if (![...colourAt(x, y), 255].every((v, k) => got[at + k] === v)) return false;
    }
  return true;
}
