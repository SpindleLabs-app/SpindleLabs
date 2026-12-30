// The printer's plate under what is to be printed (SliceLab): a sheet of textured steel with its size marked on it, where
// the printer will have it, so a part is seen on the machine it is going to and not on a bare grid. Drawn like the rest
// of the ground (stage.ts): after the pool of light and before the part's shadow, writing no depth, so it never covers a part.
import type { Framing, PrinterPlate } from "@fission/core";
import * as THREE from "three";
import { UNDER } from "./stage.ts";

/** How round the sheet's corners are and how thick its edge looks, in mm. */
export const PLATE_CORNER = 8;
export const PLATE_THICK = 3;
/** The picture's pixels for each mm of the plate. */
const SCALE = 5;

/** The sheet's outline, anticlockwise from the front right, its corners rounded, `reach` mm past the printable square on every side. */
export function plateOutline(lo: readonly number[], hi: readonly number[], reach = 0): [number, number][] {
  const r = PLATE_CORNER;
  const [x0, y0, x1, y1] = [lo[0] - reach, lo[1] - reach, hi[0] + reach, hi[1] + reach];
  const at: [number, number][] = [];
  for (const [cx, cy, from] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]])
    for (let k = 0; k <= 8; k++) {
      const a = ((from + (90 * k) / 8) * Math.PI) / 180;
      at.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return at;
}

/** The sheet's colours in each theme: its face, the speckle on it, its lines, its words and its edge. */
export const PLATE_COLOURS = {
  dark: { face: "#29323f", light: "#3f4754", deep: "#20252d", line: "198, 214, 240", words: "#dbe5f5", edge: 0x151920, rim: "#ff9d4d" },
  light: { face: "#c3ccd8", light: "#d6dde6", deep: "#aeb9c7", line: "28, 40, 60", words: "#2a3546", edge: 0x8894a5, rim: "#c25a08" },
} as const;
const OUTSIDE = 0xd03b3b;

