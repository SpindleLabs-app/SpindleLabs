// What is picked, in plain words, for the title and list of the properties
// panel ("Front face of Body 2", "flat"): `selectionRows`' items said without
// ids, kernel type names or sketch curve names. The stable id stays on each
// row for its tooltip and the panel's Details. Pure, tested by hand in
// test/picked-words.test.ts.

import type { GeometryReference } from "@fission/core";
import type { DesignDocument } from "./document.ts";
import { readDesignReference } from "./references.ts";
import { bodyOf, findInScene, sceneHit, type Scene } from "./scene.ts";
import { selectionRows, type SelectionRow } from "./selection.ts";

/** The kernel's surface and curve types in everyday words; any other is said as it comes. */
const TYPE_WORDS: Record<string, string> = { plane: "flat", cylinder: "round", cone: "cone-shaped", sphere: "ball-shaped", torus: "ring-shaped", line: "straight", circle: "round" };
const typeWords = (type: string): string => TYPE_WORDS[type] ?? type;

/** A face's role from its name's part: "side:line-4" → "side", "face:feature-1/top#…" → "top". */
const role = (part: string): string => part.replace(/^face:[^/]+\//, "").split(/[#:]/)[0];

/** "between the front and top faces", "between two side faces". */
function betweenWords(part: string, pair: boolean): string {
  const [a, b] = (pair ? part.split(";")[0].split("+") : part.split(/[+>]/)).map(role);
  return a === b ? `between two ${a} faces` : `between the ${a} and ${b} faces`;
}

const capital = (s: string): string => s[0].toUpperCase() + s.slice(1);

/** `selectionRows` in plain words: `name` says what and on which body, `type` the rest. */
export function pickedRows(items: readonly GeometryReference[], scene: Scene | null, doc?: DesignDocument): SelectionRow[] {
  return selectionRows(items, scene, doc).map((row, i) => {
    const r = readDesignReference(items[i]);
    if (r === null || r.kind === "outline") return row;
    if (r.kind === "body") return { ...row, type: row.type === "solid" ? "whole body" : row.type };
    // The body it is on now (a cut's piece keeps the first body's face names), else none is named.
    const found = scene !== null && bodyOf(scene, items[i]) >= 0 ? findInScene(items[i], scene) : null;
    const hit = found?.status === "found" ? sceneHit(scene!, r.kind as "face" | "edge", found.index) : null;
    const on = hit === null ? "" : ` of Body ${scene!.bodies[hit.body].place}`;
    const type = typeWords(row.type);
    if (r.kind === "face") return { ...row, name: `${capital(role(r.part!))} face${on}`, type };
    return { ...row, name: `Edge${on}`, type: `${type}, ${betweenWords(r.part!, r.pair === true)}` };
  });
}

/** The panel's title for what is picked: the one item's name, else how many ("3 faces", "2 things picked"). */
export function pickedTitle(items: readonly GeometryReference[], rows: readonly SelectionRow[]): string {
  if (rows.length < 2) return rows[0]?.name ?? "";
  const kinds = new Set(items.map((i) => i.kind));
  const [kind] = kinds;
  const many = kinds.size > 1 ? null : kind === "body" ? "bodies" : kind === "face" ? "faces" : kind === "edge" ? "edges" : null;
  return many === null ? `${rows.length} things picked` : `${rows.length} ${many}`;
}
