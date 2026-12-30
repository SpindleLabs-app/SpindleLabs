// The drawing on each coming-later lab's page (placeholder.ts): one scene of what the lab will make, in the lab's own
// colour (--lab-tile, theme.css) and the bright blue, drawn by hand here as SVG. Solids are drawn in the same slanted view as the
// app's own parts. Colours come from the classes in styles/placeholder.css, so both themes are right.
const f = (n: number) => String(Math.round(n * 10) / 10);
/** A point in the slanted view: x to the right and down, y to the left and down, z up. */
export const slant = (x: number, y: number, z = 0): [number, number] => [180 + (x - y) * 0.866, 150 + (x + y) * 0.5 - z];
const pts = (list: readonly (readonly number[])[]) => list.map(([x, y, z]) => slant(x, y, z).map(f).join(" ")).join(" ");
const face = (cls: string, list: readonly (readonly number[])[]) => `<polygon class="${cls}" points="${pts(list)}" />`;
const line = (cls: string, list: readonly (readonly number[])[]) => `<polyline class="${cls}" points="${pts(list)}" />`;
/** A solid block from (x, y, z) of size (w, d, h): its left, right and top faces. */
const block = (x: number, y: number, z: number, w: number, d: number, h: number, top = "art-top") =>
  face("art-left", [[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]]) +
  face("art-right", [[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]]) +
  face(top, [[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]]);
const pad = (x: number, y: number, z: number, r = 4) => {
  const [cx, cy] = slant(x, y, z);
  return `<ellipse class="art-pad" cx="${f(cx)}" cy="${f(cy)}" rx="${r * 1.2}" ry="${r * 0.7}" />`;
};

/** A lit ball on a plinth, with the lamp that lights it. */
const render = () =>
  `<defs><radialGradient id="art-ball" cx="0.36" cy="0.28" r="0.8"><stop offset="0" class="art-stop-light" /><stop offset="0.45" class="art-stop-mid" /><stop offset="1" class="art-stop-dark" /></radialGradient></defs>` +
  `<polygon class="art-beam" points="66 44 104 196 262 150" />` +
  block(-78, -78, -46, 156, 156, 26) +
  `<ellipse class="art-shadow" cx="196" cy="174" rx="64" ry="24" /><circle cx="180" cy="112" r="66" fill="url(#art-ball)" /><ellipse class="art-shine" cx="154" cy="80" rx="17" ry="10" transform="rotate(-34 154 80)" />` +
  `<g transform="rotate(38 62 40)"><rect class="art-bright" x="44" y="22" width="36" height="26" rx="5" /><path class="art-bright" d="M42 48H82L88 60H36Z" /></g>`;

/** A block of metal with a pocket being cut in it, the cutter's path so far in bright blue. */
const manufacture = () => {
  const z = 34;
  const path: number[][] = [];
  for (let k = 0, a = 56; k < 4; k++, a -= 15) path.push([-a, -a + (k ? 15 : 0), z - 14], [a, -a, z - 14], [a, a, z - 14], [-a, a, z - 14]);
  const [tx, ty] = slant(-11, 11, z - 14);
  return (
    block(-88, -88, -26, 176, 176, 60) +
    face("art-pit", [[-66, -66, z], [66, -66, z], [66, 66, z], [-66, 66, z]]) +
    face("art-floor", [[-66, -52, z - 14], [-52, -66, z - 14], [66, -66, z - 14], [66, 66, z - 14], [-66, 66, z - 14]].map(([x, y, q]) => [Math.min(x, 66), Math.min(y, 66), q])) +
    line("art-path", path) +
    `<g transform="translate(${f(tx)} ${f(ty)})"><path class="art-cutter" d="M-9 0V-62H9V0Q0 6 -9 0Z" /><path class="art-flute" d="M-9 -8 9 -22M-9 -24 9 -38M-9 -40 9 -54" /><path class="art-bright" d="M-20 -62H20V-92H-20Z" /><path class="art-holder" d="M-28 -92H28V-138H-28Z" /></g>`
  );
};

/** A circuit board with a chip, its lines and pads, and a lit lamp. */
const circuit = () => {
  const z = 8;
  const run = (list: number[][]) => line("art-path", list.map(([x, y]) => [x, y, z])) + pad(list[0][0], list[0][1], z) + pad(list[list.length - 1][0], list[list.length - 1][1], z);
  const pins = [-24, -8, 8, 24].map((k) => line("art-pin", [[k, 32, z], [k, 42, z]]) + line("art-pin", [[32, k, z], [42, k, z]])).join("");
  return (
    block(-100, -84, 0, 200, 168, z) +
    run([[-84, 66], [-84, 20], [-60, -4], [-36, -4]]) + run([[-64, 66], [-24, 66], [-8, 50], [-8, 42]]) + run([[8, 42], [8, 58], [24, 70], [84, 70]]) + run([[42, 8], [62, 8], [84, 30], [84, 50]]) + run([[42, -8], [70, -8], [84, -22], [84, -68]]) + run([[-84, -68], [-30, -68], [-16, -54], [-16, -36]]) + run([[8, -36], [8, -56], [20, -68], [60, -68]]) +
    pins + block(-32, -32, z, 64, 64, 16, "art-chip") + pad(-22, 22, z + 16, 3) + block(-86, -44, z, 24, 14, 12, "art-bright") + block(54, 34, z, 14, 14, 20, "art-bright")
  );
};

