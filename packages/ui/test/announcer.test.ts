import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { announcer, SAID_KEPT } from "../src/announcer.ts";

const page = () => new Window().document as unknown as Document;
const said = (doc: Document) => [...doc.querySelectorAll("#said p")].map((p) => p.textContent);

test("the region is there, empty, before anything is said: one that appears already filled is often not read", () => {
  const doc = page();
  announcer(doc);
  const region = doc.querySelector("#said")!;
  assert.deepEqual([region.getAttribute("role"), region.getAttribute("aria-atomic"), region.className, region.textContent], ["status", "false", "said", ""]);
});

test("two said together are both there, the same words again are a new line, and nothing is said for no words", () => {
  const doc = page();
  const say = announcer(doc);
  say("Extrude 1 failed.");
  say("Print check: nothing to fix");
  say("Print check: nothing to fix");
  say("  ");
  assert.deepEqual(said(doc), ["Extrude 1 failed.", "Print check: nothing to fix", "Print check: nothing to fix"]);
});

test(`one region a page however many ask, holding the last ${SAID_KEPT}; one taken away is made again`, () => {
  const doc = page();
  const [a, b] = [announcer(doc), announcer(doc)];
  assert.equal(doc.querySelectorAll("#said").length, 1);
  for (const n of ["1", "2", "3"]) a(n);
  for (const n of ["4", "5", "6"]) b(n);
  assert.deepEqual(said(doc), ["3", "4", "5", "6"]); // six said, the last four kept
  doc.querySelector("#said")!.remove();
  a("7");
  assert.deepEqual(said(doc), ["7"]);
});
