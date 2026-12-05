import { test } from "node:test";
import assert from "node:assert/strict";
import type { PersonReply } from "../src/auth.ts";
import { ACCESS_ANSWERS, ENTER_ANSWERS, passwordProblem, PREVIEW_PASSWORD_LIMITS, PREVIEW_WORDS, previewApi, SET_ANSWERS } from "../src/preview.ts";

/** A client that records each request and answers with `reply`. */
function client(reply: (path: string, body: unknown) => PersonReply, signedIn = true) {
  const calls: { how: string; path: string; body: unknown }[] = [];
  const api = previewApi({
    asPerson: async (_m, path, body) => (calls.push({ how: "person", path, body }), signedIn ? reply(path, body) : { kind: "signed-out" }),
    asAnyone: async (_m, path, body) => (calls.push({ how: "anyone", path, body }), reply(path, body)),
  });
  return { api, calls };
}

test("hand-worked: the length rule at its edges, counted in characters and bytes as bcrypt reads them", () => {
  // 9 characters is under 10; 10 and 64 are kept; 65 is over.
  assert.equal(passwordProblem("a".repeat(9)), "short");
  assert.equal(passwordProblem("a".repeat(10)), null);
  assert.equal(passwordProblem("a".repeat(64)), null);
  assert.equal(passwordProblem("a".repeat(65)), "long");
  // "é" is 2 bytes in UTF-8: 30 of them and 12 "a" are 42 characters and 60 + 12 = 72 bytes, kept; 31 are 74 bytes.
  assert.equal(passwordProblem("é".repeat(30) + "a".repeat(12)), null);
  assert.equal(passwordProblem("é".repeat(31) + "a".repeat(12)), "long");
  // One byte past the limit (test audit 2026-12-04, AU-9): 30 "é" and 13 "a" are 43 characters and 60 + 13 = 73 bytes.
  assert.equal(passwordProblem("é".repeat(30) + "a".repeat(13)), "long");
  // An emoji is one character to a person (two UTF-16 units): 10 of them are 10 characters, not 20.
  assert.equal(passwordProblem("🙂".repeat(9)), "short");
  assert.equal(passwordProblem("🙂".repeat(10)), null);
});

test("each call asks the function it names with the password as typed, and passes every promised answer through", async () => {
  for (const a of ACCESS_ANSWERS) {
    const { api, calls } = client(() => ({ kind: "ok", body: a }));
    assert.deepEqual(await api.access(), { kind: "ok", value: a });
    assert.deepEqual(calls, [{ how: "anyone", path: "rpc/preview_access", body: {} }], "asked as anyone: signed out is an answer, not a failure");
  }
  for (const a of SET_ANSWERS) {
    const { api, calls } = client(() => ({ kind: "ok", body: a }));
    assert.deepEqual(await api.set(" two words  "), { kind: "ok", value: a });
    assert.deepEqual(calls, [{ how: "person", path: "rpc/set_preview_password", body: { p_password: " two words  " } }]);
  }
  for (const a of ENTER_ANSWERS) {
    const { api, calls } = client(() => ({ kind: "ok", body: a }));
    assert.deepEqual(await api.enter("guess"), { kind: "ok", value: a });
    assert.deepEqual(calls, [{ how: "person", path: "rpc/enter_preview_password", body: { p_password: "guess" } }]);
  }
  const off = client(() => ({ kind: "ok", body: "off" }));
  await off.api.set(null);
  assert.deepEqual(off.calls[0]!.body, { p_password: null });
  for (const n of [0, 3, null]) {
    const { api } = client(() => ({ kind: "ok", body: n }));
    assert.deepEqual(await api.removeGuests(), { kind: "ok", value: n });
  }
});

test("an answer the database never gives is refused as malformed, never taken as a yes", async () => {
  for (const body of ["IN", "yes", true, 1, null, { status: "in" }, ["in"], undefined]) {
    const { api } = client(() => ({ kind: "ok", body }));
    assert.deepEqual(await api.enter("guess"), { kind: "failed", reason: "malformed" }, JSON.stringify(body));
    assert.deepEqual(await api.access(), { kind: "failed", reason: "malformed" }, JSON.stringify(body));
    assert.deepEqual(await api.set("a-long-password"), { kind: "failed", reason: "malformed" }, JSON.stringify(body));
  }
  for (const body of [-1, 1.5, "2", Number.MAX_SAFE_INTEGER + 2]) {
    const { api } = client(() => ({ kind: "ok", body }));
    assert.deepEqual(await api.removeGuests(), { kind: "failed", reason: "malformed" }, String(body));
  }
});

test("signed out, offline and a service without the functions pass through as they came", async () => {
  const out = client(() => ({ kind: "ok", body: "in" }), false);
  assert.deepEqual(await out.api.enter("guess"), { kind: "signed-out" });
  assert.deepEqual(await out.api.set("a-long-password"), { kind: "signed-out" });
  for (const reason of ["offline", "unavailable", "rejected"] as const) {
    const { api } = client(() => ({ kind: "failed", reason }));
    assert.deepEqual(await api.access(), { kind: "failed", reason });
    assert.deepEqual(await api.enter("guess"), { kind: "failed", reason });
  }
});

test("words: every refusal has a sentence naming its limit", () => {
  for (const [k, w] of Object.entries(PREVIEW_WORDS)) assert.ok(w.length > 10, k);
  assert.match(PREVIEW_WORDS.short, /10 characters/);
  assert.match(PREVIEW_WORDS.long, /64 characters/);
  assert.match(PREVIEW_WORDS.wait, /an hour/);
});

test("the limits and answers match the migration", async () => {
  const { readFileSync } = await import("node:fs");
  const { repoFile } = await import("./repo-file.ts");
  const sql = readFileSync(repoFile("supabase/migrations/20261202120000_preview_password.sql"), "utf8");
  const L = PREVIEW_PASSWORD_LIMITS;
  assert.ok(sql.includes(`'min_length', ${L.minLength}, 'max_length', ${L.maxLength}, 'wrong_per_account', ${L.wrongPerAccount}, 'wrong_everyone', ${L.wrongEveryone}, 'window_seconds', ${L.windowMinutes * 60}`));
  assert.ok(sql.includes(`octet_length(p_password) > ${L.maxBytes}`));
  for (const a of ACCESS_ANSWERS) assert.ok(sql.includes(`'${a}'`), a);
  const returned = new Set([...sql.matchAll(/return '([a-z-]+)'/g)].map((m) => m[1]));
  // Exactly these: no answer in the SQL that the app doesn't know.
  assert.deepEqual([...returned].sort(), [...new Set([...SET_ANSWERS, ...ENTER_ANSWERS])].sort());
});
