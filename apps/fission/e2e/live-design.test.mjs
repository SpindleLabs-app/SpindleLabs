// The page's side of live design's Design hook (src/live-design.ts, LV1d2), with no page: the question before another
// design is opened during a session (who is asked what, and that nothing opens unless the page really is out), the
// quiet fingerprint report (what it says, never the design, at most once per session and outcome, only when allowed),
// and that the hook reads the shell only once a session needs it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leaveFirst, leaveQuestion, liveDesign, reportPayload, reportsAllowed, reportSender, REPORTS_PER_DAY, TAKEN_BACK_WORDS } from "../src/live-design.ts";

test("leaveQuestion: nothing asked out of a session; the starter is asked to stop, anyone else to leave", () => {
  assert.equal(leaveQuestion({ phase: "off", role: null }), null);
  const owner = leaveQuestion({ phase: "on", role: "owner" });
  assert.equal(owner.yes, "Stop and open");
  assert.match(owner.words, /Stop it for everyone/);
  const member = leaveQuestion({ phase: "on", role: "member" });
  assert.equal(member.yes, "Leave and open");
  assert.match(member.words, /Leave it to open another design\?/);
  assert.match(member.words, /copy of the shared design stays/);
  // Still joining is in a session already: the design coming would land over the one opened.
  assert.equal(leaveQuestion({ phase: "joining", role: null }).yes, "Leave and open");
  for (const q of [owner, member]) {
    assert.equal(q.no, "Stay");
    assert.equal(q.noTitle, "Stay in the live session; nothing else is opened");
  }
  // Each button's tooltip says what it does, in full.
  assert.equal(owner.yesTitle, "Stop the live session for everyone, then open the other design");
  assert.equal(member.yesTitle, "Leave the live session, then open the other design");
});

test("leaveFirst: nothing to ask goes ahead; Stay opens nothing and leaves nothing; yes leaves, then opens only once out", async () => {
  const log = [];
  const ask = (answer) => async (q) => (log.push(`ask ${q.yes}`), answer);
  const out = async () => void log.push("out");
  // Not in a session: no question, no leaving.
  assert.equal(await leaveFirst(null, ask(true), out, () => true), true);
  assert.deepEqual(log.splice(0), []);
  const q = leaveQuestion({ phase: "on", role: "member" });
  // Stay (or the question taken away): false, and the session is never left.
  assert.equal(await leaveFirst(q, ask(false), out, () => true), false);
  assert.deepEqual(log.splice(0), ["ask Leave and open"]);
  // Yes and out: open.
  assert.equal(await leaveFirst(q, ask(true), out, () => true), true);
  assert.deepEqual(log.splice(0), ["ask Leave and open", "out"]);
  // Yes, but the server refused the leave (or couldn't be reached): still in, so nothing is opened.
  assert.equal(await leaveFirst(q, ask(true), out, () => false), false);
  assert.deepEqual(log.splice(0), ["ask Leave and open", "out"]);
});

const report = (outcome, session = "0f0e0d0c-0b0a-4908-8706-050403020100") => ({
  session, seq: 7, theirs: "a".repeat(64), ours: "b".repeat(64), kernel: "0.33.102", outcome, at: Date.UTC(2026, 11, 11, 2, 0, 0),
});

test("reportPayload: names the step, both fingerprints, the release and the time; never the design", () => {
  const p = reportPayload(report("resynced"), { app: "0.40.1", browser: "TestBrowser/1" });
  assert.equal(p.design, null);
  assert.equal(p.title, "Live design: a step drawn differently, loaded afresh (kernel 0.33.102)");
  for (const line of ["- step: 7", "- outcome: resynced", `- holder's fingerprint: ${"a".repeat(64)}`, `- this computer's: ${"b".repeat(64)}`, "- kernel: 0.33.102", "- app: 0.40.1", "- browser: TestBrowser/1", "- at: 2026-12-11T02:00:00.000Z"])
    assert.ok(p.body.split("\n").includes(line), line);
  // The body as a whole: two sentences, a blank line, then the facts (the issue reads as a list).
  assert.deepEqual(p.body.split("\n").slice(0, 4), [
    "Sent by the app, not a person: two computers in a live session drew the same design text differently.",
    "The whole design was loaded afresh, which settles it unless a second report follows for the same step.",
    "",
    "- session: 0f0e0d0c-0b0a-4908-8706-050403020100",
  ]);
  const again = reportPayload(report("after-resync"), { app: "0.40.1", browser: "TestBrowser/1" });
  assert.equal(again.body.split("\n")[1], "It still differed after the whole design was loaded afresh, so it looks like a kernel difference between two machines: worth a kernel-results issue.");
  assert.match(again.title, /even after a fresh load/);
  assert.match(again.body, /kernel-results issue/);
});

