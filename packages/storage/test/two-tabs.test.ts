// Two tabs on one project (app sweep 2026-10-28, finding 1): tab A closes
// with a change not stored yet, so `leaving()` journals it; tab B carries on
// and stores newer work. A's journal entry was put back blindly on the next
// visit, over B's newer work. Each journal entry now says when it was
// written, and the store's save time says when the state it holds was read,
// so the next visit skips (and removes) an entry older than what the store
// holds, and a tab's save removes such an entry at once. One store and one
// localStorage are shared by both tabs, as in a browser, on one fake clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectToJson, type Project } from "@fission/core";
import {
  ASIDE_PREFIX,
  asideKey,
  journalEntry,
  memoryKeyValue,
  readJournalEntry,
  projectStore,
  putAsideOthers,
  recoverUnsaved,
  startAutosave,
  unsavedKey,
  type JournalStorage,
  type ProjectStore,
  type Timers,
} from "../src/index.ts";

const part = (width: number): Project => ({ ...emptyProject("Box"), workspaces: { design: { version: 1, width } } });
const widthOf = (p: Project) => (p.workspaces.design as { width: number }).width;
const settle = () => new Promise<void>((r) => setImmediate(r));

/** One clock for both tabs and the store: timers run, and `now()` moves, only when the test moves time on. */
function fakeClock() {
  let t = 0;
  let next = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    setTimeout: (fn, ms) => (pending.set(++next, { at: t + ms, fn }), next),
    clearTimeout: (h) => void pending.delete(h as number),
  };
  async function advance(ms: number) {
    const end = t + ms;
    for (;;) {
      const due = [...pending.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      pending.delete(due[0]);
      t = due[1].at;
      due[1].fn();
      await settle();
    }
    t = end;
    await settle();
  }
  return { timers, advance, now: () => new Date(t) };
}

