// The unsaved-changes journal (timeline bug hunt, finding 1). Autosave
// waits for a quiet moment before saving, and the store's save is
// asynchronous, so a page reloaded or closed soon after a change would
// lose it: nothing runs once the page has gone. So when the page may be
// going, autosave writes the latest state here (`leaving()` in
// autosave.ts), in the browser's localStorage, which is written before the
// call returns. Each kept project has its own entry, the exact text of its
// .spindlelabs.json file. An entry is removed once the store holds that state
// or a newer one; one still here on the next visit holds the newest state
// of its project, and `recoverUnsaved` puts it in the store before the app
// lists or opens anything.
//
// Two tabs share the journal and the store (app sweep 2026-10-28, finding
// 1): an entry left by a tab closed before its save finished could be put
// back over newer work another tab stored since. So each entry starts with
// the time it was written ("@<ms>" and a newline), the store's save time is
// when the state it holds was read (store.ts), and an entry older than the
// stored project is skipped. An entry from before entries had a time is the
// file text alone, and is put back as it always was.
//
// A stale tab's entry (real-use hunt S1): a tab hidden before its save found
// that another tab had stored newer work journals a state newer than the
// store's, yet made from an older one. So an entry also names the save time
// of the stored state it was made from ("~<ms>" after the time), and is put
// back only over that state; over any other, it is kept as a separate
// project ("<name> (from another tab)"), so neither tab's work is lost.
//
// A tab's own save landing after its page has gone (merge-queue CI, 2026-11-01): a page reloaded while "Saving…"
// journals its change, naming the state before that save, and the browser finishes the save after the page has gone,
// so the entry's base never moves on to it. So an entry also names the autosave that wrote it ("#<writer>" after the
// base), as each of its saves does in the store (store.ts): over a store whose last save is the same writer's, the
// entry goes back (or just goes, when that save is newer than it), since no other tab's work is there. And an entry
// holding exactly what the store holds just goes, whoever saved it.

import { NewerFormatError, projectFromJson, projectToJson, type DataReader, type Project } from "@fission/core";
import type { MarkStorage } from "./reopen.ts";
import { NEVER_STORED, ProjectChangedError, writerId, type ProjectStore } from "./store.ts";

/** Every entry's key starts with this, followed by the project's stored id. */
export const UNSAVED_PREFIX = "panoshape.unsaved/";

export const unsavedKey = (id: string) => UNSAVED_PREFIX + id;

/**
 * An entry written by a newer SpindleLabs (a file format this build doesn't read) is moved here, out of the way of
 * this build's autosave (which removes the entry under UNSAVED_PREFIX once it stores the project), and kept for a
 * build that reads it; every visit's recovery tries it again (real-use hunt S2).
 */
export const NEWER_PREFIX = "panoshape.unsaved-newer/";

/**
 * An entry that is a project this build's readers refuse for a reason other than "newer" (a data version it skips, a
 * reader's bug) is moved here as `<prefix><id>/<written ms>`, never deleted (issue #627 item 12): said once, out of the
 * way of this build's autosave, and tried again by every later visit, so a build that reads it puts it back.
 */
export const UNREADABLE_PREFIX = "panoshape.unsaved-unreadable/";

/**
 * Another tab's entry, moved out of the way when this tab must journal the same project (clumsy hunt 2026-11-04):
 * two tabs left straight after a change each, and the second's entry replaced the first's under the one key, so the
 * first tab's change was in no entry and no project. `asideKey` is this prefix, the writer, "/" and the project's id.
 * The next visit puts these back after the entries under UNSAVED_PREFIX, by the same rules: over the state it was
 * made from, else as a separate project "(kept copy)".
 */
export const ASIDE_PREFIX = "panoshape.unsaved-aside/";

export const asideKey = (id: string, writer: string) => `${ASIDE_PREFIX}${writer}/${id}`;

/** The project id an aside key holds an entry for, or null for a key that isn't one. */
const asideId = (key: string): string | null => {
  const slash = key.indexOf("/", ASIDE_PREFIX.length);
  return key.startsWith(ASIDE_PREFIX) && slash > ASIDE_PREFIX.length && slash < key.length - 1 ? key.slice(slash + 1) : null;
};

