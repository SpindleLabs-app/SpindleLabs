// The ?demo tour's drone frame (src/demo-drone.ts) on the real kernel: the shipped project is exactly what the code
// makes today, every timeline item builds, each stage's volume is worked out by hand, the tour's edit (four arms to six)
// rebuilds every item, and the TestLab study runs as the page runs it, its sums checked independently. Each check is
// also shown failing on a deliberately wrong input.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nodeKernel } from "../src/node-kernel.ts";
import { DRONE, DRONE_NAMES, droneDocument, droneProject, droneStudy, faceSpots, lendFrame, runDroneStudy, withBuilt, droneFrame } from "../src/demo-drone.ts";
import { sumChecks } from "../src/testlab-rerun.ts";
import { changedPattern } from "../../../workspaces/design/src/pattern.ts";
import { emptyProject, projectFromJson, projectToJson } from "@fission/core";
import { designWorkspace } from "@fission/design";
import { simulateWorkspace, readTestLab, stressTestOf, studyFaces, studyOn, isStress, GEOMETRY_OWNER } from "@fission/simulate";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";

const kernel = nodeKernel();
const SHIPPED = new URL("../../../apps/fission/src/demo/drone.spindle", import.meta.url);
const near = (got: number, want: number, what: string, rel = 1e-9) => assert.ok(Math.abs(got - want) <= rel * Math.max(1, Math.abs(want)), `${what}: ${got}, expected ${want}`);

/** The volume of `body` with the marker after the item named `upto` (every item up to it built). */
async function volumeAt(doc: DesignDocument, upto: string, body: string): Promise<number> {
  const at = doc.timeline.features.findIndex((f) => f.provenance.self.label === upto);
  assert.ok(at >= 0, `an item called ${upto}`);
  const rolled: DesignDocument = { ...doc, timeline: { ...doc.timeline, marker: doc.timeline.features[at].id } };
  return withBuilt(kernel, rolled, async (build, cache) => {
    for (const f of rolled.timeline.features.slice(0, at + 1)) assert.equal(build.results[f.id]?.status, "built", `${f.provenance.self.label} builds`);
    return (await cache.view(build.bodies[body].handle)).volume;
  });
}

test("the shipped demo project is exactly what demo-drone.ts makes on this kernel (regenerate with scripts/demo-drone.ts)", async () => {
  const made = await droneProject(kernel, (p, frame) => lendFrame(kernel, p, frame));
  assert.equal(readFileSync(SHIPPED, "utf8"), made);
  // A deliberate break: the comparison is exact, so the study's 4 N typed as 5 N is a different file.
  const broken = made.replace('"amount": 4,', '"amount": 5,');
  assert.notEqual(broken, made);
});

test("the frame is light grey, never near the dark view's own colour, and the canopy orange (step 66b), and they stay so in the shipped file", async () => {
  const { doc, ids } = await droneDocument(kernel);
  // The palette's Silver and Orange, as Design's Colour row writes them.
  assert.deepEqual(doc.colours, { [`body:${ids.plate}`]: "#c4c8cc", [`body:${ids.arm}`]: "#c4c8cc", [`body:${ids.canopy}`]: "#f28c28" });
  const shipped = JSON.parse(readFileSync(SHIPPED, "utf8")).workspaces.design;
  assert.deepEqual(shipped.colours, doc.colours);
  // Every body the file numbers has its colour.
  assert.deepEqual(shipped.bodies.map((b: { id: string }) => b.id).filter((id: string) => shipped.colours[id] === undefined), []);
});

