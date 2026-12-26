// The set-up form's parts on a wide screen (UI pass 26 Dec 2026): Material, Held in place, Pushed (or Heat in and out)
// and Run, each numbered, ticked once done, the next one to do marked; what each unfinished part needs, said in it; the
// one line beside an off Run that says what is still missing; and the "More options" fold. A phone shows the same parts
// as steps, one open at a time (phone-steps.ts), with the same names and numbers. Styles: styles/testlab-form.css.

import { groupName, NO_HEAT_MATERIAL, NO_TEMPERATURE, noFaceYet, type HeatStudy } from "./heat-study.ts";
import { listWords } from "./join.ts";
import { STEP_TITLES, type StepId } from "./phone-steps.ts";
import { readyProblems, type MeshSize, type Study } from "./study.ts";

/** Something not set up yet: the part it is in, a few words for the line beside Run, and the exact problem (as said after an attempt). */
export interface Need {
  part: StepId;
  words: string;
  problem: string;
}

/** What a strength study still needs, in the form's order; a face an edit took away is no need but a fault, said at once. Pure. */
export function stressNeeds(s: Study, caseName: string | null = null): Need[] {
  const material = s.material === null ? 1 : 0;
  const held = s.fixtures.some((f) => f.faces.length > 0) ? 0 : 1;
  const bare = s.loads.flatMap((l, i) => (l.faces.length === 0 ? [i] : []));
  const pushed = s.loads.length === 0 ? [caseName === null ? "add a load" : `add a load to ${caseName}`] : bare.map((i) => `pick where Load ${i + 1} pushes`);
  const needs: { part: StepId; words: string }[] = [
    ...(material ? [{ part: "made" as const, words: "choose a material" }] : []),
    ...(held ? [{ part: "held" as const, words: "pick a face to hold" }] : []),
    ...pushed.map((words) => ({ part: "pushed" as const, words })),
  ];
  // study.ts says the exact words, one for each of these and in the same order.
  const problems = readyProblems(s, [], caseName);
  if (problems.length !== needs.length) throw new Error("the form's needs and the study's problems differ"); // a page bug
  return needs.map((n, i) => ({ ...n, problem: problems[i] }));
}

/** What a heat study still needs, in the form's order. Its other problems (a face held twice, a number out of range) are faults, said at once. Pure. */
export function heatNeeds(s: HeatStudy): Need[] {
  const out: Need[] = [];
  if (s.material === null) out.push({ part: "made", words: "choose a material", problem: NO_HEAT_MATERIAL });
  for (const kind of ["held", "heated", "cooled"] as const)
    for (const [i, g] of s[kind].entries()) if (g.faces.length === 0 && !("others" in g && g.others)) out.push({ part: "heat", words: `pick the faces of ${groupName(kind, i)}`, problem: noFaceYet(groupName(kind, i)) });
  const settles = s.held.some((g) => g.faces.length > 0) || s.cooled.some((g) => g.faces.length > 0 || g.others);
  if (!settles) out.push({ part: "heat", words: s.held.length + s.cooled.length > 0 ? "" : "add cooling or a held temperature", problem: NO_TEMPERATURE });
  return out;
}

/** The line beside an off Run: what is missing, or that something said above is wrong; null when it can run. */
export function runOffWords(needs: readonly Need[], problems: number): string | null {
  const words = needs.map((n) => n.words).filter((w) => w !== "");
  if (problems > needs.length) return "Run is off until the problem above is fixed.";
  return words.length === 0 ? null : `Before you can run: ${listWords(words)}.`;
}

/** A part's box given its number, name and state: its own heading becomes the form's. */
export function formPart(doc: Document, box: HTMLElement, part: { id: StepId; number: number; done: boolean; next: boolean }): HTMLElement {
  box.classList.add("testlab-form", "testlab-form-part");
  box.dataset.part = part.id;
  box.dataset.done = String(part.done);
  box.dataset.next = String(part.next);
  const head = doc.createElement("h3");
  head.className = "testlab-form-head";
  const number = doc.createElement("span");
  number.className = "testlab-form-number";
  number.textContent = String(part.number);
  number.setAttribute("aria-label", part.done ? `Part ${part.number}, done:` : `Part ${part.number}:`); // the tick is drawn by the stylesheet alone
  head.append(number, ` ${STEP_TITLES[part.id]}`);
  const own = box.querySelector(":scope > h3");
  if (own === null) box.prepend(head);
  else own.replaceWith(head);
  return box;
}

/** What an unfinished part needs, said in it. */
export function needLine(doc: Document, words: string): HTMLElement {
  const p = doc.createElement("p");
  p.className = "testlab-form testlab-form-need";
  p.textContent = words;
  return p;
}

/** The fold's name: what it holds when that isn't the usual. */
export const moreWords = (mesh: MeshSize): string => (mesh === "normal" ? "More options" : `More options (Detail: ${mesh === "fine" ? "Fine" : "Coarse"})`);

/** "More options", shut to one line; `open` is kept by the page, since each edit draws it afresh. */
export function moreOptions(doc: Document, mesh: MeshSize, open: boolean, toggle: (open: boolean) => void, body: readonly HTMLElement[]): HTMLElement {
  const box = doc.createElement("details");
  box.className = "fold testlab-form testlab-form-more";
  box.dataset.testlab = "more-options";
  box.open = open;
  const summary = doc.createElement("summary");
  summary.textContent = moreWords(mesh);
  box.append(summary, ...body);
  box.addEventListener("toggle", () => toggle(box.open));
  return box;
}
