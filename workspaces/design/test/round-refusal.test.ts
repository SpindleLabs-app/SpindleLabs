// SL #677 item 1 (final Combine hunt, 2026-11-12), brought up to curved Combine (kernel 0.33.88, 37df): Cut, Join
// and Intersect now take cylinders (a round hole is the first thing a beginner tries), so the app no longer refuses
// a round body itself. What the kernel still refuses with a round body is said in the app's own words, chosen from
// the bodies' own face types and the faces the refusal names (never from the kernel's sentence, which reads "face 1
// of the tool is curved (part of a sphere) ..."): a sphere on either side, a round face touching a flat one side on,
// two round faces meeting. A refusal between flat-sided bodies keeps its own words. On the real kernel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelError } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertCombine } from "../src/combine.ts";
import { insertPreset, partDocument, type CombineOperation, type DesignDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { BodyCache, rebuildTimeline, refusedRound, roundWords } from "../src/rebuild.ts";
import { addSketch, drawCircle } from "../src/sketch.ts";

const kernel = nodeKernel();

/** Item `id`'s message ("" when built) and the volume of every body the design holds after it, by body id. */
async function outcome(doc: DesignDocument, id: string): Promise<{ said: string; volumes: Record<string, number> }> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    const r = build.results[id];
    const volumes: Record<string, number> = {};
    for (const [body, b] of Object.entries(build.bodies)) volumes[body] = (await cache.view(b.handle)).volume;
    return { said: r.status === "failed" ? r.message : r.status === "built" ? "" : `(${r.status})`, volumes };
  } finally {
    await cache.close();
  }
}
/** How the kernel ends a refusal of parts that only touch. */
const NOT_SOLID = "so the result would not be a solid; overlap the parts or move them apart by at least 0.001 mm";
/** Equal to a part in a billion: the kernel's volumes of planes and cylinders are exact up to rounding. */
function near(actual: number | undefined, expected: number, what: string): void {
  assert.ok(actual !== undefined && Math.abs(actual - expected) <= 1e-9 * expected, `${what}: ${actual} is not ${expected}`);
}
/** Box 1 40 × 30 × 20 from the origin and a ready-made cylinder of diameter 10 and height 30 moved to stand through it. */
function boxAndCylinder(): { doc: DesignDocument; box: string; cylinder: string } {
  const one = partDocument("box", 40, 30, 20);
  const made = insertPreset(one, "cylinder", 10, 10, 30);
  return { doc: insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, x: 20, y: 15, z: -5 }).doc, box: `body:${one.timeline.features[0].id}`, cylinder: `body:${made.id}` };
}
/** Box 1 40 × 30 × 20 and a ready-made sphere of diameter 10 (built standing on z = 0) moved to rest on the middle of the box's top, its centre (20, 15, 25), then `sink` mm further up (below 0: down into the box). */
function boxAndSphere(sink: number): { doc: DesignDocument; box: string; sphere: string } {
  const one = partDocument("box", 40, 30, 20);
  const made = insertPreset(one, "sphere", 10, 10, 10);
  return { doc: insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, x: 20, y: 15, z: 20 + sink }).doc, box: `body:${one.timeline.features[0].id}`, sphere: `body:${made.id}` };
}

test("the words: what is refused, why, and what to do about it; nothing said to be coming that is here", () => {
  const why = "in a way that can't be made, most often because they are almost, but not exactly, lined up or touching. Line them up exactly, or move or resize one by at least 0.001 mm so they clearly cross or stay apart";
  assert.equal(roundWords("tool"), `a tool body has a ball-shaped face that meets the other body ${why}.`);
  assert.equal(roundWords("target"), `the body it changes has a ball-shaped face that meets the other body ${why}.`);
  assert.equal(roundWords("flat-side-on"), "a round face only just cuts into a flat one, side on. Move or resize one by at least 0.001 mm, so it cuts deeper or stays clear.");
  assert.equal(roundWords("round-pair"), `two round faces meet ${why}.`);
  assert.equal(roundWords("round-meets"), `a round face meets another face ${why}; Combine one tool at a time to see which.`);
  // With the bodies named, it no longer asks for one tool at a time.
  assert.equal(roundWords("round-meets", true), `a round face meets another face ${why}.`);
  for (const who of ["tool", "target", "flat-side-on", "round-pair", "round-meets"] as const) assert.doesNotMatch(roundWords(who), /coming|for now|yet/);
});

