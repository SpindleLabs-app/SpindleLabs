// A projected edge deleted beside a Point of the sketch's own, on the real workspace and kernel: the point stays, the
// project opens again, and Undo and Redo go both ways (lost work hunt 2026-12-22, L4-1: the point went with the edge
// unsaid, and with the point on the box's corner the saved project was refused and Redo threw).
// Box 40 × 30 × 20 with its corner at the origin, so (40, 30) is a corner of its bottom and (70, 50) is off it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { designWorkspace, partDocument, type DesignDocument } from "@fission/design";
import { emptyProject, projectFromJson, projectToJson } from "@fission/core";
import { app } from "./design-app.ts";

const reopened = (doc: DesignDocument) => projectFromJson(projectToJson({ ...emptyProject("Lone point"), workspaces: { design: doc } }), [designWorkspace]).workspaces.design;

for (const [name, at, pins] of [["on the box's corner", [40, 30], 1], ["off the box", [70, 50], 0]] as const) {
  test(`a Point ${name}, a projected edge deleted: the point stays, the project opens, Undo and Redo work`, async () => {
    const a = await app(partDocument("box", 40, 30, 20));
    try {
      const sketch = () => a.doc().sketches[0];
      const tool = async (t: string) => {
        const button = a.$(`#sketch-tool-${t}`);
        if (button) button.click();
        else {
          a.$("#sketch-create")!.click();
          a.$(`#sketch-menu-${t}`)!.click();
        }
        await a.settle();
      };
      a.$("#create-sketch")!.click();
      await a.settle();
      await a.pick({ plane: "XY" } as never);
      await tool("point");
      await a.click(at[0], at[1]);
      const { points: drawn, pins: pinned } = sketch();
      assert.deepEqual(drawn.map((p) => [p.x, p.y]), [at]);
      assert.equal(pinned?.length ?? 0, pins);
      await tool("project");
      for (let edge = 0; edge < 12 && sketch().curves.length === 0; edge++) await a.click(0, 15, { edge });
      const line = sketch().curves[0];
      assert.ok(line?.kind === "line", "an edge is projected");
      const projected = a.doc();
      await tool("select");
      const end = (id: string) => sketch().points.find((p) => p.id === id)!;
      await a.click((end(line.start).x + end(line.end).x) / 2, (end(line.start).y + end(line.end).y) / 2);
      a.press("delete-selection");
      await a.settle();
      const check = (when: string) => {
        assert.deepEqual(sketch().curves, [], when);
        assert.deepEqual(sketch().points, drawn, when);
        assert.deepEqual(sketch().pins, pinned, when);
        assert.deepEqual(reopened(a.doc()), a.doc(), when);
      };
      check("deleted");
      await a.finish();
      check("finished");
      await a.undo();
      assert.deepEqual(a.doc().sketches, projected.sketches, "Undo brings the edge back");
      await a.redo();
      check("redone");
    } finally {
      await a.close();
    }
  });
}
