// The follower (LV1c): joining, looking for missed steps on (re)connect and when quiet, the page's failures, and
// stopping. Hand-worked with a scripted link and a manual clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEAT_MS, Follower, QUIET_CHECK_MS, type FollowLink } from "../src/follow.ts";
import type { CatchUp } from "../src/link.ts";
import type { LiveMessage, StepMessage } from "../src/messages.ts";
import type { TransportStatus } from "../src/transport.ts";
import { toChunks } from "../src/chunks.ts";
import { ManualClock, S, settle, step } from "./link-script.ts";
import { hashOf } from "./link-sim.ts";

/** Texts "t0", "t1", ... with their hashes; step n turns text n-1 into text n. */
const T = (n: number) => `{"n":${n}}`;
const Hn = (n: number) => hashOf(T(n));
const stepN = (n: number): StepMessage => step(n, { base: Hn(n - 1), result: Hn(n), diff: [{ path: ["n"], set: n }] });

class ScriptLink implements FollowLink {
  ms = new Set<(m: LiveMessage) => void>();
  hs = new Set<(s: number) => void>();
  ss = new Set<(s: TransportStatus) => void>();
  st: TransportStatus = "connecting";
  catchUps: number[] = [];
  syncs = 0;
  /** What the server has: the last step, and the copy's step. */
  last = 0;
  copyAt = 0;
  offline = false;
  on(l: (m: LiveMessage) => void) {
    this.ms.add(l);
    return () => this.ms.delete(l);
  }
  onHead(l: (s: number) => void) {
    this.hs.add(l);
    return () => this.hs.delete(l);
  }
  onStatus(l: (s: TransportStatus) => void) {
    this.ss.add(l);
    return () => this.ss.delete(l);
  }
  status() {
    return this.st;
  }
  set(s: TransportStatus) {
    this.st = s;
    for (const l of this.ss) l(s);
  }
  emit(m: LiveMessage) {
    for (const l of this.ms) l(m);
  }
  steps(from: number): LiveMessage[] {
    const out: LiveMessage[] = [];
    for (let n = from; n <= this.last; n++) out.push(stepN(n));
    return out;
  }
  async catchUp(after: number): Promise<CatchUp | null> {
    this.catchUps.push(after);
    if (this.offline) return null;
    return { lastSeq: this.last, messages: this.steps(after + 1) };
  }
  async fullSync(): Promise<CatchUp | null> {
    this.syncs++;
    if (this.offline) return null;
    return { lastSeq: this.last, messages: [...toChunks(S, this.copyAt, T(this.copyAt), Hn(this.copyAt)), ...this.steps(this.copyAt + 1)] };
  }
}

function follower(link: ScriptLink, clock: ManualClock, from?: { seq: number; hash: string }, fail: { apply?: boolean } = {}) {
  let text = from ? T(from.seq) : "";
  const f = new Follower({
    link,
    clock,
    from,
    page: {
      apply: async (s) => {
        if (fail.apply) throw new Error("the page broke");
        const n = JSON.parse(text).n;
        if (s.diff.length !== 1 || n !== s.seq - 1) return null;
        text = T(s.seq);
        return hashOf(text);
      },
      load: async (_seq, t) => {
        text = t;
        return hashOf(t);
      },
    },
  });
  return { f, text: () => text };
}

test("joining: the whole design once, then the steps after it; live once both are in", async () => {
  const link = new ScriptLink();
  link.copyAt = 3;
  link.last = 5;
  const clock = new ManualClock();
  const { f, text } = follower(link, clock);
  const seen: string[] = [];
  f.onStatus((s) => seen.push(s));
  assert.equal(f.status(), "syncing");
  await settle();
  assert.equal(link.syncs, 1);
  assert.equal(text(), T(5));
  assert.equal(f.viewer().haveSeq, 5);
  assert.equal(f.status(), "live");
  assert.deepEqual(seen, ["live"]);
  assert.equal(f.counts.loaded, 1);
  assert.equal(f.counts.applied, 2);
});

