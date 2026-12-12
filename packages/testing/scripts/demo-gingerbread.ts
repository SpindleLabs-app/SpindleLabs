// Builds the gingerbread house (src/demo-gingerbread.ts) on the real kernel, checks every body
// (src/gingerbread-checks.ts) and writes the project file Insert ▾ > Example models > Gingerbread house ships
// (workspaces/design/src/samples/gingerbread-house.spindle). Run from packages/testing:
//   node --experimental-strip-types --no-warnings scripts/demo-gingerbread.ts [--check]
// With --check it writes nothing and exits 1 when the shipped file differs from what the code makes now. Either way it
// exits 1 when any check fails.
import { readFileSync, writeFileSync } from "node:fs";
import { nodeKernel } from "../src/node-kernel.ts";
import { houseDesign, houseProject } from "../src/demo-gingerbread.ts";
import { checkHouse } from "../src/gingerbread-checks.ts";

const out = new URL("../../../workspaces/design/src/samples/gingerbread-house.spindle", import.meta.url);
const started = performance.now();
const { builder: b, groups } = await houseDesign(nodeKernel());
console.log(`built in ${((performance.now() - started) / 1000).toFixed(1)} s`);
const { failures, lines } = await checkHouse(b);
for (const l of lines) console.log(l);
for (const [g, ids] of Object.entries(groups)) console.log(`  ${g}: ${ids.length} bod${ids.length === 1 ? "y" : "ies"}`);
for (const f of failures) console.log("FAIL", f);
const text = await houseProject(b);
await b.done();
if (process.argv.includes("--check")) {
  const same = readFileSync(out, "utf8") === text;
  console.log(same ? "the shipped gingerbread house is what the code makes" : "the shipped gingerbread house differs: run scripts/demo-gingerbread.ts");
  process.exit(same && failures.length === 0 ? 0 : 1);
}
writeFileSync(out, text);
console.log(`wrote ${out.pathname} (${text.length} characters)`);
process.exit(failures.length === 0 ? 0 : 1);
