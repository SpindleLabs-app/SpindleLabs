// Mutants of the naming model (src/boolean-naming-model.ts) that its other
// tests let live (step 34a5b, Stryker target `naming`), each killed here by
// a hand-worked case: every expected id, volume and name is worked out from
// the blocks' corners in the comment beside it, never from the model. The
// mutants no caller can tell apart are explained in stryker/explained.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blockFaceName,
  FACINGS,
  nameEdges,
  rebuildBooleans,
  resolveEdge,
  resolveFace,
  TIE,
  type BlockFeature,
  type BooleanRebuild,
  type CombineFeature,
  type DescribedFace,
  type Facing,
  type Rect,
} from "../src/boolean-naming-model.ts";

const block = (id: string, rect: Rect, z: [number, number], operation: BlockFeature["operation"] = "new", bodies?: string[]): BlockFeature => ({ kind: "block", id, rect, z, operation, bodies });
const combine = (id: string, target: string, tools: string[], operation: CombineFeature["operation"], keepTools = false): CombineFeature => ({ kind: "combine", id, target, tools, operation, keepTools });
/** Each body as "id volume low", as the hand-worked answers are written. */
const bodies = (r: BooleanRebuild) => r.bodies.map((b) => `${b.id} ${b.volume} ${b.low.join(",")}`);
const faceOn = (r: BooleanRebuild, body: string, facing: string, at: number) => {
  const found = r.bodies.find((b) => b.id === body)!.faces.filter((f) => f.facing === facing && f.at === at);
  assert.equal(found.length, 1, `one ${facing} face at ${at} on ${body}`);
  return found[0];
};
const BAR = block("feature-1", [0, 0, 100, 20], [0, 10]);
const NOT_VALID = "the rectangle or the heights are not valid";

test("a block with no width, depth or height, upside down, unbounded or with a line id twice fails, bodies kept", () => {
  const bad: [string, Partial<BlockFeature>][] = [
    ["infinite", { rect: [0, 0, Infinity, 10] }],
    ["no width", { rect: [5, 0, 5, 10] }],
    ["no depth", { rect: [0, 5, 10, 5] }],
    ["y backwards", { rect: [0, 10, 10, 0] }],
    ["no height", { z: [3, 3] }],
    ["z backwards", { z: [10, 0] }],
    ["line twice", { lines: ["a", "a", "b", "c"] }],
  ];
  for (const [what, change] of bad) {
    const r = rebuildBooleans([BAR, { ...block("feature-2", [0, 0, 10, 10], [0, 10]), ...change }]);
    // Only the bar is left, 100 × 20 × 10 = 20000; the bad block failed with words.
    assert.deepEqual(bodies(r), ["body:feature-1 20000 0,0,0"], what);
    assert.equal(r.failed.get("feature-2"), NOT_VALID, what);
  }
});

test("an id or a line id that cannot be written into a name fails as not valid text", () => {
  // "\ud800" is a lone surrogate: encodeURIComponent refuses it.
  for (const f of [block("feature-\ud800", [0, 0, 10, 10], [0, 10]), { ...block("feature-2", [0, 0, 10, 10], [0, 10]), lines: ["line-1", "line-\ud800", "line-3", "line-4"] as const }]) {
    const r = rebuildBooleans([BAR, f]);
    assert.deepEqual(bodies(r), ["body:feature-1 20000 0,0,0"]);
    assert.equal(r.failed.get(f.id), "an id is not valid text");
  }
});

test("an Extrude join listing no bodies makes a body of its own", () => {
  const r = rebuildBooleans([BAR, { kind: "block", id: "feature-2", rect: [0, 0, 10, 10], z: [20, 30], operation: "join" }]);
  // Nothing to join: the block alone, 10 × 10 × 10 = 1000 at (0, 0, 20), is body:feature-2.
  assert.deepEqual(bodies(r), ["body:feature-1 20000 0,0,0", "body:feature-2 1000 0,0,20"]);
  assert.equal(r.failed.size, 0);
});

test("a Combine picking one tool twice fails with words", () => {
  const r = rebuildBooleans([BAR, block("feature-2", [0, 0, 10, 10], [10, 20]), combine("feature-3", "body:feature-1", ["body:feature-2", "body:feature-2"], "join")]);
  assert.equal(r.failed.get("feature-3"), "a tool is picked twice");
  assert.deepEqual(bodies(r), ["body:feature-1 20000 0,0,0", "body:feature-2 1000 0,0,10"]);
});

test("decision 2: an Extrude join that puts an edge touch inside one body fails, though it is far from the touch", () => {
  // A x 0–10, y 0–10 and B x 10–20, y 10–20 (both z 0–10) touch only along
  // the upright x = 10, y = 10. B gets an arm x 20–30, y −30–20. The join's
  // block x 0–20, y −30–0 meets A's front (y = 0) and the arm's x = 20 side,
  // so A and B become one body with the upright inside it: refused, though
  // the block is nowhere near the upright (it stops at y = 0).
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 10, 10], [0, 10]),
    block("feature-2", [10, 10, 20, 20], [0, 10]),
    block("feature-3", [20, -30, 30, 20], [0, 10], "join", ["body:feature-2"]),
    block("feature-4", [0, -30, 20, 0], [0, 10], "join", ["body:feature-1", "body:feature-2"]),
  ]);
  assert.equal(r.failed.get("feature-4"), "the result would touch itself only along an edge or at a corner");
  // A 1000; B 1000 + its arm 10 × 50 × 10 = 5000: 6000, lowest corner
  // (smallest x, then y, then z) B's own (10, 10, 0).
  assert.deepEqual(bodies(r), ["body:feature-1 1000 0,0,0", "body:feature-2 6000 10,10,0"]);
});

