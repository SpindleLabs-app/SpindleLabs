// "Start here" (Ben, 2026-12-10: get a first visitor to DO something at once): a first visit's blank design shows a
// short path of three steps, the whole loop every part is made with, each ticking itself as the person does it:
// 1. Sketch a shape (a closed outline in a sketch), 2. Extrude it (a sketch's extrude built), 3. Export it (Export
// STL, 3MF or OBJ saved a file, or Slice for printing opened). The step now names the one button to press, offers it,
// and lights that button where it sits (a ring on the toolbar's own button, `data-start-ring`).
//
// The ticks are `pathProgress`, a pure function of the design and two facts the workspace reports (the kernel last
// said the sketch's outline is closed; an export saved a file), and the words are `pathWords`, a pure function of the
// progress and the tool open: both worked out by hand in test/start-path.test.ts.
//
// Who sees it (`pathOffered`): a browser that had never been here when the page loaded (landing-init.js's `fresh`),
// opened at the plain address (or ?welcome), not the landing page's robot arm pick; once offered it stays on in this
// browser (SettingsStore, "startPath": "on") until all three are done ("done") or ✕ ("closed"), both for good.
// While it shows, the empty design's centred card (start-hint.ts) stays away: one start at a time.
//
// Where: over the top of the 3D view between the Browser and the view cube, never over the bottom bar (the view
// controls, Undo and Redo, the timeline) or the Properties pill; at phone width one line just above the view controls,
// left of Undo, that says what to do now and opens only on a tap (A8, 22 December 2026: it opened itself over the
// drawing, and its ✕ lay on Undo at 320 px). Styles: src/styles/start-path.css. Browser check: apps/fission/e2e/start-path.mjs.

import { SettingsStore, type SettingsStorage } from "@fission/ui";
import type { DesignDocument } from "./document.ts";
import { isSketchExtrude } from "./document.ts";

export type PathStep = "sketch" | "extrude" | "export";
export const PATH_STEPS: readonly PathStep[] = ["sketch", "extrude", "export"];
export const PATH_NAMES: Readonly<Record<PathStep, string>> = { sketch: "Sketch a shape", extrude: "Extrude it", export: "Export it" };
export const PATH_TITLE = "Start here";

/** What the workspace has seen that the design alone doesn't say. */
export interface PathFacts {
  /** The kernel's last answer for the sketch being drawn: one closed outline, or closed regions to extrude. */
  closedSeen: boolean;
  /** An export saved a file (STL, 3MF, OBJ), or Slice for printing opened, since a body was built. */
  exported: boolean;
  /** The timeline items the last rebuild failed. */
  failed: ReadonlySet<string>;
}

export interface PathProgress {
  done: Readonly<Record<PathStep, boolean>>;
  /** The first step not done; null once all three are. */
  current: PathStep | null;
}

/**
 * Which steps are done. Extruded: a sketch's extrude in the timeline, not suppressed and not failed. Sketched: that,
 * or the kernel said the outline drawn is closed while the design still has a sketch. Exported: an export since, with
 * the extrude still there. Each step needs the ones before it, so the ticks always run from the first.
 */
export function pathProgress(doc: DesignDocument, facts: PathFacts): PathProgress {
  const extruded = doc.timeline.features.some((f) => isSketchExtrude(f) && !f.suppressed && !facts.failed.has(f.id));
  const sketched = extruded || (facts.closedSeen && doc.sketches.length > 0);
  const exported = extruded && facts.exported;
  const done = { sketch: sketched, extrude: extruded, export: exported };
  return { done, current: PATH_STEPS.find((s) => !done[s]) ?? null };
}

/** The tool open now, as far as the path cares. */
/** "other": any other tool open (Move, Combine, Measure…): the words are as with none, the card keeps out of its bar. */
export type PathTool = "none" | "plane" | "sketch" | "extrude" | "other";

export interface PathAction {
  id: "sketch" | "extrude" | "export" | "slice" | "close";
  label: string;
}

export interface PathWords {
  /** One line: what to do now. */
  how: string;
  /** The same for a phone's one line while a tool is open, and once all is done; null while the step's button stands there instead. */
  brief: string | null;
  /** The buttons it offers, the first the main one. */
  actions: PathAction[];
  /** The page's own control to light (a RING name), or null. */
  ring: RingName | null;
}

