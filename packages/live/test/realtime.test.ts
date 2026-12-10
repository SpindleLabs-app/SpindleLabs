// realtime.ts against the real @supabase/realtime-js and a fake Realtime server speaking its wire protocol
// (fake-phoenix.ts): private joins with the token, refusals, database broadcasts, browser broadcasts that don't echo,
// presence, fresh tokens, a token running out, dropped connections. Then two LiveLinks talking through it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { presenceOf, realtimeSocket, realtimeUrl } from "../src/realtime.ts";
import { LiveLink, type ChannelState, type LiveChannel } from "../src/link.ts";
import type { LiveMessage } from "../src/messages.ts";
import { FakeRealtimeServer } from "./fake-phoenix.ts";
import { ME, OTHER, S, TOPIC, ScriptCalls, encodeStep } from "./realtime-helpers.ts";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 3_000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await wait(5);
  }
}

function socketFor(server: FakeRealtimeServer, token: () => string | null) {
  return realtimeSocket({
    url: "https://abcdefghijklmnop.supabase.co",
    anonKey: "anon-key",
    accessToken: async () => token(),
    transport: server.transport(),
    heartbeatIntervalMs: 40,
    reconnectAfterMs: () => 20,
    timeoutMs: 400,
    reopenFirstMs: 30,
    reopenMaxMs: 120,
  });
}

function watch(ch: LiveChannel) {
  const states: ChannelState[] = [];
  const heard: { event: string; payload: unknown }[] = [];
  const presence: Record<string, unknown[]>[] = [];
  ch.onState((s) => states.push(s));
  ch.onBroadcast((event, payload) => heard.push({ event, payload }));
  ch.onPresence((p) => presence.push(p));
  return { states, heard, presence, now: () => states.at(-1) };
}

test("realtimeUrl: wss for a project, ws for a local http one", () => {
  assert.equal(realtimeUrl("https://abc.supabase.co"), "wss://abc.supabase.co/realtime/v1");
  assert.equal(realtimeUrl("http://127.0.0.1:54321"), "ws://127.0.0.1:54321/realtime/v1");
});

test("presenceOf drops the library's presence_ref and keeps each payload", () => {
  assert.deepEqual(presenceOf({ a: [{ presence_ref: "x", user: "a", name: "Ben" }], b: "junk", c: [7] }), { a: [{ user: "a", name: "Ben" }], c: [7] });
});

test("private joins carry the token; a refused topic never joins; the database's broadcasts arrive", async () => {
  const server = new FakeRealtimeServer();
  server.allow = (token, topic) => token === "t1" && topic.startsWith(`live:${TOPIC}:`);
  const sock = socketFor(server, () => "t1");
  const steps = watch(sock.open(`live:${TOPIC}:steps`, null));
  const other = watch(sock.open(`live:${"9".repeat(32)}:steps`, null));
  await until("steps joined", () => steps.now() === "joined");
  const join = server.heard.find((h) => h.event === "phx_join" && h.topic === `realtime:live:${TOPIC}:steps`);
  assert.ok(join);
  assert.equal((join.payload as { config: { private: boolean } }).config.private, true);
  assert.equal((join.payload as { access_token: string }).access_token, "t1");
  server.fromDatabase(`live:${TOPIC}:steps`, "synced", { session: S, seq: 4 });
  await until("broadcast", () => steps.heard.length === 1);
  assert.deepEqual(steps.heard[0], { event: "synced", payload: { session: S, seq: 4 } });
  await wait(100);
  assert.notEqual(other.now(), "joined", "a topic the rules refuse");
  assert.equal(other.heard.length, 0);
  sock.close();
});

test("a browser's broadcast reaches the others, not itself; presence shows each key's payload", async () => {
  const server = new FakeRealtimeServer();
  const a = socketFor(server, () => "ta");
  const b = socketFor(server, () => "tb");
  const airA = a.open(`live:${TOPIC}:air`, ME);
  const airB = b.open(`live:${TOPIC}:air`, OTHER);
  const wa = watch(airA);
  const wb = watch(airB);
  await until("both joined", () => wa.now() === "joined" && wb.now() === "joined");
  airA.track({ user: ME, name: "Ben", kernel: "k1" });
  airB.track({ user: OTHER, name: "Sam", kernel: "k1" });
  await until("presence", () => Object.keys(wb.presence.at(-1) ?? {}).length === 2);
  assert.deepEqual(wb.presence.at(-1)?.[ME], [{ user: ME, name: "Ben", kernel: "k1" }]);
  airA.send("air", { type: "pointer", x: 1 });
  await until("pointer", () => wb.heard.length === 1);
  await wait(30);
  assert.deepEqual(wb.heard, [{ event: "air", payload: { type: "pointer", x: 1 } }]);
  assert.equal(wa.heard.length, 0, "no echo");
  // B leaves: A's presence loses B.
  airB.leave();
  await until("presence after leave", () => Object.keys(wa.presence.at(-1) ?? {}).length === 1);
  a.close();
  b.close();
});

