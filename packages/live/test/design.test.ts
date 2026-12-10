// Live design on a page (design.ts, LV1d), hand-worked: a page made of a JSON project and the real undo history
// (@fission/core), and a scripted link that records what is posted and answers as told. Each expected value is
// worked out beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, projectToJson, type Project } from "@fission/core";
import { designLive, NO_FINGERPRINT, READ_AGAIN_MS, stepLabel, type DesignApp, type DesignChange, type DesignFollowStatus, type DesignLink, type DesignServerState, type FingerprintReport } from "../src/design.ts";
import type { CatchUp, LinkNotice } from "../src/link.ts";
import type { ChunkMessage, HelloMessage, LiveMessage, PenMessage, StepMessage } from "../src/messages.ts";
import type { TransportStatus } from "../src/transport.ts";
import { toChunks } from "../src/chunks.ts";
import { diffProject, type Json } from "../src/diff.ts";
import { ManualClock, ME, OTHER, S } from "./link-script.ts";
import { hashOf } from "./link-sim.ts";

/** Lets every answer under way land: SHA-256 (Web Crypto) answers from another thread, so a few real timer turns. */
const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 1));
};
const text = (x: Json) => projectToJson(x as unknown as Project);
/** The page's solid fingerprint for a text: made up, but the same for the same text. */
const fpOf = (t: string) => hashOf(`solid of ${t}`);
const P = (n: number): Json => ({ name: "Bracket", workspaces: { design: { width: n } } });

/** A page on a JSON project with the real history; `put` and `drawn` can be held or planted. */
class Page implements DesignApp {
  kernel = "k1";
  doc: Json;
  history;
  puts: { text: string; fresh: boolean }[] = [];
  opened: string[] = [];
  /** While set, `drawn` waits for it (a rebuild under way). */
  gate: Promise<void> | null = null;
  /** The fingerprint `put` gives (default: the text's). */
  plant: ((t: string, fresh: boolean) => string | null) | null = null;
  constructor(start: Json) {
    this.doc = start;
    this.history = createHistory({ capture: () => text(this.doc), restore: (s) => void (this.doc = JSON.parse(s)) });
  }
  text = () => text(this.doc);
  textOf = (j: Json) => text(j);
  onChange = (l: (c: DesignChange) => void) => this.history.onChange(() => l(this.history.lastChange()));
  async drawn() {
    while (this.gate) await this.gate;
    return { text: this.text(), fp: fpOf(this.text()) };
  }
  async put(t: string, fresh: boolean) {
    this.doc = JSON.parse(t);
    this.puts.push({ text: t, fresh });
    return this.plant ? this.plant(t, fresh) : fpOf(t);
  }
  record = (label: string) => void this.history.record(label);
  async open(t: string) {
    this.doc = JSON.parse(t);
    this.opened.push(t);
    this.history.reset();
  }
  fence = () => this.history.fence();
  amend = () => void this.history.amend();
  /** A person's edit: the project changed and recorded. */
  edit(n: number, label = `Width ${n}`) {
    this.doc = P(n);
    this.history.record(label);
  }
}

