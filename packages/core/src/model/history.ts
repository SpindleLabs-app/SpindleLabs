// Undo/redo across all workspaces (roadmap step 20): one history of
// whole-project snapshots, shared by every workspace like the selection.
// Snapshots for now; from steps 24–25 a step becomes "undo this timeline
// edit" behind the same interface.
//
// The history never reads the project itself: `capture` gives the project
// as text (the shell passes projectToJson) and `restore` puts a snapshot
// back (the shell opens it like a file and remounts). Recording the same
// text as the present is a no-op, so a restore that reports itself as a
// change records nothing, and neither does an edit back to the same value.

import { createPresses, type Presses, type PressesOptions } from "./presses.ts";

/** Undo/redo across all workspaces. */
export interface History {
  /**
   * The one line every press stands in (presses.ts): it waits for all held work (`hold`), and presses waiting in it are
   * held here as not recorded yet, so leaving the page asks first and `whenIdle` ends only when they are done too. A
   * press that waits for something itself must therefore wait in the line, never on `whenIdle`.
   */
  readonly presses: Presses;
  canUndo(): boolean;
  canRedo(): boolean;
  /** What Undo would take back ("Change size"), or null when there is nothing to undo. */
  undoLabel(): string | null;
  /** What Redo would do again, or null when there is nothing to redo. */
  redoLabel(): string | null;
  /**
   * Records the project as it is now as one step named `label`, after a
   * change. Returns false when there was nothing to record (the same text
   * as the present, or a call made while a snapshot is being restored).
   * A step with the same `mergeKey` as the step recorded just before it,
   * within the merge time and with no undo or redo between, is folded into
   * that step (typing 4 then 0 in one box is one step); folded back to the
   * state before that step, the step disappears. Recording drops every
   * step that could be redone.
   */
  record(label: string, mergeKey?: string): boolean;
  /**
   * Every step kept, oldest first, for a list the person can jump about in: item 0 is the start (label ""), then one
   * item per step, each with when it was made (ms by the clock the history was given) and where it stands against the
   * present: "done" (before it), "current" (the project as it is now) or "undone" (a redo away or more).
   */
  steps(): HistoryStepInfo[];
  /**
   * Puts the project back as it was at step `step` of `steps()` (0 is the start), by as many undos or redos as it takes,
   * as one restore. Returns that step's label, or null when it is the present, or not a step (not a whole number, below
   * 0 or past the last). Refused inside an undo step, like undo and redo.
   */
  jumpTo(step: number): string | null;
  /** Puts back the state before the last step; returns that step's label, or null when there is nothing to undo. */
  undo(): string | null;
  /** Puts back the step last undone; returns its label, or null when there is nothing to redo. */
  redo(): string | null;
  /**
   * The steps kept, to put back later with `load` (a design tab left and returned to, tabs step 2). Opaque: a copy, so
   * later steps never change it.
   */
  save(): SavedHistory;
  /**
   * Puts back the steps `save` gave, when the project as it is now is exactly the present they ended at (the same text);
   * returns false and changes nothing otherwise (a different project, or one changed since: the caller starts afresh).
   * Past the limit the oldest steps go first, then the steps furthest a redo away.
   * Refused inside an undo step, like reset.
   */
  load(saved: SavedHistory): boolean;
  /** Forgets every step: the project as it is now becomes the start (a project opened or started afresh). */
  reset(): void;
  /**
   * Takes the project as it is now into the present, without a new step:
   * for a change nobody made, which Undo must not take back (a workspace
   * filling in its defaults the first time it is shown). Returns false when
   * there was nothing to take in, or during a restore. A present step left
   * the same as the state before it has nothing to undo, so it is removed.
   * The next record starts a step of its own (no merging across this),
   * unless `keepMerging`: for a change that follows from the step just
   * recorded (a sketch point following the edge it is pinned to, once the
   * edit has rebuilt: step 26f), which must not split the typing in one box
   * into a step per key.
   * Inside a step (below) it does nothing: the step takes everything in.
   */
  amend(keepMerging?: boolean): boolean;
  /**
   * Runs `run` as ONE undo step named `label`, however many changes it
   * makes: an ownership hand-over, or an accepted AI command (commands
   * only, one undo step). Records made inside are folded into it and
   * return false; a step inside a step joins the outer one. Changes no one
   * recorded before it starts are taken into the present first (as amend).
   * The step never merges with a neighbour. If nothing changed, nothing is
   * recorded and the redo is kept. If `run` throws, the project is put back
   * as it was when the step started, nothing is recorded, and the error
   * passes on. Undo, redo and reset inside a step are refused, as is a step
   * started while a snapshot is being put back. Returns what `run` returns.
   */
  step<T>(label: string, run: () => T): T;
  /**
   * True while undo or redo is putting a snapshot back: a workspace mounted
   * now is showing the same project a moment later, not an opened file, so
   * it keeps its camera and follows its selection.
   */
  restoring(): boolean;
  /**
   * Fences the history at the present (issue #520: a sketch opened again with Edit Sketch, as Fusion's): until the
   * returned release is called, undo, redo and jumpTo never go back past the present as it is now, nor redo a step that
   * could be redone now (only steps recorded after the fence), and canUndo, canRedo and the labels say so. The next record
   * starts a step of its own (never merged into the step before the fence). A new fence replaces the last; reset ends it.
   */
  fence(): () => void;
  /** Called once after every change to what can be undone or redone; returns an unsubscribe. */
  onChange(listener: () => void): () => void;
  /**
   * What the last change that `onChange` was called for was (live design, LV1d: the words a step is sent with, and
   * telling a change someone made from a default filled in). Read it inside the listener: the next change replaces it.
   */
  lastChange(): HistoryChange;
  /**
   * Holds `work`, a step the person already asked for that records when the kernel answers (an OK it still checks),
   * until it settles either way; returns it. Undo or Redo pressed meanwhile waits (`whenIdle`, main.ts), so it takes
   * back that step, not the one before (clumsy hunt 2026-11-04: the step was lost, and the one before it undone).
   */
  hold<T>(work: Promise<T>, unrecorded?: boolean): Promise<T>;
  /**
   * Whether held work given `unrecorded` (an OK the kernel still checks, a question it asks: nothing recorded yet) is
   * still held. Not a settle held after its step was recorded: the step is kept as first recorded and settled again
   * when the project opens. While this is true leaving would lose what was asked for, so the shell asks first (flat
   * stress hunt 2026-11-13, SL #708 item 1).
   */
  waitingToRecord(): boolean;
  /**
   * Held work the person asked for ended with nothing recorded (an OK the kernel refused, a question answered Cancel
   * or still open): an Undo or Redo that waited for it was pressed to take that back, and there is nothing of it to
   * take, so the shell drops the press (`callsOff` changed while it waited) instead of taking back the step before
   * (Undo hunt 2026-11-12, #622: the width typed before a refused Move was undone and the refusal never seen).
   */
  callOff(): void;
  /** How many times `callOff` was called. */
  callsOff(): number;
  /** Whether nothing was recorded since the work last called off: a press made while that work ran was for it, and one made for a later step is not (`callsOff` alone can't tell). */
  calledOffHere(): boolean;
  /** The present step, for `amendStep` to name later: the same step until a record merges into it or an amend changes it. */
  present(): HistoryStep;
  /**
   * Puts right a step recorded earlier, the present or one since built on (Design's settle answered after the next
   * action was recorded: #624, #622): `rewrite` gets `step`'s snapshot and returns what it should have held all along,
   * or null to leave it. Nothing happens once `step` is gone or was changed since (`present`), nor during a restore or
   * a step. A step left the same as the one before it has nothing to undo, so it is removed. Returns whether it changed.
   */
  amendStep(step: HistoryStep, rewrite: (snapshot: string) => string | null): boolean;
  /**
   * `question`, put to the person by held work before it records (a Cut that removes nothing asks first, Design's
   * cut-ask.ts), noted until it is answered; returns it. The held work still holds (`busy`, `whenIdle`: an Undo pressed
   * meanwhile still waits for the answer), but nothing it does runs by itself meanwhile (`working`).
   */
  asking<T>(question: Promise<T>): Promise<T>;
  /** Whether held work is still held, a question it waits on included. */
  busy(): boolean;
  /**
   * Called each time held work starts or ends (`busy` may have changed), or a question it waits on is put or answered
   * (`working` may have); returns an unsubscribe. Not `onChange`: nothing
   * that can be undone changed, so nothing is saved for it. The shell's Undo button reads it (SL #708 item 3: grey, or
   * naming the step before, for the seconds an OK was still with the kernel, and a press then was lost).
   */
  onBusy(listener: () => void): () => void;
  /**
   * Whether held work is running by itself: held work that is not waiting on the person's answer. The page changes
   * again without anyone touching it only while this is true (the monkey's settle, `fissionTest.historyBusy`; SL #397).
   */
  working(): boolean;
  /** Settles once no held work runs, including work held while waiting; at once when none does. */
  whenIdle(): Promise<void>;
}