test("decision 2: two cuts whose hollows touch only at a corner fail (the empty side pinches)", () => {
  // A cube 0–10; a cut takes the corner x −1–5, y −1–5, z 5–11, then a cut
  // the corner x 5–11, y 5–11, z −1–5. Round the point (5, 5, 5) the eight
  // cells are full but for the two opposite ones the cuts took: the solid's
  // six are joined through faces, the two empty ones are not, so the second
  // cut's result touches itself at that point and is refused.
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 10, 10], [0, 10]),
    block("feature-2", [-1, -1, 5, 5], [5, 11], "cut", ["body:feature-1"]),
    block("feature-3", [5, 5, 11, 11], [-1, 5], "cut", ["body:feature-1"]),
  ]);
  assert.equal(r.failed.get("feature-3"), "the result would touch itself only along an edge or at a corner");
  // 1000 − 5 × 5 × 5 = 875, the first cut kept.
  assert.deepEqual(bodies(r), ["body:feature-1 875 0,0,0"]);
});

test("rule 1: pieces are numbered by the first face reaching them, then their share of it, before volume", () => {
  // Ben's bar 100 × 20 × 10 less three Combine tools: slots x 20–30 and x
  // 70–80 through it, and a layer x 30–70 at z 2–3. Four pieces: A x 0–20
  // (4000), Mb x 30–70 z 0–2 (40 × 20 × 2 = 1600), Mt x 30–70 z 3–10 (40 ×
  // 20 × 7 = 5600) and R x 80–100 (4000). Walk the bar's faces: the start
  // cap (z = 0) reaches A, Mb and R; the end cap A, Mt and R; line 1's side
  // all four; line 2's (x = 100) only R, which keeps body:feature-1. A and
  // Mb are first reached by the start cap, Mb with 40 × 20 = 800 of it, A
  // with 20 × 20 = 400: Mb is piece 1, A piece 2 (by volume it would be
  // last), and Mt, first reached by the end cap, piece 3 (by volume first).
  const r = rebuildBooleans([
    BAR,
    block("feature-2", [20, -5, 30, 25], [-5, 15]),
    block("feature-3", [70, -5, 80, 25], [-5, 15]),
    block("feature-4", [30, -5, 70, 25], [2, 3]),
    combine("feature-5", "body:feature-1", ["body:feature-2", "body:feature-3", "body:feature-4"], "cut"),
  ]);
  assert.deepEqual(bodies(r), ["body:feature-1 4000 80,0,0", "body:feature-5/piece:1 1600 30,0,0", "body:feature-5/piece:2 4000 0,0,0", "body:feature-5/piece:3 5600 30,0,3"]);
});

test("rule 1: a face's surviving part is what counts, not the part the cut took", () => {
  // The F1 bar with the slot x 30–40, and a notch x 90–100, y −1–5, z −1–2
  // taking a bit of its far end. Line 2's side (x = 100) loses its corner
  // y 0–5, z 0–2 but what is left of it lies wholly in the far piece, which
  // keeps the id: 60 × 20 × 10 − 10 × 5 × 2 = 11900, from (40, 0, 0). The
  // near piece x 0–30, 6000.
  const r = rebuildBooleans([
    BAR,
    block("feature-2", [30, -5, 40, 25], [-5, 15]),
    block("feature-3", [90, -1, 101, 5], [-1, 2]),
    combine("feature-4", "body:feature-1", ["body:feature-2", "body:feature-3"], "cut"),
  ]);
  assert.deepEqual(bodies(r), ["body:feature-1 11900 40,0,0", "body:feature-4/piece:1 6000 0,0,0"]);
});

test("rule 1: piece numbers past 9 still sort as numbers", () => {
  // A bar x 0–110 cut by ten slots x 9–10, 19–20, … 99–100: eleven pieces.
  // Line 2's side (x = 110) is wholly in the last, x 100–110, which keeps
  // the id (10 × 10 × 10 = 1000). The other ten, 9 × 10 × 10 = 900 each,
  // tie on every rank but their lowest corner: numbered from x = 0.
  const slots = [...Array(10).keys()].map((k) => block(`slot-${k}`, [10 * k + 9, -1, 10 * k + 10, 11], [-1, 11]));
  const r = rebuildBooleans([block("bar", [0, 0, 110, 10], [0, 10]), ...slots, combine("cut", "body:bar", slots.map((s) => `body:${s.id}`), "cut")]);
  assert.deepEqual(bodies(r), ["body:bar 1000 100,0,0", ...[...Array(10).keys()].map((k) => `body:cut/piece:${k + 1} 900 ${10 * k},0,0`)]);
});

