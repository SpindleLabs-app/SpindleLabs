// A whole project text cut into chunk messages for a full sync (or a change
// too big for one step), and back. Each piece takes at most chunkTextBytes
// as it is written inside the chunk message's JSON (a quote or backslash is 2
// bytes there, a control character or lone surrogate 6: live, 12 Dec, the
// robot arm's pieces cut by plain size came to ~220 KB as messages, over the
// 200 KB limit, and the big change was never sent). A piece never splits a
// character (a surrogate pair stays together), so the pieces joined are
// exactly the text, and its SHA-256 is the `hash` every chunk carries
// (viewer.ts checks it after loading).

import type { ChunkMessage } from "./messages.ts";
import { LIVE_LIMITS } from "./rules.ts";

/**
 * Bytes one UTF-16 unit (or a pair, counted at its high half) takes written inside a JSON string by JSON.stringify,
 * in UTF-8: `"` and `\\` and the five short escapes 2, other control characters 6 (\u00XX), a lone surrogate 6
 * (\udXXX), a pair 4, then 1, 2 or 3 by code point. U+2028 and U+2029 are written as they are (3).
 */
function writtenSize(c: number, pair: boolean): number {
  if (c === 0x22 || c === 0x5c) return 2;
  if (c < 0x20) return c === 0x08 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d ? 2 : 6;
  if (c < 0x80) return 1;
  if (c < 0x800) return 2;
  if (pair) return 4;
  if (c >= 0xd800 && c <= 0xdfff) return 6;
  return 3;
}

/** Cuts `text` into pieces each taking at most `maxBytes` written inside a JSON string, never inside a character. Empty text is one empty piece. */
export function cutText(text: string, maxBytes: number = LIVE_LIMITS.chunkTextBytes): string[] {
  if (maxBytes < 6) throw new Error("a chunk must hold at least one character (6 bytes)");
  const pieces: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < text.length; ) {
    const c = text.charCodeAt(i);
    // (Past the end charCodeAt is NaN, and NaN & 0xfc00 is 0: a high surrogate last is alone.)
    const pair = c >= 0xd800 && c <= 0xdbff && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
    const width = pair ? 2 : 1;
    const size = writtenSize(c, pair);
    if (bytes + size > maxBytes) {
      pieces.push(text.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += size;
    i += width;
  }
  pieces.push(text.slice(start));
  return pieces;
}

/** The chunk messages for `text` (SHA-256 `hash`) as it stood after step `seq`. Throws when the text needs more than chunksMax pieces. */
export function toChunks(session: string, seq: number, text: string, hash: string): ChunkMessage[] {
  const pieces = cutText(text);
  if (pieces.length > LIVE_LIMITS.chunksMax) throw new Error("this design is too big to send live");
  return pieces.map((piece, part) => ({ type: "chunk", session, seq, part, of: pieces.length, hash, text: piece }));
}

