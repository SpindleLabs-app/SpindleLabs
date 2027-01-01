// Every quick press after every other one (lost-work hunt 2026-12-22, private bug-reports #62, #76): each action a person
// can take in Design, followed by another, with the kernel's answers held back, in the real workspace (design-app.ts) on
// the real kernel. press-pairs.journey.ts runs the pairs that went wrong; fuzz/press-pairs.ts all of them, and longer rows.
//
// THE RULE JUDGED: presses made fast end as the same presses made slowly (each waited for): the same design, the same
// undo list (every step's name and the design kept in it), the same saved and exported files, the same project left
// behind by Open or New.
//
// HOW A FAST PRESS IS MADE: the person presses what is on the screen. A control that is there and on is pressed at once,
// with nothing answered by the kernel since the press before (`through` answers let through when asked: 1, 2, 4…); one
// that is not there yet is waited for, the kernel answering one call at a time, and pressed the moment it shows. The
// kernel answers in the order asked, as its worker does. No clock decides anything.
import { createHash } from "node:crypto";
import { ActionRegistry, emptyProject, projectFromJson, projectToJson, type KernelCalls, type MountedWorkspace, type Project, type SavedHistory, type WorkspaceContext, type WorkspacePlugin } from "@fission/core";
import { addSketch, designWorkspace, drawCircle, drawRectangle, extrudeSketch, insertMove, insertPreset, NO_MOVE, partDocument, registerDesignActions, setCombineShown, type DesignDocument } from "@fission/design";
import { registerMeshActions } from "../../../workspaces/design/src/mesh-export.ts";
import { insertShell } from "../../../workspaces/design/src/shell.ts";
import { insertChamfer } from "../../../workspaces/design/src/chamfer.ts";
import { insertPattern } from "../../../workspaces/design/src/pattern.ts";
import { setChamferShown } from "../../../workspaces/design/src/chamfer-flag.ts";
import { setShellShown } from "../../../workspaces/design/src/shell-flag.ts";
import { setPatternShown } from "../../../workspaces/design/src/pattern-flag.ts";
import { app, pickEnd } from "./design-app.ts";
import { shellPresses, type ShellPresses } from "../../../apps/fission/src/shell-presses.ts";

/** The tools behind switches too (Combine, Chamfer, Shell, Pattern): PRESS_PREVIEW=1. */
export const PREVIEW = process.env.PRESS_PREVIEW === "1";
if (PREVIEW) setCombineShown(true), setChamferShown(true), setShellShown(true), setPatternShown(true);

const turn = () => new Promise<void>((r) => setImmediate(r));
const ticks = async (n = 4) => { for (let i = 0; i < n; i++) await turn(); };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
const sha = (b: Uint8Array | string) => createHash("sha1").update(b).digest("hex").slice(0, 12);
/** Something in the page or a promise nobody waits for threw: a failure of the press sequence that ran. */
const thrown: string[] = [];
process.on("unhandledRejection", (e) => void thrown.push(`unhandled: ${(e as Error)?.stack?.split("\n").slice(0, 3).join(" ") ?? e}`));
process.on("uncaughtException", (e) => void thrown.push(`uncaught: ${e?.stack?.split("\n").slice(0, 3).join(" ") ?? e}`));

/** The kernel's worker with its answers held: calls wait in the order asked; `let(n)` answers the first n. */
class Gate {
  held = false;
  waiting: (() => void)[] = [];
  calls(kernel: KernelCalls): KernelCalls {
    return { call: ((op: string, ...args: unknown[]) => {
      const call = () => (kernel.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args);
      if (!this.held && this.waiting.length === 0) return call();
      return new Promise((resolve, reject) => void this.waiting.push(() => void call().then(resolve, reject)));
    }) as KernelCalls["call"] };
  }
  async let(n: number) { for (let i = 0; i < n; i++) { this.waiting.shift()?.(); await ticks(2); } }
}

type Inner = Awaited<ReturnType<typeof app>>;
export interface App extends Inner { ctx: WorkspaceContext; view(): MountedWorkspace; gate: Gate; shell: Shell; out: [string, string][]; clip: { data: string; event: Event }; doc$: Document; /** A point is held by the pointer: the history is busy until it is let go. */ dragging?: boolean }

