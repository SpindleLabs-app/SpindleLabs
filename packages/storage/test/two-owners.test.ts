// Several tabs opened from one kept entry (bug-reports #47, 2026-12-22). A change storage had no room for is kept in
// the journal and opened from there by every tab on that project, and each tab took it for its own to store: a tab left
// behind, touched or not, put its old state over newer work another tab had saved since, and both said "Saved". Now a
// kept entry names the state it was made from and its writer, as any other does, and a first save expects nothing stored.
// The lost-work hunt's near relatives (L1-2, L1-3, L1-4, a delete racing an edit) are here too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectToJson, type Project } from "@fission/core";
import {
  asideKey,
  forget,
  journalEntry,
  keptEntry,
  listWithHeld,
  memoryKeyValue,
  projectStore,
  putAsideOthers,
  readJournalEntry,
  recoverUnsaved,
  RETRY_MS,
  startAutosave,
  unsavedKey,
  type Autosave,
  type AutosaveStatus,
  type JournalStorage,
  type KeyValue,
  type ProjectStore,
} from "../src/index.ts";

const part = (width: number, height = 20): Project => ({ ...emptyProject("Box"), workspaces: { design: { version: 1, width, height } } });
const sizeOf = (p: Project) => {
  const { width, height } = p.workspaces.design as unknown as { width: number; height: number };
  return `${width}x${height}`;
};
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise<void>((r) => setImmediate(r));
};
const FULL = "browser storage is full: can't save this project";

function fakeStorage(): JournalStorage & { items: Map<string, string>; full: boolean } {
  const items = new Map<string, string>();
  return {
    items,
    full: false,
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem(k, v) {
      if (this.full) throw new DOMException("no room", "QuotaExceededError");
      items.set(k, v);
    },
    removeItem: (k) => void items.delete(k),
  };
}

/** One browser: a clock, a store that can be full, and a journal. */
function browser(start = 1000) {
  let t = start;
  let n = 0;
  const waiting = new Map<number, { at: number; fn: () => void }>();
  const timers = {
    setTimeout: (fn: () => void, ms: number) => (waiting.set(++n, { at: t + ms, fn }), n),
    clearTimeout: (h: unknown) => void waiting.delete(h as number),
  };
  const now = () => new Date(t);
  const kv = memoryKeyValue();
  const real = projectStore(kv, [], now);
  const room = { full: false };
  const store: ProjectStore = { ...real, save: async (...a) => {
    if (room.full) throw new Error(FULL);
    return real.save(...a);
  } };
  const journal = fakeStorage();
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const due = [...waiting].filter(([, w]) => w.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      waiting.delete(due[0]);
      t = Math.max(t, due[1].at);
      due[1].fn();
      await settle();
    }
    t = end;
    await settle();
  };
  /** A tab showing `project`, as main.ts starts one: from the kept entry when there is one, else from the store. */
  const tab = async (writer: string, id = "p") => {
    const kept = keptEntry(journal, id);
    const listed = (await store.list()).find((s) => s.id === id);
    const state = { project: kept === null ? await store.open(id) : (JSON.parse(kept) as Project), said: [] as string[] };
    const autosave = startAutosave(store, id, () => state.project, (s: AutosaveStatus) => state.said.push(s.state === "error" ? s.message : s.state), {
      timers, journal, now, writer, stored: kept === null, storedAt: listed?.modified ?? null, fromKept: kept !== null, newId: () => `apart-${writer}`,
    });
    return {
      autosave,
      said: () => state.said.at(-1),
      shows: () => sizeOf(state.project),
      edit(p: Project) {
        state.project = p;
        autosave.changed();
      },
    };
  };
  const visit = () => recoverUnsaved(store, journal, []);
  const all = async () => {
    const out: Record<string, string> = {};
    for (const s of await real.list()) out[s.id] = sizeOf(await real.open(s.id));
    return out;
  };
  return { kv, store, real, journal, room, now, advance, tab, visit, all, timers };
}

