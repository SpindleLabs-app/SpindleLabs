// File > New: what the other workspaces kept for the old design goes with it. A new design's items get the same ids
// (feature-1 again), so a test or a laser layout left behind took hold of the new one: a new box had the old one's holds
// and 20 N already on it (bug-reports #65, L7-2). Unit-tested in e2e/new-design.test.mjs, in the app in e2e/testlab-new.mjs.

/** Laser data kept per part of the design, by its id there; the rest (the bed, the gap, the sheet) is the person's machine. */
const LASER_BY_PART = ["off", "placed", "ops"];

/** Takes the old design's test studies and laser layout out of `workspaces`, putting new objects in, never changing one held elsewhere. */
export function letGoOfOldDesign(workspaces: Record<string, unknown>): void {
  delete workspaces.simulate;
  const laser = workspaces.laser;
  if (typeof laser !== "object" || laser === null || Array.isArray(laser)) return;
  const empty: Record<string, unknown> = { off: [], placed: {}, ops: {} };
  workspaces.laser = { ...laser, ...Object.fromEntries(LASER_BY_PART.filter((k) => k in laser).map((k) => [k, empty[k]])) };
}