/** A link that records what is posted and answers from a script. */
class Link implements DesignLink {
  session = S;
  me = ME;
  posted: (StepMessage | ChunkMessage)[][] = [];
  copies: ChunkMessage[][] = [];
  resent: ChunkMessage[][] = [];
  state: DesignServerState | null = { lastSeq: 0, syncSeq: null, members: [{ id: ME, name: "Ben" }, { id: OTHER, name: "Ana" }] };
  stateReads = 0;
  penNow: PenMessage | null = { type: "pen", session: S, rev: 3, holder: ME, since: 0, asks: [] };
  here: HelloMessage[] = [];
  /** What the server has, for the follower's asks: the copy text and its step, then steps after it. */
  copy: { seq: number; text: string } | null = null;
  steps: StepMessage[] = [];
  syncs = 0;
  private ms = new Set<(m: LiveMessage) => void>();
  private ns = new Set<(n: LinkNotice) => void>();
  on(l: (m: LiveMessage) => void) {
    this.ms.add(l);
    return () => this.ms.delete(l);
  }
  onStatus(_l: (s: TransportStatus) => void) {
    return () => undefined;
  }
  onHead(_l: (s: number) => void) {
    return () => undefined;
  }
  status(): TransportStatus {
    return "open";
  }
  async catchUp(after: number): Promise<CatchUp | null> {
    const steps = this.steps.filter((s) => s.seq > after);
    return { lastSeq: Math.max(after, ...steps.map((s) => s.seq)), messages: steps };
  }
  async fullSync(): Promise<CatchUp | null> {
    this.syncs++;
    if (!this.copy) return null;
    const c = this.copy;
    const after = this.steps.filter((s) => s.seq > c.seq);
    return { lastSeq: Math.max(c.seq, ...after.map((s) => s.seq)), messages: [...toChunks(S, c.seq, c.text, hashOf(c.text)), ...after] };
  }
  pen() {
    return this.penNow;
  }
  people() {
    return this.here;
  }
  post(m: readonly (StepMessage | ChunkMessage)[]) {
    this.posted.push([...m]);
  }
  postCopy(c: readonly ChunkMessage[]) {
    this.copies.push([...c]);
  }
  resend(c: readonly ChunkMessage[]) {
    this.resent.push([...c]);
  }
  onNotice(l: (n: LinkNotice) => void) {
    this.ns.add(l);
    return () => this.ns.delete(l);
  }
  async serverState() {
    this.stateReads++;
    return this.state;
  }
  emit(m: LiveMessage) {
    for (const l of this.ms) l(m);
  }
  notice(n: LinkNotice) {
    for (const l of this.ns) l(n);
  }
  /** Steps posted, as one list. */
  stepsPosted(): StepMessage[] {
    return this.posted.flat().filter((m): m is StepMessage => m.type === "step");
  }
}

/** A step from the holder (OTHER) turning text `a` into text `b`. */
function stepFrom(seq: number, a: string, b: string, extra: Partial<StepMessage> = {}): StepMessage {
  return { type: "step", session: S, seq, author: OTHER, turn: 1, label: `Edit ${seq}`, base: hashOf(a), result: hashOf(b), diff: diffProject(JSON.parse(a), JSON.parse(b)), fp: fpOf(b), kernel: "k1", at: 0, ...extra };
}

// ---- words ----

test("stepLabel: the newest change that names something; amends alone repeat the step before", () => {
  const cases: [DesignChange[], string, string][] = [
    [[{ kind: "record", label: "Extrude 1", merged: false }], "", "Extrude 1"],
    [[{ kind: "record", label: "", merged: false }], "", "Edit"],
    [[{ kind: "undo", label: "Extrude 1" }], "", "Undo Extrude 1"],
    [[{ kind: "undo", label: "" }], "", "Undo edit"],
    [[{ kind: "redo", label: "Box 1" }], "", "Redo Box 1"],
    [[{ kind: "redo", label: "" }], "", "Redo edit"],
    [[{ kind: "jump", label: "Box 1", back: true }], "", "Back to Box 1"],
    [[{ kind: "jump", label: "", back: true }], "", "Back to the start"],
    [[{ kind: "jump", label: "Box 2", back: false }], "", "Forward to Box 2"],
    [[{ kind: "jump", label: "", back: false }], "", "Forward to edit"],
    [[{ kind: "start" }], "", "Another design"],
    // Newest first: the record after the undo names the step; amends after a record don't hide it.
    [[{ kind: "undo", label: "A" }, { kind: "record", label: "B", merged: false }, { kind: "amend" }], "", "B"],
    [[{ kind: "amend" }], "Width 50", "Width 50"],
    [[{ kind: "amend" }, { kind: "fence" }], "", "Edit"],
    [[], "Box 1", "Box 1"],
  ];
  for (const [changes, previous, want] of cases) assert.equal(stepLabel(changes, previous), want, JSON.stringify(changes));
});

// ---- holding the pen ----