/** A new design 50 wide whose first save had no room, the page reloaded: the journal alone holds it. */
async function neverStored() {
  const b = browser();
  b.room.full = true;
  const project = part(50);
  const first = startAutosave(b.store, "p", () => project, () => {}, { timers: b.timers, journal: b.journal, now: b.now, writer: "first" });
  first.changed();
  await b.advance(1000);
  assert.equal(first.leaving(), true);
  first.stop();
  await b.visit();
  return b;
}
const CHANGED = /^This project was changed in another tab/;

test("#47: a tab left behind on a design storage had no room for never puts it back over another tab's saved work (worked by hand)", async () => {
  // Never stored, 50x20 in the journal, opened in tabs 1 and 2. Room is made; tab 1 types width 60 and says Saved. Tab
  // 2, whose own try was refused before, tries again by itself within RETRY_MS[0] = 10 s: it must be refused. The store
  // holds 60x20 for good, and as tab 2 changed nothing there is nothing to keep apart: one project, an empty journal.
  const b = await neverStored();
  const one = await b.tab("one");
  const two = await b.tab("two");
  assert.deepEqual([one.shows(), two.shows()], ["50x20", "50x20"]);
  two.edit(part(50)); // the history started afresh: a change that changes nothing, as the app's reset makes
  await b.advance(1000);
  assert.equal(two.said()!.startsWith(FULL), true);
  b.room.full = false;
  one.edit(part(60));
  await b.advance(1000);
  assert.equal(one.said(), "saved");
  await b.advance(RETRY_MS[0]!);
  assert.match(two.said()!, CHANGED);
  assert.deepEqual(await b.all(), { p: "60x20" });
  assert.equal(two.autosave.leaving(), true);
  two.autosave.stop();
  assert.deepEqual(await b.visit(), []);
  assert.deepEqual([await b.all(), b.journal.items.size], [{ p: "60x20" }, 0]);
});

test("#47: the tab left behind is told when it is shown again, before it can save anything", async () => {
  const b = await neverStored();
  const one = await b.tab("one");
  const two = await b.tab("two");
  b.room.full = false;
  one.edit(part(60));
  await b.advance(1000);
  await two.autosave.check();
  assert.match(two.said()!, /^this project was changed in another tab/);
  assert.equal(two.autosave.refused(), true);
});

test("#47: a change of its own in the second tab is refused and kept apart, beside the first tab's (worked by hand)", async () => {
  // Tab 1 stores width 60; tab 2, still on 50x20, types height 25: 50x25 must not replace 60x20, and must not be lost.
  const b = await neverStored();
  const one = await b.tab("one");
  const two = await b.tab("two");
  b.room.full = false;
  one.edit(part(60));
  await b.advance(1000);
  two.edit(part(50, 25));
  await b.advance(1000);
  assert.match(two.said()!, CHANGED);
  assert.deepEqual(await b.all(), { p: "60x20" });
  assert.equal(two.autosave.finish(), "Box (kept copy)");
  await two.autosave.settled();
  assert.deepEqual(await b.all(), { p: "60x20", "apart-two": "50x25" });
  assert.equal(b.journal.items.size, 0);
});

for (const stored of [false, true])
  test(`#47: two tabs on a kept change each edit and close while storage is full; both come back (${stored ? "stored once before" : "never stored"}; worked by hand)`, async () => {
    // Tab 2 types height 33 and closes, then tab 1 types width 60 and closes, all with no room. With room, the next
    // visit stores one of them as the project and the other beside it; only one of the two came back before.
    const b = stored ? browser() : await neverStored();
    if (stored) {
      await b.real.save("p", part(40), new Date(500));
      b.journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(50)), new Date(900), false, new Date(500), "first"));
      b.room.full = true;
      await b.visit();
    }
    const one = await b.tab("one");
    const two = await b.tab("two");
    two.edit(part(50, 33));
    assert.equal(two.autosave.leaving(), true);
    two.autosave.stop();
    await b.advance(100);
    one.edit(part(60));
    assert.equal(one.autosave.leaving(), true);
    one.autosave.stop();
    assert.deepEqual([...b.journal.items.keys()].sort(), [asideKey("p", "two"), unsavedKey("p")].sort(), "one entry each: the one they were opened from is in both");
    b.room.full = false;
    await b.advance(100);
    assert.equal((await b.visit()).length, 1, "the kept copy is said");
    assert.deepEqual(Object.values(await b.all()).sort(), ["50x33", "60x20"]);
    assert.equal(b.journal.items.size, 0);
  });

