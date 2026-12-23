import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPERT_LIMITS, JOB_LIMITS, KNOWN_FAULTS, SCREENS, judgeFaults, judgeWalk, type Count } from "../src/click-guard.ts";
import { seeded } from "../src/index.ts";

const limit: Count = { clicks: 6, keys: 23 };

test("hand-worked: the limit itself passes; one click or one key more fails, naming what was added", () => {
  assert.deepEqual(judgeWalk("tag", { clicks: 6, keys: 23 }, limit), { ok: true, line: "PASS tag: 6 clicks, 23 keys" });
  assert.deepEqual(judgeWalk("tag", { clicks: 7, keys: 23 }, limit), { ok: false, line: "FAIL tag: 1 more click(s) (7 clicks, 23 keys; limit 6 clicks, 23 keys)" });
  assert.deepEqual(judgeWalk("tag", { clicks: 6, keys: 24 }, limit), { ok: false, line: "FAIL tag: 1 more key(s) (6 clicks, 24 keys; limit 6 clicks, 23 keys)" });
  assert.deepEqual(judgeWalk("tag", { clicks: 8, keys: 26 }, limit).line, "FAIL tag: 2 more click(s) and 3 more key(s) (8 clicks, 26 keys; limit 6 clicks, 23 keys)");
});

test("a key saved never pays for a click more, and the other way round", () => {
  assert.equal(judgeWalk("tag", { clicks: 7, keys: 1 }, limit).ok, false);
  assert.equal(judgeWalk("tag", { clicks: 1, keys: 24 }, limit).ok, false);
});

test("a shorter walk passes and asks for its limit to be lowered", () => {
  assert.deepEqual(judgeWalk("tag", { clicks: 5, keys: 23 }, limit), { ok: true, line: "PASS tag: 5 clicks, 23 keys, under the limit of 6 clicks, 23 keys: lower it in click-guard.ts" });
});

test("no limit, nothing counted or a broken count fails, never passes quietly", () => {
  assert.equal(judgeWalk("tag", { clicks: 1, keys: 1 }, undefined).ok, false);
  for (const got of [{ clicks: 0, keys: 0 }, { clicks: NaN, keys: 1 }, { clicks: 1.5, keys: 1 }, { clicks: -1, keys: 3 }]) assert.equal(judgeWalk("tag", got, limit).ok, false, JSON.stringify(got));
});

test("seeded random counts agree with a simple model (5 seeds × 500)", () => {
  for (const seed of [1n, 2n, 3n, 4n, 5n]) {
    const r = seeded(seed);
    const n = () => Math.floor(r.next() * 12);
    for (let i = 0; i < 500; i++) {
      const got = { clicks: n(), keys: n() }, most = { clicks: n(), keys: n() };
      const model = got.clicks + got.keys > 0 && got.clicks <= most.clicks && got.keys <= most.keys;
      assert.equal(judgeWalk("x", got, most).ok, model, `seed ${seed} run ${i}: ${JSON.stringify({ got, most })}`);
    }
  }
});

test("a fault not known is fresh, one not seen is gone, each named once", () => {
  assert.deepEqual(judgeFaults(["small: #b", "covered: #a under #c", "small: #b"], ["covered: #a under #c", "small: #old"]), { fresh: ["small: #b"], gone: ["small: #old"] });
  assert.deepEqual(judgeFaults([], []), { fresh: [], gone: [] });
});

test("every job has a real limit at every screen, and no fault is listed twice", () => {
  const whole = (c: Count, what: string) => assert.ok(Number.isInteger(c.clicks) && c.clicks > 0 && Number.isInteger(c.keys) && c.keys > 0, what);
  for (const [name, c] of Object.entries(EXPERT_LIMITS)) whole(c, name);
  for (const [name, at] of Object.entries(JOB_LIMITS)) {
    assert.deepEqual(Object.keys(at).sort(), Object.keys(SCREENS).sort(), name);
    for (const [screen, c] of Object.entries(at)) whole(c, `${name}, ${screen}`);
  }
  assert.deepEqual(Object.keys(KNOWN_FAULTS).sort(), Object.keys(SCREENS).sort());
  for (const [screen, faults] of Object.entries(KNOWN_FAULTS)) {
    assert.equal(new Set(faults).size, faults.length, screen);
    for (const f of faults) assert.match(f, /^(covered: \S+ under \S+|small: \S+|over the shape: \S+)$/);
  }
});

test("the expert's limits are the ones measured on 23 Dec 2026, together 49 clicks and 173 keys", () => {
  // 6 + 16 + 14 + 8 + 5 = 49 clicks; 23 + 61 + 52 + 34 + 3 = 173 keys (the bracket's holes were four Cuts, 22 and 73, then two picked from the list, 18 and 63).
  const sum = Object.values(EXPERT_LIMITS).reduce((t, c) => ({ clicks: t.clicks + c.clicks, keys: t.keys + c.keys }), { clicks: 0, keys: 0 });
  assert.deepEqual(sum, { clicks: 49, keys: 173 });
});
