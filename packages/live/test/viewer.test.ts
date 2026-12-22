// The viewer's state machine, hand-worked: each sequence's expected actions and state are worked out in the comments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { viewerFrom, viewerJoin, viewerStep, viewerStatus, syncWait, CATCH_UP_TRIES, BUFFER_MAX, SYNC_TRIES, SYNC_WAIT_MAX, type ViewerEvent, type ViewerState, type ViewerAction } from "../src/viewer.ts";
import type { ChunkMessage, StepMessage } from "../src/messages.ts";

const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
const U = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
/** h(n): the text hash after step n (made up, distinct). */
const h = (n: number) => n.toString(16).padStart(64, "0");
/** step(n): from h(n-1) to h(n). */
const step = (n: number, base = h(n - 1), result = h(n)): StepMessage => ({ type: "step", session: S, seq: n, author: U, turn: 1, label: `Step ${n}`, base, result, diff: [{ path: ["n"], set: n }], fp: h(0), kernel: "k1", at: n });
const chunk = (seq: number, part: number, of: number, text: string, hash = h(seq)): ChunkMessage => ({ type: "chunk", session: S, seq, part, of, hash, text });

/** Runs events in turn, giving the final state and each event's actions. */
function run(state: ViewerState, events: ViewerEvent[]): { state: ViewerState; acts: ViewerAction[][] } {
  const acts: ViewerAction[][] = [];
  for (const e of events) {
    const r = viewerStep(state, e);
    state = r.state;
    acts.push(r.actions);
  }
  return { state, acts };
}
const apply = (n: number): ViewerAction => ({ kind: "apply", step: step(n) });
const applied = (n: number, hash = h(n)): ViewerEvent => ({ kind: "applied", seq: n, hash });
const st = (n: number): ViewerEvent => ({ kind: "step", step: step(n) });

test("in order: each step applied, checked, then the next", () => {
  // Have 3. Step 4 arrives -> apply 4. Applied with h(4) -> have 4. Step 5 -> apply 5.
  const { state, acts } = run(viewerFrom(3, h(3)), [st(4), applied(4), st(5), applied(5)]);
  assert.deepEqual(acts, [[apply(4)], [], [apply(5)], []]);
  assert.equal(state.haveSeq, 5);
  assert.equal(state.haveHash, h(5));
  assert.equal(viewerStatus(state), "live");
});

test("a step arriving while the one before is being applied waits, then goes", () => {
  // Have 3. 4 arrives -> apply. 5 arrives while applying -> buffered, nothing asked (it is next after 4).
  // Applied 4 -> apply 5 at once.
  const { state, acts } = run(viewerFrom(3, h(3)), [st(4), st(5), applied(4), applied(5)]);
  assert.deepEqual(acts, [[apply(4)], [], [apply(5)], []]);
  assert.equal(state.haveSeq, 5);
});

test("duplicates are ignored: one already had, one being applied, one buffered twice", () => {
  // Have 3. 3 again -> nothing. 4 -> apply. 4 again -> nothing. 6 -> buffered, ask since 3 (gap: 5 missing).
  // 6 again -> nothing. 5 -> buffered. Applied 4 -> apply 5. Applied 5 -> apply 6. Applied 6 -> have 6.
  const mid = run(viewerFrom(3, h(3)), [st(3), st(4), st(4), st(6), st(6), st(5)]).state;
  assert.deepEqual(mid.buffer.map((b) => b.seq), [5, 6], "each step kept once");
  const { state, acts } = run(viewerFrom(3, h(3)), [st(3), st(4), st(4), st(6), st(6), st(5), applied(4), applied(5), applied(6)]);
  assert.deepEqual(acts, [[], [apply(4)], [], [], [], [], [apply(5)], [apply(6)], []]);
  assert.equal(state.haveSeq, 6);
  assert.deepEqual(state.buffer, []);
});

test("a gap: buffer the later step, ask for the steps after the last we have, then catch up", () => {
  // Have 3. 5 arrives -> buffered, ask since 3; status catching-up.
  const a = viewerStep(viewerFrom(3, h(3)), st(5));
  assert.deepEqual(a.actions, [{ kind: "ask-since", after: 3 }]);
  assert.equal(viewerStatus(a.state), "catching-up");
  assert.deepEqual(a.state.asked, { after: 3, tries: 1, fresh: true });
  // The reply brings 4 and 5 (5 again): apply 4. Applied 4 -> apply 5; the catch-up is answered (have 4 > 3).
  const { state, acts } = run(a.state, [{ kind: "catch-up-reply", after: 3, messages: [step(4), step(5)] }, applied(4), applied(5)]);
  assert.deepEqual(acts, [[apply(4)], [apply(5)], []]);
  assert.equal(state.haveSeq, 5);
  assert.equal(state.asked, null);
  assert.equal(viewerStatus(state), "live");
});

