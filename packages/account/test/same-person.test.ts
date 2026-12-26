// A request belongs to the person it was made for: when the service refuses it for its token and somebody else has
// signed in here meanwhile (two people sharing a browser, two tabs), it ends as signed out and is never sent again with
// the other person's token. The same for a print log round, and for what the app forgets however a session ends.

import { test } from "node:test";
import assert from "node:assert/strict";
import { authClient, SESSION_KEY, type AuthClient, type SmallStore } from "../src/auth.ts";
import { PRINT_LOG_SEEN_PREFIX, printLogApi, printLogSync, type LoggedPrint } from "../src/print-log.ts";
import { sessionToText } from "../src/session.ts";
import { memoryStore } from "./fake-service.ts";

const BOB = "aaaaaaaa-0000-4000-8000-000000000001";
const ALICE = "bbbbbbbb-0000-4000-8000-000000000002";
const NOW = 1_800_000_000_000;
const session = (id: string, token: string) => sessionToText({ accessToken: token, refreshToken: `r-${token}`, expiresAt: NOW / 1000 + 3600, user: { id, email: `${token}@x.test`, name: token } });

/** Bob signed in, the service answering by `answer`; `sent` lists "<token> <path>" of every request. */
function rig(answer: (token: string, path: string, store: SmallStore) => Response) {
  const store = memoryStore();
  store.setItem(SESSION_KEY, session(BOB, "bob"));
  const sent: string[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const token = String((init.headers as Record<string, string>).authorization ?? "nobody").replace("Bearer ", "");
    const path = new URL(url).pathname;
    sent.push(`${token} ${path}`);
    return answer(token, path, store);
  }) as typeof globalThis.fetch;
  const client = authClient({ config: { url: "https://abcdefghijklmnopqrst.supabase.co", anonKey: "k", redirectTo: "https://x.test/" }, fetch, store, now: () => NOW, random: () => {}, lock: undefined });
  return { client, store, sent };
}
const refusal = () => new Response('{"statusCode":"401"}', { status: 401 });

const REQUESTS: readonly [string, string, (c: AuthClient) => Promise<{ kind: string }>][] = [
  ["data", "/rest/v1/rpc/save_design", (c) => c.asPerson("POST", "rpc/save_design", { p_name: "Bob's" })],
  ["function", "/functions/v1/billing/delete-account", (c) => c.asPersonFunction("billing/delete-account", {})],
  ["storage", "/storage/v1/object/library/x", (c) => c.asPersonStorage("POST", "object/library/x", { file: "Bob's file", type: "text/plain" })],
];

for (const [name, path, ask] of REQUESTS) {
  test(`${name}: refused for its token after someone else signed in, it is never sent again as them`, async () => {
    const r = rig((token, _path, store) => {
      if (token !== "bob") return new Response("{}", { status: 200 });
      store.setItem(SESSION_KEY, session(ALICE, "alice"));
      return refusal();
    });
    assert.deepEqual(await ask(r.client), { kind: "signed-out" });
    assert.deepEqual(r.sent, [`bob ${path}`], "one request, Bob's own");
    assert.equal(r.client.state().kind, "signed-in", "Alice stays signed in");
  });

  test(`${name}: refused after the same person signed in again (another tab), it is sent again with their new token`, async () => {
    const r = rig((token, _path, store) => {
      if (token !== "bob") return new Response("{}", { status: 200 });
      store.setItem(SESSION_KEY, session(BOB, "bob-2"));
      return refusal();
    });
    assert.equal((await ask(r.client)).kind, "ok");
    assert.deepEqual(r.sent, [`bob ${path}`, `bob-2 ${path}`]);
  });
}

// The print log's round asks several things: each is only asked while its person is still the one signed in.

const print = (id: string): LoggedPrint => ({ id, madeAt: "2026-12-01T00:00:00.000Z", name: "Bob's part", settings: "", grams: 1, minutes: 1, result: "waiting", problem: null, note: "", updatedAt: "2026-12-01T00:00:00.000Z", owner: BOB }) as LoggedPrint;
const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

