// The app shell: one project, one kernel, one viewport, and a switcher
// between workspaces. Each workspace fills the layout slots around the
// shared viewport (toolbar above, browser floating over its top left,
// properties right, a workspace's timeline in a thin row along the bottom); the
// viewport is shared, so switching keeps the camera and what is on screen.
// Workspaces stay warm (X7): each gets slots of its own the first time it is
// shown in a pane, and switching swaps whole slots in and out and puts the
// workspace to sleep or wakes it, so a switch rebuilds nothing. Split view (X3) shows a second workspace
// beside the first, in slots of its own, with its own camera on the same
// scene and the same project and selection. Change notes (X5) show over
// each pane's viewport, for the workspace in that pane.
/// <reference types="vite/client" />
// First, before any module that starts work: a framed page stops here (audit S10).
import { pressFailed, shellPresses } from "./shell-presses.ts";
import { checkMeshCache, type CacheCheck } from "./mesh-cache-check.ts";
import { showSavedShapes, type SavedShapesShown } from "./saved-shapes.ts";
import type { ReadMeshCache } from "@fission/open-format";
import { fileNotice, isNewer, newerWords } from "./file-notice.ts";
import { pageShareSwitch } from "./share-switch.ts";
import { pageLiveSwitch } from "./live-switch.ts";
import "./frame-guard.ts";
import { followFileNotice, hideNotice, placings, showNotice } from "./app-notice.ts";
import { finishLandingPicks, loadRobotArm } from "./landing.ts";
/** The robot arm's file name when the landing page opens it (its project keeps the name inside it). */
const ROBOT_ARM_FILE = "Six-axis robot arm.spindle";
import "@fission/ui/theme.css";
// Every feature's own styles (src/styles/<feature>.css in packages/ui and the
// workspaces), loaded without a list, so two features never edit one file.
import.meta.glob(["../../../packages/ui/src/styles/*.css", "../../../packages/print/src/styles/*.css", "../../../workspaces/*/src/styles/*.css"], { eager: true });
import { type FileFormat, ActionRegistry, CLIPBOARD_CHORDS, chordLabel, chordOf, parseChord, SHELL_SHORTCUTS, ShortcutTable, type Chord, ChangeNotes, DependencyGraph, DownstreamRegistry, emptyProject, FILE_FORMATS, formatInfo, headBytesFor, leaveOutUnknown, notKeptWords, projectFromJson, readProjectFile, writeProjectFile, type PackageCarry, routeFiles, unknownQuestion, unreadableMessage, type FileHead, projectToJson, RepresentationRegistry, createHistory, KernelClient, createSelection, type ChangeNote, type MountedWorkspace, type Project, type SavedHistory, type GeometryReference, type SharedViewport, type WorkspaceContext, type WorkspaceId, type WorkspacePlugin, workspaceName, previews } from "@fission/core";
import { ProjectGone, shellTabs, Stayed, type ShellTabs } from "./design-tabs.ts";
import type { LiveShell } from "@fission/live";
import { keepTyping } from "./keep-typing.ts";
import { showAppVersion, startKeyFocus, sendBugReport, historyPanel, baseNameOf, startDesignDefaults, readGridSize, readGridSnap, readBuildTimes, bugReportEndpoint, feedbackDialog, shrinkPicture, startCounts, startPresence, countUsage, firstBodyMade, COUNTS_KEY, changeNote, fileMenu, fileSections, shellCommands, NEW_ID, type FileMenuParts, holdSkeleton, type HeldSkeleton, keepTypingVisible, PLAIN_PROJECT_KIND, PROJECT_KIND, repeatGuard, saveFile, type FileHandle, iconSvg, openElsewhere, parseWhatsNew, defaultSplit, workspaceEta, SPLIT_MIN_WIDTH_PX, splitChoices, WarmPool, fillSettings, SETTINGS_KEY, SettingsStore, startTheme, startUnits, readUnitChoice, startTemperatures, readTemperatureChoice, startMouse, readMouseChoice, startTooltips, readThemeChoice, applyCustom, readCustom, withIcon, LAB_FOR, startLabRail, workspaceSwitcher, homeScreen, projectNameBox, HOME_MOTION_KEY, motionChoiceOf, type MotionChoice, shortcutsDialog, whatsNewDialog, settingsDialog } from "@fission/ui";
import { paneViewports, Viewer, type ViewportView } from "@fission/viewport";
import { bringForward, forget, indexedDbKeyValue, projectPictures, listWithHeld, openAsStored, MAX_PROJECT_NAME, ProjectChangedError, rename as renameKept, keepStorage, keptEntry, localStore, OPENING_KEY, recoverUnsaved, reopenGuard, startAutosave, STORAGE_ANSWER_MS, storedCopyOf, type Autosave, type ProjectSummary, type AutosaveStatus, type OpeningChannel } from "@fission/storage";
import { listedProjects } from "./projects.ts";
import { startPrintLog } from "./print-log.ts";
import { versionList, versionTime, type VersionPlace } from "@fission/ui";
import { announcer, greyOut, isGreyed, watchScrollMore } from "@fission/ui";
import { createAssistant } from "./assistant.ts";
import { startOffline } from "./offline.ts";
import { reloadToLatest } from "./app-reload.ts";
import { openLatest, watchKernel } from "./kernel-lost.ts";
import { watchChunks } from "./chunk-lost.ts";
import { helperFits } from "./demo-steps.ts";
import { startPhoneFloat } from "./phone-float.ts";
import { sheetDrag } from "./sheet-drag.ts";
import { watchSheetCover } from "./sheet-cover.ts";
import { liftOverSheets } from "./undo-lift.ts";
import { saveSaid } from "./save-said.ts";
import { appLoaded } from "./loading.ts";
import { letGoOfOldDesign } from "./new-design.ts";
import { ALL_WORKSPACES_SWITCH, greyedInMenu, listedWorkspaces } from "./listed-workspaces.ts";
import { BodyCache, designWorkspace } from "@fission/design";
import { renderWorkspace } from "@fission/render";
import { heatShown, simulateWorkspace, testlabShown } from "@fission/simulate";
import { manufactureWorkspace } from "@fission/manufacture";
import { laserShown, laserWorkspace } from "@fission/laser";
import { slicePageWorkspace } from "@fission/slice";
import { circuitWorkspace } from "@fission/circuit";
import { vectorWorkspace } from "@fission/vector";
import { imageWorkspace } from "@fission/image";
import { layoutWorkspace } from "@fission/layout";
import { videoWorkspace } from "@fission/video";
import { keptSteps } from "./kept-steps.ts";
import { showNo3d, webglWorks } from "./no-3d.ts";
import "./styles/no-3d.css";
import "./styles/high-contrast.css";
import "./styles/saved-shapes.css";

// No 3D drawing in this browser (bug hunt 2026-11-18 D-11): say so where the loading shapes are and start nothing, rather
// than shimmer for good over an uncaught error. The wait never settles, so nothing below runs.
if (!webglWorks(document)) {
  showNo3d(document);
  await new Promise<never>(() => {});
}

const workspaces: WorkspacePlugin[] = [
  designWorkspace,
  renderWorkspace,
  simulateWorkspace,
  manufactureWorkspace,
  laserWorkspace,
  slicePageWorkspace,
  circuitWorkspace,
  vectorWorkspace,
  imageWorkspace,
  layoutWorkspace,
  videoWorkspace,
];

// Whether the ?test-hooks debug surface is built in (vite.config.ts): true in dev and the
// test build, false in the live Pages build, where the whole surface below is dropped (audit S12).
declare const __TEST_HOOKS__: boolean;
// The browser test of a kernel lost mid-call (e2e/kernel-lost.mjs) shortens its deadline with ?test-hooks&kernel-deadline=<ms>.
const hooks = new URLSearchParams(location.search);
const kernel = new KernelClient({ floorMs: (__TEST_HOOKS__ && hooks.has("test-hooks") && Number(hooks.get("kernel-deadline"))) || undefined });
// The kernel's files missing (a deploy since this page loaded, or the network): say which, and recover (kernel-lost.ts).
watchKernel(kernel);
// Opened on a build a deploy has replaced (kept by the browser): open the new one before the user starts (kernel-lost.ts).
if (import.meta.env.PROD) openLatest();
// A lazily loaded part of the app's code gone with a deploy, or the network: the same two answers (chunk-lost.ts).
watchChunks();
// The one conversion layer: every workspace says what it can hand over.
const representations = new RepresentationRegistry();
for (const w of workspaces) w.registerRepresentations?.(representations, kernel);
// The shell opens whole projects, dropped or pasted like any other file (X6).
representations.registerImporter({
  formats: ["project"],
  workspace: null,
  // In its turn (shell-presses.ts): an OK the kernel is still checking lands before another project takes the open one's
  // place (opened at once, the step was dropped from the project left behind without a word: app-wide hunt 2026-11-14,
  // S-1), and what is pressed meanwhile is for the project it brings.
  open: (name, bytes) => presses.replacing(() => openFile(name, bytes)),
});
async function openFile(name: string, bytes: Uint8Array) {
  // A browser that can't keep projects holds the design on screen nowhere else: Open asks before it replaces one
  // with changes (it was gone without a question, export hunt 2026-11-12, #644 item 2). A file that can't be read
  // is refused first, in its own words, so no one is asked about an Open that won't happen.
  if (!(await leaveLiveFirst())) return; // in a live session: asked to leave first, and stayed
  // A package (.spindle plan PR 3) opens from its history part's exact bytes, its caches ignored; a damaged one is
  // refused here, naming its error code, before anything is asked or replaced. A plain file goes on as it always has.
  const file = await readProjectFile(bytes);
  // The same when it kept them until its storage filled up (bug-reports #80).
  if (await lostIfReplaced()) {
    projectFromJson(file.history, workspaces);
    if (!goAnyway(`Open "${name}"`)) return;
  }
  openProject(file.history, name, notKeptWords(file.notKept), file.carry);
  if (file.unknown.length > 0) askUnknown(file.unknown);
  // Its mesh cache always loses (.spindle plan PR 5): shown at once while Design rebuilds the design from its history
  // (5a2), taken away the moment the rebuild is drawn, then the two compared.
  if (file.mesh !== null) {
    if (current === "design") showSaved(file.mesh);
    void compareMeshCache(file.mesh, ctx.project.workspaces.design);
  }
}
/** The opened package's saved shapes while its design rebuilds (5a2); null when none show. */
let savedShown: SavedShapesShown | null = null;
/** Shows `cache` in place of the opening skeleton until the opened design is on screen, or another project replaces it. */
function showSaved(cache: ReadMeshCache) {
  const shown = showSavedShapes(viewer, $("viewport"), cache);
  if (!shown.showing) return;
  savedShown = shown;
  void openingSkeleton?.done(); // the shapes are the loading picture
  // The rebuild drawn takes their place itself (Viewer.showBody); one that drew no body (every item failed) ends them here.
  void shownOnScreen().then(() => savedShown === shown && endSaved());
}
function endSaved() {
  savedShown?.end();
  savedShown = null;
}
/** The mesh cache checks made since the page loaded (read by e2e/save-package.mjs). */
const cacheChecks: CacheCheck[] = [];
/** Once the opened design `opened` is drawn: its package's mesh cache compared with the rebuild, and logged. Never changes what shows. */
async function compareMeshCache(cache: ReadMeshCache, opened: unknown) {
  await shownOnScreen();
  const view = pool.entries().find((e) => e.id === "design")?.instance.view;
  // Built and drawn by now (its `ready`); a change since, or a rebuild it started, means nothing to compare.
  const check = checkMeshCache(cache, view?.drawnMeshes?.() ?? null, opened, kernelBuild);
  cacheChecks.push(check);
  (check.result === "differs" ? console.warn : console.info)(check.words);
}
// The one action registry: the verbs each workspace offers for a selection.
const actions = new ActionRegistry();
for (const w of workspaces) w.registerActions?.(actions);
// The one downstream registry: what each workspace makes from the design (Design shows them as chips).
const downstream = new DownstreamRegistry();
for (const w of workspaces) w.registerDownstream?.(downstream);
// The workspaces DESIGN ▾ lists (listed-workspaces.ts); the rest stay built in, opened by their links.
const everyWorkspace = new URLSearchParams(location.search).has(ALL_WORKSPACES_SWITCH) || previews().all;
const listed = listedWorkspaces(workspaces, everyWorkspace);
const workspaceTitle = (id: WorkspaceId) => workspaces.find((w) => w.id === id)?.title ?? id;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
// Optional accounts (accounts.config.mjs): with the switch off, the build has no account code and contacts no service.
declare const __ACCOUNTS__: { url: string; anonKey: string } | null;
/** The home screen (home.config.mjs): the app opens on it over the last project; off in the shipped build until released. */
declare const __HOME_SCREEN__: boolean;
const HOME_SCREEN = __HOME_SCREEN__ || previews().all;
/** The design tabs (tabs.config.mjs; also on with the home screen, which is built with them): off until released. */
declare const __DESIGN_TABS__: boolean;
const DESIGN_TABS = __DESIGN_TABS__ || previews().all;
/** The account code's hooks once it has started (only with accounts on): My designs. */
let accountHooks: import("./account.ts").AccountHooks | null = null;
/**
 * A small picture of the largest 3D view on screen for My designs (192 × 128, WebP, else PNG or JPEG under 32 KiB),
 * or null when there is none. The views keep their last frame (preserveDrawingBuffer), so this reads what is shown.
 */
function pictureOfView(): string | null {
  try {
    const shown = [...document.querySelectorAll<HTMLCanvasElement>("canvas")].filter((c) => !c.closest("dialog") && c.width > 0 && c.height > 0 && c.getBoundingClientRect().width > 0);
    const view = shown.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!view) return null;
    const w = 192, h = 128;
    const out = document.createElement("canvas");
    Object.assign(out, { width: w, height: h });
    const g = out.getContext("2d");
    if (!g) return null;
    // Cover: the middle of the view, cut to 3:2.
    const scale = Math.max(w / view.width, h / view.height);
    const sw = w / scale, sh = h / scale;
    g.drawImage(view, (view.width - sw) / 2, (view.height - sh) / 2, sw, sh, 0, 0, w, h);
    for (const [type, q] of [["image/webp", 0.75], ["image/jpeg", 0.7], ["image/png", undefined]] as const) {
      const url = out.toDataURL(type, q);
      if (url.startsWith(`data:${type};base64,`) && url.length <= 32 * 1024) return url;
    }
    return null;
  } catch {
    return null; // a view that can't be read (a lost WebGL context, a tainted canvas): no picture this time
  }
}
// The one viewer (one scene); each workspace on screen sees it through a
// pane of its own: its own camera, the viewer's body, selection and picks.
const viewer = new Viewer($("viewport"));
// While a kernel call has worked a while (a stress or heat test, a Combine, a join of many bodies), every view draws
// quiet frames, so on an old computer the kernel's worker isn't starved by redraws of a scene that isn't changing
// (core long-calls.ts; slow-PC bench, 16 Dec 2026). The kernel is its own owner of the quiet, beside each pane's rebuilds.
kernel.onLong((on) => viewer.setQuiet(on, kernel));
const pane = paneViewports(viewer);
/** Redraws the Undo and Redo buttons (set once they exist, below): a tool's panel opened or closed (issue #520). */
let refreshUndoRedo = () => {};
const ctx: WorkspaceContext = {
  project: emptyProject(),
  projectChanged: (label, mergeKey) => projectChanged(label, mergeKey),
  kernel,
  // A helper kernel where the computer can spare one (Combine's exact preview): its own worker, never the app's kernel.
  helperKernel: () => {
    if (!helperFits()) return null;
    const helper = new KernelClient();
    // The browser check of a slow preview (e2e/live-previews-3.mjs) holds the helper's first call with ?test-hooks&helper-delay=<ms>.
    let delay = (__TEST_HOOKS__ && hooks.has("test-hooks") && Number(hooks.get("helper-delay"))) || 0;
    if (delay === 0) return helper;
    return {
      call: (async (op: Parameters<typeof helper.call>[0], ...args: unknown[]) => {
        const wait = delay;
        delay = 0;
        await new Promise((r) => setTimeout(r, wait));
        return (helper.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args);
      }) as typeof helper.call,
      close: (words?: string) => helper.close(words),
    };
  },
  selection: createSelection(),
  history: null!, // created just below: it captures the project as it starts
  graph: new DependencyGraph(),
  // The page's first slots; each workspace gets slots of its own (paneCtx, X7).
  toolbar: $("toolbar"),
  browser: $("browser"),
  properties: $("properties"),
  timeline: $("timeline"),
  viewport: pane(viewer.main),
  representations,
  actions,
  downstream,
  changeNotes: new ChangeNotes(),
  openWorkspace: (id) => openFrom("main", id),
  workspaceTitle,
  openFile: () => $("open-file").click(),
  // A new design in place of the saved or opened one: its file and name go, so Save asks where (app hunt 2026-11-04).
  // Undo puts the file back with the design (issue #520): the design as it was is kept with its file, the cleared one with none.
  startedFresh: () => {
    fileOf(projectToJson(ctx.project), { handle: savedTo, name: projectFile, carry });
    savedTo = null;
    projectFile = null;
    carry = null; // a new design: its first save gives it a document id of its own
    letGoOfOldDesign(ctx.project.workspaces); // in New's own undo step, so Undo brings them back with the design
    freshPending = true; // the cleared design, once recorded (projectChanged), has no file
    fileOwner++;
  },
  toolChanged: () => refreshUndoRedo(),
  undo: () => undoRedo("undo"),
  kept: new Map(),
  fileName: () => (projectFile === null ? null : baseNameOf(projectFile, PROJECT_KIND.extension)),
};

// The one undo history (step 20): whole-project snapshots, put back the way
// a file is opened, then every workspace on screen is mounted afresh on it.
ctx.history = createHistory({
  capture: () => projectToJson(ctx.project),
  restore: restoreSnapshot,
  presses: {
    failed: pressFailed((words) => passingStatus(words), (e) => reportError(e)),
    lost: (what) => passingStatus(`DesignLab closed before ${what ?? "your last click or key"} was carried out, so it changed nothing.`),
  },
});
/** Words for a screen reader (@fission/ui announcer.ts). */
const say = announcer(document);
/** The shell's own presses, in one line with every other (shell-presses.ts). */
const presses = shellPresses({ history: ctx.history, openTool, project: () => ctx.project, say: (words) => passingStatus(words), changed: () => refreshUndoRedo(), did: (words) => say(words) });
/** Mounts in progress: a change a workspace makes while being mounted is a default filled in, not an undo step. */
let mounting = 0;
/**
 * The id of a new project started in place of the last one (skipped, or
 * Start fresh instead): kept from its first change on, not from the
 * defaults its workspaces fill in, so until then a reload opens the last one.
 */
