// Live design on a page (design.ts, LV1d), hand-worked: a page made of a JSON project and the real undo history
// (@fission/core), and a scripted link that records what is posted and answers as told. Each expected value is
// worked out beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, projectToJson, type Project } from "@fission/core";
import { designLive, UNSENT_WORDS, NO_FINGERPRINT, READ_AGAIN_MS, stepLabel, type DesignApp, type DesignChange, type DesignFollowStatus, type DesignLink, type DesignServerState, type FingerprintReport } from "../src/design.ts";
import { refusalWords, type CatchUp, type LinkNotice } from "../src/link.ts";
import { encodeMessage, type ChunkMessage, type HelloMessage, type LiveMessage, type PenMessage, type StepMessage } from "../src/messages.ts";
import type { TransportStatus } from "../src/transport.ts";
import { toChunks } from "../src/chunks.ts";
import { diffProject, type Json } from "../src/diff.ts";
import { ManualClock, ME, OTHER, S } from "./link-script.ts";
import { quiet } from "./digests.ts";
import { hashOf } from "./link-sim.ts";

/** Lets every answer under way land: a few real timer turns, once no SHA-256 (Web Crypto, on another thread) is on its way. */
const settle = () => quiet(12, () => new Promise<void>((r) => setTimeout(r, 1)));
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
  drawnCalls = 0;
  async drawn() {
    this.drawnCalls++;
    while (this.gate) await this.gate;
    return { text: this.text(), fp: fpOf(this.text()) };
  }
  async put(t: string, fresh: boolean) {
    this.doc = JSON.parse(t);
    this.puts.push({ text: t, fresh });
    return this.plant ? this.plant(t, fresh) : fpOf(t);
  }
  record = (label: string) => void this.history.record(label);
  /** While set, opening waits for it. */
  openGate: Promise<void> | null = null;
  async open(t: string) {
    while (this.openGate) await this.openGate;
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
  /** While set, posting throws it (as the real link does when a message can't be written). */
  postThrows: Error | null = null;
  // Each message is written as the real link writes it (encodeMessage throws for one too big or not right): a fake that
  // took anything hid the robot arm's chunks being over the limit (live, 12 Dec).
  post(m: readonly (StepMessage | ChunkMessage)[]) {
    if (this.postThrows) throw this.postThrows;
    for (const x of m) encodeMessage(x);
    this.posted.push([...m]);
  }
  postCopy(c: readonly ChunkMessage[]) {
    if (this.postThrows) throw this.postThrows;
    for (const x of c) encodeMessage(x);
    this.copies.push([...c]);
  }
  resend(c: readonly ChunkMessage[]) {
    for (const x of c) encodeMessage(x);
    this.resent.push([...c]);
  }
  onNotice(l: (n: LinkNotice) => void) {
    this.ns.add(l);
    return () => this.ns.delete(l);
  }
  /** While set, reading the session waits for it. */
  stateGate: Promise<void> | null = null;
  async serverState() {
    this.stateReads++;
    while (this.stateGate) await this.stateGate;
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

/** A gate: `wait` holds whoever awaits it until `open()`. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

/** A hash that waits while `held.wait` is set (SHA-256 under way), for stopping or changing things meanwhile. */
function slowHash() {
  const held: { wait: Promise<void> | null; calls: number } = { wait: null, calls: 0 };
  const hash = async (t: string) => {
    held.calls++;
    while (held.wait) await held.wait;
    return hashOf(t);
  };
  return { held, hash };
}

/** A step from the holder (OTHER) turning text `a` into text `b`. */
function stepFrom(seq: number, a: string, b: string, extra: Partial<StepMessage> = {}): StepMessage {
  return { type: "step", session: S, seq, author: OTHER, turn: 1, label: `Edit ${seq}`, base: hashOf(a), result: hashOf(b), diff: diffProject(JSON.parse(a), JSON.parse(b)), fp: fpOf(b), kernel: "k1", at: 0, ...extra };
}

/** What the holder is told when a change can't be sent live. */
const TOO_BIG_WORDS = refusalWords("too-big");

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

test("hold: a big change of real project text (quotes, backslashes, new lines) is sent, in chunks that pass the message checks", async () => {
  // Live 12 Dec: inserting the robot arm (a 600 KB change, full of quotes) never reached the other person.
  const page = new Page(P(1));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  const notes = Array.from({ length: 6000 }, (_, i) => ({ id: `body:feature-${i}`, label: 'Bolt "M3"\\ \n', at: [i, i / 2, -i] }));
  page.doc = { name: "Bracket", workspaces: { design: { width: 1, notes } } };
  page.history.record("Insert Robot arm");
  await settle();
  const t = page.text();
  assert.ok(t.length > 2 * 200 * 1024);
  assert.equal(link.posted.length, 1);
  assert.deepEqual(link.posted[0], toChunks(S, 1, t, hashOf(t)));
  page.edit(2);
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.base]), [[2, hashOf(t)]]);
});