test("rule 1: with an id used twice, the whole body still comes before its pieces", () => {
  // A bar "a" x 0–30, cut by a second feature also called "a" (x 10–20): the
  // far piece (x = 30's side wholly in it) keeps body:a, the near one is
  // body:a/piece:1. A join touching both lists the piece first; the earliest
  // made is body:a (body:F before body:F/piece:1), so the one body is body:a:
  // 1000 + 1000 + the block 20 × 5 × 10 = 1000, lowest corner (smallest x
  // first) the bar's (0, 0, 0).
  const r = rebuildBooleans([
    block("a", [0, 0, 30, 10], [0, 10]),
    block("a", [10, -1, 20, 11], [-1, 11], "cut", ["body:a"]),
    block("j", [5, -5, 25, 0], [0, 10], "join", ["body:a/piece:1", "body:a"]),
  ]);
  assert.deepEqual(bodies(r), ["body:a 3000 0,0,0"]);
});

test("rule 4: a merged face shows the target's name, then the tools' in the order picked, not made", () => {
  // Three 10 × 10 × 10 blocks in a row: T x 0–10, A x 10–20 (made second),
  // B x 20–30 (made third). Combine T with tools picked B then A: the tops
  // (z = 10) make one face, T's name first, then B's (picked first), then A's.
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 10, 10], [0, 10]),
    block("feature-2", [10, 0, 20, 10], [0, 10]),
    block("feature-3", [20, 0, 30, 10], [0, 10]),
    combine("feature-4", "body:feature-1", ["body:feature-3", "body:feature-2"], "join"),
  ]);
  assert.deepEqual(faceOn(r, "body:feature-1", "+z", 10).names, ["face:feature-1/end", "face:feature-3/end", "face:feature-2/end"]);
});

test("rule 4: a name on the target and on a tool ranks as the target's", () => {
  // The F1 bar cut by the slot x 30–40: the far piece keeps body:feature-1,
  // the near one is body:feature-2/piece:1; both tops are still the bar's
  // end cap. A block made in the slot fills it; Combine the bar with tools
  // the filler, then the near piece. The one top answers to the bar's end
  // cap (the target's) first, then the filler's.
  const r = rebuildBooleans([
    BAR,
    block("feature-2", [30, -5, 40, 25], [-5, 15], "cut", ["body:feature-1"]),
    block("feature-3", [30, 0, 40, 20], [0, 10]),
    combine("feature-4", "body:feature-1", ["body:feature-3", "body:feature-2/piece:1"], "join"),
  ]);
  assert.deepEqual(bodies(r), ["body:feature-1 20000 0,0,0"]);
  assert.deepEqual(faceOn(r, "body:feature-1", "+z", 10).names, ["face:feature-1/end", "face:feature-3/end"]);
});

test("rule 4: a name on the target and on a tool takes its place in the list of the input face it lies on", () => {
  // N x 10–20 (made first) inside M x 10–30 (made second), all y 0–10, z
  // 0–10. Combine M with N, Keep tools: M's top lists M's end cap, then N's
  // (the target's first) where N's top lies in it. N then grows by a join
  // x 0–10 (P): N's top lists N's end cap, then P's. Combine M with N again:
  // one top x 0–30. Rule 4 ranks each name by the input face it lies on,
  // the target's first, and by its place in that face's list (SL #430,
  // #431): M's top over x 10–30 lists [M's, N's], so M's end cap is (target,
  // 0) and N's (target, 1), though N's stands first on the tool's top over
  // x 0–10; P's is on the tool's face alone, (tool, 1). So [M's, N's, P's].
  // (Before, a name took its earliest place in any input's list, which put
  // N's, made first, before M's.)
  const r = rebuildBooleans([
    block("feature-1", [10, 0, 20, 10], [0, 10]),
    block("feature-2", [10, 0, 30, 10], [0, 10]),
    combine("feature-3", "body:feature-2", ["body:feature-1"], "join", true),
    block("feature-4", [0, 0, 10, 10], [0, 10], "join", ["body:feature-1"]),
    combine("feature-5", "body:feature-2", ["body:feature-1"], "join"),
  ]);
  // 30 × 10 × 10 = 3000.
  assert.deepEqual(bodies(r), ["body:feature-2 3000 0,0,0"]);
  assert.deepEqual(faceOn(r, "body:feature-2", "+z", 10).names, ["face:feature-2/end", "face:feature-1/end", "face:feature-4/end"]);
});

test("rule 5: one line of edges changes faces part way along it: two edges", () => {
  // A base x 0–20, y 0–10, z 0–10 and a wall joined to its front at x
  // 10–20, y −5–0, z 0–20. Along y = 0, z = 10 the base's top meets its
  // front (line 1's side, y = 0, left bare for x 0–10) and then, for x
  // 10–20, the wall's back (its line 3 side, y = 0, bare above z = 10):
  // two edges, 10 long each.
  const r = rebuildBooleans([block("feature-1", [0, 0, 20, 10], [0, 10]), block("feature-2", [10, -5, 20, 0], [0, 20], "join", ["body:feature-1"])]);
  const front = resolveEdge(r, "edge:face:feature-1/end+face:feature-1/side:line-1");
  const wall = resolveEdge(r, "edge:face:feature-1/end+face:feature-2/side:line-3");
  assert.ok("found" in front && front.found.length === 10);
  assert.ok("found" in wall && wall.found.length === 10);
});

