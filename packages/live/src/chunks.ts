// A whole project text cut into chunk messages for a full sync (or a change
// too big for one step), and back. Each piece is at most chunkTextBytes of
// UTF-8 and never splits a character (a surrogate pair stays together), so
// the pieces joined are exactly the text, and its SHA-256 is the `hash` every
// chunk carries (viewer.ts checks it after loading).

import type { ChunkMessage } from "./messages.ts";
import { LIVE_LIMITS } from "./rules.ts";

/** Cuts `text` into pieces of at most `maxBytes` UTF-8 bytes each, never inside a character. Empty text is one empty piece. */
export function cutText(text: string, maxBytes: number = LIVE_LIMITS.chunkTextBytes): string[] {
  if (maxBytes < 4) throw new Error("a chunk must hold at least one character (4 bytes)");
  const pieces: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < text.length; ) {
    const c = text.charCodeAt(i);
    // (Past the end charCodeAt is NaN, and NaN & 0xfc00 is 0: a high surrogate last is alone.)
    const pair = c >= 0xd800 && c <= 0xdbff && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
    const width = pair ? 2 : 1;
    const size = c < 0x80 ? 1 : c < 0x800 ? 2 : pair ? 4 : 3;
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