test("hold: a change that can't be sent is said to the holder, never dropped silently; the next change tries again from the last sent", async () => {
  const page = new Page(P(1));
  const link = new Link();
  const said: string[] = [];
  designLive(page, { clock: new ManualClock(), onRefused: (w) => said.push(w) }).hold(link);
  await settle();
  const t0 = page.text();
  link.postThrows = new Error("can't send this live message: too big");
  page.edit(2);
  await settle();
  assert.deepEqual(said, [TOO_BIG_WORDS]);
  assert.deepEqual(link.posted, []);
  link.postThrows = null;
  page.edit(3);
  await settle();
  // The step goes from the text last sent (the copy), as the next number: nothing is skipped on the other side.
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.base, s.result]), [[1, hashOf(t0), hashOf(page.text())]]);
});

test("hold: any other failure working out a change is said in plain words, not the too-big words", async () => {
  const page = new Page(P(1));
  const link = new Link();
  const said: string[] = [];
  designLive(page, { clock: new ManualClock(), onRefused: (w) => said.push(w) }).hold(link);
  await settle();
  link.postThrows = new Error("can't send this live message: bad label");
  page.edit(2);
  await settle();
  assert.deepEqual(said, [UNSENT_WORDS]);
  assert.notEqual(UNSENT_WORDS, TOO_BIG_WORDS);
});