test("which words: from the inputs' face types and the faces named, never anything else", () => {
  const box = ["plane", "plane", "plane", "plane", "plane", "plane"];
  const rod = ["plane", "plane", "cylinder"];
  const ball = ["sphere", "sphere"];
  // A ball face the refusal names: on the target, else on a tool.
  assert.equal(refusedRound([ball, box], [{ body: 0, face: 0 }]), "target");
  assert.equal(refusedRound([ball, ball], [{ body: 0, face: 1 }, { body: 1, face: 0 }]), "target");
  assert.equal(refusedRound([box, ball], [{ body: 0, face: 4 }, { body: 1, face: 0 }]), "tool");
  // A ball face it does not name decides nothing: a box with a dimple (its 7th face) and a rod side on to its 1st.
  assert.equal(refusedRound([[...box, "sphere"], rod], [{ body: 0, face: 0 }, { body: 1, face: 2 }]), "flat-side-on");
  assert.equal(refusedRound([box, ball, rod], [{ body: 0, face: 0 }, { body: 2, face: 2 }]), "flat-side-on");
  // No face named (two bodies with nothing in common, say): the kernel's own words, ball or not.
  assert.equal(refusedRound([ball, box], []), null);
  // The kernel's words about its own plans are never shown for round bodies; flat ones' stay as they are.
  assert.equal(refusedRound([box, rod], [{ body: 0, face: 0 }], "edge 3 of the tool touches face 1 of the target side on: not supported yet (step 41d)"), "round-meets");
  assert.equal(refusedRound([box, box], [], "not supported yet"), null);
  // One tool: the two named faces' own types (face 5 of the box is a plane, face 3 of the rod its round wall).
  assert.equal(refusedRound([box, rod], [{ body: 0, face: 4 }, { body: 1, face: 2 }]), "flat-side-on");
  assert.equal(refusedRound([rod, box], [{ body: 0, face: 2 }, { body: 1, face: 0 }]), "flat-side-on");
  assert.equal(refusedRound([rod, rod], [{ body: 0, face: 2 }, { body: 1, face: 2 }]), "round-pair");
  // Two flat faces named, though a rod is there: not a round refusal, the kernel's words stay.
  assert.equal(refusedRound([box, rod], [{ body: 0, face: 0 }, { body: 1, face: 0 }]), null);
  // A face index past the body's faces (none such) is no round face either.
  assert.equal(refusedRound([box, rod], [{ body: 0, face: 0 }, { body: 1, face: 9 }]), null);
  // More than one tool: the kernel names each face by its body's place in the call (0 the target, k tool k) through
  // every tool), so the named faces' own types tell them apart as with one tool.
  assert.equal(refusedRound([box, rod, rod], [{ body: 0, face: 4 }, { body: 1, face: 2 }]), "flat-side-on");
  assert.equal(refusedRound([box, rod, rod], [{ body: 1, face: 2 }, { body: 2, face: 2 }]), "round-pair");
  assert.equal(refusedRound([box, box, rod], [{ body: 1, face: 0 }, { body: 0, face: 3 }]), null);
  // No round input, one face named, or none: the kernel's own words.
  assert.equal(refusedRound([box, box], [{ body: 0, face: 4 }, { body: 1, face: 2 }]), null);
  assert.equal(refusedRound([box, rod], [{ body: 1, face: 2 }]), null);
  assert.equal(refusedRound([box, rod], []), null);
  assert.equal(refusedRound([], [{ body: 0, face: 0 }, { body: 1, face: 0 }]), null);
});