test("a kept entry goes on naming the state it was made from and its writer, however often storage refuses it", async () => {
  const b = browser();
  await b.real.save("p", part(40), new Date(500));
  b.journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(50)), new Date(900), false, new Date(500), "first"));
  b.room.full = true;
  for (let i = 0; i < 2; i++) {
    await b.visit();
    const e = readJournalEntry(b.journal.items.get(unsavedKey("p"))!);
    assert.deepEqual([e.written?.getTime(), e.kept, e.base?.getTime(), e.writer], [900, true, 500, "first"]);
  }
});

test("an older build's kept entry, naming no state, goes over the state it is newer than and never over a newer one", async () => {
  // Written at 900. The store's 500 is older: put back over it. The store's 950 is newer: kept apart.
  for (const [at, want] of [[500, { p: "50x20" }], [950, { p: "40x20", copy: "50x20" }]] as const) {
    const b = browser();
    await b.real.save("p", part(40), new Date(at));
    b.journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(50)), new Date(900), true));
    await recoverUnsaved(b.store, b.journal, [], () => "copy");
    assert.deepEqual(await b.all(), want);
  }
});

test("a first save finds the project stored after all: refused, not put over it", async () => {
  const b = browser();
  const project = part(50);
  const said: string[] = [];
  const tab = startAutosave(b.store, "p", () => project, (s) => said.push(s.state === "error" ? s.message : s.state), { timers: b.timers, journal: b.journal, now: b.now });
  await b.real.save("p", part(60));
  tab.changed();
  await b.advance(1000);
  assert.match(said.at(-1)!, CHANGED);
  assert.deepEqual(await b.all(), { p: "60x20" });
});

test("a save time ahead of this clock: a change put back after a close is still seen by the tab open all along (B8-4, L5-3)", async () => {
  // Saved at 301,000 by a device five minutes ahead; the clock here says 1000. Tab A types width 60 and closes with its
  // save unfinished; its entry is stamped 301,001, one past the state it was made from. Put back under 301,000 exactly,
  // tab B, which expects 301,000, saved over it.
  const b = browser();
  await b.real.save("p", part(50), new Date(301_000));
  const a = await b.tab("a");
  const other = await b.tab("b");
  b.room.full = true;
  a.edit(part(60));
  assert.equal(a.autosave.leaving(), true);
  a.autosave.stop();
  await b.advance(10);
  b.room.full = false;
  assert.equal(readJournalEntry(b.journal.items.get(unsavedKey("p"))!).written?.getTime(), 301_001);
  await b.visit();
  other.edit(part(50, 25));
  await b.advance(1000);
  assert.match(other.said()!, CHANGED);
  assert.deepEqual(await b.all(), { p: "60x20" });
});

test("two entries of one tab never carry the same time, even with the clock standing still", async () => {
  const b = browser();
  await b.real.save("p", part(50), new Date(301_000));
  const tab = await b.tab("a");
  b.room.full = true;
  const times: number[] = [];
  for (const w of [51, 52, 53]) {
    tab.edit(part(w));
    tab.autosave.leaving();
    times.push(readJournalEntry(b.journal.items.get(unsavedKey("p"))!).written!.getTime());
  }
  assert.deepEqual(times, [301_001, 301_002, 301_003]);
  tab.autosave.stop();
});

test("L1-2: a kept copy worked on since is never put back to what it was kept as", async () => {
  // The same stale entry recovered twice (put aside by another tab while the first recovery ran).
  const b = browser();
  await b.real.save("p", part(60), new Date(800));
  const entry = journalEntry(projectToJson(part(50)), new Date(900), false, new Date(500), "stale");
  b.journal.setItem(unsavedKey("p"), entry);
  await b.visit();
  const copy = (await b.real.list()).find((s) => s.id !== "p")!;
  await b.real.save(copy.id, part(777), new Date(2000));
  b.journal.setItem(asideKey("p", "stale"), entry);
  assert.deepEqual(await b.visit(), [], "kept already: nothing new to say");
  assert.deepEqual(await b.all(), { p: "60x20", [copy.id]: "777x20" });
  assert.equal(b.journal.items.size, 0);
});

