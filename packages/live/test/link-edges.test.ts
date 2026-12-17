// The link's edges, one rule each (written after the mutation check showed which rules no test pinned down):
// malformed input refused at every check, listeners that stop, answers that end the session, the outbox's copies and
// clearing, stale channels after a move, fetches, the presence and air filters.
import { test } from "node:test";
import assert from "node:assert/strict";
import { envelopeFrom, penMessageFrom, pieceFrom, realClock, refusalWords, COPY_TRIES, RETRY_FIRST_MS, type LinkNotice } from "../src/link.ts";
import { encodeMessage, type ChunkMessage, type LiveMessage } from "../src/messages.ts";
import { LIVE_LIMITS } from "../src/rules.ts";
import { H1, H2, ME, OTHER, S, THIRD, TOPIC, lost, makeLink, ok, settle, step } from "./link-script.ts";

const chunk = (seq: number, part: number, of: number, text = "x"): ChunkMessage => ({ type: "chunk", session: S, seq, part, of, hash: H2, text });
const env = (seq: number, message: string, extra: Record<string, unknown> = {}) => ({ session: S, seq, part: 0, of: 1, author: OTHER, at: 1234, message, ...extra });
const sent = (seq: number, part = 0, at = 0) => ok({ status: "sent", seq, part, at });
const OTHER_S = "1f0e0d0c-0b0a-4908-8706-050403020100";

test("envelopes: anything not a plain object, and numbers that aren't whole, are refused", () => {
  const text = encodeMessage(step(3));
  for (const bad of [null, undefined, "text", 3, true]) assert.equal(envelopeFrom(S, bad), null, String(bad));
  assert.equal(envelopeFrom(S, env(3, text, { seq: 3.5 })), null);
  assert.equal(envelopeFrom(S, env(3, text, { seq: "3" })), null);
  assert.equal(envelopeFrom(S, env(3, text, { at: 1.5 })), null);
  assert.equal(envelopeFrom(S, env(3, text, { at: "1" })), null);
  assert.equal(envelopeFrom(S, env(3, text, { of: 0 })), null);
  assert.equal(envelopeFrom(S, env(3, text, { part: -1 })), null);
  assert.equal(envelopeFrom(S, env(3, text, { author: `x${OTHER}` })), null, "an id with something before it");
  assert.equal(envelopeFrom(S, env(3, text, { author: `${OTHER}x` })), null, "an id with something after it");
  assert.equal(envelopeFrom(S, env(3, text, { author: 7 })), null);
  const { message: _m, ...noMessage } = env(3, text);
  assert.equal(envelopeFrom(S, noMessage), null, "neither message nor fetch");
});

test("a chunk envelope at the limits: of = chunksMax and the last part are fine, one more is not", () => {
  const max = LIVE_LIMITS.chunksMax;
  const last = encodeMessage(chunk(9, max - 1, max));
  assert.ok(envelopeFrom(S, env(9, last, { part: max - 1, of: max })));
  assert.equal(envelopeFrom(S, env(9, last, { part: max, of: max })), null);
});

test("pieceFrom: a step must be part 0 of 1 of its own session; a chunk of its own session; nothing else", () => {
  const st = encodeMessage(step(2));
  assert.ok(pieceFrom(S, 2, 0, 1, OTHER, 1, st));
  assert.equal(pieceFrom(S, 2, 0, 2, OTHER, 1, st), null, "a step in two parts");
  assert.equal(pieceFrom(S, 2, 1, 1, OTHER, 1, st), null);
  assert.equal(pieceFrom(OTHER_S, 2, 0, 1, OTHER, 1, st), null);
  const ch = encodeMessage(chunk(2, 1, 3));
  assert.ok(pieceFrom(S, 2, 1, 3, OTHER, 1, ch));
  assert.equal(pieceFrom(OTHER_S, 2, 1, 3, OTHER, 1, ch), null);
  assert.equal(pieceFrom(S, 3, 1, 3, OTHER, 1, ch), null);
  const pen = encodeMessage({ type: "pen", session: S, rev: 2, holder: null, since: 0, asks: [] });
  assert.equal(pieceFrom(S, 2, 0, 1, OTHER, 1, pen), null);
  assert.equal(pieceFrom(S, 2, 0, 1, OTHER, 1, "{"), null);
});

