import { test } from "node:test";
import assert from "node:assert/strict";
import { XY_PLANE, type Feature } from "@fission/core";
import { browserTree, rowItem, SKETCHES_OPEN, type BrowserNode } from "../src/browser.ts";
import { partDocument, type DesignDocument } from "../src/document.ts";
import { addSketch, drawLine } from "../src/sketch.ts";

/** Each node as "label" or [label, children], for comparing whole trees. */
const shape = (nodes: BrowserNode[]): unknown[] => nodes.map((n) => (n.children ? [n.label, shape(n.children)] : n.label));

const ORIGIN = ["Origin", ["XY plane", "XZ plane", "YZ plane", "X axis", "Y axis", "Z axis", "Build area (P1S)"]];

/** Each row's tooltip, for the rows whose tooltip is not their label alone (U0e: an item's short name, its description under it). */
const tips = (nodes: BrowserNode[]): unknown[] => nodes.map((n) => (n.children ? [n.label, tips(n.children)] : (n.title ?? null)));

const feature = (id: string, summary: string, suppressed = false, label = id): Feature => ({
  id,
  intent: { type: "box", parameters: {}, summary },
  provenance: { self: { workspace: "design", id, label }, from: [] },
  dependsOn: [],
  suppressed,
});

test("a hand-built two-feature document: rows in build order, one body, the origin", () => {
  // Written out by hand, not from partDocument: the timeline lists both
  // features in build order by their short names, the second suppressed,
  // each row's tooltip its summary (U0e); the first still builds, so there
  // is one body.
  const doc: DesignDocument = {
    version: 2,
    nextId: 3,
    sketches: [],
    profiles: [{ id: "profile-1", kind: "slot", width: 40, depth: 10, plane: XY_PLANE }],
    timeline: { features: [feature("feature-1", "Extrude: slot by 5 mm", false, "Slot 1"), feature("feature-2", "Box: 1 × 2 × 3 mm", true, "Box 1")] },
  };
  assert.deepEqual(shape(browserTree(doc)), [
    ["Bodies", ["Body 1"]],
    ["Profiles", ["Slot with round ends profile"]],
    ["Timeline", ["Slot 1", "Box 1 (turned off)"]],
    ORIGIN,
  ]);
  // The Timeline rows' tooltips are their names with the descriptions under them; every other row's is its label (null here).
  assert.deepEqual(tips(browserTree(doc)).slice(0, 3), [
    ["Bodies", [null]],
    ["Profiles", [null]],
    ["Timeline", ["Slot 1\nExtrude: slot by 5 mm", "Box 1 (turned off)\nBox: 1 × 2 × 3 mm"]],
  ]);
  // Rows keep the feature's own id, so a click names the feature.
  assert.deepEqual(browserTree(doc)[2].children!.map((n) => n.id), ["feature-1", "feature-2"]);
  // A profile's row keeps the profile's id, so a click names the profile.
  assert.deepEqual(browserTree(doc)[1].children!.map((n) => n.id), ["profile-1"]);
});

test("with every feature turned off there is no body, and no empty Bodies folder", () => {
  const doc: DesignDocument = { version: 2, nextId: 2, profiles: [], sketches: [], timeline: { features: [feature("feature-1", "Sphere: ⌀4 mm", true)] } };
  assert.deepEqual(shape(browserTree(doc)), [["Timeline", ["feature-1 (turned off)"]], ORIGIN]);
  // A design with nothing in it at all has only its origin.
  assert.deepEqual(shape(browserTree({ ...doc, timeline: { features: [] } })), [ORIGIN]);
});

test("today's one-step part: feature #1 by its short name, its intent summary under it in the tooltip", () => {
  assert.deepEqual(tips(browserTree(partDocument("cylinder", 40, 30, 20)))[1], ["Timeline", ["Cylinder 1\nCylinder: ⌀40 × 20 mm"]]);
  assert.deepEqual(shape(browserTree(partDocument("cylinder", 40, 30, 20))), [
    ["Bodies", ["Body 1"]],
    ["Timeline", ["Cylinder 1"]],
    ORIGIN,
  ]);
});

test("ids are unique across the tree, so a highlighted row is never ambiguous", () => {
  const ids: string[] = [];
  const walk = (ns: BrowserNode[]) => ns.forEach((n) => (ids.push(n.id), n.children && walk(n.children)));
  // With two sketches, each a timeline row and a Sketches row.
  const one = addSketch(partDocument("plate", 40, 30, 20));
  walk(browserTree(addSketch(one.doc).doc));
  assert.equal(ids.filter((id) => id.includes(one.id)).length, 2);
  assert.equal(new Set(ids).size, ids.length);
});