/**
 * The page's own buttons the path lights, by name: the toolbar's (workspace.ts `toolbar`), the Extrude panel's OK, the
 * phone's bar over the view (phone-float.ts, drawn again as its tool changes). A lit button carries RING_CLASS.
 */
export const RING = { sketch: "#create-sketch", extrude: "#extrude", extrudeOk: "#extrude-ok", finish: "#float-finish", export: "#tool-export_stl" } as const;
export type RingName = keyof typeof RING;
/** The class a lit button carries (styles/start-ring.css). */
export const RING_CLASS = "start-ring";

/**
 * What the path says and offers for this progress with this tool open. `narrow`: phone width, where Extrude's OK is the
 * bar over the view's Finish Extrude (phone-float.ts) and its panel is a closed sheet.
 */
export function pathWords(progress: PathProgress, tool: PathTool, narrow = false): PathWords {
  switch (progress.current) {
    case "sketch":
      if (tool === "plane") return { how: "Pick a plane to draw on: XY is the ground.", brief: "Pick a plane: XY is the ground.", actions: [], ring: null };
      return tool === "sketch"
        ? { how: "Draw a closed outline: a rectangle, a circle, or lines that end where they started.", brief: "Draw a closed shape.", actions: [], ring: null }
        : { how: "Press Create sketch, pick a plane, then draw a closed outline on it.", brief: null, actions: [{ id: "sketch", label: "Create sketch" }], ring: "sketch" };
    case "extrude":
      if (tool === "extrude") return { how: narrow ? "Drag the arrow to give it a height, then press Finish Extrude." : "Drag the arrow or type a height, then press OK.", brief: "Drag the arrow, then Finish Extrude.", actions: [], ring: narrow ? "finish" : "extrudeOk" };
      return { how: tool === "sketch" ? "Your outline is closed. Press Extrude to make it a solid." : "Press Extrude and give your sketch a height.", brief: null, actions: [{ id: "extrude", label: "Extrude" }], ring: "extrude" };
    case "export":
      return { how: "Save it as a file for your slicer, or slice it for printing here.", brief: null, actions: [{ id: "export", label: "Export STL" }, { id: "slice", label: "Slice it" }], ring: "export" };
    default:
      return { how: "Sketch, extrude, export: every part is made that way. You've done all three.", brief: "You made a part", actions: [{ id: "close", label: "Close" }], ring: null };
  }
}

/** The path's state in this browser. "": never offered here. */
export type PathRecord = "" | "on" | "done" | "closed";
export const PATH_KEY = "startPath";
/** Whether the kernel said the last sketch was closed, kept so a reload between Finish sketch and Extrude keeps the tick. */
export const PATH_SKETCHED_KEY = "startPathSketched";
/** Whether the wide card was folded to its one line, kept until it is opened again. */
export const PATH_FOLDED_KEY = "startPathFolded";

/** Where a page load stands, read by `pathOffered`. */
export interface PathVisit {
  /** No SpindleLabs key in this browser's storage when the page loaded (landing-init.js `fresh`). */
  fresh: boolean;
  /** The address's ?… part ("" for none). */
  search: string;
  /** The landing page's pick still waiting for the app ("example": the robot arm goes in). */
  pending: string | null;
}

/**
 * Whether the path shows on this page: on in this browser already, or offered for the first time on a fresh browser's
 * plain address (or ?welcome) when the landing page's pick isn't the robot arm. Done or closed: never again.
 */
export function pathOffered(record: PathRecord, visit: PathVisit): boolean {
  if (record === "on") return true;
  if (record !== "") return false;
  return visit.fresh && (visit.search === "" || visit.search === "?welcome") && visit.pending !== "example";
}

/** The page's visit as landing-init.js left it; a page without it (a test, an old build) is no fresh visit. */
export function pageVisit(win: Window | null): PathVisit {
  const landing = (win as unknown as { spindleLanding?: { fresh?: boolean; pending?: string | null; picked?: string | null } } | null)?.spindleLanding;
  // `picked` as well: src/landing.ts takes `pending` when the page closes, and its listener can run before the path's,
  // which then saw no pick and offered itself over the robot arm (website bug hunt 2026-12-11).
  return { fresh: landing?.fresh === true, search: win?.location.search ?? "", pending: landing?.pending ?? landing?.picked ?? null };
}

export interface StartPathActions {
  sketch(): void;
  extrude(): void;
  export(): void;
  slice(): void;
}