test("penMessageFrom: only a pen of this session; what can't be written as JSON is refused, never thrown", () => {
  const pen = { type: "pen", session: S, rev: 2, holder: ME, since: 5, asks: [OTHER] };
  assert.deepEqual(penMessageFrom(S, pen), pen);
  assert.equal(penMessageFrom(OTHER_S, pen), null);
  assert.equal(penMessageFrom(S, { ...pen, rev: 0 }), null);
  assert.equal(penMessageFrom(S, { type: "bye", session: S, user: ME }), null);
  assert.equal(penMessageFrom(S, undefined), null);
  assert.equal(penMessageFrom(S, { n: 1n }), null, "a BigInt makes JSON.stringify throw");
});

test("realClock runs a timer once and can cancel one", async () => {
  const t0 = realClock.now();
  assert.ok(Math.abs(t0 - Date.now()) < 50);
  let ran = 0;
  realClock.after(5, () => ran++);
  const cancel = realClock.after(5, () => (ran += 100));
  cancel();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ran, 1);
});

test("refusalWords falls back to a plain sentence for anything new", () => {
  assert.equal(refusalWords("something-new"), "Your change couldn't be shared.");
});

test("every listener can stop listening", async () => {
  const { link, socket, calls } = makeLink();
  const got: string[] = [];
  const stops = [
    link.on(() => got.push("message")),
    link.onStatus(() => got.push("status")),
    link.onHead(() => got.push("head")),
    link.onNotice(() => got.push("notice")),
  ];
  for (const s of stops) s();
  socket.joinAll();
  socket.ch(":steps").hear("synced", { session: S, seq: 1 });
  socket.ch(":steps").hear("members", { session: S });
  socket.ch(":steps").hear("step", env(1, encodeMessage(step(1))));
  calls.answer("sendStep", sent(1));
  link.post([step(1)]);
  await settle();
  assert.deepEqual(got, []);
});

test("close: ends as left, tells the listeners once, and leaves both channels", () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  const notes: LinkNotice[] = [];
  const statuses: string[] = [];
  link.onNotice((n) => notes.push(n));
  link.onStatus((s) => statuses.push(s));
  link.close();
  link.close();
  assert.deepEqual(notes, [{ kind: "ended", reason: "left" }]);
  assert.deepEqual(statuses, ["closed"]);
  assert.equal(link.ended(), "left");
  assert.ok(socket.ch(":steps").left && socket.ch(":air").left && socket.closed);
  link.send({ type: "look", session: S, user: ME, x: 1, y: 2, z: 3, size: 10 });
  assert.equal(socket.ch(":air").sent.length, 0);
});

test("penCall: a failed call changes nothing; a refusal's pen is still taken; not-member ends as removed", async () => {
  const { link, calls } = makeLink();
  const pens: LiveMessage[] = [];
  link.on((m) => pens.push(m));
  calls.answer("pen", lost);
  assert.equal((await link.penCall("ask")).kind, "failed");
  assert.equal(link.pen(), null);
  calls.answer("pen", ok({ status: "holder-busy", pen: { rev: 4, holder: OTHER, since: 9, asks: [ME, THIRD] } }));
  await link.penCall("take");
  assert.deepEqual(pens, [{ type: "pen", session: S, rev: 4, holder: OTHER, since: 9, asks: [ME, THIRD] }]);
  calls.answer("pen", ok({ status: "bad", pen: null }));
  await link.penCall("give", "nobody");
  assert.equal(link.status(), "connecting");
  calls.answer("pen", ok({ status: "not-member", pen: { rev: 5, holder: OTHER, since: 9, asks: [] } }));
  await link.penCall("ask");
  assert.equal(link.ended(), "removed");
});

test("the heartbeat ends the link when the server says the session is gone; a failed touch changes nothing", async () => {
  const { link, calls, socket, clock } = makeLink();
  socket.joinAll();
  socket.ch(":steps").hear("pen", { type: "pen", session: S, rev: 2, holder: ME, since: 0, asks: [] });
  calls.answer("pen", lost, ok({ status: "gone", pen: null }));
  await clock.advance(LIVE_LIMITS.heartbeatMs);
  assert.equal(link.status(), "open");
  await clock.advance(LIVE_LIMITS.heartbeatMs);
  assert.equal(link.ended(), "gone");
  await clock.advance(LIVE_LIMITS.heartbeatMs * 3);
  assert.equal(calls.of("pen").length, 2, "no heartbeat after the end");
});