let keepOnChange: string | null = null;
/** New let the file go (startedFresh): the next change recorded is the cleared design, kept with no file (`fileOf`). */
let freshPending = false;
function projectChanged(label = "Edit", mergeKey?: string) {
  if (keepOnChange !== null && mounting === 0) keep(keepOnChange);
  autosave?.changed();
  if (mounting === 0) ctx.history.record(label, mergeKey);
  if (freshPending && mounting === 0) {
    freshPending = false;
    for (const id of ["simulate", "laser"] as const) {
      // Kept warm or in the split view, it still showed the old design's: mounted afresh.
      pool.forget(id);
      if (split?.id === id) mountSplit(id);
    }
    fileOf(projectToJson(ctx.project), { handle: null, name: null, carry: null });
  }
  tabs?.sync();
}
/** Runs a show or mount; once the last one ends, takes whatever defaults the workspaces filled in into the present undo step. */
function mountingDone<T>(run: () => T): T {
  mounting++;
  try {
    return run();
  } finally {
    if (--mounting === 0) ctx.history.amend(); // ignored while an undo is putting a snapshot back
  }
}
/** Puts an undo snapshot back: read like an opened file, so a snapshot that doesn't read cleanly leaves everything as it was. */
function restoreSnapshot(text: string) {
  const putBack = keepTyping(document);
  const project = projectFromJson(text, workspaces);
  ctx.project = project;
  const file = filesOf.get(text);
  if (file) {
    savedTo = file.handle;
    projectFile = file.name;
    carry = file.carry;
  }
  pool.forgetAll(); // every warm workspace showed the project as it was
  show(current);
  if (split) mountSplit(split.id);
  putBack();
  autosave?.changed();
}

// The View group (SF3a): each view builds its own navigation bar
// (packages/viewport nav-bar.ts); the main one gets the id the e2e tests
// and the phone layout use.
$("viewport").querySelector<HTMLElement>(".view-controls")!.id = "view-controls";
watchScrollMore($("view-controls")); // one swiped row on the narrowest phones and sideways: it fades where more lies past its edge

// What is selected, read by the e2e test (17d draws it on screen).
ctx.selection.onChange((items) => (document.body.dataset.selection = items.map((r) => r.id).join(" ")));

// Change notes (X5): a strip over each pane's viewport shows the notes about
// the workspace in that pane (docs/integration.md, principle 9), redrawn
// after every change to the graph or the notes; × dismisses one. Notes
// about a workspace not on screen wait until it is shown.
function notesStrip(host: HTMLElement): HTMLElement {
  const strip = Object.assign(document.createElement("div"), { className: "notes-strip" });
  strip.addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-dismiss]")?.dataset.dismiss;
    if (id) ctx.changeNotes.dismiss(id);
  });
  host.append(strip);
  return strip;
}
const notesStrips = { main: notesStrip($("viewport")), split: notesStrip($("split-viewport")) };
const drawn = new WeakMap<HTMLElement, string>();
/** Draws `notes` in `strip`, keeping open any "Why?" the user opened; nothing changes when nothing would. */
function drawNotes(strip: HTMLElement, notes: ChangeNote[]) {
  const html = notes.map(changeNote).join("");
  if (drawn.get(strip) === html) return;
  const open = [...strip.querySelectorAll("details[open]")].map((d) => d.closest<HTMLElement>("[data-note]")!.dataset.note!);
  strip.innerHTML = html;
  drawn.set(strip, html);
  for (const id of open) strip.querySelector(`[data-note="${CSS.escape(id)}"] details`)?.setAttribute("open", "");
}
let notesQueued = false;
/** Redraws both strips once the current change is finished (a Design edit changes the graph several times, then records). */
function showNotes() {
  if (notesQueued) return;
  notesQueued = true;
  queueMicrotask(() => {
    notesQueued = false;
    const notes = ctx.changeNotes.current(ctx.graph);
    drawNotes(notesStrips.main, notes.filter((n) => n.workspace === current));
    drawNotes(notesStrips.split, notes.filter((n) => n.workspace === split?.id));
  });
}
let stopWatching = () => {};
/** The graph and notes of the project now open; the strips follow both. */
function useGraph(graph: DependencyGraph, notes: ChangeNotes) {
  stopWatching();
  ctx.graph = graph;
  ctx.changeNotes = notes;
  const stops = [graph.onChange(showNotes), notes.onChange(showNotes)];
  stopWatching = () => stops.forEach((stop) => stop());
  showNotes();
}
useGraph(ctx.graph, ctx.changeNotes);
// For the browser test only (?test-hooks): the graph and notes, so it can
// stand in a result in another workspace before any workspace makes one;
// the main view's camera, to check navigation (SF3a); split view's second
// view, to check its camera and to break its "no 3D view" on purpose; how
// many bodies the kernel holds (the monkey tester's leak check); the
// kernel's WebAssembly memory and the viewport's counts (the soak test's);
// any kernel call, to run the kernel out of memory (e2e/kernel-restart.mjs).
// __TEST_HOOKS__ is false in the live build, so this whole block is dropped there (audit S12).
if (__TEST_HOOKS__ && new URLSearchParams(location.search).has("test-hooks"))
  Object.assign(window, {
    fissionTest: {
      get graph() {
        return ctx.graph;
      },
      get notes() {
        return ctx.changeNotes;
      },
      camera: () => viewer.main.cameraPose(),
      // Live design's checks (e2e/live-design.mjs): the project as text, and the drawn bodies' fingerprint (SHA-256).
      projectText: () => projectToJson(ctx.project),
      fingerprint: () => pool.entries().find((e) => e.id === "design")?.instance.view.fingerprint?.() ?? null,
      // An opened package's mesh cache against its rebuild (e2e/save-package.mjs, .spindle plan PR 5).
      cacheChecks: () => cacheChecks.map((c) => ({ ...c })),
      // The main view's clipping range, and putting a pose back as a design tab does (e2e/long-part.mjs).
      clip: () => viewer.main.clipRange(),
      restoreCamera: (pose: Parameters<typeof viewer.main.restorePose>[0]) => viewer.main.restorePose(pose),
      splitView: () => split?.view ?? null,
      // What the view really shows, whoever drew it (e2e/back-to-design.mjs): the body's corners and the sketches.
      drawn: () => ({ corners: [...(viewer.bodyShown()?.positions ?? [])], sketches: viewer.sketchesShown }),
      bodyCount: () => kernel.call("body_count"),
      // Body stores of their own still at work (an STL export's rebuild, a check of an edit): their bodies are the kernel's
      // until each is closed, so the monkey waits for them before it counts a leak (bug-reports #23).
      ownStores: () => BodyCache.ownStoresOpen(),
      wasmBytes: () => kernel.call("wasm_bytes"),
      kernelCall: (op: Parameters<typeof kernel.call>[0], ...args: unknown[]) => (kernel.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args),
      gpu: () => viewer.memoryCounts(),
      // Whether the undo history holds work still to be recorded (a delete the kernel still plans, an OK it still checks):
      // the page shows the step before until it lands, so the monkey waits on it before reading the bar (issue #650).
      historyBusy: () => ctx.history.working(), // held work running by itself, not a question waiting on the person (SL #397)
      waitingToRecord: () => ctx.history.waitingToRecord(), // an OK asked for and not recorded yet: leaving asks first (#749)
      // A kept project being opened (File > Projects' Open): read from the store before anything on the page changes, so
      // the monkey waits on it before reading the bar (issue #895).
      openingStored: () => openingStored > 0,
      // The app's one notice shown with `words` and an OK that takes it away (e2e/notice-follow.mjs: it follows the bottom bar).
      showNotice: (words: string) => showNotice("test", words, { label: "OK", title: "Close", press: () => hideNotice("test") }),
      noticePlacings: () => placings,
      // The home screen's turning picture shows these edges instead of the open project's (e2e/home-backdrop.mjs, STL=).
      homeStandIn: (lines: number[] | null, surface?: { positions: number[]; indices: number[] } | null) => home?.showStandIn(lines, surface),
      // The home picture reports its angle and frames, each frame counted `ms` slower (e2e/home-backdrop.mjs, run under a paused clock).
      backdropCost: (ms: number) => home?.probeBackdrop(ms),
    },
  });

let current: WorkspaceId = "design";

// Warm workspaces (X7). Each pane has four slots, found by id
// (#toolbar or #split-toolbar…; the timeline row along the bottom from
// SF3d); a workspace mounted in a pane gets four elements of its own that take the slots' place in the page while it is
// shown (same id, role and label, so the layout and :empty rules apply
// unchanged). Asleep, its elements are out of the page, kept as they are.
type PaneId = "main" | "split";
type Slots = Required<Pick<WorkspaceContext, "toolbar" | "browser" | "properties" | "timeline">>;
const SLOT_KEYS = ["toolbar", "browser", "properties", "timeline"] as const;
const SLOT_IDS: Record<PaneId, Record<keyof Slots, string>> = {
  main: { toolbar: "toolbar", browser: "browser", properties: "properties", timeline: "timeline" },
  split: { toolbar: "split-toolbar", browser: "split-browser", properties: "split-properties", timeline: "split-timeline" },
};
/** Puts `slots` in the page in place of whatever fills `pane`'s slots now. */
function placeSlots(pane: PaneId, slots: Slots) {
  for (const key of SLOT_KEYS) {
    const now = $(SLOT_IDS[pane][key]);
    if (now !== slots[key]) now.replaceWith(slots[key]);
  }
}
/**
 * Each pane's slots as the page first had them (an element's attributes, no
 * children). New slots copy these, never the slots on screen: a mark a
 * workspace put on its own slot (Design's folded properties, U0b) must not
 * reach the next one's (found by image.mjs: Image's panel opened folded).
 */
const PRISTINE: Record<PaneId, Slots> = {
  main: Object.fromEntries(SLOT_KEYS.map((key) => [key, $(SLOT_IDS.main[key]).cloneNode(false)])) as Slots,
  split: Object.fromEntries(SLOT_KEYS.map((key) => [key, $(SLOT_IDS.split[key]).cloneNode(false)])) as Slots,
};
/** Four empty slots shaped like `pane`'s as the page first had them. */
const emptySlots = (pane: PaneId): Slots => Object.fromEntries(SLOT_KEYS.map((key) => [key, PRISTINE[pane][key].cloneNode(false) as HTMLElement])) as Slots;
const pool = new WarmPool<WorkspaceId, PaneId, { slots: Slots; view: MountedWorkspace; unwatch: () => void }>({
  mount(pane, id) {
    const slots = emptySlots(pane);
    placeSlots(pane, slots);
    // At phone width the toolbar is one row you swipe: its edge fades while tools lie past it (@fission/ui scroll-more.ts).
    const unwatch = watchScrollMore(slots.toolbar);
    const view = workspaces.find((w) => w.id === id)!.mount(paneCtx(pane, slots));
    return { slots, view, unwatch };
  },
  sleep(pane, _id, { view }) {
    view.sleep?.();
    placeSlots(pane, emptySlots(pane));
  },
  wake(pane, _id, { slots, view }) {
    placeSlots(pane, slots);
    view.wake?.();
  },
  unmount: (_pane, _id, { view, unwatch }) => {
    unwatch();
    view.unmount(); // asleep: its slots are already out of the page
  },
});
// DESIGN ▾ (U0f2b): one button naming the page on screen, its menu the
// workspaces listed (listed-workspaces.ts: Design and Slice in the public
// app, all ten with ?all-workspaces), in place of the tabs. An unlisted
// workspace opened by its link is still named on the button. Slice opens
// Slice for printing on the design (its own screen is not built yet).
// A placeholder whose page its switch turns on (?testlab, ?laser, both in ?all) is listed as working.
const pageOn = (id: string) => (id === "simulate" ? testlabShown() : id === "laser" ? laserShown() : false);
const SLICE_SUMMARY = "Slice for printing: slice the design and save the printer's file";
const labs = listed.map((w) => (w.id === "slice" ? { id: w.id, title: w.title, summary: SLICE_SUMMARY, placeholder: false } : { id: w.id, title: w.title, summary: w.summary, placeholder: greyedInMenu(w, pageOn) }));
/** Says which lab is on screen down the left (lab-rail.ts); null until the rail is built, once the tabs it makes room for are. */
let markRail: ((id: string) => void) | null = null;
const markTab = workspaceSwitcher(
  $("workspaces"),
  labs,
  (id) => show(id as WorkspaceId),
  Object.fromEntries(workspaces.map((w) => [w.id, w.title])),
);
// The assistant (AI2): changes Design's part through Design's own run, as one undo step.
const assistant = createAssistant(
  $("assistant"),
  {
    history: ctx.history,
    project: () => ctx.project,
    design() {
      const where = pool.paneOf("design");
      return where && pool.showing(where) === "design" ? (pool.awake(where)?.view ?? null) : null;
    },
  },
  $("ai-status"),
);

function show(page: WorkspaceId) {
  mountingDone(() => showPage(page));
}
/** What a lab's panel holds, in a phone's words for the button that opens it; the others say Properties. */
const PANEL_NAMES: Partial<Record<WorkspaceId, string>> = { slice: "Print settings", laser: "Laser settings", simulate: "Test set-up", image: "Picture" };

function showPage(page: WorkspaceId) {
  // Choosing the workspace that is in the second pane swaps the two panes.
  const swap = split?.id === page ? current : null;
  pool.show("main", page);
  markTab(page);
  markRail?.(page);
  // A page that is only its words (every workspace not built yet) is one centred page on wide screens
  // (styles/placeholder-centred.css), and at phone width its words fill the view instead of waiting in the shut
  // Properties sheet over Design's box (SL #522 item 4, styles/placeholder-page.css; the workspaces not built yet since
  // the UI review of 2026-12-10, item 4). A workspace whose page its switch turns on (Laser, TestLab… in ?all) mounts a
  // real page, not `.placeholder`, so it keeps its sheet.
  const wordsOnly = !!$("properties").querySelector(":scope > .placeholder");
  document.body.classList.toggle("placeholder-page", wordsOnly);
  document.body.classList.toggle("placeholder-centred", wordsOnly);
  document.body.dataset.activeWorkspace = page; // read by the e2e test
  // On a phone the panel waits behind a button, which says what is in it for the lab in use.
  $("properties-toggle").textContent = PANEL_NAMES[page] ?? "Properties";
  $("browser-toggle").textContent = page === "slice" ? "Plate" : page === "laser" ? "Parts" : page === "image" ? "Layers" : "Browser";
  current = page;
  tabs?.sync();
  if (swap) mountSplit(swap);
  if (split) fillSplitChoice();
  showNotes();
  assistant.show(page);
  if (location.hash !== `#${page}`) history.replaceState(null, "", `#${page}`);
}

// Split view (X3): Split (over the viewport, wide screens only) puts a
// second workspace beside the first; the choice in its pane changes which;
// Close split, or a window too narrow for two, goes back to one. The
// second workspace gets slots of its own and a pane over a second view;
// the project, selection, history and registries are the first one's.
let split: { id: WorkspaceId; view: ViewportView; viewport: SharedViewport; settled: boolean; framed: boolean } | null = null;
const splitEntries = listed.map((w) => ({ id: w.id, title: w.title, placeholder: w.status === "placeholder" }));
/** What a workspace in `pane` sees: its own slots and that pane's viewport; the project, selection, history and registries are the one set. */
function paneCtx(pane: PaneId, slots: Slots): WorkspaceContext {
  return {
    get project() {
      return ctx.project;
    },
    set project(p) {
      ctx.project = p;
    },
    get graph() {
      return ctx.graph;
    },
    set graph(g) {
      ctx.graph = g;
    },
    get changeNotes() {
      return ctx.changeNotes;
    },
    set changeNotes(n) {
      ctx.changeNotes = n;
    },
    projectChanged: (label, mergeKey) => ctx.projectChanged(label, mergeKey),
    kernel: ctx.kernel,
    helperKernel: ctx.helperKernel,
    selection: ctx.selection,
    history: ctx.history,
    ...slots,
    viewport: pane === "main" ? ctx.viewport : split!.viewport,
    representations: ctx.representations,
    actions: ctx.actions,
    downstream: ctx.downstream,
    openWorkspace: (id) => openFrom(pane, id),
    workspaceTitle,
    openFile: ctx.openFile,
    startedFresh: ctx.startedFresh,
    toolChanged: ctx.toolChanged,
    undo: ctx.undo,
    fileName: ctx.fileName,
    kept: ctx.kept,
  };
}
/**
 * A workspace asked to open `id` (a downstream chip's click): with a split
 * open it goes in the other pane, beside the one that asked; otherwise it
 * replaces what is shown. Already on screen: nothing changes.
 */
function openFrom(asker: PaneId, id: WorkspaceId) {
  if (id === current || id === split?.id) return;
  if (split && asker === "main") mountSplit(id);
  else show(id);
}
function fillSplitChoice() {
  const select = $<HTMLSelectElement>("split-choice");
  select.replaceChildren(...splitChoices(splitEntries, current).map((e) => new Option(e.title, e.id, false, e.id === split?.id)));
}
/** Shows workspace `id` in the second pane, opening the split if it is closed (the camera of an open one stays). */
function mountSplit(id: WorkspaceId) {
  mountingDone(() => mountSplitPane(id));
}
function mountSplitPane(id: WorkspaceId) {
  const workspace = workspaces.find((w) => w.id === id);
  if (!workspace) return;
  if (!split) {
    $("split").hidden = false;
    $("workspace").dataset.split = "on";
    $("workspace").classList.add("split-view"); // styles/split-view.css
    const view = viewer.addView($("split-viewport"));
    const viewport = pane(view);
    // The new view framed the body at home before the grid had settled its
    // size; frame it again once it has (the view's own resize runs first,
    // as its observer was registered first), or, while the pane shows no 3D
    // view (Image's 2D view, a placeholder), when a 3D workspace comes in.
    const settled = new ResizeObserver(([entry]) => {
      if (split?.view !== view) return settled.disconnect(); // closed before it settled: let the view go
      if (!entry || entry.contentRect.width === 0) return;
      settled.disconnect();
      split.settled = true;
      frameSplit();
    });
    settled.observe($("split-viewport"));
    split = { id, view, viewport, settled: false, framed: false };
  }
  split!.id = id;
  pool.show("split", id);
  showSoon(workspace);
  document.body.dataset.split = id; // read by the e2e test
  $("split-toggle").setAttribute("aria-pressed", "true");
  fillSplitChoice();
  showNotes();
}
/**
 * A workspace not built yet gets no 3D view in the second pane: the view
 * stops drawing (its camera kept for the next workspace there) and the
 * pane shows its name and when it is expected with what its page says it will
 * do; a working workspace gets the view back.
 */
