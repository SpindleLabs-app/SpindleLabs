// One tab's live session (src/live-session.ts, LV1e) with scripted calls and links, no network: every answer to
// start, join, state, leave, stop and remove worked by hand into what the person sees (phase, role, the link, the
// people in joining order, who has the pen, the dot, the words); the Design hook held while the pen is ours and
// followed otherwise, swapped only when that changes; answers that come after the person moved on dropped (and a
// session started for nobody stopped again); then seeded random sessions checked against a plain model at every step.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ENDED_WORDS, OTHER_TAB_WORDS, firstName, initials, JOIN_WORDS, LiveSession, MEMBERS_READ_MS, PEN_ASK_CHECK_MS, NETWORK_WORDS, NOT_OWNER_WORDS, PEN_NOTE_MS, PEN_NOTES, REMOVE_REFUSED_WORDS, shownName,
  SIGNED_OUT_LEFT_WORDS, SIGNED_OUT_WORDS, START_WORDS, STOP_FIRST_WORDS,
} from "../src/live-session.ts";

const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
const TOPIC = "0123456789abcdef0123456789abcdef";
const TOKEN = "ab".repeat(32);
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1);
const SAM = id(2);
const KIM = id(3);
const ok = (value) => ({ kind: "ok", value });

/** A promise resolved from outside. */
function deferred() {
  let resolve;
  const p = new Promise((r) => (resolve = r));
  return { p, resolve };
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
};

/** live_state's answer: `members` as [id, name, colour, joinedAt]. */
function state({ me = ME, owner = ME, members = [[ME, "Ada Lovelace", 0, 1]], rev = 1, holder = owner, name = "Bracket" } = {}) {
  return ok({
    status: "ok", session: S, topic: TOPIC, designName: name, me, owner, lastSeq: 0, syncSeq: null,
    pen: { rev, holder, since: 0, asks: [] },
    members: members.map(([i, n, c, j]) => ({ id: i, name: n, colour: c, online: true, joinedAt: j })),
  });
}

/** A scripted link: presence, pen, status and notices pushed by the test. */
class Link {
  constructor(o, penCall) {
    this.o = o;
    this.penCallFn = penCall;
    this.closed = 0;
    this.here = [];
    this.listened = [];
    this.penNow = null;
    this.st = "connecting";
    this.ls = { m: new Set(), s: new Set(), n: new Set() };
  }
  on(l) { this.ls.m.add(l); return () => this.ls.m.delete(l); }
  onStatus(l) { this.ls.s.add(l); return () => this.ls.s.delete(l); }
  onNotice(l) { this.ls.n.add(l); return () => this.ls.n.delete(l); }
  status() { return this.st; }
  people() { return this.here.map((user) => ({ type: "hello", session: S, user, name: "x", kernel: "k" })); }
  listenTo(ids) { this.listened.push([...ids]); }
  pen() { return this.penNow; }
  penCall(action, to) { return this.penCallFn(action, to); }
  close() { this.closed++; }
  // ---- the test's side ----
  open() { this.st = "open"; for (const l of this.ls.s) l("open"); }
  drop() { this.st = "connecting"; for (const l of this.ls.s) l("connecting"); }
  hello(user) { this.here.push(user); for (const l of this.ls.m) l({ type: "hello", session: S, user, name: "x", kernel: "k" }); }
  bye(user) { this.here = this.here.filter((u) => u !== user); for (const l of this.ls.m) l({ type: "bye", session: S, user }); }
  penTo(rev, holder, asks = []) { this.penNow = { type: "pen", session: S, rev, holder, since: 0, asks }; for (const l of this.ls.m) l(this.penNow); }
  step(type = "step") { for (const l of this.ls.m) l({ type, session: S }); }
  notice(n) { for (const l of this.ls.n) l(n); }
  get listeners() { return this.ls.m.size + this.ls.s.size + this.ls.n.size; }
}

/** A session over scripted calls (each answered by the test through `answer`) with a manual timer. */
function rig({ design = true, preset = null, clock = false } = {}) {
  const asked = [];
  const waiting = [];
  const call = (name) => (...args) => {
    const d = deferred();
    asked.push([name, ...args]);
    waiting.push({ name, args, d });
    return d.p;
  };
  const calls = { start: call("start"), join: call("join"), state: call("state"), leave: call("leave"), remove: call("remove"), stop: call("stop") };
  const links = [];
  const kept = [];
  const timers = [];
  const time = { t: 1_000_000 };
  const penTimers = [];
  const hook = { log: [], active: null, follows: [] };
  const deps = {
    calls,
    connect: (o) => {
      const l = new Link(o, call("pen"));
      if (preset) l.penNow = { type: "pen", session: S, ...preset };
      links.push(l);
      return l;
    },
    keep: (t) => kept.push(t),
    ...(clock
      ? {
          clock: {
            now: () => time.t,
            later: (ms, run) => {
              const t = { at: time.t + ms, run, live: true };
              penTimers.push(t);
              return () => (t.live = false);
            },
          },
        }
      : {}),
    address: (t) => `https://spindlelabs.app/?live#live=${t}`,
    later: (ms, run) => {
      const t = { ms, run, live: true };
      timers.push(t);
      return () => (t.live = false);
    },
    ...(design
      ? {
          design: {
            hold: (link) => {
              assert.equal(hook.active, null, "never two at once");
              hook.active = "hold";
              hook.log.push(["hold", links.indexOf(link)]);
              return () => ((hook.active = null), hook.log.push(["stop-hold"]));
            },
            follow: (link, onStatus) => {
              assert.equal(hook.active, null, "never two at once");
              hook.active = "follow";
              hook.follows.push(onStatus);
              hook.log.push(["follow", links.indexOf(link)]);
              return () => ((hook.active = null), hook.log.push(["stop-follow"]));
            },
          },
        }
      : {}),
  };
  const s = new LiveSession(deps);
  const views = [];
  s.onChange((v) => views.push(v));
  /** Answers the oldest waiting call named `name`. */
  const answer = async (name, value) => {
    const i = waiting.findIndex((w) => w.name === name);
    assert.ok(i >= 0, `no ${name} waiting (asked: ${asked.map((a) => a[0]).join(", ")})`);
    const [w] = waiting.splice(i, 1);
    w.d.resolve(value);
    await settle();
    return w.args;
  };
  const fire = async () => {
    const due = timers.splice(0);
    for (const t of due) if (t.live) void t.run();
    await settle();
  };
  /** Moves the pen's clock on by `ms`, running its timers as they come due. */
  const advance = (ms) => {
    const end = time.t + ms;
    for (;;) {
      penTimers.sort((a, b) => a.at - b.at);
      const i = penTimers.findIndex((t) => t.live);
      if (i < 0 || penTimers[i].at > end) break;
      const [t] = penTimers.splice(i, 1);
      time.t = Math.max(time.t, t.at);
      t.run();
    }
    time.t = end;
  };
  return { s, asked, waiting, answer, links, kept, timers, fire, hook, views, advance, time, penTimers };
}

/** A rig with a session we started and are in: Ada holds the pen. */
async function started(o) {
  const r = rig(o);
  const p = r.s.start("Bracket");
  await r.answer("start", ok({ status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME }));
  await r.answer("state", state());
  await p;
  return r;
}

/** A rig that joined Ada's session as Sam. */
async function joined(o, members = [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]]) {
  const r = rig(o);
  const p = r.s.join(TOKEN);
  await r.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
  await r.answer("state", state({ me: SAM, owner: ME, members, holder: ME }));
  await p;
  return r;
}

