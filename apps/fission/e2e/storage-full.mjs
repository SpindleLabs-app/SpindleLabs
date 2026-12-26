// Browser check of a store that is really full (export hunt 2026-11-12, SL #643): Chromium's quota for the page is
// capped a little over what it uses (CDP Storage.overrideQuotaForOrigin) and a filler database takes the rest, so the
// next write of any size gets a real QuotaExceededError. Then the ways out a person would try:
// - deleting an old project from File > Projects in this browser makes room (item 2: it was refused, in the words of
//   a save, because a full store refuses any step that writes, even one that makes it smaller).
// - opening the other project and coming back shows the change the store had no room for, not the older state (item 3);
// - with no room in the unsaved-changes journal either, Open and Projects ask before the design goes (bug-reports #80);
// - once there is room again the save is tried again by itself (item 5);
// - site data cleared under the open app: the design on screen is stored again, so a reload opens it (item 4).
// Chromium only: the other engines have no quota override (the storage package's unit tests cover the rule there).
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectText } from "./saved-project.mjs";
import { preview } from "vite";
import { browserName, launch, listenErrors } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { chooseFile, startWithBox } from "./start.mjs";

if (browserName !== "chromium") {
  console.log(`storage-full: skipped in ${browserName} (needs Chromium's quota override)`);
  process.exit(0);
}
const PORT = 4795;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const origin = `http://localhost:${PORT}`;
const browser = await launch();
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${String(e.message ?? e).split("\n").join("\n  ")}`);
  }
}

const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const saved = (page) => until(page, () => document.querySelector("#save-status").dataset.state === "saved", null, "Saved");
const notSaved = (page) => until(page, () => document.querySelector("#save-status").dataset.state === "error", null, "Not saved", 30000);
const volume = (page, want) => until(page, (w) => document.querySelector("#volume")?.textContent === w, want, `the volume ${want}`);
const status = (page) => page.$eval("#save-status", (e) => e.textContent);
async function typeWidth(page, value) {
  await page.click("#width");
  await page.fill("#width", value);
}
async function saveFile(page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#save")]);
  return projectText(readFileSync(await download.path()));
}
const showList = async (page) => {
  await chooseFile(page, "file-projects");
  await until(page, () => document.querySelector("#projects")?.open && document.querySelectorAll("#projects-items .project-row").length > 0, null, "the projects list");
};
const rows = (page) => page.$$eval("#projects-items .project-row", (rs) => rs.map((r) => `${r.querySelector(".project-row-name").textContent}${r.dataset.open !== undefined ? " (open)" : ""}`));

/** A fresh page with two kept projects: "Untitled" (the box 50 wide, 30,000 mm³) and "Second" (45 wide, 27,000 mm³), Second open. */
async function twoProjects() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  listenErrors(page, errors);
  await page.goto(`${origin}/?test-hooks#design`);
  await startWithBox(page);
  await pinProperties(page);
  await saved(page);
  await typeWidth(page, "50");
  await volume(page, "30,000 mm³");
  await page.waitForTimeout(1300);
  await saved(page);
  const file = await saveFile(page);
  await page.setInputFiles("#open-file", { name: "second.spindle", mimeType: "application/json", buffer: Buffer.from(file.replace(/"width": ?50/, '"width": 45').replace(/"name": ?"[^"]*"/, '"name": "Second"')) });
  await volume(page, "27,000 mm³");
  await page.waitForTimeout(1500);
  await saved(page);
  await pinProperties(page);
  return { context, page, errors, cdp: await context.newCDPSession(page) };
}

/** Caps the page's quota a little over what it uses and fills the rest, so the next write of any size is refused. */
async function fillStorage(page, cdp, headroom = 300_000) {
  const { usage } = await cdp.send("Storage.getUsageAndQuota", { origin });
  await cdp.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: usage + headroom });
  await page.evaluate(async () => {
    const db = await new Promise((ok) => {
      const r = indexedDB.open("filler", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("f");
      r.onsuccess = () => ok(r.result);
    });
    let n = 0;
    for (const size of [50_000, 5_000, 500, 50])
      for (;;) {
        const s = Array.from({ length: size }, () => String.fromCharCode(33 + Math.floor(Math.random() * 90))).join("");
        const ok = await new Promise((done) => {
          const tx = db.transaction("f", "readwrite");
          tx.objectStore("f").put(s, "k" + n++);
          tx.oncomplete = () => done(true);
          tx.onabort = () => done(false);
        });
        if (!ok) break;
      }
    db.close();
  });
}

try {
  await check("storage full: an edit says Not saved, and deleting the other project from the list makes room and is not refused", async () => {
    const { context, page, errors, cdp } = await twoProjects();
    await fillStorage(page, cdp);
    await typeWidth(page, "60");
    await volume(page, "36,000 mm³");
    await notSaved(page);
    assert.match(await status(page), /^Not saved: browser storage is full/);
    await showList(page);
    assert.deepEqual(await rows(page), ["Second (open)", "Untitled"]);
    const other = page.locator("#projects-items .project-row:not([data-open])").first();
    await other.locator(".project-delete").click();
    await other.locator(".project-delete-sure").click();
    await until(page, () => document.querySelectorAll("#projects-items .project-row").length === 1, null, "the deleted project leaving the list").catch(async (e) => {
      assert.fail(`${e.message}; the dialog says "${await page.$eval("#projects-status", (s) => s.textContent)}"`);
    });
    assert.deepEqual(await rows(page), ["Second (open)"]);
    assert.equal(await page.$eval("#projects-status", (s) => s.textContent), "", "no refusal is shown");
    // It is gone from the store itself, not only from the list: its text and its listing.
    const left = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const r = indexedDB.open("fission");
          r.onsuccess = () => {
            const q = r.result.transaction("kv").objectStore("kv").getAllKeys();
            q.onsuccess = () => {
              r.result.close();
              resolve(q.result.filter((k) => String(k).startsWith("project/")).length);
            };
          };
        }),
    );
    assert.equal(left, 1, "one project's text is left in the store");
    assert.deepEqual(errors, []);
    await context.close();
  });

  await check("storage full: a design never stored, open in two tabs: once there is room, the tab left behind never puts its old state over the other's saved work, and a change of its own is kept apart (bug-reports #47)", async () => {
    // As the engines hunt did it (22 Dec 2026): a new design made with no room, reloaded, opened in a second tab; room
    // is made; tab 1 types width 60 (60 × 30 × 20 = 36,000 mm³) and says Saved. Untouched, tab 2 tried its own failed
    // save again within 30 s and put 50 back. The wait below is longer than that.
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const open = async () => {
      const page = await context.newPage();
      await page.goto(`${origin}/?test-hooks#design`);
      return page;
    };
    const show = (page, state) =>
      page.evaluate((s) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state);
    const kept = (page) =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const r = indexedDB.open("fission");
            r.onsuccess = () => {
              const q = r.result.transaction("kv").objectStore("kv").getAll(IDBKeyRange.bound("project/", "project/\uffff"));
              q.onsuccess = () => {
                r.result.close();
                resolve(
                  q.result
                    .map((text) => JSON.parse(text))
                    .map((p) => `${p.name}: ${p.workspaces.design.timeline.features.map((f) => `${f.intent.parameters.width}x${f.intent.parameters.height}`).join()}`)
                    .sort(),
                );
              };
            };
          }),
      );
    const one = await open();
    await one.locator("#start-hint").waitFor();
    const cdp = await context.newCDPSession(one);
    await fillStorage(one, cdp);
    // A full store can shrink a little by itself (the browser tidies its files), and this small design then fitted after
    // all, about one run in four on a busy machine. Room is made below by lifting the cap, so it can sit far under what is used.
    await cdp.send("Storage.overrideQuotaForOrigin", { origin, quotaSize: 1024 });
    await startWithBox(one);
    await pinProperties(one);
    await typeWidth(one, "50");
    await volume(one, "30,000 mm³");
    await notSaved(one);
    await one.waitForTimeout(1500);
    await one.reload();
    await volume(one, "30,000 mm³");
    await pinProperties(one);
    const two = await open();
    await volume(two, "30,000 mm³");
    await pinProperties(two);
    await notSaved(two);
    await two.waitForTimeout(2000); // its first try is refused, so it will try again by itself
    await show(two, "hidden");
    await one.bringToFront();
    await one.waitForTimeout(1000); // the try tab 2 made on being hidden is refused before there is room
    await cdp.send("Storage.overrideQuotaForOrigin", { origin });
    await typeWidth(one, "60");
    await volume(one, "36,000 mm³");
    await saved(one);
    await until(two, () => /changed in another tab/.test(document.querySelector("#save-status").textContent), null, "tab 2, untouched, told that the design changed", 75_000);
    assert.deepEqual(await kept(one), ["Untitled: 60x20"]);
    assert.match(await status(one), /^Saved/);
    await show(two, "visible");
    await two.bringToFront();
    await two.fill("#height", "25");
    await volume(two, "37,500 mm³");
    await two.waitForTimeout(1500);
    assert.match(await status(two), /changed in another tab/);
    assert.deepEqual(await kept(two), ["Untitled: 60x20"]);
    await two.reload();
    await volume(two, "36,000 mm³");
    assert.deepEqual(await kept(two), ["Untitled (kept copy): 50x25", "Untitled: 60x20"]);
    await context.close();
  });

  await check("a design deleted in another tab is said to be gone when its own tab is shown again, not Saved (bug-reports #47)", async () => {
    const { context, page: two } = await twoProjects(); // Second is open here
    const one = await context.newPage();
    await one.goto(`${origin}/?test-hooks#design`);
    await volume(one, "27,000 mm³");
    await saved(one);
    await two.bringToFront();
    await showList(two);
    await two.locator("#projects-items .project-row:not([data-open]) .project-open").first().click();
    await volume(two, "30,000 mm³");
    await saved(two);
    await showList(two);
    const second = two.locator("#projects-items .project-row:not([data-open])").first();
    await second.locator(".project-delete").click();
    await second.locator(".project-delete-sure").click();
    await until(two, () => document.querySelectorAll("#projects-items .project-row").length === 1, null, "the deleted project leaving the list");
    await one.bringToFront();
    await one.evaluate(() => window.dispatchEvent(new Event("focus")));
    await notSaved(one);
    assert.match(await status(one), /deleted in another tab.*Use Save to keep it as a file/);
    if (process.env.SHOT) await one.screenshot({ path: process.env.SHOT });
    await context.close();
  });

  await check("storage full: the open project's change survives opening the other project and coming back (it showed the older state, marked Saved)", async () => {
    const { context, page, cdp } = await twoProjects();
    await fillStorage(page, cdp);
    await typeWidth(page, "60");
    await volume(page, "36,000 mm³");
    await notSaved(page);
    await showList(page);
    await page.locator("#projects-items .project-row:not([data-open]) .project-open").first().click();
    await volume(page, "30,000 mm³"); // "Untitled", 50 wide
    await page.waitForTimeout(1500);
    await showList(page);
    await page.locator("#projects-items .project-row", { has: page.locator(".project-row-name", { hasText: "Second" }) }).locator(".project-open").click();
    await page.waitForFunction(() => /mm³/.test(document.querySelector("#volume")?.textContent ?? "") && document.querySelector("#volume").textContent !== "30,000 mm³", null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    console.log(`  Second opened again: ${await page.textContent("#volume")} | ${await status(page)}`);
    assert.equal(await page.textContent("#volume"), "36,000 mm³", "the width 60 the person last gave it");
    assert.match(await status(page), /^Not saved: this browser's storage had no room for your latest changes/);
    assert.match(await saveFile(page), /"width": ?60/, "Save to a file holds the width 60");
    await context.close();
  });

  await check("nowhere to keep the change (store and journal both full): Open and Projects ask first, Cancel keeps the design, OK goes on; with the journal well nothing is asked (bug-reports #80)", async () => {
    // As a disk that fills up while working: every write of both stores throws from now on.
    for (const journalFull of [true, false]) {
      const { context, page } = await twoProjects(); // Second is open, 45 wide
      const file = (await saveFile(page)).replace(/"width": ?45/, '"width": 70');
      await page.evaluate((both) => {
        const no = () => {
          throw new DOMException("full", "QuotaExceededError");
        };
        IDBObjectStore.prototype.put = no;
        if (both) Storage.prototype.setItem = no;
      }, journalFull);
      await typeWidth(page, "60");
      await volume(page, "36,000 mm³");
      await notSaved(page);
      const asked = [];
      let answer = false;
      page.on("dialog", (d) => (asked.push(d.message()), void (answer ? d.accept() : d.dismiss())));
      const openFile = () => page.setInputFiles("#open-file", { name: "seventy.spindle", mimeType: "application/json", buffer: Buffer.from(file) });
      const openOther = async () => {
        await showList(page);
        await page.locator("#projects-items .project-row:not([data-open]) .project-open").first().click();
      };
      if (!journalFull) {
        await openFile();
        await volume(page, "42,000 mm³"); // 70 · 30 · 20
        assert.deepEqual(asked, [], "the journal holds the change, so nothing is asked");
        await context.close();
        continue;
      }
      // An unreadable file is refused in its own words, with no question.
      await page.setInputFiles("#open-file", { name: "broken.spindle", mimeType: "application/json", buffer: Buffer.from("{") });
      await until(page, () => document.querySelector("#file-status").textContent !== "", null, "the broken file refused");
      assert.deepEqual(asked, []);
      for (const [what, go] of [["Open", openFile], ["Projects", openOther]]) {
        asked.length = 0;
        await go();
        await page.waitForTimeout(1500);
        assert.equal(asked.length, 1, `${what} asks once`);
        assert.match(asked[0], /in place of your design\? Your latest changes couldn't be stored in this browser/);
        assert.equal(await page.textContent("#volume"), "36,000 mm³", `${what} called off: the design stays`);
        assert.match(await status(page), /^Not saved/);
        assert.equal(await page.isEnabled("#undo"), true, "with its undo steps");
      }
      answer = true;
      await openOther();
      await volume(page, "30,000 mm³");
      await context.close();
    }
  });

  await check("storage full, then room again: the save is tried again by itself, with no edit and no reload", async () => {
    const { context, page, cdp } = await twoProjects();
    await fillStorage(page, cdp);
    await typeWidth(page, "63");
    await volume(page, "37,800 mm³");
    await notSaved(page);
    await cdp.send("Storage.overrideQuotaForOrigin", { origin }); // the cap taken away: room again
    await until(page, () => document.querySelector("#save-status").dataset.state === "saved", null, "Saved by itself within 45 s (tries after 10 s, then 30 s)", 45000);
    await context.close();
  });

  await check("site data cleared under the open app: the design is stored again at once, and a reload still opens it", async () => {
    const { context, page, cdp } = await twoProjects();
    await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await page.waitForTimeout(3500);
    const asked = [];
    page.on("dialog", (d) => (asked.push(d.type()), void d.accept()));
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(4000);
    console.log(`  after the clear and a reload: ${await page.textContent("#volume")} | ${await status(page)}`);
    assert.equal(await page.textContent("#volume"), "27,000 mm³", "the design that was on screen, marked Saved, is gone");
    await context.close();
  });
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);