function showSoon(workspace: WorkspacePlugin) {
  const soon = $("split-viewport").querySelector<HTMLElement>(".split-soon")!;
  const placeholder = workspace.status === "placeholder";
  split!.view.setDrawing(!placeholder);
  $("workspace").dataset.splitPane = placeholder ? "placeholder" : "workspace";
  soon.hidden = !placeholder;
  if (!placeholder) {
    frameSplit();
    return soon.replaceChildren();
  }
  const page = $("split-properties").querySelector(".placeholder");
  if (page) soon.replaceChildren(page.cloneNode(true));
  else soon.innerHTML = `<div class="placeholder"><h2></h2><p class="coming-soon">Expected ${workspaceEta(workspace.id)}</p></div>`;
  if (!page) soon.querySelector("h2")!.textContent = workspace.title;
}
/** Frames the second view at home once, the first time it shows in 3D at its settled size. */
function frameSplit() {
  if (!split || split.framed || !split.settled) return;
  const { dataset } = split.view.element;
  if (dataset.image !== undefined || dataset.drawing === "off") return;
  split.view.fit();
  split.framed = true;
}
function closeSplit() {
  if (!split) return;
  activePane = "main";
  pool.forgetPane("split"); // its viewport goes
  viewer.removeView(split.view);
  split = null;
  $("split").hidden = true;
  $("workspace").dataset.split = "off";
  $("workspace").classList.remove("split-view");
  delete $("workspace").dataset.splitPane;
  const soon = $("split-viewport").querySelector<HTMLElement>(".split-soon")!;
  soon.hidden = true;
  soon.replaceChildren();
  document.body.dataset.split = "";
  $("split-toggle").setAttribute("aria-pressed", "false");
  if (pool.showing("main") === "design") pool.awake("main")?.view.wake?.(); // the closed one may have drawn over its body
  showNotes();
}
// Split only with every workspace listed (?all-workspaces): the public app lists no second workspace to show beside Design.
if (everyWorkspace) {
  const toggle = Object.assign(document.createElement("button"), { id: "split-toggle", type: "button", textContent: "Split", title: "Show a second workspace beside this one" });
  toggle.setAttribute("aria-pressed", "false");
  toggle.addEventListener("click", () => {
    if (split) return closeSplit();
    // Split opens beside Design with Image, as before the Slice page was a working workspace; Slice is one pick away in the choice.
    const id = (defaultSplit(splitEntries.filter((e) => e.id !== "slice"), current) ?? defaultSplit(splitEntries, current))?.id;
    if (id) mountSplit(id);
  });
  $("viewport").append(toggle);
  $("split-choice").addEventListener("change", () => mountSplit($<HTMLSelectElement>("split-choice").value as WorkspaceId));
  $("split-close").addEventListener("click", () => {
    closeSplit();
    toggle.focus();
  });
  $("workspace").dataset.split = "off";
  // A half-width toolbar scrolls sideways (styles/split-view.css): the
  // mouse wheel scrolls it too, as a wheel has no sideways turn.
  $("workspace").addEventListener(
    "wheel",
    (e) => {
      const bar = (e.target as Element).closest<HTMLElement>(".split-view #toolbar, .split-view #split-toolbar");
      if (!bar || e.deltaX !== 0 || e.deltaY === 0 || bar.scrollWidth <= bar.clientWidth) return;
      bar.scrollLeft += e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );
  const wide = matchMedia(`(min-width: ${SPLIT_MIN_WIDTH_PX}px)`);
  wide.addEventListener("change", () => {
    if (!wide.matches) closeSplit();
  });
}

// At phone width AI, Guide, Feedback and Settings fold behind Menu (theme.css),
// leaving the top bar's row to File ▾ and the workspace button. Choosing one,
// Escape or a tap anywhere else closes it; Escape puts focus back on Menu.
{
  const toggle = $("menu-toggle");
  const setMenu = (open: boolean) => {
    toggle.setAttribute("aria-expanded", String(open));
    $("topbar").dataset.menu = open ? "open" : "closed";
  };
  setMenu(false);
  toggle.addEventListener("click", () => setMenu(toggle.getAttribute("aria-expanded") !== "true"));
  $("topbar-actions").addEventListener("click", () => setMenu(false)); // after the chosen button's own handler
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || toggle.getAttribute("aria-expanded") !== "true") return;
    // Menu's Escape is its own, as every menu's is (menu-button.ts): the shortcut table below never also cancels the sketch's plane prompt.
    e.preventDefault();
    e.stopImmediatePropagation();
    setMenu(false);
    toggle.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!(e.target instanceof Node) || toggle.contains(e.target) || $("topbar-actions").contains(e.target)) return;
    setMenu(false);
  });
}
// At phone width the AI panel is a sheet over the view, and Escape puts it away as it does every other sheet and menu
// (SL #522 item 5, a phone with a keyboard), its own key: the shortcut table below never also hears it. Wider, the panel
// sits beside the view: Escape closes it with the focus in it, and stays the workspace's anywhere else.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || $("assistant").hidden || !(window.matchMedia("(max-width: 640px)").matches || $("assistant").contains(document.activeElement) || document.activeElement === $("assistant-toggle"))) return;
  if (document.querySelector("dialog[open]")) return; // an open dialog (the first-send question) takes its own Escape
  e.preventDefault();
  e.stopImmediatePropagation();
  shutAssistant();
});
/** Closes the AI panel from inside it: the focus goes back to its button. */
function shutAssistant() {
  setAssistant(false);
  const opener = $("assistant-toggle");
  (opener.offsetParent !== null ? opener : $("menu-toggle")).focus(); // behind Menu at phone width
}
$("assistant-close").addEventListener("click", shutAssistant);

// Autosave (19c): the project is kept in this browser and saved a moment
// after each change; the top bar says "Saving…", "Saved" or what went wrong.
// Each project has its own stored id: an opened file becomes a new stored
// project rather than overwriting the one that was open.
// The browser closing the database under the page (site data cleared): the open project is stored again at once
// (export hunt 2026-11-12, #643 item 4: the mark said "Saved" over an empty store, and a reload opened nothing).
const store = localStore(workspaces, () => autosave?.lost());
/** The browser's localStorage, or null when storage is turned off (then the guard and the journal keep nothing). */
const local = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
// The kept project's undo steps, kept beside it in this browser (step 89), so a reload carries on where it was.
// Written as each save lands, never by a tab whose saves are refused (another tab stored the project since).
const steps = keptSteps(ctx.history, store.steps, () => projectToJson(ctx.project), {
  refused: () => autosave?.refused() ?? false,
  ownTimes: () => autosave?.ownTimes(), // only over this tab's own state (#642 item 4)
  upgrade: (snapshot) => projectToJson(projectFromJson(snapshot, workspaces)), // as the project itself is read when it opens
  word: local, // a reload in the moment between a save and its steps keeps the history (bug-reports #62, L1-8)
});
/** Projects whose last change came back from the unsaved-changes journal at this start: their kept steps end before it (#627 item 7). */
const leftWithChange = new Set<string>();
/** This tab's own storage (sessionStorage), or null when storage is turned off. */
const session = (() => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
})();
/**
 * The project this tab has open, kept for the tab across a reload: a reload opens it again rather than whichever
 * project another tab saved last (issue #627 item 10).
 */
const TAB_PROJECT_KEY = "spindlelabs.tab-project";
// Marks the project being opened, so one that froze or crashed the tab isn't
// reopened on the next visit (audit S2, reopen.ts in @fission/storage). The
// tabs ask each other over a channel, so a tab started while another is still
// opening the project doesn't take that for a freeze (real-use hunt A3).
const guard = reopenGuard(local, {
  channel: (() => {
    try {
      return new BroadcastChannel(OPENING_KEY) as OpeningChannel; // its MessageEvent carries the `data` the guard reads
    } catch {
      return null; // no channel: a mark found is taken for a freeze, as before
    }
  })(),
});
window.addEventListener("pagehide", () => guard.finished());
// A phone locked or the app switched: the OS may kill the tab later with no pagehide (real-use hunt D1).
document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? guard.putAway() : guard.back()));
document.addEventListener("freeze", () => guard.putAway());
document.addEventListener("resume", () => guard.back());
let autosave: Autosave | null = null;
// Leaving (timeline hunt, finding 1): when the page is hidden, reloaded or
// closed, the changes not stored yet go to the unsaved-changes journal at
// once (unsaved.ts), and are put back on the next visit; the store's save
// starts too. Only when the journal can't be written (storage off or full)
// does the page ask before going, and only while a change waits, so a saved
// page never asks and stays fit for the back/forward cache.
// With no autosave nothing is journalled, so the page asks instead (lost-work hunt 2026-11-12, issue #627 items 3 and
// 4; it answered "all kept" and went without a word): while an opened file is not kept yet, and after a change when
// this browser's storage failed at the start. A new project not changed yet has nothing to lose.
// (#627 item 1, a size still waiting its turn in Design, is flushed here by the Undo and edit thread's fix.)
// An OK still with the kernel (held work, `history.waitingToRecord`) has recorded nothing yet, so neither the journal nor
// the store can keep it: the page asks before going while one is held (flat stress hunt 2026-11-13, SL #708 item 1: a reload
// straight after a Combine's OK went without a word and opened without the Combine; the lost-work family of #627).
const leaving = () => {
  steps.flush();
  const kept = autosave ? autosave.leaving() : statusBeforeOpening === null && (canKeep || !ctx.history.canUndo());
  return kept && !ctx.history.waitingToRecord();
};
// Shown again, or its window chosen again: a tab left open while another tab changed the project is told at once, before
// anything is edited, saved to a file or exported from the older state (export hunt 2026-11-12, #642 item 3: it went
// on saying "Saved"). Known stale before its next edit, it also writes no undo steps over the other tab's (item 4).
const backInView = () => void autosave?.check();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") (leaving(), takePicture());
  else backInView();
});
window.addEventListener("focus", backInView);
window.addEventListener("pagehide", leaving);
function askBeforeLeaving(e: BeforeUnloadEvent) {
  if (leaving()) return;
  e.preventDefault();
  e.returnValue = ""; // older browsers ask only when this is set
}
/** What the save mark says now: put back when an opened file is abandoned before it was kept (issue #247). */
let shownStatus: AutosaveStatus = { state: "saved" };
/** Tells the design tabs whether the project on screen has changes not stored yet (a dot on its tab); set once the tabs exist. */
let markTabs: (() => void) | null = null;
/** Marks that say "Saving…" only while an opened project is stored again as it is: no change of the person's is waiting (tabs hunt A5). */
const storingAgain = new WeakSet<AutosaveStatus>();
const sayUnsaved = saveSaid(say);
const saveStatus = (s: AutosaveStatus) => {
  shownStatus = s;
  const el = $("save-status");
  el.dataset.state = s.state; // read by the e2e test
  el.textContent = s.state === "saving" ? "Saving…" : s.state === "saved" ? "Saved" : `Not saved: ${s.message}`;
  el.title = el.textContent; // the words behind the mark at phone width
  sayUnsaved(s);
  if (s.state === "saved") accountHooks?.saved(); // My designs: kept in the account a few seconds later, when signed in
  askWhileUnsaved();
  markTabs?.();
};
/** Listens for beforeunload only while something could be lost (a saved page with nothing held stays fit for the back/forward cache). */
function askWhileUnsaved() {
  if (shownStatus.state === "saved" && !ctx.history.waitingToRecord()) window.removeEventListener("beforeunload", askBeforeLeaving);
  else window.addEventListener("beforeunload", askBeforeLeaving);
}
ctx.history.onBusy(askWhileUnsaved);
/**
 * After the first save of the user's own work (an edit, or a file opened), asks the browser not to clear the kept
 * projects when space runs low (real-use hunt B3). Never on load: the empty project a first visit stores is no work.
 */
