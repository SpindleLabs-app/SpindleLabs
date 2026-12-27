// TestLab's heat study (step H4b, data only: the screen comes in H4c). A heat study is a study of kind "heat" in the
// same list as the stress studies (study.ts, data version 4), on a Design body by stable reference, made of a library
// material with a thermal conductivity. It keeps three kinds of group, each on faces by stable name:
// - held at a temperature (°C);
// - heated by a total power (W) spread over the faces, or by a flux (W/m²);
// - cooled by a fluid at a temperature (°C): a preset fluid by its film coefficient (H5b adds a closed box, windy
//   outdoors, a fan heatsink and oil to still air, a fan and water), or the user's own number. One cooled group may
//   be "every other face" (H5b, data version 5): a rule, not a list, so it follows the design and the other groups.
// Choices only, never results. Every edit is a pure function returning new data. Everything the kernel's heat test
// refuses is refused here first, in words, before Run (`heatProblems`; the touching check needs the body's faces,
// so it is in heat-run.ts), so Run never meets a surprise refusal.

import { materialLibrary, thermalProblems, type BodyReference, type TemperatureUnit } from "@fission/core";
import { setTemperatureWords } from "./temperatures.ts";
import { materialVersionRefusal } from "./materials.ts";
import { isObject, onFaces, pickKey, readFaces, samePick, toggled, without, type HeldFace, type PickKey } from "./picks.ts";

/** The coldest anything can be, °C: the kernel refuses a held face or a fluid below it. */
export const ABSOLUTE_ZERO = -273.15;

/**
 * The hottest temperature a box takes, °C: 10,000. Hotter than any solid stays solid (tungsten melts at 3,422 °C), so
 * a number past it is a slip of the keyboard; the kernel itself sets no top.
 */
export const MAX_TEMPERATURE = 10_000;

/** The most power one heated group takes, W: 1,000,000 (a megawatt, far past anything a desk part sees). */
export const MAX_POWER = 1_000_000;

/** The most heat flux one heated group takes, W/m²: 100,000,000 (100 W on each mm², past a cutting laser's spot). */
export const MAX_FLUX = 100_000_000;

/** The least and most film coefficient the kernel's heat test takes, W/(m²·K): the range of "your own number". */
export const MIN_FILM = 0.1;
export const MAX_FILM = 1_000_000;

/** How a heated group's amount is typed: a total power in watts, or a flux in watts per square metre. */
export type HeatUnit = "W" | "W/m²";

export const HEAT_UNITS: readonly HeatUnit[] = ["W", "W/m²"];

/** The fluid presets a cooled group can choose, and "own" for a typed film coefficient. */
export type Fluid = "closed-box" | "still-air" | "fan" | "windy" | "fan-heatsink" | "oil" | "water" | "own";

/** The choices in the order shown: least heat taken away first, then "own". */
export const FLUID_CHOICES: readonly Fluid[] = ["closed-box", "still-air", "fan", "windy", "fan-heatsink", "oil", "water", "own"];

/** The presets data version 4 knew; the rest came with version 5 (H5b), so an older file naming one is refused. */
export const V4_FLUIDS: readonly Fluid[] = ["still-air", "fan", "water"];

/** A fluid preset: the film coefficient TestLab uses (W/(m²·K)), the range real ones fall in, its name and where the range comes from. */
export interface FluidPreset {
  coefficient: number;
  low: number;
  high: number;
  name: string;
  source: string;
}

/** The book every preset's range is checked against: its table of typical film coefficients. */
const TABLE = "Incropera, DeWitt, Bergman and Lavine, Fundamentals of Heat and Mass Transfer, Table 1.1";

/**
 * The presets, each at the low end of its range (the coordinator's call, 4 Dec: the safe side for a beginner): air in
 * a closed box (2.5 to 5 W/(m²·K)), still air (5 to 10), a fan (25 to 100), outdoors in wind (25 to 100), a fan
 * blowing through a heatsink (50 to 250), oil (100 to 1,000) and water (500 to 10,000). Each range sits inside the
 * book's (TABLE: air moving by itself 2 to 25, air blown 25 to 250, liquids blown 100 to 20,000). A smaller film
 * coefficient takes less heat away, so a heated part comes out at least as hot as it may really get: "will it
 * overheat?" is never answered too kindly. A saved study keeps the preset's name, never its number, so these numbers
 * are part of the file format: changing one is a new data version (closed box, windy, fan heatsink and oil came in 5).
 */