test("a gap that outlasts CATCH_UP_TRIES asks asks for the whole project; an ask is never repeated at the very next beat", () => {
  // Have 3, 5 buffered, asked since 3 (ask 1, fresh). Beat 1: the ask is fresh, wait. Beat 2: ask 2. Beat 3: wait.
  // Beat 4: ask 3. Beat 5: wait. Beat 6: CATCH_UP_TRIES asks made, ask for the whole project.
  assert.equal(CATCH_UP_TRIES, 3);
  let s = viewerStep(viewerFrom(3, h(3)), st(5)).state;
  const acts: ViewerAction[][] = [];
  for (let i = 0; i < 6; i++) {
    const r = viewerStep(s, { kind: "gap-timeout" });
    s = r.state;
    acts.push(r.actions);
  }
  const since: ViewerAction = { kind: "ask-since", after: 3 };
  assert.deepEqual(acts, [[], [since], [], [since], [], [{ kind: "ask-full-sync" }]]);
  // The whole project asked for: the next beat waits, the one after asks again.
  const b1 = viewerStep(s, { kind: "gap-timeout" });
  assert.deepEqual(b1.actions, []);
  assert.deepEqual(viewerStep(b1.state, { kind: "gap-timeout" }).actions, [{ kind: "ask-full-sync" }]);
  assert.equal(viewerStatus(s), "syncing");
  // While syncing, steps are kept but not applied.
  const r = viewerStep(s, st(4));
  assert.deepEqual(r.actions, []);
});

test("a catch-up answer that brings nothing while a gap remains asks for the whole project", () => {
  // Have 3, 6 buffered, asked since 3. The answer to "since 3" has only 6 (4 and 5 are gone) -> full sync.
  const s = viewerStep(viewerFrom(3, h(3)), st(6)).state;
  const r = viewerStep(s, { kind: "catch-up-reply", after: 3, messages: [step(6)] });
  assert.deepEqual(r.actions, [{ kind: "ask-full-sync" }]);
  // An old answer (to "since 1") that brings nothing doesn't count.
  const old = viewerStep(s, { kind: "catch-up-reply", after: 1, messages: [] });
  assert.deepEqual(old.actions, []);
  assert.equal(viewerStatus(old.state), "catching-up");
});

test("a base that isn't what we have asks for the whole project", () => {
  // Have 3 with h(3); step 4 says its base is h(99): our text isn't the holder's.
  const r = viewerStep(viewerFrom(3, h(3)), { kind: "step", step: step(4, h(99)) });
  assert.deepEqual(r.actions, [{ kind: "ask-full-sync" }]);
  assert.equal(r.state.haveSeq, 3);
  assert.equal(r.state.wantSync, true);
});

test("a result that doesn't match, or ops that don't apply, ask for the whole project", () => {
  const s = viewerStep(viewerFrom(3, h(3)), st(4)).state;
  for (const hash of [h(77), null]) {
    const r = viewerStep(s, { kind: "applied", seq: 4, hash });
    assert.deepEqual(r.actions, [{ kind: "ask-full-sync" }]);
    assert.equal(r.state.haveSeq, 3);
    assert.equal(r.state.applying, null);
    // A late "applied" for the dropped step changes nothing.
    assert.deepEqual(viewerStep(r.state, applied(4)).state, r.state);
  }
  // An "applied" for a step we didn't hand out is ignored.
  assert.deepEqual(viewerStep(s, applied(9)), { state: s, actions: [] });
});

test("joining: ask for the whole project, collect chunks in any order, load, check, then carry on with later steps", () => {
  const j = viewerJoin();
  assert.deepEqual(j.actions, [{ kind: "ask-full-sync" }]);
  assert.equal(viewerStatus(j.state), "syncing");
  // While waiting: step 8 arrives (buffered); chunks of the text after step 7 arrive 1, 0 (twice), 2.
  const { state, acts } = run(j.state, [st(8), { kind: "chunk", chunk: chunk(7, 1, 3, "B") }, { kind: "chunk", chunk: chunk(7, 0, 3, "A") }, { kind: "chunk", chunk: chunk(7, 0, 3, "A") }, { kind: "chunk", chunk: chunk(7, 2, 3, "C") }]);
  assert.deepEqual(acts, [[], [], [], [], [{ kind: "load", seq: 7, text: "ABC", hash: h(7) }]]);
  // Loaded with the right hash -> have 7, not syncing, step 8 applied next.
  const r = viewerStep(state, { kind: "loaded", seq: 7, hash: h(7) });
  assert.deepEqual(r.actions, [apply(8)]);
  assert.equal(r.state.haveSeq, 7);
  assert.equal(r.state.wantSync, false);
});

test("a whole project whose text doesn't hash to its hash is asked for again", () => {
  let s = viewerJoin().state;
  s = viewerStep(s, { kind: "chunk", chunk: chunk(2, 0, 1, "X") }).state;
  const r = viewerStep(s, { kind: "loaded", seq: 2, hash: h(5) });
  assert.deepEqual(r.actions, [{ kind: "ask-full-sync" }]);
  assert.equal(r.state.haveHash, null);
  assert.equal(r.state.assembly, null);
});

