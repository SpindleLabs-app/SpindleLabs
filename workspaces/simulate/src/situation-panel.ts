// The screens of "Start from a situation" (H5f; the recipes and what they write are situations.ts): "What is it for?"
// over an empty study, and the guide, one step at a time, with Back, Next or Set it up, and Cancel. The page (page.ts)
// keeps the answers and stores the study once, as one undo step; these only draw and call back.

import { fromCelsius, temperatureSign, toCelsius, type TemperatureUnit } from "@fission/core";
import { ROOMS, roomOf } from "./heat-study.ts";
import { heatMaterials } from "./heat-panel.ts";
import { howBigWords } from "./how-big.ts";
import { groupedOptions, testMaterials } from "./materials.ts";
import { UNIT_WORDS, type TestStudy } from "./study.ts";
import type { HeldFace } from "./picks.ts";
import { situationArt } from "./situation-art.ts";
import { DOWN_WAYS, GUIDE_UNITS, WAYS, aroundFluidWords, downWords, firstProblem, situationsFor, stepProblem, wayWords, type Answers, type Role, type Situation, type Way } from "./situations.ts";
import { numberBox } from "./number-box.ts";
import { choiceName } from "./pro.ts";

/** The line under "What is it for?": what a situation does, and what it never does. */
export const CHOOSER_WORDS = "Pick the closest. It asks one thing at a time, and you can check it all after.";

/** The chooser's own button: skip it and set the study up by hand. */
export const MYSELF = "Set it up myself";

/** The form's small way back to the chooser, while nothing is set up yet. */
export const GUIDE_ME = "Guide me instead";

/** Under the faces held: a hold takes the whole face, which screws in a few places don't. */
export const WHOLE_FACE = "TestLab holds the whole face still, not just where screws or glue are. Fixed only in places, the real part bends more and can break sooner.";

/** What the chooser does: start a situation, or close and set the study up by hand (the form then has the way back). */
export interface ChooserUi {
  start: (id: string) => void;
  skip: () => void;
}

const make = (doc: Document) => <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const buttonOf = (doc: Document, text: string, data: string, run: () => void): HTMLButtonElement => {
  const b = make(doc)("button", undefined, text);
  b.type = "button";
  b.dataset.testlab = data;
  b.addEventListener("click", run);
  return b;
};

/** "What is it for?" over an empty study of `kind`: a card a situation, then Set it up myself. */
export function situationChooser(doc: Document, kind: TestStudy["kind"], ui: ChooserUi): HTMLElement {
  const el = make(doc);
  const box = el("section", "testlab-situations");
  box.setAttribute("aria-label", "Start from a situation");
  box.append(el("h3", undefined, "What is it for?"), el("p", "testlab-page-words testlab-next", CHOOSER_WORDS));
  const list = el("ul", "testlab-situations-list");
  for (const s of situationsFor(kind)) {
    const li = el("li");
    const b = buttonOf(doc, "", `situation-${s.id}`, () => ui.start(s.id));
    b.className = "testlab-situations-pick";
    b.title = s.about;
    const words = el("span", "testlab-situations-words");
    words.append(el("span", "testlab-situations-name", choiceName(s.name, kind === "heat")), el("span", "testlab-situations-about", s.about));
    b.append(...[situationArt(doc, s.id), words].filter((x) => x !== null));
    li.append(b);
    list.append(li);
  }
  const skip = buttonOf(doc, MYSELF, "situation-skip", ui.skip);
  skip.className = "testlab-situations-skip";
  box.append(list, skip);
  return box;
}

/** What the guide draws from and calls back. */
export interface GuideUi {
  sit: Situation;
  step: number;
  answers: Answers;
  /** The words of the last tap or refusal (a face moved from another role, a face that can't be picked). */
  note: string;
  temperature: TemperatureUnit;
  faceStatus: (f: HeldFace) => "found" | "shared" | "lost";
  /** H5g1: "Choose from a list" for a pick step, given the role's faces so far (null: no part looked up). */
  faceList?: (picked: readonly HeldFace[]) => HTMLElement | null;
  set: (a: Answers) => void;
  untap: (role: Role, f: HeldFace) => void;
  back: () => void;
  next: () => void;
  finish: () => void;
  cancel: () => void;
}