export const FLUIDS: Readonly<Record<Exclude<Fluid, "own">, FluidPreset>> = {
  "closed-box": { coefficient: 2.5, low: 2.5, high: 5, name: "Air inside a closed box", source: `Air shut in a box barely moves, so it takes less heat than open still air: the bottom of air moving by itself, 2 to 25 (${TABLE}).` },
  "still-air": { coefficient: 5, low: 5, high: 10, name: "Still air", source: `Air in a room moving only by the part's own warmth: the low end of air moving by itself, 2 to 25 (${TABLE}).` },
  fan: { coefficient: 25, low: 25, high: 100, name: "A fan", source: `Air blown over the part: the bottom of blown air, 25 to 250 (${TABLE}).` },
  windy: { coefficient: 25, low: 25, high: 100, name: "Outdoors, windy", source: `Wind is blown air: the bottom of blown air, 25 to 250 (${TABLE}).` },
  "fan-heatsink": { coefficient: 50, low: 50, high: 250, name: "A fan through a heatsink", source: `Air blown hard between close fins: inside blown air, 25 to 250, from 50, the low end for a fan fixed to a heatsink (${TABLE}).` },
  oil: { coefficient: 100, low: 100, high: 1000, name: "Oil", source: `Oil pumped or stirred past the part: the bottom of liquids moving, 100 to 20,000; oil is thick, so it stays near the low end (${TABLE}).` },
  water: { coefficient: 500, low: 500, high: 10_000, name: "Water", source: `Water pumped past the part: inside liquids moving, 100 to 20,000, from 500 (${TABLE}).` },
};

/** A room the fluid's temperature can be set from (H5b): a shortcut for the number only, which is all a study keeps. */
export interface Room {
  id: "room" | "fridge" | "summer" | "car";
  name: string;
  temperature: number;
  source: string;
}

/**
 * The rooms, coldest first. Picking one types its temperature into the cooled group; the study keeps the number, never
 * the room, so a room is not file format and the list may grow without a data version. A number that is no room's
 * shows as "Your own temperature".
 */
export const ROOMS: readonly Room[] = [
  { id: "fridge", name: "Fridge", temperature: 4, source: "Fridges are kept at 5 °C or colder to keep food safe (Food Standards Australia New Zealand); 4 °C is a common setting." },
  { id: "room", name: "Room", temperature: 20, source: "A comfortable indoor room is about 20 to 24 °C; in a warmer room the part comes out warmer by as much." },
  { id: "summer", name: "Hot day outdoors", temperature: 40, source: "Hot summer days reach 40 °C in shade in much of Australia, the south-west United States and southern Europe; in the sun a part gets hotter still." },
  { id: "car", name: "Hot car", temperature: 60, source: "In cars parked in the sun on 38 °C days, the cabin air reached about 47 °C in an hour and the dashboard about 69 °C (Vanos and others, Arizona State University, 2018): 60 °C is a part on a seat or the dash." },
];

/** The room a fluid temperature is, or null for a number that is no room's. */
export const roomOf = (temperature: number): Room | null => ROOMS.find((r) => r.temperature === temperature) ?? null;

/** Faces held at one temperature. */
export interface HeldAt {
  id: string;
  faces: HeldFace[];
  /** °C. */
  temperature: number;
}

/** Faces heated by a total power (W) spread evenly over their area, or by a flux (W/m²). */
export interface Heater {
  id: string;
  faces: HeldFace[];
  amount: number;
  unit: HeatUnit;
}

/**
 * Faces cooled by a fluid at `temperature` °C: a preset, or the user's own film coefficient (only then kept). With
 * `others` (H5b), the group's faces are a rule, not a list: every face of the part not held, heated or cooled by
 * another group, worked out on the part as it is at each Run (`othersIndices`), so an edit that splits or adds a face
 * keeps it, and a face picked into another group leaves it. Its `faces` list is then always empty.
 */
