import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Every rule in the app's style files that paints words on a fill of its own keeps them readable, 4.5 : 1 (WCAG 2), in
// both themes. light.test.ts holds the tokens to pairs picked by hand; this reads the pairs the rules really make: typed
// sizes were white on near-white in the light theme (1.19 : 1) and the red Delete buttons dark on dark red (1.66 : 1)
// (beginner runs, 22 Dec 2026).
const root = fileURLToPath(new URL("../../..", import.meta.url));
const theme = readFileSync(join(root, "packages/ui/src/theme.css"), "utf8");

type Rgba = [number, number, number, number];
/** The custom properties of a block of theme.css. */
const tokens = (block: string) => new Map([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const));
const lightAt = theme.indexOf(':root[data-theme="light"]');
const DARK = tokens(theme.slice(0, lightAt));
const LIGHT = new Map([...DARK, ...tokens(theme.slice(lightAt, theme.indexOf("/* end of the colour tokens", lightAt)))]);

/** `value` with each var() put in place (its fallback when the property is not one of theme.css's). */
function resolved(value: string, of: Map<string, string>): string {
  let v = value;
  for (let i = 0; i < 10 && v.includes("var("); i++) v = v.replace(/var\(--([\w-]+)(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (_, name: string, other?: string) => of.get(name) ?? other ?? `unknown-${name}`);
  return mixed(v);
}
/** Each color-mix(in srgb, …) of a value worked out, the innermost first: shares of both colours, by CSS Color 5 (premultiplied; one share given, the other is the rest). */
function mixed(value: string): string {
  let v = value;
  const part = String.raw`\s*(#[0-9a-f]{6}\b|rgba?\([^()]+\)|transparent)\s*(?:([\d.]+)%)?\s*`;
  const mix = new RegExp(String.raw`color-mix\(in srgb,${part},${part}\)`, "i");
  for (let m = v.match(mix); m; m = v.match(mix)) {
    const [p, q] = [m[2], m[4]].map((x) => (x === undefined ? undefined : Number(x) / 100));
    const share = p ?? (q === undefined ? 0.5 : 1 - q);
    const [a, b] = [m[1], m[3]].map((c) => (c === "transparent" ? [0, 0, 0, 0] : colours(c)[0]) as Rgba);
    const alpha = a[3] * share + b[3] * (1 - share);
    const at = (i: number) => (alpha === 0 ? 0 : (a[i] * a[3] * share + b[i] * b[3] * (1 - share)) / alpha);
    v = v.replace(m[0], `rgba(${at(0)}, ${at(1)}, ${at(2)}, ${alpha})`);
  }
  return v;
}
/** Every lab's name: a rule that paints with the lab's own colour (--lab, --lab-tile) must read in all of them. */
const LABS = [...DARK.keys()].filter((n) => n.startsWith("tile-")).map((n) => n.slice(5));
/** The colours in a value: one for a plain colour, each stop's for a gradient. */
const colours = (value: string): Rgba[] =>
  [...value.matchAll(/#([0-9a-f]{6})\b|rgba?\(([^)]+)\)/gi)].map((m) => {
    if (m[1]) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1) as Rgba;
    const [r, g, b, a = 1] = m[2].split(/[\s,/]+/).map(Number);
    return [r, g, b, a];
  });
const over = ([r, g, b, a]: Rgba, [R, G, B]: Rgba): Rgba => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1];
const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgba) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const contrast = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * Fills whose words are set by the button or box round them, not by the rule itself: a rule painting one names its words'
 * colour too, since the page's own (dark in the light theme) can't be read on them.
 */
const SAME_IN_BOTH = ["fill-6b2328", "fill-82292f", "fill-2f63ad"];

/** The guide and the print preview are scenes of their own, dark in both themes (`data-scene="dark"`): only the dark values reach them. */
const DARK_SCENES = /^\.(guide|guide-panels|print-preview)\b/;

