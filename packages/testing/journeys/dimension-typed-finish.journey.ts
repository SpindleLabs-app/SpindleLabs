// A dimension's size typed, no Enter, then Finish Sketch, another tool or a click on empty space: the size is taken as
// Enter takes it (app-wide hunt 2026-12-22, A1-2: the live view showed the new size, then Finish Sketch put the old one
// back without a word).
// The design: Box 40 × 30 × 20 (24,000 mm³) and, apart at x = 100, a circle of radius 5 extruded 10 mm. Diameter typed
// 30: radius 15, so 24,000 + π · 15² · 10 = 31,068.58 mm³ by hand; radius 5 is 24,785.40 mm³ (the drawn mesh's
// volume is within 0.1 % of these).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addSketch, drawCircle, extrudeSketch, partDocument, type DesignDocument } from "@fission/design";
import { startUnits } from "@fission/ui";
import { app } from "./design-app.ts";

const s = addSketch(partDocument("box", 40, 30, 20));
const c = drawCircle(s.doc, s.id, [100, 0], 5);
const e = extrudeSketch(c.doc, s.id, 10);
const V = (r: number) => 24000 + Math.PI * r * r * 10;
/** The volume shown is the drawn mesh's: its circle is a polygon a little inside, so within 0.1 % (15 vs 5 is 25 %). */
const near = (v: number, r: number) => Math.abs(v - V(r)) / V(r) < 1e-3;
const radius = (d: DesignDocument) => {
  const q = d.sketches[0].curves[0];
  return q.kind === "circle" ? q.radius : NaN;
};

async function typedDiameter(text: string) {
  const a = await app(e.doc);
  await a.doubleClick(s.id);
  a.$("#sketch-tool-dimension")!.click();
  await a.settle();
  await a.click(105, 0); // on the circle
  const box = a.$("#typed-diameter") as HTMLInputElement;
  assert.ok(box, "the diameter box is open");
  box.value = text;
  box.dispatchEvent(new (a.window as unknown as typeof globalThis).Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 250));
  await a.settle();
  return { a, box };
}
const settled = async (a: Awaited<ReturnType<typeof app>>) => {
  await a.settle();
  await new Promise((r) => setTimeout(r, 100));
  await a.settle();
};