/** The shell around Design as apps/fission/src/main.ts wires it: its own presses (shell-presses.ts), with the page around them (pickers, storage) answering at once. */
class Shell {
  a: App;
  pending = new Set<Promise<unknown>>();
  presses: ShellPresses;
  constructor(a: App) {
    this.a = a;
    this.presses = shellPresses({ history: a.ctx.history, openTool: () => a.view().openTool?.() ?? null, project: () => a.ctx.project, say: () => {}, changed: () => {} });
  }
  note<T>(p: Promise<T>): Promise<T> { this.pending.add(p); const done = () => void this.pending.delete(p); p.then(done, done); return p; }
  undoRedo(which: "undo" | "redo") { this.presses.undoRedo(which); }
  async save(kind: "save" | "save-plain" = "save") {
    const reading = this.presses.reading();
    await turn(); // the picker, or the file it has
    this.a.out.push([kind, (await reading).text]);
  }
  savePlain() { return this.save("save-plain"); }
  replaceProject(project: Project) {
    this.a.out.push(["left behind", projectToJson(this.a.ctx.project)]); // finishAutosave: kept as it is now
    this.a.ctx.selection.clear();
    this.a.ctx.project = project;
    void this.a.remount();
    this.a.ctx.history.reset();
  }
  open(text: string) { return this.presses.replacing(async () => { await turn(); this.replaceProject(projectFromJson(text, [designWorkspace])); }); }
  newProject() { return this.presses.replacing(() => this.replaceProject(emptyProject())); }
  restore(text: string) {
    return this.presses.replacing(async () => {
      await turn(); // the store read
      this.a.ctx.selection.clear();
      this.a.ctx.history.step("Restore the version from 10:00", () => { this.a.ctx.project = projectFromJson(text, [designWorkspace]); void this.a.remount(); });
    });
  }
}

/** What stands on the screen to press; false when it is not there, off, or behind an open dialog. */
export type Press = (a: App) => boolean;
const over = (a: App, el: Element) => { const d = a.doc$.querySelector("dialog[open]"); return d !== null && !d.contains(el); };
const there = (a: App, sel: string): HTMLElement | null => { const e = a.$(sel); return !e || e.closest("[hidden],[inert]") || (e as HTMLButtonElement).disabled || over(a, e) || ((e.closest("dialog") as HTMLDialogElement | null)?.open ?? true) === false ? null : e; };
const btn = (sel: string): Press => (a) => { const e = there(a, sel); e?.click(); return e !== null; };
const type = (sel: string, v: string, ev = "input"): Press => (a) => { const e = there(a, sel) as HTMLInputElement | null; if (!e) return false; if (e.type === "checkbox") e.checked = v === "on"; else e.value = v; e.dispatchEvent(new (a.window as any).Event(ev, { bubbles: true })); return true; };
/** An end chosen in a panel's Ends list. */
const ends = (list: string, how: string): Press => (a) => there(a, list) !== null && pickEnd(a, list, how);
const enter = (sel: string): Press => (a) => { const e = there(a, sel); if (!e) return false; e.dispatchEvent(new (a.window as any).KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return true; };
/** `press` in the panel that is for item `id` (its title says so): a person reads whose panel is open before typing in it. */
const panelOf = (title: string, id: string, press: Press): Press => (a) => { const name = a.doc().timeline.features.find((f) => f.id === id)?.provenance.self.label; const t = a.$(title); return t !== null && !t.closest("[hidden]") && t.textContent === `Edit ${name}` && press(a); };
/** `press` in a new Move of Body 1. */
const newMove = (press: Press): Press => (a) => { const t = a.$("#move-title"); return t !== null && !t.closest("[hidden]") && t.textContent === "Move" && a.$("#move-bodies")?.textContent === "Body 1" && press(a); };
/** An offered outline or face clicked in the view, the first `which` takes. */
const offer = (which: (id: string) => boolean): Press => (a) => { const p = a.extrudeShown()?.profiles.find((x) => which(x.id)); if (!p) return false; (a.ctx.viewport as any).onExtrudePointer?.({ kind: "pick", profile: p.id }); return true; };
/** Body 1's top face, by name. */
const TOP1 = "face:feature-1/top";
const noDialog = (a: App) => a.doc$.querySelector("dialog[open]") === null;
const key = (id: string, when: Press = () => true): Press => (a) => { if (!noDialog(a) || !when(a)) return false; a.view().shortcut?.(id); return true; };
/** Item `id`'s menu on the bar, then an entry. */
const menu = (id: string, entry: string): Press => (a) => {
  const it = a.$(`[data-item="${id}"]`); if (!it || !noDialog(a)) return false;
  it.dispatchEvent(new (a.window as any).MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 780 }));
  const b = a.$(`#row-menu-${entry}`) as HTMLButtonElement | null;
  if (!b || b.disabled) { (a.$("#row-menu") as any)?.close?.(); return false; }
  b.click(); return true;
};
/** A file entry of File ▾ (New, the exports), read as the menu opens. */
const file = (id: string): Press => (a) => {
  if (!noDialog(a)) return false;
  const f = a.view().fileEntries?.() as any; const e = id === "new" ? f?.new : f?.exports.find((x: any) => x.id === id);
  if (!e || e.off !== undefined && e.off !== null) return false;
  e.run(); return true;
};
/**
 * Body `n`'s row in the browser clicked. A hidden body's row is no button and selects nothing (browser.ts, rowReferences), so
 * while anything is still being worked out, which may show the body again (a Restore), it is waited for; still hidden once
 * all is done, it is clicked as it is, as slowly.
 */
