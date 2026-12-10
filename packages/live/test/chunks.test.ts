// Cutting a whole project into chunks: pieces join back exactly, none over the limit, no character split.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cutText, toChunks } from "../src/chunks.ts";
import { utf8Bytes, parseMessage, encodeMessage } from "../src/messages.ts";
import { LIVE_LIMITS } from "../src/rules.ts";
import { seededRandom } from "../src/transport.ts";

const S = "11111111-2222-4333-8444-555555555555";
const H = "ab".repeat(32);

test("hand-worked cuts at 4 bytes", () => {
  assert.deepEqual(cutText("", 4), [""]);
  assert.deepEqual(cutText("abcd", 4), ["abcd"]);
  assert.deepEqual(cutText("abcde", 4), ["abcd", "e"]);
  // é is 2 bytes: "aé" is 3, "aéb" 4, then "é" can't join "aébc"... worked: a(1) é(3) b(4) | é(2) c(3)
  assert.deepEqual(cutText("aébéc", 4), ["aéb", "éc"]);
  // An emoji is 4 bytes (a surrogate pair): it never splits, and it fills a piece alone.
  assert.deepEqual(cutText("a\u{1F600}b", 4), ["a", "\u{1F600}", "b"]);
  // A lone surrogate counts 3 (written as U+FFFD).
  assert.deepEqual(cutText("\ud800ab", 4), ["\ud800a", "b"]);
  assert.throws(() => cutText("x", 3), /at least one character/);
});

test("300 seeded texts: pieces join to the text, each within the limit, none starts with a low surrogate", () => {
  const r = seededRandom(11);
  for (let i = 0; i < 300; i++) {
    const max = 4 + Math.floor(r() * 60);
    let t = "";
    const n = Math.floor(r() * 400);
    for (let j = 0; j < n; j++) {
      const k = r();
      t += k < 0.6 ? "x" : k < 0.75 ? "é" : k < 0.9 ? "€" : k < 0.98 ? "\u{1F600}" : "\udc00";
    }
    const pieces = cutText(t, max);
    assert.equal(pieces.join(""), t);
    for (const p of pieces) assert.ok(utf8Bytes(p) <= max, `${utf8Bytes(p)} > ${max}`);
    const high = (c: number) => c >= 0xd800 && c <= 0xdbff;
    const low = (c: number) => c >= 0xdc00 && c <= 0xdfff;
    for (let k = 0; k + 1 < pieces.length; k++) assert.ok(!(high(pieces[k].charCodeAt(pieces[k].length - 1)) && low(pieces[k + 1].charCodeAt(0))), "a pair was split");
    // Greedy: each piece but the last is full enough that the next character would not have fitted.
    for (let k = 0; k + 1 < pieces.length; k++) {
      const next = pieces[k + 1].codePointAt(0)!;
      assert.ok(utf8Bytes(pieces[k]) + utf8Bytes(String.fromCodePoint(next)) > max || (next >= 0xdc00 && next <= 0xdfff));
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

test("chunksMax covers the largest project a file may be (64 MB)", () => {
  assert.equal(LIVE_LIMITS.chunksMax, Math.ceil((64 * 1024 * 1024) / LIVE_LIMITS.chunkTextBytes));
});

/** A second cut, written plainly: walk the text by code points (for...of keeps a pair together, a lone surrogate alone), sized by TextEncoder. */
function plainCut(text: string, max: number): string[] {
  const out: string[] = [];
  let piece = "";
  for (const ch of text) {
    if (new TextEncoder().encode(piece + ch).length > max) {
      out.push(piece);
      piece = "";
    }
    piece += ch;
  }
  out.push(piece);
  return out;
}

test("500 seeded texts of characters at every size boundary cut exactly as a plainly written second cut", () => {
  // 1/2 bytes at 0x7f/0x80, 2/3 at 0x7ff/0x800, the surrogate range's edges, pairs, lone highs and lows, a high at the very end.
  const chars = ["\x7f", "\x80", "\u07ff", "\u0800", "\ud7ff", "\ud800\udc00", "\udbff\udfff", "\ud800", "\udbff", "\udc00", "\udfff", "\ue000", "\uffff"];
  const r = seededRandom(17);
  for (let i = 0; i < 500; i++) {
    let t = "";
    for (let j = 0, n = Math.floor(r() * 30); j < n; j++) t += chars[Math.floor(r() * chars.length)];
    if (r() < 0.3) t += "\ud800"; // a high surrogate last
    const max = 4 + Math.floor(r() * 9);
    assert.deepEqual(cutText(t, max), plainCut(t, max), JSON.stringify([t, max]));
  }
});
