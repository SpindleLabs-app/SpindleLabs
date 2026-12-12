import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PersonReply } from "../src/auth.ts";
import {
  JOIN_ANSWERS, LEAVE_ANSWERS, LIVE_SERVER_LIMITS, liveApi, liveTokenFrom, PEN_ANSWERS, REMOVE_ANSWERS, START_ANSWERS, STEP_ANSWERS, STOP_ANSWERS,
  penFrom, removeFrom, sinceFrom, stateFrom, syncFrom,
} from "../src/live.ts";

import { repoFile } from "./repo-file.ts";

// The live migration and the ones after it that replace or wrap its functions (wrappers are named like the function;
// the replaced one is renamed <name>_core and still answers through it).
const SQL_FILES = ["20261210150000_live.sql", "20261211010000_live_big_change.sql", "20261211120000_security_hunt_fixes.sql", "20261212180000_live_one_tab.sql"]
  .map((f) => readFileSync(repoFile(`supabase/migrations/${f}`), "utf8"));
const SQL = SQL_FILES[0];

/** Every definition of a function, oldest first. */
function bodies(name: string): string[] {
  const found: string[] = [];
  for (const sql of SQL_FILES) {
    for (const m of sql.matchAll(new RegExp(`create (or replace )?function public\\.${name}\\(`, "g"))) found.push(sql.slice(m.index, sql.indexOf("end $$;", m.index)));
  }
  assert.ok(found.length > 0, name);
  return found;
}
/** A function's body in the first live migration. */
function body(name: string): string {
  const start = SQL.indexOf(`create function public.${name}(`);
  assert.ok(start >= 0, name);
  return SQL.slice(start, SQL.indexOf("end $$;", start));
}
const statuses = (name: string) => new Set(bodies(name).flatMap((b) => [...b.matchAll(/'status', '([a-z-]+)'/g)].map((m) => m[1])));

const S = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const ME = "1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a";
const BOB = "2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b";
const TOPIC = "0123456789abcdef0123456789abcdef";
const TOKEN = "ab".repeat(32);