test("hold, a new session: our design goes first as the copy at step 0; each edit then goes as the next step", async () => {
  const page = new Page(P(40));
  const link = new Link();
  const clock = new ManualClock();
  const stop = designLive(page, { clock }).hold(link);
  await settle();
  const t0 = text(P(40));
  assert.deepEqual(link.copies, [toChunks(S, 0, t0, hashOf(t0))]);
  assert.deepEqual(link.posted, []);
  page.edit(50, "Width 50");
  await settle();
  const t1 = text(P(50));
  // Step 1: from t0 to t1, our member id (the server puts in the real author), turn = the pen's rev (3).
  assert.deepEqual(link.stepsPosted(), [
    { type: "step", session: S, seq: 1, author: ME, turn: 3, label: "Width 50", base: hashOf(t0), result: hashOf(t1), diff: [{ path: ["workspaces", "design", "width"], set: 50 }], fp: fpOf(t1), kernel: "k1", at: 0 },
  ]);
  page.history.undo();
  await settle();
  assert.equal(link.stepsPosted()[1].seq, 2);
  assert.equal(link.stepsPosted()[1].label, "Undo Width 50");
  assert.equal(link.stepsPosted()[1].result, hashOf(t0));
  stop();
  page.edit(60);
  await settle();
  assert.equal(link.stepsPosted().length, 2, "nothing after stop");
});

test("hold: changes made while the design is still being drawn go as one step, named after the newest", async () => {
  const page = new Page(P(40));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  let open!: () => void;
  page.gate = new Promise((r) => (open = r));
  page.edit(41, "Width 41");
  await settle();
  page.edit(42, "Width 42");
  page.edit(43, "Width 43");
  await settle();
  assert.deepEqual(link.stepsPosted(), [], "waiting for the drawing");
  page.gate = null;
  open();
  await settle();
  // One step from 40 to 43 (all three edits waited for the same drawing).
  const steps = link.stepsPosted();
  assert.equal(steps.length, 1);
  assert.equal(steps[0].label, "Width 43");
  assert.equal(steps[0].base, hashOf(text(P(40))));
  assert.equal(steps[0].result, hashOf(text(P(43))));
});

test("hold: a change back to the text last sent sends nothing; a fence sends nothing; an amend repeats the last words", async () => {
  const page = new Page(P(40));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  page.edit(41, "Width 41");
  await settle();
  page.history.fence()();
  await settle();
  assert.equal(link.stepsPosted().length, 1);
  page.doc = P(41); // the same text: an amend that changes nothing is not even heard
  page.history.amend();
  page.doc = P(44);
  page.history.amend(); // a default filled in: no one's step, the last words again
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.label]), [[1, "Width 41"], [2, "Width 41"]]);
});

test("hold after following the same session to its last step: no copy, no big change; the next edit carries on", async () => {
  const t5 = text(P(5));
  const page = new Page(P(5));
  const link = new Link();
  link.state = { lastSeq: 5, syncSeq: 2, members: [] };
  link.copy = { seq: 5, text: t5 };
  const live = designLive(page, { clock: new ManualClock() });
  // Follow first (we have nothing: the whole design at step 5 is loaded), then the pen comes to us.
  const stopFollow = live.follow(link, () => undefined);
  await settle();
  assert.deepEqual(live.held(), { session: S, seq: 5, text: t5 });
  stopFollow();
  live.hold(link);
  await settle();
  assert.deepEqual(link.copies, []);
  assert.deepEqual(link.posted, []);
  page.edit(6);
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.base]), [[6, hashOf(t5)]]);
});

test("hold with a design that isn't the session's last as far as we know: it goes whole as a big change", async () => {
  const page = new Page(P(9));
  const link = new Link();
  link.state = { lastSeq: 7, syncSeq: 3, members: [] };
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  const t = text(P(9));
  // Chunks numbered as the next step (8): the server keeps them as one big change.
  assert.deepEqual(link.posted, [toChunks(S, 8, t, hashOf(t))]);
  page.edit(10);
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.base]), [[9, hashOf(t)]]);
});

test("hold: a step too big for one message goes as a big change at the next number", async () => {
  const page = new Page(P(1));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  page.doc = { name: "Bracket", workspaces: { design: { width: 1, notes: "x".repeat(210 * 1024) } } };
  page.history.record("Notes");
  await settle();
  const t = page.text();
  assert.deepEqual(link.posted, [toChunks(S, 1, t, hashOf(t))]);
  page.edit(2);
  await settle();
  assert.equal(link.stepsPosted()[0].seq, 2);
  assert.equal(link.stepsPosted()[0].base, hashOf(t));
});

