// TestLab H5j2: every load case of a stress study run and compared. Each case is
// run on its own (one kernel test each, the same holds and material), its result
// kept by case in the page's memory, and the cases' verdicts listed worst first
// (lowest safety factor first; a case where nothing is stressed has no limit, so
// it comes after every number). Cases not run yet come last, in their own order.
// Pure helpers and the list's DOM; page.ts runs the tests and keeps the results.

import { verdictWords, factorWords, type Result } from "./results.ts";
import { safetyBand } from "./run.ts";
import { caseStudy, readyProblems, type Study } from "./study.ts";

/** One case as the list shows it: its id, its name and its kept result (null: not run since the set-up last changed). */
export interface CaseVerdict {
  id: string;
  name: string;
  result: Result | null;
}

/** A safety factor as a number to sort by: none (nothing stressed) is no limit at all, so it sorts last. */
const sortKey = (r: Result): number => r.answer.safetyFactor ?? Number.POSITIVE_INFINITY;

/**
 * The cases worst first: those run by safety factor, lowest first, a tie kept in the study's case order; then those not
 * run, in the study's order. `cases` is in the study's order.
 */
export function worstFirst(cases: readonly CaseVerdict[]): CaseVerdict[] {
  const run = cases.map((c, i) => ({ c, i })).filter((x) => x.c.result !== null);
  run.sort((a, b) => sortKey(a.c.result!) - sortKey(b.c.result!) || a.i - b.i);
  return [...run.map((x) => x.c), ...cases.filter((c) => c.result === null)];
}

/** The worst case run (the first of `worstFirst`), or null when none is. */
export function worstCase(cases: readonly CaseVerdict[]): CaseVerdict | null {
  const first = worstFirst(cases)[0];
  return first !== undefined && first.result !== null ? first : null;
}

/**
 * What stops Run all cases, in words: each case's own problems (readyProblems, which names the case), every one said
 * once (holds, material and lost faces are the whole study's, so every case would say them). `lost` is said once too.
 */
export function allCasesProblems(study: Study, lost: readonly string[]): string[] {
  const out: string[] = [];
  const say = (p: string) => {
    if (!out.includes(p)) out.push(p);
  };
  if (study.cases === undefined) {
    readyProblems(study, lost).forEach(say);
    return out;
  }
  for (const c of study.cases) readyProblems(caseStudy(study, c.id), lost, c.name).forEach(say);
  return out;
}

/** The progress line's start while Run all works on one case: "Books (2 of 3): ". */
export const caseStage = (name: string, i: number, n: number): string => `${name} (${(i + 1).toLocaleString("en")} of ${n.toLocaleString("en")}): `;

/** Words ended as a sentence (a full stop added when they end in none), so the next sentence reads apart from them. */
export const sentence = (words: string): string => (/[.!?…]$/.test(words.trimEnd()) ? words.trimEnd() : `${words.trimEnd()}.`);

/** What the status says when Run all stopped part way (Cancel or a refusal): how many cases have an answer. */
export function partWords(done: number, n: number): string {
  if (done === 0) return "No case was worked out.";
  return `${done.toLocaleString("en")} of ${n.toLocaleString("en")} cases ${done === 1 ? "was" : "were"} worked out: the rest are not run.`;
}

/**
 * The list of every case's verdict, worst first (H5j2): each a button showing that case in the view and the panel. The
 * case shown is pressed; a case not run says so. `stale`: the design changed since they ran (the list says so once).
 */
export function caseVerdictsSection(doc: Document, cases: readonly CaseVerdict[], shown: string, stale: boolean, show: (id: string) => void): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("section", "testlab-case-verdicts");
  box.setAttribute("aria-label", "Every load case, worst first");
  box.dataset.stale = String(stale);
  const ran = cases.filter((c) => c.result !== null).length;
  box.append(el("h3", undefined, "Every load case, worst first"));
  if (stale) box.append(el("p", "testlab-case-verdicts-words", "Out of date: the design changed since these were run."));
  else if (ran < cases.length) box.append(el("p", "testlab-case-verdicts-words", `${(cases.length - ran).toLocaleString("en")} not run yet, so the worst may be ${cases.length - ran === 1 ? "it" : "one of them"}: press Run all cases.`));
  const list = el("ol", "testlab-case-verdicts-list");
  for (const c of worstFirst(cases)) {
    const b = el("button", "testlab-case-verdict");
    b.type = "button";
    b.dataset.testlab = "case-verdict";
    b.dataset.case = c.id;
    b.setAttribute("aria-pressed", String(c.id === shown));
    const name = el("span", "testlab-case-verdict-name", c.name);
    if (c.result === null) {
      b.dataset.band = "none";
      b.append(name, el("span", "testlab-case-verdict-word", "Not run yet"));
    } else {
      const factor = c.result.answer.safetyFactor;
      b.dataset.band = safetyBand(factor);
      b.append(name, el("span", "testlab-case-verdict-word", verdictWords(c.result)), el("span", "testlab-case-verdict-factor", `Safety factor ${factorWords(factor)}`));
    }
    b.addEventListener("click", () => show(c.id));
    const li = el("li");
    li.append(b);
    list.append(li);
  }
  box.append(list);
  return box;
}
