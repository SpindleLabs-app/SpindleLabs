import { test } from "node:test";
import assert from "node:assert/strict";
import { bledWindow, bleedTo, NO_BLEED } from "../src/bleed.ts";
import { viewWindow } from "../src/cover.ts";

test("hand-worked: a view between the cards runs out to the window's edges, and never back in", () => {
  // A 1280 × 800 window, the view from (290, 60) to (970, 740): 290 left, 60 up, 310 right, 60 down.
  assert.deepEqual(bleedTo({ left: 290, top: 60, right: 970, bottom: 740 }, 1280, 800), { left: 290, top: 60, right: 310, bottom: 60 });
  // Past the window on one side (scrolled, or a window smaller than the page): none there.
  assert.deepEqual(bleedTo({ left: -20, top: 0, right: 700, bottom: 500 }, 600, 500), NO_BLEED);
  assert.equal(bleedTo({ left: 0, top: 0, right: 600, bottom: 500 }, 600, 500), NO_BLEED, "filling the window, it is the shared none");
  assert.equal(bleedTo({ left: NaN, top: 0, right: 1, bottom: 1 }, 600, 500), NO_BLEED);
});

test("hand-worked: the bigger canvas draws the same lens, so nothing in the view moves", () => {
  const lens = viewWindow(680, 620, 0);
  assert.equal(bledWindow(lens, 680, 620, NO_BLEED), lens);
  const bled = bledWindow(lens, 680, 620, { left: 290, top: 60, right: 310, bottom: 60 });
  // three's setViewOffset(full width, full height, x, y, width, height): the full picture is still the view's 680 × 620, and the
  // canvas is a 1280 × 740 window on it that starts 290 to its left and 60 above.
  assert.deepEqual(bled, { aspect: lens.aspect, offset: [680, 620, -290, -60, 1280, 740] });
  // So a point at the view's own (x, y) is drawn at canvas (x + 290, y + 60), which is where the view lies on the canvas.
});

test("under a phone's sheet the lens is the strip's, and the bleed is added round it", () => {
  const lens = viewWindow(375, 500, 200);
  assert.ok(lens.offset);
  const bled = bledWindow(lens, 375, 500, { left: 0, top: 108, right: 0, bottom: 48 });
  assert.deepEqual(bled.offset?.slice(0, 2), lens.offset.slice(0, 2));
  assert.deepEqual(bled.offset?.slice(2), [-0, -108, 375, 656]);
  assert.equal(bled.aspect, lens.aspect);
});
