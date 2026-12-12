import { test } from "node:test";
import assert from "node:assert/strict";
import { P1S_AREA } from "@fission/print";
import { EMPTY_PLATE_MM, framingOrPlate } from "@fission/viewport";

// Ben, 2026-12-12: an empty project's Home and Fit frame the 3D printer's plate. The viewport keeps its own number for
// it (it does not depend on the print package); it must be the printer Design checks against, the P1S, or the view
// would frame a plate of another size than the build area drawn later.
test("the empty view's plate is the P1S's: 256 × 256 mm, square, so one number sizes it", () => {
  assert.equal(P1S_AREA.width, EMPTY_PLATE_MM);
  assert.equal(P1S_AREA.depth, EMPTY_PLATE_MM);
  // The sphere framed with nothing to show: half the plate's diagonal, √(256² + 256²) / 2 = 128√2 ≈ 181.02 mm.
  const r = framingOrPlate({ centre: [0, 0, 0], radius: 0 }).radius;
  assert.ok(Math.abs(r - Math.hypot(P1S_AREA.width, P1S_AREA.depth) / 2) < 1e-9);
});
