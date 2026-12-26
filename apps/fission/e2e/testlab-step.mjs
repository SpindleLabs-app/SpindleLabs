// TestLab H5g3: on a phone the set-up is numbered steps, one open at a time (workspaces/simulate/src/phone-steps.ts).
// openStep opens a step by tapping its heading, as a person would, when the page shows steps (a phone's width) and that
// step isn't open, and is back once TestLab has no look-up under way (settled), so the step's boxes it finds stay on
// the page; a no-op on a wide screen, where the set-up is one page. Steps: made, held, pushed, heat, run.
// stepsFollow makes page.tap, click, fill, press, selectOption, check, uncheck and inputValue open the step a set-up control
// lives in first, and "More options" for the mesh's box, at every width (as start.mjs's sheetsClearFor opens the sheet), so a long phone check need not name the step before
// each press. Only the set-up's own controls are steps'; the status and the result are under the steps, always shown,
// and "Choose from a list" is only there while picking, in the step picked for (open then).
import { openPanel } from "./start.mjs";

export async function openStep(page, id) {
  const shown = await page.evaluate((step) => {
    const li = document.querySelector(`.testlab-steps > li[data-step="${step}"]`);
    return li === null ? (document.querySelector(".testlab-steps") === null ? "none" : "missing") : li.dataset.open;
  }, id);
  if (shown === "none") return;
  if (shown === "true") return settled(page); // open already: a look-up still under way would draw its boxes afresh
  if (shown === "missing") throw new Error(`no step "${id}" in the TestLab set-up`);
  await openPanel(page, "properties", true);
  await page.tap(`[data-testlab="step-${id}"]`);
  await page.waitForFunction((step) => document.querySelector(`.testlab-steps > li[data-step="${step}"]`)?.dataset.open === "true", id, { timeout: 5000 });
  await settled(page);
}

/**
 * Waits until TestLab has no look-up under way (its panel's data-looking-up gone). A heading, a pick or an edit draws
 * the panel at once and then looks the study up on the design, whose end draws the panel afresh: a box taken before
 * that is off the page after it ("Element is not attached to the DOM"). Each look-up's end clears the mark or draws.
 */
export async function settled(page, timeout = 60000) {
  await page.waitForFunction(() => document.querySelector("section[aria-label='TestLab study']")?.dataset.lookingUp !== "true", null, { timeout });
}