test("sketches are timeline rows in build order and rows of their own in Sketches", () => {
  // A box, then Sketch 1 and Sketch 2 on the ground plane: ids from the counter, 2 and 3.
  const one = addSketch(partDocument("box", 40, 30, 20));
  const two = addSketch(drawLine(one.doc, one.id, [0, 0], [5, 0]).doc);
  const tree = browserTree(two.doc);
  assert.deepEqual(shape(tree).slice(0, 3), [
    ["Bodies", ["Body 1"]],
    ["Sketches", ["Sketch 1", "Sketch 2"]],
    ["Timeline", ["Box 1", "Sketch 1", "Sketch 2"]],
  ]);
  // Both of a sketch's rows have its name and description as the tooltip.
  assert.deepEqual(tips(tree).slice(1, 3), [
    ["Sketches", ["Sketch 1\nSketch 1 on the XY plane", "Sketch 2\nSketch 2 on the XY plane"]],
    ["Timeline", ["Box 1\nBox: 40 × 30 × 20 mm", "Sketch 1\nSketch 1 on the XY plane", "Sketch 2\nSketch 2 on the XY plane"]],
  ]);
  // sketch-2's line took point-3, point-4 and line-5, so the second sketch is sketch-6.
  assert.deepEqual(tree[2].children!.map((n) => n.id), ["feature-1", "sketch-2", "sketch-6"]);
  assert.deepEqual(tree[1].children!.map((n) => n.id), ["sketches/sketch-2", "sketches/sketch-6"]);
});

test("U0a: the Timeline and the Origin start folded, every other group open", () => {
  // The bar along the bottom shows the timeline already and the Origin is
  // rarely needed; Bodies, Sketches and Profiles are the rows people use, so
  // they start open. Leaves never fold.
  const doc = addSketch(partDocument("box", 40, 30, 20)).doc;
  const tree = browserTree({ ...doc, profiles: [{ id: "profile-1", kind: "slot", width: 40, depth: 10, plane: XY_PLANE }] });
  assert.deepEqual(
    tree.map((n) => [n.id, n.startsFolded === true]),
    [
      ["bodies", false],
      ["sketches", false],
      ["profiles", false],
      ["timeline", true],
      ["origin", true],
    ],
  );
  const leaves = tree.flatMap((n) => n.children ?? []);
  assert.ok(leaves.length > 0 && leaves.every((n) => n.startsFolded === undefined), "no row is a folding group");
});

test("the Sketches folder starts folded once it has more than 8 sketches", () => {
  assert.equal(SKETCHES_OPEN, 8);
  let doc = partDocument("box", 40, 30, 20);
  const folded = () => browserTree(doc).find((n) => n.id === "sketches")!.startsFolded === true;
  for (let i = 0; i < 8; i++) doc = addSketch(doc).doc;
  assert.equal(folded(), false, "8 sketches: open");
  doc = addSketch(doc).doc;
  assert.equal(folded(), true, "9 sketches: folded");
});

test("hand-worked: the item each row's menu and double-click act on; a Body row's is the feature that makes it", () => {
  // The hand-built document of the first test, with a third feature: feature-1 (an extrude) builds Body 1,
  // feature-2 is suppressed so builds none, feature-3 (a box) builds Body 2.
  const doc: DesignDocument = {
    version: 2,
    nextId: 4,
    sketches: [],
    profiles: [{ id: "profile-1", kind: "slot", width: 40, depth: 10, plane: XY_PLANE }],
    timeline: { features: [feature("feature-1", "Extrude: slot by 5 mm"), feature("feature-2", "Box: 1 × 2 × 3 mm", true), feature("feature-3", "Box: 4 × 5 × 6 mm")] },
  };
  assert.equal(rowItem("body-1", doc), "feature-1");
  assert.equal(rowItem("body-2", doc), "feature-3", "Body 2 skips the suppressed feature-2");
  assert.equal(rowItem("body-3", doc), null, "no third body");
  assert.equal(rowItem("feature-2", doc), "feature-2", "a Timeline row is its own item");
  assert.equal(rowItem("sketches/sketch-9", doc), "sketch-9", "a Sketches row is its sketch");
  assert.equal(rowItem("profile-1", doc), null, "a profile row has no item");
  assert.equal(rowItem("origin-xy", doc), null, "nor an origin row");
  // With feature-1 failed in the last rebuild, Body 1 is feature-3's (bodyRows numbers by place among the builders,
  // so feature-3 keeps "body-2" and there is no body-1 row).
  assert.equal(rowItem("body-2", doc, new Set(["feature-1"])), "feature-3");
  assert.equal(rowItem("body-1", doc, new Set(["feature-1"])), null);
});