const select = (n: number): Press => (a) => {
  const row = a.$(`.tree-row[data-node="body-${n}"]`); if (!row || !noDialog(a)) return false;
  if (row.tagName !== "BUTTON" && (a.gate.waiting.length > 0 || a.history.busy() || a.ctx.viewport.element.dataset.rebuilding === "true")) return false;
  row.click(); return true;
};
/** A click in the view outside a sketch, on face `face` of what is drawn (0: Body 1's first) or on nothing. */
const inView = (face: number | null): Press => (a) => { const on = a.ctx.viewport.onPick; if (!on || inSketch(a) || !noDialog(a)) return false; on({ face, shift: false } as never); return true; };
const inSketch = (a: App) => a.sketching();
const click = (x: number, y: number): Press => (a) => { if (!inSketch(a) || !noDialog(a)) return false; a.pointer("click", [x, y]); return true; };
const shell = (f: (s: Shell) => unknown): Press => (a) => { if (!noDialog(a)) return false; const r = f(a.shell); if (r instanceof Promise) void a.shell.note(r); return true; };
/** The question a press may ask first: answered yes, if it was asked (never waited for when it was not). */
const maybe = (sel: string): Press => Object.assign((a: App) => btn(sel)(a), { optional: true });
function drag(id: string, place: number): Press {
  return (a) => {
    const li = a.$(`.timeline-bar-item[data-item="${id}"]`); if (!li || !noDialog(a)) return false;
    const PE = (a.window as any).PointerEvent; const from = 100 + 40 * [...li.parentElement!.querySelectorAll(".timeline-bar-item")].indexOf(li) + 15;
    for (const [t, x] of [["pointerdown", from], ["pointermove", 100 + 40 * place - 5], ["pointerup", 100 + 40 * place - 5]] as const) li.dispatchEvent(new PE(t, { bubbles: true, button: 0, pointerId: 7, pointerType: "mouse", clientX: x, clientY: 776 }));
    return true;
  };
}
/** The bar's items laid out by hand (happy-dom has no layout; ok-then-bar.journey.ts). */
function layOut(a: App) {
  (a.window as any).HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} });
    if (this.classList.contains("timeline-bar-item")) return rect(100 + 40 * [...this.parentElement!.querySelectorAll(".timeline-bar-item")].indexOf(this), 764, 30, 24);
    if (this.classList.contains("timeline-bar")) return rect(100, 760, 900, 32);
    if (this.classList.contains("timeline-marker")) return rect(0, 760, 1100, 32);
    return rect(0, 0, 0, 0);
  };
}

/**
 * The design of the matrix (all mm). By name: B1 Box 40 × 30 × 20; B2 Cylinder ⌀20 moved to x 80 by MOVE; SK a sketch on
 * XY with a rectangle whose first corner is on B1's corner (40, 30), so it follows B1 and every edit is settled on the
 * kernel; EX its extrude; S2 a sketch with a rectangle nothing uses yet and a ⌀20 circle.
 */
export const B1 = "feature-1";
export let ids = { B2: "", MOVE: "", SK: "", EX: "", S2: "", SHELL: "", CHAMFER: "", PATTERN: "" };
let startDoc: DesignDocument, startHistory: SavedHistory | null = null, otherText = "", versionText = "";
/** Makes the matrix's design, once, before any run. */
export async function build() {
  let doc = partDocument("box", 40, 30, 20);
  const b = insertPreset(doc, "cylinder", 20, 20, 15); ids.B2 = b.id;
  doc = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x: 80 }).doc; ids.MOVE = doc.timeline.features.at(-1)!.id;
  const s = addSketch(doc); ids.SK = s.id;
  // Its first corner snapped to the box's by the real workspace, so that it is pinned there.
  const a = await app(s.doc); await a.doubleClick(s.id); a.$("#sketch-tool-rectangle")!.click(); await a.settle(); await a.click(40, 30); await a.click(60, 50); await a.finish(); doc = a.doc(); await a.close();
  if (canon(doc).indexOf("pin") < 0) throw new Error("the corner is not pinned to the box");
  doc = extrudeSketch(doc, s.id, 10).doc; ids.EX = doc.timeline.features.at(-1)!.id;
  const s2 = addSketch(doc); ids.S2 = s2.id; doc = drawRectangle(s2.doc, s2.id, [0, 100], [20, 120]).doc; doc = drawCircle(doc, s2.id, [60, 110], 10).doc;
  if (PREVIEW) {
    const d = insertPreset(doc, "box", 10, 10, 10); doc = insertMove(d.doc, [`body:${d.id}`], { ...NO_MOVE, x: 35, y: 5, z: 5 }).doc; // through Body 1's side, for Combine
    const c = insertPreset(doc, "box", 10, 10, 10); doc = insertMove(c.doc, [`body:${c.id}`], { ...NO_MOVE, y: -40 }).doc;
    doc = insertShell(doc, `body:${c.id}`, [`face:${c.id}/top`], 2).doc; ids.SHELL = doc.timeline.features.at(-1)!.id;
    doc = insertPattern(doc, [`body:${c.id}`], { kind: "linear", direction: "X", spacing: 20, count: 2, join: false } as never).doc; ids.PATTERN = doc.timeline.features.at(-1)!.id;
  }
  startDoc = doc;
  void insertChamfer;
  otherText = projectToJson({ ...emptyProject("Other"), workspaces: { design: insertPreset(partDocument("box", 7, 7, 7), "box", 3, 3, 3).doc } });
  versionText = projectToJson({ ...emptyProject("Edit Sketch"), workspaces: { design: insertPreset(partDocument("box", 11, 11, 11), "cylinder", 5, 5, 5).doc } });
}

