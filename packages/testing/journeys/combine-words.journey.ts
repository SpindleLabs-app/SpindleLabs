// SL #677 item 5: the warning line under an Extrude Join that reaches
// nothing names the extrude's own new body the way the Bodies list does,
// the same on its first build as after a remount or a fresh open of the
// same file (it said "Extrude 1" first and "Body 3" after). On the real
// kernel, in the app around Design (design-app.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectFromJson, projectToJson } from "@fission/core";
import { addSketch, deleteItem, designWorkspace, drawRectangle, extrudeSketch, insertCombine, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { app } from "./design-app.ts";

/** The design as a saved project file reads it back. */
function throughFile(doc: DesignDocument): DesignDocument {
  const text = projectToJson({ ...emptyProject("words"), workspaces: { design: doc } });
  return projectFromJson(text, [designWorkspace]).workspaces.design as DesignDocument;
}

/**
 * Box 1 (4 mm cube) lifted to z 5..9 by Move 1, Box 2 the same at x 10..14
 * by Move 2, then a 2 x 2 square on the ground extruded 1 mm up (z 0..1)
 * set to Join Body 1 and Body 2. It touches neither, so the Join adds
 * nothing: Box 2 and the extrude's own block stay separate bodies.
 * Bodies by number: Box 1 is Body 1, Box 2 is Body 2, and the extrude's own
 * block is the next body made, Body 3.
 */
function design(): DesignDocument {
  let doc = partDocument("box", 4, 4, 4);
  doc = insertMove(doc, ["body:feature-1"], { ...NO_MOVE, z: 5 }).doc;
  const box2 = insertPreset(doc, "box", 4, 4, 4);
  doc = insertMove(box2.doc, [`body:${box2.id}`], { ...NO_MOVE, x: 10, z: 5 }).doc;
  const s = addSketch(doc);
  return extrudeSketch(drawRectangle(s.doc, s.id, [1, 1], [3, 3]).doc, s.id, 1, false, undefined, { operation: "join", bodies: ["body:feature-1", `body:${box2.id}`] }).doc;
}

test("an Extrude Join that reaches nothing names the bodies it missed, never its own block, on the first build, after a remount and opened fresh (SL #677 item 5)", async () => {
  const want = "Extrude 1 adds nothing: it doesn't reach Body 1 or Body 2.";
  const a = await app(design(), designWorkspace);
  assert.equal(a.warning(), want, "first build");
  await a.remount();
  assert.equal(a.warning(), want, "after a remount");
  const saved = throughFile(a.doc());
  await a.close();
  const b = await app(saved, designWorkspace);
  assert.equal(b.warning(), want, "opened fresh from the saved file");
  await b.close();
});

// ---- The Combine panel's words (SL #677 item 5) ----

setCombineShown(true);

/** Modify ▾ Combine, as a person opens it. */
async function openCombine(a: Awaited<ReturnType<typeof app>>) {
  a.$("#modify-menu")!.click();
  await a.settle();
  a.$("#modify-menu-combine")!.click();
  await a.settle();
}
const hint = (a: Awaited<ReturnType<typeof app>>) => (a.$("#combine-hint")!.hidden ? null : a.$("#combine-hint")!.textContent);

test("Combine with fewer than two bodies says it needs two, not to click a body that isn't there", async () => {
  // An empty design: a box made then deleted, so no body at all.
  const empty = await app(deleteItem(partDocument("box", 10, 10, 10), "feature-1"), designWorkspace);
  await openCombine(empty);
  assert.equal(hint(empty), "Combine needs two bodies: make them first with Insert or Extrude");
  await empty.close();
  // One box, picked as the target by opening Combine with it selected: nothing is left to be a tool.
  const one = await app(partDocument("box", 10, 10, 10), designWorkspace);
  one.selection.set([{ kind: "body", id: "body:feature-1" } as never]);
  await one.settle();
  await openCombine(one);
  assert.equal(hint(one), "Combine needs two bodies: add another with Insert or Extrude");
  await one.close();
  // Two boxes: the hint asks for the picks as before.
  const two = await app(insertPreset(partDocument("box", 10, 10, 10), "box", 5, 5, 5).doc, designWorkspace);
  await openCombine(two);
  assert.equal(hint(two), "Combine: click or tap the body to change");
  await two.close();
});

test("an edited Combine names a used-up tool by its item, and a deleted one by the name it had, never a number off the list or a raw id", async () => {
  // Box 1 40 x 30 x 20 at the origin, Box 2 a 10 mm cube moved to x 100..110: far apart.
  // Joined they stay two lumps (Fusion's way): the list shows Body 1 and Body 3 (Box 2's lump), no Body 2.
  let doc = partDocument("box", 40, 30, 20);
  const box2 = insertPreset(doc, "box", 10, 10, 10);
  doc = insertMove(box2.doc, [`body:${box2.id}`], { ...NO_MOVE, x: 100 }).doc;
  const c = insertCombine(doc, "body:feature-1", [`body:${box2.id}`], "join");
  const a = await app(c.doc, designWorkspace);
  await a.doubleClick(c.id);
  assert.equal(a.$("#combine-tools-names")!.textContent, "Box 2");
  const op = a.$("#combine-operation") as unknown as HTMLSelectElement;
  op.value = "cut";
  op.dispatchEvent(new a.window.Event("change") as never);
  await a.settle();
  a.$("#combine-ok")!.click();
  await a.settle();
  // The Cut removes nothing (Box 2 is 60 mm away), so OK asks first; the body it would delete is Box 2, which the list doesn't call Body 2.
  assert.equal(a.$("#cut-ask-go")!.textContent, "Delete Box 2");
  assert.doesNotMatch(a.$("#cut-ask-words")!.textContent!, /Body 2/);
  a.$("#cut-ask-cancel")!.click();
  await a.settle();
  await a.close();
  // Box 2 deleted: the Combine fails ("Box 2 was deleted…"), and its panel names the tool as it was.
  const b = await app(deleteItem(c.doc, box2.id), designWorkspace);
  await b.doubleClick(c.id);
  assert.equal(b.$("#combine-tools-names")!.textContent, "Box 2 (deleted)");
  await b.close();
});

// ---- Which body is which, and what OK did (the coordinator's calls on SL #677 item 5, 2026-11-12) ----

/** The tag beside Bodies row `node` ("body-2"), or null. */
const tagOf = (a: Awaited<ReturnType<typeof app>>, node: string) => {
  const row = a.$(`.tree-row[data-node="${node}"]`);
  return row?.parentElement?.querySelector(".combine-tag")?.textContent ?? null;
};

test("while Combine is open the Bodies rows say Target and Tool; after OK one line says what it did and that Undo puts it back", async () => {
  // Box 1 (10 mm cube) and Box 2 (5 mm cube) at the origin, overlapping: Body 1 and Body 2.
  const a = await app(insertPreset(partDocument("box", 10, 10, 10), "box", 5, 5, 5).doc, designWorkspace);
  await openCombine(a);
  assert.deepEqual([tagOf(a, "body-1"), tagOf(a, "body-2")], [null, null], "nothing picked, no tags");
  a.selection.set([{ kind: "body", id: "body:feature-1" } as never]);
  await a.settle();
  assert.deepEqual([tagOf(a, "body-1"), tagOf(a, "body-2")], ["Target", null], "Box 1 the target");
  a.selection.set([{ kind: "body", id: "body:feature-1" } as never, { kind: "body", id: "body:feature-2" } as never]);
  await a.settle();
  assert.deepEqual([tagOf(a, "body-1"), tagOf(a, "body-2")], ["Target", "Tool"], "Box 2 a tool");
  // The tag sits beside the row's words, not in them: the row still reads "Body 1".
  assert.equal(a.$('.tree-row[data-node="body-1"]')!.textContent!.trim(), "Body 1");
  // OK with Join, Keep tools off (the defaults): Box 2 joins Box 1 and is used up.
  a.$("#combine-ok")!.click();
  await a.settle();
  const done = a.$("#combine-done")!;
  assert.equal(done.hidden, false, "the line shows");
  assert.equal(done.textContent, "Combine 1: Body 2 joined to Body 1 and used up. Undo puts it back as it was.");
  assert.equal(done.getAttribute("role"), "status", "read out as it appears");
  assert.equal(a.window.document.querySelectorAll(".combine-tag").length, 0, "the panel shut, the tags go");
  await a.close();
});

// App bug hunt 11-18 D-8 (SL #820): the line after a Combine's OK says "Undo puts it back", so it must go as soon as that
// stops being true or the person moves on: another tool opened, the next step recorded, or Undo. It stayed its full 8 s.
test("the line after a Combine's OK goes when another tool opens, the next step is recorded, or Undo is pressed (SL #820 D-8)", async () => {
  // Box 1 (10 mm cube) and Box 2 (5 mm cube) overlapping at the origin; Combine: Box 2 joins Box 1 and is used up.
  const start = insertPreset(partDocument("box", 10, 10, 10), "box", 5, 5, 5).doc;
  const combined = async () => {
    const a = await app(start, designWorkspace);
    await openCombine(a);
    a.selection.set([{ kind: "body", id: "body:feature-1" } as never, { kind: "body", id: "body:feature-2" } as never]);
    await a.settle();
    a.$("#combine-ok")!.click();
    await a.settle();
    assert.equal(a.$("#combine-done")!.hidden, false, "the line shows after OK");
    return a;
  };
  const shown = (a: Awaited<ReturnType<typeof app>>) => {
    const done = a.$("#combine-done");
    return done !== null && !done.hidden;
  };

  // Another tool opened: Move.
  const a = await combined();
  a.$("#move")!.click();
  await a.settle();
  assert.equal(a.$("#move-panel")!.hidden, false, "Move opened");
  assert.equal(shown(a), false, "Move opened: the Combine's line is gone");
  await a.close();

  // The next step recorded: the joined body duplicated (Ctrl+D), so Undo would now take back the copy, not the Combine.
  const b = await combined();
  b.selection.set([{ kind: "body", id: "body:feature-1" } as never]);
  await b.settle();
  const before = b.doc();
  await b.key("duplicate-bodies");
  assert.notEqual(b.doc(), before, "the copy was recorded");
  assert.equal(shown(b), false, "a later step: the Combine's line is gone");
  await b.close();

  // Undo: the Combine is taken back, so the line about it goes.
  const c = await combined();
  await c.undo();
  assert.equal(shown(c), false, "Undo: the Combine's line is gone");
  await c.close();
});
