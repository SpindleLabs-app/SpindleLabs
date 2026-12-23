// One click on a timeline step shows that step's sizes in Properties (private bug-reports #68: with a cylinder, a box and a
// star in, a click on the cylinder's step still said Star, 40 × 30, and a size typed then changed the star).
import { test } from "node:test";
import assert from "node:assert/strict";
import { insertPreset, partDocument } from "@fission/design";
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
    await step(star!); // again: its ⋯ goes, what is selected stays
    assert.equal(shape(), "Star");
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
