// Builds the landing page's robot arm (public/landing/arm.bin, drawn by public/landing-arm.js) from the arm's OBJ:
// Insert ▾ > Example models > Robot arm, then File ▾ > Export 3MF or OBJ… > OBJ (every body its own object).
//   node scripts/landing-arm.mjs <arm.obj> [cell mm, default 3]
// Each body's mesh is lightened by snapping its corners to a grid of `cell` millimetres (vertex clustering) and
// dropping the triangles that fold flat, so the page downloads a fraction of the export; at the page's size one pixel
// is about 3 mm of the 1.9 m arm, so a 3 mm grid doesn't show. Positions are stored as 16-bit steps over the arm's box.
//
// arm.bin, little-endian: "ARM1"; u16 bodies; u16 0; f32 min x, y, z; f32 step (mm per unit); then per body u16
// corners, u16 triangles; then every body's corners (3 × u16 each), padded to 4 bytes; then every body's triangles
// (3 × u16 each, counted from that body's first corner); then each body's own colour, r g b, a byte each (the export
// writes it on every corner of the body).
import { readFileSync, writeFileSync } from "node:fs";

const [file, cellArg] = process.argv.slice(2);
if (!file) throw new Error("usage: node scripts/landing-arm.mjs <arm.obj> [cell mm]");
const cell = Number(cellArg ?? 3);

const verts = [];
const bodies = [];
for (const line of readFileSync(file, "utf8").split("\n")) {
  if (line.startsWith("v ")) verts.push(line.slice(2).trim().split(/\s+/).map(Number));
  else if (line.startsWith("o ")) bodies.push({ name: line.slice(2).trim(), tris: [] });
  else if (line.startsWith("f ")) bodies.at(-1).tris.push(line.slice(2).trim().split(/\s+/).map((t) => Number(t.split("/")[0]) - 1));
}
const min = [0, 1, 2].map((i) => verts.reduce((m, v) => Math.min(m, v[i]), Infinity));
const max = [0, 1, 2].map((i) => verts.reduce((m, v) => Math.max(m, v[i]), -Infinity));
const step = Math.max(...max.map((m, i) => m - min[i])) / 65535;

const out = bodies.map((b) => {
  // Each corner snapped to its grid cell; corners in one cell become one, at their mean.
  const cells = new Map();
  const of = new Map();
  for (const t of b.tris)
    for (const i of t) {
      if (of.has(i)) continue;
      const v = verts[i];
      const key = v.slice(0, 3).map((x) => Math.round(x / cell)).join(",");
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { sum: [0, 0, 0], n: 0, id: cells.size }));
      c.sum = c.sum.map((s, k) => s + v[k]);
      c.n++;
      of.set(i, c.id);
    }
  const corners = [...cells.values()].map((c) => c.sum.map((s, k) => Math.round((s / c.n - min[k]) / step)));
  const seen = new Set();
  const tris = [];
  for (const t of b.tris) {
    const [a, bb, c] = t.map((i) => of.get(i));
    if (a === bb || bb === c || a === c) continue;
    const key = [a, bb, c].join();
    if (seen.has(key)) continue;
    seen.add(key);
    tris.push([a, bb, c]);
  }
  if (corners.length > 65535) throw new Error(`${b.name}: too many corners`);
  const colour = (verts[b.tris[0][0]].slice(3, 6).length === 3 ? verts[b.tris[0][0]].slice(3, 6) : [0.6, 0.655, 0.722]).map((x) => Math.round(255 * x));
  return { corners, tris, colour };
});

const nC = out.reduce((s, b) => s + b.corners.length, 0);
const nT = out.reduce((s, b) => s + b.tris.length, 0);
const head = 4 + 4 + 16 + out.length * 4;
const cornerBytes = nC * 6 + ((nC * 6) % 4 ? 4 - ((nC * 6) % 4) : 0);
const buf = Buffer.alloc(head + cornerBytes + nT * 6 + out.length * 3);
buf.write("ARM1", 0, "ascii");
buf.writeUInt16LE(out.length, 4);
min.forEach((m, i) => buf.writeFloatLE(m, 8 + 4 * i));
buf.writeFloatLE(step, 20);
let at = 24;
for (const b of out) {
  buf.writeUInt16LE(b.corners.length, at);
  buf.writeUInt16LE(b.tris.length, at + 2);
  at += 4;
}
for (const b of out) for (const c of b.corners) for (const x of c) (buf.writeUInt16LE(x, at), (at += 2));
at = head + cornerBytes;
for (const b of out) for (const t of b.tris) for (const x of t) (buf.writeUInt16LE(x, at), (at += 2));
for (const b of out) for (const x of b.colour) buf.writeUInt8(x, at++);
const target = new URL("../public/landing/arm.bin", import.meta.url);
writeFileSync(target, buf);
console.log(`${bodies.length} bodies, ${verts.length} -> ${nC} corners, ${bodies.reduce((s, b) => s + b.tris.length, 0)} -> ${nT} triangles, ${buf.length} bytes`);
