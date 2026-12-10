// 500 seeded live sessions over a lossy, repeating, reordering, dropping network: every viewer ends with exactly
// the holder's project text (same SHA-256), having asked for the whole project only when it had to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../src/transport.ts";
import { runSession } from "./sim.ts";

const SEEDS = Number(process.env.LIVE_SEEDS ?? 500);

test(`${SEEDS} seeded sessions of 50 to 200 steps: every viewer ends byte-identical to the holder`, async () => {
  const totals = { fullSyncs: 0, catchUps: 0, bigSteps: 0, corrupted: 0, clean: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = seededRandom(seed * 7919);
    const clean = seed % 10 === 0; // one in ten: a perfect network, to check nothing extra is asked
    const o = {
      seed,
      steps: 50 + Math.floor(r() * 151),
      viewers: 1 + Math.floor(r() * 3),
      loss: clean ? 0 : r() * 0.3,
      duplicate: clean ? 0 : r() * 0.2,
      maxDelayMs: clean ? 1 : 1 + Math.floor(r() * 400),
      corrupt: clean ? 0 : r() < 0.3 ? 0.02 : 0,
      big: seed % 9 === 0 ? 0.03 : 0,
      dropChance: clean ? 0 : r() < 0.3 ? 0.002 : 0,
    };
    const rep = await runSession(o, r);
    assert.ok(rep.converged, `seed ${seed}: ${rep.why} ${JSON.stringify(o)}`);
    assert.equal(rep.refused, 0, `seed ${seed}: a message failed its own checks`);
    if (clean) {
      // A perfect network: only the late joiners' first full project, no catch-ups, no corruption.
      assert.ok(rep.fullSyncs <= o.viewers - 1, `seed ${seed}: ${rep.fullSyncs} full syncs on a clean network`);
      totals.clean++;
    }
    totals.fullSyncs += rep.fullSyncs;
    totals.catchUps += rep.catchUps;
    totals.bigSteps += rep.bigSteps;
    totals.corrupted += rep.corrupted;
  }
  // Every path was taken many times.
  if (SEEDS >= 100) {
    assert.ok(totals.catchUps > 1000, `catch-ups ${totals.catchUps}`);
    assert.ok(totals.fullSyncs > 300, `full syncs ${totals.fullSyncs}`);
    assert.ok(totals.bigSteps > 20, `big steps ${totals.bigSteps}`);
    assert.ok(totals.corrupted > 20, `corrupted applies ${totals.corrupted}`);
  }
  console.log(`# live sessions: ${JSON.stringify(totals)}`);
});