test("reportSender: once per session and outcome, nothing when counts are off, a failed send swallowed", async () => {
  const sent = [];
  let allowed = true;
  const send = reportSender(async (p) => {
    sent.push(p.title);
    if (sent.length === 3) throw new Error("service down");
  }, () => allowed, () => ({ app: "x", browser: "y" }));
  assert.equal(send(report("resynced")), true);
  assert.equal(send(report("resynced")), false); // the same session's second resync: already said
  assert.equal(send(report("after-resync")), true); // the kernel case is its own report
  assert.equal(send(report("resynced", "11111111-1111-4111-8111-111111111111")), true); // another session
  allowed = false;
  assert.equal(send(report("resynced", "22222222-2222-4222-8222-222222222222")), false);
  allowed = true;
  assert.equal(send(report("resynced", "22222222-2222-4222-8222-222222222222")), false, "a fourth in a day: the daily cap (LV7 C5)");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sent.length, 3);
});

test("reportsAllowed: a service to send to, the counts box ticked, and a browser that doesn't ask not to be tracked", () => {
  const url = "https://reports.test/bug-report";
  assert.equal(reportsAllowed(url, "on", {}), true);
  assert.equal(reportsAllowed(url, undefined, { doNotTrack: "0" }), true);
  assert.equal(reportsAllowed("", "on", {}), false, "no service");
  assert.equal(reportsAllowed(url, "off", {}), false, "the box unticked");
  assert.equal(reportsAllowed(url, "on", { globalPrivacyControl: true }), false);
  assert.equal(reportsAllowed(url, "on", { doNotTrack: "1" }), false);
  assert.equal(reportsAllowed(url, "on", {}, { doNotTrack: "1" }), false, "older browsers say it on the window");
});

test("LV7 C5: at most REPORTS_PER_DAY a day from this browser, over reloads and sessions; a day later, again", async () => {
  assert.equal(REPORTS_PER_DAY, 3);
  const DAY = 24 * 60 * 60 * 1000;
  let kept = null;
  const log = { get: () => kept, set: (t) => void (kept = t) };
  let now = 1_000_000;
  const sent = [];
  const make = () => reportSender(async (p) => void sent.push(p.title), () => true, () => ({ app: "x", browser: "y" }), log, () => now);
  const sess = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
  // A holder sending made-up fingerprints in session after session: three reports, then nothing.
  let send = make();
  for (let n = 0; n < 10; n++) send(report("resynced", sess(n)));
  assert.equal(sent.length, 3);
  // A reload (a new sender, the same browser's log) doesn't start the count again.
  send = make();
  assert.equal(send(report("resynced", sess(20))), false);
  // Just under a day after the first: still capped; a day after it, one more.
  now += DAY - 1;
  assert.equal(send(report("resynced", sess(21))), false);
  now += 1;
  assert.equal(send(report("resynced", sess(22))), true);
  assert.equal(JSON.parse(kept).length, 1, "only the last day's times kept (the first three were all a day ago)");
  // A broken or planted log never stops counting.
  kept = "{nope";
  send = make();
  assert.equal(send(report("resynced", sess(30))), true);
  kept = JSON.stringify(Array(10).fill(now + DAY)); // times in the future aren't today's
  assert.equal(make()(report("resynced", sess(31))), true);
  const blocked = reportSender(async () => {}, () => true, () => ({ app: "x", browser: "y" }), { get: () => { throw new Error("off"); }, set: () => { throw new Error("off"); } }, () => now);
  for (let n = 40; n < 45; n++) blocked(report("resynced", sess(n)));
  assert.equal(blocked(report("resynced", sess(46))), false, "storage off: this page still keeps count");
});

test("liveDesign: the shell is read only when a session first holds or follows", () => {
  let reads = 0;
  const hook = liveDesign(() => {
    reads++;
    throw new Error("shell read");
  });
  assert.equal(reads, 0);
  assert.throws(() => hook.hold({}), /shell read/);
  assert.equal(reads, 1);
  assert.throws(() => hook.follow({}, () => {}), /shell read/);
  assert.equal(reads, 2); // nothing was made, so it is tried again
});

test("the taken-back words say who can change the design", () => {
  assert.match(TAKEN_BACK_WORDS, /^Only the person with the pen can change the design/);
});