/** Every aside key holding an entry for project `id` (another tab's change to it). Throws as the storage does. */
export function asideKeysOf(journal: JournalStorage, id: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < journal.length; i++) {
    const k = journal.key(i);
    if (k !== null && asideId(k) === id) keys.push(k);
  }
  return keys;
}

/**
 * Before `writer` journals project `id`: an entry there written by another writer (another tab that went, or will
 * go, before its save lands) is copied to its own aside key, so the key can take `writer`'s without losing it. One with
 * no writer (journalled by an older build) goes aside under its own time. `mine` is the exact entry this tab's project
 * was opened from, if any: `writer`'s entry holds that work already, so it may be written over. Throws as the storage
 * does, so the caller writes nothing over it.
 */
export function putAsideOthers(journal: JournalStorage, id: string, writer: string, mine: string | null = null): void {
  const entry = journal.getItem(unsavedKey(id));
  if (entry == null || entry === mine) return;
  const read = readJournalEntry(entry);
  if (read.writer === writerId(writer)) return;
  journal.setItem(asideKey(id, read.writer ?? `at-${read.written?.getTime() ?? 0}`), entry);
}

/** The part of localStorage the journal uses (any of it may throw: storage off, private mode, full). */
export interface JournalStorage extends MarkStorage {
  readonly length: number;
  key(index: number): string | null;
}

/** A time an entry's head can hold: 0 to 15 digits of milliseconds (every time a Date can hold until the year 33658). */
const headTime = (d: Date | null | undefined) => (d != null && Number.isSafeInteger(d.getTime()) && d.getTime() >= 0 && d.getTime() < 1e15 ? d.getTime() : null);

/**
 * The journal entry holding `text`, the file text of the project as it was at `written`. `kept` marks one the last
 * visit's recovery couldn't store ("@<ms>!"): it is what the app opens, and no tab opened from an older state saves over it.
 * `base` is the save time of the stored state the change was made from ("~<ms>"; left out when the tab knew none):
 * the entry is put back only over that state, and kept as a separate project otherwise. `writer` names the autosave
 * writing it ("#<writer>"; left out when it isn't a `writerId`): over a store whose last save is that writer's own, the
 * entry is put back whatever its base (own-save.test.ts).
 */
export function journalEntry(text: string, written: Date, kept = false, base: Date | null = null, writer: string | null = null): string {
  const from = headTime(base);
  const by = writerId(writer);
  return `@${written.getTime()}${kept ? "!" : ""}${from === null ? "" : `~${from}`}${by === null ? "" : `#${by}`}\n${text}`;
}