/** A round of Bob's with `here` in this browser and the ones `seen` in the account deleted here; Alice signs in as request number `switchAt` (from 1) is answered. */
async function printRound(here: LoggedPrint[], seen: string[], switchAt: number) {
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
  let n = 0;
  const r = rig((_token, path, store) => {
    if (++n === switchAt) store.setItem(SESSION_KEY, session(ALICE, "alice"));
    if (path.endsWith("my_print_log")) return json({ keep: true, since: "s", prints: seen.map((x) => ({ ...wire(print(x)) })) });
    if (path.endsWith("delete_prints")) return json(seen.length);
    return json({ status: "done", saved: [], older: [], full: [] });
  });
  if (seen.length) r.store.setItem(PRINT_LOG_SEEN_PREFIX + BOB, JSON.stringify({ since: "s", ids: seen }));
  const current = () => {
    const s = r.client.state();
    return s.kind === "signed-in" && s.user.id === BOB;
  };
  const report = await printLogSync({ api: printLogApi(r.client), userId: BOB, store: r.store, local: { read: () => ({ prints: here, deleted: seen.map((x) => ({ id: x, owner: BOB })), unread: [] }), apply: () => assert.fail("nothing is put here for someone signed out") }, lock: (f) => f(), current }).round();
  return { report, sent: r.sent.map((s) => s.replace("/rest/v1/rpc/", "")) };
}
const wire = (p: LoggedPrint) => ({ id: p.id, made_at: p.madeAt, name: p.name, settings: p.settings, grams: p.grams, minutes: p.minutes, result: p.result, problem: p.problem, note: p.note, updated_at: p.updatedAt });

test("print log: someone else signed in as the log was read, so nothing is saved to their account", async () => {
  const { report, sent } = await printRound([print(id(1))], [], 1);
  assert.deepEqual(report, { kind: "signed-out" });
  assert.deepEqual(sent, ["bob my_print_log"]);
});

test("print log: someone else signed in as the log was read, so nothing is deleted from their account", async () => {
  const { report, sent } = await printRound([], [id(1)], 1);
  assert.deepEqual(report, { kind: "signed-out" });
  assert.deepEqual(sent, ["bob my_print_log"]);
});

test("print log: someone else signed in between two batches, so the second isn't sent", async () => {
  // 60 prints go 50 at a time: 50, then 10. The read is request 1, the first batch 2.
  const { report, sent } = await printRound(Array.from({ length: 60 }, (_, i) => print(id(i))), [], 2);
  assert.deepEqual(report, { kind: "signed-out" });
  assert.deepEqual(sent, ["bob my_print_log", "bob save_prints"]);
});

// Another tab writes the stored session at any moment, so it may change between two reads of it: whichever read finds
// it changed, Bob's request goes out as Bob or not at all.
for (const [who, now] of [["Alice signs in", session(ALICE, "alice")], ["Bob signs out", null]] as const)
  test(`${who} in another tab before any one read of the session: Bob's request is sent as him, or ends signed out`, async () => {
    let ended = 0;
    for (let k = 2; k <= 8; k++) {
      const r = rig(() => new Response("{}", { status: 200 }));
      const read = r.store.getItem;
      let reads = 0;
      r.store.getItem = (key) => {
        if (key === SESSION_KEY && ++reads === k) now === null ? r.store.removeItem(SESSION_KEY) : r.store.setItem(SESSION_KEY, now);
        return read(key);
      };
      const got = await r.client.asPerson("POST", "rpc/save_design", { p_name: "Bob's" });
      if (got.kind === "ok") assert.deepEqual(r.sent, ["bob /rest/v1/rpc/save_design"], `read ${k}`);
      else {
        assert.deepEqual([got, r.sent], [{ kind: "signed-out" }, []], `read ${k}`);
        ended++;
      }
    }
    assert.ok(ended >= 2, `${ended}`);
  });

test("Alice's session, run out, found in place of Bob's as his request begins: it is not renewed for his request", async () => {
  const old = sessionToText({ accessToken: "alice", refreshToken: "r-alice", expiresAt: NOW / 1000 - 10, user: { id: ALICE, email: "alice@x.test", name: "alice" } });
  const r = rig(() => refusal());
  const read = r.store.getItem;
  let reads = 0;
  r.store.getItem = (key) => {
    if (key === SESSION_KEY && ++reads === 2) r.store.setItem(SESSION_KEY, old); // read first for whose request it is
    return read(key);
  };
  assert.deepEqual(await r.client.asPerson("POST", "rpc/save_design", {}), { kind: "signed-out" });
  assert.deepEqual(r.sent, []);
});

test("a renewal that fails for the service, as Alice signs in, is told as that failure", async () => {
  const r = rig((_token, _path, store) => {
    store.setItem(SESSION_KEY, session(ALICE, "alice"));
    return new Response("{}", { status: 503 });
  });
  r.store.setItem(SESSION_KEY, sessionToText({ accessToken: "bob", refreshToken: "r-bob", expiresAt: NOW / 1000 - 10, user: { id: BOB, email: "bob@x.test", name: "bob" } }));
  const got = await r.client.asPerson("POST", "rpc/save_design", {});
  assert.equal(got.kind, "failed", JSON.stringify(got));
});
