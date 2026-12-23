// Lost-work hunt 2026-12-22, round 2 (private bug-reports #79, M6-5 and M6-6): a change the assistant made, undone by
// the app itself. (1) An Edit feature panel left open while the change was accepted still held the old sizes, and its OK
// wrote them back though nothing was typed. (2) A sketch whose face the accepted change took away was settled into the
// undo step before the change's own, so one Undo after a quick second action put the sketch where it was first drawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptCommands } from "@fission/ai";
import { partDocument } from "@fission/design";
import type { DisplayMesh } from "@fission/core";
import { app } from "./design-app.ts";

type App = Awaited<ReturnType<typeof app>>;
const accept = (a: App, label: string, command: Record<string, unknown>) => acceptCommands(a.history, label, [command as never], (c) => void a.command(c));
const size = (a: App) => a.doc().timeline.features[0].intent.parameters;
const turns = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

for (const shape of ["box", "cylinder"] as const)
  test(`an accepted change of size closes the Edit feature panel open on the ${shape}, so its OK can't write the old size back`, async () => {
    const a = await app(partDocument(shape, 40, 30, 20));
    try {
      const was = structuredClone(size(a));
      await a.menu("feature-1", "edit");
      assert.ok(a.$("#feature-edit-ok")!.closest("[hidden]") === null, "the panel is open");
      accept(a, "resized", { op: "set_part", shape, width: 90 });
      await a.settle();
      const made = structuredClone(size(a));
      assert.notDeepEqual(made, was, "the change landed");
      const ok = a.$("#feature-edit-ok");
      assert.ok(ok === null || ok.closest("[hidden]") !== null, "the panel, which held the old size, is closed");
      assert.deepEqual(size(a), made);
      assert.equal(a.history.undoLabel(), "AI: resized");
    } finally {
      await a.close();
    }
  });

// By hand: a box 40 wide has its right face at x = 40, and a circle is drawn on it. The box widened to 60 takes the
// sketch to x = 60. A cylinder has no such face, so the sketch stays where it last was: x = 60, never back at 40.
test("one Undo after an accepted change and a quick second action leaves a sketch that lost its face where it last was", async () => {
  const a = await app(partDocument("box", 40, 30, 20));
  try {
    const at40 = (m: DisplayMesh) => {
      const all = new Map<number, boolean>();
      m.triangle_faces.forEach((f, t) => all.set(f, (all.get(f) ?? true) && [0, 1, 2].every((k) => m.positions[3 * m.indices[3 * t + k]] === 40)));
      return [...all].find(([, on]) => on)![0];
    };
    const origins = () => a.drawings().filter((d) => !d.editing).map((d) => [...d.plane.origin][0]);
    a.$("#create-sketch")!.click();
    await a.settle();
    await a.pick({ face: at40(a.mesh()!) });
    await a.key("sketch-circle");
    await a.click(15, 10);
    await a.click(18, 10);
    await a.finish();
    await a.menu("feature-1", "edit");
    (a.$("#edit-width") as HTMLInputElement).value = "60";
    a.$("#feature-edit-ok")!.click();
    await a.settle();
    assert.deepEqual(origins(), [60]);
    a.hold();
    accept(a, "made it a cylinder", { op: "set_part", shape: "cylinder" });
    await turns();
    ([...a.window.document.querySelectorAll("[data-eye]")] as unknown as HTMLElement[]).find((e) => e.dataset.eye === "origin-xy")!.click();
    await turns();
    await a.release();
    await a.settle();
    assert.deepEqual(origins(), [60], "with both");
    a.pressUndo();
    await a.presses();
    await a.settle();
    assert.equal(a.history.undoLabel(), "AI: made it a cylinder", "the eye undone, the change still made");
    assert.deepEqual(origins(), [60], "one Undo");
    assert.notEqual((a.doc().sketches[0] as { face?: { held?: unknown } }).face?.held, undefined, "and the design holds the place");
  } finally {
    await a.close();
  }
});
