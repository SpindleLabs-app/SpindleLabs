// Start from a situation (H5f): "What is it for?" when a study is still empty. Each situation is a short guided recipe
// in plain words ("Tap the face screwed to the wall", "How heavy?") that ends by writing exactly the study a hand set-up
// makes, through the same pure edits (study.ts, heat-study.ts): no hidden setting, no guessed face, nothing a person
// couldn't see and change afterwards in the usual boxes. Every face is tapped by the person; nothing is picked for them.
// The answers live in memory until "Set it up", which the page stores as one undo step; Cancel leaves the study as it
// was. Nothing here is saved: a study doesn't remember which situation started it (no data version).

import { DIRECTION_WORDS, DIRECTIONS, addHeatGroup, addLoad, amountRefusal, anyStudyOf, editHeatStudy, setLoad, setMaterial, toggleHeld, togglePushed, unitKind, type Direction, type LoadUnit, type TestLabData, type TestStudy } from "./study.ts";
import { heatRefusal, setCooler, setHeatMaterial, setHeater, setHeldTemperature, temperatureRefusal, toggleHeatFace, FLUIDS, type Fluid } from "./heat-study.ts";
import { toggled, without, type HeldFace } from "./picks.ts";
import type { Aim } from "./aim.ts";
import type { TemperatureUnit } from "@fission/core";

/** Which faces a step's taps go to: a stress study's held and pushed faces, a heat study's heated faces and faces held hot. */
export type Role = "held" | "pushed" | "heated" | "hot";

/** Which way a guided load pushes: a named direction, "away", straight away from the first face held (square into it), or "onto", square into the first face pushed (one way for the whole weight, following that face). */
export type Way = Direction | "away" | "onto";

/** The ways a guided load can be given, in the order offered. */
export const WAYS: readonly Way[] = ["away", ...DIRECTIONS];

/**
 * The ways down can be when the part is in use, in the order offered: a part is often drawn lying flat, so the drawing's
 * down is only one of them, and none is chosen for the person (beginner run 22 Dec 2026: the same bracket under the same
 * 10 kg "Holds, 3.76" the way it was drawn and "Would break, 0.999" the way it hangs, and nobody had asked).
 */
export const DOWN_WAYS: readonly Way[] = ["onto", "down", "up", "+x", "-x", "+y", "-y"];

/** The units a guided load can be typed in: a force or a mass hanging (a pressure is set up by hand). */
export const GUIDE_UNITS: readonly LoadUnit[] = ["kg", "lb", "N", "kN", "lbf"];

export type Step =
  | { kind: "pick"; role: Role; ask: string }
  | { kind: "load"; ask: string }
  | { kind: "way"; ask: string }
  | { kind: "down"; ask: string }
  | { kind: "power"; ask: string }
  | { kind: "hot"; ask: string }
  | { kind: "around"; ask: string }
  | { kind: "material"; ask: string };

/** The numbers a situation starts from: what a person changes, never a hidden setting. */
export interface Starts {
  amount?: number;
  unit?: LoadUnit;
  way?: Way;
  power?: number;
  hot?: number;
  /** The fluid every other face is cooled by (a heat situation). */
  fluid?: Exclude<Fluid, "own">;
}

export interface Situation {
  id: string;
  kind: TestStudy["kind"];
  name: string;
  /** One line under its button: what the situation is. */
  about: string;
  steps: readonly Step[];
  starts: Starts;
}

const MADE_OF: Step = { kind: "material", ask: "What is it made of?" };
/** Asked last of every weight, over the arrow it draws; Set it up waits for it. */
const WHICH_DOWN: Step = { kind: "down", ask: "Which way is down when it's in use?" };

/**
 * The situations, stress first, then heat. A load that falls (a shelf, a weight hanging, something pressing from
 * above) is a mass, and which way is down is asked; a pull or a push from the side asks which way. Heat situations heat or hold faces and
 * cool every other face (H5b's rule) by the fluid around the part.
 */