test("chunks: a newer set replaces an older one part-way; older ones are ignored; a timeout while incomplete asks again", () => {
  let s = viewerJoin().state;
  s = viewerStep(s, { kind: "chunk", chunk: chunk(4, 0, 2, "a") }).state;
  s = viewerStep(s, { kind: "chunk", chunk: chunk(6, 1, 2, "y") }).state; // newer: start again
  s = viewerStep(s, { kind: "chunk", chunk: chunk(4, 1, 2, "b") }).state; // older: ignored
  assert.deepEqual(s.assembly?.parts, { 1: "y" });
  const beat = viewerStep(s, { kind: "gap-timeout" }); // asked at join: wait one beat
  assert.deepEqual(beat.actions, []);
  assert.deepEqual(viewerStep(beat.state, { kind: "gap-timeout" }).actions, [{ kind: "ask-full-sync" }]);
  const r = viewerStep(s, { kind: "chunk", chunk: chunk(6, 0, 2, "x") });
  assert.deepEqual(r.actions, [{ kind: "load", seq: 6, text: "xy", hash: h(6) }]);
  // While loading, a timeout doesn't ask again, and more chunks are ignored.
  const b = viewerStep(r.state, { kind: "gap-timeout" });
  assert.deepEqual(b.actions, []);
  assert.deepEqual(viewerStep(b.state, { kind: "gap-timeout" }).actions, []);
  assert.deepEqual(viewerStep(r.state, { kind: "chunk", chunk: chunk(9, 0, 1, "z") }).state.assembly?.seq, 6);
});

test("a change too big for one step comes as chunks between steps, without a sync being asked", () => {
  // Have 3. Step 4 is big: chunks for seq 4 (2 parts). Step 5 arrives in between.
  let s = viewerFrom(3, h(3));
  let r = viewerStep(s, { kind: "chunk", chunk: chunk(4, 0, 2, "p") });
  assert.deepEqual(r.actions, []);
  r = viewerStep(r.state, st(5)); // 5 waits; no catch-up asked while 4's chunks are on their way
  assert.deepEqual(r.actions, []);
  r = viewerStep(r.state, { kind: "chunk", chunk: chunk(4, 1, 2, "q") });
  assert.deepEqual(r.actions, [{ kind: "load", seq: 4, text: "pq", hash: h(4) }]);
  r = viewerStep(r.state, { kind: "loaded", seq: 4, hash: h(4) });
  assert.deepEqual(r.actions, [apply(5)]);
  s = viewerStep(r.state, applied(5)).state;
  assert.equal(s.haveSeq, 5);
  // Chunks for a seq we already have are ignored.
  assert.equal(viewerStep(s, { kind: "chunk", chunk: chunk(5, 0, 1, "old") }).state.assembly, null);
});

test("a whole project that steps already took us past is dropped when it completes", () => {
  // Have 3; chunks for 4 start; step 4 itself also arrives and is applied; then the last chunk of 4 arrives.
  let s = viewerStep(viewerFrom(3, h(3)), { kind: "chunk", chunk: chunk(4, 0, 2, "p") }).state;
  s = viewerStep(s, st(4)).state;
  s = viewerStep(s, applied(4)).state;
  const r = viewerStep(s, { kind: "chunk", chunk: chunk(4, 1, 2, "q") });
  assert.deepEqual(r.actions, []);
  assert.equal(r.state.haveSeq, 4);
});

test("a whole project completing while a step is being applied is loaded after it", () => {
  let s = viewerStep(viewerFrom(3, h(3)), st(4)).state; // applying 4
  s = viewerStep(s, { kind: "chunk", chunk: chunk(6, 0, 1, "six") }).state;
  assert.equal(s.assembly?.ready, true);
  const r = viewerStep(s, applied(4));
  assert.deepEqual(r.actions, [{ kind: "load", seq: 6, text: "six", hash: h(6) }]);
  const done = viewerStep(r.state, { kind: "loaded", seq: 6, hash: h(6) }).state;
  assert.equal(done.haveSeq, 6);
});

test("word of a later head asks for the steps we are missing, once", () => {
  // Have 5, nothing buffered. Head 5: nothing. Head 7: ask since 5. Head 8 while asked: nothing more.
  const { acts, state } = run(viewerFrom(5, h(5)), [{ kind: "head", seq: 5 }, { kind: "head", seq: 7 }, { kind: "head", seq: 8 }]);
  assert.deepEqual(acts, [[], [{ kind: "ask-since", after: 5 }], []]);
  assert.equal(viewerStatus(state), "catching-up");
  // The answer brings 6 and 7.
  const r = run(state, [{ kind: "catch-up-reply", after: 5, messages: [step(6), step(7)] }, applied(6), applied(7)]);
  assert.deepEqual(r.acts, [[apply(6)], [apply(7)], []]);
  assert.equal(viewerStatus(r.state), "live");
  // A head while syncing asks nothing.
  assert.deepEqual(viewerStep(viewerJoin().state, { kind: "head", seq: 9 }).actions, []);
});