/** A smooth leaf shape being drawn, with its handles. */
const vector = () =>
  `<path class="art-fill" d="M62 214C62 110 130 46 292 46C292 176 222 250 118 238C96 236 76 230 62 214Z" /><path class="art-line" d="M62 214C62 110 130 46 292 46C292 176 222 250 118 238C96 236 76 230 62 214Z" /><path class="art-line" d="M62 214C120 160 170 124 234 96" />` +
  `<path class="art-handle" d="M62 214V96M292 46H172M292 46V170" />` +
  [[62, 214], [292, 46], [118, 238]].map(([x, y]) => `<rect class="art-anchor" x="${x - 6}" y="${y - 6}" width="12" height="12" rx="2" />`).join("") +
  [[62, 96], [172, 46], [292, 170]].map(([x, y]) => `<circle class="art-bright" cx="${x}" cy="${y}" r="6" />`).join("") +
  `<path class="art-pointer" d="M298 178 306 214 314 202 328 200Z" />`;

/** Pages being laid out: a picture, a heading, text and the guides they line up on. */
const layout = () =>
  `<rect class="art-page-back" x="150" y="34" width="158" height="214" rx="6" transform="rotate(7 229 141)" /><rect class="art-page" x="66" y="30" width="170" height="228" rx="6" />` +
  `<rect class="art-fill" x="82" y="46" width="138" height="88" rx="3" /><path class="art-hill" d="M82 134V112L116 84 146 114 170 94 220 134Z" /><circle class="art-bright" cx="194" cy="68" r="10" />` +
  `<path class="art-title" d="M84 154H178" /><path class="art-text" d="M84 174H144M84 188H144M84 202H144M84 216H128M160 174H218M160 188H218M160 202H206" /><rect class="art-bright" x="160" y="216" width="42" height="20" rx="4" />` +
  `<path class="art-guide" d="M82 16V272M220 16V272M50 134H336M152 16V272" />`;

/** A shelf held in a wall and pressed at its end: it bends, brightest where it strains most. */
const simulate = () =>
  block(-96, -70, -50, 26, 140, 112) +
  `<defs><linearGradient id="art-strain" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0" class="art-stop-light" /><stop offset="0.35" class="art-stop-mid" /><stop offset="1" class="art-stop-dark" /></linearGradient></defs>` +
  (() => {
    const at = (k: number) => [-70 + 160 * k, 0, 34 - 34 * k * k] as const;
    const ks = Array.from({ length: 17 }, (_, i) => i / 16);
    const top = [...ks.map((k) => [at(k)[0], -34, at(k)[2]]), ...[...ks].reverse().map((k) => [at(k)[0], 34, at(k)[2]])];
    const side = [...ks.map((k) => [at(k)[0], 34, at(k)[2]]), ...[...ks].reverse().map((k) => [at(k)[0], 34, at(k)[2] - 16])];
    const [ex, ey] = slant(82, 0, 4);
    return (
      face("art-left", side) +
      face("art-right", [[90, -34, 0], [90, 34, 0], [90, 34, -16], [90, -34, -16]]) +
      `<polygon fill="url(#art-strain)" points="${pts(top)}" />` +
      line("art-path", [[-70, 34, 34], [90, 34, 34], [90, -34, 34]]) +
      `<path class="art-bright" d="M${f(ex - 7)} ${f(ey - 92)}h14v50h13l-20 30l-20 -30h13z" />`
    );
  })();

/** A sheet with parts laid on it, one being cut by the beam. */
const laser = () => {
  const [bx, by] = slant(30, -30, 6);
  return (
    block(-100, -100, 0, 200, 200, 6) +
    line("art-path", [[-70, 78, 6], [-70, 20, 6], [-20, 20, 6], [-20, 78, 6], [-70, 78, 6]]) +
    line("art-path", [[10, 78, 6], [70, 78, 6], [70, 30, 6], [40, 30, 6], [40, 52, 6], [10, 52, 6], [10, 78, 6]]) +
    line("art-path", [[-70, -10, 6], [-70, -76, 6], [30, -76, 6], [30, -30, 6]]) +
    `<path class="art-beam" d="M${f(bx - 12)} ${f(by - 96)}h24L${f(bx)} ${f(by)}z" /><circle class="art-shine" cx="${f(bx)}" cy="${f(by)}" r="7" />` +
    `<path class="art-bright" d="M${f(bx - 20)} ${f(by - 142)}h40v32l-10 14h-20l-10 -14z" />`
  );
};

const ART: Record<string, () => string> = { render, manufacture, circuit, vector, layout, simulate, laser };

/** The drawing for a lab, or null when it has none. Only a picture: screen readers skip it. */
export function placeholderArt(doc: Document, lab: string): Element | null {
  const draw = Object.hasOwn(ART, lab) ? ART[lab] : null;
  if (!draw) return null;
  const box = doc.createElement("div");
  box.className = "placeholder-art";
  box.innerHTML = `<svg viewBox="0 0 360 290" aria-hidden="true" focusable="false">${draw()}</svg>`;
  return box;
}
