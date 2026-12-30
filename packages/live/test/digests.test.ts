import { test } from "node:test";
import assert from "node:assert/strict";
import { settleTimers, slowed } from "./digests.ts";
import { settle } from "./link-script.ts";

const turn = () => new Promise<void>((r) => setImmediate(r));

for (const [name, lands] of [["link's", settle], ["design's", settleTimers]] as const)
  test(`the ${name} settle waits for a SHA-256 later than all its turns, the one after it, and what that one starts`, async () => {
    let landed = 0;
    slowed(60); // against 5 turns of well under 1 ms, or 12 of about 1 ms: all over before the first answer
    try {
      void (async () => {
        for (let i = 0; i < 2; i++) landed += (await crypto.subtle.digest("SHA-256", new Uint8Array(1))).byteLength;
      })();
      await lands();
    } finally {
      slowed(0);
    }
    assert.equal(landed, 64, "two digests of 32 bytes");
  });

test("the turns start over after a SHA-256: 3 used up before it don't count for what it starts", async () => {
  // 5 turns with none under way are asked for. 3 pass, a digest goes out, and its answer needs 4 more: 3 + 4 > 5, so
  // turns carried on from the 3 would end too early.
  let landed = false;
  void (async () => {
    for (let i = 0; i < 3; i++) await turn();
    await crypto.subtle.digest("SHA-256", new Uint8Array(1));
    for (let i = 0; i < 4; i++) await turn();
    landed = true;
  })();
  await settle();
  assert.equal(landed, true);
});