function fakeStorage() {
  const items = new Map<string, string>();
  const s: JournalStorage & { items: Map<string, string> } = {
    items,
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
  return s;
}

/** A tab that closes: its store's saves never finish (the page has gone before they could). */
const closing = (store: ProjectStore): ProjectStore => ({ ...store, save: () => new Promise<void>(() => {}) });

test("a tab closed mid-save doesn't put its older change back over another tab's newer stored work (worked by hand)", async () => {
  // Stored at width 40 at t = 0. Both tabs open it. A changes it to 45 at
  // t = 0 and is closed at t = 100: leaving() journals 45 written at 100,
  // and A's save never finishes. B changes it to 70 at t = 200; its save
  // reads the project at t = 1200 (the quiet second later) and stores 70,
  // save time 1200. The entry (100) is older than the store's state (1200),
  // so B's save removes it, and a next visit that still found it would skip
  // it: the store reads 70, the newer work, not 45.
  const clock = fakeClock();
  const kv = memoryKeyValue();
  const store = projectStore(kv, [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(40);
  let b = part(40);
  const tabA = startAutosave(closing(store), "p", () => a, () => {}, { timers: clock.timers, journal, stored: true, now: clock.now });
  const tabB = startAutosave(store, "p", () => b, () => {}, { timers: clock.timers, journal, stored: true, now: clock.now });
  a = part(45);
  tabA.changed();
  await clock.advance(100);
  assert.equal(tabA.leaving(), true);
  const entry = journal.items.get(unsavedKey("p"))!;
  assert.ok(entry.endsWith(projectToJson(part(45))), "A's change journalled");
  await clock.advance(100);
  b = part(70);
  tabB.changed();
  await clock.advance(1000);
  assert.equal(widthOf(await store.open("p")), 70, "B stored 70");
  assert.equal(journal.items.has(unsavedKey("p")), false, "B's save removed the older entry");

  // The entry still there on the next visit (B's save couldn't remove it): skipped and removed.
  journal.setItem(unsavedKey("p"), entry);
  const problems = await recoverUnsaved(store, journal, []);
  assert.deepEqual(problems, []);
  assert.equal(widthOf(await store.open("p")), 70, "the newer stored work is kept");
  assert.equal(journal.items.has(unsavedKey("p")), false, "the older entry is removed");
});

test("an entry newer than the store, or written the same millisecond, is still put back", async () => {
  // Stored 40 at t = 500. An entry written at 501 (newer) is put back; so is
  // one written at 500 exactly, as no one can tell which came first and
  // keeping a change beats losing one. An entry from before entries had times
  // (the file text alone) is put back too, as it always was.
  for (const [entry, want] of [
    [`@501\n${projectToJson(part(45))}`, 45],
    [`@500\n${projectToJson(part(46))}`, 46],
    [projectToJson(part(47)), 47],
    [`@499\n${projectToJson(part(48))}`, 40],
  ] as const) {
    let t = 0;
    const store = projectStore(memoryKeyValue(), [], () => new Date(t));
    t = 500;
    await store.save("p", part(40));
    const journal = fakeStorage();
    journal.setItem(unsavedKey("p"), entry);
    assert.deepEqual(await recoverUnsaved(store, journal, []), []);
    assert.equal(widthOf(await store.open("p")), want, entry.slice(0, 5));
    assert.equal(journal.items.size, 0);
  }
});

test("a save's time is when its state was read, so a slow save of an older state doesn't hide a newer entry", async () => {
  // Stored 10. A change to 20; its save reads the project at t = 1000 and
  // takes until t = 3000. A change to 30 at t = 1500, and the page goes at
  // t = 2000: 30 journalled at 2000. The store's state is as of 1000 (when
  // 20 was read), older than the entry, so the next visit puts 30 back. Had
  // the save time been when the save finished (3000), 30 would be skipped.
  const clock = fakeClock();
  const kv = memoryKeyValue();
  let slow = false;
  let release = () => {};
  // IndexedDB's writes take time: while `slow`, each write waits for `release()`.
  const slowKv = { ...kv, set: (k: string, v: string) => (slow ? new Promise<void>((r) => (release = () => void kv.set(k, v).then(r))) : kv.set(k, v)) };
  const inner = projectStore(slowKv, [], clock.now);
  await inner.save("p", part(10));
  slow = true;
  const journal = fakeStorage();
  let project = part(10);
  const tab = startAutosave(inner, "p", () => project, () => {}, { timers: clock.timers, journal, stored: true, now: clock.now });
  project = part(20);
  tab.changed();
  await clock.advance(1500);
  project = part(30);
  tab.changed();
  await clock.advance(500);
  tab.leaving();
  await clock.advance(1000);
  release(); // the project's text written at t = 3000
  await settle();
  release(); // and its summary
  await settle();
  slow = false;
  assert.deepEqual(await recoverUnsaved(inner, journal, []), []);
  assert.equal(widthOf(await inner.open("p")), 30);
});

test("a save time that isn't a time is refused before anything is written", async () => {
  // The save time is what journal entries are compared with: an invalid one
  // would compare false both ways, so it is refused, and the store keeps 40.
  const store = projectStore(memoryKeyValue(), []);
  await store.save("p", part(40));
  await assert.rejects(store.save("p", part(41), new Date(NaN)), /a stored project needs a valid save time/);
  assert.equal(widthOf(await store.open("p")), 40);
});

// Finding 2: two tabs both open on one project. Each tab knows the save
// time of the stored project it last read or wrote; a save is refused when
// the store's has changed since (another tab saved), so a stale tab never
// silently overwrites another tab's saved edit, and it says so.

test("a stale tab's save is refused, and says so, instead of overwriting another tab's saved edit (worked by hand)", async () => {
  // Stored 40 at t = 0; both tabs open it, knowing save time 0. A changes it
  // to 45 at t = 0; its save at t = 1000 finds save time 0 as expected and
  // stores 45 (save time 1000). B, still showing 40, changes it to 25 at
  // t = 1100; its save at t = 2100 expects save time 0 but finds 1000, so
  // it is refused: the store keeps 45 and B says another tab changed it.
  // A's next change still saves (it expects 1000, finds 1000). B leaving
  // journals 26 naming save time 0, the state it was made from, so a next
  // visit keeps it apart as "(kept copy)", never over A's work, and the page
  // need not ask (save/load hunt C1: before, B kept nothing and asked, and a
  // reload, which B's own words ask for, lost its edit).
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(40);
  let b = part(40);
  const bSaid: string[] = [];
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(store, "p", () => a, () => {}, opts);
  const tabB = startAutosave(store, "p", () => b, (s) => bSaid.push(s.state === "error" ? s.message : s.state), opts);
  a = part(45);
  tabA.changed();
  await clock.advance(1100);
  assert.equal(widthOf(await store.open("p")), 45);
  b = part(25);
  tabB.changed();
  await clock.advance(1000);
  assert.equal(widthOf(await store.open("p")), 45, "B didn't overwrite A's saved edit");
  assert.equal(bSaid.at(-1), "This project was changed in another tab. Reload to see the newer version.");
  b = part(26);
  tabB.changed();
  await clock.advance(1000);
  assert.equal(widthOf(await store.open("p")), 45, "nor with its next change");
  assert.equal(tabB.leaving(), true, "B's change is kept, so B needn't ask (C1)");
  const kept = readJournalEntry(journal.items.get(unsavedKey("p"))!);
  assert.deepEqual([widthOf(JSON.parse(kept.text)), kept.base?.getTime()], [26, 0], "journalled naming the stale state, so it is never put back over A's");
  a = part(50);
  tabA.changed();
  await clock.advance(1000);
  assert.equal(widthOf(await store.open("p")), 50, "A carries on saving");
});

test("a save expecting a save time is refused when the store's differs by a millisecond either way", async () => {
  // Stored 40 at t = 1000. Expecting 999 or 1001 is refused and the store keeps 40; expecting 1000 stores 41.
  let t = 1000;
  const store = projectStore(memoryKeyValue(), [], () => new Date(t));
  await store.save("p", part(40));
  t = 2000;
  for (const expect of [999, 1001]) {
    await assert.rejects(store.save("p", part(41), undefined, new Date(expect)), /changed in another tab/);
    assert.equal(widthOf(await store.open("p")), 40);
  }
  await store.save("p", part(41), undefined, new Date(1000));
  assert.equal(widthOf(await store.open("p")), 41);
});

test("a stale tab finishing (another project opened) keeps its change as a separate project, not over the other tab's work", async () => {
  // Stored 40 at t = 0, both tabs knowing save time 0. A stores 45 at t = 1000. B changes to 25 at t = 1100 and opens
  // another project at once (finish): 25 is journalled, then its save after the flight expects 0, finds 1000 and is
  // refused. Before round 2 hunt A5 the entry just went, and 25 with it; now 25 is stored as "Box (kept copy)",
  // behind A's work, and then the entry goes: a next visit reads 45, A's work, and the copy is there for the list.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(40);
  let b = part(40);
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(store, "p", () => a, () => {}, opts);
  const tabB = startAutosave(store, "p", () => b, () => {}, { ...opts, newId: () => "copy-1" });
  a = part(45);
  tabA.changed();
  await clock.advance(1100);
  b = part(25);
  tabB.changed();
  assert.equal(tabB.finish(), null, "the refusal is found only by finish's own save");
  await settle();
  await settle();
  await settle();
  assert.equal(journal.items.size, 0);
  assert.deepEqual(await recoverUnsaved(store, journal, []), []);
  assert.equal(widthOf(await store.open("p")), 45);
  assert.equal(widthOf(await store.open("copy-1")), 25, "B's change kept");
  assert.equal((await store.open("copy-1")).name, "Box (kept copy)");
  assert.equal((await store.list())[0].id, "p", "A's work is still what a visit opens");
});

test("a tab whose saves are refused, finished (Open), keeps its unstored change as a separate project and names it (round 2 hunt A5)", async () => {
  // Stored 40 at t = 0, both tabs knowing save time 0. A stores 50 at t = 1000. B changes to 60 at t = 1100; its save
  // at t = 2100 is refused ("changed in another tab"). B then opens a file (finish at t = 2200): its 60 was dropped
  // without a word. Now finish stores 60 at once as "Box (kept copy)", behind A's 50, and says that name.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(40);
  let b = part(40);
  const bSaid: string[] = [];
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(store, "p", () => a, () => {}, opts);
  const tabB = startAutosave(store, "p", () => b, (s) => bSaid.push(s.state === "error" ? s.message : s.state), { ...opts, newId: () => "copy-1" });
  a = part(50);
  tabA.changed();
  await clock.advance(1100);
  b = part(60);
  tabB.changed();
  await clock.advance(1100);
  assert.equal(bSaid.at(-1), "This project was changed in another tab. Reload to see the newer version.");
  assert.equal(tabB.finish(), "Box (kept copy)");
  await settle();
  assert.equal(widthOf(await store.open("p")), 50, "A's work as it was");
  assert.equal(widthOf(await store.open("copy-1")), 60, "B's refused change kept");
  assert.equal((await store.open("copy-1")).name, "Box (kept copy)");
  assert.equal((await store.list())[0].id, "p", "kept behind: A's work is still what a visit opens");
  assert.equal(journal.items.size, 0, "nothing left to be put back over A's work");
});

// Real-use hunt S1 / B1b (2026-11-01): tab B, stale, journals its change when its page is hidden, before its save
// finds that tab A stored newer work. The entry was newer than the store's state, so the next visit put B's stale
// state back over A's saved edit. Each entry now also names the stored state it was made from (the save time the
// tab expected); recovery puts it back only over that state, and otherwise keeps it as a separate project.

test("a stale tab hidden before its save is refused: the next visit keeps A's work and B's as a separate project (worked by hand)", async () => {
  // Stored 40 at t = 0, both tabs expecting save time 0. A changes to 45; its save at t = 1000 stores 45 (save time
  // 1000). B, still on 40, changes to 25 at t = 1100 and is hidden at t = 1300: leaving() journals 25, written at
  // 1300 (newer than 1000) but made from the state saved at 0. Its save expects 0, finds 1000 and is refused. Next
  // visit: the store's 1000 is not the entry's 0, so 25 must not go over 45: "p" keeps 45, and 25 is kept as a new
  // project "Box (kept copy)", with a message naming it, and the entry goes.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(40);
  let b = part(40);
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(store, "p", () => a, () => {}, opts);
  const tabB = startAutosave(store, "p", () => b, () => {}, opts);
  a = part(45);
  tabA.changed();
  await clock.advance(1100);
  b = part(25);
  tabB.changed();
  await clock.advance(200);
  assert.equal(tabB.leaving(), true, "B didn't know yet, so it journalled its change");
  await settle();
  await settle();
  assert.equal(widthOf(await store.open("p")), 45, "B's save was refused");
  const problems = await recoverUnsaved(store, journal, [], () => "copy-1");
  assert.equal(widthOf(await store.open("p")), 45, "A's saved edit is not overwritten");
  assert.equal(widthOf(await store.open("copy-1")), 25, "B's change is kept as a separate project");
  assert.equal((await store.open("copy-1")).name, "Box (kept copy)");
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /"Box \(kept copy\)"/);
  assert.equal(journal.items.size, 0, "the entry goes once its copy is stored");
  // The project the user last saw stored opens next, not the copy: the copy is listed behind every other project.
  assert.deepEqual((await store.list()).map((x) => x.id), ["p", "copy-1"]);
  await store.save("q", part(1));
  assert.deepEqual((await store.list()).map((x) => x.id), ["q", "p", "copy-1"], "and stays behind later saves");
});

test("A saving again later doesn't silently remove the stale tab's entry: it still becomes a separate project", async () => {
  // As above, then A changes to 50 at t = 1400 and stores it at t = 2400. B's entry (written 1300) is older than that,
  // which used to let A's save remove it; but it was made from save time 0, not the 1000 A's save replaced, so it is
  // a change A never saw, and it is left for the next visit, which keeps it as a copy.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(40);
  let b = part(40);
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(store, "p", () => a, () => {}, opts);
  const tabB = startAutosave(store, "p", () => b, () => {}, opts);
  a = part(45);
  tabA.changed();
  await clock.advance(1100);
  b = part(25);
  tabB.changed();
  await clock.advance(200);
  tabB.leaving();
  await clock.advance(100);
  a = part(50);
  tabA.changed();
  await clock.advance(1000);
  assert.equal(widthOf(await store.open("p")), 50);
  assert.equal(journal.items.size, 1, "B's entry is still here");
  await recoverUnsaved(store, journal, [], () => "copy-1");
  assert.equal(widthOf(await store.open("p")), 50);
  assert.equal(widthOf(await store.open("copy-1")), 25);
});

test("a tab's entry written while its own save was in flight is still put back over that save, not copied", async () => {
  // One tab. Stored 40 at t = 0 (expected 0). It changes to 45; its save starts at t = 1000 and lands only later. At
  // t = 1100 it changes to 46 and is hidden: 46 is journalled, made from save time 0 as the tab knew it then. The
  // save of 45 lands (save time 1000) and the page dies before 46 is stored. The store's 1000 is this tab's own
  // save, so the entry's base moved with it: the next visit puts 46 back over 45, with no copy.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let land: () => void = () => {};
  let calls = 0;
  const slow: ProjectStore = {
    ...store,
    save: (...args) => {
      calls++;
      if (calls > 1) return new Promise<void>(() => {}); // the page has gone
      return new Promise<void>((done) => (land = () => void store.save(...args).then(done)));
    },
  };
  let p = part(40);
  const tab = startAutosave(slow, "p", () => p, () => {}, { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now });
  p = part(45);
  tab.changed();
  await clock.advance(1100);
  p = part(46);
  tab.changed();
  assert.equal(tab.leaving(), true);
  land();
  await settle();
  await settle();
  await settle();
  assert.equal(widthOf(await store.open("p")), 45, "the first save landed");
  assert.deepEqual(await recoverUnsaved(store, journal, [], () => "copy-1"), []);
  assert.equal(widthOf(await store.open("p")), 46, "put back over its own save");
  assert.equal((await store.list()).length, 1, "no copy");
});

test("an entry names the save time it was made from after its own time; one that can't be written is left out (worked by hand)", () => {
  // Written at 1300 from the state saved at 0: "@1300~0", then the text. Kept and made from 5000: "@7!~5000". A base
  // before 1970 (-1 ms) or past 15 digits can't be read back, so it is left out rather than spoil the entry.
  assert.equal(journalEntry("X", new Date(1300), false, new Date(0)), "@1300~0\nX");
  assert.equal(journalEntry("X", new Date(7), true, new Date(5000)), "@7!~5000\nX");
  assert.equal(journalEntry("X", new Date(7), false, new Date(-1)), "@7\nX");
  assert.equal(journalEntry("X", new Date(7), false, new Date(1e15)), "@7\nX");
  assert.equal(journalEntry("X", new Date(7), false, new Date(1e15 - 1)), "@7~999999999999999\nX");
  assert.deepEqual(readJournalEntry("@1300~0\nX"), { text: "X", written: new Date(1300), kept: false, base: new Date(0) });
  assert.equal(readJournalEntry("@7!~5000\nX").base?.getTime(), 5000);
  assert.equal(readJournalEntry("@7~\nX").written, null, "a ~ with no time is not a head");
});

test("a stale entry whose copy can't be stored stays in the journal, and the project keeps the newer work", async () => {
  // Stored 45 at t = 1000; the entry (25, made from save time 0) can't go over it, and the store refuses the copy
  // too (full): the entry stays for the next visit, "p" keeps 45, and the message says so.
  let t = 1000;
  const store = projectStore(memoryKeyValue(), [], () => new Date(t));
  await store.save("p", part(45));
  const journal = fakeStorage();
  journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(25)), new Date(1300), false, new Date(0)));
  const full: ProjectStore = { ...store, save: (id, ...rest) => (id === "p" ? store.save(id, ...rest) : Promise.reject(new Error("storage is full"))) };
  t = 2000;
  const problems = await recoverUnsaved(full, journal, [], () => "copy-1");
  assert.equal(widthOf(await store.open("p")), 45);
  assert.equal(journal.items.size, 1, "kept for the next visit");
  assert.match(problems[0]!, /couldn't be kept as a separate project \(storage is full\)/);
  assert.equal((await store.list()).length, 1);
});