/**
 * One change to the history (`History.lastChange`). `label` is the step's name: the step recorded (merged into the
 * one before it, or a whole `step`), the step Undo took back or Redo did again, or the step a jump landed on ("" for
 * the start). `start`: started afresh (made, `reset`, `load`); `amend`: the present step changed by no one's action
 * (`amend`, `amendStep`); `fence`: a fence put up or taken down (the project did not change).
 */
export type HistoryChange =
  | { kind: "start" }
  | { kind: "record"; label: string; merged: boolean }
  | { kind: "amend" }
  | { kind: "undo"; label: string }
  | { kind: "redo"; label: string }
  | { kind: "jump"; label: string; back: boolean }
  | { kind: "fence" };

/** One step of a history, as `History.present` names it (opaque). */
export type HistoryStep = object;

/** The steps of a history, kept by `History.save` (opaque). */
export interface SavedHistory {
  readonly kept: readonly { snapshot: string; label: string; mergeKey: string | undefined; at: number }[];
  readonly index: number;
}

/** One line of `History.steps()`. */
export interface HistoryStepInfo {
  /** The step's name ("" for the start). */
  label: string;
  /** When it was made, ms. */
  at: number;
  state: "done" | "current" | "undone";
}

export interface HistoryOptions {
  /** The project as text, the same text for the same project. */
  capture(): string;
  /** Puts a snapshot back. If it throws, the history is left as it was and the error passes on. */
  restore(snapshot: string): void;
  /** Most undo steps kept; the oldest go first. Default UNDO_LIMIT. */
  limit?: number;
  /** Steps with one merge key closer together than this (ms) are one step (never across a clock set back). Default MERGE_MS. */
  mergeMs?: number;
  /** The clock, in ms (tests pass a fake one). */
  now?(): number;
  /** Who hears of a press that failed, or that nothing on the page takes any more (`History.presses`). */
  presses?: Pick<PressesOptions, "failed" | "lost">;
}

