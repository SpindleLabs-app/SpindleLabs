// Big designs go to the account less often while someone works on them (sendPace in apps/fission/src/my-designs.ts), so
// steady work never meets the account's hourly limit; Save and leaving the page don't wait their turn.

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import type { AuthClient } from "../src/auth.ts";
import { designSync, LINKS_PREFIX, readLinks } from "../src/sync.ts";
import { createHash } from "node:crypto";
import { designsApi } from "../src/designs.ts";
import { fakeAccount } from "./fake-designs.ts";
import { memoryStore } from "./fake-service.ts";
import { repoFile } from "./repo-file.ts";

const heard = new Map<string, () => void>();
(globalThis as unknown as { addEventListener: unknown }).addEventListener = (what: string, fn: () => void) => heard.set(what, fn);
const { startDesigns, sendPace, HOUR_BYTES, SEND_AFTER_MS, STEADY_BYTES_PER_HOUR } = (await import(repoFile("apps/fission/src/my-designs.ts").href)) as typeof import("../../../apps/fission/src/my-designs.ts");

const MIB = 1024 * 1024;
const MIN = 60_000;
const HOUR = 60 * MIN;
/** The account's own hourly limit, read from the migration so the two can't drift apart. */
const LIMIT = Number(/'hourBytes', (\d+)/.exec((await import("node:fs")).readFileSync(repoFile("supabase/migrations/20261222190000_account_limits.sql"), "utf8"))![1]);

test("by hand: 4 MiB waits 12 minutes, 25 KB less than the 4 s every change waits anyway", () => {
  assert.equal(STEADY_BYTES_PER_HOUR, 20 * MIB);
  assert.ok(HOUR_BYTES < LIMIT);
  const p = sendPace();
  assert.equal(p.due("a", 4 * MIB, false, 1000), 1000, "never sent yet: at once");
  p.sent("a", 4 * MIB, 1000);
  assert.equal(p.due("a", 4 * MIB, false, 2000), 1000 + 12 * MIN); // 4 / 20 of an hour
  assert.equal(p.due("a", 4 * MIB, true, 2000), 2000, "Save doesn't wait");
  assert.equal(p.due("b", 100, false, 2000), 2000, "another design doesn't wait for it");
  p.sent("b", 25_000, 2000);
  assert.ok(p.due("b", 25_000, false, 2000) - 2000 < 4300);
});

test("by hand: Save again and again stops short of the limit, and goes on as the hour moves", () => {
  const p = sendPace();
  // Nine of 4 MiB make 36 MiB: one a minute, all at once; the tenth waits for the first to be an hour old, the
  // eleventh (of 8 MiB) for the first two.
  for (let i = 0; i < 9; i++) {
    assert.equal(p.due("a", 4 * MIB, true, i * MIN), i * MIN);
    p.sent("a", 4 * MIB, i * MIN);
  }
  assert.equal(p.due("a", 4 * MIB, true, 10 * MIN), HOUR);
  assert.equal(p.due("a", 8 * MIB, true, 10 * MIN), HOUR + MIN);
  assert.equal(p.due("a", 4 * MIB, true, HOUR), HOUR, "an hour old: no longer counted");
});

test("random days of work never pass the account's limit, and a change never waits over an hour", () => {
  let seed = 20261222;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
  let waits = 0;
  for (let run = 0; run < 200; run++) {
    const p = sendPace();
    const sizes = [random() * 5 * MIB, random() * 5 * MIB, random() * 0.1 * MIB].map(Math.ceil);
    const saveOften = random();
    const all: { at: number; bytes: number }[] = [];
    const since = sizes.map(() => null as number | null);
    for (let now = 0; now < 8 * HOUR; now += Math.ceil(random() * 2 * MIN)) {
      const i = Math.floor(random() * 3);
      since[i] ??= now;
      const asked = random() < saveOften;
      sizes.forEach((bytes, k) => {
        if (since[k] === null) return;
        if (p.due(String(k), bytes, asked, now) > now) return void waits++;
        p.sent(String(k), bytes, now);
        all.push({ at: now, bytes });
        since[k] = null;
      });
      // The model: the plain sum over the hour before now, as the database counts it.
      const hour = all.filter((e) => e.at > now - HOUR).reduce((s, e) => s + e.bytes, 0);
      assert.ok(hour <= HOUR_BYTES, `run ${run}: ${hour} bytes in an hour`);
      for (const [k, s] of since.entries()) if (s !== null) assert.ok(now - s <= HOUR + 2 * MIN, `run ${run}: design ${k} waited ${(now - s) / MIN} min`);
    }
  }
  assert.ok(waits > 1000, "the runs do meet the pace");
});