test("hold: the session can't be read: read again after READ_AGAIN_MS, nothing sent meanwhile", async () => {
  const page = new Page(P(1));
  const link = new Link();
  const saved = link.state;
  link.state = null;
  const clock = new ManualClock();
  designLive(page, { clock }).hold(link);
  await settle();
  page.edit(2);
  await settle();
  assert.equal(link.stateReads, 1);
  assert.deepEqual([link.copies, link.posted], [[], []]);
  link.state = saved;
  await clock.advance(READ_AGAIN_MS - 1);
  assert.equal(link.stateReads, 1);
  await clock.advance(1);
  await settle();
  assert.equal(link.stateReads, 2);
  assert.equal(link.copies.length, 1, "the copy of the design as it is now");
  assert.equal(link.copies[0][0].hash, hashOf(text(P(2))));
});

test("hold: sync-needed resends the text after the step before; sent notices let old texts go", async () => {
  const page = new Page(P(0));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  page.edit(1);
  await settle();
  page.edit(2);
  await settle();
  // The server wants a fresh copy before step 2: the text after step 1.
  link.notice({ kind: "sync-needed", seq: 2 });
  await settle();
  const t1 = text(P(1));
  assert.deepEqual(link.resent, [toChunks(S, 1, t1, hashOf(t1))]);
  // Once step 2 is kept, step 1's text is let go: asked again for it, nothing can be sent.
  link.notice({ kind: "sent", seq: 2, part: 0, at: 0, copy: false });
  link.notice({ kind: "sync-needed", seq: 2 });
  await settle();
  assert.equal(link.resent.length, 1);
});

test("hold: a refusal says the server's words and starts again from a fresh copy at the server's last step", async () => {
  const page = new Page(P(0));
  const link = new Link();
  const said: string[] = [];
  designLive(page, { onRefused: (w) => said.push(w) }).hold(link);
  await settle();
  page.edit(1);
  await settle();
  link.state = { lastSeq: 4, syncSeq: 0, members: [] };
  link.notice({ kind: "refused", seq: 1, status: "not-holder", words: "Someone else has the pen now." });
  page.edit(2);
  await settle();
  assert.deepEqual(said, ["Someone else has the pen now."]);
  const t2 = text(P(2));
  assert.deepEqual(link.copies.at(-1), toChunks(S, 4, t2, hashOf(t2)));
  page.edit(3);
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.base]).slice(-1), [[5, hashOf(t2)]]);
});

test("hold: the session ending stops sending", async () => {
  const page = new Page(P(0));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  link.notice({ kind: "ended", reason: "ended" });
  page.edit(1);
  await settle();
  assert.deepEqual(link.posted, []);
});

// ---- following ----

/** A viewer page following `link`, its statuses, reports and the times a change of its own was taken back. */
function viewer(link: Link, page = new Page(P(-1))) {
  const statuses: DesignFollowStatus[] = [];
  const reports: FingerprintReport[] = [];
  let takenBack = 0;
  const clock = new ManualClock();
  const live = designLive(page, { clock, onReport: (r) => reports.push(r), onTakenBack: () => takenBack++, now: () => 1234 });
  const stop = live.follow(link, (s) => statuses.push(s));
  return { page, live, stop, statuses, reports, clock, takenBack: () => takenBack };
}

test("follow: joining opens the session's design afresh, once, with nothing to undo", async () => {
  const link = new Link();
  const t3 = text(P(3));
  link.copy = { seq: 3, text: t3 };
  const v = viewer(link);
  await settle();
  assert.deepEqual(v.page.opened, [t3]);
  assert.deepEqual(v.page.puts, []);
  assert.equal(v.page.history.canUndo(), false);
  assert.deepEqual(v.statuses.at(-1), { state: "live" });
});

