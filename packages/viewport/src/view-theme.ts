// The 3D view's colours in the dark and the light theme (U1b). The app's
// stylesheets answer to `data-theme` on the root (theme.css); the view's
// colours are numbers three.js takes, so they live here, one palette per
// theme, and `setViewTheme` copies the chosen palette over the live objects the
// rest of the package reads (so nothing here is a getter, and the dark values
// are exactly what the view has always used). The page tells the view with a
// `themechange` event on the document (@fission/ui theme-choice.ts), and the
// view's own pieces re-draw from `onViewTheme`.
import { BACKDROP_BOTTOM, BACKDROP_TOP } from "./backdrop.ts";
import { EXTRUDE_COLOURS } from "./extrude-layer.ts";
import { EDGE_COLOUR, type Rgb } from "./highlight.ts";

export type ViewTheme = "dark" | "light";

/** The sketch colours (sRGB): the edited sketch's lines bright, finished ones quieter, the grid faint, the axes red (x) and green (y). */
export const SKETCH_COLOURS = { picked: 0xffe14d, hover: 0xb8e4ff, line: 0x6cc4ff, finished: 0x8b95a3, projected: 0xc77dff, projectedFinished: 0x9d6fc4, lost: 0xff6b6b, preview: 0xffb454, snap: 0x4dff88, constraint: 0x5eead4, construction: 0xe08a4f, point: 0xffffff, grid: 0xaab4c3, axisX: 0xe5534b, axisY: 0x57ab5a, plane: 0x6cc4ff, planeOff: 0x8b95a3 };
/** The build area's colours: a quiet blue when the bodies fit, red when they go outside, grey for the floor kept clear. */
export const BUILD_AREA_COLOURS = { fits: 0x6fa8ff, outside: 0xff4d4d, keptClear: 0x9aa3b2 };
/** The ground grid's centre lines and the other lines (stage.ts fades them). */
export const GROUND_GRID = { centre: 0x7fa399, lines: 0x4d6a63 };
/** The light under the part (stage.ts): its colour, how strong it is, and how dark the part's shadow in it. */
export const STAGE_LIGHT = { colour: 0x5d8a7f, glow: 0.42, shade: 0.55 };
/** The view cube's faces: the face, its corner squares, its label, and the box's outline. */
export const CUBE_COLOURS = { face: "#21332f", corner: "#2f4741", label: "#eef3ee", outline: 0x8fb0a6 };

interface Palette {
  backdrop: { top: Rgb; bottom: Rgb };
  edge: Rgb;
  sketch: typeof SKETCH_COLOURS;
  buildArea: typeof BUILD_AREA_COLOURS;
  ground: typeof GROUND_GRID;
  stage: typeof STAGE_LIGHT;
  cube: typeof CUBE_COLOURS;
  extrude: typeof EXTRUDE_COLOURS;
}

const dark: Palette = {
  backdrop: { top: [...BACKDROP_TOP] as Rgb, bottom: [...BACKDROP_BOTTOM] as Rgb },
  edge: [...EDGE_COLOUR] as Rgb,
  sketch: { ...SKETCH_COLOURS },
  buildArea: { ...BUILD_AREA_COLOURS },
  ground: { ...GROUND_GRID },
  stage: { ...STAGE_LIGHT },
  cube: { ...CUBE_COLOURS },
  extrude: { ...EXTRUDE_COLOURS },
};

// Light: a light blue sky (lighter at the top, as the dark one is), lines
// and sketch colours darkened until they read on it (3 : 1 or more against the
// sky's middle, light.test.ts), the same body grey and edge.
const light: Palette = {
  backdrop: { top: [246, 247, 241], bottom: [205, 219, 211] },
  edge: [0x28 / 255, 0x2b / 255, 0x31 / 255],
  sketch: { picked: 0xb45309, hover: 0x3b9ae8, line: 0x0b6fcf, finished: 0x5d6978, projected: 0x8e3fd1, projectedFinished: 0x7a52a8, lost: 0xd32f2f, preview: 0xb05c00, snap: 0x0a7f3a, constraint: 0x0f766e, construction: 0xb4531f, point: 0x1b2330, grid: 0x6b7a8f, axisX: 0xd0372d, axisY: 0x2f8a3a, plane: 0x0b6fcf, planeOff: 0x5d6978 },
  buildArea: { fits: 0x2f6fd0, outside: 0xd32f2f, keptClear: 0x667283 },
  ground: { centre: 0x567a6e, lines: 0x7f9f94 },
  stage: { colour: 0xffffff, glow: 0.55, shade: 0.34 },
  cube: { face: "#fbfbf6", corner: "#dfe8e2", label: "#17332c", outline: 0x5f7a71 },
  extrude: { fill: 0x2f8fe0, refused: 0xd32f2f, preview: 0x1f7ad6, intersect: 0xb07400, arrow: 0x1f7ad6, arrowHot: 0xe08a00 },
};

export const PALETTES: Record<ViewTheme, Palette> = { dark, light };

/** What the part stands on: the workshop's green floor, SliceLab's gold print plate, or TestLab's slate bench. */
export type ViewFloor = "workshop" | "plate" | "bench";
/** The floors other than the theme's own: their grid and the light on them, per theme (the sky stays the theme's). */
export const FLOORS: Record<Exclude<ViewFloor, "workshop">, Record<ViewTheme, { ground: typeof GROUND_GRID; stage: typeof STAGE_LIGHT }>> = {
  plate: {
    dark: { ground: { centre: 0xc9a25a, lines: 0x7d663c }, stage: { colour: 0x86683a, glow: 0.34, shade: 0.55 } },
    light: { ground: { centre: 0x94733a, lines: 0xb89c68 }, stage: { colour: 0xffeccb, glow: 0.6, shade: 0.34 } },
  },
  bench: {
    dark: { ground: { centre: 0x9a9dbd, lines: 0x5c5f7d }, stage: { colour: 0x6f7393, glow: 0.42, shade: 0.55 } },
    light: { ground: { centre: 0x6c6d97, lines: 0x9a9bbd }, stage: { colour: 0xf3f1ff, glow: 0.6, shade: 0.34 } },
  },
};
let floor: ViewFloor = "workshop";

