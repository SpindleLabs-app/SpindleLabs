// Bodies coming apart (bug-reports #75 M2-6) in Design's timeline on the
// real kernel against the model, over seeded sessions aimed at it
// (`splitSession`): a groove slid right through a body and back, with
// Copies, Combines and Moves after it, undone, reopened, switched off and
// rolled back. The two answers are worked out apart: Design's by the kernel
// (rebuild.ts), the model's in whole blocks (timeline-model.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { failureOf, splitSession } from "../src/timeline-session.ts";
import { designSubject, edgeMatches } from "../src/timeline-design.ts";
import { kernel } from "./design-app.ts";

const [FROM, COUNT] = (process.env.SPLIT_SEEDS ?? "1,16").split(",").map(Number);

for (let seed = FROM; seed < FROM + COUNT; seed++)
  test(`a session of bodies coming apart, seed ${seed}`, async () => {
    const subject = designSubject(kernel, []);
    try {
      const failure = await failureOf(() => subject, splitSession(BigInt(seed), 40), edgeMatches);
      assert.equal(failure, null, failure?.message);
    } finally {
      await subject.dispose();
    }
  });
