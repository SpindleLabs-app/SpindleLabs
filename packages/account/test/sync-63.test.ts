// Lost-work hunt 2026-12-22, bug-reports #63 (L5): saves whose answers are lost, a text sent under an older save time,
// the "whose projects?" question closed unanswered, and words gone before anyone saw them. By hand, against the
// in-memory account; each failed before its fix.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AuthClient } from "../src/auth.ts";
import { designsApi, type SaveDesign } from "../src/designs.ts";
import { ARRIVED_PREFIX, AWAY_PREFIX, designSync, forgetLinks, LINKS_PREFIX, readLinks } from "../src/sync.ts";
import { fakeAccount, type FakeAccount } from "./fake-designs.ts";
import { memoryStore, seededRandom } from "./fake-service.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const T0 = Date.UTC(2026, 11, 22);

/** One browser of `user`'s. `line` says what happens to its next saves: "ok", "answer" lost (the save lands), "request" lost (it doesn't). */
function browser(acc: FakeAccount, user = "ada", store = memoryStore()) {
  const projects = new Map<string, { name: string; text: string; modified: Date }>();
  const line: { next: ("ok" | "answer" | "request")[]; before?: (d: SaveDesign) => void } = { next: [] };
  let clock = T0;
  let n = 0;
  let held = Promise.resolve();
  const real = designsApi(acc.as(user) as AuthClient);
  const offline = { kind: "failed", reason: "offline" } as const;
  const sync = designSync({
    api: {
      ...real,
      async save(d) {
        const how = line.next.shift() ?? "ok";
        line.before?.(d);
        if (how === "request") return offline;
        const r = await real.save(d);
        return how === "answer" ? offline : r;
      },
    },
    userId: user,
    who: () => user,
    store,
    local: {
      list: async () => [...projects].map(([id, p]) => ({ id, name: p.name, modified: p.modified })).sort((a, b) => b.modified.getTime() - a.modified.getTime()),
      text: async (id) => projects.get(id)?.text ?? null,
      read: async (id) => projects.get(id) ?? null,
      put: async (id, text, name, savedAt) => {
        const key = id ?? `new-${++n}`;
        projects.set(key, { name, text, modified: savedAt });
        return key;
      },
    },
    hash: async (t) => sha(t),
    source: () => "design",
    picture: () => null,
    lock: (fn) => {
      const run = held.then(fn);
      held = run.then(() => undefined, () => undefined);
      return run;
    },
  });
  const edit = (id: string, text: string, name = projects.get(id)?.name ?? id) => void projects.set(id, { name, text, modified: new Date((clock += 1000)) });
  return { projects, store, sync, line, edit };
}
const answered = (store = memoryStore()) => (store.setItem(LINKS_PREFIX + "ada", "{}"), store);
const bodies = (acc: FakeAccount) => acc.rows.map((r) => `${r.name}=${r.body}`).sort();

test("L5-1: an update lands but its answer is lost, and the person draws on: one design at the newest text, no copy, time after time", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  a.edit("p", "v1", "Bracket");
  await a.sync.syncAll();
  for (const v of [2, 4, 6]) {
    a.edit("p", `v${v}`);
    a.line.next = ["answer"];
    assert.equal((await a.sync.syncAll()).kind, "failed");
    a.edit("p", `v${v + 1}`);
    assert.deepEqual(await a.sync.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [] });
    assert.deepEqual(bodies(acc), [`Bracket=v${v + 1}`]);
  }
  assert.equal(readLinks(a.store, "ada").get("p")!.sent, undefined, "nothing left noted once answered");
});

