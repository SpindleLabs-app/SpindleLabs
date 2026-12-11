// Seeded random project-like JSON and random edits to it, for the diff and session tests.
// Shapes like a real project (workspaces, a timeline list, sketch points, names), plus awkward keys
// ("__proto__", "constructor", "", unicode) and values (-0 written as 0, big and tiny numbers).
import type { Json } from "../src/diff.ts";

export type Rand = () => number;

const KEYS = ["id", "name", "kind", "points", "x", "y", "z", "depth", "features", "sketches", "__proto__", "constructor", "", "é", "toString", "0", "a.b", "units"];

const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

export function randomValue(r: Rand, depth: number): Json {
  const k = r();
  if (depth <= 0 || k < 0.45) {
    const p = r();
    if (p < 0.4) return Math.round((r() - 0.5) * 2e6) / 1e3;
    if (p < 0.5) return pick(r, [0, 1, -1, 1e-9, 1e21, 123456789.123, 0.1 + 0.2]);
    if (p < 0.75) return pick(r, ["", "Extrude 1", "Sketch", "mm", "é€\u{1F600}", "line\nbreak", '"quoted"']);
    if (p < 0.9) return r() < 0.5;
    return null;
  }
  if (k < 0.7) return Array.from({ length: Math.floor(r() * 5) }, () => randomValue(r, depth - 1));
  const o: { [key: string]: Json } = {};
  const n = Math.floor(r() * 5);
  for (let i = 0; i < n; i++) Object.defineProperty(o, pick(r, KEYS), { value: randomValue(r, depth - 1), enumerable: true, writable: true, configurable: true });
  return o;
}

export function randomProject(r: Rand): Json {
  return {
    format: 2,
    name: "Part",
    units: "mm",
    workspaces: { design: { features: Array.from({ length: 1 + Math.floor(r() * 6) }, () => randomValue(r, 3)), sketches: randomValue(r, 3) } },
  };
}

/** Every container (object or array) in `root` with its path. */
function containers(root: Json): Json[] {
  const out: Json[] = [];
  const walk = (v: Json) => {
    if (typeof v !== "object" || v === null) return;
    out.push(v);
    if (Array.isArray(v)) v.forEach(walk);
    else for (const k of Object.keys(v)) walk(v[k]);
  };
  walk(root);
  return out;
}

/** A deep copy (keeps "__proto__" as an own key, as JSON.parse does). */
export const clone = (x: Json): Json => JSON.parse(JSON.stringify(x));

/** `project` with one to `most` random edits: change a value, add or remove a key, grow or shrink a list, replace a subtree. Doesn't change `project`. */
export function randomEdit(r: Rand, project: Json, most = 3): Json {
  const p = clone(project);
  const n = 1 + Math.floor(r() * most);
  for (let i = 0; i < n; i++) {
    const cs = containers(p).filter((c) => c !== p); // keep the top level an object
    if (cs.length === 0) continue;
    const c = pick(r, cs);
    const k = r();
    if (Array.isArray(c)) {
      if (k < 0.35 && c.length > 0) c[Math.floor(r() * c.length)] = randomValue(r, 2);
      else if (k < 0.65) c.splice(Math.floor(r() * (c.length + 1)), 0, randomValue(r, 2));
      else if (c.length > 0) c.splice(Math.floor(r() * c.length), 1);
    } else if (c !== null && typeof c === "object") {
      const keys = Object.keys(c);
      if (k < 0.4 && keys.length > 0) c[pick(r, keys)] = typeof c[pick(r, keys)] === "number" ? Math.round(r() * 1e4) / 10 : randomValue(r, 2);
      else if (k < 0.7) Object.defineProperty(c, pick(r, KEYS), { value: randomValue(r, 2), enumerable: true, writable: true, configurable: true });
      else if (keys.length > 0) delete c[pick(r, keys)];
    }
  }
  return p;
}
