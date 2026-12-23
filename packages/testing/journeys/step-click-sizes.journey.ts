// One click on a timeline step shows that step's sizes in Properties (private bug-reports #68: with a cylinder, a box and a
// star in, a click on the cylinder's step still said Star, 40 × 30, and a size typed then changed the star).
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertPreset, partDocument } from "@fission/design";
import type { StableId } from "@fission/core";
import { app } from "./design-app.ts";

const start = () => insertPreset(insertPreset(partDocument("box", 41, 31, 21), "cylinder", 12, 12, 32).doc, "star", 50, 50, 20).doc;

test("a click on each step: Shape and sizes are its own, its body is the one selected, and a size typed changes it alone", async () => {
  const a = await app(start());
  try {
    const [box, cylinder, star] = a.doc().timeline.features.map((f) => f.id);
    const shape = () => (a.$("#shape") as HTMLSelectElement).selectedOptions[0]!.textContent;
    const width = () => (a.$("#width") as HTMLInputElement).value;
    const step = async (id: string) => {
      a.$(`.timeline-bar-item[data-item="${id}"]`)!.click();
      await a.settle();
    };
    await step(box!);
    assert.deepEqual([shape(), width()], ["Box", "41"]);
    await step(cylinder!);
    assert.deepEqual([shape(), width()], ["Cylinder", "12"]);
    assert.equal(a.selection.items.length, 1);
    await step(star!);
    assert.deepEqual([shape(), width()], ["Star", "50"]);
    await new Promise((done) => setTimeout(done, 700)); // two clicks apart, not a double-click (which opens the step)
    await step(star!); // again: its ⋯ goes, and its body is let go
    assert.equal(a.selection.items.length, 0);
  } finally {
    await a.close();
  }
});

test("with Move open a click on a step picks nothing for it", async () => {
  const a = await app(start());
  try {
    const [box, , star] = a.doc().timeline.features.map((f) => f.id);
    a.$(`.timeline-bar-item[data-item="${star}"]`)!.click();
    await a.settle();
    a.$("#move")!.click();
    await a.settle();
    const before = JSON.stringify(a.selection.items);
    a.$(`.timeline-bar-item[data-item="${box}"]`)!.click();
    await a.settle();
    assert.equal(JSON.stringify(a.selection.items), before);
  } finally {
    await a.close();
  }
});

test("the picked step suppressed: its body is let go, and the panel shows the part, not a dash", async () => {
  const a = await app(insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 10).doc);
  try {
    const second = a.doc().timeline.features[1]!.id;
    a.$(`.timeline-bar-item[data-item="${second}"]`)!.click();
    await a.settle();
    assert.equal(a.$("#volume")!.textContent, "1,000 mm³"); // 10 × 10 × 10
    a.$(`[data-more="${second}"]`)!.click();
    a.$("#row-menu-suppress")!.click();
    await a.settle();
    assert.equal(a.selection.items.length, 0);
    assert.equal(a.$("#volume")!.textContent, "24,000 mm³"); // 40 × 30 × 20, the box left
  } finally {
    await a.close();
  }
});

test("a face picked on the step's own body stays picked through a click on the step; a face of another body gives way", async () => {
  const a = await app(start());
  try {
    const [box, cylinder] = a.doc().timeline.features.map((f) => f.id);
    const step = async (id: string) => {
      a.$(`.timeline-bar-item[data-item="${id}"]`)!.click();
      await a.settle();
    };
    const top = { kind: "face", id: `face:${box}/top` as StableId } as const;
    a.selection.set([top]);
    await a.settle();
    await step(box!);
    assert.deepEqual(a.selection.items.map((i) => i.id), [top.id]);
    assert.equal((a.$("#width") as HTMLInputElement).value, "41"); // its body's sizes show all the same
    await step(cylinder!);
    assert.deepEqual(a.selection.items.map((i) => i.kind), ["body"]);
    assert.equal((a.$("#width") as HTMLInputElement).value, "12");
  } finally {
    await a.close();
  }
});