test("L5-1: two answers lost in a row, and a request that never arrived between them: still one design", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  a.edit("p", "v1", "Bracket");
  await a.sync.syncAll();
  // v2 lands unheard. v3: refused as changed, recognised, sent over v2, lands unheard. v4 never arrives. v5 goes over v3.
  for (const [text, line] of [["v2", ["answer"]], ["v3", ["ok", "answer"]], ["v4", ["request"]]] as const) {
    a.edit("p", text);
    a.line.next = [...line];
    assert.equal((await a.sync.syncAll()).kind, "failed", text);
  }
  assert.deepEqual(bodies(acc), ["Bracket=v3"]);
  a.edit("p", "v5");
  assert.deepEqual(await a.sync.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [] });
  assert.deepEqual(bodies(acc), ["Bracket=v5"]);
});

test("L5-1, the control: another device's save is never taken for this one's, not even after a lost answer of its own", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  const b = browser(acc, "ada", answered());
  a.edit("p", "v1", "Bracket");
  await a.sync.syncAll();
  await b.sync.bring(acc.rows[0]!.id);
  // A's v2 lands unheard; B brings it in and saves its own over it; A draws on.
  a.edit("p", "v2");
  a.line.next = ["answer"];
  await a.sync.syncAll();
  await b.sync.bring(acc.rows[0]!.id);
  b.edit("new-1", "from B");
  await b.sync.syncAll();
  a.edit("p", "v3");
  assert.deepEqual(await a.sync.syncAll(), { kind: "done", sent: 1, copies: ["Bracket"], tooBig: [] });
  assert.deepEqual(bodies(acc), ["Bracket (copy)=v3", "Bracket=from B"]);
});

test("L5-1: another device saves in the very moment after this browser's lost save is recognised: kept apart, never over it", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  a.edit("p", "v1", "Bracket");
  await a.sync.syncAll();
  a.edit("p", "v2");
  a.line.next = ["answer"];
  await a.sync.syncAll();
  a.edit("p", "v3");
  let sends = 0;
  a.line.before = () => {
    if (++sends === 2) Object.assign(acc.rows[0]!, { body: "from B", revision: acc.rows[0]!.revision + 1 });
  };
  assert.deepEqual(await a.sync.syncAll(), { kind: "done", sent: 1, copies: ["Bracket"], tooBig: [] });
  assert.deepEqual(bodies(acc), ["Bracket (copy)=v3", "Bracket=from B"]);
});

test("L5-2: a change drawn while another design is being sent goes up under its own save time and name", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  a.edit("p2", "morning", "Lid");
  a.edit("p1", "big", "Box"); // newest: sent first
  let once = true;
  a.line.before = () => {
    if (once) a.edit("p2", "noon", "Top"); // drawn, and renamed, while Box goes up
    once = false;
  };
  await a.sync.syncAll();
  const row = acc.rows.find((r) => r.body === "noon")!;
  assert.equal(row.name, "Top");
  // p2 morning T0+1 s, p1 T0+2 s, p2 noon T0+3 s: it was sent as T0+1 s, the time of the text it is not.
  assert.equal(Date.parse(row.savedAt), T0 + 3000);
});

test("L5-5: the question closed unanswered: what Ada makes from then on is kept in her account, and only the projects asked about wait", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  a.edit("hers", "v1", "Hers");
  await a.sync.syncAll();
  await a.sync.away();
  a.edit("his", "brother's", "His");
  assert.equal(await a.sync.arrivedCount(), 1); // signed in again: My designs asks, and is closed
  a.edit("new", "made since", "New");
  const r = await a.sync.syncAll();
  assert.deepEqual(r, { kind: "done", sent: 1, copies: [], tooBig: [], waiting: true });
  assert.deepEqual(bodies(acc), ["Hers=v1", "New=made since"]);
  assert.equal(await a.sync.arrivedCount(), 1, "still one to answer for");
  // Signed out and in again, still unanswered: his, and what is made meanwhile, are asked about; hers are not.
  a.edit("unsent", "drawn offline", "Unsent");
  await a.sync.away();
  a.edit("his2", "more of his", "His 2");
  assert.equal(await a.sync.arrivedCount(), 2);
  assert.equal(await a.sync.arrivedChoice(false), true);
  await a.sync.syncAll();
  assert.deepEqual(bodies(acc), ["Hers=v1", "New=made since", "Unsent=drawn offline"]);
  assert.equal(a.sync.leftCount(), 2);
  assert.equal(a.store.getItem(AWAY_PREFIX + "ada"), null);
  assert.equal(a.store.getItem(ARRIVED_PREFIX + "ada"), null);
});