test("initials and names as shown, by hand", () => {
  assert.equal(initials("Ada Lovelace"), "AL");
  assert.equal(initials("  ada   byron  lovelace "), "AL", "first and last word, capitals");
  assert.equal(initials("Sam"), "S");
  assert.equal(initials("Émile Zola"), "ÉZ");
  assert.equal(initials("😀 Grin"), "😀G", "a character outside the basic plane is kept whole");
  assert.equal(initials(""), "?");
  assert.equal(initials("   "), "?");
  assert.equal(initials(null), "?");
  assert.equal(shownName(null), "Someone");
  assert.equal(shownName("  Ada   Lovelace "), "Ada Lovelace");
  assert.equal(shownName("x".repeat(40)), "x".repeat(40), "40 characters show whole");
  assert.equal(shownName("x".repeat(41)), "x".repeat(39) + "…", "41 are cut to 39 and an ellipsis");
  assert.equal(shownName("😀".repeat(41)), "😀".repeat(39) + "…", "counted in characters, not code units");
});

test("off at first: nothing to show, nobody asked", () => {
  const r = rig();
  assert.deepEqual(r.s.view(), { phase: "off", role: null, designName: "", link: null, people: [], dot: "connecting", words: null, busy: false, pen: null, penNote: null, penBusy: false });
  assert.equal(r.asked.length, 0);
});

test("start: starting, then on as the starter with the link, holding the pen, the token kept", async () => {
  const r = rig();
  const p = r.s.start("Bracket");
  assert.equal(r.s.view().phase, "starting");
  assert.deepEqual(r.asked, [["start", "Bracket"]]);
  await r.answer("start", ok({ status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME }));
  assert.deepEqual(r.asked[1], ["state", S], "who is here is read before the link opens (our name comes from it)");
  assert.equal(r.links.length, 0);
  await r.answer("state", state());
  await p;
  assert.deepEqual(r.links[0].o, { session: S, topic: TOPIC, me: ME, name: "Ada Lovelace" });
  const v = r.s.view();
  assert.equal(v.phase, "on");
  assert.equal(v.role, "owner");
  assert.equal(v.designName, "Bracket");
  assert.equal(v.link, `https://spindlelabs.app/?live#live=${TOKEN}`);
  assert.deepEqual(v.people, [{ id: ME, name: "Ada Lovelace", email: null, initials: "AL", colour: 0, me: true, owner: true, pen: true }]);
  assert.equal(v.dot, "connecting", "until the link is open");
  r.links[0].open();
  assert.equal(r.s.view().dot, "live");
  assert.deepEqual(r.hook.log, [["hold", 0]]);
  assert.deepEqual(r.kept, [TOKEN]);
});

test("start twice, or start while joining, asks once", async () => {
  const r = rig();
  void r.s.start("A");
  void r.s.start("A");
  void r.s.join(TOKEN);
  assert.deepEqual(r.asked.map((a) => a[0]), ["start"]);
});

test("every refusal to start, in words, back to off with nothing opened", async () => {
  for (const status of ["off", "held", "bad", "full", "daily"]) {
    const r = rig();
    const p = r.s.start("Bracket");
    await r.answer("start", ok({ status }));
    await p;
    const v = r.s.view();
    assert.equal(v.phase, "off", status);
    assert.equal(v.words, START_WORDS[status]);
    assert.equal(r.links.length, 0);
    assert.equal(r.asked.length, 1, "no state read after a refusal");
  }
  assert.match(START_WORDS.full, /3 live sessions/);
  assert.match(START_WORDS.daily, /30 live sessions today/);
});

test("signed out and network failures, in words", async () => {
  const cases = [[{ kind: "signed-out" }, SIGNED_OUT_WORDS], ...Object.entries(NETWORK_WORDS).map(([reason, w]) => [{ kind: "failed", reason }, w])];
  for (const [answer, words] of cases) {
    const r = rig();
    const p = r.s.start("Bracket");
    await r.answer("start", answer);
    await p;
    assert.equal(r.s.view().words, words);
    assert.equal(r.s.view().phase, "off");
  }
});

test("a failed state read after starting says why; the session started is left to the server's clean-up", async () => {
  const r = rig();
  const p = r.s.start("Bracket");
  await r.answer("start", ok({ status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME }));
  await r.answer("state", { kind: "failed", reason: "offline" });
  await p;
  assert.equal(r.s.view().phase, "off");
  assert.equal(r.s.view().words, NETWORK_WORDS.offline);
  assert.equal(r.links.length, 0);
});

test("state answering gone or off after joining: ended words, token forgotten", async () => {
  for (const [status, words] of [["gone", ENDED_WORDS.gone], ["not-member", ENDED_WORDS.gone], ["off", ENDED_WORDS.off]]) {
    const r = rig();
    const p = r.s.join(TOKEN);
    await r.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
    await r.answer("state", ok({ status }));
    await p;
    assert.equal(r.s.view().words, words, status);
    assert.deepEqual(r.kept, [null]);
  }
});

test("join: on as a member, no link shown (only the starter has it), following", async () => {
  const r = await joined();
  const v = r.s.view();
  assert.equal(v.phase, "on");
  assert.equal(v.role, "member");
  assert.equal(v.link, null);
  assert.deepEqual(r.asked[0], ["join", TOKEN]);
  assert.deepEqual(r.links[0].o, { session: S, topic: TOPIC, me: SAM, name: "Sam" });
  assert.deepEqual(r.hook.log, [["follow", 0]]);
  assert.deepEqual(r.kept, [TOKEN], "kept so a reload rejoins");
  // Only those here: Ada isn't in presence yet.
  assert.deepEqual(v.people.map((p) => p.id), [SAM]);
  r.links[0].hello(ME);
  assert.deepEqual(r.s.view().people.map((p) => [p.initials, p.owner, p.pen, p.me]), [["AL", true, true, false], ["S", false, false, true]]);
});

test("the starter coming back with their own token ('already') is the starter again, with the link", async () => {
  const r = rig();
  const p = r.s.join(TOKEN);
  await r.answer("join", ok({ status: "already", session: S, topic: TOPIC, me: ME }));
  await r.answer("state", state());
  await p;
  assert.equal(r.s.view().role, "owner");
  assert.equal(r.s.view().link, `https://spindlelabs.app/?live#live=${TOKEN}`);
});

test("every refusal to join, in words; the token forgotten (a network failure keeps it to try again)", async () => {
  for (const status of ["gone", "removed", "full", "off", "held"]) {
    const r = rig();
    const p = r.s.join(TOKEN);
    await r.answer("join", ok({ status }));
    await p;
    assert.equal(r.s.view().words, JOIN_WORDS[status], status);
    assert.equal(r.s.view().phase, "off");
    assert.deepEqual(r.kept, [null]);
  }
  const r = rig();
  const p = r.s.join(TOKEN);
  await r.answer("join", { kind: "failed", reason: "unavailable" });
  await p;
  assert.equal(r.s.view().words, NETWORK_WORDS.unavailable);
  assert.deepEqual(r.kept, []);
});

test("the pen moving swaps hold and follow; an older or repeated pen changes nothing", async () => {
  const r = await started();
  const l = r.links[0];
  l.penTo(1, ME);
  assert.deepEqual(r.hook.log, [["hold", 0]], "rev 1 is the pen state already gave");
  l.penTo(2, SAM);
  assert.deepEqual(r.hook.log, [["hold", 0], ["stop-hold"], ["follow", 0]]);
  l.penTo(3, null);
  assert.equal(r.hook.log.length, 3, "nobody holding: still following");
  l.penTo(2, ME);
  assert.equal(r.hook.log.length, 3, "a late older pen is ignored");
  l.penTo(4, ME);
  assert.deepEqual(r.hook.log.slice(3), [["stop-follow"], ["hold", 0]]);
  assert.equal(r.s.view().people[0].pen, true);
});

