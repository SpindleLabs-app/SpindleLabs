// Writes the ?demo tour's project (src/demo-drone.ts) to apps/fission/src/demo/drone.spindle, and prints what its
// TestLab study gives on this kernel. Run from packages/testing:
//   node --experimental-strip-types --no-warnings scripts/demo-drone.ts [--check]
// With --check it writes nothing and exits 1 when the shipped file differs from what the code makes now.
import { readFileSync, writeFileSync } from "node:fs";
import { nodeKernel } from "../src/node-kernel.ts";
import { droneProject, lendFrame, runDroneStudy } from "../src/demo-drone.ts";

const kernel = nodeKernel();
const out = new URL("../../../apps/fission/src/demo/drone.spindle", import.meta.url);
const text = await droneProject(kernel, (p, frame) => lendFrame(kernel, p, frame));
if (process.argv.includes("--check")) {
  const same = readFileSync(out, "utf8") === text;
  console.log(same ? "the shipped demo project is what the code makes" : "the shipped demo project differs: run scripts/demo-drone.ts");
  process.exit(same ? 0 : 1);
}
writeFileSync(out, text);
const r = await runDroneStudy(kernel, text);
console.log(`wrote ${out.pathname} (${text.length} characters); stress ${r.maxVonMises} MPa, bend ${r.maxDisplacement} mm, safety factor ${r.safetyFactor}`);
