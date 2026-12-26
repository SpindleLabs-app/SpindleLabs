// What a body's faces are called for another workspace (face-words.ts): by the way they face, never by a sketch's line
// numbers ("Side of line-13 face"). Every name is worked out by hand from the outline drawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RepresentationRegistry, emptyProject, type BodyReference, type FaceReference, type StableId } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { addSketch, drawLine, extrudeSketch, partDocument, registerDesign, type DesignDocument } from "../src/index.ts";
import { faceNames, facingName } from "../src/face-words.ts";

type P = [number, number];
const ref = (i: number): FaceReference => ({ kind: "face", id: `face:feature-1/side:line-${i}` as StableId });
const view = (faces: { n: P3 | null; c: P3; a?: number }[]) => ({ face_normals: faces.map((f) => f.n), face_centroids: faces.map((f) => f.c), face_areas: faces.map((f) => f.a ?? 1) });
type P3 = [number, number, number];

test("a flat face is called by the way it faces, as the view cube has it: the front looks along −Y", () => {
  const said = ([[0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0]] as P3[]).map(facingName);
  assert.deepEqual(said, ["Top face", "Bottom face", "Front face", "Back face", "Right face", "Left face"]);
});

test("a sloped face says so, with each side it leans well towards; round-off is no slope", () => {
  const s = Math.SQRT1_2; // 45°: cos = sin = 0.7071
  assert.equal(facingName([s, 0, s]), "Sloped top-right face");
  assert.equal(facingName([0, -s, -s]), "Sloped bottom-front face");
  // 10° of draft: cos 10° = 0.985, sin 10° = 0.174, under 0.3: it is a right face that slopes.
  assert.equal(facingName([Math.cos(Math.PI / 18), 0, Math.sin(Math.PI / 18)]), "Sloped right face");
  // The straight limit, 0.0005, at 0.9× and 1.1×.
  assert.equal(facingName([1, 0, 0.9 * 5e-4]), "Right face");
  assert.equal(facingName([1, 0, 1.1 * 5e-4]), "Sloped right face");
  // Named from 0.3 on, at 0.9× (0.27) and 1.1× (0.33).
  assert.equal(facingName([Math.sqrt(1 - 0.27 ** 2), 0, 0.27]), "Sloped right face");
  assert.equal(facingName([Math.sqrt(1 - 0.33 ** 2), 0, 0.33]), "Sloped top-right face");
});

test("faces called alike are numbered from the outside in, level ones larger first; curved ones by size; one with no reference keeps its number", () => {
  const up: P3 = [0, 0, 1];
  const v = view([
    { n: up, c: [0, 0, 5] },
    { n: up, c: [0, 0, 20] },
    { n: up, c: [9, 0, 5], a: 30 },
    { n: null, c: [0, 0, 0], a: 2 },
    { n: null, c: [0, 0, 0], a: 3 },
    { n: up, c: [0, 0, 99] },
    { n: [0, 0, -1], c: [0, 0, 0] },
  ]);
  const refs = [0, 1, 2, 3, 4, null, 6].map((i) => (i === null ? null : ref(i)));
  assert.deepEqual(faceNames(refs, v), ["Top face 3", "Top face 1", "Top face 2", "Curved face 2", "Curved face 1", "Face 6 (no name of its own)", "Bottom face"]);
});

const kernel = nodeKernel();
const registry = new RepresentationRegistry();
registerDesign(registry, kernel);
const facesOf = (doc: DesignDocument) => registry.facesOf("design", { ...emptyProject(), workspaces: { design: doc } }, { kind: "body", id: "body:feature-1" as StableId } as BodyReference, []);

test("hand-worked: an L-shaped bracket drawn from the side has no line numbers in its faces' names", async () => {
  // Seen from the front: a wall leg 5 wide and 60 high, a shelf 60 long at the top, 5 thick (z 55 to 60); 30 deep.
  const outline: P[] = [[0, 0], [5, 0], [5, 55], [60, 55], [60, 60], [0, 60]];
  const empty = partDocument("box", 1, 1, 1);
  let doc: DesignDocument = { ...empty, nextId: 1, timeline: { ...empty.timeline, features: [] } };
  const s = addSketch(doc, "XZ");
  doc = s.doc;
  const end = (id: string, which: "start" | "end") => (doc.sketches[0].curves.find((c) => c.id === id) as unknown as Record<string, string>)[which];
  let first = "";
  let last = "";
  outline.forEach((p, i) => {
    const next = outline[(i + 1) % outline.length];
    const r = drawLine(doc, s.id, (i === 0 ? p : end(last, "end")) as never, (i === outline.length - 1 ? end(first, "start") : next) as never)!;
    doc = r.doc;
    last = r.id;
    if (i === 0) first = r.id;
  });
  const made = extrudeSketch(doc, s.id, 30);
  doc = made.doc;
  const got = await registry.facesOf("design", { ...emptyProject(), workspaces: { design: doc } }, { kind: "body", id: `body:${made.id}` as StableId } as BodyReference, []);
  // Facing down: the leg's foot at z 0 (outermost) and under the shelf at z 55. Facing right: the shelf's end at x 60
  // (outermost) and the leg at x 5. One each of the rest: 8 faces, 6 sides and 2 ends.
  assert.deepEqual([...got.labels].sort(), ["Back face", "Bottom face 1", "Bottom face 2", "Front face", "Left face", "Right face 1", "Right face 2", "Top face"]);
  const spread = (label: string, k: number) => {
    const f = got.labels.indexOf(label);
    const at = got.mesh.triangle_faces.flatMap((g, t) => (g === f ? [0, 1, 2].map((c) => got.mesh.positions[3 * got.mesh.indices[3 * t + c] + k]) : []));
    return [Math.min(...at), Math.max(...at)].map((x) => Math.round(x * 1e6) / 1e6 + 0);
  };
  assert.deepEqual(spread("Bottom face 1", 2), [0, 0]);
  assert.deepEqual(spread("Bottom face 2", 2), [55, 55]);
  assert.deepEqual(spread("Right face 1", 0), [60, 60]);
  assert.deepEqual(spread("Right face 2", 0), [5, 5]);
});

test("a box keeps the six names it had", async () => {
  assert.deepEqual([...(await facesOf(partDocument("box", 40, 30, 20))).labels].sort(), ["Back face", "Bottom face", "Front face", "Left face", "Right face", "Top face"]);
});

test("curved faces on the real kernel, which leaves their normal out (undefined, not the type's null)", async () => {
  // A cylinder: two flat ends and a wall. A sphere: two halves, level in size.
  assert.deepEqual([...(await facesOf(partDocument("cylinder", 10, 10, 10))).labels].sort(), ["Bottom face", "Curved face", "Top face"]);
  assert.deepEqual([...(await facesOf(partDocument("sphere", 10, 10, 10))).labels].sort(), ["Curved face 1", "Curved face 2"]);
});
