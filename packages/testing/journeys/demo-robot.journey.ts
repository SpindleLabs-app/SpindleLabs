// Insert ▾'s Robot arm (src/demo-robot.ts) on the real kernel: the shipped file is exactly what the code makes today,
// every item builds, every body's mesh is closed with the kernel's volume, seven volumes worked by hand agree, and no
// body is pushed into another; each check also shown failing on a deliberately broken input.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BodyView } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";
import { GROUP_COLOURS, groupColour, paintGroups, robotDesign, robotProject } from "../src/demo-robot.ts";
import { checkRobot, clashes, closedMesh, meshVolume, uncoloured } from "../src/robot-checks.ts";

const SHIPPED = new URL("../../../workspaces/design/src/samples/robot-arm.spindle", import.meta.url);

test("the robot arm: shipped file is what the code makes, and every check passes", async () => {
  const { builder: b, groups } = await robotDesign(nodeKernel());
  try {
    const { failures, lines } = await checkRobot(b);
    assert.deepEqual(failures, []);
    assert.ok(lines.includes("no body pushed into another"));
    assert.ok(lines.includes("every body coloured"));
    assert.equal(lines.filter((l) => l.startsWith("hand-worked")).length, 7);
    assert.equal(readFileSync(SHIPPED, "utf8"), await robotProject(b), "regenerate with scripts/demo-robot.ts");

    // Deliberate breaks, each on the arm's own bodies.
    const views = (await b.views()) as Record<string, BodyView>;
    const ids = Object.keys(views);
    const one = views[ids[0]];
    assert.match(closedMesh({ ...one.mesh, indices: one.mesh.indices.slice(3) }) ?? "", /no twin/, "a triangle taken out");
    assert.match(closedMesh({ ...one.mesh, indices: [one.mesh.indices[1], one.mesh.indices[0], ...one.mesh.indices.slice(2)] }) ?? "", /used 2 times/, "a triangle turned round");
    // Scaled by 1.02 the mesh holds 1.02³ ≈ 1.061 of the volume, past the 1% the check allows.
    const scaled = meshVolume({ ...one.mesh, positions: one.mesh.positions.map((x) => x * 1.02) }) / one.volume;
    assert.ok(Math.abs(scaled - 1.061208) < 1e-3, String(scaled));
    // The wrist drum pushed 5 mm into its yoke cheek is found; 0.3 mm (under the 0.5 mm the check allows) is not.
    const label = (id: string) => b.doc.timeline.features.find((f) => f.id === id.slice(5).split("/")[0])?.provenance.self.label;
    const drum = ids.find((id) => label(id) === "Wrist pitch drum")!;
    const shifted = (dy: number) => ({ ...views[drum], mesh: { ...views[drum].mesh, positions: views[drum].mesh.positions.map((x, i) => (i % 3 === 1 ? x + dy : x)) }, bounds: views[drum].bounds.map((c) => [c[0], c[1] + dy, c[2]]) as BodyView["bounds"] });
    const deep = clashes({ ...views, [drum]: shifted(-5) }, 0.5);
    assert.ok(deep.some((h) => h.a === drum && Math.abs(h.deepest - 5) < 0.05), JSON.stringify(deep.map((h) => [label(h.a), label(h.b), h.deepest])));
    assert.deepEqual(clashes({ ...views, [drum]: shifted(-0.3) }, 0.5), []);

    // Colours (step 66b), as Ben asked for them: an orange body on a black plinth, yellow stripes, a red and white sign.
    const colourOf = (group: string, k = 0) => b.doc.colours?.[groups[group][k]];
    assert.equal(colourOf("Plinth (black)"), "#2b2b2e");
    assert.equal(colourOf("Hazard stripes (yellow)", 0), "#f6cf16");
    assert.equal(colourOf("Hazard stripes (yellow)", 23), "#f6cf16", "the 24th stripe, a pattern copy, coloured too");
    assert.equal(colourOf("Turntable (orange)"), "#f28c28");
    assert.equal(colourOf("Sign header (red)"), "#d7263d");
    assert.equal(colourOf("DANGER lettering (white)"), "#f4f4f2");
    assert.equal(colourOf("Fingers (steel)"), "#c4c8cc");
    assert.equal(groups["Hazard stripes (yellow)"].length, 24);
    // Every group's word is one the map knows; a name with none, or an unknown one, is refused.
    for (const g of Object.keys(groups)) assert.ok(Object.values(GROUP_COLOURS).includes(groupColour(g)), g);
    assert.throws(() => groupColour("Plinth"), /names no known colour/);
    assert.throws(() => groupColour("Plinth (blak)"), /names no known colour/);
    // Deliberate breaks: a body left out is found; a group naming an id that is no body is refused by Design's own edit.
    const plinth = groups["Plinth (black)"][0];
    const { [plinth]: _gone, ...missing } = b.doc.colours ?? {};
    assert.deepEqual(uncoloured(missing, ids), [plinth]);
    assert.deepEqual(uncoloured(b.doc.colours, ids), []);
    assert.throws(() => paintGroups(b.doc, { "Ghost (red)": ["body:feature-99999"] }), /no item feature-99999/);
  } finally {
    await b.done();
  }
});
