// The open project's undo steps kept in this browser (step 89): written each time the project's own save lands (and
// when the page is hidden or goes), so the steps kept are always this tab's steps over the state it stored; put back
// when the project is kept again after a reload or opened again from this browser, so the History panel and Undo carry
// on where they were. Only while the history is still as the project opened (nothing recorded yet), and only when the
// steps end at the project as it opens (`alignSteps`; `History.load` checks again): otherwise the history starts afresh.
// Three cases still fit (the third, `word` below: the page gone between a save and its steps); two of them (lost-work hunt 2026-11-12, issue #627 items 6 and 7; each emptied the History without a word):
// steps written by an older SpindleLabs, whose snapshots are brought up to date first (`upgrade`), and steps that stop
// one change short of the project because that change came back from the unsaved-changes journal (`follow`'s `left`).
// A tab whose saves are refused because another tab stored the project since writes none (save/load hunt C6: a stale
// tab's steps, written over the good tab's, left that tab with nothing to undo after its reload). A project with no
// steps kept has its first change written at once, so a reload before that change's save lands still finds them
// (#764 item 5); a fresh start with nothing changed still writes nothing.

import type { History } from "@fission/core";
import { alignSteps, extendSteps, type StepsStore } from "@fission/storage";

export interface KeptSteps {
  /**
   * From now on the history is project `id`'s: its kept steps are read and put back if they fit, then kept as it changes.
   * `left`: the project opens with a change the last visit left with before its save landed, put back from the journal,
   * so steps that end before it get it as one more step (LEFT_LABEL) instead of being dropped.
   * `storedAt`: when the state it opens with was stored. A page gone after that save landed and before its steps were
   * written left word of it (`KeptStepsOptions.word`), and its steps get the change as one more step the same way.
   */
  follow(id: string, left?: boolean, storedAt?: Date | null): void;
  /** The project's save landed: the steps changed since are written. */
  saved(): void;
  /** Writes the steps changed since the last write now (the page hidden or going), unless this tab's saves are refused. */
  flush(): void;
  /** Writes steps waiting, then stops following (before another project replaces this one and the history starts afresh). */
  stop(): void;
  /** The project followed, or null (for tests). */
  following(): string | null;
  /** Settles once the kept steps of the project followed have been read and put back or refused (for tests). */
  settled(): Promise<void>;
}

export interface KeptStepsOptions {
  now?(): number;
  /** True while this tab's saves are refused (another tab stored the project since): then no steps are written. */
  refused?(): boolean;
  /**
   * The save times of this tab's own states of the project (`Autosave.ownTimes`): steps are written only over a store
   * holding one of them, so a stale tab that has not heard of its refusal yet never replaces another tab's (#642 item 4).
   */
  ownTimes?(): readonly Date[] | undefined;
  /**
   * A kept snapshot as today's readers write it (the project read and written again): steps kept by an older
   * SpindleLabs carry its data versions, and compared as text never fitted the project as it opens. Throws for a
   * snapshot that can't be read; then the steps are not put back.
   */
  upgrade?(snapshot: string): string;
  /**
   * Where word is left, at once, that a save landed whose steps are still being written (localStorage; null: nowhere).
   * The steps go to the browser's database a moment after the save, and a page reloaded in that moment had the design
   * right and its whole undo history gone (lost-work hunt 2026-12-22, L1-8).
   */
  word?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
}

/** The word left for project `id` (`KeptStepsOptions.word`): the save time its steps are one change behind of. */
export const BEHIND_PREFIX = "spindlelabs.steps-behind.";

/** The word that the steps kept don't fit the project at all: until this tab's own are written, no change makes them fit. */
const NO_FIT = "no-fit";

/** The History's name for a change put back from the unsaved-changes journal, whose own name went with the page. */
export const LEFT_LABEL = "Change before leaving";