/** The presses of each action; as the first of a pair all but the last are made slowly, so the last one's work is what is held. */
/** `byHand`: only for rows written by hand (fuzz/press-pairs.ts draws none). */
type Action = { press: Press[]; scene?: "model" | "sketch"; preview?: boolean; byHand?: boolean };
export function actions(): Record<string, Action> {
  const { MOVE, SK, EX, S2, SHELL, PATTERN } = ids;
  const all: Record<string, Action> = {
    undo: { press: [shell((s) => s.undoRedo("undo"))] },
    redo: { press: [shell((s) => s.undoRedo("redo"))] },
    escape: { press: [key("clear-selection")] },
    // The tools' OK and Cancel.
    "edit-ok": { press: [menu(B1, "edit"), panelOf("#feature-edit-title", B1, type("#edit-width", "50")), panelOf("#feature-edit-title", B1, btn("#feature-edit-ok"))] },
    "edit-extrude-ok": { press: [menu(EX, "edit"), panelOf("#feature-edit-title", EX, type("#edit-height", "14")), panelOf("#feature-edit-title", EX, btn("#feature-edit-ok"))] },
    "edit-cancel": { press: [menu(B1, "edit"), panelOf("#feature-edit-title", B1, type("#edit-width", "55")), panelOf("#feature-edit-title", B1, btn("#feature-edit-cancel"))] },
    "move-edit-ok": { press: [menu(MOVE, "edit"), panelOf("#move-title", MOVE, type("#move-x", "95")), panelOf("#move-title", MOVE, btn("#move-ok"))] },
    "move-new-ok": { press: [select(1), key("move-tool"), newMove(type("#move-y", "-60")), newMove(btn("#move-ok"))] },
    "move-cancel": { press: [select(1), key("move-tool"), newMove(type("#move-y", "-61")), newMove(btn("#move-cancel"))] },
    "extrude-ok": { press: [btn("#extrude"), (a) => { const p = a.extrudeShown()?.profiles.find((x) => x.id.startsWith(S2)); if (!p) return false; (a.ctx.viewport as any).onExtrudePointer?.({ kind: "pick", profile: p.id }); return true; }, type("#extrude-distance", "6"), btn("#extrude-ok")] },
    // Up to a face: the flat face to stop at picked in the view, in Extrude and in Edit feature.
    "extrude-to-ok": { press: [btn("#extrude"), offer((id) => id.startsWith(S2)), ends("#extrude-ends", "to"), offer((id) => id === TOP1), btn("#extrude-ok")] },
    "edit-to-ok": { press: [menu(EX, "edit"), panelOf("#feature-edit-title", EX, ends("#edit-ends", "to")), panelOf("#feature-edit-title", EX, offer((id) => id === TOP1)), panelOf("#feature-edit-title", EX, btn("#feature-edit-ok"))] },
    "extrude-cancel": { press: [btn("#extrude"), btn("#extrude-cancel")] },
    // Sketching.
    "new-sketch": { press: [btn("#create-sketch"), btn("#sketch-plane-XZ")] },
    "new-sketch-drawn": { press: [btn("#create-sketch"), btn("#sketch-plane-XY"), key("sketch-circle", inSketch), click(-40, 40), click(-30, 40), btn("#finish-sketch")] },
    "edit-sketch": { press: [menu(S2, "edit-sketch")] },
    "new-face-ok": { press: [menu(S2, "new-face"), btn("#sketch-plane-XZ"), btn("#new-face-ok")] },
    separate: { press: [btn("#sketch-separate")] },
    rectangle: { press: [key("sketch-rectangle", inSketch), click(100, 100), click(110, 110)] },
    circle: { press: [btn("#sketch-tool-circle"), click(130, 100), click(135, 100)] },
    line: { press: [key("sketch-line", inSketch), click(150, 100), click(160, 100)] },
    "typed-line": { press: [btn("#sketch-tool-line"), click(170, 100), (a) => (inSketch(a) ? (a.pointer("move", [180, 100]), true) : false), type("#typed-length", "12"), enter("#typed-length")] },
    "dimension-enter": { press: [btn("#sketch-tool-dimension"), click(70, 110), type("#typed-diameter", "30"), enter("#typed-diameter")] },
    "dimension-typed": { press: [btn("#sketch-tool-dimension"), click(70, 110), type("#typed-diameter", "32")] },
    horizontal: { press: [btn("#sketch-tool-select"), click(10, 100), key("sketch-construction", inSketch)] },
    "sketch-delete": { press: [btn("#sketch-tool-select"), click(10, 120), key("delete-selection", inSketch)] },
    "drag-point": { press: [btn("#sketch-tool-select"), (a) => { const g = a.drawings().find((d) => (d as any).editing)?.editing?.grab ?? []; const k = g.findIndex((p) => p[0] === 20 && p[1] === 120); if (k < 0 || !inSketch(a)) return false; a.pointer("grab" as never, [20, 120], { grab: k } as never); a.dragging = true; return true; }, (a) => (inSketch(a) ? (a.pointer("drag" as never, [25, 126]), true) : false), (a) => (inSketch(a) ? (a.pointer("drop" as never, [25, 126]), (a.dragging = false), true) : false)] },
    "key-line": { press: [key("sketch-line", inSketch)] },
    "key-circle": { press: [key("sketch-circle", inSketch)] },
    "button-select": { press: [btn("#sketch-tool-select")] },
    "half-shape": { press: [btn("#sketch-tool-rectangle"), click(200, 100)] },
    finish: { press: [btn("#finish-sketch")] },
    "extrude-key": { press: [key("extrude-tool")] },
    // The timeline and the browser.
    delete: { press: [menu(EX, "delete"), maybe("#delete-ask-confirm")] },
    "delete-box": { press: [menu(B1, "delete"), maybe("#delete-ask-confirm")] },
    "delete-key": { press: [select(2), key("delete-selection", (a) => !inSketch(a)), maybe("#delete-ask-confirm")] },
    suppress: { press: [menu(EX, "suppress")] },
    rename: { press: [menu(B1, "rename"), type("#rename-input", "Lid"), btn("#rename-save")] },
    colour: { press: [select(1), (a) => { const s = [...a.doc$.querySelectorAll<HTMLElement>(".colour-swatch")][3]; if (!s || s.closest("[hidden]")) return false; s.click(); return true; }] },
    eye: { press: [(a) => { const e = [...a.doc$.querySelectorAll<HTMLElement>("[data-eye]")].find((x) => x.dataset.eye === "body-2"); if (!e || !noDialog(a)) return false; e.click(); return true; }] },
    "eye-origin": { press: [(a) => { const e = [...a.doc$.querySelectorAll<HTMLElement>("[data-eye]")].find((x) => x.dataset.eye === "origin"); if (!e || !noDialog(a)) return false; e.click(); return true; }] },
    reorder: { press: [drag(S2, 1)] },
    marker: { press: [btn('.timeline-marker-button[data-button="back"]')] },
    "marker-end": { press: [btn('.timeline-marker-button[data-button="end"]')] },
    "insert-box": { press: [btn("#insert"), btn("#insert-box")] },
    "insert-cylinder": { press: [btn("#insert"), btn("#insert-cylinder")] },
    "copy-paste": { press: [select(1), (a) => a.view().shortcut?.("copy-svg", a.clip.event) === true, (a) => a.view().shortcut?.("paste-bodies", a.clip.event) === true] },
    "click-body": { press: [select(1)] },
    "select-all": { press: [key("select-all-bodies", (a) => !inSketch(a))] },
    // By hand: pressed while the bodies are being drawn again with a tool open, it is refused in words on purpose (DRAWN_AGAIN), which slowly it never is.
    "view-click": { byHand: true, press: [inView(0)] },
    "view-empty": { press: [inView(null)] },
    // By hand until private bug-reports of 1 Jan 2027 is fixed: pressed while Move's OK is being checked they duplicate what slowly is no longer picked.
    "duplicate-key": { byHand: true, press: [key("duplicate-bodies", (a) => !inSketch(a))] },
    "open-move-ok": { byHand: true, press: [(a) => !a.$("#move-title")?.closest("[hidden]") && type("#move-y", "-62")(a), btn("#move-ok")] },
    duplicate: { press: [select(1), key("duplicate-bodies", (a) => !inSketch(a))] },
    // The Properties boxes.
    width: { press: [select(1), type("#width", "44"), type("#width", "44", "change")] },
    height: { press: [select(1), type("#height", "23"), type("#height", "23", "change")] },
    shape: { press: [select(1), (a) => { const c = there(a, "#shape") as HTMLSelectElement | null; const o = c && [...c.options].find((x) => x.textContent === "L-bracket" && !x.disabled); if (!c || !o) return false; c.value = o.value; c.dispatchEvent(new (a.window as any).Event("change", { bubbles: true })); return true; }] },
    // Files and the app around Design.
    "export-stl": { press: [file("file-export-stl")] },
    "export-3mf": { press: [file("file-export-mesh"), btn("#export-choice-3mf")] },
    "export-obj": { press: [file("file-export-mesh"), btn("#export-choice-obj")] },
    save: { press: [shell((s) => s.save())] },
    "save-plain": { press: [shell((s) => s.savePlain())] },
    new: { press: [file("new"), btn("#start-fresh-confirm")] },
    "new-project": { press: [shell((s) => s.newProject())] },
    open: { press: [shell((s) => s.open(otherText))] },
    restore: { press: [shell((s) => s.restore(versionText))] },
    away: { press: [(a) => (noDialog(a) ? (a.view().sleep?.(), true) : false), (a) => (a.view().wake?.(), true)] },
    // By hand: Design left and come back to in two presses, so others can stand between.
    leave: { byHand: true, press: [(a) => (noDialog(a) ? (a.view().sleep?.(), true) : false)] },
    back: { byHand: true, press: [(a) => (noDialog(a) ? (a.view().wake?.(), true) : false)] },
    // Behind switches.
    "combine-ok": { preview: true, press: [btn("#modify-menu"), btn("#modify-menu-combine"), select(1), select(4), btn("#combine-ok")] },
    "shell-ok": { preview: true, press: [menu(SHELL, "edit"), type("#shell-thickness", "3"), btn("#shell-ok")] },
    "pattern-ok": { preview: true, press: [menu(PATTERN, "edit"), type("#pattern-count", "3"), btn("#pattern-ok")] },
  };
  return Object.fromEntries(Object.entries(all).filter(([, x]) => !x.preview || PREVIEW));
}

