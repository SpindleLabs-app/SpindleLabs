// Small drawings of the ready-made shapes, for the tiles of an empty design's card (start-hint.ts): each shape's own
// outline (or a plain version of it) pulled up and seen from the same corner as the 3D view's Home, its sides shaded by
// the way they face. Drawn from numbers here, so no pictures to load. Colours: src/styles/start-hint.css (`--shade`
// from 0, the darkest side, to 1, the top).

import type { ShapeKind } from "./profiles.ts";

export type Point = readonly [number, number];
/** One flat piece of a drawing, back to front: its corners on the page and how light it is. */
export interface Piece {
  at: Point[];
  shade: number;
  /** Holes in it (the plate's). */
  holes?: Point[][];
  /** A sliver of a round side: no line round it. */
  round?: boolean;
}

/** Where a point of the shape lands on the page: x and y run down to the right and to the left, z up, all at one scale. */
export const onPage = (x: number, y: number, z: number): Point => [((x - y) * Math.sqrt(3)) / 2, (x + y) / 2 - z];

/** How light a side facing (nx, ny) is: 0.62 facing the left of the page, 0.18 facing the right. */
export const sideShade = (nx: number, ny: number): number => 0.4 + 0.22 * (ny - nx);

/** An outline (anticlockwise seen from above) pulled `high` up: the sides that face us, back to front, then the top. */
export function pulledUp(outline: readonly Point[], high: number, round = false, holes: Point[][] = []): Piece[] {
  const sides: (Piece & { near: number })[] = [];
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    const long = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [(by - ay) / long, (ax - bx) / long];
    if (nx + ny <= 1e-9) return; // it faces away
    sides.push({ at: [onPage(ax, ay, 0), onPage(bx, by, 0), onPage(bx, by, high), onPage(ax, ay, high)], shade: sideShade(nx, ny), round, near: ax + ay + bx + by });
  });
  sides.sort((a, b) => a.near - b.near);
  const lift = (ring: readonly Point[]) => ring.map(([x, y]) => onPage(x, y, high));
  return [...sides.map(({ near: _, ...piece }) => piece), { at: lift(outline), shade: 1, holes: holes.map(lift) }];
}

const ring = (cx: number, cy: number, r: number, n: number): Point[] => Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);

const ART: Record<Exclude<ShapeKind, "sphere">, () => Piece[]> = {
  box: () => pulledUp([[0, 0], [40, 0], [40, 30], [0, 30]], 22),
  cylinder: () => pulledUp(ring(0, 0, 17, 72), 26, true),
  "l-bracket": () => pulledUp([[0, 0], [40, 0], [40, 12], [13, 12], [13, 34], [0, 34]], 18),
  plate: () => pulledUp([[0, 0], [46, 0], [46, 34], [0, 34]], 6, false, [ring(9, 9, 3.4, 28), ring(37, 9, 3.4, 28), ring(37, 25, 3.4, 28), ring(9, 25, 3.4, 28)]),
  slot: () => pulledUp([...ring(12, 0, 11, 48).filter(([x]) => x >= 12 - 1e-9).sort((a, b) => Math.atan2(a[1], a[0] - 12) - Math.atan2(b[1], b[0] - 12)), ...ring(-12, 0, 11, 48).filter(([x]) => x <= -12 + 1e-9).sort((a, b) => ((Math.atan2(a[1], a[0] + 12) + 2 * Math.PI) % (2 * Math.PI)) - ((Math.atan2(b[1], b[0] + 12) + 2 * Math.PI) % (2 * Math.PI)))], 12, true),
  star: () => pulledUp(Array.from({ length: 10 }, (_, i): Point => { const [r, a] = [i % 2 === 0 ? 23 : 10.5, (Math.PI * i) / 5 + Math.PI / 4]; return [r * Math.cos(a), r * Math.sin(a)]; }), 11),
};

/** The pieces of `kind`'s drawing (none for the sphere, a shaded disc instead). */
export const shapePieces = (kind: ShapeKind): Piece[] => (kind === "sphere" ? [] : ART[kind]());

const SVG = "http://www.w3.org/2000/svg";
const words = (points: readonly Point[]) => `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}Z`;

/** `kind` drawn, in a box that fits it with a little room round it. Decoration: its button says its name. */
export function shapeArt(document: Document, kind: ShapeKind): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg") as SVGSVGElement;
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "start-hint-art");
  const put = (tag: string, attributes: Record<string, string>, into: Element = svg) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v);
    into.append(e);
    return e;
  };
  const pieces = shapePieces(kind);
  if (pieces.length === 0) {
    svg.setAttribute("viewBox", "-32 -27 64 54");
    for (const [r, x, y, shade] of [[20, 0, 0, 0.3], [17.5, -1.6, -1.8, 0.46], [14, -3.2, -3.8, 0.62], [9.5, -4.8, -6, 0.8], [4.5, -6.2, -8, 1]]) put("circle", { r: String(r), cx: String(x), cy: String(y), class: "start-hint-round", style: `--shade: ${shade}` });
    return svg;
  }
  const all = pieces.flatMap((p) => p.at);
  const [left, right] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [top, bottom] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  // Every drawing in the same 64 by 54 box, so the shapes keep their sizes beside each other.
  svg.setAttribute("viewBox", `${((left + right) / 2 - 32).toFixed(2)} ${((top + bottom) / 2 - 27).toFixed(2)} 64 54`);
  for (const p of pieces) put("path", { d: [p.at, ...(p.holes ?? [])].map(words).join(""), "fill-rule": "evenodd", style: `--shade: ${p.shade.toFixed(3)}`, ...(p.round ? { class: "start-hint-round" } : {}) });
  return svg;
}
