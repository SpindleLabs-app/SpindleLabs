// A pick keeps the body it was picked on (data version 9): a Combine, or taking one away, can carry a face's name to
// another body, where it is another face to the person. The study then asks for it again and never follows it there.
// The whole page on the real kernel: packages/testing `journeys/testlab-hold-body.journey.ts`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodyFaces, BooleanResult, DisplayMesh, FaceFound, StableId } from "@fission/core";
import { studyOn, withBodies } from "../src/faces.ts";
import { joinedFaces, unionStudy } from "../src/join.ts";
import { bodyNamed, offItsBody, pickKey, readFaces, toggled } from "../src/picks.ts";
import { heatProblems, toggleHeatFace } from "../src/heat-study.ts";
import { addHeatGroup, addHeatStudy, addLoad, addStudy, emptyTestLab, heatStudyOf, joinBodies, readTestLab, setLoad, studyFaces, studyOf, toggleHeld, togglePushed, type HeldFace, type TestLabData } from "../src/study.ts";

const body = (n: number, label = `Body ${n}`) => ({ ref: { kind: "body" as const, id: `body:feature-${n}` as StableId }, label });
const pick = (name: string, on?: number): HeldFace => ({ ref: { kind: "face", id: `face:${name}` as StableId }, label: on === undefined ? name : `${name} of Body ${on}`, ...(on === undefined ? {} : { body: body(on).ref }) });
const NO_MESH: DisplayMesh = { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] };
/** A body with these faces, answering for `asked` as Design's finder does. */
function bodyWith(names: string[], asked: readonly HeldFace[]): BodyFaces {
  const faces = names.map((n) => pick(n).ref);
  const found = asked.map((h): FaceFound => {
    const i = faces.findIndex((f) => f.id === h.ref.id);
    return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "it is on another body now" };
  });
  return { mesh: NO_MESH, faces, labels: names, found, inputs: [] };
}
/** Bodies 1 and 2 joined, held on "wall" as picked on Body `on` (no body kept when undefined). */
function heldWall(wall: HeldFace, joined: "all" | "chosen" = "chosen"): TestLabData {
  const { data, study } = addStudy(emptyTestLab(), body(1));
  return toggleHeld(joinBodies(data, study.id, [body(1), body(2)], joined === "all", new Set()), study.id, study.fixtures[0].id, wall);
}
const old = (data: TestLabData, version = 8) => {
  const d = JSON.parse(JSON.stringify(data));
  d.version = version;
  return d;
};

test("hand-worked: a hold picked on Body 1 whose name is on Body 2 now is lost in words, picking and at Run; on Body 1 it is found", () => {
  const s = heldWall(pick("wall", 1)).studies[0];
  const held = studyFaces(s);
  const look = (one: string[], two: string[]) => {
    const parts = [{ ...body(1), handle: 11, faces: bodyWith(one, held) }, { ...body(2), handle: 12, faces: bodyWith(two, held) }];
    // A union that keeps every face as it was, in order.
    const union: BooleanResult = { bodies: [9], history: [{ faces: [...one.map((_, face) => ({ body: 11, face, whole: true, turned: false })), ...two.map((_, face) => ({ body: 12, face, whole: true, turned: false }))], also: [...one, ...two].map(() => []), edges: [] }] };
    const run = unionStudy(s, parts, union, { mesh: NO_MESH, faces: one.length + two.length });
    assert.ok(!("refused" in run));
    return { side: joinedFaces(parts, held).faces.found, run };
  };
  // While the Cut stands: Body 1 has its top (0) and the wall (1).
  const before = look(["top", "wall"], ["end"]);
  assert.deepEqual(before.side, [{ status: "found", face: 1 }]);
  assert.deepEqual([...before.run.pieces.values()], [[1]]);
  assert.deepEqual(before.run.lost, []);
  // The Cut taken away: the name is on Body 2's whole side. Its face 2 + 0 there is never held.
  const after = look(["top", "end"], ["wall"]);
  assert.deepEqual(after.side, [{ status: "gone", why: "it is on Body 2 now, not on the body it was picked on" }]);
  assert.deepEqual([...after.run.pieces.values()], []);
  assert.deepEqual(after.run.lost, ["Held here lost its face wall of Body 1: it is on Body 2 now, not on the body it was picked on. Pick a face again or take this one off."]);
});

