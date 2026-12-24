// Build times on the Browser (Ben, 2026-12-11; build-times.ts has what a time is): muted words at the end of each
// Timeline row ("12 ms"), marked when slow, and the whole rebuild's time on the Timeline folder. With Settings' Show
// build times off they are drawn all the same but shown only on hover, on focus and for the picked row
// (src/styles/build-time.css), so turning it on or off needs no rebuild.

import { buildTimeWords, builtInWords, isSlow } from "./build-times.ts";

/** The class of every build time drawn (styles: src/styles/build-time.css). */
export const BUILD_TIME = "build-time";

/** The words a timeline card shows for an item's time, and whether they are marked slow; null when it has none. */
export function buildTimeTip(ms: number | undefined): { words: string; slow: boolean } | null {
  if (ms === undefined || buildTimeWords(ms) === "") return null;
  return { words: builtInWords(ms), slow: isSlow(ms) };
}

/** A build time's element: its short words shown, its whole sentence for a tooltip and a screen reader. */
export function buildTimeElement(page: Document, ms: number, place: "row" | "total" | "card", always: boolean): HTMLElement {
  const span = page.createElement("span");
  span.className = BUILD_TIME;
  span.dataset.in = place;
  const words = buildTimeWords(ms);
  span.textContent = words;
  const sentence = place === "total" ? `Rebuilt in ${words}` : builtInWords(ms);
  span.title = sentence;
  span.setAttribute("aria-label", sentence);
  if (isSlow(ms)) span.dataset.slow = "true";
  if (!always) span.dataset.quiet = "true";
  return span;
}

/**
 * Draws the times on the browser in `slot`: on each Timeline row the time `msOf` gives for its item (none, no
 * words), and on the Timeline folder the whole rebuild's (`total`, none before the first). `always`: Settings'
 * Show build times. Takes away what it drew before, so it can be run after every rebuild and every redraw.
 */
export function showBuildTimes(slot: HTMLElement, msOf: (id: string) => number | undefined, total: number | null, always: boolean): void {
  const page = slot.ownerDocument;
  for (const old of slot.querySelectorAll(`.${BUILD_TIME}`)) old.remove();
  const folder = slot.querySelector<HTMLElement>('details[data-node="timeline"]');
  if (!folder) return;
  const summary = folder.querySelector(":scope > summary");
  if (summary && total !== null) {
    if (!/\s$/.test(summary.textContent ?? "")) summary.append(" "); // or a screen reader reads "Timeline145 ms" (bug-reports #52)
    summary.append(buildTimeElement(page, total, "total", always));
  }
  for (const row of folder.querySelectorAll<HTMLElement>(".tree-row[data-node]")) {
    const ms = msOf(row.dataset.node!);
    if (ms === undefined) continue;
    const line = row.parentElement;
    const span = buildTimeElement(page, ms, "row", always);
    // Before the row's ⋯, so the menu button stays at the end where it always is.
    const more = line?.querySelector(":scope > .delete-ask-more");
    if (more) more.before(span);
    else row.after(span);
  }
}