test("a pen heard after the link closed is not passed on and starts no heartbeat", async () => {
  const { link, calls, socket, clock } = makeLink();
  socket.joinAll();
  const pens: LiveMessage[] = [];
  link.on((m) => pens.push(m));
  link.close();
  socket.ch(":steps").hear("pen", { type: "pen", session: S, rev: 2, holder: ME, since: 0, asks: [] });
  await clock.advance(LIVE_LIMITS.heartbeatMs * 2);
  assert.equal(pens.length, 0);
  assert.equal(calls.of("pen").length, 0);
});

test("postCopy: a copy's pieces are sent after what waits, said as copies", async () => {
  const { link, calls } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", sent(0, 0), sent(0, 1));
  link.postCopy([chunk(0, 0, 2), chunk(0, 1, 2)]);
  await settle();
  assert.deepEqual(notes, [
    { kind: "sent", seq: 0, part: 0, at: 0, copy: true },
    { kind: "sent", seq: 0, part: 1, at: 0, copy: true },
  ]);
  assert.deepEqual(calls.of("sendStep").map((c) => [c.args[1], JSON.parse(c.args[2] as string).part]), [[0, 0], [0, 1]]);
});

test("a copy's piece sent again after a lost answer: bad-seq is a refusal (it can't be read back)", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", lost, ok({ status: "bad-seq" }));
  link.postCopy([chunk(4, 0, 1)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.equal(calls.of("since").length, 0);
  assert.equal(notes[0].kind, "refused");
});

test("a step sent again after a lost answer: bad-part is read back (only a chunk's bad-part means held)", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.answer("sendStep", lost, ok({ status: "bad-part" }));
  calls.answer("since", ok({ status: "ok", lastSeq: 3, steps: [], next: null }));
  link.post([step(4)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.equal(calls.of("since").length, 1);
  assert.equal(notes[0].kind, "refused");
});

test("read back: a different part, a different seq, a sync answer or no answer are not 'kept'", async () => {
  for (const [answer, retried] of [
    [ok({ status: "ok", lastSeq: 4, steps: [{ seq: 4, part: 0, of: 1, author: ME, at: 1, message: "other" }], next: null }), false],
    [ok({ status: "sync", lastSeq: 9, syncSeq: 8 }), false],
    [lost, true],
  ] as const) {
    const { link, calls, clock } = makeLink();
    const notes: LinkNotice[] = [];
    link.onNotice((n) => notes.push(n));
    calls.answer("sendStep", lost, ok({ status: "bad-seq" }), sent(4));
    calls.answer("since", answer);
    link.post([step(4)]);
    await clock.advance(RETRY_FIRST_MS);
    await clock.advance(RETRY_FIRST_MS * 2);
    if (retried) assert.deepEqual(notes.map((n) => n.kind), ["sent"], "couldn't tell: tried again");
    else assert.deepEqual(notes.map((n) => n.kind), ["refused"]);
  }
});

test("clearOutbox: idle, everything goes; mid-send, the piece in flight finishes and the rest go; a pause ends", async () => {
  const { link, calls } = makeLink();
  calls.hold = true;
  calls.answer("sendStep", sent(1), sent(5));
  link.post([step(1), step(2), step(3)]);
  link.clearOutbox();
  assert.equal(link.waiting(), 1, "the one in flight stays");
  calls.release();
  await settle();
  assert.equal(link.waiting(), 0);
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [1]);
  // After sync-needed (paused), clearing lets the next post go.
  calls.hold = false;
  calls.answer("sendStep", ok({ status: "sync-needed" }));
  link.post([step(4)]);
  await settle();
  link.clearOutbox();
  link.post([step(5)]);
  await settle();
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [1, 4, 5]);
});

test("a copy put in front while a piece waits to try again goes first", async () => {
  const { link, calls, clock } = makeLink();
  calls.answer("sendStep", ok({ status: "busy" }), sent(7), sent(8));
  link.post([step(8)]);
  await settle();
  link.resend([chunk(7, 0, 1)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [8, 7, 8]);
});

test("cleared while waiting to try again: the next post goes, the old piece doesn't", async () => {
  const { link, calls, clock } = makeLink();
  calls.answer("sendStep", ok({ status: "busy" }), sent(9));
  link.post([step(8)]);
  await settle();
  link.clearOutbox();
  link.post([step(9)]);
  await clock.advance(RETRY_FIRST_MS);
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [8, 9]);
});