test("a study of one body: a pick kept from another body is lost though its name is on this one now", () => {
  const { data, study } = addStudy(emptyTestLab(), body(1));
  const s = toggleHeld(data, study.id, study.fixtures[0].id, pick("wall", 2)).studies[0];
  assert.match(studyOn(s, bodyWith(["wall"], studyFaces(s))).lost[0], /it is on Body 1 now, not on the body it was picked on/);
  const own = toggleHeld(data, study.id, study.fixtures[0].id, pick("wall", 1)).studies[0];
  assert.deepEqual(studyOn(own, bodyWith(["wall"], studyFaces(own))).lost, []);
});

test("picking it again takes the lost pick's place; the same tap again lets it go", () => {
  const lost = pick("wall", 1), now = pick("wall", 2), other = pick("top", 1);
  assert.deepEqual(toggled([lost, other], now), [other, now]);
  assert.deepEqual(toggled([other, now], now), [other]);
  assert.deepEqual(toggled([pick("wall")], now), [now], "an older pick with no body, still not placed");
});

test("a lost pick of another group is kept and still said, never taken off by a tap that isn't on it", () => {
  const { data, study } = addStudy(emptyTestLab(), body(1));
  const added = addLoad(joinBodies(data, study.id, [body(1), body(2)], false, new Set()), study.id);
  let d = togglePushed(added.data, study.id, added.load.id, pick("wall", 1));
  const down = setLoad(d, study.id, added.load.id, { direction: { kind: "face", face: pick("wall", 1), reversed: false } });
  assert.ok("data" in down);
  d = toggleHeld(down.data, study.id, study.fixtures[0].id, pick("wall", 2));
  const s = studyOf(d, study.id);
  assert.deepEqual([s.fixtures[0].faces, s.loads[0].faces], [[pick("wall", 2)], [pick("wall", 1)]]);
  // Both are looked up on their own: the hold is found, the load and its direction are lost.
  const held = studyFaces(s);
  assert.equal(held.length, 2);
  const found = joinedFaces([{ ...body(1), faces: bodyWith(["top"], held) }, { ...body(2), faces: bodyWith(["wall"], held) }], held).faces.found;
  assert.deepEqual(found.map((f) => f.status), ["found", "gone"]);
  // The same body's face still can't be held and pushed at once.
  assert.deepEqual(studyOf(toggleHeld(d, study.id, study.fixtures[0].id, pick("wall", 1)), study.id).loads[0].faces, []);
});

test("a heat study's groups tell a lost pick from the face of its name on another body", () => {
  const a = addHeatStudy(emptyTestLab(), body(1));
  const h = addHeatGroup(joinBodies(a.data, a.study.id, [body(1), body(2)], false, new Set()), a.study.id, "held");
  const c = addHeatGroup(h.data, a.study.id, "cooler");
  let s = toggleHeatFace(heatStudyOf(c.data, a.study.id), h.id, pick("wall", 1));
  s = toggleHeatFace(s, c.id, pick("wall", 2));
  assert.deepEqual([s.held[0].faces, s.cooled[0].faces], [[pick("wall", 1)], [pick("wall", 2)]]);
  assert.equal(heatProblems(s, []).some((p) => /is held by/.test(p)), false);
  s = toggleHeatFace(s, c.id, pick("wall", 1));
  assert.deepEqual([s.held[0].faces, s.cooled[0].faces], [[], [pick("wall", 1)]]);
});