/** The guide: the situation's name, which step, its question, the answer's boxes, what is wrong with it, Back, Next or Set it up, Cancel. */
export function guideSection(doc: Document, ui: GuideUi): HTMLElement {
  const el = make(doc);
  const { sit, answers: a } = ui;
  const step = sit.steps[ui.step];
  const box = el("section", "testlab-situations testlab-situations-guide");
  box.setAttribute("aria-label", sit.name);
  box.dataset.step = String(ui.step + 1);
  box.append(el("h3", undefined, sit.name), el("p", "testlab-situations-guide-count", `Step ${ui.step + 1} of ${sit.steps.length}`), el("p", "testlab-situations-guide-ask", step.ask));
  // A text box read as a plain number (A4-3): a decimal comma is a decimal; what isn't a number is NaN here, which the
  // step's problem says in words, never another number.
  const number = (name: string, value: number, set: (v: number) => void, label: string) =>
    numberBox(doc, { name, value: Number.isFinite(value) ? value : "", label, change: set, refuse: () => set(Number.NaN) });
  const select = (name: string, label: string, options: readonly { value: string; words: string }[], chosen: string, set: (v: string) => void, grouped?: readonly { id: string; name: string }[]) => {
    const s = el("select", "dark-select");
    s.name = name;
    s.setAttribute("aria-label", label);
    for (const o of options) s.append(Object.assign(el("option", undefined, o.words), { value: o.value }));
    if (grouped !== undefined) s.append(...groupedOptions(doc, grouped, null));
    s.value = chosen; // after the options are in
    s.addEventListener("change", () => set(s.value));
    return s;
  };
  const row = el("div", "testlab-situations-guide-answer");
  switch (step.kind) {
    case "pick": {
      const faces = a.faces[step.role];
      const ul = el("ul", "testlab-page-faces");
      if (faces.length === 0) ul.append(el("li", "testlab-page-none", "No face yet."));
      for (const f of faces) {
        const status = ui.faceStatus(f);
        const li = el("li", status === "found" ? undefined : "testlab-page-lost");
        li.append(el("span", undefined, status === "found" ? f.label : `${f.label} (${status === "shared" ? "matches more than one face" : "lost"})`));
        const x = buttonOf(doc, "✕", "guide-untap", () => ui.untap(step.role, f));
        x.setAttribute("aria-label", `Take ${f.label} off`);
        li.append(x);
        ul.append(li);
      }
      row.append(ul, el("p", "testlab-page-words", "Tap a face of the part in the view; tap it again to let it go."));
      if (step.role === "held") row.append(el("p", "testlab-page-words testlab-situations-guide-whole", WHOLE_FACE));
      const list = ui.faceList?.(faces) ?? null;
      if (list !== null) row.append(list);
      break;
    }
    case "load":
      row.append(
        number("guide-amount", a.amount, (v) => ui.set({ ...a, amount: v }), "Amount"),
        select("guide-unit", "Unit", GUIDE_UNITS.map((u) => ({ value: u, words: UNIT_WORDS[u] })), a.unit, (v) => ui.set({ ...a, unit: GUIDE_UNITS.find((u) => u === v) ?? a.unit })),
      );
      if (stepProblem(step, a) === null) row.append(el("p", "testlab-page-words testlab-situations-guide-howbig", howBigWords(a)));
      break;
    case "way":
      row.append(select("guide-way", "Which way", WAYS.map((w) => ({ value: w, words: wayWords(w, a.faces.held) })), a.way ?? "", (v) => ui.set({ ...a, way: (WAYS.find((w) => w === v) ?? a.way) as Way })));
      break;
    case "down": {
      const ways = el("div", "testlab-situations-guide-ways");
      ways.setAttribute("role", "group");
      ways.setAttribute("aria-label", step.ask);
      for (const w of DOWN_WAYS) {
        const b = buttonOf(doc, downWords(w, a.faces.pushed), `guide-down-${w}`, () => ui.set({ ...a, way: w }));
        b.setAttribute("aria-pressed", String(a.way === w));
        ways.append(b);
      }
      row.append(ways, el("p", "testlab-page-words", a.way === null ? "Think of it in place, not as it lies on the screen. The big arrow then shows the way you choose." : "The big arrow shows the way the weight pulls."));
      break;
    }
    case "power":
      row.append(number("guide-power", a.power, (v) => ui.set({ ...a, power: v }), "Heat in watts"), el("span", "testlab-situations-guide-unit", " W"));
      break;
    case "hot":
      row.append(number("guide-hot", fromCelsius(a.hot, ui.temperature), (v) => ui.set({ ...a, hot: toCelsius(v, ui.temperature) }), "How hot"), el("span", "testlab-situations-guide-unit", ` ${temperatureSign(ui.temperature)}`));
      break;
    case "around": {
      const fluid = sit.starts.fluid ?? "still-air";
      row.append(el("p", "testlab-page-words", `Every other face is cooled by ${aroundFluidWords(sit).toLowerCase()} at this temperature.`));
      if (fluid !== "water" && fluid !== "oil") {
        const rooms = el("div", "testlab-situations-guide-rooms");
        rooms.setAttribute("role", "group");
        rooms.setAttribute("aria-label", "Rooms");
        const at = roomOf(a.around);
        for (const r of ROOMS) {
          const b = buttonOf(doc, r.name, `guide-room-${r.id}`, () => ui.set({ ...a, around: r.temperature }));
          b.setAttribute("aria-pressed", String(at?.id === r.id));
          rooms.append(b);
        }
        row.append(rooms);
      }
      row.append(number("guide-around", fromCelsius(a.around, ui.temperature), (v) => ui.set({ ...a, around: toCelsius(v, ui.temperature) }), "Temperature around it"), el("span", "testlab-situations-guide-unit", ` ${temperatureSign(ui.temperature)}`));
      break;
    }
    case "material": {
      const materials = sit.kind === "heat" ? heatMaterials() : testMaterials();
      const options = a.material === null ? [{ value: "", words: "Choose a material" }] : [];
      row.append(select("guide-material", "Material", options, a.material ?? "", (v) => ui.set({ ...a, material: materials.some((m) => m.id === v) ? v : a.material }), materials));
      break;
    }
  }
  box.append(row);
  const problem = stepProblem(step, a, ui.temperature);
  const said = el("div", "testlab-situations-guide-status");
  for (const words of [ui.note, problem ?? ""]) if (words !== "") said.append(el("p", undefined, words));
  box.append(said);
  const last = ui.step === sit.steps.length - 1;
  const buttons = el("div", "testlab-situations-guide-buttons");
  const back = buttonOf(doc, "Back", "guide-back", ui.back);
  back.disabled = ui.step === 0;
  const on = last ? buttonOf(doc, "Set it up", "guide-finish", ui.finish) : buttonOf(doc, "Next", "guide-next", ui.next);
  on.disabled = last ? firstProblem(sit, a, ui.temperature) !== null : problem !== null;
  buttons.append(back, on, buttonOf(doc, "Cancel", "guide-cancel", ui.cancel));
  box.append(buttons);
  return box;
}