/** Keeps `history`'s steps in `steps`; `capture` is the project as text, the history's own capture. */
export function keptSteps(history: History, steps: StepsStore, capture: () => string, options: KeptStepsOptions = {}): KeptSteps {
  const now = options.now ?? (() => Date.now());
  const refused = options.refused ?? (() => false);
  let id: string | null = null;
  /** Reading the kept steps is done: until then nothing is written, so a fresh history never replaces them unread. */
  let ready = false;
  /** The history changed since the steps were last written. */
  let dirty = false;
  /** Counts follows and stops, so a read that answers late for a project no longer followed changes nothing. */
  let generation = 0;
  let reading: Promise<void> = Promise.resolve();

  const write = () => {
    if (id === null || !ready || !dirty || refused()) return;
    dirty = false;
    none = false;
    const own = options.ownTimes?.();
    const key = BEHIND_PREFIX + id;
    const mine = { key, word: readWord(key) === NO_FIT ? NO_FIT : own?.[0] === undefined ? null : String(own[0].getTime()) };
    if (mine.word !== null) leaveWord(key, mine.word);
    onItsWay = mine;
    void steps.write(id, history.save(), now(), own).then(() => {
      if (onItsWay === mine) onItsWay = null;
      if (mine.word !== null && readWord(key) === mine.word) leaveWord(key, null);
    });
  };
  /**
   * The steps' last write, until the browser says it is done, and the word left for it. As the page goes the steps are
   * written before the project's save, so when that save lands while they are still on their way, the word moves on to
   * its time: naming the save before, it told the next visit nothing, and a page gone just then lost its undo history
   * (30 Dec 2026).
   */
  let onItsWay: { key: string; word: string | null } | null = null;
  const landed = () => {
    if (dirty) return write();
    const own = options.ownTimes?.()?.[0];
    if (id === null || refused() || own === undefined || onItsWay?.key !== BEHIND_PREFIX + id || onItsWay.word === NO_FIT) return;
    onItsWay.word = String(own.getTime());
    leaveWord(onItsWay.key, onItsWay.word);
  };
  const readWord = (key: string): string | null => {
    try {
      return options.word?.getItem(key) ?? null;
    } catch {
      return null; // storage off
    }
  };
  const leaveWord = (key: string, value: string | null) => {
    try {
      if (value === null) options.word?.removeItem(key);
      else options.word?.setItem(key, value);
    } catch {
      // storage full or off: a page gone in that moment starts its history afresh, as before
    }
  };
  /**
   * Nothing is kept for the project followed yet (none read, none written since). Its first change is then written at
   * once, not at the save, since the page may go first and a write started as it goes may never land (#764 item 5, S-4:
   * a file opened, changed and reloaded within the second came back with nothing kept to extend, and Undo off). Later
   * changes wait for the save as before; kept steps that didn't fit are never replaced before this tab's save lands.
   */
  let none = false;
  history.onChange(() => {
    if (id !== null && ready) dirty = true;
    if (none && dirty) write();
  });

  const api: KeptSteps = {
    follow(next, left = false, storedAt = null) {
      if (id === next) return;
      api.stop();
      id = next;
      // Only for the very save it tells of: another tab's since, and the steps are not one change behind the project.
      const said = readWord(BEHIND_PREFIX + next);
      const behind = said !== NO_FIT && (left || (storedAt !== null && said === String(storedAt.getTime())));
      const mine = ++generation;
      reading = steps.read(next).then((saved) => {
        if (mine !== generation) return;
        let loaded = false;
        /** The steps put back are not the steps as kept (brought up to date, or one step longer): written again. */
        let changed = false;
        // Nothing recorded since the project opened: its kept steps go back if they end where it is now.
        if (saved !== null && history.steps().length === 1) {
          const present = capture();
          let fits = alignSteps(saved, present);
          if (fits === null) {
            let current: typeof saved | null = saved;
            if (options.upgrade) {
              try {
                const upgrade = options.upgrade;
                current = { kept: saved.kept.map((e) => ({ ...e, snapshot: upgrade(e.snapshot) })), index: saved.index };
                fits = alignSteps(current, present);
              } catch {
                current = null; // a snapshot today's readers refuse: the history starts afresh
              }
            }
            if (fits === null && behind && current !== null) fits = extendSteps(current, present, now(), LEFT_LABEL);
            changed = fits !== null;
          }
          if (fits !== null) {
            try {
              loaded = history.load(fits);
            } catch {
              // refused inside an undo step: the history goes on as it is
            }
          }
        }
        if (saved !== null && !loaded && history.steps().length === 1) leaveWord(BEHIND_PREFIX + next, NO_FIT);
        else if (loaded && said === NO_FIT) leaveWord(BEHIND_PREFIX + next, null);
        ready = true;
        // Steps that couldn't go back are replaced by this history at the next save; ones put back are already kept.
        dirty = loaded ? changed : saved !== null || history.steps().length > 1;
        none = saved === null;
        // Put back changed, they are written now: with no new change no save comes, and the steps still kept end before
        // the project, so the next visit dropped them all (bug-reports #80: reload within a second, look, reload).
        if ((loaded && changed) || (none && history.steps().length > 1)) write();
      });
    },
    saved: landed,
    flush: write,
    stop() {
      write();
      generation++;
      id = null;
      ready = false;
      dirty = false;
      none = false;
    },
    following: () => id,
    settled: () => reading,
  };
  return api;
}
