// Two people at once in a live session (test audit, 22 Dec 2026), each by hand with a scripted link and clock: the pen
// handed on while its last holder was away gives the new holder their own 15 seconds; two people sending looks in turn
// are each still held to one every LOOK_GAP_MS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LiveSession } from "../src/live-session.ts";
import { livePointers, LOOK_GAP_MS } from "../src/live-pointers.ts";

const { Window } = await import("happy-dom");
const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [ADA, SAM, KIM] = [id(1), id(2), id(3)];
const ok = (value) => ({ kind: "ok", value });
const member = (i, name, colour) => ({ id: i, name, colour, online: true, joinedAt: colour });

test("the pen going from someone away to Kim, not seen here yet: Kim is away 15 s after that, not after the last one left", async () => {
  // Sam's page, in Ada's session; Ada holds the pen.
  let now = 1_000_000;
  let timers = [];
  const hears = [];
  let people = [{ user: ADA }, { user: SAM }];
  const link = {
    on: (l) => (hears.push(l), () => undefined), onStatus: () => () => undefined, onNotice: () => () => undefined,
    status: () => "open", people: () => people, listenTo: () => undefined, pen: () => null, close: () => undefined,
  };
  const s = new LiveSession({
    calls: {
      join: async () => ok({ status: "joined", session: S, topic: "0123456789abcdef".repeat(2), me: SAM }),
      state: async () => ok({
        status: "ok", session: S, topic: "0123456789abcdef".repeat(2), designName: "Bracket", me: SAM, owner: ADA, lastSeq: 0, syncSeq: null,
        pen: { rev: 1, holder: ADA, since: 0, asks: [] }, members: [member(ADA, "Ada Lovelace", 0), member(SAM, "Sam Hill", 5), member(KIM, "Kim", 9)],
      }),
    },
    connect: () => link, keep: () => undefined, address: (t) => t, later: () => () => undefined,
    clock: {
      now: () => now,
      later: (ms, run) => {
        const t = { at: now + ms, run };
        timers.push(t);
        return () => (timers = timers.filter((x) => x !== t));
      },
    },
  });
  let view = null;
  s.onChange((v) => (view = v));
  const advance = (ms) => {
    const end = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      now = Math.max(now, due.at);
      due.run();
    }
    now = end;
  };
  const hear = (m) => hears.forEach((l) => l({ session: S, ...m }));
  await s.join("ab".repeat(32));
  assert.equal(view.phase, "on");
  // At 0 Ada goes from the people here. At 10 s Kim has the pen, but her connection isn't seen here yet.
  people = [{ user: SAM }];
  hear({ type: "bye", user: ADA });
  advance(10_000);
  hear({ type: "pen", rev: 2, holder: KIM, since: 0, asks: [] });
  // 15.001 s after Ada went is only 5.001 s after Kim got the pen: nothing about her connection.
  advance(5_001);
  hear({ type: "bye", user: ADA }); // any news draws the page again
  assert.notEqual(view.pen.chip?.kind, "away");
  // Up to 15 s after Kim got it, still nothing; one more millisecond and she counts as away.
  advance(10_000 - 1);
  assert.notEqual(view.pen.chip?.kind, "away");
  advance(1);
  assert.equal(view.pen.chip?.kind, "away");
  assert.equal(view.pen.chip.words, "Kim's connection dropped");
});

test("two people looking in turn: each one's looks closer than LOOK_GAP_MS are dropped", () => {
  const doc = new Window().document;
  const element = doc.createElement("div");
  element.append(doc.createElement("canvas"));
  doc.body.append(element);
  const glides = [];
  const view = {
    element, pointOnBody: () => null, whereOnScreen: () => null, lookNow: () => null, glideToPose: () => undefined,
    glideToPoint: (p) => glides.push(p[0]), cameraPose: () => ({ position: [0, -100, 0], target: [0, 0, 0], up: [0, 0, 1] }),
  };
  let now = 0;
  const p = livePointers(doc, view, { now: () => now, frame: () => () => undefined, later: () => () => undefined });
  element.append(p.showButton, p.chip);
  let hear = null;
  p.attach({ send: () => undefined, on: (l) => ((hear = l), () => undefined) }, { session: S, me: ADA });
  const person = (i, name, colour, me) => ({ id: i, name, colour, me });
  p.render({ phase: "on", people: [person(ADA, "Ada", 0, true), person(SAM, "Sam", 5, false), person(KIM, "Kim", 9, false)] });
  // Looks at x in tenths of a millimetre. Sam at 0, Kim at 500 ms: both move the camera (1 mm, 2 mm). Sam at 1000 and
  // Kim at 1500 are 1000 ms after their own last: dropped. Sam at 2000 is the gap exactly: 5 mm.
  assert.equal(LOOK_GAP_MS, 2000);
  for (const [t, user, x] of [[0, SAM, 10], [500, KIM, 20], [1000, SAM, 30], [1500, KIM, 40], [2000, SAM, 50]]) {
    now = t;
    hear({ type: "look", session: S, user, x, y: 0, z: 0, size: 10 });
  }
  assert.deepEqual(glides, [1, 2, 5]);
});
