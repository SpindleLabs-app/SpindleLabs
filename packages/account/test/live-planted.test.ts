// A pen answer about another session is no answer (test audit, 22 Dec 2026): the link gives the pen it reads its own
// session's id, so one taken from another session would show the wrong person holding the pen.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PersonReply } from "../src/auth.ts";
import { liveApi } from "../src/live.ts";

const S = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
const ELSEWHERE = "0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e";
const ME = "1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a";
const pen = (session: string) => ({ type: "pen", session, rev: 3, holder: ME, since: 1_700_000_000_000, asks: [] });
const answering = (body: unknown) => liveApi({ asPerson: async (): Promise<PersonReply> => ({ kind: "ok", body }) });

test("live_pen's pen must be the asked session's; another's makes the whole answer unreadable", async () => {
  for (const status of ["ok", "not-holder"] as const) {
    const mine = await answering({ status, pen: pen(S) }).pen(S, "touch");
    assert.deepEqual(mine, { kind: "ok", value: { status, pen: { rev: 3, holder: ME, since: 1_700_000_000_000, asks: [] } } });
    const theirs = await answering({ status, pen: pen(ELSEWHERE) }).pen(S, "touch");
    assert.notEqual(theirs.kind, "ok", status);
  }
});
