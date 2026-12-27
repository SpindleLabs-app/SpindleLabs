// Helpers for the browser checks of the Slice page's print panel (SP5b2b; the checks moved here from the dialog).

/**
 * Shows the Slice page and waits for its Save print file button (the design's bodies are listed by then). On a phone the
 * print panel is in the Properties sheet, which its toggle opens.
 */
export async function openSlice(page, tap = false) {
  await page.evaluate(() => (location.hash = "#slice"));
  await page.waitForFunction(() => document.body.dataset.activeWorkspace === "slice", null, { timeout: 30000 });
  const button = page.locator("#slice-page-download");
  if (!(await button.isVisible())) {
    const toggle = page.locator("#properties-toggle");
    if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) !== "true") await (tap ? toggle.tap() : toggle.click());
  }
  await button.waitFor({ state: "visible", timeout: 30000 });
}

/**
 * Chooses the option of a Slice page menu (`id` without `slice-page-`, e.g. "walls") by its words: the option whose label is
 * exactly `text`, else the first containing it, whatever its case. The menus' values are positions, so a check names the words it sees.
 */
export async function pick(page, id, text) {
  const index = await page.$eval(`#slice-page-${id}`, (select, t) => {
    const labels = [...select.options].map((o) => o.textContent);
    return labels.includes(t) ? labels.indexOf(t) : labels.findIndex((l) => l.toLowerCase().includes(t.toLowerCase()));
  }, text);
  if (index < 0) throw new Error(`no option "${text}" in #slice-page-${id}`);
  await page.selectOption(`#slice-page-${id}`, { index });
}

/** The words of the option a Slice page menu shows. */
export const picked = (page, id) => page.$eval(`#slice-page-${id}`, (s) => s.options[s.selectedIndex].textContent);

/** The result card's parts as they are on screen, null for one that is not: "14 min 8.3 g of PLA", what it says under it, layers, metres, filament and cost. */
export const cardOf = (page) =>
  page.evaluate(() => {
    const part = (id) => {
      const e = document.getElementById(`slice-page-${id}`);
      return e.closest("[hidden]") ? null : e.textContent.trim();
    };
    return { state: document.getElementById("slice-page-result").dataset.state, main: part("live"), said: part("status") ?? "", layers: part("layers") && Number(part("layers")), metres: part("metres"), filament: part("profile"), cost: part("cost-words"), supports: part("supports-hint-words"), offers: part("slice") };
  });

/** Waits until the card has its answer for the settings on screen, a result or (`state`) another; gives the card. */
export async function landed(page, state = "result", timeout = 60000) {
  await page
    .waitForFunction((s) => document.getElementById("slice-page-result")?.dataset.state === s && document.querySelector(".slice-page-print").getAttribute("aria-busy") !== "true" && !document.getElementById("slice-page-download").disabled, state, { timeout })
    .catch(async () => {
      throw new Error(`the card never came to "${state}": ${JSON.stringify(await cardOf(page))}`);
    });
  return cardOf(page);
}
