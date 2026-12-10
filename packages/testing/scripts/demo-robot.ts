// Builds the robot arm (src/demo-robot.ts) on the real kernel, checks every body (src/robot-checks.ts) and writes the
// project file Insert ▾ > Example models > Robot arm ships (workspaces/design/src/samples/robot-arm.spindle). Run from
// packages/testing:
//   node --experimental-strip-types --no-warnings scripts/demo-robot.ts [--check]
// With --check it writes nothing and exits 1 when the shipped file differs from what the code makes now. Either way it
// exits 1 when any check fails.
import { readFileSync, writeFileSync } from "node:fs";
import { nodeKernel } from "../src/node-kernel.ts";
import { robotDesign, robotProject } from "../src/demo-robot.ts";
import { checkRobot } from "../src/robot-checks.ts";

const out = new URL("../../../workspaces/design/src/samples/robot-arm.spindle", import.meta.url);
const { builder: b, groups } = await robotDesign(nodeKernel());
const { failures, lines } = await checkRobot(b);
for (const l of lines) console.log(l);
for (const [g, ids] of Object.entries(groups)) console.log(`  ${g}: ${ids.length} bod${ids.length === 1 ? "y" : "ies"}`);
for (const f of failures) console.log("FAIL", f);
const text = await robotProject(b);
await b.done();
if (process.argv.includes("--check")) {
  const same = readFileSync(out, "utf8") === text;
  console.log(same ? "the shipped robot arm is what the code makes" : "the shipped robot arm differs: run scripts/demo-robot.ts");
  process.exit(same && failures.length === 0 ? 0 : 1);
}
writeFileSync(out, text);
console.log(`wrote ${out.pathname} (${text.length} characters)`);
process.exit(failures.length === 0 ? 0 : 1);
