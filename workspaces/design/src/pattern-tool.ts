// The Pattern tool (step 61c): what the Pattern panel (pattern-panel.ts)
// needs worked out, as pure functions workspace.ts drives. The panel's
// boxes read as a Pattern's values (`readPatternBoxes`: an empty box counts
// as 0, as every tool's typed box does, and an empty angle is a full turn),
// the spacing a new row starts with (`startSpacing`: the picked bodies'
// length along the direction and a gap, so the copies start apart), the
// preview (`copiesMesh`: each picked body's mesh put where each of the
// kernel's motions puts it, no body built; `editPreview` for an edited one), the words over the view
// and the question a Join that adds nothing asks. The item itself is
// pattern.ts; the rebuild is rebuild.ts `patternRun`.

import type { DisplayMesh, Motion } from "@fission/core";
import { bodiesChanged } from "./body-uses.ts";
import type { DesignDocument } from "./document.ts";
import { FULL_TURN, KERNEL_INPUT_WORDS, PATTERN_AXES, turnAxisItem, type PatternAxis, type PatternValues, type TurnAxis } from "./pattern-values.ts";

type Point = [number, number, number];
type Box3 = readonly [readonly [number, number, number], readonly [number, number, number]];

/** The panel's three kinds: a row along one axis, a grid along two, or copies round an axis. */
export const PATTERN_KINDS = ["row", "grid", "circular"] as const;
export type PatternKind = (typeof PATTERN_KINDS)[number];

/** Each kind as the panel's list says it. */
export const KIND_WORDS: Record<PatternKind, string> = { row: "Row", grid: "Grid", circular: "Round an axis" };

/** What the panel's boxes hold: lengths in mm and counts as text (as typed), the angle in degrees, Join. */
export interface PatternTyped {
  kind: PatternKind;
  direction: PatternAxis;
  spacing: string;
  count: string;
  direction2: PatternAxis;
  spacing2: string;
  count2: string;
  /** X, Y, Z or a construction axis ("construct:<id>", step 59a3b), which has no centre. */
  axis: TurnAxis;
  centre: [string, string, string];
  count3: string;
  angle: string;
  join: boolean;
}

/** A box's text as a number: empty counts as 0 (the typed-box rule); text that is no number is NaN, which `patternProblem` names. */
const numberOf = (text: string): number => (text.trim() === "" ? 0 : Number(text.trim()));

/**
 * The boxes as a Pattern's values, for `patternProblem` to judge: a row's
 * direction, spacing and count; a grid's with its second direction; round
 * an axis, the centre, count and angle, an empty angle being a full turn
 * (Fusion's default); round a construction axis no centre (its line is
 * where it turns, 59a3b), whatever the hidden centre boxes hold. Counts are read as typed, so "2.5" is refused in
 * `patternProblem`'s words, never rounded.
 */
export function readPatternBoxes(t: PatternTyped): PatternValues {
  if (t.kind === "circular") {
    const angle = t.angle.trim() === "" ? FULL_TURN : Number(t.angle.trim());
    const centre = turnAxisItem(t.axis) === null ? { centre: t.centre.map(numberOf) as Point } : {};
    return { kind: "circular", axis: t.axis, ...centre, count: numberOf(t.count3), angle, join: t.join };
  }
  const row = { kind: "linear" as const, direction: t.direction, spacing: numberOf(t.spacing), count: numberOf(t.count), join: t.join };
  return t.kind === "grid" ? { ...row, direction2: t.direction2, spacing2: numberOf(t.spacing2), count2: numberOf(t.count2) } : row;
}

/** The boxes holding `v` (Edit feature on a Pattern): a grid's second direction, else the defaults stay in the boxes it doesn't use. */
export function typedOf(v: PatternValues, base: PatternTyped): PatternTyped {
  const text = (n: number) => String(n);
  if (v.kind === "circular") {
    const full = Math.abs(v.angle) === FULL_TURN && v.angle > 0;
    // Round a construction axis the centre boxes keep what they held (hidden; a switch back to X, Y or Z shows them).
    const centre = v.centre === undefined ? base.centre : (v.centre.map(text) as [string, string, string]);
    return { ...base, kind: "circular", axis: v.axis, centre, count3: text(v.count), angle: full ? "" : text(v.angle), join: v.join };
  }
  const grid = v.direction2 !== undefined;
  return { ...base, kind: grid ? "grid" : "row", direction: v.direction, spacing: text(v.spacing), count: text(v.count), ...(grid ? { direction2: v.direction2!, spacing2: text(v.spacing2!), count2: text(v.count2!) } : {}), join: v.join };
}