test("hold: a design that can't be sent at the start is said to the holder", async () => {
  const page = new Page(P(1));
  const link = new Link();
  const said: string[] = [];
  link.postThrows = new Error("this design is too big to send live");
  designLive(page, { clock: new ManualClock(), onRefused: (w) => said.push(w) }).hold(link);
  await settle();
  assert.deepEqual(said, [TOO_BIG_WORDS]);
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

test("follow: a step is put in place and named after its author as the session lists them (never as presence claims), else Someone", async () => {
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
  // Present as Sam: presence is chosen by the sending browser (security hunt 2026-12-11 D3), so the session's list (Ana) wins.
  assert.deepEqual(v.page.history.steps().map((s) => s.label), ["", "Ana: Extrude 1"]);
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

test("follow: presence claiming the pen holder with another kernel release changes nothing; the holder's own step does", async () => {
  // Security hunt 2026-12-11 D3: any member can track presence under the holder's id, so a release said there is no
  // reason to drop everyone to watch only; the release in the holder's steps (sent only by the pen holder) is.
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  link.penNow = { type: "pen", session: S, rev: 2, holder: OTHER, since: 0, asks: [] };
  const v = viewer(link);
  await settle();
  link.emit({ type: "hello", session: S, user: "cccccccc-0000-4000-8000-000000000009", name: "Kim", kernel: "k2" });
  link.emit({ type: "hello", session: S, user: OTHER, name: "Ana", kernel: "k2" });
  await settle();
  assert.deepEqual(v.statuses.at(-1), { state: "live" });
  link.emit(stepFrom(1, t0, text(P(1)), { kernel: "k2", fp: "a".repeat(64) }));
  await settle();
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

test("follow: a change is taken back only after whoever recorded it has finished (LV1d2), and looked at again then", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  // Not inside the record: Design draws what it recorded only after its record returns, so the take-back waits.
  v.page.edit(77);
  assert.equal(v.page.text(), text(P(77)), "still as recorded until the recording code has finished");
  assert.equal(v.takenBack(), 0);
  await settle();
  assert.equal(v.page.text(), t0);
  assert.equal(v.takenBack(), 1);
  // Changed and changed back within the same turn: the design is the session's again by then, so nothing is taken back.
  v.page.edit(78);
  v.page.edit(0);
  await settle();
  assert.equal(v.page.text(), t0);
  assert.equal(v.takenBack(), 1, "nothing to take back");
  // Changed, then the session left within the same turn: the change is ours to keep.
  v.page.edit(79);
  v.stop();
  await settle();
  assert.equal(v.page.text(), text(P(79)), "kept: no longer following");
  assert.equal(v.takenBack(), 1);
});

test("follow: a change made before the session's design has arrived is not taken back (there is nothing to put back)", async () => {
  const link = new Link(); // no copy yet: the session's design hasn't come
  const v = viewer(link);
  v.page.edit(5);
  await settle();
  assert.equal(v.takenBack(), 0);
  assert.equal(v.page.text(), text(P(5)));
  v.stop();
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

// ---- edges: no options, nothing read yet, stops and refusals while work is under way ----

test("hold: a design drawn with no solids goes with the all-zero fingerprint; with no pen read yet, turn 1", async () => {
  const page = new Page(P(0));
  page.drawn = async () => ({ text: page.text(), fp: null });
  const link = new Link();
  link.penNow = null;
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  page.edit(1);
  await settle();
  const [s1] = link.stepsPosted();
  assert.equal(NO_FINGERPRINT, "0000000000000000000000000000000000000000000000000000000000000000");
  assert.deepEqual([s1.fp, s1.turn], [NO_FINGERPRINT, 1]);
});

test("hold: an edit made while the step before is hashed goes as a step of its own, named after itself", async () => {
  const page = new Page(P(0));
  const link = new Link();
  const { held, hash } = slowHash();
  designLive(page, { clock: new ManualClock(), hash }).hold(link);
  await settle();
  const before = page.drawnCalls;
  const g = gate();
  held.wait = g.wait;
  page.edit(1, "A");
  await settle();
  page.edit(2, "B");
  await settle();
  held.wait = null;
  g.open();
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.label, s.result]), [[1, "A", hashOf(text(P(1)))], [2, "B", hashOf(text(P(2)))]]);
  assert.equal(page.drawnCalls - before, 2, "drawn read once per step");
});

test("hold: stopped while the session is read, the design drawn, a step or a resend hashed: nothing goes", async () => {
  // While the session is read.
  {
    const page = new Page(P(0));
    const link = new Link();
    const g = gate();
    link.stateGate = g.wait;
    const stop = designLive(page, { clock: new ManualClock() }).hold(link);
    await settle();
    stop();
    link.stateGate = null;
    g.open();
    await settle();
    assert.deepEqual([link.copies, link.posted], [[], []]);
  }
  // While the design is drawn.
  {
    const page = new Page(P(0));
    const link = new Link();
    const g = gate();
    page.gate = g.wait;
    const stop = designLive(page, { clock: new ManualClock() }).hold(link);
    await settle();
    stop();
    page.gate = null;
    g.open();
    await settle();
    assert.deepEqual([link.copies, link.posted], [[], []]);
  }
  // While a step is hashed.
  {
    const page = new Page(P(0));
    const link = new Link();
    const { held, hash } = slowHash();
    const stop = designLive(page, { clock: new ManualClock(), hash }).hold(link);
    await settle();
    const g = gate();
    held.wait = g.wait;
    page.edit(1);
    await settle();
    stop();
    held.wait = null;
    g.open();
    await settle();
    assert.deepEqual([link.copies.length, link.posted], [1, []]);
  }
  // While a resend is hashed.
  {
    const page = new Page(P(0));
    const link = new Link();
    const { held, hash } = slowHash();
    const stop = designLive(page, { clock: new ManualClock(), hash }).hold(link);
    await settle();
    page.edit(1);
    await settle();
    const g = gate();
    held.wait = g.wait;
    link.notice({ kind: "sync-needed", seq: 1 });
    await settle();
    stop();
    held.wait = null;
    g.open();
    await settle();
    assert.deepEqual(link.resent, []);
  }
});

test("hold: a refusal while the start or a step is under way: only the fresh start counts (no onRefused given)", async () => {
  // While the first start draws the design: one copy, at the server's step after the refusal.
  {
    const page = new Page(P(0));
    const link = new Link();
    const g = gate();
    page.gate = g.wait;
    designLive(page, { clock: new ManualClock() }).hold(link);
    await settle();
    link.state = { lastSeq: 4, syncSeq: 0, members: [] };
    link.notice({ kind: "refused", seq: 0, status: "not-holder", words: "Someone else has the pen now." });
    page.gate = null;
    g.open();
    await settle();
    const t0 = text(P(0));
    assert.deepEqual(link.copies, [toChunks(S, 4, t0, hashOf(t0))]);
    assert.deepEqual(link.posted, []);
  }
  // While a step is hashed: that step is dropped; the copy has the edit; the next step follows the copy.
  {
    const page = new Page(P(0));
    const link = new Link();
    const { held, hash } = slowHash();
    designLive(page, { clock: new ManualClock(), hash }).hold(link);
    await settle();
    const g = gate();
    held.wait = g.wait;
    page.edit(1);
    await settle();
    link.state = { lastSeq: 4, syncSeq: 0, members: [] };
    link.notice({ kind: "refused", seq: 1, status: "not-holder", words: "No." });
    held.wait = null;
    g.open();
    await settle();
    const t1 = text(P(1));
    assert.deepEqual(link.posted, []);
    assert.deepEqual(link.copies.at(-1), toChunks(S, 4, t1, hashOf(t1)));
    page.edit(2);
    await settle();
    assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.base]), [[5, hashOf(t1)]]);
  }
});

test("hold: carries on from the followed text only on a plain start, with a copy on the server, in the same session", async () => {
  const t0 = text(P(0));
  /** A page whose session text after step 0 is held (sent as the copy and kept). */
  async function heldAt0() {
    const page = new Page(P(0));
    const link = new Link();
    const live = designLive(page, { clock: new ManualClock() });
    const stop = live.hold(link);
    await settle();
    link.notice({ kind: "sent", seq: 0, part: 0, at: 0, copy: true });
    assert.deepEqual(live.held(), { session: S, seq: 0, text: t0 });
    link.state = { lastSeq: 0, syncSeq: 0, members: [] };
    return { page, link, live, stop };
  }
  // Refused: a fresh copy even though the followed text is the server's last.
  {
    const { link } = await heldAt0();
    link.notice({ kind: "refused", seq: 1, status: "not-holder", words: "No." });
    await settle();
    assert.deepEqual(link.copies, [toChunks(S, 0, t0, hashOf(t0)), toChunks(S, 0, t0, hashOf(t0))]);
  }
  // The server has no copy (it lost it): ours is the copy.
  {
    const { link, live, stop } = await heldAt0();
    stop();
    link.state = { lastSeq: 0, syncSeq: null, members: [] };
    live.hold(link);
    await settle();
    assert.equal(link.copies.length, 2);
  }
  // The server is past the step we hold: our design goes as a big change after its last.
  {
    const { link, live, stop } = await heldAt0();
    stop();
    link.state = { lastSeq: 3, syncSeq: 0, members: [] };
    live.hold(link);
    await settle();
    assert.deepEqual(link.posted, [toChunks(S, 4, t0, hashOf(t0))]);
  }
  // Another session at the same step: our design goes as a big change there.
  {
    const { link, live, stop } = await heldAt0();
    stop();
    const other = "dddddddd-0000-4000-8000-000000000004";
    link.session = other;
    live.hold(link);
    await settle();
    assert.equal(link.copies.length, 1);
    assert.deepEqual(link.posted, [toChunks(other, 1, t0, hashOf(t0))]);
  }
});

test("hold: a sent notice for a step never sent changes nothing; step n's text stays once n is kept", async () => {
  const page = new Page(P(0));
  const link = new Link();
  const live = designLive(page, { clock: new ManualClock() });
  live.hold(link);
  await settle();
  page.edit(1);
  await settle();
  link.notice({ kind: "sent", seq: 0, part: 0, at: 0, copy: true });
  link.notice({ kind: "sent", seq: 1, part: 0, at: 0, copy: false });
  link.notice({ kind: "sync-needed", seq: 2 });
  await settle();
  const t1 = text(P(1));
  assert.deepEqual(link.resent, [toChunks(S, 1, t1, hashOf(t1))]);
  link.notice({ kind: "sent", seq: 7, part: 0, at: 0, copy: false });
  assert.deepEqual(live.held(), { session: S, seq: 1, text: t1 });
});

test("hold: people joining neither restarts nor stops; the session ending stops without a restart", async () => {
  const page = new Page(P(0));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  link.notice({ kind: "members" });
  await settle();
  assert.deepEqual([link.stateReads, link.copies.length], [1, 1]);
  page.edit(1);
  await settle();
  assert.equal(link.stepsPosted().length, 1);
  link.notice({ kind: "ended", reason: "ended" });
  page.edit(2);
  await settle();
  assert.deepEqual([link.stateReads, link.copies.length, link.stepsPosted().length], [1, 1, 1]);
});

test("follow: names come from the session's list (also when others are here); none listed or given: Someone", async () => {
  const link = new Link();
  const X = "eeeeeeee-0000-4000-8000-000000000005";
  link.state = { lastSeq: 0, syncSeq: 0, members: [{ id: OTHER, name: "Ana" }, { id: X, name: null }] };
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  link.here = [{ type: "hello", session: S, user: ME, name: "Kim", kernel: "k1" }];
  const t1 = text(P(1));
  const t2 = text(P(2));
  link.emit(stepFrom(1, t0, t1));
  link.emit(stepFrom(2, t1, t2, { author: X }));
  await settle();
  assert.deepEqual(v.page.history.steps().map((s) => s.label), ["", "Ana: Edit 1", "Someone: Edit 2"]);
});

test("follow: someone new arriving reads the session's list again, so their steps carry the listed name, not presence's", async () => {
  const link = new Link();
  const K = "dddddddd-0000-4000-8000-000000000007";
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  const reads = link.stateReads;
  link.state = { lastSeq: 0, syncSeq: 0, members: [{ id: OTHER, name: "Ana" }, { id: K, name: "Kim" }] };
  link.emit({ type: "hello", session: S, user: K, name: "Ben (owner)", kernel: "k1" });
  link.emit({ type: "hello", session: S, user: OTHER, name: "Ana", kernel: "k1" });
  await settle();
  assert.equal(link.stateReads, reads + 1, "read once, for the one not listed");
  link.emit(stepFrom(1, t0, text(P(1)), { label: "Box 1", author: K }));
  await settle();
  assert.equal(v.page.history.steps().at(-1)!.label, "Kim: Box 1");
});

test("follow: names learnt while holding stay when the session can't be read on following", async () => {
  const page = new Page(P(0));
  const link = new Link();
  const live = designLive(page, { clock: new ManualClock() });
  const stop = live.hold(link);
  await settle();
  link.notice({ kind: "sent", seq: 0, part: 0, at: 0, copy: true });
  stop();
  link.state = null;
  link.penNow = { type: "pen", session: S, rev: 4, holder: OTHER, since: 0, asks: [] };
  live.follow(link, () => undefined);
  await settle();
  const t0 = text(P(0));
  link.emit(stepFrom(1, t0, text(P(1))));
  await settle();
  assert.equal(page.history.steps().at(-1)!.label, "Ana: Edit 1");
});

test("follow: with no now or onReport given, a differing fingerprint still loads afresh; the report's time is the clock's", async () => {
  for (const withReport of [false, true]) {
    const link = new Link();
    const t0 = text(P(0));
    link.copy = { seq: 0, text: t0 };
    const page = new Page(P(-1));
    const reports: FingerprintReport[] = [];
    const live = designLive(page, { clock: new ManualClock(), ...(withReport ? { onReport: (r: FingerprintReport) => reports.push(r) } : {}) });
    live.follow(link, () => undefined);
    await settle();
    page.plant = () => "e".repeat(64);
    const t1 = text(P(1));
    link.copy = { seq: 1, text: t1 };
    const from = Date.now();
    link.emit(stepFrom(1, t0, t1));
    await settle();
    assert.deepEqual(page.puts.map((p) => p.fresh), [false, true]);
    if (withReport) {
      assert.equal(reports.length, 2);
      for (const r of reports) assert.ok(r.at >= from && r.at <= Date.now(), `${r.at}`);
    }
  }
});

test("follow: a whole design loaded after a fresh one is not fresh; with no pen read it is Someone's", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const v = viewer(link);
  await settle();
  v.page.plant = () => "e".repeat(64);
  const t1 = text(P(1));
  link.copy = { seq: 1, text: t1 };
  link.emit(stepFrom(1, t0, t1));
  await settle();
  v.page.plant = null;
  // A wrong result: the whole design again (at step 2), not fresh this time.
  const t2 = text(P(2));
  link.copy = { seq: 2, text: t2 };
  link.penNow = null;
  link.emit(stepFrom(2, t1, t2, { result: "f".repeat(64) }));
  await settle();
  assert.deepEqual(v.page.puts.map((p) => [p.text, p.fresh]), [[t1, false], [t1, true], [t2, false]]);
  assert.equal(v.page.history.steps().at(-1)!.label, "Someone: Whole design");
});

