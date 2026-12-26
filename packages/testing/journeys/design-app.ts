// The app around Design for journeys in the real workspace (from step
// 25a3's Edit Sketch journey, shared from 25a4): Design mounted as the app
// mounts it, in a real DOM (happy-dom), on one undo history that puts
// snapshots back by mounting it afresh (the shell's way), on the real WASM
// kernel; the viewport is a stand-in that keeps the last mesh and the last
// selection highlight it was asked to draw. Not a journey itself.
import assert from "node:assert/strict";
import { type KernelClient, ActionRegistry, ChangeNotes, createHistory, createSelection, DependencyGraph, DownstreamRegistry, emptyProject, KernelError, ORIGIN_AT_FIRST, projectFromJson, projectToJson, RepresentationRegistry, type DisplayMesh, type AnalysisOverlay, type ExtrudePointer, type ExtrudeShow, type KernelCalls, type MountedWorkspace, type MoveHandlesShow, type MovePointer, type Command, type OriginPlane, type OriginShown, type Plane, type SharedViewport, type SketchDrawing, type SketchPointer, type ViewportHighlight, type ViewportPick, type WorkspaceContext, type WorkspacePlugin } from "@fission/core";
import { designWorkspace, type DesignDocument } from "@fission/design";
import { shellPresses } from "../../../apps/fission/src/shell-presses.ts";
import { nodeKernel } from "../src/node-kernel.ts";

export const kernel = nodeKernel();
const { Window } = await import("happy-dom");

/** The volume inside a closed mesh, from its triangles: Σ a · (b × c) / 6 (each body's triangles face outward, so bodies side by side add up). */
export function meshVolume(mesh: DisplayMesh): number {
  const p = mesh.positions;
  const at = (i: number) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  let six = 0;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [at(mesh.indices[t]), at(mesh.indices[t + 1]), at(mesh.indices[t + 2])];
    six += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return six / 6;
}

/** Equal to a millionth: the kernel's meshes of flat-sided bodies are exact up to rounding. */
export const close = (got: number, want: number) => Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want));

/**
 * The app around Design, as the shell runs it: slots in a real DOM, one
 * undo history over the project as JSON whose restore mounts the
 * workspace afresh, a viewport that keeps the last mesh, and a kernel that
 * counts its body_build calls. `plugin` is Design, or a planted copy;
 * `options.actions` the verbs registered (none by default: an export test
 * registers the real ones with a recorder for what they save).
 */
/** The app last made, put away before the next is made: a test that failed part way leaves it mounted, and Design keeps the open sketch in its module. */
let previous: { close(): Promise<boolean> } | null = null;

/**
 * Changes the part's shape as a person does: the properties' Shape choice
 * (U0d; the toolbar's Box, Cylinder… buttons until then), named by its
 * words ("Box", "L-bracket"). Throws when there is no such choice.
 */
export function chooseShape(a: { window: { document: unknown; Event: unknown } }, label: string): void {
  const doc = a.window.document as Document;
  const choice = doc.querySelector<HTMLSelectElement>("#shape");
  const option = choice && [...choice.options].find((o) => o.textContent === label && !o.disabled);
  if (!choice || !option) throw new Error(`no ${label} in the Shape choice`);
  choice.value = option.value;
  choice.dispatchEvent(new (a.window.Event as typeof Event)("change", { bubbles: true }));
}

/**
 * `options.own`: a kernel client of the test's own in place of the shared kernel (stopping-kernel.ts, one that stops).
 * `options.helper`: Design gets a helper kernel (the shell's second kernel for live previews), here the same node kernel
 * behind a second handle, so the exact previews (Combine's result, a sketch's live bodies, a timeline drop, the AI's
 * change) are built as in the app. Off by default: the journeys written before it run as they did.
 */
