// TestLab H4o: a run the solver can't take, in TestLab's own words (too-big.ts kernelRefusalWords). The kernel refuses
// a mesh with too many points in words that tell the person to make a wall thicker (a change of shape, against Ben's
// patent rule for TestLab) or to type a mesh size (TestLab has only Coarse, Normal and Fine), and on a plain
// 100 × 60 × 4 mm plate at Fine it blamed a wall "much thinner than the mesh size" when Fine's points, 1.33 mm apart,
// were a third of the 4 mm. Each of the kernel's four too-many-points refusals (as the app receives them) is worked
// here by hand; any other refusal is passed on as before. 500 seeded refusals against a simple model of the rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { UNKNOWN_BODY_WORDS } from "@fission/core";
import { FINE_REFUSED } from "../src/heat-mesh.ts";
import { kernelRefusalWords } from "../src/too-big.ts";
import type { HeatMesh } from "../src/heat-study.ts";
import { SUGGESTS } from "./shape-words.ts";

// The kernel's own words, word for word as a refusal reaches the app (the numbers are the 100 × 60 × 1 plate's).
const REFINING = (n: number, cap: number) =>
  `The mesh had already reached ${n} nodes and was still being refined; the solver takes at most ${cap}. Part of the body is much thinner than the mesh size, and well-shaped elements there must be about as small as it is thick. Try a mesh size close to the thin wall's thickness (a larger one does not help here), make the thin wall thicker, or test a smaller part.`;
const WOULD_HAVE = (n: number, cap: number) =>
  `The mesh would have ${n} nodes; the solver takes at most ${cap}. Try a larger mesh size; if the part has a wall much thinner than the size (which needs small elements there), make the wall thicker or test a smaller part.`;
const HAS = (n: number, cap: number) => `The mesh has ${n} nodes; the solver takes at most ${cap} (a coarser mesh is needed).`;
const VOLUME = (cap: number) =>
  `The volume mesh would need more than ${cap} points: part of the body is much thinner than the mesh size, and well-shaped elements there must be about as small as it is thick. Try a mesh size close to the thinnest wall on a smaller part, or make the thin wall thicker.`;

// H4q: the kernel's other mesh refusals that ask for a mesh size, word for word (kernel 0.33.102).
const SURFACE = (cap: number) => `The surface mesh would need more than ${cap} points; choose a larger mesh size.`;
const SURFACE_UNSETTLED = "The surface mesh kept changing after 40 rounds; try another mesh size.";
const VOLUME_UNSETTLED = "The volume mesh could not be finished (a point could not be placed); try another mesh size.";
const FLOOR = "The mesh size must be a number of at least 0.001 mm.";

const THIN = " A mesh's points must be about as close together as the part's thinnest walls and smallest details are small, so a part that is large for how thin it is needs a great many.";

test("the four too-many-points refusals, worked by hand on each mesh", () => {
  // 150000 is the solver's cap as the kernel writes it; said with a thousands comma. Fine's refusal adds that Normal
  // asks for about an eighth of the points (half the spacing in each of three directions: 2³ = 8 times the points);
  // Normal's and Coarse's say why a part needs that many instead (they're already the kernel's own size or coarser).
  assert.equal(kernelRefusalWords(REFINING(306731, 150000), "normal"), `This part's Normal mesh needs more points than TestLab can solve (at most 150,000).${THIN}`);
  assert.equal(kernelRefusalWords(REFINING(150788, 150000), "fine"), "This part's Fine mesh needs more points than TestLab can solve (at most 150,000). Normal asks for about an eighth of the points.");
  assert.equal(kernelRefusalWords(WOULD_HAVE(200001, 150000), "coarse"), `This part's Coarse mesh needs more points than TestLab can solve (at most 150,000).${THIN}`);
  assert.equal(kernelRefusalWords(HAS(150001, 150000), "fine"), "This part's Fine mesh needs more points than TestLab can solve (at most 150,000). Normal asks for about an eighth of the points.");
  // The volume mesh's cap counts its corner points, not the solver's: said as a cap of the mesh, not of the solver.
  assert.equal(kernelRefusalWords(VOLUME(12000), "normal"), `This part's Normal mesh needs more than 12,000 corner points, more than TestLab can mesh.${THIN}`);
  assert.equal(kernelRefusalWords(VOLUME(12000), "fine"), "This part's Fine mesh needs more than 12,000 corner points, more than TestLab can mesh. Normal asks for about an eighth of the points.");
});

test("H4q: the surface mesh's cap, worked by hand: no mesh size to choose, Fine a quarter on the surface", () => {
  // 40 × 30 × 0.2 mm on Normal (the browser check): the kernel's own size is 0.2 / 1.5 = 0.133 mm, so the two big faces
  // alone hold about 2 · 1,200 / 0.133² = 135,000 squares' worth of points, past 150,000 once the sides and edges are
  // counted. Normal sends no size, so "choose a larger mesh size" can't be done: said as what happened and why.
  assert.equal(kernelRefusalWords(SURFACE(150000), "normal"), `This part's Normal mesh needs more than 150,000 points over its faces, more than TestLab can mesh.${THIN}`);
  assert.equal(kernelRefusalWords(SURFACE(150000), "coarse"), `This part's Coarse mesh needs more than 150,000 points over its faces, more than TestLab can mesh.${THIN}`);
  // Fine halves the spacing over each face: 2² = 4 times the surface's points, so Normal asks for about a quarter.
  assert.equal(kernelRefusalWords(SURFACE(150000), "fine"), "This part's Fine mesh needs more than 150,000 points over its faces, more than TestLab can mesh. Normal asks for about a quarter of the points on the surface.");
});

