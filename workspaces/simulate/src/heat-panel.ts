// The heat study's set-up on the TestLab page (step H4c): what it is made of (a material with a thermal
// conductivity), then its groups, each a box of its own: Hold n (a temperature), Heat n (watts or watts per square
// metre), Cooling n (still air, a fan, water or your own film coefficient, and the fluid's temperature), each with its
// faces, Pick faces and Remove; then Add a hold, Add heat, Add cooling. page.ts owns the data, the picking and the
// Run; this module builds the boxes and says what the view paints and what a tap does (pure functions first).
// Styles: styles/testlab-heat.css.

import type { AnalysisOverlay, OverlaySeverity } from "@fission/core";
import { materialLibrary, temperatureSign, toCelsius, type HeatLimits, type TemperatureUnit } from "@fission/core";
import { warmthSources, warmthWords } from "./how-warm.ts";
import type { StudyNow } from "./faces.ts";
import { needLine } from "./form-parts.ts";
import { choiceName } from "./pro.ts";
import { HEAT_MESHES, heatMeshWords } from "./heat-mesh.ts";
import { othersIndices } from "./heat-run.ts";
import { coolerWords, FLUID_CHOICES, FLUIDS, fluidWords, groupName, hasOthers, HEAT_UNITS, heaterWords, heldWords, heatMaterialRefusal, mayWarm, OTHERS_WORDS, ROOMS, roomOf, setCooler, setHeater, setHeatMesh, setHeldTemperature, toggleHeatFace, type Cooler, type Fluid, type HeatMesh, type HeatStudy, type HeatUnit, type Heater, type HeldAt } from "./heat-study.ts";
import { pickKey, type HeldFace } from "./picks.ts";
import { groupedOptions } from "./materials.ts";
import { numberBox } from "./number-box.ts";
import { quotedInUnit, setTemperatureWords, temperatureBoxValue } from "./temperatures.ts";

/** The overlay id of a heat group's faces in the view while setting up. */
export const heatGroupOverlay = (groupId: string) => `testlab-heat-${groupId}`;

/** Each group's kind and place: which list it is in and its number in words. */
export function heatGroupOf(study: HeatStudy, groupId: string): { kind: "held" | "heated" | "cooled"; name: string } | null {
  for (const kind of ["held", "heated", "cooled"] as const) {
    const i = study[kind].findIndex((g) => g.id === groupId);
    if (i >= 0) return { kind, name: groupName(kind, i) };
  }
  return null;
}

/**
 * The overlays for a heat study on the body as it is now, one per group, only the faces found: held faces violet
 * ("info"), heated red ("error": where heat goes in), cooled amber ("warning"). Each legend line says the group's words.
 * A cooling on every other face (H5b) marks every face it takes on the body now (`othersIndices`). Temperatures in
 * `unit`, the Settings choice (H5c2).
 */
export function heatStudyOverlays(study: HeatStudy, now: StudyNow, unit: TemperatureUnit): AnalysisOverlay[] {
  const marks = (faces: readonly HeldFace[], severity: OverlaySeverity) =>
    faces.flatMap((f) => {
      const at = now.found.get(pickKey(f));
      return at?.status === "found" ? [{ target: { face: at.face }, severity }] : [];
    });
  const coolMarks = (g: Cooler) => (g.others ? othersIndices(study, now).map((face) => ({ target: { face }, severity: "warning" as OverlaySeverity })) : marks(g.faces, "warning"));
  return [
    ...study.held.map((g, i): AnalysisOverlay => ({ id: heatGroupOverlay(g.id), label: `${groupName("held", i)}: ${setTemperatureWords(g.temperature, unit)}`, detail: heldWords(g, unit), marks: marks(g.faces, "info") })),
    ...study.heated.map((g, i): AnalysisOverlay => ({ id: heatGroupOverlay(g.id), label: `${groupName("heated", i)}: ${g.amount.toLocaleString("en")} ${g.unit}`, detail: heaterWords(g), marks: marks(g.faces, "error") })),
    ...study.cooled.map((g, i): AnalysisOverlay => ({ id: heatGroupOverlay(g.id), label: `${groupName("cooled", i)}: ${g.fluid === "own" ? "fluid" : FLUIDS[g.fluid].name.toLowerCase()} at ${setTemperatureWords(g.temperature, unit)}`, detail: coolerWords(g, undefined, unit), marks: coolMarks(g) })),
  ];
}