export async function app(start: DesignDocument, plugin: WorkspacePlugin = designWorkspace, options: { actions?: ActionRegistry; helper?: boolean; own?: KernelClient } = {}) {
  await previous?.close();
  const window = new Window({ width: 1280, height: 800 });
  const document = window.document as unknown as Document;
  const slot = () => {
    const el = document.createElement("div") as HTMLElement;
    document.body.append(el);
    return el;
  };
  let mesh: DisplayMesh | null = null;
  let highlight: ViewportHighlight = { body: false, faces: [], edges: [] };
  /** The overlays on the view now, by id (36d), as the viewer keeps them. */
  const overlays = new Map<string, AnalysisOverlay>();
  let builds = 0;
  /** While held (`hold`), every kernel call waits here until `release` (a slow kernel, as on a busy phone). */
  let gate: Promise<void> | null = null;
  let open = () => {};
  // What Create sketch offered (step 26d), each Look At asked for, and the sketches last drawn.
  let planes: { planes: readonly OriginPlane[]; faces: readonly number[] } = { planes: [], faces: [] };
  const looks: { plane: Plane; side: 1 | -1 }[] = [];
  let drawings: readonly SketchDrawing[] = [];
  /** What the next drawing of the sketches throws, once (`breakDrawing`). */
  let breaking: Error | null = null;
  /** What presses threw (`History.presses`' failed), as the shell reports it: any a test does not take fails it at `close`. */
  let failures: unknown[] = [];
  let extrudeShown: ExtrudeShow | null = null;
  let moveHandlesShown: MoveHandlesShow | null = null;
  let originShown: OriginShown = ORIGIN_AT_FIRST;
  /** Kernel calls since `failCall`, and the one to fail (0: none) and where it failed (T6b fault injection). */
  let calls = 0;
  let failAt = 0;
  let failed: string | null = null;
  const counted: KernelCalls = {
    call: ((op: string, ...args: unknown[]) => {
      if (++calls === failAt) {
        failed = op;
        return Promise.reject(new KernelError({ kind: "internal", inputs: [], message: `injected kernel failure (${op})` }));
      }
      if (op === "body_build") builds++;
      const call = () => ((options.own ?? kernel).call.bind(options.own ?? kernel) as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args);
      return gate ? gate.then(call) : call();
    }) as KernelCalls["call"],
    ...(options.own && { onRestart: (listener: () => void) => options.own!.onRestart(listener) }),
  };
  const element = slot();
  const viewport: SharedViewport = {
    element,
    showBody: (m) => void (mesh = m),
    bodyFraming: () => ({ centre: [0, 0, 0], radius: 0 }),
    fit: () => null,
    setView: () => null,
    fitSelection: () => null,
    lookAt: (plane, side = 1) => (looks.push({ plane, side }), null),
    editedScreenPoints: () => [],
    sketchScreenPoint: () => null,
    setOverlay: (o) => void overlays.set(o.id, o),
    clearOverlay: (id) => void overlays.delete(id),
    showSelection: (h) => void (highlight = h),
    onPick: null,
    onMenu: null,
    onSketchPointer: null,
    showImage() {},
    clearImage() {},
    showSketches(d) {
      drawings = d;
      const error = breaking;
      breaking = null;
      if (error !== null) throw error;
    },
    showPlanes: (p, faces = []) => void (planes = { planes: p, faces }),
    showExtrude: (show) => void (extrudeShown = show),
    onExtrudePointer: null,
    showMoveHandles: (show) => void (moveHandlesShown = show),
    showOrigin: (shown) => void (originShown = shown),
    showCorners() {},
    onMovePointer: null,
  };
  let view: MountedWorkspace;
  let mounting = false;
  const mount = () => {
    mounting = true;
    try {
      view = plugin.mount(ctx);
    } finally {
      mounting = false;
    }
  };
  const ctx: WorkspaceContext = {
    project: { ...emptyProject("Edit Sketch"), workspaces: { design: start } },
    projectChanged(label = "Edit", mergeKey) {
      if (!mounting) history.record(label, mergeKey);
    },
    kernel: counted,
    selection: createSelection(),
    history: undefined as never,
    graph: new DependencyGraph(),
    toolbar: slot(),
    browser: slot(),
    properties: slot(),
    timeline: slot(),
    viewport,
    representations: new RepresentationRegistry(),
    actions: options.actions ?? new ActionRegistry(),
    downstream: new DownstreamRegistry(),
    changeNotes: new ChangeNotes(),
    openWorkspace() {},
    workspaceTitle: (id) => id,
    ...(options.helper === true && { helperKernel: () => ({ call: ((op: string, ...args: unknown[]) => (kernel.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args)) as KernelCalls["call"], close() {} }) }),
  };
  // The shell's restore: the snapshot read like an opened file, the workspace mounted afresh on it.
  const history = createHistory({
    capture: () => projectToJson(ctx.project),
    restore(text) {
      ctx.project = projectFromJson(text, [plugin]);
      view.unmount();
      mount();
    },
    presses: { failed: (error) => void failures.push(error) },
  });
  ctx.history = history;
  // The shell's own presses (apps/fission/src/shell-presses.ts), for `pressUndo` and `pressRedo` below; a refusal it would say in the top bar fails the test.
  const say = (words: string) => {
    throw new Error(words);
  };
  const shell = shellPresses({ history, openTool: () => view.openTool?.() ?? null, project: () => ctx.project, say, changed: () => {} });
  ctx.undo = () => shell.undoRedo("undo");
  const startBodies = (await kernel.call("body_count")) as number;
  mount();
  const $ = (sel: string) => document.querySelector(sel) as HTMLElement | null;
  /** Every reply the kernel owes, and every rebuild, finished. */
  const settle = async () => {
    for (let i = 0; i < 40 || element.dataset.rebuilding === "true"; i++) await new Promise((r) => setImmediate(r));
  };
  await settle();
  const a = {
    history,
    window,
    $,
    settle,
    doc: () => ctx.project.workspaces.design as DesignDocument,
    volume: () => (mesh ? meshVolume(mesh) : 0),
    /** The last mesh drawn, and the last selection highlight on it (joined face and edge numbers). */
    mesh: () => mesh,
    highlight: () => highlight,
    /** The overlay with this id on the view now (36d), or null. */
    overlay: (id: string) => overlays.get(id) ?? null,
    selection: ctx.selection,
    /** The properties panel's note on what a rebuild took out of the selection ("" when hidden). */
    note: () => ($("#selection-note")!.hidden ? "" : $("#selection-note")!.textContent),
    builds: () => builds,
    /** From now, the nth kernel call fails once as an internal kernel error (0: none fails); counts calls afresh either way. */
    failCall(n: number) {
      calls = 0;
      failAt = n;
      failed = null;
    },
    /** Kernel calls since `failCall`, and the op of the one that failed (null when none has). */
    calls: () => ({ made: calls, failed }),
    /** How many bodies the kernel holds that it didn't hold before this app was made. */
    bodies: async () => ((await kernel.call("body_count")) as number) - startBodies,
    /** The sketch bar's Finish Sketch is on screen: a sketch is open. */
    sketching: () => $("#finish-sketch") !== null && $("#finish-sketch")!.closest("[hidden]") === null,
    warning: () => ($("#kept-warning")!.hidden ? null : $("#kept-warning")!.textContent),
    error: () => $("#error")!.textContent,
    /** Item `id`'s menu by a right-click on its bar item, then an entry. */
    async menu(id: string, entry: string) {
      $(`[data-item="${id}"]`)!.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 780 }) as unknown as Event);
      const button = $(`#row-menu-${entry}`) as HTMLButtonElement;
      assert.ok(button, `the menu has ${entry}`);
      // An off entry is greyed (disabled): a click on it does nothing, as in a browser.
      if (button.disabled) {
        $("#row-menu")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
        (button.closest("dialog") as HTMLDialogElement | null)?.close();
        return button.title;
      }
      button.click();
      await settle();
      return null;
    },
    /** A double-click on bar item `id` (two clicks 100 ms apart, the bar drawn again between them as a pick does). */
    async doubleClick(id: string) {
      for (const t of [1000, 1100]) {
        const e = new window.MouseEvent("click", { bubbles: true, cancelable: true });
        Object.defineProperty(e, "timeStamp", { value: t + doubleClicks * 10000 });
        $(`[data-item="${id}"]`)!.dispatchEvent(e as unknown as Event);
      }
      doubleClicks++;
      await settle();
    },
    /** A double-click on the browser's row `node` (its own dblclick event: rows are not redrawn by a click). */
    async rowDoubleClick(node: string) {
      const row = [...document.querySelectorAll<HTMLElement>(".tree-row")].find((r) => r.dataset.node === node);
      assert.ok(row, `a browser row ${node}`);
      row.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }) as unknown as Event);
      await settle();
    },
    /** The planes and faces Create sketch last offered (empty once it is done), every Look At, the sketches last drawn. */
    planes: () => planes,
    looks: () => looks,
    drawings: () => drawings,
    /** What Extrude last showed in the view (UX1b): its outlines, chosen one, preview and arrow; null when closed. */
    extrudeShown: () => extrudeShown,
    /** A click on an outline (or none) or a drag of the arrow, as the viewport hands it over while Extrude is shown. */
    async extrudePointer(pointer: ExtrudePointer) {
      viewport.onExtrudePointer?.(pointer);
      await settle();
    },
    /** Where Move's arrows and rings were last shown (35e2c); null when they are not. */
    moveHandlesShown: () => moveHandlesShown,
    /** The origin's axes and planes the browser's eyes last showed (ORIGIN_AT_FIRST until Design says). */
    originShown: () => originShown,
    /** A Move handle dragged, as the viewport hands it over: `amount` mm along an arrow or degrees round a ring since the press. */
    async movePointer(pointer: MovePointer) {
      viewport.onMovePointer?.(pointer);
      await settle();
    },
    /**
     * A right-click (or a held finger) on the view over a face or edge, as the viewport hands it over (at 300, 400 on
     * the screen): whether a menu opened. Its entries are then `menuEntries()`, chosen by `chooseEntry`.
     */
    async viewMenu(p: Partial<ViewportPick>) {
      const opened = viewport.onMenu?.({ face: null, shift: false, ...p }, { x: 300, y: 400 }) ?? false;
      await settle();
      return opened;
    },
    /** The open menu's name and its entries, each its action or "action (off)"; null when no menu is open. */
    menuShown() {
      const menu = $("#row-menu") as HTMLDialogElement | null;
      if (!menu?.open) return null;
      const entries = [...menu.querySelectorAll<HTMLButtonElement>("button")].map((b) => b.id.slice("row-menu-".length) + (b.disabled ? " (off)" : ""));
      return { name: menu.getAttribute("aria-label"), entries };
    },
    /** A click on the open menu's entry `action` (null: Escape, nothing chosen), then waited for. */
    async chooseEntry(action: string | null) {
      const menu = $("#row-menu")!;
      if (action === null) menu.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
      else $(`#row-menu-${action}`)!.click();
      await settle();
    },
    /** A click on the view while nothing is sketched on: a face, an edge or a plane, as the viewport hands it over. */
    async pick(p: Partial<ViewportPick>) {
      viewport.onPick?.({ face: null, shift: false, ...p });
      await settle();
    },
    /** A click on the view at sketch point (x, y), a pixel 0.1 mm wide (snaps reach 1 mm; `pixel` smaller when zoomed in), over the body's edge or face `under` when given (joined indices: what the Project tool takes, 27d), with Shift held when `shift`, by a finger when `touch`. */
    async click(x: number, y: number, under: { edge?: number; face?: number } = {}, shift = false, touch = false, pixel = 0.1) {
      const pointer: SketchPointer = { kind: "click", at: [x, y], pixel, ...under, ...(shift ? { shift: true as const } : {}), ...(touch ? { touch: true as const } : {}) };
      viewport.onSketchPointer?.(pointer);
      await settle();
    },
    /** The pointer moved or clicked over the view at sketch point (x, y), or moved off it (null), not waited for: the kernel's rounding is still out when it returns. */
    pointer(kind: SketchPointer["kind"], at: [number, number] | null, under: { edge?: number; face?: number } = {}) {
      viewport.onSketchPointer?.({ kind, at, pixel: 0.1, ...under });
    },
    /** Shortcut `id`, waited for; `e` is the event the shell hands over (a copy or paste carries its clipboard). */
    async key(id: string, e?: Event) {
      const done = view.shortcut?.(id, e);
      await settle();
      return done;
    },
    /** Shortcut `id` as the shell runs it, not waited for (with the kernel held, nothing it asks is answered yet). */
    press(id: string) {
      view.shortcut?.(id);
    },
    /** Holds every kernel call from now on until `release`: what the app does meanwhile is what a user sees while a slow kernel looks. */
    hold() {
      gate ??= new Promise<void>((r) => (open = r));
    },
    /** Lets every held kernel call go, and the ones after it, then waits for them all. */
    async release() {
      gate = null;
      open();
      await settle();
    },
    /** The project's design replaced by `doc` while Design stays mounted, as another workspace or the assistant would change the shared project: what Design must notice when its own kernel call returns. */
    changeDesign(doc: DesignDocument) {
      ctx.project = { ...ctx.project, workspaces: { ...ctx.project.workspaces, design: doc } };
    },
    /** Design put to sleep, as the shell does before it puts it away for another project. */
    sleep: () => view.sleep?.(),
    /** Another workspace shown, then Design again (X7: asleep, then woken); `there` is what is done in the other one. */
    async away(there?: () => void) {
      view.sleep?.();
      await settle();
      there?.();
      view.wake?.();
      await settle();
    },
    async finish() {
      $("#finish-sketch")!.click();
      await settle();
    },
    /**
     * Undo or Redo pressed as the shell runs it (apps/fission/src/shell-presses.ts, #503), not waited for: at once
     * when no press waits and nothing is held in the history, else after the presses before it and the held work, in
     * the order pressed; then the defaults a mount filled in are taken in (`amend`), as `undoRedoNow` does.
     * `presses()` ends when every press so far has run.
     */
    pressUndo: () => shell.undoRedo("undo"),
    pressRedo: () => shell.undoRedo("redo"),
    presses: () => history.presses.ask(() => {}),
    async undo() {
      const label = history.undo();
      await settle();
      return label;
    },
    async redo() {
      const label = history.redo();
      await settle();
      return label;
    },
    /** A Design command run as the shell runs the assistant's accepted answer (`run`), then waited for. */
    async command(c: Command) {
      await view.run?.(c);
      await settle();
    },
    /** What the assistant is told about the design before a request (`aiView`). */
    aiView: () => view.aiView?.(),
    /** Design put away and mounted again on the same project, as the shell does when Design moves to the other pane. */
    async remount() {
      view.unmount();
      mount();
      await settle();
    },
    /** The next drawing of the sketches throws `error`, once: a bug in the app met inside whatever drew them. */
    breakDrawing: (error: Error) => void (breaking = error),
    /** What presses threw since last asked, taken: what is left when the app is closed fails the test. */
    pressFailures(): unknown[] {
      const taken = failures;
      failures = [];
      return taken;
    },
    /** Puts Design away (as a page closed) and says whether every body it kept was freed. Throws what a press threw and no test took. */
    async close() {
      if (previous === a) previous = null;
      view.unmount();
      await settle();
      const [unheard] = a.pressFailures();
      if (unheard !== undefined) throw unheard;
      return ((await kernel.call("body_count")) as number) === startBodies;
    },
  };
  let doubleClicks = 0;
  previous = a;
  return a;
}

