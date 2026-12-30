// The page a workspace shows until it is built: what it will do and when it
// is expected (e.g. "Expected late 2027"). It shows plans, never fake results.
// When work starts (`startsAfter`) is the roadmap's note for us, not shown: step numbers mean nothing to a person using
// the app, and an old one reads as a promise missed (UI review 2026-12-10, item 12).

import { labMark } from "./lab-mark.ts";
import { placeholderArt } from "./placeholder-art.ts";

export interface PlaceholderInfo {
  title: string;
  /** The lab it is, for its mark and colour. */
  lab?: string;
  /** Its rough window, e.g. "late 2027" (eta.ts). */
  eta: string;
  summary: string;
  /** What the workspace will do, one line each. */
  plans: string[];
  /** When work starts, e.g. "after CAD step 25 (the timeline)": kept for the roadmap, never shown. */
  startsAfter: string;
  /** Extra sections, e.g. the marketplace inside Slice. */
  sections?: { title: string; summary: string; plans: string[] }[];
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const list = (items: string[]) => `<ul>${items.map((p) => `<li>${escape(p)}</li>`).join("")}</ul>`;

/** Fills `panel` with the placeholder page. */
export function showPlaceholder(panel: HTMLElement, info: PlaceholderInfo): void {
  const sections = (info.sections ?? [])
    .map((s) => `<section><h3>${escape(s.title)}</h3><p>${escape(s.summary)}</p>${list(s.plans)}</section>`)
    .join("");
  panel.innerHTML = `
    <div class="placeholder">
      <h2>${escape(info.title)}</h2>
      <p class="coming-soon">Expected ${escape(info.eta)}</p>
      <p>${escape(info.summary)}</p>
      <h3>What it will do</h3>
      ${list(info.plans)}
      ${sections}
      <p class="placeholder-go"><a href="#design">Open DesignLab</a> to start the design it will use.</p>
    </div>`;
  const page = panel.querySelector<HTMLElement>(".placeholder")!;
  const mark = info.lab ? labMark(panel.ownerDocument, info.lab, 44) : null;
  if (!mark) return;
  page.dataset.lab = info.lab;
  page.prepend(mark);
  const art = placeholderArt(panel.ownerDocument, info.lab!);
  if (art) page.prepend(art);
}
