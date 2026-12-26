// Browser check of Flip carrying what stands on an extrude's ends (bug-reports #75, Design data version 38). A block
// 20 × 20 × 10 with a peg 4 × 4 × 5 out of its top and one 6 × 2 × 3 out of its bottom, z −3..15: 4,000 + 80 + 36 =
// 4,116 mm³. Flipped in Edit feature the block is z −10..0 and the pegs still stand out of it, z −15..3. Undo puts it all
// back. 1280 px with a mouse and 375 px with taps. Screenshots go to E2E_SHOTS when set. Port 4882.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { preview } from "vite";
import { emptyProject, projectToJson } from "../../../packages/core/src/index.ts";
import { addFaceSketch, addSketch, drawnFrame, drawRectangle, facePlane, partDocument } from "../../../workspaces/design/src/index.ts";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { bounds, launch, listenErrors } from "./browser.mjs";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4882, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const s = addSketch({ ...partDocument("box", 1, 1, 1), nextId: 1, profiles: [], sketches: [], timeline: { features: [] }, bodies: [], nextBody: 1 });
const block = extrudeSketch(drawRectangle(s.doc, s.id, [0, 0], [20, 20]).doc, s.id, 10);
const up = addFaceSketch(block.doc, { plane: facePlane(block.id, "end"), feature: block.id }, drawnFrame([0, 0, 1], [10, 10, 10]));
const top = extrudeSketch(drawRectangle(up.doc, up.id, [2, 3], [6, 7]).doc, up.id, 5);
const down = addFaceSketch(top.doc, { plane: facePlane(block.id, "start"), feature: block.id }, drawnFrame([0, 0, -1], [10, 10, 0]));
const bottom = extrudeSketch(drawRectangle(down.doc, down.id, [10, 12], [16, 14]).doc, down.id, 3);
const file = projectToJson({ ...emptyProject("Pegs"), workspaces: { design: bottom.doc } });

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const rebuilt = (page) => until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");

/** The STL's volume (the signed tetrahedra from the origin) and its lowest and highest z. */
async function stl(page, tap) {
  await closePanels(page, tap);
  const button = "#toolbar [data-op=export_stl]";
  const [dl] = await Promise.all([page.waitForEvent("download"), tap ? page.tap(button) : page.click(button)]);
  const b = readFileSync(await dl.path());
  let v = 0;
  const points = [];
  for (let t = 0; t < b.readUInt32LE(80); t++) {
    const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => b.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    v += (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
    points.push(p, q, r);
  }
  const [, , [lo, hi]] = bounds(points);
  return [Math.round(v * 1e3) / 1e3, lo, hi];
}

let failed = 0;
try {
  await Promise.all(
    [[1280, 800, false], [375, 667, true]].map(async ([width, height, tap]) => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true, ...(shots && { deviceScaleFactor: 2 }) });
      try {
        const page = await context.newPage();
        listenErrors(page, errors);
        const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
        const shot = (n) => shots && page.screenshot({ path: `${shots}/flip-pegs-${n}-${width}.png` });
        await page.goto("http://localhost:4882/?test-hooks#design");
        await page.locator("#start-hint").waitFor();
        await page.setInputFiles("#open-file", { name: "pegs.spindle", mimeType: "application/json", buffer: Buffer.from(file) });
        await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 6, null, "the file open");
        await rebuilt(page);
        assert.deepEqual(await stl(page, tap), [4116, -3, 15], "as drawn");
        await shot("before");
        const item = `#timeline [data-item="${block.id}"]`;
        if (tap) {
          await page.tap(item);
          await page.tap(`#timeline [data-more="${block.id}"]`);
        } else await page.click(item, { button: "right" });
        await press("#row-menu-edit");
        await until(page, () => document.getElementById("feature-edit")?.hidden === false, null, "Edit feature open");
        await press("#edit-flip");
        await press("#feature-edit-ok");
        await until(page, () => document.getElementById("feature-edit")?.hidden !== false, null, "Edit feature closed");
        await rebuilt(page);
        assert.deepEqual(await stl(page, tap), [4116, -15, 3], "flipped, the pegs out of the block");
        await shot("after");
        await closePanels(page, tap);
        await press("#undo");
        await rebuilt(page);
        assert.deepEqual(await stl(page, tap), [4116, -3, 15], "undone");
        console.log(`ok - ${width} px: Flip carries both pegs, and Undo puts them back`);
      } catch (e) {
        failed++;
        console.log(`not ok - ${width} px\n  ${e.message}`);
        if (shots) await context.pages()[0]?.screenshot({ path: `${shots}/flip-pegs-failed-${width}.png` });
      } finally {
        await context.close();
      }
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) console.log(`not ok - page errors: ${errors.join("; ")}`), failed++;
process.exit(failed > 0 ? 1 : 0);