test("a face's pieces of surface are listed in grid order: by z, then y, then x", () => {
  // A block x 0–20, y 0–20 whose top is cut into four by the lines x = 10
  // and y = 10 of another block far above. The top's rects, lowest corner
  // first by z, then y, then x: (0, 0), (10, 0), (0, 10), (10, 10), 10 × 10.
  const r = rebuildBooleans([block("feature-1", [0, 0, 20, 20], [0, 10]), block("feature-2", [10, 10, 30, 30], [50, 60])]);
  const sq = (x: number, y: number) => [[x, y, 10], [x + 10, y + 10, 10]];
  assert.deepEqual(faceOn(r, "body:feature-1", "+z", 10).rects, [sq(0, 0), sq(10, 0), sq(0, 10), sq(10, 10)]);
});

/** A rebuild of one body with the given faces and edges, for the reference rules alone. */
const made = (faces: Partial<DescribedFace>[], edges: { faces: [string, string]; ends: string[] }[] = []): BooleanRebuild => {
  const names = nameEdges(edges);
  const full = (f: Partial<DescribedFace>): DescribedFace => ({ names: [], facing: "+z", at: 0, area: 1, low: [0, 0, 0], full: f.names![0], tag: null, rects: [], ...f });
  return {
    bodies: [{ id: "body:b", volume: 1, low: [0, 0, 0], faces: faces.map(full), edges: edges.map((e, i) => ({ ...e, name: names[i], length: 1 })) }],
    tagFor: () => [],
    failed: new Map(),
  };
};

test("rule 3: two pieces exactly a billionth apart in area are tied: ambiguous", () => {
  // Areas 1e9 and 1e9 − 1 differ by 1, and a billionth of the larger is
  // 1e-9 × 1e9 = 1 (exact in doubles): a tie (≤), so neither is guessed. A
  // billionth of the smaller, 0.999999999, would not tie them.
  assert.equal(TIE * 1e9, 1);
  const r = made([
    { names: ["face:f/end"], area: 1e9 },
    { names: ["face:f/end"], area: 1e9 - 1 },
  ]);
  assert.deepEqual(resolveFace(r, { name: "face:f/end" }), { ambiguous: 2 });
});

test("references that find nothing say lost, and only lost", () => {
  const r = made([{ names: ["face:f/end"] }, { names: ["face:f/end"] }], [{ faces: ["a", "b"], ends: ["c"] }]);
  // No face carries the name.
  assert.deepEqual(resolveFace(r, { name: "face:g/end" }), { lost: true });
  // Two pieces, neither with the tag asked for (tagFor gives both []).
  assert.deepEqual(resolveFace(r, { name: "face:f/end", tag: ["face:x"] }), { lost: true });
  // No edge between a and d.
  assert.deepEqual(resolveEdge(r, "edge:a+d"), { lost: true });
});

test("rule 5: an edge name with ends fits every edge between its faces whose ends match it", () => {
  // Two edges between a and b with the same ends c, d are both shared
  // (null); a reference holding a + b with those ends fits both: ambiguous.
  const tied = made([], [
    { faces: ["a", "b"], ends: ["c", "d"] },
    { faces: ["a", "b"], ends: ["c", "d"] },
  ]);
  assert.deepEqual(resolveEdge(tied, "edge:a+b;ends:c,d"), { ambiguous: 2 });
  // Ben's call 2026-11-05 (35f1e2), the rule's gap filled: one edge left between a and b, named by its pair alone. A
  // reference with ends c, d (made while two edges lay between a and b) finds it when its ends are c, d (the same
  // edge, no warning); when its ends are now c, e, it is still the only edge between a and b, so it is found with the
  // warning "ends", never silently. Before, both were lost.
  const once = made([], [{ faces: ["a", "b"], ends: ["c", "d"] }]);
  assert.deepEqual(resolveEdge(once, "edge:a+b;ends:c,d"), { found: once.bodies[0].edges[0], body: once.bodies[0].id });
  const moved = made([], [{ faces: ["a", "b"], ends: ["c", "e"] }]);
  assert.deepEqual(resolveEdge(moved, "edge:a+b;ends:c,d"), { found: moved.bodies[0].edges[0], body: moved.bodies[0].id, warning: "ends" });
  // Two edges between a and b, neither with ends c, d: which one it meant can't be told, so lost (never guessed); one of
  // them with ends c, d is found, the other not looked at.
  const two = made([], [
    { faces: ["a", "b"], ends: ["c", "e"] },
    { faces: ["a", "b"], ends: ["c", "f"] },
  ]);
  assert.deepEqual(resolveEdge(two, "edge:a+b;ends:c,d"), { lost: true });
  const oneOfTwo = made([], [
    { faces: ["a", "b"], ends: ["c", "e"] },
    { faces: ["a", "b"], ends: ["c", "d"] },
  ]);
  assert.deepEqual(resolveEdge(oneOfTwo, "edge:a+b;ends:c,d"), { found: oneOfTwo.bodies[0].edges[1], body: oneOfTwo.bodies[0].id });
  // Another pair altogether is never found by its ends.
  assert.deepEqual(resolveEdge(once, "edge:a+x;ends:c,d"), { lost: true });
});

// Survivors 11-07 (issue #423): the faces given to a block by the timeline model (35f1d2), and the centroids and
// `between` the timeline model compares faces and edges by.