test("H4q: a mesh that never settles and a size under the floor, in TestLab's words", () => {
  assert.equal(kernelRefusalWords(SURFACE_UNSETTLED, "normal"), "TestLab couldn't finish this part's Normal mesh: its points kept moving and never settled. Coarse and Fine space the points differently and may settle.");
  assert.equal(kernelRefusalWords(VOLUME_UNSETTLED, "fine"), "TestLab couldn't finish this part's Fine mesh: its points kept moving and never settled. Coarse and Normal space the points differently and may settle.");
  assert.equal(kernelRefusalWords(VOLUME_UNSETTLED, "coarse"), "TestLab couldn't finish this part's Coarse mesh: its points kept moving and never settled. Normal and Fine space the points differently and may settle.");
  // Fine's half size on a part a couple of micrometres thin falls under the kernel's 0.001 mm floor.
  assert.equal(kernelRefusalWords(FLOOR, "fine"), "This part's Fine mesh would put its points closer together than TestLab can mesh (at least 0.001 mm apart), as the part is so small.");
  // Near misses stay the kernel's words: no number, another ending, a floor that isn't a number.
  assert.equal(kernelRefusalWords("The surface mesh would need more than many points; choose a larger mesh size.", "normal"), "The surface mesh would need more than many points; choose a larger mesh size.");
  assert.equal(kernelRefusalWords("The surface mesh kept changing after 40 rounds.", "normal"), "The surface mesh kept changing after 40 rounds.");
  assert.equal(kernelRefusalWords("The mesh size must be a number of at least e mm.", "normal"), "The mesh size must be a number of at least e mm.");
});

test("a body lost to a kernel started again: run it again, nothing to reload (private bug-reports #73)", () => {
  for (const mesh of ["coarse", "normal", "fine"] as HeatMesh[]) assert.equal(kernelRefusalWords(UNKNOWN_BODY_WORDS, mesh), "The design was built again while this ran. Run it again.");
});

test("every other refusal is passed on as before: the kernel's words, Fine's line after them", () => {
  assert.equal(kernelRefusalWords("The mesh is too big.", "fine"), `The mesh is too big.${FINE_REFUSED}`);
  assert.equal(kernelRefusalWords("The mesh is too big.", "normal"), "The mesh is too big.");
  assert.equal(kernelRefusalWords("The part is too thin to mesh.", "coarse"), "The part is too thin to mesh.");
  // Near misses: the cap's words without a number, a number that isn't whole, the volume words without one.
  assert.equal(kernelRefusalWords("the solver takes at most a few.", "normal"), "the solver takes at most a few.");
  assert.equal(kernelRefusalWords("The mesh has 9 nodes; the solver takes at most 1.5e5.", "normal"), "The mesh has 9 nodes; the solver takes at most 1.5e5.");
  assert.equal(kernelRefusalWords("The volume mesh would need more than many points.", "normal"), "The volume mesh would need more than many points.");
});

test("no word of a too-many-points refusal suggests a change of shape or a mesh size TestLab can't take", () => {
  // Planted check: the kernel's own words do (so the rule below can fail).
  for (const k of [REFINING(1, 2), WOULD_HAVE(1, 2), VOLUME(2), SURFACE_UNSETTLED, VOLUME_UNSETTLED]) assert.match(k, SUGGESTS);
  for (const k of [SURFACE(2), FLOOR]) assert.match(k, /mesh size/i);
  for (const k of [REFINING(1, 2), WOULD_HAVE(1, 2), HAS(1, 2), VOLUME(2), SURFACE(2), SURFACE_UNSETTLED, VOLUME_UNSETTLED, FLOOR])
    for (const m of ["coarse", "normal", "fine"] as const) {
      const w = kernelRefusalWords(k, m);
      assert.doesNotMatch(w, SUGGESTS, w);
      assert.doesNotMatch(w, /mesh size|smaller part/i, w);
    }
});

/** mulberry32: a small seeded generator, the same numbers for the same seed everywhere. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("500 seeded refusals: the words match a simple model of the rule", () => {
  const meshes: HeatMesh[] = ["coarse", "normal", "fine"];
  const name = { coarse: "Coarse", normal: "Normal", fine: "Fine" };
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed);
    const cap = 1 + Math.floor(r() * 10 ** (1 + Math.floor(r() * 7)));
    const n = cap + 1 + Math.floor(r() * cap);
    const kind = Math.floor(r() * 6);
    const m = meshes[Math.floor(r() * 3)];
    const message = [REFINING(n, cap), WOULD_HAVE(n, cap), HAS(n, cap), VOLUME(cap), `Something else at ${n}.`, SURFACE(cap)][kind];
    const w = kernelRefusalWords(message, m);
    // The model: the cap said with thousands commas; the volume's as corner points; Fine's eighth or the thin reason.
    const said = cap.toLocaleString("en");
    const tail = m === "fine" ? " Normal asks for about an eighth of the points." : THIN;
    const want =
      kind === 5
        ? `This part's ${name[m]} mesh needs more than ${said} points over its faces, more than TestLab can mesh.${m === "fine" ? " Normal asks for about a quarter of the points on the surface." : THIN}`
        : kind === 4
        ? message + (m === "fine" ? FINE_REFUSED : "")
        : kind === 3
          ? `This part's ${name[m]} mesh needs more than ${said} corner points, more than TestLab can mesh.${tail}`
          : `This part's ${name[m]} mesh needs more points than TestLab can solve (at most ${said}).${tail}`;
    assert.equal(w, want, `seed ${seed}`);
    assert.doesNotMatch(w, SUGGESTS, `seed ${seed}`);
  }
});
