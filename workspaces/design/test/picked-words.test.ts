// What is picked, said in the panel's title and list: worked by hand on a box (views.ts) whose faces and edges have known names.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { GeometryReference, StableId } from "@fission/core";
import { nameBody } from "../src/naming.ts";
import { pickedRows, pickedTitle } from "../src/picked-words.ts";
import { bodyReference, designReference } from "../src/references.ts";
import { NOT_ON_BODY } from "../src/selection.ts";
import { BOX_VIEW, CYLINDER_VIEW, onlyBody } from "./views.ts";

const box = nameBody("feature-1", BOX_VIEW, () => null);
const scene = onlyBody(BOX_VIEW, box);
const top = designReference("face", box, 1)!;
const front = designReference("face", box, 2)!;
const edge = designReference("edge", box, 4)!;
const body = bodyReference("body:feature-1");
const ref = (kind: "face" | "edge", id: string): GeometryReference => ({ kind, id: id as StableId });
const say = (items: GeometryReference[], s = scene) => pickedRows(items, s).map((r) => [r.name, r.type]);

test("a face, an edge and a body are named with the body they are on, no id or kernel word in sight", () => {
  assert.deepEqual(say([top, front, edge, body]), [
    ["Top face of Body 1", "flat"],
    ["Front face of Body 1", "flat"],
    ["Edge of Body 1", "straight, between the front and top faces"],
    ["Body 1", "whole body"],
  ]);
  // The stable name is still on the row, for the tooltip and Details.
  assert.deepEqual(pickedRows([top], scene).map((r) => r.id), ["face:feature-1/top"]);
  const cylinder = nameBody("feature-1", CYLINDER_VIEW, () => null);
  const side = cylinder.faces.indexOf("side");
  assert.deepEqual(say([designReference("face", cylinder, side)!], onlyBody(CYLINDER_VIEW, cylinder)), [["Side face of Body 1", "round"]]);
});

test("a pick no body has names no body, and a sketch curve's id is never said", () => {
  assert.deepEqual(say([ref("face", "face:feature-9/side:line-4")]), [["Side face", NOT_ON_BODY]]);
  assert.deepEqual(say([ref("edge", "edge:feature-9/side:line-4+side:arc-6")]), [["Edge", `${NOT_ON_BODY}, between two side faces`]]);
  // An edge of a cut body, named by its two faces in full.
  assert.deepEqual(say([ref("edge", "edge:face:feature-9/top+face:feature-8/side:line-2")]), [["Edge", `${NOT_ON_BODY}, between the top and side faces`]]);
});

test("the title: one item by its name, several by their count", () => {
  const title = (items: GeometryReference[]) => pickedTitle(items, pickedRows(items, scene));
  assert.equal(title([]), "");
  assert.equal(title([front]), "Front face of Body 1");
  assert.equal(title([top, front]), "2 faces");
  assert.equal(title([edge, edge]), "2 edges");
  assert.equal(title([body, body, body]), "3 bodies");
  assert.equal(title([top, edge, body]), "3 things picked");
});