let current: ViewTheme = "dark";
/** The Custom theme's secondary colour (sRGB), while one is worn: the sky and ground take their colour from it. */
let customSecondary: Rgb255 | null = null;
type Rgb255 = [number, number, number];

const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]: Rgb255) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const ratio = (a: Rgb255, b: Rgb255) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const toward = (a: Rgb255, b: Rgb255, t: number): Rgb255 => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb255;
const hexToRgb = (n: number): Rgb255 => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const rgbToHex = ([r, g, b]: Rgb255) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);

/**
 * The sky and ground of the Custom theme from its secondary colour: the light
 * sky is the colour itself at the bottom and its paler self at the top, the dark
 * sky the colour sunk toward black; both are pushed (lighter, or darker) until
 * the sketch line has 3 : 1 on the sky's middle, as the standard skies have.
 */
export function customSky(secondary: Rgb255, theme: ViewTheme): { backdrop: { top: Rgb; bottom: Rgb }; ground: typeof GROUND_GRID } {
  const WHITE: Rgb255 = [255, 255, 255];
  const BLACK: Rgb255 = [0, 0, 0];
  const line = hexToRgb(PALETTES[theme].sketch.line);
  let sec = secondary;
  const make = (c: Rgb255) => (theme === "light" ? { top: toward(c, WHITE, 0.65), bottom: c } : { top: toward(c, BLACK, 0.78), bottom: toward(c, BLACK, 0.92) });
  for (let i = 0; i < 40; i++) {
    const { top, bottom } = make(sec);
    if (ratio(line, toward(top, bottom, 0.5)) >= 3) break;
    sec = toward(sec, theme === "light" ? WHITE : BLACK, 0.05);
  }
  const { top, bottom } = make(sec);
  const ground = theme === "light" ? { centre: rgbToHex(toward(bottom, BLACK, 0.29)), lines: rgbToHex(toward(bottom, BLACK, 0.08)) } : { centre: rgbToHex(toward(sec, BLACK, 0.65)), lines: rgbToHex(toward(sec, BLACK, 0.8)) };
  const unit = (c: Rgb255): Rgb => [c[0], c[1], c[2]];
  return { backdrop: { top: unit(top).map(Math.round) as Rgb, bottom: unit(bottom).map(Math.round) as Rgb }, ground };
}

/** Set (or, with null, drop) the Custom theme's secondary colour; the next `setViewTheme` draws with it. */
export function setViewCustom(secondary: Rgb255 | null): void {
  customSecondary = secondary;
}
const listeners = new Set<(theme: ViewTheme) => void>();

export const viewTheme = (): ViewTheme => current;

/** Make the live colour objects the palette of `theme`, then tell whoever drew with the old ones. */
export function setViewTheme(theme: ViewTheme): void {
  const p = PALETTES[theme];
  current = theme;
  const custom = customSecondary ? customSky(customSecondary, theme) : null;
  BACKDROP_TOP.splice(0, 3, ...(custom ?? p).backdrop.top);
  BACKDROP_BOTTOM.splice(0, 3, ...(custom ?? p).backdrop.bottom);
  EDGE_COLOUR.splice(0, 3, ...p.edge);
  Object.assign(SKETCH_COLOURS, p.sketch);
  Object.assign(BUILD_AREA_COLOURS, p.buildArea);
  // The Custom theme's floor is its own colour in every lab.
  const own = custom || floor === "workshop" ? null : FLOORS[floor][theme];
  Object.assign(GROUND_GRID, custom ? custom.ground : (own ?? p).ground);
  Object.assign(STAGE_LIGHT, (own ?? p).stage);
  Object.assign(CUBE_COLOURS, p.cube);
  Object.assign(EXTRUDE_COLOURS, p.extrude);
  for (const l of [...listeners]) l(theme);
}

/** Stand the part on another floor (the lab on screen has changed); nothing is drawn again when it is the same one. */
export function setViewFloor(next: ViewFloor): void {
  if (next === floor) return;
  floor = next;
  if (!customSecondary) setViewTheme(current);
}

/** Call `listener` whenever the theme changes; returns the way to stop. */
export function onViewTheme(listener: (theme: ViewTheme) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// The page's own theme: read it now, and follow the document's `themechange`.
if (typeof document !== "undefined") {
  const root = document.documentElement;
  const rgbOf = (hex: unknown): Rgb255 | null => {
    const m = typeof hex === "string" ? hex.match(/^#([0-9a-f]{6})$/i) : null;
    return m ? hexToRgb(parseInt(m[1], 16)) : null;
  };
  setViewCustom(rgbOf(root?.dataset.customSecondary));
  if (root?.dataset.theme === "light" || customSecondary) setViewTheme(root?.dataset.theme === "light" ? "light" : "dark");
  // The Custom theme's colours come before the theme change that makes the view draw them.
  document.addEventListener("colourchange", (e) => setViewCustom(rgbOf((e as CustomEvent<{ secondary?: unknown }>).detail?.secondary)));
  document.addEventListener("themechange", (e) => {
    const detail = (e as CustomEvent<unknown>).detail;
    setViewTheme(detail === "light" ? "light" : "dark");
  });
}