const askToKeepStorage = keepStorage(globalThis.navigator?.storage);
/** A file has been opened in this tab (its first save is the user's work, with nothing to undo). */
let openedFile = false;
const newId = () => globalThis.crypto?.randomUUID?.() ?? `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
/** False once the browser has shown it can't keep projects: then nothing autosaves, and Save/Open use files. */
let canKeep = true;
/**
 * Keeps the open project in the store under `id` from now on; `stored` when it was just opened from there as it is,
 * stored at `storedAt`: a save after another tab stored it since is refused and says so (app sweep, finding 2).
 */
/**
 * Settles once the last replaced project's saves have landed (finish's last one too), or after STORAGE_ANSWER_MS
 * when the store doesn't answer: a project looked up in the store waits for it (nightly issue #331).
 */
let lastWrites: Promise<void> = Promise.resolve();
/** The project last finished wouldn't open again with its last change, so that change is not in it (`leftWords`). */
let leftUnopenable = false;
/** The home screen's small pictures of the kept projects: this browser's only, in a database of their own. */
const pictures = projectPictures(indexedDbKeyValue("spindlelabs-pictures"));
let pictureKept: Promise<void> = Promise.resolve();
/** Keeps a picture of the open project as DesignLab shows it now, when it is kept and has a body on show. */
function takePicture(): void {
  const id = keptId();
  if (!HOME_SCREEN || id === null || current !== "design" || viewer.outline() === null) return;
  const url = viewer.thumbnail(480, 300);
  if (url !== null) pictureKept = pictures.keep(id, url);
}
/** Finishes the open project's autosave (`Autosave.finish`), noting its last saves in `lastWrites`. */
function finishAutosave(): string | null {
  takePicture(); // while it is still on screen
  leftUnopenable = false;
  if (autosave === null) return null;
  const done = autosave;
  const apart = done.finish();
  leftUnopenable = done.unopenable();
  lastWrites = Promise.race([done.settled(), new Promise<void>((settle) => setTimeout(settle, STORAGE_ANSWER_MS))]);
  return apart;
}
function keep(id: string, stored = false, storedAt: Date | null = null, fromKept = false) {
  keepOnChange = null;
  finishAutosave();
  if (!canKeep) return;
  // Following the undo history: an amend (a face sketch settled, a pinned point followed once the kernel answers) is a
  // change no one records, and it can come after the edit was stored (hunt 26h). One that changes nothing (the history
  // started afresh on a reopened project) is not.
  steps.follow(id, leftWithChange.delete(id), stored ? storedAt : null); // its kept steps put back once read, if they end at the project as it is (after the reset that follows)
  autosave = startAutosave(store, id, () => ctx.project, (s) => (s.state === "saved" && (steps.saved(), openedFile || ctx.history.canUndo()) && askToKeepStorage(), saveStatus(s)), { journal: local, follows: ctx.history, reads: (text) => projectFromJson(text, workspaces), stored, storedAt, fromKept });
  document.body.dataset.projectId = id; // read by the e2e test
  try {
    session?.setItem(TAB_PROJECT_KEY, id); // a reload of this tab opens it again (#627 item 10)
  } catch {
    // storage full or off: a reload opens the newest project, as before
  }
  tabs?.sync();
}
/**
 * Whether the open design's changes would go with it when another project takes its place: this browser can't keep
 * projects, or neither its store nor the unsaved-changes journal has room for them (bug-reports #80, M7-2).
 */
async function lostIfReplaced(): Promise<boolean> {
  if (!ctx.history.canUndo()) return false; // nothing of the person's changed here
  return autosave === null ? !canKeep : !(await autosave.secured());
}
/** Asks before a design `lostIfReplaced` is replaced; `what` would replace it ("Open …"). False: the person stays. */
const goAnyway = (what: string) =>
  window.confirm(
    `${what} in place of your design? ${canKeep ? "Your latest changes couldn't be stored in this browser, so they would be lost: Cancel, then use Save to keep them as a file first." : "This browser can't keep projects, so the design on screen is saved nowhere: Cancel, then use Save to keep it as a file first."}`,
  );
/** A new project in place of the last one, kept once it is changed (`keepOnChange`). */
function keepOnFirstChange() {
  steps.stop(); // a new project: nothing of it kept until its first change
  finishAutosave(); // the last project keeps a change made within the quiet moment
  autosave = null;
  keepOnChange = newId();
}

// Save and Open: the whole project, every workspace's data, as one
// .spindle file (docs/project-format.md). Opening replaces the project
// only once all of it has read cleanly; a refused file leaves the open
// project as it was and says why.
const notice = fileNotice({ show: (t, reload = false) => { $("file-reload").hidden = !reload; $("file-status").textContent = t; }, read: () => $("file-status").textContent ?? "" }, { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id as number) });
const fileStatus = notice.sticky;
/** A notice about something that just went wrong (a refused file, a failed undo): it goes by itself at the next change or new project, or after a while (src/file-notice.ts). */
const passingStatus = notice.passing;
$("file-dismiss").addEventListener("click", () => fileStatus(""));
$("file-reload").addEventListener("click", () => {
  $<HTMLButtonElement>("file-reload").disabled = true;
  void reloadToLatest();
});
followFileNotice();
/** The file the project was last saved to (the save picker's), so Save writes it again without asking; Save As and a new or opened project let it go. */
let savedTo: FileHandle | null = null;
/**
 * The name of the file the project was opened from or last saved to, which Save offers (real-use hunt B5: Save
 * offered "Untitled", the name inside the file, so a quick Save made a second file beside it), and print files take
 * when the project has no name of its own (slicer hunt 2026-11-04, package 4b: every print file was "spindlelabs-…");
 * a new or other project lets it go.
 */
let projectFile: string | null = null;
/** What the package the open design came from (or was last saved as) carries into its next save; null for a design never in one (core package-file.ts). */
let carry: PackageCarry | null = null;
/** The kernel's version once it has answered (null until then): what a saved mesh cache says made it. */
let kernelBuild: string | null = null;
/**
 * The file each design an undo step can put back belonged to, where New let one go (issue #520: File > New, then Undo,
 * brought the design back but Save offered "Untitled"): keyed by the step's snapshot, the project's text, so an Undo
 * back to the design opened puts its file back and a Redo of New lets it go again. A few kept, the newest last.
 */
const filesOf = new Map<string, ProjectFileKept>();
/** The file a design belongs to: where Save writes again, its name, and what its package carries into the next save. */
interface ProjectFileKept {
  handle: FileHandle | null;
  name: string | null;
  carry: PackageCarry | null;
}
function fileOf(text: string, file: ProjectFileKept) {
  filesOf.delete(text);
  filesOf.set(text, file);
  while (filesOf.size > 8) filesOf.delete(filesOf.keys().next().value!);
}
/** Goes up each time another project takes the open one's place (new, opened, restored): a save that was still asking then knows its file is not this project's. */
let fileOwner = 0;
/** A Save is asking where or under what name: Save and Save As pressed again meanwhile (Ctrl+S held or mashed, the menu, the key behind the name box) do nothing, so there is one question and one file (export hunt 2026-11-12, SL #644 item 4; the Save icon's repeat guard only covered the icon). */
let saveAsking = false;
/** The project as a Save pressed while another was being written would save it. */
let saveAgain: ReturnType<typeof presses.reading> | null = null;
/** A project's name that is no name of its own: it takes its file's name (export hunt 2026-11-12, #644 item 3). */
const neverNamed = (name: string) => name === "" || name === "Untitled";
/** The project name a file's name gives: its ending off, trimmed, at most MAX_PROJECT_NAME characters. */
const nameFromFile = (fileName: string) => fileName.replace(/(\.spindlelabs|\.panosolid|\.fission)?\.json$|\.spindle$/i, "").trim().slice(0, MAX_PROJECT_NAME);
/**
 * A number typed in a workspace's box is stored once the box is left (its `change`), and Ctrl+S leaves no box: the file held
 * the old number and the page said Saved (bug-reports #65, L7-4). So Save leaves the box first, in the panels that ask
 * for it (`data-save-enters`), and puts the cursor back if the box is still there.
 */
function enterTyped(): void {
  const box = document.activeElement;
  if (!(box instanceof HTMLInputElement) || box.closest("[data-save-enters]") === null) return;
  box.blur();
  if (box.isConnected) box.focus();
}
async function save(asNew = false) {
  enterTyped();
  if (saveAsking) return void (saveAgain = presses.reading());
  saveAsking = true;
  try {
    while (await saveOnce(asNew)) asNew = false;
  } finally {
    saveAsking = false;
    saveAgain = null;
  }
}
/** One file written; true when Save was pressed again meanwhile with more in the design than the file holds (#62, L8-5), and there is a file to write it to. */
async function saveOnce(asNew: boolean): Promise<boolean> {
  // The project once everything pressed before this Save is in it, and nothing pressed after (shell-presses.ts): read at
  // once, the file missed the step being worked out and the page said Saved (app-wide hunt 2026-12-22, A3-2).
  const reading = started.then(() => presses.reading()); // the project shown, not the empty one the app starts with
  reading.catch(() => {}); // heard where it is awaited, after the picker, which needs the press
  try {
    await started;
    const owner = fileOwner;
    // A project never named is saved under its file's name, inside the file too: it kept "Untitled" there, so the
    // file opened in another browser was "Untitled" again (#644 item 3). Made once the picker or the box gave the name.
    const from = carry;
    let saved = "";
    let naming = null as string | null;
    let written = null as PackageCarry | null;
    // A .spindle package (.spindle plan PR 4): the history part, straight after the manifest, is the very text Save as
    // plain JSON writes; what the package this design came from holds beside it is carried (core package-file.ts).
    const bytes = async (fileName: string) => {
      if (!ctx.history.presses.clear()) fileStatus("Saving once the step being checked is done…");
      const { project: before, text: asIs } = await reading;
      const name = nameFromFile(fileName);
      // The default name again ("Untitled.spindle" for an Untitled project) is no new name: nothing changes, so nothing is
      // left to store (a change here made leaving journal it over a stale tab's kept change: projects.mjs A3).
      naming = neverNamed(before.name) && name !== "" && name !== (before.name || "Untitled") ? name : null;
      const text = naming === null ? asIs : projectToJson({ ...before, name: naming });
      saved = asIs;
      // The solids drawn go in as the mesh cache (.spindle plan PR 5) only when they are this very design, read in the
      // same moment as its text: during a rebuild, or before the kernel answered, the file has no cache rather than a wrong one.
      const drawn = pool.entries().find((e) => e.id === "design")?.instance.view.drawnMeshes?.() ?? null;
      const mesh = drawn !== null && drawn.design === before.workspaces.design && kernelBuild !== null ? { kernel: kernelBuild, bodies: drawn.bodies } : null;
      const file = await writeProjectFile(text, from, { now: `${new Date().toISOString().slice(0, 19)}Z`, generator: { name: "SpindleLabs", version: __APP_VERSION__ ?? "dev" }, newId: () => crypto.randomUUID(), mesh });
      if (file.meshLeftOut !== undefined) console.warn(`Saved without a mesh cache: ${file.meshLeftOut}`);
      // Read back as Open reads it before any file is written over: a design that wouldn't open again never takes the
      // place of the last file that does.
      await opensAsFile(file.bytes);
      written = file.carry;
      return file.bytes as Uint8Array<ArrayBuffer>; // writeZip's own buffer, never a shared one
    };
    const result = await saveFile(document, { suggestedName: projectFile || ctx.project.name || "Untitled", kind: PROJECT_KIND, bytes, handle: asNew ? null : savedTo });
    if (result.status === "failed") return fileStatus(result.message), false;
    // Another project opened while this save was asking: the file holds the last project, so it is not kept as
    // this one's, or the next Save would write this project over it without asking (SL #644 item 5).
    if (result.status === "saved" && owner === fileOwner) {
      // The steps that belonged to the file this project had now belong to the one just saved to: an Undo back to a
      // design saved before a Save As must not bring the old file back, or the next Save writes over the copy left
      // behind without asking and the new file misses the work (app-wide hunt 2026-11-14, R-3).
      if (savedTo !== null || projectFile !== null) for (const [text, file] of filesOf) if (file.handle === savedTo && file.name === projectFile) filesOf.set(text, { handle: result.handle, name: result.name, carry: written });
      savedTo = result.handle;
      projectFile = result.name;
      carry = written; // the next save of this design keeps its document id, created time, licence…
      // The open project takes the name its file now holds, kept like any change but no undo step of its own (no
      // edit of the person's): only while it is still the project saved and still has no name of its own.
      if (naming !== null && neverNamed(ctx.project.name)) {
        ctx.project.name = naming;
        if (keepOnChange !== null) keep(keepOnChange);
        autosave?.changed();
        ctx.history.amend();
        tabs?.sync();
        nameBox.refresh();
      }
      fileOf(projectToJson(ctx.project), { handle: savedTo, name: projectFile, carry }); // an Undo back to here finds this file
      accountHooks?.saved(true); // My designs: a big design doesn't wait its turn
    }
    fileStatus("");
    const again = saveAgain;
    saveAgain = null;
    if (result.status !== "saved" || again === null || owner !== fileOwner || (await again).text === saved || owner !== fileOwner) return false;
    if (result.handle === null) fileStatus("The last change is not in that file: press Save again.");
    return result.handle !== null;
  } catch (e) {
    fileStatus(e instanceof Error ? e.message : String(e));
    return false;
  }
}
/** Opens a file just made as Open would, and lets it go again; throws what Save says when it can't. */
async function opensAsFile(bytes: Uint8Array) {
  try {
    projectFromJson((await readProjectFile(bytes)).history, workspaces);
  } catch (e) {
    throw new Error(`Nothing was saved: SpindleLabs couldn't open this file again with the design as it is now. Use Undo and save again, and please send it to us with Report a bug (${e instanceof Error ? e.message : String(e)}).`);
  }
}
/**
 * File > Save as plain JSON (.spindle plan PR 4, kept for good as a debugging export): the very text a package's history
 * part holds, as one file. An export: the design's file, name and package stay as they were, so Save still writes the
 * .spindle file it had.
 */
async function savePlain() {
  if (saveAsking) return;
  saveAsking = true;
  try {
    const reading = started.then(() => presses.reading()); // as `save` reads it
    reading.catch(() => {}); // heard where it is awaited
    await started;
    // Named as the design's file is, its ending swapped: "Bracket.spindle" gives "Bracket.spindlelabs.json".
    const suggestedName = (projectFile === null ? "" : nameFromFile(projectFile)) || ctx.project.name || "Untitled";
    const result = await saveFile(document, { suggestedName, kind: PLAIN_PROJECT_KIND, bytes: async () => (await reading).text });
    fileStatus(result.status === "failed" ? result.message : "");
  } finally {
    saveAsking = false;
  }
}
// The phone's keyboard opening never hides the box being typed in (clumsy-human hunt 11-04, keep-typing-visible.ts).
keepTypingVisible(window);
const SAVE_TITLE = $("save").title;
withIcon($("save"), "save"); // its word kept as its name, out of sight (styles/app-bar.css)
// A double-click, a held Enter or a mashed Save is one save, not a file per press (clumsy-user hunt 11-04).
const saveRepeats = repeatGuard();
$("save").addEventListener("click", () => {
  if (!saveRepeats()) void save();
});
const SAVE_AS_TITLE = "Save As…: save the whole project under a name and in a place you choose";
// Open takes what a drop or paste takes (X6): every format with an importer,
// routed by its contents, so a PNG opens in Image and a project as a project.
// A format whose workspace the public app doesn't list (images: Image) is left out, and refused if dropped (listed-workspaces.ts).
const listedImporter = (format: FileFormat) => {
  const importer = representations.importerFor(format);
  return importer && (!importer.workspace || listed.some((w) => w.id === importer.workspace)) ? importer : null;
};
$<HTMLInputElement>("open-file").accept = FILE_FORMATS.filter((f) => listedImporter(f.format))
  .flatMap((f) => (f.format === "project" ? [".spindle", ".json"] : f.extensions))
  .join(",");
const OPEN_TITLE = `Open ${FILE_FORMATS.filter((f) => listedImporter(f.format)).map((f) => f.many).join(", ")}`;
// File ▾ (U0f2a), first on the bar as in Fusion: New and the exports are
// the workspace's in use (the pane last clicked, as for keys), Open and
// Save the shell's. Save also stays one click, as the icon beside it.
/** A shell key as the user reads it here (Ctrl+S, or ⌘S on a Mac), for the File menu. */
const fileKey = (keys: string) => chordLabel(parseChord(keys), /Mac|iPhone|iPad/.test(navigator.platform));
$("save").title += ` (${fileKey("Mod+S")})`;
// File ▾ > Print log… (account features 5): kept in this browser; the account code may keep it in the account too.
const printLog = startPrintLog(document);
const fileParts: FileMenuParts = {
  open: { id: "open", label: "Open…", title: OPEN_TITLE, key: fileKey("Mod+O"), run: () => $("open-file").click() },
  ...(HOME_SCREEN ? { home: { id: "file-home", label: "Projects in this browser…", title: "Projects in this browser: carry on with the last one, or find, rename or delete another", run: () => void home?.show() } } : {}),
  projects: { id: "file-projects", label: "Projects in this browser…", title: "Projects in this browser: every project kept here, to open again or delete", run: () => void projects.show() },
  ...(__ACCOUNTS__ ? { myDesigns: { id: "file-my-designs", label: "My designs in my account…", title: "My designs in my account: the designs kept in your account, to open on any device you sign in on", run: () => void accountHooks?.showDesigns() } } : {}),
  ...(__ACCOUNTS__ && pageShareSwitch().on ? { share: { id: "file-share", label: "Share a link…", title: "Share a link: make a link to a frozen copy of this design that anyone can open (this feature is still being checked)", run: () => void accountHooks?.share() } } : {}),
  ...(__ACCOUNTS__ && pageShareSwitch().on ? { publish: { id: "file-publish", label: "Publish to the library…", title: "Publish to the library: put a copy of this design in the public library, with a licence, for anyone to find (this feature is still being checked)", run: () => void accountHooks?.publish() } } : {}),
  ...(__ACCOUNTS__ && pageLiveSwitch().on ? { live: { id: "file-live", label: "Design live with others…", title: "Design live with others: start a live session and send its link; everyone in it sees each change as it's made (still being tested)", run: () => void accountHooks?.live() } } : {}),
  versions: { id: "file-versions", label: "Earlier versions…", title: "Earlier versions: how this project was earlier, kept in this browser as you work, to restore (Undo takes it back)", run: () => void versions.show() },
  printLog: { id: "file-print-log", label: "Print log…", title: "Print log: the print files you saved from Slice for printing, to note how each one printed", run: () => printLog.show() },
  save: { id: "file-save", label: "Save", title: SAVE_TITLE, key: fileKey("Mod+S"), run: () => void save() },
  saveAs: { id: "file-save-as", label: "Save As…", title: SAVE_AS_TITLE, key: fileKey("Mod+Shift+S"), run: () => void save(true) },
  savePlain: { id: "file-save-plain", label: "Save as plain JSON…", title: "Save as plain JSON: the design's history alone as one readable JSON file, for checking or debugging. It opens as a project too, but leaves out what a .spindle file keeps beside the design", run: () => void savePlain() },
  project: () => ctx.project.name || "Untitled",
  where: () => {
    const id = panesInUse().map((p) => pool.showing(p))[0];
    return workspaceTitle(id ?? current);
  },
  entries: () => {
    for (const p of panesInUse()) {
      const entries = pool.awake(p)?.view.fileEntries?.();
      if (entries) return entries;
    }
    return null;
  },
};
const file = fileMenu(document, fileParts);
$("file-bar").prepend(file.element);
// The command search box (S) lists the shell's own commands after the workspace's (issue #523): Undo and Redo, File ▾'s
// entries as File ▾ has them now (Export STL off with File ▾'s reason on an empty design) and Settings.
/** Other words the search box finds File ▾'s entries by. */
const SHELL_WORDS: Record<string, { words: string }[]> = { "file-export-stl": [{ words: "print 3d printer download" }], "file-save": [{ words: "keep download" }], [NEW_ID]: [{ words: "start blank empty clear" }] };
shellCommands(document, () => [
  { id: "shell-undo", label: "Undo", icon: "undo", key: fileKey("Mod+Z"), off: ctx.history.undoLabel() === null ? "Nothing to undo" : undefined, run: () => undoRedo("undo") },
  { id: "shell-redo", label: "Redo", icon: "redo", key: fileKey("Mod+Shift+Z"), off: ctx.history.redoLabel() === null ? "Nothing to redo" : undefined, run: () => undoRedo("redo") },
  ...fileSections(fileParts).flatMap((sec) => sec.items).map((i) => ({ id: `shell-${i.id}`, label: i.label, key: i.key, off: i.off, icon: i.icon, also: SHELL_WORDS[i.id], run: i.run })),
  { id: "shell-settings", label: "Settings", icon: "settings", also: [{ words: "options preferences units inches theme dark light mouse" }], run: () => $("settings-open").click() },
]);
/** What Open says when the last project's changes, refused because another tab saved, were kept as project `name`. */
const keptApartWords = (name: string) => `Your changes in this tab couldn't be saved, because the project was changed in another tab meanwhile. Nothing is lost: they're kept in this browser as a separate project, “${name}” (File > Projects in this browser opens it).`;
/** What is said of the project just replaced when not all of it was stored: kept apart under the name `apart` (`finishAutosave`), or its last change left out. */
const leftWords = (apart: string | null) =>
  apart !== null ? keptApartWords(apart) : leftUnopenable ? "The project you had open is kept without its last changes: SpindleLabs couldn't have opened it again with them." : "";
/** Asks whether what the opened package holds that this app doesn't know stays in its saves (it does until answered). */
function askUnknown(unknown: readonly string[]) {
  showNotice(
    "unknown-parts",
    unknownQuestion(unknown),
    {
      label: "Leave them out",
      title: "Save this design without them from now on. The file you opened isn't changed until you save over it.",
      press: () => {
        hideNotice("unknown-parts");
        // In its turn: a Save pressed before it still holds them, one pressed after it doesn't.
        ctx.history.presses.press(() => {
          if (carry !== null) carry = leaveOutUnknown(carry);
          // An Undo back to how a file was opened or saved brings its carry back: without them too.
          for (const [text, file] of filesOf) if (file.carry !== null) filesOf.set(text, { ...file, carry: leaveOutUnknown(file.carry) });
        });
      },
    },
    { label: "Keep them", title: "Save keeps them in the file", press: () => hideNotice("unknown-parts") },
  );
}

/** Puts `project` in place of the open one: every workspace mounted afresh on it, nothing to undo. */
function replaceProject(project: Project) {
  savedTo = null; // the file belonged to the old project
  projectFile = null; // and so did its name
  carry = null; // and what its package held
  hideNotice("unknown-parts"); // and the question about it
  filesOf.clear(); // and nothing of the old project can be undone back to
  freshPending = false;
  fileOwner++;
  notice.changed(); // a refused file's notice was about the old project
  ctx.selection.clear(); // it named the old part's faces
  ctx.project = project;
  endSaved(); // an opened package's saved shapes were the old project's
  useGraph(new DependencyGraph(), new ChangeNotes()); // the old notes were about the old project
  pool.forgetAll(); // every warm workspace showed the old project
  ctx.kept!.clear(); // and what they kept beside it was for the old one
  steps.stop(); // the old project's steps kept as they were, before the history starts afresh
  show(current); // mounts the workspace on the new project
  if (split) mountSplit(split.id); // and the second one
  ctx.history.reset(); // a new start: nothing from the old project to undo
  assistant.projectReplaced(); // an AI answer asked about the old project never reaches this one (tabs hunt E1)
  tabs?.landed();
}
/**
 * Replaces the open project with the one in `text`; throws, leaving the
 * open project as it was, when it doesn't read cleanly. The opened file is
 * kept in this browser only once it has shown (security audit S2): one that
 * freezes the tab while it builds is never stored, so never reopened.
 */