export interface StartPath {
  readonly element: HTMLElement;
  /** Shows it for this design (undefined: Design asleep, or no design yet) with this tool open. */
  update(doc: DesignDocument | undefined, tool: PathTool, failed: ReadonlySet<string>): void;
  /** The kernel's answer for the sketch being drawn. */
  outline(closed: boolean): void;
  /** An export saved a file, or Slice opened. */
  exported(): void;
  /** Whether it is on screen now (the start card stays away while it is). */
  readonly showing: boolean;
  /** Takes it off with its view, for good. */
  remove(): void;
}

/** How long the finished path stays before it goes by itself, in ms. */
export const DONE_MS = 15_000;

/**
 * The path in `host` (the 3D view). `storage` is this browser's (null: none, nothing remembered); `visit` where this
 * page load stands; `waitLanding` calls back once the landing page is gone (at once when it isn't showing).
 */
export function startPath(host: HTMLElement, actions: StartPathActions, storage: SettingsStorage | null, visit: PathVisit, waitLanding: (ready: () => void) => void = (ready) => ready(), changed: (showing: boolean, closed: boolean) => void = () => {}): StartPath {
  const doc = host.ownerDocument;
  const settings = new SettingsStore(storage);
  const record = () => settings.get<string>(PATH_KEY, "") as PathRecord;
  let offered = false;
  let landingGone = false;
  let closedSeen: boolean = settings.get<boolean>(PATH_SKETCHED_KEY, false);
  let exported = false;
  let doneAt: number | null = null;
  let doneTimer: ReturnType<typeof setTimeout> | null = null;
  let last: { doc: DesignDocument | undefined; tool: PathTool; failed: ReadonlySet<string> } = { doc: undefined, tool: "none", failed: new Set() };

  const el = doc.createElement("section");
  el.className = "start-path";
  el.id = "start-path";
  el.setAttribute("aria-label", PATH_TITLE);
  el.hidden = true;
  // Folded at phone width (a one-line strip); open elsewhere. The head is the button that folds and opens it.
  const narrow = () => doc.defaultView?.matchMedia?.("(max-width: 640px)").matches ?? false;
  el.dataset.open = narrow() || settings.get<boolean>(PATH_FOLDED_KEY, false) ? "false" : "true";
  /** The step and tool the card was last drawn for: at phone width a new one folds it (`draw`). */
  let foldedFor = "";
  /** Opened from its line by the person on a wide screen: it stays open then, whatever tool comes next. */
  let keptOpen = false;
  const head = doc.createElement("button");
  head.type = "button";
  head.id = "start-path-toggle";
  head.className = "start-path-head";
  const kicker = doc.createElement("span");
  kicker.className = "start-path-kicker";
  kicker.textContent = PATH_TITLE;
  const count = doc.createElement("span");
  count.className = "start-path-count";
  count.id = "start-path-count";
  const now = doc.createElement("span");
  now.className = "start-path-now";
  const chevron = doc.createElement("span");
  chevron.className = "start-path-chevron";
  chevron.setAttribute("aria-hidden", "true");
  head.append(kicker, count, now, chevron);
  const close = doc.createElement("button");
  close.type = "button";
  close.id = "start-path-close";
  close.className = "start-path-close";
  close.textContent = "✕";
  close.setAttribute("aria-label", "Close Start here for good");
  close.title = "Close Start here for good";
  const body = doc.createElement("div");
  body.className = "start-path-body";
  body.id = "start-path-body";
  head.setAttribute("aria-controls", body.id);
  const list = doc.createElement("ol");
  list.className = "start-path-steps";
  const items = new Map<PathStep, HTMLLIElement>();
  PATH_STEPS.forEach((step, i) => {
    const li = doc.createElement("li");
    li.dataset.step = step;
    const dot = doc.createElement("span");
    dot.className = "start-path-dot";
    dot.setAttribute("aria-hidden", "true");
    dot.dataset.n = String(i + 1);
    const name = doc.createElement("span");
    name.className = "start-path-name";
    name.textContent = PATH_NAMES[step];
    li.append(dot, name);
    items.set(step, li);
    list.append(li);
  });
  const how = doc.createElement("p");
  how.className = "start-path-how";
  how.id = "start-path-how";
  how.setAttribute("aria-live", "polite");
  const row = doc.createElement("div");
  row.className = "start-path-actions";
  body.append(list, how, row);
  // The step's main button on the folded line (phone width, CSS), so a folded card still offers it.
  const quick = doc.createElement("button");
  quick.type = "button";
  quick.id = "start-path-quick";
  quick.className = "start-path-quick";
  quick.hidden = true;
  let quickRun: (() => void) | null = null;
  quick.addEventListener("click", () => quickRun?.());
  el.append(head, quick, close, body);
  host.append(el);

  const run: Record<PathAction["id"], () => void> = { sketch: actions.sketch, extrude: actions.extrude, export: actions.export, slice: actions.slice, close: () => finish("done") };
  /** The button lit now, and the RING name it was found by. */
  let lit: Element | null = null;
  let litName: RingName | null = null;
  let watch: number | null = null;
  const win = doc.defaultView;
  /** The first of the name's buttons on screen now. */
  const find = (name: RingName) => [...doc.querySelectorAll(RING[name])].find((e) => e.getClientRects().length > 0) ?? null;
  const ring = (target: Element | null) => {
    if (target === lit) return;
    lit?.classList.remove(RING_CLASS);
    lit = target;
    lit?.classList.add(RING_CLASS);
  };
  /**
   * Lights the button named (RING), or none (styles/start-ring.css). The bar over the view on a phone draws its buttons
   * again as its tool changes, and comes a moment after it: while a ring is wanted it is looked for again four times a
   * second, so the button on screen is the one lit.
   */
  const light = (name: RingName | null) => {
    const wanted = name !== null && !el.hidden ? name : null;
    litName = wanted;
    ring(wanted === null ? null : find(wanted));
    if (wanted === null && watch !== null) {
      win?.clearInterval(watch);
      watch = null;
    } else if (wanted !== null && watch === null && win) {
      watch = win.setInterval(() => {
        // Put away (Design unmounted, the card hidden): the look ends with it.
        if (litName === null || !el.isConnected || el.hidden) {
          win.clearInterval(watch!);
          watch = null;
          return ring(null);
        }
        if (lit === null || !lit.isConnected || lit.getClientRects().length === 0) ring(find(litName));
      }, 250);
    }
  };
  let drawn = "";

  let wasShowing = false;
  /** Tells the workspace when it comes or goes (the start card shows in its place), and whether ✕ put it away. */
  const tell = (showing: boolean) => {
    if (showing === wasShowing) return;
    wasShowing = showing;
    changed(showing, record() === "closed");
  };

  /** Its place at phone width: just above the view controls, however many rows they take (start-path.css). */
  function place() {
    const bar = host.querySelector(".view-controls");
    if (el.hidden || !bar) return;
    const height = host.getBoundingClientRect().bottom - bar.getBoundingClientRect().top;
    el.style.setProperty("--start-path-bottom", `${Math.max(0, Math.round(height)) + 8}px`);
  }
  // The controls change rows with the view's width and a sheet opening. Watched only while the card shows: a watch left
  // running keeps the view it watches in memory after it is closed (e2e/closed-views.mjs).
  const Watch = doc.defaultView?.ResizeObserver;
  const rows = Watch ? new Watch(() => place()) : null;
  let watching = false;
  function watchRows(on: boolean) {
    if (rows === null || on === watching) return;
    watching = on;
    if (!on) return rows.disconnect();
    rows.observe(host);
    const bar = host.querySelector(".view-controls");
    if (bar) rows.observe(bar);
  }
  let removed = false;

  function draw() {
    const d = last.doc;
    const showing = !removed && offered && landingGone && d !== undefined && (record() === "on" || doneAt !== null);
    el.hidden = !showing;
    tell(showing);
    watchRows(showing);
    if (!showing) return light(null);
    const progress = pathProgress(d, { closedSeen, exported, failed: last.failed });
    if (progress.current === null && doneAt === null) {
      // All three done: remembered at once, so a reload never offers it again; this page shows the last word a while.
      settings.set(PATH_KEY, "done");
      doneAt = Date.now();
      doneTimer = setTimeout(() => finish("done"), DONE_MS);
    }
    const phone = narrow();
    const words = pathWords(progress, last.tool, phone);
    el.dataset.tool = last.tool;
    // At phone width it is one line, the step's button on it (`quick`) or what to do now: a tap on its head opens it,
    // and the next step or tool folds it again, so it never lies over what is being drawn. It never opens itself.
    const fold = `${progress.current}/${last.tool}`;
    if (phone && fold !== foldedFor) el.dataset.open = "false";
    foldedFor = fold;
    // A wide screen: with the part made and a tool open again, more is being built on it, and the open card would lie
    // over the part. It folds to its one line, and stays so until it is opened.
    if (!phone && progress.current === "export" && last.tool !== "none" && !keptOpen) el.dataset.open = "false";
    // A phone has no room for both: while more is built on the part the line steps aside (CSS), and is back with the tool closed.
    el.dataset.aside = String(phone && progress.current === "export" && last.tool !== "none");
    const n = progress.current === null ? 3 : PATH_STEPS.indexOf(progress.current) + 1;
    el.dataset.current = progress.current ?? "done";
    count.textContent = progress.current === null ? "Done" : `${n} of 3`;
    now.textContent = phone && words.brief !== null ? words.brief : progress.current === null ? "You made a part" : PATH_NAMES[progress.current];
    el.dataset.brief = String(phone && words.brief !== null);
    head.title = el.dataset.open === "true" ? "Fold Start here" : "Open Start here";
    head.setAttribute("aria-expanded", el.dataset.open ?? "true");
    for (const [step, li] of items) {
      // "ticked" is the one word a done step is marked with (the browser check's deliberate break changes it).
      li.dataset.state = progress.done[step] ? "ticked" : step === progress.current ? "now" : "later";
      if (step === progress.current) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    }
    how.textContent = words.how;
    const key = JSON.stringify(words.actions);
    if (key !== drawn) {
      drawn = key;
      row.replaceChildren(
        ...words.actions.map((a, i) => {
          const b = doc.createElement("button");
          b.type = "button";
          b.id = a.id === "close" ? "start-path-finish" : `start-path-${a.id}`; // the ✕ is start-path-close
          b.textContent = a.label;
          if (i === 0) b.className = "start-path-main";
          b.addEventListener("click", () => run[a.id]());
          return b;
        }),
      );
    }
    // Done, the folded line has its ✕ to close it: a Close beside that would be the same button twice.
    const main = progress.current === null ? undefined : words.actions[0];
    quick.hidden = main === undefined;
    quick.textContent = main?.label ?? "";
    quickRun = main ? run[main.id] : null;
    el.dataset.quick = main ? "true" : "false";
    light(words.ring);
    place();
  }

  function finish(as: "done" | "closed") {
    if (doneTimer !== null) clearTimeout(doneTimer);
    doneTimer = null;
    settings.set(PATH_KEY, as);
    doneAt = null;
    offered = false;
    draw();
  }

  head.addEventListener("click", () => {
    el.dataset.open = el.dataset.open === "true" ? "false" : "true";
    if (!narrow()) settings.set(PATH_FOLDED_KEY, el.dataset.open === "false"), (keptOpen = el.dataset.open === "true");
    draw();
  });
  close.addEventListener("click", () => finish(record() === "done" ? "done" : "closed"));

  waitLanding(() => {
    landingGone = true;
    // Asked once the landing page has gone: its robot arm pick is known by then.
    const live = { ...visit, pending: visit.pending ?? pageVisit(doc.defaultView).pending };
    if (pathOffered(record(), live)) {
      offered = true;
      if (record() === "") settings.set(PATH_KEY, "on");
    }
    draw();
  });

  return {
    element: el,
    update(d, tool, failed) {
      last = { doc: d, tool, failed };
      draw();
    },
    outline(closed) {
      if (closed === closedSeen) return;
      closedSeen = closed;
      if (offered) settings.set(PATH_SKETCHED_KEY, closed);
      draw();
    },
    exported() {
      // Only an export of what the path made counts: one before the extrude (an inserted preset's) ticks nothing later.
      if (last.doc === undefined || exported || !pathProgress(last.doc, { closedSeen, exported: false, failed: last.failed }).done.extrude) return;
      exported = true;
      draw();
    },
    get showing() {
      return !el.hidden;
    },
    remove() {
      removed = true;
      if (doneTimer !== null) clearTimeout(doneTimer);
      doneTimer = null;
      watchRows(false);
      el.remove(); // its ring's look ends with it (`light`)
    },
  };
}

/** Calls `ready` once the landing page (public/landing-init.js) is gone: at once when it isn't showing. */
export function afterLanding(win: Window | null): (ready: () => void) => void {
  return (ready) => {
    const landing = (win as unknown as { spindleLanding?: { on(): boolean } } | null)?.spindleLanding;
    if (!win || !landing?.on()) return ready();
    win.addEventListener("spindle-landing-closed", () => ready(), { once: true });
  };
}