test("L1-3: a visit putting an entry back leaves the newer one a tab journals there meanwhile", async () => {
  for (const full of [false, true]) {
    const b = browser();
    await b.real.save("p", part(40), new Date(500));
    const older = journalEntry(projectToJson(part(50)), new Date(900), false, new Date(500), "tab");
    const newer = journalEntry(projectToJson(part(51)), new Date(950), false, new Date(500), "tab");
    b.journal.setItem(unsavedKey("p"), older);
    const save = b.store.save;
    b.store.save = async (...a) => {
      b.journal.setItem(unsavedKey("p"), newer); // the tab is left just now
      if (full) throw new Error(FULL);
      return save(...a);
    };
    await b.visit();
    assert.equal(b.journal.items.get(unsavedKey("p")), newer, full ? "refused" : "stored");
  }
});

test("L1-4: a refused tab's last change is journalled before Open says it is kept, so a full store doesn't lose it", async () => {
  const b = browser();
  await b.real.save("p", part(40), new Date(500));
  const tab = await b.tab("tab");
  await b.real.save("p", part(60), new Date(700)); // another tab
  tab.edit(part(41));
  await b.advance(1000);
  assert.equal(tab.autosave.refused(), true);
  b.room.full = true;
  tab.edit(part(42));
  assert.equal(tab.autosave.finish(), "Box (kept copy)"); // before the quiet moment
  await tab.autosave.settled();
  b.room.full = false;
  await b.visit();
  assert.deepEqual(Object.values(await b.all()).sort(), ["42x20", "60x20"]);
});

test("deleting a project leaves a change another tab journals while the delete runs, and takes the entries there before", async () => {
  for (const during of [false, true]) {
    const b = browser();
    await b.real.save("p", part(40), new Date(500));
    b.journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(50)), new Date(900), false, new Date(500), "a"));
    b.journal.setItem(asideKey("p", "b"), journalEntry(projectToJson(part(51)), new Date(900), false, new Date(500), "b"));
    const newer = journalEntry(projectToJson(part(52)), new Date(950), false, new Date(500), "a");
    const store: ProjectStore = { ...b.store, remove: async (id) => (await b.real.remove(id), during && b.journal.setItem(unsavedKey("p"), newer), undefined) };
    await forget(store, b.journal, "p");
    assert.deepEqual([...b.journal.items], during ? [[unsavedKey("p"), newer]] : []);
    await recoverUnsaved(b.store, b.journal, [], () => "copy");
    assert.deepEqual(await b.all(), during ? { copy: "52x20" } : {}, "never back under the deleted id");
  }
});

test("store.deleted: only a project deleted here, not one never stored or cleared with the site's data", async () => {
  const b = browser();
  await b.real.save("p", part(40));
  assert.deepEqual([await b.real.deleted("p"), await b.real.deleted("never")], [false, false]);
  await b.real.remove("p");
  assert.equal(await b.real.deleted("p"), true);
  await b.kv.delete("summary/p");
  assert.equal(await b.real.deleted("p"), false);
});

// ---- which entry is whose (found by the mutation run) ----

/** A project stored at 500 (40x20) whose newer 50x20, made from it at 900, storage has no room for. */
async function storedOnce() {
  const b = browser();
  await b.real.save("p", part(40), new Date(500));
  b.journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(50)), new Date(900), false, new Date(500), "first"));
  b.room.full = true;
  await b.visit();
  return b;
}

