// Browser check of every pop-up that opens without an account: each wears the one shared frame (dialog-frame.mjs), at
// 1280 px and on a 375 px phone, in dark and light, empty and full, with nothing cut off; Escape closes each.
// SHOTS=<dir> saves a picture of each (b3-<name>-<d|ph>-<dark|light>.png); ONLY=<words> runs the matching ones.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { checkFrame } from "./dialog-frame.mjs";
import { projectText } from "./saved-project.mjs";
import { chooseFile, openPanel, startWithBox } from "./start.mjs";

const PORT = 5027;
const REPORTS = "https://reports.test/send";
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.SHOTS;
const errors = [];
let failed = 0;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const LONG = "Phone stand with a really quite long name that somebody typed without thinking about lists at all (final version 3)";

for (const [width, height, tap] of [[1280, 800, false], [375, 740, true]]) {
  const at = tap ? "ph" : "d";
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, colorScheme: "dark", acceptDownloads: true });
  const page = await context.newPage();
  listenErrors(page, errors);
  // No save picker and not driven, so Save As asks for a name as Safari's and Firefox's people see it.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => window.__driven !== false });
    delete window.showSaveFilePicker;
  });
  // A stand-in for the report service (only SpindleLabs' own pages use the real one).
  let serviceDown = false;
  await page.addInitScript((u) => (window.__bugReportService = u), REPORTS);
  await context.route(REPORTS, (route) => route.fulfill({ status: serviceDown ? 500 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "content-type": "application/json" }, body: JSON.stringify(serviceDown ? {} : { issue: 9 }) }));
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  const until = (fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));

  /** What of the pop-up `id` is cut off: words wider than their box, a control past the pop-up's side. */
  const cutOff = (id) =>
    page.evaluate((id) => {
      const d = document.getElementById(id);
      const r = d.getBoundingClientRect();
      const out = [];
      for (const e of d.querySelectorAll("button, select, input, textarea, h2, h3, p, span, li, dt, dd, label")) {
        if (!e.checkVisibility() || e.closest("[aria-hidden=true]")) continue;
        const b = e.getBoundingClientRect();
        if (b.width <= 1) continue; // words for a screen reader alone
        const name = `${e.localName}${e.id ? `#${e.id}` : ""} "${(e.textContent ?? "").slice(0, 30)}"`;
        if (b.left < r.left - 0.5 || b.right > r.right + 0.5) out.push(`${name} runs off the side`);
        if (e.localName === "button" && e.scrollWidth > e.clientWidth + 1) out.push(`${name} is cut off`);
        if (parseFloat(getComputedStyle(e).fontSize) < 13 && e.textContent.trim() !== "") out.push(`${name} is under 13 px`);
      }
      return out;
    }, id);

  /** Opens a pop-up by `open`, holds it to the frame and pictures it in both themes, then closes it by Escape. */
  async function popUp(name, id, open, after) {
    const what = `${name} (${width} px)`;
    if (!chosen(what)) return;
    try {
      await open();
      for (const scheme of ["dark", "light"]) {
        await page.emulateMedia({ colorScheme: scheme });
        await until((s) => document.documentElement.dataset.theme === s, scheme, `the ${scheme} theme`);
        await checkFrame(page, id);
        assert.deepEqual(await cutOff(id), [], "nothing cut off");
        if (shots) await page.screenshot({ path: `${shots}/b3-${name}-${at}-${scheme}.png` });
      }
      await after?.();
      await page.keyboard.press("Escape");
      await until((id) => document.getElementById(id)?.open !== true, id, "Escape closes it");
      console.log(`ok - ${what}`);
    } catch (e) {
      failed++;
      console.log(`not ok - ${what}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
      await page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
    } finally {
      await page.emulateMedia({ colorScheme: "dark" });
    }
  }
  /** Opens Settings (behind Menu on a phone). */
  const settings = async () => {
    if (tap) await press("#menu-toggle");
    await press("#settings-open");
  };

  try {
    await page.clock.setSystemTime(new Date(2026, 10, 4, 9, 0));
    await page.goto(`http://localhost:${PORT}/?all-workspaces#design`);
    await page.waitForSelector("#start-hint", { state: "visible" });

    // Nothing kept yet: each list says how a first one gets there, once.
    const once = (id, says) => async () => {
      const shown = await page.$$eval(`#${id} .dialog-shell-body p`, (ps) => ps.filter((p) => p.checkVisibility() && p.textContent.trim() !== "").map((p) => p.textContent));
      assert.equal(shown.length, 1, `one sentence: ${JSON.stringify(shown)}`);
      assert.match(shown[0], says);
    };
    await popUp("projects-empty", "projects", async () => {
      await chooseFile(page, "file-projects", tap);
      await until(() => document.getElementById("projects-status").textContent !== "", null, "the empty list");
    }, once("projects", /^No projects are kept in this browser yet/));
    await popUp("print-log-empty", "print-log", () => chooseFile(page, "file-print-log", tap), once("print-log", /^No prints yet/));

    await startWithBox(page, tap);
    await until(() => document.querySelector("#save-status").dataset.state === "saved", null, "Saved");
    await popUp("versions-empty", "versions", async () => {
      await chooseFile(page, "file-versions", tap);
      await until(() => document.getElementById("versions-status").textContent !== "", null, "the empty list");
    }, once("versions", /^No earlier versions yet/));

    // Two versions: the clock moved on as somebody works.
    await openPanel(page, "properties", tap);
    for (const [minutes, w] of [[0, 50], [11, 60], [22, 70]]) {
      await page.clock.setSystemTime(new Date(2026, 10, 4, 9, minutes));
      await page.fill("#width", String(w));
      await until((v) => document.querySelector("#volume")?.textContent === v, `${(w * 600).toLocaleString("en")} mm³`, `${w} wide`);
      await until(() => document.querySelector("#save-status").dataset.state === "saved", null, "Saved");
    }
    await popUp("versions", "versions", async () => {
      await chooseFile(page, "file-versions", tap);
      await until(() => document.querySelectorAll("#versions-items .version-restore").length >= 2, null, "two versions");
    });

    // Three projects, one with a very long name and one open.
    const [saved] = await Promise.all([page.waitForEvent("download"), chooseFile(page, "file-save", tap)]);
    const file = JSON.parse(projectText(readFileSync(await saved.path())));
    for (const name of [LONG, "Bracket"]) {
      await page.setInputFiles("#open-file", { name: "p.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...file, name })) });
      await until((n) => document.querySelector("#project-name")?.textContent.includes(n) || document.querySelector("#project-name")?.value === n || document.title.includes(n), name, `${name} open`).catch(() => {});
      await page.waitForTimeout(400);
      await until(() => document.querySelector("#save-status").dataset.state === "saved", null, "Saved");
    }
    const projects = async () => {
      await chooseFile(page, "file-projects", tap);
      await until(() => document.querySelectorAll("#projects-items .project-row").length >= 3, null, "three projects");
    };
    await popUp("projects", "projects", projects, async () => {
      const open = page.locator("#projects-items .project-row[data-open]");
      assert.equal(await open.count(), 1);
      assert.equal(await open.locator(".project-row-actions").textContent(), "Open now", "the open one says so where the others have their buttons");
    });
    await popUp("projects-ask", "projects", async () => {
      await projects();
      await press("#projects-items .project-row:not([data-open]) .project-delete");
    }, async () => {
      const row = page.locator("#projects-items .project-row", { has: page.locator(".project-row-question") });
      assert.equal(await row.locator(".project-row-words").count(), 0, "the question takes the row's place");
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "Keep it");
    });

    // The print log, with one print of each kind.
    await page.evaluate(() => {
      const print = (n, name, o) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, madeAt: `2026-11-0${n}T08:00:00.000Z`, name, settings: "0.2 mm layers, 2 walls, 15% infill, no supports, standard nozzle", grams: 12.3, minutes: 81, result: "waiting", problem: null, note: "", updatedAt: `2026-11-0${n}T08:00:00.000Z`, owner: null, ...o });
      localStorage.setItem("spindlelabs.print-log", JSON.stringify({ version: 1, prints: [print(3, "Bracket", {}), print(2, "Phone stand with a really quite long name", { result: "failed", problem: "warped", note: "Corner lifted at layer 12. Try a brim, and clean the bed first." }), print(1, "Drone frame", { result: "well" })] }));
    });
    await popUp("print-log", "print-log", () => chooseFile(page, "file-print-log", tap), async () => {
      const wide = await page.$eval("#print-log .print-log-problem", (s) => s.getBoundingClientRect().width);
      assert.ok(wide >= 160, `What went wrong is ${wide} px wide`);
    });
    await popUp("print-log-ask", "print-log", async () => {
      await chooseFile(page, "file-print-log", tap);
      await page.locator("#print-log .print-log-delete").nth(1)[tap ? "tap" : "click"]();
    });

    await popUp("settings", "settings", settings);
    await popUp("shortcuts", "shortcuts", async () => {
      await settings();
      await press("#settings-shortcuts");
    }, async () => page.evaluate(() => document.getElementById("shortcuts").close()));
    await page.waitForFunction(() => document.getElementById("settings").open, null, { timeout: 1000 }).then(() => page.keyboard.press("Escape"), () => {});
    await popUp("whats-new", "whats-new", async () => {
      await settings();
      await press("#settings-whats-new");
    });
    await page.waitForFunction(() => document.getElementById("settings").open, null, { timeout: 1000 }).then(() => page.keyboard.press("Escape"), () => {});
    // The one form for messages, as Feedback and as Report a bug, then a send that fails and one that arrives.
    const foot = () => page.$$eval("#feedback .dialog-shell-foot button", (bs) => bs.filter((b) => b.checkVisibility()).map((b) => b.textContent));
    const tell = async (button) => {
      await settings();
      await press(button);
    };
    await popUp("feedback", "feedback", () => tell("#settings-feedback"), async () => assert.deepEqual(await foot(), ["Cancel", "Send"]));
    await popUp("feedback-picture", "feedback", async () => {
      await tell("#settings-feedback");
      await page.fill("#feedback-words", "Colours for bodies, please");
      await press("#feedback-picture");
      await until(() => document.getElementById("feedback-preview").naturalWidth > 0, null, "the picture");
    });
    serviceDown = true;
    await popUp("feedback-failed", "feedback", async () => {
      await tell("#settings-feedback");
      await press("#feedback-go");
      await page.waitForSelector("#feedback-github");
    }, async () => assert.deepEqual(await foot(), ["Cancel", "Open on GitHub", "Send"]));
    await popUp("bug", "feedback", () => tell("#settings-report-bug"), async () => assert.deepEqual(await foot(), ["Cancel", "Send"]));
    await popUp("bug-failed", "feedback", async () => {
      await tell("#settings-report-bug");
      await press("#bug-report-go");
      await until(() => document.getElementById("bug-report-go").textContent === "Open on GitHub", null, "GitHub is offered");
    }, async () => assert.deepEqual(await foot(), ["Cancel", "Open on GitHub"]));
    serviceDown = false;
    await popUp("bug-sent", "feedback", async () => {
      await tell("#settings-report-bug");
      await press("#bug-report-go");
      await until(() => document.getElementById("bug-report-go").textContent === "Done", null, "sent");
    }, async () => assert.deepEqual(await foot(), ["Done"]));

    await popUp("open-elsewhere", "open-elsewhere", () => page.setInputFiles("#open-file", { name: "car.png", mimeType: "image/png", buffer: PNG }));
    await page.evaluate(() => (window.__driven = false));
    await popUp("save-name", "save-name", () => chooseFile(page, "file-save-as", tap));
  } catch (e) {
    failed++;
    console.log(`not ok - ${width} px\n  ${e.stack ?? e}`);
  } finally {
    await context.close();
  }
}
await browser.close();
await new Promise((done) => server.httpServer.close(done));
if (errors.length) {
  failed++;
  console.log(`not ok - page errors\n  ${errors.join("\n  ")}`);
}
console.log(failed ? `${failed} failed` : "dialogs: all ok");
process.exit(failed ? 1 : 0);