export const SITUATIONS: readonly Situation[] = [
  {
    id: "shelf-bracket",
    kind: "static",
    name: "Shelf bracket on a wall",
    about: "Screwed to a wall, a shelf resting on it.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "held", ask: "Tap the face or faces screwed to the wall." },
      { kind: "pick", role: "pushed", ask: "Tap the face the shelf rests on." },
      { kind: "load", ask: "How heavy is what sits on the shelf?" },
      WHICH_DOWN,
    ],
    starts: { amount: 5, unit: "kg" },
  },
  {
    id: "hook",
    kind: "static",
    name: "Hook holding a weight",
    about: "Fixed to a wall or ceiling, something hanging from it.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "held", ask: "Tap the face or faces fixed to the wall or ceiling." },
      { kind: "pick", role: "pushed", ask: "Tap the face the weight hangs from." },
      { kind: "load", ask: "How heavy is what hangs on it?" },
      WHICH_DOWN,
    ],
    starts: { amount: 2, unit: "kg" },
  },
  {
    id: "shelf",
    kind: "static",
    name: "Shelf or plate carrying things",
    about: "Resting on supports at its ends, things on top.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "held", ask: "Tap the faces it rests on at its ends." },
      { kind: "pick", role: "pushed", ask: "Tap the face things sit on." },
      { kind: "load", ask: "How heavy is everything on it?" },
      WHICH_DOWN,
    ],
    starts: { amount: 10, unit: "kg" },
  },
  {
    id: "handle",
    kind: "static",
    name: "Handle being pulled",
    about: "Screwed to a door or drawer, a hand pulling it.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "held", ask: "Tap the face or faces screwed to the door or drawer." },
      { kind: "pick", role: "pushed", ask: "Tap where the hand pulls." },
      { kind: "load", ask: "How hard does the hand pull?" },
      { kind: "way", ask: "Which way does it pull?" },
    ],
    starts: { amount: 50, unit: "N", way: "away" },
  },
  {
    id: "stand",
    kind: "static",
    name: "Stand or foot pressed from above",
    about: "Standing on the floor, a weight pressing down on top.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "held", ask: "Tap the face or faces standing on the floor." },
      { kind: "pick", role: "pushed", ask: "Tap the face pressed from above." },
      { kind: "load", ask: "How heavy is what presses on it?" },
      WHICH_DOWN,
    ],
    starts: { amount: 20, unit: "kg" },
  },
  {
    id: "sideways",
    kind: "static",
    name: "Part pushed sideways",
    about: "Fixed in place, pushed on one side.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "held", ask: "Tap the face or faces fixed in place." },
      { kind: "pick", role: "pushed", ask: "Tap the face that is pushed." },
      { kind: "load", ask: "How hard is it pushed?" },
      { kind: "way", ask: "Which way is it pushed?" },
    ],
    starts: { amount: 20, unit: "N", way: "into" },
  },
  {
    id: "warm-room",
    kind: "heat",
    name: "Warm part in a room",
    about: "Something warm inside or against it (a chip, a lamp, a motor), still air around it.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "heated", ask: "Tap the face or faces the heat comes in by." },
      { kind: "power", ask: "How much heat comes in?" },
      { kind: "around", ask: "How warm is the room?" },
    ],
    starts: { power: 2, fluid: "still-air" },
  },
  {
    id: "on-hot",
    kind: "heat",
    name: "Part on something hot",
    about: "Resting on something hot (a heated bed, a hot plate, an engine), still air around it.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "hot", ask: "Tap the face or faces resting on the hot thing." },
      { kind: "hot", ask: "How hot is the thing it rests on?" },
      { kind: "around", ask: "How warm is the air around it?" },
    ],
    starts: { hot: 60, fluid: "still-air" },
  },
  {
    id: "fan",
    kind: "heat",
    name: "Part cooled by a fan",
    about: "Something warm inside or against it, a fan blowing over the rest.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "heated", ask: "Tap the face or faces the heat comes in by." },
      { kind: "power", ask: "How much heat comes in?" },
      { kind: "around", ask: "How warm is the air the fan blows?" },
    ],
    starts: { power: 5, fluid: "fan" },
  },
  {
    id: "water",
    kind: "heat",
    name: "Part in water",
    about: "Something warm inside or against it, water moving past the rest.",
    steps: [
      MADE_OF,
      { kind: "pick", role: "heated", ask: "Tap the face or faces the heat comes in by." },
      { kind: "power", ask: "How much heat comes in?" },
      { kind: "around", ask: "How warm is the water?" },
    ],
    starts: { power: 10, fluid: "water" },
  },
];

