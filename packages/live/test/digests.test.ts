import { test } from "node:test";
import assert from "node:assert/strict";
import { slowed } from "./digests.ts";
import { settle } from "./link-script.ts";

test("letting things land waits for a SHA-256 that takes longer than its turns, and for the one that starts after it", async () => {
  // Digests of 60 ms each, one after the other: 120 ms in all, against 5 turns with nothing under way (well under 1 ms).
  let landed = 0;
  slowed(60);
  void (async () => {
    for (let i = 0; i < 2; i++) landed += (await crypto.subtle.digest("SHA-256", new Uint8Array(1))).byteLength;
  })();
  await settle();
  slowed(0);
  assert.equal(landed, 64, "two digests of 32 bytes");
});
