// The TestLab page (step T1, behind `?testlab`, flag.ts): a static stress
// study set up on a Design body with no export. The bodies come from
// Design's lister, their faces and stable names from Design's face finder
// (core's registry, faces.ts), so nothing of Design's geometry is copied
// into the project: TestLab keeps only its choices (study.ts). Each time the
// page shows, the study's faces are looked up again on the body as it is
// now; a hold or load whose face an edit took away says so in words.
//
// The study is a node of the project's dependency graph (expensive: it
// waits for a click), read from every item its body is made from, so a
// design edit marks it out of date with a change note naming the edit.
// Run (T5b) checks the set-up against the design as it is now, then has the
// kernel test the body Design builds now (core's `withBody`): the faces and
// the handle come from one rebuild, so a face index is the kernel's own. A
// progress bar and Cancel show while it works; the answer is checked
// (run.ts `answerProblem`) before it is drawn, bent and coloured in the view
// with the numbers in the panel (results.ts), and a curved part or any other
// refusal is said in the kernel's words. Results stay in memory: a set-up
// change takes them away, a design edit marks them out of date.
// Styles: src/styles/testlab-page.css, src/styles/testlab-results.css, src/styles/testlab-view-hint.css, src/styles/testlab-join.css, src/styles/testlab-cases.css (H5j load cases), src/styles/testlab-case-verdicts.css (H5j2 every case worst first), src/styles/testlab-view-done.css (UI review R3a Done over the view), src/styles/testlab-bodies.css (the list of parts), src/styles/testlab-part.css (the part to test and its words), src/styles/testlab-form.css (the form's parts).

import type { AimArrow, AimPointer, AnalysisOverlay, FaceReference, HeatTest, HeatTestResult, LentBody, ListedObject, MountedWorkspace, OverlaySeverity, StressTest, StressTestResult, ViewportPick, WorkspaceContext } from "@fission/core";
import { KernelError, KERNEL_TEST_STOPPED, materialLibrary, NO_HIGHLIGHT, onPlanGate, paidOpen, workLanded } from "@fission/core";
import { choiceName, extrasNote, lockedIn, type Extra } from "./pro.ts";
import { announcer, currentTemperatureUnit, progressBar, TEMPERATURE_EVENT } from "@fission/ui";
import { GEOMETRY_OWNER, namedAsNow, studyNow, studyOn, withBodies, type StudyNow } from "./faces.ts";
import { pickKey, samePick, type PickKey } from "./picks.ts";
import { quietLends } from "./quiet-lend.ts";
import { heatShown } from "./flag.ts";
import { HEAT_MESHES, stressMeshWords } from "./heat-mesh.ts";
import { kernelRefusalWords } from "./too-big.ts";
import { heatGroupOf, heatMaterials, heatPickHint, heatSetUpSection, heatStudyOverlays } from "./heat-panel.ts";
import { heatCheckOf, heatCheckSection, type HeatCheck, type HeatCheckUi } from "./heat-check.ts";
import { HEAT_PROBE_HINT, probeLabel, STRESS_PROBE_HINT, probeOn, probeSection, probeShown, withProbe, type Probe, type ProbeReads } from "./probe.ts";
import { fineHeatResultOf, heatAnswerProblem, heatColours, heatOverlays, heatPlace, heatResultOf, heatResultSection, heatSetUpOf, temperatureWords, type HeatResult } from "./heat-results.ts";
import { heatTestOf, othersIndices, othersProblems, sharedHoldWords } from "./heat-run.ts";
import { heatProblems, setHeatMaterial, toggleHeatFace, type HeatStudy } from "./heat-study.ts";
import { JOINED_HEAT, JOINED_STRESS, joinedNow, joinGroup, joinWords, listWords, withJoined, type JoinGroup } from "./join.ts";
import { groupedOptions, layerWords, materialWords, sourceLines, testMaterials } from "./materials.ts";
import { aimControls, aimFromPick, aimPickHint, type AimBy } from "./aim-panel.ts";
import { carryTyped, typedIn, watchTyping, type Typed } from "./typed-carry.ts";
import { aimWords, isAim, snapAim, type AngleAim } from "./aim.ts";
import { aimArrows, downArrow, loadArrows } from "./load-arrows.ts";
import { hasRoundFaces, roundFacesWords } from "./round-faces.ts";
import { GUIDE_ME, guideSection, situationChooser } from "./situation-panel.ts";
import { faceChoices, faceListSection } from "./face-choice.ts";
import { NEXT_FACE_HINT, nextFaceHere, nextFaceWords } from "./next-face.ts";
import { formPart, heatNeeds, moreOptions, needLine, runOffWords, stressNeeds, type Need } from "./form-parts.ts";
import { GETTING_PARTS, lostByChange, partRows, PartPicker, PICK_FROM_LIST, pickPartWords, rowInSight } from "./part-pick.ts";
import { firstOpen, HEAT_STEPS, heatSummary, heldSummary, madeSummary, PHONE_QUERY, phoneStepsSection, pickingStep, pushedSummary, sheetBottom, STRESS_STEPS, type PhoneStep, type StepId } from "./phone-steps.ts";
import { isEmptyStudy, ROLE_WORDS, situationData, situationDoneWords, situationDraft, situationOf, situationStepName, startAnswers, stepProblem, tapFace, wayDirection, type Answers, type Situation } from "./situations.ts";
import { awayOverlay, awaySpotAt, meshCheckOf, type MeshCheck, type MeshCheckUi } from "./mesh-check.ts";
import { couldRest, drawnAt, fineResultOf, REST_WORDS, resultColours, resultOf, resultOverlays, resultSection, resultWords, setUpOf, type ColourBy, type FaceButtons, type Result } from "./results.ts";
import { heatScaleWords, stressScaleWords, viewScale, type ScaleWords } from "./view-scale.ts";
import { designKey, markIfDesignChanged, markRunDone } from "./design-key.ts";
import { numberBox } from "./number-box.ts";
import { answerProblem, directionOf, STAGE_STEP, STAGE_WORDS, stressTestOf, TEST_STEPS } from "./run.ts";
import { sentence } from "./sentence.ts";
import { allCasesProblems, caseStage, caseVerdictsSection, partWords, worstCase, type CaseVerdict } from "./cases-run.ts";
import { asRun, fileFaces, keptProject, type HeatRunRecord, type PartRecord, type RunRecord } from "./test-file.ts";
import {
  addHeatGroup,
  addHeatStudy,
  addCase,
  addLoad,
  addStudy,
  anyStudyOf,
  caseStudy,
  removeCase,
  renameCase,
  shownCaseOf,
  editHeatStudy,
  removeHeatStudyGroup,
  isStress,
  chooseBody,
  joinBodies,
  unjoin,
  emptyTestLab,
  loadWords,
  readTestLab,
  readyProblems,
  removeLoad,
  setLoad,
  setMaterial,
  setMesh,
  studyFaces,
  toggleHeld,
  togglePushed,
  UNIT_WORDS,
  UNITS,
  type HeldFace,
  type JoinedBody,
  type Load,
  type LoadUnit,
  type MeshSize,
  type Study,
  type TestLabData,
  type TestStudy,
} from "./study.ts";

/** Design's lister for bodies (what Slice lists too). */
export const BODIES_LISTER = "design";

/** What the panel says after Cancel. */
export const STOPPED = "Stopped: nothing was worked out.";

/** What the progress bar says before the kernel's first stage. */
export const GETTING_READY = "Getting the part ready…";

/** The overlay ids the page paints: the held faces, and one per load. */
export const HELD_OVERLAY = "testlab-held";
export const loadOverlay = (loadId: string) => `testlab-${loadId}`;

/** The graph node a study's result is. */
export const studyNode = (studyId: string) => `simulate.${studyId}`;

/** How long a face shown from the results card stays lit, in ms. */
export const FACE_FLASH_MS = 2000;

/** The longest a press in the panel holds its redraws (bug-reports #33, A4-5) when its release is never heard: 1 s. */
export const PRESS_HOLD_MS = 1000;

/**
 * Why a face the results card names can't be shown in the view now, in words, or null when it can: one an edit took away
 * or gave its name to more than one face, or the part not shown. Pure.
 */
export function faceWhyNot(now: StudyNow | null, face: HeldFace): string | null {
  if (now === null) return `${face.label} can't be shown: the part isn't shown now.`;
  const at = now.found.get(pickKey(face));
  if (at === undefined) return `${face.label} isn't in the set-up now: run again to show it.`;
  if (at.status === "shared") return `${face.label} matches ${at.count} faces after the last edit, so it isn't shown on any of them.`;
  if (at.status !== "found") return `${face.label} isn't on the part after the last edit: ${at.why}.`;
  return null;
}

/** What a tap on a face does now: nothing, hold it, push it with one load, put it in a heat study's group (H4c), or (H5c) aim a load by the edge or face tapped. */
export type Picking = null | { kind: "held"; fixture: string } | { kind: "load"; load: string } | { kind: "heat"; group: string } | { kind: "aim"; load: string; by: AimBy };

/** Which kind of study the page shows: stress ("static") or heat (H4c, behind `?heat`). */
export type ShownKind = TestStudy["kind"];

/**
 * The kind each project's page last showed, by the project's dependency graph (it outlives an unmount, so an Undo's
 * remount shows the same kind; a project opened brings a fresh graph, so it starts from its own first study).
 */
const shownKinds = new WeakMap<object, ShownKind>();

/**
 * H5g3: on a phone, the set-up step open for each study (by id; null when the person closed them all), by the
 * project's dependency graph as `shownKinds`, so an Undo's remount keeps it. A study with none chosen opens its first
 * step not filled in (phone-steps.ts `firstOpen`).
 */
const openSteps = new WeakMap<object, Map<string, StepId | null>>();

/**
 * How each empty study's set-up is shown when the person chose it: "form" by Set it up myself, "guide" by going back to
 * "What is it for?"; by the project's graph as `openSteps`, so an Undo's remount keeps it.
 */
const setUpBy = new WeakMap<object, Map<string, "guide" | "form">>();

/** The guide's big arrow for "Which way is down when it's in use?". */
export const DOWN_OVERLAY = "testlab.down";

/** The overlays for a study on the body as it is now: its held faces (info) and each load's (warning), only the faces found. Pure. */
export function studyOverlays(study: Study, now: StudyNow): AnalysisOverlay[] {
  const marks = (faces: readonly HeldFace[], severity: OverlaySeverity) =>
    faces.flatMap((f) => {
      const at = now.found.get(pickKey(f));
      return at?.status === "found" ? [{ target: { face: at.face }, severity }] : [];
    });
  const held: AnalysisOverlay = { id: HELD_OVERLAY, label: "Held here", detail: "These faces are held fixed in place.", marks: study.fixtures.flatMap((f) => marks(f.faces, "info")) };
  const found = (faces: readonly HeldFace[]) => faces.flatMap((f) => {
    const at = now.found.get(pickKey(f));
    return at?.status === "found" ? [at.face] : [];
  });
  // H5c: each load's arrow at each of its faces, the way it pushes.
  return [
    held,
    ...study.loads.map((l, i): AnalysisOverlay => ({
      id: loadOverlay(l.id),
      label: `Load ${i + 1}`,
      detail: loadWords(l, study.fixtures.flatMap((f) => f.faces)),
      marks: marks(l.faces, "warning"),
      places: loadArrows(l, found(l.faces), { mesh: now.faces.mesh, found: now.found }, `Load ${i + 1}`),
    })),
  ];
}

/** A tap on face `index` of the body shown: the face as a study holds it, or why it can't be held, in words. Pure. */
export function pickedFace(now: StudyNow, index: number | null): HeldFace | { refused: string } {
  if (index === null) return { refused: "Tap a face of the body." };
  const ref: FaceReference | null | undefined = now.faces.faces[index];
  if (ref === undefined) return { refused: "That is not a face of this body." };
  if (ref === null) return { refused: `${now.faces.labels[index]}: it has no name of its own after the last edit, so a load on it could not follow the design. Pick another face.` };
  return { ref, label: now.faces.labels[index], ...(now.bodyAt ? { body: now.bodyAt(index) } : {}) };
}

/**
 * The short hint over the view while faces are picked (T5c5: on a phone the
 * Properties sheet is put away while picking, so its words can't be seen),
 * or null when nothing is being picked. Pure.
 */
export function pickHint(picking: Picking, study: TestStudy | null): string | null {
  if (picking === null || study === null) return null;
  if (picking.kind === "heat") return study.kind === "heat" ? heatPickHint(study, picking.group) : null;
  if (study.kind === "heat") return null;
  if (picking.kind === "held") return "Tap the faces to hold. Tap a held face to let it go.";
  const i = study.loads.findIndex((l) => l.id === picking.load);
  if (picking.kind === "aim") return i < 0 ? null : aimPickHint(picking.by, i);
  return i < 0 ? null : `Tap the faces Load ${i + 1} pushes. Tap a pushed face to let it go.`;
}

