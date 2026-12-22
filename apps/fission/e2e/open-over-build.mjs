// Browser check of opening a project while the one before it still builds: the small project opened over a design that
// takes the kernel most of a minute is built within a few seconds, and opened over an idle one it keeps the kernel.
// Run with `npm run e2e` (after `npm run build`); E2E_DIST=<folder> checks another build.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { emptyProject, projectToJson } from "../../../packages/core/src/index.ts";
import { insertPreset, partDocument } from "../../../workspaces/design/src/document.ts";
import { launch, listenErrors } from "./browser.mjs";

const SMALL = readFileSync(new URL("./combine-side-on.spindle", import.meta.url));
/** 300 spheres of about 1.6 m across: under 100 KB, and most of a minute for the kernel. */
function big() {
  let doc = partDocument("sphere", 800, 800, 800);
  for (let i = 1; i < 300; i++) doc = insertPreset(doc, "sphere", 800 + i, 800 + i, 800 + i).doc;
  const project = emptyProject("Many spheres");
  return Buffer.from(projectToJson({ ...project, workspaces: { ...project.workspaces, design: doc } }));
}

const server = await preview({ ...(process.env.E2E_DIST && { build: { outDir: process.env.E2E_DIST } }), preview: { port: 4272, strictPort: true }, logLevel: "error" });
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errors = [];
listenErrors(page, errors);
let failed = 0;
try {
  // Counts the kernels started: each is a Worker.
  await page.addInitScript(() => {
    window.__kernels = 0;
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url, options) {
        super(url, options);
        if (/kernel/.test(String(url))) window.__kernels++;
      }
    };
  });
  await page.goto("http://localhost:4272/#design");
  await page.waitForFunction(() => /kernel v\d/.test(document.querySelector("#version")?.textContent ?? ""), null, { timeout: 60000 });
  const open = (name, buffer) => page.setInputFiles("#open-file", { name, mimeType: "application/octet-stream", buffer });
  /** Until the small project's one item list and volume show, and its build has ended. */
  const built = (timeout) =>
    page.waitForFunction(
      () => document.querySelector("#project-name")?.value === "Rod beside a box" && /\d/.test(document.querySelector("#volume")?.textContent ?? "") && document.querySelector("[data-rebuilding]")?.dataset.rebuilding === "false",
      null,
      { timeout },
    );
  await open("small.spindle", SMALL);
  await built(20000);
  const volume = await page.textContent("#volume");
  const kernels = await page.evaluate(() => window.__kernels);
  await open("small.spindle", SMALL);
  await page.waitForTimeout(3000);
  await built(20000);
  assert.equal(await page.evaluate(() => window.__kernels), kernels, "opening over an idle design keeps the kernel");
  console.log("PASS opened over an idle design, the kernel is kept");

  await open("many.spindle", big());
  await page.waitForFunction(() => document.querySelector("#project-name")?.value === "Many spheres", null, { timeout: 20000 });
  await page.waitForTimeout(2000); // the kernel is at it
  const started = Date.now();
  await open("small.spindle", SMALL);
  await built(15000);
  console.log(`PASS opened over a design still building, a small project is built after ${((Date.now() - started) / 1000).toFixed(1)} s`);
  assert.equal(await page.textContent("#volume"), volume, "the same volume as on its own");
  assert.equal(await page.locator("#timeline li.failed, #timeline li[data-failed]").count(), 0, "nothing red");
  assert.deepEqual(errors, []);
  console.log("PASS its volume is the same as on its own, nothing is red and the page had no errors");
} catch (e) {
  failed++;
  console.log(`FAIL ${e.message.split("\n").slice(0, 4).join(" | ")}`);
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
process.exit(failed ? 1 : 0);
