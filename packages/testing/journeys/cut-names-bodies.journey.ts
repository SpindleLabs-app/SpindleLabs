// A Cut through all from a sketch on a body's face, with a second body beyond that face (beginner run, 22 Dec 2026): it
// went away from the part it was drawn on and, asked by OK, said "The cut removes nothing" while it cut the other body.
// Now Through everything starts into the face's own body, and a Cut that reaches some of the bodies ticked says which it cuts
// and which it doesn't, in OK's question and on the timeline row. In the Design app as the shell runs it
// (design-app.ts), on the real kernel; volumes worked by hand. Browser check: apps/fission/e2e/cut-names-bodies.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, addSketch, drawnFrame, drawRectangle, facePlane, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { app, close, kernel, pickEnd } from "./design-app.ts";

setCombineShown(true); // the Operation row shows only with Combine shown (`?combine`)

type App = Awaited<ReturnType<typeof app>>;

/**
 * Body 1: a 40 × 30 × 20 box, z 0..20. With `two`, Body 2: the same moved up to z 30..50. Sketch 1 on Body 1's `face`,
 * the square x 10..14, y 10..14 (16 mm²; the bottom face's sketch reads the world's x and y too).
 */
function design(two: boolean, face: "top" | "bottom" | "XY" = "top"): DesignDocument {
  let doc = partDocument("box", 40, 30, 20);
  if (two) {
    const b = insertPreset(doc, "box", 40, 30, 20);
    doc = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, z: 30 }).doc;
  }
  const s =
    face === "XY"
      ? addSketch(doc)
      : addFaceSketch(doc, { plane: facePlane("feature-1", face), feature: "feature-1" }, face === "top" ? drawnFrame([0, 0, 1], [20, 15, 20]) : drawnFrame([0, 0, -1], [20, 15, 0]));
  return drawRectangle(s.doc, s.id, [10, 10], [14, 14]).doc;
}

const all = (a: App, sel: string) => [...a.window.document.querySelectorAll(sel)] as unknown as HTMLElement[];
const ticked = (a: App) => all(a, "#extrude-bodies input[type=checkbox]").map((e) => `${e.parentElement!.textContent!.trim()}:${(e as HTMLInputElement).checked}`);
async function press(a: App, sel: string) {
  a.$(sel)!.click();
  await a.settle();
}
async function type(a: App, text: string) {
  const box = a.$("#extrude-distance") as HTMLInputElement;
  box.value = text;
  box.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
  await a.settle();
}
async function choose(a: App, operation: string) {
  (a.$(`#extrude-operation input[value="${operation}"]`) as HTMLElement).click();
  await a.settle();
}

/** An end chosen in an Ends list, which must offer it. */
const end = async (a: App, list: string, how: string) => {
  assert.ok(pickEnd(a, list, how), `${how} is offered in ${list}`);
  await a.settle();
};

/** Extrude opened on Sketch 1 (the newest, chosen by itself), `typed` in its distance when given, Cut, then Through all. */
async function throughCut(a: App, typed?: string) {
  await press(a, "#extrude");
  if (typed !== undefined) await type(a, typed);
  await choose(a, "cut");
  await end(a, "#extrude-ends", "through");
}

const asked = (a: App) => ({ open: (a.$("#cut-ask") as HTMLDialogElement).open, heading: a.$("#cut-ask-heading")!.textContent, words: a.$("#cut-ask-words")!.textContent, go: a.$("#cut-ask-go")!.textContent });
const volume = (a: App, want: number) => assert.ok(close(a.volume(), want), `${a.volume()} mm³, want ${want}`);