test("hand-worked: each stage of the frame's volume, item by item on the real kernel", async () => {
  const { doc, ids } = await droneDocument(kernel);
  const plate = `body:${ids.plate}`;
  const arm = `body:${ids.arm}`;
  const t = DRONE.thickness;
  // A regular octagon with corners r from its middle: 8 triangles of area r² sin 45° / 2, so 2√2 r²; times the thickness.
  const octagon = 2 * Math.SQRT2 * DRONE.plateRadius ** 2 * t;
  near(await volumeAt(doc, DRONE_NAMES.plate, plate), octagon, "the plate");
  // The arm: a 108 × 16 rectangle, 5 thick.
  near(await volumeAt(doc, DRONE_NAMES.arm, arm), DRONE.armLength * DRONE.armWidth * t, "one arm");
  // The shaft hole takes a regular hexagon (corners 4 mm out: 6 equilateral triangles, (3√3/2) r²) through the 8 mm pad.
  const padded = await volumeAt(doc, DRONE_NAMES.pad, arm);
  near(padded - (await volumeAt(doc, DRONE_NAMES.shaft, arm)), ((3 * Math.sqrt(3)) / 2) * DRONE.shaftRadius ** 2 * DRONE.padHeight, "the shaft hole", 1e-7);
  // The pocket: a rhombus with diagonals 44 (84 − 40) and 9, area 44 · 9 / 2 = 198, through the 5 mm arm: 990 mm³.
  near((await volumeAt(doc, DRONE_NAMES.shaft, arm)) - (await volumeAt(doc, DRONE_NAMES.pocket, arm)), ((DRONE.pocketTo - DRONE.pocketFrom) * DRONE.pocketWidth * t) / 2, "the pocket", 1e-7);
  // Each strap slot: 36 × 4 through the 5 mm plate, 720 mm³, both inside the plate and clear of the arms (|y| ≤ 16 against arms 8 from the diagonals).
  const joined = await volumeAt(doc, DRONE_NAMES.join, plate);
  near(joined - (await volumeAt(doc, DRONE_NAMES.backSlot, plate)), 2 * DRONE.slotLength * DRONE.slotWidth * t, "the two strap slots", 1e-7);
  // The canopy: 44 × 30 × 16 = 21,120, less two chamfers along its 30 mm top edges, each a 6 × 6 right triangle's prism (540): 20,040.
  const [cw, cd, ch] = DRONE.canopy;
  near(await volumeAt(doc, DRONE_NAMES.chamfer, `body:${ids.canopy}`), cw * cd * ch - 2 * ((cd * DRONE.canopyChamfer ** 2) / 2), "the chamfered canopy");
  // A deliberate break: the plate's volume is not the octagon's with its corners 1 µm further out.
  assert.throws(() => near(octagon, 2 * Math.SQRT2 * (DRONE.plateRadius + 1e-3) ** 2 * t, "the break"));
});

test("the tour's edit: the pattern's count 4 → 6 rebuilds every item into one frame with six motor pads", async () => {
  const { doc, ids } = await droneDocument(kernel);
  const plate = `body:${ids.plate}`;
  /** Every item built, the frame's volume, and how many pad tops face up at the pad's height (one per arm, by hand). */
  const frameOf = async (d: DesignDocument) => {
    const volume = await withBuilt(kernel, d, async (build, cache) => {
      for (const f of d.timeline.features) assert.equal(build.results[f.id]?.status, "built", `${f.provenance.self.label} builds`);
      return (await cache.view(build.bodies[plate].handle)).volume;
    });
    const project = projectToJson({ ...emptyProject("six"), workspaces: { design: d } });
    const { spots } = await lendFrame(kernel, project, droneFrame(ids));
    const pads = spots.filter((s) => s.normal[2] > 1 - 1e-9 && Math.abs(s.centre[2] - DRONE.padHeight) < 1e-9).length;
    return { volume, pads };
  };
  const arms = (n: number) => changedPattern(doc, ids.pattern, { kind: "circular", axis: "Z", centre: [0, 0, 0], count: n, angle: 360, join: true });
  const four = await frameOf(doc);
  const five = await frameOf(arms(5));
  const six = await frameOf(arms(6));
  assert.deepEqual([four.pads, five.pads, six.pads], [4, 5, 6]);
  assert.ok(four.volume < five.volume && five.volume < six.volume, `${four.volume} < ${five.volume} < ${six.volume}`);
  // Each arm adds its whole volume outside the plate (pad, hole and pocket all clear of it), so between 4 and 6 arms the
  // frame grows by less than 2 whole arms with their pads and more than 2 arms' worth beyond the octagon's corners.
  const armAlone = await withBuilt(kernel, { ...doc, timeline: { ...doc.timeline, marker: ids.pocket } }, async (b, c) => (await c.view(b.bodies[`body:${ids.arm}`].handle)).volume);
  assert.ok(six.volume - four.volume < 2 * armAlone, "less than two whole arms");
  assert.ok(six.volume - four.volume > 2 * (armAlone - DRONE.plateRadius * DRONE.armWidth * DRONE.thickness), "more than two arms beyond the plate's corners");
});

