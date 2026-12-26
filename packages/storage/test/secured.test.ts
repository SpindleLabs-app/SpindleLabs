// `secured()` (lost-work hunt 2026-12-22, bug-reports #80, M7-2): with the
// browser's storage full, Open and Projects replaced a design neither the store
// nor the journal could take, without a question. The app now asks when this
// says false. By hand on a fake clock, against a plain model of the two stores.
// The browser check is storage-full.mjs's "nowhere to keep the change".

import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, type Project } from "@fission/core";
import { readJournalEntry, startAutosave, STORAGE_ANSWER_MS, unsavedKey, type JournalStorage, type ProjectStore, type Timers } from "../src/index.ts";

const settle = () => new Promise<void>((r) => setImmediate(r));
const widthOf = (p: Project) => (p.workspaces.design as { width: number }).width;

/** A tab on a stored project 40 wide, its store and journal each taking writes, refusing them ("full") or, the store, never answering ("silent"). */
function tab() {
  let now = 0;
  let next = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    setTimeout: (fn, ms) => (pending.set(++next, { at: now + ms, fn }), next),
    clearTimeout: (h) => void pending.delete(h as number),
  };
  const advance = async (ms: number) => {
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
  };
  const at = { store: "ok" as "ok" | "full" | "silent", journal: "ok" as "ok" | "full", stored: 40, tries: 0, width: 40 };
  const items = new Map<string, string>();
  const journal: JournalStorage = {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => {
      if (at.journal === "full") throw new DOMException("full", "QuotaExceededError");
      items.set(k, v);
    },
    removeItem: (k) => void items.delete(k),
  };
  const store: ProjectStore = {
    list: async () => [],
    open: async () => emptyProject(),
    remove: async () => {},
    save: async (_id, p) => {
      at.tries++;
      if (at.store === "silent") return new Promise<void>(() => {});
      if (at.store === "full") throw new DOMException("full", "QuotaExceededError");
      at.stored = widthOf(p);
    },
  };
  const project = (): Project => ({ ...emptyProject("Box"), workspaces: { design: { version: 1, width: at.width } } });
  const saver = startAutosave(store, "p", project, () => {}, { timers, journal, stored: true, now: () => new Date(1000 + now) });
  const edit = (width: number) => {
    at.width = width;
    saver.changed();
  };
  /** What `secured()` answered, or undefined while it hasn't. */
  const ask = () => {
    const answer: { is?: boolean } = {};
    void saver.secured().then((is) => (answer.is = is));
    return answer;
  };
  const journalled = () => {
    const raw = items.get(unsavedKey("p"));
    return raw === undefined ? null : widthOf(JSON.parse(readJournalEntry(raw).text) as Project);
  };
  return { at, saver, edit, ask, advance, journalled, pending: () => pending.size };
}

test("nothing changed: secured, nothing written anywhere", async () => {
  const t = tab();
  t.at.store = t.at.journal = "full";
  const answer = t.ask();
  await settle();
  assert.equal(answer.is, true);
  assert.equal(t.at.tries, 0);
});

test("a change the journal takes: secured at once, and the store isn't tried early", async () => {
  const t = tab();
  t.at.store = "full";
  t.edit(77);
  const answer = t.ask();
  await settle();
  assert.equal(answer.is, true);
  assert.equal(t.journalled(), 77);
  assert.equal(t.at.tries, 0, "left to the quiet moment, or finish()");
});

test("journal full, store well: the change is stored, then secured (no question for a change still in its quiet moment)", async () => {
  const t = tab();
  t.at.journal = "full";
  t.edit(77);
  const answer = t.ask();
  await settle();
  assert.equal(answer.is, true);
  assert.equal(t.at.stored, 77);
});

test("both full: not secured, whether the save has failed already or not yet been tried; room again, it is", async () => {
  const t = tab();
  t.at.store = t.at.journal = "full";
  t.edit(77);
  const early = t.ask();
  await settle();
  assert.equal(early.is, false, "asked within the quiet moment");
  await t.advance(2000);
  const later = t.ask();
  await settle();
  assert.equal(later.is, false, "asked once the mark says Not saved");
  assert.equal(t.at.stored, 40, "the store holds the design before the change");
  t.at.store = "ok";
  const roomy = t.ask();
  await settle();
  assert.equal(roomy.is, true);
  assert.equal(t.at.stored, 77);
});

test("the store never answers: false at STORAGE_ANSWER_MS, not before, and at once when that is known already", async () => {
  const t = tab();
  t.at.store = "silent";
  t.at.journal = "full";
  t.edit(77);
  const first = t.ask();
  await t.advance(STORAGE_ANSWER_MS * 0.9);
  assert.equal(first.is, undefined);
  await t.advance(STORAGE_ANSWER_MS * 0.2);
  assert.equal(first.is, false);
  const second = t.ask();
  await settle();
  assert.equal(second.is, false);
  assert.equal(t.pending(), 0, "no timer left behind");
});

test("a change made while a save runs is waited for too: secured only once the later one is stored", async () => {
  const t = tab();
  t.at.journal = "full";
  t.edit(50);
  const answer = t.ask(); // the save of 50 starts
  t.edit(60);
  const both = t.ask();
  await settle();
  assert.equal(t.at.stored, 60);
  assert.equal(both.is, true);
  assert.equal(answer.is, true);
});

test("a store that filled up between the two saves: the first landed, the change after it is not secured", async () => {
  const t = tab();
  t.at.journal = "full";
  t.edit(50);
  void t.ask();
  t.at.store = "full"; // the save of 50 has been taken already
  t.edit(60);
  const answer = t.ask();
  await settle();
  assert.equal(t.at.stored, 50);
  assert.equal(answer.is, false);
});

test("a stored design is secured with nothing journalled, and so is one whose saving was stopped", async () => {
  const t = tab();
  const stored = t.ask();
  await settle();
  assert.equal(stored.is, true);
  assert.equal(t.journalled(), null, "the store holds it: no entry for the next visit to put back");
  t.edit(77);
  t.saver.stop();
  const stopped = t.ask();
  await settle();
  assert.equal(stopped.is, true, "not this autosave's to keep any more");
  assert.equal(t.at.stored, 40);
});

test("saved while asked, the change's own quiet moment is over: no save is left waiting", async () => {
  const t = tab();
  t.at.journal = "full";
  t.edit(77);
  assert.equal(t.pending(), 1);
  const answer = t.ask();
  await settle();
  assert.equal(answer.is, true);
  assert.equal(t.pending(), 0);
  await t.advance(5000);
  assert.equal(t.at.tries, 1);
});
