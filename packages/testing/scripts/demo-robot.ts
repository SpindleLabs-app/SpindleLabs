// Builds the robot arm showpiece (src/demo-robot.ts) on the real kernel, checks every body (src/robot-checks.ts) and
// writes its project file.
//   node --experimental-strip-types --no-warnings scripts/demo-robot.ts [out.spindle]
// Exits 1 when any item fails, any body fails a check, or a hand-worked volume is off.
import { writeFileSync } from "node:fs";
import { emptyProject, projectToJson, type BodyView } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";
import { ARM, robotDesign } from "../src/demo-robot.ts";
import { clashes, closedMesh, meshVolume } from "../src/robot-checks.ts";

const kernel = nodeKernel();
const t0 = Date.now();
const { builder: b, groups } = await robotDesign(kernel);
const build = await b.build();
const items = b.doc.timeline.features;
let failed = 0;
const fail = (what: string) => {
  failed++;
  console.log("FAIL", what);
};
const bad = items.filter((f) => build.results[f.id]?.status !== "built" || (build.results[f.id] as { warning?: unknown }).warning !== undefined);
for (const f of bad) fail(`${f.provenance.self.label} did not build: ${JSON.stringify(build.results[f.id]).slice(0, 300)}`);
const views = await b.views();
const label = (body: string) => {
  const item = body.slice("body:".length).split("/")[0];
  const piece = body.includes("/piece:") ? ` (piece ${body.split("/piece:")[1]})` : "";
  return (items.find((f) => f.id === item)?.provenance.self.label ?? body) + piece;
};
console.log(`items ${items.length}, bodies ${Object.keys(views).length}, built in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// 1. Each body: display mesh closed and wound one way; its volume within 1% of the kernel's exact volume (the mesh
//    cuts across curves by its sag, so it can't be exact). (Euler's count isn't checked here: a face with a hole
//    needs its loop count, which the view doesn't give.)
let total = 0;
for (const [id, v] of Object.entries(views)) {
  total += v.volume;
  const closed = closedMesh(v.mesh);
  if (closed !== null) fail(`${label(id)}: mesh not closed: ${closed}`);
  const mv = meshVolume(v.mesh);
  if (!(v.volume > 0) || Math.abs(mv - v.volume) > 0.01 * v.volume) fail(`${label(id)}: mesh volume ${mv.toFixed(1)} vs kernel ${v.volume.toFixed(1)}`);
}
console.log(`every body: closed mesh, volume agrees (${Object.keys(views).length} bodies, ${(total / 1e9).toFixed(4)} m³ in all)`);

// 2. Hand-worked volumes (mm³), the working in each comment.
const byName = (name: string) => {
  const ids = Object.keys(views).filter((id) => label(id) === name);
  if (ids.length !== 1) throw new Error(`${ids.length} bodies named ${name}`);
  return views[ids[0]];
};
const hex = (across: number) => (Math.sqrt(3) / 2) * across * across; // a regular hexagon's area from across its flats
const hoseLen = 0.45 * Math.hypot(ARM.E[0] - ARM.S[0], ARM.E[1] - ARM.S[1]);
const hand: [string, number][] = [
  // 24 triangles from the middle, each ½ R² sin 15°, R = 470, 170 tall.
  ["Plinth", 12 * 470 * 470 * Math.sin(Math.PI / 12) * 170],
  // A parallelogram 38 along its base, 110 up, 3 thick.
  ["Hazard stripe", 38 * 110 * 3],
  // Three stacked discs and 24 hex bolts 26 across, 12 tall.
  ["Turntable base ring", Math.PI * (410 ** 2 * 40 + 360 ** 2 * 90 + 372 ** 2 * 20) + 24 * hex(26) * 12],
  // 1040² square less four 120 × 120 corner halves, plus four 240 × 130 lugs = 1,177,600 mm², 30 thick, less 12 holes r 18.
  ["Floor plate", (1040 * 1040 - 4 * 7200 + 4 * 240 * 130) * 30 - 12 * Math.PI * 18 * 18 * 30],
  // A rod r 16, 0.45 of the shoulder-to-elbow distance long.
  ["Dress-pack hose", Math.PI * 16 * 16 * hoseLen],
  // The elbow spacer: a disc r 110, 20 thick.
  ["Elbow spacer", Math.PI * 110 * 110 * 20],
  // The wrist pitch drum: r 70, 100 long.
  ["Wrist pitch drum", Math.PI * 70 * 70 * 100],
];
for (const [name, want] of hand) {
  const got = byName(name).volume;
  const ok = Math.abs(got - want) <= 1e-9 * want + 1e-6;
  if (!ok) fail(`${name}: volume ${got} by the kernel, ${want} by hand`);
  else console.log(`hand-worked ${name}: ${want.toFixed(3)} mm³ ok`);
}

// 3. No body pushed into another more than 0.5 mm (the display mesh's sag on the biggest curves is less than that).
const hits = clashes(views as Record<string, BodyView>, 0.5);
for (const h of hits) fail(`${label(h.a)} reaches ${h.deepest.toFixed(2)} mm into ${label(h.b)} at ${h.at.map((x) => x.toFixed(0)).join(", ")}`);
if (hits.length === 0) console.log("no body pushed into another");

console.log(`joined ${b.joined.length} times; kept separate by the kernel's refusal: ${b.separate.length === 0 ? "none" : "\n  " + b.separate.join("\n  ")}`);
for (const [g, ids] of Object.entries(groups)) console.log(`  ${g}: ${ids.length} bod${ids.length === 1 ? "y" : "ies"}`);
const out = process.argv[2];
if (out) {
  const project = emptyProject("Six-axis robot arm");
  writeFileSync(out, projectToJson({ ...project, workspaces: { ...project.workspaces, design: b.doc } }));
  console.log("wrote", out);
}
await b.done();
process.exit(failed === 0 ? 0 : 1);