test("hand-worked: a Combine with a cylinder as its tool builds for each operation, with the volume worked by hand", async () => {
  // The rod r 5 stands through the box from z = -5 to 25, wholly inside it in x and y (15..25, 10..20 within 40 × 30).
  // Cut: 40·30·20 − π·5²·20 = 24,000 − 500π. Join: the box plus the rod's 5 mm sticking out below and above,
  // 24,000 + π·25·10 = 24,000 + 250π. Intersect: the rod's part inside the box, π·25·20 = 500π.
  const { doc, box, cylinder } = boxAndCylinder();
  const want: Record<CombineOperation, number> = { cut: 24000 - 500 * Math.PI, join: 24000 + 250 * Math.PI, intersect: 500 * Math.PI };
  for (const operation of ["cut", "join", "intersect"] as CombineOperation[]) {
    const c = insertCombine(doc, box, [cylinder], operation);
    const { said, volumes } = await outcome(c.doc, c.id);
    assert.equal(said, "", operation);
    assert.deepEqual(Object.keys(volumes), [box], `${operation}: the tool is used up`);
    near(volumes[box], want[operation], operation);
  }
});

test("hand-worked: a box cut from a cylinder leaves its ends; two rods 5 mm apart join, two side by side only touch along a line, said with both named", async () => {
  // The rod is 30 high from z = -5 and the box takes z = 0..20 of it: the two ends left are π·25·5 each, 250π.
  const { doc, box, cylinder } = boxAndCylinder();
  const c = insertCombine(doc, cylinder, [box], "cut");
  const cut = await outcome(c.doc, c.id);
  assert.equal(cut.said, "");
  near(Object.values(cut.volumes).reduce((a, b) => a + b, 0), 250 * Math.PI, "both ends of the rod");
  assert.equal(Object.keys(cut.volumes).length, 2, "two pieces");
  // A second rod alongside, its axis 5 mm along x: the round walls cross, which the kernel takes since 0.33.93.
  // Two discs r = 5 with centres d = 5 apart overlap in a lens of 2r²·acos(d/2r) − (d/2)·√(4r² − d²)
  // = 50·π/3 − 2.5·√75 = 50π/3 − 12.5√3; the joined rod's cross-section is 2·25π minus it, 30 mm high:
  // 30 · (50π − 50π/3 + 12.5√3) = 1000π + 375√3 = 3791.1117... mm³. Box 1 is left as it was.
  const rod = async (x: number) => {
    const more = insertPreset(doc, "cylinder", 10, 10, 30);
    const moved = insertMove(more.doc, [`body:${more.id}`], { ...NO_MOVE, x, y: 15, z: -5 });
    const both = insertCombine(moved.doc, cylinder, [`body:${more.id}`], "join");
    return outcome(both.doc, both.id);
  };
  const crossing = await rod(25);
  assert.equal(crossing.said, "");
  near(crossing.volumes[cylinder], 1000 * Math.PI + 375 * Math.sqrt(3), "the two rods joined");
  near(crossing.volumes[box], 24000, "Box 1");
  assert.equal(Object.keys(crossing.volumes).length, 2, "the tool rod used up");
  // Its axis 10 mm along x: the rods r 5 touch along the line halfway between their axes, x = 25, their whole height
  // z -5..25, which is no solid. Both rods named, by item and by the number the browser shows (robot arm join, 2026-12-11).
  assert.equal((await rod(30)).said, `Combine 1 can't be made: where Cylinder 1 (Body 2) and Cylinder 2 (Body 3) meet, the parts only touch along a line, from [25, 15, -5] to [25, 15, 25], ${NOT_SOLID}`);
  // Half a micrometre nearer they cut into each other less than the kernel's smallest size (0.001 mm): refused in the app's words.
  assert.equal((await rod(30 - 0.0005)).said, `Combine 1 can't be made: where Cylinder 1 (Body 2) and Cylinder 2 (Body 3) meet, ${roundWords("round-pair")}`);
});