test("a pen the link already heard before we were in is used at once", async () => {
  const r = rig();
  const p = r.s.join(TOKEN);
  await r.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
  const realConnect = r.links;
  void realConnect;
  // The link is made while state is answered; give it a newer pen than state's before it is read.
  await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "A", 0, 1], [SAM, "S", 1, 2]], rev: 1, holder: ME }));
  await p;
  r.links[0].penTo(5, SAM);
  assert.deepEqual(r.hook.log, [["follow", 0], ["stop-follow"], ["hold", 0]]);
});

test("the follower's status sets the dot: catching up and watch-only; a stale follower's report is ignored", async () => {
  const r = await joined();
  const l = r.links[0];
  l.open();
  assert.equal(r.s.view().dot, "live");
  r.hook.follows[0]({ state: "catching-up" });
  assert.equal(r.s.view().dot, "catching-up");
  r.hook.follows[0]({ state: "syncing" });
  assert.equal(r.s.view().dot, "catching-up");
  r.hook.follows[0]({ state: "live" });
  assert.equal(r.s.view().dot, "live");
  r.hook.follows[0]({ state: "watch-only", reason: "kernel" });
  assert.equal(r.s.view().dot, "watch-only");
  l.drop();
  assert.equal(r.s.view().dot, "watch-only", "watch-only wins over connecting: reloading is what helps");
  l.open();
  // The pen comes to us: the old follower's late word must not set the dot.
  l.penTo(2, SAM);
  const n = r.views.length;
  r.hook.follows[0]({ state: "catching-up" });
  assert.equal(r.views.length, n);
  assert.equal(r.s.view().dot, "live");
  l.drop();
  assert.equal(r.s.view().dot, "connecting");
});

test("someone new in presence or a members notice reads the people once after 250 ms; a read on its way is followed by one more", async () => {
  const r = await started();
  const l = r.links[0];
  l.hello(SAM);
  l.notice({ kind: "members" });
  l.notice({ kind: "members" });
  assert.equal(r.timers.length, 1);
  assert.equal(r.timers[0].ms, MEMBERS_READ_MS);
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME], "Sam's name isn't known yet: not shown");
  await r.fire();
  assert.deepEqual(r.asked.at(-1), ["state", S]);
  l.notice({ kind: "members" });
  await r.fire(); // a read is on its way: another after it
  assert.equal(r.timers.length, 1);
  const before = l.listened.length;
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam Hill", 7, 5]] }));
  assert.deepEqual(r.s.view().people.map((p) => [p.initials, p.colour]), [["A", 0], ["SH", 7]]);
  // LV7c: each read members' own air topics are what the link listens to (pointers, looks, who is here).
  assert.deepEqual(l.listened.slice(before), [[ME, SAM]]);
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam Hill", 7, 5], [KIM, "Kim", 9, 6]] }));
  assert.deepEqual(l.listened.at(-1), [ME, SAM, KIM]);
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, SAM], "Kim is a member but not here");
  l.hello(KIM);
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, SAM, KIM]);
  l.bye(SAM);
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, KIM]);
});

test("people stay in joining order however the pen moves; ties by id", async () => {
  const r = await started();
  const l = r.links[0];
  l.hello(KIM);
  l.hello(SAM);
  l.notice({ kind: "members" });
  await r.fire();
  await r.answer("state", state({ members: [[KIM, "Kim", 2, 9], [ME, "Ada", 0, 1], [SAM, "Sam", 1, 9]] }));
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, SAM, KIM]);
  l.penTo(9, KIM);
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, SAM, KIM]);
  assert.deepEqual(r.s.view().people.map((p) => p.pen), [false, false, true]);
});

test("a read of the people that fails leaves them; one that says gone, removed or off ends the session", async () => {
  const r = await started();
  r.links[0].notice({ kind: "members" });
  await r.fire();
  await r.answer("state", { kind: "failed", reason: "offline" });
  assert.equal(r.s.view().phase, "on");
  for (const [status, words] of [["gone", ENDED_WORDS.gone], ["not-member", ENDED_WORDS.removed], ["off", ENDED_WORDS.off], ["other-tab", OTHER_TAB_WORDS]]) {
    const q = await started();
    q.links[0].notice({ kind: "members" });
    await q.fire();
    await q.answer("state", ok({ status }));
    assert.equal(q.s.view().phase, "off", status);
    assert.equal(q.s.view().words, words);
    assert.equal(q.links[0].closed, 1);
  }
});

test("the link ending: words for each reason, the design let go, the token forgotten, the link not closed twice", async () => {
  for (const reason of ["ended", "gone", "removed", "off", "left", "other-tab"]) {
    const r = await joined();
    r.links[0].notice({ kind: "ended", reason });
    const v = r.s.view();
    assert.equal(v.phase, "off", reason);
    assert.equal(v.words, ENDED_WORDS[reason]);
    assert.equal(r.links[0].closed, 0, "it closed itself");
    assert.equal(r.hook.active, null);
    assert.deepEqual(r.kept, [TOKEN, null]);
    assert.equal(r.links[0].listeners, 0, "nothing still listening");
  }
  assert.equal(ENDED_WORDS.removed, "You were removed from this session.");
  assert.equal(ENDED_WORDS.ended, "This live session has ended.");
});

test("a refused step's words are said; the session goes on", async () => {
  const r = await started();
  r.links[0].notice({ kind: "refused", seq: 3, status: "not-holder", words: "Someone else has the pen now." });
  assert.equal(r.s.view().words, "Someone else has the pen now.");
  assert.equal(r.s.view().phase, "on");
  r.s.clearWords();
  assert.equal(r.s.view().words, null);
  const n = r.views.length;
  r.s.clearWords();
  assert.equal(r.views.length, n, "nothing to clear: nobody told");
});

test("leave: a member leaves; the starter is told to stop instead and nothing is asked", async () => {
  const r = await joined();
  const p = r.s.leave();
  assert.equal(r.s.view().busy, true);
  void r.s.leave();
  assert.equal(r.asked.filter((a) => a[0] === "leave").length, 1, "busy: asked once");
  await r.answer("leave", ok({ status: "left" }));
  await p;
  assert.equal(r.s.view().phase, "off");
  assert.equal(r.s.view().words, null);
  assert.equal(r.links[0].closed, 1);
  assert.equal(r.hook.active, null);
  const o = await started();
  await o.s.leave();
  assert.equal(o.s.view().words, STOP_FIRST_WORDS);
  assert.ok(!o.asked.some((a) => a[0] === "leave"));
});

test("leave answers: owner says stop first; failures said and still in; gone or not-member are out", async () => {
  const r = await joined();
  let p = r.s.leave();
  await r.answer("leave", ok({ status: "owner" }));
  await p;
  assert.equal(r.s.view().words, STOP_FIRST_WORDS);
  assert.equal(r.s.view().phase, "on");
  p = r.s.leave();
  await r.answer("leave", { kind: "failed", reason: "offline" });
  await p;
  assert.equal(r.s.view().words, NETWORK_WORDS.offline);
  assert.equal(r.s.view().busy, false);
  for (const status of ["gone", "not-member", "off"]) {
    const q = await joined();
    p = q.s.leave();
    await q.answer("leave", ok({ status }));
    await p;
    assert.equal(q.s.view().phase, "off", status);
  }
});