/** The sheet's face as a picture: speckled, ruled every 10 mm and stronger every 50, the parts the printer keeps for itself hatched. Null where the page can't draw. */
function face(plate: PrinterPlate, theme: "dark" | "light"): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const [w, d] = [plate.hi[0] - plate.lo[0], plate.hi[1] - plate.lo[1]];
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * SCALE);
  canvas.height = Math.round(d * SCALE);
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  const c = PLATE_COLOURS[theme];
  ctx.fillStyle = c.face;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Speckle: the powder-coated look, the same every time (a small number walk, no chance in it).
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60000; i++) {
    ctx.globalAlpha = 0.08 + 0.22 * next();
    ctx.fillStyle = next() < 0.5 ? c.light : c.deep;
    ctx.fillRect(next() * canvas.width, next() * canvas.height, 1 + next(), 1 + next());
  }
  ctx.globalAlpha = 1;
  const X = (x: number) => (x - plate.lo[0]) * SCALE;
  const Y = (y: number) => (plate.hi[1] - y) * SCALE;
  for (let mm = 10; mm < Math.max(w, d); mm += 10) {
    ctx.fillStyle = `rgba(${c.line}, ${mm % 50 === 0 ? 0.3 : 0.11})`;
    const t = mm % 50 === 0 ? 2 : 1;
    if (mm < w) ctx.fillRect(mm * SCALE, 0, t, canvas.height);
    if (mm < d) ctx.fillRect(0, canvas.height - mm * SCALE, canvas.width, t);
  }
  // Kept clear for the printer's own moves: hatched.
  for (const [x0, y0, x1, y1] of plate.kept) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(X(x0), Y(y1), (x1 - x0) * SCALE, (y1 - y0) * SCALE);
    ctx.clip();
    ctx.strokeStyle = `rgba(${c.line}, 0.28)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let s = -canvas.height; s < canvas.width; s += 14) {
      ctx.moveTo(s, canvas.height);
      ctx.lineTo(s + canvas.height, 0);
    }
    ctx.stroke();
    ctx.restore();
  }
  // A line in SliceLab's own colour round the printable square, just inside the sheet's edge.
  ctx.strokeStyle = c.rim;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 0.8 * SCALE;
  ctx.beginPath();
  ctx.roundRect?.(2.5 * SCALE, 2.5 * SCALE, canvas.width - 5 * SCALE, canvas.height - 5 * SCALE, (PLATE_CORNER - 2.5) * SCALE);
  ctx.stroke();
  ctx.fillStyle = c.words;
  ctx.globalAlpha = 0.85;
  ctx.font = `600 ${9 * SCALE}px Archivo, system-ui, sans-serif`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "right";
  ctx.fillText(plate.name, canvas.width - 10 * SCALE, canvas.height - 11 * SCALE);
  return canvas;
}

/** The least of the plate's width a fit takes in, so a small part is seen standing on a plate. */
export const PLATE_SHARE = 0.16;
/** What Fit frames with a plate shown: the part as before, or with a small one enough of the plate round it. */
export function onPlate(part: Framing, plate: PrinterPlate | null): Framing {
  if (!plate || !(part.radius > 0)) return part;
  return { ...part, radius: Math.max(part.radius, PLATE_SHARE * (plate.hi[0] - plate.lo[0])) };
}

export class PlateLayer {
  readonly group = new THREE.Group();
  private order: number;
  private shown: PrinterPlate | null = null;

  constructor(order: number) {
    this.order = order;
  }

  get plate(): PrinterPlate | null {
    return this.shown;
  }

  show(plate: PrinterPlate | null, theme: "dark" | "light") {
    this.shown = plate;
    for (const o of this.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]) {
      o.geometry.dispose();
      o.material.map?.dispose();
      o.material.dispose();
    }
    this.group.clear();
    if (!plate) return;
    const z = plate.lo[2];
    const flat = { depthWrite: false, depthTest: false, ...UNDER } as const;
    const colours = PLATE_COLOURS[theme];
    const sheet = (outline: [number, number][], at: number, material: THREE.MeshBasicMaterial, order: number) => {
      const g = new THREE.BufferGeometry();
      const mid = [(plate.lo[0] + plate.hi[0]) / 2, (plate.lo[1] + plate.hi[1]) / 2];
      const points = [mid, ...outline];
      const [w, d] = [plate.hi[0] - plate.lo[0], plate.hi[1] - plate.lo[1]];
      g.setAttribute("position", new THREE.Float32BufferAttribute(points.flatMap(([x, y]) => [x, y, at]), 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(points.flatMap(([x, y]) => [(x - plate.lo[0]) / w, (y - plate.lo[1]) / d]), 2));
      g.setIndex(outline.flatMap((_, i) => [0, i + 1, ((i + 1) % outline.length) + 1]));
      const m = new THREE.Mesh(g, material);
      m.renderOrder = this.order + order;
      this.group.add(m);
    };
    // Its edge first: the same outline a little lower, joined to the face by a skirt.
    const outline = plateOutline(plate.lo, plate.hi);
    const skirt = new THREE.BufferGeometry();
    skirt.setAttribute("position", new THREE.Float32BufferAttribute(outline.flatMap(([x, y]) => [x, y, z, x, y, z - PLATE_THICK]), 3));
    skirt.setIndex(outline.flatMap((_, i) => { const [a, b] = [2 * i, 2 * ((i + 1) % outline.length)]; return [a, a + 1, b + 1, a, b + 1, b]; }));
    const edge = new THREE.Mesh(skirt, new THREE.MeshBasicMaterial({ ...flat, color: plate.outside ? OUTSIDE : colours.edge, side: THREE.DoubleSide }));
    edge.renderOrder = this.order;
    this.group.add(edge);
    const picture = face(plate, theme);
    const map = picture ? new THREE.CanvasTexture(picture) : null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
    }
    sheet(outline, z, new THREE.MeshBasicMaterial({ ...flat, side: THREE.DoubleSide, color: map ? 0xffffff : colours.face, map }), 0.01);
    if (plate.outside) sheet(outline, z, new THREE.MeshBasicMaterial({ ...flat, side: THREE.DoubleSide, color: OUTSIDE, opacity: 0.22 }), 0.02);
  }
}