/** A block's six faces named `face:<p>/<facing>`, each made `made(facing)`. */
const given = (p: string, made: (d: Facing) => number[]) => Object.fromEntries(FACINGS.map((d) => [d, { name: `face:${p}/${d}`, made: made(d) }])) as NonNullable<BlockFeature["faces"]>;

test("a block given its faces names each role by the way it faces (FACE_OF_ROLE's entries)", () => {
  // Line 1 runs along y = y0, so its side faces −y; line 2 +x, line 3 +y, line 4 −x; the start cap −z, the end +z.
  const f: BlockFeature = { ...block("t", [0, 0, 10, 10], [0, 5]), faces: given("a", () => [0]) };
  assert.deepEqual(
    (["start", "end", 1, 2, 3, 4] as const).map((r) => blockFaceName(f, r)),
    ["face:a/-z", "face:a/+z", "face:a/-y", "face:a/+x", "face:a/+y", "face:a/-x"],
  );
});

test("a block's given faces are listed in their given made order, and two given the same name make it invalid", () => {
  // Given made orders +z 0, −z 1, +y 2, −y 3, +x 4, −x 5: the body lists its faces in that order (describe sorts by
  // made order first). Ignoring the given order, every name's made order would be unknown (Infinity) and the faces
  // would come by lowest corner instead.
  const order: Facing[] = ["+z", "-z", "+y", "-y", "+x", "-x"];
  const r = rebuildBooleans([{ ...block("t1", [0, 0, 10, 10], [0, 5]), faces: given("a", (d) => [order.indexOf(d)]) }]);
  assert.deepEqual([...r.failed], []);
  assert.deepEqual(r.bodies[0].faces.map((f) => f.facing), order);
  // The top given the bottom's name: six faces, five names, so the block is refused in words and builds nothing.
  const twice = rebuildBooleans([{ ...block("t1", [0, 0, 10, 10], [0, 5]), faces: { ...given("a", () => [0]), "+z": { name: "face:a/-z", made: [0] } } }]);
  assert.deepEqual(twice.bodies, []);
  assert.deepEqual([...twice.failed], [["t1", "the rectangle or the heights are not valid"]]);
});

test("an invalid block's given faces never set the made order of a valid block's faces of the same names", () => {
  // t1 is valid and lists its faces in its given order (as above). t2 has an empty rectangle (x 5 to 5), so it is
  // refused and builds nothing, but it gives the same six names in the reverse order. Only a valid block's given
  // faces count, so t1's faces still come in t1's order; taking t2's would list them reversed.
  const order: Facing[] = ["+z", "-z", "+y", "-y", "+x", "-x"];
  const r = rebuildBooleans([
    { ...block("t1", [0, 0, 10, 10], [0, 5]), faces: given("a", (d) => [order.indexOf(d)]) },
    { ...block("t2", [5, 0, 5, 10], [0, 5]), faces: given("a", (d) => [5 - order.indexOf(d)]) },
  ]);
  assert.deepEqual([...r.failed], [["t2", "the rectangle or the heights are not valid"]]);
  assert.deepEqual(r.bodies[0].faces.map((f) => f.facing), order);
});

test("a face's centroid weighs its pieces of surface by area, and an edge's is its middle", () => {
  // A block x 0–30, y 0–10, z 0–5, with a far block whose side at x = 10 splits the grid there. Its top (z = 5) is
  // two rects, x 0–10 (area 100, middle x 5) and x 10–30 (area 200, middle x 20): x = (100·5 + 200·20)/300 = 15,
  // y = 5. Its front (y = 0) likewise: x 15, z 2.5 (each rect's area there is its x length × its height 5; y, flat, is
  // counted as 1). The bottom front edge runs x 0–30 in two steps: its middle (15, 0, 0), length 30.
  const r = rebuildBooleans([block("feature-1", [0, 0, 30, 10], [0, 5]), block("feature-2", [10, 50, 40, 60], [50, 60])]);
  const top = faceOn(r, "body:feature-1", "+z", 5);
  assert.equal(top.rects.length, 2);
  assert.deepEqual(top.centroid, [15, 5, 5]);
  assert.deepEqual(faceOn(r, "body:feature-1", "-y", 0).centroid, [15, 0, 2.5]);
  const edge = r.bodies[0].edges.find((e) => e.faces.join("+") === "face:feature-1/side:line-1+face:feature-1/start")!;
  assert.deepEqual([edge.centroid, edge.length], [[15, 0, 0], 30]);
});

test("an edge's `between` names its two faces by their place in its own body's faces", () => {
  // Two separate bodies: the second's faces count from 0 again, so every edge's two places point at its own two faces.
  const r = rebuildBooleans([block("feature-1", [0, 0, 30, 10], [0, 5]), block("feature-2", [10, 50, 40, 60], [50, 60])]);
  assert.equal(r.bodies.length, 2);
  for (const b of r.bodies)
    for (const e of b.edges) assert.deepEqual(e.between.map((i) => b.faces[i]?.full).sort(), [...e.faces].sort(), `${b.id} ${e.faces.join("+")}`);
});