/** A client that answers each request with the next scripted reply and records what was asked. */
function scripted(...replies: PersonReply[]) {
  return scriptedWith({}, ...replies);
}
function scriptedWith(options: { tab?: string }, ...replies: PersonReply[]) {
  const calls: { path: string; body: unknown }[] = [];
  const client = {
    async asPerson(_m: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<PersonReply> {
      calls.push({ path, body });
      return replies.shift() ?? { kind: "failed", reason: "unavailable" };
    },
  };
  return { api: liveApi(client, options), calls };
}
const okBody = (body: unknown): PersonReply => ({ kind: "ok", body });
const pen = (over: Record<string, unknown> = {}) => ({ type: "pen", session: S, rev: 3, holder: ME, since: 1_700_000_000_000, asks: [BOB], ...over });
const state = (over: Record<string, unknown> = {}) => ({
  status: "ok", session: S, topic: TOPIC, design_name: "Bracket", me: ME, owner: ME, last_seq: 4, sync_seq: 2, pen: pen(),
  members: [
    { id: ME, name: null, colour: 0, online: true, joined_at: 1 },
    { id: BOB, name: "Bob Smith", colour: 1, online: false, joined_at: 2 },
  ],
  ...over,
});

test("every answer list is exactly the statuses the migration's function can give", () => {
  const same = (list: readonly string[], name: string, extra: string[] = []) =>
    assert.deepEqual([...list].sort(), [...new Set([...statuses(name), ...extra])].sort(), name);
  same(START_ANSWERS, "live_start");
  same(JOIN_ANSWERS, "live_join");
  same(STEP_ANSWERS, "live_step");
  same(LEAVE_ANSWERS, "live_leave");
  same(REMOVE_ANSWERS, "live_remove");
  same(STOP_ANSWERS, "live_stop");
  // live_pen answers its refusals through `why` and "ok" otherwise.
  const why = [...body("live_pen").matchAll(/why := '([a-z-]+)'/g)].map((m) => m[1]);
  same(PEN_ANSWERS, "live_pen", [...why, "ok"]);
});

test("the limits are the migration's live_limits()", () => {
  const sql = body("live_limits").replace(/--[^\n]*/g, "");
  const pairs = Object.fromEntries([...sql.matchAll(/'(\w+)', (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(pairs, { ...LIVE_SERVER_LIMITS });
});

test("each request names the migration's own parameters", async () => {
  const { api, calls } = scripted();
  await api.start("Bracket");
  await api.join(TOKEN);
  await api.state(S);
  await api.pen(S, "give", BOB);
  await api.sendStep(S, 1, "{}");
  await api.since(S, 1, 0);
  await api.sync(S, 0);
  await api.leave(S);
  await api.remove(S, BOB);
  await api.stop(S);
  for (const { path, body: b } of calls) {
    const fn = path.replace("rpc/", "");
    const header = SQL.slice(SQL.indexOf(`create function public.${fn}(`), SQL.indexOf(") returns", SQL.indexOf(`create function public.${fn}(`)));
    const params = [...header.matchAll(/\b(p_\w+)/g)].map((m) => m[1]);
    assert.deepEqual(Object.keys(b as object).sort(), params.sort(), fn);
  }
  assert.equal(calls.length, 10);
});

const TAB = "7e7e7e7e-7e7e-4e7e-8e7e-7e7e7e7e7e7e";

test("with a tab id, start, join, state, pen, step and leave carry it as p_tab: the one-tab migration's own parameters", async () => {
  const { api, calls } = scriptedWith({ tab: TAB });
  await api.start("Bracket");
  await api.join(TOKEN);
  await api.state(S);
  await api.pen(S, "give", BOB);
  await api.sendStep(S, 1, "{}");
  await api.leave(S);
  await api.since(S, 1, 0);
  await api.sync(S, 0);
  const oneTab = SQL_FILES[3];
  for (const { path, body: b } of calls.slice(0, 6)) {
    const fn = path.replace("rpc/", "");
    const at = oneTab.indexOf(`create function public.${fn}(`);
    assert.ok(at >= 0, fn);
    const params = [...oneTab.slice(at, oneTab.indexOf(") returns", at)).matchAll(/\b(p_\w+)/g)].map((m) => m[1]);
    assert.deepEqual(Object.keys(b as object).sort(), params.sort(), fn);
    assert.equal((b as { p_tab: string }).p_tab, TAB, fn);
  }
  // Reading steps and copies needs no tab.
  for (const { body: b } of calls.slice(6)) assert.equal(Object.hasOwn(b as object, "p_tab"), false);
});

test("a tab id that isn't a UUID is never sent (the older calls are used)", async () => {
  const { api, calls } = scriptedWith({ tab: "not-a-tab" });
  await api.state(S);
  assert.deepEqual(calls[0].body, { p_session: S });
});

test("other-tab: answered plainly by state, pen, step and leave, nothing else with it", async () => {
  assert.deepEqual(stateFrom({ status: "other-tab" }), { status: "other-tab" });
  assert.equal(stateFrom({ status: "other-tab", pen: pen() }), null);
  const { api } = scriptedWith({ tab: TAB }, okBody({ status: "other-tab" }), okBody({ status: "other-tab" }), okBody({ status: "other-tab" }), okBody({ status: "other-tab", pen: pen() }));
  assert.deepEqual(await api.pen(S, "ask"), { kind: "ok", value: { status: "other-tab", pen: null } });
  assert.deepEqual(await api.sendStep(S, 1, "{}"), { kind: "ok", value: { status: "other-tab" } });
  assert.deepEqual(await api.leave(S), { kind: "ok", value: { status: "other-tab" } });
  assert.deepEqual(await api.pen(S, "ask"), { kind: "failed", reason: "malformed" }, "other-tab carries no pen");
});

test("hand-worked: a whole state is read, every field renamed, nothing else let through", () => {
  const v = stateFrom(state());
  assert.ok(v && v.status === "ok");
  assert.equal(v.designName, "Bracket");
  assert.deepEqual(v.pen, { rev: 3, holder: ME, since: 1_700_000_000_000, asks: [BOB] });
  assert.deepEqual(v.members.map((m) => [m.name, m.colour, m.online, m.joinedAt]), [[null, 0, true, 1], ["Bob Smith", 1, false, 2]]);
  // One extra key anywhere (an email, an account id) and the whole answer is refused.
  assert.equal(stateFrom({ ...state(), email: "a@b.c" }), null);
  assert.equal(stateFrom(state({ members: [{ ...state().members[0], user_id: ME }, state().members[1]] })), null);
  assert.equal(stateFrom(state({ pen: { ...pen(), extra: 1 } })), null);
  // The pen only ever names people in the session; colours and ids are each one person's.
  assert.equal(stateFrom(state({ pen: pen({ holder: "3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c" }) })), null);
  assert.equal(stateFrom(state({ pen: pen({ asks: ["3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c"] }) })), null);
  assert.equal(stateFrom(state({ members: [state().members[0], { ...state().members[1], colour: 0 }] })), null);
  assert.equal(stateFrom(state({ me: BOB.replace("2b", "4d") })), null, "I am one of the members");
  // Members without an email (a server before 20261212200000_live_names.sql) read email null.
  assert.deepEqual(v.members.map((m) => m.email), [null, null]);
  assert.equal(stateFrom(state({ sync_seq: 5 })), null, "the copy can't be ahead of the last step");
  assert.equal(stateFrom(state({ topic: TOPIC.toUpperCase() })), null);
  assert.deepEqual(stateFrom({ status: "not-member" }), { status: "not-member" });
  assert.equal(stateFrom({ status: "not-member", topic: TOPIC }), null);
});

test("members' emails (20261212200000_live_names.sql): read when every member has one, a string or null, at most 254", () => {
  const withEmail = (a: unknown, b: unknown) => state({ members: [{ ...state().members[0], email: a }, { ...state().members[1], email: b }] });
  const v = stateFrom(withEmail("ann@example.com", null));
  assert.ok(v && v.status === "ok");
  assert.deepEqual(v.members.map((m) => [m.name, m.email]), [[null, "ann@example.com"], ["Bob Smith", null]]);
  // 254 characters is the longest an address may be; 255 refused, as are other kinds.
  const at = (n: number) => "a".repeat(n - "@b.co".length) + "@b.co";
  assert.ok(stateFrom(withEmail(at(254), null)));
  assert.equal(stateFrom(withEmail(at(255), null)), null);
  assert.equal(stateFrom(withEmail(5, null)), null);
  // Control or direction-changing characters could spoof what is shown: refused.
  assert.equal(stateFrom(withEmail("a\u202e@b.co", null)), null);
  assert.equal(stateFrom(withEmail("a\n@b.co", null)), null);
  // One member with and one without: the server sends all or none, so a mix is refused.
  assert.equal(stateFrom(state({ members: [{ ...state().members[0], email: "a@b.co" }, state().members[1]] })), null);
});

test("the pen's shape at its edges", () => {
  assert.ok(penFrom(pen(), S));
  assert.equal(penFrom(pen(), BOB), null, "another session's pen");
  assert.equal(penFrom(pen({ rev: 0 })), null);
  assert.equal(penFrom(pen({ asks: [BOB, BOB] })), null);
  assert.equal(penFrom(pen({ asks: [ME] })), null, "the holder never asks");
  assert.ok(penFrom(pen({ holder: null, asks: [ME, BOB] })));
  const people = (n: number) => Array.from({ length: n }, (_, i) => `${i.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`);
  assert.ok(penFrom(pen({ holder: null, asks: people(32) })), "32 asking: everyone in a full session");
  assert.equal(penFrom(pen({ holder: null, asks: people(33) })), null);
});

test("catching up: in order from where we asked, chunks of a change together, next where the page stopped", () => {
  const row = (seq: number, part = 0, of = 1) => ({ seq, part, of, author: ME, at: 5, message: "{}" });
  const page = sinceFrom({ status: "ok", last_seq: 5, steps: [row(3), row(4, 0, 2), row(4, 1, 2)], next: { seq: 5, part: 0 } }, 3, 0);
  assert.ok(page && page.status === "ok");
  assert.deepEqual(page.next, { seq: 5, part: 0 });
  assert.equal(sinceFrom({ status: "ok", last_seq: 5, steps: [row(3), row(5)], next: null }, 3, 0), null, "a gap");
  assert.equal(sinceFrom({ status: "ok", last_seq: 5, steps: [row(4, 1, 2)], next: null }, 4, 0), null, "starts past where we asked");
  assert.ok(sinceFrom({ status: "ok", last_seq: 5, steps: [row(4, 1, 2)], next: null }, 4, 1), "resuming mid-change");
  assert.equal(sinceFrom({ status: "ok", last_seq: 3, steps: [row(3), row(4)], next: null }, 3, 0), null, "past the last step");
  assert.equal(sinceFrom({ status: "ok", last_seq: 5, steps: [row(3)], next: { seq: 5, part: 0 } }, 3, 0), null, "next must be where it stopped");
  assert.equal(sinceFrom({ status: "ok", last_seq: 5, steps: [], next: { seq: 3, part: 0 } }, 3, 0), null, "an empty page has no next");
  assert.deepEqual(sinceFrom({ status: "sync", last_seq: 9, sync_seq: 7 }, 1, 0), { status: "sync", lastSeq: 9, syncSeq: 7 });
  assert.equal(sinceFrom({ status: "ok", last_seq: 5, steps: [{ ...row(3), message: "x".repeat(204_801) }], next: null }, 3, 0), null);
});

test("the copy: pieces in order from where we asked, next only when more is left", () => {
  const h = "cd".repeat(32);
  const part = (n: number) => ({ part: n, message: "{}" });
  assert.ok(syncFrom({ status: "ok", seq: 2, hash: h, of: 3, parts: [part(0), part(1), part(2)], next: null }, 0));
  assert.ok(syncFrom({ status: "ok", seq: 2, hash: h, of: 3, parts: [part(0)], next: 1 }, 0));
  assert.ok(syncFrom({ status: "ok", seq: 2, hash: h, of: 3, parts: [part(1), part(2)], next: null }, 1));
  assert.equal(syncFrom({ status: "ok", seq: 2, hash: h, of: 3, parts: [part(0), part(1)], next: null }, 0), null, "stopped early without next");
  assert.equal(syncFrom({ status: "ok", seq: 2, hash: h, of: 3, parts: [part(0), part(2)], next: null }, 0), null);
  assert.equal(syncFrom({ status: "ok", seq: 2, hash: h, of: 3, parts: [part(0)], next: 2 }, 0), null);
  assert.equal(syncFrom({ status: "ok", seq: 2, hash: "CD".repeat(32), of: 3, parts: [part(0)], next: 1 }, 0), null);
  assert.deepEqual(syncFrom({ status: "none" }, 0), { status: "none" });
});

test("past the read cap, catching up answers busy (nothing read); the catch-up functions can say it", () => {
  assert.deepEqual(sinceFrom({ status: "busy" }, 1, 0), { status: "busy" });
  assert.deepEqual(syncFrom({ status: "busy" }, 0), { status: "busy" });
  assert.equal(syncFrom({ status: "busy", why: "x" }, 0), null, "nothing more");
  for (const name of ["live_since", "live_sync"]) assert.ok(statuses(name).has("busy"), name);
});

test("remove: the new link's token comes back with removed, checked; an older server's plain removed still reads", () => {
  const tok = "e".repeat(64);
  assert.deepEqual(removeFrom({ status: "removed", token: tok }), { status: "removed", token: tok });
  assert.deepEqual(removeFrom({ status: "removed" }), { status: "removed" });
  assert.deepEqual(removeFrom({ status: "not-owner" }), { status: "not-owner" });
  assert.equal(removeFrom({ status: "removed", token: "E".repeat(64) }), null);
  assert.equal(removeFrom({ status: "removed", token: tok.slice(1) }), null);
  assert.equal(removeFrom({ status: "removed", token: tok, extra: 1 }), null);
  assert.equal(removeFrom({ status: "not-owner", token: tok }), null, "a token only with removed");
  assert.equal(removeFrom({ status: "kicked" }), null);
  assert.match(bodies("live_remove").at(-1)!, /'status', 'removed', 'token', tok/);
});

test("too big, a wrong token and a bad id never reach the server", async () => {
  const { api, calls } = scripted(okBody({ status: "sent", seq: 1, part: 0, at: 9 }), okBody({ status: "sent", seq: 1, part: 0, at: 9 }));
  // 204,800 bytes is the most: 0.9x and 1.0x are sent, one byte more and 1.1x are refused here.
  assert.deepEqual(await api.sendStep(S, 1, "x".repeat(204_801)), { kind: "ok", value: { status: "too-big" } });
  assert.deepEqual(await api.sendStep(S, 1, "x".repeat(225_280)), { kind: "ok", value: { status: "too-big" } });
  assert.deepEqual(await api.sendStep(S, 1, "é".repeat(102_401)), { kind: "ok", value: { status: "too-big" } }, "bytes, not letters");
  assert.equal(calls.length, 0);
  assert.equal((await api.sendStep(S, 1, "x".repeat(184_320))).kind, "ok");
  assert.equal((await api.sendStep(S, 1, "é".repeat(102_400))).kind, "ok");
  assert.equal(calls.length, 2);
  assert.deepEqual(await api.join(TOKEN.slice(1)), { kind: "ok", value: { status: "gone" } });
  assert.deepEqual(await api.join(TOKEN.toUpperCase()), { kind: "ok", value: { status: "gone" } });
  assert.deepEqual(await api.pen(S, "grab" as never), { kind: "ok", value: { status: "bad", pen: null } });
  assert.deepEqual(await api.pen(S, "give", "bob"), { kind: "ok", value: { status: "bad", pen: null } });
  assert.deepEqual(await api.state("nope"), { kind: "ok", value: { status: "gone" } });
  assert.deepEqual(await api.since(S, 0), { kind: "ok", value: { status: "bad" } });
  assert.equal(calls.length, 2);
});

test("the message text goes as it is, never re-encoded", async () => {
  const { api, calls } = scripted(okBody({ status: "sent", seq: 7, part: 0, at: 1 }));
  const text = '{"type":"step",  "z":1,"a":{"b":2,"a":1}}';
  await api.sendStep(S, 7, text);
  assert.equal((calls[0].body as { p_message: string }).p_message, text);
});

test("answers: each kind checked, a wrong one malformed, failures passed on", async () => {
  const { api } = scripted(
    okBody({ status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME }),
    okBody({ status: "started", session: S, topic: TOPIC, token: TOKEN }),
    okBody({ status: "daily" }),
    okBody({ status: "joined", session: S, topic: TOPIC, me: BOB }),
    okBody({ status: "removed" }),
    okBody({ status: "holder-busy", pen: pen() }),
    okBody({ status: "holder-busy" }),
    okBody({ status: "sent", seq: 2, part: 0, at: 1 }),
    okBody({ status: "busy" }),
    okBody({ status: "nonsense" }),
    { kind: "signed-out" },
    { kind: "failed", reason: "offline" },
  );
  assert.deepEqual(await api.start("Bracket"), { kind: "ok", value: { status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME } });
  assert.deepEqual(await api.start("Bracket"), { kind: "failed", reason: "malformed" }, "a key missing");
  assert.deepEqual(await api.start("Bracket"), { kind: "ok", value: { status: "daily" } });
  assert.deepEqual(await api.join(TOKEN), { kind: "ok", value: { status: "joined", session: S, topic: TOPIC, me: BOB } });
  assert.deepEqual(await api.join(TOKEN), { kind: "ok", value: { status: "removed" } });
  const p = await api.pen(S, "take");
  assert.ok(p.kind === "ok" && p.value.status === "holder-busy" && p.value.pen?.rev === 3);
  assert.deepEqual(await api.pen(S, "take"), { kind: "failed", reason: "malformed" }, "a refusal still carries the pen");
  assert.deepEqual(await api.sendStep(S, 1, "{}"), { kind: "failed", reason: "malformed" }, "the server said it took a different step");
  assert.deepEqual(await api.sendStep(S, 2, "{}"), { kind: "ok", value: { status: "busy" } });
  assert.deepEqual(await api.stop(S), { kind: "failed", reason: "malformed" });
  assert.deepEqual(await api.leave(S), { kind: "signed-out" });
  assert.deepEqual(await api.state(S), { kind: "failed", reason: "offline" });
});

test("a design name is trimmed and cut to 100 characters before it is sent", async () => {
  const { api, calls } = scripted();
  await api.start("  Bracket  ");
  await api.start("n".repeat(101));
  await api.start("   ");
  assert.deepEqual(calls.map((c) => (c.body as { p_design_name: string }).p_design_name), ["Bracket", "n".repeat(100), "Untitled"]);
});

test("the join link's token is read from the address's fragment only", () => {
  assert.equal(liveTokenFrom(`#live=${TOKEN}`), TOKEN);
  assert.equal(liveTokenFrom(`#live=${TOKEN}x`), null);
  assert.equal(liveTokenFrom(`#live=${TOKEN.slice(1)}`), null);
  assert.equal(liveTokenFrom(`?live=${TOKEN}`), null);
  assert.equal(liveTokenFrom(""), null);
});

test("seeded: random damage to a good state is always refused or read back unchanged", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const good = stateFrom(state());
  for (let i = 0; i < 500; i++) {
    const v = JSON.parse(JSON.stringify(state()));
    const paths: [Record<string, unknown>, string][] = [];
    const walk = (o: Record<string, unknown>) => { for (const k of Object.keys(o)) { paths.push([o, k]); if (o[k] && typeof o[k] === "object") walk(o[k] as Record<string, unknown>); } };
    walk(v);
    const [o, k] = paths[Math.floor(rnd() * paths.length)];
    const choice = Math.floor(rnd() * 5);
    if (choice === 0) delete o[k];
    else if (choice === 1) o[k] = null;
    else if (choice === 2) o[k] = "x";
    else if (choice === 3) o[k] = -1;
    else o[k + "_extra"] = 1;
    if (JSON.stringify(v) === JSON.stringify(state())) continue; // the "damage" changed nothing (null over null)
    const read = stateFrom(v);
    // Either refused, or (a change the shape allows, like a name becoming null) read exactly as sent.
    if (read !== null && JSON.stringify(read) === JSON.stringify(good)) assert.fail(`damage ${choice} at ${k} went unnoticed`);
  }
});