test("an untouched tab leaves the kept entry it was opened from exactly as it is, under its key or put aside", async () => {
  const b = await storedOnce();
  const raw = b.journal.items.get(unsavedKey("p"))!;
  const two = await b.tab("two");
  two.edit(part(50)); // nothing new
  assert.equal(two.autosave.leaving(), true);
  assert.deepEqual([...b.journal.items], [[unsavedKey("p"), raw]]);
  b.journal.removeItem(unsavedKey("p"));
  b.journal.setItem(asideKey("p", "first"), raw);
  two.edit(part(50));
  assert.equal(two.autosave.leaving(), true);
  assert.deepEqual([...b.journal.items], [[asideKey("p", "first"), raw]]);
  // Once this tab has stored that work, the entry goes from there too.
  b.room.full = false;
  await b.advance(1000);
  assert.deepEqual([await b.all(), b.journal.items.size], [{ p: "50x20" }, 0]);
});

test("an untouched tab writes its state down when the entry it was opened from is gone and nothing says where it went", async () => {
  const b = await storedOnce();
  const two = await b.tab("two");
  b.journal.items.clear();
  two.edit(part(50));
  assert.equal(two.autosave.leaving(), true);
  const e = readJournalEntry(b.journal.items.get(unsavedKey("p"))!);
  assert.deepEqual([sizeOf(JSON.parse(e.text)), e.writer, e.kept], ["50x20", "two", true]);
});

test("told it was opened from a kept entry that is gone before it looks, a tab writes its state down on leaving", async () => {
  const b = await storedOnce();
  b.journal.items.clear();
  const project = part(50);
  const tab = startAutosave(b.store, "p", () => project, () => {}, { timers: b.timers, journal: b.journal, now: b.now, storedAt: new Date(500), fromKept: true, writer: "tab" });
  tab.changed();
  assert.equal(tab.leaving(), true);
  assert.equal(sizeOf(JSON.parse(readJournalEntry(b.journal.items.get(unsavedKey("p"))!).text)), "50x20");
});

test("a tab opened from a kept entry starts, and saves, when the browser's storage can't be read any more", async () => {
  const b = await storedOnce();
  b.room.full = false;
  let project = part(50);
  const off = { ...b.journal, getItem: () => { throw new Error("storage is off"); } };
  const said: string[] = [];
  const tab = startAutosave(b.store, "p", () => project, (s) => said.push(s.state), { timers: b.timers, journal: off, now: b.now, storedAt: new Date(500), fromKept: true, writer: "tab" });
  project = part(51);
  tab.changed();
  await b.advance(1000);
  assert.deepEqual([said.at(-1), await b.all()], ["saved", { p: "51x20" }]);
});

test("an untouched tab whose design was deleted in another keeps what it shows: in the journal on leaving, as a copy on Open", async () => {
  for (const how of ["leaving", "finish", "finish finds out"] as const) {
    const b = await storedOnce();
    const two = await b.tab("two");
    b.room.full = false;
    await forget(b.store, b.journal, "p");
    if (how !== "finish finds out") await two.autosave.check();
    assert.equal(two.autosave.refused(), how !== "finish finds out");
    two.edit(part(50));
    if (how === "leaving") {
      assert.equal(two.autosave.leaving(), true);
      assert.equal(readJournalEntry(b.journal.items.get(unsavedKey("p"))!).writer, "two");
    } else {
      assert.equal(two.autosave.finish(), how === "finish" ? "Box (kept copy)" : null);
      await two.autosave.settled();
      assert.deepEqual([await b.all(), b.journal.items.size], [{ "apart-two": "50x20" }, 0]);
    }
  }
});

test("an untouched tab overtaken by another makes no copy when another project is opened in it", async () => {
  for (const told of [true, false]) {
    const b = await storedOnce();
    const one = await b.tab("one");
    const two = await b.tab("two");
    b.room.full = false;
    one.edit(part(60));
    await b.advance(1000);
    if (told) await two.autosave.check();
    assert.equal(two.autosave.refused(), told);
    two.edit(part(50));
    assert.equal(two.autosave.finish(), null);
    await two.autosave.settled();
    assert.deepEqual([await b.all(), b.journal.items.size], [{ p: "60x20" }, 0]);
  }
});