export type Cooler = { id: string; faces: HeldFace[]; temperature: number; others?: true } & ({ fluid: Exclude<Fluid, "own"> } | { fluid: "own"; coefficient: number });

/** How fine the mesh is asked to be (as the stress study's); heat-mesh.ts turns it into the size sent (H4f). */
export type HeatMesh = "coarse" | "normal" | "fine";

/** One steady heat study on one Design body. */
export interface HeatStudy {
  id: string;
  name: string;
  kind: "heat";
  body: { ref: BodyReference; label: string } | null;
  /** The materials library's id; null until chosen. Only a material with a thermal conductivity can be chosen. */
  material: string | null;
  held: HeldAt[];
  heated: Heater[];
  cooled: Cooler[];
  mesh: HeatMesh;
  /** Bodies joined for this test only, as the stress study's (study.ts `Study.joined`); absent or null: `body` alone. */
  joined?: "all" | { ref: BodyReference; label: string }[] | null;
}

/** The film coefficient a cooled group uses, W/(m²·K): its preset's, or the user's own. */
export function filmCoefficient(c: Cooler): number {
  return c.fluid === "own" ? c.coefficient : FLUIDS[c.fluid].coefficient;
}

/** A number in words: up to six decimals, grouped ("1,000", "12.5"). */
const figure = (x: number): string => x.toLocaleString("en", { maximumFractionDigits: 6 });

/** A fluid's choice in words, with the range real ones fall in: "Still air, 5 W/(m²·K) (still air is usually 5 to 10; the low end, so the part never comes out too cool)".
 * That promise holds only where the fluid takes heat away: `warms` (`mayWarm`) says instead what the low end can hide. */
export function fluidWords(fluid: Fluid, own?: number, warms = false): string {
  if (fluid === "own") return `Your own number, ${own === undefined ? "" : `${figure(own)} `}W/(m²·K) (from ${figure(MIN_FILM)} to ${figure(MAX_FILM)})`;
  const p = FLUIDS[fluid];
  return `${p.name}, ${figure(p.coefficient)} W/(m²·K) (${p.name.toLowerCase()} is usually ${figure(p.low)} to ${figure(p.high)}; ${warms ? `the low end: something else here is colder, so this may warm the part, and then the part can really get hotter than shown. Run it with your own number, ${figure(p.high)}, too` : "the low end, so the part never comes out too cool"})`;
}

/** Whether a fluid may warm the part: another face is held, or cooled by a fluid, at a lower temperature (bug-reports #40: PETG between 130 °C and 25 °C air read 80 °C at the low end, 97.2 °C at the high). */
export const mayWarm = (s: Pick<HeatStudy, "held" | "cooled">, c: Pick<Cooler, "temperature">): boolean => [...s.held, ...s.cooled].some((g) => g.temperature < c.temperature);


/** A held group in words, its temperature in `unit` (H5c2): "Held at 80 °C on 2 faces", "Held at 176 °F on 2 faces". */
export function heldWords(g: HeldAt, unit: TemperatureUnit = "C"): string {
  return `Held at ${setTemperatureWords(g.temperature, unit)}${onFaces(g.faces.length)}`;
}

/** A heated group in words: "5 W on 1 face", "2,000 W/m² on 3 faces". */
export function heaterWords(h: Heater): string {
  return `${figure(h.amount)} ${h.unit}${onFaces(h.faces.length)}`;
}

/**
 * A cooled group in words, its temperature in `unit` (H5c2): "Still air at 20 °C (5 W/(m²·K)) on 1 face"; a group on every other face says so, and
 * how many faces that is now when `count` is known: "… on every other face (5 now)".
 */
export function coolerWords(c: Cooler, count?: number, unit: TemperatureUnit = "C"): string {
  const name = c.fluid === "own" ? "A fluid" : FLUIDS[c.fluid].name;
  const on = c.others ? ` on every other face${count === undefined ? "" : ` (${count} now)`}` : onFaces(c.faces.length);
  return `${name} at ${setTemperatureWords(c.temperature, unit)} (${figure(filmCoefficient(c))} W/(m²·K))${on}`;
}