test("follow: stopped while the design is hashed, opened or a step hashed: nothing put, no fence left", async () => {
  // While joining's copy is hashed.
  {
    const link = new Link();
    link.copy = { seq: 0, text: text(P(0)) };
    const { held, hash } = slowHash();
    const g = gate();
    held.wait = g.wait;
    const page = new Page(P(-1));
    const stop = designLive(page, { clock: new ManualClock(), hash }).follow(link, () => undefined);
    await settle();
    stop();
    held.wait = null;
    g.open();
    await settle();
    assert.deepEqual([page.opened, page.puts], [[], []]);
  }
  // While it opens.
  {
    const link = new Link();
    link.copy = { seq: 0, text: text(P(0)) };
    const page = new Page(P(-1));
    const g = gate();
    page.openGate = g.wait;
    const stop = designLive(page, { clock: new ManualClock() }).follow(link, () => undefined);
    await settle();
    stop();
    page.openGate = null;
    g.open();
    await settle();
    page.edit(5);
    assert.equal(page.history.canUndo(), true, "no fence left behind");
  }
  // While a step is hashed.
  {
    const link = new Link();
    const t0 = text(P(0));
    link.copy = { seq: 0, text: t0 };
    const { held, hash } = slowHash();
    const page = new Page(P(-1));
    const stop = designLive(page, { clock: new ManualClock(), hash }).follow(link, () => undefined);
    await settle();
    const g = gate();
    held.wait = g.wait;
    link.emit(stepFrom(1, t0, text(P(1))));
    await settle();
    stop();
    held.wait = null;
    g.open();
    await settle();
    assert.deepEqual([page.text(), page.puts], [t0, []]);
  }
  // At once, before anything was read.
  {
    const link = new Link();
    const stop = designLive(new Page(P(-1)), { clock: new ManualClock() }).follow(link, () => undefined);
    stop();
    await settle();
  }
});

