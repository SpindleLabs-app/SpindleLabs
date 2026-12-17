// F1c1 (FT5): seeded fuzz of the MP4 reader. Cut and changed copies of every
// MP4 fixture and of hand-built files must give a VideoError or a result that
// holds together, never another exception, and never take long.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesSource, MAX_SAMPLES, readMp4, type Mp4File } from "../src/mp4/index.ts";
import { VideoError } from "../src/errors.ts";
import { buildMp4, find, mulberry32 } from "./mp4-build.ts";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
const errorsSource = readFileSync(fileURLToPath(new URL("../src/errors.ts", import.meta.url)), "utf8");
const KNOWN_CODES = new Set([...errorsSource.matchAll(/\| "([a-z0-9-]+)"/g)].map((m) => m[1]));

/** What any result must satisfy, whatever the file. */
function holdsTogether(m: Mp4File, fileSize: number): void {
  assert.ok(m.movieTimescale > 0);
  for (const t of m.tracks) {
    const s = t.samples;
    assert.ok(t.timescale > 0);
    assert.ok(s.count <= MAX_SAMPLES);
    for (const a of [s.dts, s.ctsOffset, s.duration, s.offset, s.size, s.key, s.shown]) assert.equal(a.length, s.count);
    assert.ok(Number.isSafeInteger(t.shift));
    for (let k = 0; k < s.count; k++) {
      assert.ok(Number.isSafeInteger(s.dts[k]) && s.dts[k] >= 0);
      // Decode times follow the durations; a fragment's tfdt may leave a gap, never go back.
      if (k > 0) assert.ok(m.fragmented ? s.dts[k] >= s.dts[k - 1] + s.duration[k - 1] : s.dts[k] === s.dts[k - 1] + s.duration[k - 1]);
      assert.ok(Number.isSafeInteger(s.offset[k]) && s.offset[k] >= 0 && s.offset[k] + s.size[k] <= fileSize);
      const cts = s.dts[k] + s.ctsOffset[k];
      assert.ok(Number.isSafeInteger(cts + s.duration[k]) && Number.isSafeInteger(cts + t.shift));
      assert.equal(s.shown[k], cts < t.shownTo && (cts >= t.shownFrom || cts + s.duration[k] > t.shownFrom) ? 1 : 0);
    }
  }
}

const LIMIT_MS = 250;

async function check(bytes: Uint8Array, what: string): Promise<"ok" | "refused"> {
  const start = performance.now();
  let outcome: "ok" | "refused";
  try {
    holdsTogether(await readMp4(bytesSource(bytes)), bytes.length);
    outcome = "ok";
  } catch (e) {
    if (!(e instanceof VideoError)) throw new Error(`${what}: not a VideoError: ${(e as Error)?.stack ?? e}`);
    assert.ok(KNOWN_CODES.has(e.code), `${what}: unknown code ${e.code}`);
    assert.ok(e.message.length > 0 && !/undefined|NaN|\[object/.test(e.message), `${what}: message "${e.message}"`);
    outcome = "refused";
  }
  const ms = performance.now() - start;
  assert.ok(ms < LIMIT_MS, `${what}: took ${ms.toFixed(0)} ms`);
  return outcome;
}

function inputs(): [string, Uint8Array][] {
  const list: [string, Uint8Array][] = readdirSync(fixtures).filter((f) => f.endsWith(".mp4")).map((f) => [f, new Uint8Array(readFileSync(join(fixtures, f)))]); // a copy: a Buffer's slice() shares its bytes
  list.push(["built", buildMp4({ tracks: [{ stts: [[3, 100]], ctts: [[3, 50]], stss: [1], sizes: [5, 6, 7], stsc: [[1, 2, 1]], edits: [[2, -1, 0x10000], [200, 100, 0x10000]], co64: true }, { handler: "soun", stts: [[4, 1024]], sizes: [4, 4, 4, 4], stz2: 8, stsc: [[1, 1, 1]] }] })]);
  return list;
}

test("seeded fuzz (2027): 4,000 cut, bit-flipped and overwritten files give a VideoError or a result that holds together, each in under 250 ms", async () => {
  const rand = mulberry32(2027);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const SPECIAL = [0, 1, 2, 7, 8, 9, 0x7fffffff, 0x80000000, 0xffffffff, 0x10000, 1 << 24];
  const tally = { ok: 0, refused: 0 };
  for (const [name, original] of inputs()) {
    const moov = find(original, "moov");
    for (let n = 0; n < 500; n++) {
      const bytes = original.slice();
      // Most changes land in the movie box, where the reader looks.
      const where = () => (rand() < 0.85 ? int(moov, original.length - 1) : int(0, original.length - 1));
      const op = int(0, 3);
      let out = bytes;
      if (op === 0) {
        out = bytes.subarray(0, where());
      } else if (op === 1) {
        for (let f = int(1, 8); f > 0; f--) bytes[where()] ^= 1 << int(0, 7);
      } else if (op === 2) {
        const at = Math.min(where(), bytes.length - 4);
        new DataView(bytes.buffer).setUint32(at, SPECIAL[int(0, SPECIAL.length - 1)]);
      } else {
        // A 32-bit field at a word boundary in the moov set to a random value.
        const at = Math.min(moov + 4 * int(0, (original.length - moov) / 4 - 1), bytes.length - 4);
        new DataView(bytes.buffer).setUint32(at, int(0, 0xffffffff));
      }
      tally[await check(out, `${name} case ${n} op ${op}`)]++;
    }
  }
  // Both outcomes happen: the fuzz reaches past the first refusal.
  assert.ok(tally.ok > 200 && tally.refused > 1000, JSON.stringify(tally));
});

test("every cut of the hand-built file, at every length, gives a VideoError or holds together", async () => {
  const [, built] = inputs().at(-1)!;
  for (let len = 0; len <= built.length; len++) await check(built.subarray(0, len), `cut at ${len}`);
});