test("opened with no save time given, a kept entry's own is expected (File > Projects opens one so)", async () => {
  const b = await storedOnce();
  let project = part(50);
  const said: string[] = [];
  const tab = startAutosave(b.store, "p", () => project, (s) => said.push(s.state), { timers: b.timers, journal: b.journal, now: b.now, fromKept: true, writer: "tab" });
  b.room.full = false;
  project = part(55);
  tab.changed();
  await b.advance(1000);
  assert.deepEqual([said.at(-1), await b.all()], ["saved", { p: "55x20" }]);
});

test("a save removes no entry it doesn't hold: one naming its state or its writer stays for the next visit", async () => {
  for (const [base, writer] of [[new Date(300), null], [null, "other"]] as const) {
    const b = browser();
    await b.real.save("p", part(40), new Date(500));
    const left = journalEntry(projectToJson(part(45)), new Date(5000), false, base, writer);
    b.journal.setItem(unsavedKey("p"), left);
    const tab = await b.tab("tab");
    tab.edit(part(41));
    await b.advance(1000);
    assert.equal(tab.said(), "saved");
    assert.equal(b.journal.items.get(unsavedKey("p")), left);
  }
});

test("a tab's own entry, marked kept by another visit while it stays open, doesn't hold back its save", async () => {
  const b = browser();
  await b.real.save("p", part(40), new Date(500));
  const tab = await b.tab("tab");
  b.room.full = true;
  tab.edit(part(41));
  assert.equal(tab.autosave.leaving(), true);
  await b.advance(0);
  await b.visit();
  assert.equal(readJournalEntry(b.journal.items.get(unsavedKey("p"))!).kept, true);
  b.room.full = false;
  tab.edit(part(42));
  await b.advance(1000);
  assert.deepEqual([tab.said(), await b.all(), b.journal.items.size], ["saved", { p: "42x20" }, 0]);
});

test("a save with the clock standing at the stored time is one past it, so another tab sees it", async () => {
  const b = browser();
  await b.real.save("p", part(40), new Date(2000));
  const tab = await b.tab("tab");
  tab.edit(part(41));
  await b.advance(1000); // 1000 + the quiet second = 2000 exactly
  assert.equal((await b.real.list())[0]!.modified.getTime(), 2001);
});

test("an older build's entry stamped at the very time it was made from is put back one past it", async () => {
  const b = browser();
  await b.real.save("p", part(40), new Date(900));
  b.journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(50)), new Date(900), false, new Date(900), "old"));
  assert.deepEqual(await b.visit(), []);
  assert.deepEqual([await b.all(), (await b.real.list())[0]!.modified.getTime()], [{ p: "50x20" }, 901]);
});

test("a refused tab with no room to journal: once its copy is stored, the entry it was opened from goes too", async () => {
  const b = await storedOnce();
  const two = await b.tab("two");
  b.room.full = false;
  await b.real.save("p", part(70), new Date(950)); // not from that entry
  b.journal.full = true;
  two.edit(part(50, 25));
  await b.advance(1000);
  assert.equal(two.autosave.refused(), true);
  assert.equal(two.autosave.finish(), "Box (kept copy)");
  await two.autosave.settled();
  assert.deepEqual([await b.all(), b.journal.items.size], [{ p: "70x20", "apart-two": "50x25" }, 0]);
});

test("finish with neither store taking the change writes it over the entry it was opened from once there is room, and over no other", async () => {
  for (const other of [false, true]) {
    const b = await storedOnce();
    const two = await b.tab("two");
    two.edit(part(52));
    b.journal.full = true;
    const left = journalEntry(projectToJson(part(99)), new Date(990), false, new Date(500), "other");
    if (other) b.journal.items.set(unsavedKey("p"), left);
    two.autosave.finish();
    b.journal.full = false;
    await two.autosave.settled();
    const raw = b.journal.items.get(unsavedKey("p"))!;
    if (other) assert.equal(raw, left);
    else {
      const e = readJournalEntry(raw);
      assert.deepEqual([sizeOf(JSON.parse(e.text)), e.kept, e.base?.getTime(), e.writer], ["52x20", true, 500, "two"]);
    }
  }
});

test("a design opened with its save time unknown claims no time as its own", () => {
  const b = browser();
  const tab = startAutosave(b.store, "p", () => part(40), () => {}, { timers: b.timers, stored: true, now: b.now });
  assert.deepEqual(tab.ownTimes(), []);
});

