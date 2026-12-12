// Where the app's notice sits (src/notice-place.ts, LV2d): just above the bottom bar, never over it. Worked by hand
// from the bars measured in the real app (Chromium, 12 Dec 2026). The browser check is e2e/live-design.mjs (Kim at
// 375 px and Lee at 1280 px: the Join notice clear of the timeline, the view's controls and Undo/Redo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOTTOM_BAR, NOTICE_GAP, noticeBottom } from "../src/notice-place.ts";

const bar = (top, height, width = 100) => ({ top, height, width });

test("the bars it keeps clear of, and the gap", () => {
  assert.equal(BOTTOM_BAR, "#timeline, .view-controls, #undo-redo");
  assert.equal(NOTICE_GAP, 8);
});

test("375 x 740 phone: above the two-row view controls and Undo/Redo, not just the timeline", () => {
  // Measured: timeline top 700, view controls 594 to 692, Undo/Redo 588 to 692. The highest is Undo/Redo at 588,
  // so the notice's bottom edge is 8 px above it: 740 - 588 + 8 = 160 px from the window's bottom.
  assert.equal(noticeBottom(740, [bar(700, 40, 375), bar(594, 98, 307), bar(588, 104, 48)]), 160);
});

test("1280 x 800 desktop: above the view controls; Undo/Redo up in the top bar doesn't count", () => {
  // Measured: timeline 768 to 800, view controls 716 to 760, Undo/Redo 1 to 42 (top bar, the upper half).
  // 800 - 716 + 8 = 92.
  assert.equal(noticeBottom(800, [bar(768, 32, 1280), bar(716, 44, 432), bar(1, 41, 64)]), 92);
});

test("bars not on screen (a sleeping workspace's, zero size) are skipped; none at all leaves the style sheet's place", () => {
  assert.equal(noticeBottom(800, [bar(0, 0, 0), bar(716, 0, 432), bar(716, 44, 0), bar(768, 32, 1280)]), 800 - 768 + 8);
  assert.equal(noticeBottom(800, []), null);
  assert.equal(noticeBottom(800, [bar(1, 41, 64)]), null, "only bars in the upper half: none under the notice");
});

test("the lower half's edge: a bar starting exactly half way counts, one a pixel above doesn't", () => {
  assert.equal(noticeBottom(800, [bar(400, 10)]), 408);
  assert.equal(noticeBottom(800, [bar(399, 10)]), null);
});

test("fractional tops round to whole pixels", () => {
  // 740 - 587.6 + 8 = 160.4 -> 160; 740 - 587.4 + 8 = 160.6 -> 161.
  assert.equal(noticeBottom(740, [bar(587.6, 10)]), 160);
  assert.equal(noticeBottom(740, [bar(587.4, 10)]), 161);
});

test("the highest bar wins whatever order the page lists them in", () => {
  // Undo/Redo (588) first, then the view controls (594) and the timeline (700): still 740 - 588 + 8 = 160.
  assert.equal(noticeBottom(740, [bar(588, 104, 48), bar(594, 98, 307), bar(700, 40, 375)]), 160);
  assert.equal(noticeBottom(740, [bar(594, 98, 307), bar(588, 104, 48), bar(700, 40, 375)]), 160);
});
