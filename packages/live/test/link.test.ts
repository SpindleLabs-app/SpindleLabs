// The link (LV1c), case by case with hand-worked timings and answers: envelopes, the outbox (busy, lost answers,
// sync-needed), pointers, the pen's heartbeat, presence, moving topic, ending, catching up page by page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { envelopeFrom, pieceFrom, refusalWords, POINTER_GAP_MS, RETRY_FIRST_MS, RETRY_MAX_MS, WAITING_AFTER_MS, type LinkNotice } from "../src/link.ts";
import { encodeMessage, type ChunkMessage, type LiveMessage } from "../src/messages.ts";
import { STEP_ANSWERS } from "@fission/account";
import { LIVE_LIMITS } from "../src/rules.ts";
import { H0, H1, H2, ME, OTHER, S, THIRD, TOPIC, lost, makeLink, ok, settle, step } from "./link-script.ts";

const env = (seq: number, message: string, extra: Record<string, unknown> = {}) => ({ session: S, seq, part: 0, of: 1, author: OTHER, at: 1234, message, ...extra });
const chunk = (seq: number, part: number, of: number, text = "x"): ChunkMessage => ({ type: "chunk", session: S, seq, part, of, hash: H2, text });
const sent = (seq: number, part = 0, at = 0) => ok({ status: "sent", seq, part, at });

test("a step envelope: the server's author and time replace the browser's", () => {
  // The step's own text says author ME at 0; the envelope (the server) says OTHER at 1234: the envelope is the truth.
  const e = envelopeFrom(S, env(3, encodeMessage(step(3))));
  assert.ok(e && "piece" in e);
  assert.equal(e.piece.type, "step");
  assert.equal((e.piece as { author: string }).author, OTHER);
  assert.equal((e.piece as { at: number }).at, 1234);
  assert.deepEqual((e.piece as { diff: unknown }).diff, [{ path: ["a"], set: 3 }]);
});

test("a step envelope that doesn't match is refused whole", () => {
  const text = encodeMessage(step(3));
  assert.equal(envelopeFrom(S, env(4, text)), null, "seq differs from the message's");
  assert.equal(envelopeFrom(S, env(3, text, { part: 1, of: 2 })), null, "a step is part 0 of 1");
  assert.equal(envelopeFrom(S, env(3, text, { session: OTHER })), null, "another session");
  assert.equal(envelopeFrom(S, env(3, text, { extra: 1 })), null, "a key too many");
  const missing: Record<string, unknown> = env(3, text);
  delete missing.at;
  assert.equal(envelopeFrom(S, missing), null, "a key missing");
  assert.equal(envelopeFrom(S, env(3, text, { author: "Ben" })), null, "author not an id");
  assert.equal(envelopeFrom(S, env(3, text, { at: -1 })), null, "time below 0");
  assert.equal(envelopeFrom(S, env(3, text.replace('"seq":3', '"seq":3,"x":1'))), null, "the message fails its own checks");
  assert.equal(envelopeFrom(S, env(3, 42 as unknown as string)), null, "message not text");
  assert.equal(envelopeFrom(S, [env(3, text)]), null, "not an object");
  assert.equal(envelopeFrom(S, env(3, encodeMessage({ type: "pointer", session: S, user: OTHER, x: 0, y: 0, z: 0 }))), null, "not a step or chunk");
});

test("a chunk envelope must agree on seq, part and of; past the limit of pieces it's refused", () => {
  const text = encodeMessage(chunk(5, 1, 3));
  const good = envelopeFrom(S, env(5, text, { part: 1, of: 3 }));
  assert.ok(good && "piece" in good && good.piece.type === "chunk");
  assert.equal(envelopeFrom(S, env(5, text, { part: 2, of: 3 })), null);
  assert.equal(envelopeFrom(S, env(5, text, { part: 1, of: 4 })), null);
  assert.equal(envelopeFrom(S, env(5, text, { part: 3, of: 3 })), null, "part must be below of");
  assert.equal(envelopeFrom(S, env(5, text, { part: 1, of: LIVE_LIMITS.chunksMax + 1 })), null);
  assert.ok(pieceFrom(S, 5, 1, 3, OTHER, 1, text));
});

test("an envelope too big to broadcast says fetch; anything else in its place is refused", () => {
  const f = { session: S, seq: 7, part: 0, of: 1, author: OTHER, at: 9, fetch: true };
  assert.deepEqual(envelopeFrom(S, f), { fetch: { seq: 7, part: 0, of: 1 } });
  assert.equal(envelopeFrom(S, { ...f, fetch: false }), null);
  assert.equal(envelopeFrom(S, { ...f, fetch: "yes" }), null);
  assert.equal(envelopeFrom(S, { ...f, message: "{}" }), null, "both fetch and message");
});