test("on (re)connect it looks for missed steps; not while the whole design is still loading", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  link.last = 2;
  const { f, text } = follower(link, clock, { seq: 0, hash: Hn(0) });
  await settle();
  // Opening (the first join counts: steps sent before we joined were never heard).
  link.set("open");
  await settle();
  assert.deepEqual(link.catchUps, [0]);
  assert.equal(text(), T(2));
  // A drop: steps 3 and 4 go by unheard; back again, one look from step 2 brings them.
  link.set("connecting");
  link.last = 4;
  link.set("open");
  await settle();
  assert.deepEqual(link.catchUps, [0, 2]);
  assert.equal(f.viewer().haveSeq, 4);
  assert.equal(f.status(), "live");
});

test("a look asked while loading the whole design waits until it has loaded", async () => {
  const link = new ScriptLink();
  link.offline = true; // the first full sync gets no answer
  const clock = new ManualClock();
  const { f } = follower(link, clock);
  await settle();
  link.set("open");
  await settle();
  assert.deepEqual(link.catchUps, [], "syncing: no look yet");
  link.offline = false;
  link.last = 1;
  // The machine asks for the whole design again two beats on.
  await clock.advance(2 * BEAT_MS);
  assert.equal(link.syncs, 2);
  assert.equal(f.status(), "live");
  assert.deepEqual(link.catchUps, [1], "the waiting look, once loaded");
});

test("quiet: a last step lost without a drop is found at QUIET_CHECK_MS, not before", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f } = follower(link, clock, { seq: 0, hash: Hn(0) });
  link.set("open");
  await settle();
  link.last = 1; // step 1's broadcast never arrives
  await clock.advance(QUIET_CHECK_MS - 1);
  assert.equal(f.viewer().haveSeq, 0);
  await clock.advance(1);
  assert.equal(f.viewer().haveSeq, 1);
  assert.deepEqual(link.catchUps, [0, 0]);
});

test("no answer to a look: asked again two beats later, not on every beat", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  follower(link, clock, { seq: 0, hash: Hn(0) });
  link.offline = true;
  link.set("open");
  await settle();
  await clock.advance(2 * BEAT_MS - 1);
  assert.equal(link.catchUps.length, 1);
  await clock.advance(1);
  assert.equal(link.catchUps.length, 2);
  await clock.advance(2 * BEAT_MS);
  assert.equal(link.catchUps.length, 3);
});

test("steps broadcast in order are applied without any asking", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f, text } = follower(link, clock, { seq: 0, hash: Hn(0) });
  for (let n = 1; n <= 3; n++) link.emit(stepN(n));
  await settle();
  assert.equal(text(), T(3));
  assert.deepEqual(link.catchUps, []);
  assert.equal(link.syncs, 0);
  assert.equal(f.status(), "live");
});

test("a page that throws while applying: the follower loads the whole design instead", async () => {
  const link = new ScriptLink();
  link.copyAt = 1;
  link.last = 1;
  const clock = new ManualClock();
  const { f, text } = follower(link, clock, { seq: 0, hash: Hn(0) }, { apply: true });
  link.emit(stepN(1));
  await settle();
  assert.equal(link.syncs, 1);
  assert.equal(text(), T(1));
  assert.equal(f.viewer().haveSeq, 1);
});

test("a catch-up whose last piece was refused: the rest is asked for at once, not at the next quiet look", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f } = follower(link, clock, { seq: 0, hash: Hn(0) });
  link.last = 3;
  let first = true;
  const real = link.catchUp.bind(link);
  link.catchUp = async (after: number) => {
    const r = await real(after);
    if (first && r) {
      first = false;
      return { lastSeq: r.lastSeq, messages: r.messages.slice(0, -1) }; // step 3 failed its checks
    }
    return r;
  };
  link.set("open");
  await settle();
  assert.deepEqual(link.catchUps, [0, 2]);
  assert.equal(f.viewer().haveSeq, 3);
});

test("a head ahead of us asks for the steps after ours", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f } = follower(link, clock, { seq: 0, hash: Hn(0) });
  link.last = 2;
  for (const l of link.hs) l(2);
  await settle();
  assert.deepEqual(link.catchUps, [0]);
  assert.equal(f.viewer().haveSeq, 2);
});

test("closed: no more beats, looks or applies", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f, text } = follower(link, clock, { seq: 0, hash: Hn(0) });
  f.close();
  link.emit(stepN(1));
  link.set("open");
  await clock.advance(QUIET_CHECK_MS * 2);
  assert.equal(text(), T(0));
  assert.deepEqual(link.catchUps, []);
  assert.equal(link.ms.size + link.hs.size + link.ss.size, 0);
});