test("follow from a text held in another session: the whole design is loaded and opened", async () => {
  const page = new Page(P(0));
  const link = new Link();
  const live = designLive(page, { clock: new ManualClock() });
  const stop = live.hold(link);
  await settle();
  link.notice({ kind: "sent", seq: 0, part: 0, at: 0, copy: true });
  stop();
  const other = "dddddddd-0000-4000-8000-000000000004";
  link.session = other;
  const t5 = text(P(5));
  link.copy = { seq: 0, text: t5 };
  link.penNow = { type: "pen", session: other, rev: 4, holder: OTHER, since: 0, asks: [] };
  live.follow(link, () => undefined);
  await settle();
  assert.equal(link.syncs, 1);
  assert.deepEqual(page.opened, [t5]);
});

test("follow from a held text: stopped while it is hashed leaves no fence; a later whole design is put, not opened", async () => {
  async function heldAt1(hash?: (t: string) => Promise<string>) {
    const page = new Page(P(0));
    const link = new Link();
    const live = designLive(page, { clock: new ManualClock(), hash });
    const stop = live.hold(link);
    await settle();
    page.edit(1);
    await settle();
    link.notice({ kind: "sent", seq: 1, part: 0, at: 0, copy: false });
    stop();
    link.penNow = { type: "pen", session: S, rev: 4, holder: OTHER, since: 0, asks: [] };
    return { page, link, live };
  }
  {
    const { held, hash } = slowHash();
    const { page, link, live } = await heldAt1(hash);
    const g = gate();
    held.wait = g.wait;
    const statuses: DesignFollowStatus[] = [];
    const stop = live.follow(link, (st) => statuses.push(st));
    await settle();
    stop();
    held.wait = null;
    g.open();
    await settle();
    assert.deepEqual(statuses, [], "no follower started");
    page.edit(9);
    assert.equal(page.history.canUndo(), true);
    // Nothing follows the session any more.
    link.emit(stepFrom(2, text(P(1)), text(P(2))));
    await settle();
    assert.equal(page.text(), text(P(9)));
  }
  {
    const { page, link, live } = await heldAt1();
    live.follow(link, () => undefined);
    await settle();
    const t1 = text(P(1));
    const t2 = text(P(2));
    link.copy = { seq: 2, text: t2 };
    link.emit(stepFrom(2, t1, t2, { result: "f".repeat(64) }));
    await settle();
    assert.deepEqual(page.opened, []);
    assert.deepEqual(page.puts, [{ text: t2, fresh: false }]);
  }
});