/**
 * Opens a project file in place of the open project. `note`: what a save won't keep of an opened package, said in the
 * top bar (.spindle plan PR 3). `from`: an opened package's carry (its document id, licence, author…), which goes into
 * its next save (.spindle plan PR 4). `only`, for a live session's design (LV7 C2): a copy kept here is taken up only
 * when it is one of these ids (copies this page made for live sessions), never the person's own project that happens to
 * hold the same text, so the pen holder's steps can never overwrite it; `kept` hears the id kept.
 */
function openProject(file: string | Uint8Array, fileName = "", note = "", from: PackageCarry | null = null, only: ReadonlySet<string> | null = null, onKept: ((id: string) => void) | null = null) {
  const read = projectFromJson(file, workspaces);
  // A project never named takes its file's name, so two opened files can be told apart in Projects in this browser
  // (every one said "Untitled", export hunt 2026-11-12, #644 item 3); a name of its own it keeps.
  const fromFile = nameFromFile(fileName);
  const project = neverNamed(read.name) && fromFile !== "" ? { ...read, name: fromFile } : read;
  // The old project is kept as it was, its last change too (finish, not stop: one made within the quiet moment
  // before Open was dropped, timeline hunt follow-up); nothing of the new one is stored yet. Changes this tab couldn't
  // store (another tab saved since) are kept as a separate project, and said (round 2 hunt A5: Open dropped them).
  tabs?.expect(null);
  const apart = finishAutosave();
  autosave = null;
  // A file already kept here as it is (opened before, unchanged since) goes on under its stored id, not as one more
  // copy no one can reach (real-use hunt B3). Looked up while it opens, once the last project's saves have landed
  // (#331: one still landing, Save's new name stored by New's last save, left the save time read here stale, and
  // the opened file's first save was refused as another tab's); a store that can't answer means a new copy.
  // A file whose project took the file's name is also looked up under the name inside it: the project it was saved
  // from, still "Untitled" here, goes on under its id with the new name, not as a second copy beside it.
  const nothing = { found: undefined, exact: false } as { found: ProjectSummary | undefined; exact: boolean };
  // Both in one look through the store, each kept project read once (nightly issue #749: two looks, one project at a
  // time, kept an Open "Saving…" for 20-35 s among 60 kept projects).
  const lookUp = async () => {
    const copy = await storedCopyOf(store, project === read ? [project] : [project, read]);
    if (copy !== undefined && only !== null && !only.has(copy.summary.id)) return nothing;
    return { found: copy?.summary, exact: copy?.index === 0 };
  };
  const copy = canKeep ? lastWrites.then(lookUp).catch(() => nothing) : Promise.resolve(nothing);
  guard.finished(); // the last project, if it was still opening, didn't freeze the tab
  // What a save won't keep of an opened package (its licence, picture…) is said, never dropped silently (.spindle plan PR 3).
  fileStatus([leftWords(apart), note].filter((w) => w !== "").join(" "));
  replaceProject(project);
  projectFile = fileName.replace(/(\.spindlelabs|\.panosolid|\.fission)?\.json$/i, ""); // Save's own ending (.spindle) it takes off itself
  carry = from; // an opened package's document id, licence, author… go into its next save
  // Not kept until it has shown: until then the mark says "Saving…" and leaving asks first. It said "Saved" (the last
  // project's mark), and a reload in that moment quietly brought the last project back instead (issue #247).
  statusBeforeOpening ??= shownStatus; // a file opened while another was still opening: the mark from before both
  if (canKeep) saveStatus({ state: "saving" });
  let kept = false;
  const keepIt = () =>
    void copy.then((looked) => {
      const found = looked.found;
      let exact = looked.exact;
      if (kept) return;
      kept = true;
      unfollow();
      if (ticket !== openings) return; // another opening, or Start fresh, since
      statusBeforeOpening = null;
      // Its first save writes it (so it is the project a reload opens), checking no other tab changed the copy since.
      openedFile = true;
      // A file already kept here as it is, and not changed while it opened, is not stored again: only brought
      // forward (the same save time), as a project opened from the list is. Stored again it got a new save time, and
      // another tab still on that project had every later edit refused as "changed in another tab" (export hunt
      // 2026-11-12, #642 item 1).
      // Kept here already under the name inside the file (the project it was saved from) and not changed while it
      // opened: it stays that project, name and all, so nothing is stored and no other tab on it is overtaken.
      if (found !== undefined && !exact && !ctx.history.canUndo()) {
        ctx.project = { ...ctx.project, name: read.name };
        ctx.history.reset();
        exact = true;
      }
      if (found === undefined || !exact || ctx.history.canUndo()) {
        const id = found?.id ?? newId();
        keep(id, false, found?.modified ?? null);
        onKept?.(id);
        return autosave?.changed(); // store the opened file, with anything changed while it opened
      }
      keep(found.id, true, found.modified);
      onKept?.(found.id);
      const waiting: AutosaveStatus = { state: "saving" };
      storingAgain.add(waiting); // kept already as it is: nothing of the person's is waiting (tabs hunt A5)
      saveStatus(waiting);
      const mine = autosave;
      const done = () => void (autosave === mine && shownStatus === waiting && saveStatus({ state: "saved" }));
      bringForward(store, found.id, found.modified).then(done, () => (autosave === mine ? autosave?.changed() : undefined)); // can't be brought forward: stored as before
    });
  // Changed before it has shown (the engine still downloading on a first visit, a big file's first build): a tab that
  // takes an edit is not frozen, so the file is kept now, with the edit. It waited for the build, and a reload or a
  // closed tab meanwhile brought the last project back without the file or the edit (#627 item 3).
  const unfollow = ctx.history.onChange(() => ctx.history.canUndo() && keepIt());
  const ticket: number = whileOpening(OPENING_FILE, keepIt);
}

/** `asked`, or a refusal once it has taken STORAGE_ANSWER_MS: a store that never answers fails in words (tabs hunt B4). */
const inTime = <T>(asked: Promise<T>) =>
  Promise.race([asked, new Promise<never>((_, refuse) => setTimeout(() => refuse(new Error("browser storage didn't answer")), STORAGE_ANSWER_MS))]);
/**
 * Opens the project kept here as `id` (File > Projects in this browser, U6a; round 2 hunt A2/A3) in place of the open
 * one, which is kept as it is (finish, as Open does). Throws, leaving the open project as it was, when it can't be
 * read. Once it has shown it is kept under its own id, and stored again as it is with a new save number
 * (bringForward), so a reload opens it; one that freezes the tab building it is never brought forward, so a reload
 * opens the last project as before (security audit S2).
 */
/** Opens of kept projects still under way (`openStored`): the store is read before the page changes at all. */
let openingStored = 0;
async function openStored(id: string): Promise<void> {
  await openStoredOrStay(id);
}
/** `openStored`, false when the person was asked first and stayed with the open project. */
async function openStoredOrStay(id: string): Promise<boolean> {
  openingStored++;
  try {
    await started;
    return await presses.replacing(() => openStoredNow(id));
  } finally {
    openingStored--;
  }
}
async function openStoredNow(id: string): Promise<boolean> {
  if (!(await leaveLiveFirst())) return false; // in a live session: asked to leave first, and stayed
  // The last project's own last saves first (the tab just left): read before they land, the project's save time would
  // be older than the state the store then holds, and every save of it refused as "changed in another tab" (#627 item 9).
  await lastWrites;
  // Its newest state when the store had no room for it (storage full), as start() opens it (real-use hunt B1).
  const kept = keptEntry(local, id);
  // Read before anything is replaced, so a store that never answers leaves the open project as it was (tabs hunt B4).
  // With the save time of exactly the state read, never the time a list showed earlier (#627 item 9).
  const read = kept === null ? await inTime(openAsStored(store, id)) : { project: projectFromJson(kept, workspaces), modified: null };
  const { project, modified } = read;
  if ((await lostIfReplaced()) && !goAnyway(`Open "${project.name || "Untitled"}"`)) return false;
  // Changes this tab couldn't store (another tab saved since) are kept as a separate project, and said, as Open does (round 2 hunt A5).
  tabs?.expect(id);
  const apart = finishAutosave();
  autosave = null;
  guard.finished();
  fileStatus(leftWords(apart));
  replaceProject(project);
  const before = shownStatus;
  // Kept under its id at once, as start() keeps the last project: its autosave must take the project as the store
  // holds it. Started once it had shown, it took a size typed meanwhile for the stored state, said "Saved" and never
  // stored it (#627 item 2). Only bringing it forward waits for the build, so one that freezes the tab is not reopened.
  keep(id, kept === null, kept === null ? modified : null, kept !== null);
  statusBeforeOpening ??= before;
  const opening: AutosaveStatus = { state: "saving" };
  if (kept === null) storingAgain.add(opening); // it is in the store as it shows (one from the journal is not)
  saveStatus(opening);
  whileOpening(OPENING_FILE, () => {
    statusBeforeOpening = null;
    if (kept !== null) return saveStatus({ state: "error", message: "this browser's storage had no room for your latest changes. They're kept until it has, and Save keeps them as a file." });
    if (modified === null) return autosave?.changed(); // no save time to expect: its first save stores it, and lists it first
    // "Saving…" until it is the project a reload opens (leaving meanwhile asks first), unless an edit's own save took over the mark.
    const waiting: AutosaveStatus = { state: "saving" };
    storingAgain.add(waiting);
    saveStatus(waiting);
    const mine = autosave;
    const done = (s: AutosaveStatus) => void (autosave === mine && shownStatus === waiting && saveStatus(s));
    bringForward(store, id, modified).then(
      () => done({ state: "saved" }),
      (e) => {
        done({ state: "saved" }); // the project itself is stored as it was: only which one a reload opens is not
        fileStatus(`"${project.name || "Untitled"}" is open, but this browser couldn't mark it as the last project (${e instanceof Error ? e.message : String(e)}), so a reload may open another one: File > Projects in this browser reaches it.`);
      },
    );
  });
  return true;
}
/** The account's version of kept project `id` saved `at` (only with accounts on and signed in); throws why not. */
async function accountVersionText(id: string, at: Date): Promise<string> {
  if (!accountHooks) throw new Error("this version is kept in your account: sign in to restore it");
  return accountHooks.versionText(id, at);
}
/** The open project's id when it is kept (null while a new one waits for its first change, or a file opens). */
const keptId = () => (autosave === null ? null : (document.body.dataset.projectId ?? null));
/**
 * Puts the open project's version saved `at` (File > Earlier versions, missing basics 3b) in place of the project as
 * it is now, as ONE undo step, the way Undo puts a state back: Undo takes it back. Throws, changing nothing, when it
 * can't be read.
 */
async function restoreVersion(at: Date, where: VersionPlace = "browser") {
  await started;
  return presses.replacing(() => restoreVersionNow(at, where));
}
async function restoreVersionNow(at: Date, where: VersionPlace) {
  const id = keptId();
  if (id === null) throw new Error("this project isn't kept in this browser yet, so it has no earlier versions");
  // A version kept only in the account (account features 2) is read from there, and opened as a file is, so one that
  // isn't a project, or comes from a newer SpindleLabs, is refused in the same words before anything changes.
  const text = where === "account" ? projectToJson(projectFromJson(await accountVersionText(id, at), workspaces)) : projectToJson(await store.openVersion(id, at));
  const when = versionTime(at, new Date());
  if (keptId() !== id) throw new Error("another project was opened meanwhile, so nothing was restored");
  ctx.selection.clear(); // it named faces of the project as it is now
  // One step: the remount's amend inside it is taken into the step, not into the present (it would leave nothing to undo).
  ctx.history.step(`Restore the version from ${when}`, () => restoreSnapshot(text));
  fileStatus(`Restored the version from ${when}. Undo takes it back.`);
}
const versions = versionList(document, {
  list: async () => {
    const id = keptId();
    if (id === null) return null;
    const [times, account] = await Promise.all([store.versions(id), accountHooks?.versionsOf(id).catch(() => null) ?? null]);
    return { name: ctx.project.name, times, account };
  },
  restore: restoreVersion,
});
const projects = listedProjects(document, {
  store,
  journal: local,
  openId: keptId,
  open: openStored,
  removed: (id) => tabs?.forget(id), // its tab goes too (tabs hunt B3)
});

/** A new, empty project in place of the open one (the home screen's New, and "+" on the design tabs). */
async function startNewProject(keepNow = false): Promise<boolean> {
  await started;
  // In its turn: an OK still being checked lands in the project left behind first (app bug hunt 2026-11-18, E-3: the home
  // screen's New project dropped it without a word), and what is pressed after New is for the new one.
  return presses.replacing(() => startNewProjectNow(keepNow));
}
async function startNewProjectNow(keepNow: boolean): Promise<boolean> {
  if (!(await leaveLiveFirst())) return false; // in a live session: asked to leave first, and stayed
  if ((await lostIfReplaced()) && !goAnyway("Start a new project")) return false;
  openings++; // a project still opening is never kept or counted as reopened
  endOffer();
  guard.finished();
  tabs?.expect(null);
  keepOnFirstChange(); // first: the last project's autosave must not store the new one over it
  const left = leftUnopenable ? leftWords(null) : "";
  replaceProject(emptyProject());
  // A new tab is kept at once, so it is still there when another tab is chosen and chosen back.
  if (keepNow && keepOnChange !== null) {
    keep(keepOnChange);
    autosave?.changed(); // stored now, not at its first change
  }
  fileStatus(left);
  return true;
}
/** The design tabs (only when the build has them, tabs.config.mjs): one tab for each project open at once. */
const tabs: ShellTabs | null = !DESIGN_TABS
  ? null
  : shellTabs(document, {
      after: $("topbar"),
      countBefore: $("menu-toggle"),
      keptId,
      projectName: () => ctx.project.name,
      workspace: () => current,
      titles: () => Object.fromEntries(workspaces.map((w) => [w.id, w.title])),
      open: async (id) => {
        const listed = (await inTime(store.list())).find((s) => s.id === id);
        // Deleted here or in another window (tabs hunt B3, C2): said as such, and its tab closed, not a raw store error.
        if (listed === undefined && keptEntry(local, id) === null) throw new ProjectGone(id);
        if (!(await leaveLiveFirst())) throw new Stayed(); // the tab on screen stays chosen
        if (!(await openStoredOrStay(id))) throw new Stayed();
      },
      start: async () => {
        if (!(await leaveLiveFirst())) throw new Stayed();
        if (!(await startNewProject(true))) throw new Stayed();
      },
      idle: () => ctx.history.whenIdle(),
      preselect: (id) => {
        const known = workspaces.find((w) => w.id === id);
        if (known && split?.id !== id) current = known.id; // the next project shows in the workspace its tab was in
      },
      capture: () => ({ history: ctx.history.save(), selection: [...ctx.selection.items], camera: viewer.main.cameraPose() }),
      apply: (view) => {
        const v = view as { history: SavedHistory; selection: GeometryReference[]; camera: Parameters<typeof viewer.main.restorePose>[0] };
        const project = ctx.project;
        // The steps come back only for the project as it was left; a project that differs starts afresh (already so).
        if (ctx.history.load(v.history)) ctx.selection.set(v.selection);
        // The camera once the workspace has shown the project and framed it, unless another tab was chosen meanwhile.
        void shownOnScreen().then(() => ctx.project === project && viewer.main.restorePose(v.camera));
      },
      // Only changes not stored yet: "Saving…" while an opened project is only being stored again as it is asked for
      // nothing (tabs hunt A5).
      unsaved: () => shownStatus.state !== "saved" && !storingAgain.has(shownStatus),
      report: fileStatus,
      kept: async () => (await inTime(store.list())).map((s) => ({ id: s.id, name: s.problem === undefined ? s.name : null })),
      view: () => $("viewport"),
      nameBox: () => nameBox.element,
      held: (id) => keptEntry(local, id) !== null,
      storage: local,
      session: (() => {
        try {
          return sessionStorage;
        } catch {
          return null; // storage off: each window starts from the last list
        }
      })(),
    });
// On a wide window the labs stand down the left with the app's own buttons, and the tabs share the top bar's row.
markRail = startLabRail(labs, (id) => show(id as WorkspaceId), { bar: $("topbar"), menu: $("workspaces"), actions: $("topbar-actions"), tabs: tabs?.strip.element ?? null, tabsAfter: $("file-bar") });
markRail(current);
document.body.classList.add("tool-dock");
markTabs = () => tabs?.strip.mark(shownStatus.state !== "saved" && !storingAgain.has(shownStatus));
/** The home screen (U6b, only when the build has it): over the open project, which stays open under it. */
const home = !HOME_SCREEN ? null : homeScreen(document, {
  list: async () => {
    takePicture();
    const listed = await listWithHeld(store, local); // with a project only the journal holds (storage full, #643 item 3)
    void pictures.keepOnly(listed.map((p) => p.id));
    return listed;
  },
  picture: async (id) => (await pictureKept, pictures.of(id)),
  openId: keptId,
  openName: () => (keptId() !== null || ctx.history.canUndo() ? ctx.project.name || "Untitled" : null),
  open: openStored,
  remove: async (id) => {
    if (id === keptId()) throw new Error("the open project can't be deleted here");
    await forget(store, local, id);
    void pictures.forget(id);
    tabs?.forget(id); // its tab goes too (tabs hunt B3)
  },
  // Not the open project (its name is the open one's to change; the screen offers no Rename for it).
  rename: async (id, name) => {
    if (id === keptId()) throw new Error("rename the open project in its own name box");
    await renameKept(store, id, name);
    tabs?.rename(id, name); // its tab says the new name (tabs hunt C5)
  },
  newProject: async () => void (await startNewProject()),
  chooseFile: () => $("open-file").click(),
  showGuide: () => $("guide-open").click(),
  workspaceTitle,
  examples: [
    { id: "arm", name: "Six-axis robot arm", note: "91 bodies, every step kept", picture: "./landing/arm-apart.webp", open: async () => openRobotArmProject(await loadRobotArm()) },
    { id: "drone", name: "Drone frame", note: "Watch it being built", picture: "./landing/drone-frame.webp", open: () => location.assign("./?demo") },
  ],
  labs: labs.filter((l) => !l.placeholder).map((l) => ({ id: l.id, title: l.title, detail: LAB_FOR[l.id] })),
  openLab: (id) => show(id as WorkspaceId),
  outline: () => viewer.outline(),
  surface: () => viewer.surface(),
  shown: () => shownOnScreen(), // the picture waits for the reopened project's body, so it never jumps to it
  // How the picture moves, shared with Settings > Appearance (this computer's choice: never sent with the account's settings).
  motion: { read: () => settings().get(HOME_MOTION_KEY, "system"), keep: (choice) => settings().set(HOME_MOTION_KEY, choice) },
});