/** The gap a new row's spacing leaves between copies, in mm. */
export const START_GAP = 5;
/** The spacing a new row starts with when nothing is picked. */
export const START_SPACING = 20;

/**
 * The spacing a new Pattern's boxes start at along `axis`: the length of
 * the box round the picked bodies along it plus `START_GAP`, rounded up to
 * a whole mm, so the copies start side by side and apart, never on top of
 * the bodies; `START_SPACING` with nothing picked.
 */
export function startSpacing(boxes: readonly Box3[], axis: PatternAxis): number {
  if (boxes.length === 0) return START_SPACING;
  const k = PATTERN_AXES.indexOf(axis);
  const low = Math.min(...boxes.map((b) => b[0][k]));
  const high = Math.max(...boxes.map((b) => b[1][k]));
  return Math.ceil(high - low + START_GAP);
}

/**
 * `p` put where `motion` puts it (the kernel's motions, `pattern_motions`):
 * a move shifts it; a turn turns it by `angle` radians about the line
 * through `pivot` along `axis` (a unit vector), counter-clockwise looking
 * down the axis (Rodrigues' formula). With `vector` a direction (a normal)
 * is only turned. Pattern's motions are only moves and turns; anything else
 * is refused, never guessed.
 */
export function motionPoint(p: readonly number[], motion: Motion, vector = false): Point {
  if ("move" in motion) return vector ? [p[0], p[1], p[2]] : [p[0] + motion.move[0], p[1] + motion.move[1], p[2] + motion.move[2]];
  if (!("turn" in motion)) throw new Error("a pattern's copies are only moved or turned");
  const { pivot, axis, angle } = motion.turn;
  const o = vector ? [0, 0, 0] : pivot;
  const v = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dot = axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2];
  const cross = [axis[1] * v[2] - axis[2] * v[1], axis[2] * v[0] - axis[0] * v[2], axis[0] * v[1] - axis[1] * v[0]];
  return [0, 1, 2].map((k) => v[k] * c + cross[k] * s + axis[k] * dot * (1 - c) + o[k]) as Point;
}

/** The most points (mesh corners and edge-line ends) the preview draws, so a big body repeated 256 times stays quick on a school laptop. */
export const PREVIEW_POINTS = 600_000;

/** A body as drawn: its id and its mesh (a scene's `DrawnBody`, or a body as a Pattern copies it). */
export interface PreviewBody {
  body: string;
  view: { mesh: DisplayMesh };
}

/**
 * The preview's copies as one mesh: each picked body's mesh (from `drawn`,
 * by body id, in the order picked), once per motion in the kernel's order,
 * its points and edge lines moved and its normals turned. Drawn see-through
 * over the bodies, so a click still picks the bodies under them. Copies go
 * in motion by motion (every body's first copy, then every body's second),
 * and stop before the one that would pass `maxPoints`: `copies` says how many
 * were drawn, never more than were made. Null when there is nothing to draw
 * (no body drawn, no motion).
 */
export function copiesMesh(drawn: readonly PreviewBody[], bodies: readonly string[], motions: readonly Motion[], maxPoints = PREVIEW_POINTS): { mesh: DisplayMesh; copies: number } | null {
  const shown = bodies.flatMap((id) => drawn.filter((b) => b.body === id));
  if (shown.length === 0 || motions.length === 0) return null;
  const out: DisplayMesh = { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] };
  const moveAll = (list: readonly number[], m: Motion, vector: boolean, into: number[]) => {
    for (let n = 0; n < list.length; n += 3) into.push(...motionPoint(list.slice(n, n + 3), m, vector));
  };
  const pointsOf = (mesh: DisplayMesh) => (mesh.positions.length + mesh.edge_lines.length) / 3;
  let points = 0;
  let copies = 0;
  for (const m of motions) {
    for (const b of shown) {
      const mesh = b.view.mesh;
      if (points + pointsOf(mesh) > maxPoints) return copies === 0 ? null : { mesh: out, copies };
      points += pointsOf(mesh);
      copies++;
      const first = out.positions.length / 3;
      moveAll(mesh.positions, m, false, out.positions);
      moveAll(mesh.normals, m, true, out.normals);
      for (const i of mesh.indices) out.indices.push(i + first);
      out.triangle_faces.push(...mesh.triangle_faces);
      moveAll(mesh.edge_lines, m, false, out.edge_lines);
      out.edge_line_edges.push(...mesh.edge_line_edges);
    }
  }
  return { mesh: out, copies };
}

