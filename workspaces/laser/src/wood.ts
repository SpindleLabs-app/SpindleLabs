// The laser bed's sheet drawn as plywood: long grain lines that run with the sheet, a darker band here and there and two
// knots, laid as one tile over the whole bed at its true size in mm, so it grows as the view zooms in like a real sheet
// does. The same every time (a small number walk, no chance in it). Decoration: it takes no press and says nothing.
// Colours: styles/laser-flat.css.

const SVG = "http://www.w3.org/2000/svg";
/** The tile's size, mm: longer than a grain line is followed by eye. */
export const WOOD_TILE = { width: 420, height: 170 };
const LINES = 34;

/** The grain: each line's path across the tile (its two ends at one height, so tiles join), its width in mm and how dark it is. */
export function grain(): { d: string; width: number; dark: number }[] {
  let seed = 11;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const { width: W, height: H } = WOOD_TILE;
  return Array.from({ length: LINES }, (_, i) => {
    const y = ((i + 0.2 + 0.6 * next()) * H) / LINES;
    const sway = () => (y + (next() - 0.5) * 5).toFixed(2);
    const [a, b] = [Number(sway()), Number(sway())];
    // A smooth run: the slope into the far end is the slope out of the near one.
    const d = `M0 ${y.toFixed(2)}C${W * 0.16} ${a.toFixed(2)} ${W * 0.3} ${b.toFixed(2)} ${W / 2} ${sway()}S${W * 0.84} ${(2 * y - a).toFixed(2)} ${W} ${y.toFixed(2)}`;
    return { d, width: 0.25 + 1.5 * next() ** 3, dark: 0.12 + 0.3 * next() };
  });
}

/** The tile as an SVG pattern called `id`. */
export function woodPattern(doc: Document, id: string): SVGElement {
  const pattern = doc.createElementNS(SVG, "pattern") as SVGElement;
  const put = (tag: string, at: Record<string, string | number>) => {
    const e = doc.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(at)) e.setAttribute(k, String(v));
    pattern.append(e);
  };
  for (const [k, v] of Object.entries({ id, patternUnits: "userSpaceOnUse", ...WOOD_TILE })) pattern.setAttribute(k, String(v));
  put("rect", { ...WOOD_TILE, class: "laser-flat-wood-face" });
  for (const [y, height] of [[22, 13], [78, 20], [139, 9]]) put("rect", { x: 0, y, width: WOOD_TILE.width, height, class: "laser-flat-wood-band" });
  for (const line of grain()) put("path", { d: line.d, "stroke-width": line.width.toFixed(2), opacity: line.dark.toFixed(2), class: "laser-flat-wood-line" });
  for (const [cx, cy, r] of [[118, 58, 3.4], [322, 121, 2.6]])
    for (const k of [2.6, 1.8, 1]) put("ellipse", { cx, cy, rx: (r * k * 1.7).toFixed(1), ry: (r * k * 0.8).toFixed(1), opacity: (0.42 / k).toFixed(2), class: k === 1 ? "laser-flat-wood-knot" : "laser-flat-wood-ring" });
  return pattern;
}