test("stop: the starter stops it for everyone; a member is told only the starter can", async () => {
  const r = await started();
  const p = r.s.stop();
  await r.answer("stop", ok({ status: "stopped" }));
  await p;
  assert.equal(r.s.view().phase, "off");
  assert.equal(r.links[0].closed, 1);
  assert.deepEqual(r.kept, [TOKEN, null]);
  const m = await joined();
  await m.s.stop();
  assert.equal(m.s.view().words, NOT_OWNER_WORDS);
  assert.ok(!m.asked.some((a) => a[0] === "stop"));
  const g = await started();
  const pg = g.s.stop();
  await g.answer("stop", ok({ status: "gone" }));
  await pg;
  assert.equal(g.s.view().phase, "off", "already gone: out");
  const n = await started();
  const pn = n.s.stop();
  await n.answer("stop", ok({ status: "not-owner" }));
  await pn;
  assert.equal(n.s.view().words, NOT_OWNER_WORDS);
  assert.equal(n.s.view().phase, "on");
  const f = await started();
  const pf = f.s.stop();
  await f.answer("stop", { kind: "signed-out" });
  await pf;
  assert.equal(f.s.view().words, SIGNED_OUT_WORDS);
  assert.equal(f.s.view().phase, "on");
});

test("remove: the starter removes someone (gone from the people at once, then read again); never themselves", async () => {
  const r = await started();
  r.links[0].hello(SAM);
  r.links[0].notice({ kind: "members" });
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2]] }));
  await r.s.remove(ME);
  assert.ok(!r.asked.some((a) => a[0] === "remove"));
  const p = r.s.remove(SAM);
  assert.equal(r.s.view().busy, true);
  assert.deepEqual(await r.answer("remove", ok({ status: "removed" })), [S, SAM]);
  await p;
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME]);
  assert.equal(r.timers.at(-1).ms, 0, "read again at once");
  const m = await joined();
  await m.s.remove(ME);
  assert.equal(m.s.view().words, NOT_OWNER_WORDS);
});

test("remove: a new link from the server is shown and kept for a reload; an older server's answer keeps the link", async () => {
  const NEW = "c".repeat(64);
  const r = await started();
  r.links[0].hello(SAM);
  r.links[0].notice({ kind: "members" });
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2]] }));
  const p = r.s.remove(SAM);
  await r.answer("remove", ok({ status: "removed", token: NEW }));
  await p;
  assert.equal(r.s.view().link, `https://spindlelabs.app/?live#live=${NEW}`);
  assert.deepEqual(r.kept, [TOKEN, NEW], "kept so a reload rejoins with the link that still works");
  const old = await started();
  old.links[0].hello(SAM);
  old.links[0].notice({ kind: "members" });
  await old.fire();
  await old.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2]] }));
  const q = old.s.remove(SAM);
  await old.answer("remove", ok({ status: "removed" }));
  await q;
  assert.equal(old.s.view().link, `https://spindlelabs.app/?live#live=${TOKEN}`);
  assert.deepEqual(old.kept, [TOKEN]);
});

test("remove answers: not-owner and bad said; gone ends", async () => {
  for (const [status, words, phase] of [["not-owner", NOT_OWNER_WORDS, "on"], ["bad", REMOVE_REFUSED_WORDS, "on"], ["off", REMOVE_REFUSED_WORDS, "on"], ["gone", ENDED_WORDS.gone, "off"]]) {
    const r = await started();
    const p = r.s.remove(SAM);
    await r.answer("remove", ok({ status }));
    await p;
    assert.equal(r.s.view().words, words, status);
    assert.equal(r.s.view().phase, phase);
  }
});

test("nothing to stop, leave or remove while off", async () => {
  const r = rig();
  await r.s.stop();
  await r.s.leave();
  await r.s.remove(SAM);
  assert.equal(r.asked.length, 0);
});

test("an answer after the session ended is dropped (stop answered after the link ended)", async () => {
  const r = await started();
  const p = r.s.stop();
  r.links[0].notice({ kind: "ended", reason: "ended" });
  await r.answer("stop", { kind: "failed", reason: "offline" });
  await p;
  assert.equal(r.s.view().words, ENDED_WORDS.ended, "the late failure isn't said over the ending");
  assert.equal(r.s.view().busy, false);
});

test("signing out leaves: a session ends, a start or join on its way is dropped (a session started for nobody is stopped)", async () => {
  const r = await joined();
  r.s.signedOut();
  assert.equal(r.s.view().phase, "off");
  assert.equal(r.s.view().words, SIGNED_OUT_LEFT_WORDS);
  assert.equal(r.links[0].closed, 1);
  assert.deepEqual(r.kept, [TOKEN, null, null]);
  const q = rig();
  const p = q.s.start("B");
  q.s.signedOut();
  assert.equal(q.s.view().phase, "off");
  await q.answer("start", ok({ status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME }));
  await p;
  assert.deepEqual(q.asked.at(-1), ["stop", S]);
  assert.equal(q.links.length, 0, "no link for it");
  assert.equal(q.s.view().words, SIGNED_OUT_LEFT_WORDS);
  const j = rig();
  const pj = j.s.join(TOKEN);
  j.s.signedOut();
  await j.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
  await pj;
  assert.equal(j.asked.length, 1, "no state read for a dropped join");
  const k = rig();
  const pk = k.s.join(TOKEN);
  await k.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
  k.s.signedOut();
  await k.answer("state", state({ me: SAM, owner: ME, members: [[ME, "A", 0, 1], [SAM, "S", 1, 2]] }));
  await pk;
  assert.equal(k.links.length, 0, "dropped between join and state");
  const n = rig();
  n.s.signedOut();
  assert.equal(n.views.length, 0, "off already: nothing said");
  assert.deepEqual(n.kept, [null], "but the tab's kept token is forgotten even when off (LV7 C1)");
});

test("LV7 C1: a rejoin that failed on the network keeps the token, and signing out then still forgets it", async () => {
  const r = rig();
  const p = r.s.join(TOKEN);
  await r.answer("join", { kind: "failed", reason: "offline" });
  await p;
  assert.equal(r.s.view().phase, "off");
  assert.deepEqual(r.kept, [], "kept to try again");
  r.s.signedOut();
  assert.deepEqual(r.kept, [null], "the next person signing in to this tab is never put into this session");
});

test("without a Design hook a session still shows its people", async () => {
  const r = await started({ design: false });
  assert.equal(r.s.view().phase, "on");
  r.links[0].penTo(2, SAM);
  assert.equal(r.s.view().people[0].pen, false);
});

test("every word said, by hand (they are what people read)", () => {
  assert.deepEqual(START_WORDS, {
    off: "Live design isn't switched on for your account yet.",
    held: "Your account can't start live sessions right now.",
    bad: "This design couldn't be shared live. Give it a name and try again.",
    full: "You already have 3 live sessions open, the most at once. Stop one to start another.",
    daily: "You've started 30 live sessions today, the most a day allows. Try again tomorrow.",
  });
  assert.deepEqual(JOIN_WORDS, {
    gone: "This live session has ended, or the link isn't complete.",
    removed: "You were removed from this session.",
    full: "This live session is full (32 people). Ask its owner to make room.",
    off: "Live design isn't switched on for your account yet.",
    held: "Your account can't join live sessions right now.",
  });
  assert.deepEqual(ENDED_WORDS, {
    left: null,
    ended: "This live session has ended.",
    gone: "This live session has ended.",
    removed: "You were removed from this session.",
    off: "Live design was switched off for your account.",
    "other-tab": "You opened this live session in another tab or browser, so it closed here. Carry on there.",
  });
  assert.deepEqual(NETWORK_WORDS, {
    offline: "Couldn't reach SpindleLabs. Check your internet connection and try again.",
    unavailable: "The live service is having trouble right now. Please try again in a moment.",
    rejected: "The live service didn't accept that. Please sign in again and retry.",
    malformed: "The live service gave an answer SpindleLabs didn't understand. Please try again later.",
    storage: "This browser wouldn't keep your sign-in (private browsing, or site storage turned off).",
  });
  assert.equal(SIGNED_OUT_WORDS, "You're signed out. Sign in again to design live with others.");
  assert.equal(SIGNED_OUT_LEFT_WORDS, "You signed out, so you left the live session.");
  assert.equal(STOP_FIRST_WORDS, "You started this session, so it ends when you leave. Stop it for everyone instead.");
  assert.equal(NOT_OWNER_WORDS, "Only the person who started this session can do that.");
  assert.equal(REMOVE_REFUSED_WORDS, "That person couldn't be removed. They may have left already.");
  assert.equal(MEMBERS_READ_MS, 250);
});

