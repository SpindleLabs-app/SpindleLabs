// When the account can't take a design just now (its `full` answer says why): nothing is lost, small designs still go,
// nothing is sent only to be refused again, and what waits is sent by itself. The limits themselves are the
// database's (supabase/test/test_account_limits.py).

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { AuthClient } from "../src/auth.ts";
import { designsApi, saveAnswerFrom } from "../src/designs.ts";
import { designSync, type Later, LINKS_PREFIX, readLinks } from "../src/sync.ts";
import { settingsApi } from "../src/settings.ts";
import { printLogApi } from "../src/print-log.ts";
import { fakeAccount } from "./fake-designs.ts";
import { memoryStore } from "./fake-service.ts";
import { repoFile } from "./repo-file.ts";

(globalThis as unknown as { addEventListener?: unknown }).addEventListener ??= () => {};
const { startDesigns, reportWords, LATER_MS, RETRY_FIRST_MS } = (await import(repoFile("apps/fission/src/my-designs.ts").href)) as typeof import("../../../apps/fission/src/my-designs.ts");

type Projects = Map<string, { name: string; text: string; modified: Date }>;
const project = (name: string, text: string) => ({ name, text, modified: new Date(Date.UTC(2026, 11, 22)) });
const local = (projects: Projects) => ({
  list: async () => [...projects].map(([id, p]) => ({ id, name: p.name, modified: p.modified })),
  text: async (id: string) => projects.get(id)?.text ?? null,
  put: async () => "x",
});
function round(acc: ReturnType<typeof fakeAccount>, store: ReturnType<typeof memoryStore>, projects: Projects, later: Later | null = null) {
  return designSync({
    api: designsApi(acc.as("ada") as AuthClient),
    userId: "ada",
    who: () => "ada",
    store,
    local: local(projects),
    hash: async (t) => createHash("sha256").update(t).digest("hex"),
    source: () => "design",
    picture: () => null,
    later,
    lock: (fn) => fn(),
  }).syncAll();
}
function begin() {
  const acc = fakeAccount();
  const store = memoryStore();
  store.setItem(LINKS_PREFIX + "ada", "{}");
  return { acc, store, saves: () => acc.calls.filter((c) => c.endsWith("save_design")).length };
}
const AT = "2026-12-22T07:40:00Z";
const overTen = (why: "rate" | "service") => (t: string) => (t.length >= 10 ? { status: "full", why, ...(why === "rate" ? { retry_at: AT } : {}) } : null);

test("the answer is read with its reason and time; one with neither is the person's own space, as before", () => {
  assert.deepEqual(saveAnswerFrom({ status: "full" }), { status: "full" });
  assert.deepEqual(saveAnswerFrom({ status: "full", why: "service" }), { status: "full", why: "service" });
  assert.deepEqual(saveAnswerFrom({ status: "full", why: "rate", retry_at: AT }), { status: "full", why: "rate", retryAt: new Date(AT) });
  assert.deepEqual(saveAnswerFrom({ status: "full", why: "rate", retry_at: "soon" }), { status: "full", why: "rate" });
  assert.deepEqual(saveAnswerFrom({ status: "full", why: "service", retry_at: AT }), { status: "full", why: "service" });
  assert.deepEqual(saveAnswerFrom({ status: "full", why: "something new" }), { status: "full" });
});

test("a big design waits in this browser, smaller ones still go, and it goes unchanged once there is room", async () => {
  const { acc, store, saves } = begin();
  const projects: Projects = new Map([["big", project("Big", "0123456789")], ["bigger", project("Bigger", "0123456789ab")], ["small", project("Small", "012")]]);
  acc.refuse = overTen("rate");
  const later: Later = { why: "rate", at: new Date(AT), length: 10 };
  const r = await round(acc, store, projects);
  assert.deepEqual(r, { kind: "full", sent: 1, later });
  assert.equal(saves(), 2, "the bigger one isn't tried after the big one was refused");
  assert.deepEqual([...readLinks(store, "ada").keys()], ["small"], "nothing half-noted");
  // Before the time: a round sends neither again, but a small change goes.
  projects.set("small", project("Small", "0123"));
  assert.deepEqual(await round(acc, store, projects, later), { kind: "full", sent: 1, later });
  assert.equal(saves(), 3);
  assert.equal(projects.get("big")!.text, "0123456789");
  // With only the small one left there is nothing waiting to speak of.
  assert.deepEqual(await round(acc, store, new Map([["small", project("Small", "01234")]]), later), { kind: "done", sent: 1, copies: [], tooBig: [] });
  projects.set("small", project("Small", "01234"));
  acc.refuse = undefined;
  assert.deepEqual(await round(acc, store, projects), { kind: "done", sent: 2, copies: [], tooBig: [] });
  assert.deepEqual(acc.rows.map((x) => x.body).sort(), ["01234", "0123456789", "0123456789ab"]);
});

test("an edit that is refused keeps its link: later it goes over the same design, never a copy", async () => {
  const { acc, store } = begin();
  const projects: Projects = new Map([["p", project("Box", "v1")]]);
  await round(acc, store, projects);
  acc.refuse = overTen("service");
  projects.set("p", project("Box", "v2 and longer"));
  assert.equal((await round(acc, store, projects)).kind, "full");
  assert.equal(acc.rows[0]!.body, "v1", "the account's copy stays as it was");
  acc.refuse = undefined;
  await round(acc, store, projects);
  assert.deepEqual(acc.rows.map((x) => [x.name, x.body, x.revision]), [["Box", "v2 and longer", 2]]);
});