/** The app's code on a mocked clock with one design of `size` characters, sent once. */
async function app(size: number, run: (t: { saves: () => number; body: () => string; edit: (n: number) => void; d: ReturnType<typeof startDesigns>; tick: (ms: number) => Promise<void>; kinds: string[] }) => Promise<void>) {
  const acc = fakeAccount();
  const store = memoryStore();
  store.setItem(LINKS_PREFIX + "ada", "{}");
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2026, 11, 22) });
  const nav = globalThis.navigator as unknown as { locks?: unknown };
  Object.defineProperty(nav, "locks", { value: { request: (_n: string, fn: () => Promise<unknown>) => fn() }, configurable: true });
  const doc = { visibilityState: "visible" };
  Object.defineProperty(globalThis, "document", { value: doc, configurable: true });
  try {
    let text = "0".padEnd(size, "x");
    const host = { list: async () => [{ id: "p", name: "Box", modified: new Date() }], text: async () => text, put: async () => "x", openId: () => null, open: async () => {}, workspace: () => "design", picture: () => null };
    const kinds: string[] = [];
    const d = startDesigns(acc.as("ada") as AuthClient, host, store, (r) => kinds.push(r.kind));
    // Real time for the hashing of a big text, which the mocked clock doesn't move.
    const settle = async () => {
      const until = performance.now() + 150;
      while (performance.now() < until) await new Promise((r) => setImmediate(r));
    };
    const saves = () => acc.calls.filter((c) => c.endsWith("save_design")).length;
    await d.sendNow();
    assert.equal(saves(), 1);
    await run({ saves, kinds, body: () => acc.rows[0]!.body.slice(0, 1), edit: (n) => (text = String(n).padEnd(size, "x")), d, tick: async (ms) => (mock.timers.tick(ms), settle()) });
  } finally {
    mock.timers.reset();
    delete nav.locks;
    delete (globalThis as { document?: unknown }).document;
  }
}
/** 1 MiB waits 3 minutes: 1/20 of an hour. */
const BIG = MIB;

test("steady edits to a big design go once its turn comes, the newest of them, by themselves", () =>
  app(BIG, async ({ saves, body, edit, d, tick, kinds }) => {
    for (let n = 1; n <= 5; n++) {
      edit(n);
      d.saved();
      await tick(SEND_AFTER_MS);
    }
    assert.equal(saves(), 1, "held, five times over");
    assert.deepEqual([...new Set(kinds)], ["done"], "nothing to tell the person");
    await tick(3 * MIN - 5 * SEND_AFTER_MS - 1);
    assert.equal(saves(), 1);
    await tick(1);
    assert.deepEqual([saves(), body()], [2, "5"]);
    await tick(HOUR);
    assert.equal(saves(), 2, "nothing more to send");
  }));

test("a small design goes 4 s after every change, as before", () =>
  app(1000, async ({ saves, edit, d, tick }) => {
    for (let n = 1; n <= 3; n++) {
      edit(n);
      d.saved();
      await tick(SEND_AFTER_MS);
      assert.equal(saves(), n + 1);
    }
  }));

test("Save sends a big design without waiting its turn, once: the next change waits again", () =>
  app(BIG, async ({ saves, body, edit, d, tick }) => {
    edit(1);
    d.saved(true);
    d.saved(); // the browser's own save lands after the press: the press still counts
    await tick(SEND_AFTER_MS);
    assert.deepEqual([saves(), body()], [2, "1"]);
    edit(2);
    d.saved();
    await tick(SEND_AFTER_MS);
    assert.equal(saves(), 2, "held again");
  }));