test("the buffer holds at most BUFFER_MAX steps; the rest are fetched again later", () => {
  let s = viewerFrom(0, h(0));
  s = viewerStep(s, st(2)).state; // gap at 1: asked
  for (let n = 3; n < BUFFER_MAX + 10; n++) s = viewerStep(s, st(n)).state;
  assert.equal(s.buffer.length, BUFFER_MAX);
  assert.equal(s.buffer[s.buffer.length - 1].seq, BUFFER_MAX + 1);
});

test("viewerStep never changes the state it was given", () => {
  const s = viewerStep(viewerFrom(3, h(3)), st(5)).state;
  const copy = structuredClone(s);
  viewerStep(s, st(4));
  viewerStep(s, { kind: "chunk", chunk: chunk(9, 0, 2, "x") });
  viewerStep(s, { kind: "gap-timeout" });
  assert.deepEqual(s, copy);
});

// ---- Edge cases (written to make every rule above matter; each worked out by hand) ----

const ch = (c: ChunkMessage): ViewerEvent => ({ kind: "chunk", chunk: c });

test("the starting states, exactly", () => {
  assert.deepEqual(viewerJoin().state, { haveSeq: 0, haveHash: null, buffer: [], applying: null, asked: null, wantSync: true, syncs: 0, syncWait: 2, stuckAt: 0, headSeq: 0, bestSeq: 0, assembly: null });
  assert.deepEqual(viewerFrom(4, h(4)), { haveSeq: 4, haveHash: h(4), buffer: [], applying: null, asked: null, wantSync: false, syncs: 0, syncWait: 0, stuckAt: 0, headSeq: 4, bestSeq: 4, assembly: null });
});

test("status: a step waiting with nothing asked is still catching up", () => {
  // Applying 4 with 5 waiting behind it: nothing asked, but not live yet.
  const s = run(viewerFrom(3, h(3)), [st(4), st(5)]).state;
  assert.equal(s.asked, null);
  assert.equal(viewerStatus(s), "catching-up");
});

test("a catch-up answer's other messages (pen, hello) are ignored", () => {
  const s = viewerStep(viewerFrom(3, h(3)), { kind: "head", seq: 6 }).state; // asked since 3
  const hello = { type: "hello", session: S, user: U, name: "Sam", kernel: "k1" } as const;
  const pen = { type: "pen", session: S, rev: 1, holder: U, since: 0, asks: [] } as const;
  const r = viewerStep(s, { kind: "catch-up-reply", after: 3, messages: [hello, pen, step(4)] });
  assert.deepEqual(r.actions, [apply(4)]);
  assert.deepEqual(r.state.buffer, []);
  assert.equal(r.state.assembly, null);
});

test("a catch-up answer with nothing while no later step is known asks nothing more", () => {
  // Have 5; head 7 asked since 5; the answer is empty (the head was early). No gap is known: no sync.
  const s = viewerStep(viewerFrom(5, h(5)), { kind: "head", seq: 7 }).state;
  const r = viewerStep(s, { kind: "catch-up-reply", after: 5, messages: [] });
  assert.deepEqual(r.actions, []);
  assert.equal(r.state.wantSync, false);
});

test("a catch-up answer that brings a whole project instead of steps loads it, without asking for a sync", () => {
  // Have 3, 7 waiting (asked since 3). The server's answer: steps before its copy are gone, here is the copy at 6.
  const s = viewerStep(viewerFrom(3, h(3)), st(7)).state;
  const r = viewerStep(s, { kind: "catch-up-reply", after: 3, messages: [chunk(6, 0, 1, "six")] });
  assert.deepEqual(r.actions, [{ kind: "load", seq: 6, text: "six", hash: h(6) }]);
  const done = viewerStep(r.state, { kind: "loaded", seq: 6, hash: h(6) });
  assert.deepEqual(done.actions, [apply(7)]);
});

test("loaded: ignored with nothing loading, for another seq, or while still collecting", () => {
  const base = viewerFrom(3, h(3));
  assert.deepEqual(viewerStep(base, { kind: "loaded", seq: 3, hash: h(3) }), { state: base, actions: [] });
  const partial = viewerStep(base, ch(chunk(5, 0, 2, "a"))).state;
  assert.deepEqual(viewerStep(partial, { kind: "loaded", seq: 5, hash: h(5) }).state, partial);
  const loading = viewerStep(base, ch(chunk(5, 0, 1, "a"))).state;
  assert.equal(loading.assembly?.loading, true);
  assert.deepEqual(viewerStep(loading, { kind: "loaded", seq: 4, hash: h(4) }).state, loading);
});

test("a step that was asked about: after progress, a gap further on is asked about afresh", () => {
  // Have 3, 5 and 8 waiting: asked since 3. 4 arrives and is applied, then 5: now 6 and 7 are missing, ask since 5.
  let s = run(viewerFrom(3, h(3)), [st(5), st(8)]).state;
  assert.deepEqual(s.asked, { after: 3, tries: 1, fresh: true });
  const r = run(s, [st(4), applied(4), applied(5)]);
  assert.deepEqual(r.acts, [[apply(4)], [apply(5)], [{ kind: "ask-since", after: 5 }]]);
  s = r.state;
  assert.deepEqual(s.asked, { after: 5, tries: 1, fresh: true });
});