// While a project opens (the last one reopened, or a file), the top bar
// offers to start a new one instead once it has taken OFFER_MS, so a big
// project that takes long to build is never a wait with no way out
// (security audit S2). The project being opened is then never kept (a
// file) or counted as reopened (the last one, still kept as it was).
const OFFER_MS = 1500;
const OPENING_LAST = "Opening the last project…";
const OPENING_FILE = "Opening the project…";
/** The save mark from before a file began opening, while one is opening and not yet kept (null otherwise). */
let statusBeforeOpening: AutosaveStatus | null = null;
/** The skeleton of the latest opening, so an opened package's saved shapes can take its place (5a2). */
let openingSkeleton: HeldSkeleton | null = null;
/** Counts openings: Start fresh, or another opening, ends the wait for the one before. */
let openings = 0;
/** What is being opened while the offer stands. */
let openingNow: string | null = null;
/** Settles once every workspace on screen has shown the project (each one's `ready`). */
const shownOnScreen = () => Promise.all((["main", "split"] as const).map((p) => pool.awake(p)?.view.ready)).then(() => {});
/** Returns the opening's ticket: `openings` moves past it once another opening, or Start fresh, ends its wait. */
function whileOpening(words: string, opened: () => void) {
  const ticket = ++openings;
  const loading = holdSkeleton($("viewport"), "view", words); // seen only if it takes over 200 ms (@fission/ui skeleton.ts)
  openingSkeleton = loading;
  const offer = setTimeout(() => {
    if (ticket !== openings) return;
    openingNow = words;
    fileStatus(words);
    $("opening-fresh").hidden = false;
  }, OFFER_MS);
  void shownOnScreen().then(() => {
    void loading.done();
    clearTimeout(offer);
    if (ticket !== openings) return;
    endOffer();
    opened();
  });
  return ticket;
}
/** Takes the offer away, and its words if nothing has replaced them. */
function endOffer() {
  $("opening-fresh").hidden = true;
  if (openingNow !== null && $("file-status").textContent === openingNow) fileStatus("");
  openingNow = null;
}
$("opening-fresh").addEventListener("click", () => {
  const was = openingNow;
  openings++; // the project being opened is never kept or counted as reopened
  endOffer();
  guard.finished(); // the last project didn't freeze the tab: the next visit opens it as before
  tabs?.expect(null);
  keepOnFirstChange(); // first: the last project's autosave must not store the new one over it
  replaceProject(emptyProject());
  // The file is never kept: the mark says again what it said for the last project, kept as it was.
  if (statusBeforeOpening !== null) saveStatus(statusBeforeOpening);
  statusBeforeOpening = null;
  fileStatus(
    was === OPENING_LAST
      ? "Started a new project instead. The last one is still kept in this browser: reload the page, before changing anything, to try it again."
      : "Started a new project instead. The file was not opened: open it again to try again.",
  );
});
$("open-file").addEventListener("change", async () => {
  const input = $<HTMLInputElement>("open-file");
  const file = input.files?.[0];
  input.value = ""; // so choosing the same file again opens it again
  if (file) await receive([file]);
});

// Files from outside (X6): a file dropped anywhere on the app, or pasted
// (outside a text field), goes through the representation registry: a
// project opens as Open does, a PNG or JPEG opens in Image, and anything
// else is refused in the top bar with what will take it and when. A file
// for a workspace not on screen asks first ("Open in Image?"; the owner's
// ask, 2026-10-28): Cancel opens nothing and leaves you where you were.
const elsewhere = openElsewhere(document);
/** A file the browser can no longer read: moved or deleted after the drag began, a cloud placeholder, a permission change. */
class Unreadable extends Error {}
/** Reads `part` of `file`; a failure says the file is too big for the browser (how much was being read) or gone. */
async function readBytes(file: File, part: Blob): Promise<ArrayBuffer> {
  try {
    return await part.arrayBuffer();
  } catch {
    throw new Unreadable(unreadableMessage(file.name, part.size));
  }
}
/** `folders[i]`: files[i] is a folder (a drop says so; it can't be read as a file). */
async function receive(files: File[], folders: readonly boolean[] = []) {
  await started; // or the project being reopened would replace what this opens
  let heads: FileHead[];
  try {
    // A project-named file is read whole (it is size-capped) so it can be parsed; anything else, its start.
    heads = await Promise.all(files.map(async (f, i): Promise<FileHead> => (folders[i] ? { name: f.name, size: f.size, head: new Uint8Array(), folder: true } : { name: f.name, size: f.size, head: new Uint8Array(await readBytes(f, f.slice(0, headBytesFor(f.name, f.size)))) })));
  } catch (e) {
    if (e instanceof Unreadable) return passingStatus(e.message);
    throw e;
  }
  const route = routeFiles(representations, heads, (w) => listed.some((l) => l.id === w)); // an unlisted workspace's files are refused (listed-workspaces.ts)
  if (!route) return;
  if (route.kind === "refused") return passingStatus(route.message);
  const file = files[0];
  const target = route.importer.workspace;
  if (target && pool.showing("main") !== target && pool.showing("split") !== target) {
    const here = pool.showing("main");
    if (!(await elsewhere.ask(file.name, formatInfo(route.format).one, workspaceName(target), here ? workspaceName(here) : null))) return;
  }
  try {
    await route.importer.open(file.name, new Uint8Array(await readBytes(file, file)));
  } catch (e) {
    if (e instanceof Unreadable) return passingStatus(e.message);
    if (isNewer(e)) return passingStatus(newerWords(`“${file.name}”`), true);
    return passingStatus(`Couldn't open “${file.name}”: ${e instanceof Error ? e.message : String(e)}`);
  }
  const into = route.importer.workspace;
  if (!into) return; // the shell itself (a project) has already shown it, and said what it says (openProject)
  fileStatus("");
  pool.forget(into); // mounted afresh, to show what it opened
  if (split?.id === into) mountSplit(into); // where it already is
  else show(into);
}
const carriesFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
const dropHint = (on: boolean) => {
  document.body.dataset.drop = on ? "on" : ""; // read by the e2e test
  $("workspace").classList.toggle("file-drop", on); // the outline (styles/file-drop.css)
};
window.addEventListener("dragover", (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault(); // allows the drop
  e.dataTransfer!.dropEffect = "copy";
  dropHint(true);
});
window.addEventListener("dragleave", (e) => {
  if (e.relatedTarget === null) dropHint(false); // left the window
});
window.addEventListener("drop", (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault(); // never let the browser navigate to the file
  dropHint(false);
  // Which of the dropped files are folders: only the drop's own items can tell, and only during the event.
  const entries = [...e.dataTransfer!.items].filter((item) => item.kind === "file").map((item) => item.webkitGetAsEntry?.() ?? null);
  const files = [...e.dataTransfer!.files];
  void receive(files, files.map((_, i) => entries[i]?.isDirectory === true));
});

// One shortcut table (X7b): the shell's keys and every workspace's. A key
// goes to the workspace in the pane last clicked or focused, then the other
// one on screen, then the shell; a sleeping workspace never hears one.
// Copy, cut and paste come from the clipboard events, so the browser's Edit
// menu runs them too. Keys are left alone while typing in a field, unless a
// shortcut says otherwise.
const shortcuts = new ShortcutTable(SHELL_SHORTCUTS, workspaces);
for (const c of shortcuts.clashes()) console.error(`Shortcut clash: ${c.message}`); // a unit test keeps this empty
let activePane: PaneId = "main";
for (const type of ["pointerdown", "focusin"] as const)
  document.addEventListener(type, (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("#split")) activePane = "split";
    else if (e.target.closest("#workspace")) activePane = "main";
  }, true);
/** The panes showing a workspace, the one in use first. */
const panesInUse = (): PaneId[] => (activePane === "split" ? ["split", "main"] : ["main", "split"]).filter((p): p is PaneId => pool.showing(p as PaneId) !== null);
/** Typing in a field: a text box, text area, list or editable text. A tickbox, radio or button takes no letters, so keys still reach the shortcuts after one is clicked (found in SF1: ticking Snap to grid stopped L, R, C and A). */
const TEXT_FIELDS = "input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=range], [type=color], [type=file]), textarea, select, [contenteditable]:not([contenteditable=false])";
const inText = (t: EventTarget | null) => t instanceof Element && t.closest(TEXT_FIELDS) !== null;
/**
 * Undo and Redo keys in a text field are the browser's own, of the typing in it, except where the field holds no typing
 * of its own to take back: a field whose typing is the project's steps as typed (`data-undo="app"`, Design's size
 * boxes), a list, and a box emptied once its value was used (`data-undo="app-empty"`, the sketch's typed sizes after
 * Enter). There the keys are the project's Undo and Redo. Left to the browser they did nothing for the emptied box, and
 * in a size box untyped a digit as a NEW step, a 60 mm box becoming 6 mm (Undo hunt 2026-11-12, #623).
 */