test("leaving the page sends what waits, and a save landing while it is hidden goes at once", () =>
  app(BIG, async ({ saves, body, edit, d, tick }) => {
    const page = (globalThis as unknown as { document: { visibilityState: string } }).document;
    edit(1);
    d.saved();
    await tick(SEND_AFTER_MS);
    assert.equal(saves(), 1, "held");
    heard.get("visibilitychange")!();
    await tick(0);
    assert.equal(saves(), 1, "only going away sends it, not coming back");
    page.visibilityState = "hidden";
    heard.get("visibilitychange")!();
    await tick(0);
    assert.deepEqual([saves(), body()], [2, "1"]);
    edit(2);
    d.saved();
    await tick(0);
    assert.deepEqual([saves(), body()], [3, "2"]);
    edit(3);
    d.saved(true); // Save, answered with the page already hidden: spent by the round it starts
    await tick(0);
    assert.equal(saves(), 4);
    page.visibilityState = "visible";
    heard.get("visibilitychange")!();
    await tick(HOUR);
    assert.equal(saves(), 4, "coming back sends nothing");
    for (const [n, sent] of [[4, 5], [5, 5]] as const) {
      edit(n);
      d.saved();
      await tick(SEND_AFTER_MS);
      assert.equal(saves(), sent, "held as before once sent again");
    }
  }));

test("leaving the page while a round is still under way sends what that round holds back", () =>
  app(BIG, async ({ saves, body, edit, d, tick }) => {
    edit(1);
    d.saved();
    mock.timers.tick(SEND_AFTER_MS); // the round starts, and has not looked at the design yet
    assert.equal(saves(), 1);
    (globalThis as unknown as { document: { visibilityState: string } }).document.visibilityState = "hidden";
    heard.get("visibilitychange")!();
    await tick(0);
    assert.deepEqual([saves(), body()], [2, "1"]);
    await tick(HOUR);
    assert.equal(saves(), 2, "and once");
  }));

test("signs of the network coming back don't send a big design early", () =>
  app(BIG, async ({ saves, edit, d, tick }) => {
    edit(1);
    d.saved();
    await tick(SEND_AFTER_MS);
    heard.get("online")!();
    await tick(0);
    assert.equal(saves(), 1);
  }));

test("a held design keeps everything noted about it, and what is counted is the bytes sent, picture and all", async () => {
  const acc = fakeAccount();
  const store = memoryStore();
  // An add whose answer was lost: noted, so the next round finds it rather than making a second design.
  const noted = { p: { remote: "", revision: 1, hash: "of an older text", adding: "2026-12-22T00:00:00.000Z" } };
  store.setItem(LINKS_PREFIX + "ada", JSON.stringify(noted));
  const sent: [string, number][] = [];
  const round = (hold: boolean) =>
    designSync({
      api: designsApi(acc.as("ada") as AuthClient),
      userId: "ada",
      who: () => "ada",
      store,
      local: { list: async () => [{ id: "p", name: "Box", modified: new Date(Date.UTC(2026, 11, 22)) }], text: async () => "é23", put: async () => "x" },
      hash: async (t) => createHash("sha256").update(t).digest("hex"),
      source: () => "design",
      picture: () => "data:image/png;base64,AAAA",
      hold: (id, length) => (assert.deepEqual([id, length], ["p", 3]), hold),
      sent: (id, bytes) => sent.push([id, bytes]),
      lock: (fn) => fn(),
    }).syncAll();
  assert.equal((await round(true)).kind, "done");
  assert.deepEqual(Object.fromEntries(readLinks(store, "ada")), noted);
  assert.deepEqual([acc.rows.length, sent], [0, []]);
  await round(false);
  assert.equal(acc.rows.length, 1);
  assert.deepEqual(sent, [["p", 30]]); // é is two bytes: 4, and the picture's 26
});