/** What a group on every other face means, said beside it. */
export const OTHERS_WORDS =
  "Every face not held, heated or cooled by another group, worked out again at each Run, so faces your edits add or split are in it and a face you pick for another group leaves it. The walls of a space sealed inside the part are left out: air shut in there has nowhere to take the heat.";

/**
 * Why a temperature (°C, as kept) can't be a held face's or a fluid's, in words with the limits in `unit` (H5c2: the
 * unit it was typed in); null when it can. From −273.15 °C (−459.67 °F) to MAX_TEMPERATURE (18,032 °F).
 */
export function temperatureRefusal(t: number, unit: TemperatureUnit = "C"): string | null {
  if (!Number.isFinite(t)) return "Type the temperature as a number.";
  if (t < ABSOLUTE_ZERO) return `Nothing is colder than absolute zero, ${setTemperatureWords(ABSOLUTE_ZERO, unit)}.`;
  if (t > MAX_TEMPERATURE) return `A temperature can be at most ${setTemperatureWords(MAX_TEMPERATURE, unit)}: nothing stays solid that hot.`;
  return null;
}

/** Why an amount can't be a heated group's, in words; null when it can. Above 0, and at most MAX_POWER W or MAX_FLUX W/m². */
export function heatRefusal(amount: number, unit: HeatUnit): string | null {
  if (!Number.isFinite(amount)) return "Type the heat as a number.";
  if (amount <= 0) return "Heat put in must be more than 0: to take heat away, cool the face with a fluid.";
  const most = unit === "W" ? MAX_POWER : MAX_FLUX;
  if (amount > most) return `Heat put in can be at most ${figure(most)} ${unit}.`;
  return null;
}

/** Why a typed film coefficient can't be used, in words; null when it can. MIN_FILM to MAX_FILM W/(m²·K), the kernel's range. */
export function filmRefusal(h: number): string | null {
  if (!Number.isFinite(h)) return "Type the film coefficient as a number.";
  if (h < MIN_FILM || h > MAX_FILM) return `A film coefficient must be from ${figure(MIN_FILM)} to ${figure(MAX_FILM)} W/(m²·K).`;
  return null;
}

/** Why a material can't be a heat study's, in words; null when it can: in the library, with a usable conductivity. */
export function heatMaterialRefusal(id: string): string | null {
  const m = materialLibrary().get(id);
  if (m === undefined) return `${id} is not in this SpindleLabs's materials library.`;
  if (m.thermal === undefined) return `${m.name} has no thermal conductivity in the library yet, so it can't be heat tested.`;
  const bad = thermalProblems(m.thermal);
  return bad.length > 0 ? `${m.name}: ${bad[0]}` : null;
}

/** The names the groups go by in words, in order: "Hold 1", "Heat 1", "Cooling 1". */
export const groupName = (kind: "held" | "heated" | "cooled", i: number): string => `${kind === "held" ? "Hold" : kind === "heated" ? "Heat" : "Cooling"} ${i + 1}`;

/** Every face reference the study keeps, held first, then heated, then cooled, each once: what faces.ts asks Design to find. */
export function heatFaces(study: HeatStudy): HeldFace[] {
  const seen = new Set<PickKey>();
  const out: HeldFace[] = [];
  for (const f of [...study.held, ...study.heated, ...study.cooled].flatMap((g) => g.faces)) {
    if (seen.has(pickKey(f))) continue;
    seen.add(pickKey(f));
    out.push(f);
  }
  return out;
}

/** Each group of the study with the name it goes by, held, then heated, then cooled; `others` marks a cooling on every other face. */
export function heatGroups(study: HeatStudy): { name: string; faces: HeldFace[]; others?: true }[] {
  return [
    ...study.held.map((g, i) => ({ name: groupName("held", i), faces: g.faces })),
    ...study.heated.map((g, i) => ({ name: groupName("heated", i), faces: g.faces })),
    ...study.cooled.map((g, i) => ({ name: groupName("cooled", i), faces: g.faces, ...(g.others ? { others: true as const } : {}) })),
  ];
}

/** The three things a heat study can be short of (form-parts.ts tells them from faults by these words). */
export const NO_HEAT_MATERIAL = "Choose what the part is made of.";
export const NO_TEMPERATURE = "Hold at least one face at a temperature, or cool one with a fluid: with neither, no temperature settles.";
export const noFaceYet = (group: string): string => `${group} is on no face yet: pick its faces, or take it off.`;