test("closed while a send is out: its answer is dropped, nothing more is sent", async () => {
  const { link, calls } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  calls.hold = true;
  calls.answer("sendStep", sent(1), sent(2));
  link.post([step(1), step(2)]);
  link.close();
  calls.release();
  await settle();
  assert.deepEqual(notes.map((n) => n.kind), ["ended"]);
  assert.equal(calls.of("sendStep").length, 1);
});

test("a refusal that means the session is over ends the link", async () => {
  const { link, calls } = makeLink();
  calls.answer("sendStep", ok({ status: "gone" }));
  link.post([step(1)]);
  await settle();
  assert.equal(link.ended(), "gone");
});

test("sync-needed: the guard clears once the piece is sent, so a later sync-needed for it pauses again", async () => {
  const { link, calls } = makeLink();
  const notes: string[] = [];
  link.onNotice((n) => notes.push(n.kind));
  const need = ok({ status: "sync-needed" });
  calls.answer("sendStep", need, sent(3), sent(4), need);
  link.post([step(4)]);
  await settle();
  link.resend([chunk(3, 0, 1)]);
  await settle();
  // Step 4 was kept; a later step 5 asked for a copy is asked once more, not refused.
  link.post([step(5)]);
  await settle();
  assert.deepEqual(notes, ["sync-needed", "sent", "sent", "sync-needed"]);
});

test("sync-needed for a different piece after a copy is a new ask, not a loop", async () => {
  const { link, calls } = makeLink();
  const notes: string[] = [];
  link.onNotice((n) => notes.push(n.kind));
  const need = ok({ status: "sync-needed" });
  calls.answer("sendStep", need, sent(5, 0), sent(6, 0), need);
  link.post([chunk(6, 0, 2), chunk(6, 1, 2)]);
  await settle();
  link.resend([chunk(5, 0, 1)]);
  await settle();
  // Part 0 went after the copy; part 1 asking is a different piece, so it pauses again rather than giving up.
  assert.deepEqual(notes, ["sync-needed", "sent", "sent", "sync-needed"]);
  assert.equal(link.waiting(), 1, "part 1 still waits for the next copy");
});

test("a fresh copy that brings a newer copy at every try gives up after COPY_TRIES", async () => {
  const { link, calls } = makeLink();
  let seq = 10;
  for (let i = 0; i < COPY_TRIES; i++) {
    const at = seq++;
    calls.answer("sync", ok({ status: "ok", seq: at, hash: H1, of: 1, parts: [{ part: 0, message: encodeMessage({ ...chunk(at, 0, 1), hash: H1 }) }], next: null }));
    calls.answer("since", ok({ status: "sync", lastSeq: 99, syncSeq: 99 }));
  }
  assert.equal(await link.fullSync(), null);
  assert.equal(calls.of("sync").length, COPY_TRIES);
});

test("a copy whose pages stop short of all its parts is not a copy", async () => {
  const { link, calls } = makeLink();
  calls.answer("sync", ok({ status: "ok", seq: 3, hash: H1, of: 2, parts: [{ part: 0, message: encodeMessage({ ...chunk(3, 0, 2), hash: H1 }) }], next: null }));
  assert.equal(await link.fullSync(), null);
});

test("catch-up: a stored piece that fails its checks is counted and left out; an odd status gives null", async () => {
  const { link, calls } = makeLink();
  calls.answer("since", ok({ status: "ok", lastSeq: 2, steps: [{ seq: 1, part: 0, of: 1, author: OTHER, at: 1, message: "{" }, { seq: 2, part: 0, of: 1, author: OTHER, at: 2, message: encodeMessage(step(2)) }], next: null }));
  const r = await link.catchUp(0);
  assert.deepEqual(r?.messages.map((m) => (m as { seq: number }).seq), [2]);
  assert.equal(r?.lastSeq, 2);
  assert.equal(link.refused, 1);
  calls.answer("since", ok({ status: "bad" }));
  assert.equal(await link.catchUp(0), null);
  assert.equal(link.status(), "connecting", "bad isn't an ending");
  calls.answer("since", ok({ status: "ok", lastSeq: 0, steps: [], next: null }));
  assert.deepEqual(await link.catchUp(0), { lastSeq: 0, messages: [] });
});