test("initials across tabs and new lines; one listener taken off hears nothing more", async () => {
  assert.equal(initials("Ada\tByron\nLovelace"), "AL");
  assert.equal(initials("\n Sam \t"), "S");
  const r = rig();
  const heard = [];
  const off = r.s.onChange((v) => heard.push(v.phase));
  void r.s.start("A");
  off();
  void r.s.join(TOKEN);
  r.s.signedOut();
  assert.deepEqual(heard, ["starting"]);
});

test("joining shows as joining until answered", async () => {
  const r = rig();
  void r.s.join(TOKEN);
  assert.equal(r.s.view().phase, "joining");
  assert.equal(r.views.at(-1).phase, "joining");
});

test("busy: a second Stop, Leave or Remove while one is on its way asks nothing; busy shows while it is", async () => {
  const r = await started();
  const p = r.s.stop();
  assert.equal(r.s.view().busy, true);
  await r.s.stop();
  await r.s.remove(SAM);
  assert.deepEqual(r.asked.filter((a) => ["stop", "remove"].includes(a[0])).map((a) => a[0]), ["stop"]);
  await r.answer("stop", { kind: "failed", reason: "offline" });
  await p;
  assert.equal(r.s.view().busy, false, "back once answered");
  const q = await started();
  const pr = q.s.remove(SAM);
  await q.s.remove(KIM);
  await q.s.stop();
  assert.deepEqual(q.asked.filter((a) => ["stop", "remove"].includes(a[0])).map((a) => a[0]), ["remove"]);
  await q.answer("remove", { kind: "failed", reason: "offline" });
  await pr;
  assert.equal(q.s.view().words, NETWORK_WORDS.offline);
  assert.equal(q.s.view().busy, false);
  assert.equal(q.s.view().phase, "on");
});

test("answers to stop, leave or remove after the session ended are dropped", async () => {
  for (const [act, name, value] of [["leave", "leave", ok({ status: "owner" })], ["remove", "remove", ok({ status: "bad" })]]) {
    const r = act === "leave" ? await joined() : await started();
    const p = act === "leave" ? r.s.leave() : r.s.remove(SAM);
    r.links[0].notice({ kind: "ended", reason: "ended" });
    await r.answer(name, value);
    await p;
    assert.equal(r.s.view().words, ENDED_WORDS.ended, act);
    assert.equal(r.s.view().busy, false);
  }
});

test("other notices (sent, sync-needed) change nothing here", async () => {
  const r = await started();
  const n = r.views.length;
  r.links[0].notice({ kind: "sent", seq: 1, part: 0, at: 0, copy: false });
  r.links[0].notice({ kind: "sync-needed", seq: 2 });
  assert.equal(r.views.length, n);
  assert.equal(r.s.view().words, null);
});

test("after the session ends, nothing it left behind acts: a follower's late word, a people read due, the old link", async () => {
  const r = await joined();
  r.links[0].notice({ kind: "members" });
  const follow = r.hook.follows[0];
  r.links[0].notice({ kind: "ended", reason: "ended" });
  const n = r.views.length;
  follow({ state: "catching-up" });
  r.links[0].hello(KIM);
  r.links[0].open();
  r.links[0].penTo(9, SAM);
  await r.fire();
  assert.equal(r.views.length, n, "nothing told");
  assert.ok(!r.asked.slice(2).some((a) => a[0] === "state"), "no people read for a session that ended");
  assert.equal(r.hook.active, null);
});

test("a people read due after leaving and joining again reads nothing for the old session", async () => {
  const r = await started();
  r.links[0].notice({ kind: "members" });
  await r.fire(); // read on its way
  const p = r.s.stop();
  await r.answer("stop", ok({ status: "stopped" }));
  await p;
  const n = r.views.length;
  const log = r.hook.log.length;
  await r.answer("state", state({ members: [[ME, "A", 0, 1], [SAM, "S", 1, 2]], rev: 5, holder: SAM }));
  assert.equal(r.s.view().phase, "off");
  assert.deepEqual(r.s.view().people, []);
  assert.equal(r.views.length, n, "nothing told");
  assert.equal(r.hook.log.length, log, "the design hook untouched");
});

test("a hello from someone not yet known reads the people after 250 ms; from someone known, it only shows them", async () => {
  const r = await started();
  const l = r.links[0];
  let n = r.views.length;
  l.hello(SAM);
  assert.equal(r.views.length, n + 1, "told once");
  assert.equal(r.timers.length, 1);
  assert.equal(r.timers[0].ms, MEMBERS_READ_MS);
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2], [KIM, "Kim", 2, 3]] }));
  n = r.views.length;
  l.hello(KIM);
  assert.equal(r.timers.length, 0, "Kim is known: no read");
  assert.equal(r.views.length, n + 1);
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, SAM, KIM]);
  n = r.views.length;
  l.bye(KIM);
  assert.equal(r.timers.length, 0, "a bye never reads");
  assert.equal(r.views.length, n + 1);
  n = r.views.length;
  for (const ls of l.ls.m) ls({ type: "step", session: S, seq: 1 });
  assert.equal(r.views.length, n, "other messages tell nothing");
  assert.equal(r.timers.length, 0);
});

test("a bye from a stranger reads nothing", async () => {
  const r = await started();
  r.links[0].bye(KIM);
  assert.equal(r.timers.length, 0);
});

test("a pen the link already knows when it connects is used at once", async () => {
  const r = rig({ preset: { rev: 4, holder: SAM, since: 0, asks: [] } });
  const p = r.s.join(TOKEN);
  await r.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: ME }));
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2]], rev: 2, holder: ME, owner: SAM }));
  await p;
  r.links[0].hello(SAM);
  assert.deepEqual(r.s.view().people.map((x) => x.pen), [false, true], "rev 4 beats the state's rev 2");
  assert.deepEqual(r.hook.log, [["follow", 0]], "followed from the start, never held");
});

test("each change tells exactly once: a new pen, and a read that brings one", async () => {
  const r = await started();
  const l = r.links[0];
  l.hello(SAM);
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2]] }));
  let n = r.views.length;
  l.penTo(2, SAM);
  assert.equal(r.views.length, n + 1);
  n = r.views.length;
  l.notice({ kind: "members" });
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], [SAM, "Sam", 1, 2]], rev: 3, holder: ME }));
  assert.equal(r.views.length, n + 1);
  assert.deepEqual(r.s.view().people.map((x) => x.pen), [true, false]);
});

test("people who joined at the same moment are shown by id, whatever order they come in", async () => {
  const ids = [id(9), id(4), id(7), id(5)];
  const r = await started();
  for (const who of ids) r.links[0].hello(who);
  r.links[0].notice({ kind: "members" });
  await r.fire();
  await r.answer("state", state({ members: [[ME, "Ada", 0, 1], ...ids.map((i, k) => [i, `P${k}`, k, 7])] }));
  assert.deepEqual(r.s.view().people.map((p) => p.id), [ME, id(4), id(5), id(7), id(9)]);
});

test("a stale start that was refused or failed is not stopped (there is nothing to stop)", async () => {
  for (const answer of [ok({ status: "full" }), { kind: "failed", reason: "offline" }]) {
    const r = rig();
    const p = r.s.start("B");
    r.s.signedOut();
    await r.answer("start", answer);
    await p;
    assert.ok(!r.asked.some((a) => a[0] === "stop"));
    assert.equal(r.s.view().words, SIGNED_OUT_LEFT_WORDS);
  }
});