/** The situation with this id; throws for one that isn't (a page bug). */
export function situationOf(id: string): Situation {
  const s = SITUATIONS.find((x) => x.id === id);
  if (!s) throw new Error(`there is no situation ${id}`);
  return s;
}

/** The situations a study of this kind starts from. */
export const situationsFor = (kind: TestStudy["kind"]): Situation[] => SITUATIONS.filter((s) => s.kind === kind);

/** What a person has answered so far: faces by role, the numbers (temperatures in °C, whatever the Settings unit) and the material. */
export interface Answers {
  faces: Record<Role, HeldFace[]>;
  amount: number;
  unit: LoadUnit;
  /** Null until a weight's "Which way is down?" is answered. */
  way: Way | null;
  /** W. */
  power: number;
  /** °C. */
  hot: number;
  /** °C, the fluid around the part. */
  around: number;
  material: string | null;
}

/** The air or water around a heat situation's part starts at a room's 20 °C (heat-study.ts ROOMS' "Room"). */
export const AROUND_START = 20;

/** A situation's first answers: no face, its starting numbers, the study's material if it has one already. */
export function startAnswers(sit: Situation, material: string | null): Answers {
  return {
    faces: { held: [], pushed: [], heated: [], hot: [] },
    amount: sit.starts.amount ?? 10,
    unit: sit.starts.unit ?? "N",
    way: sit.starts.way ?? null,
    power: sit.starts.power ?? 1,
    hot: sit.starts.hot ?? 20,
    around: AROUND_START,
    material,
  };
}

/** The other roles a face can't be in at once with `role`: held and pushed (a face is held or pushed, never both); hot and heated (a held face can't be heated). */
const APART: Readonly<Record<Role, readonly Role[]>> = { held: ["pushed"], pushed: ["held"], heated: ["hot"], hot: ["heated"] };

/**
 * A face tapped on a pick step: added to `role`, or taken out when it is there; added, it leaves the roles it can't
 * share (`taken`, so the page can say so), as a hand set-up's tap does.
 */
export function tapFace(a: Answers, role: Role, face: HeldFace): { answers: Answers; taken: Role[] } {
  const on = !a.faces[role].some((f) => f.ref.id === face.ref.id);
  const faces = { ...a.faces, [role]: toggled(a.faces[role], face) };
  const taken: Role[] = [];
  if (on)
    for (const r of APART[role])
      if (faces[r].some((f) => f.ref.id === face.ref.id)) {
        faces[r] = without(faces[r], face.ref.id);
        taken.push(r);
      }
  return { answers: { ...a, faces }, taken };
}

/** Each role as words for a face taken off it. */
export const ROLE_WORDS: Readonly<Record<Role, string>> = { held: "the held faces", pushed: "the pushed faces", heated: "the heated faces", hot: "the faces resting on the hot thing" };

/** A guided load's direction as a study keeps it: "away" is square into the first held face (the push of a hand pulling away from it), "onto" into the first pushed one; null with no such face, or not answered yet. */
export function wayDirection(way: Way | null, held: readonly HeldFace[], pushed: readonly HeldFace[] = []): Direction | Aim | null {
  if (way !== "away" && way !== "onto") return way;
  const face = (way === "away" ? held : pushed)[0];
  return face === undefined ? null : { kind: "face", face, reversed: false };
}