/** The mesh's box ("Detail"), under the More options fold in the Run part. */
const MESH = /name=["']?(heat-)?mesh\b|testlab-page-mesh|testlab-heat-mesh/;

/** Opens the Run part's More options, if it is shut, as a press on its name does. */
export async function openMore(page) {
  await openStep(page, "run");
  const fold = '[data-testlab="more-options"]';
  if (await page.evaluate((sel) => document.querySelector(sel).open, fold)) return;
  await page.click(`${fold} > summary`);
  await page.waitForFunction((sel) => document.querySelector(sel)?.open === true, fold, { timeout: 5000 });
}

/** Waits until TestLab tests `body` and asks "What is it for?" over its empty study. */
export async function asksWhatFor(page, title = "Strength test", body = "Testing Body 1") {
  await page.waitForFunction(
    ([h, b]) => {
      const panel = document.querySelector("section[aria-label='TestLab study']");
      return panel?.querySelector("h2")?.textContent === h && panel.querySelector(".testlab-page-body")?.textContent.startsWith(b) && panel.querySelector("[data-testlab=situation-skip]") !== null;
    },
    [title, body],
    { timeout: 60000 },
  );
}

/** Set it up myself, pressed as a person does over an empty study (asksWhatFor first): the form takes the question's place. */
export async function setUpMyself(page, tap = false, title = "Strength test", body = "Testing Body 1") {
  await asksWhatFor(page, title, body);
  await openPanel(page, "properties", tap !== false);
  if (tap) await page.tap("[data-testlab=situation-skip]");
  else await page.click("[data-testlab=situation-skip]");
  await page.waitForFunction(() => document.querySelector(".testlab-situations") === null && document.querySelector(".testlab-steps, [data-testlab=run]") !== null, null, { timeout: 15000 });
  await settled(page);
}

/**
 * The step each set-up control is in, by a piece of its selector; the first step of the list the page has (the amount,
 * unit and temperature boxes are a load's in a stress study and a heat group's in a heat study).
 */
const STEP_OF = [
  [/name=["']?(heat-)?material\b|testlab-page-material/, ["made"]],
  [/pick-held|testlab-page-held/, ["held"]],
  [/add-load|pick-load|remove-load|testlab-page-load|add-case|show-case|case-name|remove-case|testlab-case(?!-verdict)|name=["']?direction\b|aim-|name=["']?(around|up)\b/, ["pushed"]],
  [/add-held|add-heater|add-cooler|add-others|pick-heat|remove-heat|testlab-heat-group|testlab-heat-add|data-kind=|data-others=|name=["']?(fluid|room|coefficient|temperature)\b|testlab-warm/, ["heat"]],
  [/name=["']?(amount|unit)\b/, ["pushed", "heat"]],
  [MESH, ["run"]],
  [/data-testlab=["']?(run|run-all|cancel)["'\]]|testlab-page-state|testlab-page-progress/, ["run"]],
];

/** Opens the step `selector`'s control is in, when the page shows steps; nothing for anything else. */
export async function openStepOf(page, selector) {
  if (typeof selector !== "string") return;
  if (MESH.test(selector) && (await page.locator('[data-testlab="more-options"]').count()) + (await page.locator('[data-testlab="step-run"]').count()) > 0) return openMore(page);
  const found = STEP_OF.find(([re]) => re.test(selector));
  if (!found) return;
  const has = await page.evaluate((ids) => {
    if (document.querySelector(".testlab-steps") === null) return null;
    return ids.filter((id) => document.querySelector(`.testlab-steps > li[data-step="${id}"]`) !== null);
  }, found[1]);
  if (has === null || has.length === 0) return;
  // A control already on the page (its step open, or one of several the selector could mean) needs no step opened.
  if ((await page.locator(selector).count()) > 0) return;
  await openStep(page, has[0]);
}

/** Makes the page's presses open the set-up step their control is in first (a no-op on a wide screen). */
export function stepsFollow(page) {
  for (const name of ["tap", "click", "fill", "press", "selectOption", "check", "uncheck", "inputValue"]) {
    const orig = page[name].bind(page);
    page[name] = async (selector, ...rest) => {
      await openStepOf(page, selector);
      return orig(selector, ...rest);
    };
  }
  return page;
}

/**
 * Brings the first `selector` on the page into view, done in one step inside the page, so a panel redrawn meanwhile
 * (TestLab redraws its panel after each look-up) can't leave it holding an element taken off the page, as Playwright's
 * locator.scrollIntoViewIfNeeded can ("Element is not attached to the DOM"). Waits for one to be there first.
 */
export async function scrollToShow(page, selector, timeout = 15000) {
  await page.waitForFunction((sel) => document.querySelector(sel) !== null, selector, { timeout });
  await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: "nearest" }), selector);
  // A redraw between the two steps puts a fresh copy in the same place; one more pass settles on that one.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: "nearest" }), selector);
}

/**
 * Types `value` in the box `selector` (Enter) or picks it in the list `selector`, and waits until TestLab has STORED it:
 * a store redraws the panel, so the box is a fresh one (not the one marked before acting) showing `value`. A redraw
 * from something else (a join check, a look-up) landing between the keys and Enter throws the typing away; then it is
 * done again, up to three times. A box already showing `value` is left as it is (the same value stores nothing).
 */
export async function setStored(page, selector, value, { tries = 3, timeout = 4000 } = {}) {
  await openStepOf(page, selector);
  await page.waitForFunction((sel) => document.querySelector(sel) !== null, selector, { timeout: 15000 });
  // Already shown (and so stored, a box showing the data): nothing to do, and typing it would store nothing to wait on.
  if ((await page.evaluate((sel) => document.querySelector(sel).value, selector)) === value) return;
  for (let i = 1; ; i++) {
    await page.waitForFunction((sel) => document.querySelector(sel) !== null, selector, { timeout: 15000 });
    await page.evaluate((sel) => document.querySelector(sel).setAttribute("data-e2e-before", ""), selector);
    const tag = await page.evaluate((sel) => document.querySelector(sel).tagName, selector);
    try {
      if (tag === "SELECT") await page.selectOption(selector, value, { timeout: 2000 });
      else {
        await page.fill(selector, value, { timeout: 2000 });
        await page.press(selector, "Enter", { timeout: 2000 });
      }
    } catch (e) {
      if (i >= tries) throw e; // the box went away under the action: once more on the fresh one
    }
    const stored = await page
      .waitForFunction(([sel, v]) => {
        const e = document.querySelector(sel);
        return e !== null && !e.hasAttribute("data-e2e-before") && e.value === v;
      }, [selector, value], { timeout })
      .then(() => true, () => false);
    if (stored) return;
    if (i >= tries) throw new Error(`${selector}: ${value} was never stored (${tries} tries)`);
  }
}

/** Opens a fold in the results, if it is shut, by pressing its name as a person does: the card's Details unless said. */
export async function openFold(page, tap = false, sel = ".testlab-results-details") {
  const fold = page.locator(`details.fold${sel}`).first();
  if (await fold.evaluate((d) => d.open)) return;
  const name = fold.locator(":scope > summary");
  await (tap ? name.tap() : name.click());
  await page.waitForFunction((s) => document.querySelector(`details.fold${s}`)?.open === true, sel, { timeout: 5000 });
}