for (const how of ["Enter (control)", "Finish Sketch", "another tool", "a click on empty space"] as const) {
  test(`diameter 30 typed, then ${how}: radius 15, one dimension, volume 31,068.58 mm³`, async () => {
    const { a, box } = await typedDiameter("30");
    try {
      if (how === "Enter (control)") box.dispatchEvent(new (a.window as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      if (how === "Finish Sketch") a.$("#finish-sketch")!.click();
      if (how === "another tool") a.$("#sketch-tool-line")!.click();
      if (how === "a click on empty space") await a.click(60, 60);
      await settled(a);
      assert.equal(radius(a.doc()), 15);
      assert.equal(a.doc().sketches[0].constraints.length, 1);
      assert.equal(a.sketching(), how !== "Finish Sketch", how === "Finish Sketch" ? "the sketch closed" : "still in the sketch");
      if (how === "another tool") assert.equal(a.$("#sketch-tool-line")!.getAttribute("aria-pressed"), "true", "the Line tool chosen");
      if (how === "Finish Sketch") assert.ok(near(a.volume(), 15), `volume ${a.volume()} is ${V(15)}`);
    } finally {
      await a.close();
    }
  });
}

test("nothing typed (the box shows the size as drawn), then Finish Sketch: the sketch closes as it was, no dimension added (control)", async () => {
  const a = await app(e.doc);
  try {
    await a.doubleClick(s.id);
    a.$("#sketch-tool-dimension")!.click();
    await a.settle();
    await a.click(105, 0);
    a.$("#finish-sketch")!.click();
    await settled(a);
    assert.equal(a.sketching(), false);
    assert.equal(radius(a.doc()), 5);
    assert.equal(a.doc().sketches[0].constraints.length, 0);
    assert.ok(near(a.volume(), 5), `volume ${a.volume()} is ${V(5)}`);
  } finally {
    await a.close();
  }
});


for (const how of ["Finish Sketch", "another tool"] as const) {
  test(`text that is no size typed ("1/2"), then ${how}: the sketch stays open with the reason, and Escape in the box lets it go (private bug-reports #62, L4-4)`, async () => {
    const { a, box } = await typedDiameter("1/2");
    try {
      const press = () => a.$(how === "Finish Sketch" ? "#finish-sketch" : "#sketch-tool-line")!.click();
      press();
      await settled(a);
      assert.equal(a.sketching(), true);
      assert.equal(box.value, "1/2", "what was typed is still there");
      assert.match(a.$("#sketch-grid-error")?.textContent ?? "", /"1\/2" is not a size/);
      assert.equal(radius(a.doc()), 5);
      box.dispatchEvent(new (a.window as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      press();
      await settled(a);
      assert.equal(how === "Finish Sketch" ? !a.sketching() : a.$("#sketch-tool-line")!.getAttribute("aria-pressed") === "true", true);
    } finally {
      await a.close();
    }
  });
}

test("diameter 30 typed for one circle, then another dimension's number tapped: the 30 is kept, then that dimension's box opens (private bug-reports #62, L4-4)", async () => {
  const two = drawCircle(e.doc, s.id, [150, 0], 4);
  const a = await app(two.doc);
  const Win = a.window as unknown as typeof globalThis;
  const { Element } = globalThis;
  globalThis.Element = Win.Element; // the page's own, as in a browser: the label's click reads what was clicked
  try {
    await a.doubleClick(s.id);
    a.$("#sketch-tool-dimension")!.click();
    await a.settle();
    const type = (text: string) => {
      const box = a.$("#typed-diameter") as HTMLInputElement;
      box.value = text;
      box.dispatchEvent(new Win.Event("input", { bubbles: true }));
      return box;
    };
    await a.click(154, 0);
    type("9").dispatchEvent(new Win.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settled(a);
    await a.click(105, 0);
    type("30");
    // The number's label is the viewport's own element, which these journeys' stand-in view doesn't draw: made here with its class and id.
    const label = a.window.document.createElement("div");
    label.className = "sketch-label";
    label.dataset.dimension = a.doc().sketches[0].constraints[0].id;
    a.$("#typed-entry")!.parentElement!.append(label as never);
    label.dispatchEvent(new Win.MouseEvent("click", { bubbles: true }) as never);
    await settled(a);
    // 9 across is radius 4.5; 30 across is radius 15.
    assert.deepEqual(a.doc().sketches[0].curves.map((q) => q.kind === "circle" && q.radius), [15, 4.5]);
    assert.equal(a.doc().sketches[0].constraints.length, 2);
    assert.equal((a.$("#typed-entry") as HTMLElement).hidden, false, "the tapped dimension's box is open");
  } finally {
    globalThis.Element = Element;
    await a.close();
  }
});

// Quick-press work 22 Dec 2026 (private bug-reports #62): the size typed still applied after a look at another workspace,
// but its box had come back empty.
test("diameter 30 typed, another workspace opened and left: the box still shows 30, and Enter takes it", async () => {
  const { a, box } = await typedDiameter("30");
  try {
    await a.away();
    await settled(a);
    const back = a.$("#typed-diameter") as HTMLInputElement;
    assert.equal(back.closest("[hidden]"), null, "the box is on screen again");
    assert.equal(back.value, "30");
    assert.equal(radius(a.doc()), 5, "nothing taken yet");
    box.dispatchEvent(new (a.window as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settled(a);
    assert.equal(radius(a.doc()), 15);
  } finally {
    await a.close();
  }
});

test("a size typed in mm, then the unit changed in another workspace: the box comes back with the same size in inches", async () => {
  const { a } = await typedDiameter("25.4");
  /** The page put in `unit`, as Settings does. */
  const choose = (unit: "mm" | "in") => void startUnits(a.window.document as unknown as Document, { get: () => unit, set: () => {} } as never);
  try {
    await a.away(() => choose("in"));
    await settled(a);
    assert.equal((a.$("#typed-diameter") as HTMLInputElement).value, "1", "25.4 mm is 1 in");
  } finally {
    choose("mm");
    await a.close();
  }
});
