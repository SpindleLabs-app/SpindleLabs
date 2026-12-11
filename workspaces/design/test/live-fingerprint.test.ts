// The solid fingerprint (live design, LV1d), hand-worked: the exact bytes for a tiny body, and that every part of
// every mesh, the bodies' ids and their order all change it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fingerprintBytes, liveFingerprint, type FingerprintBody } from "../src/live-fingerprint.ts";

const mesh = (o: Partial<FingerprintBody["view"]["mesh"]> = {}) => ({ positions: [1.5], normals: [], indices: [2], triangle_faces: [], edge_lines: [], edge_line_edges: [-1], ...o });
const body = (id: string, o: Partial<FingerprintBody["view"]["mesh"]> = {}): FingerprintBody => ({ body: id, view: { mesh: mesh(o) } });

test("the bytes of one tiny body, worked out by hand", () => {
  // 1 body | id "b" (length 1, then 0x62) | positions: length 1, 1.5 as a little-endian double (00 00 00 00 00 00 F8 3F)
  // | normals: length 0 | indices: length 1, 2 | triangle faces: length 0 | edge points: length 0 | edge numbers: length 1, -1.
  const want = [1, 0, 0, 0, 1, 0, 0, 0, 0x62, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf8, 0x3f, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0xff, 0xff, 0xff, 0xff];
  assert.deepEqual([...fingerprintBytes([body("b")])], want);
  assert.deepEqual([...fingerprintBytes([])], [0, 0, 0, 0]);
});

test("the fingerprint is SHA-256 of those bytes, as 64 lowercase hex digits", async () => {
  const bodies = [body("b"), body("c", { positions: [0, -2.25, 1e-9] })];
  const want = createHash("sha256").update(fingerprintBytes(bodies)).digest("hex");
  assert.equal(await liveFingerprint({ bodies }), want);
  assert.match(want, /^[0-9a-f]{64}$/);
});

test("any difference changes it: each mesh part, the id, the order, and where one array ends and the next begins", async () => {
  const base = await liveFingerprint({ bodies: [body("b"), body("c")] });
  const others = [
    [body("b", { positions: [1.5000000000000002] }), body("c")],
    [body("b", { normals: [0] }), body("c")],
    [body("b", { indices: [3] }), body("c")],
    [body("b", { triangle_faces: [0] }), body("c")],
    [body("b", { edge_lines: [0] }), body("c")],
    [body("b", { edge_line_edges: [0] }), body("c")],
    [body("x"), body("c")],
    [body("c"), body("b")],
    [body("b")],
    // The same numbers split differently between positions and normals: the lengths tell them apart.
    [body("b", { positions: [1.5, 0], normals: [] }), body("c")],
    [body("b", { positions: [], normals: [1.5] }), body("c")],
  ];
  const seen = new Set([base]);
  for (const bodies of others) {
    const fp = await liveFingerprint({ bodies });
    assert.ok(!seen.has(fp), JSON.stringify(bodies.map((b) => [b.body, b.view.mesh])));
    seen.add(fp);
  }
});
