// The solid fingerprint of a drawn design (live design, LV1d): SHA-256 of the display meshes of the bodies shown, in
// build order. The pen holder sends it with each step; a viewer that built the same design with the same kernel release
// must draw exactly the same meshes, so a difference means its rebuild went wrong somewhere (a stale body kept, a
// kernel that answered differently) and it loads the whole design again.
//
// What is hashed, in order, each number as the kernel gave it: the number of bodies, then per body its id
// (UTF-8, length first) and per mesh array its length then its values (positions, normals and edge points as 64-bit
// floats; indices, triangle faces and edge numbers as 32-bit whole numbers), little-endian. Only the body's own mesh:
// the exploded view, colours and the camera are the viewer's own and never in it.

import type { DisplayMesh } from "@fission/core";

/** A body as the scene shows it: its id and its own mesh. */
export interface FingerprintBody {
  body: string;
  view: { mesh: DisplayMesh };
}

/** How many times `drawnFingerprint` looks for the drawing to be current, and how long it waits between (ms). */
export const FINGERPRINT_TRIES = 50;
export const FINGERPRINT_WAIT_MS = 20;

/** The bytes hashed for `bodies` (exported for the tests). */
export function fingerprintBytes(bodies: readonly FingerprintBody[]): Uint8Array<ArrayBuffer> {
  const parts: ArrayBuffer[] = [];
  const whole = (n: number) => {
    const b = new ArrayBuffer(4);
    new DataView(b).setUint32(0, n >>> 0, true);
    parts.push(b);
  };
  const floats = (xs: readonly number[]) => {
    whole(xs.length);
    const b = new ArrayBuffer(8 * xs.length);
    const v = new DataView(b);
    xs.forEach((x, i) => v.setFloat64(8 * i, x, true));
    parts.push(b);
  };
  const ints = (xs: readonly number[]) => {
    whole(xs.length);
    const b = new ArrayBuffer(4 * xs.length);
    const v = new DataView(b);
    xs.forEach((x, i) => v.setInt32(4 * i, x, true));
    parts.push(b);
  };
  whole(bodies.length);
  for (const body of bodies) {
    const id = new TextEncoder().encode(body.body);
    whole(id.length);
    parts.push(id.buffer.slice(id.byteOffset, id.byteOffset + id.byteLength) as ArrayBuffer);
    const m = body.view.mesh;
    floats(m.positions);
    floats(m.normals);
    ints(m.indices);
    ints(m.triangle_faces);
    floats(m.edge_lines);
    ints(m.edge_line_edges);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(new Uint8Array(p), at);
    at += p.byteLength;
  }
  return out;
}

/** The fingerprint: 64 lowercase hex digits. */
export async function liveFingerprint(scene: { bodies: readonly FingerprintBody[] }): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", fingerprintBytes(scene.bodies));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