test("rule 5: a name without ends that two edges between its faces fit is ambiguous, one that a single edge fits but not by name is lost", () => {
  // Without `;ends:` a name never takes the ends rule's way: two edges between a and b → ambiguous 2 (taking it would
  // say lost); one edge between a and b named otherwise (made while another lay there) → lost, never found with a warning.
  const two = made([], [
    { faces: ["a", "b"], ends: ["c", "e"] },
    { faces: ["a", "b"], ends: ["c", "f"] },
  ]);
  assert.deepEqual(resolveEdge(two, "edge:a+b"), { ambiguous: 2 });
  const one = made([], [{ faces: ["a", "b"], ends: ["c", "e"] }]);
  one.bodies[0].edges[0] = { ...one.bodies[0].edges[0], name: "edge:a+b;ends:c,e" };
  assert.deepEqual(resolveEdge(one, "edge:a+b"), { lost: true });
});

// Survivors 11-08 (issue #423, seen again on 465fed8).

test("rule 3: a tagged reference whose piece is gone finds the one face left with its name, warned unless that face has its tag or holds its origin", () => {
  // A bar x 0–10, y 0–2, z 0–8, cut through by a slab z 2–4: the bottom piece (z 0–2, the bar's start cap wholly in
  // it) keeps body:feature-1, 10 × 2 × 2 = 40; the top (z 4–8, 80) is body:feature-2/piece:1. Each piece's x = 0 side
  // carries the bar's line 4; the top's is tagged with its neighbours the bottom's lacks: the bar's end cap (z = 8) and
  // the slab's end (its z = 4 wall).
  const cut = [block("feature-1", [0, 0, 10, 2], [0, 8]), block("feature-2", [-1, -1, 11, 3], [2, 4], "cut", ["body:feature-1"])];
  const before = rebuildBooleans(cut);
  assert.deepEqual(bodies(before), ["body:feature-1 40 0,0,0", "body:feature-2/piece:1 80 0,0,4"]);
  assert.equal(faceOn(before, "body:feature-2/piece:1", "-x", 0).full, "face:feature-1/side:line-4#face:feature-1/end,face:feature-2/end");
  // A block x 0–10, y 0–3, z 5–7 has the top piece cut from it (Combine, tool not kept): the top piece is gone, and
  // what is left of the block is y 2–3, 10 × 1 × 2 = 20, its x = 0 side its own (the tool's lay in the same plane).
  // Only the bottom piece's x = 0 side carries the bar's line 4 now: no other piece, so its tag is every neighbour,
  // sorted: the bar's line 1 and line 3 sides, its start cap and the slab's start (its z = 2 wall).
  const r = rebuildBooleans([...cut, block("feature-3", [0, 0, 10, 3], [5, 7]), combine("feature-4", "body:feature-3", ["body:feature-2/piece:1"], "cut")]);
  assert.deepEqual(bodies(r), ["body:feature-1 40 0,0,0", "body:feature-3 20 0,2,5"]);
  const name = "face:feature-1/side:line-4";
  const left = faceOn(r, "body:feature-1", "-x", 0);
  const said = (ref: Parameters<typeof resolveFace>[1]) => {
    const f = resolveFace(r, ref);
    return "found" in f ? `${f.body} ${f.found === left} ${f.warning}` : JSON.stringify(f);
  };
  // Drawn on the top piece (its tag), origin (0, 1, 6) on it: the bottom's side has neither, so it is found, warned.
  const topTag = ["face:feature-1/end", "face:feature-2/end"];
  assert.equal(said({ name, tag: topTag, origin: [0, 1, 6] }), "body:feature-1 true whole");
  // The same tag with its origin (0, 1, 1) on the bottom's side: it holds the origin, so no warning.
  assert.equal(said({ name, tag: topTag, origin: [0, 1, 1] }), "body:feature-1 true null");
  // The bottom's own tag (four names), origin off it: it has the tag, so no warning.
  const ownTag = ["face:feature-1/side:line-1", "face:feature-1/side:line-3", "face:feature-1/start", "face:feature-2/start"];
  assert.equal(said({ name, tag: ownTag, origin: [0, 1, 6] }), "body:feature-1 true null");
  // No origin (or no tag): nothing tells the face is not the reference's, so no warning.
  assert.equal(said({ name, tag: topTag }), "body:feature-1 true null");
  assert.equal(said({ name, origin: [0, 1, 6] }), "body:feature-1 true null");
});

test("rule 4: a cut's wall made of two tools' faces lists the tools' names in the order picked, not made", () => {
  // A bar x 0–30, y 0–10, z 0–10; tools A x 5–15 (made second) and B x 15–25 (made third), both y −1–5 through the
  // bar's height. Combine cuts the bar with B picked first, then A: one notch x 5–25, y 0–5, 30 × 10 × 10 − 20 × 5 ×
  // 10 = 2000 left. Its back wall at y = 5 faces −y and lies on both tools' line 3 sides (y = 5), turned: no input face
  // facing −y lies there, so each name ranks by the body holding it, in the order [bar, B, A]: B's, then A's, though
  // A's was made first.
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 30, 10], [0, 10]),
    block("feature-2", [5, -1, 15, 5], [-1, 11]),
    block("feature-3", [15, -1, 25, 5], [-1, 11]),
    combine("feature-4", "body:feature-1", ["body:feature-3", "body:feature-2"], "cut"),
  ]);
  assert.deepEqual(bodies(r), ["body:feature-1 2000 0,0,0"]);
  assert.deepEqual(faceOn(r, "body:feature-1", "-y", 5).names, ["face:feature-3/side:line-3", "face:feature-2/side:line-3"]);
});