for (const face of ["top", "bottom"] as const)
  for (const typed of [undefined, "5", "-5"])
    test(`Through all on a sketch on the ${face} face goes into the part, ${typed === undefined ? "with nothing typed" : `with ${typed} typed`}`, async () => {
      const a = await app(design(false, face));
      await throughCut(a, typed);
      assert.equal(a.$("#extrude-error")!.textContent, "", "no 'no body lies ahead of its sketch'");
      assert.deepEqual(ticked(a), ["Body 1:true"]);
      await press(a, "#extrude-ok");
      assert.equal(asked(a).open, false, "it cuts, so nothing is asked");
      // Right through 20 mm: 24,000 − 16 × 20 = 23,680 mm³.
      volume(a, 23_680);
      assert.ok(await a.close());
    });

test("with another body beyond the face, Through all still goes into the face's own body and leaves the other alone", async () => {
  const a = await app(design(true));
  await throughCut(a);
  assert.deepEqual(ticked(a), ["Body 1:true"], "Body 2 is the other way");
  await press(a, "#extrude-ok");
  assert.equal(asked(a).open, false);
  volume(a, 23_680 + 24_000);
  assert.ok(await a.close());
});

test("a face picked with no sketch drawn goes into its body too", async () => {
  // Body 1, the box z 0..20; Body 2, a 10 mm cube on it, z 20..30. The cube's top face picked, Cut through all: down
  // through both, 30 mm and 1 mm past, so the preview is 10 × 10 × 31 = 3,100 mm³ (up, it would reach neither).
  const b = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 10);
  const a = await app(insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x: 5, y: 5, z: 20 }).doc);
  await press(a, "#extrude");
  await a.extrudePointer({ kind: "pick", profile: String(facePlane(b.id, "top")) });
  await choose(a, "cut");
  await end(a, "#extrude-ends", "through");
  assert.equal(a.$("#extrude-error")!.textContent, "");
  assert.ok(close(Number(a.$("#extrude-panel")!.dataset.previewVolume), 3_100), a.$("#extrude-panel")!.dataset.previewVolume);
  assert.ok(await a.close());
});

test("a sketch on a plane is on no body, so Through all keeps the way it had", async () => {
  // On XY (z = 0) under Body 1 (z 0..20): up, as the distance's sign says, right through it.
  const a = await app(design(false, "XY"));
  await throughCut(a);
  await press(a, "#extrude-ok");
  volume(a, 23_680);
  assert.ok(await a.close());
});

test("a Cut that reaches Body 2 but not Body 1 says so: in the question, on its button and on the row", async () => {
  const a = await app(design(true));
  await throughCut(a);
  // Turned out of Body 1 by the person's own choice: up through Body 2.
  if (!(a.$("#extrude-distance") as HTMLInputElement).value.startsWith("-")) assert.fail("Through all didn't start into Body 1");
  await press(a, "#extrude-flip");
  assert.deepEqual(ticked(a), ["Body 1:true", "Body 2:true"], "it touches Body 1's top, so both are listed");
  await press(a, "#extrude-ok");
  assert.deepEqual(asked(a), {
    open: true,
    heading: "This cuts Body 2, not Body 1",
    words: "Extrude 1 doesn't reach Body 1, so only Body 2 is cut. Cut Body 2 anyway, or cancel and change it: Flip turns it round.",
    go: "Cut Body 2",
  });
  // Cancel records nothing: both boxes whole.
  await press(a, "#cut-ask-cancel");
  volume(a, 48_000);
  await press(a, "#extrude-ok");
  await press(a, "#cut-ask-go");
  // Body 2 cut through its 20 mm, Body 1 whole.
  volume(a, 24_000 + 23_680);
  const titles = all(a, "[title]").map((e) => e.getAttribute("title")!);
  assert.ok(titles.some((t) => t.includes("Extrude 1 cuts Body 2 but doesn't reach Body 1.")), titles.filter((t) => t.includes("Extrude 1")).join("\n"));
  assert.ok(!titles.some((t) => t.includes("cuts nothing")));
  assert.ok(await a.close());
});

