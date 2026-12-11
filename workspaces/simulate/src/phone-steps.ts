// H5g3: on a phone, a study's set-up as numbered steps, one open at a time (TestLab plan H5g). A stress study is
// 1 Made of, 2 What holds it, 3 What pushes, 4 Mesh, 5 Run; a heat study 1 Made of, 2 Heat in and out, 3 Mesh, 4 Run.
// Each closed step says in one line what it holds now, so the whole set-up reads at a glance; Next opens the one after.
// This file only lays the steps out: page.ts gives each step's boxes (the same boxes a wide screen shows, so every edit,
// word and undo step is the same) and keeps which step is open.

import type { MeshSize } from "./study.ts";
import { onFaces } from "./picks.ts";

/** The steps a set-up can have, in the order they are shown. */
export type StepId = "made" | "held" | "pushed" | "heat" | "mesh" | "run";

/** Each step's name in the list. */
export const STEP_TITLES: Readonly<Record<StepId, string>> = {
  made: "Made of",
  held: "What holds it",
  pushed: "What pushes",
  heat: "Heat in and out",
  mesh: "Mesh",
  run: "Run",
};

/** The steps of each kind of study, in order. */
export const STRESS_STEPS: readonly StepId[] = ["made", "held", "pushed", "mesh", "run"];
export const HEAT_STEPS: readonly StepId[] = ["made", "heat", "mesh", "run"];

/** The widest screen that shows the steps: the app's own phone width (theme.css, main.ts). */
export const PHONE_QUERY = "(max-width: 640px)";

/** One step: its line when closed (`summary`), whether it is filled in, and its boxes when open. */
export interface PhoneStep {
  id: StepId;
  summary: string;
  done: boolean;
  body: () => HTMLElement[];
}

/**
 * The step to open when none was chosen: the first not filled in yet, else the last (Run). Mesh always has a choice
 * (Normal unless changed), so it never stops the set-up there.
 */
export function firstOpen(steps: readonly Pick<PhoneStep, "id" | "done">[]): StepId {
  if (steps.length === 0) throw new Error("a set-up has steps");
  return (steps.find((s) => !s.done) ?? steps[steps.length - 1]).id;
}

/** The step picking belongs to (a hold's faces, a load's faces or aim, a heat group's faces), so it is open while picking. */
export function pickingStep(kind: "held" | "load" | "aim" | "heat" | null): StepId | null {
  return kind === null ? null : kind === "held" ? "held" : kind === "heat" ? "heat" : "pushed";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** "Made of"'s line: the material's name, or that none is chosen yet. */
export const madeSummary = (name: string | null): string => name ?? "Not chosen yet";

/** "What holds it"'s line: how many faces are held. */
export const heldSummary = (faces: number): string => (faces === 0 ? "No face held yet" : `${plural(faces, "face")} held`);

/** "What pushes"'s line: the loads and the faces they push on (each face counted once a load). */
export const pushedSummary = (loads: readonly number[], cases: { shown: string; count: number } | null = null): string => {
  const faces = loads.reduce((a, b) => a + b, 0);
  const these = loads.length === 0 ? "No load yet" : `${plural(loads.length, "load")}${onFaces(faces)}`;
  // H5j2: with load cases, the loads are the shown case's: named, with how many cases there are.
  return cases === null ? these : `${cases.shown}: ${loads.length === 0 ? "no load yet" : these} (${plural(cases.count, "load case")})`;
};

/** "Heat in and out"'s line: the groups of each kind, "every other face" counted as one cooling. */
export const heatSummary = (held: number, heated: number, cooled: number): string => {
  const parts = [held > 0 ? `${plural(held, "hold")}` : "", heated > 0 ? `${heated.toLocaleString("en")} heated` : "", cooled > 0 ? `${cooled.toLocaleString("en")} cooled` : ""].filter((x) => x !== "");
  return parts.length === 0 ? "Nothing yet" : parts.join(", ");
};

/** "Mesh"'s line: the size chosen. */
export const meshSummary = (mesh: MeshSize): string => (mesh === "coarse" ? "Coarse" : mesh === "fine" ? "Fine" : "Normal");

/** What the steps list needs from the page: the step open, and to open another (null for none). */
export interface PhoneStepsUi {
  open: StepId | null;
  choose: (id: StepId | null) => void;
}

/**
 * The numbered steps: each a heading button (its number, name and, while closed, its line), the open one's boxes under
 * it and, but on the last, Next. A tap on the open step's heading closes it, so the list can be read whole.
 */
export function phoneStepsSection(doc: Document, steps: readonly PhoneStep[], ui: PhoneStepsUi): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const list = el("ol", "testlab-steps");
  list.setAttribute("aria-label", "Set-up, step by step");
  steps.forEach((step, i) => {
    const open = ui.open === step.id;
    const li = el("li", "testlab-step");
    li.dataset.step = step.id;
    li.dataset.open = String(open);
    li.dataset.done = String(step.done);
    const heading = el("h3", "testlab-step-heading");
    const head = el("button", "testlab-step-head");
    head.type = "button";
    head.dataset.testlab = `step-${step.id}`;
    head.setAttribute("aria-expanded", String(open));
    const bodyId = `testlab-step-${step.id}-body`;
    if (open) head.setAttribute("aria-controls", bodyId);
    // The number says "done" to a screen reader too: the tick is drawn by the stylesheet alone.
    const number = el("span", "testlab-step-number", String(i + 1));
    number.setAttribute("aria-label", step.done ? `Step ${i + 1}, done:` : `Step ${i + 1}:`);
    head.append(number, el("span", "testlab-step-title", STEP_TITLES[step.id]));
    if (!open) head.append(el("span", "testlab-step-summary", step.summary));
    head.addEventListener("click", () => ui.choose(open ? null : step.id));
    heading.append(head);
    li.append(heading);
    if (open) {
      const body = el("div", "testlab-step-body");
      body.id = bodyId;
      body.append(...step.body());
      const next = steps[i + 1];
      if (next !== undefined) {
        const b = el("button", "testlab-step-next", `Next: ${STEP_TITLES[next.id]}`);
        b.type = "button";
        b.dataset.testlab = "step-next";
        b.addEventListener("click", () => ui.choose(next.id));
        body.append(b);
      }
      li.append(body);
    }
    list.append(li);
  });
  return list;
}

/** The gap between the Properties sheet and the view's bottom bar on a phone, in px. */
export const BAR_GAP = 8;

/**
 * H5g3 (plan H5g: "the sheet sits above the bottom bar, never over it"): where the bottom of TestLab's Properties sheet
 * goes on a phone, in px up from the bottom of the room it is laid out in: just above the view's bottom bar (`barTop`,
 * on screen) with `BAR_GAP` between; 0 (the shell's own place) when there is no bar to keep clear of.
 */
export function sheetBottom(roomBottom: number, barTop: number, barHeight: number): number {
  if (!(barHeight > 0) || !Number.isFinite(barTop) || !Number.isFinite(roomBottom)) return 0;
  return Math.max(0, Math.ceil(roomBottom - barTop + BAR_GAP));
}