/** An entry's file text, the time it was written, the save time it was made from (null for an entry without one) and its writer (left out without one). */
export function readJournalEntry(entry: string): { text: string; written: Date | null; kept: boolean; base: Date | null; writer?: string } {
  const head = /^@(\d{1,15})(!?)(?:~(\d{1,15}))?(?:#([A-Za-z0-9_-]{1,64}))?\n/.exec(entry); // 15 digits: every time a Date can hold until the year 33658
  if (!head) return { text: entry, written: null, kept: false, base: null };
  const read = { text: entry.slice(head[0].length), written: new Date(Number(head[1])), kept: head[2] === "!", base: head[3] === undefined ? null : new Date(Number(head[3])) };
  return head[4] === undefined ? read : { ...read, writer: head[4] };
}

/**
 * What changes that couldn't be stored over newer work are called when they are kept beside it as a separate project
 * (real-use hunt S1, round 2 hunt A5). "(kept copy)", not "(from another tab)": the tab that reads the name is often
 * the very tab the changes were made in (its saves refused, its edits kept on Open), where "from another tab" said
 * the opposite of what happened.
 */
export const keptCopyName = (name: string) => `${name || "Untitled"} (kept copy)`;

/**
 * The id a stale entry's kept copy is stored under: the project's id, the entry's own time (base 36) and the start of
 * its writer, so two tabs started at the same moment (a restored browser session), each reading the entry before the
 * other removed it, store one copy between them, not two (export hunt 2026-11-12, #642 item 6; it was a random id).
 */
const copyId = (id: string, written: Date | null, writer: string | undefined) => `${id}-kept-${(written?.getTime() ?? 0).toString(36)}${writer === undefined ? "" : `-${writer.slice(0, 8)}`}`;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Puts every journal entry in `store`, through `projectFromJson` as an
 * opened file would be, and removes each one stored. An entry older than
 * the project the store holds (another tab stored newer work after it was
 * written) is removed without being put back. Never throws: returns
 * a message for each entry that couldn't be put back. An entry that isn't
 * even JSON (damaged) is removed; a project this build's readers refuse is kept aside under UNREADABLE_PREFIX
 * (issue #627 item 12); either way the store keeps its project as it was; one
 * the store refuses is kept, so the next visit tries again. An entry that
 * names the stored state it was made from is put back only over that state;
 * over another (a stale tab's change) it is stored as a new project, under
 * an id from `newId` (by default one made from the entry, so two tabs recovering it at once make one copy), named
 * `keptCopyName`, and says so. `restored` hears the
 * id of each project an entry was put back into (its kept undo steps end one
 * change short of it: kept-steps.ts in the app adds that change as a step).
 */
export async function recoverUnsaved(store: ProjectStore, journal: JournalStorage | null, readers: readonly DataReader[], newId: (id: string, written: Date | null, writer: string | undefined) => string = copyId, restored: (id: string) => void = () => {}): Promise<string[]> {
  const problems: string[] = [];
  const keys: string[] = [];
  if (!journal) return problems;
  try {
    for (let i = 0; i < journal.length; i++) {
      const k = journal.key(i);
      if (k !== null && ((k.startsWith(UNSAVED_PREFIX) && k.length > UNSAVED_PREFIX.length) || (k.startsWith(NEWER_PREFIX) && k.length > NEWER_PREFIX.length) || unreadableId(k) !== null || asideId(k) !== null)) keys.push(k);
    }
    // Entries put aside go back after the others: each tab's own entry first, then the ones moved out of its way.
    keys.sort((x, y) => Number(x.startsWith(ASIDE_PREFIX)) - Number(y.startsWith(ASIDE_PREFIX)));
  } catch {
    return problems; // storage off: there is no journal to read
  }
  if (keys.length === 0) return problems;
  const modified = new Map<string, Date>();
  const writers = new Map<string, string>();
  try {
    for (const s of await store.list())
      if (!s.problem) {
        modified.set(s.id, s.modified);
        if (s.writer !== undefined) writers.set(s.id, s.writer);
      }
  } catch {
    // the store can't list: every entry is put back, as one it doesn't hold would be
  }
  for (const k of keys) {
    const unreadable = unreadableId(k);
    const held = k.startsWith(NEWER_PREFIX) || unreadable !== null; // kept aside by an earlier visit
    const aside = asideId(k);
    const id = aside ?? unreadable ?? k.slice((k.startsWith(NEWER_PREFIX) ? NEWER_PREFIX : UNSAVED_PREFIX).length);
    let text: string | null;
    try {
      text = journal.getItem(k);
    } catch (e) {
      problems.push(`unsaved changes from your last visit couldn't be read (${message(e)})`);
      continue;
    }
    if (text === null) continue; // another tab put it back meanwhile
    const raw = text;
    const entry = readJournalEntry(text);
    const holds = modified.get(id);
    // Strictly older only: written the same millisecond, no one can tell which came first, and keeping a change beats losing one.
    if (!entry.kept && entry.base === null && entry.written !== null && holds !== undefined && entry.written.getTime() < holds.getTime()) {
      remove(journal, k, raw);
      continue;
    }
    // The store's last save is this entry's own writer's, landed after the entry was written (the page went before it
    // heard): no other tab's work is there. Newer than the entry, it holds every change the entry does; otherwise the
    // entry goes back over it, as over the state it was made from.
    // A kept entry is no exception: another tab may have stored newer work since storage had no room for it
    // (bug-reports #47). One that names no state (an older build's) goes over what the store holds now, unless that is
    // newer than it: then it is kept apart, as nothing says it was made from that.
    let over = entry.base ?? (holds !== undefined && entry.written !== null && entry.written.getTime() < holds.getTime() ? NEVER_STORED : holds);
    if (entry.base !== null && holds !== undefined && entry.writer !== undefined && writers.get(id) === entry.writer) {
      if (entry.written !== null && entry.written.getTime() < holds.getTime()) {
        remove(journal, k, raw);
        restored(id); // that save was never heard of, so its undo steps weren't written: they end before it too
        continue;
      }
      over = holds;
    }
    // Never the save time it replaces: that time is how a tab knows the project changed under it.
    const when = entry.written !== null && entry.written.getTime() === holds?.getTime() ? new Date(holds.getTime() + 1) : (entry.written ?? undefined);
    text = entry.text;
    let project;
    try {
      project = projectFromJson(text, readers);
    } catch (e) {
      if (e instanceof NewerFormatError) {
        if (held || aside !== null) continue; // said when it was moved here, or put aside: still kept, silently
        try {
          // One place a project there: a second one goes under its own time, never over the first (bug-reports #72, C4-5d).
          const first = journal.getItem(NEWER_PREFIX + id);
          journal.setItem(first === null || first === raw ? NEWER_PREFIX + id : unreadableKey(journal, id, entry.written, raw), raw);
          journal.removeItem(k);
        } catch {
          // storage full or off: left where it is, which keeps it too
        }
        problems.push(`unsaved changes from your last visit were made by a newer SpindleLabs, so this one opens the project as it was last saved here; those changes are kept in this browser for the newer one (${message(e)})`);
        continue;
      }
      if (held) continue; // said when it was kept aside: still kept, silently
      // A project this build refuses (not text damaged past reading) is the person's work: kept aside for a build that
      // reads it, never deleted (issue #627 item 12). Under its own time, so a second one never replaces the first.
      if (looksLikeProject(text)) {
        try {
          journal.setItem(unreadableKey(journal, id, entry.written, raw), raw);
          journal.removeItem(k);
        } catch {
          // storage full or off: left where it is, which keeps it too
        }
        problems.push(`unsaved changes from your last visit couldn't be read, so the project is as it was last saved; they're kept in this browser in case a later SpindleLabs can read them (${message(e)})`);
        continue;
      }
      problems.push(`unsaved changes from your last visit couldn't be read, so the project is as it was last saved (${message(e)})`);
      remove(journal, k, raw);
      continue;
    }
    try {
      // The state as of when the entry was written; over the state it was made from only, when it names one.
      await store.save(id, project, when, over);
    } catch (e) {
      if (e instanceof ProjectChangedError) {
        if (await holdsExactly(store, id, project)) {
          remove(journal, k, raw); // the store holds this very state already: nothing to keep apart
          continue;
        }
        const name = keptCopyName(project.name);
        try {
          await store.save(newId(id, entry.written, entry.writer), { ...project, name }, entry.written ?? undefined, NEVER_STORED, true); // behind: the newer work still opens
        } catch (copyFailed) {
          if (copyFailed instanceof ProjectChangedError) {
            // This very entry was kept already (another tab recovering it at once, or the entry put aside meanwhile), and
            // that copy worked on or deleted since: never put back to what it was (lost-work hunt 2026-12-22, L1-2).
            remove(journal, k, raw);
            continue;
          }
          problems.push(`changes made to "${project.name}" in another tab couldn't be kept as a separate project (${message(copyFailed)}); they stay in this browser, and the next visit tries again`);
          continue;
        }
        problems.push(`changes made to "${project.name}" in another tab weren't stored before it closed, and newer work was saved since, so they're kept as a separate project, "${name}" (File > Projects in this browser opens it), and the newer work as it was`);
        remove(journal, k, raw);
        continue;
      }
      if (aside !== null) {
        // Kept where it is, out of the way of the project's own entry, and tried again next visit.
        problems.push(`changes made to "${project.name}" in another tab couldn't be stored (${message(e)}); they stay in this browser, and the next visit tries again`);
        continue;
      }
      problems.push(`unsaved changes from your last visit couldn't be stored (${message(e)}); they are shown, and kept in this browser until it has room: Save keeps them as a file`);
      try {
        // So no tab saves over them meanwhile. Only over the entry just read, or nothing: a tab still open may have
        // journalled a newer one there since. It goes on naming the state it was made from, and its writer.
        const there = journal.getItem(unsavedKey(id));
        if (there === null ? held : there === raw) {
          journal.setItem(unsavedKey(id), journalEntry(entry.text, entry.written ?? new Date(0), true, over ?? null, entry.writer ?? null));
          if (held) remove(journal, k, raw); // where keptEntry and the tabs look for it
        }
      } catch {
        // storage off or full: kept as it was
      }
      continue;
    }
    remove(journal, k, raw);
    restored(id);
  }
  return problems;
}

/**
 * Every project whose newest state only the journal holds, because recovery couldn't store it (storage full, marked
 * kept): its id, name and when it was written, newest first. A project the store never took (a file opened, or a
 * first visit, while storage was full) is in no store list, so without these it was hidden after a reload while the app
 * said its changes were "shown" (issue #627 item 5, #643 item 3). Never throws.
 */
export function heldProjects(journal: JournalStorage | null): { id: string; name: string; written: Date }[] {
  const held: { id: string; name: string; written: Date }[] = [];
  if (!journal) return held;
  try {
    for (let i = 0; i < journal.length; i++) {
      const k = journal.key(i);
      if (k === null || !k.startsWith(UNSAVED_PREFIX) || k.length === UNSAVED_PREFIX.length) continue;
      const raw = journal.getItem(k);
      if (raw === null) continue;
      const entry = readJournalEntry(raw);
      if (!entry.kept) continue;
      let name = "";
      try {
        const n = (JSON.parse(entry.text) as { name?: unknown }).name;
        if (typeof n === "string") name = n;
      } catch {
        // its name can't be read: listed as Untitled, and opening it says why it can't be
      }
      held.push({ id: k.slice(UNSAVED_PREFIX.length), name, written: entry.written ?? new Date(0) });
    }
  } catch {
    // storage off: nothing held
  }
  return held.sort((a, b) => b.written.getTime() - a.written.getTime());
}

/** Every key kept aside under UNREADABLE_PREFIX for project `id`. Never throws. */
export function unreadableKeysOf(journal: JournalStorage, id: string): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < journal.length; i++) {
      const k = journal.key(i);
      if (k !== null && unreadableId(k) === id) keys.push(k);
    }
  } catch {
    // storage off
  }
  return keys;
}