test("an entry made from the state the store still holds is put back over it, with no copy", async () => {
  // Stored 40 at t = 500. The entry (46, written 900, made from 500) goes over it; one made from 499 or 501 would not.
  for (const [base, want, copies] of [[500, 46, 0], [499, 40, 1], [501, 40, 1]] as const) {
    let t = 500;
    const store = projectStore(memoryKeyValue(), [], () => new Date(t));
    await store.save("p", part(40));
    t = 1000;
    const journal = fakeStorage();
    journal.setItem(unsavedKey("p"), journalEntry(projectToJson(part(46)), new Date(900), false, new Date(base)));
    await recoverUnsaved(store, journal, [], () => "copy-1");
    assert.equal(widthOf(await store.open("p")), want, `made from ${base}`);
    assert.equal((await store.list()).length, 1 + copies, `made from ${base}`);
    assert.equal(journal.items.size, 0);
  }
});

/** Every stored project's width, by id, read as the next visit lists them. */
async function widths(store: ProjectStore): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const s of await store.list()) out[s.id] = widthOf(await store.open(s.id));
  return out;
}

for (const bStores of [false, true])
  test(`two tabs each leaving straight after a change keep both changes, ${bStores ? "B's save landing" : "neither save landing"} (clumsy hunt 2026-11-04, worked by hand)`, async () => {
    // Stored 40 at t = 0, both tabs expecting save time 0. A changes to 50 and is closed at t = 100: leaving()
    // journals 50 (made from 0) and A's save never lands. B changes to 33 and leaves at t = 200: it journalled 33 under
    // the same key, over A's 50, so A's change was in no entry and no project, and nothing said so. Now A's entry is
    // put aside first. Next visit: one entry goes back over the state it was made from (the store still at 0), and the
    // other, made from 0 too, finds the store moved on and is kept as "Box (kept copy)". When B's save lands
    // first, "p" holds B's 33 and A's 50 is the copy. Either way 50 and 33 are both somewhere, and one message says so.
    const clock = fakeClock();
    const store = projectStore(memoryKeyValue(), [], clock.now);
    const journal = fakeStorage();
    await store.save("p", part(40));
    let a = part(40);
    let b = part(40);
    const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
    const tabA = startAutosave(closing(store), "p", () => a, () => {}, { ...opts, writer: "tab-a" });
    const tabB = startAutosave(bStores ? store : closing(store), "p", () => b, () => {}, { ...opts, writer: "tab-b" });
    a = part(50);
    tabA.changed();
    await clock.advance(100);
    assert.equal(tabA.leaving(), true);
    b = part(33);
    tabB.changed();
    await clock.advance(100);
    assert.equal(tabB.leaving(), true);
    await clock.advance(2000);
    assert.equal(widthOf(await store.open("p")), bStores ? 33 : 40);
    const problems = await recoverUnsaved(store, journal, [], () => "copy-1");
    const kept = await widths(store);
    assert.deepEqual(Object.values(kept).sort((x, y) => x - y), [33, 50], `both changes kept: ${JSON.stringify(kept)}`);
    if (bStores) assert.deepEqual(kept, { p: 33, "copy-1": 50 }, "B's stored work stays the project; A's is the copy");
    assert.equal((await store.open("copy-1")).name, "Box (kept copy)");
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /"Box \(kept copy\)"/);
    assert.equal(journal.items.size, 0, "nothing left in the journal");
  });

