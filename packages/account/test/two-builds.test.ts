// Bug-reports #72 (engines hunt 2026-12-22, C4-4 and C4-5a): a tab of an older build beside one of a newer build sharing
// one browser's links, and a second tab saving a project in the very moment My designs > Open brings a newer state of it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AuthClient } from "../src/auth.ts";
import { designsApi } from "../src/designs.ts";
import { designSync, LINKS_PREFIX, readLinks } from "../src/sync.ts";
import { fakeAccount, type FakeAccount } from "./fake-designs.ts";
import { memoryStore } from "./fake-service.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** One browser; `tab(v)` is a tab of the build whose readers write every text as "v<v>:...", over the same storage. */
function browser(acc: FakeAccount, tag: string) {
  const projects = new Map<string, { name: string; text: string; modified: Date }>();
  const store = memoryStore();
  store.setItem(LINKS_PREFIX + "ada", "{}");
  let n = 0;
  let clock = Date.UTC(2026, 11, 22);
  const b = {
    projects,
    store,
    /** Run once, right before the next `put`: another tab at that moment. */
    during: null as null | (() => void),
    save(id: string, text: string) {
      projects.set(id, { name: id, text, modified: new Date((clock += 1000)) });
    },
    tab(v: number) {
      const read = (t: string) => t.replace(/^v\d+:/, `v${v}:`);
      return designSync({
        api: designsApi(acc.as("ada") as AuthClient),
        userId: "ada",
        who: () => "ada",
        store,
        local: {
          list: async () => [...projects].map(([id, p]) => ({ id, name: p.name, modified: p.modified })),
          text: async (id) => (projects.has(id) ? read(projects.get(id)!.text) : null),
          stored: async (id) => projects.get(id)?.text ?? null,
          put: async (id, text, name, savedAt, was) => {
            b.during?.();
            b.during = null;
            // As the app's store: over a project only while it was last saved at `was`.
            if (id !== null && projects.get(id)?.modified.getTime() !== was?.getTime()) return null;
            const key = id ?? `${tag}-new${++n}`;
            projects.set(key, { name, text: read(text), modified: savedAt });
            return key;
          },
        },
        hash: async (t) => sha(t),
        asRead: read,
        source: () => "design",
        picture: () => null,
        lock: (fn) => fn(),
      });
    },
  };
  return b;
}

const rows = (acc: FakeAccount) => acc.rows.map((r) => `${r.name} ${r.body} rev ${r.revision}`).sort();

test("C4-4: an old build's tab and a new one's, syncing in turn with nothing changed, send nothing; the phone's edit then goes in with no copy", async () => {
  const acc = fakeAccount();
  const pc = browser(acc, "pc");
  const phone = browser(acc, "phone");
  pc.save("Bracket", "v1:40");
  const old = pc.tab(1);
  const neu = pc.tab(2);
  await old.syncAll();
  const remote = acc.rows[0]!.id;
  const there = phone.tab(2);
  const brought = await there.bring(remote);
  assert.equal(brought.kind, "ok");
  for (let i = 0; i < 3; i++) for (const t of [neu, old]) assert.deepEqual(await t.syncAll(), { kind: "done", sent: 0, copies: [], tooBig: [] });
  // Hand-worked: sent once and never again, so still revision 1; the phone holds revision 1, so its edit is revision 2 of it.
  assert.deepEqual(rows(acc), ["Bracket v1:40 rev 1"]);
  phone.save((brought as { value: string }).value, "v2:60");
  assert.deepEqual(await there.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [] });
  assert.equal(acc.rows.length, 1);
  assert.deepEqual([acc.rows[0]!.body, acc.rows[0]!.revision], ["v2:60", 2]);
});

test("C4-4: the new build stores the same design its own way (an edit undone): still nothing sent; a real edit is", async () => {
  const acc = fakeAccount();
  const pc = browser(acc, "pc");
  pc.save("Bracket", "v1:40");
  await pc.tab(1).syncAll();
  const neu = pc.tab(2);
  await neu.syncAll();
  assert.deepEqual(readLinks(pc.store, "ada").get("Bracket"), { remote: acc.rows[0]!.id, revision: 1, hash: sha("v1:40"), now: sha("v2:40") });
  pc.save("Bracket", "v2:40");
  assert.deepEqual(await neu.syncAll(), { kind: "done", sent: 0, copies: [], tooBig: [] });
  pc.save("Bracket", "v2:41");
  assert.deepEqual(await neu.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [] });
  assert.deepEqual(readLinks(pc.store, "ada").get("Bracket"), { remote: acc.rows[0]!.id, revision: 2, hash: sha("v2:41") });
  // Back to the first text: a change like any other, not the one linked before.
  pc.save("Bracket", "v2:40");
  assert.deepEqual(await neu.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [] });
});