/** Where `raw`, written at `written`, is kept under UNREADABLE_PREFIX: under its time, or the first after it that no other entry has (two tabs closed together write in the same millisecond). */
function unreadableKey(journal: JournalStorage, id: string, written: Date | null, raw: string): string {
  for (let ms = written?.getTime() ?? 0; ; ms++) {
    const key = `${UNREADABLE_PREFIX}${id}/${ms}`;
    const there = journal.getItem(key);
    if (there === null || there === raw) return key;
  }
}

/** The project id of a key under UNREADABLE_PREFIX (`<prefix><id>/<ms>`), or null for any other key. */
function unreadableId(key: string): string | null {
  if (!key.startsWith(UNREADABLE_PREFIX)) return null;
  const m = /^(.+)\/\d{1,16}$/.exec(key.slice(UNREADABLE_PREFIX.length));
  return m === null ? null : m[1];
}

/** Whether `text` is at least a JSON object: a project some reader might take, not text damaged past reading. */
function looksLikeProject(text: string): boolean {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === "object" && v !== null && !Array.isArray(v);
  } catch {
    return false;
  }
}

/**
 * The file text of `id`'s entry when recovery couldn't store it (marked kept): the project's newest state, which the
 * app opens in place of the older one the store holds (real-use hunt B1), with an autosave that owns the entry
 * (`fromKept`). Null when there is no such entry, or no journal to read.
 */
export function keptEntry(journal: JournalStorage | null, id: string): string | null {
  try {
    const entry = journal?.getItem(unsavedKey(id));
    if (entry == null) return null;
    const read = readJournalEntry(entry);
    return read.kept ? read.text : null;
  } catch {
    return null;
  }
}

/** The store's project `id` is exactly `project`, compared as read (false when it can't be read). */
async function holdsExactly(store: ProjectStore, id: string, project: Project): Promise<boolean> {
  try {
    return projectToJson(await store.open(id)) === projectToJson(project);
  } catch {
    return false;
  }
}

/** Removes the entry `raw` from `key`: not one a tab still open journalled there since it was read (bug-reports #47). */
function remove(journal: JournalStorage, key: string, raw: string) {
  try {
    if (journal.getItem(key) === raw) journal.removeItem(key);
  } catch {
    // left in place: put back again next visit, which writes the same state
  }
}