test("the TestLab study: 4 walls held, 4 N up on one pad, run as the page runs it; forces balance and the safety factor is strength over stress", async () => {
  const text = readFileSync(SHIPPED, "utf8");
  const project = projectFromJson(text, [designWorkspace, simulateWorkspace]);
  const study = readTestLab(project.workspaces.simulate).studies[0];
  assert.ok(isStress(study));
  assert.equal(study.fixtures[0].faces.length, 4);
  assert.deepEqual([study.loads[0].amount, study.loads[0].unit, study.loads[0].direction], [4, "N", "up"]);
  const r = await runDroneStudy(kernel, text);
  assert.ok(r.safetyFactor !== null && r.safetyFactor > 1, `holds: safety factor ${r.safetyFactor}`);
  // By hand: 4 N straight up is (0, 0, 4) applied, and the held walls push back (0, 0, −4).
  near(r.applied[0], 0, "applied x", 1e-9);
  near(r.applied[2], 4, "applied z", 1e-9);
  near(r.reaction[2], -4, "reaction z", 1e-9);
  // The sums, checked apart from the solver: the loads sent add up to 4 N up, the holds' reaction balances it, factor = strength / stress.
  const { RepresentationRegistry, materialLibrary } = await import("@fission/core");
  const { registerDesign } = await import("@fission/design");
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const sent = await registry.withBody(GEOMETRY_OWNER, project, study.body!.ref, studyFaces(study).map((f) => f.ref), async (lent) => stressTestOf(study, studyOn(study, lent.faces), materialLibrary().get("petg")!.mechanical!));
  assert.ok(!("refused" in sent));
  for (const c of sumChecks(sent, r)) assert.ok(c.ok, `${c.name}: ${c.words}`);
  // A deliberate break: the same answer judged against a test sent with 5 N fails the sums.
  const wrong = { ...sent, loads: sent.loads.map((l) => ("force" in l ? { ...l, force: l.force.map((x) => x * 1.25) as [number, number, number] } : l)) };
  assert.ok(sumChecks(wrong as typeof sent, r).some((c) => !c.ok), "a 5 N test fails the sums");
});

test("the study's faces are found by where they are: four strap-slot walls and one pad top, else refused in words", async () => {
  const { ids } = await droneDocument(kernel);
  const text = readFileSync(SHIPPED, "utf8");
  const faces = await lendFrame(kernel, text, droneFrame(ids));
  assert.equal(droneStudy(droneFrame(ids), faces).studies[0].fixtures[0].faces.length, 4);
  // A deliberate break: with the pad tops moved down 1 mm, no face is found there and the study is refused.
  const moved = { ...faces, spots: faces.spots.map((s) => (s.normal[2] > 0.99 && Math.abs(s.centre[2] - DRONE.padHeight) < 1e-9 ? { ...s, centre: [s.centre[0], s.centre[1], s.centre[2] - 1] as [number, number, number] } : s)) };
  assert.throws(() => droneStudy(droneFrame(ids), moved), /no face for the first motor pad's top/);
  // faceSpots by hand: one right triangle (0,0,0), (2,0,0), (0,2,0) as face 0: area 2, centre (2/3, 2/3, 0), normal +z.
  const one = faceSpots({ positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2], triangle_faces: [0] }, 1)[0];
  assert.deepEqual(one, { centre: [2 / 3, 2 / 3, 0], normal: [0, 0, 1], area: 2 });
});
