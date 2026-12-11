// 11 Dec (Ben): a new load pushes "square into the face" rather than "down". Here: where an angle aim starts from
// "into" (aim-panel.ts `intoVector` / `startAngles`), hand-worked on tiny meshes with the working shown, and every way
// there is no one inward direction. The default itself: test/study.test.ts; on the page: test/page.test.ts ("H5c3");
// in a browser: apps/fission/e2e/testlab-progress.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, FaceFound, StableId } from "@fission/core";
import { intoVector, startAngles } from "../src/aim-panel.ts";
import type { StudyNow } from "../src/faces.ts";
import type { HeldFace } from "../src/study.ts";

const face = (name: string): HeldFace => ({ ref: { kind: "face", id: `face:feature-1/${name}` as StableId }, label: name });

/**
 * Four one-triangle faces: 0 on z = 0 wound (0,0,0) → (1,0,0) → (0,1,0), normal (1,0,0) × (0,1,0) = +Z; 1 the same
 * up at z = 2 (+Z too); 2 on x = 0 wound (0,0,0) → (0,0,1) → (0,1,0), normal (0,0,1) × (0,1,0) = (−1, 0, 0); 3 wound
 * the other way round from 0, so −Z. Face 4 is two triangles at right angles: not flat.
 */
const mesh: DisplayMesh = {
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 1, 0, 2, 0, 1, 2, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 5, 0, 0, 6, 0, 0, 5, 1, 0, 5, 0, 0, 5, 0, 1, 5, 1, 0],
  normals: [],
  indices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  triangle_faces: [0, 1, 2, 3, 4, 4],
  edge_lines: [],
  edge_line_edges: [],
};

function now(at: Record<string, number | "lost">): StudyNow {
  const found = new Map<string, FaceFound>();
  for (const [name, f] of Object.entries(at)) found.set(`face:feature-1/${name}`, f === "lost" ? ({ status: "gone", why: "taken away" } as FaceFound) : ({ status: "found", face: f } as FaceFound));
  return { faces: { mesh, faces: [], labels: [], found: [], inputs: [] }, found, lost: [] };
}

test("hand-worked: into one flat face is against its outward normal, as angles a person can type", () => {
  // Face 0 faces +Z: into it is −Z, straight down (up −90, around 0 when straight up or down).
  assert.deepEqual(intoVector([face("a")], now({ a: 0 })), [0, 0, -1]);
  assert.deepEqual(startAngles("into", now({ a: 0 }), "Load 1", [face("a")]), { around: 0, up: -90 });
  // Face 2 faces −X: into it is +X, level: around 0, up 0.
  assert.deepEqual(intoVector([face("a")], now({ a: 2 })), [1, 0, 0]);
  assert.deepEqual(startAngles("into", now({ a: 2 }), "Load 1", [face("a")]), { around: 0, up: 0 });
  // Face 3 faces −Z: into it is +Z, straight up.
  assert.deepEqual(startAngles("into", now({ a: 3 }), "Load 1", [face("a")]), { around: 0, up: 90 });
});

test("hand-worked: two faces facing the same way share one inward way; turned apart, there is none", () => {
  assert.deepEqual(intoVector([face("a"), face("b")], now({ a: 0, b: 1 })), [0, 0, -1]);
  // +Z and −X: no one way (the angle starts level towards +X, as before 11 Dec).
  assert.equal(intoVector([face("a"), face("b")], now({ a: 0, b: 2 })), null);
  assert.deepEqual(startAngles("into", now({ a: 0, b: 2 }), "Load 1", [face("a"), face("b")]), { around: 0, up: 0 });
  // +Z and −Z: parallel but opposite (the cross product is 0, the dot −1): none.
  assert.equal(intoVector([face("a"), face("b")], now({ a: 0, b: 3 })), null);
});

test("no one inward way: no faces yet, no body now, a face lost, a face not flat", () => {
  assert.equal(intoVector([], now({})), null);
  assert.equal(intoVector([face("a")], null), null);
  assert.equal(intoVector([face("a")], now({ a: "lost" })), null);
  assert.equal(intoVector([face("a")], now({})), null);
  assert.equal(intoVector([face("a")], now({ a: 4 })), null);
  assert.deepEqual(startAngles("into", null, "Load 1", [face("a")]), { around: 0, up: 0 });
});

test("other directions start as before: named ones by their angles, an angle as it is", () => {
  assert.deepEqual(startAngles("down", null, "Load 1", [face("a")]), { around: 0, up: -90 });
  assert.deepEqual(startAngles("+y", null, "Load 1"), { around: 90, up: 0 });
  assert.deepEqual(startAngles({ kind: "angle", around: 12, up: 34 }, null, "Load 1"), { around: 12, up: 34 });
});