/** The hint over the view while a new Pattern has no body yet. */
export function patternHintWords(touch: boolean): string {
  return `Pattern: ${touch ? "tap" : "click"} the bodies to repeat`;
}

/** The panel's line naming the picked bodies, or how to pick them. */
export function bodiesWords(names: readonly string[], touch: boolean): string {
  if (names.length === 0) return `${touch ? "Tap" : "Click"} the bodies to repeat, in the view or the browser.`;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Repeating ${list}`;
}

/** Why the kernel refused the preview's pattern, in the pattern's own words: the input it names (`KERNEL_INPUT_WORDS`), never its sentence. */
export function refusalWords(inputs: readonly { input: string; name?: string }[]): string {
  const named = inputs.flatMap((x) => (x.input === "param" && x.name !== undefined && Object.hasOwn(KERNEL_INPUT_WORDS, x.name) ? [KERNEL_INPUT_WORDS[x.name]] : []));
  return named.length > 0 ? `The kernel can't use ${named[0]}: change it and try again.` : "The kernel can't make this pattern: change it and try again.";
}

/** Why an edited Pattern shows no preview: it failed before it found its bodies, so it holds none to copy. */
export const FAILED_NO_PREVIEW = "No preview while this Pattern can't find its bodies: press OK to try the new values.";
/** Under a preview with Join on: what is drawn is the copies, not yet joined; the join itself is only worked out by OK. */
export const JOINED_NOTE = "The copies are drawn see-through and not joined yet: OK joins them.";
/** Under an edited Pattern's preview when an item after it changes its bodies. */
export const LATER_NOTE = "Items after this Pattern change its bodies, so the view shows them as they are now: the see-through copies are where this Pattern puts them.";
/** Under a preview that would draw more than `PREVIEW_POINTS`: how many copies are drawn, of how many. */
export const somePreviewed = (drawn: number, all: number) => `Showing ${drawn} of ${all} copies to keep the view quick: OK makes all ${all}.`;

/**
 * How Edit feature on Pattern `id` previews new values, from the bodies it
 * copies as the rebuild held them just before it (`patterned`), which are
 * what the new values copy whatever the view shows now:
 * its own copies, kept as bodies of their own, are put out of the way (the
 * see-through new ones take their place);
 * - `swap` with Join on and nothing after it changing its bodies: each body,
 *   drawn joined with its old copies, drawn as it was before them;
 * - `note` what the preview does not show: the joining (Join on), and that
 *   items after it change its bodies (the view shows them as they are now).
 * `off` when it holds no bodies (it failed before finding them).
 */
export type EditPreview = { off: string } | { from: number[]; swap: boolean; note: string };

export function editPreview(doc: DesignDocument, id: string, results: Readonly<Record<string, { status: string; patterned?: { from: readonly number[] } }>>): EditPreview {
  const features = doc.timeline.features;
  const at = features.findIndex((f) => f.id === id);
  const f = features[at];
  const r = results[id];
  if (f === undefined || r?.patterned === undefined) return { off: FAILED_NO_PREVIEW };
  const join = f.intent.parameters.join === true;
  const sources = new Set(f.intent.parameters.bodies as string[]);
  const later = features.slice(at + 1).some((g) => results[g.id]?.status === "built" && bodiesChanged(g).some((b) => sources.has(b)));
  const swap = join && !later && r.status === "built";
  return { from: [...r.patterned.from], swap, note: later ? LATER_NOTE : join ? JOINED_NOTE : "" };
}
