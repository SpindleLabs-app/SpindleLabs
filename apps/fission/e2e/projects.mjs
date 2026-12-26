// Browser check of File > Projects in this browser… (U6a; round 2 hunt A2, A3), in a real Chromium:
//   A2  after File > Open, the project you had (never saved as a file) is listed and opens again, and a reload then
//       opens it (it was the one listed first);
//   A3  a stale tab's change kept "(kept copy)" is listed and opens; A5's too (a refused tab's edits, kept apart
//       when another project opens from the list);
//   Delete asks first, Keep it keeps it, Delete takes it out of the list for good (a reload doesn't bring it back), and
//       the open project offers no Delete;
//   a stored project that can't be read is refused in the dialog with why, and the open project stays as it was;
//   at 375 px with touch the dialog fills the screen, Close and every button are 44 px tall, nothing runs off the side.
// Screenshots (SHOTS=<dir>) at 1280 and 375 px. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectText } from "./saved-project.mjs";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { chooseFile, openPanel, startWithBox } from "./start.mjs";

const PORT = 4614;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/`;
const browser = await launch();
const shots = process.env.SHOTS;
const errors = [];

let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const volume = async (page, want) => {
  try {
    await page.waitForFunction((w) => document.querySelector("#volume")?.textContent === w, want, { timeout: 15000 });
  } catch {
    const now = await page.evaluate(() => [document.querySelector("#volume")?.textContent, document.querySelector("#file-status")?.textContent, document.querySelector("#projects-status")?.textContent].join(" | "));
    assert.fail(`the volume ${want}: timed out, showing ${now}`);
  }
};
const saved = (page) => until(page, () => document.querySelector("#save-status").dataset.state === "saved", null, "Saved");

async function fresh(width = 1280, touch = false) {
  const context = await browser.newContext({ viewport: { width, height: width > 700 ? 800 : 667 }, hasTouch: touch, isMobile: touch, colorScheme: "dark" });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(url + "#design");
  await startWithBox(page, touch); // 40 · 30 · 20 = 24,000 mm³
  await pinProperties(page);
  await saved(page);
  return { context, page };
}
async function typeWidth(page, value, tap = false) {
  await openPanel(page, "properties", tap);
  await page.click("#width");
  await page.fill("#width", value);
}
async function saveFile(page, tap = false) {
  const [download] = await Promise.all([page.waitForEvent("download"), tap ? chooseFile(page, "file-save", true) : page.click("#save")]);
  return JSON.parse(projectText(readFileSync(await download.path())));
}
const openFile = (page, name, file) => page.setInputFiles("#open-file", { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
const showList = async (page, tap = false) => {
  await chooseFile(page, "file-projects", tap);
  await until(page, () => document.querySelector("#projects")?.open && document.querySelectorAll("#projects-items .project-row").length > 0, null, "the list");
};
/** The list as [name, when, buttons] rows; the open one's "Open now", where the others have their buttons, after its when. */
const listed = (page) =>
  page.$$eval("#projects-items .project-row", (rows) => rows.map((r) => [r.querySelector(".project-row-name").textContent, r.querySelector(".project-row-when").textContent + (r.querySelector(".project-row-actions .project-row-now")?.textContent ?? ""), [...r.querySelectorAll("button")].map((b) => b.textContent)]));
/** The row of `name`, whether it shows the project or asks about it. */
const rowButton = (page, name, cls) => page.locator("#projects-items .project-row", { has: page.locator(":is(.project-row-name, .project-row-question)", { hasText: name }) }).locator(`.${cls}`);
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);

/** A2's start: a 50-wide box kept only in this browser (30,000 mm³), then File > Open of a 60-wide file (36,000 mm³). */
async function openedOver(width = 1280, touch = false) {
  const { context, page } = await fresh(width, touch);
  const file = await saveFile(page, touch);
  file.name = "Sixty";
  file.workspaces.design.timeline.features[0].intent.parameters.width = 60; // 60 · 30 · 20 = 36,000 mm³
  await typeWidth(page, "50", touch);
  await volume(page, "30,000 mm³"); // 50 · 30 · 20: the user's own work, never saved as a file
  await saved(page);
  await openFile(page, "sixty.spindle", file);
  await volume(page, "36,000 mm³");
  await saved(page);
  return { context, page };
}

try {
  await check("A2: after Open, the project you had is listed, opens again, and a reload then opens it", async () => {
    const { context, page } = await openedOver();
    await showList(page);
    const rows = await listed(page);
    assert.deepEqual(
      rows.map(([name, when, buttons]) => [name, /Open now$/.test(when), buttons]),
      [
        ["Sixty", true, []], // the opened file, first and open: nothing to open, no Delete
        ["Untitled", false, ["Open", "Delete"]], // the 50-wide box
      ],
    );
    assert.match(rows[1][1], /^Saved just now$/);
    await shot(page, "projects-list-1280");
    await rowButton(page, "Untitled", "project-open").click();
    await volume(page, "30,000 mm³");
    assert.equal(await page.$eval("#projects", (d) => d.open), false, "Open closed the dialog");
    await saved(page);
    // Undo has nothing of the file: it opened as a fresh start, as Open does.
    await page.reload();
    await volume(page, "30,000 mm³"); // brought forward: the project a reload opens
    await showList(page);
    assert.deepEqual((await listed(page)).map(([n, w]) => [n, /Open now$/.test(w)]), [["Untitled", true], ["Sixty", false]]);
    // And back to the file's project, edits and all.
    await rowButton(page, "Sixty", "project-open").click();
    await volume(page, "36,000 mm³");
    await typeWidth(page, "70");
    await volume(page, "42,000 mm³"); // 70 · 30 · 20
    await saved(page);
    await page.reload();
    await volume(page, "42,000 mm³");
    await context.close();
  });

  await check("A3: a stale tab's change kept '(kept copy)' is listed and opens; the message says where", async () => {
    const { context, page } = await fresh();
    const id = await page.evaluate(() => document.body.dataset.projectId);
    const file = await saveFile(page);
    file.workspaces.design.timeline.features[0].intent.parameters.width = 77; // 77 · 30 · 20 = 46,200 mm³
    // A journal entry from a tab that went before storing it, made from an older stored state (base 1000 ms).
    await page.evaluate(({ id, text }) => localStorage.setItem(`panoshape.unsaved/${id}`, `@${Date.now()}~1000\n${text}`), { id, text: JSON.stringify(file) });
    await page.reload();
    await until(page, () => /kept copy/.test(document.querySelector("#file-status")?.textContent ?? ""), null, "the message");
    assert.match(await page.textContent("#file-status"), /"Untitled \(kept copy\)" \(File > Projects in this browser opens it\)/);
    await volume(page, "24,000 mm³"); // the newer work opens, as before
    await showList(page);
    assert.deepEqual((await listed(page)).map(([n]) => n), ["Untitled", "Untitled (kept copy)"]);
    await rowButton(page, "Untitled (kept copy)", "project-open").click();
    await volume(page, "46,200 mm³");
    await saved(page);
    await page.reload();
    await volume(page, "46,200 mm³");
    await context.close();
  });

  await check("Delete asks first, Keep it keeps it, Delete takes it out for good; the open project has no Delete", async () => {
    const { context, page } = await openedOver();
    await showList(page);
    await rowButton(page, "Untitled", "project-delete").click();
    assert.equal(await page.textContent("#projects-items .project-row-question"), "Delete “Untitled” from this browser? This can't be undone.");
    assert.equal(await page.locator(".project-row", { has: page.locator(".project-row-question") }).locator(".project-row-words").count(), 0, "the question takes the row's place");
    await shot(page, "projects-delete-ask-1280");
    await rowButton(page, "Untitled", "project-keep").click();
    assert.equal((await listed(page)).length, 2, "Keep it deleted nothing");
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains("project-delete")), true, "the focus is back on the row's Delete");
    await rowButton(page, "Untitled", "project-delete").click();
    await rowButton(page, "Untitled", "project-delete-sure").click();
    await until(page, () => document.querySelectorAll("#projects-items .project-row").length === 1, null, "one left");
    assert.deepEqual((await listed(page)).map(([n, , b]) => [n, b]), [["Sixty", []]]);
    await volume(page, "36,000 mm³"); // the open project untouched
    await page.keyboard.press("Escape");
    assert.equal(await page.$eval("#projects", (d) => d.open), false);
    await page.reload();
    await volume(page, "36,000 mm³");
    await showList(page);
    assert.deepEqual((await listed(page)).map(([n]) => n), ["Sixty"], "a reload doesn't bring it back");
    await context.close();
  });

  await check("a stored project that can't be read is refused in the dialog with why; the open project stays", async () => {
    const { context, page } = await openedOver();
    // Break the 50-wide box's stored text in IndexedDB (database "fission", store "kv"), as a damaged disk might.
    await page.evaluate(
      () =>
        new Promise((done, fail) => {
          const r = indexedDB.open("fission", 1);
          r.onsuccess = () => {
            const tx = r.result.transaction("kv", "readwrite");
            const kv = tx.objectStore("kv");
            const all = kv.getAllKeys();
            all.onsuccess = () => {
              const open = document.body.dataset.projectId;
              const other = all.result.find((k) => k.startsWith("project/") && k !== `project/${open}`);
              kv.put("{ not a project", other);
            };
            tx.oncomplete = () => (r.result.close(), done());
            tx.onerror = () => fail(tx.error);
          };
        }),
    );
    await showList(page);
    await rowButton(page, "Untitled", "project-open").click();
    await until(page, () => /^Can't open the stored project/.test(document.querySelector("#projects-status")?.textContent ?? ""), null, "the refusal");
    assert.equal(await page.$eval("#projects", (d) => d.open), true, "the dialog stays to say why");
    await volume(page, "36,000 mm³");
    assert.equal(await page.$eval("#save-status", (s) => s.dataset.state), "saved");
    await context.close();
  });

  await check("A5 with the list: a tab whose saves are refused keeps its edits as '(kept copy)' when another project is opened from the list, and lists it", async () => {
    const { context, page } = await openedOver(); // Sixty open (36,000 mm³), the 50-wide Untitled kept
    await showList(page);
    await rowButton(page, "Untitled", "project-open").click();
    await volume(page, "30,000 mm³");
    await saved(page);
    const other = await context.newPage(); // a second tab: it opens Untitled, the last project
    await other.goto(url + "#design");
    await volume(other, "30,000 mm³");
    await pinProperties(other);
    await typeWidth(page, "55"); // the first tab saves first: 55 · 30 · 20 = 33,000 mm³
    await volume(page, "33,000 mm³");
    await saved(page);
    await typeWidth(other, "70"); // refused in the second: 70 · 30 · 20 = 42,000 mm³
    await volume(other, "42,000 mm³");
    await until(other, () => /changed in another tab/.test(document.querySelector("#save-status").textContent), null, "the refusal");
    await showList(other);
    await rowButton(other, "Sixty", "project-open").click();
    await volume(other, "36,000 mm³");
    await until(other, () => /kept in this browser as a separate project, “Untitled \(kept copy\)”/.test(document.querySelector("#file-status").textContent), null, "what was kept apart, said");
    await showList(other);
    await other.screenshot({ path: "e2e/projects-kept-copy.png" });
    assert.deepEqual((await listed(other)).map(([n]) => n).sort(), ["Sixty", "Untitled", "Untitled (kept copy)"]);
    await rowButton(other, "Untitled (kept copy)", "project-open").click();
    await volume(other, "42,000 mm³"); // the refused edit, kept
    await context.close();
  });

  await check("375 px with touch: the list fills the screen, every button 44 px tall, nothing off the side; opens by tap", async () => {
    const { context, page } = await openedOver(375, true);
    await showList(page, true);
    const fit = await page.evaluate(() => {
      const d = document.querySelector("#projects").getBoundingClientRect();
      const buttons = [...document.querySelectorAll("#projects button")].map((b) => b.getBoundingClientRect());
      return { left: d.left, right: d.right, width: innerWidth, short: buttons.filter((b) => b.height < 44).length, off: buttons.filter((b) => b.left < 0 || b.right > innerWidth).length, scrolls: document.documentElement.scrollWidth > innerWidth };
    });
    assert.deepEqual(fit, { left: 0, right: 375, width: 375, short: 0, off: 0, scrolls: false });
    await shot(page, "projects-list-375");
    await rowButton(page, "Untitled", "project-delete").tap();
    await shot(page, "projects-delete-ask-375");
    await rowButton(page, "Untitled", "project-keep").tap();
    await rowButton(page, "Untitled", "project-open").tap();
    await volume(page, "30,000 mm³");
    await saved(page); // until then the mark says Saving… and leaving asks first, as after any change
    await page.reload();
    await volume(page, "30,000 mm³");
    await showList(page, true);
    await page.tap("#projects-close");
    assert.equal(await page.$eval("#projects", (d) => d.open), false, "Close shuts it");
    await context.close();
  });

  // Nightly issue #331 (the soak stalled): Save, File > New, then Open of that same file in one tab said "Not saved:
  // This project was changed in another tab", and the opened project was never stored. Save renames the project after
  // its file, which New's last autosave write stores; Open looked up the stored copy while that write was still
  // landing, read the save time from before it, and its first save was refused as if another tab had saved since.
  await check("#331: Save, New, then Open of that same file in one tab is stored, never 'changed in another tab'", async () => {
    const { context, page } = await fresh();
    for (let round = 1; round <= 3; round++) {
      const file = await saveFile(page);
      await chooseFile(page, "start-fresh");
      await page.click("#start-fresh-confirm");
      await until(page, () => document.querySelector("#viewport").dataset.shape === "none", null, `round ${round}: New`);
      await openFile(page, "box.spindle", file);
      await volume(page, "24,000 mm³");
      await until(page, () => document.querySelector("#save-status").dataset.state !== "saving", null, `round ${round}: the opened file's first save`);
      const status = await page.$eval("#save-status", (e) => `${e.dataset.state}: ${e.textContent}`);
      assert.equal(status, "saved: Saved", `round ${round}`);
    }
    await page.reload(); // the opened file is the project a reload brings back, stored and whole
    await volume(page, "24,000 mm³");
    await context.close();
  });

  assert.deepEqual(errors, [], "no page errors");
} catch (e) {
  failed++;
  console.log(`not ok - ${e.message}`);
} finally {
  await browser.close();
  await new Promise((done) => server.httpServer.close(done));
}
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("projects: all ok");