test("follow: a step is put in place and named after its author (present, else listed, else Someone)", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  link.here = [{ type: "hello", session: S, user: OTHER, name: "Sam", kernel: "k1" }];
  const t1 = text(P(1));
  link.emit(stepFrom(1, t0, t1, { label: "Extrude 1" }));
  await settle();
  assert.deepEqual(v.page.puts, [{ text: t1, fresh: false }]);
  assert.equal(v.page.text(), t1);
  // Present as Sam: their present name wins over the session's list (Ana).
  assert.deepEqual(v.page.history.steps().map((s) => s.label), ["", "Sam: Extrude 1"]);
  link.here = [];
  const t2 = text(P(2));
  link.emit(stepFrom(2, t1, t2, { label: "Box 1" }));
  await settle();
  assert.equal(v.page.history.steps().at(-1)!.label, "Ana: Box 1");
  const t3 = text(P(3));
  link.emit(stepFrom(3, t2, t3, { label: "Box 2", author: "cccccccc-0000-4000-8000-000000000009" }));
  await settle();
  assert.equal(v.page.history.steps().at(-1)!.label, "Someone: Box 2");
  // The fence: none of the session's steps can be undone here.
  assert.equal(v.page.history.canUndo(), false);
  assert.deepEqual(v.reports, []);
});

test("follow: ops are applied to the session's text, not to a default filled in here meanwhile", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  v.page.doc = { ...(P(0) as object), filled: true } as Json; // a workspace's default, amended in
  v.page.history.amend();
  await settle();
  assert.equal(v.takenBack(), 0, "an amend is no one's change");
  const t1 = text(P(1));
  link.emit(stepFrom(1, t0, t1));
  await settle();
  assert.equal(v.page.text(), t1);
  assert.equal(link.syncs, 1, "only the join's");
});

test("follow: a step whose result doesn't match is not shown; the whole design is loaded instead", async () => {
  const link = new Link();
  link.penNow = { type: "pen", session: S, rev: 2, holder: OTHER, since: 0, asks: [] };
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  const t1 = text(P(1));
  const bad = { ...stepFrom(1, t0, t1), result: hashOf("something else") };
  link.copy = { seq: 1, text: t1 };
  link.emit(bad);
  await settle();
  assert.equal(link.syncs, 2);
  // Loaded in place (not opened again), as the holder's whole design: no step of the bad one was recorded.
  assert.deepEqual(v.page.opened, [t0]);
  assert.deepEqual(v.page.puts, [{ text: t1, fresh: false }]);
  assert.deepEqual(v.page.history.steps().map((s) => s.label), ["", "Ana: Whole design"]);
});

test("follow: a fingerprint that differs loads the whole design afresh and is reported; again on the same step only reported", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  v.page.plant = () => "e".repeat(64);
  const t1 = text(P(1));
  const s1 = stepFrom(1, t0, t1);
  link.copy = { seq: 1, text: t1 };
  link.emit(s1);
  await settle();
  // In place (differs) -> reported, the copy at step 1 loaded fresh (differs again) -> reported, left.
  assert.deepEqual(v.page.puts, [{ text: t1, fresh: false }, { text: t1, fresh: true }]);
  assert.deepEqual(v.reports, [
    { session: S, seq: 1, theirs: fpOf(t1), ours: "e".repeat(64), kernel: "k1", outcome: "resynced", at: 1234 },
    { session: S, seq: 1, theirs: fpOf(t1), ours: "e".repeat(64), kernel: "k1", outcome: "after-resync", at: 1234 },
  ]);
  assert.equal(link.syncs, 2);
  // A later step that matches reports nothing more.
  v.page.plant = null;
  const t2 = text(P(2));
  link.emit(stepFrom(2, t1, t2));
  await settle();
  assert.equal(v.reports.length, 2);
});

test("follow: no fingerprint check when the holder drew none, when ours was overtaken, or for an older step", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  const t1 = text(P(1));
  link.emit(stepFrom(1, t0, t1, { fp: NO_FINGERPRINT }));
  await settle();
  v.page.plant = () => null; // overtaken: nothing to compare
  const t2 = text(P(2));
  link.emit(stepFrom(2, t1, t2, { fp: "d".repeat(64) }));
  await settle();
  // Step 3's drawing answers late, after step 4 was taken: step 3's fingerprint is not compared any more.
  let late!: (fp: string) => void;
  v.page.plant = null;
  const realPut = v.page.put.bind(v.page);
  v.page.put = (t: string, fresh: boolean) => (t === text(P(3)) ? (realPut(t, fresh), new Promise<string | null>((r) => (late = r))) : realPut(t, fresh));
  const t3 = text(P(3));
  const t4 = text(P(4));
  link.emit(stepFrom(3, t2, t3, { fp: "c".repeat(64) }));
  link.emit(stepFrom(4, t3, t4));
  await settle();
  late("b".repeat(64));
  await settle();
  assert.deepEqual(v.reports, []);
  assert.equal(link.syncs, 1);
});

