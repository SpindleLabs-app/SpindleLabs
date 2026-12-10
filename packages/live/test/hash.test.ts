// sha256 against published vectors and against node:crypto, an independent implementation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sha256, HASH_PATTERN } from "../src/hash.ts";
import { seededRandom } from "../src/transport.ts";

test("FIPS 180-2 vectors: empty text and abc", async () => {
  assert.equal(await sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(await sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await sha256("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
});

test("the text is hashed as UTF-8: é is two bytes, an emoji four", async () => {
  for (const t of ["é", "\u{1F600}", "mm²", "a\nb"]) assert.equal(await sha256(t), createHash("sha256").update(Buffer.from(t, "utf8")).digest("hex"));
  assert.notEqual(await sha256("é"), await sha256("é")); // same look, different bytes, different hash
});

test("200 seeded random texts agree with node:crypto and have the hash shape", async () => {
  const r = seededRandom(7);
  for (let i = 0; i < 200; i++) {
    let t = "";
    const n = Math.floor(r() * 3000);
    for (let j = 0; j < n; j++) t += String.fromCodePoint(r() < 0.9 ? 32 + Math.floor(r() * 95) : 0x80 + Math.floor(r() * 0xd000));
    const h = await sha256(t);
    assert.match(h, HASH_PATTERN);
    assert.equal(h, createHash("sha256").update(t, "utf8").digest("hex"));
  }
});

test("HASH_PATTERN takes only 64 lowercase hex digits", () => {
  assert.ok(HASH_PATTERN.test("a".repeat(64)));
  for (const bad of ["a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), " " + "a".repeat(63), "a".repeat(64) + "\n"]) assert.ok(!HASH_PATTERN.test(bad), bad);
});
