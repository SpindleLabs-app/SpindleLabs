// SpindleLabs' own mark: the block of the app's icon, its top face lit in the accent. Drawn beside the name on the home
// screen; the top bar's is the same drawing in index.html. Styles: src/styles/brand-mark.css.
const SVG = "http://www.w3.org/2000/svg";

/** The mark, `size` px square, hidden from screen readers (the name is always beside it). */
export function brandMark(doc: Document, size: number): SVGSVGElement {
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("class", "brand-mark");
  svg.setAttribute("aria-hidden", "true");
  for (const [part, d] of [["top", "M16 3 28 10 16 17 4 10Z"], ["left", "M4 10 16 17V29L4 22Z"], ["right", "M28 10 16 17V29L28 22Z"]]) {
    const path = doc.createElementNS(SVG, "path");
    path.setAttribute("class", `brand-mark-${part}`);
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
