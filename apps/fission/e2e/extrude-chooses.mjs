// Browser check of Extrude choosing New body or Cut by itself (`?combine`, extrude-auto.ts): a circle on a box's top typed
// into the box is a red Cut and OK makes the hole; out of it, a separate piece; Flip chooses again each way; a pick by
// hand stays. Box 1 is 60 × 40 × 30 (72,000 mm³) with a circle of radius 5 on its top: 10 deep takes away 250π =
// 785.4 mm³, less what an STL's polygon leaves of the circle. 1280 px with a mouse and 375 px with taps. Screenshots go
// to E2E_SHOTS when set. Port 4879.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { preview } from "vite";
import { emptyProject, projectToJson } from "../../../packages/core/src/index.ts";
import { addFaceSketch, drawCircle, drawnFrame, facePlane, partDocument } from "../../../workspaces/design/src/index.ts";
import { launch, listenErrors } from "./browser.mjs";
import { closePanels, openPanel } from "./start.mjs";

const server = await preview({ preview: { port: 4879, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const s = addFaceSketch(partDocument("box", 60, 40, 30), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 30]));
const file = projectToJson({ ...emptyProject("Hole"), workspaces: { design: drawCircle(s.doc, s.id, [30, 20], 5).doc } });

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const operationIs = (page, op, what) => until(page, (v) => document.querySelector("#extrude-operation input:checked")?.value === v, op, what);
const rebuilt = (page) => until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");

/** The volume the STL holds: the signed tetrahedra from the origin. */
async function volume(page, tap) {
  await closePanels(page, tap);
  const save = "#toolbar [data-op=export_stl]";
  const [dl] = await Promise.all([page.waitForEvent("download"), tap ? page.tap(save) : page.click(save)]);
  const b = readFileSync(await dl.path());
  let v = 0;
  for (let t = 0; t < b.readUInt32LE(80); t++) {
    const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => b.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    v += (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }
  return v;
}

let failed = 0;
try {
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    try {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true, ...(shots && { deviceScaleFactor: 2 }) });
      const page = await context.newPage();
      listenErrors(page, errors);
      const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
      const shot = (name) => shots && page.screenshot({ path: `${shots}/extrude-chooses-${name}-${width}.png` });
      await page.goto("http://localhost:4879/?test-hooks&combine#design");
      await page.locator("#start-hint").waitFor();
      await page.setInputFiles("#open-file", { name: "hole.spindle", mimeType: "application/json", buffer: Buffer.from(file) });
      await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 2, null, "the file open");
      await rebuilt(page);
      await closePanels(page, tap);
      await press("#extrude");
      await until(page, () => /makes a closed outline/.test(document.getElementById("extrude-status")?.textContent ?? ""), null, "the circle closed");
      if (tap) await openPanel(page, "properties", true);
      await page.fill("#extrude-distance", "10");
      await until(page, () => document.getElementById("extrude-panel").dataset.previewVolume !== "", null, "the preview up");
      await operationIs(page, "new", "out of the box, a new body");
      assert.equal(await page.textContent("#extrude-what"), "This adds a separate piece. It does not cut a hole.");
      await shot("out");
      await press("#extrude-flip");
      await operationIs(page, "cut", "turned into the box, a Cut");
      await until(page, () => document.querySelector("#viewport").dataset.previewTint === "red", null, "the preview red");
      assert.match(await page.textContent("#extrude-what"), /^The extrude is cut from Body 1\./);
      assert.equal(await page.inputValue("#extrude-distance"), "-10");
      await shot("into");
      // On a laptop OK and Cancel stay whole and in reach however long the panel is.
      const reach = await page.$eval("#extrude-ok", (ok) => {
        const [r, panel] = [ok.getBoundingClientRect(), document.getElementById("properties").getBoundingClientRect()];
        return { inside: r.bottom <= panel.bottom && r.top >= panel.top, onTop: ok.contains(document.elementFromPoint((r.left + r.right) / 2, r.bottom - 2)) };
      });
      if (!tap) {
        assert.deepEqual(reach, { inside: true, onTop: true }, "OK in view");
        // One key each, from the Distance box and with the cursor nowhere.
        await page.focus("#extrude-distance");
        await page.keyboard.press("a");
        await operationIs(page, "join", "A in the box: Add to it");
        assert.equal(await page.inputValue("#extrude-distance"), "-10", "the letter is not typed");
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press("x");
        await operationIs(page, "cut", "X: Cut away");
        if (shots) {
          await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
          await shot("light");
          await page.evaluate(() => delete document.documentElement.dataset.theme);
        }
      }
      // Picked by hand, New body stays through Flip and back.
      await page.click('#extrude-operation input[value="new"]');
      await press("#extrude-flip");
      await press("#extrude-flip");
      await until(page, () => document.querySelector("#viewport").dataset.previewTint === "", null, "no tint");
      assert.equal(await page.inputValue("#extrude-operation input:checked"), "new");
      // Opened again it chooses again; OK straight after typing.
      await press("#extrude-cancel");
      await closePanels(page, tap);
      await press("#extrude");
      await until(page, () => /makes a closed outline/.test(document.getElementById("extrude-status")?.textContent ?? ""), null, "the circle closed again");
      if (tap) await openPanel(page, "properties", true);
      await page.fill("#extrude-distance", "-10");
      await press("#extrude-ok");
      await until(page, () => document.getElementById("extrude-panel")?.hidden === true, null, "the panel closes");
      await rebuilt(page);
      const v = await volume(page, tap);
      assert.ok(v > 72000 - 250 * Math.PI && v < 72000 - 0.98 * 250 * Math.PI, `a hole 10 deep: ${v} mm³`);
      await shot("made");
      await context.close();
      console.log(`ok - ${width} px: into the box a hole, out of it a piece, a pick by hand kept`);
    } catch (e) {
      failed++;
      console.log(`not ok - ${width} px\n  ${e.message}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) console.log(`not ok - page errors: ${errors.join("; ")}`), failed++;
process.exit(failed > 0 ? 1 : 0);