test("a Combine with a ball crossing the box's top builds every way round (kernel 0.33.102), worked by hand", async () => {
  // The ball Ø10 sunk 2 mm into the box's top (its centre at z = 23, the top z = 20): the cap inside the box is h = 2
  // high, π·h²·(3r − h)/3 = π·4·13/3 = 52π/3; the ball is 4/3·π·5³ = 500π/3, so 448π/3 of it is outside.
  const { doc, box, sphere } = boxAndSphere(-2);
  const cap = (52 * Math.PI) / 3;
  const ball = (500 * Math.PI) / 3;
  const cases: [string, string, CombineOperation, number][] = [
    [box, sphere, "cut", 24000 - cap],
    [box, sphere, "join", 24000 + ball - cap],
    [box, sphere, "intersect", cap],
    [sphere, box, "cut", ball - cap],
    [sphere, box, "join", 24000 + ball - cap],
    [sphere, box, "intersect", cap],
  ];
  for (const [target, tool, operation, want] of cases) {
    const c = insertCombine(doc, target, [tool], operation);
    const { said, volumes } = await outcome(c.doc, c.id);
    assert.equal(said, "", `${target} ${operation}`);
    near(volumes[target], want, `${target} ${operation}`);
    assert.deepEqual(Object.keys(volumes), [target], `${target} ${operation}: the tool used up`);
  }
});

