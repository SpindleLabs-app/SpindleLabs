// TestLab H5g3: on a phone the set-up is numbered steps, one open at a time (workspaces/simulate/src/phone-steps.ts).
// openStep opens a step by tapping its heading, as a person would, when the page shows steps (a phone's width) and that
// step isn't open; a no-op on a wide screen, where the set-up is one page. Steps: made, held, pushed, heat, mesh, run.
import { openPanel } from "./start.mjs";

export async function openStep(page, id) {
  const shown = await page.evaluate((step) => {
    const li = document.querySelector(`.testlab-steps > li[data-step="${step}"]`);
    return li === null ? (document.querySelector(".testlab-steps") === null ? "none" : "missing") : li.dataset.open;
  }, id);
  if (shown === "none" || shown === "true") return;
  if (shown === "missing") throw new Error(`no step "${id}" in the TestLab set-up`);
  await openPanel(page, "properties", true);
  await page.tap(`[data-testlab="step-${id}"]`);
  await page.waitForFunction((step) => document.querySelector(`.testlab-steps > li[data-step="${step}"]`)?.dataset.open === "true", id, { timeout: 5000 });
}