/**
 * What stops the heat study from being run, in words, first problem first; empty when it is ready, but for the
 * touching check (heat-run.ts), which needs the body's faces. `lost` comes from faces.ts. These are the kernel's own
 * refusals (fea heat_run's heat_check), said before Run: a group on no face, nothing that sets a temperature, a face
 * held twice, held and heated, held and cooled, or cooled twice, a number out of range; and the app's own: no body,
 * no material, a material with no conductivity, and the tops of the boxes (MAX_TEMPERATURE, MAX_POWER, MAX_FLUX).
 * A face may be heated and cooled at once (a plate heated on a face that also loses heat to the air), or heated by
 * two groups (their heat adds).
 */
export function heatProblems(study: HeatStudy, lost: readonly string[]): string[] {
  if (study.body === null) return ["Pick a body to test."];
  const out: string[] = [];
  if (study.material === null) out.push(NO_HEAT_MATERIAL);
  else {
    const why = heatMaterialRefusal(study.material);
    if (why !== null) out.push(why);
  }
  out.push(...lost);
  for (const g of heatGroups(study)) if (g.faces.length === 0 && !g.others) out.push(noFaceYet(g.name));
  if (study.cooled.filter((c) => c.others).length > 1) out.push("Only one cooling can be on every other face: take the others off.");
  if (!study.held.some((g) => g.faces.length > 0) && !study.cooled.some((g) => g.faces.length > 0 || g.others))
    out.push(NO_TEMPERATURE);
  for (const [i, g] of study.held.entries()) {
    const why = temperatureRefusal(g.temperature);
    if (why !== null) out.push(`${groupName("held", i)}: ${why}`);
  }
  for (const [i, h] of study.heated.entries()) {
    const why = HEAT_UNITS.includes(h.unit) ? heatRefusal(h.amount, h.unit) : "its heat is not in W or W/m².";
    if (why !== null) out.push(`${groupName("heated", i)}: ${why}`);
  }
  for (const [i, c] of study.cooled.entries()) {
    const why = temperatureRefusal(c.temperature) ?? (c.fluid === "own" ? filmRefusal(c.coefficient) : FLUIDS[c.fluid] === undefined ? "its fluid is not one TestLab knows." : null);
    if (why !== null) out.push(`${groupName("cooled", i)}: ${why}`);
  }
  // Faces in two groups that can't share one, each pair said once by the first face found.
  const heldIn = new Map<PickKey, number>();
  for (const [i, g] of study.held.entries())
    for (const f of g.faces) {
      const was = heldIn.get(pickKey(f));
      if (was !== undefined && was !== i) out.push(`${f.label} is held twice, by ${groupName("held", was)} and ${groupName("held", i)}: give each held face one temperature.`);
      else heldIn.set(pickKey(f), i);
    }
  for (const [i, h] of study.heated.entries())
    for (const f of h.faces) {
      const at = heldIn.get(pickKey(f));
      if (at !== undefined) out.push(`${f.label} is held by ${groupName("held", at)} and heated by ${groupName("heated", i)}: heat put into a held face goes straight into the hold. Heat another face.`);
    }
  const cooledIn = new Map<PickKey, number>();
  for (const [i, c] of study.cooled.entries())
    for (const f of c.faces) {
      const at = heldIn.get(pickKey(f));
      if (at !== undefined) out.push(`${f.label} is held by ${groupName("held", at)} and cooled by ${groupName("cooled", i)}: a fluid on a held face changes nothing in the part. Cool another face.`);
      const was = cooledIn.get(pickKey(f));
      if (was !== undefined && was !== i) out.push(`${f.label} is cooled twice, by ${groupName("cooled", was)} and ${groupName("cooled", i)}: give each face one fluid.`);
      else cooledIn.set(pickKey(f), i);
    }
  return out;
}

// ----- Edits: each a pure function on the study (the data's list and counter are study.ts's).

type Kind = "held" | "heater" | "cooler";

/** The new group ids this module takes from TestLab's counter. */
export const HEAT_ID_KINDS: readonly Kind[] = ["held", "heater", "cooler"];