test("a session with no Design hook ends cleanly", async () => {
  const r = await joined({ design: false });
  r.links[0].notice({ kind: "ended", reason: "ended" });
  assert.equal(r.s.view().phase, "off");
});

// ---- seeded random sessions against a plain model ----

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEEDS = Number(process.env.LIVE_SEEDS ?? 400);

test(`${SEEDS} seeded sessions: the view always matches a plain model of who is here and who holds the pen`, async () => {
  const people = [ME, SAM, KIM, id(4), id(5), id(6)];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rand = rng(seed);
    const pick = (xs) => xs[Math.floor(rand() * xs.length)];
    const owner = rand() < 0.5;
    const r = owner ? await started() : await joined();
    const me = owner ? ME : SAM;
    // The model: members (id -> joinedAt, colour, name), who is present, the pen (rev, holder).
    const members = new Map([[ME, { j: 1, c: 0, n: "Ada Lovelace" }]]);
    if (!owner) members.set(SAM, { j: 2, c: 5, n: "Sam" });
    const present = new Set([me]);
    let pen = { rev: 1, holder: ME };
    let ended = false;
    const l = r.links[0];
    const trace = [];
    for (let step = 0; step < 60 && !ended; step++) {
      const what = rand();
      if (what < 0.22) {
        const who = pick(people.filter((p) => p !== me));
        if (present.has(who)) {
          trace.push(`bye ${who.slice(-1)}`);
          present.delete(who);
          l.bye(who);
        } else {
          trace.push(`hello ${who.slice(-1)}`);
          present.add(who);
          l.hello(who);
        }
      } else if (what < 0.4) {
        const rev = pen.rev + (rand() < 0.2 ? -1 : rand() < 0.3 ? 0 : 1);
        const holder = rand() < 0.15 ? null : pick([...members.keys(), me]);
        trace.push(`pen ${rev} ${holder?.slice(-1)}`);
        l.penTo(rev, holder);
        if (rev > pen.rev) pen = { rev, holder };
      } else if (what < 0.58) {
        // Someone joins the session (the server's members change), read after a notice.
        const who = pick(people);
        if (!members.has(who)) members.set(who, { j: 10 + step, c: members.size, n: rand() < 0.2 ? null : `P ${who.slice(-1)}` });
        trace.push(`members ${who.slice(-1)}`);
        l.notice({ kind: "members" });
        await r.fire();
        const rows = [...members].map(([i, m]) => [i, m.n, m.c, m.j]);
        const penRev = pen.rev + (rand() < 0.5 ? 0 : 1);
        const penHolder = penRev > pen.rev ? pick([...members.keys()]) : pen.holder;
        while (r.waiting.some((w) => w.name === "state")) await r.answer("state", state({ me, owner: ME, members: rows, rev: penRev, holder: penHolder }));
        if (penRev > pen.rev) pen = { rev: penRev, holder: penHolder };
        await r.fire();
        while (r.waiting.some((w) => w.name === "state")) await r.answer("state", state({ me, owner: ME, members: rows, rev: pen.rev, holder: pen.holder }));
      } else if (what < 0.7) {
        trace.push("status");
        if (l.status() === "open") l.drop();
        else l.open();
      } else if (what < 0.8 && r.hook.active === "follow") {
        const s = pick([{ state: "live" }, { state: "catching-up" }, { state: "syncing" }]);
        trace.push(`follow ${s.state}`);
        r.hook.follows.at(-1)(s);
      } else if (what < 0.82) {
        const reason = pick(["ended", "removed", "gone", "off"]);
        trace.push(`ended ${reason}`);
        l.notice({ kind: "ended", reason });
        ended = true;
      }
      const v = r.s.view();
      const at = `seed ${seed} step ${step}: ${trace.join(", ")}`;
      // What the page drew last (it draws only what it is told) is what is true now.
      assert.deepEqual(r.views.at(-1), v, `${at}: the last view told`);
      if (ended) {
        assert.equal(v.phase, "off", at);
        assert.equal(r.hook.active, null, at);
        assert.equal(l.listeners, 0, at);
        break;
      }
      // Who is here: members present (and me), in joining order then id; names, initials, colours from the model.
      const want = [...members]
        .filter(([i]) => present.has(i))
        .sort((a, b) => a[1].j - b[1].j || (a[0] < b[0] ? -1 : 1))
        .map(([i, m]) => ({ id: i, name: shownName(m.n), email: null, initials: initials(m.n), colour: m.c, me: i === me, owner: i === ME, pen: i === pen.holder }));
      assert.deepEqual(v.people, want, at);
      assert.equal(new Set(v.people.map((p) => p.id)).size, v.people.length, at);
      // The design: holding exactly when the pen is ours.
      assert.equal(r.hook.active, pen.holder === me ? "hold" : "follow", at);
      // The link is shown to the starter only.
      assert.equal(v.link !== null, owner, at);
      if (l.status() !== "open" && v.dot !== "watch-only") assert.equal(v.dot, "connecting", at);
    }
  }
});

// ---- the pen (LV2a) ----