test("the person's own full space and a wait are both said", async () => {
  const { acc, store } = begin();
  acc.refuse = (t) => (t === "own" ? { status: "full" } : overTen("service")(t));
  const r = await round(acc, store, new Map([["a", project("A", "own")], ["b", project("B", "0123456789")]]));
  assert.deepEqual(r, { kind: "full", sent: 0, later: { why: "service", length: 10 }, own: true });
  assert.match(reportWords(r), /Your account's space is full.*everyone's accounts is nearly full/);
});

test("the words: what waits, where it is, when it goes, and never the person's space when it isn't that", () => {
  const now = new Date(2026, 11, 22, 14, 0);
  const words = (at?: Date) => reportWords({ kind: "full", sent: 0, later: { why: "rate", length: 1, ...(at ? { at } : {}) } }, now);
  assert.match(words(new Date(2026, 11, 22, 15, 40)), /kept only in this browser.*Nothing is lost.*after 3:40\sPM,/);
  assert.match(words(new Date(2026, 11, 23, 9, 5)), /after 9:05\sAM on Wednesday,/);
  assert.match(words(), /by themselves later,/);
  const service = reportWords({ kind: "full", sent: 0, later: { why: "service", length: 1 } }, now);
  assert.match(service, /everyone's accounts.*isn't about your own space/);
  assert.doesNotMatch(service + words(), /Delete designs|Your account's space/);
  assert.match(reportWords({ kind: "full", sent: 0 }), /^Your account's space is full/);
});

/** The app's own timers on a mocked clock: `run` gets the rounds' kinds so far and a way to wait for one. */
async function app(why: "rate" | "service", start: number, run: (t: { acc: ReturnType<typeof fakeAccount>; saves: () => number; projects: Projects; rounds: string[]; sendNow: () => Promise<void>; next: () => Promise<void> }) => Promise<void>) {
  const { acc, store, saves } = begin();
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: start });
  const nav = globalThis.navigator as unknown as { locks?: unknown };
  Object.defineProperty(nav, "locks", { value: { request: (_n: string, fn: () => Promise<unknown>) => fn() }, configurable: true });
  try {
    const projects: Projects = new Map([["big", project("Big", "0123456789")]]);
    const rounds: string[] = [];
    const host = { ...local(projects), openId: () => null, open: async () => {}, workspace: () => "design", picture: () => null };
    const d = startDesigns(acc.as("ada") as AuthClient, host, store, (r) => rounds.push(r.kind));
    acc.refuse = overTen(why);
    await d.sendNow();
    assert.deepEqual([rounds, saves()], [["full"], 1]);
    acc.refuse = undefined;
    const next = async () => {
      const n = rounds.length;
      for (let i = 0; i < 20_000 && rounds.length === n; i++) await new Promise((r) => setImmediate(r));
      assert.equal(rounds.length, n + 1, "a round by itself");
    };
    await run({ acc, saves, projects, rounds, sendNow: d.sendNow, next });
  } finally {
    mock.timers.reset();
    delete nav.locks;
  }
}
const still = async () => {
  for (let i = 0; i < 2000; i++) await new Promise((r) => setImmediate(r));
};

for (const why of ["rate", "service"] as const)
  test(`what waits is sent by itself at the time given, and a change meanwhile doesn't send it early (${why})`, () =>
    app(why, Date.parse(AT) - 20 * 60_000, async ({ acc, saves, projects, rounds, sendNow, next }) => {
      const wait = why === "rate" ? 20 * 60_000 : LATER_MS;
      mock.timers.tick(wait / 2);
      projects.set("big", project("Big", "0123456789 edited"));
      await sendNow();
      assert.deepEqual([rounds.at(-1), saves()], ["full", 1], "not sent early");
      mock.timers.tick(wait / 2 - 1);
      await still();
      assert.equal(rounds.length, 2);
      mock.timers.tick(1);
      await next();
      assert.equal(rounds.at(-1), "done");
      assert.deepEqual(acc.rows.map((x) => x.body), ["0123456789 edited"]);
    }));

test("a time already past on this computer's clock never means trying again at once, over and over", () =>
  app("rate", Date.parse(AT) + 60 * 60_000, async ({ rounds, next }) => {
    mock.timers.tick(RETRY_FIRST_MS - 1);
    await still();
    assert.equal(rounds.length, 1);
    mock.timers.tick(1);
    await next();
    assert.equal(rounds.at(-1), "done");
  }));

test("once nothing waits, the next big design is tried straight away", () =>
  app("rate", Date.parse(AT) - 20 * 60_000, async ({ acc, projects, rounds, sendNow }) => {
    projects.delete("big");
    await sendNow();
    projects.set("other", project("Other", "9876543210"));
    await sendNow();
    assert.deepEqual(rounds, ["full", "done", "done"]);
    assert.deepEqual(acc.rows.map((x) => x.body), ["9876543210"]);
  }));

test("settings and prints told to wait stay as they are here, to be tried again", async () => {
  const busy = { asPerson: async () => ({ kind: "ok" as const, body: { status: "busy" } }) };
  const again = { kind: "failed", reason: "malformed" }; // "couldn't be brought up to date just now; tried again soon"
  assert.deepEqual(await settingsApi(busy as never).save({}, 0), again);
  assert.deepEqual(await printLogApi(busy as never).save([]), again);
});
