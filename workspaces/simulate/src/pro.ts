// Which of TestLab's extras a study uses, and the plain note shown when they come with a paid plan this person doesn't
// have (@fission/core plan-gate.ts: everything is open unless the app locks it). A lock stops a Run, never the study:
// one made with the extras still opens, shows, edits and saves with nothing taken out. The result, its safety factor
// and every warning about trusting it are never locked, and a note never stands in for a warning or adds to one.

import { paidOpen, showPlans } from "@fission/core";
import { isStress, type TestStudy } from "./study.ts";

/** The materials everybody tests with; the rest of the library is an extra. */
export const COMMON_MATERIALS: readonly string[] = ["pla", "petg", "abs", "aluminium-6061", "steel-a36", "acrylic"];

/** TestLab's extras. */
export type Extra = "cases" | "loads" | "material" | "fine" | "heat" | "mesh-check";

/** What each extra is and what is free beside it: always both, so nobody is left without a way on. */
export const EXTRA_WORDS: Readonly<Record<Extra, { what: string; free: string }>> = {
  heat: { what: "Heat studies come with Pro.", free: "Strength tests are free." },
  cases: { what: "Load cases come with Pro.", free: "You can test one load for free." },
  // The honest half matters most here: two loads tested apart don't add up to the two together.
  loads: { what: "Testing several loads at once comes with Pro.", free: "You can test one load at a time for free. Each answer is then for that load alone: loads pushing together can break a part that holds each of them." },
  material: { what: "This material comes with Pro.", free: "PLA, PETG, ABS, aluminium 6061, mild steel and acrylic are free." },
  fine: { what: "The Fine mesh comes with Pro.", free: "Coarse and Normal are free." },
  "mesh-check": { what: "Check the mesh comes with Pro: it runs the test again on a finer mesh and compares the two.", free: "Your result and every warning about it stay as they are." },
};

/** The extras `study` uses (the whole study, with all its load cases), in the order the note says them. */
export function extrasIn(study: TestStudy | null): Extra[] {
  if (study === null) return [];
  if (!isStress(study)) return ["heat"];
  const out: Extra[] = [];
  if (study.cases !== undefined) out.push("cases");
  else if (study.loads.length > 1) out.push("loads");
  if (study.material !== null && !COMMON_MATERIALS.includes(study.material)) out.push("material");
  if (study.mesh === "fine") out.push("fine");
  return out;
}

/** The extras that stop `study` running now: none while the extras are open. */
export const lockedIn = (study: TestStudy | null): Extra[] => (paidOpen() ? [] : extrasIn(study));

/** A choice's name with "(Pro)" after it while it is locked. */
export const choiceName = (name: string, extra: boolean): string => (extra && !paidOpen() ? `${name} (Pro)` : name);

/** The note: each locked extra with what is free, and a way to see the plans when the app gives one. Null for none. */
export function extrasNote(doc: Document, extras: readonly Extra[]): HTMLElement | null {
  if (extras.length === 0) return null;
  const box = doc.createElement("section");
  box.className = "testlab-pro";
  box.setAttribute("aria-label", "What comes with Pro");
  for (const x of extras) {
    const p = doc.createElement("p");
    p.dataset.extra = x;
    p.textContent = `${EXTRA_WORDS[x].what} ${EXTRA_WORDS[x].free}`;
    box.append(p);
  }
  const kept = doc.createElement("p");
  kept.textContent = "Nothing in your study is removed.";
  box.append(kept);
  const show = showPlans();
  if (show) {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = "See Pro";
    b.dataset.testlab = "see-pro";
    b.addEventListener("click", show);
    box.append(b);
  }
  return box;
}