test("follow: a step from another kernel release: watch only, applied, its fingerprint never compared", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  const t1 = text(P(1));
  link.emit(stepFrom(1, t0, t1, { kernel: "k2", fp: "a".repeat(64) }));
  await settle();
  assert.deepEqual(v.statuses.at(-1), { state: "watch-only", reason: "kernel" });
  assert.equal(v.page.text(), t1);
  assert.deepEqual(v.reports, []);
});

test("follow: the pen holder arriving with another kernel release: watch only; someone else's release doesn't matter", async () => {
  const link = new Link();
  link.copy = { seq: 0, text: text(P(0)) };
  link.penNow = { type: "pen", session: S, rev: 2, holder: OTHER, since: 0, asks: [] };
  const v = viewer(link);
  await settle();
  link.emit({ type: "hello", session: S, user: "cccccccc-0000-4000-8000-000000000009", name: "Kim", kernel: "k2" });
  await settle();
  assert.deepEqual(v.statuses.at(-1), { state: "live" });
  link.emit({ type: "hello", session: S, user: OTHER, name: "Ana", kernel: "k1" });
  assert.deepEqual(v.statuses.at(-1), { state: "live" });
  link.emit({ type: "hello", session: S, user: OTHER, name: "Ana", kernel: "k2" });
  assert.deepEqual(v.statuses.at(-1), { state: "watch-only", reason: "kernel" });
});

test("follow: a change made here is taken back at once and leaves no step; Undo can't reach the session's steps", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  v.page.edit(77, "Width 77");
  await settle();
  assert.equal(v.takenBack(), 1);
  assert.equal(v.page.text(), t0);
  assert.equal(v.page.history.canUndo(), false);
  assert.deepEqual(v.page.history.steps().map((s) => s.label), [""]);
  // Following on: the next step lands as usual.
  const t1 = text(P(1));
  link.emit(stepFrom(1, t0, t1));
  await settle();
  assert.equal(v.page.text(), t1);
  // And a second change made here is taken back too (the fence moved with the step).
  v.page.edit(78);
  await settle();
  assert.equal(v.takenBack(), 2);
  assert.equal(v.page.text(), t1);
  assert.deepEqual(v.page.history.steps().map((s) => s.label), ["", "Ana: Edit 1"]);
});

test("follow: stopping closes the follower and lifts the fence; steps after that are not taken", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  const t1 = text(P(1));
  link.emit(stepFrom(1, t0, t1));
  await settle();
  assert.equal(v.page.history.canUndo(), false);
  v.stop();
  assert.equal(v.page.history.canUndo(), true, "our own history again once the session is left");
  link.emit(stepFrom(2, t1, text(P(2))));
  v.page.edit(5);
  await settle();
  assert.equal(v.page.text(), text(P(5)), "a change made after leaving is kept");
  assert.equal(v.takenBack(), 0);
});

test("follow after holding in the same session: carries on from the text the server kept, no whole design loaded", async () => {
  const page = new Page(P(0));
  const link = new Link();
  const live = designLive(page, { clock: new ManualClock() });
  const stopHold = live.hold(link);
  await settle();
  page.edit(1);
  await settle();
  // Not yet kept by the server: nothing to carry on from beyond the copy.
  link.notice({ kind: "sent", seq: 0, part: 0, at: 0, copy: true });
  link.notice({ kind: "sent", seq: 1, part: 0, at: 0, copy: false });
  stopHold();
  const t1 = text(P(1));
  assert.deepEqual(live.held(), { session: S, seq: 1, text: t1 });
  link.penNow = { type: "pen", session: S, rev: 4, holder: OTHER, since: 0, asks: [] };
  live.follow(link, () => undefined);
  await settle();
  assert.equal(link.syncs, 0);
  const t2 = text(P(2));
  link.emit(stepFrom(2, t1, t2));
  await settle();
  assert.equal(page.text(), t2);
});