/** Undo steps kept by default. A snapshot of today's project is a few kilobytes. */
export const UNDO_LIMIT = 100;
/** Edits of one thing closer together than this (ms) are one undo step. */
export const MERGE_MS = 1000;

interface Entry {
  /** Who it is, kept through amend (`fence` finds its floor by it). */
  id: number;
  snapshot: string;
  /** The step that led here ("" for the start). */
  label: string;
  mergeKey: string | undefined;
  at: number;
}

export function createHistory(options: HistoryOptions): History {
  const limit = options.limit ?? UNDO_LIMIT;
  const mergeMs = options.mergeMs ?? MERGE_MS;
  const now = options.now ?? (() => Date.now());
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`undo limit must be a whole number of steps, at least 1 (got ${limit})`);
  if (!(mergeMs >= 0)) throw new Error(`merge time must be 0 ms or more (got ${mergeMs})`);

  // entries[0] is the oldest state kept; entries[index] is the present.
  let entries: Entry[] = [];
  let index = 0;
  let nextId = 0;
  /** The fence (`fence`): the entry undo stops at, and the entries a redo away when it was put up, out of reach. */
  let fenced: { floor: number; outside: Set<number> } | null = null;
  /** The lowest index undo and jumpTo may reach: the fence's floor, or 0. */
  const floor = () => {
    if (fenced === null) return 0;
    const at = entries.findIndex((e) => e.id === fenced!.floor);
    return at < 0 ? 0 : at; // dropped past the limit: everything kept came after it
  };
  /** Whether entries[at] is in reach of a redo or jump forward. */
  const reachable = (at: number) => fenced === null || !fenced.outside.has(entries[at].id);
  /** Takes out entries[at]; a fence's floor taken out moves to the entry before it (the same project). */
  const dropEntry = (at: number) => {
    if (fenced !== null && entries[at].id === fenced.floor) fenced.floor = at > 0 ? entries[at - 1].id : (entries[at + 1]?.id ?? -1);
    entries.splice(at, 1);
  };
  const entry = (snapshot: string, label: string, mergeKey: string | undefined, at: number): Entry => ({ id: nextId++, snapshot, label, mergeKey, at });
  // Merging is allowed only straight after a record.
  let lastWasRecord = false;
  let restoring = false;
  /** Steps running (step() inside step() joins the outer one). */
  let grouping = 0;
  const refuseInStep = (what: string) => {
    if (grouping > 0) throw new Error(`can't ${what} while an undo step is running`);
  };
  /** Held work still running (`hold`). */
  const held = new Set<Promise<unknown>>();
  /** Held work that has recorded nothing yet (`hold`'s `unrecorded`). */
  const unrecordedHeld = new Set<Promise<unknown>>();
  /** Questions held work puts to the person (`asking`), until answered. */
  const asked = new Set<Promise<unknown>>();
  const keepHeld = (work: Promise<unknown>, unrecorded: boolean) => {
    const end = () => {
      held.delete(done);
      unrecordedHeld.delete(done);
      busyChanged();
    };
    const done = work.then(end, end);
    held.add(done);
    if (unrecorded) unrecordedHeld.add(done);
    busyChanged();
  };
  /** The held waits of presses standing in line (one, or two as one line ends and the next begins): held as any work is, but no work of their own. */
  let lineWaits = 0;
  const presses = createPresses({
    ...options.presses,
    hold: (work) => {
      lineWaits++;
      const over = () => void lineWaits--;
      keepHeld(work.then(over, over), true);
    },
  });
  let calledOff = 0;
  /** The step that stood when work was last called off. */
  let calledOffAt: HistoryStep | null = null;
  const listeners = new Set<() => void>();
  let last: HistoryChange = { kind: "start" };
  const changed = (change: HistoryChange) => {
    last = change;
    for (const l of [...listeners]) l();
  };
  const busyListeners = new Set<() => void>();
  const busyChanged = () => {
    for (const l of [...busyListeners]) l();
  };
  const start = () => {
    entries = [entry(options.capture(), "", undefined, now())];
    index = 0;
    lastWasRecord = false;
    fenced = null;
  };
  start();

  /** Restores entries[to] and moves there; on a failed restore nothing moves. */
  const go = (to: number, change: HistoryChange) => {
    restoring = true;
    try {
      options.restore(entries[to].snapshot);
    } finally {
      restoring = false;
    }
    index = to;
    lastWasRecord = false;
    changed(change);
  };

  const api: History = {
    presses,
    canUndo: () => index > floor(),
    canRedo: () => index < entries.length - 1 && reachable(index + 1),
    undoLabel: () => (api.canUndo() ? entries[index].label : null),
    redoLabel: () => (api.canRedo() ? entries[index + 1].label : null),
    record(label, mergeKey) {
      if (restoring || grouping > 0) return false;
      const snapshot = options.capture();
      if (snapshot === entries[index].snapshot) return false;
      const t = now();
      const top = entries[index];
      entries.length = index + 1; // nothing to redo after a new step
      let merged = true;
      if (lastWasRecord && index > 0 && mergeKey !== undefined && top.mergeKey === mergeKey && t - top.at >= 0 && t - top.at < mergeMs) {
        if (snapshot === entries[index - 1].snapshot) {
          // Folded back to where the step started: the step is gone.
          dropEntry(index);
          index--;
          lastWasRecord = false;
        } else {
          entries[index] = { ...top, snapshot, label, mergeKey, at: t };
        }
      } else {
        entries.push(entry(snapshot, label, mergeKey, t));
        index++;
        if (entries.length > limit + 1) {
          dropEntry(0);
          index--;
        }
        lastWasRecord = true;
        merged = false;
      }
      changed({ kind: "record", label, merged });
      return true;
    },
    steps: () => entries.map((e, i) => ({ label: e.label, at: e.at, state: i < index ? "done" : i === index ? "current" : "undone" })),
    jumpTo(step) {
      refuseInStep("jump back");
      if (!Number.isInteger(step) || step < floor() || step >= entries.length || step === index || !reachable(step)) return null;
      const label = entries[step].label;
      go(step, { kind: "jump", label, back: step < index });
      return label;
    },
    undo() {
      refuseInStep("undo");
      if (!api.canUndo()) return null;
      const label = entries[index].label;
      go(index - 1, { kind: "undo", label });
      return label;
    },
    redo() {
      refuseInStep("redo");
      if (!api.canRedo()) return null;
      go(index + 1, { kind: "redo", label: entries[index + 1].label });
      return entries[index].label;
    },
    save: () => ({ kept: entries.map(({ snapshot, label, mergeKey, at }) => ({ snapshot, label, mergeKey, at })), index }),
    load(saved) {
      refuseInStep("load steps");
      const present = saved.kept[saved.index];
      if (!present || saved.kept.length === 0 || options.capture() !== present.snapshot) return false;
      entries = saved.kept.map((e) => entry(e.snapshot, e.label, e.mergeKey, e.at));
      index = saved.index;
      fenced = null; // other steps: the fence was over the ones before
      // Never more than the limit, whatever was kept (a damaged store, or a build with a bigger limit: save/load hunt C9):
      // the oldest go first, then the steps furthest a redo away, as record and step drop them.
      while (entries.length > limit + 1 && index > 0) {
        entries.shift();
        index--;
      }
      if (entries.length > limit + 1) entries.length = limit + 1;
      lastWasRecord = false;
      changed({ kind: "start" });
      return true;
    },
    reset() {
      refuseInStep("start the history afresh");
      start();
      changed({ kind: "start" });
    },
    amend(keepMerging = false) {
      if (restoring || grouping > 0) return false;
      const snapshot = options.capture();
      if (snapshot === entries[index].snapshot) return false;
      entries[index] = { ...entries[index], snapshot };
      if (index > 0 && snapshot === entries[index - 1].snapshot) {
        dropEntry(index);
        index--;
        lastWasRecord = false;
      } else if (!keepMerging) lastWasRecord = false;
      changed({ kind: "amend" });
      return true;
    },
    step(label, run) {
      if (restoring) throw new Error("can't start an undo step while undo or redo is putting a snapshot back");
      if (grouping > 0) return run();
      api.amend();
      const before = entries[index].snapshot;
      let result: ReturnType<typeof run>;
      let snapshot: string;
      grouping++;
      try {
        result = run();
        snapshot = options.capture(); // a project the step left unsaveable fails the step too
      } catch (e) {
        let unchanged = false;
        try {
          unchanged = options.capture() === before;
        } catch {
          // can't even be captured: put it back
        }
        if (!unchanged) {
          restoring = true;
          try {
            options.restore(before);
          } finally {
            restoring = false;
          }
        }
        throw e;
      } finally {
        grouping--;
      }
      if (snapshot === before) return result;
      entries.length = index + 1;
      entries.push(entry(snapshot, label, undefined, now()));
      index++;
      if (entries.length > limit + 1) {
        dropEntry(0);
        index--;
      }
      lastWasRecord = false;
      changed({ kind: "record", label, merged: false });
      return result;
    },
    fence() {
      const mine = { floor: entries[index].id, outside: new Set(entries.slice(index + 1).map((e) => e.id)) };
      fenced = mine;
      lastWasRecord = false;
      changed({ kind: "fence" });
      return () => {
        if (fenced !== mine) return; // replaced, or ended by reset or load
        fenced = null;
        changed({ kind: "fence" });
      };
    },
    restoring: () => restoring,
    lastChange: () => last,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hold(work, unrecorded = false) {
      keepHeld(work, unrecorded);
      return presses.work(work);
    },
    waitingToRecord: () => unrecordedHeld.size > 0,
    onBusy(listener) {
      busyListeners.add(listener);
      return () => busyListeners.delete(listener);
    },
    callOff() {
      calledOff++;
      calledOffAt = entries[index];
    },
    callsOff: () => calledOff,
    calledOffHere: () => calledOffAt !== null && calledOffAt === entries[index],
    present: () => entries[index],
    amendStep(step, rewrite) {
      if (restoring || grouping > 0) return false;
      const at = entries.indexOf(step as Entry);
      if (at < 0) return false;
      const snapshot = rewrite(entries[at].snapshot);
      if (snapshot === null || snapshot === entries[at].snapshot) return false;
      if (at > 0 && snapshot === entries[at - 1].snapshot) {
        dropEntry(at); // a fence's floor moves to the entry before, the same design (app-wide hunt 2026-11-14, R-4)
        if (at === index) lastWasRecord = false;
        if (at <= index) index--;
      } else entries[at] = { ...entries[at], snapshot };
      changed({ kind: "amend" });
      return true;
    },
    asking(question) {
      const end = () => {
        asked.delete(done);
        busyChanged();
      };
      const done = question.then(end, end);
      asked.add(done);
      busyChanged();
      return question;
    },
    busy: () => held.size > 0,
    // Each question is asked from inside one piece of held work, which waits on it: work runs while more is held than asks.
    // With a question up the line waits on the person too, whatever stands in it.
    working: () => held.size - (asked.size > 0 ? lineWaits : 0) > asked.size,
    async whenIdle() {
      while (held.size > 0) await Promise.all([...held]);
    },
  };
  return api;
}

/**
 * Waits until no held work runs by itself (`working`): an OK the kernel is still checking has landed in the project, or
 * was refused. Null when none runs, so a reader goes on at once. For a workspace that reads another's data: read at once,
 * the step just OK'd is missing from it (bug-reports #46). A question waiting for the person is not waited on: it may
 * be in a workspace that is off screen, where nobody can answer it.
 */
export function workLanded(history: Pick<History, "working" | "onBusy">): Promise<void> | null {
  if (!history.working()) return null;
  return new Promise((resolve) => {
    const off = history.onBusy(() => {
      if (history.working()) return;
      off();
      resolve();
    });
  });
}
