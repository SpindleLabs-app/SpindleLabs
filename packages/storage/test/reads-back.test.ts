// A project that wouldn't open again never replaces the stored one that does (`reads`, autosave.ts). A design could be
// saved in a state the app's own readers refuse: the mark said "Saved", and the next visit couldn't open the project at
// all (bug-reports #60). Each cause was mended where it was made; this holds for the ones not found yet: every state is
// read back before it is stored, and one that won't open is reported, kept in the journal, and stored nowhere.
//
// Here a project is a width, and the reader refuses any width over 100, as a design reader refuses a broken design.
// The browser check is e2e/reads-back.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectFromJson, projectToJson, type DataReader, type Project } from "@fission/core";
import { memoryKeyValue, projectStore, readJournalEntry, recoverUnsaved, startAutosave, UNREADABLE_PREFIX, unsavedKey, wontOpenAgain, type Autosave, type AutosaveStatus, type JournalStorage, type ProjectStore, type Timers } from "../src/index.ts";

const part = (width: number): Project => ({ ...emptyProject("Box"), workspaces: { design: { version: 1, width } } });
const widthOf = (p: Project) => (p.workspaces.design as { width: number }).width;
const settle = () => new Promise<void>((r) => setImmediate(r));

const WHY = "the box is wider than 100";
const READERS: DataReader[] = [
  {
    id: "design",
    readData(data) {
      if ((data as { width: number }).width > 100) throw new Error(WHY);
      return data;
    },
  },
];
const reads = (text: string) => projectFromJson(text, READERS);
/** What the save mark says of a width over 100: core's own words around the reader's. */
const REFUSED = { state: "error", message: wontOpenAgain(`can't open the design workspace's data: ${WHY}`) };

function fakeClock() {
  let now = 0;
  let next = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = { setTimeout: (fn, ms) => (pending.set(++next, { at: now + ms, fn }), next), clearTimeout: (h) => void pending.delete(h as number) };
  async function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      const due = [...pending.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      pending.delete(due[0]);
      now = due[1].at;
      due[1].fn();
      await settle();
    }
    now = end;
    await settle();
  }
  return { timers, advance, now: () => new Date(now), pending: () => pending.size };
}

function fakeStorage(): JournalStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

/** Project "p" stored 40 wide at t = 0 and open in a tab; `set` changes its width. */
async function opened(journal: ReturnType<typeof fakeStorage> | null = fakeStorage()) {
  const clock = fakeClock();
  const store = projectStore(memoryKeyValue(), READERS, clock.now);
  await store.save("p", part(40));
  const said: AutosaveStatus[] = [];
  let width = 40;
  const tab = startAutosave(store, "p", () => part(width), (s) => said.push(s), { timers: clock.timers, journal, reads, stored: true, storedAt: new Date(0), now: clock.now });
  const set = (w: number) => ((width = w), tab.changed());
  return { clock, store, journal, said, tab, set, stored: async () => widthOf(await store.open("p")) };
}