test("a Combine with a ball resting on the box's top: a Join and an Intersect each refused for what it is, the bodies as they were", async () => {
  // Resting on it (centre z = 25): they touch at the one point (20, 15, 20). A Join is refused in the kernel's words
  // naming that point; an Intersect because they share nothing (it said the ball was the trouble, "the other cases are coming").
  const { doc, box, sphere } = boxAndSphere(0);
  const join = insertCombine(doc, box, [sphere], "join");
  assert.match((await outcome(join.doc, join.id)).said, /^Combine 1 can't be made: where Box 1 \(Body 1\) and Sphere 1 \(Body 2\) meet, the parts only touch at a point, at \[20, 15, 20\]/);
  for (const [target, tool] of [[box, sphere], [sphere, box]]) {
    const c = insertCombine(doc, target, [tool], "intersect");
    const { said, volumes } = await outcome(c.doc, c.id);
    assert.equal(said, "Combine 1 can't be made: the bodies don't overlap, so they have nothing in common");
    near(volumes[box], 24000, `${target}: the box as it was`);
    // A ball of diameter 10: 4/3·π·5³ = 500π/3.
    near(volumes[sphere], (500 * Math.PI) / 3, `${target}: the ball as it was`);
  }
});

test("a Combine with a ball half a micrometre into the box's top: less than the kernel's smallest cut, said in the app's words with both bodies named", async () => {
  const { doc, box, sphere } = boxAndSphere(-0.0005);
  for (const [target, tool, who, a, b] of [[box, sphere, "tool", "Box 1 (Body 1)", "Sphere 1 (Body 2)"], [sphere, box, "target", "Sphere 1 (Body 2)", "Box 1 (Body 1)"]] as const) {
    const c = insertCombine(doc, target, [tool], "cut");
    assert.equal((await outcome(c.doc, c.id)).said, `Combine 1 can't be made: where ${a} and ${b} meet, ${roundWords(who)}`);
  }
});

test("a ball that has nothing to do with it is never blamed: a box with a dimple in one corner, and a rod just cutting its far side", async () => {
  // Box 40 × 30 × 20; the ball Ø10 cuts its corner (0, 0, 20); the rod Ø10 stands with its axis 5 − 0.0005 mm outside the face x = 40.
  const box = partDocument("box", 40, 30, 20);
  const b = `body:${box.timeline.features[0].id}`;
  const ball = insertPreset(box, "sphere", 10, 10, 10);
  const placed = insertMove(ball.doc, [`body:${ball.id}`], { ...NO_MOVE, z: 15 });
  const dimple = insertCombine(placed.doc, b, [`body:${ball.id}`], "cut");
  const rod = insertPreset(dimple.doc, "cylinder", 10, 10, 30);
  const beside = insertMove(rod.doc, [`body:${rod.id}`], { ...NO_MOVE, x: 45 - 0.0005, y: 15, z: -5 });
  const join = insertCombine(beside.doc, b, [`body:${rod.id}`], "join");
  assert.equal((await outcome(join.doc, join.id)).said, `Combine 2 can't be made: where Box 1 (Body 1) and Cylinder 1 (Body 3) meet, ${roundWords("flat-side-on")}`);
});

test("hand-worked: a circle on the ground extruded as a Cut into the box builds a blind hole", async () => {
  // A circle r 5 at (20, 15) cut 10 mm up from the ground: 24,000 − π·25·10 = 24,000 − 250π.
  const box = partDocument("box", 40, 30, 20);
  const s = addSketch(box);
  const e = extrudeSketch(drawCircle(s.doc, s.id, [20, 15], 5).doc, s.id, 10, false, undefined, { operation: "cut", bodies: [`body:${box.timeline.features[0].id}`] });
  const { said, volumes } = await outcome(e.doc, e.id);
  assert.equal(said, "");
  near(volumes[`body:${box.timeline.features[0].id}`], 24000 - 250 * Math.PI, "the box with its hole");
});

test("a hole touching the box's side wall side on: said as parts touching along a line, or a round face too close to a flat one; the box as it was", async () => {
  const box = partDocument("box", 40, 30, 20);
  const hole = (x: number) => {
    const s = addSketch(box);
    const e = extrudeSketch(drawCircle(s.doc, s.id, [x, 15], 5).doc, s.id, 10, false, undefined, { operation: "cut", bodies: [`body:${box.timeline.features[0].id}`] });
    return outcome(e.doc, e.id);
  };
  // The circle r 5 at (5, 15) touches the wall x = 0 along the line y = 15, the hole's depth z 0..10: the wall left would
  // have no thickness there. At (4.9995, 15) it breaks through the wall by half a micrometre, less than the kernel's
  // smallest size (0.001 mm): refused in the app's words.
  // The extrude's own prism has no number yet (it is not a body of the design until it builds): said by its name.
  for (const [x, why] of [[5, `the parts only touch along a line, from [0, 15, 0] to [0, 15, 10], ${NOT_SOLID}`], [4.9995, roundWords("flat-side-on")]] as const) {
    const { said, volumes } = await hole(x);
    assert.equal(said, `Extrude 1 can't be made: where Box 1 (Body 1) and Extrude 1 meet, ${why}`);
    near(volumes[`body:${box.timeline.features[0].id}`], 24000, "the box as it was");
  }
});

test("a refusal between flat-sided boxes keeps its own words, with nothing about round faces", async () => {
  // Two 10 mm cubes meeting only along the edge x = 10, z = 10: the Join is refused for that, and neither is round.
  const one = partDocument("box", 10, 10, 10);
  const made = insertPreset(one, "box", 10, 10, 10);
  const moved = insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, x: 10, z: 10 }).doc;
  const c = insertCombine(moved, `body:${one.timeline.features[0].id}`, [`body:${made.id}`], "join");
  const { said } = await outcome(c.doc, c.id);
  assert.match(said, /^Combine 1 can't be made: /);
  assert.doesNotMatch(said, /round|sphere/);
});