/** The page's mounting. */
export function mountTestLabPage(ctx: WorkspaceContext): MountedWorkspace {
  // The body borrowed from Design built now (faces, Run, a join): the view is quiet while Design rebuilds it, so its
  // kernel calls don't each wait behind a frame (quiet-lend.ts), and loud again before the test itself runs.
  const lends = quietLends(ctx.representations, (on) => ctx.viewport.setQuiet?.(on));
  const doc = ctx.toolbar.ownerDocument;
  /** The unit temperatures are shown and typed in (H5c2): the Settings choice the page wears; every temperature is kept in °C. */
  const temperatureUnit = () => currentTemperatureUnit(doc);
  let live = true;
  let awake = true;
  let reading = 0;
  let now: StudyNow | null = null;
  let refused: string | null = null;
  let picking: Picking = null;
  /**
   * H5f: a situation being answered (situations.ts), in memory only: the study it sets up, which step, the answers and
   * the last tap's words. While it is, `data()` is the saved data with the answers so far written in (so the view paints
   * them as a hand set-up's), and nothing is stored until Set it up, one undo step; Cancel stores nothing.
   */
  let guide: { sit: Situation; studyId: string; step: number; answers: Answers; note: string } | null = null;
  /** Change part pressed: every body is shown to click again, until one is picked or the part is kept. In memory only. */
  let changing = false;
  /** Another body picked for a study already set up: asked about first, since its faces and loads would go. */
  let asking: JoinedBody | null = null;
  /** Whether the bodies to click are being built, and whether the view shows them. */
  let gettingParts = false;
  let partsShown = false;
  /** A Run was refused for this set-up: every problem is spelt out until none is left. */
  let attempted = false;
  /** "More options" stays open across redraws. */
  let moreOpen = false;
  /** A load's arrow while it is dragged (H5c3): the load and the aim it would get if let go now, drawn but not stored. */
  let aimDrag: { load: string; aim: AngleAim } | null = null;
  /** H5g1: whether "Choose from a list" is open, kept across redraws (each row's tap redraws the panel) while mounted. */
  let faceListOpen = false;
  /**
   * H5g2 "Next face here": the last tap's face and the group it was for (`key`: the picking it was made under, or a
   * guide's step), so a tap on the same spot (ViewportPick.under) moves on from it; `words` say where the last step
   * left it, over the view, until the next plain tap.
   */
  let lastTap: { key: unknown; face: number | null; words: string | null } | null = null;
  /** H5j: the stress study's load case shown (by id; its first when this one is gone, after Undo), in memory only. */
  let shownCase: string | null = null;
  let note = "";
  /** Says a finished run's answer to a screen reader (@fission/ui announcer.ts): the status told its progress and then nothing. */
  const announce = announcer(doc);
  /**
   * The status's lines (or the guide's) as last drawn. The panel is made afresh on every redraw, so as a live region its
   * status was read out again each time ("Set up as …" on Run): only a line that wasn't there before is said (bug-reports #52).
   */
  let told: ReadonlySet<string> = new Set();
  const tellNew = (lines: readonly string[]) => {
    const now = lines.filter((l) => l !== "");
    const fresh = now.filter((l) => !told.has(l));
    told = new Set(now);
    if (fresh.length > 0) announce(fresh.join(" "));
  };
  let shownOverlays: string[] = [];
  let framedBody: string | null = null;
  /** `framedBody` while every body is shown to pick one. */
  const ALL_PARTS = "every part";
  /** Whether Run checked the study, as it is now, against the design on screen since this mount (a remount starts not run: nothing is saved). */
  let ran = false;
  /** The studies (by id) whose last Run's result a change to their set-up dropped: the state line says so until they run again. */
  const changedSince = new Set<string>();
  /**
   * A Run under way (11 Dec: shown as a progress bar): what it says now (`stage`, after `named`, the case or mesh it is
   * on), which of the TEST_STEPS steps of one test is running (`step`), and which test (`at`) of `runs` (a check of the
   * mesh runs up to two, Run all cases one a case).
   */
  let running: { stage: string; named: string; step: number; at: number; runs: number; cancelled: boolean } | null = null;
  /** The last Run's result for the study as set up now, in memory only; null when there is none. */
  let result: Result | null = null;
  /** H4h: the last Check the mesh, kept with the result it checked (shown only while that result is). */
  type KeptCheck = { of: Result; outcome: MeshCheck | { refused: string }; fine: Result | null } | null;
  let meshCheck: KeptCheck = null;
  /**
   * H5j2: the results of the load cases not shown (by case id), each with its Check the mesh and Fine choice, kept while
   * another case is shown; in memory only, and dropped with `result` by any change to the set-up (`store`).
   */
  const kept = new Map<string, { result: Result; meshCheck: KeptCheck; fineShownFor: Result | null }>();
  const dropKept = () => kept.clear();
  /**
   * H4j: the Run's result whose check's Fine run is shown in its place (Show Fine's result), or null for the Run's own.
   * Kept by the result it was for, so a new Run shows its own result.
   */
  let fineShownFor: Result | null = null;
  /** The check of the Run's result now, if one was made. */
  const checkNow = () => (meshCheck !== null && result !== null && meshCheck.of === result ? meshCheck : null);
  /** The result shown in the panel and the view: the Run's, or its check's Fine run (H4j). */
  const shownResult = (): Result | null => {
    const c = checkNow();
    return c !== null && c.fine !== null && fineShownFor === result ? c.fine : result;
  };
  /** The last heat Run's result for the heat study as set up now, in memory only (H4c). */
  let heatResult: HeatResult | null = null;
  /**
   * H4k: the last Check the mesh of a heat Run, kept with the result it checked (shown only while that result is); H4l:
   * with its Fine run as a result of its own when the Run wasn't Fine.
   */
  let heatCheck: { of: HeatResult; outcome: HeatCheck | { refused: string }; fine: HeatResult | null } | null = null;
  /** H4l: the heat Run's result whose check's Fine run is shown in its place, or null for the Run's own (as fineShownFor). */
  let heatFineShownFor: HeatResult | null = null;
  /** The check of the heat Run's result now, if one was made. */
  const heatCheckNow = () => (heatCheck !== null && heatResult !== null && heatCheck.of === heatResult ? heatCheck : null);
  /** The heat result shown in the panel and the view: the Run's, or its check's Fine run (H4l). */
  const shownHeat = (): HeatResult | null => {
    const c = heatCheckNow();
    return c !== null && c.fine !== null && heatFineShownFor === heatResult ? c.fine : heatResult;
  };
  let colourBy: ColourBy = "stress";
  /**
   * H5a: the probes tapped on the result shown (`of`, the answer they read); cleared when the view shows anything else
   * (a new Run, Show Fine's result, an edit, the set-up changed, the other kind, picking).
   */
  let probes: { of: object; list: Probe[] } | null = null;
  /** The last probe's number (counted since the page started, so a label keeps its number). */
  let probeCount = 0;
  /** The answer the view shows coloured now, with what a probe reads off it; null while it shows the part as it is. */
  const probedNow = (): { answer: Result["answer"] | HeatResult["answer"]; scale: number; reads: ProbeReads } | null => {
    // Reading a spot is one of the extras (pro.ts): without it a tap on the result does nothing, and nothing asks for one.
    if (!paidOpen() || !awake || picking !== null || choosingPart() || staleNow() || current() === null) return null;
    if (kind() === "heat") {
      const h = shownHeat();
      return h === null ? null : { answer: h.answer, scale: 0, reads: "heat" };
    }
    const r = shownResult();
    return r === null ? null : { answer: r.answer, scale: r.scale, reads: colourBy === "stress" ? "stress" : "bend" };
  };
  /** The probes of the result shown, read as the view is coloured now (none when it shows none). */
  const probesShown = () => {
    const now = probedNow();
    if (now === null || probes === null || probes.of !== now.answer) return [];
    return probes.list.map((p) => ({ probe: p, shown: probeShown(now.reads, now.answer, p, temperatureUnit()) }));
  };
  const clearProbe = (id: number) => {
    if (probes !== null) probes = { ...probes, list: probes.list.filter((p) => p.id !== id) };
    draw();
  };
  /** Puts each probe's label over its spot in the view (the viewport's pins); none when the view shows no result. */
  const pinProbes = () => {
    const now = probedNow();
    if (now === null || probes?.of !== now.answer) probes = null;
    ctx.viewport.showPins?.(probesShown().map(({ probe, shown }) => ({ id: `testlab-probe-${probe.id}`, world: probe.at, element: probeLabel(doc, shown, () => clearProbe(probe.id)) })));
  };
  /** The readings under the result, when one is shown in the view. */
  const probeList = (): HTMLElement[] =>
    probedNow() === null
      ? []
      : [
          probeSection(doc, probesShown().map((x) => x.shown), clearProbe, () => {
            probes = null;
            draw();
          }, kind() === "heat" ? HEAT_PROBE_HINT : colourBy === "stress" ? STRESS_PROBE_HINT : undefined),
        ];
  /** A tap on the result shown (no faces being picked): a probe at the spot tapped; a fourth lets the oldest go. */
  const tapProbe = (pick: ViewportPick) => {
    const now = probedNow();
    // The second tap of a double-tap is the same spot again; a tap off the part reads nothing.
    if (now === null || pick.double || pick.hit === undefined) return;
    const p = probeOn(now.answer as { points: number[]; triangles: number[]; displacement?: number[] }, now.scale, pick.hit, probeCount + 1);
    if (p === null) return;
    probeCount = p.id;
    probes = { of: now.answer, list: withProbe(probes?.of === now.answer ? probes.list : [], p) };
    draw();
  };
  /** The light on a face shown from the results card: its timer, until it goes out. */
  let flash: ReturnType<typeof setTimeout> | null = null;
  const flashOff = () => {
    if (flash === null) return;
    clearTimeout(flash);
    flash = null;
    ctx.viewport.showSelection(NO_HIGHLIGHT);
  };
  /** The bodies the study tests now (join.ts), from the last look-up; its body alone when it joins nothing. */
  let group: JoinGroup = { bodies: [], missing: [] };
  /** The Join chooser while open: whether All is ticked and the bodies ticked (by stable id). */
  let choosing: { all: boolean; ids: Set<string> } | null = null;
  /** The last check that the joined bodies make one part, for the design, bodies and faces it was made with (`key`). */
  let joinCheck: { key: string; done: boolean; problems: string[]; notes: string[] } | null = null;

  const saved = (): TestLabData => {
    try {
      return readTestLab(ctx.project.workspaces.simulate);
    } catch {
      return emptyTestLab(); // the shell's readData refuses such a file when it opens, so this is never one on screen
    }
  };
  /** TestLab's data as the page shows it: the saved data, with a situation's answers so far written in while one is answered (H5f). */
  const data = (): TestLabData => (guide === null ? saved() : situationDraft(saved(), guide.studyId, guide.sit, guide.answers));
  const store = (next: TestLabData, label: string) => {
    if (guide !== null) throw new Error("nothing is stored while a situation is answered"); // a page bug: Set it up stores, after the guide ends
    ctx.project.workspaces.simulate = next;
    // The set-up of the kind shown changed: what Run checked is not this one, and its result was for another set-up.
    const had = current();
    if (had !== null && (kind() === "heat" ? heatResult : result) !== null) changedSince.add(had.id);
    if (kind() === "heat") heatResult = null;
    else {
      ran = false;
      result = null;
      kept.clear(); // every case shares the holds and material, so any change can change any case's answer
    }
    ctx.projectChanged(label);
  };
  // The page shows the first stress study, or with `?heat` (H4c) the first heat study when heat is chosen.
  const stressStudy = (): Study | null => data().studies.find(isStress) ?? null;
  /**
   * H5j: the stress study as its shown load case is run (study.ts `caseStudy`): that case's loads only, so the set-up's
   * boxes, the view, Run and its file each see one case. Edits go to the whole study by id (a load's id is the study's).
   */
  const study = (): Study | null => {
    const s = stressStudy();
    return s === null ? null : caseStudy(s, shownCaseOf(s, shownCase)?.id ?? null);
  };
  /** H5j: the shown load case's name, or null for a study with one case. */
  const caseName = (): string | null => {
    const s = stressStudy();
    return s === null ? null : (shownCaseOf(s, shownCase)?.name ?? null);
  };
  const heatStudy = (): HeatStudy | null => data().studies.find((x): x is HeatStudy => x.kind === "heat") ?? null;
  /** The kind shown: heat only with the switch on; else what this project showed last, else its first study's kind. */
  const kind = (): ShownKind => (heatShown() ? (shownKinds.get(ctx.graph) ?? data().studies[0]?.kind ?? "static") : "static");
  /** The study shown now, of the kind shown. */
  const current = (): TestStudy | null => (kind() === "heat" ? heatStudy() : study());
  /** The part is being picked: none chosen yet, or Change part pressed. Never while a situation is answered. */
  const choosingPart = (): boolean => guide === null && listed.length > 0 && (changing || (current()?.body ?? null) === null);

  // The picking hint over the view (T5c5), as Design's Measure has.
  const viewHint = doc.createElement("p");
  viewHint.id = "testlab-view-hint"; // read by the e2e test
  viewHint.className = "testlab-view-hint";
  viewHint.hidden = true;
  viewHint.setAttribute("role", "status");
  ctx.viewport.element.append(viewHint);
  // UI review R3a: on a phone, Done beside the picking hint ends picking and brings the sheet back with the faces picked.
  // R2c: the sheet stays open while picking (the part is framed above it, R2b), so its own Done picking is in sight and
  // this chip shows only once the sheet has been put away by hand (its handle or the Properties pill) while picking.
  const viewDone = doc.createElement("button");
  viewDone.type = "button";
  viewDone.className = "testlab-view-done";
  viewDone.dataset.testlab = "view-done";
  viewDone.textContent = "Done";
  viewDone.hidden = true;
  viewDone.addEventListener("click", () => {
    // A situation's step that taps faces keeps on (its Next is in the sheet): the sheet comes back on the same step.
    if (picking !== null) {
      picking = null;
      draw();
    }
    reveal();
  });
  ctx.viewport.element.append(viewDone);
  const touchNow = () => doc.defaultView?.matchMedia?.("(pointer: coarse)").matches ?? false;
  const showViewHint = () => {
    const step = guide?.sit.steps[guide.step];
    const plain = !awake ? null : choosingPart() ? (sheetShut && phoneNow() && partsShown ? `${pickPartWords(touchNow())}.` : null) : step?.kind === "pick" ? `${step.ask} Tap a face again to let it go.` : guide !== null ? null : pickHint(picking, current());
    // H5g2: where the last "Next face here" left it, while still picking for the same group; on a touch screen the
    // hint says how to reach a face behind.
    const stepped = plain !== null && lastTap !== null && lastTap.words !== null && lastTap.key === tapKey() ? lastTap.words : null;
    const finger = touchNow();
    const words = stepped ?? (plain !== null && finger && picking?.kind !== "aim" ? `${plain} ${NEXT_FACE_HINT}` : plain);
    viewHint.hidden = words === null;
    viewHint.textContent = words ?? "";
    // On a phone the overlays' legend ("Held here") sits where the hint's pill would (theme.css, 112 px down), so the
    // hint goes just under it, however many lines it has; on a wide screen the hint is above it.
    const legend = ctx.viewport.element.querySelector<HTMLElement>(".overlay-legend");
    const phone = doc.defaultView?.matchMedia?.("(max-width: 640px)").matches ?? false;
    // With the sheet open the legend is down by the sheet instead (overlay-legend.css).
    const under = words !== null && phone && ctx.viewport.element.dataset.viewCover === undefined && legend !== null && !legend.hidden && legend.offsetHeight > 0;
    viewHint.style.top = under ? `${legend.offsetTop + legend.offsetHeight + 8}px` : "";
    viewDone.hidden = words === null || !phone || !pickingNow() || !sheetShut;
    viewDone.style.top = viewDone.hidden ? "" : `${viewHint.offsetTop + viewHint.offsetHeight + 8}px`;
  };

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // The bodies, in the browser.
  const list = el("section", "testlab-page testlab-bodies");
  list.setAttribute("aria-label", "Part to test");
  const bodiesHeading = el("h2", undefined, "Part to test");
  const bodies = el("ul", "testlab-page-bodies");
  bodies.setAttribute("role", "radiogroup");
  bodies.setAttribute("aria-label", "Part to test");
  list.append(bodiesHeading, bodies);
  ctx.browser.append(list);

  // The study, in the properties.
  const panel = el("section", "testlab-page");
  panel.dataset.saveEnters = ""; // Save takes the number still being typed (main.ts `enterTyped`)
  panel.setAttribute("aria-label", "TestLab study");
  ctx.properties.append(panel);

  const button = (text: string, data: string, run: () => void) => {
    const b = el("button", undefined, text);
    b.type = "button";
    b.dataset.testlab = data;
    b.addEventListener("click", run);
    return b;
  };

  /** A button for a thing seldom wanted: words alone until it is pointed at. */
  const quiet = (text: string, data: string, run: () => void) => {
    const b = button(text, data, run);
    b.classList.add("testlab-page-quiet");
    return b;
  };

  const option = (text: string, value: string, chosen: boolean) => {
    const o = el("option", undefined, text);
    o.value = value;
    o.selected = chosen;
    return o;
  };

  const faceList = (faces: readonly HeldFace[], remove: (f: HeldFace) => void) => {
    const ul = el("ul", "testlab-page-faces");
    for (const f of faces) {
      const where = now?.found.get(pickKey(f));
      const li = el("li", where?.status === "found" ? undefined : "testlab-page-lost");
      li.append(el("span", undefined, where?.status === "found" ? f.label : `${f.label} (${where?.status === "shared" ? "matches more than one face" : "lost"})`));
      const x = button("✕", "unpick", () => remove(f));
      x.setAttribute("aria-label", `Take ${f.label} off`);
      li.append(x);
      ul.append(li);
    }
    return ul;
  };

  /** Opens a phone's Properties sheet when it is shut (main.ts's "properties-reveal"; a wide screen's panel is always there).
   * The page's own window's Event, so a test's stand-in page takes it too (a Node Event threw there). */
  const reveal = () => {
    const PageEvent = (doc.defaultView as (Window & typeof globalThis) | null)?.CustomEvent ?? CustomEvent;
    const asked: { opened?: boolean; phone?: boolean } = {};
    panel.dispatchEvent(new PageEvent("properties-reveal", { bubbles: true, detail: asked }));
    if (asked.opened === true) openedSheet = true;
  };
  /** App hunt 22 Dec (A6-1): TestLab opened the phone's sheet itself (main.ts says so in the reveal's detail), so leaving
   * TestLab puts it away again; else the sheet, no longer lifted, covers the view's bottom bar in the next workspace. */
  let openedSheet = false;
  /** Asks the shell to put away the sheet TestLab opened ("properties-conceal", main.ts), once, while it is still open. */
  const concealOwnSheet = () => {
    const was = openedSheet;
    openedSheet = false;
    if (!was || sheetShut) return;
    const PageEvent = (doc.defaultView as (Window & typeof globalThis) | null)?.Event ?? Event;
    panel.dispatchEvent(new PageEvent("properties-conceal", { bubbles: true }));
  };
  /** Picking faces now: for a hold, a load, an aim or a heat group, or a situation's step that taps faces (H5f). */
  const pickingNow = () => picking !== null || guide?.sit.steps[guide.step]?.kind === "pick";
  /**
   * UI review R2c (Ben, 12 Dec: "should TestLab's phone sheet stay open while you tap faces to pick them?" "yes"): picking
   * never puts the sheet away. The view frames the part in the room above an open sheet (R2b), so its faces are tapped
   * there while the step, its list of faces and its Done picking stay in sight. `sheetShut`: the shell's sheet is shut
   * (its handle or the Properties pill), as main.ts says on the slot ("properties-sheet"); the view's Done chip shows then.
   */
  let sheetShut = ctx.properties.parentElement?.dataset.properties === "closed";
  /** What picking was last brought into sight for (the kind and its target, or the guide's step), so it is once. */
  let pickShown: string | null = null;
  /**
   * After each draw on a phone: picking just begun brings its own Done picking (a load's direction: Cancel; a guide's
   * step: Next) into sight in the open sheet, scrolled no further than needed (after a newly opened step's own scroll),
   * so the way out of picking is never below the sheet's edge while the part is tapped above it.
   */
  const pickInSight = () => {
    const key = !awake || !phoneNow() || !pickingNow() ? null : guide !== null ? `guide/${guide.step}` : JSON.stringify(picking);
    if (key === pickShown) return;
    pickShown = key;
    if (key === null) return;
    queueMicrotask(() => panel.querySelector<HTMLElement>('[data-testlab^="pick-"][aria-pressed="true"], [data-testlab="aim-cancel"], [data-testlab="guide-next"], [data-testlab="guide-finish"]')?.scrollIntoView?.({ block: "nearest" }));
  };

  /**
   * The results card's face names (Ben, 19 Nov): a tap turns the view square onto that face, framed round it (the shared
   * viewport's lookAtFace, gliding there), and lights it for FACE_FLASH_MS. A phone's Properties sheet stays open: the
   * view frames the face in the room above it (UI review R2b). A face the design no longer has says why instead (faceWhyNot).
   */
  const showFace = (face: number) => {
    if (!awake) return;
    if (flash !== null) clearTimeout(flash);
    ctx.viewport.showSelection({ body: false, faces: [face], edges: [] });
    if (!ctx.viewport.lookAtFace?.(face)) ctx.viewport.fitSelection();
    flash = setTimeout(() => {
      flash = null;
      if (awake) ctx.viewport.showSelection(NO_HIGHLIGHT);
    }, FACE_FLASH_MS);
  };
  const faceButtons: FaceButtons = {
    whyNot: (f) => faceWhyNot(now, f),
    show: (f) => {
      const at = now?.found.get(pickKey(f));
      if (at?.status === "found") showFace(at.face);
    },
  };

  /**
   * H5g1: "Choose from a list" under the group whose faces are being picked: every face of the part, each row doing
   * what a tap on that face does (the same pick, so the same edit, words and undo step), and Show turning the view to
   * it. Null with no part looked up.
   */
  const faceListFor = (picked: readonly HeldFace[]): HTMLElement | null => {
    const n = now;
    if (n === null) return null;
    const whyNot = (i: number) => {
      const r = pickedFace(n, i);
      return "refused" in r ? r.refused : null;
    };
    return faceListSection(doc, {
      choices: faceChoices(n.faces, picked.filter((f) => n.found.get(pickKey(f))?.status === "found"), whyNot),
      open: faceListOpen,
      toggle: (open) => void (faceListOpen = open),
      tap: (face) => onPick({ face, shift: false }),
      show: showFace,
    });
  };

  /**
   * The heat card's Show buttons (H4f): the view turns to the red (hottest) or violet (coldest) dot, seen from outside
   * there (the shared viewport's lookAtPlace, gliding), framed above a phone's sheet, which stays open (R2b). A view with
   * no lookAtPlace (a stand-in) frames the whole part instead.
   */
  const showHeatPlace = (which: "hottest" | "coldest") => {
    const r = shownHeat();
    if (!awake || r === null || viewShows !== r) return;
    if (!ctx.viewport.lookAtPlace?.(heatPlace(r, which))) ctx.viewport.fit();
  };

  /**
   * The away line's Show button (H4j): the view turns to the amber dot, the spot drawn where the bent part shown has it
   * (the shared viewport's lookAtPlace, gliding), framed above a phone's sheet, which stays open (R2b). A view with no
   * lookAtPlace frames the whole part instead.
   */
  const showAwaySpot = (at: [number, number, number]) => {
    const r = shownResult();
    if (!awake || r === null || viewShows !== r) return;
    if (!ctx.viewport.lookAtPlace?.(drawnAt(r, at))) ctx.viewport.fit();
  };

  const pickButton = (on: boolean, text: string, data: string, set: () => void) => {
    const b = button(on ? "Done picking" : text, data, () => {
      if (on) picking = null;
      else {
        set(); // the view shows the part as it is, not bent, while picking (paintStress); the result is back after, unless a pick changed the set-up (store)
      }
      draw();
    });
    b.setAttribute("aria-pressed", String(on));
    return b;
  };

  const loadRow = (s: Study, l: Load, i: number) => {
    const row = el("fieldset", "testlab-page-load");
    row.dataset.load = l.id;
    row.append(el("legend", undefined, `Load ${i + 1}`));
    // A text box read as a plain number (A4-3): "1,5" is 1.5, "5 kg" is refused in words, never read as 5.
    const amount = numberBox(doc, { name: "amount", value: l.amount, label: `Load ${i + 1} amount`, change: (x) => change({ amount: x }), refuse: (words) => say(words) });
    const unit = el("select", "dark-select");
    unit.name = "unit";
    unit.setAttribute("aria-label", `Load ${i + 1} unit`);
    for (const u of UNITS) unit.append(option(UNIT_WORDS[u], u, u === l.unit));
    const aiming = picking?.kind === "aim" && picking.load === l.id ? picking.by : null;
    const { select: direction, below } = aimControls(doc, l, {
      index: i,
      set: (d) => change({ direction: d }),
      refuse: (words) => say(words),
      pick: (by) => {
        picking = by === null ? null : { kind: "aim", load: l.id, by };
        draw();
        void show(false);
      },
      picking: aiming,
      held: s.fixtures.flatMap((f) => f.faces),
      now,
    });
    function say(words: string) {
      note = words;
      draw();
    }
    function change(c: Partial<Pick<Load, "amount" | "unit" | "direction">>) {
      const r = setLoad(data(), s.id, l.id, c);
      if ("refused" in r) {
        note = r.refused;
        draw();
        return;
      }
      note = "";
      store(r.data, `Change Load ${i + 1}`);
      draw();
      void show(false); // a direction may follow other faces now (H5c): looked up again, and its arrow drawn
    }
    unit.addEventListener("change", () => change({ unit: unit.value as LoadUnit }));
    const values = el("div", "testlab-page-values");
    values.append(amount, unit, direction);
    const on = picking?.kind === "load" && picking.load === l.id;
    row.append(
      values,
      ...below,
      el("p", "testlab-page-words", loadWords(l, s.fixtures.flatMap((f) => f.faces))),
      l.faces.length === 0
        ? needLine(doc, `Load ${i + 1} is on no face yet: pick the faces it pushes.`)
        : faceList(l.faces, (f) => {
            store(togglePushed(data(), s.id, l.id, f), `Take ${f.label} off Load ${i + 1}`);
            void show(false);
          }),
      pickButton(on, "Pick faces to push", "pick-load", () => (picking = { kind: "load", load: l.id })),
      ...(on ? [faceListFor(l.faces)].filter((x) => x !== null) : []),
      quiet("Remove load", "remove-load", () => {
        if (picking?.kind === "load" && picking.load === l.id) picking = null;
        store(removeLoad(data(), s.id, l.id), `Remove Load ${i + 1}`);
        void show(false);
      }),
    );
    return row;
  };

  /** What the part is made of: one choice from the materials library, with the numbers TestLab will use and where each came from. */
  const materialSection = (s: Study) => {
    const box = el("section", "testlab-page-material");
    box.append(el("h3", undefined, "Material"));
    const choice = el("select", "dark-select");
    choice.name = "material";
    choice.setAttribute("aria-label", "Material");
    if (s.material === null) choice.append(option("Choose a material", "", true));
    const materials = testMaterials();
    choice.append(...groupedOptions(doc, materials, s.material));
    choice.value = s.material ?? ""; // said again once the options are in: a DOM may keep an older choice's index otherwise
    choice.addEventListener("change", () => {
      const m = materials.find((x) => x.id === choice.value);
      if (!m) return;
      store(setMaterial(data(), s.id, m.id), `Make it of ${m.name}`);
      draw();
    });
    box.append(choice);
    const chosen = materials.find((x) => x.id === s.material);
    const m = chosen?.mechanical;
    if (chosen && m) {
      // UI review R3f: the numbers in one line; which way a print's are, the material's notes and their sources fold
      // away under "More about", so the material never pushes Held here down off a phone's sheet.
      box.append(el("p", "testlab-page-words", materialWords(m)));
      const more = el("details", "fold testlab-page-sources testlab-page-more");
      more.append(el("summary", undefined, `More about ${chosen.name}`));
      const layers = layerWords(m);
      if (layers !== null) more.append(el("p", undefined, layers));
      for (const n of m.notes) more.append(el("p", undefined, n));
      more.append(el("p", "testlab-page-source-head", "Where these numbers come from:"));
      for (const line of sourceLines(m)) more.append(el("p", "testlab-page-source", line));
      box.append(more);
    }
    return box;
  };

  /** The mesh, under More options as "Detail" (H4g): Coarse, Normal (the kernel's own size) or Fine, as the heat study's; heat-mesh.ts sizes it from the part at Run. */
  const meshSection = (s: Study) => {
    const box = el("section", "testlab-mesh testlab-page-mesh");
    const choice = el("select", "dark-select");
    choice.name = "mesh";
    choice.id = "testlab-detail";
    const label = el("label", undefined, "Detail");
    label.htmlFor = choice.id;
    for (const m of HEAT_MESHES) choice.append(option(m === "coarse" ? "Coarse" : m === "fine" ? choiceName("Fine", true) : "Normal", m, m === s.mesh));
    choice.value = s.mesh;
    choice.addEventListener("change", () => {
      const to = HEAT_MESHES.find((m) => m === choice.value);
      if (!to) return;
      store(setMesh(data(), s.id, to), `Detail: ${to}`);
      draw();
    });
    box.append(label, choice, el("p", "testlab-page-words", stressMeshWords(s.mesh)));
    return box;
  };

  /** Strength or Heat (H4c, with `?heat`): which kind of study the page shows; heat's first choice makes its study, one undo step. */
  const kindChooser = () => {
    const box = el("div", "testlab-heat testlab-heat-kind");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "What to test");
    for (const [k, text] of [
      ["static", "Strength"],
      ["heat", choiceName("Heat", true)],
    ] as const) {
      const b = button(text, `kind-${k}`, () => chooseKind(k));
      b.setAttribute("aria-pressed", String(kind() === k));
      b.classList.add("testlab-heat-kind-button");
      box.append(b);
    }
    return box;
  };
  const chooseKind = (k: ShownKind) => {
    if (kind() === k) return;
    shownKinds.set(ctx.graph, k);
    picking = null;
    guide = null;
    stopChoosing();
    choosing = null;
    note = "";
    if (k === "heat" && heatStudy() === null) {
      // Already set up: the stress study's body, or the only body Design shows.
      const only = listed.length === 1 && listed[0].ref ? { ref: listed[0].ref, label: listed[0].label } : null;
      store(addHeatStudy(data(), study()?.body ?? only).data, "Add heat study");
    }
    void show(true);
  };

  /** The extras that stop Run on the whole study shown (all its load cases), when they come with a paid plan this person doesn't have (pro.ts). */
  const lockedNow = (): Extra[] => lockedIn(kind() === "heat" ? heatStudy() : stressStudy());
  /** What stops Run for want of a plan and what is free beside it, just above Run; none while nothing does. */
  const planNote = (): HTMLElement[] => {
    const box = extrasNote(doc, lockedNow());
    if (box === null) return [];
    box.id = "testlab-run-pro";
    return [box];
  };
  /** Run pressed on a study with a locked extra: nothing runs, and the status says where the reason is. */
  const stoppedByPlan = (): boolean => {
    if (lockedNow().length === 0) return false;
    note = "Not run: part of this set-up comes with Pro. What is free is said above Run.";
    told = new Set(); // a second Run that is refused says so again
    draw();
    return true;
  };
  /** The result Check the mesh was last asked of while it comes with a plan this person doesn't have: the note about it stays under that result. */
  let checkAskedOf: object | null = null;
  const checkStoppedByPlan = (of: object): boolean => {
    if (paidOpen()) return false;
    checkAskedOf = of;
    note = "Not checked: Check the mesh comes with Pro.";
    told = new Set();
    draw();
    return true;
  };
  const checkNote = (of: object): HTMLElement[] => {
    const box = checkAskedOf !== of || paidOpen() ? null : extrasNote(doc, ["mesh-check"]);
    return box === null ? [] : [box];
  };

  /**
   * The status (what happened, then each thing to fix: `words`), and the state line with Run or the progress with Cancel
   * (`run`; drawState first). On a phone (H5g3) `run` is the Run step's and the words stay in sight under the steps.
   */
  const statusAndRun = (s: TestStudy | null, problems: readonly string[], notes: readonly string[], needs: readonly Need[]): { words: HTMLElement; run: HTMLElement[] } => {
    const words = el("div", "testlab-page-status");
    // What happened on its own line, then each thing to fix on a line of its own below it (SL #820 D-6); the spaces
    // between keep the words apart for a screen reader and for anything reading the whole status.
    const how = picking ? "Tap faces of the body to pick them; tap a picked face to let it go." : ""; // the hint over the view shows it, so here it is a screen reader's
    const seen = [note, ...notes].filter((x) => x !== "").join(" ");
    const lines = [note, how, ...notes].filter((x) => x !== "");
    tellNew([...lines, ...problems]);
    const first = lines.join(" ");
    if (first !== "") {
      const p = el("p", seen === "" ? "said" : undefined, note);
      if (how !== "") p.append(note === "" ? "" : " ", el("span", "said", how));
      const rest = notes.filter((x) => x !== "").join(" ");
      if (rest !== "") p.append(p.textContent === "" ? "" : " ", rest);
      words.append(p);
    }
    // What isn't set up yet is said by its own part, so here it is only for a screen reader until a Run was refused for
    // it; anything wrong (a face an edit took away) is said at once.
    if (problems.length === 0) attempted = false;
    const later = new Set(attempted ? [] : needs.map((n) => n.problem));
    const calm = problems.every((p) => later.has(p));
    words.dataset.calm = String(seen === "" && calm);
    if (problems.length > 0) {
      if (first !== "") words.append(" ");
      const list = el("ul", calm ? "testlab-page-problems said" : "testlab-page-problems");
      list.id = "testlab-run-problems";
      problems.forEach((p, i) => list.append(...(i > 0 ? [" "] : []), el("li", later.has(p) ? "said" : undefined, p)));
      words.append(list);
    }
    const run = button("Run", "run", () => void keepFocus("run", runStudy));
    run.classList.add("testlab-page-run");
    run.disabled = s === null || s.body === null || running !== null;
    // Off, but pressed it still answers, with every problem spelt out; a screen reader hears them on the button itself.
    const off = runOffWords(needs, problems.length);
    const offLine = off === null ? [] : [el("p", "testlab-page-run-off", off)];
    if (off !== null) {
      run.setAttribute("aria-disabled", "true");
      run.setAttribute("aria-describedby", "testlab-run-problems");
    }
    // A set-up with an extra this person's plan doesn't have: Run looks off too, and pressed it says why.
    const pro = planNote();
    if (pro.length > 0) {
      run.setAttribute("aria-disabled", "true");
      run.setAttribute("aria-describedby", off === null ? pro[0].id : `testlab-run-problems ${pro[0].id}`);
    }
    runOff = off !== null || pro.length > 0;
    drawState();
    // H5j2: a stress study with load cases runs them all too, one after another.
    const all = kind() !== "heat" && stressStudy()?.cases !== undefined ? [button("Run all cases", "run-all", () => void keepFocus("run-all", runAllCases))] : [];
    for (const b of all) {
      b.disabled = run.disabled;
      if (off !== null || pro.length > 0) b.setAttribute("aria-disabled", "true");
    }
    if (!running) return { words, run: [...pro, stateLine, run, ...all, ...offLine] };
    bar.resume(); // back in the page: its clock goes on
    // While it works the bar stands alone: "Not run yet" or "Up to date" over it said nothing true of the run.
    return { words, run: [bar.element] };
  };

  /**
   * Where Run goes: in its own part or step, or, once the last result is old (the design or the set-up changed since),
   * at the panel's bottom edge with what happened beside it, in sight wherever the panel is scrolled to: Run was a
   * screen away from the box just changed, and the colours went without a word.
   */
  const placeRun = (run: HTMLElement[], upToDate: boolean): { atRun: HTMLElement[]; again: HTMLElement[] } => {
    // Ready and not run yet, on a wide window: in sight too, since the filled-in set-up is taller than the panel.
    const ready = !phoneNow() && !runOff && running === null && !upToDate;
    if (stateLine.dataset.stale !== "true" && stateLine.dataset.changed !== "true" && !ready) return { atRun: run, again: [] };
    const box = el("div", "testlab-run-again");
    box.append(...run);
    return { atRun: [], again: [box] };
  };

  /** Whether Run is off now (something is missing or wrong). */
  let runOff = false;

  /** H5g3: whether the screen is a phone's now, where the set-up is shown as numbered steps. */
  const phoneQuery = doc.defaultView?.matchMedia?.(PHONE_QUERY) ?? null;
  const phoneNow = () => phoneQuery?.matches ?? false;
  /** H5g3: the study and step last brought into sight (`${study}/${step}`), so it is scrolled to only when it changes. */
  let scrolledTo: string | null = null;
  const stepsOf = (): Map<string, StepId | null> => {
    let m = openSteps.get(ctx.graph);
    if (m === undefined) openSteps.set(ctx.graph, (m = new Map()));
    return m;
  };
  /**
   * H5g3: the study's set-up as numbered steps, one open: the step picking is for while picking, else the one chosen,
   * else the first not filled in. Opening another step ends picking (its faces were the step's left).
   */
  const phoneSteps = (s: TestStudy, steps: readonly PhoneStep[]): HTMLElement => {
    const kept = stepsOf();
    // Chosen once and kept: a step filled in doesn't close under the finger (a material chosen, a face held).
    if (!kept.has(s.id)) kept.set(s.id, firstOpen(steps));
    const open = pickingStep(picking?.kind ?? null) ?? kept.get(s.id)!;
    // A step newly open is brought to the top of the sheet (the sheet keeps its scroll through a redraw otherwise, so
    // Next or a heading low down left the opened step's boxes below the sheet's edge); once drawn, so typing never jumps.
    const at = `${s.id}/${open}`;
    if (open !== null && at !== scrolledTo) queueMicrotask(() => panel.querySelector(`.testlab-steps > li[data-step="${open}"]`)?.scrollIntoView?.({ block: "start" }));
    scrolledTo = open === null ? null : at;
    return phoneStepsSection(doc, steps, {
      open,
      choose: (id) => {
        kept.set(s.id, id);
        if (picking !== null && pickingStep(picking.kind) !== id) picking = null;
        draw();
        void show(false); // the view shows what is picked, and nothing is waiting for a tap now
      },
    });
  };
  /**
   * H5g3: on a phone, TestLab's Properties sheet ends just above the view's bottom bar (the shell's sheet would cover it),
   * by its slot's inline bottom while TestLab is on screen; given back to the shell on a wide screen, sleep and unmount.
   */
  const liftSheet = () => {
    const slot = ctx.properties;
    // UI review R2: while TestLab is on a phone's screen its sheet stays open when the view is pressed (to turn the part,
    // or a tap beside it), as main.ts reads this mark; the handle, the Properties pill and picking still put it away.
    if (live && awake && phoneNow()) slot.dataset.sheetStays = "true";
    else delete slot.dataset.sheetStays;
    const bar = ctx.viewport.element.querySelector<HTMLElement>(".view-controls");
    const room = slot.parentElement; // the workspace the sheet is laid out in (its box is there while the sheet is shut too)
    if (!live || !awake || !phoneNow() || bar === null || room === null) return void slot.style.removeProperty("bottom");
    const b = bar.getBoundingClientRect();
    const px = sheetBottom(room.getBoundingClientRect().bottom, b.top, b.height);
    if (px === 0) slot.style.removeProperty("bottom");
    else slot.style.bottom = `${px}px`;
  };
  /** H5g3: the Run step's line: working, what is left to set up, or whether the last run is up to date. */
  const runSummary = (problems: readonly string[], done: boolean): string => {
    if (running) return "Working…";
    if (stateLine.dataset.stale === "true") return "Out of date: run it again";
    if (done) return "Up to date";
    if (lockedNow().length > 0) return "Part of this comes with Pro";
    return problems.length === 0 ? "Ready to run" : `${problems.length.toLocaleString("en")} ${problems.length === 1 ? "thing" : "things"} to set up first`;
  };

  /** What stops a heat study's Run that the page knows of: the look-up's refusal, then heat-study.ts's with the join's (H4d) as for stress. */
  const heatReady = (s: HeatStudy): string[] => (refused !== null ? [refused] : [...heatProblems(s, [...group.missing, ...joinProblems(s), ...(now?.lost ?? [])]), ...(now === null || group.bodies.length > 1 ? [] : othersProblems(s, now))]);

  /** The heat study's page (H4c): its set-up's boxes (heat-panel.ts), Run, and its result (heat-results.ts). */
  const drawHeat = () => {
    const picked = heatStudy();
    const s = picked && namedAsNow(picked, now);
    panel.replaceChildren();
    if (s === null || s.body === null) return drawNoPart();
    const problems = heatReady(s);
    const needs = refused !== null ? [] : heatNeeds(s);
    const joinNotes = joinCheck !== null && joinCheck.key === joinKey(s) ? joinCheck.notes : [];
    const shared = now === null || group.bodies.length > 1 ? null : sharedHoldWords(s, now);
    panel.append(...topOf(s));
    const status = statusAndRun(s, problems, shared === null ? joinNotes : [...joinNotes, shared], needs);
    // Said before the first question, so nobody answers them all to find Run locked.
    if (guided(s)) panel.append(...planNote(), chooser(s), status.words);
    else {
      const setUp = (): HTMLElement[] =>
        heatSetUpSection(doc, s, {
          picking: picking?.kind === "heat" ? picking.group : null,
          faceList: faceListFor,
          pick: (id) => {
            picking = id === null ? null : { kind: "heat", group: id };
            draw();
          },
          edit: (label, change) => {
            const r = editHeatStudy(data(), s.id, change);
            if ("refused" in r) {
              note = r.refused;
              draw();
              return;
            }
            note = "";
            store(r.data, label);
            void show(false);
          },
          add: (k) => {
            const r = addHeatGroup(data(), s.id, k);
            note = "";
            if (k === "others") {
              // A rule, not a list (H5b): nothing to tap, so it is drawn on the part at once.
              store(r.data, "Cool every other face");
              return void show(false);
            }
            picking = { kind: "heat", group: r.id };
            store(r.data, k === "held" ? "Add a hold" : k === "heater" ? "Add heat" : "Add cooling");
            draw();
          },
          remove: (id, label) => {
            if (picking?.kind === "heat" && picking.group === id) picking = null;
            store(removeHeatStudyGroup(data(), s.id, id), label);
            void show(false);
          },
          material: (id, name) => {
            const r = editHeatStudy(data(), s.id, (st) => setHeatMaterial(st, id));
            if ("data" in r) store(r.data, `Make it of ${name}`);
            draw();
          },
          faceStatus: (f) => {
            const at = now?.found.get(pickKey(f));
            return at?.status === "found" ? "found" : at?.status === "shared" ? "shared" : "lost";
          },
          // Side by side, before a join, the count would be the bodies' and not the joined part's: not said then.
          othersCount: now === null || group.bodies.length > 1 ? null : othersIndices(s, now).length,
          temperature: temperatureUnit(),
        });
      const upToDate = heatResult !== null && stateLine.dataset.stale !== "true";
      const { atRun, again } = placeRun(status.run, upToDate);
      panel.append(...backToGuide(s));
      if (!phoneNow()) {
        const [made, groups, detail] = setUp();
        panel.append(...form([["made", made], ["heat", groups], ["run", runPart(s.mesh, detail, [status.words, ...atRun])]], needs, upToDate), ...heatResultParts(s), ...again);
      } else {
        // H5g3: one box of the set-up a step (heatSetUpSection's three, in its order; the mesh under Run's More options), Run the last.
        const box = (i: number) => () => [setUp()[i]];
        const groups = s.held.length + s.heated.length + s.cooled.length;
        const steps: PhoneStep[] = [
          { id: "made", summary: madeSummary(heatMaterials().find((m) => m.id === s.material)?.name ?? null), done: s.material !== null, body: box(0) },
          { id: "heat", summary: heatSummary(s.held.length, s.heated.length, s.cooled.length), done: groups > 0, body: box(1) },
          { id: "run", summary: runSummary(problems, heatResult !== null), done: upToDate, body: () => [runPart(s.mesh, setUp()[2], atRun)] },
        ];
        if (steps.map((x) => x.id).join() !== HEAT_STEPS.join()) throw new Error("the heat steps are out of order"); // a page bug
        // The status under the steps, so what a tap did is said whichever step is open; the result under it, in sight
        // whichever step is open too.
        panel.append(phoneSteps(s, steps), status.words, ...heatResultParts(s), ...again);
      }
    }
    drawnPanel();
  };

  /** The heat result's section and its readings, or the note under the set-up when none is shown (after the status). */
  const heatResultParts = (s: HeatStudy | null): HTMLElement[] => {
    const shownH = shownHeat();
    if (heatResult && shownH && s !== null) {
      const stale = stateLine.dataset.stale === "true";
      const section = heatResultSection(doc, shownH, stale, temperatureUnit(), showHeatPlace);
      // H4k: Check the mesh under the heat result, as under a stress one; H4l: with Show Fine's result.
      const made = heatCheckNow();
      const ui: HeatCheckUi = { outcome: made?.outcome ?? null, busy: running !== null, stale, start: () => void checkHeatMesh(), temperature: temperatureUnit() };
      if (made?.fine) {
        const run = heatResult;
        ui.fine = { shown: shownH === run ? "run" : "fine", toggle: () => ((heatFineShownFor = heatFineShownFor === run ? null : run), draw()) };
      }
      section.append(heatCheckSection(doc, ui));
      return [section, ...checkNote(heatResult), ...probeList()]; // the readings after the result's own section, as for stress
    }
    return [el("p", "testlab-page-note", "A simulation of the part once it has warmed up fully: it doesn't say how long that takes.")];
  };

  /** Said at the start, before any question: Run can't test a part with round faces yet (it said so only after the whole set-up). */
  const roundNote = (label: string): HTMLElement[] => (now !== null && hasRoundFaces(now.faces.mesh) ? [el("p", "testlab-page-note testlab-page-round", roundFacesWords(group.bodies.length > 1 ? "This part" : label))] : []);

  /** The study's name for people: what it tests, and the load case shown when there are several. */
  const title = (): HTMLElement => el("h2", undefined, kind() === "heat" ? "Heat test" : caseName() === null ? "Strength test" : `Strength test: ${caseName()}`);
  /** The top of the panel over a study of a part: Strength or Heat, the title, the part with Change part, and what a join or a round face means. */
  const topOf = (s: TestStudy): HTMLElement[] => {
    const joined = group.bodies.length > 1;
    const line = el("div", "testlab-part");
    line.append(el("p", "testlab-page-body", joined ? joinWords(group, s.joined === "all") : `Testing ${s.body!.label}`));
    if (testable().some((b) => b.ref.id !== s.body!.ref.id)) {
      const change = quiet("Change part", "change-part", () => {
        stopChoosing();
        changing = true;
        picking = null;
        choosing = null;
        note = "";
        void show(true);
      });
      change.disabled = running !== null;
      line.append(change);
    }
    return [
      ...(heatShown() ? [kindChooser()] : []),
      title(),
      line,
      ...(joined ? [isStress(s) ? el("p", "testlab-page-words testlab-stress-joined", JOINED_STRESS) : el("p", "testlab-page-words testlab-heat-joined", JOINED_HEAT)] : []),
      ...(isStress(s) ? roundNote(s.body!.label) : []),
    ];
  };
  /** The form's parts, numbered, the first not done marked as the next (form-parts.ts). */
  const form = (parts: readonly (readonly [StepId, HTMLElement])[], needs: readonly Need[], ran: boolean): HTMLElement[] => {
    const next = needs[0]?.part ?? "run";
    return parts.map(([id, box], i) => formPart(doc, box, { id, number: i + 1, done: id === "run" ? ran : !needs.some((n) => n.part === id), next: id === next && !ran }));
  };
  /** The Run part: More options with the mesh, then `rest` (what stands in its way, the state and Run). */
  const runPart = (mesh: MeshSize, detail: HTMLElement, rest: readonly HTMLElement[]): HTMLElement => {
    const box = el("section", "testlab-page-running");
    box.append(moreOptions(doc, mesh, moreOpen, (open) => void (moreOpen = open), [detail]), ...rest);
    return box;
  };

  const setUpChoices = (): Map<string, "guide" | "form"> => {
    let m = setUpBy.get(ctx.graph);
    if (m === undefined) setUpBy.set(ctx.graph, (m = new Map()));
    return m;
  };
  /** Whether an empty study shows "What is it for?" (H5f) in place of the form: until Set it up myself, or a material chosen by hand. The whole study: one with load cases is set up, even with none of its loads shown. */
  const guided = (s: TestStudy): boolean => isEmptyStudy(anyStudyOf(data(), s.id)) && (setUpChoices().get(s.id) ?? (s.material === null ? "guide" : "form")) === "guide";
  const chooseSetUp = (s: TestStudy, by: "guide" | "form") => {
    setUpChoices().set(s.id, by);
    // H5g3: the steps come in the chooser's place, so the open step is brought into sight again.
    scrolledTo = null;
    picking = null;
    note = "";
    draw();
  };
  const chooser = (s: TestStudy): HTMLElement => situationChooser(doc, s.kind, { start: (id) => startGuide(s, id), skip: () => chooseSetUp(s, "form") });
  /** The small way back to "What is it for?" from the form, while nothing is set up yet. */
  const backToGuide = (s: TestStudy): HTMLElement[] => (isEmptyStudy(anyStudyOf(data(), s.id)) ? [quiet(GUIDE_ME, "situation-open", () => chooseSetUp(s, "guide"))] : []);

  /** Ends the picking of a part (chosen, kept, or the page doing something else). */
  const stopChoosing = () => {
    changing = false;
    asking = null;
    attempted = false;
    parts.dark();
  };
  /** The view and list of bodies to pick the part from (part-pick.ts). */
  const parts = new PartPicker(ctx.viewport, { choose: (b) => choosePart(b), lit: (id) => litRow(id) });
  /** A body clicked in the view, or its row pressed: the part to test, asked about first when a set-up would go with it. */
  const choosePart = (body: JoinedBody) => {
    if (guide !== null || running !== null) return draw();
    const s = current();
    const joined = s?.joined !== undefined && group.bodies.length > 1;
    if (s !== null && s.body !== null) {
      if (!joined && s.body.ref.id === body.ref.id) return keepPart();
      // A body already in the join is kept with its picks (those on the others are taken off, said in words).
      if (joined && group.bodies.some((b) => b.ref.id === body.ref.id)) {
        stopChoosing();
        return finishUnjoin(body);
      }
      if (lostByChange(anyStudyOf(data(), s.id)) !== null) {
        asking = body;
        parts.dark();
        draw();
        return reveal(); // on a phone the list is a sheet of its own: the question is in the other
      }
    }
    testPart(body);
  };
  const testPart = (body: JoinedBody) => {
    stopChoosing();
    const d = data();
    picking = null;
    choosing = null;
    note = "";
    const first = kind() === "heat" ? heatStudy() : d.studies.find(isStress);
    store(first ? chooseBody(d, first.id, body) : kind() === "heat" ? addHeatStudy(d, body).data : addStudy(d, body).data, `Test ${body.label}`);
    void show(true);
  };
  /** The part as it was: Keep Body 2, or the same body clicked again. */
  const keepPart = () => {
    const back = changing;
    stopChoosing();
    if (back) void show(true);
    else draw();
  };

  /** The panel with no part chosen, or while it is being changed: what to click, and nothing else to do yet. */
  const drawNoPart = () => {
    const s = current();
    panel.replaceChildren(...(heatShown() ? [kindChooser()] : []), title());
    const box = el("div", "testlab-part testlab-part-pick");
    const words = listed.length === 0 ? ["Nothing to test yet: make a part in DesignLab first."] : gettingParts ? [GETTING_PARTS] : partsShown ? [pickPartWords(touchNow()), phoneNow() ? "Or pick it from the list under Browser." : "Or pick it from the list."] : [PICK_FROM_LIST];
    tellNew([note, ...words]);
    if (note !== "") box.append(el("p", "testlab-page-status", note));
    words.forEach((w, i) => box.append(el("p", i === 0 ? "testlab-part-ask" : "testlab-page-note", w)));
    if (changing && s?.body) box.append(button(`Keep ${s.body.label}`, "keep-part", keepPart));
    panel.append(box);
    drawnPanel();
  };
  /** Another body picked for a part already set up: what would go, and both ways on. */
  const drawAsking = (to: JoinedBody) => {
    const s = current()!;
    panel.replaceChildren(...(heatShown() ? [kindChooser()] : []), title());
    const box = el("div", "testlab-part testlab-part-pick");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", `Test ${to.label} instead?`);
    const from = group.bodies.length > 1 ? "the joined part" : s.body!.label;
    const words = [`Test ${to.label} instead?`, `${sentence(`This takes ${lostByChange(anyStudyOf(data(), s.id))} off ${from}`)} Undo brings them back.`];
    tellNew(words);
    box.append(
      el("p", "testlab-part-ask", words[0]),
      el("p", "testlab-page-words", words[1]),
      button(`Test ${to.label}`, "change-yes", () => testPart(to)),
      button(`Keep ${from}`, "keep-part", keepPart),
    );
    panel.append(box);
    drawnPanel();
  };
  /** After the panel, whatever it shows: the list, the view and the phone's sheet. */
  const drawnPanel = () => {
    drawBodies();
    paint();
    showViewHint(); // after the overlays: on a phone it goes under their legend
    liftSheet();
    pickInSight();
    // The shell's Undo says it cancels the situation while one is answered (`openTool`).
    if (guideTold !== (guide !== null)) {
      guideTold = guide !== null;
      ctx.toolChanged?.();
    }
  };
  let guideTold = false;
  const startGuide = (s: TestStudy, id: string) => {
    const sit = situationOf(id);
    stopChoosing();
    picking = null;
    choosing = null;
    note = "";
    guide = { sit, studyId: s.id, step: 0, answers: startAnswers(sit, s.material), note: "" };
    void show(false);
  };
  /** H5f: the guide moved to another step (Back, Next): its faces are tapped above the open sheet (R2c). */
  const guideStep = (to: number) => {
    if (guide === null) return;
    guide = { ...guide, step: to, note: "" };
    void show(false);
  };
  /** Says which faces a guide's answer took on or let go: only the panel's list showed it (bug-reports #52). */
  const sayFaces = (before: readonly HeldFace[], after: readonly HeldFace[]) => {
    const not = (from: readonly HeldFace[], other: readonly HeldFace[]) => from.filter((f) => !other.some((o) => samePick(o, f))).map((f) => f.label);
    const [on, off] = [not(after, before), not(before, after)];
    announce([on.length > 0 ? `${listWords(on)} picked.` : "", off.length > 0 ? `${listWords(off)} let go.` : ""].filter((x) => x !== "").join(" "));
  };
  /** H5f: a tap on the part while a situation is answered: on a pick step, the face added to (or taken off) its role. */
  const guideTap = (pick: ViewportPick) => {
    const g = guide;
    const step = g?.sit.steps[g.step];
    if (g === null || step?.kind !== "pick" || now === null || pick.double) return;
    // H5g2 "Next face here": a tap on the same spot swaps the role's last-tapped face for the next under the finger.
    const key = tapKey();
    const swap = stepOn(pick, key, (h) => g.answers.faces[step.role].some((f) => samePick(f, h)));
    lastTap = { key, face: swap === null ? pick.face : swap.face, words: swap?.words ?? null };
    const face = swap === null ? pickedFace(now, pick.face) : (swap.next ?? swap.prev);
    if ("refused" in face) {
      guide = { ...g, note: face.refused };
      return draw();
    }
    const r = swap === null ? tapFace(g.answers, step.role, face) : swap.next === null ? tapFace(g.answers, step.role, swap.prev) : tapFace(tapFace(g.answers, step.role, swap.prev).answers, step.role, swap.next);
    sayFaces(g.answers.faces[step.role], r.answers.faces[step.role]);
    guide = { ...g, answers: r.answers, note: r.taken.length === 0 ? "" : `${face.label} was taken off ${r.taken.map((x) => ROLE_WORDS[x]).join(" and ")}: a face can't be both.` };
    void show(false);
  };
  /**
   * H5f: why a pull "straight away" from the first held face can't be worked out on the part now (that face curved, or
   * lost), or straight onto the first pushed one, as the hand set-up's "square to a face" refuses such a tap; null when it can, or the way is a named one.
   */
  const awayProblem = (g: NonNullable<typeof guide>): string | null => {
    const asks = g.sit.steps.find((x) => x.kind === "way" || x.kind === "down");
    if (now === null || asks === undefined) return null;
    const aim = wayDirection(g.answers.way, g.answers.faces.held, g.answers.faces.pushed);
    if (aim === null || typeof aim === "string") return null;
    const d = directionOf(aim, { mesh: now.faces.mesh, found: now.found }, asks.kind === "down" ? "The weight" : "The pull");
    return "refused" in d ? d.refused.replace(/: choose its direction again\.$/, ": choose another way.") : null;
  };
  const cancelGuide = () => {
    guide = null;
    note = "";
    void show(false);
  };
  /** H5f: the guide's own screen: its step in the panel, the answers so far painted on the part. */
  const drawGuide = () => {
    const g = guide!;
    const s = current();
    panel.replaceChildren();
    panel.append(title(), ...(s?.body ? [el("p", "testlab-page-body", `Testing ${group.bodies.length > 1 ? listWords(group.bodies.map((b) => b.label)) : s.body.label}`), ...(isStress(s) ? roundNote(s.body.label) : [])] : []));
    tellNew([g.note, stepProblem(g.sit.steps[g.step], g.answers, temperatureUnit()) ?? ""]);
    panel.append(
      guideSection(doc, {
        ...g,
        temperature: temperatureUnit(),
        faceList: faceListFor,
        faceStatus: (f) => {
          const at = now?.found.get(pickKey(f));
          return at?.status === "found" ? "found" : at?.status === "shared" ? "shared" : "lost";
        },
        set: (a) => {
          if (guide === null) return;
          guide = { ...guide, answers: a, note: "" };
          void show(false);
        },
        untap: (role, f) => {
          if (guide === null) return;
          const answers = tapFace(guide.answers, role, f).answers;
          sayFaces(guide.answers.faces[role], answers.faces[role]);
          guide = { ...guide, answers, note: "" };
          void show(false);
        },
        back: () => guideStep(Math.max(0, g.step - 1)),
        next: () => {
          if (stepProblem(g.sit.steps[g.step], g.answers, temperatureUnit()) !== null) return;
          const away = ["way", "down"].includes(g.sit.steps[g.step].kind) ? awayProblem(g) : null;
          if (away !== null) {
            guide = { ...g, note: away };
            return draw();
          }
          guideStep(g.step + 1);
        },
        finish: () => {
          if (guide === null) return;
          const away = awayProblem(guide);
          if (away !== null) {
            guide = { ...guide, note: away };
            return draw();
          }
          const r = situationData(saved(), guide.studyId, guide.sit, guide.answers);
          if ("refused" in r) {
            guide = { ...guide, note: r.refused };
            return draw();
          }
          const sit = guide.sit;
          stepsOf().delete(guide.studyId); // H5g3: on a phone, the steps open at the first not filled in (Run, once it is all set up)
          guide = null;
          note = situationDoneWords(sit);
          store(r.data, situationStepName(sit));
          void show(false);
        },
        cancel: cancelGuide,
      }),
    );
    drawnPanel();
  };

  /**
   * Draws the panel, the list and the view from the data and the last look-up, keeping what is typed in a box and not
   * yet entered (typed-carry.ts, merge review C4: a redraw between the keys and Enter threw a typed angle away).
   */
  // bug-reports #33 (A4-5): a mouse press on a button straight after typing takes the box's focus away, so its change
  // stores and draws between the press and the release; a button replaced then takes no click (the press and the
  // release land on two elements). While a press in the panel lasts, a draw waits, and is made once its click is over.
  // A release the document never hears (the element pressed taken away, so the release's path misses the document)
  // must not hold the panel still: a press is over PRESS_HOLD_MS after it began at the latest.
  let pressing = false;
  let drawWaits = false;
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  const pressOver = () => {
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = null;
    pressing = false;
    if (drawWaits && live) {
      drawWaits = false;
      draw();
    }
  };
  const onPress = () => {
    pressing = true;
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = setTimeout(pressOver, PRESS_HOLD_MS);
  };
  const onRelease = () => {
    if (!pressing) return;
    // The click comes after the release, in the same task: the waiting draw goes after it.
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = setTimeout(pressOver, 0);
  };
  // The click a press makes ends it before its own handler runs (the capture phase), so the handler's draw is made at
  // once, as before; the event's path is fixed when it is sent, so the button pressed still hears it. A draw held for
  // the press and not made by the handler follows straight after.
  const onClick = () => {
    if (!pressing) return;
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = null;
    pressing = false;
    if (drawWaits)
      queueMicrotask(() => {
        if (drawWaits && live && !pressing) {
          drawWaits = false;
          draw();
        }
      });
  };
  // Tab out of a box just typed in: its change stores and draws while the focus is on its way to the next control, and a
  // control replaced then takes no focus, so what was typed next went nowhere (bug-reports #67, T1-2). The browser moves
  // the focus in the key's own task: the draw waits for the one after it, and keeps the focus (typed-carry.ts).
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    pressing = true;
    if (pressTimer !== null) clearTimeout(pressTimer);
    pressTimer = setTimeout(pressOver, 0);
  };
  panel.addEventListener("keydown", onKey);
  panel.addEventListener("pointerdown", onPress);
  panel.addEventListener("click", onClick, true);
  doc.addEventListener("pointerup", onRelease);
  doc.addEventListener("pointercancel", onRelease);
  /** What was typed when the note of a wait (lookUp) took the boxes' place: put back by the draw after it. */
  let typedBefore: ReadonlyMap<string, Typed> = new Map();
  const draw = () => {
    if (pressing) {
      drawWaits = true;
      return;
    }
    drawWaits = false;
    const typed = new Map([...typedBefore, ...typedIn(panel)]);
    typedBefore = new Map();
    drawNow();
    carryTyped(panel, typed);
  };
  const drawNow = () => {
    if (guide !== null) return drawGuide();
    if (asking !== null && current()?.body) return drawAsking(asking);
    if (choosingPart()) return drawNoPart();
    if (kind() === "heat") return drawHeat();
    const picked = study();
    const s = picked && namedAsNow(picked, now);
    panel.replaceChildren();
    if (s === null || s.body === null) return drawNoPart();
    const problems = refused !== null ? [refused] : readyProblems(s, [...group.missing, ...joinProblems(s), ...(now?.lost ?? [])], caseName());
    const needs = refused !== null ? [] : stressNeeds(s, caseName());
    const joinNotes = joinCheck !== null && joinCheck.key === joinKey(s) ? joinCheck.notes : [];
    panel.append(...topOf(s));
    const status = statusAndRun(s, problems, joinNotes, needs);
    if (guided(s)) panel.append(chooser(s), status.words);
    else {
      const upToDate = ran && stateLine.dataset.stale !== "true";
      const { atRun, again } = placeRun(status.run, upToDate);
      panel.append(...backToGuide(s));
      if (!phoneNow()) panel.append(...form([["made", materialSection(s)], ["held", heldSection(s)], ["pushed", loadsSection(s)], ["run", runPart(s.mesh, meshSection(s), [status.words, ...atRun])]], needs, upToDate), ...stressResultParts(s), ...again);
      else {
        // H5g3: one box of the set-up a step, Run the last; the same boxes as a wide screen's.
        const heldFaces = s.fixtures[0]?.faces.length ?? 0;
        const steps: PhoneStep[] = [
          { id: "made", summary: madeSummary(testMaterials().find((m) => m.id === s.material)?.name ?? null), done: s.material !== null, body: () => [materialSection(s)] },
          { id: "held", summary: heldSummary(heldFaces), done: heldFaces > 0, body: () => [heldSection(s)] },
          { id: "pushed", summary: pushedSummary(s.loads.map((l) => l.faces.length), caseName() === null ? null : { shown: caseName()!, count: stressStudy()?.cases?.length ?? 0 }), done: s.loads.length > 0 && s.loads.every((l) => l.faces.length > 0), body: () => [loadsSection(s)] },
          { id: "run", summary: runSummary(problems, ran), done: upToDate, body: () => [runPart(s.mesh, meshSection(s), atRun)] },
        ];
        if (steps.map((x) => x.id).join() !== STRESS_STEPS.join()) throw new Error("the stress steps are out of order"); // a page bug
        // The status and the result under the steps, in sight whichever step is open (as for heat).
        panel.append(phoneSteps(s, steps), status.words, ...stressResultParts(s), ...again);
      }
    }
    drawnPanel();
  };

  /** Held in place: the hold's faces, Pick faces to hold, and the list while picking. */
  const heldSection = (s: Study): HTMLElement => {
    const fixture = s.fixtures[0];
    const held = el("section", "testlab-page-held");
    held.append(el("h3", undefined, "Held in place"));
    if (fixture)
      held.append(
        fixture.faces.length === 0
          ? needLine(doc, "Pick at least one face to hold in place: with nothing held the part would just fly away.")
          : faceList(fixture.faces, (f) => {
              store(toggleHeld(data(), s.id, fixture.id, f), `Let go of ${f.label}`);
              void show(false);
            }),
        pickButton(picking?.kind === "held", "Pick faces to hold", "pick-held", () => (picking = { kind: "held", fixture: fixture.id })),
        ...(picking?.kind === "held" ? [faceListFor(fixture.faces)].filter((x) => x !== null) : []),
      );
    if (couldRest({ held: s.fixtures.flatMap((f) => f.faces), loads: s.loads })) held.append(el("p", "testlab-rest", REST_WORDS));
    return held;
  };

  /** Pushed: each load's row and Add load. */
  const loadsSection = (s: Study): HTMLElement => {
    const loads = el("section", "testlab-page-loads");
    loads.append(el("h3", undefined, "Pushed"), ...casesRow(), ...(s.loads.length === 0 ? [needLine(doc, stressNeeds(s, caseName()).at(-1)!.problem)] : []), ...s.loads.map((l, i) => loadRow(s, l, i)));
    loads.append(
      button(choiceName("Add load", s.loads.length > 0), "add-load", () => {
        const r = addLoad(data(), s.id, shownCaseOf(stressStudy()!, shownCase)?.id);
        picking = { kind: "load", load: r.load.id };
        store(r.data, "Add load");
        draw();
      }),
    );
    // A second case is for a part already pushed once: until then it is only in the way.
    if (s.loads.length > 0 || stressStudy()?.cases !== undefined) loads.append(
      quiet(choiceName(stressStudy()?.cases === undefined ? "Add a load case" : "Add another load case", true), "add-case", () => {
        const r = addCase(data(), s.id);
        showCase(r.caseId);
        store(r.data, "Add a load case");
        draw();
        void show(false);
      }),
    );
    return loads;
  };

  /** H5j: the shown load case changed: what Run checked and its result were the other case's, and picking ends. */
  const showCase = (id: string) => {
    const full = stressStudy();
    const was = full === null ? null : (shownCaseOf(full, shownCase)?.id ?? null);
    if (id === was) return;
    // H5j2: the case shown is put by with its result and check, and the case now shown brings back its own.
    if (was !== null && result !== null) kept.set(was, { result, meshCheck: checkNow(), fineShownFor });
    const back = kept.get(id) ?? null;
    kept.delete(id);
    shownCase = id;
    picking = null;
    result = back?.result ?? null;
    meshCheck = back?.meshCheck ?? null;
    fineShownFor = back?.fineShownFor ?? null;
    ran = back !== null; // drawState takes it back if the design changed since
    probes = null;
    note = "";
  };

  /** H5j2: every load case of the stress study with its kept result (the shown one's is the Run's own, not Fine's), in the study's order. */
  const caseVerdicts = (): CaseVerdict[] => {
    const full = stressStudy();
    if (full === null || full.cases === undefined) return [];
    const shown = shownCaseOf(full, shownCase)?.id ?? null;
    return full.cases.map((c) => ({ id: c.id, name: c.name, result: c.id === shown ? result : (kept.get(c.id)?.result ?? null) }));
  };

  /**
   * H5j: the study's load cases (none shown for one case): a button for each, the shown one pressed, its name to change
   * and Remove case. Run, the view and the boxes are the shown case's; the others wait their turn.
   */
  const casesRow = (): HTMLElement[] => {
    const full = stressStudy();
    const shown = full === null ? null : shownCaseOf(full, shownCase);
    if (full === null || full.cases === undefined || shown === null) return [];
    const box = el("div", "testlab-cases");
    const list = el("div", "testlab-cases-list");
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", "Load cases");
    for (const c of full.cases) {
      const b = button(c.name, "show-case", () => {
        if (running) return;
        showCase(c.id);
        draw();
        void show(false);
      });
      b.classList.add("testlab-case");
      b.dataset.case = c.id;
      b.setAttribute("aria-pressed", String(c.id === shown.id));
      list.append(b);
    }
    const name = doc.createElement("input");
    name.type = "text";
    name.className = "testlab-case-name";
    name.value = shown.name;
    name.maxLength = 80; // longer is refused in words (MAX_CASE_NAME), never cut off silently
    name.setAttribute("aria-label", "This load case's name");
    name.dataset.testlab = "case-name";
    const said = el("p", "testlab-case-refused");
    said.setAttribute("role", "status");
    name.addEventListener("change", () => {
      const r = renameCase(data(), full.id, shown.id, name.value);
      if ("refused" in r) {
        said.textContent = r.refused;
        return;
      }
      if (r.data !== data()) store(r.data, "Rename load case");
      draw();
    });
    const remove = button("Remove this case", "remove-case", () => {
      store(removeCase(data(), full.id, shown.id), `Remove load case ${shown.name}`);
      shownCase = null;
      draw();
      void show(false);
    });
    box.append(
      el("p", "testlab-cases-words", `Load cases: each is run on its own with the same holds. Run tests the case shown, ${shown.name}; Run all cases tests every one.`),
      list,
      name,
      said,
      remove,
    );
    return [box];
  };

  /** The stress result's section and its readings, or the note under the set-up when none is shown (after the status). */
  const stressResultParts = (s: Study | null): HTMLElement[] => {
    // H5j2: every case's verdict, worst first, once any case has an answer; a tap shows that case.
    const cases = caseVerdicts();
    const full = stressStudy();
    const verdicts =
      s === null || full === null || !cases.some((c) => c.result !== null)
        ? []
        : [
            caseVerdictsSection(doc, cases, shownCaseOf(full, shownCase)!.id, staleNow(), (id) => {
              if (running) return;
              showCase(id);
              draw();
              void show(false);
            }),
          ];
    return [...verdicts, ...resultParts(s)];
  };
  const resultParts = (s: Study | null): HTMLElement[] => {
    const shown = shownResult();
    if (result && shown && s !== null) {
      const made = checkNow();
      const check: MeshCheckUi = {
        outcome: made?.outcome ?? null,
        busy: running !== null,
        stale: stateLine.dataset.stale === "true",
        start: () => void checkMesh(),
        showAway: (at) => showAwaySpot(at),
      };
      if (made?.fine) {
        const run = result;
        check.fine = { shown: shown === run ? "run" : "fine", toggle: () => ((fineShownFor = fineShownFor === run ? null : run), draw()) };
      }
      return [resultSection(doc, shown, colourBy, stateLine.dataset.stale === "true", (by) => ((colourBy = by), draw()), faceButtons, check), ...checkNote(result), ...probeList()];
    }
    return [el("p", "testlab-page-note", "A simulation: real prints are weaker across their layers.")];
  };

  /**
   * The progress bar while a Run works (11 Dec, Ben: a bar, not words with "…"; packages/ui progress-bar.ts, shared
   * with Design's long operations): honest steps, never a timer. Each test is TEST_STEPS steps (getting the part ready,
   * then the kernel's own reports: making the mesh, solving, working out the stresses or heat flow); a Run of several
   * tests (Run all cases, Check the mesh) has as many steps again for each. The step running shimmers in its place, the
   * time it has taken shows from 2 s, and Cancel sits beside it.
   */
  const bar = progressBar(doc, {
    label: "How far the test has got",
    className: "testlab-page-progress",
    cancel: {
      data: { testlab: "cancel" },
      onCancel: () => {
        if (!running) return;
        running.cancelled = true;
        ctx.kernel.stopTesting?.(); // the kernel let go if the test is under way; else it is never sent
      },
    },
  });
  const showRun = () => {
    if (running) bar.steps(running.runs * TEST_STEPS, running.at * TEST_STEPS + running.step, running.stage);
  };
  /** A Run of `runs` tests starts: the bar from nothing, getting the part ready. */
  const beginRun = (runs = 1) => {
    const r = { stage: GETTING_READY, named: "", step: 0, at: 0, runs: Math.max(1, runs), cancelled: false };
    running = r;
    bar.start(GETTING_READY);
    showRun();
    return r;
  };
  /** Test `at` (from 0) of the Run starts, named (its case or mesh) in `named`. */
  const nextRun = (r: NonNullable<typeof running>, at: number, named: string) => {
    Object.assign(r, { at, named, step: 0, stage: `${named}${GETTING_READY}` });
    if (running === r) showRun();
  };
  /** The kernel's own stage reports move the bar on; the function returned stops listening. */
  const listenRun = () =>
    ctx.kernel.onTestProgress?.((stage) => {
      if (!running) return;
      running.step = STAGE_STEP[stage];
      running.stage = `${running.named}${STAGE_WORDS[stage]}`;
      showRun();
    });
  const endRun = () => {
    running = null;
    bar.stop();
  };

  /** Whether the study is out of date with the design (the graph's mark), redrawn alone when the graph changes so typing is never cut off. */
  const stateLine = el("p", "testlab-page-state");
  const staleNow = () => {
    const s = current();
    return s !== null && ctx.graph.has(studyNode(s.id)) && ctx.graph.isStale(studyNode(s.id));
  };
  const drawState = () => {
    const stale = staleNow();
    if (stale) ran = false;
    const done = kind() === "heat" ? heatResult !== null : ran;
    const id = current()?.id;
    if (done && id !== undefined) changedSince.delete(id);
    const changed = !done && id !== undefined && changedSince.has(id);
    stateLine.textContent = stale ? "Out of date: the design changed since this study was last run. Run it again." : done ? "Up to date with the design." : changed ? "Changed since the last run: run it again to see the new result." : "Not run yet.";
    const shown = panel.querySelector<HTMLElement>(".testlab-results");
    if (shown && shown.dataset.stale !== String(stale)) void show(false); // looked up again and drawn: the result's heading says it is out of date, and the view shows the body now
    stateLine.dataset.stale = String(stale);
    stateLine.dataset.changed = String(changed);
    stateLine.hidden = runOff && !stale && !done; // an off Run says what is missing: "Not run yet" adds nothing
  };

  let listed: ListedObject[] = [];
  /** The data with the study shown keeping the body of each pick found now (faces.ts `withBodies`): what an edit of its picks starts from. */
  const placedData = (): TestLabData => {
    const d = data();
    const at = now;
    const shown = current()?.id;
    return at === null ? d : { ...d, studies: d.studies.map((x) => (x.id === shown ? withBodies(x, at) : x)) };
  };
  /** The bodies Design shows now that a study can test (each with its stable reference). */
  const testable = (): JoinedBody[] => listed.flatMap((o) => (o.ref ? [{ ref: o.ref, label: o.label }] : []));

  /** The study's picked faces on a body outside `keep` (taken off when the join changes): the body each keeps, or an older one's as found. */
  const facesOff = (s: TestStudy, keep: ReadonlySet<string>): { ids: Set<PickKey>; words: string[] } => {
    const ids = new Set<PickKey>();
    const words: string[] = [];
    if (now === null) return { ids, words };
    for (const f of studyFaces(s)) {
      const at = now.found.get(pickKey(f));
      const body = f.body ?? (at?.status === "found" ? now.bodyAt?.(at.face) : undefined);
      if (body && !keep.has(body.id)) {
        ids.add(pickKey(f));
        words.push(f.label);
      }
    }
    return { ids, words };
  };
  const offWords = (words: readonly string[]) => (words.length === 0 ? "" : `Took ${listWords(words)} off: ${words.length === 1 ? "it is" : "they are"} on a body no longer tested.`);

  /** The Join chooser's OK: the bodies ticked (in the order Design lists them, the study's own body first) joined for the test. */
  const finishJoin = () => {
    const s = current();
    if (!choosing || s === null || s.body === null) return;
    const all = choosing.all;
    const ticked = testable().filter((b) => all || choosing!.ids.has(b.ref.id));
    const own = ticked.findIndex((b) => b.ref.id === s.body!.ref.id);
    const bodies = own > 0 ? [ticked[own], ...ticked.slice(0, own), ...ticked.slice(own + 1)] : ticked;
    if (!all && bodies.length < 2) return; // the button is off then
    const placed = placedData();
    const off = facesOff(anyStudyOf(placed, s.id), new Set(bodies.map((b) => b.ref.id)));
    choosing = null;
    picking = null;
    note = offWords(off.words);
    store(joinBodies(placed, s.id, bodies, all, off.ids), all ? "Join all bodies for the test" : `Join ${listWords(bodies.map((b) => b.label))} for the test`);
    void show(true);
  };

  /** The join taken away: the study's own body tested alone, picks on the other bodies taken off. */
  const finishUnjoin = (keep: JoinedBody) => {
    const s = current();
    if (s === null) return;
    const placed = placedData();
    const off = facesOff(anyStudyOf(placed, s.id), new Set([keep.ref.id]));
    choosing = null;
    picking = null;
    note = offWords(off.words);
    store(unjoin(placed, s.id, keep, off.ids), `Test ${keep.label} alone`);
    void show(true);
  };

  const joinBox = el("div", "testlab-join");
  list.append(joinBox);
  /** Join (Ben, 2026-11-19): several bodies tested as one part, joined only for the test; the chooser, or what is joined now. */
  const drawJoin = (s: TestStudy | null) => {
    joinBox.replaceChildren();
    const can = testable();
    joinBox.hidden = s === null || s.body === null || choosingPart() || asking !== null || (can.length < 2 && !s.joined) || guide !== null;
    if (joinBox.hidden || s === null) return;
    if (choosing === null) {
      if (s.joined) {
        joinBox.append(
          el("p", "testlab-page-words", group.bodies.length > 1 ? joinWords(group, s.joined === "all") : `${s.body!.label} is the only body to join now.`),
          button("Change join", "join-change", () => {
            choosing = { all: s.joined === "all", ids: new Set(group.bodies.map((b) => b.ref.id)) };
            draw();
          }),
          button("Unjoin", "unjoin", () => finishUnjoin(group.bodies[0] ?? s.body!)),
        );
      } else {
        const b = button("Join bodies…", "join", () => {
          choosing = { all: false, ids: new Set([s.body!.ref.id]) };
          draw();
        });
        b.title = "Test several bodies as one part. Only for the test: the design isn't changed.";
        joinBox.append(b);
      }
      return;
    }
    const pick = choosing;
    const box = el("fieldset", "testlab-join-pick");
    box.append(el("legend", undefined, "Join for this test"));
    const tick = (text: string, name: string, value: string, on: boolean, off: boolean, change: (on: boolean) => void) => {
      const label = el("label");
      const c = el("input");
      c.type = "checkbox";
      c.name = name;
      c.value = value;
      c.checked = on;
      c.disabled = off;
      c.addEventListener("change", () => change(c.checked));
      label.append(c, ` ${text}`);
      return label;
    };
    box.append(tick(`All bodies (${can.length}), and any made later`, "join-all", "all", pick.all, false, (on) => ((pick.all = on), draw())));
    for (const b of can)
      box.append(
        tick(b.label, "join-body", b.ref.id, pick.all || pick.ids.has(b.ref.id), pick.all, (on) => {
          if (on) pick.ids.add(b.ref.id);
          else pick.ids.delete(b.ref.id);
          draw();
        }),
      );
    box.append(el("p", "testlab-page-words", "Joined only while testing: the design keeps its bodies as they are. Bodies must touch or overlap to make one part."));
    const ok = button("Join", "join-ok", finishJoin);
    ok.disabled = !pick.all && can.filter((b) => pick.ids.has(b.ref.id)).length < 2;
    const cancel = button("Cancel", "join-cancel", () => {
      choosing = null;
      draw();
    });
    box.append(ok, cancel);
    joinBox.append(box);
  };

  /** The picked row last brought into the list's sight. */
  let rowSeen: string | null = null;
  /** The body lit in the view has its row lit too, brought into sight. */
  const litRow = (id: string | null) => {
    for (const li of bodies.querySelectorAll<HTMLElement>("li")) {
      const on = id !== null && li.dataset.body === id;
      if (on) li.dataset.lit = "true";
      else delete li.dataset.lit;
      if (on) rowInSight(bodies, li);
    }
  };
  const drawBodies = () => {
    const s = current();
    const [scroll, focused] = [bodies.scrollTop, bodies.contains(doc.activeElement)];
    const joined = new Set(group.bodies.length > 1 ? group.bodies.map((b) => b.ref.id) : []);
    const rows = listed.map((o) => ({ object: o, picked: joined.size === 0 && s?.body?.ref.id !== undefined && s.body.ref.id === o.ref?.id, joined: o.ref !== undefined && joined.has(o.ref.id) }));
    bodies.replaceChildren(
      ...(listed.length === 0 ? [el("li", "testlab-page-none", "Nothing to test yet: make a part in DesignLab and it appears here.")] : []),
      // A situation is finished or cancelled before another body.
      ...partRows(doc, rows, { disabled: guide !== null || running !== null, choose: (o) => o.ref && choosePart({ ref: o.ref, label: o.label }), point: (id) => choosingPart() && partsShown && parts.light(id) }),
    );
    bodies.scrollTop = scroll;
    const at = rows.find((x) => x.picked)?.object.ref?.id ?? null;
    if (at !== rowSeen) queueMicrotask(() => rowInSight(bodies, bodies.querySelector<HTMLElement>("li[data-picked=true]")));
    rowSeen = at;
    // The rows are made afresh: the keyboard stays in the list, on the part picked.
    if (focused) (bodies.querySelector<HTMLElement>("input:checked") ?? bodies.querySelector<HTMLElement>("input"))?.focus({ preventScroll: true });
    // UI review R3d: one body, already the one tested, leaves nothing to choose ("Testing Body 1" says which):
    // the list leaves the browser card, which is then empty, so theme.css hides the card and a phone's Browser pill.
    const only = listed.length === 1 ? listed[0] : null;
    if (only !== null && only.ref !== undefined && joined.size === 0 && s?.body?.ref.id === only.ref.id) list.remove();
    else if (live && list.parentNode !== ctx.browser) ctx.browser.append(list);
    drawJoin(s);
  };

  /** What the view shows: the result, bent and coloured; else the body as it is (`now`). */
  let viewShows: Result | HeatResult | StudyNow | PartPicker | null = null;
  const paint = () => {
    if (!awake) return;
    paintView();
    pinProbes();
    placeScale(); // after the pins, whose layer is made with the first one
  };
  /** The key by the coloured part (view-scale.ts), there only while the view shows a result. */
  let scale: HTMLElement | null = null;
  const clearScale = () => {
    scale?.remove();
    scale = null;
  };
  const showScale = (words: ScaleWords, overlays: readonly AnalysisOverlay[]) => {
    scale = viewScale(doc, words, overlays, probedNow() === null ? null : `${touchNow() ? "Tap" : "Click"} the part to read a spot.`);
  };
  /** Puts the key in the view, straight after its canvas: under everything else laid over it, a reading's label too. */
  const placeScale = () => {
    if (scale === null) return;
    const canvas = ctx.viewport.element.querySelector(":scope > canvas");
    if (canvas !== null) canvas.after(scale);
    else ctx.viewport.element.append(scale);
  };
  const paintView = () => {
    for (const id of shownOverlays) ctx.viewport.clearOverlay(id);
    shownOverlays = [];
    clearScale();
    if (choosingPart()) return void ctx.viewport.showAimArrows?.([], null); // every body as it is, nothing painted on it
    // H5c3: each load aimed at an angle gets an arrow to drag, over the stress set-up only, while nothing is picked.
    const aims = kind() === "heat" ? (paintHeat(), []) : paintStress();
    ctx.viewport.showAimArrows?.(aims, aims.length > 0 ? onAim : null);
  };
  /** The view for a stress study (its result, else its set-up on the body now); gives the set-up's drag arrows. */
  const paintStress = (): AimArrow[] => {
    const stored = study();
    // A dragged arrow's load is drawn with the aim it would get (H5c3), until it is let go.
    const drag = aimDrag;
    const s = stored === null || drag === null ? stored : { ...stored, loads: stored.loads.map((l) => (l.id === drag.load ? { ...l, direction: drag.aim } : l)) };
    // An out-of-date result stays in the panel, marked; the view shows the body as the design makes it now.
    const shown = shownResult();
    if (shown && s !== null && picking === null && !staleNow()) {
      if (viewShows !== shown) ctx.viewport.showBody(shown.mesh);
      viewShows = shown;
      ctx.viewport.showColourMap?.(resultColours(shown, colourBy));
      const outcome = checkNow()?.outcome;
      const spot = outcome && !("refused" in outcome) ? awaySpotAt(outcome) : null;
      const marks = [...resultOverlays(shown), ...(spot !== null ? [awayOverlay(drawnAt(shown, spot))] : [])];
      for (const o of marks) {
        ctx.viewport.setOverlay(o);
        shownOverlays.push(o.id);
      }
      showScale(stressScaleWords(shown, colourBy), marks);
      return [];
    }
    if (s === null || now === null) return [];
    if (viewShows !== now) ctx.viewport.showBody(now.faces.mesh);
    viewShows = now;
    // A guided weight's way down: no arrow until the person says it (the draft's own is only to draw the faces), then a big one.
    const asksDown = guide !== null && guide.sit.steps.some((x) => x.kind === "down");
    const ownArrow = !asksDown || (guide!.answers.way !== null && guide!.sit.steps[guide!.step].kind !== "down");
    for (const o of studyOverlays(s, now)) {
      if (o.marks.length === 0) continue; // a tag over the body with nothing held or pushed there misleads (SL #820 D-6)
      ctx.viewport.setOverlay(ownArrow ? o : { ...o, places: [] });
      shownOverlays.push(o.id);
    }
    const down = asksDown && guide!.sit.steps[guide!.step].kind === "down" ? wayDirection(guide!.answers.way, guide!.answers.faces.held, guide!.answers.faces.pushed) : null;
    if (down !== null && down !== "into") {
      const at = guide!.answers.faces.pushed.flatMap((f) => { const r = now!.found.get(pickKey(f)); return r?.status === "found" ? [r.face] : []; });
      const places = downArrow(down, at, { mesh: now.faces.mesh, found: now.found });
      if (places.length > 0) {
        ctx.viewport.setOverlay({ id: DOWN_OVERLAY, label: "Down in use", detail: "The way the weight pulls when the part is in use.", marks: [], places });
        shownOverlays.push(DOWN_OVERLAY);
      }
    }
    return picking === null ? aimArrows(s.loads, { mesh: now.faces.mesh, found: now.found }) : [];
  };

  /**
   * A load's arrow dragged in the view (H5c3): each move snaps the way it points to 15° steps (aim.ts snapAim) and draws
   * the load so, without storing it; let go, the snapped aim is stored as one undo step (none when it is where it
   * was); called off by the browser, the load is drawn as stored again.
   */
  const onAim = (p: AimPointer) => {
    const s = study();
    const i = s === null ? -1 : s.loads.findIndex((l) => l.id === p.id);
    const aim = snapAim(p.direction);
    if (s === null || i < 0 || aim === null || !awake) {
      aimDrag = null;
      return paint();
    }
    if (!p.done) {
      if (aimDrag?.load === p.id && aimDrag.aim.around === aim.around && aimDrag.aim.up === aim.up) return; // the same step: nothing to draw
      aimDrag = { load: p.id, aim };
      return paint();
    }
    aimDrag = null;
    const was = s.loads[i].direction;
    const same = isAim(was) && was.kind === "angle" && was.around === aim.around && was.up === aim.up;
    if (p.cancelled || same) return paint();
    const r = setLoad(data(), s.id, p.id, { direction: aim });
    if ("refused" in r) {
      note = r.refused;
      draw();
      return paint();
    }
    note = "";
    store(r.data, `Aim Load ${i + 1} ${aimWords(aim)}`);
    void show(false);
  };

  /** The view for a heat study: its result coloured by temperature with the hottest and coldest dots; else its groups' faces. */
  const paintHeat = () => {
    const s = heatStudy();
    const shown = shownHeat();
    if (shown && s !== null && picking === null && !staleNow()) {
      if (viewShows !== shown) ctx.viewport.showBody(shown.mesh);
      viewShows = shown;
      ctx.viewport.showColourMap?.(heatColours(shown));
      const marks = heatOverlays(shown, temperatureUnit());
      for (const o of marks) {
        ctx.viewport.setOverlay(o);
        shownOverlays.push(o.id);
      }
      showScale(heatScaleWords(shown, temperatureUnit()), marks);
      return;
    }
    if (s === null || now === null) return;
    if (viewShows !== now) ctx.viewport.showBody(now.faces.mesh);
    viewShows = now;
    for (const o of heatStudyOverlays(s, now, temperatureUnit())) {
      if (o.marks.length === 0) continue;
      ctx.viewport.setOverlay(o);
      shownOverlays.push(o.id);
    }
  };

  /** What a join check depends on: the design as saved, the bodies tested and the faces picked. */
  const joinKey = (as: TestStudy) => {
    const s = namedAsNow(as, now); // the same key for the study as stored and as drawn
    return JSON.stringify([ctx.project.workspaces.design ?? null, group.bodies.map((b) => b.ref.id), ...(isStress(s) ? [s.fixtures, s.loads] : [s.held, s.heated, s.cooled])]);
  };
  /** What the last join check found wrong for the study as it is now (bodies apart, a face swallowed by the join), else nothing. */
  const joinProblems = (s: TestStudy): string[] => (group.bodies.length > 1 && joinCheck !== null && joinCheck.done && joinCheck.key === joinKey(s) ? joinCheck.problems.filter((p) => !now?.lost.includes(p)) : []); // a pick lost before the join is said once
  /**
   * Checks once per design, bodies and picks that the joined bodies make one part and where each picked face goes on
   * it (join.ts `withJoined`, nothing tested), so "they don't touch" or a face lost inside the join is said while
   * setting up, before Run. Run checks again on the part it tests.
   */
  /** Whether the latest look-up (show) is under way. */
  let lookingUp = false;
  /** The panel's data-looking-up: there while a look-up or a join check is under way (each draws the panel at its end). */
  const markLookingUp = () => {
    if (lookingUp || (joinCheck !== null && !joinCheck.done)) panel.dataset.lookingUp = "true";
    else delete panel.dataset.lookingUp;
  };
  const checkJoin = (s: TestStudy) => {
    if (group.bodies.length < 2) return;
    const key = joinKey(s);
    if (joinCheck?.key === key) return;
    const mine: { key: string; done: boolean; problems: string[]; notes: string[] } = { key, done: false, problems: [], notes: [] };
    joinCheck = mine;
    void withJoined(lends, ctx.kernel, ctx.project, s, group.bodies, async (_lent, on) => ({ lost: on.lost, notes: on.notes }))
      .then((r) => {
        if ("refused" in r) mine.problems = [r.refused];
        else {
          mine.problems = r.lost;
          mine.notes = r.notes;
        }
      })
      .catch((e: unknown) => (mine.problems = [`The bodies can't be joined now: ${e instanceof Error ? e.message : String(e)}`]))
      .finally(() => {
        mine.done = true;
        if (live && joinCheck === mine) draw();
        markLookingUp();
      });
  };

  /** The study as a graph node reading its body's inputs (those the graph holds). */
  const keepNode = (s: TestStudy, inputs: readonly string[]) => {
    // Setting a node again keeps its out-of-date mark; it stays in the graph after an unmount (an Undo remounts TestLab and
    // must find the mark still there), and a project opened brings a fresh graph.
    ctx.graph.set({ id: studyNode(s.id), label: s.name, workspace: "simulate", cost: "expensive" }, inputs.filter((x) => ctx.graph.has(x)));
  };

  // Holds and loads go on faces (no edge or corner takes a click on a thin one); a direction along an edge (H5c) takes edges.
  const pickWants = () => (choosingPart() ? ("bodies" as const) : picking?.kind === "aim" && picking.by === "edge" ? ("any" as const) : ("faces" as const));
  /** H5g2: what the taps now pick for: the picking itself (a fresh one each time Pick faces is pressed), or a guide's pick step; null for neither. */
  function tapKey(): unknown {
    const step = guide?.sit.steps[guide.step];
    if (guide !== null) return step?.kind === "pick" ? `guide:${guide.sit.id}:${guide.step}:${step.role}` : null;
    return picking !== null && picking.kind !== "aim" ? picking : null;
  }
  /**
   * H5g2 "Next face here": for a tap on the same spot as the last (`pick.under`) whose face the group (`has`, by stable
   * id) still has, the swap: that face off and the next under the finger the group can take on (null: none left, it is
   * only let go), with the words to show; null when the tap is a plain one.
   */
  const stepOn = (pick: ViewportPick, key: unknown, has: (face: HeldFace) => boolean): { prev: HeldFace; next: HeldFace | null; face: number | null; words: string } | null => {
    const last = lastTap;
    const at = now;
    if (pick.under === undefined || at === null || last === null || last.key !== key || last.face === null) return null;
    const prev = pickedFace(at, last.face);
    if ("refused" in prev || !has(prev)) return null;
    const usable = (f: number) => {
      const h = pickedFace(at, f);
      return !("refused" in h) && !has(h);
    };
    const face = nextFaceHere(last.face, pick.under, usable);
    if (face === undefined) return null;
    const next = face === null ? null : (pickedFace(at, face) as HeldFace);
    const more = face !== null && nextFaceHere(face, pick.under, usable) !== null;
    return { prev, next, face, words: nextFaceWords(next?.label ?? null, face === null ? 0 : pick.under.indexOf(face) + 1, pick.under.length, more) };
  };
  /** The mouse over a body while the part is being picked: the whole body lit, and its row. */
  const onHover = (face: number | null) => {
    if (choosingPart() && partsShown) parts.light(parts.bodyAt(face)?.ref.id ?? null);
  };
  const onPick = (pick: ViewportPick) => {
    if (guide !== null) return guideTap(pick);
    if (choosingPart()) return partsShown ? parts.click(pick.face) : undefined;
    if (!picking) return tapProbe(pick);
    const shown = current();
    if (shown === null || now === null) return;
    const d = placedData();
    const s = anyStudyOf(d, shown.id);
    if (picking.kind === "aim") {
      if (s.kind !== "static") return;
      const loadId = picking.load;
      const i = s.loads.findIndex((l) => l.id === loadId);
      if (i < 0) return;
      const aim = aimFromPick(pick, picking.by, now, `Load ${i + 1}`);
      if ("refused" in aim) {
        note = aim.refused;
        draw();
        return;
      }
      const r = setLoad(d, s.id, loadId, { direction: aim });
      if ("refused" in r) {
        note = r.refused;
        draw();
        return;
      }
      note = "";
      picking = null;
      store(r.data, `Aim Load ${i + 1} ${aimWords(aim, s.fixtures.flatMap((f) => f.faces))}`);
      return void show(false);
    }
    // H5g2 "Next face here": a tap on the same spot swaps the last tap's face for the next under the finger, one undo step.
    const key = tapKey();
    const groupFaces = (st: TestStudy): readonly HeldFace[] =>
      picking === null || picking.kind === "aim"
        ? []
        : picking.kind === "heat"
          ? st.kind === "heat"
            ? ([...st.held, ...st.heated, ...st.cooled].find((g) => g.id === (picking as { group: string }).group)?.faces ?? [])
            : []
          : st.kind !== "static"
            ? []
            : picking.kind === "held"
              ? (st.fixtures.find((f) => f.id === (picking as { fixture: string }).fixture)?.faces ?? [])
              : (st.loads.find((l) => l.id === (picking as { load: string }).load)?.faces ?? []);
    const swap = stepOn(pick, key, (h) => groupFaces(s).some((f) => samePick(f, h)));
    lastTap = { key, face: swap === null ? pick.face : swap.face, words: swap?.words ?? null };
    const face = swap === null ? pickedFace(now, pick.face) : (swap.next ?? swap.prev);
    if ("refused" in face) {
      note = face.refused;
      draw();
      return;
    }
    note = "";
    if (picking.kind === "heat") {
      if (s.kind !== "heat") return;
      const groupId = picking.group;
      const g = heatGroupOf(s, groupId);
      if (g === null) return;
      const holders = (st: HeatStudy) => [...st.held, ...st.heated, ...st.cooled].filter((x) => x.faces.some((f) => samePick(f, face))).map((x) => x.id);
      const before = holders(s);
      const on = swap === null ? !before.includes(groupId) : swap.next !== null;
      const r = editHeatStudy(d, s.id, (st) => (swap === null ? toggleHeatFace(st, groupId, face) : swap.next === null ? toggleHeatFace(st, groupId, swap.prev) : toggleHeatFace(toggleHeatFace(st, groupId, swap.prev), groupId, swap.next)));
      if ("refused" in r) return;
      // A face can't be held and heated, held and cooled, held twice or cooled twice: the tap moved it, said in words.
      const after = holders(r.data.studies.find((x): x is HeatStudy => x.id === s.id && x.kind === "heat")!);
      const left = before.filter((id) => !after.includes(id) && id !== groupId).map((id) => heatGroupOf(s, id)!.name);
      if (left.length > 0) note = `${face.label} was taken off ${listWords(left)}: ${g.kind === "held" ? "a held face can't be heated, cooled or held again" : "a cooled face can't be held or cooled twice"}.`;
      const instead = swap !== null && swap.next !== null ? ` in place of ${swap.prev.label}` : "";
      store(r.data, on ? `Pick ${face.label} for ${g.name}${instead}` : `Take ${face.label} off ${g.name}`);
      return void show(false);
    }
    if (s.kind !== "static") return;
    if (picking.kind === "held") {
      const fixture = s.fixtures.find((f) => f.id === (picking as { fixture: string }).fixture);
      const holding = fixture?.faces.some((f) => samePick(f, face)) ?? false;
      const fx = picking.fixture;
      if (swap !== null && swap.next !== null) store(toggleHeld(toggleHeld(d, s.id, fx, swap.prev), s.id, fx, swap.next), `Hold ${swap.next.label} in place of ${swap.prev.label}`);
      else store(toggleHeld(d, s.id, fx, face), holding ? `Let go of ${face.label}` : `Hold ${face.label}`);
    } else {
      const i = s.loads.findIndex((l) => l.id === (picking as { load: string }).load);
      const pushing = s.loads[i]?.faces.some((f) => samePick(f, face)) ?? false;
      const ld = picking.load;
      if (swap !== null && swap.next !== null) store(togglePushed(togglePushed(d, s.id, ld, swap.prev), s.id, ld, swap.next), `Push ${swap.next.label} with Load ${i + 1} in place of ${swap.prev.label}`);
      else store(togglePushed(d, s.id, ld, face), pushing ? `Take ${face.label} off Load ${i + 1}` : `Push ${face.label} with Load ${i + 1}`);
    }
    void show(false);
  };

  /** Said while an OK pressed in Design is still being checked by the kernel. */
  const WAITING_WORDS = "Waiting for the last step in DesignLab to finish…";

  /**
   * Looks the study up on the design now and draws it; `frame` frames the body when it is a new one on screen. While the
   * latest look-up (or a join check, checkJoin) is under way the panel says so (data-looking-up), since its end draws the
   * panel again: whatever was drawn meanwhile (a step opened, a box) is put in afresh then, so a browser check waits for
   * the mark to go before it holds on to anything in the panel.
   */
  const show = async (frame: boolean) => {
    const mine = ++reading;
    lookingUp = true;
    markLookingUp();
    try {
      await lookUp(mine, frame);
    } finally {
      if (mine === reading) lookingUp = false; // a newer look-up under way still says so
      markLookingUp();
    }
  };
  /** The view with every body in it, to click one; Design's own last build when it is of this design, else one more. */
  const showParts = async (mine: number, frame: boolean) => {
    gettingParts = !parts.has(ctx.project.workspaces[BODIES_LISTER]);
    if (gettingParts) {
      partsShown = false;
      draw();
    }
    const before = viewShows === parts && !gettingParts;
    const got = await parts.load(lends, BODIES_LISTER, ctx.project, listed);
    if (!live || mine !== reading) return;
    gettingParts = false;
    partsShown = got && awake;
    if (awake) {
      if (got && !before) {
        const empty = (ctx.viewport.bodyFraming?.().radius ?? 0) === 0;
        parts.draw(listed);
        viewShows = parts;
        // Every body in sight, seen from where the person already looks (nothing was on show after a reload: from the front).
        if (frame || framedBody !== ALL_PARTS) void (empty || !ctx.viewport.fitKeepAngle ? ctx.viewport.fit() : ctx.viewport.fitKeepAngle());
        framedBody = ALL_PARTS;
      }
      ctx.viewport.onPick = onPick;
      ctx.viewport.pickWants = pickWants;
      ctx.viewport.onHover = onHover;
    }
    draw();
  };
  const lookUp = async (mine: number, frame: boolean) => {
    // An OK pressed in Design and still being checked is part of the design to test: it lands first (bug-reports #46).
    for (let landing = workLanded(ctx.history); landing !== null; landing = workLanded(ctx.history)) {
      typedBefore = new Map([...typedBefore, ...typedIn(panel)]);
      panel.replaceChildren(el("p", "testlab-page-note", WAITING_WORDS));
      await landing;
      if (!live || mine !== reading) return;
    }
    listed = ctx.representations.objectsOf(BODIES_LISTER, ctx.project);
    let s = current();
    // Already set up (integration rule): a project whose design has one body tests it without being asked.
    if (s === null && listed.length === 1 && listed[0].ref) {
      const body = { ref: listed[0].ref, label: listed[0].label };
      store(kind() === "heat" ? addHeatStudy(data(), body).data : addStudy(data(), body).data, `Test ${listed[0].label}`);
      s = current();
    }
    if (changing && !(s?.body && testable().some((b) => b.ref.id !== s!.body!.ref.id))) stopChoosing();
    if (asking !== null && !testable().some((b) => b.ref.id === asking!.ref.id)) asking = null;
    if (s === null || s.body === null) {
      now = null;
      refused = null;
      group = { bodies: [], missing: [] };
    }
    if (choosingPart()) return showParts(mine, frame);
    if (s === null || s.body === null) return draw();
    // Either kind of study may join bodies (heat since H4d): side by side for picking, the union checked for Run.
    const g: JoinGroup = joinGroup(s, listed);
    const got = g.bodies.length > 1 ? await joinedNow(lends, ctx.project, s, g.bodies) : await studyNow(lends, ctx.project, s);
    if (!live || mine !== reading) return;
    group = g;
    if ("refused" in got) {
      now = null;
      refused = got.refused;
      markIfDesignChanged(ctx.graph, studyNode(s.id), designKey(ctx.project)); // hidden or used up since its last Run: that answer is old too, though nothing can be looked up
    } else {
      now = got;
      refused = null;
      keepNode(s, got.faces.inputs);
      markIfDesignChanged(ctx.graph, studyNode(s.id), designKey(ctx.project)); // A4-1: a feature added or a body hidden since its last Run
      const framing = g.bodies.map((b) => b.ref.id).join(" ");
      if (awake && ((kind() === "heat" ? heatResult : result) === null || picking !== null || staleNow())) {
        ctx.viewport.showBody(got.faces.mesh);
        viewShows = got;
        if (frame || framedBody !== framing) ctx.viewport.fit();
        framedBody = framing;
      }
      checkJoin(s);
    }
    if (awake) {
      ctx.viewport.onPick = onPick;
      ctx.viewport.onHover = onHover;
      ctx.viewport.pickWants = pickWants; // holds and loads go on faces: no edge or corner takes a click on a thin one
    }
    draw();
  };

  /**
   * Run (T5b): the set-up checked against the design now, then tested by the kernel on the body Design builds now,
   * with a progress bar and Cancel. The answer is checked before it is shown; a refusal is said in words. A Run whose
   * set-up changed while it worked (an edit here) shows nothing: its answer was for the set-up before.
   */
  /**
   * What the test file keeps of a Run (test-file.ts), gathered on the lent body before the test: the project as saved
   * (design and TestLab only), the kernel's version, the part's exact boundary as STEP and its faces, the test as sent.
   * A STEP the kernel won't write is kept as why not, never stops the Run; a project that can't be saved gives no file.
   */
  const partRecord = async (s: TestStudy, lent: LentBody): Promise<PartRecord | null> => {
    let project: unknown;
    try {
      project = keptProject(ctx.project);
    } catch {
      return null;
    }
    const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
    let version: string;
    try {
      version = await ctx.kernel.call("kernel_version");
    } catch (e) {
      version = `unknown (${said(e)})`;
    }
    let step: string | null = null;
    let stepRefused: string | null = null;
    try {
      step = await ctx.kernel.call("body_step", lent.handle);
    } catch (e) {
      stepRefused = said(e);
    }
    return { kernel: { version }, project, studyId: s.id, part: { step, stepRefused, faces: fileFaces(lent.faces) } };
  };
  const runRecord = async (s: Study, lent: LentBody, sent: StressTest, material: RunRecord["material"]): Promise<RunRecord | null> => {
    const part = await partRecord(s, lent);
    // H5j: the file's project holds the study as run (its shown load case alone), so a re-run turns it into this test.
    return part && { ...asRun(part, s), material, sent: structuredClone(sent) };
  };
  const heatRecord = async (s: HeatStudy, lent: LentBody, sent: HeatTest, material: HeatRunRecord["material"]): Promise<HeatRunRecord | null> => {
    const part = await partRecord(s, lent);
    return part && { ...part, material, sent: structuredClone(sent) };
  };

  /**
   * A heat Run (H4c): the set-up checked against the design now, then the kernel's heat test on the body Design builds
   * now, with the progress bar and Cancel as for stress. The answer is checked (heat-results.ts `heatAnswerProblem`:
   * the heat books balance) before it is shown; a refusal is said in words; a set-up changed meanwhile shows nothing.
   */
  /**
   * Runs `run` from its button `data`, and gives the button the focus back once it ends: the progress bar takes the
   * button's place meanwhile, so the focus fell to the page (bug-reports #52). Not when the person has moved on.
   */
  const keepFocus = async (data: string, run: () => Promise<void>) => {
    const had = panel.contains(doc.activeElement);
    await run();
    if (!had || !live || !awake || (doc.activeElement !== null && doc.activeElement !== doc.body)) return;
    panel.querySelector<HTMLElement>(`[data-testlab="${data}"]`)?.focus({ preventScroll: true });
  };

  const runHeat = async () => {
    await show(false);
    const s = heatStudy();
    if (!live || s === null || s.body === null || kind() !== "heat" || stoppedByPlan()) return;
    const problems = heatReady(s);
    if (problems.length > 0) {
      attempted = true;
      note = "Not run: fix what is said below first.";
      told = new Set(); // a second Run that is refused says so again
      draw();
      return;
    }
    const material = materialLibrary().get(s.material!);
    const thermal = material?.thermal;
    if (!material || !thermal) return; // heatProblems asks for a material with a conductivity
    const asked = JSON.stringify(s);
    const from = designKey(ctx.project); // what Design said when it began (A4-2)
    picking = null;
    heatResult = null;
    note = "";
    const run = beginRun();
    const stopListening = listenRun();
    draw();
    let said: string;
    let got: HeatResult | null = null;
    const tested = group.bodies.length > 1 ? group.bodies : null;
    try {
      // On a joined part (H4d) `on` carries each picked face's pieces, so a face the join cut heats or cools every piece.
      const test = async (lent: LentBody, on: StudyNow): Promise<{ refused: string } | { stopped: true } | { answer: HeatTestResult; test: HeatTest; record: HeatRunRecord | null }> => {
        const test = heatTestOf(s, on);
        if ("refused" in test) return test;
        if (run.cancelled) return { stopped: true };
        // The test file's record (H4e), a joined part's being the union's, as for stress.
        const record = await heatRecord(s, lent, test, { id: material.id, name: material.name, thermal: structuredClone(thermal) });
        if (run.cancelled) return { stopped: true };
        return { answer: await ctx.kernel.call("heat_test", lent.handle, test), test, record };
      };
      const out = tested
        ? await withJoined(lends, ctx.kernel, ctx.project, s, tested, test)
        : await lends.withBody(GEOMETRY_OWNER, ctx.project, s.body.ref, studyFaces(s).map((f) => f.ref), (lent) => test(lent, studyOn(s, lent.faces)));
      if (run.cancelled || "stopped" in out) said = STOPPED;
      else if ("refused" in out) said = `Not run: ${out.refused}`;
      else {
        const wrong = heatAnswerProblem(out.answer, out.test);
        if (wrong !== null) said = wrong;
        else {
          const part = tested ? { ...s, body: { ref: s.body.ref, label: `${listWords(tested.map((b) => b.label))}, joined` } } : s;
          got = heatResultOf(out.answer, out.test, heatSetUpOf(part, { name: material.name, conductivity: thermal.conductivity, limits: thermal.limits }), out.record);
          said = "";
        }
      }
    } catch (e) {
      said = run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED) ? STOPPED : `Not run: ${e instanceof KernelError ? kernelRefusalWords(e.message, s.mesh) : e instanceof Error ? e.message : String(e)}`;
    } finally {
      stopListening?.();
      endRun();
    }
    if (!live) return;
    const same = heatStudy();
    if (same === null || JSON.stringify(same) !== asked) {
      note = "The set-up changed while it ran, so that run's answer is not shown: press Run again.";
      draw();
      return;
    }
    note = said;
    if (got) {
      heatResult = got;
      const unit = currentTemperatureUnit(doc);
      announce(`Result: hottest ${temperatureWords(got.answer.hottest, unit)}, coldest ${temperatureWords(got.answer.coldest, unit)}.`);
      markRunDone(ctx.graph, studyNode(same.id), from, designKey(ctx.project));
    }
    draw();
    if (got) ctx.properties.querySelector<HTMLElement>(".testlab-results")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };

  /**
   * Check the mesh for a heat Run (H4k, heat-check.ts): the result's set-up solved on the Normal and the Fine mesh, one
   * body lent for both, with the progress bar and Cancel as for Run. The Run's own answer stands for its mesh when it
   * was Normal or Fine, so only the other is solved; after a Coarse run both are. Every answer is checked as Run's is
   * (`heatAnswerProblem`); a refusal is said in the section. The check is kept with the result it checked and dropped
   * with it; one that finishes after the set-up or the result changed is not shown.
   */
  const checkHeatMesh = async () => {
    const r = heatResult;
    const s = heatStudy();
    if (running || r === null || !live || s === null || s.body === null || staleNow() || checkStoppedByPlan(r)) return;
    const problems = heatReady(s);
    if (problems.length > 0) {
      attempted = true;
      note = "Not checked: fix what is said below first.";
      draw();
      return;
    }
    const asked = JSON.stringify(s);
    const had: HeatStudy["mesh"] = r.setUp.mesh ?? "normal";
    const need: ("normal" | "fine")[] = had === "normal" ? ["fine"] : had === "fine" ? ["normal"] : ["normal", "fine"];
    const run = beginRun(need.length);
    const stopListening = listenRun();
    picking = null;
    note = "";
    draw();
    let outcome: HeatCheck | { refused: string } | null = null;
    let fine: HeatResult | null = null;
    const tested = group.bodies.length > 1 ? group.bodies : null;
    try {
      const test = async (lent: LentBody, on: StudyNow): Promise<{ refused: string } | { stopped: true } | { normal: HeatTestResult; fine: HeatTestResult; test: HeatTest; fineSent: HeatTest | null }> => {
        const got: { normal?: HeatTestResult; fine?: HeatTestResult } = had === "normal" ? { normal: r.answer } : had === "fine" ? { fine: r.answer } : {};
        let base: HeatTest | null = null;
        let fineSent: HeatTest | null = null;
        for (const m of need) {
          const sent = heatTestOf({ ...s, mesh: m }, on);
          if ("refused" in sent) return sent;
          base = sent;
          if (m === "fine") fineSent = sent;
          if (run.cancelled) return { stopped: true };
          nextRun(run, need.indexOf(m), m === "fine" ? "Fine mesh: " : "Normal mesh: ");
          let answer: HeatTestResult;
          try {
            answer = await ctx.kernel.call("heat_test", lent.handle, sent);
          } catch (e) {
            if (run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED)) return { stopped: true };
            if (e instanceof KernelError) return { refused: kernelRefusalWords(e.message, m) };
            throw e;
          }
          const wrong = heatAnswerProblem(answer, sent);
          if (wrong !== null) return { refused: wrong };
          got[m] = answer;
        }
        return got.normal && got.fine && base ? { normal: got.normal, fine: got.fine, test: base, fineSent } : { refused: "one of the two runs is missing." };
      };
      const out = tested
        ? await withJoined(lends, ctx.kernel, ctx.project, s, tested, test)
        : await lends.withBody(GEOMETRY_OWNER, ctx.project, s.body.ref, studyFaces(s).map((f) => f.ref), (lent) => test(lent, studyOn(s, lent.faces)));
      if (run.cancelled || "stopped" in out) note = STOPPED;
      else if ("refused" in out) outcome = { refused: `Not checked: ${out.refused}` };
      else {
        outcome = heatCheckOf(out.normal, out.fine, out.test);
        // H4l: the Fine run, to show in the Run's place; none when the Run was Fine (it is the Run).
        if (out.fineSent !== null) fine = fineHeatResultOf(r, out.fine, out.fineSent);
      }
    } catch (e) {
      if (run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED)) note = STOPPED;
      else outcome = { refused: `Not checked: ${e instanceof Error ? e.message : String(e)}` };
    } finally {
      stopListening?.();
      endRun();
    }
    if (!live) return;
    const same = heatStudy();
    if (same === null || JSON.stringify(same) !== asked || heatResult !== r) {
      note = "The set-up changed while the mesh was checked, so the check is not shown: press Check the mesh again.";
      draw();
      return;
    }
    if (outcome !== null) heatCheck = { of: r, outcome, fine };
    draw();
    ctx.properties.querySelector<HTMLElement>(".testlab-meshcheck")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };

  const runStudy = async () => {
    if (running) return;
    if (kind() === "heat") return runHeat();
    await show(false);
    const s = study();
    if (!live || s === null || s.body === null || stoppedByPlan()) return;
    const problems = refused !== null ? [refused] : readyProblems(s, [...group.missing, ...(now?.lost ?? [])], caseName());
    if (problems.length > 0) {
      attempted = true;
      note = "Not run: fix what is said below first.";
      told = new Set(); // a second Run that is refused says so again
      draw();
      return;
    }
    const material = materialLibrary().get(s.material!);
    const mechanical = material?.mechanical;
    if (!material || !mechanical) return; // readyProblems asks for a material; the library's materials all have numbers
    const asked = JSON.stringify(s);
    const from = designKey(ctx.project); // what Design said when it began (A4-2)
    // H5j2: this Run marks the study up to date, so the other cases' answers kept from before the design changed go.
    if (staleNow()) dropKept();
    picking = null;
    result = null;
    note = "";
    const run = beginRun();
    const stopListening = listenRun();
    draw();
    let said: string;
    let got: Result | null = null;
    const tested = group.bodies.length > 1 ? group.bodies : null;
    try {
      const test = async (lent: LentBody, on: StudyNow) => {
        const left = readyProblems(s, on.lost, caseName());
        if (left.length > 0) return { refused: left.join(" ") };
        const test = stressTestOf(s, on, mechanical);
        if ("refused" in test) return test;
        if (run.cancelled) return { stopped: true as const };
        // A joined part's record is the union's: its STEP and faces, which the test's face numbers are on.
        const record = await runRecord(s, lent, test, { id: material.id, name: material.name, mechanical });
        if (run.cancelled) return { stopped: true as const };
        return { answer: await ctx.kernel.call("stress_test", lent.handle, test), strength: test.strength, loads: test.loads, record };
      };
      const out = tested
        ? await withJoined(lends, ctx.kernel, ctx.project, s, tested, test)
        : await lends.withBody(GEOMETRY_OWNER, ctx.project, s.body.ref, studyFaces(s).map((f) => f.ref), (lent) => test(lent, studyOn(s, lent.faces)));
      if (run.cancelled || "stopped" in out) said = STOPPED;
      else if ("refused" in out) said = `Not run: ${out.refused}`;
      else {
        const wrong = answerProblem(out.answer, out.strength, out.loads);
        if (wrong !== null) said = wrong;
        else {
          const part = tested ? { ...s, body: { ref: s.body.ref, label: `${listWords(tested.map((b) => b.label))}, joined` } } : s;
          got = resultOf(out.answer, { name: material.name, mechanical }, setUpOf(part), out.record);
          said = ""; // a join's notes (faces made one) are said by its check, beside the status, while the set-up stands
        }
      }
    } catch (e) {
      said = run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED) ? STOPPED : `Not run: ${e instanceof KernelError ? kernelRefusalWords(e.message, s.mesh) : e instanceof Error ? e.message : String(e)}`;
    } finally {
      stopListening?.();
      endRun();
    }
    if (!live) return;
    const same = study();
    if (same === null || JSON.stringify(same) !== asked) {
      note = "The set-up changed while it ran, so that run's answer is not shown: press Run again.";
      draw();
      return;
    }
    note = said;
    if (got) {
      result = got;
      announce(resultWords(got));
      markRunDone(ctx.graph, studyNode(same.id), from, designKey(ctx.project));
      ran = true;
    }
    draw();
    // The answer is below the set-up: brought into the panel's view (not in every DOM).
    if (got) ctx.properties.querySelector<HTMLElement>(".testlab-results")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };

  /**
   * Run all cases (H5j2): every load case of the stress study tested by the kernel in turn on one lent body (or one
   * joined part), each answer checked as Run's is, with the progress bar naming the case and Cancel stopping between
   * cases (and the test under way). Nothing runs until every case is ready. The answers are kept by case; the worst is
   * shown. A refusal or Cancel part way keeps the cases already worked out; a set-up changed meanwhile keeps none.
   */
  const runAllCases = async () => {
    if (running || kind() === "heat") return;
    await show(false);
    const full = stressStudy();
    if (!live || full === null || full.body === null || full.cases === undefined || stoppedByPlan()) return;
    const shownNow = study();
    const problems = refused !== null ? [refused] : allCasesProblems(full, [...group.missing, ...(shownNow === null ? [] : joinProblems(shownNow)), ...(now?.lost ?? [])]);
    if (problems.length > 0) {
      attempted = true;
      note = "Not run: fix what is said below first.";
      told = new Set(); // a second Run that is refused says so again
      draw();
      // Each case's problems, not only the shown one's: said in the status (the panel shows the shown case's own).
      const list = panel.querySelector(".testlab-page-status");
      if (list) {
        const ul = doc.createElement("ul");
        ul.className = "testlab-page-problems";
        problems.forEach((p, i) => {
          const li = doc.createElement("li");
          li.textContent = p;
          ul.append(...(i > 0 ? [" "] : []), li);
        });
        list.querySelector(".testlab-page-problems")?.remove();
        list.append(" ", ul);
        tellNew([note, ...problems]);
      }
      return;
    }
    const material = materialLibrary().get(full.material!);
    const mechanical = material?.mechanical;
    if (!material || !mechanical) return; // readyProblems asks for a material; the library's materials all have numbers
    const asked = JSON.stringify(full);
    const from = designKey(ctx.project); // what Design said when it began (A4-2)
    const cases = full.cases;
    // Answers kept from before the design changed are not this design's: none is kept beside the new ones.
    if (staleNow()) dropKept();
    picking = null;
    note = "";
    const run = beginRun(cases.length);
    const stopListening = listenRun();
    draw();
    const got = new Map<string, Result>();
    let said = "";
    const tested = group.bodies.length > 1 ? group.bodies : null;
    const label = tested ? `${listWords(tested.map((b) => b.label))}, joined` : null;
    type Out = { refused: string } | { stopped: true } | { done: true };
    try {
      const test = async (lent: LentBody, on: StudyNow): Promise<Out> => {
        // Lent once for every case's faces: what is lost is the whole study's, said before anything runs.
        if (on.lost.length > 0) return { refused: on.lost.join(" ") };
        // One test file record for the part (its STEP and faces), each case's file holding that case as run.
        const part = await partRecord(full, lent);
        for (const [i, c] of cases.entries()) {
          if (run.cancelled) return { stopped: true };
          const s = caseStudy(full, c.id);
          nextRun(run, i, caseStage(c.name, i, cases.length));
          const sent = stressTestOf(s, on, mechanical);
          if ("refused" in sent) return { refused: `${c.name}: ${sent.refused}` };
          let answer: StressTestResult;
          try {
            answer = await ctx.kernel.call("stress_test", lent.handle, sent);
          } catch (e) {
            if (run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED)) return { stopped: true };
            return { refused: `${c.name}: ${e instanceof KernelError ? kernelRefusalWords(e.message, s.mesh) : e instanceof Error ? e.message : String(e)}` };
          }
          // Cancel pressed while this case worked, and the kernel finished it anyway: it is not kept (Cancel wins).
          if (run.cancelled) return { stopped: true };
          const wrong = answerProblem(answer, sent.strength, sent.loads);
          if (wrong !== null) return { refused: `${c.name}: ${wrong}` };
          const record = part && { ...asRun(part, s), material: { id: material.id, name: material.name, mechanical }, sent: structuredClone(sent) };
          const shownAs = label !== null ? { ...s, body: { ref: s.body!.ref, label } } : s;
          got.set(c.id, resultOf(answer, { name: material.name, mechanical }, setUpOf(shownAs), record));
        }
        return { done: true };
      };
      const out: Out = tested
        ? await withJoined(lends, ctx.kernel, ctx.project, full, tested, test)
        : await lends.withBody(GEOMETRY_OWNER, ctx.project, full.body.ref, studyFaces(full).map((f) => f.ref), (lent) => test(lent, studyOn(full, lent.faces)));
      if ("stopped" in out || run.cancelled) said = `Stopped: ${partWords(got.size, cases.length)}`;
      else if ("refused" in out) said = `Not run: ${sentence(out.refused)} ${partWords(got.size, cases.length)}`;
    } catch (e) {
      said =
        run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED)
          ? `Stopped: ${partWords(got.size, cases.length)}`
          : `Not run: ${sentence(e instanceof Error ? e.message : String(e))} ${partWords(got.size, cases.length)}`;
    } finally {
      stopListening?.();
      endRun();
    }
    if (!live) return;
    const same = stressStudy();
    if (same === null || JSON.stringify(same) !== asked) {
      note = "The set-up changed while it ran, so that run's answers are not shown: press Run all cases again.";
      draw();
      return;
    }
    if (got.size > 0) {
      // The cases worked out replace what was kept for them; the worst is shown (the shown one's put by first).
      const shownId = shownCaseOf(same, shownCase)!.id;
      if (result !== null && !got.has(shownId)) kept.set(shownId, { result, meshCheck: checkNow(), fineShownFor });
      for (const [id, r] of got) kept.set(id, { result: r, meshCheck: null, fineShownFor: null });
      result = null;
      const worst = worstCase(cases.map((c) => ({ id: c.id, name: c.name, result: kept.get(c.id)?.result ?? null })))!;
      const back = kept.get(worst.id)!;
      kept.delete(worst.id);
      shownCase = worst.id;
      result = back.result;
      announce(`${cases.length > 1 ? `Worst case, ${worst.name}. ` : ""}${resultWords(back.result)}`);
      meshCheck = back.meshCheck;
      fineShownFor = back.fineShownFor;
      ran = true;
      probes = null;
      // Every case worked out on the design as it is still: up to date; the design changed meanwhile: out of date (A4-2).
      if (got.size === cases.length) markRunDone(ctx.graph, studyNode(same.id), from, designKey(ctx.project));
      else if (from !== designKey(ctx.project) && ctx.graph.has(studyNode(same.id))) ctx.graph.markStale(studyNode(same.id));
    }
    note = said;
    draw();
    await show(false);
    if (got.size > 0) ctx.properties.querySelector<HTMLElement>(".testlab-case-verdicts")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };

  /**
   * Check the mesh (H4h, mesh-check.ts): the shown result's set-up solved on the Normal and the Fine mesh, one body lent
   * for both, with the progress bar and Cancel as for Run. The Run's own answer stands for its mesh when it was Normal
   * or Fine, so only the other is solved; after a Coarse run both are. Every answer is checked as Run's is; a refusal is
   * said in the section. The check is kept with the result it checked and dropped with it; one that finishes after the
   * set-up or the result changed is not shown.
   */
  const checkMesh = async () => {
    const r = result;
    const s = study();
    if (running || r === null || !live || s === null || s.body === null || staleNow() || checkStoppedByPlan(r)) return;
    const problems = refused !== null ? [refused] : readyProblems(s, [...group.missing, ...joinProblems(s), ...(now?.lost ?? [])], caseName());
    if (problems.length > 0) {
      attempted = true;
      note = "Not checked: fix what is said below first.";
      draw();
      return;
    }
    const material = materialLibrary().get(s.material!);
    const mechanical = material?.mechanical;
    if (!material || !mechanical) return; // readyProblems asks for a material; the library's materials all have numbers
    const asked = JSON.stringify(s);
    const had: MeshSize = r.setUp.mesh ?? "normal";
    const need: ("normal" | "fine")[] = had === "normal" ? ["fine"] : had === "fine" ? ["normal"] : ["normal", "fine"];
    const run = beginRun(need.length);
    const stopListening = listenRun();
    picking = null;
    note = "";
    draw();
    let outcome: MeshCheck | { refused: string } | null = null;
    /** The test sent for Fine (H4j: the Fine run's test file re-runs it). */
    let fineSent: StressTest | null = null;
    let fine: Result | null = null;
    const tested = group.bodies.length > 1 ? group.bodies : null;
    try {
      const test = async (lent: LentBody, on: StudyNow): Promise<{ refused: string } | { stopped: true } | { normal: StressTestResult; fine: StressTestResult }> => {
        const left = readyProblems(s, on.lost, caseName());
        if (left.length > 0) return { refused: left.join(" ") };
        const got: { normal?: StressTestResult; fine?: StressTestResult } = had === "normal" ? { normal: r.answer } : had === "fine" ? { fine: r.answer } : {};
        for (const m of need) {
          const sent = stressTestOf({ ...s, mesh: m }, on, mechanical);
          if ("refused" in sent) return sent;
          if (run.cancelled) return { stopped: true };
          nextRun(run, need.indexOf(m), m === "fine" ? "Fine mesh: " : "Normal mesh: ");
          let answer: StressTestResult;
          try {
            answer = await ctx.kernel.call("stress_test", lent.handle, sent);
          } catch (e) {
            if (run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED)) return { stopped: true };
            if (e instanceof KernelError) return { refused: kernelRefusalWords(e.message, m) };
            throw e;
          }
          const wrong = answerProblem(answer, sent.strength, sent.loads);
          if (wrong !== null) return { refused: wrong };
          got[m] = answer;
          if (m === "fine") fineSent = sent;
        }
        return got.normal && got.fine ? { normal: got.normal, fine: got.fine } : { refused: "one of the two runs is missing." };
      };
      const out = tested
        ? await withJoined(lends, ctx.kernel, ctx.project, s, tested, test)
        : await lends.withBody(GEOMETRY_OWNER, ctx.project, s.body.ref, studyFaces(s).map((f) => f.ref), (lent) => test(lent, studyOn(s, lent.faces)));
      if (run.cancelled || "stopped" in out) note = STOPPED;
      else if ("refused" in out) outcome = { refused: `Not checked: ${out.refused}` };
      else {
        outcome = meshCheckOf(out.normal, out.fine);
        // H4j: the Fine run, to show in the Run's place; none when the Run was Fine (it is the Run).
        if (had !== "fine") fine = fineResultOf(r, out.fine, fineSent);
      }
    } catch (e) {
      if (run.cancelled || (e instanceof KernelError && e.message === KERNEL_TEST_STOPPED)) note = STOPPED;
      else outcome = { refused: `Not checked: ${e instanceof Error ? e.message : String(e)}` };
    } finally {
      stopListening?.();
      endRun();
    }
    if (!live) return;
    const same = study();
    if (same === null || JSON.stringify(same) !== asked) {
      note = "The set-up changed while the mesh was checked, so the check is not shown: press Check the mesh again.";
      draw();
      return;
    }
    if (outcome !== null) meshCheck = { of: r, outcome, fine };
    draw();
    ctx.properties.querySelector<HTMLElement>(".testlab-meshcheck")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };

  const offTyping = watchTyping(panel);
  const ready = show(true);
  const offGraph = ctx.graph.onChange(() => {
    if (live) drawState();
  });
  // H5c2: a new °C/°F choice in Settings words the heat page again (asleep, its wake draws it anyway). Only the words
  // change: nothing is stored, so no undo step, and nothing is run again.
  const onTemperature = () => {
    if (live && awake && kind() === "heat") draw();
  };
  doc.addEventListener(TEMPERATURE_EVENT, onTemperature);
  // A plan starting or ending, or someone signing in or out: what may be used changed, never the study or its result.
  const offPlan = onPlanGate(() => {
    if (live && awake) draw();
  });
  // R2c: the sheet put away by hand while picking brings up the view's Done chip; opened again, the chip goes.
  const onSheet = (e: Event) => {
    const open = (e as CustomEvent<{ open?: boolean } | null>).detail?.open;
    if (typeof open !== "boolean") return;
    sheetShut = !open;
    if (!open) openedSheet = false; // A6-1: once shut, a sheet opened again by hand is the person's, kept on leaving
    if (live && awake) showViewHint();
  };
  // H5g3: turned between a phone's width and a wider one, the set-up is drawn again as steps or as one page.
  const onPhone = () => {
    if (live && awake) draw();
  };
  phoneQuery?.addEventListener?.("change", onPhone);
  // The bar can wrap onto another row as the window changes size: the sheet keeps clear of it.
  doc.defaultView?.addEventListener("resize", liftSheet);
  ctx.properties.addEventListener("properties-sheet", liftSheet); // the shell opens and shuts the sheet (main.ts)
  ctx.properties.addEventListener("properties-sheet", onSheet);
  if (phoneNow()) reveal(); // UI review R2: on a phone TestLab's set-up is its sheet, so it opens with TestLab
  return {
    ready,
    // A situation being answered has stored nothing yet: Undo closes just it, never the design's last step (bug-reports #65, L7-6).
    openTool: () => (guide === null ? null : { name: guide.sit.name, cancel: cancelGuide }),
    sleep() {
      flashOff(); // before the next workspace draws its own selection
      awake = false;
      stopChoosing();
      partsShown = false;
      framedBody = framedBody === ALL_PARTS ? null : framedBody; // framed afresh on the way back
      picking = null; // picking ends when TestLab is left; it never waits for a tap on another workspace's view
      showViewHint();
      ctx.viewport.onPick = null;
      ctx.viewport.pickWants = null;
      ctx.viewport.onHover = null;
      for (const id of shownOverlays) ctx.viewport.clearOverlay(id);
      shownOverlays = [];
      clearScale();
      ctx.viewport.showColourMap?.(null);
      ctx.viewport.showPins?.([]); // the probes' labels are TestLab's (they come back on wake while the result is shown)
      ctx.viewport.showAimArrows?.([], null); // and the loads' drag arrows (H5c3)
      aimDrag = null;
      viewShows = null; // the next workspace draws its own body
      concealOwnSheet(); // A6-1: the sheet TestLab opened goes with TestLab
      liftSheet(); // asleep: the sheet's place is the shell's again, for the next workspace
    },
    wake() {
      awake = true;
      note = ""; // the last action's words (a Run's "checked") were about the design as it was
      void show(false); // the design may have changed while another workspace was on screen
      if (phoneNow()) reveal(); // UI review R2: on a phone TestLab's set-up is its sheet, so it opens with TestLab
    },
    unmount() {
      doc.removeEventListener(TEMPERATURE_EVENT, onTemperature);
      if (pressTimer !== null) clearTimeout(pressTimer);
      doc.removeEventListener("pointerup", onRelease);
      doc.removeEventListener("pointercancel", onRelease);
      phoneQuery?.removeEventListener?.("change", onPhone);
      doc.defaultView?.removeEventListener("resize", liftSheet);
      ctx.properties.removeEventListener("properties-sheet", liftSheet);
      ctx.properties.removeEventListener("properties-sheet", onSheet);
      if (awake) parts.dark();
      if (awake) flashOff();
      else if (flash !== null) clearTimeout(flash);
      live = false;
      offGraph();
      offPlan();
      offTyping();
      if (awake) {
        ctx.viewport.onPick = null;
        ctx.viewport.pickWants = null;
        ctx.viewport.onHover = null;
        for (const id of shownOverlays) ctx.viewport.clearOverlay(id);
        ctx.viewport.showColourMap?.(null);
        ctx.viewport.showAimArrows?.([], null);
        ctx.viewport.showPins?.([]);
      }
      list.remove();
      panel.remove();
      clearScale();
      viewHint.remove();
      viewDone.remove();
      liftSheet(); // not live: the sheet's place is the shell's again
    },
  };
}