const UNDO_KEYS = new Set(["undo", "redo", "redo-y"]);
function undoIsOurs(t: EventTarget | null): boolean {
  const field = t instanceof Element ? t.closest(TEXT_FIELDS) : null;
  if (!(field instanceof HTMLElement)) return false;
  return field instanceof HTMLSelectElement || field.dataset.undo === "app" || (field.dataset.undo === "app-empty" && (field as HTMLInputElement).value === "");
}
// The browser keeps one undo of typing for the whole page, not one per field: Ctrl+Z in the command search or a panel's
// box, with nothing left of its own to untype, went on to untype the last size typed in a size box, wherever the keys
// were. A size box's typing is never the browser's to take back or redo.
document.addEventListener(
  "beforeinput",
  (e) => {
    if ((e.inputType === "historyUndo" || e.inputType === "historyRedo") && e.target instanceof HTMLElement && e.target.dataset.undo === "app") e.preventDefault();
  },
  true,
);
const shellShortcuts: Record<string, (e: Event) => boolean> = {
  shortcuts: () => (showShortcuts(), true),
  undo: () => (undoRedo("undo"), true),
  redo: () => (undoRedo("redo"), true),
  "redo-y": () => (undoRedo("redo"), true),
  save: () => (void save(), true),
  "save-as": () => (void save(true), true),
  open: () => ($("open-file").click(), true),
  "paste-files": (e) => {
    const files = [...((e as ClipboardEvent).clipboardData?.files ?? [])];
    // No files: the workspace in use may take the text (Design's copied bodies, Ctrl+V); else text pastes as usual.
    if (files.length === 0) return panesInUse().some((p) => pool.awake(p)?.view.shortcut?.("paste-bodies", e) === true);
    void receive(files);
    return true;
  },
};
/** Keys that go on while held; any other shortcut runs once a press (B5-6: Ctrl+S held a second saved 20 files, M held typed "mmmm" into Move's box). */
const HELD_KEYS = UNDO_KEYS;
/** The key held since it ran a shortcut that runs once a press. */
let ranBy: string | null = null;
document.addEventListener(
  "keydown",
  (e) => {
    if (!e.repeat) return void (ranBy = null);
    // A held Enter pressed a button again and again: one press of the key is one press of the button.
    const pressing = e.key === "Enter" && e.target instanceof HTMLButtonElement;
    if (!pressing && (ranBy === null || e.code !== ranBy)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
/** Keys of ours the browser would open a box of its own for: Save page, Open, Bookmark. */
const BROWSER_KEYS = new Set<Chord>(["Mod+s", "Mod+Shift+s", "Mod+o", "Mod+d"].map(parseChord));
function runShortcut(chord: Chord, e: Event) {
  // Taken already by what the key was pressed in (a list's own Escape, a panel's Enter): one press does one thing (B5-1, B5-5).
  if (e.defaultPrevented) return;
  // Every dialog the app opens is modal (the key list, the guide, Design's item menu and its questions): while one is
  // open no shortcut runs, so Escape is the dialog's own and the browser closes it, wherever the focus went
  // (timeline hunt, finding 13: the item menu stayed open once the focus had left it).
  // The keys the browser has its own box for are still the app's: Ctrl+S opened the browser's Save page over Settings.
  if (document.querySelector("dialog[open]")) return void (BROWSER_KEYS.has(chord) && e.preventDefault());
  const panes = panesInUse();
  const entry = shortcuts.lookup(chord, panes.map((p) => pool.showing(p)!));
  // WebKit sends copy, cut and paste to the box the text caret was last in, even one hidden since: with the focus in no text box they are the app's (B1-2).
  const on = e.type === "keydown" || inText(document.activeElement) ? e.target : document.activeElement;
  if (!entry || (!entry.inText && inText(on) && !(UNDO_KEYS.has(entry.id) && undoIsOurs(on)))) return;
  const done = entry.scope === "app" ? shellShortcuts[entry.id]?.(e) : pool.awake(panes.find((p) => pool.showing(p) === entry.scope)!)?.view.shortcut?.(entry.id, e);
  if (done === false || done === undefined) return void (BROWSER_KEYS.has(chord) && e.preventDefault()); // Ctrl+D with nothing picked bookmarked the page
  e.preventDefault();
  if (e instanceof KeyboardEvent && !HELD_KEYS.has(entry.id)) ranBy = e.code;
}
const clipboardChords = new Set<string>(Object.values(CLIPBOARD_CHORDS));
document.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  const chord = chordOf(e);
  if (chord && !clipboardChords.has(chord)) runShortcut(chord, e);
});
for (const type of ["copy", "cut", "paste"] as const) document.addEventListener(type, (e) => runShortcut(CLIPBOARD_CHORDS[type], e));
// The list of every key (?), the workspaces on screen first. No top-bar button:
// the bar has no room left for one at 1280 px (the wide-screen smoke check).
const shortcutsList = shortcutsDialog(document);
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
/** Opens the list; `back`, when given, runs once it closes (Close or Escape): opened from Settings, it goes back there. */
function showShortcuts(back?: () => void) {
  const groups = shortcuts.help(panesInUse().map((p) => pool.showing(p)!)).map((g) => ({
    title: g.scope === "app" ? "Everywhere" : workspaceTitle(g.scope),
    onScreen: g.onScreen,
    rows: g.entries.map((e) => ({ keys: chordLabel(e.chord, mac), label: e.label })),
  }));
  shortcutsList.show(groups, back);
}
// What's new (Settings > About): the public list of changes, built in from WHATS_NEW.md (whats-new.mjs). Like the
// shortcuts list, Close and Escape go back to Settings.
declare const __WHATS_NEW__: string;
declare const __WHATS_NEW_TIMES__: Record<string, string>;
declare const __APP_VERSION__: string | null;
const whatsNew = whatsNewDialog(document, __APP_VERSION__, () => parseWhatsNew(__WHATS_NEW__, __WHATS_NEW_TIMES__));
const showWhatsNew = (back?: () => void) => whatsNew.show(back);
// The top bar's number is What's new's own (the kernel's is in Settings > About); a press opens the list.
showAppVersion($("version") as HTMLButtonElement, __APP_VERSION__, () => showWhatsNew());
// Settings: a pop-up of sections (@fission/ui settings.ts), kept in this browser alone.
const settingsPage = settingsDialog(document);
let browserSettings: SettingsStore | null = null;
const settings = () => (browserSettings ??= new SettingsStore(local));
// Counting visits (Ben, 2026-12-10; @fission/ui usage-counts.ts): anonymous daily totals in the account service, only
// in a build that has it, off when the person unticks it (Settings > Privacy) or the browser sends GPC or Do Not Track.
// Started here, early, so a count fired by any module (the landing page's, a saved export's) is heard. Only the live
// builds count (they turn the test hooks off: pages.yml and the mirror's deploy); a test build counts only to a fake
// service a browser check names first (e2e/feedback.mjs), since some checks pretend not to be driven. A browser driven
// by a program (navigator.webdriver: crawlers that admit it) counts nothing.
const countService = __TEST_HOOKS__ ? (window as { __countService?: { url: string; anonKey: string } }).__countService : undefined;
if (__ACCOUNTS__ && (countService || (!__TEST_HOOKS__ && !navigator.webdriver))) {
  startCounts(window, countService ?? __ACCOUNTS__, () => settings().get(COUNTS_KEY, "on"));
  // "Open right now" on the owner's dashboard (?admin, src/admin.ts): the same rules, once a five-minute slot.
  startPresence(window, countService ?? __ACCOUNTS__, () => settings().get(COUNTS_KEY, "on"));
}
// The theme (U1b, U2a): the page already wears it (public/theme-init.js ran before the first paint); this keeps it in step with the Settings choice and the device.
// The browser checks switch the tooltips off (e2e/browser.mjs) so code that reads a title under the mouse sees it; e2e/tooltip.mjs keeps them on. The live build has no such switch.
startKeyFocus(document);
if (!(__TEST_HOOKS__ && (window as unknown as { __noTooltips?: boolean }).__noTooltips)) startTooltips(document);
// Units (U2c2): the page wears the stored unit (data-unit) and tells the screens when it changes.
const chooseUnit = startUnits(document, settings());
// Temperatures (TestLab H5c2): °C or °F, worn as data-temperature; the Settings row shows only while heat studies are on.
const chooseTemperature = startTemperatures(document, settings());
// Design's defaults (U2b): the grid size and Snap to grid a new sketch starts with, worn as data-grid-size and data-grid-snap.
const designDefaults = startDesignDefaults(document, settings());
// The mouse preset (U2d): the page wears it (data-mouse) and the 3D views follow it.
const chooseMouse = startMouse(document, settings());
const chooseTheme = startTheme(document, settings(), typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null);
$("settings-open").addEventListener("click", () => {
  settings(); // read once now, so the first real setting has its place
  // The shortcuts list opened from Settings closes back to it, with focus on its Show (Ben, 2026-11-04: it closed both).
  const backToSettings = () => settingsPage.show(document.getElementById("settings-shortcuts"));
  fillSettingsNow(backToSettings);
  settingsPage.show();
});
/** The AI provider settings live in the assistant panel: open it (the AI button, if closed) and bring them into view. */
function showAiSettings() {
  const toggle = $("assistant-toggle");
  if (toggle.getAttribute("aria-pressed") !== "true") toggle.click();
  const target = document.querySelector<HTMLElement>(".ai-settings");
  target?.scrollIntoView({ block: "start" });
  [...(target?.querySelectorAll<HTMLElement>("select, input, button") ?? [])].find((e) => e.checkVisibility())?.focus();
}
/** What's new opened from Settings closes back to it, with focus on its Show. */
function backFromWhatsNew() {
  settingsPage.show(document.getElementById("settings-whats-new"));
}
function fillSettingsNow(backToSettings: () => void) {
  fillSettings(settingsPage.body, { version: __APP_VERSION__, kernel: kernelBuild, onShortcuts: () => showShortcuts(backToSettings), onWhatsNew: () => showWhatsNew(backFromWhatsNew), theme: readThemeChoice(settings()), onTheme: chooseTheme, custom: readCustom(settings()), onCustom: (c) => applyCustom(document, settings(), c).notes, unit: readUnitChoice(settings()), onUnit: chooseUnit, ...(heatShown() ? { temperature: readTemperatureChoice(settings()), onTemperature: chooseTemperature } : {}), onReportBug: () => feedback.show("problem"), onFeedback: () => feedback.show(), ...(__ACCOUNTS__ ? { counts: (settings().get(COUNTS_KEY, "on") as string) !== "off", onCounts: (on: boolean) => settings().set(COUNTS_KEY, on ? "on" : "off") } : {}), mouse: readMouseChoice(settings()), onMouse: chooseMouse, grid: readGridSize(settings()), onGrid: designDefaults.setGrid, snap: readGridSnap(settings()), onSnap: designDefaults.setSnap, buildTimes: readBuildTimes(settings()), onBuildTimes: designDefaults.setBuildTimes, onAiSettings: showAiSettings, ...(home ? { motion: motionChoiceOf(settings().get(HOME_MOTION_KEY, "system")), onMotion: (choice: MotionChoice) => settings().set(HOME_MOTION_KEY, choice) } : {}) });
}
// Report a bug (Ben, 2026-11-04, easier 2026-11-11; @fission/ui bug-report.ts): from Settings > About, one optional
// box and the open design attached (ticked by default), sent to the report service when there is one, else a filled-in
// GitHub issue in a new tab with the design downloaded to drag into it. The app adds the version, browser, screen,
// workspace and the page's last few errors (kept here from the moment the page starts).
const recentErrors: string[] = [];
const keepError = (text: string) => {
  recentErrors.push(text.slice(0, 300));
  if (recentErrors.length > 10) recentErrors.shift();
};
window.addEventListener("error", (e) => keepError(`${e.message}${e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno})` : ""}`));
window.addEventListener("unhandledrejection", (e) => keepError(`Unhandled: ${e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : String(e.reason)}`));
// Feedback (Ben, 2026-12-10, launch; @fission/ui feedback.ts): the top bar's Feedback button and Settings > About. A
// message, an optional reply address and an optional picture of the 3D view (shown before it goes), sent privately to
// the same service as Report a bug; never the design. Its Problem is Report a bug.
const feedback = feedbackDialog(document, {
  facts: () => ({ appVersion: __APP_VERSION__ ?? "unknown", kernelVersion: kernelBuild ?? "not started", browser: navigator.userAgent, screen: `${innerWidth} × ${innerHeight}`, workspace: current }),
  picture: async () => {
    const png = await viewer.picture().catch(() => null);
    return png ? shrinkPicture(document, png) : null;
  },
  endpoint: bugReportEndpoint(location.origin, (window as { __bugReportService?: string }).__bugReportService),
  bug: {
    facts: () => ({ version: `${__APP_VERSION__ ?? "unknown"} (${kernelBuild === null ? "kernel not started" : `kernel v${kernelBuild}`})`, browser: navigator.userAgent, screen: `${innerWidth} × ${innerHeight}`, workspace: current, errors: [...recentErrors] }),
    design: () => ({ name: projectFile || ctx.project.name || "Untitled", text: projectToJson(ctx.project) }),
    open: (url) => void window.open(url, "_blank", "noopener"),
    download: (name, text) => {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    },
    // On SpindleLabs' own pages, the report service; a browser test may name a fake one before the page loads.
    endpoint: bugReportEndpoint(location.origin, (window as { __bugReportService?: string }).__bugReportService),
  },
  open: (url) => void window.open(url, "_blank", "noopener"),
  onSent: () => countUsage(window, "feedback-sent"),
});
$("feedback-open").addEventListener("click", () => feedback.show());
// The first body a person makes in a page (counting, usage-counts.ts): the design going from no bodies to some by an
// edit they can undo, not by a file opened. Read after each change and each amend (a body is numbered once built).
let bodiesSeen = -1;
const bodiesNow = () => (ctx.project.workspaces.design as { bodies?: unknown[] } | undefined)?.bodies?.length ?? 0;
ctx.history.onChange(() => {
  const now = bodiesNow();
  if (bodiesSeen >= 0 && firstBodyMade(bodiesSeen, now, ctx.history.canUndo())) countUsage(window, "first-body");
  bodiesSeen = now;
});
/** The kernel's release, once it has started (Settings > About shows it; live design waits for it). */
const kernelVersion = ctx.kernel.call("kernel_version") as Promise<string>;
/**
 * Before another design takes the open one's place: true at once unless in a live session, where it asks to leave (or
 * stop) first (live.ts `leaveFirst`). Every way in calls it: Open's files, Projects, My designs, New, a tab, a shared copy.
 */
const leaveLiveFirst = (): Promise<boolean> => accountHooks?.leaveLiveFirst() ?? Promise.resolve(true);
/**
 * The shell's side of live design (LV1d2, packages/live `LiveShell`): steps from the person with the pen are put in
 * place (the project swapped, each mounted workspace asked to follow it, keeping the camera, selection and panels; one
 * that can't is mounted afresh), and a whole design arriving opens like a file opened (the design left is kept here).
 * The followed design is kept in this browser like any open project, so nothing seen is lost if the link drops.
 */
/**
 * The ids of the copies this page kept for live sessions' designs (LV7 C2): a design arriving again (a reload of the
 * whole design) goes on in its own copy, and a person's own project with the same text is never taken up.
 */
const LIVE_COPIES_KEY = "spindle.live.copies";
const liveCopies: Set<string> = (() => {
  try {
    const kept: unknown = JSON.parse(session?.getItem(LIVE_COPIES_KEY) ?? "[]");
    return new Set(Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string").slice(-50) : []);
  } catch {
    return new Set<string>();
  }
})();
/** Notes a copy kept for a live session, for this tab (a reload rejoining goes on in the same copy). */
function keptLiveCopy(id: string): void {
  liveCopies.add(id);
  try {
    session?.setItem(LIVE_COPIES_KEY, JSON.stringify([...liveCopies].slice(-50)));
  } catch {
    // Storage full or off: this page remembers it.
  }
}
function liveShell(): LiveShell {
  return {
    kernel: kernelBuild ?? "unknown",
    history: ctx.history,
    project: () => ctx.project,
    setProject(project) {
      ctx.project = project;
      autosave?.changed();
      tabs?.sync();
    },
    read: (text) => projectFromJson(text, workspaces),
    mounted: () =>
      pool.entries().map(({ id, pane, instance }) => ({
        workspace: instance.view,
        forget() {
          const shown = pool.showing(pane) === id;
          pool.forget(id);
          if (!shown) return; // mounted afresh when next shown
          if (pane === "main") show(current);
          else mountSplit(id);
        },
      })),
    design: () => pool.entries().find((e) => e.id === "design")?.instance.view ?? null,
    async open(text) {
      await presses.replacing(() => openProject(text, "", "", null, liveCopies, keptLiveCopy));
      await shownOnScreen();
    },
  };
}
// My designs' hooks, once the account code has started (pictureOfView and accountHooks are near the top).
if (__ACCOUNTS__)
  void import("./account.ts").then(async (m) => {
    // My designs (account features 1) reads and keeps projects through the same store as everything else, and opens
    // them the way File > Projects in this browser does.
    accountHooks =
      (await m.startAccounts(__ACCOUNTS__!, {
        list: () => store.list(),
        text: async (id) => {
          try {
            return projectToJson(await store.open(id));
          } catch {
            return null; // gone, or can't be read: not sent
          }
        },
        read: async (id) => {
          try {
            const { project, modified } = await openAsStored(store, id);
            // No save time to be had with it: not sent now, rather than under another state's (bug-reports #63, L5-2).
            return modified === null ? null : { text: projectToJson(project), name: project.name, modified };
          } catch {
            return null; // as `text`
          }
        },
        stored: (id) => store.text(id),
        asRead: (text) => {
          try {
            return projectToJson(projectFromJson(text, workspaces));
          } catch {
            return null;
          }
        },
        put: async (id, text, name, savedAt, was) => {
          const project = projectFromJson(text, workspaces);
          project.name = name;
          const key = id ?? newId();
          try {
            // Over a project only while it is the one compared, and never at its very save time, which would hide the change from a tab open on it.
            await store.save(key, project, was !== undefined && savedAt.getTime() === was.getTime() ? new Date(was.getTime() + 1) : savedAt, was);
          } catch (e) {
            if (id !== null && e instanceof ProjectChangedError) return null; // another tab saved (or deleted) it since
            throw e;
          }
          return key;
        },
        openId: () => (autosave === null ? null : (document.body.dataset.projectId ?? null)),
        open: openStored,
        workspace: () => current,
        picture: pictureOfView,
      }, {
        // Settings that follow you (account features 3) were just written to this browser's storage: the Settings
        // page's are read again and the theme and units put on at once; the slicer's are read when its dialog opens.
        applied: (keys) => {
          if (!keys.includes(SETTINGS_KEY)) return;
          settings().reload();
          chooseTheme(readThemeChoice(settings()));
          chooseUnit(readUnitChoice(settings()));
          chooseTemperature(readTemperatureChoice(settings()));
          chooseMouse(readMouseChoice(settings()));
          // Open meanwhile: it shows the new choices.
          if (settingsPage.open) fillSettingsNow(() => settingsPage.show());
        },
      }, {
        // Sharing links (community C2): the open design's text, a picture of it, and a link's copy opened as a new project.
        current: () => (ctx.project ? { name: ctx.project.name || "Untitled", text: projectToJson(ctx.project) } : null),
        // Read once everything pressed before is in it, so a link never shows the design without its last step (private bug-reports #72, C3-7).
        landed: async () => {
          const { project, text } = await presses.reading();
          return { name: project.name || "Untitled", text };
        },
        picture: pictureOfView,
        openText: async (text) => {
          await started;
          await presses.replacing(async () => {
            if (!(await leaveLiveFirst())) return; // in a live session: asked to leave first, and stayed
            if ((await lostIfReplaced()) && !goAnyway("Open the shared design")) return;
            openProject(text, "");
          });
        },
        startNew: async () => void (await startNewProject()),
      }, {
        // Live design (LV1e, ?live): the open design's name and this page's kernel release; started once the kernel has
        // said its release. LV1d2: the shell's parts the Design hook works on, and where a fingerprint report goes.
        designName: () => (ctx.project ? ctx.project.name || "Untitled" : null),
        kernel: () => kernelBuild ?? "unknown",
        view: viewer, // pointers and "look here" (LV1f)
        ready: kernelVersion,
        shell: liveShell,
        reports: {
          send: (payload) => sendBugReport(bugReportEndpoint(location.origin, (window as { __bugReportService?: string }).__bugReportService), payload),
          endpoint: () => bugReportEndpoint(location.origin, (window as { __bugReportService?: string }).__bugReportService),
          setting: () => settings().get(COUNTS_KEY, "on"),
          facts: () => ({ app: __APP_VERSION__ ?? "unknown", browser: navigator.userAgent }),
        },
      })) ?? null;
  });
// Undo and Redo (step 20b): the top bar's buttons and the keys above. Each
// button says what it would take back or do again, and is off when there is
// nothing; a snapshot that can't be put back says why and moves nothing.
// Each waits in the app's one line of presses (shell-presses.ts), so pressed while an OK is still checked it takes back
// that OK and not the step before (clumsy hunt 2026-11-04), and what is pressed after it is for the design it brings.
function undoRedo(which: "undo" | "redo") {
  // Pressed while a design tab opens, it was meant for the design being left: carried out, it took a step out of that
  // design or the one coming (tabs hunt A1, A2), so it is ignored.
  if (!tabs?.switching()) presses.undoRedo(which);
}
/**
 * The tool whose panel is open in a pane on screen (issue #520, as Fusion's): Undo cancels just it, taking back no older
 * step (it recorded nothing before its OK); Redo and History's jumps wait until it closes, so nothing typed is lost.
 */
function openTool(): { name: string; cancel(): void; drawing?: true } | null {
  for (const p of panesInUse()) {
    const tool = pool.awake(p)?.view.openTool?.() ?? null;
    if (tool) return tool;
  }
  return null;
}
function showUndoRedo() {
  // An OK still with the kernel (held) is the tool finishing: Undo and Redo wait for it and then act on the project.
  const tool = ctx.history.busy() ? null : openTool();
  const buttons = [
    ["undo", "Undo", ctx.history.undoLabel(), "Mod+Z"],
    ["redo", "Redo", ctx.history.redoLabel(), "Mod+Shift+Z"],
  ] as const;
  for (const [id, verb, label, chord] of buttons) {
    const b = $<HTMLButtonElement>(id);
    // Pressed while an OK is still being worked out, it waits for it (History.whenIdle) and says so: lit and pulsing
    // (styles/undo-redo.css), its title saying why, until the press has been carried out.
    const waiting = presses.waitingOn(id) > 0;
    b.toggleAttribute("aria-busy", waiting);
    if (waiting) b.setAttribute("aria-busy", "true");
    // What it says of the project's own steps, tool or none: the browser checks read it to see that nothing was recorded.
    b.dataset.projectStep = label === null ? `Nothing to ${id}` : `${verb} ${label} (${chordLabel(chord, mac)})`;
    if (tool && !waiting && !(tool.drawing && id === "redo")) {
      // A tool open: Undo cancels it alone, Redo waits until it closes (issue #520).
      greyOut(b, id === "redo");
      b.title = id === "undo" ? `Undo: cancel ${tool.name} (${chordLabel(chord, mac)})` : `Redo waits until ${tool.name} is closed (OK or Cancel)`;
      continue;
    }
    // From the moment an OK is pressed (held work, `history.hold`) Undo would take it back once it lands, so it says so and
    // takes a press (SL #708 item 3: it stayed grey, or named the step before, until the kernel answered, and a press was lost).
    const ahead = id === "undo" && ctx.history.busy();
    greyOut(b, label === null && !waiting && !ahead);
    b.title = waiting || ahead ? `${verb} waits for the change still being worked out${id === "undo" ? ", then takes it back" : ""}` : label === null ? `Nothing to ${id}` : `${verb} ${label} (${chordLabel(chord, mac)})`;
  }
}
// At phone width the pair leaves the bar for the main viewport's
// bottom-right corner, across from the View buttons (step 20c): one tap, by
// the thumb, beside the part it changes; the bar keeps its room for the
// workspace button. Wider screens keep it on the bar after Save, as Fusion.
const phone = matchMedia("(max-width: 640px)");
function placeUndoRedo() {
  const pair = $("undo-redo");
  pair.classList.toggle("docked", phone.matches);
  // Before the View buttons in the page: its top is higher, so keyboard focus still moves down the screen.
  if (phone.matches) $("view-controls").before(pair);
  else $("save").after(pair);
}
phone.addEventListener("change", placeUndoRedo);
placeUndoRedo();
// An open sheet lifts the docked pair above its top edge, so a size mistyped in it can be undone (SL #623 item 6).
liftOverSheets(document, $("undo-redo"), phone);
for (const id of ["undo", "redo"] as const) $(id).append(iconSvg(document, id)); // named by aria-label
for (const id of ["undo", "redo"] as const) $(id).addEventListener("click", () => isGreyed($<HTMLButtonElement>(id)) || undoRedo(id));
ctx.history.onChange(showUndoRedo);
ctx.history.onChange(notice.changed); // a passing notice goes at the next change
refreshUndoRedo = showUndoRedo;
ctx.history.onBusy(showUndoRedo);
showUndoRedo();
// The open project's name in the top bar's empty middle (UI audit 2026-11-12, Ben's choice A), renamed in place: a
// rename is an undo step and is stored like any edit, and the design tabs follow it. Shown again after every change to
// the history (an undo, another project opened). Phones leave it out (@fission/ui styles/project-name.css).
const nameBox = projectNameBox(document, {
  name: () => ctx.project.name,
  // Keys typed in the box rename at once (SL #764 item 4), folded into one undo step like a size box's.
  rename: (name, typing) =>
    void ctx.history.presses.press(
      () => {
        ctx.project.name = name;
        projectChanged("Rename project", typing ? "project-name" : undefined);
      },
      { key: "project-name" },
    ),
  maxLength: MAX_PROJECT_NAME,
});
if (!tabs) $("save-status").before(nameBox.element); // with the tabs on, the tab names the project and is renamed in place
ctx.history.onChange(nameBox.refresh);
// History: every step kept, to go back (or forward) to any of them at once. Waits for an OK the kernel still checks
// like Undo and Redo do, so it goes back from the finished step.
function jumpHistory(step: number) {
  if (!tabs?.switching()) presses.jump(step); // meant for the design being left, as Undo (tabs hunt A1)
}
const historyUi = historyPanel(document, { steps: () => ctx.history.steps(), jump: jumpHistory, now: () => Date.now(), isPhone: () => phone.matches });
$("redo").after(historyUi.button);
document.body.append(historyUi.panel);
ctx.history.onChange(historyUi.refresh);
// AI, Guide, Feedback and Settings, small at the bar's right (styles/app-bar.css).
withIcon($("assistant-toggle"), "ai", 16);
withIcon($("guide-open"), "guide", 16);
withIcon($("feedback-open"), "feedback", 16);
withIcon($("settings-open"), "settings", 16);
/** The panel opened last of Files, Properties and the AI panel: the one sheet kept when the window narrows to a phone's. */
let lastSheet: "browser" | "properties" | "assistant" | null = null;
// One assistant panel for every workspace, beside the viewport.
const setAssistant = (open: boolean) => {
  const panel = $("assistant");
  if (!!panel.hidden !== open) return;
  if (open) lastSheet = "assistant";
  panel.hidden = !open;
  $("assistant-toggle").setAttribute("aria-pressed", String(open));
  document.body.classList.toggle("assistant-narrow", open); // styles/assistant-narrow.css
  if (open) assistant.opened();
  else assistant.closed(); // the AI's preview leaves the view with its Accept and Reject (app hunt A6-5)
};
$("assistant-toggle").addEventListener("click", () => {
  const open = !!$("assistant").hidden;
  // At phone width the panel is a sheet over the view like the other two (styles/phone-sheet.css): one at a time.
  if (open && window.matchMedia("(max-width: 640px)").matches) for (const slot of ["browser", "properties"]) $(`${slot}-toggle`).dispatchEvent(new CustomEvent("sheet-close"));
  setAssistant(open);
});
// At phone width the browser and properties fold away behind two toggles
// (theme.css hides a closed one there); wider screens hide the toggles and
// show both panels. The state lives on #workspace, so it survives switching.
for (const slot of ["browser", "properties"] as const) {
  const toggle = $(`${slot}-toggle`);
  const set = (open: boolean) => {
    if (open && toggle.getAttribute("aria-expanded") !== "true") lastSheet = slot;
    const was = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(open));
    $("workspace").dataset[slot] = open ? "open" : "closed";
    // The workspace in the slot hears its sheet open and shut (Body facts goes out when the sheet it opened shuts).
    if (was !== open) $(slot).dispatchEvent(new CustomEvent(`${slot}-sheet`, { detail: { open } }));
  };
  set(toggle.getAttribute("aria-expanded") === "true");
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    // At phone width each opens as a sheet over the view (styles/phone-sheet.css): one at a time.
    if (open) for (const other of ["browser", "properties"] as const) if (other !== slot) $(`${other}-toggle`).dispatchEvent(new CustomEvent("sheet-close"));
    if (open && window.matchMedia("(max-width: 640px)").matches) setAssistant(false);
    set(open);
  });
  toggle.addEventListener("sheet-close", () => set(false));
}
// Narrowed to a phone's width, the panels open beside the view become sheets over it, and only one may be open (clumsy-user
// hunt 2026-11-04: Properties opened on a phone, the window widened, the AI panel opened, narrowed again: both sheets open,
// one over the other). The one opened last stays.
phone.addEventListener("change", () => {
  if (!phone.matches) return;
  for (const slot of ["browser", "properties"] as const) if (slot !== lastSheet) $(`${slot}-toggle`).dispatchEvent(new CustomEvent("sheet-close"));
  if (lastSheet !== "assistant") setAssistant(false);
});
// At phone width what a tool asks for lives in the Properties sheet, so the sheet opens when it appears
// (Edit feature, Move's boxes once a body is picked, Combine's once its bodies are: without the sheet open they are out of reach; Extrude's once its shape is picked; not the plane prompt:
// the bar over the view, phone-float.ts, holds the planes, Finish and Cancel) and closes again, if it opened it, when
// that is done, leaving the view clear to draw in; as the folded panel opens for a tool's box on a wide screen.
{
  const toggle = $("properties-toggle");
  const phone = window.matchMedia("(max-width: 640px)");
  let wanted = false;
  let opened = false;
  let shows = ""; // the Combine panel's count of times it was shown: one more means a Combine started again, even over an open one (#586)
  // `turned`: the screen just became phone width (a sketch started sideways, then the phone turned upright), so a prompt already up is shown.
  const update = (turned: boolean) => {
    const props = $("properties"); // a workspace's mount replaces the slot, so it is looked up each time
    const now = props.querySelector<HTMLElement>("#feature-edit:not([hidden])") !== null || props.querySelector("#move-panel:not([hidden]) #move-bodies:not([hidden])") !== null ||
      // Combine's operation and OK once its target and a tool are picked (or an edited Combine's), its hint over the view gone (35f1d).
      (props.querySelector("#combine-panel:not([hidden])") !== null && document.querySelector("#combine-hint[hidden]") !== null) ||
      // Chamfer's size boxes and OK once an edge is picked, its hint over the view gone (44a-app2).
      (props.querySelector("#chamfer-panel:not([hidden])") !== null && document.querySelector("#chamfer-hint[hidden]") !== null) ||
      // Shell's thickness box and OK once a face or body is picked, its hint over the view gone (35h2c-app2).
      (props.querySelector("#shell-panel:not([hidden])") !== null && document.querySelector("#shell-hint[hidden]") !== null) ||
      // Pattern's boxes and OK once a body is picked (or an edited Pattern's), its hint over the view gone (61c).
      (props.querySelector("#pattern-panel:not([hidden])") !== null && document.querySelector("#pattern-hint[hidden]") !== null) ||
      // Extrude's distance once the shape picked can be extruded.
      props.querySelector("#extrude-panel:not([hidden])[data-closed='true']") !== null ||
      // Mirror's planes and OK once a body is picked, its hint over the view gone.
      (props.querySelector("#copy-panel:not([hidden])") !== null && document.querySelector("#copy-hint[hidden]") !== null) ||
      // Construct's rows, lists and number (step 59a2): the sheet opens with it, a tap on the view puts it away to pick.
      props.querySelector("#construct-panel:not([hidden])") !== null;
    const again = (props.querySelector<HTMLElement>("#combine-panel:not([hidden])") ?? props.querySelector<HTMLElement>("#pattern-panel:not([hidden])") ?? props.querySelector<HTMLElement>("#construct-panel:not([hidden])"))?.dataset.shows ?? "";
    const restarted = now && again !== "" && again !== shows;
    shows = again;
    if (now === wanted && !(turned && now) && !restarted) return;
    wanted = now;
    const open = toggle.getAttribute("aria-expanded") === "true";
    if (now && phone.matches && !open) {
      toggle.click();
      opened = true;
      // The panel's first box took the keys while the sheet was still closed (nothing hidden is focused): give them again.
      const give = () => $("properties").querySelector<HTMLElement>("#feature-edit:not([hidden]) input")?.focus();
      give();
      // WebKit and Firefox lay the sheet out a frame later, and the row menu that chose Edit feature gives the focus back to
      // its opener (in the sheet just put away) as it closes, which WebKit can leave on the opener rather than the page:
      // try again until the focus is inside the panel (a tap on one of its boxes puts it there for good).
      for (const ms of [0, 50, 100, 200, 300, 500, 800]) setTimeout(() => !$("properties").querySelector("#feature-edit:not([hidden])")?.contains(document.activeElement) && give(), ms);
    } else if (!now && opened && open) {
      toggle.click();
      opened = false;
    } else if (!now) opened = false;
  };
  phone.addEventListener("change", () => phone.matches && update(true));
  new MutationObserver(() => update(false)).observe($("workspace"), { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "data-shows", "data-closed"] });
}
// At phone width the bar over the view (phone-float.ts) ends the tool in use; a tool ending puts the Properties sheet away.
startPhoneFloat($("workspace"), $("viewport"), () => {
  if (window.matchMedia("(max-width: 640px)").matches) $("properties-toggle").dispatchEvent(new CustomEvent("sheet-close"));
});
// Body facts (Inspect ▾) shows the numbers in the Properties sheet, which at phone width stays shut unless asked (demo rehearsal 10-28).
// It says in the event's detail (Design's FactsReveal) whether this is a phone and whether the sheet opened for it, and pressed
// again it asks for the sheet it opened to shut (button toggles, Ben 2026-11-11).
$("workspace").addEventListener("properties-reveal", (e) => {
  const toggle = $("properties-toggle");
  const asked = e instanceof CustomEvent && typeof e.detail === "object" && e.detail !== null ? (e.detail as { opened?: boolean; phone?: boolean }) : null;
  const phone = window.matchMedia("(max-width: 640px)").matches;
  if (asked) asked.phone = phone;
  if (phone && toggle.getAttribute("aria-expanded") !== "true") {
    toggle.click();
    if (asked) asked.opened = true;
  }
});
$("workspace").addEventListener("properties-conceal", () => {
  if (window.matchMedia("(max-width: 640px)").matches) $("properties-toggle").dispatchEvent(new CustomEvent("sheet-close"));
});
// A press in the view outside a sheet puts the sheet away (a tap on the part beside it is the way out; the toggles still work).
{
  const phone = window.matchMedia("(max-width: 640px)");
  $("workspace").addEventListener("pointerdown", (e) => {
    if (!phone.matches || !(e.target instanceof Element) || !e.target.closest("#viewport") || e.target.closest("#phone-float") || e.target.closest("#undo-redo")) return; // the bar over the view ends a tool, which puts the sheet away itself; Undo and Redo leave it open, so the size is seen going back
    for (const slot of ["browser", "properties"]) {
      // A sheet marked to stay (TestLab's set-up on a phone, UI review R2) stays open while the part is turned or tapped beside.
      if ($(slot).dataset.sheetStays === "true") continue;
      const toggle = $(`${slot}-toggle`);
      if (toggle.getAttribute("aria-expanded") === "true") toggle.click();
    }
    setAssistant(false);
  });
}
// A sheet marked to stay open (TestLab's set-up on a phone) has the view framed above it, so the part is not under it
// (UI review R2b, src/sheet-cover.ts and @fission/viewport cover.ts).
watchSheetCover(document, window.matchMedia("(max-width: 640px)"), ["browser", "properties"], (top) => viewer.setCover(top));
// Dragging a sheet down by its handle puts it away too (src/sheet-drag.ts).
sheetDrag(document, window.matchMedia("(max-width: 640px)"), (sheet) => {
  if (sheet.id === "assistant") setAssistant(false);
  else $(`${sheet.id}-toggle`).dispatchEvent(new CustomEvent("sheet-close"));
});
const fromHash = (): WorkspaceId => workspaces.find((w) => w.id === location.hash.slice(1))?.id ?? "design";
// Links (and back/forward) can name a workspace: #design, #slice, …
window.addEventListener("hashchange", () => show(fromHash()));
// Start on the project saved most recently in this browser, or a new one.
// One that can't be read is left stored as it is, and a new project starts
// with a message saying so; so does one the last visit started opening and
// never finished (it froze or crashed the tab), once: the visit after tries
// it again. A browser that can't keep projects at all still gets a working
// app (Save and Open use files). Never a blank app: storage that doesn't
// answer within STORAGE_ANSWER_MS is taken as failing (blind spots B2b: an
// IndexedDB that never answered left the app blank for good).
async function start() {
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const answered = <T>(asked: Promise<T>) =>
    Promise.race([asked, new Promise<never>((_, refuse) => setTimeout(() => refuse(new Error("browser storage didn't answer")), STORAGE_ANSWER_MS))]);
  let newest: string | undefined;
  let newestAt: Date | null = null;
  try {
    // Changes the last visit left with before they were stored go back first, so the project reopens with them.
    const unsaved = await answered(recoverUnsaved(store, local, workspaces, undefined, (id) => leftWithChange.add(id)));
    if (unsaved.length > 0) fileStatus(`${unsaved.join(". ")}.`.replace(/^./, (c) => c.toUpperCase()));
    // A project only the journal holds (storage full when it was opened) is listed too, by when it was written, so it is
    // what opens when it is the newest work (#627 item 5); this tab's own project first, when it is still kept (item 10).
    const listed = await answered(listWithHeld(store, local));
    let mine: string | null = null;
    try {
      mine = session?.getItem(TAB_PROJECT_KEY) ?? null;
    } catch {
      // storage off: the newest
    }
    const top = listed.find((s) => s.id === mine) ?? listed[0];
    newest = top?.id;
    newestAt = top && !top.problem && !top.held ? top.modified : null; // a summary that can't be read, or none (held only in the journal), gives no save time to expect
  } catch (e) {
    canKeep = false;
    // Said for as long as it is so: the words below go with the next message (#627 item 4).
    saveStatus({ state: "error", message: "nothing is kept in this browser. Use Save to keep your work as a file." });
    fileStatus(`Projects can't be kept in this browser (${why(e)}). Use Save to keep your work as a file.`);
    show(fromHash());
    return ctx.history.reset();
  }
  let opened: string | undefined;
  try {
    // The landing page's robot arm picked already (public/landing-init.js, src/landing.ts): the arm opens in its place,
    // so the last project isn't built first only to be put away (the kernel builds one thing at a time).
    if ((window as { spindleLanding?: { picked?: string | null } }).spindleLanding?.picked === "example") newest = undefined;
    if (newest && (await guard.check(newest))) {
      keepOnFirstChange();
      fileStatus("The last project didn't finish opening on your last visit, so a new one was started. The old one is still kept in this browser: reload the page now, before changing anything, to try it again.");
    } else if (newest) {
      guard.opening(newest);
      // Its newest state, when the store had no room for it (storage full): kept in the journal, and what the user
      // last saw, so it is what opens and what Save writes (real-use hunt B1). Its autosave stores it once it can.
      const kept = keptEntry(local, newest);
      // With the save time of exactly the state read: another tab may have saved since the list was (lost-work hunt 2026-12-22, L1-7).
      const read = kept === null ? await answered(openAsStored(store, newest)) : null;
      if (read !== null) newestAt = read.modified;
      ctx.project = read === null ? projectFromJson(kept!, workspaces) : read.project;
      keep(newest, kept === null, newestAt, kept !== null);
      saveStatus(kept === null ? { state: "saved" } : { state: "error", message: "this browser's storage had no room for your latest changes. They're kept until it has, and Save keeps them as a file." });
      opened = newest;
      // A first visit's empty design is kept from its first change, as every new one is: kept at once, a New project
      // or a file opened left it behind as an empty "Untitled" (a second design tab; app bug hunt 2026-11-18, D-4).
    } else {
      keepOnFirstChange();
      saveStatus({ state: "saved" }); // nothing of the person's to keep yet, as after New project: the bar says Saved as it did
    }
  } catch (e) {
    guard.finished(); // refused with a message, which is not a freeze
    keepOnFirstChange(); // stored only once changed, so a reload tries the old one again (real-use hunt A1)
    if (isNewer(e)) fileStatus("The last project was saved by a newer SpindleLabs. It is still kept in this browser: reload this page to update and open it. A new one was started meanwhile.", true);
    else fileStatus(`Couldn't open the last project (${why(e)}), so a new one was started. The old one is still kept in this browser.`);
  }
  show(fromHash());
  // Counted as reopened once it has shown: a tab that freezes building it leaves the mark.
  if (opened) whileOpening(OPENING_LAST, () => guard.shown(opened));
  ctx.history.reset(); // the project as it opened is the start
}
// Save, Open, a drop and a paste wait for this: until the last project is
// open, ctx.project is the empty one the app starts with.
const started = start();
if (tabs) void started.then(() => tabs.restore());
// Not under the landing page (public/landing-init.js): its pick says where to go, and the home screen made everything
// else inert, the landing page too, so it could not be scrolled or clicked (Ben, website bug hunt 2026-12-11, with ?all on
// for the tab).
const landingUp = (window as { spindleLanding?: { on(): boolean } }).spindleLanding?.on() === true;
if (home && !previews().demo && !landingUp) void started.then(() => home.show());
// ?demo (Ben, 2026-12-10): the showpiece drone frame opened and its tour offered (demo-tour.ts), loaded only when asked.
if (previews().demo)
  void started.then(async () => {
    const [{ demoTour, DEMO_FILE }, { default: text }] = await Promise.all([import("./demo-tour.ts"), import("./demo/drone.spindle?raw")]);
    const tour = demoTour({
      project: () => ctx.project,
      viewport: ctx.viewport,
      cover: (top) => viewer.setCover(top),
      openDemo: () => {
        openProject(text, DEMO_FILE);
        location.hash = "#design";
      },
      showPage: (page) => {
        if (location.hash !== `#${page}`) location.hash = `#${page}`;
      },
      // test-hooks&no-early-test: step 12's test is never started early (its browser check's deliberate break).
      kernel: __TEST_HOOKS__ && hooks.has("test-hooks") && hooks.has("no-early-test") ? { call: ctx.kernel.call.bind(ctx.kernel) } : ctx.kernel,
      representations,
      lendDesign: (registry, kernel) => designWorkspace.registerRepresentations?.(registry, kernel),
      // test-hooks&no-early-helper: no helper kernel, so step 12's test starts at step 11 on the app's kernel (its browser check).
      ...(__TEST_HOOKS__ && hooks.has("test-hooks") && hooks.has("no-early-helper") ? { helper: () => null } : {}),
      // test-hooks&skip-after=N: step 12 offers to skip after N s (its browser check).
      ...(__TEST_HOOKS__ && hooks.has("test-hooks") && hooks.has("skip-after") ? { skipAfterS: Number(hooks.get("skip-after")) } : {}),
    });
    tour.offer();
  });
appLoaded(started.then(shownOnScreen), ctx.kernel); // index.html's skeleton goes once the project is shown and the kernel has answered
kernelVersion.then((v) => {
  kernelBuild = v;
  $("topbar").dataset.kernel = v; // the kernel has answered: what the browser checks wait for
}, () => {}); // a kernel that didn't start says so where the part would be (Design's error line), not as an uncaught error

// Offline mode: the service worker keeps this build for use with no connection, and offers a new one when it ships.
startOffline();

// The landing page's robot arm pick (landing.ts; public/landing-init.js has the page): opened as its own project, as
// Open does with a file, once the app has started; the page stays up until the arm is drawn.
/** Opens the robot arm as a project of its own, settling once it is drawn (the landing page's pick, and the home screen's). */
async function openRobotArmProject(text: string) {
  await started;
  await presses.replacing(() => openProject(text, ROBOT_ARM_FILE));
  if (location.hash !== "#design") location.hash = "#design";
  await shownOnScreen();
}
finishLandingPicks({
  load: loadRobotArm,
  open: openRobotArmProject,
  failed: (why) => fileStatus(`The robot arm couldn't be opened (${why}).`),
});
