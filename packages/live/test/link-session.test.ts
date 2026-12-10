// Seeded whole sessions through the real link and follower on the fake server: every viewer ends byte-identical to
// the holder, every piece is kept exactly once, nothing is refused, and every hard path was taken many times.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../src/transport.ts";
import { runLinkSession } from "./link-sim.ts";

const SEEDS = Number(process.env.LIVE_SEEDS ?? 300);

test(`${SEEDS} seeded sessions over the link: viewers end byte-identical, each piece kept once`, async () => {
  const totals: Record<string, number> = {};
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = seededRandom(seed * 104_729);
    const clean = seed % 10 === 0;
    const o = {
      seed,
      steps: 20 + Math.floor(r() * 61),
      viewers: 1 + Math.floor(r() * 3),
      loss: clean ? 0 : r() * 0.15,
      duplicate: clean ? 0 : r() * 0.1,
      maxDelayMs: clean ? 1 : 1 + Math.floor(r() * 300),
      big: seed % 7 === 0 ? 0.05 : 0,
      dropChance: clean ? 0 : r() < 0.4 ? 0.002 : 0,
      kickChance: clean ? 0 : r() < 0.3 ? 0.001 : 0,
      server: {
        envelopeBytes: r() < 0.5 ? 1_500 : 245_760,
        answerBytes: r() < 0.5 ? 3_000 : 2_097_152,
        bytesBeforeSync: r() < 0.5 ? (seed % 7 === 0 ? 600_000 : 25_000) : 20_971_520,
        perSecond: r() < 0.5 ? 4 : 10,
      },
    };
    const rep = await runLinkSession(o, r);
    assert.ok(rep.converged, `seed ${seed}: ${rep.why} ${JSON.stringify(o)} ${JSON.stringify(rep.counts)}`);
    assert.equal(rep.counts.viewerRefused, 0, `seed ${seed}: a piece failed its own checks`);
    if (clean) assert.equal(rep.counts.fullSyncs, o.viewers, `seed ${seed}: a clean network loads the design once per viewer`);
    for (const [k, n] of Object.entries(rep.counts)) totals[k] = (totals[k] ?? 0) + n;
  }
  if (SEEDS >= 100) {
    for (const k of ["busy", "syncNeeded", "fetchEnvelopes", "lostAnswers", "catchUps", "looks"]) assert.ok(totals[k] > 20, `${k}: ${totals[k]}`);
  }
  console.log(`# link sessions: ${JSON.stringify(totals)}`);
});