test("older files: each pick given its body where that is sure, and left to be placed by its words where it isn't", () => {
  const bare = (label: string): HeldFace => ({ ref: pick("wall").ref, label });
  const read = (data: TestLabData, version = 8) => readTestLab(old(data, version)).studies[0];
  const bodyOf = (s: ReturnType<typeof read>) => studyFaces(s)[0].body?.id;
  // One body: on it, whatever version and words.
  const alone = addStudy(emptyTestLab(), body(1));
  for (const v of [2, 7, 8]) assert.equal(bodyOf(read(toggleHeld(alone.data, alone.study.id, alone.study.fixtures[0].id, bare("Side of Body 9")), v)), "body:feature-1");
  // Chosen bodies: the one its words end with; the face alone was picked before the join, on the study's own body.
  assert.equal(bodyOf(read(heldWall(bare("Left face of Body 2")))), "body:feature-2");
  assert.equal(bodyOf(read(heldWall(bare("Left face")))), "body:feature-1");
  // All bodies: only the study's own is kept by name, so Body 2's stays unplaced.
  const all = read(heldWall(bare("Left face of Body 2"), "all"));
  assert.equal(bodyOf(all), undefined);
  const held = studyFaces(all);
  const parts = (one: string[], two: string[], label = "Body 2") => [{ ...body(1), faces: bodyWith(one, held) }, { ...body(2, label), faces: bodyWith(two, held) }];
  // Found on the body its words name: followed. On another, or once no body has that name: asked for again.
  assert.deepEqual(joinedFaces(parts([], ["wall"]), held).faces.found, [{ status: "found", face: 0 }]);
  const unsure = [{ status: "gone", why: "it was picked in an older version of SpindleLabs that didn't keep which body it was on" }];
  assert.deepEqual(joinedFaces(parts(["wall"], []), held).faces.found, unsure);
  assert.deepEqual(joinedFaces(parts([], ["wall"], "Lid"), held).faces.found, unsure);
  // Tested alone again without being placed, it is still not taken for this body's.
  assert.match(studyOn({ ...all, joined: null }, bodyWith(["wall"], held)).lost[0], /older version of SpindleLabs/);
});

test("the next edit keeps the body of an older pick found now, and leaves one not found", () => {
  const s = heldWall({ ...pick("wall"), label: "wall of Body 2" }, "all").studies[0];
  const now = (found: FaceFound) => ({ faces: bodyWith([], []), found: new Map([[pickKey(studyFaces(s)[0]), found]]), lost: [], bodyAt: () => body(2).ref });
  assert.deepEqual(studyFaces(withBodies(s, now({ status: "found", face: 0 })))[0].body, body(2).ref);
  assert.equal(studyFaces(withBodies(s, now({ status: "gone", why: "" })))[0].body, undefined);
});

test("the reader: a pick's body kept from version 9, refused in an older file or when it is no body", () => {
  const data = heldWall(pick("wall", 2));
  assert.deepEqual(readTestLab(old(data, 9)), data);
  assert.throws(() => readTestLab(old(data, 8)), /keeps the body it was picked on, which TestLab's data version 8 never held/);
  assert.throws(() => readFaces([{ ...pick("wall"), body: pick("top").ref }], "Hold 1", 9), /Hold 1: face 1's body is not a body reference/);
});

test("the body a pick's words name: exactly one, the whole name", () => {
  assert.equal(bodyNamed("Top face of Body 2", ["Body 1", "Body 2"]), "Body 2");
  assert.equal(bodyNamed("Top face of Body 12", ["Body 2"]), null);
  assert.equal(bodyNamed("Top face of Base of Lid", ["Lid", "Base of Lid"]), null, "two fit: not guessed");
  assert.equal(offItsBody({ ...pick("a"), label: "Top face of Lid" }, body(2, "Lid"), ["Base", "Lid"]), null);
});

test("400 seeded histories: a pick is found exactly when its name is on the body it was picked on", () => {
  let seed = 7902;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let kept = 0, moved = 0;
  for (let run = 0; run < 400; run++) {
    // Six names, each on one of three bodies or none; picked there, then the design changed.
    const names = ["a", "b", "c", "d", "e", "f"];
    const put = () => names.map(() => rand(4)); // 0: on no body
    const then = put(), now = put();
    const held = names.flatMap((n, i) => (then[i] === 0 ? [] : [pick(n, then[i])]));
    const parts = [1, 2, 3].map((k) => ({ ...body(k), faces: bodyWith(names.filter((_, i) => now[i] === k), held) }));
    const got = joinedFaces(parts, held).faces.found;
    held.forEach((h, r) => {
      const i = names.indexOf(h.ref.id.slice(5));
      const same = now[i] === then[i];
      assert.equal(got[r].status, same ? "found" : "gone", `run ${run}, ${h.label}`);
      same ? kept++ : moved++;
    });
  }
  assert.ok(kept > 300 && moved > 900, `${kept} kept, ${moved} moved`);
});