test("a state that wouldn't open is not stored: the last one that opens stays, and the mark says why (worked by hand)", async () => {
  // 40 stored. 100 is the widest the reader takes, so it is stored; 101 is refused, so the store still opens at 100.
  const { clock, journal, said, set, tab, stored } = await opened();
  set(100);
  await clock.advance(1000);
  assert.deepEqual(said.at(-1), { state: "saved" });
  assert.equal(await stored(), 100);
  assert.equal(tab.unopenable(), false);

  set(101);
  await clock.advance(1000);
  assert.deepEqual(said.at(-1), REFUSED);
  assert.match(REFUSED.message, /couldn't open this project again.*Undo.*Report a bug.*wider than 100/);
  assert.equal(await stored(), 100);
  assert.equal(tab.unopenable(), true);
  assert.equal(readJournalEntry(journal!.items.get(unsavedKey("p"))!).text, projectToJson(part(101)), "kept in the journal at once, not only on leaving");
  assert.equal(clock.pending(), 0, "no try again by itself: the same state would be refused again");
});

test("undone back to the stored state it is saved again, and the journal's entry goes", async () => {
  const { clock, journal, said, set, tab, stored } = await opened();
  set(101);
  await clock.advance(1000);
  set(40);
  await clock.advance(1000);
  assert.deepEqual(said.at(-1), { state: "saved" });
  assert.equal(tab.unopenable(), false);
  assert.equal(await stored(), 40);
  assert.equal(journal!.items.size, 0);
});

test("changed into another state that opens, that one is stored, and the journal's entry goes", async () => {
  const { clock, journal, said, set, tab, stored } = await opened();
  set(101);
  await clock.advance(1000);
  set(60);
  await clock.advance(1000);
  assert.deepEqual(said.at(-1), { state: "saved" });
  assert.equal(tab.unopenable(), false);
  assert.equal(await stored(), 60);
  assert.equal(journal!.items.size, 0);
});

test("leaving asks first while the project wouldn't open again, also within the quiet moment; not once it does", async () => {
  const { clock, set, tab, said } = await opened();
  set(101);
  assert.equal(tab.leaving(), false, "read back on leaving, before the quiet moment is over");
  assert.deepEqual(said.at(-1), REFUSED);
  assert.equal(tab.leaving(), false, "asked again, still so");
  set(60);
  assert.equal(tab.leaving(), true);
  await clock.advance(0);
});

test("the next visit opens the last state that opens, says so once, and keeps the other for a build that reads it", async () => {
  const { clock, store, journal, set, tab, stored } = await opened();
  set(70);
  await clock.advance(1000);
  set(101);
  tab.leaving();
  const problems = await recoverUnsaved(store, journal, READERS);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /couldn't be read, so the project is as it was last saved; they're kept in this browser/);
  assert.equal(await stored(), 70);
  const kept = [...journal!.items.entries()].filter(([k]) => k.startsWith(UNREADABLE_PREFIX));
  assert.equal(kept.length, 1);
  assert.equal(readJournalEntry(kept[0][1]).text, projectToJson(part(101)));
  assert.deepEqual(await recoverUnsaved(store, journal, READERS), [], "said once");
});

test("another project opened in its place: the state that wouldn't open is journalled, never stored, nor as a copy", async () => {
  const { store, journal, set, tab, stored } = await opened();
  set(101);
  assert.equal(tab.finish(), null, "nothing kept apart");
  assert.equal(tab.unopenable(), true, "so the page can say so");
  await tab.settled();
  assert.equal(await stored(), 40);
  assert.deepEqual((await store.list()).map((s) => s.id), ["p"]);
  assert.equal(readJournalEntry(journal!.items.get(unsavedKey("p"))!).text, projectToJson(part(101)));
});

test("finished back at the stored state within the quiet moment, nothing is said to be missing", async () => {
  const { clock, journal, set, tab, stored } = await opened();
  set(101);
  await clock.advance(1000);
  set(40);
  assert.equal(tab.finish(), null);
  assert.equal(tab.unopenable(), false);
  assert.equal(await stored(), 40);
  assert.equal(journal!.items.size, 0);
});

test("refused as another tab's: that refusal is what is said, and finishing makes no copy that can't open", async () => {
  const { clock, store, said, set, tab, stored } = await opened();
  await store.save("p", part(55), new Date(500)); // another tab
  set(60);
  await clock.advance(1000);
  const refusal = said.at(-1)!;
  assert.match((refusal as { message: string }).message, /changed in another tab/);
  set(101);
  await clock.advance(1000);
  assert.deepEqual(said.at(-1), refusal);
  assert.equal(tab.finish(), null);
  await tab.settled();
  assert.equal(await stored(), 55);
  assert.deepEqual((await store.list()).map((s) => s.id), ["p"]);
});

test("without a journal it is still refused in the same words, and leaving asks", async () => {
  const { clock, said, set, tab, stored } = await opened(null);
  set(101);
  await clock.advance(1000);
  assert.deepEqual(said.at(-1), REFUSED);
  assert.equal(tab.leaving(), false);
  assert.equal(await stored(), 40);
});