test("a tab's leaving after its own earlier entry writes over its own, putting nothing aside (clumsy hunt 2026-11-04)", async () => {
  // One tab, two leavings (hidden, shown, changed, hidden again): the second entry replaces its own first. Nothing is
  // put aside, so the next visit puts back 60 alone, with no copy and no message.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let a = part(50);
  const tab = startAutosave(closing(store), "p", () => a, () => {}, { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now, writer: "tab-a" });
  tab.changed();
  await clock.advance(100);
  assert.equal(tab.leaving(), true);
  a = part(60);
  tab.changed();
  await clock.advance(100);
  assert.equal(tab.leaving(), true);
  assert.deepEqual([...journal.items.keys()], [unsavedKey("p")]);
  assert.deepEqual(await recoverUnsaved(store, journal, [], () => "copy-1"), []);
  assert.deepEqual(await widths(store), { p: 60 });
});

test("a tab whose entry was put aside takes it away once its own save lands, leaving the other tab's entry (clumsy hunt 2026-11-04)", async () => {
  // A changes to 50 and is hidden at t = 100: 50 journalled, A's save held back. B changes to 33 and is hidden at
  // t = 200: A's entry goes aside, B's takes the key. Then A's save lands: the store holds A's 50, so A's aside entry
  // is not needed and goes; the key holds B's 33, which A must leave. B's save, made from 0, is refused (the store moved
  // on), so the next visit keeps B's 33 as the copy and "p" stays A's 50: both kept, nothing left over.
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const held: ProjectStore = { ...store, save: async (...args) => (await gate, store.save(...args)) };
  let a = part(40);
  let b = part(40);
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(held, "p", () => a, () => {}, { ...opts, writer: "tab-a" });
  const tabB = startAutosave(closing(store), "p", () => b, () => {}, { ...opts, writer: "tab-b" });
  a = part(50);
  tabA.changed();
  await clock.advance(100);
  assert.equal(tabA.leaving(), true);
  b = part(33);
  tabB.changed();
  await clock.advance(100);
  assert.equal(tabB.leaving(), true);
  assert.deepEqual([...journal.items.keys()].sort(), [asideKey("p", "tab-a"), unsavedKey("p")]);
  assert.equal(readJournalEntry(journal.items.get(asideKey("p", "tab-a"))!).writer, "tab-a", "A's entry, as it was");
  release();
  await clock.advance(100);
  assert.equal(widthOf(await store.open("p")), 50, "A's save landed");
  assert.deepEqual([...journal.items.keys()], [unsavedKey("p")], "A's aside entry went; B's stays");
  assert.equal(readJournalEntry(journal.items.get(unsavedKey("p"))!).writer, "tab-b");
  const problems = await recoverUnsaved(store, journal, [], () => "copy-1");
  assert.deepEqual(await widths(store), { p: 50, "copy-1": 33 });
  assert.equal(problems.length, 1);
  assert.equal(journal.items.size, 0);
});