/**
 * A new heat study's parts (study.ts `addHeatStudy` gives it its id and name): no material, no groups yet. Nothing is
 * set up unasked: a part may be held, heated and cooled in any mix, so the first group is the person's choice.
 */
export const newHeatStudy = (id: string, name: string, body: HeatStudy["body"]): HeatStudy => ({ id, name, kind: "heat", body, material: null, held: [], heated: [], cooled: [], mesh: "normal" });

/** A new held group with `id` on no faces yet, at 20 °C, a room's temperature, the starting value a person changes. */
export const newHeld = (s: HeatStudy, id: string): HeatStudy => ({ ...s, held: [...s.held, { id, faces: [], temperature: 20 }] });

/** A new heated group with `id` on no faces yet: 1 W, the starting value a person changes. */
export const newHeater = (s: HeatStudy, id: string): HeatStudy => ({ ...s, heated: [...s.heated, { id, faces: [], amount: 1, unit: "W" }] });

/** A new cooled group with `id` on no faces yet: still air at 20 °C, the commonest case. */
export const newCooler = (s: HeatStudy, id: string): HeatStudy => ({ ...s, cooled: [...s.cooled, { id, faces: [], fluid: "still-air", temperature: 20 }] });

/** Whether the study already has a cooling on every other face (then the button to add one is not offered). */
export const hasOthers = (s: HeatStudy): boolean => s.cooled.some((c) => c.others);

/**
 * A new cooled group with `id` on every other face (H5b): still air at 20 °C, as a new cooling. Throws (a page bug)
 * when the study has one already: a second would have no face left.
 */
export function newOthers(s: HeatStudy, id: string): HeatStudy {
  if (hasOthers(s)) throw new Error("the study already cools every other face");
  return { ...s, cooled: [...s.cooled, { id, faces: [], fluid: "still-air", temperature: 20, others: true }] };
}

/** The group with `id` taken out, whichever kind it is; throws for one not there (a page bug). */
export function removeHeatGroup(s: HeatStudy, id: string): HeatStudy {
  if (![...s.held, ...s.heated, ...s.cooled].some((g) => g.id === id)) throw new Error(`there is no group ${id}`);
  return { ...s, held: s.held.filter((g) => g.id !== id), heated: s.heated.filter((g) => g.id !== id), cooled: s.cooled.filter((g) => g.id !== id) };
}

/**
 * The face tapped for a group: added, or taken out when it is there. A face held is let go by every other group (a
 * held face can't also be held elsewhere, heated or cooled: the kernel's rule); a face heated is let go by the holds;
 * a face cooled is let go by the holds and the other coolings. Heated and cooled at once, or by two heaters, stays.
 * Throws for a group not there (a page bug).
 */
export function toggleHeatFace(s: HeatStudy, groupId: string, face: HeldFace): HeatStudy {
  const g = [...s.held, ...s.heated, ...s.cooled].find((x) => x.id === groupId);
  if (g === undefined) throw new Error(`there is no group ${groupId}`);
  if ("others" in g && g.others) throw new Error(`${groupId} is on every other face, so it has no faces to pick`);
  const on = !g.faces.some((f) => samePick(f, face));
  const mine = <T extends { id: string; faces: HeldFace[] }>(x: T): T => (x.id === groupId ? { ...x, faces: toggled(x.faces, face) } : x);
  const off = <T extends { id: string; faces: HeldFace[] }>(x: T): T => (x.id === groupId ? x : { ...x, faces: without(x.faces, face) });
  const held = s.held.some((x) => x.id === groupId);
  const heated = s.heated.some((x) => x.id === groupId);
  if (!on) return { ...s, held: s.held.map(mine), heated: s.heated.map(mine), cooled: s.cooled.map(mine) };
  if (held) return { ...s, held: s.held.map(mine).map(off), heated: s.heated.map(off), cooled: s.cooled.map(off) };
  if (heated) return { ...s, held: s.held.map(off), heated: s.heated.map(mine), cooled: s.cooled };
  return { ...s, held: s.held.map(off), heated: s.heated, cooled: s.cooled.map(mine).map(off) };
}