const visible = (e: Element) => e.closest("[hidden]") === null && ((e.closest("dialog") as HTMLDialogElement | null)?.open ?? true) !== false;
/** Words that can say something was not done: errors, refusals, warnings and notes (not a sketch's running count or the pointer's hint). */
export const words = (a: App) => [...new Set([...a.doc$.querySelectorAll<HTMLElement>("[id$=error],#action-note,#selection-note,[role=alert],.bad,#kept-warning")].filter((e) => visible(e) && (e.textContent ?? "").trim() !== "").map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim()))];

/** `noLine`: every press carried out at once, whatever is still being worked out: the line taken out, which the table must catch. */
export const planted = { noLine: false };

export type Scene = "model" | "sketch";
/** `lines`: in the sketch, two lines drawn and one undone first (slow to make), so that Undo and Redo pressed first have something to do. */
async function make(scene: Scene, lines = true): Promise<App> {
  const gate = new Gate(), out: [string, string][] = []; let ctx!: WorkspaceContext, view!: MountedWorkspace;
  const plugin: WorkspacePlugin = { ...designWorkspace, mount(c) { if (ctx !== c) { ctx = c; (c as { kernel: KernelCalls }).kernel = gate.calls(c.kernel); } return (view = designWorkspace.mount(c)); } };
  const registry = new ActionRegistry();
  registerDesignActions(registry, (bytes, name) => void out.push([name, `${bytes.length} ${sha(bytes)}`]), async () => {});
  registerMeshActions(registry, (bytes, name) => void out.push([name, `${bytes.length} ${sha(bytes)}`]));
  const inner = await app(structuredClone(startDoc), plugin, { actions: registry });
  (globalThis as { Event: unknown }).Event = inner.window.Event;
  Object.assign(globalThis, { document: inner.window.document, HTMLElement: inner.window.HTMLElement }); // the page's own, as in a browser (Delete reads what has the focus there)
  const clip = { data: "", event: null as unknown as Event };
  clip.event = { clipboardData: { setData: (_t: string, v: string) => void (clip.data = v), getData: () => clip.data } } as unknown as Event;
  if (planted.noLine) ctx.history.presses.press = (run) => (void run(), true);
  const a = Object.assign(inner, { ctx, view: () => view, gate, out, clip, doc$: inner.window.document as unknown as Document }) as unknown as App;
  a.shell = new Shell(a);
  layOut(a);
  await quiet(a);
  // Something to undo and something to redo, in the design and in the sketch.
  const does = async (...ps: Press[]) => { for (const p of ps) { if (!p(a)) throw new Error("the scene could not be made"); await quiet(a); } };
  if (startHistory) a.ctx.history.load(startHistory);
  else {
    a.history.reset();
    await does(menu(ids.S2, "suppress"), menu(ids.S2, "unsuppress"), menu(ids.B2, "rename"), type("#rename-input", "Pin"), btn("#rename-save"), shell((s) => s.undoRedo("undo")));
    startHistory = a.ctx.history.save(); startDoc = a.doc();
  }
  if (scene === "sketch") await does(menu(ids.S2, "edit-sketch"));
  if (scene === "sketch" && lines) await does(click(0, 150), click(10, 150), key("clear-selection"), click(20, 150), click(30, 150), shell((s) => s.undoRedo("undo")));
  return a;
}
/** Everything the kernel owes answered and every press carried out; a question open stays open. */
async function quiet(a: App) {
  a.gate.held = false;
  let still = 0;
  for (let i = 0; still < 3; i++) {
    if (i > 4000) throw new Error(`never quiet: busy ${a.history.busy()} pending ${a.shell.pending.size}`);
    while (a.gate.waiting.length > 0) await a.gate.let(1);
    await ticks(6);
    const asks = a.doc$.querySelector("dialog[open]") !== null;
    const busy = a.gate.waiting.length > 0 || a.$ && (a.ctx.viewport.element.dataset.rebuilding === "true") || (!asks && ((a.history.busy() && !a.dragging) || a.shell.pending.size > 0));
    if (busy) { still = 0; if (i > 20) await sleep(1); } else { still++; if (still === 1) await sleep(1); }
  }
}

