// The part vanished on a slip in the timeline with no word, and a refused size said why at the foot of Properties, out
// of sight (beginner runs, 22 Dec 2026). Now a line over the view says what the timeline hides, with the button that
// brings it back, and the reason stands under the box. In the Design app as the shell runs it (design-app.ts), on the
// real kernel; volumes by hand. Browser check: apps/fission/e2e/hidden-steps.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addSketch, insertPreset, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { app, close } from "./design-app.ts";

setCombineShown(true);
type App = Awaited<ReturnType<typeof app>>;

/** Box 1, Box 2 and Box 3, each 40 × 30 × 20 = 24,000 mm³ at the origin. */
function boxes(): { doc: DesignDocument; ids: string[] } {
  const one = partDocument("box", 40, 30, 20);
  const two = insertPreset(one, "box", 40, 30, 20);
  const three = insertPreset(two.doc, "box", 40, 30, 20);
  return { doc: three.doc, ids: [one.timeline.features[0].id, two.id, three.id] };
}
const line = (a: App) => (a.$("#hidden-steps")!.hidden ? null : [a.$("#hidden-steps span")!.textContent, a.$("#hidden-steps-go")!.textContent]);
async function press(a: App, sel: string) {
  a.$(sel)!.click();
  await a.settle();
}
const play = (a: App, button: string) => press(a, `.timeline-marker-button[data-button="${button}"]`);
const volume = (a: App, want: number) => assert.ok(close(a.volume(), want), `${a.volume()} mm³, want ${want}`);

test("stepped back, the line counts the later steps, and its button brings them all back as one undo step", async () => {
  const a = await app(boxes().doc);
  assert.equal(line(a), null, "nothing hidden, nothing said");
  await play(a, "back");
  volume(a, 48_000);
  assert.deepEqual(line(a), ["1 later step is not shown.", "Go to the end"]);
  await play(a, "start");
  assert.deepEqual(line(a), ["3 later steps are not shown.", "Go to the end"]);
  await press(a, "#hidden-steps-go");
  volume(a, 72_000);
  assert.equal(line(a), null);
  assert.equal(a.doc().timeline.marker, undefined);
  // Undone, the steps are hidden again and the line says so (Design is mounted afresh).
  await a.undo();
  await a.settle();
  assert.deepEqual(line(a), ["3 later steps are not shown.", "Go to the end"]);
  assert.ok(await a.close());
});

test("an opened design saved stepped back says so too, and not while a tool or a sketch is open", async () => {
  const { doc, ids } = boxes();
  const s = addSketch({ ...doc, timeline: { ...doc.timeline, marker: ids[0] } });
  const a = await app(s.doc);
  const two = ["2 later steps are not shown.", "Go to the end"];
  assert.deepEqual(line(a), two);
  await press(a, "#extrude");
  assert.equal(line(a), null, "Extrude's own words come there");
  await press(a, "#extrude-cancel");
  assert.deepEqual(line(a), two);
  assert.ok(await a.close());
});

test("a step just suppressed is named with Unsuppress, until the next step; the empty view always says why", async () => {
  const { doc, ids } = boxes();
  const a = await app(doc);
  await a.menu(ids[1], "suppress");
  volume(a, 48_000);
  assert.deepEqual(line(a), ["Box 2 is suppressed, not deleted.", "Unsuppress"]);
  await press(a, "#hidden-steps-go");
  volume(a, 72_000);
  assert.equal(line(a), null);
  await a.menu(ids[1], "suppress");
  await a.menu(ids[2], "delete");
  assert.equal(line(a), null, "said once: a design may well keep a step suppressed");
  await a.menu(ids[0], "suppress");
  assert.deepEqual(line(a), ["Box 1 is suppressed, not deleted.", "Unsuppress"]);
  assert.ok(await a.close());
  // Opened with every body suppressed: the last one named, though nobody has just suppressed it.
  const off: DesignDocument = { ...doc, timeline: { features: doc.timeline.features.map((f) => ({ ...f, suppressed: true })) } };
  const b = await app(off);
  assert.deepEqual(line(b), ["Box 3 is suppressed, not deleted.", "Unsuppress"]);
  assert.ok(await b.close());
});

test("a refused size says why just under its box while typed and after it goes back", async () => {
  const a = await app(partDocument("box", 40, 30, 20));
  const depth = a.$("#depth") as HTMLInputElement;
  const fire = (type: string) => depth.dispatchEvent(new a.window.Event(type, { bubbles: true }) as unknown as Event);
  depth.value = "0";
  fire("input");
  await a.settle();
  assert.equal(a.$("#depth-row")!.nextElementSibling!.id, "error");
  assert.equal(a.$("#error")!.textContent, "The depth must be more than 0 mm.");
  fire("change");
  await a.settle();
  assert.equal(depth.value, "30");
  assert.equal(a.$("#depth-row")!.nextElementSibling!.id, "error");
  assert.equal(a.$("#error")!.textContent, "The depth must be more than 0 mm. It is back to 30 mm.");
  // The next good size clears it, and the line goes home.
  depth.value = "35";
  fire("input");
  await a.settle();
  volume(a, 40 * 35 * 20);
  assert.equal(a.$("#error")!.textContent, "");
  assert.equal(a.$("#stale-note")!.nextElementSibling!.id, "error");
  assert.ok(await a.close());
});

test("put away once its project has given way to a new one with no design yet, it goes without an error", async () => {
  // The shell swaps the project, then puts Design to sleep and away: each read the design that was gone and threw, so a
  // new tab, a new project or Start fresh never opened (merge queue, 22 Dec 2026).
  const a = await app(boxes().doc);
  a.changeDesign(undefined as never);
  a.sleep();
  assert.ok(await a.close());
});