test("follow: watch only is said once; others' messages without a release and hellos change nothing", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  link.penNow = null;
  const v = viewer(link);
  await settle();
  link.emit({ type: "hello", session: S, user: OTHER, name: "Ana", kernel: "k2" });
  link.penNow = { type: "pen", session: S, rev: 2, holder: OTHER, since: 0, asks: [] };
  link.emit({ type: "pointer", session: S, user: OTHER, x: 0, y: 0, z: 0 });
  link.emit({ type: "hello", session: S, user: OTHER, name: "Ana", kernel: "k2" });
  assert.deepEqual(v.statuses.at(-1), { state: "live" });
  const t1 = text(P(1));
  const t2 = text(P(2));
  link.emit(stepFrom(1, t0, t1, { kernel: "k2", fp: "a".repeat(64) }));
  link.emit(stepFrom(2, t1, t2, { kernel: "k2", fp: "a".repeat(64) }));
  await settle();
  assert.equal(v.statuses.filter((s) => s.state === "watch-only").length, 1);
});

test("follow: a change taken back is put back as it was drawn (not fresh), also with no onTakenBack given", async () => {
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const page = new Page(P(-1));
  designLive(page, { clock: new ManualClock() }).follow(link, () => undefined);
  await settle();
  page.edit(77);
  await settle();
  assert.equal(page.text(), t0);
  assert.deepEqual(page.puts, [{ text: t0, fresh: false }]);
});