export interface Result { doc: string; steps: string[]; snaps: string[]; /** Each step's design as text ("" for the scene's own steps). */ texts: string[]; at: number; out: [string, string][]; words: string[]; seen: string[]; missed: string[]; volume: string; thrown: string[]; open: string }
/** The actions pressed: fast (nothing let through, or `through` answers, between presses) or slow (each press waited for). The first action's presses before its last are slow in both, unless `allFast`. */
export async function play(scene: Scene, names: readonly string[], fast: boolean, through = 0, allFast = false, log = false): Promise<Result> {
  const a = await make(scene, names[0] === "undo" || names[0] === "redo"); thrown.length = 0;
  const missed: string[] = [], seen = new Set<string>(); const acts = actions();
  for (const [n, name] of names.entries()) {
    for (const [i, press] of acts[name].press.entries()) {
      const slow = !fast || (n === 0 && !allFast && i < acts[name].press.length - 1);
      const optional = (press as { optional?: boolean }).optional === true;
      if (slow) { await quiet(a); if (!press(a) && !optional) missed.push(`${name}.${i}`); }
      else {
        a.gate.held = true;
        if (!(n === 0 && i === 0)) { await ticks(); await a.gate.let(through); }
        let ok = press(a);
        for (let idle = 0; !ok && idle < 12; ) { if (a.gate.waiting.length > 0) { idle = 0; await a.gate.let(1); } else { idle++; await ticks(3); if (idle > 6) await sleep(2); } ok = press(a); if (!ok && optional && idle === 0 && !a.history.busy()) break; }
        if (!ok && !optional) missed.push(`${name}.${i}`);
        await ticks(1);
      }
      if (i === acts[name].press.length - 1 || log) for (const w of words(a)) seen.add(w);
      if (log) console.log(`   ${fast ? "fast" : "slow"} ${name}.${i}: ${missed.at(-1) === `${name}.${i}` ? "NOT THERE" : "pressed"} | steps ${a.history.steps().slice(1).map((s) => (s.state === "current" ? "*" : "") + s.label).join(" > ")} | kernel calls held ${a.gate.waiting.length} | ${words(a).join(" / ")}`);
    }
    if (!fast) await quiet(a);
  }
  await quiet(a);
  for (const w of words(a)) seen.add(w);
  const kept = a.ctx.history.save();
  const design = (t: string) => sha(canon(JSON.parse(t)));
  const r: Result = { doc: canon(a.doc()), steps: a.history.steps().slice(1).map((s) => s.label), at: kept.index, snaps: kept.kept.map((k) => design(k.snapshot)), texts: kept.kept.map((k) => (startHistory!.kept.some((q) => q.snapshot === k.snapshot) ? "" : canon(JSON.parse(k.snapshot).workspaces.design ?? null))), out: a.out.map(([k, v]) => [k, v.startsWith("{") ? canon(JSON.parse(v)) : v]), words: words(a), seen: [...seen], missed, volume: a.volume().toFixed(3), thrown: [...thrown], open: `${a.sketching() ? "sketch " : ""}${a.view().openTool?.()?.name ?? ""}` };
  if (log) console.log(`   ${fast ? "FAST" : "SLOW"} items ${a.doc().timeline.features.map((f) => f.provenance.self.label).join(", ")}\n        undo list ${a.history.steps().slice(1).map((s) => (s.state === "current" ? "*" : "") + s.label).join(" > ")} (at ${r.at})\n        files ${r.out.map(([k, v]) => `${k}:${sha(v)}`).join(" ")} | volume ${r.volume} | open ${r.open} | words ${r.words.join(" / ")}${r.thrown.length ? ` | THROWN ${r.thrown}` : ""}`);
  a.gate.held = false;
  await a.close();
  await (a.window as any).happyDOM?.close?.();
  return r;
}
/** Where two designs differ: up to six paths, fast against slow. */
export function diff(f: string, s: string): string[] {
  const out: string[] = [];
  const walk = (x: any, y: any, at: string) => {
    if (out.length >= 6 || JSON.stringify(x) === JSON.stringify(y)) return;
    if (x === null || y === null || typeof x !== "object" || typeof y !== "object") return void out.push(`${at}: ${JSON.stringify(x)?.slice(0, 90)} | slow ${JSON.stringify(y)?.slice(0, 90)}`);
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${at}.${k}`);
  };
  walk(JSON.parse(f), JSON.parse(s), "");
  return out;
}
/** `doc` opened in a fresh app and settled, with what is drawn: two designs that open the same differ only in what a later settle writes anyway. */
async function opened(doc: string): Promise<string> {
  const a = await app(JSON.parse(doc)) as unknown as App; for (let i = 0; i < 6; i++) await a.settle();
  const r = `${canon(a.doc())} ${a.volume().toFixed(3)}`; await a.close(); await (a.window as any).happyDOM?.close?.(); return r;
}
/** For runs whose undo lists have the same names: whether each step's design, and the design, open the same. */
export async function opensTheSame(f: Result, s: Result): Promise<boolean> {
  if (f.steps.join("|") !== s.steps.join("|") || f.at !== s.at) return false;
  // Files handed to the person are never "the same later": each saved or exported file must be there, by name and content (in any order).
  const files = (r: Result) => r.out.map(([n, v]) => n + v).sort().join("|");
  if (files(f) !== files(s)) return false;
  for (const [x, y] of [[f.doc, s.doc], ...f.texts.map((t, i) => [t, s.texts[i]])]) if (x !== y && (x === "" || y === "" || (await opened(x)) !== (await opened(y)))) return false;
  return true;
}
/** What differs, "" when nothing does; `told`: words stand at the end that the slow run did not have. */
export function judge(f: Result, s: Result): { what: string; told: string[]; flashed: string[] } {
  const what: string[] = [];
  if (f.doc !== s.doc) what.push("design");
  if (f.steps.join("|") !== s.steps.join("|") || f.at !== s.at) what.push("undo-list");
  else if (f.snaps.join() !== s.snaps.join()) what.push(f.snaps.findIndex((x, i) => x !== s.snaps[i]) < f.at || f.doc === s.doc ? "a-step's-design" : "");
  const files = (r: Result, k: RegExp) => r.out.filter(([n]) => k.test(n)).map(([n, v]) => n + v).join("|");
  if (files(f, /^save/) !== files(s, /^save/)) what.push("saved-file");
  if (files(f, /^left/) !== files(s, /^left/)) what.push("project-left");
  if (files(f, /\.(stl|3mf|obj)$/) !== files(s, /\.(stl|3mf|obj)$/)) what.push("export");
  if (f.doc === s.doc && f.volume !== s.volume) what.push("drawn");
  if (f.missed.length) what.push(`never-came:${f.missed}`);
  if (f.thrown.length > s.thrown.length) what.push("threw");
  const told = f.words.filter((w) => !s.words.includes(w)), flashed = f.seen.filter((w) => !s.seen.includes(w) && !told.includes(w));
  return { what: what.filter(Boolean).join("+"), told, flashed };
}


/**
 * Body 1 pasted and its row clicked, Design left before either was done, and a sketch picked in the workspace then on
 * screen: what the app's selection was after each change while away, and once Design was back.
 */
export async function pickedElsewhere(): Promise<{ pick: string; copy: string; away: string[]; back: string[] }> {
  const a = await make("model"), acts = actions(), ids$ = () => a.ctx.selection.items.map((r) => String(r.id));
  const press = (p: Press) => { if (!p(a)) throw new Error("not there to press"); };
  const [click, copy, paste] = acts["copy-paste"].press;
  press(click); await quiet(a); press(copy); await quiet(a);
  a.gate.held = true;
  press(paste); await ticks(); press(click); await ticks();
  a.view().sleep?.();
  a.ctx.selection.set([{ kind: "sketch", id: ids.S2 } as never]);
  const away = [ids$().join()];
  const stop = a.ctx.selection.onChange(() => void away.push(ids$().join()));
  await quiet(a);
  stop();
  a.view().wake?.(); await quiet(a);
  const made = a.doc().timeline.features.at(-1)!.id, back = ids$().sort();
  await a.close(); await (a.window as any).happyDOM?.close?.();
  return { pick: ids.S2, copy: `body:${made}`, away, back };
}

/** A row of presses: "<scene> [answers let through] <action> <action> …". */
export interface Row { scene: Scene; through: number; names: string[] }
export function readRow(text: string): Row {
  const [scene, ...rest] = text.trim().split(/\s+/);
  const through = /^\d+$/.test(rest[0] ?? "") ? Number(rest.shift()) : 0;
  const known = actions();
  if (scene !== "model" && scene !== "sketch") throw new Error(`no scene ${scene}`);
  if (rest.length === 0 || rest.some((n) => known[n] === undefined)) throw new Error(`no such presses: ${rest.join(" ")}`);
  return { scene, through, names: rest };
}

/**
 * An OK and then Escape at once is no fault when it ends without the OK's step: Escape straight after an OK calls it off
 * while it is still being checked (SL #706), and pressed slowly it finds the OK done.
 */
export const callsOffAnOk = ({ names }: Row) => names.some((n, i) => n === "escape" && i > 0 && names[i - 1].endsWith("-ok"));

/** The row pressed slowly, then fast: what differs, in words ("" when nothing does); null when it can't be pressed even slowly. `allFast`: the first action's own presses too. */
export async function check(row: Row, allFast = false, slowly: (row: Row) => Promise<Result> = (r) => play(r.scene, r.names, false)): Promise<string | null> {
  const slow = await slowly(row);
  if (slow.missed.length > 0) return null;
  const fast = await play(row.scene, row.names, true, row.through, allFast);
  const { what, told } = judge(fast, slow);
  if (what === "" || (await opensTheSame(fast, slow))) return "";
  const steps = (r: Result) => `${r.steps.slice(2).join(" > ")} (at ${r.at})`;
  return [
    `${row.scene} ${row.through} ${row.names.join(" ")}: ${what}`,
    `  fast: ${steps(fast)}`,
    `  slow: ${steps(slow)}`,
    ...diff(fast.doc, slow.doc).map((d) => `  ${d}`),
    ...(fast.missed.length > 0 ? [`  never came: ${fast.missed.join(", ")}`] : []),
    ...fast.thrown.map((t) => `  threw: ${t}`),
    ...(told.length > 0 ? [`  said: ${told.join(" / ")}`] : []),
  ].join("\n");
}