test("a state made while a save runs is read back before that save's next one", async () => {
  const clock = fakeClock();
  const real = projectStore(memoryKeyValue(), READERS, clock.now);
  const waiting: (() => void)[] = [];
  const store: ProjectStore = { ...real, save: async (...a) => (await new Promise<void>((r) => waiting.push(r)), real.save(...a)) };
  const said: AutosaveStatus[] = [];
  let width = 60;
  const tab = startAutosave(store, "p", () => part(width), (s) => said.push(s), { timers: clock.timers, journal: fakeStorage(), reads, now: clock.now });
  tab.changed();
  await clock.advance(1000); // the save of 60 waits
  width = 101;
  tab.changed();
  await clock.advance(1000); // asks for one more save after it
  waiting.shift()!();
  await settle();
  assert.deepEqual(said.at(-1), REFUSED);
  assert.equal(waiting.length, 0, "no save of 101");
  assert.equal(widthOf(await real.open("p")), 60);
});

/** A small seeded generator (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded sessions against a model: the stored project always opens, as the last state that did", async () => {
  // The model: `shown`, the width on screen, and `good`, the width the store must hold. After any quiet moment, leave or
  // finish `good` is `shown` when that opens and stays as it was when not.
  let refusals = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const rand = random(seed);
    const clock = fakeClock();
    const store = projectStore(memoryKeyValue(), READERS, clock.now);
    const journal = fakeStorage();
    await store.save("p", part(40));
    await clock.advance(1);
    let shown = 40;
    let good = 40;
    let last: AutosaveStatus = { state: "saved" };
    let tab!: Autosave;
    const open = async () => {
      const summary = (await store.list()).find((s) => s.id === "p")!;
      shown = widthOf(await store.open("p"));
      last = { state: "saved" };
      tab = startAutosave(store, "p", () => part(shown), (s) => (last = s), { timers: clock.timers, journal, reads, stored: true, storedAt: summary.modified, now: clock.now });
    };
    await open();
    for (let step = 0; step < 200; step++) {
      const where = `seed ${seed}, step ${step}`;
      const opens = () => shown <= 100;
      const dice = rand();
      if (dice < 0.6) {
        shown = 1 + Math.floor(rand() * 130);
        tab.changed();
        await clock.advance(Math.floor(rand() * 900)); // short of the quiet moment
        // Steady changes are stored every five seconds all the same (LONGEST_MS): then it is the width on screen.
        const holds = widthOf(await store.open("p"));
        if (holds !== good) assert.equal((good = holds), shown, where);
      } else if (dice < 0.8) {
        await clock.advance(1000);
        if (opens()) good = shown;
        else refusals++;
        assert.deepEqual(last, opens() ? { state: "saved" } : REFUSED, where);
        assert.equal(widthOf(await store.open("p")), good, where);
      } else {
        const leaves = dice < 0.9;
        if (leaves) assert.equal(tab.leaving(), opens(), where);
        const bad = !opens();
        if (!bad) good = shown;
        tab[leaves ? "stop" : "finish"]();
        await tab.settled();
        await settle();
        await clock.advance(1);
        const before = [...journal.items.keys()].filter((k) => k.startsWith(UNREADABLE_PREFIX)).length;
        assert.equal((await recoverUnsaved(store, journal, READERS)).length, bad ? 1 : 0, where);
        const aside = [...journal.items.entries()].filter(([k]) => k.startsWith(UNREADABLE_PREFIX));
        assert.equal(aside.length, before + (bad ? 1 : 0), where);
        if (bad) assert.ok(aside.some(([, v]) => readJournalEntry(v).text === projectToJson(part(shown))), where);
        assert.equal(journal.items.has(unsavedKey("p")), false, where);
        await open();
        assert.equal(shown, good, where);
      }
      assert.deepEqual((await store.list()).map((s) => s.id), ["p"], where);
    }
    tab.stop();
  }
  assert.ok(refusals > 100, `only ${refusals} refusals met`);
});
