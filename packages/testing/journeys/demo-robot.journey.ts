// Insert ▾'s Robot arm (src/demo-robot.ts) on the real kernel: the shipped file is exactly what the code makes today,
// every item builds, every body's mesh is closed with the kernel's volume, seven volumes worked by hand agree, and no
// body is pushed into another; each check also shown failing on a deliberately broken input.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BodyView } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";
import { robotDesign, robotProject } from "../src/demo-robot.ts";
import { checkRobot, clashes, closedMesh, meshVolume } from "../src/robot-checks.ts";

const SHIPPED = new URL("../../../workspaces/design/src/samples/robot-arm.spindle", import.meta.url);

test("the robot arm: shipped file is what the code makes, and every check passes", async () => {
  const { builder: b } = await robotDesign(nodeKernel());
  try {
    const { failures, lines } = await checkRobot(b);
    assert.deepEqual(failures, []);
    assert.ok(lines.includes("no body pushed into another"));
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
  } finally {
    await b.done();
  }
});