test("a fetch envelope is read back with live_since and passed on as if broadcast", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  const got: LiveMessage[] = [];
  link.on((m) => got.push(m));
  calls.answer("since", ok({ status: "ok", lastSeq: 7, steps: [{ seq: 7, part: 0, of: 1, author: OTHER, at: 77, message: encodeMessage(step(7)) }], next: null }));
  socket.ch(":steps").hear("step", { session: S, seq: 7, part: 0, of: 1, author: OTHER, at: 9, fetch: true });
  await settle();
  assert.deepEqual(calls.of("since")[0].args, [S, 7, 0]);
  assert.equal(got.length, 1);
  assert.equal((got[0] as { author: string; at: number }).author, OTHER);
  assert.equal((got[0] as { at: number }).at, 77, "the stored row's time");
});

test("status: open only while both channels are joined", () => {
  const { link, socket } = makeLink();
  const seen: string[] = [];
  link.onStatus((s) => seen.push(s));
  assert.equal(link.status(), "connecting");
  socket.ch(":steps").state("joined");
  assert.equal(link.status(), "connecting");
  socket.ch(":air").state("joined");
  assert.equal(link.status(), "open");
  socket.ch(":air").state("joining");
  assert.equal(link.status(), "connecting");
  socket.ch(":air").state("joined");
  assert.deepEqual(seen, ["open", "connecting", "open"]);
  // The air channel says who we are on each join.
  assert.deepEqual(socket.ch(":air").tracked, [
    { user: ME, name: "Ben", kernel: "k1" },
    { user: ME, name: "Ben", kernel: "k1" },
  ]);
  assert.equal(socket.ch(":air").topic, `live:${TOPIC}:air:${ME}`, "our own air topic");
  assert.equal(socket.ch(":air").presenceKey, ME);
  assert.equal(socket.ch(":steps").topic, `live:${TOPIC}:steps`);
  assert.equal(socket.ch(":steps").presenceKey, null);
});

test("busy: the same step is tried again after 250, 500, 1000 ms, then sent once", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  const busy = ok({ status: "busy" });
  calls.answer("sendStep", busy, busy, busy, sent(1, 0, 42), sent(2));
  link.post([step(1), step(2)]);
  await settle();
  // Tries at 0; then waits 250 (0.25 s), 500 and 1000: tries at 250, 750, 1750 (the fourth answered "sent"); step 2
  // goes straight after, at 1750.
  const at: number[] = [clock.now()];
  for (const t of [249, 1, 499, 1, 999, 1]) {
    const before = calls.of("sendStep").length;
    await clock.advance(t);
    if (calls.of("sendStep").length > before) at.push(clock.now());
  }
  assert.deepEqual(at, [0, 250, 750, 1750]);
  assert.equal(calls.of("sendStep").length, 5);
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [1, 1, 1, 1, 2]);
  assert.deepEqual(notes, [
    { kind: "sent", seq: 1, part: 0, at: 42, copy: false },
    { kind: "sent", seq: 2, part: 0, at: 0, copy: false },
  ]);
  assert.equal(link.waiting(), 0);
});

/** Everything notified, "waiting" as true (said) or false (over). */
const waits = (link: ReturnType<typeof makeLink>["link"]) => {
  const said: (boolean | string)[] = [];
  link.onNotice((n) => said.push(n.kind === "waiting" ? n.words !== null : n.kind));
  return said;
};

test("busy for WAITING_AFTER_MS: said once, and over as soon as it is sent (app hunt 22 Dec, A7-7)", async () => {
  const { link, calls, clock } = makeLink();
  const said = waits(link);
  calls.answer("sendStep", ...Array(8).fill(ok({ status: "busy" })), sent(1), sent(2));
  link.post([step(1), step(2)]);
  await settle();
  // Tries at 0, 250, 750, 1750, 3750, 7750, 11750, 15750 (busy) and 19750 (sent). WAITING_AFTER_MS is 10 s, so the
  // first busy answer at least 10 s after the first one is at 11750; the one at 15750 says nothing more.
  assert.equal(WAITING_AFTER_MS, 10_000);
  await clock.advance(11_749);
  assert.deepEqual(said, []);
  await clock.advance(1);
  assert.deepEqual(said, [true]);
  await clock.advance(4_000);
  assert.deepEqual(said, [true]);
  await clock.advance(4_000);
  assert.deepEqual(said, [true, false, "sent", "sent"]);
});

test("a short busy spell says nothing; what is waiting dropped, or refused, ends the words", async () => {
  const short = makeLink();
  const a = waits(short.link);
  // Two spells of 7750 ms each (six busy answers, then sent): neither reaches 10 s, and they don't add up.
  const spell = Array(6).fill(ok({ status: "busy" }));
  short.calls.answer("sendStep", ...spell, sent(1), ...spell, sent(2));
  short.link.post([step(1), step(2)]);
  await short.clock.advance(24_000);
  assert.deepEqual(a, ["sent", "sent"]);

  const dropped = makeLink();
  const b = waits(dropped.link);
  dropped.calls.answer("sendStep", ...Array(9).fill(ok({ status: "busy" })));
  dropped.link.post([step(1)]);
  await dropped.clock.advance(12_000);
  dropped.link.clearOutbox();
  assert.deepEqual(b, [true, false]);

  const refused = makeLink();
  const c = waits(refused.link);
  refused.calls.answer("sendStep", ...Array(7).fill(ok({ status: "busy" })), ok({ status: "not-holder" }));
  refused.link.post([step(1)]);
  await refused.clock.advance(16_000);
  assert.deepEqual(c, [true, false, "refused"]);
});