/** A way in words: the named ones as the load's choice says them, "away" naming the face it is square to. */
export function wayWords(way: Way, held: readonly HeldFace[]): string {
  if (way === "onto") return "square into the first face pushed";
  if (way !== "away") return way === "into" ? "square into the faces pushed" : DIRECTION_WORDS[way];
  return held.length === 0 ? "straight away from the face held" : `straight away from ${held[0].label} (square into it)`;
}

/** A way down in words: "onto" naming the face it is square into, up and down as the drawing has them. */
export function downWords(way: Way, pushed: readonly HeldFace[]): string {
  if (way === "onto") return pushed.length === 0 ? "Straight onto the face tapped" : `Straight onto ${pushed[0].label}`;
  if (way === "down") return "Down, as drawn (−Z)";
  if (way === "up") return "Up, as drawn (+Z)";
  return `${wayWords(way, []).charAt(0).toUpperCase()}${wayWords(way, []).slice(1)}`;
}

/** Why the answer to `step` can't be used yet, in words (temperatures said in `unit`); null when it can. */
export function stepProblem(step: Step, a: Answers, unit: TemperatureUnit = "C"): string | null {
  switch (step.kind) {
    case "pick":
      return a.faces[step.role].length === 0 ? "Tap at least one face of the part." : null;
    case "load":
      if (!GUIDE_UNITS.includes(a.unit)) return "Choose a force or a weight.";
      return amountRefusal(a.amount, a.unit);
    case "way":
      if (a.way === null || !WAYS.includes(a.way)) return "Choose which way.";
      return a.way === "away" && a.faces.held.length === 0 ? "Tap the faces held first: the pull is straight away from them." : null;
    case "down":
      if (a.way === null || !DOWN_WAYS.includes(a.way)) return "Choose which way is down.";
      return a.way === "onto" && a.faces.pushed.length === 0 ? "Tap the face the weight is on first." : null;
    case "power":
      return heatRefusal(a.power, "W");
    case "hot":
      return temperatureRefusal(a.hot, unit);
    case "around":
      return temperatureRefusal(a.around, unit);
    case "material":
      return a.material === null ? "Choose a material." : null;
  }
}

/** The first step whose answer can't be used, with why; null when every step's can (Set it up is on). */
export function firstProblem(sit: Situation, a: Answers, unit: TemperatureUnit = "C"): { step: number; words: string } | null {
  for (const [i, step] of sit.steps.entries()) {
    const words = stepProblem(step, a, unit);
    if (words !== null) return { step: i, words };
  }
  return null;
}

/** Whether a study has nothing set up yet (the material aside): the only time "What is it for?" is offered. */
export function isEmptyStudy(s: TestStudy): boolean {
  if (s.kind === "heat") return s.held.length === 0 && s.heated.length === 0 && s.cooled.length === 0;
  return s.loads.length === 0 && s.cases === undefined && s.fixtures.length === 1 && s.fixtures[0].faces.length === 0;
}

const has = (sit: Situation, kind: Step["kind"]) => sit.steps.some((s) => s.kind === kind);
const picks = (sit: Situation, role: Role) => sit.steps.some((s) => s.kind === "pick" && s.role === role);

/**
 * The study `studyId` set up as the situation answers it, written by the same pure edits a hand set-up makes and in
 * the order a person would make them by hand. Stress: each held face tapped (Pick faces to hold), Add load, each pushed
 * face tapped, the load's amount, unit and direction, the material. Heat: Add heat or Add a hold, its faces, its watts
 * or temperature, Cool every other face, its fluid and temperature, the material. Refused in words when the study isn't
 * empty or isn't the situation's kind, or an answer is out of range (the edits' own refusals).
 */