test("a Cut that reaches no body still says it removes nothing", async () => {
  const a = await app(design(true));
  await press(a, "#extrude");
  await type(a, "5"); // out of Body 1's top, z 20..25: 5 mm short of Body 2
  await choose(a, "cut");
  assert.deepEqual(ticked(a), ["Body 1:true"]);
  await press(a, "#extrude-ok");
  assert.equal(asked(a).heading, "The cut removes nothing");
  assert.match(asked(a).words!, /^Extrude 1 doesn't reach Body 1, so it cuts nothing/);
  await press(a, "#cut-ask-cancel");
  assert.ok(await a.close());
});

for (const flip of [false, true])
  test(`a Through all saved before this ${flip ? "into" : "out of"} the face rebuilds the way it was saved, and Edit feature keeps it`, async () => {
    // Only pressing Through all in a new Extrude chooses a way; a saved step keeps its own. Out of Body 1's top it cuts
    // Body 2 alone, into it Body 1 alone: 16 × 20 = 320 mm³ less either way, so the body cut is told by its own volume.
    const doc = design(true);
    const [b1, b2] = ["body:feature-1", `body:${doc.timeline.features[1].id}`];
    const saved = extrudeSketch(doc, doc.sketches[0].id, 5, flip, undefined, { operation: "cut", bodies: [b1, b2] });
    // The step as such a file holds it (Design data version 23): `through` beside its distance.
    const doc2: DesignDocument = { ...saved.doc, timeline: { ...saved.doc.timeline, features: saved.doc.timeline.features.map((f) => (f.id === saved.id ? { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, through: true } } } : f)) } };
    const a = await app(doc2);
    const cut = async () => {
      const cache = new BodyCache(kernel);
      try {
        const build = await rebuildTimeline(a.doc(), cache, kernel);
        return await Promise.all(Object.values(build.bodies).map(async (b) => Math.round((await cache.view(b.handle)).volume)));
      } finally {
        await cache.close();
      }
    };
    const want = flip ? [23_680, 24_000] : [24_000, 23_680];
    volume(a, 47_680);
    assert.deepEqual(await cut(), want, "as saved");
    await a.menu(saved.id, "edit");
    assert.equal((a.$("#edit-ends") as HTMLSelectElement).value, "through");
    await press(a, "#feature-edit-ok");
    if (asked(a).open) await press(a, "#cut-ask-go");
    assert.deepEqual(a.doc().timeline.features.at(-1)!.intent.parameters, doc2.timeline.features.at(-1)!.intent.parameters);
    assert.deepEqual(await cut(), want, "after Edit feature");
    assert.ok(await a.close());
  });

test("Extrude as a new body says it cuts no hole when its sketch is on a face, picked or drawn, and not on a plane", async () => {
  // The square on Body 1's top, chosen as Extrude opens, pushed 5 mm in: a plug inside the box, not a hole (5 of 16 beginner runs).
  const NOTE = "This adds a separate piece. Pick Cut away to make a hole.";
  const a = await app(design(false, "top"));
  await press(a, "#extrude");
  assert.equal(a.$("#extrude-what")!.textContent, NOTE);
  // Pushed in, Extrude chooses Cut by itself (extrude-auto.ts); New body picked by hand is that plug, and says so.
  await type(a, "-5");
  assert.match(a.$("#extrude-what")!.textContent!, /^The extrude is cut from Body 1\./);
  await choose(a, "new");
  assert.equal(a.$("#extrude-what")!.textContent, NOTE);
  // A flat face of the box itself picked instead is on a body too.
  await a.extrudePointer({ kind: "pick", profile: String(facePlane("feature-1", "bottom")) });
  assert.equal(a.$("#extrude-what")!.textContent, NOTE);
  assert.ok(await a.close());
  const b = await app(design(false, "XY"));
  await press(b, "#extrude");
  assert.doesNotMatch(b.$("#extrude-what")!.textContent!, /hole/);
  assert.ok(await b.close());
});
