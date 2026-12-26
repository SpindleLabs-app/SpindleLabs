// One whole job through the tool panels, by mouse at 1280 px and by finger at 375 px, in the dark and the light look:
// a box, a sketch on its top, a hole cut right through, a chamfer, a copy moved beside it, both joined into one body.
// On the way, in each tool: its panel is the only thing in Properties; a mouse over OK leaves it as it is filled; on a
// phone there is one Finish and one Cancel; a wrong press's words and the hint over the view never lie on each other; the
// planes have the same names everywhere; a press on a face beside the sketch in use changes nothing. The sizes, by hand:
// 40 · 30 · 20 = 24,000; less a 10 · 10 hole through 20 mm = 22,000; less a 2 mm chamfer along 40 mm, 2 · 2 / 2 · 40 =
// 80, = 21,920; with its copy beside it, 43,840 mm³. Screenshots go to E2E_SHOTS when set. Port 5021.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { Walker } from "./click-guard-lib.mjs";
import { openPanel, PROFILE_READY, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 5021, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
let failed = 0;

const TOOL = ".tool-panel:not([hidden])";
const volume = (w, mm3) => w.until(`${mm3} mm³`, (v) => document.querySelector("#volume")?.textContent === v, `${mm3} mm³`);

/** The panel open now is the one thing to see in Properties. */
async function alone(page, id) {
  const seen = await page.evaluate(() => [...document.querySelectorAll("#properties > *")].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height > 1).map((e) => e.id || e.className));
  assert.deepEqual(seen.filter((s) => !/properties-(fold-)?handle/.test(s)), [id], "nothing of another panel under it");
}
/** OK, on and with the mouse on it, keeps its fill and its words' colour. */
async function hovered(page, id) {
  const look = () => page.$eval(id, (e) => { const s = getComputedStyle(e); return [s.backgroundImage, s.backgroundColor, s.color]; });
  await page.mouse.move(5, 400);
  await page.waitForTimeout(250);
  const rest = await look();
  await page.hover(id);
  await page.waitForTimeout(250);
  assert.deepEqual(await look(), rest, `${id} under the mouse`);
  assert.ok(rest[0] !== "none" || rest[1] !== "rgba(0, 0, 0, 0)", `${id} is filled`);
}
/** Whether two boxes on screen lie on each other; false when either isn't shown. */
const overlap = (page, a, b) =>
  page.evaluate(([x, y]) => {
    const [p, q] = [x, y].map((s) => [...document.querySelectorAll(s)].find((e) => e.checkVisibility())?.getBoundingClientRect());
    return p !== undefined && q !== undefined && p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
  }, [a, b]);