test("a re-asked whole project also waits a beat before asking again", () => {
  // Joined (asked, fresh). Beat 1 waits, beat 2 asks, beat 3 waits, beat 4 asks.
  let s = viewerJoin().state;
  const acts: ViewerAction[][] = [];
  for (let i = 0; i < 4; i++) {
    const r = viewerStep(s, { kind: "gap-timeout" });
    s = r.state;
    acts.push(r.actions);
  }
  assert.deepEqual(acts, [[], [{ kind: "ask-full-sync" }], [], [{ kind: "ask-full-sync" }]]);
});

test("while a step is being applied, older and same steps arriving are not kept", () => {
  const s = run(viewerFrom(3, h(3)), [st(4), st(2), st(3), st(4)]).state;
  assert.deepEqual(s.buffer, []);
  assert.equal(s.applying?.seq, 4);
});

test("a joiner takes the server's copy at seq 0 (nothing done yet)", () => {
  const r = viewerStep(viewerJoin().state, ch(chunk(0, 0, 1, "{}", h(0))));
  assert.deepEqual(r.actions, [{ kind: "load", seq: 0, text: "{}", hash: h(0) }]);
  const done = viewerStep(r.state, { kind: "loaded", seq: 0, hash: h(0) });
  assert.equal(done.state.haveSeq, 0);
  assert.equal(viewerStatus(done.state), "live");
});

test("chunks of a seq we already have are not collected, even part of a set", () => {
  const s = viewerStep(viewerFrom(5, h(5)), ch(chunk(5, 0, 2, "a"))).state;
  assert.equal(s.assembly, null);
  assert.equal(viewerStep(viewerFrom(5, h(5)), ch(chunk(4, 0, 2, "a"))).state.assembly, null);
});

test("a complete whole project waiting for a step to finish isn't replaced by a newer set", () => {
  let s = viewerStep(viewerFrom(3, h(3)), st(4)).state; // applying 4
  s = viewerStep(s, ch(chunk(6, 0, 1, "six"))).state; // ready, waiting
  s = viewerStep(s, ch(chunk(7, 0, 2, "sev"))).state;
  assert.equal(s.assembly?.seq, 6);
});

test("collecting: a set is one seq, one hash and one count; a repeated part keeps the first", () => {
  // Same hash, newer seq: a different set.
  let s = viewerStep(viewerFrom(3, h(3)), ch(chunk(4, 0, 2, "a", h(9)))).state;
  s = viewerStep(s, ch(chunk(5, 1, 2, "b", h(9)))).state;
  assert.deepEqual([s.assembly?.seq, s.assembly?.parts], [5, { 1: "b" }]);
  // Same seq, other hash: a different set.
  s = viewerStep(viewerFrom(3, h(3)), ch(chunk(4, 0, 2, "a", h(8)))).state;
  s = viewerStep(s, ch(chunk(4, 1, 2, "b", h(9)))).state;
  assert.deepEqual([s.assembly?.hash, s.assembly?.parts], [h(9), { 1: "b" }]);
  // Same seq and hash, other count: a different set.
  s = viewerStep(viewerFrom(3, h(3)), ch(chunk(4, 0, 2, "a"))).state;
  s = viewerStep(s, ch(chunk(4, 1, 3, "b"))).state;
  assert.deepEqual([s.assembly?.of, s.assembly?.parts], [3, { 1: "b" }]);
  // A part sent again with other text: the first is kept.
  s = viewerStep(viewerFrom(3, h(3)), ch(chunk(4, 0, 2, "A"))).state;
  s = viewerStep(s, ch(chunk(4, 0, 2, "Z"))).state;
  const r = viewerStep(s, ch(chunk(4, 1, 2, "B")));
  assert.deepEqual(r.actions, [{ kind: "load", seq: 4, text: "AB", hash: h(4) }]);
});

test("asking for a sync keeps a complete whole project and loads it; a part-collected one is dropped", () => {
  // Applying 4; a whole project for 6 is complete and waiting. 4's result is wrong: sync wanted, and 6 is it.
  let s = viewerStep(viewerFrom(3, h(3)), st(4)).state;
  s = viewerStep(s, ch(chunk(6, 0, 1, "six"))).state;
  const r = viewerStep(s, applied(4, h(99)));
  assert.deepEqual(r.actions, [{ kind: "ask-full-sync" }, { kind: "load", seq: 6, text: "six", hash: h(6) }]);
  // Part-collected: dropped.
  let p = viewerStep(viewerFrom(3, h(3)), ch(chunk(6, 0, 2, "s"))).state;
  p = viewerStep(p, { kind: "step", step: step(4, h(77)) }).state; // wrong base: sync
  assert.equal(p.wantSync, true);
  assert.equal(p.assembly, null);
});

