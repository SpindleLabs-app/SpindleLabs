// LiveLink.serverState (LV1d): the session as the server has it, and its pen taken as any newer pen is, so a holder
// that has heard nothing else keeps the pen with its heartbeat (found by the live design journey: an idle holder lost
// the pen 15 s after starting). Hand-worked with a scripted link and a manual clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVE_LIMITS } from "../src/rules.ts";
import { ME, OTHER, S, TOPIC, lost, makeLink, ok, settle } from "./link-script.ts";

const state = (rev: number, holder: string | null, extra: Record<string, unknown> = {}) =>
  ok({ status: "ok", session: S, topic: TOPIC, designName: "Bracket", me: ME, owner: ME, lastSeq: 7, syncSeq: 3, pen: { rev, holder, since: 0, asks: [] }, members: [{ id: ME, name: "Ben", colour: 0, online: true, joinedAt: 0 }, { id: OTHER, name: null, colour: 1, online: false, joinedAt: 5 }], ...extra });

test("serverState: last step, copy step and members (id and name only); its pen is ours, so the heartbeat starts", async () => {
  const { link, calls, clock } = makeLink();
  calls.answer("state", state(2, ME));
  const s = await link.serverState();
  assert.deepEqual(s, { lastSeq: 7, syncSeq: 3, members: [{ id: ME, name: "Ben" }, { id: OTHER, name: null }] });
  assert.deepEqual(link.pen(), { type: "pen", session: S, rev: 2, holder: ME, since: 0, asks: [] });
  calls.answer("pen", ok({ status: "ok", pen: { rev: 2, holder: ME, since: 0, asks: [] } }));
  await clock.advance(LIVE_LIMITS.heartbeatMs);
  await settle();
  assert.deepEqual(calls.of("pen").map((c) => c.args[1]), ["touch"]);
  link.close();
});

test("serverState: an older pen than the one heard is ignored; someone else's pen starts no heartbeat", async () => {
  const { link, calls, clock } = makeLink();
  calls.answer("state", state(4, OTHER), state(3, ME));
  await link.serverState();
  assert.equal(link.pen()?.holder, OTHER);
  await link.serverState(); // rev 3 < 4: ignored
  assert.equal(link.pen()?.rev, 4);
  await clock.advance(3 * LIVE_LIMITS.heartbeatMs);
  assert.deepEqual(calls.of("pen"), []);
  link.close();
});

test("serverState: no answer is null and changes nothing; a session gone ends the link", async () => {
  const { link, calls } = makeLink();
  const ended: string[] = [];
  link.onNotice((n) => n.kind === "ended" && ended.push(n.reason));
  calls.answer("state", lost, ok({ status: "off" }), ok({ status: "gone" }));
  assert.equal(await link.serverState(), null);
  assert.equal(link.pen(), null);
  assert.equal(await link.serverState(), null);
  assert.deepEqual(ended, ["off"]);
  assert.equal(link.ended(), "off");
  link.close();
});
