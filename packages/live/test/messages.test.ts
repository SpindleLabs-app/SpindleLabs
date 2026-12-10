// The strict message checks: every kind accepted in its right shape, every field missing, extra or wrong refused,
// and the byte limits at exactly the limit and one byte over.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMessage, encodeMessage, problem, utf8Bytes, byteLimit, AIR_COORD_MAX, type LiveMessage, type StepMessage } from "../src/messages.ts";
import { LIVE_LIMITS } from "../src/rules.ts";
import { seededRandom } from "../src/transport.ts";

const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
const U = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const V = "11111111-2222-4333-8444-555555555555";
const H1 = "0".repeat(64);
const H2 = "f".repeat(64);

const step: StepMessage = { type: "step", session: S, seq: 3, author: U, turn: 1, label: "Extrude 1", base: H1, result: H2, diff: [{ path: ["workspaces", "design", "features", 0, "depth"], set: 12.5 }, { path: ["name"], remove: true }], fp: H1, kernel: "0.33.102+abc", at: 1765400000000 };
const GOOD: LiveMessage[] = [
  step,
  { type: "chunk", session: S, seq: 0, part: 0, of: 1, hash: H2, text: "{}\n" },
  { type: "pen", session: S, rev: 1, holder: U, since: 5, asks: [V] },
  { type: "pen", session: S, rev: 2, holder: null, since: 5, asks: [] },
  { type: "hello", session: S, user: U, name: "Sam Lee", kernel: "k1" },
  { type: "bye", session: S, user: U },
  { type: "pointer", session: S, user: U, x: -AIR_COORD_MAX, y: 0, z: AIR_COORD_MAX },
  { type: "look", session: S, user: U, x: 1, y: 2, z: 3, size: 1 },
];

const roundTrip = (m: unknown) => parseMessage(JSON.stringify(m));

test("every kind in its right shape is accepted, and encodes to the same", () => {
  for (const m of GOOD) {
    assert.deepEqual(roundTrip(m), { ok: true, message: m }, m.type);
    assert.deepEqual(JSON.parse(encodeMessage(m)), m);
  }
});