test("a whole project that completes while the step to the same seq is applied is dropped", () => {
  // Applying 4; the last chunk of 4's set arrives; 4 applies fine: we have 4 already, nothing to load.
  let s = viewerStep(viewerFrom(3, h(3)), ch(chunk(4, 0, 2, "p"))).state;
  s = viewerStep(s, st(4)).state;
  s = viewerStep(s, ch(chunk(4, 1, 2, "q"))).state;
  assert.equal(s.assembly?.ready, true);
  const r = viewerStep(s, applied(4));
  assert.deepEqual(r.actions, []);
  assert.equal(r.state.assembly, null);
  assert.equal(r.state.haveSeq, 4);
});

test("a part-collected whole project that steps overtook is dropped, and a later gap is asked about", () => {
  // Chunks for 4 start (1 of 2), then steps 4 and 5 arrive and apply; then 7: 6 is missing, ask since 5.
  let s = viewerStep(viewerFrom(3, h(3)), ch(chunk(4, 0, 2, "p"))).state;
  s = run(s, [st(4), applied(4), st(5), applied(5)]).state;
  assert.equal(s.assembly, null);
  assert.deepEqual(viewerStep(s, st(7)).actions, [{ kind: "ask-since", after: 5 }]);
});

test("after loading, steps kept from before it (and the one it is) are dropped, the next applied", () => {
  // Joining: 5, 7 and 8 arrive and wait. The copy at 7 loads: 5 and 7 go, 8 is applied.
  const s = run(viewerJoin().state, [st(5), st(7), st(8), ch(chunk(7, 0, 1, "x"))]).state;
  const r = viewerStep(s, { kind: "loaded", seq: 7, hash: h(7) });
  assert.deepEqual(r.actions, [apply(8)]);
  assert.deepEqual(r.state.buffer, []);
});

test("while a step is being applied, a chunk of what we already have is not collected", () => {
  const s = run(viewerFrom(3, h(3)), [st(4), ch(chunk(3, 0, 2, "old")), ch(chunk(2, 0, 2, "older"))]).state;
  assert.equal(s.applying?.seq, 4);
  assert.equal(s.assembly, null);
});

test("distrust (LV1d: the solid fingerprint differs): the whole project is asked for, then the waiting steps carry on", () => {
  // Have 3, live. Distrust -> want a sync, ask the whole project, status syncing. Step 5 arrives -> kept (no apply
  // while syncing). The copy at 4 arrives -> load 4. Loaded with h(4) -> have 4, then step 5 applied from the buffer.
  const r = run(viewerFrom(3, h(3)), [{ kind: "distrust" }, st(5), { kind: "chunk", chunk: chunk(4, 0, 1, "four") }]);
  assert.deepEqual(r.acts, [[{ kind: "ask-full-sync" }], [], [{ kind: "load", seq: 4, text: "four", hash: h(4) }]]);
  assert.equal(viewerStatus(viewerStep(viewerFrom(3, h(3)), { kind: "distrust" }).state), "syncing");
  const after = run(r.state, [{ kind: "loaded", seq: 4, hash: h(4) }, applied(5)]);
  assert.deepEqual(after.acts, [[apply(5)], []]);
  assert.equal(after.state.haveSeq, 5);
  assert.equal(viewerStatus(after.state), "live");
});

test("distrust while a step is in hand drops it: its late answer changes nothing", () => {
  // Have 3. Step 4 -> apply 4. Distrust -> applying dropped, ask whole project. Applied 4 (late) -> ignored: still 3, syncing.
  const r = run(viewerFrom(3, h(3)), [st(4), { kind: "distrust" }, applied(4)]);
  assert.deepEqual(r.acts, [[apply(4)], [{ kind: "ask-full-sync" }], []]);
  assert.equal(r.state.applying, null);
  assert.equal(r.state.haveSeq, 3);
  assert.equal(r.state.wantSync, true);
});

test("distrust while a sync is already wanted asks nothing more (the beat repeats the ask)", () => {
  // Joining (sync wanted, asked) -> distrust -> no action, state unchanged.
  const j = viewerJoin();
  const r = viewerStep(j.state, { kind: "distrust" });
  assert.deepEqual(r.actions, []);
  assert.deepEqual(r.state, j.state);
  // And a second distrust after the first: only the first asks.
  const twice = run(viewerFrom(3, h(3)), [{ kind: "distrust" }, { kind: "distrust" }]);
  assert.deepEqual(twice.acts, [[{ kind: "ask-full-sync" }], []]);
});

// ---- LV7 B1/B2: one person can't make the others download the whole design over and over ----

test("the paced waits, by hand: 2 with no answer, then 4, 8, 16, 32, then stopped", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(syncWait), [2, 2, 4, 8, 16, 32, Infinity, Infinity]);
  assert.equal(SYNC_TRIES, 6);
  assert.equal(SYNC_WAIT_MAX, 64);
});

/**
 * A viewer against a server that always answers a full sync with `reply` (and its head), loads every text it is
 * handed with the right hash, and applies every step to `appliedHash(step)`. Gives the beats at which a full sync was
 * asked, over `beats` beats (each beat: the gap-timeout, then whatever it asked is answered at once).
 */