test("rule 4: a name on two of the target's faces takes its smaller place, wherever the larger lies", () => {
  // A bar T x 0–30, y 0–10, z 0–10 with a slot cut from its top, x 10–20, z 5–10: two tops, each listing T's end cap
  // alone. A block X x 30–40 joins it by Combine, X kept: the far top (x 20–40) lists [T's, X's]. Then X joins T by
  // Combine (X the target, T used up): X's body holds the near top x 0–10 [T's] and the far top x 20–40 [X's, T's]
  // (the target's first). A block filling the slot joins X's body: one top x 0–40, 40 × 10 × 10 = 4000. T's end cap
  // lies on two of the target's faces, first in the near top's list (place 0) and second in the far one's (place 1):
  // it takes place 0, as X's does (first in the far top's): a tie, so made order, T's first; the filler's last.
  // (Taking the place from the face met last, the far top, would put X's first.)
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 30, 10], [0, 10]),
    block("feature-2", [10, -1, 20, 11], [5, 11], "cut", ["body:feature-1"]),
    block("feature-3", [30, 0, 40, 10], [0, 10]),
    combine("feature-4", "body:feature-1", ["body:feature-3"], "join", true),
    combine("feature-5", "body:feature-3", ["body:feature-1"], "join"),
    block("feature-6", [10, 0, 20, 10], [5, 10], "join", ["body:feature-3"]),
  ]);
  assert.deepEqual(bodies(r), ["body:feature-3 4000 0,0,0"]);
  assert.deepEqual(faceOn(r, "body:feature-3", "+z", 10).names, ["face:feature-1/end", "face:feature-3/end", "face:feature-6/end"]);
});

test("rule 4: a cut's wall name held by two tools ranks by the first of them in the order picked", () => {
  // A post A x 5–15, y −1–5, z −1–11 and a block B under it, x 5–15, y −1–5, z −20 to −1: Combine joins B with A, A
  // kept, so B's body (10 × 6 × 31 = 1860) holds A's names too, its y = 5 side listing [B's line 3, A's line 3]. A
  // second post C x 15–25 beside A. A bar x 0–30, y 0–10, z 0–10 is cut by Combine with tools A, C, then B: a notch
  // x 5–25, y 0–5 (30 × 10 × 10 − 20 × 5 × 10 = 2000 left). Its back wall (y = 5, facing −y) lies on A's and C's
  // line 3 sides turned (B's adds nothing: A took that part away first), with no input face facing −y there, so each
  // name ranks by the first body in [bar, A, C, B] holding it: A's line 3 by A (1), though B (3) holds it too; C's by
  // C (2). So [A's, C's]. (Ranking by the last body holding a name would put A's after C's.)
  const r = rebuildBooleans([
    block("feature-1", [5, -1, 15, 5], [-1, 11]),
    block("feature-2", [5, -1, 15, 5], [-20, -1]),
    combine("feature-3", "body:feature-2", ["body:feature-1"], "join", true),
    block("feature-4", [15, -1, 25, 5], [-1, 11]),
    block("feature-5", [0, 0, 30, 10], [0, 10]),
    combine("feature-6", "body:feature-5", ["body:feature-1", "body:feature-4", "body:feature-2"], "cut"),
  ]);
  assert.deepEqual(bodies(r), ["body:feature-5 2000 0,0,0"]);
  assert.deepEqual(faceOn(r, "body:feature-5", "-y", 5).names, ["face:feature-1/side:line-3", "face:feature-4/side:line-3"]);
});

// bug-reports#18 (2026-12-15 nightly): two names from one input tying on body and place are put in made order, and a
// name no input face carries (only the planted wall-target-name fault writes one) goes after those that one does.
test("one wall lying across two tools' faces carries both tools' names, in the tools' order", () => {
  // A plate 30 × 30 × 10 (feature-1) cut by two tools, each 10 × 10 × 10: the first (feature-2) at x 0..10, y 0..10,
  // the second (feature-3) at x 0..10, y 10..20. The plate keeps x 10..30 and y 20..30: one wall facing -x at x 10
  // for y 0..20 (area 20 × 10 = 200), lying across both tools' +x faces (line 2). Input 1's name first, then input 2's.
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 30, 30], [0, 10]),
    block("feature-2", [0, 0, 10, 10], [0, 10]),
    block("feature-3", [0, 10, 10, 20], [0, 10]),
    combine("feature-4", "body:feature-1", ["body:feature-2", "body:feature-3"], "cut"),
  ]);
  assert.deepEqual(r.failed, new Map());
  const plate = r.bodies.find((b) => b.id === "body:feature-1")!;
  // 900 − 2 × 100 = 700 cm² of plan, 10 tall.
  assert.equal(plate.volume, 7000);
  const wall = plate.faces.filter((f) => f.facing === "-x" && f.at === 10);
  assert.equal(wall.length, 1);
  assert.equal(wall[0].area, 200);
  assert.deepEqual(wall[0].names, ["face:feature-2/side:line-2", "face:feature-3/side:line-2"]);
});