for (const [width, height, tap, theme] of [[1280, 800, false, "dark"], [1280, 800, false, "light"], [375, 740, true, "dark"], [375, 740, true, "light"]]) {
  const name = `${width} px${tap ? ", a finger" : ", a mouse"}, ${theme}: a box, a hole through it, a chamfer, a copy moved beside it and joined`;
  if (!chosen(name)) continue;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, colorScheme: theme });
  const page = await context.newPage();
  listenErrors(page, errors);
  let n = 0;
  const shot = async (what) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/job-${++n}-${what}-${width}-${theme}.png` }); } };
  try {
    await page.addInitScript((t) => localStorage.setItem("fission.theme", t), theme);
    await page.goto("http://localhost:5021/?combine&chamfer&test-hooks#design");
    const w = new Walker(page, { tap });
    const finish = async (id) => {
      if (tap) {
        assert.equal(await page.isVisible(id), false, "the phone's one Finish is the bar's");
        await w.press("#float-finish");
      } else {
        await hovered(page, id);
        await w.press(id);
      }
    };
    const menu = async (group, row) => {
      await w.press(`#${group}-menu`);
      await w.press(`#${group}-menu-${row}`);
    };
    await startWithBox(page, tap);

    // The planes are called the same on the buttons and in the view.
    await w.press("#create-sketch");
    await page.locator(".view-plane-name:visible").first().waitFor();
    const planes = (sel) => page.$$eval(sel, (all) => all.filter((e) => e.checkVisibility()).map((e) => e.textContent.trim()).sort());
    assert.deepEqual(await planes(".view-plane-name"), ["Front", "Ground", "Side"]);
    assert.deepEqual(await planes(tap ? "[id^=float-plane-]" : "[id^=sketch-plane-]"), ["Front", "Ground", "Side"]);
    if (!tap) await alone(page, "sketch-panel");
    await shot("plane");
    await w.at([5, 5, 20]);
    await w.sketching();
    await w.press("#sketch-tool-rectangle");
    await w.at([20, 10, 20]);
    if (tap) await w.press("#sketch-type");
    await w.type("10");
    await (tap ? w.press("#typed-height") : w.key("Tab"));
    await w.type("10");
    await w.key("Enter");
    await shot("sketch");

    // Extrude: off at 0 with why, in sight on both; a face beside the sketch is no profile.
    if (tap) await w.press("#float-finish"), await w.press("#float-extrude", "#extrude");
    else await w.press("#sketch-extrude");
    await w.until("Extrude has its profile", PROFILE_READY);
    if (!tap) await alone(page, "extrude-panel");
    const [ok, why] = tap ? ["#float-finish", "#float-why"] : ["#extrude-ok", "#extrude-wait"];
    assert.deepEqual([await page.isDisabled(ok), await page.textContent(why)], [true, "Drag the arrow or type a distance."]);
    await shot("extrude");
    await w.press("#extrude-distance");
    await w.type("5");
    await w.at([5, 25, 20]);
    await page.waitForTimeout(400);
    assert.match(await page.textContent("#extrude-profile"), /Sketch 1/, "still the sketch");
    assert.equal(await page.inputValue("#extrude-distance"), "5", "and its distance");
    await shot("stray-face");
    await openPanel(page, "properties", tap); // the tap on the view put a phone's sheet away
    await w.press('#extrude-operation label:has([value="cut"])');
    await page.locator("#extrude-ends").scrollIntoViewIfNeeded();
    await page.selectOption("#extrude-ends", "through");
    await w.until("OK on", (s) => document.querySelector(s)?.disabled === false, ok);
    await shot("cut");
    await finish("#extrude-ok");
    await w.built(3);
    await volume(w, "22,000");

    // Chamfer: a press on the face first, which says so where it can be read.
    await menu("modify", "chamfer");
    await w.at([5, 25, 20]);
    await page.waitForTimeout(400);
    assert.equal(await overlap(page, "#phone-float", ".move-panel-hint"), false, "the hint and the bar's words apart");
    await shot("chamfer-face");
    await w.at([20, 0, 20]);
    await w.until("an edge picked", () => /1 edge/.test(document.querySelector("#chamfer-panel")?.textContent ?? ""));
    if (tap) await w.press("#chamfer-distance");
    else await alone(page, "chamfer-panel"), await w.press("#chamfer-distance");
    await w.type("2");
    await w.until("OK on", (s) => document.querySelector(s)?.disabled === false, tap ? ok : "#chamfer-ok");
    await shot("chamfer");
    await finish("#chamfer-ok");
    await w.built(4);
    await volume(w, "21,920");

    // A copy, moved its own width along X.
    await w.at([5, 25, 20]);
    await menu("modify", "duplicate");
    await w.until("Move open on the copy", () => document.getElementById("move-panel")?.hidden === false);
    if (!tap) await alone(page, "move-panel");
    await w.press("#move-x");
    await w.type("40");
    await shot("move");
    await finish("#move-ok");
    await w.until("two bodies apart", () => document.querySelector("#viewport").dataset.rebuilding === "false" && document.getElementById("move-panel").hidden);

    // Joined into one.
    await page.keyboard.press("Escape");
    await menu("modify", "combine");
    await shot("combine");
    await w.at([5, 25, 20]);
    await w.at([75, 25, 20]);
    await w.until("OK on", (s) => document.querySelector(s)?.disabled === false, tap ? ok : "#combine-ok");
    if (!tap) await alone(page, "combine-panel");
    await shot("combine-picked");
    await finish("#combine-ok");
    await w.until("one body", () => document.querySelectorAll('#browser [data-kind="body"], #browser .body-row').length <= 1 && document.getElementById("combine-panel").hidden);
    await w.at([5, 25, 20]);
    await volume(w, "43,840");
    await shot("done");
    assert.equal(await page.locator(TOOL).count(), 0, "no tool left open");
    const faults = [...w.faults].filter(([f]) => !/toolbar/.test(f));
    if (process.env.FAULTS) console.log(faults.map(([f, s]) => `  ${f} (after ${s})`).join("\n"));
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    if (shots) await page.screenshot({ path: `${shots}/job-FAIL-${width}-${theme}.png` });
    console.log(`not ok - ${name}\n  ${e.stack.split("\n").slice(0, 9).join("\n  ")}`);
  }
  await context.close();
}
await browser.close();
await server.close();
if (errors.length > 0) console.log(`not ok - the page said: ${errors.slice(0, 5).join("; ")}`);
process.exit(failed > 0 || errors.length > 0 ? 1 : 0);
