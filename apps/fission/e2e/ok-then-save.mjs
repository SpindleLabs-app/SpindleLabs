// Browser check: Save while the design is not settled (app-wide hunt 2026-12-22, bug-reports #31).
// S1 (A3-2): OK on a Move, then Save at once (Ctrl+S, the Save icon, Save as plain JSON) while the kernel still checks
//   the OK. The file was written without the Move and the page said Saved. Rule: Save waits for the OK, as Open does,
//   so the file holds the step; the control (the OK landed first) holds it too.
// S2 (A3-1): the box's width typed, another workspace opened before the rebuild landed, then Save. The file held the new
//   width but the old solid as its mesh cache, stamped as made from the new design. Rule: the cache, when there is one,
//   is the solid of the design saved (90 mm wide), never the one before.
// S3 (A3-3): File > Save picture while an opened package's saved shapes still show. The picture was of the saved
//   shapes, not the design. Rule: Save picture waits for the design's own solids.
// The kernel's answers are held `window.kernelDelay` ms. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { chooseFile, startWithBox, switchTo } from "./start.mjs";
import { pinProperties } from "./properties.mjs";
import { manifestOf, packageEntries, projectText } from "./saved-project.mjs";

const PORT = 4873;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();

const until = (page, fn, arg, what, timeout = 40000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const calm = async (page) => {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false" && !window.fissionTest.historyBusy() && document.querySelector("#save-status")?.dataset.state === "saved", null, "calm");
  await page.waitForTimeout(600);
};
const items = (page) => page.$$eval("#timeline li[data-item]", (l) => l.map((li) => li.dataset.item).join(" "));
const download = async (page, how) => {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), how()]);
  return readFileSync(await d.path());
};
const features = (text) => JSON.parse(text).workspaces.design.timeline.features;
/** The mesh cache's first body: its x extent and whether its stamp says it was made from the history saved beside it. */
function cacheOf(bytes) {
  const part = packageEntries(bytes).find((e) => e.name === "mesh.json");
  if (!part) return null;
  const cache = JSON.parse(part.data.toString("utf8"));
  const history = manifestOf(bytes).parts.find((p) => p.role === "history");
  const body = cache.bodies[0];
  return { width: Math.round(body.max[0] - body.min[0]), stampedFresh: cache.source.historySha256 === history.sha256 };
}

let failed = 0;
async function check(name, fn) {
  if (!chosen(name, (only, n) => n.startsWith(only))) return;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      const wait = window.kernelDelay ?? 0;
      if (wait > 0 && message?.op !== undefined) return void setTimeout(() => send.call(this, message, ...rest), wait);
      return send.call(this, message, ...rest);
    };
  });
  const errors = [];
  listenErrors(page, errors);
  try {
    await page.goto(`http://localhost:${PORT}/?test-hooks#design`);
    await startWithBox(page);
    await calm(page);
    await fn(page);
    assert.deepEqual(errors, [], "no page errors");
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`NOT OK - ${name}\n  ${(e.stack ?? String(e)).split("\n").slice(0, 5).join("\n  ")}\n  page errors ${JSON.stringify(errors)}`);
  } finally {
    await context.close();
  }
}