/**
 * The rule every seeded session checks at its end (SL #641, save hunt 2026-11-12: a sketch on a scaled body opened as
 * a slightly different design every time): a rebuild of a design the rebuild just wrote changes nothing. `doc`, the
 * design a session left (settled, as the app saved it), is saved, opened in a fresh app, and saved again once that app
 * has rebuilt it; null when the two files are the same byte for byte, else where they first differ. Puts away the app
 * last made (`app`), so call it once the session's own app is closed.
 */
export async function rebuildChanges(doc: DesignDocument, plugin: WorkspacePlugin = designWorkspace): Promise<string | null> {
  const file = (d: DesignDocument) => projectToJson({ ...emptyProject("Rebuilt again"), workspaces: { design: d } });
  const text = file(doc);
  const opened = projectFromJson(text, [plugin]).workspaces.design as DesignDocument;
  const b = await app(opened, plugin);
  const after = file(b.doc());
  const freed = await b.close();
  if (after !== text) {
    let i = 0;
    while (i < text.length && i < after.length && text[i] === after[i]) i++;
    return `the rebuild changed the design it wrote, at ${i}: «${text.slice(Math.max(0, i - 80), i + 120)}» became «${after.slice(Math.max(0, i - 80), i + 120)}»`;
  }
  return freed ? null : "a body was not freed when the reopened design was put away";
}

type App = Awaited<ReturnType<typeof app>>;

/** An end chosen in a panel's Ends list, `list` (#extrude-ends or #edit-ends), as a person does; false when it isn't offered. */
export function pickEnd(a: Pick<App, "$" | "window">, list: string, end: string): boolean {
  const ends = a.$(list) as HTMLSelectElement | null;
  if (!ends || ![...ends.options].some((o) => o.value === end)) return false;
  ends.value = end;
  ends.dispatchEvent(new (a.window as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
  return true;
}

/** A distance typed in Extrude's box, as a keyboard does: the panel hears it, which is what turns OK on. */
export function typeDistance(a: Pick<App, "$" | "window">, distance: string): void {
  const box = a.$("#extrude-distance") as HTMLInputElement;
  box.value = distance;
  box.dispatchEvent(new (a.window as unknown as { Event: typeof Event }).Event("input", { bubbles: true }));
}