const PEN_OK = (holder, asks = [], rev = 9) => ok({ status: "ok", pen: { rev, holder, since: 0, asks } });
/** Sam in Ada's session with the pen's clock, both here, the link open. */
async function samWithClock() {
  const r = await joined({ clock: true });
  r.links[0].open();
  r.links[0].hello(ME);
  return r;
}
/** Ada's own session with the pen's clock, Sam here, the link open. */
async function adaWithClock() {
  const r = rig({ clock: true });
  const p = r.s.start("Bracket");
  await r.answer("start", ok({ status: "started", session: S, topic: TOPIC, token: TOKEN, me: ME }));
  await r.answer("state", state({ members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam Hill", 5, 2], [KIM, "Kim", 9, 3]] }));
  await p;
  r.links[0].open();
  r.links[0].hello(SAM);
  return r;
}

test("pen words: first names, and the notes, by hand", () => {
  assert.equal(firstName("Ada Lovelace"), "Ada");
  assert.equal(firstName("Sam"), "Sam");
  assert.equal(PEN_NOTE_MS, 4000);
  assert.equal(PEN_NOTES.tookBack("Ada"), "Ada took the pen back");
  assert.equal(PEN_NOTES.took("Kim"), "Kim took the pen");
  assert.equal(PEN_NOTES.busy("Ada"), "Ada just changed something, so they keep the pen for now");
  assert.equal(PEN_NOTES.left("Kim"), "Kim has left, so you still have the pen");
});

test("Sam asks with one tap: the request goes, the button waits, then waiting; a minute with no step and he may take it", async () => {
  const r = await samWithClock();
  let v = r.s.view();
  assert.deepEqual(v.pen.button, { tap: { action: "ask" }, label: "Ask Ada for the pen", pressed: false });
  assert.equal(v.pen.chip, null);
  assert.equal(v.penBusy, false);
  const p = r.s.pen({ action: "ask" });
  assert.equal(r.s.view().penBusy, true, "the button waits while it goes");
  void r.s.pen({ action: "ask" }); // a second tap meanwhile is ignored
  assert.deepEqual(r.asked.filter((a) => a[0] === "pen"), [["pen", "ask", null]]);
  r.links[0].penTo(2, ME, [SAM]); // the server's broadcast (the link takes the answer's pen too)
  await r.answer("pen", PEN_OK(ME, [SAM], 2));
  await p;
  v = r.s.view();
  assert.equal(v.penBusy, false);
  assert.deepEqual(v.pen.button, { tap: { action: "cancel" }, label: "Stop asking for the pen", pressed: true });
  assert.equal(v.pen.chip.kind, "waiting");
  assert.equal(v.pen.chip.words, "Asked Ada for the pen");
  assert.equal(v.penNote, null, "asks moving says nothing");
  // A step 30 s in starts the minute again (the quiet time is when this browser heard the pen move or a step).
  r.advance(30_000);
  r.links[0].step();
  r.advance(59_999);
  assert.equal(r.s.view().pen.chip.kind, "waiting");
  assert.equal(r.views.at(-1).pen.chip.kind, "waiting");
  r.advance(1);
  assert.equal(r.views.at(-1).pen.chip.kind, "idle", "told by itself, exactly a minute after the step");
  assert.equal(r.views.at(-1).pen.chip.words, "Ada hasn't edited for a minute");
  assert.deepEqual(r.views.at(-1).pen.button.tap, { action: "take" });
});

test("a take refused because Ada just changed something: said for PEN_NOTE_MS, then gone by itself", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, ME, [SAM]);
  r.advance(60_000);
  const p = r.s.pen({ action: "take" });
  await r.answer("pen", ok({ status: "holder-busy", pen: { rev: 2, holder: ME, since: 0, asks: [SAM] } }));
  await p;
  assert.deepEqual(r.views.at(-1).penNote?.words, "Ada just changed something, so they keep the pen for now");
  r.advance(PEN_NOTE_MS - 1);
  assert.notEqual(r.views.at(-1).penNote, null);
  r.advance(1);
  assert.equal(r.views.at(-1).penNote, null);
});

test("Ada is asked: Hand over goes with one tap; the pen leaving her by her own hand says nothing, and she can take it back", async () => {
  const r = await adaWithClock();
  assert.equal(r.s.view().pen.button, null, "holding, nobody asking: nothing");
  r.links[0].penTo(2, ME, [SAM, KIM]);
  let v = r.views.at(-1);
  assert.deepEqual(v.pen.chip, { kind: "asked-me", words: "Sam and 1 more ask for the pen", act: { tap: { action: "give", to: SAM }, label: "Hand over" }, who: { id: SAM, name: "Sam" } });
  const p = r.s.pen(v.pen.chip.act.tap);
  assert.deepEqual(r.asked.at(-1), ["pen", "give", SAM]);
  r.links[0].penTo(3, SAM, [KIM]);
  await r.answer("pen", PEN_OK(SAM, [KIM], 3));
  await p;
  v = r.views.at(-1);
  assert.equal(v.penNote, null, "handed over: the pen's flight says it");
  assert.deepEqual(v.pen.button, { tap: { action: "take" }, label: "Take the pen back", pressed: false });
  assert.deepEqual(v.people.map((x) => x.pen), [false, true], "Sam has the pen");
  assert.deepEqual(r.hook.log.slice(-2), [["stop-hold"], ["follow", 0]]);
});

test("Ada gives to someone who left meanwhile: told she still has it; a failed request says why", async () => {
  const r = await adaWithClock();
  r.links[0].penTo(2, ME, [KIM]);
  let p = r.s.pen({ action: "give", to: KIM });
  await r.answer("pen", ok({ status: "bad-receiver", pen: { rev: 2, holder: ME, since: 0, asks: [] } }));
  await p;
  assert.equal(r.views.at(-1).penNote.words, "Kim has left, so you still have the pen");
  // The flag is cleared: a later lapse is still said.
  r.links[0].penTo(3, null);
  assert.equal(r.views.at(-1).penNote.words, PEN_NOTES.lapsed);
  p = r.s.pen({ action: "take" });
  await r.answer("pen", { kind: "failed", reason: "offline" });
  await p;
  assert.equal(r.views.at(-1).penNote.words, NETWORK_WORDS.offline);
  p = r.s.pen({ action: "take" });
  await r.answer("pen", ok({ status: "bad", pen: null }));
  await p;
  assert.equal(r.views.at(-1).penNote.words, NETWORK_WORDS.malformed);
  // Refusals that only mean the pen had moved on say nothing more.
  for (const status of ["not-holder", "already-holder", "ok"]) {
    r.s.clearWords();
    const before = r.views.at(-1).penNote;
    p = r.s.pen({ action: "take" });
    await r.answer("pen", ok({ status, pen: { rev: 3, holder: null, since: 0, asks: [] } }));
    await p;
    assert.equal(r.views.at(-1).penNote, before, status);
  }
});

test("the pen taken from Sam: the owner's take-back, another's take, a lapse, each said; the pen coming to him too", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, SAM);
  assert.equal(r.views.at(-1).penNote.words, "You have the pen");
  r.links[0].penTo(3, ME);
  assert.equal(r.views.at(-1).penNote.words, "Ada took the pen back");
  r.links[0].penTo(4, SAM);
  r.links[0].penTo(5, KIM);
  assert.equal(r.views.at(-1).penNote.words, "Someone took the pen", "Kim's name isn't known yet");
  r.links[0].penTo(6, SAM);
  r.links[0].penTo(7, null);
  assert.equal(r.views.at(-1).penNote.words, "You were away, so the pen was let go");
  assert.equal(r.views.at(-1).pen.chip.kind, "free");
  // Asks moving while Sam holds is no note.
  r.links[0].penTo(8, SAM);
  const n = r.views.at(-1).penNote;
  r.links[0].penTo(9, SAM, [ME]);
  assert.equal(r.views.at(-1).penNote, n);
});

test("Sam lets go himself: no note", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, SAM);
  r.advance(PEN_NOTE_MS);
  const p = r.s.pen({ action: "release" });
  r.links[0].penTo(3, null);
  await r.answer("pen", PEN_OK(null, [], 3));
  await p;
  assert.equal(r.views.at(-1).penNote, null);
});

test("Ada missed from the people here: as if here for releaseMs, then the pen offered as free; back, it's hers again", async () => {
  const r = await samWithClock();
  r.links[0].bye(ME);
  r.advance(15_000);
  assert.equal(r.views.at(-1).pen.button.tap.action, "ask");
  r.advance(1);
  assert.equal(r.views.at(-1).pen.chip.kind, "away", "told by itself");
  assert.equal(r.views.at(-1).pen.chip.words, "Ada's connection dropped");
  r.links[0].hello(ME);
  assert.equal(r.views.at(-1).pen.chip, null);
  // Our own link down: we can't tell who is here, so nobody is counted away.
  r.links[0].drop();
  r.links[0].bye(ME);
  r.advance(60_000);
  assert.equal(r.views.at(-1).pen.chip, null);
  assert.equal(r.penTimers.filter((t) => t.live).length, 0, "nothing waiting");
});

test("pen taps outside a session do nothing; an answer after leaving is dropped; notes go when the session ends", async () => {
  const off = rig({ clock: true });
  await off.s.pen({ action: "ask" });
  assert.equal(off.asked.length, 0);
  const r = await samWithClock();
  r.links[0].penTo(2, SAM);
  assert.notEqual(r.views.at(-1).penNote, null);
  const p = r.s.pen({ action: "release" });
  r.links[0].notice({ kind: "ended", reason: "ended" });
  assert.equal(r.views.at(-1).penNote, null);
  assert.equal(r.views.at(-1).pen, null);
  await r.answer("pen", PEN_OK(null, [], 3));
  await p;
  assert.equal(r.views.at(-1).penNote, null);
  assert.equal(r.views.at(-1).penBusy, false);
});

test("recheck looks at the offer again while on (the pen's clock moved on), and does nothing off", async () => {
  const off = rig({ clock: true });
  off.s.recheck();
  assert.equal(off.views.length, 0);
  const r = await samWithClock();
  const n = r.views.length;
  r.s.recheck();
  assert.equal(r.views.length, n + 1);
});

test("a chunk is the holder at work too; anything else on the link (a pointer, a hello) isn't", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, ME, [SAM]);
  r.advance(50_000);
  r.links[0].step("chunk");
  r.advance(59_999);
  assert.equal(r.s.view().pen.chip.kind, "waiting");
  r.links[0].step("pointer");
  r.links[0].hello(KIM);
  r.advance(1);
  assert.equal(r.s.view().pen.chip.kind, "idle");
});

