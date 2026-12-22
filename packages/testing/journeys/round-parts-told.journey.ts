// TestLab says at the start that a part with a round face can't be tested yet (round-faces.ts), and must never say it of
// one Run would take: every ready-made shape, as drawn, turned and far from the origin, on the real kernel's own meshes.
// Round by hand: the cylinder, the sphere, the slot (two half-round ends) and the plate for its two holes; the L-bracket has none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertMove, insertPreset, NO_MOVE, partDocument } from "@fission/design";
import { hasRoundFaces } from "../../../workspaces/simulate/src/round-faces.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { kernel } from "./design-app.ts";

const ROUND: Record<string, boolean> = { box: false, star: false, cylinder: true, sphere: true, slot: true, plate: true, "l-bracket": false };

test("each ready-made shape is told round or flat as it is, turned any way and 5 m out too", async () => {
  for (const [kind, round] of Object.entries(ROUND))
    for (const by of [NO_MOVE, { ...NO_MOVE, turnX: 33.3, turnY: -71.9, turnZ: 12.7 }, { ...NO_MOVE, x: 5000, y: -3000, turnZ: 41 }]) {
      const first = insertPreset(partDocument("box", 1, 1, 1), kind as never, 40, 30, 20);
      const cache = new BodyCache(kernel);
      const build = await rebuildTimeline(insertMove(first.doc, [`body:${first.id}`], by).doc, cache, kernel);
      const meshes = await Promise.all(Object.values(build.bodies).map(async (b) => (await cache.view(b.handle)).mesh));
      assert.equal(meshes.length, 2, kind);
      assert.equal(hasRoundFaces(meshes[0]), false, "the 1 mm box beside it");
      assert.equal(hasRoundFaces(meshes[1]), round, `${kind} ${JSON.stringify(by)}`);
      await cache.close();
    }
});