test("a fresh token reaches the server on the heartbeat", async () => {
  const server = new FakeRealtimeServer();
  let token = "old";
  const sock = socketFor(server, () => token);
  const w = watch(sock.open(`live:${TOPIC}:steps`, null));
  await until("joined", () => w.now() === "joined");
  assert.deepEqual(server.tokensOn(`live:${TOPIC}:steps`), ["old"]);
  token = "new";
  await until("new token", () => server.tokensOn(`live:${TOPIC}:steps`)[0] === "new");
  sock.close();
});

test("a channel the server closes (token ran out) is opened again by itself", async () => {
  const server = new FakeRealtimeServer();
  const sock = socketFor(server, () => "t");
  const w = watch(sock.open(`live:${TOPIC}:steps`, null));
  await until("joined", () => w.now() === "joined");
  server.expire(`live:${TOPIC}:steps`);
  await until("thrown off", () => w.now() === "joining");
  await until("joined again", () => w.now() === "joined");
  server.fromDatabase(`live:${TOPIC}:steps`, "synced", { session: S, seq: 1 });
  await until("hears again", () => w.heard.length === 1);
  sock.close();
});

test("a dropped connection: joining, then joined again by the library", async () => {
  const server = new FakeRealtimeServer();
  const sock = socketFor(server, () => "t");
  const w = watch(sock.open(`live:${TOPIC}:air`, ME));
  await until("joined", () => w.now() === "joined");
  server.dropAll();
  await until("dropped", () => w.now() === "joining");
  await until("rejoined", () => w.now() === "joined");
  assert.deepEqual(w.states, ["joined", "joining", "joined"]);
  sock.close();
});

test("leave: the server is told, and nothing more arrives", async () => {
  const server = new FakeRealtimeServer();
  const sock = socketFor(server, () => "t");
  const ch = sock.open(`live:${TOPIC}:steps`, null);
  const w = watch(ch);
  await until("joined", () => w.now() === "joined");
  ch.leave();
  await until("left", () => server.heard.some((h) => h.event === "phx_leave"));
  server.fromDatabase(`live:${TOPIC}:steps`, "synced", { session: S, seq: 1 });
  await wait(50);
  assert.equal(w.heard.length, 0);
  sock.close();
});

test("two LiveLinks through the real library: a step, presence, a pointer, and back after a drop", async () => {
  const server = new FakeRealtimeServer();
  const calls = new ScriptCalls();
  const mk = (me: string, name: string, token: string) =>
    new LiveLink({ session: S, topic: TOPIC, me, name, kernel: "k1", socket: socketFor(server, () => token), calls: calls.calls() });
  const ben = mk(ME, "Ben", "tb");
  const sam = mk(OTHER, "Sam", "ts");
  const got: LiveMessage[] = [];
  sam.on((m) => got.push(m));
  await until("both open", () => ben.status() === "open" && sam.status() === "open");
  await until("presence", () => sam.people().length === 2 && ben.people().length === 2);
  assert.deepEqual(got.filter((m) => m.type === "hello").map((m) => (m as { name: string }).name), ["Ben"]);
  server.fromDatabase(`live:${TOPIC}:steps`, "step", { session: S, seq: 1, part: 0, of: 1, author: ME, at: 5, message: encodeStep(1) });
  ben.send({ type: "pointer", session: S, user: ME, x: 10, y: 20, z: 30 });
  await until("step and pointer", () => got.some((m) => m.type === "step") && got.some((m) => m.type === "pointer"));
  server.dropAll();
  await until("connecting", () => sam.status() === "connecting");
  await until("open again", () => sam.status() === "open" && ben.status() === "open");
  await until("presence again", () => sam.people().length === 2);
  ben.close();
  await until("bye", () => got.some((m) => m.type === "bye"));
  sam.close();
});
