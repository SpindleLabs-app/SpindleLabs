// Build times drawn (Ben, 2026-12-11; src/build-time-rows.ts and the timeline card): on each Timeline row of the
// Browser before its ⋯, on the Timeline folder, quiet when Settings' Show build times is off, marked when slow, and
// last in an item's card. The page is happy-dom's; the look is checked in a real browser (apps/fission e2e).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { insertPreset, partDocument } from "../src/document.ts";
import { buildTimeTip, showBuildTimes } from "../src/build-time-rows.ts";
import { showTimelineBar } from "../src/timeline-bar.ts";

/** The Browser's Timeline folder as workspace.ts draws it: a row and its ⋯ on a line, for each item; another folder beside it. */
function browserPage(ids: string[]) {
  const page = new Window().document as unknown as Document;
  const slot = page.createElement("div");
  const folder = page.createElement("details");
  folder.dataset.node = "timeline";
  const summary = page.createElement("summary");
  summary.textContent = "Timeline";
  const ul = page.createElement("ul");
  for (const id of ids) {
    const li = page.createElement("li");
    const line = page.createElement("div");
    line.className = "delete-ask delete-ask-row";
    const row = page.createElement("button");
    row.className = "tree-row";
    row.dataset.node = id;
    row.textContent = id;
    const more = page.createElement("button");
    more.className = "delete-ask-more";
    line.append(row, more);
    li.append(line);
    ul.append(li);
  }
  folder.append(summary, ul);
  // A body's row in another folder never gets a time, though its id could be looked up.
  const bodies = page.createElement("details");
  bodies.dataset.node = "bodies";
  bodies.innerHTML = '<summary>Bodies</summary><ul><li><button class="tree-row" data-node="feature-1">Body 1</button></li></ul>';
  slot.append(folder, bodies);
  page.body.append(slot);
  return { page, slot };
}

test("the folder's name and its time are two words, not \"Timeline145 ms\"; drawn again, still one space (bug-reports #52)", () => {
  const { slot } = browserPage(["feature-1"]);
  const summary = slot.querySelector("summary")!;
  for (let i = 0; i < 2; i++) {
    showBuildTimes(slot, () => 145, 145, true);
    assert.equal(summary.textContent, "Timeline 145 ms");
  }
});

test("each Timeline row gets its time before its ⋯, the folder the whole rebuild's; drawn again, never twice", () => {
  const { slot } = browserPage(["feature-1", "sketch-2", "feature-3"]);
  const times = new Map([["feature-1", 12.4], ["feature-3", 1449]]);
  showBuildTimes(slot, (id) => times.get(id), 2100, true);
  const at = (id: string) => slot.querySelector(`.tree-row[data-node="${id}"]`)!.parentElement!.querySelector<HTMLElement>(".build-time");
  // 12.4 ms reads "12 ms"; 1449 ms is 1.449 s, "1.4 s" and slow; sketch-2 has no time, so no words.
  assert.equal(at("feature-1")!.textContent, "12 ms");
  assert.equal(at("feature-1")!.title, "Built in 12 ms");
  assert.equal(at("feature-1")!.getAttribute("aria-label"), "Built in 12 ms");
  assert.equal(at("feature-1")!.dataset.slow, undefined);
  assert.equal(at("feature-3")!.textContent, "1.4 s");
  assert.equal(at("feature-3")!.dataset.slow, "true");
  assert.equal(at("sketch-2"), null);
  // Its place: after the row's words, before the ⋯, which stays last.
  const line = at("feature-1")!.parentElement!;
  assert.deepEqual([...line.children].map((c) => c.className), ["tree-row", "build-time", "delete-ask-more"]);
  // The row's own words are not changed (other code reads them).
  assert.equal(slot.querySelector('.tree-row[data-node="feature-1"]')!.textContent, "feature-1");
  // The folder: 2100 ms = 2.1 s, the whole rebuild.
  const total = slot.querySelector<HTMLElement>('details[data-node="timeline"] > summary > .build-time')!;
  assert.equal(total.textContent, "2.1 s");
  assert.equal(total.title, "Rebuilt in 2.1 s");
  assert.equal(total.dataset.in, "total");
  // Nothing in another folder.
  assert.equal(slot.querySelector('details[data-node="bodies"] .build-time'), null);
  // Drawn again with new times: one time per row still, the new one.
  times.set("feature-1", 30);
  showBuildTimes(slot, (id) => times.get(id), null, true);
  assert.equal(slot.querySelectorAll(".build-time").length, 2);
  assert.equal(at("feature-1")!.textContent, "30 ms");
  assert.equal(slot.querySelector("summary > .build-time"), null, "no total before a rebuild is timed");
});

test("Show build times off: every time is still drawn, marked quiet (shown on hover and for the picked row by its style)", () => {
  const { slot } = browserPage(["feature-1"]);
  showBuildTimes(slot, () => 5, 5, false);
  const all = [...slot.querySelectorAll<HTMLElement>(".build-time")];
  assert.equal(all.length, 2);
  for (const t of all) assert.equal(t.dataset.quiet, "true");
  showBuildTimes(slot, () => 5, 5, true);
  for (const t of slot.querySelectorAll<HTMLElement>(".build-time")) assert.equal(t.dataset.quiet, undefined);
});

test("a page with no Timeline folder (a phone's folded browser not drawn yet) gets nothing and nothing throws", () => {
  const page = new Window().document as unknown as Document;
  const slot = page.createElement("div");
  showBuildTimes(slot, () => 5, 5, true);
  assert.equal(slot.childElementCount, 0);
});

test("buildTimeTip: the card's words and the slow mark, none for an item without a time", () => {
  assert.equal(buildTimeTip(undefined), null);
  assert.equal(buildTimeTip(Number.NaN), null);
  assert.deepEqual(buildTimeTip(12.4), { words: "Built in 12 ms", slow: false });
  // 0.9x and 1.1x of a second.
  assert.deepEqual(buildTimeTip(900), { words: "Built in 900 ms", slow: false });
  assert.deepEqual(buildTimeTip(1100), { words: "Built in 1.1 s", slow: true });
});

test("the timeline card ends with the item's build time; an item without one has no such line", () => {
  const doc = insertPreset(partDocument("box", 40, 30, 20), "cylinder", 10, 10, 5).doc;
  const [first, second] = doc.timeline.features;
  const window = new Window({ width: 1280, height: 800 });
  const page = window.document as unknown as Document;
  const slot = page.createElement("div");
  page.body.append(slot);
  showTimelineBar(slot, doc, { buildTime: (id) => (id === first.id ? { words: "Built in 1.4 s", slow: true } : null) });
  const hover = (id: string) => {
    const e = new window.MouseEvent("pointerenter");
    Object.defineProperty(e, "pointerType", { value: "mouse" });
    slot.querySelector(`.timeline-bar-item[data-item="${id}"]`)!.dispatchEvent(e as unknown as Event);
    return page.getElementById("timeline-card")!;
  };
  const card = hover(first.id);
  const line = card.querySelector<HTMLElement>(".build-time")!;
  assert.equal(line.textContent, "Built in 1.4 s");
  assert.equal(line.dataset.slow, "true");
  assert.equal(line.dataset.in, "card");
  assert.equal(card.lastElementChild, line, "last in the card");
  assert.equal(hover(second.id).querySelector(".build-time"), null);
});