test("L5-5: the first-ever question closed unanswered: the same; answered later, Keep them sends the rest", async () => {
  const acc = fakeAccount();
  const a = browser(acc);
  a.edit("old", "from before", "Old");
  assert.equal(await a.sync.firstAsked(), true);
  assert.equal(a.sync.firstTime(), false);
  a.edit("new", "made since", "New");
  assert.deepEqual(await a.sync.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [], waiting: true });
  assert.deepEqual(bodies(acc), ["New=made since"]);
  assert.equal(await a.sync.arrivedCount(), 1);
  assert.equal(await a.sync.arrivedChoice(true), true);
  await a.sync.syncAll();
  assert.deepEqual(bodies(acc), ["New=made since", "Old=from before"]);
  // Deleting the account forgets a question still waiting.
  const b = browser(acc);
  b.edit("old", "x");
  await b.sync.firstAsked();
  forgetLinks(b.store, "ada");
  assert.equal(b.store.getItem(ARRIVED_PREFIX + "ada"), null);
  assert.equal(b.sync.firstTime(), true);
});

test("L5-5: no room for the note: nothing is sent, as the first time", async () => {
  const acc = fakeAccount();
  const inner = memoryStore();
  const a = browser(acc, "ada", { ...inner, getItem: (k: string) => inner.getItem(k), removeItem: (k: string) => inner.removeItem(k), setItem: () => { throw new DOMException("full", "QuotaExceededError"); } });
  a.edit("old", "from before", "Old");
  assert.equal(await a.sync.firstAsked(), false);
  assert.equal(a.sync.firstTime(), true);
  await a.sync.syncAll();
  assert.deepEqual(acc.rows, []);
});

test("L5-4: a copy made beside another device's change stays to be told until it is, through later saves of it", async () => {
  const acc = fakeAccount();
  const a = browser(acc, "ada", answered());
  a.edit("p", "v1", "Bracket");
  await a.sync.syncAll();
  Object.assign(acc.rows[0]!, { body: "from B", revision: 2 });
  a.edit("p", "v2");
  await a.sync.syncAll();
  a.edit("p", "v3");
  await a.sync.syncAll();
  assert.deepEqual(await a.sync.copiesUntold(), ["Bracket"]);
  await a.sync.copiesTold();
  assert.deepEqual(await a.sync.copiesUntold(), []);
  a.edit("p", "v4");
  await a.sync.syncAll();
  assert.deepEqual(await a.sync.copiesUntold(), [], "a save of the copy is no new clash");
  assert.deepEqual(bodies(acc), ["Bracket (copy)=v4", "Bracket=from B"]);
});

test("seeded: one device, requests and answers lost at random, drawing on between: never a copy, the account ends at the newest texts", async () => {
  for (let seed = 1; seed <= 200; seed++) {
    const fill = seededRandom(seed);
    const byte = new Uint8Array(1);
    const random = () => (fill(byte), byte[0]! / 256);
    const acc = fakeAccount();
    const a = browser(acc, "ada", answered());
    let v = 0;
    for (let step = 0; step < 25; step++) {
      a.edit(random() < 0.6 ? "p1" : "p2", `v${++v}`);
      a.line.next = Array.from({ length: 3 }, () => (random() < 0.5 ? "ok" : random() < 0.7 ? "answer" : "request"));
      if (random() < 0.7) await a.sync.syncAll();
    }
    a.line.next = [];
    await a.sync.syncAll();
    await a.sync.syncAll();
    assert.deepEqual(bodies(acc), [...a.projects].map(([id, p]) => `${id}=${p.text}`).sort(), `seed ${seed}`);
  }
});