test("catch-up never reads more than MAX_PAGES pages", async () => {
  const { link, calls } = makeLink();
  const page = (n: number) => ok({ status: "ok", lastSeq: 1000, steps: [{ seq: n, part: 0, of: 1, author: OTHER, at: 1, message: encodeMessage(step(n)) }], next: { seq: n + 1, part: 0 } });
  for (let n = 1; n <= 64; n++) calls.answer("since", page(n));
  assert.equal(await link.catchUp(0), null);
  assert.equal(calls.of("since").length, 64);
});

test("after a move, the old channels' broadcasts, states and presence are ignored", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  const oldSteps = socket.ch(":steps");
  const oldAir = socket.ch(":air");
  calls.answer("state", ok({ status: "ok", topic: "e".repeat(32) }));
  oldSteps.hear("moved", { session: S });
  await settle();
  const got: string[] = [];
  link.on((m) => got.push(m.type));
  link.onHead(() => got.push("head"));
  oldSteps.hear("synced", { session: S, seq: 3 });
  oldSteps.hear("step", env(1, encodeMessage(step(1))));
  oldSteps.state("joined");
  oldAir.state("joined");
  oldAir.presence({ [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  oldAir.hear("air", { type: "pointer", session: S, user: OTHER, x: 1, y: 0, z: 0 });
  assert.deepEqual(got, []);
  assert.equal(link.status(), "connecting");
  assert.equal(oldAir.tracked.length, 1, "no new 'who we are' on the old channel");
  socket.joinAll();
  assert.equal(link.status(), "open");
});

test("moved with the same topic: no rejoin, but the people are fetched again", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  const notes: string[] = [];
  link.onNotice((n) => notes.push(n.kind));
  calls.answer("state", ok({ status: "ok", topic: TOPIC }));
  socket.ch(":steps").hear("moved", { session: S });
  await settle();
  assert.equal(socket.channels.length, 2);
  assert.equal(link.status(), "open");
  assert.deepEqual(notes, ["members"]);
});

test("moved: no answer is asked again after 250, 500, 1000 ms...; five tries at most; gone ends it", async () => {
  const { link, calls, socket, clock } = makeLink();
  socket.joinAll();
  calls.answer("state", lost, lost, lost, lost, lost);
  socket.ch(":steps").hear("moved", { session: S });
  const at: number[] = [];
  for (let t = 0; t < 10_000; t += 10) {
    const before = calls.of("state").length;
    await clock.advance(10);
    if (calls.of("state").length > before) at.push(clock.now());
  }
  // The first try is at 0; then 250, 750, 1750, 3750.
  assert.equal(calls.of("state").length, 5);
  assert.deepEqual(at, [250, 750, 1750, 3750]);
  calls.answer("state", ok({ status: "gone" }));
  socket.ch(":steps").hear("moved", { session: S });
  await settle();
  assert.equal(link.ended(), "gone");
});

test("a fetch envelope: step 0 is never fetched; an odd answer or a different piece is dropped", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  const got: LiveMessage[] = [];
  link.on((m) => got.push(m));
  const fetch = (seq: number, part = 0, of = 1) => socket.ch(":steps").hear("step", { session: S, seq, part, of, author: OTHER, at: 9, fetch: true });
  fetch(0);
  await settle();
  assert.equal(calls.of("since").length, 0);
  for (const answer of [lost, ok({ status: "sync", lastSeq: 9, syncSeq: 9 }), ok({ status: "ok", lastSeq: 1, steps: [], next: null })]) {
    calls.answer("since", answer);
    fetch(1);
    await settle();
  }
  calls.answer("since", ok({ status: "ok", lastSeq: 2, steps: [{ seq: 2, part: 0, of: 1, author: OTHER, at: 1, message: encodeMessage(step(2)) }], next: null }));
  fetch(1);
  calls.answer("since", ok({ status: "ok", lastSeq: 2, steps: [{ seq: 2, part: 1, of: 2, author: OTHER, at: 1, message: encodeMessage(chunk(2, 1, 2)) }], next: null }));
  fetch(2, 0, 2);
  await settle();
  assert.equal(got.length, 0);
  // Fetched, but the link closed meanwhile: dropped.
  calls.hold = true;
  calls.answer("since", ok({ status: "ok", lastSeq: 1, steps: [{ seq: 1, part: 0, of: 1, author: OTHER, at: 1, message: encodeMessage(step(1)) }], next: null }));
  fetch(1);
  link.close();
  calls.release();
  await settle();
  assert.equal(got.length, 0);
});