test("joining while the link already knows a newer pen: no note; a pen move learnt from a read of the people is said", async () => {
  const r = rig({ clock: true, preset: { rev: 5, holder: SAM, since: 0, asks: [] } });
  const p = r.s.join(TOKEN);
  await r.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
  await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]], holder: ME }));
  await p;
  assert.equal(r.s.view().people.find((x) => x.me).pen, true);
  assert.equal(r.s.view().penNote, null, "joined holding: nothing to say");
  assert.deepEqual(r.views.map((v) => v.phase), ["joining", "on"], "joining told once, then on once");
  r.links[0].notice({ kind: "members" });
  await r.fire();
  await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]], rev: 6, holder: ME }));
  assert.equal(r.views.at(-1).penNote?.words, "Ada took the pen back");
});

test("the pen passing between two others says nothing to Sam", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, KIM);
  r.links[0].penTo(3, null);
  r.links[0].penTo(4, ME);
  assert.equal(r.views.at(-1).penNote, null);
});

test("Sam takes the pen, then it lapses: said (his take isn't a hand-over); a give that failed doesn't hide a later take", async () => {
  const r = await samWithClock();
  let p = r.s.pen({ action: "take" });
  assert.deepEqual(r.asked.at(-1), ["pen", "take", null], "nobody named for a take");
  r.links[0].penTo(2, SAM);
  await r.answer("pen", PEN_OK(SAM, [], 2));
  await p;
  r.links[0].penTo(3, null);
  assert.equal(r.views.at(-1).penNote.words, PEN_NOTES.lapsed);
  r.links[0].penTo(4, SAM, [KIM]);
  p = r.s.pen({ action: "give", to: KIM });
  await r.answer("pen", { kind: "failed", reason: "offline" });
  await p;
  r.links[0].penTo(5, ME);
  assert.equal(r.views.at(-1).penNote.words, "Ada took the pen back");
});

test("each note has a new, larger id, even for the same words", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, SAM);
  const a = r.views.at(-1).penNote.id;
  r.links[0].penTo(3, ME);
  r.links[0].penTo(4, SAM);
  const b = r.views.at(-1).penNote.id;
  assert.equal(r.views.at(-1).penNote.words, "You have the pen");
  assert.ok(b > a, `${b} > ${a}`);
});

test("someone else here doesn't stand in for the missing holder", async () => {
  const r = await samWithClock();
  r.links[0].hello(KIM);
  r.links[0].bye(ME);
  r.advance(15_001);
  assert.equal(r.views.at(-1).pen.chip?.kind, "away");
});

test("a pen answer after the session ended leaves no note for the next session", async () => {
  const r = await samWithClock();
  r.links[0].penTo(2, ME, [SAM]);
  const p = r.s.pen({ action: "take" });
  r.links[0].notice({ kind: "ended", reason: "ended" });
  const told = r.views.length;
  await r.answer("pen", ok({ status: "holder-busy", pen: { rev: 2, holder: ME, since: 0, asks: [SAM] } }));
  await p;
  assert.equal(r.views.length, told, "the late answer tells nothing");
  const q = r.s.join(TOKEN);
  await r.answer("join", ok({ status: "joined", session: S, topic: TOPIC, me: SAM }));
  await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]], holder: ME }));
  await q;
  assert.equal(r.s.view().penNote, null);
});

// Ben's two-account check, 12 Dec 2026: Sam asked, Ada handed over, and Sam's browser never heard it (on the live
// server every pen broadcast was lost). Sam's page went on showing "Asked Ada for the pen" and following, so nothing
// Sam drew was kept; the server, hearing no heartbeat from Sam, let the pen go 15 s later ("Nobody has the pen").
// However a pen broadcast is lost, an asker reads the pen again every PEN_ASK_CHECK_MS until the answer comes.
test("asking, and the hand-over broadcast is lost: the pen is read again after PEN_ASK_CHECK_MS and Sam holds it", async () => {
  const r = await samWithClock();
  const p = r.s.pen({ action: "ask" });
  await r.answer("pen", ok({ status: "ok", pen: { rev: 2, holder: ME, since: 0, asks: [SAM] } }));
  await p;
  r.links[0].penTo(2, ME, [SAM]); // (the link takes the answer's pen; the same rev again changes nothing)
  assert.equal(r.views.at(-1).pen.chip.kind, "waiting");
  const reads = () => r.asked.filter((a) => a[0] === "state").length;
  const before = reads();
  // Ada hands over (rev 3); the broadcast never reaches Sam.
  r.advance(PEN_ASK_CHECK_MS - 1);
  await r.fire();
  assert.equal(reads(), before, "not before PEN_ASK_CHECK_MS");
  r.advance(1);
  await r.fire();
  assert.equal(reads(), before + 1, "read again at PEN_ASK_CHECK_MS");
  await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]], rev: 3, holder: SAM }));
  const v = r.views.at(-1);
  assert.equal(v.pen.button, null, "holding, nobody asking");
  assert.equal(v.penNote?.words, PEN_NOTES.yours);
  assert.deepEqual(r.hook.log.slice(-2), [["stop-follow"], ["hold", 0]], "Sam's drawing is sent now");
  // Holding: no more reads.
  r.advance(10 * PEN_ASK_CHECK_MS);
  await r.fire();
  assert.equal(reads(), before + 1);
});

test("asking: the pen is read every PEN_ASK_CHECK_MS while the ask stands, never after it's cancelled or when not asking", async () => {
  const r = await samWithClock();
  const reads = () => r.asked.filter((a) => a[0] === "state").length;
  const before = reads();
  r.advance(5 * PEN_ASK_CHECK_MS);
  await r.fire();
  assert.equal(reads(), before, "not asking: never");
  r.links[0].penTo(2, ME, [SAM]);
  for (let i = 1; i <= 3; i++) {
    r.advance(PEN_ASK_CHECK_MS);
    await r.fire();
    assert.equal(reads(), before + i);
    await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]], rev: 2, holder: ME }));
  }
  r.links[0].penTo(3, ME, []); // Sam stopped asking
  r.advance(5 * PEN_ASK_CHECK_MS);
  await r.fire();
  assert.equal(reads(), before + 3);
});

test("a link that was open, dropped and opened again reads the pen and people once (broadcasts may have gone by)", async () => {
  const r = await samWithClock();
  const reads = () => r.asked.filter((a) => a[0] === "state").length;
  const before = reads();
  r.links[0].drop();
  await r.fire();
  assert.equal(reads(), before, "not while dropped");
  r.links[0].open();
  await r.fire();
  assert.equal(reads(), before + 1);
  await r.answer("state", state({ me: SAM, owner: ME, members: [[ME, "Ada Lovelace", 0, 1], [SAM, "Sam", 5, 2]], rev: 4, holder: SAM }));
  assert.deepEqual(r.hook.log.slice(-2), [["stop-follow"], ["hold", 0]]);
});

// Ben's two-account check: the same account in a second browser. The newer page has the session; this one is told on
// the "members" read (above), on Leave, or by the link (a refused step or pen call), and closes with plain words.
test("other-tab: Leave answered other-tab ends here with the words and leaves the other page in", async () => {
  const r = await joined();
  const p = r.s.leave();
  await r.answer("leave", ok({ status: "other-tab" }));
  await p;
  const v = r.s.view();
  assert.equal(v.phase, "off");
  assert.equal(v.words, OTHER_TAB_WORDS);
  assert.equal(OTHER_TAB_WORDS, "You opened this live session in another tab or browser, so it closed here. Carry on there.");
  assert.deepEqual(r.kept, [TOKEN, null], "this tab forgets the session");
});