test("a bridge joined between two posts of one body: the posts' tops tie, and the earlier-made post's name comes first", () => {
  // A base 30 × 10 × 5 (feature-1). The right post (x 20..30, z 5..10) is made BEFORE the left one (x 0..10), so the
  // body's two tops at z 10 are feature-2/end on the right and feature-3/end on the left, each the only name of its
  // face. The bridge (x 10..20, z 5..10) fills the gap: one top face at z 10, x 0..30, carrying all three names.
  // Feature-2's and feature-3's both come from the body (input 0), each first in its face's list: [0, 0] both.
  // Made order breaks the tie: feature-2 before feature-3. The bridge's own name comes from input 1, so last.
  // The walk meets the left patch (x 0..10) first, so a tie left to it would put feature-3 first.
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 30, 10], [0, 5]),
    block("feature-2", [20, 0, 30, 10], [5, 10], "join", ["body:feature-1"]),
    block("feature-3", [0, 0, 10, 10], [5, 10], "join", ["body:feature-1"]),
    block("feature-4", [10, 0, 20, 10], [5, 10], "join", ["body:feature-1"]),
  ]);
  assert.deepEqual(r.failed, new Map());
  const body = r.bodies.find((b) => b.id === "body:feature-1")!;
  // 30 × 10 × 5 base and 30 × 10 × 5 of posts and bridge: 3000.
  assert.equal(body.volume, 3000);
  const tops = body.faces.filter((f) => f.facing === "+z" && f.at === 10);
  assert.equal(tops.length, 1);
  assert.equal(tops[0].area, 300);
  assert.deepEqual(tops[0].names, ["face:feature-2/end", "face:feature-3/end", "face:feature-4/end"]);
});

test("the same posts made the other way round: the left post is made first, so its name leads", () => {
  // Mirror check of the case above: with feature-2 the left post the tie and the walk agree, and the answer flips.
  const r = rebuildBooleans([
    block("feature-1", [0, 0, 30, 10], [0, 5]),
    block("feature-2", [0, 0, 10, 10], [5, 10], "join", ["body:feature-1"]),
    block("feature-3", [20, 0, 30, 10], [5, 10], "join", ["body:feature-1"]),
    block("feature-4", [10, 0, 20, 10], [5, 10], "join", ["body:feature-1"]),
  ]);
  const top = r.bodies[0].faces.find((f) => f.facing === "+z" && f.at === 10)!;
  assert.deepEqual(top.names, ["face:feature-2/end", "face:feature-3/end", "face:feature-4/end"]);
});

test("the planted wall-target-name fault: a wall's foreign name ranks after the name the face really carries", () => {
  // A bar 30 × 10 (y 0..10, feature-1) joined with a block x 10..30, y 10..30 (feature-2): the body has a face facing
  // -x at x 10 for y 10..30, named feature-2/side:line-4. Cutting the bar's corner x 0..10, y 0..10 (feature-3) makes a
  // wall facing -x at x 10 for y 0..10, which merges with it into one face, y 0..30 (area 30 × 10 = 300).
  // Right: the wall is named from the tool's +x face (line 2), lying across it: [feature-2 at 0 in input 0, feature-3
  // at 0 in input 1]. With the fault the wall takes the target's first name instead (its lowest cell's -x face,
  // feature-1/side:line-4), which no input face here or across carries: it ranks after feature-2's.
  const features = [
    block("feature-1", [0, 0, 30, 10], [0, 10]),
    block("feature-2", [10, 10, 30, 30], [0, 10], "join", ["body:feature-1"]),
    block("feature-3", [0, 0, 10, 10], [0, 10], "cut", ["body:feature-1"]),
  ];
  const wall = (r: ReturnType<typeof rebuildBooleans>) => {
    const found = r.bodies[0].faces.filter((f) => f.facing === "-x" && f.at === 10);
    assert.equal(found.length, 1);
    assert.equal(found[0].area, 300);
    return found[0].names;
  };
  assert.deepEqual(wall(rebuildBooleans(features)), ["face:feature-2/side:line-4", "face:feature-3/side:line-2"]);
  assert.deepEqual(wall(rebuildBooleans(features, ["wall-target-name"])), ["face:feature-2/side:line-4", "face:feature-1/side:line-4"]);
});

test("a Join that keeps its tools still takes in the parts that came off its target; an Intersect told where to go leaves its target as it is", () => {
  // Three 10 mm cubes in a row along x, joined with the tools kept, the second listed as a part come off the target: the
  // result is 30 × 10 × 10 = 3000 mm³ as the target, the part is used up, the third stays beside it.
  const cube = (id: string, x: number) => block(id, [x, 0, x + 10, 10], [0, 10]);
  const cubes = [cube("feature-1", 0), cube("feature-2", 10), cube("feature-3", 20)];
  const joined = rebuildBooleans([...cubes, { ...combine("feature-4", "body:feature-1", ["body:feature-2", "body:feature-3"], "join", true), parts: ["body:feature-2"] }]);
  assert.deepEqual(joined.bodies.map((b) => [b.id, b.volume]), [["body:feature-1", 3000], ["body:feature-3", 1000]]);
  // Two cubes 10 mm on a side sharing 5 × 10 × 10 = 500 mm³, intersected as a body of its own: the target stays whole.
  const shared = rebuildBooleans([cube("feature-1", 0), cube("feature-2", 5), { ...combine("feature-3", "body:feature-1", ["body:feature-2"], "intersect"), as: "body:feature-3" }]);
  assert.deepEqual(shared.bodies.map((b) => [b.id, b.volume]), [["body:feature-1", 1000], ["body:feature-3", 500]]);
});