/** Each rule of `css` whose words are under 4.5 : 1 on its own fill, over the theme's page. */
function unreadable(css: string, where: string): string[] {
  const out: string[] = [];
  for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const word = body.match(/(?:^|;)\s*color:\s*([^;]+)/)?.[1];
    const fill = body.match(/(?:^|;)\s*background(?:-color)?:\s*([^;]+)/)?.[1];
    if (fill === undefined || /url\(/.test(fill)) continue;
    // With no colour of its own, the words are the app's body text; only the fills no theme changes are sure to be wrong then.
    if (word === undefined && !SAME_IN_BOTH.some((f) => fill.includes(`--${f})`))) continue;
    for (const [name, of] of [["dark", DARK], ["light", LIGHT]] as const) {
      if (name === "light" && DARK_SCENES.test(selector.trim())) continue;
      const page = colours(of.get("page")!)[0];
      let worst = Infinity;
      for (const lab of /--lab\b(?!-ink)/.test(`${word} ${fill}`) ? LABS : [""]) {
        const own = lab ? new Map([...of, ["lab", of.get(`lab-${lab}`)!], ["lab-tile", of.get(`tile-${lab}`)!]]) : of;
        const [ink] = colours(resolved(word ?? "var(--text)", own));
        const fills = colours(resolved(fill, own));
        if (ink === undefined || fills.length === 0) continue; // inherit, transparent, a colour set by the page's code
        worst = Math.min(worst, ...fills.map((f) => contrast(over(ink, over(f, page)), over(f, page))));
      }
      if (worst < 4.5) out.push(`${name} ${worst.toFixed(2)} : 1, ${where} ${selector.trim()}`);
    }
  }
  return out;
}

const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith("dist")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (path.endsWith(".css")) files.push(path);
  }
};
for (const dir of ["packages", "workspaces", "apps"]) walk(join(root, dir));

test("hand-worked: the two faults this was written for", () => {
  // White on the light --fill-101216, #eaebee = (234, 235, 238): linear (0.8228, 0.8308, 0.8550), L = 0.2126 × 0.8228 +
  // 0.7152 × 0.8308 + 0.0722 × 0.8550 = 0.8308. (1 + 0.05) / (0.8308 + 0.05) = 1.19 : 1.
  const typed = unreadable(".typed-entry input { color: var(--white); background: var(--fill-101216); }", "old");
  assert.deepEqual(typed, ["light 1.19 : 1, old .typed-entry input"]);
  // The light --text #121418 on #6b2328, both near black: 1.66 : 1, and it names no colour of its own.
  assert.deepEqual(unreadable("#delete { background: var(--fill-6b2328); }", "old"), ["light 1.66 : 1, old #delete"]);
  assert.deepEqual(unreadable("#delete { background: var(--fill-6b2328); color: var(--white); }", "new"), []);
});

test("hand-worked: a mixed fill is the mix, and a lab's colour is tried for every lab", () => {
  // Half white, half black is (127.5, 127.5, 127.5): linear 0.2140, so white words are 1.05 / 0.2640 = 3.98 : 1 on it.
  assert.deepEqual(unreadable(".x { color: #ffffff; background: color-mix(in srgb, #ffffff 50%, #000000); }", "t"), ["dark 3.98 : 1, t .x", "light 3.98 : 1, t .x"]);
  // A tenth of white over the dark page is near the page: white words read. Taken for solid white they were 1 : 1.
  assert.deepEqual(unreadable(".x { color: #ffffff; background: color-mix(in srgb, #ffffff 10%, transparent); }", "t").filter((l) => l.startsWith("dark")), []);
  assert.equal(LABS.length, 11);
  assert.equal(unreadable(".x { color: var(--lab-ink); background: var(--lab); }", "t").filter((l) => l.startsWith("light")).length, 1, "dark ink on the light theme's deep lab colours");
  assert.deepEqual(unreadable(".x { color: var(--lab-ink); background: var(--lab-tile); }", "t"), []);
});

test("every rule's words read at 4.5 : 1 on its own fill, in both themes", () => {
  assert.ok(files.length > 100, `${files.length} style files read`);
  assert.deepEqual(files.flatMap((f) => unreadable(readFileSync(f, "utf8"), f.slice(root.length))), []);
});

test("the scenes left out of the light theme really are dark in it", () => {
  for (const f of ["packages/viewport/src/guide/guide.ts", "packages/print/src/print-preview.ts"]) assert.match(readFileSync(join(root, f), "utf8"), /dataset\.scene = "dark"/, f);
});
