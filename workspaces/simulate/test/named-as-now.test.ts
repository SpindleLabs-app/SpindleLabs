// A face picked before an edit is shown by what the body calls it now (faces.ts `namedAsNow`): Design numbers faces
// called alike, so taking one away renames the others, and the hold would say one name and the list of faces another.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodyFaces, FaceFound, StableId } from "@fission/core";
import { namedAsNow } from "../src/faces.ts";
import type { Study } from "../src/study.ts";

const face = (id: string, label: string) => ({ ref: { kind: "face" as const, id: id as StableId }, label });
const study: Study = {
  id: "study-1",
  name: "Study 1",
  kind: "static",
  body: { ref: { kind: "body", id: "body:a" as StableId }, label: "Body 1" },
  material: "pla",
  mesh: "normal",
  fixtures: [{ id: "fixture-1", faces: [face("a", "Top face 2"), face("b", "Left face")] }],
  loads: [{ id: "load-1", faces: [face("c", "Front face")], amount: 5, unit: "N", direction: { kind: "face", face: face("a", "Top face 2"), reversed: false } }],
};
const now = (found: [string, FaceFound][]) => ({ faces: { labels: ["Top face", "Back face", "Front face"] } as BodyFaces, found: new Map(found) });

test("each face found takes its name now, a load's direction too; one lost or shared keeps the name it was picked by", () => {
  const before = JSON.stringify(study);
  const got = namedAsNow(study, now([["a", { status: "found", face: 0 }], ["b", { status: "gone", why: "cut" }], ["c", { status: "shared", count: 2 }]]));
  assert.deepEqual(got.fixtures[0].faces.map((f) => f.label), ["Top face", "Left face"]);
  assert.equal(got.loads[0].faces[0].label, "Front face");
  assert.equal((got.loads[0].direction as { face: { label: string } }).face.label, "Top face");
  assert.equal(got.body!.label, "Body 1", "the body is no face");
  assert.deepEqual(got.fixtures[0].faces.map((f) => f.ref.id), ["a", "b"], "the same faces");
  assert.equal(JSON.stringify(study), before, "what is stored is left alone");
});

test("with no look-up the study is as stored", () => assert.equal(namedAsNow(study, null), study));