/** The hint over the view while a heat group's faces are picked, or null when the group isn't there. */
export function heatPickHint(study: HeatStudy, groupId: string): string | null {
  const g = heatGroupOf(study, groupId);
  if (g === null) return null;
  const what = g.kind === "held" ? "holds at its temperature" : g.kind === "heated" ? "heats" : "cools";
  return `Tap the faces ${g.name} ${what}. Tap a picked face to let it go.`;
}

/** The materials a heat study can be made of: the library's with a usable thermal conductivity, in its order. */
export function heatMaterials(): { id: string; name: string; conductivity: number; source: string; notes: string[] }[] {
  return materialLibrary().all().flatMap((m) => (m.thermal && heatMaterialRefusal(m.id) === null ? [{ id: m.id, name: m.name, conductivity: m.thermal.conductivity, source: `${m.thermal.source.says} (${m.thermal.source.document}).`, notes: m.thermal.notes }] : []));
}

/** A material's name and heat limits for "how warm is that?" (how-warm.ts), or null with none chosen or not in the library. */
export function heatLimitsOf(id: string | null): { name: string; limits?: HeatLimits } | null {
  const m = id === null ? undefined : materialLibrary().all().find((x) => x.id === id);
  return m === undefined ? null : { name: m.name, ...(m.thermal?.limits === undefined ? {} : { limits: m.thermal.limits }) };
}

/** What the heat set-up's boxes ask of the page. */
export interface HeatPanelUi {
  /** The group whose faces a tap picks now, or null. */
  picking: string | null;
  /** H5g1: "Choose from a list" for the group being picked, given its faces (null: no part looked up). */
  faceList?: (picked: readonly HeldFace[]) => HTMLElement | null;
  /** Starts (an id) or ends (null) picking a group's faces. */
  pick(groupId: string | null): void;
  /** One edit of the study as one named undo step; a refusal is said in the status. */
  edit(label: string, change: (s: HeatStudy) => HeatStudy | { study: HeatStudy } | { refused: string }): void;
  add(kind: "held" | "heater" | "cooler" | "others"): void;
  remove(groupId: string, label: string): void;
  material(id: string, name: string): void;
  /** A face as found on the design now: "found", "shared" (one name on several faces) or "lost". */
  faceStatus(face: HeldFace): "found" | "shared" | "lost";
  /** How many faces a cooling on every other face takes now (H5b), or null when not known (no body yet, or bodies joined). */
  othersCount: number | null;
  /** The unit temperatures are shown and typed in (H5c2), the Settings choice; the study keeps °C. */
  temperature: TemperatureUnit;
}