test("check() stopped while it asks says nothing", async () => {
  const b = browser();
  await b.real.save("p", part(40), new Date(500));
  const tab = await b.tab("tab");
  await b.real.save("p", part(60), new Date(700));
  const asking = tab.autosave.check();
  tab.autosave.stop();
  await asking;
  assert.equal(tab.autosave.refused(), false);
});

test("an entry with neither time nor writer goes aside as at-0", () => {
  const { journal } = browser();
  journal.setItem(unsavedKey("p"), projectToJson(part(1)));
  putAsideOthers(journal, "p", "tab");
  assert.equal(journal.items.get(asideKey("p", "at-0")), projectToJson(part(1)));
});

// Seeded: one to three tabs on one store and journal, opened, edited, hidden, closed and killed at random while each
// of the two fills up, fails and comes back. Every edit adds its own mark to the design. The model is the promise made
// to the person: a mark a tab called Saved, or was allowed to leave with, must be in some stored project once a last
// visit with everything working has put the journal back. After the engines hunt's fuzz.ts (22 Dec 2026), which found
// #47: 216 of its 6,000 runs lost work then.

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const marksOf = (p: Project) => (p.workspaces.design as unknown as { marks: string[] }).marks;
const marked = (marks: string[]): Project => ({ ...emptyProject("P"), workspaces: { design: { version: 1, marks } } });

interface Tab {
  alive: boolean;
  killed: boolean;
  project: Project;
  mine: string[];
  autosave: Autosave;
}