function drive(reply: { messages: (StepMessage | ChunkMessage)[]; head: number }, beats: number, appliedHash: (st: StepMessage) => string | null, extra: (beat: number) => ViewerEvent[] = () => []) {
  let state = viewerJoin().state;
  const asks: number[] = [];
  let beat = 0;
  const settle = (first: ViewerAction[]) => {
    const todo = [...first];
    for (let guard = 0; todo.length > 0; guard++) {
      assert.ok(guard < 10_000, "settles");
      const a = todo.shift()!;
      const events: ViewerEvent[] =
        a.kind === "ask-full-sync"
          ? (asks.push(beat), [{ kind: "catch-up-reply", after: -1, messages: reply.messages }, { kind: "head", seq: reply.head }])
          : a.kind === "load"
            ? [{ kind: "loaded", seq: a.seq, hash: a.hash }]
            : a.kind === "apply"
              ? [{ kind: "applied", seq: a.step.seq, hash: appliedHash(a.step) }]
              : [{ kind: "catch-up-reply", after: a.after, messages: reply.messages.filter((m) => m.seq > a.after) }, { kind: "head", seq: reply.head }];
      for (const e of events) {
        const r = viewerStep(state, e);
        state = r.state;
        todo.push(...r.actions);
      }
    }
  };
  settle(viewerJoin().actions);
  for (beat = 1; beat <= beats; beat++) {
    for (const e of [...extra(beat), { kind: "gap-timeout" } as ViewerEvent]) {
      const r = viewerStep(state, e);
      state = r.state;
      settle(r.actions);
    }
  }
  return { asks, state };
}

test("B1: a step whose result can't match makes full syncs wait longer each time, then stop", () => {
  // The copy at 4, then step 5 whose result the viewer never gets. Before LV7 this asked once per round trip, forever.
  const bad = step(5, h(4), h(55));
  const { asks, state } = drive({ messages: [chunk(4, 0, 1, "{}"), bad], head: 5 }, 1000, () => h(5));
  // Join (beat 0), at once after the first bad apply (beat 0), then after 4, 8, 16 and 32 beats; then no more.
  assert.deepEqual(asks, [0, 0, 4, 12, 28, 60]);
  assert.equal(asks.length, SYNC_TRIES);
  assert.equal(viewerStatus(state), "syncing", "shown as not caught up (amber), never as live");
});

test("B1: a step whose base can't match is paced the same way", () => {
  const { asks } = drive({ messages: [chunk(4, 0, 1, "{}"), step(5, h(44), h(5))], head: 5 }, 1000, () => h(5));
  assert.deepEqual(asks, [0, 0, 4, 12, 28, 60]);
});

test("B1: once stopped, one more ask per SYNC_WAIT_MAX beats only after the session has moved on", () => {
  const bad = step(5, h(4), h(55));
  // The session moves on to step 6 at beat 200 and 7 at beat 220 (heads); nothing at beat 400.
  const moved = (b: number): ViewerEvent[] => (b === 200 ? [{ kind: "head", seq: 6 }] : b === 220 ? [{ kind: "head", seq: 7 }] : b === 400 ? [{ kind: "head", seq: 5 }] : []);
  const { asks } = drive({ messages: [chunk(4, 0, 1, "{}"), bad], head: 5 }, 1000, () => h(5), moved);
  assert.deepEqual(asks, [0, 0, 4, 12, 28, 60, 263], "64 beats counting beat 200 itself; the head at 220 came while waiting, and 5 isn't news");
});

test("B2: a step every viewer refuses (never delivered, yet the head is past it) is paced and stops too", () => {
  // The server's head says 5, but the reply only ever brings the copy at 4 (step 5 refused as unreadable).
  // The holder's heartbeat says 5 every 5 beats.
  const { asks } = drive({ messages: [chunk(4, 0, 1, "{}")], head: 5 }, 3000, () => null, (b) => (b % 5 === 0 ? [{ kind: "head", seq: 5 }] : []));
  // Each time: the copy loads, three catch-ups bring nothing (CATCH_UP_TRIES), then a full sync, paced 4, 8, 16, 32.
  // Before LV7: one full sync about every 5.5 s for good (hunter B's run).
  assert.deepEqual(asks, [0, 10, 24, 38, 61, 102]);
  assert.equal(asks.length, SYNC_TRIES);
});

test("B1: a good step then a bad one, again and again, is paced too (only a step past any applied resets the pace)", () => {
  // Each sync loads 4, applies 5 (the first time: progress) and fails on 6. Step 5 again is no progress.
  const { asks } = drive({ messages: [chunk(4, 0, 1, "{}"), step(5), step(6, h(5), h(66))], head: 6 }, 1000, (st) => (st.seq === 5 ? h(5) : h(6)));
  assert.deepEqual(asks, [0, 0, 0, 4, 12, 28, 60], "the join, at once after the first failure, at once after step 5 was new, then paced");
});