try {
  for (const held of [0, 1500]) {
    for (const how of ["Ctrl+S", "the Save icon", "Save as plain JSON"]) {
      await check(`S1 (${held ? `kernel held ${held} ms` : "control: the OK landed first"}): a Move's OK, then ${how}: the file holds the Move`, async (page) => {
        await page.click("#insert");
        await page.click("#insert-box");
        await until(page, () => document.getElementById("move-panel")?.hidden === false, null, "the Move open");
        await page.fill("#move-x", "60");
        await page.waitForTimeout(400);
        await page.evaluate((d) => (window.kernelDelay = d), held);
        await page.click("#move-ok");
        if (held) assert.equal(await page.evaluate(() => window.fissionTest.historyBusy()), true, "the OK is still being checked when Save is pressed");
        else await until(page, () => document.getElementById("move-panel")?.hidden === true, null, "the Move recorded");
        const press = how === "Ctrl+S" ? () => page.keyboard.press("Control+s") : how === "the Save icon" ? () => page.click("#save") : () => chooseFile(page, "file-save-plain");
        const bytes = await download(page, press);
        await page.evaluate(() => (window.kernelDelay = 0));
        await calm(page);
        const text = how === "Save as plain JSON" ? bytes.toString("utf8") : projectText(bytes);
        const inFile = features(text).map((f) => `${f.id}:${f.intent.type}`).join(" ");
        console.log(`  S1 held ${held}, ${how}: file [${inFile}], design [${await items(page)}]`);
        assert.equal(features(text).length, 3, "box, box and the Move in the file");
        assert.equal(features(text)[2].intent.type, "move");
        assert.equal(features(text)[2].intent.parameters.x, 60);
        assert.equal(await page.textContent("#file-status"), "", "nothing left said once saved");
      });
    }
  }
  for (const ws of ["slice", "laser"]) {
    await check(`S2 (kernel held 700 ms): width 40 -> 90, ${ws} opened during the rebuild, then Save: the cache is the 90 mm box or none`, async (page) => {
      await pinProperties(page);
      await page.evaluate(() => (window.kernelDelay = 700));
      await page.fill("#width", "90");
      await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "true", null, "rebuilding");
      await switchTo(page, ws);
      await until(page, (w) => document.body.dataset.activeWorkspace === w, ws, `${ws} open`, 8000);
      await page.evaluate(() => (window.kernelDelay = 0));
      await page.waitForTimeout(4000);
      const bytes = await download(page, () => page.keyboard.press("Control+s"));
      const width = features(projectText(bytes))[0].intent.parameters.width;
      const cache = cacheOf(bytes);
      console.log(`  S2 ${ws}: history width ${width}; cache ${JSON.stringify(cache)}`);
      assert.equal(width, 90);
      if (cache !== null) assert.deepEqual(cache, { width: 90, stampedFresh: true }, "the cache is the design saved");
      // Back in Design once the rebuild drew it, a save has the right cache (the control).
      await page.evaluate(() => (location.hash = "#design"));
      await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design again");
      await calm(page);
      const again = cacheOf(await download(page, () => page.keyboard.press("Control+s")));
      assert.deepEqual(again, { width: 90, stampedFresh: true }, "saved from Design: the 90 mm box");
    });
  }
  await check("S3 (kernel held 2500 ms): Save picture while an opened package's saved shapes show: the picture waits for the design", async (page) => {
    const saved = await download(page, () => page.keyboard.press("Control+s"));
    assert.equal(cacheOf(saved)?.width, 40, "the package carries a cache");
    await page.evaluate(() => (window.kernelDelay = 2500));
    await page.setInputFiles("#open-file", { name: "box.spindle", mimeType: "application/octet-stream", buffer: saved });
    await until(page, () => document.querySelector("#viewport")?.dataset.savedShapes !== undefined, null, "the saved shapes shown", 10000);
    const picture = page.waitForEvent("download", { timeout: 40000 });
    await chooseFile(page, "file-save-picture");
    await page.waitForTimeout(300);
    const early = await Promise.race([picture.then(() => "saved"), page.waitForTimeout(200).then(() => "waiting")]);
    const shapesThen = await page.evaluate(() => document.querySelector("#viewport")?.dataset.savedShapes !== undefined);
    console.log(`  S3: picture ${early} while the saved shapes ${shapesThen ? "show" : "are gone"}`);
    assert.ok(!(early === "saved" && shapesThen), "no picture while the saved shapes show");
    await page.evaluate(() => (window.kernelDelay = 0));
    await picture;
    assert.equal(await page.evaluate(() => document.querySelector("#viewport")?.dataset.savedShapes), undefined, "the picture came once the design's own solid showed");
  });
} finally {
  await browser.close();
  await server.close?.();
  server.httpServer?.close();
}
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
