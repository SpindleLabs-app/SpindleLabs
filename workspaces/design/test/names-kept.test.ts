// A body's own names are worked out once while it stays as it is (built-body.ts `ownNames`): every sketch on a face asks
// for the names of every body built before it, and working them out afresh each time took most of a big linked design's
// rebuild (the gingerbread house, 2026-12-22: 0.9 s, now about 0.1 s). Kept names must never outlive what they were read
// from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { partDocument } from "../src/document.ts";
import { namesOfBody, type BuiltBody } from "../src/built-body.ts";
import { editFeature } from "../src/feature-edit.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";

test("a body's names are kept while the body and its view stay, and read afresh for any other", async () => {
  const kernel = nodeKernel();
  const cache = new BodyCache(kernel);
  const box = partDocument("box", 40, 30, 20);
  const one = Object.values((await rebuildTimeline(box, cache, kernel)).bodies)[0] as BuiltBody;
  const view = await cache.view(one.handle);
  const names = namesOfBody(one, view);
  assert.equal(names.faces.length, 6);
  assert.equal(namesOfBody(one, view), names, "asked again: the same names");
  // Another view of it, or the same body made by another item: worked out again, and equal where nothing differs.
  const again = namesOfBody(one, { ...view });
  assert.notEqual(again, names);
  assert.deepEqual(again, names);
  // Changed in place (the same body, now another item's): the kept names don't answer for it.
  namesOfBody(one, view);
  (one as { feature: string }).feature = "feature-9";
  assert.equal(namesOfBody(one, view).feature, "feature-9");
  const two = Object.values((await rebuildTimeline(editFeature(box, "feature-1", { width: 24 }), cache, kernel)).bodies)[0] as BuiltBody;
  assert.notEqual(namesOfBody(two, await cache.view(two.handle)), names);
});