test("B1: a holder whose steps keep applying is followed at full speed: each new step resets the pace", () => {
  let state = viewerFrom(4, h(4));
  let syncs = 0;
  for (let n = 5; n < 40; n++) {
    // Step n applies; then a whole-design reload (distrust, as a fingerprint difference asks) goes at once each time.
    let r = viewerStep(state, st(n));
    r = viewerStep(r.state, applied(n));
    r = viewerStep(r.state, { kind: "distrust" });
    syncs += r.actions.filter((a) => a.kind === "ask-full-sync").length;
    r = viewerStep(r.state, { kind: "catch-up-reply", after: -1, messages: [chunk(n, 0, 1, "{}")] });
    r = viewerStep(r.state, { kind: "loaded", seq: n, hash: h(n) });
    state = r.state;
  }
  assert.equal(syncs, 35);
});

test("B1: a big change followed while live (past any step had) resets the pace; one already had, or a sync's own load, doesn't", () => {
  // Two answered syncs with no step since: the next one waits.
  let s: ViewerState = { ...viewerFrom(4, h(4)), syncs: 2 };
  let r = viewerStep(s, { kind: "distrust" });
  assert.deepEqual(r.actions, [], "paced: waits");
  assert.equal(r.state.syncWait, 4);
  // The same, after a big change at 5 (past 4) was loaded while live: at once.
  s = { ...viewerFrom(4, h(4)), syncs: 2 };
  r = viewerStep(s, ch(chunk(5, 0, 1, "{}")));
  assert.deepEqual(r.actions, [{ kind: "load", seq: 5, text: "{}", hash: h(5) }]);
  r = viewerStep(r.state, { kind: "loaded", seq: 5, hash: h(5) });
  assert.equal(r.state.syncs, 0);
  assert.equal(r.state.bestSeq, 5);
  assert.deepEqual(viewerStep(r.state, { kind: "distrust" }).actions, [{ kind: "ask-full-sync" }]);
  // A big change at 5 when step 5 was had before (bestSeq 6): no reset.
  s = { ...viewerFrom(4, h(4)), syncs: 2, bestSeq: 6 };
  r = viewerStep(s, ch(chunk(5, 0, 1, "{}")));
  r = viewerStep(r.state, { kind: "loaded", seq: 5, hash: h(5) });
  assert.equal(r.state.syncs, 2);
  assert.equal(r.state.bestSeq, 6);
  // A big change exactly at bestSeq: no reset either (past it only).
  s = { ...viewerFrom(4, h(4)), syncs: 2, bestSeq: 5 };
  r = viewerStep(viewerStep(s, ch(chunk(5, 0, 1, "{}"))).state, { kind: "loaded", seq: 5, hash: h(5) });
  assert.equal(r.state.syncs, 2);
  // A sync's own load (wanted) is no progress.
  s = { ...viewerJoin().state, syncs: 2 };
  r = viewerStep(viewerStep(s, ch(chunk(9, 0, 1, "{}"))).state, { kind: "loaded", seq: 9, hash: h(9) });
  assert.equal(r.state.syncs, 2);
  assert.equal(r.state.bestSeq, 0);
});

test("B1: stopped, the heads already heard don't start it again; an answer that stops it takes the newest head heard", () => {
  // Heard up to 7, five syncs answered; the sixth answer stops it at 7.
  let s: ViewerState = { ...viewerJoin().state, syncs: 5, headSeq: 7 };
  let r = viewerStep(s, { kind: "catch-up-reply", after: -1, messages: [] });
  assert.equal(r.state.syncWait, Infinity);
  assert.equal(r.state.stuckAt, 7);
  r = viewerStep(r.state, { kind: "head", seq: 7 });
  assert.equal(r.state.syncWait, Infinity, "7 is no news");
  r = viewerStep(r.state, { kind: "head", seq: 8 });
  assert.equal(r.state.syncWait, SYNC_WAIT_MAX);
  assert.equal(r.state.stuckAt, 8);
  // A catch-up's answer (not -1) or one while not syncing counts nothing.
  s = { ...viewerJoin().state, syncs: 3 };
  assert.equal(viewerStep(s, { kind: "catch-up-reply", after: 0, messages: [] }).state.syncs, 3);
  s = { ...viewerFrom(4, h(4)), syncs: 3 };
  assert.equal(viewerStep(s, { kind: "catch-up-reply", after: -1, messages: [] }).state.syncs, 3);
  // A sync started when already stopped (startSync) also takes the newest head heard.
  s = { ...viewerFrom(4, h(4)), syncs: SYNC_TRIES, headSeq: 9, stuckAt: 2 };
  r = viewerStep(s, { kind: "distrust" });
  assert.deepEqual(r.actions, []);
  assert.equal(r.state.stuckAt, 9);
  assert.equal(viewerStep(r.state, { kind: "head", seq: 9 }).state.syncWait, Infinity);
  // Heads are remembered (the newest).
  assert.equal(viewerStep(viewerStep(viewerFrom(4, h(4)), { kind: "head", seq: 3 }).state, { kind: "head", seq: 2 }).state.headSeq, 4);
});
