// Bugs planted in the snaps that hold (snap-holds.ts, document.ts `holdsIn`) and in the line for a sketch nothing ties
// (wont-follow.ts), one at a time: each must make snap-holds.test.ts fail by the test recorded for it, and with none it passes. Each
// plant is a text edit of the real source; the test file runs from a copy in a temporary folder that imports the planted copies
// and, for the rest, src/ itself, so src/ is never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The planted files, copied together so that they import each other's copies. */
const COPIED = ["document.ts", "snap-holds.ts", "helper-points.ts", "wont-follow.ts", "constraints.ts", "sketch-select.ts", "sketch.ts", "body-dimension.ts", "rebuild.ts", "timeline-edits.ts", "delete-ask.ts"];

interface Plant {
  name: string;
  file: string;
  find: string;
  replace: string;
  /** The start of the title of the test that catches it. */
  caught: string;
}
const PLANTS: Plant[] = [
  { name: "edges-not-held", file: "snap-holds.ts", find: "return kind === null || middle === undefined ? []", replace: "return true ? []", caught: "hand-worked: a pocket" },
  { name: "row-and-column-swapped", file: "snap-holds.ts", find: "[follow(snap.column, 0), follow(snap.row, 1)]", replace: "[follow(snap.row, 1), follow(snap.column, 0)]", caught: "hand-worked: a circle in line" },
  { name: "a-disc-seen-edge-on-forgotten", file: "snap-holds.ts", find: 't.kind !== "endpoint" && Math.hypot', replace: 't.kind === "midpoint" && Math.hypot', caught: "hand-worked: a whole round edge" },
  { name: "the-last-shapes-holds-kept", file: "snap-holds.ts", find: "ownClicks(sketch, tool).length === 0 ? [] : asked", replace: "asked", caught: "a shape started over" },
  { name: "hold-numbered-after-its-point", file: "snap-holds.ts", find: "const id = `constraint-${doc.nextId}`;\n    const counting = { ...doc, nextId: counted(doc.nextId + 1) };", replace: "const id = `constraint-${doc.nextId + 1}`;\n    const counting = doc;", caught: "a hold's point is not drawn" },
  { name: "never-gives-way", file: "snap-holds.ts", find: "if (held.length === 0) return first;", replace: "return first;", caught: "a dimension a hold stands against" },
  { name: "all-holds-given-up", file: "snap-holds.ts", find: "if (held.length > 1)", replace: "if (held.length < 0)", caught: "a dimension a hold stands against" },
  { name: "fix-leaves-the-hold", file: "snap-holds.ts", find: "if (free !== doc) {", replace: "if (free === null) {", caught: "a width typed over, Fix" },
  { name: "pulled-off-by-the-slide", file: "snap-holds.ts", find: '=== "horizontal" ? to[1] - p.y : to[0] - p.x', replace: '=== "horizontal" ? to[0] - p.x : to[1] - p.y', caught: "boundary: pulled 0.9" },
  { name: "a-persons-own-point-hidden", file: "document.ts", find: " && made < at ? [", replace: " ? [", caught: "a person's own point" },
  { name: "axis-left-to-the-body", file: "snap-holds.ts", find: "p === null || p[k] === 0", replace: "p === null", caught: "hand-worked: a line-up on the sketch's own axis" },
  { name: "greyed-by-a-line-up", file: "document.ts", find: "content === undefined || holds.size === 0 ? content : {", replace: "content === undefined || holds.size >= 0 ? content : {", caught: "hand-worked: a body suppressed greys" },
  { name: "corner-snap-not-greyed", file: "document.ts", find: "content.pins!.filter((p) => !holds.has(p.point))", replace: "[]", caught: "hand-worked: a body suppressed greys" },
  { name: "line-up-refuses-a-drag", file: "timeline-edits.ts", find: "free === doc ? asked", replace: "free !== null ? asked", caught: "a body goes past" },
  { name: "deleting-asks-over-a-line-up", file: "delete-ask.ts", find: "= lineUpsLetGo(was, was.sketches.map((s) => s.id), id);", replace: "= was;", caught: "a body goes past" },
  { name: "origin-not-spared", file: "wont-follow.ts", find: "!s.onOrigin && ", replace: "", caught: "hand-worked: the line is said" },
  { name: "part-said-as-all", file: "wont-follow.ts", find: 'loose.length === drawn.length ? "all" : "part"', replace: '"all"', caught: "hand-worked: the line is said" },
];

/** The titles of snap-holds.test.ts's tests that fail with `plant` made (or none), and how many ran. */
async function failing(plant: Plant | null): Promise<{ failed: string[]; ran: number; out: string }> {
  const dir = mkdtempSync(join(tmpdir(), "planted-"));
  try {
    const copy = (from: URL, name: string) => {
      let text = readFileSync(from, "utf8");
      if (plant?.file === name) {
        assert.equal(text.split(plant.find).length, 2, `${plant.name}: the text to replace must be in ${name} exactly once: ${plant.find}`);
        text = text.replace(plant.find, () => plant.replace);
      }
      text = text.replace(/from "(\.[^"]+)"/g, (_, g: string) => {
        const real = new URL(g, from);
        const planted = COPIED.find((f) => real.pathname.endsWith(`/design/src/${f}`));
        return `from "${planted ? pathToFileURL(join(dir, planted)).href : real.href}"`;
      });
      // A temporary folder has no packages of its own.
      text = text.replace(/from "(@fission\/[^"]+)"/g, (_, g: string) => `from "${import.meta.resolve(g)}"`);
      writeFileSync(join(dir, name), text);
    };
    for (const f of COPIED) copy(new URL(`../src/${f}`, import.meta.url), f);
    copy(new URL("./snap-holds.test.ts", import.meta.url), "snap-holds.test.ts");
    // Without this test's own runner context, which would make the child report to it instead of printing.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "--test", "--test-reporter=tap", join(dir, "snap-holds.test.ts")], { env, cwd: new URL("..", import.meta.url) });
    let out = "";
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (out += d));
    await new Promise((r) => child.on("close", r));
    return { failed: [...out.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]), ran: [...out.matchAll(/^(?:not )?ok \d+ /gm)].length, out };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("with nothing planted, the copies pass every test", async () => {
  const { failed, ran, out } = await failing(null);
  assert.deepEqual(failed, [], out);
  assert.ok(ran >= 15, `${ran} tests ran\n${out}`);
});

for (const plant of PLANTS)
  test(`planted: ${plant.name} is caught`, async () => {
    const { failed, out } = await failing(plant);
    assert.ok(failed.some((t) => t.startsWith(plant.caught)), `caught by "${plant.caught}", not by ${JSON.stringify(failed)}\n${out.slice(0, 2000)}`);
  });
