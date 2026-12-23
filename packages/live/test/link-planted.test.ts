// Lost answers and dropped connections in combination (test audit, 22 Dec 2026): each test fails on a small wrong
// change to link.ts or realtime.ts that no earlier test noticed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RETRY_FIRST_MS, type ChannelState, type LinkNotice } from "../src/link.ts";
import { encodeMessage } from "../src/messages.ts";
import { realtimeSocket } from "../src/realtime.ts";
import { FakeRealtimeServer } from "./fake-phoenix.ts";
import { ME, S, TOPIC, lost, makeLink, ok, step } from "./link-script.ts";

test("an answer lost, then busy, then bad-seq: the step was kept the first time, so it counts as sent and the next goes on", async () => {
  const { link, calls, clock } = makeLink();
  const notes: LinkNotice[] = [];
  link.onNotice((n) => notes.push(n));
  const busy = ok({ status: "busy" });
  calls.answer("sendStep", lost, busy, ok({ status: "bad-seq" }), ok({ status: "sent", seq: 5, part: 0, at: 500 }));
  calls.answer("since", ok({ status: "ok", lastSeq: 4, steps: [{ seq: 4, part: 0, of: 1, author: ME, at: 400, message: encodeMessage(step(4)) }], next: null }));
  link.post([step(4), step(5)]);
  // Tries at 0 (kept, the answer lost), 250 (busy) and 250 + 500 = 750 (bad-seq: the server is at 4 already).
  await clock.advance(RETRY_FIRST_MS + 2 * RETRY_FIRST_MS);
  assert.deepEqual(calls.of("sendStep").map((c) => c.args[1]), [4, 4, 4, 5]);
  assert.deepEqual(calls.of("since").map((c) => c.args), [[S, 4, 0]], "read back, as the first answer never came");
  assert.deepEqual(notes, [
    { kind: "sent", seq: 4, part: 0, at: 400, copy: false },
    { kind: "sent", seq: 5, part: 0, at: 500, copy: false },
  ]);
  assert.equal(link.waiting(), 0);
});

test("a channel the server closes again and again (a token an hour) comes back as fast the ninth time as the first", async () => {
  const server = new FakeRealtimeServer();
  const topic = `live:${TOPIC}:steps`;
  const sock = realtimeSocket({
    url: "https://abcdefghijklmnop.supabase.co", anonKey: "anon-key", accessToken: async () => "t", transport: server.transport(),
    heartbeatIntervalMs: 40, reconnectAfterMs: () => 20, timeoutMs: 400, reopenFirstMs: 10, reopenMaxMs: 60_000,
  });
  const states: ChannelState[] = [];
  sock.open(topic, null).onState((s) => states.push(s));
  // The wait doubles only while joins fail; each good join puts it back to 10 ms. If it didn't, the ninth wait would
  // be 10 × 2^8 = 2560 ms, past the 1500 ms allowed here.
  const until = async (what: string, want: ChannelState) => {
    const end = Date.now() + 1_500;
    while (states.at(-1) !== want) {
      if (Date.now() > end) throw new Error(`timed out waiting: ${what}`);
      await new Promise((r) => setTimeout(r, 2));
    }
  };
  try {
    await until("the first join", "joined");
    for (let i = 1; i <= 9; i++) {
      server.expire(topic);
      await until(`closed, time ${i}`, "joining");
      await until(`joined again, time ${i}`, "joined");
    }
  } finally {
    sock.close();
  }
});