test("a Join of several tools names the bodies where a round face touches a flat one side on, and leaves every body as it was (robot arm, 2026-12-11)", async () => {
  // Box 1 40 × 30 × 20 from the origin; Box 2 10 × 10 × 10 moved to (5, 5, 20), standing on Box 1's top (a flat
  // contact the kernel joins); a rod r 5, 30 high, moved so its axis is x = 45, y = 15: its round wall touches Box 1's
  // side x = 40 along the line y = 15 for the box's height z 0..20, which is no solid. The rod is the second tool.
  const one = partDocument("box", 40, 30, 20);
  const cube = insertPreset(one, "box", 10, 10, 10);
  const onTop = insertMove(cube.doc, [`body:${cube.id}`], { ...NO_MOVE, x: 5, y: 5, z: 20 });
  const rod = insertPreset(onTop.doc, "cylinder", 10, 10, 30);
  const beside = insertMove(rod.doc, [`body:${rod.id}`], { ...NO_MOVE, x: 45, y: 15, z: -5 });
  const box = `body:${one.timeline.features[0].id}`;
  const c = insertCombine(beside.doc, box, [`body:${cube.id}`, `body:${rod.id}`], "join");
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(c.doc, cache, kernel);
    const r = build.results[c.id];
    assert.equal(r.status, "failed");
    if (r.status !== "failed") return;
    // Named by the place the kernel gives: Box 1's side and the rod pass through it, the cube doesn't. So the panel can
    // offer to leave the rod out (the tool named that was picked last).
    assert.deepEqual(r.bodies, [box, `body:${rod.id}`]);
    assert.equal(r.message, `Combine 1 can't be made: where Box 1 (Body 1) and Cylinder 1 (Body 3) meet, the parts only touch along a line, from [40, 15, 0] to [40, 15, 20], ${NOT_SOLID}`);
    // All or none: every body as it was (24000, 1000 and 750π).
    near((await cache.view(build.bodies[box].handle)).volume, 24000, "Box 1");
    near((await cache.view(build.bodies[`body:${cube.id}`].handle)).volume, 1000, "the cube");
    near((await cache.view(build.bodies[`body:${rod.id}`].handle)).volume, 750 * Math.PI, "the rod");
  } finally {
    await cache.close();
  }
});

/** Ready-made parts, each moved, and a Combine of the first with the rest: what it says and the bodies it names, as places in the list. */
async function refusedParts(operation: CombineOperation, parts: readonly [kind: "box" | "cylinder" | "sphere", size: [number, number, number], at: [number, number, number]][], client = kernel): Promise<{ said: string; named: number[] | undefined }> {
  let doc = partDocument(...([parts[0][0], ...parts[0][1]] as const));
  const ids = [`body:${doc.timeline.features[0].id}`];
  for (const [kind, size, [x, y, z]] of parts.slice(1)) {
    const more = insertPreset(doc, kind, ...size);
    ids.push(`body:${more.id}`);
    doc = insertMove(more.doc, [`body:${more.id}`], { ...NO_MOVE, x, y, z }).doc;
  }
  const c = insertCombine(doc, ids[0], ids.slice(1), operation);
  const cache = new BodyCache(client);
  try {
    const r = (await rebuildTimeline(c.doc, cache, client)).results[c.id];
    assert.equal(r.status, "failed", JSON.stringify(r));
    return { said: r.status === "failed" ? r.message : "", named: r.status === "failed" ? r.bodies?.map((b) => ids.indexOf(b)) : undefined };
  } finally {
    await cache.close();
  }
}