/** The heat study's set-up: Material, then each group's box and the Add buttons, then the mesh (H4f) for More options. */
export function heatSetUpSection(doc: Document, s: HeatStudy, ui: HeatPanelUi): HTMLElement[] {
  const unit = ui.temperature;
  const sign = temperatureSign(unit);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text: string, data: string, run: () => void) => {
    const b = el("button", undefined, text);
    b.type = "button";
    b.dataset.testlab = data;
    b.addEventListener("click", run);
    return b;
  };
  const option = (text: string, value: string, chosen: boolean) => {
    const o = el("option", undefined, text);
    o.value = value;
    o.selected = chosen;
    return o;
  };
  // A text box read as a plain number (A4-3): "36,5" is 36.5, "98.6F" is refused in words (the unit is the Settings one).
  const number = (name: string, value: number | string, label: string, change: (x: number) => void) =>
    numberBox(doc, { name, value, label, change, refuse: (words) => ui.edit(label, () => ({ refused: words })) });

  // Material: only materials with a conductivity; the number used and where it came from.
  const made = el("section", "testlab-page-material");
  made.append(el("h3", undefined, "Material"));
  const choice = el("select", "dark-select");
  choice.name = "heat-material";
  choice.setAttribute("aria-label", "Material");
  const materials = heatMaterials();
  if (s.material === null) choice.append(option("Choose a material", "", true));
  choice.append(...groupedOptions(doc, materials, s.material));
  choice.value = s.material ?? "";
  choice.addEventListener("change", () => {
    const m = materials.find((x) => x.id === choice.value);
    if (m) ui.material(m.id, m.name);
  });
  made.append(choice);
  const m = materials.find((x) => x.id === s.material);
  if (m) {
    made.append(el("p", "testlab-page-words", `Lets heat through at ${m.conductivity.toLocaleString("en")} W/(m·K).`));
    for (const n of m.notes) made.append(el("p", "testlab-page-words", quotedInUnit(n, unit)));
    const sources = el("details", "fold testlab-page-sources");
    sources.append(el("summary", undefined, "Where this number comes from"), el("p", undefined, `Conductivity: ${quotedInUnit(m.source, unit)}`));
    made.append(sources);
  }

  const faces = (groupId: string, name: string, list: readonly HeldFace[]) => {
    const ul = el("ul", "testlab-page-faces");
    for (const f of list) {
      const status = ui.faceStatus(f);
      const li = el("li", status === "found" ? undefined : "testlab-page-lost");
      li.append(el("span", undefined, status === "found" ? f.label : `${f.label} (${status === "shared" ? "matches more than one face" : "lost"})`));
      const x = button("✕", "unpick", () => ui.edit(`Take ${f.label} off ${name}`, (st) => toggleHeatFace(st, groupId, f)));
      x.setAttribute("aria-label", `Take ${f.label} off ${name}`);
      li.append(x);
      ul.append(li);
    }
    return ul;
  };
  const box = (kind: "held" | "heated" | "cooled", g: HeldAt | Heater | Cooler, i: number, values: HTMLElement[], words: string) => {
    const name = groupName(kind, i);
    const row = el("fieldset", "testlab-heat-group");
    row.dataset.group = g.id;
    row.dataset.kind = kind;
    row.append(el("legend", undefined, name));
    const v = el("div", "testlab-page-values");
    v.append(...values);
    row.append(v, el("p", "testlab-page-words", words));
    if ("others" in g && g.others) {
      // A rule, not a list: no faces to pick or take off, only what it means.
      row.dataset.others = "true";
      row.append(el("p", "testlab-page-words testlab-heat-others", OTHERS_WORDS));
    } else {
      const on = ui.picking === g.id;
      const pick = button(on ? "Done picking" : "Pick faces", "pick-heat", () => ui.pick(on ? null : g.id));
      pick.setAttribute("aria-pressed", String(on));
      row.append(g.faces.length === 0 ? needLine(doc, `Pick the faces ${name} is on.`) : faces(g.id, name, g.faces), pick);
      const list = on ? (ui.faceList?.(g.faces) ?? null) : null;
      if (list !== null) row.append(list);
    }
    const off = button("Remove", "remove-heat", () => ui.remove(g.id, `Remove ${name}`));
    off.classList.add("testlab-page-quiet");
    row.append(off);
    return row;
  };

  const groups = el("section", "testlab-heat testlab-heat-groups");
  groups.append(el("h3", undefined, "Heat in and out"));
  if (s.held.length + s.heated.length + s.cooled.length === 0)
    groups.append(el("p", "testlab-form testlab-form-need", "Add what sets its temperature: a face held at a temperature, heat put in, or a face cooled by air or water. Faces with none of these let no heat through."));
  s.held.forEach((g, i) => {
    const name = groupName("held", i);
    // H5c2: shown and typed in the Settings unit, kept in °C (a typed 98.6 °F is 37 °C and shows as 98.6 again).
    const t = number("temperature", temperatureBoxValue(g.temperature, unit), `${name} temperature, ${sign}`, (x) => ui.edit(`Change ${name}`, (st) => setHeldTemperature(st, g.id, toCelsius(x, unit), unit)));
    const heldBox = box("held", g, i, [t, el("span", "testlab-heat-unit", sign)], heldWords(g, unit));
    // How warm is that? (H5c): beside everyday temperatures and the material's own, opening to where each comes from.
    const warm = warmthWords(g.temperature, unit, heatLimitsOf(s.material));
    if (warm !== null) {
      const size = el("details", "fold testlab-warm");
      size.append(el("summary", undefined, `How warm is that? ${warm}`));
      for (const line of warmthSources(unit, heatLimitsOf(s.material))) size.append(el("p", undefined, line));
      heldBox.insertBefore(size, heldBox.querySelector("[data-testlab=remove-heat]"));
    }
    groups.append(heldBox);
  });
  s.heated.forEach((g, i) => {
    const name = groupName("heated", i);
    const amount = number("amount", g.amount, `${name} amount`, (x) => ui.edit(`Change ${name}`, (st) => setHeater(st, g.id, { amount: x })));
    amount.min = "0";
    const unit = el("select", "dark-select");
    unit.name = "unit";
    unit.setAttribute("aria-label", `${name} unit`);
    for (const u of HEAT_UNITS) unit.append(option(u === "W" ? "W in all" : "W/m² (per area)", u, u === g.unit));
    unit.addEventListener("change", () => ui.edit(`Change ${name}`, (st) => setHeater(st, g.id, { unit: unit.value as HeatUnit })));
    groups.append(box("heated", g, i, [amount, unit], heaterWords(g)));
  });
  s.cooled.forEach((g, i) => {
    const name = groupName("cooled", i);
    const fluid = el("select", "dark-select");
    fluid.name = "fluid";
    fluid.setAttribute("aria-label", `${name} fluid`);
    for (const f of FLUID_CHOICES) fluid.append(option(f === "own" ? "Your own number" : FLUIDS[f].name, f, f === g.fluid));
    fluid.addEventListener("change", () => ui.edit(`Change ${name}`, (st) => setCooler(st, g.id, { fluid: fluid.value as Fluid })));
    const values: HTMLElement[] = [fluid];
    if (g.fluid === "own") values.push(number("coefficient", g.coefficient, `${name} film coefficient, W/(m²·K)`, (x) => ui.edit(`Change ${name}`, (st) => setCooler(st, g.id, { coefficient: x }))), el("span", "testlab-heat-unit", "W/(m²·K)"));
    values.push(el("span", "testlab-heat-unit", "at"), number("temperature", temperatureBoxValue(g.temperature, unit), `${name} fluid temperature, ${sign}`, (x) => ui.edit(`Change ${name}`, (st) => setCooler(st, g.id, { temperature: toCelsius(x, unit) }, unit))), el("span", "testlab-heat-unit", sign));
    // The room (H5b): a shortcut that types its temperature; the study keeps only the number.
    const room = el("select", "dark-select");
    room.name = "room";
    room.setAttribute("aria-label", `${name} surroundings`);
    const at = roomOf(g.temperature);
    for (const r of ROOMS) room.append(option(`${r.name}, ${setTemperatureWords(r.temperature, unit)}`, r.id, r === at));
    room.append(option("Your own temperature", "own", at === null));
    room.value = at?.id ?? "own";
    room.addEventListener("change", () => {
      const r = ROOMS.find((x) => x.id === room.value);
      if (r) ui.edit(`Change ${name}`, (st) => setCooler(st, g.id, { temperature: r.temperature }));
    });
    values.push(room);
    const preset = g.fluid === "own" ? null : FLUIDS[g.fluid];
    const words = `${coolerWords(g, g.others ? (ui.othersCount ?? undefined) : undefined, unit)}. ${fluidWords(g.fluid, g.fluid === "own" ? g.coefficient : undefined, mayWarm(s, g))}.`;
    const groupBox = box("cooled", g, i, values, words);
    if (preset !== null || at !== null) {
      const sources = el("details", "fold testlab-page-sources");
      sources.append(el("summary", undefined, "Where these numbers come from"));
      if (preset !== null) sources.append(el("p", undefined, `${preset.name}: ${quotedInUnit(preset.source, unit)}`));
      if (at !== null) sources.append(el("p", undefined, `${at.name}: ${quotedInUnit(at.source, unit)}`));
      groupBox.insertBefore(sources, groupBox.querySelector("[data-testlab=remove-heat]"));
    }
    groups.append(groupBox);
  });
  const add = el("div", "testlab-heat-add");
  add.append(button("Add a hold", "add-held", () => ui.add("held")), button("Add heat", "add-heater", () => ui.add("heater")), button("Add cooling", "add-cooler", () => ui.add("cooler")));
  // H5b: one cooling on every other face, offered while the study has none.
  if (!hasOthers(s)) add.append(button("Cool every other face", "add-others", () => ui.add("others")));
  groups.append(add);

  // The mesh, as "Detail" under More options (H4f): Coarse, Normal (the kernel's own size) or Fine; heat-mesh.ts sizes it from the part at Run.
  const meshBox = el("section", "testlab-heat testlab-heat-look testlab-heat-mesh");
  const mesh = el("select", "dark-select");
  mesh.name = "heat-mesh";
  mesh.id = "testlab-detail";
  const label = el("label", undefined, "Detail");
  label.htmlFor = mesh.id;
  for (const m of HEAT_MESHES) mesh.append(option(m === "coarse" ? "Coarse" : m === "fine" ? choiceName("Fine", true) : "Normal", m, m === s.mesh));
  mesh.value = s.mesh;
  mesh.addEventListener("change", () => {
    const to = mesh.value as HeatMesh;
    ui.edit(`Detail: ${to}`, (st) => setHeatMesh(st, to));
  });
  meshBox.append(label, mesh, el("p", "testlab-page-words", heatMeshWords(s.mesh)));
  return [made, groups, meshBox];
}

