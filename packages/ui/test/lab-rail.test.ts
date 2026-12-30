import { test } from "node:test";
import assert from "node:assert/strict";
import { RAIL_MEDIA, startLabRail } from "../src/lab-rail.ts";
import { labIcon, labMark } from "../src/lab-mark.ts";

const { Window } = await import("happy-dom");

/** A page with the app's bar, the rail started; `wide` turns the window wide or narrow. */
function page(startWide: boolean) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = '<header id="bar"><h1 id="logo">SpindleLabs</h1><button id="file">File</button><div id="labs"><button id="all">All labs</button></div><span id="save">Saved</span><div id="actions"><button id="settings">Settings</button></div></header><div id="tabs">tabs</div><main id="work"></main>';
  let change = () => {};
  const media = { matches: startWide, addEventListener: (_: string, f: () => void) => (change = f) };
  const asked: string[] = [];
  (window as unknown as { matchMedia: (q: string) => unknown }).matchMedia = (q) => (asked.push(q), media);
  const $ = (id: string) => doc.getElementById(id)!;
  const chosen: string[] = [];
  const mark = startLabRail(
    [{ id: "design", title: "DesignLab", placeholder: false }, { id: "slice", title: "SliceLab", placeholder: false }, { id: "render", title: "RenderLab", placeholder: true }],
    (id) => chosen.push(id),
    { bar: $("bar"), menu: $("labs"), actions: $("actions"), tabs: $("tabs"), tabsAfter: $("file") },
  );
  return { doc, $, chosen, mark, asked, wide: (on: boolean) => ((media.matches = on), change()), rail: doc.querySelector<HTMLElement>(".lab-rail")! };
}
const ids = (el: Element) => [...el.children].map((c) => c.id || c.className);

test("the rail lists the labs that work, in order, by their own names; a press goes there; the one on screen is marked", () => {
  const { rail, chosen, mark, asked, $ } = page(true);
  assert.deepEqual(asked, [RAIL_MEDIA]);
  const labs = [...rail.querySelectorAll<HTMLElement>(".lab-rail-lab")];
  assert.deepEqual(labs.map((b) => [b.textContent, b.getAttribute("aria-label")]), [["DesignLab", "DesignLab"], ["SliceLab", "SliceLab"]]);
  labs[1].click();
  assert.deepEqual(chosen, ["slice"]);
  mark("slice");
  assert.deepEqual(labs.map((b) => b.getAttribute("aria-current")), [null, "page"]);
  assert.equal($("labs").hasAttribute("data-here"), false);
  mark("render"); // a lab that isn't in the rail
  assert.deepEqual(labs.map((b) => b.getAttribute("aria-current")), [null, null]);
  assert.equal($("labs").hasAttribute("data-here"), true, "All labs is lit instead");
});

test("the bar's own buttons move into the rail on a wide window and back to their places on a narrow one, the same elements", () => {
  const { doc, $, rail, wide } = page(true);
  const [labs, actions] = [$("labs"), $("actions")];
  assert.deepEqual(ids(rail), ["lab-rail-list", "labs", "actions"]);
  assert.deepEqual(ids($("bar")), ["logo", "file", "tabs", "save"]);
  assert.ok(doc.body.classList.contains("lab-rail-on"));
  wide(false);
  assert.deepEqual(ids($("bar")), ["logo", "file", "labs", "save", "actions"], "each where it was");
  assert.equal($("bar").nextElementSibling!.id, "tabs", "the tabs are a row of their own again");
  assert.ok(!doc.body.classList.contains("lab-rail-on"));
  wide(true);
  assert.equal($("labs"), labs);
  assert.equal($("actions"), actions);
  assert.deepEqual(ids(rail), ["lab-rail-list", "labs", "actions"]);
});

test("a narrow window starts with the bar as it was", () => {
  const { doc, $ } = page(false);
  assert.deepEqual(ids($("bar")), ["logo", "file", "labs", "save", "actions"]);
  assert.ok(!doc.body.classList.contains("lab-rail-on"));
});

test("the keys stay on the button that had them when it moves", () => {
  const { doc, $, wide } = page(true);
  $("settings").focus();
  wide(false);
  assert.equal(doc.activeElement?.id, "settings");
});

test("every lab has a mark of its own; an unknown one has none", () => {
  const doc = new Window().document as unknown as Document;
  const all = ["design", "simulate", "manufacture", "laser", "slice", "render", "circuit", "vector", "image", "layout", "video"];
  const drawn = all.map((id) => labMark(doc, id)!.innerHTML);
  assert.equal(new Set(drawn).size, all.length, "no two the same");
  assert.equal(labMark(doc, "design")!.getAttribute("aria-hidden"), "true");
  assert.equal(labIcon("nowhere"), null);
  assert.equal(labIcon("toString"), null);
  assert.equal(labMark(doc, "nowhere"), null);
});