/** A held group's temperature (°C), refused in words out of range, the limits said in `unit` (the unit it was typed in). */
export function setHeldTemperature(s: HeatStudy, id: string, temperature: number, unit: TemperatureUnit = "C"): { study: HeatStudy } | { refused: string } {
  if (!s.held.some((g) => g.id === id)) throw new Error(`there is no hold ${id}`);
  const why = temperatureRefusal(temperature, unit);
  if (why !== null) return { refused: why };
  return { study: { ...s, held: s.held.map((g) => (g.id === id ? { ...g, temperature } : g)) } };
}

/** A heated group's amount and unit, refused in words out of range (the range is the unit's). */
export function setHeater(s: HeatStudy, id: string, change: Partial<Pick<Heater, "amount" | "unit">>): { study: HeatStudy } | { refused: string } {
  const old = s.heated.find((g) => g.id === id);
  if (old === undefined) throw new Error(`there is no heat ${id}`);
  const next: Heater = { ...old, ...change };
  if (!HEAT_UNITS.includes(next.unit)) throw new Error(`${String(next.unit)} is not a heat unit`);
  const why = heatRefusal(next.amount, next.unit);
  if (why !== null) return { refused: why };
  return { study: { ...s, heated: s.heated.map((g) => (g.id === id ? next : g)) } };
}

/**
 * A cooled group's fluid, its own number and its temperature, refused in words out of range. Choosing "own" without a
 * number starts from the preset it had (so the number shown doesn't jump); choosing a preset drops the own number.
 */
export function setCooler(s: HeatStudy, id: string, change: { fluid?: Fluid; coefficient?: number; temperature?: number }, unit: TemperatureUnit = "C"): { study: HeatStudy } | { refused: string } {
  const old = s.cooled.find((g) => g.id === id);
  if (old === undefined) throw new Error(`there is no cooling ${id}`);
  const fluid = change.fluid ?? old.fluid;
  if (!FLUID_CHOICES.includes(fluid)) throw new Error(`${String(fluid)} is not a fluid`);
  const temperature = change.temperature ?? old.temperature;
  const tWhy = temperatureRefusal(temperature, unit);
  if (tWhy !== null) return { refused: tWhy };
  let next: Cooler;
  if (fluid === "own") {
    const coefficient = change.coefficient ?? filmCoefficient(old);
    const why = filmRefusal(coefficient);
    if (why !== null) return { refused: why };
    next = { id, faces: old.faces, temperature, fluid, coefficient, ...(old.others ? { others: true as const } : {}) };
  } else {
    if (change.coefficient !== undefined) return { refused: `${FLUIDS[fluid].name} uses ${figure(FLUIDS[fluid].coefficient)} W/(m²·K): choose your own number to type one.` };
    next = { id, faces: old.faces, temperature, fluid, ...(old.others ? { others: true as const } : {}) };
  }
  return { study: { ...s, cooled: s.cooled.map((g) => (g.id === id ? next : g)) } };
}

/** The study made of a library material with a conductivity; throws (a page bug) for one that can't be. */
export function setHeatMaterial(s: HeatStudy, material: string): HeatStudy {
  const why = heatMaterialRefusal(material);
  if (why !== null) throw new Error(why);
  return s.material === material ? s : { ...s, material };
}

/** The study with its mesh choice (H4f): the panel's Mesh choice, one undo step. */
export function setHeatMesh(s: HeatStudy, mesh: HeatMesh): HeatStudy {
  if (mesh !== "coarse" && mesh !== "normal" && mesh !== "fine") throw new Error(`${String(mesh)} is not a mesh size`);
  return s.mesh === mesh ? s : { ...s, mesh };
}

// ----- Reading from a project file (study.ts's readTestLab calls this for a study of kind "heat").