test("C4-4: after an update, another device's newer state is brought into the same project when nothing changed here, noted by a round or not", async () => {
  for (const [round, stored] of [[false, "v1:40"], [true, "v1:40"], [true, "v2:40"]] as const) {
    const acc = fakeAccount();
    const pc = browser(acc, "pc");
    pc.save("Bracket", "v1:40");
    await pc.tab(1).syncAll();
    if (round) await pc.tab(2).syncAll();
    pc.save("Bracket", stored);
    Object.assign(acc.rows[0]!, { body: "v2:60", revision: 2 });
    assert.deepEqual(await pc.tab(2).bring(acc.rows[0]!.id), { kind: "ok", value: "Bracket" });
    assert.deepEqual([...pc.projects].map(([id, p]) => `${id} ${p.text}`), ["Bracket v2:60"]);
  }
});

test("a newer state goes over its own project, checked against that one's save time, not another's; a copy stays one", async () => {
  const acc = fakeAccount();
  const pc = browser(acc, "pc");
  pc.save("Other", "v1:7"); // listed first, saved at another time
  pc.save("Bracket", "v1:40");
  const tab = pc.tab(1);
  await tab.syncAll();
  const links = JSON.parse(pc.store.getItem(LINKS_PREFIX + "ada")!) as Record<string, { copy?: true; remote: string }>;
  links.Bracket!.copy = true;
  pc.store.setItem(LINKS_PREFIX + "ada", JSON.stringify(links));
  const row = acc.rows.find((r) => r.name === "Bracket")!;
  Object.assign(row, { body: "v1:60", revision: 2 });
  assert.deepEqual(await tab.bring(row.id), { kind: "ok", value: "Bracket" });
  assert.deepEqual([...pc.projects].map(([id, p]) => `${id} ${p.text}`), ["Other v1:7", "Bracket v1:60"]);
  assert.equal(readLinks(pc.store, "ada").get("Bracket")!.copy, true);
});

test("a link whose second hash is damaged is dropped, as any damaged link", () => {
  const store = memoryStore();
  store.setItem(LINKS_PREFIX + "ada", JSON.stringify({ a: { remote: "r", revision: 1, hash: "h", now: 5 }, b: { remote: "r", revision: 1, hash: "h", now: "n" } }));
  assert.deepEqual([...readLinks(store, "ada")], [["b", { remote: "r", revision: 1, hash: "h", now: "n" }]]);
});

test("C4-5a: a save by a second tab as Open brings a newer state is kept: the newer state opens beside it, and the save goes up as its own design", async () => {
  const acc = fakeAccount();
  const pc = browser(acc, "pc");
  pc.save("Bracket", "v1:40");
  const tab = pc.tab(1);
  await tab.syncAll();
  Object.assign(acc.rows[0]!, { body: "v1:60", revision: 2 });
  pc.during = () => pc.save("Bracket", "v1:SECOND");
  assert.deepEqual(await tab.bring(acc.rows[0]!.id), { kind: "ok", value: "pc-new1" });
  assert.deepEqual([...pc.projects].map(([id, p]) => `${id} ${p.text}`), ["Bracket v1:SECOND", "pc-new1 v1:60"]);
  assert.deepEqual(await tab.syncAll(), { kind: "done", sent: 1, copies: [], tooBig: [] });
  assert.deepEqual(acc.rows.map((r) => r.body).sort(), ["v1:60", "v1:SECOND"]);
});

// Seeded: two builds' tabs and a phone take turns; only edits raise a revision, and no edit is ever lost from every place.
test("seeded: with one device editing at a time, every edit is one revision and never a copy, whatever the builds' rounds do between", async () => {
  for (let seed = 1; seed <= 200; seed++) {
    let s = seed;
    const r = () => ((s = (s * 48271) % 2147483647) / 2147483647); // Lehmer
    const acc = fakeAccount();
    const pc = browser(acc, "pc");
    pc.save("D", "v1:0");
    const old = pc.tab(1);
    const neu = pc.tab(2);
    await old.syncAll();
    let edits = 0;
    for (let i = 0; i < 12; i++) {
      const k = Math.floor(r() * 4);
      if (k === 0) {
        await old.syncAll();
        // The builds before this fix write each link back without the second hash.
        const links = JSON.parse(pc.store.getItem(LINKS_PREFIX + "ada")!) as Record<string, { now?: string }>;
        for (const l of Object.values(links)) delete l.now;
        pc.store.setItem(LINKS_PREFIX + "ada", JSON.stringify(links));
      }
      else if (k === 1) await neu.syncAll();
      else if (k === 2) await neu.bring(acc.rows[0]!.id);
      else {
        const v = pc.projects.get("D")!.text.startsWith("v1") && r() < 0.5 ? 1 : 2; // once the new build stored it, the old one can't write it
        pc.save("D", `v${v}:${++edits}`);
        await (v === 1 ? old : neu).syncAll();
        // What an old tab does with a text of a newer build is leave it alone: from here on only the new one syncs changes.
      }
      if (!pc.projects.get("D")!.text.startsWith("v1")) break;
    }
    assert.deepEqual([acc.rows.length, acc.rows[0]!.revision, pc.projects.size], [1, 1 + edits, 1], `seed ${seed}`);
  }
});
