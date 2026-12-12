// Which phone sheet the 3D view is framed above (UI review R2b, src/sheet-cover.ts): only one marked to stay open,
// on screen, and the highest of those. The browser side is e2e/testlab-phone-frame.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sheetCoverTop } from "../src/sheet-cover.ts";

test("no sheet, a shut one, or one that shuts at a tap on the view frames nothing", () => {
  assert.equal(sheetCoverTop([]), null);
  assert.equal(sheetCoverTop([{ stays: true, shown: false, top: 300 }]), null);
  assert.equal(sheetCoverTop([{ stays: false, shown: true, top: 300 }]), null); // Design's: shut by the tap on the view
});

test("a staying sheet on screen gives its top edge; with two, the higher", () => {
  assert.equal(sheetCoverTop([{ stays: true, shown: true, top: 412 }]), 412);
  assert.equal(sheetCoverTop([{ stays: true, shown: true, top: 412 }, { stays: true, shown: true, top: 380 }, { stays: false, shown: true, top: 100 }]), 380);
  assert.equal(sheetCoverTop([{ stays: true, shown: true, top: Number.NaN }]), null);
});
