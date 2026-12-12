// Cutting a whole project into chunks: pieces join back exactly, none over the limit, no character split.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cutText, toChunks } from "../src/chunks.ts";
import { readFileSync } from "node:fs";
import { utf8Bytes, parseMessage, encodeMessage, byteLimit } from "../src/messages.ts";
import { LIVE_LIMITS } from "../src/rules.ts";
import { seededRandom } from "../src/transport.ts";

const S = "11111111-2222-4333-8444-555555555555";
const H = "ab".repeat(32);

/** Bytes a text takes written inside a JSON string (what a chunk's text adds to its message), by JSON.stringify itself. */
const written = (t: string) => new TextEncoder().encode(JSON.stringify(t)).length - 2;

test("hand-worked cuts at 6 bytes, sized as written inside the message's JSON", () => {
  assert.deepEqual(cutText("", 6), [""]);
  assert.deepEqual(cutText("abcdef", 6), ["abcdef"]);
  assert.deepEqual(cutText("abcdefg", 6), ["abcdef", "g"]);
  // A quote is written \" (2 bytes): a(1) "(3) b(4) "(6) | c(1).
  assert.deepEqual(cutText('a"b"c', 6), ['a"b"', "c"]);
  // A backslash likewise, and a new line is \n (2): a(1) \(3) \n(5) b(6) | c.
  assert.deepEqual(cutText("a\\\nbc", 6), ["a\\\nb", "c"]);
  // é is 2 bytes: a(1) é(3) b(4) é(6) | c(1).
  assert.deepEqual(cutText("aébéc", 6), ["aébé", "c"]);
  // An emoji is 4 bytes (a surrogate pair), never split: a(1) b(2) 😀(6) | c; abc(3) then 😀 would be 7.
  assert.deepEqual(cutText("ab\u{1F600}c", 6), ["ab\u{1F600}", "c"]);
  assert.deepEqual(cutText("abc\u{1F600}", 6), ["abc", "\u{1F600}"]);
  // A lone surrogate and a control character are written \udXXX and \u00XX: 6 each, a piece alone.
  assert.deepEqual(cutText("\ud800ab", 6), ["\ud800", "ab"]);
  assert.deepEqual(cutText("a\u0001", 6), ["a", "\u0001"]);
  assert.throws(() => cutText("x", 5), /at least one character/);
});

test("300 seeded texts: pieces join to the text, each within the limit, none starts with a low surrogate", () => {
  const r = seededRandom(11);
  for (let i = 0; i < 300; i++) {
    const max = 6 + Math.floor(r() * 60);
    let t = "";
    const n = Math.floor(r() * 400);
    for (let j = 0; j < n; j++) {
      const k = r();
      t += k < 0.5 ? "x" : k < 0.6 ? '"' : k < 0.7 ? "é" : k < 0.85 ? "€" : k < 0.95 ? "\u{1F600}" : k < 0.97 ? "\u0002" : "\udc00";
    }
    const pieces = cutText(t, max);
    assert.equal(pieces.join(""), t);
    for (const p of pieces) assert.ok(written(p) <= max, `${written(p)} > ${max}`);
    const high = (c: number) => c >= 0xd800 && c <= 0xdbff;
    const low = (c: number) => c >= 0xdc00 && c <= 0xdfff;
    for (let k = 0; k + 1 < pieces.length; k++) assert.ok(!(high(pieces[k].charCodeAt(pieces[k].length - 1)) && low(pieces[k + 1].charCodeAt(0))), "a pair was split");
    // Greedy: each piece but the last is full enough that the next character would not have fitted.
    for (let k = 0; k + 1 < pieces.length; k++) {
      const next = pieces[k + 1].codePointAt(0)!;
      assert.ok(written(pieces[k]) + written(String.fromCodePoint(next)) > max || (next >= 0xdc00 && next <= 0xdfff));
    }
  }
});

test("toChunks: numbered pieces of the full limit that pass the message checks", () => {
  const text = "x".repeat(LIVE_LIMITS.chunkTextBytes * 2 + 5);
  const chunks = toChunks(S, 9, text, H);
  assert.deepEqual(chunks.map((c) => [c.part, c.of, c.text.length]), [[0, 3, LIVE_LIMITS.chunkTextBytes], [1, 3, LIVE_LIMITS.chunkTextBytes], [2, 3, 5]]);
  for (const c of chunks) assert.deepEqual(parseMessage(encodeMessage(c)), { ok: true, message: c });
  assert.throws(() => toChunks(S, 1, "y".repeat(LIVE_LIMITS.chunkTextBytes * LIVE_LIMITS.chunksMax + 1), H), /too big/);
  assert.equal(toChunks(S, 1, "y".repeat(LIVE_LIMITS.chunkTextBytes * LIVE_LIMITS.chunksMax), H).length, LIVE_LIMITS.chunksMax);
});