const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * A heat study's own parts as a file keeps them, checked: each group's id (by `own`, study.ts's counter and
 * uniqueness check, then its kind's prefix), faces, and numbers in range; anything else is refused in words. Data
 * `version` 5 (H5b) adds a cooling on every other face (`others: true` with no faces, at most one) and four fluids
 * (closed box, windy, fan heatsink, oil); an older file holding either is refused, as one SpindleLabs never wrote. Faces in
 * two groups are kept as written and said by `heatProblems`, as a lost face is: the file is the person's, and Run
 * refuses it in words.
 */
export function readHeatParts(s: Record<string, unknown>, where: string, own: (id: unknown, where: string) => string, version: number): Pick<HeatStudy, "material" | "held" | "heated" | "cooled"> {
  if (s.material !== null && typeof s.material !== "string") throw new Error(`${where}'s material is not a material's name`);
  if (typeof s.material === "string") {
    const why = heatMaterialRefusal(s.material) ?? materialVersionRefusal(s.material, version);
    if (why !== null) throw new Error(`${where}: ${why}`);
  }
  if (!Array.isArray(s.held) || !Array.isArray(s.heated) || !Array.isArray(s.cooled)) throw new Error(`${where}'s held, heated or cooled groups are not a list`);
  const id = (g: unknown, at: string, prefix: Kind): { g: Record<string, unknown>; id: string; faces: HeldFace[] } => {
    if (!isObject(g)) throw new Error(`${at} is not an object`);
    const gid = own(g.id, at);
    if (!gid.startsWith(`${prefix}-`)) throw new Error(`${at}'s id ${gid} is not a ${{ held: "hold", heater: "heat", cooler: "cooling" }[prefix]}'s`);
    return { g, id: gid, faces: readFaces(g.faces, at, version) };
  };
  const temperature = (x: unknown, at: string): number => {
    const why = isNumber(x) ? temperatureRefusal(x) : "its temperature is not a number";
    if (why !== null) throw new Error(`${at}: ${why}`);
    return x as number;
  };
  const held = s.held.map((x, k): HeldAt => {
    const at = `${where}, held group ${k + 1}`;
    const { g, id: gid, faces } = id(x, at, "held");
    return { id: gid, faces, temperature: temperature(g.temperature, at) };
  });
  const heated = s.heated.map((x, k): Heater => {
    const at = `${where}, heated group ${k + 1}`;
    const { g, id: gid, faces } = id(x, at, "heater");
    if (!HEAT_UNITS.includes(g.unit as HeatUnit)) throw new Error(`${at} is in ${String(g.unit)}, not W or W/m²`);
    const why = isNumber(g.amount) ? heatRefusal(g.amount, g.unit as HeatUnit) : "its heat is not a number";
    if (why !== null) throw new Error(`${at}: ${why}`);
    return { id: gid, faces, amount: g.amount as number, unit: g.unit as HeatUnit };
  });
  const cooled = s.cooled.map((x, k): Cooler => {
    const at = `${where}, cooled group ${k + 1}`;
    const { g, id: gid, faces } = id(x, at, "cooler");
    const t = temperature(g.temperature, at);
    if (g.others !== undefined) {
      if (version < 5) throw new Error(`${at} is on every other face, which TestLab's data version ${version} never held`);
      if (g.others !== true) throw new Error(`${at}'s every-other-face mark is not true`);
      if (faces.length > 0) throw new Error(`${at} is on every other face, so it can't also keep a list of faces`);
    }
    const others = g.others === true ? { others: true as const } : {};
    if (g.fluid === "own") {
      const why = isNumber(g.coefficient) ? filmRefusal(g.coefficient) : "its film coefficient is not a number";
      if (why !== null) throw new Error(`${at}: ${why}`);
      return { id: gid, faces, temperature: t, fluid: "own", coefficient: g.coefficient as number, ...others };
    }
    if (!Object.hasOwn(FLUIDS, String(g.fluid))) throw new Error(`${at} is cooled by ${String(g.fluid)}, not a fluid TestLab knows`);
    if (version < 5 && !V4_FLUIDS.includes(g.fluid as Fluid)) throw new Error(`${at} is cooled by ${String(g.fluid)}, which TestLab's data version ${version} never held`);
    if (g.coefficient !== undefined) throw new Error(`${at} keeps a film coefficient with the preset ${String(g.fluid)}, which has its own`);
    return { id: gid, faces, temperature: t, fluid: g.fluid as Exclude<Fluid, "own">, ...others };
  });
  if (cooled.filter((c) => c.others).length > 1) throw new Error(`${where} has more than one cooling on every other face`);
  return { material: s.material as string | null, held, heated, cooled };
}