test("the wait after busy doubles up to RETRY_MAX_MS and starts afresh after a send", async () => {
  const { link, calls, clock } = makeLink();
  const busy = ok({ status: "busy" });
  calls.answer("sendStep", ...Array(8).fill(busy), sent(1), busy, sent(2));
  link.post([step(1), step(2)]);
  const at: number[] = [0];
  for (let i = 0; i < 40_000; i += 10) {
    const before = calls.of("sendStep").length;
    await clock.advance(10);
    for (let k = before; k < calls.of("sendStep").length; k++) at.push(clock.now());
  }
  const gaps = at.slice(1).map((t, i) => t - at[i]);
  // Eight busy answers for step 1 (tries at 0, 250, 750, 1750, 3750, 7750, 11750, 15750): waits 250, 500, 1000,
  // 2000, then the cap 4000 each time; sent at 19750. Step 2 goes in the same moment (0); busy; the wait starts
  // afresh at 250.
  assert.deepEqual(gaps, [250, 500, 1000, 2000, RETRY_MAX_MS, RETRY_MAX_MS, RETRY_MAX_MS, RETRY_MAX_MS, 0, RETRY_FIRST_MS]);
});

test("an answer lost on the way back, then bad-seq: the step is read back and counted once", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  const text = encodeMessage(step(4));
  calls.answer("sendStep", lost, ok({ status: "bad-seq" }));
  calls.answer("since", ok({ status: "ok", lastSeq: 4, steps: [{ seq: 4, part: 0, of: 1, author: ME, at: 400, message: text }], next: null }));
  link.post([step(4)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.deepEqual(calls.of("since")[0].args, [S, 4, 0]);
  assert.deepEqual(notes, [{ kind: "sent", seq: 4, part: 0, at: 400, copy: false }]);
});

test("an answer lost, then bad-seq, and the server holds a different step 4: refused with plain words", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", lost, ok({ status: "bad-seq" }));
  calls.answer("since", ok({ status: "ok", lastSeq: 4, steps: [{ seq: 4, part: 0, of: 1, author: OTHER, at: 400, message: encodeMessage(step(4, { label: "Theirs" })) }], next: null }));
  link.post([step(4), step(5)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.deepEqual(notes, [{ kind: "refused", seq: 4, status: "bad-seq", words: refusalWords("bad-seq") }]);
  assert.equal(link.waiting(), 0, "what was waiting behind it is dropped");
});

test("bad-seq without a lost answer is refused at once (nothing read back)", async () => {
  const { link, calls } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", ok({ status: "bad-seq" }));
  link.post([step(4)]);
  await settle();
  assert.equal(calls.of("since").length, 0);
  assert.equal(notes[0].kind, "refused");
});

test("a chunk sent again after a lost answer and refused bad-part is held already", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", sent(6, 0), lost, ok({ status: "bad-part" }), sent(6, 2));
  link.post([chunk(6, 0, 3), chunk(6, 1, 3), chunk(6, 2, 3)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.deepEqual(notes.map((n) => n.kind === "sent" && `${n.seq}/${n.part}`), ["6/0", "6/1", "6/2"]);
  assert.equal(calls.of("since").length, 0, "a half-sent change can't be read back");
});

test("sync-needed pauses the outbox until a fresh copy is sent first", async () => {
  const { link, calls } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", ok({ status: "sync-needed" }));
  link.post([step(9), step(10)]);
  await settle();
  assert.deepEqual(notes, [{ kind: "sync-needed", seq: 9 }]);
  assert.equal(calls.of("sendStep").length, 1, "nothing else is sent while paused");
  link.post([step(11)]);
  await settle();
  assert.equal(calls.of("sendStep").length, 1);
  calls.answer("sendStep", sent(8, 0), sent(8, 1), sent(9), sent(10), sent(11));
  link.resend([chunk(8, 0, 2), chunk(8, 1, 2)]);
  await settle();
  assert.deepEqual(calls.of("sendStep").slice(1).map((c) => c.args[1]), [8, 8, 9, 10, 11]);
  assert.deepEqual(notes.slice(1).map((n) => n.kind === "sent" && `${n.copy ? "copy " : ""}${n.seq}/${n.part}`), ["copy 8/0", "copy 8/1", "9/0", "10/0", "11/0"]);
});

test("sync-needed again for the same piece after a fresh copy: refused as too big, not asked for ever", async () => {
  const { link, calls } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  const need = ok({ status: "sync-needed" });
  calls.answer("sendStep", need, sent(8), need);
  link.post([chunk(9, 0, 2)]);
  await settle();
  link.resend([chunk(8, 0, 1)]);
  await settle();
  assert.deepEqual(notes.map((n) => n.kind), ["sync-needed", "sent", "refused"]);
  assert.equal((notes[2] as { status: string }).status, "too-big");
});

test("pointers: at most one per POINTER_GAP_MS (4 a second), the latest winning; 0.9x the gap waits, 1.1x goes at once", async () => {
  assert.equal(POINTER_GAP_MS, 250);
  const { link, socket, clock } = makeLink();
  socket.joinAll();
  const air = socket.ch(":air");
  const p = (x: number): LiveMessage => ({ type: "pointer", session: S, user: ME, x, y: 0, z: 0 });
  link.send(p(1)); // the first goes at once (t = 0)
  await clock.advance(0);
  for (let x = 2; x <= 40; x++) {
    link.send(p(x)); // 39 more within 200 ms: only the last is sent, at 250
    await clock.advance(5);
  }
  await clock.advance(POINTER_GAP_MS);
  assert.deepEqual(air.sent.map((s) => s.payload.x), [1, 40]);
  // Last sent at 250. 0.9x the gap later (225 -> 475): held until 500. 1.1x after that one (500 + 275 = 775): at once.
  await clock.advance(475 - clock.now());
  link.send(p(50));
  await clock.advance(0);
  assert.equal(air.sent.length, 2, "0.9x the gap: still waiting");
  await clock.advance(499 - clock.now());
  assert.equal(air.sent.length, 2, "1 ms before the gap: still waiting");
  await clock.advance(1);
  assert.equal(air.sent.length, 3, "sent at exactly the gap");
  await clock.advance(775 - clock.now());
  link.send(p(60));
  await clock.advance(0);
  assert.equal(air.sent.length, 4, "1.1x the gap: at once");
  assert.equal(air.sent.every((s) => s.event === "air"), true);
});

test("pointers: never the same place twice running; a skipped repeat doesn't restart the gap; after a drop it goes again", async () => {
  const { link, socket, clock } = makeLink();
  socket.joinAll();
  const air = socket.ch(":air");
  const p = (x: number, y = 0, z = 0): LiveMessage => ({ type: "pointer", session: S, user: ME, x, y, z });
  link.send(p(1, 2, 3)); // t = 0: sent
  await clock.advance(0);
  link.send(p(1, 2, 3)); // the same place: nothing, at 250 or ever
  await clock.advance(1_000);
  assert.deepEqual(air.sent.map((s) => [s.payload.x, s.payload.y, s.payload.z]), [[1, 2, 3]]);
  // Moved away and back within one gap: the latest (back where it was) is a repeat of the last sent, so nothing goes.
  link.send(p(1, 2, 4)); // t = 1000: at once (a different place)
  await clock.advance(0);
  link.send(p(1, 2, 5));
  link.send(p(1, 2, 4));
  await clock.advance(POINTER_GAP_MS);
  assert.deepEqual(air.sent.map((s) => s.payload.z), [3, 4]);
  // Any one of x, y or z changing is a move.
  for (const [x, y, z] of [[2, 2, 4], [2, 3, 4], [2, 3, 5]]) {
    link.send(p(x, y, z));
    await clock.advance(POINTER_GAP_MS);
  }
  assert.equal(air.sent.length, 5);
  // The skipped repeat at 1250 didn't count as a send: a new place right after goes at once.
  const before = air.sent.length;
  await clock.advance(POINTER_GAP_MS);
  link.send(p(2, 3, 5)); // repeat: skipped
  await clock.advance(0);
  link.send(p(9, 9, 9)); // a new place, a whole gap after the last real send: at once
  await clock.advance(0);
  assert.equal(air.sent.length, before + 1);
  // The connection dropping and coming back: the same place goes again (the others may have faded it out meanwhile).
  air.state("joining");
  air.state("joined");
  await clock.advance(POINTER_GAP_MS);
  link.send(p(9, 9, 9));
  await clock.advance(0);
  assert.equal(air.sent.length, before + 2);
  assert.deepEqual(air.sent.at(-1)!.payload, air.sent.at(-2)!.payload);
});

test("pointer budget: a minute of a mouse sweeping at 60 frames a second sends at most 241 (Free plan: 2M a month)", async () => {
  const { link, socket, clock } = makeLink();
  socket.joinAll();
  const air = socket.ch(":air");
  // Every frame a new place: the most a person can send.
  for (let f = 0; f < 3_600; f++) {
    link.send({ type: "pointer", session: S, user: ME, x: f, y: 0, z: 0 });
    await clock.advance(1000 / 60);
  }
  await clock.advance(POINTER_GAP_MS);
  const perMinute = air.sent.length;
  assert.ok(perMinute >= 239 && perMinute <= 241, `${perMinute} in a minute (4 a second is 240, plus the first at once)`);
  // The last place reached the air: nothing pointed at is lost, only places in between.
  assert.equal(air.sent.at(-1)!.payload.x, 3_599);
  // A still mouse (the page sends the same place every frame) costs nothing after the first.
  const still = air.sent.length;
  for (let f = 0; f < 3_600; f++) {
    link.send({ type: "pointer", session: S, user: ME, x: 3_599, y: 0, z: 0 });
    await clock.advance(1000 / 60);
  }
  assert.equal(air.sent.length, still);
  // Two people pointing nonstop: each message counted once sent and once heard by the other, an hour's worth.
  const perHour = 2 * 2 * perMinute * 60;
  assert.ok(perHour <= 58_000, `${perHour} messages an hour`);
  assert.ok(2_000_000 / perHour >= 34, `the Free plan's month lasts ${(2_000_000 / perHour).toFixed(1)} hours of it`);
});

test("pointers are dropped while not connected, and pending ones go when the link drops", async () => {
  const { link, socket, clock } = makeLink();
  const p = (x: number): LiveMessage => ({ type: "pointer", session: S, user: ME, x, y: 0, z: 0 });
  link.send(p(1));
  await clock.advance(500);
  assert.equal(socket.ch(":air").sent.length, 0);
  socket.joinAll();
  link.send(p(2));
  await clock.advance(0);
  link.send(p(3)); // waits for the gap
  socket.ch(":air").state("joining"); // dropped: the waiting pointer goes
  socket.ch(":air").state("joined");
  await clock.advance(1_000);
  assert.deepEqual(socket.ch(":air").sent.map((s) => s.payload.x), [2]);
});

test("look, hello and bye go at once; steps and pens never go on air", async () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  link.send({ type: "look", session: S, user: ME, x: 1, y: 2, z: 3, size: 10 });
  link.send(step(1));
  link.send({ type: "pen", session: S, rev: 2, holder: ME, since: 0, asks: [] });
  assert.deepEqual(socket.ch(":air").sent.map((s) => s.payload.type), ["look"]);
});

test("pen: a newer rev wins, an older or equal one is ignored; holding starts a heartbeat every 5 s", async () => {
  const { link, calls, socket, clock } = makeLink();
  socket.joinAll();
  const pens: number[] = [];
  link.on((m) => m.type === "pen" && pens.push(m.rev));
  const pen = (rev: number, holder: string | null) => ({ type: "pen", session: S, rev, holder, since: 0, asks: [] });
  socket.ch(":steps").hear("pen", pen(3, ME));
  socket.ch(":steps").hear("pen", pen(2, OTHER)); // late: ignored
  socket.ch(":steps").hear("pen", pen(3, OTHER)); // same rev: ignored
  assert.deepEqual(pens, [3]);
  assert.equal(link.pen()?.holder, ME);
  calls.answer("pen", ok({ status: "ok", pen: { rev: 3, holder: ME, since: 0, asks: [] } }), ok({ status: "ok", pen: { rev: 3, holder: ME, since: 0, asks: [] } }));
  await clock.advance(LIVE_LIMITS.heartbeatMs - 1);
  assert.equal(calls.of("pen").length, 0, "not before 5 s");
  await clock.advance(1);
  await clock.advance(LIVE_LIMITS.heartbeatMs);
  assert.deepEqual(calls.of("pen").map((c) => c.args[1]), ["touch", "touch"]);
  socket.ch(":steps").hear("pen", pen(4, OTHER)); // handed over: the heartbeat stops
  await clock.advance(20_000);
  assert.equal(calls.of("pen").length, 2);
  assert.deepEqual(pens, [3, 4]);
});

test("a heartbeat that learns the pen moved stops; a penCall's answer is taken like a broadcast", async () => {
  const { link, calls, socket, clock } = makeLink();
  socket.joinAll();
  calls.answer("pen", ok({ status: "ok", pen: { rev: 5, holder: ME, since: 0, asks: [] } }));
  const r = await link.penCall("take");
  assert.equal(r.kind, "ok");
  assert.equal(link.pen()?.rev, 5);
  calls.answer("pen", ok({ status: "ok", pen: { rev: 6, holder: OTHER, since: 0, asks: [] } }));
  await clock.advance(LIVE_LIMITS.heartbeatMs);
  assert.equal(link.pen()?.holder, OTHER);
  await clock.advance(30_000);
  assert.equal(calls.of("pen").length, 2);
});

test("presence: newcomers come as hello, leavers as bye; air from someone not here is dropped", async () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  link.listenTo([OTHER, THIRD, ME, OTHER]); // us and a repeat are skipped
  assert.deepEqual(socket.channels.filter((c) => c.listen).map((c) => [c.topic, c.presenceKey]), [
    [`live:${TOPIC}:air:${OTHER}`, null],
    [`live:${TOPIC}:air:${THIRD}`, null],
  ], "each other member's own topic, listened to and never tracked on");
  const got: string[] = [];
  link.on((m) => got.push(`${m.type} ${"user" in m ? m.user.slice(-1) : ""}${m.type === "pointer" ? ` ${m.x}` : ""}`));
  const meta = (user: string, name: string) => [{ user, name, kernel: "k1" }];
  socket.ch(":air").presence({ [ME]: meta(ME, "Ben") });
  socket.ear(OTHER).presence({ [OTHER]: meta(OTHER, "Sam") });
  socket.ear(OTHER).hear("air", { type: "pointer", session: S, user: OTHER, x: 5, y: 0, z: 0 });
  socket.ear(THIRD).hear("air", { type: "pointer", session: S, user: THIRD, x: 6, y: 0, z: 0 }); // not here
  socket.ear(OTHER).hear("air", { type: "pointer", session: S, user: OTHER, x: 5, y: 0, z: 0, extra: 1 }); // fails its checks
  socket.ear(OTHER).hear("air", { type: "hello", session: S, user: OTHER, name: "Spoof", kernel: "k1" }); // who is here comes from presence
  socket.ear(THIRD).presence({ [THIRD]: meta(THIRD, "Ana") });
  socket.ear(OTHER).presence({});
  assert.deepEqual(got, ["hello 1", "pointer 1 5", "hello 2", "bye 1"]);
  assert.deepEqual(link.people().map((p) => p.name).sort(), ["Ana", "Ben"]);
  // No longer a member (live_state no longer lists them): no longer listened to, so no longer here.
  link.listenTo([OTHER]);
  assert.equal(socket.ear(THIRD).left, true);
  assert.deepEqual(got.at(-1), "bye 2");
  assert.deepEqual(link.people().map((p) => p.name), ["Ben"]);
});

test("LV7 B3: a pointer, look or presence claiming another member is dropped, whoever's topic it comes on", async () => {
  // Realtime carries no sender, so on one shared topic anyone could point or ask everyone to look as Sam. The server
  // lets only Sam send on Sam's own topic, so the link reads each topic as its member's: a claim of anyone else on it
  // is dropped. (Worked through: Ana (THIRD) is here; on Ana's topic, messages and presence saying "Sam" give nothing.)
  const { link, socket } = makeLink();
  socket.joinAll();
  link.listenTo([OTHER, THIRD]);
  const got: string[] = [];
  link.on((m) => got.push(`${m.type} ${(m as { user: string }).user.slice(-1)}`));
  socket.ear(THIRD).presence({ [THIRD]: [{ user: THIRD, name: "Ana", kernel: "k1" }] });
  assert.deepEqual(got, ["hello 2"]);
  // Sam has left (nothing on Sam's topic); Ana's connection keeps him "here" and speaks as him.
  socket.ear(THIRD).presence({ [THIRD]: [{ user: THIRD, name: "Ana", kernel: "k1" }], [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  socket.ear(THIRD).hear("air", { type: "look", session: S, user: OTHER, x: 1, y: 2, z: 3, size: 4 });
  socket.ear(THIRD).hear("air", { type: "pointer", session: S, user: OTHER, x: 1, y: 0, z: 0 });
  assert.deepEqual(got, ["hello 2"], "nothing as Sam");
  assert.deepEqual(link.people().map((p) => p.user), [THIRD]);
  // Sam really here: his own topic. Ana still can't speak for him, and he can't speak for Ana.
  socket.ear(OTHER).presence({ [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  socket.ear(THIRD).hear("air", { type: "look", session: S, user: OTHER, x: 1, y: 2, z: 3, size: 4 });
  socket.ear(OTHER).hear("air", { type: "pointer", session: S, user: THIRD, x: 9, y: 0, z: 0 });
  socket.ear(OTHER).hear("air", { type: "pointer", session: S, user: OTHER, x: 7, y: 0, z: 0 });
  assert.deepEqual(got, ["hello 2", "hello 1", "pointer 1"]);
  // Anything on our own topic (only we may send there) is never read as someone else's.
  socket.ch(":air").hear("air", { type: "look", session: S, user: OTHER, x: 1, y: 2, z: 3, size: 4 });
  assert.equal(got.length, 3);
});

test("moved and ended: the members' topics are left; on the new topic they are listened to again", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  link.listenTo([OTHER]);
  const old = socket.ear(OTHER);
  old.presence({ [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  const NEW = "f".repeat(32);
  calls.answer("state", ok({ status: "ok", topic: NEW }));
  socket.ch(":steps").hear("moved", { session: S });
  await settle();
  assert.equal(old.left, true);
  assert.equal(socket.ear(OTHER).topic, `live:${NEW}:air:${OTHER}`);
  assert.equal(socket.ch(":air").topic, `live:${NEW}:air:${ME}`);
  link.close();
  assert.equal(socket.ear(OTHER).left, true);
  link.listenTo([THIRD]);
  assert.equal(socket.channels.some((c) => c.topic.endsWith(THIRD)), false, "closed: nobody listened to");
});

test("serverState listens to the members it lists", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  calls.answer("state", ok({ status: "ok", lastSeq: 0, syncSeq: null, pen: { rev: 1, holder: ME, since: 0, asks: [] }, members: [{ id: ME, name: "Ben" }, { id: OTHER, name: "Sam" }] }));
  await link.serverState();
  assert.deepEqual(socket.channels.filter((c) => c.listen).map((c) => c.topic), [`live:${TOPIC}:air:${OTHER}`]);
});

test("moved: the link follows the session to its new topic; if it was us, it ends as removed", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  const NEW = "f".repeat(32);
  calls.answer("state", ok({ status: "ok", topic: NEW }));
  socket.ch(":steps").hear("moved", { session: S });
  await settle();
  assert.equal(link.status(), "connecting");
  assert.equal(socket.ch(":steps").topic, `live:${NEW}:steps`);
  assert.equal(socket.channels.filter((c) => c.left).length, 2, "the old channels are left");
  socket.joinAll();
  assert.equal(link.status(), "open");
  calls.answer("state", ok({ status: "not-member" }));
  socket.ch(":steps").hear("moved", { session: S });
  await settle();
  assert.equal(link.status(), "closed");
  assert.equal(link.ended(), "removed");
  assert.deepEqual(notes.map((n) => n.kind), ["members", "ended"]);
});

test("ended: closed for good, nothing more is passed on, the socket closes", async () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  const got: LiveMessage[] = [];
  link.on((m) => got.push(m));
  socket.ch(":steps").hear("ended", { session: S });
  assert.equal(link.status(), "closed");
  assert.equal(link.ended(), "ended");
  assert.ok(socket.closed);
  socket.ch(":steps").hear("step", env(1, encodeMessage(step(1))));
  socket.ch(":steps").state("joined");
  assert.equal(got.length, 0);
  assert.equal(link.status(), "closed");
  link.post([step(1)]);
  assert.equal(link.waiting(), 0);
});

test("synced is a head; members a notice; anything malformed is counted, not acted on", () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  const heads: number[] = [];
  const notes: string[] = [];
  link.onHead((s) => heads.push(s));
  link.onNotice((n) => notes.push(n.kind));
  const steps = socket.ch(":steps");
  steps.hear("synced", { session: S, seq: 12 });
  steps.hear("synced", { session: S, seq: -1 });
  steps.hear("synced", { session: OTHER, seq: 13 });
  steps.hear("members", { session: S });
  steps.hear("members", { session: S, who: ME });
  steps.hear("pen", { type: "pen", session: S, rev: 0, holder: null, since: 0, asks: [] });
  steps.hear("ended", { session: OTHER });
  assert.deepEqual(heads, [12]);
  assert.deepEqual(notes, ["members"]);
  assert.equal(link.refused, 5);
  assert.equal(link.status(), "open");
});

test("catch-up reads every page; status sync fetches the copy, then the steps after it", async () => {
  const { link, calls } = makeLink();
  const row = (seq: number, part = 0, of = 1) => ({ seq, part, of, author: OTHER, at: seq, message: of === 1 ? encodeMessage(step(seq)) : encodeMessage(chunk(seq, part, of)) });
  // Steps after 3: a page with 4 and the first half of big change 5, then the second half and 6.
  calls.answer(
    "since",
    ok({ status: "ok", lastSeq: 6, steps: [row(4), row(5, 0, 2)], next: { seq: 5, part: 1 } }),
    ok({ status: "ok", lastSeq: 6, steps: [row(5, 1, 2), row(6)], next: null }),
  );
  const r = await link.catchUp(3);
  assert.deepEqual(calls.of("since").map((c) => c.args.slice(1)), [[4, 0], [5, 1]]);
  assert.equal(r?.lastSeq, 6);
  assert.deepEqual(r?.messages.map((m) => `${m.type} ${(m as { seq: number }).seq}`), ["step 4", "chunk 5", "chunk 5", "step 6"]);
  // Older than the copy: the copy (two pages), then the steps after it.
  const copyPart = (part: number) => ({ part, message: encodeMessage({ ...chunk(10, part, 2), hash: H1 }) });
  calls.answer("since", ok({ status: "sync", lastSeq: 11, syncSeq: 10 }), ok({ status: "ok", lastSeq: 11, steps: [row(11)], next: null }));
  calls.answer("sync", ok({ status: "ok", seq: 10, hash: H1, of: 2, parts: [copyPart(0)], next: 1 }), ok({ status: "ok", seq: 10, hash: H1, of: 2, parts: [copyPart(1)], next: null }));
  const s = await link.catchUp(1);
  assert.deepEqual(calls.of("sync").map((c) => c.args[1]), [0, 1]);
  assert.deepEqual(calls.of("since").slice(2).map((c) => c.args.slice(1)), [[2, 0], [11, 0]]);
  assert.deepEqual(s?.messages.map((m) => `${m.type} ${(m as { seq: number }).seq}`), ["chunk 10", "chunk 10", "step 11"]);
  assert.equal(s?.lastSeq, 11);
});

test("a copy replaced while being read is read again from the start; no answer gives null", async () => {
  const { link, calls } = makeLink();
  const part = (seq: number, hash: string, p: number) => ({ part: p, message: encodeMessage({ ...chunk(seq, p, 2), hash }) });
  calls.answer(
    "sync",
    ok({ status: "ok", seq: 10, hash: H1, of: 2, parts: [part(10, H1, 0)], next: 1 }),
    ok({ status: "ok", seq: 12, hash: H2, of: 2, parts: [part(12, H2, 1)], next: null }), // a newer copy meanwhile
    ok({ status: "ok", seq: 12, hash: H2, of: 2, parts: [part(12, H2, 0), part(12, H2, 1)], next: null }),
  );
  calls.answer("since", ok({ status: "ok", lastSeq: 12, steps: [], next: null }));
  const r = await link.fullSync();
  assert.deepEqual(r?.messages.map((m) => (m as ChunkMessage).hash), [H2, H2]);
  calls.answer("sync", lost);
  assert.equal(await link.fullSync(), null);
  calls.answer("sync", ok({ status: "none" }));
  assert.equal(await link.fullSync(), null, "no copy yet");
  calls.answer("sync", ok({ status: "ok", seq: 10, hash: H1, of: 2, parts: [{ part: 0, message: encodeMessage({ ...chunk(9, 0, 2), hash: H1 }) }], next: 1 }));
  assert.equal(await link.fullSync(), null, "a part that isn't the copy's is refused");
  assert.equal(link.refused, 1);
});

test("an answer that ends the session (gone) closes the link", async () => {
  const { link, calls } = makeLink();
  calls.answer("since", ok({ status: "gone" }));
  assert.equal(await link.catchUp(0), null);
  assert.equal(link.ended(), "gone");
});

test("refusalWords: every refusal live_step can give has its own plain words", () => {
  const shown = STEP_ANSWERS.filter((s) => s !== "sent" && s !== "busy" && s !== "sync-needed");
  const words = shown.map(refusalWords);
  for (const [i, w] of words.entries()) {
    assert.notEqual(w, refusalWords("never-heard-of"), `${shown[i]} falls back to the default`);
    assert.match(w, /^[A-Z].*\.$/, "a sentence");
    assert.doesNotMatch(w, /seq|holder|sync-needed|bad-/, "no code words");
  }
  assert.equal(new Set(words).size, words.length);
  void H0;
});

test("the database's message id: every steps-topic broadcast with realtime.send's `id` is heard as without it", () => {
  // Supabase's realtime.send puts `"id": <the message's UUID>` into each object payload (seen on the live project,
  // 12 Dec 2026). Before this was taken off, all five kinds below were refused, so the pen and every step were lost.
  const { link, socket } = makeLink();
  socket.joinAll();
  const id = "7f4ac648-e90e-4053-b2a0-05cd3cef0034";
  const heard: string[] = [];
  const notes: LinkNotice[] = [];
  const heads: number[] = [];
  link.on((m) => heard.push(`${m.type}:${"seq" in m ? m.seq : (m as { rev: number }).rev}`));
  link.onNotice((n) => notes.push(n));
  link.onHead((seq) => heads.push(seq));
  const steps = socket.ch(":steps");
  steps.hear("pen", { type: "pen", session: S, rev: 3, holder: OTHER, since: 0, asks: [], id });
  steps.hear("step", { ...env(1, encodeMessage(step(1))), id });
  steps.hear("synced", { session: S, seq: 1, id });
  steps.hear("members", { session: S, id });
  assert.deepEqual(heard, ["pen:3", "step:1"]);
  assert.deepEqual(heads, [1]);
  assert.deepEqual(notes, [{ kind: "members" }]);
  assert.equal(link.refused, 0);
  steps.hear("ended", { session: S, id });
  assert.deepEqual(notes.at(-1), { kind: "ended", reason: "ended" });
});

test("the database's message id: only a UUID `id` is taken off; any other `id`, or a second extra key, is refused", () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  const steps = socket.ch(":steps");
  const pen = { type: "pen", session: S, rev: 3, holder: OTHER, since: 0, asks: [] };
  steps.hear("pen", { ...pen, id: 7 });
  steps.hear("pen", { ...pen, id: "not-a-uuid" });
  steps.hear("pen", { ...pen, id: "7F4AC648-E90E-4053-B2A0-05CD3CEF0034" }); // realtime.send's ids are lower case
  steps.hear("pen", { ...pen, id: "7f4ac648-e90e-4053-b2a0-05cd3cef0034", extra: 1 });
  steps.hear("synced", { session: S, seq: 1, id: null });
  assert.equal(link.pen(), null);
  assert.equal(link.refused, 5);
});

test("other-tab: a step or a pen call answered other-tab ends the link as other-tab (the newer page has the session)", async () => {
  const a = makeLink();
  a.socket.joinAll();
  const notes: LinkNotice[] = [];
  a.link.onNotice((n) => notes.push(n));
  a.calls.answer("sendStep", ok({ status: "other-tab" }));
  a.link.post([step(1)]);
  await settle();
  assert.equal(a.link.ended(), "other-tab");
  assert.deepEqual(notes.map((n) => n.kind), ["refused", "ended"]);
  assert.equal((notes[0] as { words: string }).words, "This live session is open in another tab or browser of yours now.");
  const b = makeLink();
  b.socket.joinAll();
  b.calls.answer("pen", ok({ status: "other-tab", pen: null }));
  await b.link.penCall("ask");
  assert.equal(b.link.ended(), "other-tab");
});