test("toChunks on project text (quotes, backslashes, new lines, control characters): every chunk passes the message checks", () => {
  // Live 12 Dec (Ben's robot arm): a chunk's text is written inside the message's JSON, where a quote or a backslash
  // takes 2 bytes and a control character 6. Pieces cut at 192 KB of plain text came to ~215-220 KB as messages, over
  // the 200 KB limit, so the big change could never be sent. Worked: '"' * 192 KB is 384 KB written, so it needs 2 pieces
  // of 96 KB each (each written as 192 KB plus the quotes around it).
  const quotes = '"'.repeat(LIVE_LIMITS.chunkTextBytes);
  const q = toChunks(S, 3, quotes, H);
  assert.deepEqual(q.map((c) => c.text.length), [LIVE_LIMITS.chunkTextBytes / 2, LIVE_LIMITS.chunkTextBytes / 2]);
  const r = seededRandom(23);
  for (let i = 0; i < 20; i++) {
    let t = "";
    const pick = ['"', "\\", "\n", "\t", "\u0001", "x", "é", "\u{1F600}", "\ud800", "\u2028"];
    while (t.length < LIVE_LIMITS.chunkTextBytes * 2) t += pick[Math.floor(r() * pick.length)];
    const chunks = toChunks(S, 1, t, H);
    assert.equal(chunks.map((c) => c.text).join(""), t);
    for (const c of chunks) assert.deepEqual(parseMessage(encodeMessage(c)), { ok: true, message: c });
  }
});

test("the robot arm example (the design that was stuck): its chunks all pass the message checks, each nearly full", () => {
  const t = readFileSync(new URL("../../../workspaces/design/src/samples/robot-arm.spindle", import.meta.url), "utf8");
  const chunks = toChunks(S, 10, t, H);
  assert.equal(chunks.map((c) => c.text).join(""), t);
  for (const c of chunks) {
    const bytes = utf8Bytes(encodeMessage(c));
    assert.ok(bytes <= byteLimit("chunk"), `${bytes} > ${byteLimit("chunk")}`);
  }
  // Not cut needlessly small: every piece but the last is written within a few bytes of the limit.
  for (const c of chunks.slice(0, -1)) assert.ok(utf8Bytes(JSON.stringify(c.text)) - 2 > LIVE_LIMITS.chunkTextBytes - 8);
});

test("chunksMax covers the largest project a file may be (64 MB)", () => {
  assert.equal(LIVE_LIMITS.chunksMax, Math.ceil((64 * 1024 * 1024) / LIVE_LIMITS.chunkTextBytes));
});

/** A second cut, written plainly: walk the text by code points (for...of keeps a pair together, a lone surrogate alone), sized by JSON.stringify and TextEncoder. */
function plainCut(text: string, max: number): string[] {
  const out: string[] = [];
  let piece = "";
  for (const ch of text) {
    if (written(piece + ch) > max) {
      out.push(piece);
      piece = "";
    }
    piece += ch;
  }
  out.push(piece);
  return out;
}

test("500 seeded texts of characters at every size boundary cut exactly as a plainly written second cut", () => {
  // 1/2 bytes at 0x7f/0x80, 2/3 at 0x7ff/0x800, the surrogate range's edges, pairs, lone highs and lows, a high at the very end;
  // and the characters JSON writes longer: quote, backslash, the short escapes, other control characters, 0x1f/0x20, U+2028.
  const chars = ['"', "\\", "\b", "\t", "\n", "\f", "\r", "\u0000", "\u000b", "\u001f", " ", "\u2028", "\x7f", "\x80", "\u07ff", "\u0800", "\ud7ff", "\ud800\udc00", "\udbff\udfff", "\ud800", "\udbff", "\udc00", "\udfff", "\ue000", "\uffff"];
  const r = seededRandom(17);
  for (let i = 0; i < 500; i++) {
    let t = "";
    for (let j = 0, n = Math.floor(r() * 30); j < n; j++) t += chars[Math.floor(r() * chars.length)];
    if (r() < 0.3) t += "\ud800"; // a high surrogate last
    const max = 6 + Math.floor(r() * 9);
    assert.deepEqual(cutText(t, max), plainCut(t, max), JSON.stringify([t, max]));
  }
});