/** The marks lost in one run. `wrap` plants a fault in every tab's store. */
async function run(seed: number, wrap: (s: ProjectStore) => ProjectStore = (s) => s): Promise<{ lost: string[]; refusedByFull: number; tabsAtOnce: number }> {
  const r = rng(seed);
  const pick = (n: number) => Math.floor(r() * n);
  let t = 1_000_000;
  let n = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  const wait = (ms: number) => new Promise<void>((ok) => due.set(++n, { at: t + ms, fn: ok }));
  const base = memoryKeyValue();
  const fault = { full: false, down: false };
  let refusedByFull = 0;
  const journal = fakeStorage();
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | null = null;
      for (const e of due) if (e[1].at <= end && (next === null || e[1].at < next[1].at)) next = e;
      if (next === null) break;
      due.delete(next[0]);
      t = Math.max(t, next[1].at);
      next[1].fn();
      await new Promise<void>((ok) => setImmediate(ok));
    }
    t = end;
    await new Promise<void>((ok) => setImmediate(ok));
  };
  const until = async <T>(p: Promise<T>): Promise<T> => {
    let done = false;
    p.then(() => (done = true), () => (done = true));
    while (!done) await advance(5);
    return p;
  };
  const never = new Promise<never>(() => {});
  /** The store as one tab reaches it: every answer takes a while, a killed page's writes never run, a gone page hears nothing. */
  const reach = (tab: Tab): KeyValue => {
    const slow = <A extends unknown[], T>(write: boolean, f: (...a: A) => Promise<T>) => async (...a: A): Promise<T> => {
      await wait(5 + pick(60));
      if (write && tab.killed) await never;
      if (fault.down) throw new Error("browser storage failed: x");
      const v = await f(...a);
      await wait(pick(30));
      return tab.alive ? v : never;
    };
    const refuse = () => {
      refusedByFull++;
      throw new Error(FULL);
    };
    return {
      get: slow(false, base.get),
      keys: slow(false, base.keys),
      set: slow(true, (k, v) => (fault.full ? refuse() : base.set(k, v))),
      delete: slow(true, base.delete),
      update: slow(true, (keys, change) => base.update(keys, (values) => {
        const writes = change(values);
        return fault.full && Object.values(writes).some((v) => v !== null) ? refuse() : writes;
      })),
    } as KeyValue;
  };
  const promised = new Set<string>();
  const tabs: Tab[] = [];
  let writers = 0;
  let marks = 0;
  let tabsAtOnce = 0;
  const open = async () => {
    const tab = { alive: true, killed: false, mine: [] as string[] } as unknown as Tab;
    const store = wrap(projectStore(reach(tab), [], () => new Date(t)));
    await until(recoverUnsaved(store, journal, []));
    const top = (await until(listWithHeld(store, journal)))[0];
    const id = top?.id ?? `p${++writers}`;
    const kept = top ? keptEntry(journal, id) : null;
    tab.project = !top ? marked([]) : kept === null ? await until(store.open(id)) : (JSON.parse(kept) as Project);
    tab.autosave = startAutosave(store, id, () => tab.project, (s) => tab.alive && s.state === "saved" && tab.mine.forEach((m) => promised.add(m)), {
      journal, writer: `w${++writers}`, now: () => new Date(t), newId: () => `new${++n}`,
      timers: { setTimeout: (fn, ms) => (due.set(++n, { at: t + ms, fn: () => tab.alive && fn() }), n), clearTimeout: (h) => void due.delete(h as number) },
      ...(top ? { stored: kept === null, storedAt: top.held ? null : top.modified, fromKept: kept !== null } : {}),
    });
    tabs.push(tab);
    tabsAtOnce = Math.max(tabsAtOnce, tabs.filter((x) => x.alive).length);
  };
  const leave = (tab: Tab) => tab.autosave.leaving() && tab.mine.forEach((m) => promised.add(m));
  await open();
  for (let steps = 14 + pick(16); steps > 0; steps--) {
    const live = tabs.filter((x) => x.alive);
    const tab = live[pick(live.length)];
    const k = pick(100);
    if (!tab || (k < 14 && live.length < 3)) {
      fault.down = false; // a store that can't be read opens no project at all
      await open();
    } else if (k < 56) {
      const m = `e${++marks}`;
      tab.project = marked([...marksOf(tab.project), m]);
      tab.mine.push(m);
      tab.autosave.changed();
    } else if (k < 70) leave(tab);
    else if (k < 82) {
      leave(tab);
      tab.alive = false;
      tab.killed = r() < 0.5;
    } else if (k < 86) {
      tab.alive = false;
      tab.killed = true;
    } else if (k < 90) fault.full = !fault.full;
    else if (k < 93) journal.full = !journal.full;
    else if (k < 95) fault.down = !fault.down;
    else void tab.autosave.check();
    await advance([0, 3, 40, 300, 1100, 3000, 12_000][pick(7)]!);
  }
  fault.full = fault.down = journal.full = false;
  for (const tab of tabs)
    if (tab.alive) {
      leave(tab);
      tab.alive = false;
    }
  await advance(2000);
  const last = projectStore(base, [], () => new Date(t));
  await recoverUnsaved(last, journal, []);
  const have = new Set<string>();
  for (const s of await last.list()) for (const m of marksOf(await last.open(s.id))) have.add(m);
  return { lost: [...promised].filter((m) => !have.has(m)), refusedByFull, tabsAtOnce };
}

const RUNS = 1500;
const SEED = Number(process.env.FISSION_SEED ?? 1);

test(`seeded: ${RUNS} runs of up to three tabs, storage filling and coming back, lose nothing a tab promised to keep`, async () => {
  let crowded = 0;
  for (let seed = SEED; seed < SEED + RUNS; seed++) {
    const { lost, refusedByFull, tabsAtOnce } = await run(seed);
    assert.deepEqual(lost, [], `FISSION_SEED=${seed}: marks lost`);
    if (refusedByFull > 0 && tabsAtOnce > 1) crowded++;
  }
  if (process.env.FISSION_SEED === undefined) assert.ok(crowded > RUNS / 5, `${crowded} runs had several tabs and a refused write`);
});

test("the seeded runs catch a first save that checks nothing, as it did before #47", async () => {
  const unchecked = (s: ProjectStore): ProjectStore => ({ ...s, save: (id, p, read, since, behind, writer) => s.save(id, p, read, since?.getTime() === 0 ? undefined : since, behind, writer) });
  let caught = 0;
  for (let seed = 1; seed <= RUNS && caught === 0; seed++) caught += (await run(seed, unchecked)).lost.length;
  assert.ok(caught > 0);
});