test("only keys with a writer and an id after the aside prefix are entries; one with no writer goes aside under its own time", async () => {
  const store = projectStore(memoryKeyValue(), [], () => new Date(0));
  const journal = fakeStorage();
  const entry = journalEntry(projectToJson(part(45)), new Date(5));
  for (const k of [ASIDE_PREFIX, `${ASIDE_PREFIX}w`, `${ASIDE_PREFIX}w/`, `${ASIDE_PREFIX}/p`]) journal.setItem(k, entry);
  assert.deepEqual(await recoverUnsaved(store, journal, []), []);
  assert.equal(journal.items.size, 4, "none read, none removed");
  assert.deepEqual(await store.list(), []);
  // An entry with no writer is an older build's (this one names every entry's). It was left for its owner to write over,
  // but every tab opened from it was one (bug-reports #47): now it goes aside, and comes back only over the state it was
  // made from. The tab opened from that very entry writes over it, holding its work (the full-disk browser check,
  // leave-save.mjs).
  const kept = fakeStorage();
  kept.setItem(unsavedKey("p"), journalEntry(projectToJson(part(45)), new Date(5), true));
  const raw = kept.items.get(unsavedKey("p"))!;
  putAsideOthers(kept, "p", "tab-b", raw);
  assert.deepEqual([...kept.items.keys()], [unsavedKey("p")], "its own: nothing goes aside");
  putAsideOthers(kept, "p", "tab-b");
  assert.deepEqual([...kept.items], [[unsavedKey("p"), raw], [`${ASIDE_PREFIX}at-5/p`, raw]]);
  // Its own entry stays where it is.
  const own = fakeStorage();
  own.setItem(unsavedKey("p"), journalEntry(projectToJson(part(45)), new Date(5), false, null, "tab-b"));
  putAsideOthers(own, "p", "tab-b");
  assert.deepEqual([...own.items.keys()], [unsavedKey("p")]);
});