test("broadcasts on the steps topic: a bad step envelope is counted; unknown events and bad synced are ignored", () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  const notes: string[] = [];
  const heads: number[] = [];
  link.onNotice((n) => notes.push(n.kind));
  link.onHead((h) => heads.push(h));
  const steps = socket.ch(":steps");
  steps.hear("step", { nonsense: true });
  steps.hear("whatever", { session: S });
  steps.hear("synced", "7");
  steps.hear("synced", { session: S, seq: 7, x: 1 });
  steps.hear("synced", { session: S, seq: 7.5 });
  assert.equal(link.refused, 4);
  assert.deepEqual(notes, []);
  assert.deepEqual(heads, []);
});

test("air: only pointers and looks of this session from someone present; what can't be read is dropped", () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  link.listenTo([OTHER]);
  const got: string[] = [];
  link.on((m) => got.push(m.type));
  const ear = socket.ear(OTHER);
  ear.presence({ [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  got.length = 0;
  ear.hear("air", { type: "look", session: S, user: OTHER, x: 1, y: 2, z: 3, size: 4 });
  ear.hear("air", { type: "pointer", session: OTHER_S, user: OTHER, x: 1, y: 0, z: 0 });
  ear.hear("air", { type: "bye", session: S, user: OTHER });
  ear.hear("air", { n: 1n });
  ear.hear("air", undefined);
  ear.hear("other-event", { type: "pointer", session: S, user: OTHER, x: 1, y: 0, z: 0 });
  assert.deepEqual(got, ["look"]);
});

test("presence: an entry that isn't a list, under another key or whose user isn't its member is skipped; we never hello or bye ourselves", () => {
  const { link, socket } = makeLink();
  socket.joinAll();
  link.listenTo([OTHER, THIRD]);
  const got: string[] = [];
  link.on((m) => got.push(`${m.type} ${(m as { user: string }).user === ME ? "me" : "other"}`));
  socket.ch(":air").presence({ [ME]: [{ user: ME, name: "Ben", kernel: "k1" }] });
  socket.ear(OTHER).presence({ [OTHER]: "x" as unknown as unknown[] });
  socket.ear(THIRD).presence({ [THIRD]: [{ user: OTHER, name: "Sam", kernel: "k1" }], [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  assert.deepEqual(link.people().map((p) => p.user), [ME]);
  socket.ear(THIRD).presence({ [THIRD]: [{ user: THIRD, name: "Ana", kernel: "k1" }] });
  assert.deepEqual(got, ["hello other"]);
  socket.ear(THIRD).presence({ [THIRD]: [{ user: THIRD, name: "Ana", kernel: "bad kernel!" }] });
  assert.deepEqual(got, ["hello other", "bye other"], "a payload that fails the hello checks is not here");
  // Our own topic says only whether we are here: someone else's presence there is never read.
  socket.ch(":air").presence({ [ME]: [{ user: ME, name: "Ben", kernel: "k1" }], [OTHER]: [{ user: OTHER, name: "Sam", kernel: "k1" }] });
  assert.deepEqual(got, ["hello other", "bye other"]);
});

test("a pointer that fails its checks is dropped without blocking the next", async () => {
  const { link, socket, clock } = makeLink();
  socket.joinAll();
  link.send({ type: "pointer", session: S, user: ME, x: 1e12, y: 0, z: 0 });
  await clock.advance(0);
  link.send({ type: "pointer", session: S, user: ME, x: 1, y: 0, z: 0 });
  await clock.advance(0);
  assert.deepEqual(socket.ch(":air").sent.map((s) => s.payload.x), [1]);
});

test("hello and bye go on air while open, nothing while connecting", () => {
  const { link, socket } = makeLink();
  link.send({ type: "hello", session: S, user: ME, name: "Ben", kernel: "k1" });
  socket.joinAll();
  link.send({ type: "hello", session: S, user: ME, name: "Ben", kernel: "k1" });
  link.send({ type: "bye", session: S, user: ME });
  assert.deepEqual(socket.ch(":air").sent.map((s) => [s.event, s.payload.type]), [["air", "hello"], ["air", "bye"]]);
});

// ---- second pass: rules the first mutation run still showed unpinned ----

const page = (seq: number, hash: string, of: number, parts: ChunkMessage[], next: number | null) =>
  ok({ status: "ok", seq, hash, of, parts: parts.map((c) => ({ part: c.part, message: encodeMessage(c) })), next });
const copyChunk = (seq: number, part: number, of: number, hash = H1): ChunkMessage => ({ type: "chunk", session: S, seq, part, of, hash, text: `c${part}` });
const nothingAfter = (lastSeq: number) => ok({ status: "ok", lastSeq, steps: [], next: null });

test("a copy's chunks are checked one field at a time: any that doesn't match the page is refused", async () => {
  const good = copyChunk(4, 0, 1);
  const bads: ChunkMessage[] = [
    { ...good, session: OTHER_S },
    { ...good, seq: 5 },
    { ...good, hash: H2 },
    { ...good, part: 1, of: 2 },
    { ...good, of: 2 },
  ];
  for (const bad of bads) {
    const { link, calls } = makeLink();
    calls.answer("sync", ok({ status: "ok", seq: 4, hash: H1, of: 1, parts: [{ part: 0, message: encodeMessage(bad) }], next: null }));
    assert.equal(await link.fullSync(), null, JSON.stringify(bad));
    assert.equal(link.refused, 1);
  }
  for (const text of ["{", encodeMessage(step(4))]) {
    const { link, calls } = makeLink();
    calls.answer("sync", ok({ status: "ok", seq: 4, hash: H1, of: 1, parts: [{ part: 0, message: text }], next: null }));
    assert.equal(await link.fullSync(), null, text);
    assert.equal(link.refused, 1);
  }
  // The same copy, right: kept, with the steps after it.
  const { link, calls } = makeLink();
  calls.answer("sync", page(4, H1, 1, [good], null));
  calls.answer("since", nothingAfter(4));
  assert.deepEqual(await link.fullSync(), { lastSeq: 4, messages: [good] });
  assert.equal(link.refused, 0);
});

test("a copy's later page from a different copy (seq, hash or size) starts the read again", async () => {
  for (const [seq, hash, of] of [[5, H1, 2], [4, H2, 2], [4, H1, 3]] as const) {
    const { link, calls } = makeLink();
    calls.answer("sync", page(4, H1, 2, [copyChunk(4, 0, 2)], 1), page(seq, hash, of, [copyChunk(seq, 1, of, hash)], null));
    calls.answer("sync", page(6, H1, 1, [copyChunk(6, 0, 1)], null));
    calls.answer("since", nothingAfter(6));
    const r = await link.fullSync();
    assert.equal(r?.lastSeq, 6, `${seq} ${hash.slice(0, 1)} ${of}`);
    assert.equal(calls.of("sync").length, 3);
  }
  // Two pages of the same copy: one copy.
  const { link, calls } = makeLink();
  calls.answer("sync", page(4, H1, 2, [copyChunk(4, 0, 2)], 1), page(4, H1, 2, [copyChunk(4, 1, 2)], null));
  calls.answer("since", nothingAfter(4));
  assert.equal((await link.fullSync())?.messages.length, 2);
});

test("reading the copy: an answer that ends the session ends the link; one that doesn't (no copy yet) leaves it", async () => {
  const a = makeLink();
  a.calls.answer("sync", ok({ status: "gone" }));
  assert.equal(await a.link.fullSync(), null);
  assert.equal(a.link.ended(), "gone");
  const b = makeLink();
  b.calls.answer("sync", ok({ status: "no-copy" }));
  assert.equal(await b.link.fullSync(), null);
  assert.equal(b.link.ended(), null);
});

test("reading the copy or the steps stops after MAX_PAGES pages that never end", async () => {
  const { link, calls } = makeLink();
  for (let i = 0; i < 70; i++) calls.answer("sync", page(4, H1, 1000, [], i + 1));
  assert.equal(await link.fullSync(), null);
  assert.equal(calls.of("sync").length, 64);
  const b = makeLink();
  for (let i = 0; i < 70; i++) b.calls.answer("since", ok({ status: "ok", lastSeq: 99, steps: [], next: { seq: i + 2, part: 0 } }));
  assert.equal(await b.link.catchUp(0), null);
  assert.equal(b.calls.of("since").length, 64);
});

test("a fetched piece that doesn't read is counted, not shown", async () => {
  const { link, calls, socket } = makeLink();
  socket.joinAll();
  const got: LiveMessage[] = [];
  link.on((m) => got.push(m));
  calls.answer("since", ok({ status: "ok", lastSeq: 3, steps: [{ seq: 3, part: 0, of: 1, author: OTHER, at: 1, message: "{" }], next: null }));
  socket.ch(":steps").hear("step", { session: S, seq: 3, part: 0, of: 1, author: OTHER, at: 9, fetch: true });
  await settle();
  assert.equal(got.length, 0);
  assert.equal(link.refused, 1);
});

test("fetch envelopes are checked like message envelopes", () => {
  const f = (extra: Record<string, unknown>) => envelopeFrom(S, { session: S, seq: 3, part: 0, of: 1, author: OTHER, at: 9, fetch: true, ...extra });
  assert.deepEqual(f({}), { fetch: { seq: 3, part: 0, of: 1 } });
  for (const bad of [{ seq: -1 }, { seq: 1.5 }, { of: 0 }, { of: LIVE_LIMITS.chunksMax + 1, part: 0 }, { part: 1 }, { part: 0.5 }, { at: -1 }, { author: "x" }, { session: OTHER_S }, { fetch: "yes" }]) {
    assert.equal(f(bad), null, JSON.stringify(bad));
  }
  assert.equal(envelopeFrom(S, env(3, encodeMessage(step(3)), { part: 1, of: 1 })), null, "part == of");
});

test("a lost answer then bad-seq: read back, and a different piece stored there is not ours", async () => {
  for (const row of [
    { seq: 4, part: 0, of: 1, author: ME, at: 1, message: encodeMessage(step(4, { label: "someone else's" })) },
    { seq: 4, part: 1, of: 2, author: ME, at: 1, message: encodeMessage(step(4)) },
    { seq: 5, part: 0, of: 1, author: ME, at: 1, message: encodeMessage(step(4)) },
  ]) {
    const { link, calls, clock } = makeLink();
    const notes: string[] = [];
    link.onNotice((n) => notes.push(n.kind === "refused" ? `refused ${n.status}` : n.kind));
    calls.answer("sendStep", lost, ok({ status: "bad-seq" }));
    calls.answer("since", ok({ status: "ok", lastSeq: 5, steps: [row], next: null }));
    link.post([step(4)]);
    await settle();
    await clock.advance(RETRY_FIRST_MS);
    assert.deepEqual(notes, ["refused bad-seq"], JSON.stringify(row));
  }
});

test("asked for a copy again without one sent in between is a new ask, not too big", async () => {
  const { link, calls } = makeLink();
  const notes: string[] = [];
  link.onNotice((n) => notes.push(n.kind));
  const need = ok({ status: "sync-needed" });
  calls.answer("sendStep", need, need);
  link.post([step(4)]);
  await settle();
  link.clearOutbox();
  link.post([step(4)]);
  await settle();
  assert.deepEqual(notes, ["sync-needed", "sync-needed"]);
});

test("the copy itself asked for a copy is a new ask (a different piece), and the guard isn't cleared by the copy", async () => {
  const { link, calls } = makeLink();
  const notes: string[] = [];
  link.onNotice((n) => notes.push(n.kind === "refused" ? `refused ${n.status}` : n.kind));
  const need = ok({ status: "sync-needed" });
  calls.answer("sendStep", need, need);
  link.post([step(4)]);
  await settle();
  link.resend([chunk(3, 0, 1)]);
  await settle();
  assert.deepEqual(notes, ["sync-needed", "sync-needed"]);
  // A copy that goes doesn't clear the guard for step 4: asked again after it, step 4 is too big.
  const b = makeLink();
  const bn: string[] = [];
  b.link.onNotice((n) => bn.push(n.kind === "refused" ? `refused ${n.status}` : n.kind));
  b.calls.answer("sendStep", need, sent(3), need, sent(9));
  b.link.post([step(4), step(5)]);
  await settle();
  b.link.resend([chunk(3, 0, 1)]);
  await settle();
  assert.deepEqual(bn, ["sync-needed", "sent", "refused too-big"]);
  assert.equal(b.link.waiting(), 0, "everything after it goes too");
  b.link.post([step(9)]);
  await settle();
  assert.deepEqual(b.calls.of("sendStep").map((c) => c.args[1]), [4, 3, 4, 9]);
});

test("a copy put in front while a piece is out goes after that piece, which isn't sent twice", async () => {
  const { link, calls } = makeLink();
  calls.hold = true;
  calls.answer("sendStep", sent(8), sent(7));
  link.post([step(8)]);
  link.resend([chunk(7, 0, 1)]);
  calls.release();
  await settle();
  calls.release();
  await settle();
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [8, 7]);
  assert.equal(link.waiting(), 0);
});