test("several tools that only touch: the bodies whose surfaces are at the place are named, not one it lies deep inside or whose box alone holds it", async () => {
  // Two rods r 5, z 5..15, axes (15, 15) and (25, 15), cut from inside a box 40 × 30 × 20: they touch along x = 20 for
  // z 5..15, 5 mm or more inside every face of the box, so the box is not named.
  const cavities = await refusedParts("cut", [["box", [40, 30, 20], [0, 0, 0]], ["cylinder", [10, 10, 10], [15, 15, 5]], ["cylinder", [10, 10, 10], [25, 15, 5]]]);
  assert.deepEqual(cavities.named, [1, 2]);
  assert.equal(cavities.said, `Combine 1 can't be made: where Cylinder 1 (Body 2) and Cylinder 2 (Body 3) meet, the parts only touch along a line, from [20, 15, 5] to [20, 15, 15], ${NOT_SOLID}`);
  // The same rods right through the plate (z -5..25): the line now ends on the plate's own top and bottom, so all three.
  const holes = await refusedParts("cut", [["box", [40, 30, 20], [0, 0, 0]], ["cylinder", [10, 10, 30], [15, 15, -5]], ["cylinder", [10, 10, 30], [25, 15, -5]]]);
  assert.deepEqual(holes.named, [0, 1, 2]);
  // A rod r 5 standing on the plate, its axis (15, 15), and a cube with a side on x = 20, y 10..20: they touch along
  // (20, 15), z 20..30. A ball r 5 centred (24.5, 19.5, 34.5) has a box x 19.5..29.5, y 14.5..24.5, z 29.5..39.5, which
  // holds the line's top end (20, 15, 30), but the ball is √(4.5² + 4.5² + 4.5²) − 5 = 2.79 mm from it: not named.
  const beside = await refusedParts("join", [["box", [40, 30, 20], [0, 0, 0]], ["cylinder", [10, 10, 10], [15, 15, 20]], ["box", [10, 10, 10], [20, 10, 20]], ["sphere", [10, 10, 10], [24.5, 19.5, 29.5]]]);
  assert.deepEqual(beside.named, [1, 2]);
  assert.doesNotMatch(beside.said, /tool \d/);
});

test("bodies the kernel can't measure at the place are left unnamed, in the kernel's own words; one it stops on is no refusal", async () => {
  const parts: Parameters<typeof refusedParts>[1] = [["box", [40, 30, 20], [0, 0, 0]], ["box", [10, 10, 10], [5, 5, 20]], ["cylinder", [10, 10, 30], [45, 15, -5]]];
  const failing = (kind: "invalid-input" | "timed-out") =>
    ({ ...kernel, call: ((op: string, ...args: unknown[]) => (op === "body_measure" ? Promise.reject(new KernelError({ kind, inputs: [], message: "no" })) : (kernel.call as (o: string, ...a: unknown[]) => unknown)(op, ...args))) as typeof kernel.call });
  const plain = await refusedParts("join", parts, failing("invalid-input"));
  assert.equal(plain.named, undefined);
  assert.equal(plain.said, `Combine 1 can't be made: tool 2: the parts only touch along a line, from [40, 15, 0] to [40, 15, 20], ${NOT_SOLID}`);
  assert.doesNotMatch((await refusedParts("join", parts, failing("timed-out"))).said, /only touch/);
});

test("a body counts as at the place within 0.001 mm of it: 0.9 of that is named, 1.1 is not", async () => {
  // A kernel stand-in says the touch is at (40 + off, 15, 10), off the box's side x = 40: the rod r 5 with axis x = 45
  // has its wall at x = 40 there too, and the cube x 5..15 is far away. Named with the box and rod, or with none left.
  const parts: Parameters<typeof refusedParts>[1] = [["box", [40, 30, 20], [0, 0, 0]], ["box", [10, 10, 10], [5, 5, 20]], ["cylinder", [10, 10, 30], [45, 15, -5]]];
  for (const [off, named] of [[-0.0009, [0, 2]], [-0.0011, undefined]] as const) {
    const refusal = new KernelError({ kind: "non-manifold-result", inputs: [], message: "tool 2: the parts only touch", touches: [{ at: "corner", point: [40 + off, 15, 10] }] });
    const saying = { ...kernel, call: ((op: string, ...args: unknown[]) => (op === "body_boolean" ? Promise.reject(refusal) : (kernel.call as (o: string, ...a: unknown[]) => unknown)(op, ...args))) as typeof kernel.call };
    assert.deepEqual((await refusedParts("join", parts, saying)).named, named, `${off}`);
  }
});