test("an aside entry the store refuses stays aside, says so, and never replaces the project's own entry", async () => {
  const kv = memoryKeyValue();
  const store = projectStore(kv, [], () => new Date(0));
  const full: ProjectStore = { ...store, save: async () => Promise.reject(new Error("quota exceeded")) };
  const journal = fakeStorage();
  const theirs = journalEntry(projectToJson(part(45)), new Date(5), false, null, "tab-a");
  journal.setItem(asideKey("p", "tab-a"), theirs);
  const problems = await recoverUnsaved(full, journal, []);
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /^changes made to "Box" in another tab couldn't be stored \(quota exceeded\)/);
  assert.deepEqual([...journal.items.entries()], [[asideKey("p", "tab-a"), theirs]]);
});

test("a tab's save landing while its entry is aside names that save in its own entry, never in the other tab's", async () => {
  // A changes to 50; its save reads it at t = 1000 and is held back. A changes to 60 and is hidden at t = 1100: 60
  // journalled, made from 0. B changes to 33 and is hidden at t = 1200: A's entry goes aside. A's save of 50 lands:
  // A's entry (60) is newer, so it stays, now made from that save (1000); B's entry still names 0, the state B had.
  // A's save of 60 then never lands (the page went).
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), [], clock.now);
  const journal = fakeStorage();
  await store.save("p", part(40));
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let saves = 0;
  // The first save is held back until released; any after it (A's 60) never lands, as the page has gone.
  const held: ProjectStore = { ...store, save: async (...args) => (++saves === 1 ? (await gate, store.save(...args)) : new Promise<void>(() => {})) };
  let a = part(40);
  let b = part(40);
  const opts = { timers: clock.timers, journal, stored: true, storedAt: new Date(0), now: clock.now };
  const tabA = startAutosave(held, "p", () => a, () => {}, { ...opts, writer: "tab-a" });
  const tabB = startAutosave(closing(store), "p", () => b, () => {}, { ...opts, writer: "tab-b" });
  a = part(50);
  tabA.changed();
  await clock.advance(1000);
  a = part(60);
  tabA.changed();
  await clock.advance(100);
  assert.equal(tabA.leaving(), true);
  b = part(33);
  tabB.changed();
  await clock.advance(100);
  assert.equal(tabB.leaving(), true);
  release();
  await settle();
  await settle();
  assert.equal(readJournalEntry(journal.items.get(unsavedKey("p"))!).base?.getTime(), 0, "B's entry still names the state B had");
  assert.equal(readJournalEntry(journal.items.get(asideKey("p", "tab-a"))!).base?.getTime(), 1000, "A's names A's save");
});