test("a big change broadcast as chunks is loaded without asking for anything", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f, text } = follower(link, clock, { seq: 0, hash: Hn(0) });
  for (const c of toChunks(S, 1, T(1), Hn(1))) link.emit(c);
  await settle();
  assert.equal(text(), T(1));
  assert.equal(f.viewer().haveSeq, 1);
  assert.deepEqual(link.catchUps, []);
  assert.equal(link.syncs, 0);
});

test("the dot's status is told once per change, and a listener can stop listening", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const held: (() => void)[] = [];
  const real = link.catchUp.bind(link);
  link.catchUp = (after: number) => new Promise((done) => held.push(() => void real(after).then(done)));
  const { f } = follower(link, clock, { seq: 0, hash: Hn(0) });
  const seen: string[] = [];
  const stop = f.onStatus((s) => seen.push(s));
  const other: string[] = [];
  f.onStatus((s) => other.push(s));
  const gap = async (to: number) => {
    link.last = to;
    link.emit(stepN(to)); // the steps before it missing: catching up until the answer comes
    link.emit(stepN(to)); // (heard twice: no second word)
    await settle();
    held.shift()!();
    await settle();
  };
  await gap(3);
  assert.deepEqual(seen, ["catching-up", "live"]);
  stop();
  await gap(6);
  assert.deepEqual(seen, ["catching-up", "live"]);
  assert.deepEqual(other, ["catching-up", "live", "catching-up", "live"]);
  assert.equal(f.counts.catchUps, 2);
});

test("answers still on their way when the follower closes are dropped", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  let release: () => void = () => undefined;
  link.fullSync = () => new Promise((done) => (release = () => done({ lastSeq: 0, messages: toChunks(S, 0, T(0), Hn(0)) })));
  const { f, text } = follower(link, clock);
  await settle();
  f.close();
  release();
  await settle();
  assert.equal(text(), "");
  assert.equal(f.counts.loaded, 0);
});

test("one look at a time: opening twice while the first look is out asks once, then counts it", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  let release: () => void = () => undefined;
  const real = link.catchUp.bind(link);
  link.catchUp = (after: number) => new Promise((done) => (release = () => void real(after).then(done)));
  const { f } = follower(link, clock, { seq: 0, hash: Hn(0) });
  link.set("open");
  link.set("connecting");
  link.set("open");
  await settle();
  assert.equal(f.counts.looks, 1);
  release();
  await settle();
  // The second open's look waited and goes now.
  assert.equal(f.counts.looks, 2);
});

test("a look's answer is not taken as the answer to the machine's own catch-up", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f } = follower(link, clock, { seq: 1, hash: Hn(1) });
  let calls = 0;
  link.catchUp = async (after: number) => {
    link.catchUps.push(after);
    calls++;
    if (calls === 1) return new Promise<never>(() => undefined); // the machine's ask: no answer yet
    return { lastSeq: 1, messages: [] }; // the look: nothing new
  };
  link.emit(stepN(3)); // step 2 missing: the machine asks for the steps after 1
  await settle();
  link.set("open"); // a look from 1 comes back empty
  await settle();
  assert.deepEqual(link.catchUps, [1, 1]);
  assert.equal(link.syncs, 0, "an empty look is no reason to load the whole design");
  assert.equal(f.status(), "catching-up");
});

test("resync (LV1d): the whole design is loaded again though every hash matched, once, then steps carry on", async () => {
  const link = new ScriptLink();
  const clock = new ManualClock();
  const { f, text } = follower(link, clock, { seq: 0, hash: Hn(0) });
  for (let n = 1; n <= 2; n++) link.emit(stepN(n));
  await settle();
  assert.equal(f.counts.loaded, 0);
  link.copyAt = 2;
  link.last = 2;
  f.resync();
  f.resync(); // a second ask while the first is on its way asks nothing more
  await settle();
  assert.equal(link.syncs, 1);
  assert.equal(f.counts.loaded, 1);
  assert.equal(text(), T(2));
  assert.equal(f.status(), "live");
  link.emit(stepN(3));
  await settle();
  assert.equal(text(), T(3));
  // Closed: a resync asks nothing.
  f.close();
  f.resync();
  await settle();
  assert.equal(link.syncs, 1);
});