test("any field missing, or one field more, is refused", () => {
  for (const m of GOOD) {
    for (const k of Object.keys(m)) {
      const less: Record<string, unknown> = { ...m };
      delete less[k];
      assert.equal(roundTrip(less).ok, false, `${m.type} without ${k}`);
    }
    for (const extra of ["extra", "__proto__", "Type", "seq2"]) {
      const more = JSON.parse(JSON.stringify(m).replace(/^\{/, `{"${extra}":1,`));
      assert.equal(roundTrip(more).ok, false, `${m.type} with ${extra}`);
      assert.throws(() => encodeMessage(more));
    }
  }
});

test("wrong values are refused, field by field", () => {
  const bad: [LiveMessage, Record<string, unknown>][] = [
    [step, { session: S.toUpperCase() }], [step, { session: "x" }], [step, { seq: 0 }], [step, { seq: 1.5 }], [step, { seq: "3" }], [step, { seq: 2 ** 53 }],
    [step, { author: "u" }], [step, { turn: 0 }], [step, { label: "" }], [step, { label: "x".repeat(LIVE_LIMITS.labelChars + 1) }], [step, { label: "a\nb" }], [step, { label: " lead" }], [step, { label: "a b" }], [step, { label: 5 }],
    [step, { base: H1.slice(1) }], [step, { result: H2.toUpperCase() }], [step, { fp: null }], [step, { kernel: "" }], [step, { kernel: "k 1" }], [step, { kernel: "k".repeat(129) }], [step, { at: -1 }],
    [step, { diff: {} }], [step, { diff: [{ path: [] }] }], [step, { diff: [{ path: ["a"], set: 1, remove: true }] }], [step, { diff: [{ path: ["a"], remove: false }] }], [step, { diff: [{ path: "a", set: 1 }] }],
    [step, { diff: [{ path: ["a", -1], set: 1 }] }], [step, { diff: [{ path: ["a", 1.5], set: 1 }] }], [step, { diff: [{ path: [true], set: 1 }] }], [step, { diff: [{ path: ["a", 0], remove: true }] }], [step, { diff: [{ path: [], remove: true }] }],
    [step, { diff: [{ path: ["k".repeat(4097)], set: 1 }] }], [step, { diff: [{ path: ["a"], set: 1 }, 5] }], [step, { diff: [{ path: ["a"], other: 1 }] }],
    [GOOD[1], { seq: -1 }], [GOOD[1], { of: 0 }], [GOOD[1], { of: LIVE_LIMITS.chunksMax + 1 }], [GOOD[1], { part: 1 }], [GOOD[1], { part: -1 }], [GOOD[1], { hash: "x" }], [GOOD[1], { text: 1 }],
    [GOOD[2], { rev: 0 }], [GOOD[2], { holder: "x" }], [GOOD[2], { since: -1 }], [GOOD[2], { asks: [V, V] }], [GOOD[2], { asks: [U] }], [GOOD[2], { asks: "x" }], [GOOD[2], { asks: ["x"] }],
    [GOOD[2], { asks: Array.from({ length: LIVE_LIMITS.membersMax + 1 }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`) }],
    [GOOD[4], { name: "" }], [GOOD[4], { name: "x".repeat(LIVE_LIMITS.nameChars + 1) }], [GOOD[4], { name: "a\tb" }], [GOOD[4], { user: 1 }], [GOOD[4], { kernel: "?" }],
    [GOOD[5], { user: "x" }],
    [GOOD[6], { x: AIR_COORD_MAX + 1 }], [GOOD[6], { y: 0.5 }], [GOOD[6], { z: -AIR_COORD_MAX - 1 }], [GOOD[6], { user: null }],
    [GOOD[7], { size: 0 }], [GOOD[7], { size: AIR_COORD_MAX + 1 }], [GOOD[7], { x: "1" }],
  ];
  for (const [m, change] of bad) {
    const v = { ...m, ...change };
    const r = roundTrip(v);
    assert.equal(r.ok, false, `${m.type} with ${JSON.stringify(change).slice(0, 80)}`);
    assert.throws(() => encodeMessage(v as LiveMessage), /can't send/);
  }
  // Right at the edges, still accepted.
  for (const [m, change] of [[step, { label: "x".repeat(LIVE_LIMITS.labelChars) }], [step, { seq: Number.MAX_SAFE_INTEGER }], [GOOD[1], { part: 0, of: LIVE_LIMITS.chunksMax }], [GOOD[4], { name: "x".repeat(LIVE_LIMITS.nameChars) }], [GOOD[7], { size: AIR_COORD_MAX }], [step, { kernel: "k".repeat(128) }]] as const)
    assert.equal(roundTrip({ ...m, ...change }).ok, true, JSON.stringify(change).slice(0, 60));
});

test("not an object, not JSON, unknown type", () => {
  for (const t of ["", "nope", "[]", "null", "5", '"step"', '{"type":"nope"}', '{"type":"toString"}', "{}"]) assert.equal(parseMessage(t).ok, false, t);
  assert.equal(problem(undefined), "not an object");
});

test("a diff value no file can hold is refused: a number past a double, nesting past 256", () => {
  const huge = JSON.stringify(step).replace('"set":12.5', '"set":1e400');
  assert.deepEqual(parseMessage(huge), { ok: false, why: "bad value" });
  let deep: unknown = 1;
  for (let i = 0; i < 260; i++) deep = [deep];
  assert.equal(roundTrip({ ...step, diff: [{ path: ["a"], set: deep }] }).ok, false);
  let ok: unknown = 1;
  for (let i = 0; i < 200; i++) ok = [ok];
  assert.equal(roundTrip({ ...step, diff: [{ path: ["a"], set: ok }] }).ok, true);
  assert.equal(roundTrip({ ...step, diff: [{ path: Array.from({ length: 257 }, () => 0), set: 1 }] }).ok, false);
});

/** `m` padded (in a field that takes any length) to exactly `bytes` bytes of JSON. */
function sized(m: LiveMessage, bytes: number): string {
  const pad = (n: number): LiveMessage => (m.type === "step" ? { ...m, diff: [{ path: ["p"], set: "x".repeat(n) }] } : m.type === "chunk" ? { ...m, text: "x".repeat(n) } : m);
  const t0 = JSON.stringify(pad(0));
  const t = JSON.stringify(pad(bytes - utf8Bytes(t0)));
  assert.equal(utf8Bytes(t), bytes);
  return t;
}

test("byte limits: a step of exactly stepBytes is accepted, one byte more refused", () => {
  assert.equal(parseMessage(sized(step, LIVE_LIMITS.stepBytes)).ok, true);
  assert.deepEqual(parseMessage(sized(step, LIVE_LIMITS.stepBytes + 1)), { ok: false, why: "too big" });
  assert.throws(() => encodeMessage(JSON.parse(sized(step, LIVE_LIMITS.stepBytes + 1))), /too big/);
  // Counted in UTF-8 bytes, not characters: the same length in é is twice the bytes.
  const e = JSON.stringify({ ...step, diff: [{ path: ["p"], set: "é".repeat(LIVE_LIMITS.stepBytes / 2) }] });
  assert.ok(e.length < LIVE_LIMITS.stepBytes + 1000 && utf8Bytes(e) > LIVE_LIMITS.stepBytes);
  assert.deepEqual(parseMessage(e), { ok: false, why: "too big" });
});

test("byte limits: chunk text at chunkTextBytes accepted, one more refused; air messages at 1 KB", () => {
  const c = GOOD[1] as Extract<LiveMessage, { type: "chunk" }>;
  assert.equal(parseMessage(JSON.stringify({ ...c, text: "x".repeat(LIVE_LIMITS.chunkTextBytes) })).ok, true);
  assert.equal(parseMessage(JSON.stringify({ ...c, text: "x".repeat(LIVE_LIMITS.chunkTextBytes + 1) })).ok, false);
  assert.equal(byteLimit("pointer"), 1024);
  assert.equal(byteLimit("look"), 1024);
  assert.equal(byteLimit("hello"), 1024);
  assert.equal(byteLimit("bye"), 1024);
  assert.equal(byteLimit("pen"), LIVE_LIMITS.penBytes);
  assert.equal(byteLimit("chunk"), LIVE_LIMITS.chunkTextBytes + LIVE_LIMITS.chunkOverheadBytes);
  // A pointer padded with spaces to 1024 bytes is fine, 1025 is not (JSON allows whitespace).
  const p = JSON.stringify(GOOD[6]);
  assert.equal(parseMessage(p + " ".repeat(1024 - p.length)).ok, true);
  assert.deepEqual(parseMessage(p + " ".repeat(1025 - p.length)), { ok: false, why: "too big" });
  // A hello whose name is all 3-byte characters stays under 1 KB at the name limit.
  assert.equal(parseMessage(JSON.stringify({ ...GOOD[4], name: "€".repeat(LIVE_LIMITS.nameChars) })).ok, true);
});

test("text longer than any limit is refused before it is parsed", () => {
  const t = " ".repeat(LIVE_LIMITS.stepBytes + 1) + JSON.stringify(GOOD[5]);
  assert.deepEqual(parseMessage(t), { ok: false, why: "too big" });
});

test("utf8Bytes agrees with TextEncoder on 300 seeded texts, lone surrogates included", () => {
  const r = seededRandom(3);
  for (let i = 0; i < 300; i++) {
    let t = "";
    for (let j = 0, n = Math.floor(r() * 50); j < n; j++) {
      const k = r();
      t += k < 0.5 ? String.fromCharCode(Math.floor(r() * 0x80)) : k < 0.7 ? String.fromCharCode(0x80 + Math.floor(r() * 0x780)) : k < 0.85 ? String.fromCodePoint(0x10000 + Math.floor(r() * 0xfffff)) : k < 0.92 ? String.fromCharCode(0xd800 + Math.floor(r() * 0x800)) : String.fromCharCode(0xe000 + Math.floor(r() * 0x2000));
    }
    assert.equal(utf8Bytes(t), new TextEncoder().encode(t).length, JSON.stringify(t));
  }
});

test("200 seeded mangled messages: parse never throws, and what it accepts encodes back to the same", () => {
  const r = seededRandom(99);
  for (let i = 0; i < 200; i++) {
    const t = JSON.stringify(GOOD[Math.floor(r() * GOOD.length)]);
    const at = Math.floor(r() * t.length);
    const mangled = t.slice(0, at) + String.fromCharCode(32 + Math.floor(r() * 95)) + t.slice(at + (r() < 0.5 ? 1 : 0));
    const p = parseMessage(mangled);
    if (p.ok) assert.deepEqual(JSON.parse(encodeMessage(p.message)), JSON.parse(mangled));
  }
});

// ---- Edges (each makes one check in messages.ts matter) ----

test("the exact reason is given", () => {
  assert.deepEqual(parseMessage("nope"), { ok: false, why: "not JSON" });
  const less: Record<string, unknown> = { ...step };
  delete less.seq;
  assert.deepEqual(roundTrip(less), { ok: false, why: "missing seq" });
  assert.deepEqual(roundTrip({ ...step, extra: 1 }), { ok: false, why: "unknown field extra" });
  assert.deepEqual(roundTrip({ type: "nope" }), { ok: false, why: "unknown type" });
  assert.deepEqual(roundTrip({ ...GOOD[5], user: "x" }), { ok: false, why: "bad user" });
});

test("values of the wrong type are refused, never read as text, and never throw", () => {
  const wrong: [LiveMessage, Record<string, unknown>][] = [
    [step, { type: ["step"] }], [step, { session: [S] }], [step, { base: [H1] }], [step, { label: ["Extrude 1"] }], [step, { kernel: ["k1"] }], [step, { seq: [3] }], [step, { seq: true }],
    [GOOD[4], { kernel: ["k1"] }], [GOOD[4], { name: { length: 3 } }], [step, { diff: [null] }], [step, { diff: [["path", "set"]] }], [step, { diff: [5] }],
  ];
  for (const [m, change] of wrong) {
    const v = { ...m, ...change };
    assert.equal(roundTrip(v).ok, false, JSON.stringify(change));
  }
  assert.equal(roundTrip({ ...step, label: "x" }).ok, true, "a one-letter label is fine");
});

test("limits are inclusive: 32 asking, a 256-part path, a 4096-character key, index 2^31-1, a nested value up to the depth left", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`);
  assert.equal(roundTrip({ ...GOOD[2], holder: null, asks: ids(32) }).ok, true);
  assert.equal(roundTrip({ ...GOOD[2], holder: null, asks: ids(33) }).ok, false);
  assert.equal(roundTrip({ ...step, diff: [{ path: Array.from({ length: 256 }, () => 0), set: 1 }] }).ok, true);
  assert.equal(roundTrip({ ...step, diff: [{ path: ["k".repeat(4096)], set: 1 }] }).ok, true);
  assert.equal(roundTrip({ ...step, diff: [{ path: ["a", 2 ** 31 - 1], set: 1 }] }).ok, true);
  assert.equal(roundTrip({ ...step, diff: [{ path: ["a", 2 ** 31], set: 1 }] }).ok, false);
  // The path and the value share the nesting limit of 256: a 200-part path leaves 56 for the value.
  const nest = (n: number): unknown => (n <= 1 ? [] : [nest(n - 1)]);
  const path = Array.from({ length: 200 }, () => 0);
  assert.equal(roundTrip({ ...step, diff: [{ path, set: nest(56) }] }).ok, true);
  assert.equal(roundTrip({ ...step, diff: [{ path, set: nest(57) }] }).ok, false);
});

test("every kind of JSON value may be set; a too-big number is found anywhere inside", () => {
  const value = { a: null, b: "text", c: true, d: false, e: [1, { f: [null, "x", { g: 2 }] }] };
  assert.equal(roundTrip({ ...step, diff: [{ path: ["v"], set: value }] }).ok, true);
  for (const inner of ['{"a":[1e400]}', '[{"a":1e400}]', '{"a":{"b":{"c":1e400}}}']) {
    const t = JSON.stringify({ ...step, diff: [{ path: ["v"], set: "@" }] }).replace('"@"', inner);
    assert.deepEqual(parseMessage(t), { ok: false, why: "bad value" }, inner);
  }
  // Only encodeMessage can meet a value JSON has no word for: refused, not sent as nothing.
  assert.throws(() => encodeMessage({ ...step, diff: [{ path: ["v"], set: undefined as unknown as null }] }), /bad value/);
  assert.throws(() => encodeMessage({ ...step, diff: [{ path: ["v"], set: { f: () => 1 } as unknown as null }] }), /bad value/);
});

test("ids must be the whole text, not a part of it", () => {
  for (const bad of ["x" + S, S + "x", ` ${S}`, `${S}\n`]) assert.equal(roundTrip({ ...step, session: bad }).ok, false, JSON.stringify(bad));
});

test("encodeMessage sends a step of exactly stepBytes", () => {
  const t = sized(step, LIVE_LIMITS.stepBytes);
  assert.equal(encodeMessage(JSON.parse(t)), t);
});

test("utf8Bytes at the byte-size boundaries, lone and paired surrogates, a high one last", () => {
  for (const t of ["\x7f", "\x80", "߿", "ࠀ", "퟿", "𐀀", "􏿿", "\ud800", "\udbff", "\udc00", "", "a\ud800", "\udc00\ud800x", "\ud800𐀀"])
    assert.equal(utf8Bytes(t), new TextEncoder().encode(t).length, JSON.stringify(t));
});

test("text longer than any limit is refused as too big without being read (even when it isn't JSON)", () => {
  assert.deepEqual(parseMessage("x".repeat(LIVE_LIMITS.stepBytes + 1)), { ok: false, why: "too big" });
  assert.deepEqual(parseMessage("x".repeat(LIVE_LIMITS.stepBytes)), { ok: false, why: "not JSON" });
});

test("nested objects share the nesting limit as lists do", () => {
  const nest = (n: number): unknown => (n <= 1 ? {} : { k: nest(n - 1) });
  const path = Array.from({ length: 200 }, () => 0);
  assert.equal(roundTrip({ ...step, diff: [{ path, set: nest(56) }] }).ok, true);
  assert.equal(roundTrip({ ...step, diff: [{ path, set: nest(57) }] }).ok, false);
});