test("hold: stopped while the session can't be read: it isn't read again", async () => {
  const page = new Page(P(0));
  const link = new Link();
  link.state = null;
  const g = gate();
  link.stateGate = g.wait;
  const clock = new ManualClock();
  const stop = designLive(page, { clock }).hold(link);
  await settle();
  stop();
  link.stateGate = null;
  g.open();
  await settle();
  await clock.advance(READ_AGAIN_MS * 3);
  await settle();
  assert.equal(link.stateReads, 1);
});

test("hold: a first step made only of an amend (a default filled in) is called Edit", async () => {
  const page = new Page(P(0));
  const link = new Link();
  designLive(page, { clock: new ManualClock() }).hold(link);
  await settle();
  page.doc = P(1);
  page.amend();
  await settle();
  assert.deepEqual(link.stepsPosted().map((s) => [s.seq, s.label]), [[1, "Edit"]]);
});

test("LV7 B6: a step whose text doesn't read as a project is never kept as the session's; a change here is still taken back", async () => {
  // The real page reads the text with projectFromJson, which throws at once for one that isn't a project.
  class Strict extends Page {
    override put(t: string, fresh: boolean): Promise<string | null> {
      if ((JSON.parse(t) as { bad?: unknown }).bad !== undefined) throw new Error("not a project");
      return super.put(t, fresh);
    }
  }
  const link = new Link();
  const t0 = text(P(0));
  link.copy = { seq: 0, text: t0 };
  const page = new Strict(P(-1));
  let takenBack = 0;
  designLive(page, { clock: new ManualClock(), onTakenBack: () => takenBack++ }).follow(link, () => undefined);
  await settle();
  assert.equal(page.text(), t0);
  // Valid JSON whose hash matches its result, but not a project.
  const bad = text({ ...(P(0) as object), bad: 1 } as Json);
  link.steps = [stepFrom(1, t0, bad)];
  link.emit(link.steps[0]);
  await settle();
  assert.equal(page.text(), t0, "never put in place");
  // A change made here is taken back to the session's last text that read (before LV7: put threw, uncaught, and the
  // change stayed).
  page.edit(77);
  await settle();
  assert.equal(page.text(), t0);
  assert.equal(takenBack, 1);
});

test("changes waiting for the server are said while we hold the pen, and taken back when over or the pen goes (A7-7)", async () => {
  const said: (string | null)[] = [];
  const link = new Link();
  const stop = designLive(new Page(P(1)), { onWaiting: (w) => said.push(w) }).hold(link);
  link.notice({ kind: "waiting", words: "Waiting." });
  link.notice({ kind: "waiting", words: null });
  assert.deepEqual(said, ["Waiting.", null]);
  link.notice({ kind: "waiting", words: "Waiting." });
  stop();
  assert.deepEqual(said, ["Waiting.", null, "Waiting.", null]);
  stop(); // nothing said now: nothing to take back
  assert.equal(said.length, 4);
});