export function situationData(data: TestLabData, studyId: string, sit: Situation, a: Answers): { data: TestLabData } | { refused: string } {
  const s = anyStudyOf(data, studyId);
  if (s.kind !== sit.kind) return { refused: `${sit.name} is a ${sit.kind === "heat" ? "heat" : "strength"} situation, and this is a ${s.kind === "heat" ? "heat" : "strength"} study.` };
  if (!isEmptyStudy(s)) return { refused: "This study is set up already: a situation starts only an empty one." };
  let d = data;
  if (s.kind === "static") {
    const fixture = s.fixtures[0].id;
    for (const f of a.faces.held) d = toggleHeld(d, studyId, fixture, f);
    if (picks(sit, "pushed")) {
      const added = addLoad(d, studyId);
      d = added.data;
      for (const f of a.faces.pushed) d = togglePushed(d, studyId, added.load.id, f);
      if (a.way === null) return { refused: "Choose which way is down." };
      const direction = wayDirection(a.way, a.faces.held, a.faces.pushed);
      if (direction === null) return { refused: a.way === "onto" ? "Tap the face the weight is on first." : "Tap the faces held first: the pull is straight away from them." };
      if (unitKind(a.unit) === "pressure") return { refused: "Choose a force or a weight." };
      const r = setLoad(d, studyId, added.load.id, { amount: a.amount, unit: a.unit, direction });
      if ("refused" in r) return r;
      d = r.data;
    }
    if (a.material !== null && has(sit, "material")) d = setMaterial(d, studyId, a.material);
    return { data: d };
  }
  const edit = (change: Parameters<typeof editHeatStudy>[2]): string | null => {
    const r = editHeatStudy(d, studyId, change);
    if ("refused" in r) return r.refused;
    d = r.data;
    return null;
  };
  if (picks(sit, "heated")) {
    const g = addHeatGroup(d, studyId, "heater");
    d = g.data;
    for (const f of a.faces.heated) edit((st) => toggleHeatFace(st, g.id, f));
    const why = edit((st) => setHeater(st, g.id, { amount: a.power, unit: "W" }));
    if (why !== null) return { refused: why };
  }
  if (picks(sit, "hot")) {
    const g = addHeatGroup(d, studyId, "held");
    d = g.data;
    for (const f of a.faces.hot) edit((st) => toggleHeatFace(st, g.id, f));
    const why = edit((st) => setHeldTemperature(st, g.id, a.hot));
    if (why !== null) return { refused: why };
  }
  if (has(sit, "around")) {
    const g = addHeatGroup(d, studyId, "others");
    d = g.data;
    const why = edit((st) => setCooler(st, g.id, { fluid: sit.starts.fluid ?? "still-air", temperature: a.around }));
    if (why !== null) return { refused: why };
  }
  if (a.material !== null && has(sit, "material")) edit((st) => setHeatMaterial(st, a.material!));
  return { data: d };
}

/**
 * What the view shows while a situation is answered: the study as set up so far. An answer not usable yet (a number
 * out of range, a pull away from no face) is drawn with the situation's starting number instead, so the faces tapped
 * always show; the panel says what is wrong with the answer.
 */
export function situationDraft(data: TestLabData, studyId: string, sit: Situation, answers: Answers): TestLabData {
  // Which way is down not answered yet: the load needs some way to be drawn at all, and the page draws no arrow for it.
  const a: Answers = answers.way === null ? { ...answers, way: "down" } : answers;
  const r = situationData(data, studyId, sit, a);
  if ("data" in r) return r.data;
  const start = startAnswers(sit, a.material);
  const safe = { ...start, faces: a.faces, way: start.way === null || (start.way === "away" && a.faces.held.length === 0) ? ("down" as const) : start.way };
  const again = situationData(data, studyId, sit, safe);
  return "data" in again ? again.data : data;
}

/** The fluid every other face is cooled by in a heat situation, by its preset's name. */
export const aroundFluidWords = (sit: Situation): string => FLUIDS[sit.starts.fluid ?? "still-air"].name;

/** The undo step's name for a situation set up. */
export const situationStepName = (sit: Situation): string => `Set up as: ${sit.name}`;

/** What the panel says once a situation is set up: everything it wrote is in the usual boxes, to check before Run. */
export const situationDoneWords = (sit: Situation): string => `Set up as "${sit.name}". Everything it set is in the boxes below: check them, then Run.`;
