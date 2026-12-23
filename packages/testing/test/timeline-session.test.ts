// The timeline session harness (src/timeline-session.ts): seeded sessions
// on the model run as a subject pass and reach every kind of outcome, the
// same seed gives the same session, the comparer's tolerance is checked at
// 0.9× and 1.1×, and every check is shown failing: each planted bug in
// MODEL_FAULTS is caught by the check meant for it. Step 24d runs the same
// sessions on Design's real timeline (journeys/timeline.journey.ts).
//
// Longer runs: FISSION_SEED (decimal) picks one seed, FISSION_TIMELINE_STEPS
// the session length. A failing session prints its seed and its steps cut
// down to a minimal list; save that as test/regressions/timeline/<seed>.json
// ({ "seed": "…", "check": "…", "steps": […] }) so it replays forever.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { MODEL_FAULTS, type ModelFault } from "../src/timeline-model.ts";
import { MODEL_KNOWS } from "../src/landed.ts";
import { close, failureOf, MATCH_REL, modelSubject, randomSession, splitSession, rebuildDiff, runSession, shrinkSession, TimelineFailure, type SessionCounts, type SessionOp, type TimelineSubject } from "../src/timeline-session.ts";

// 24 seeds from 35e2: with Moves drawn too, a reference lost on a built feature first happens at seed 18.
const SEEDS = process.env.FISSION_SEED ? [BigInt(process.env.FISSION_SEED)] : Array.from({ length: 24 }, (_, k) => BigInt(k + 1));
const STEPS = Number(process.env.FISSION_TIMELINE_STEPS ?? 150);

/** Runs a session; on failure, the message carries the seed and the shrunk steps to save. */
async function session(make: () => TimelineSubject, seed: bigint): Promise<SessionCounts> {
  const steps = randomSession(seed, STEPS, MODEL_KNOWS);
  try {
    return await runSession(make(), steps);
  } catch (e) {
    if (!(e instanceof TimelineFailure)) throw e;
    const shrunk = await shrinkSession(make, steps);
    assert.fail(`seed ${seed}: ${e.message}\nminimal steps (save in test/regressions/timeline/${seed}.json):\n${JSON.stringify({ seed: String(seed), check: e.check, steps: shrunk })}`);
  }
}

test("the comparer's tolerance: 0.9 × MATCH_REL apart matches, 1.1 × doesn't, with a floor of 1 mm", () => {
  for (const v of [1000, 123456.75, 1]) {
    assert.equal(close(v, v * (1 + 0.9 * MATCH_REL)), true, `${v}`);
    assert.equal(close(v, v * (1 + 1.1 * MATCH_REL)), false, `${v}`);
  }
  // Below 1 the floor is absolute: 0.9e-6 apart matches at 0.001, 1.1e-6 doesn't.
  assert.equal(close(0.001, 0.001 + 0.9 * MATCH_REL), true);
  assert.equal(close(0.001, 0.001 + 1.1 * MATCH_REL), false);
  assert.equal(close(0, -0.9 * MATCH_REL), true);
});

test("the same seed gives the same steps and the same session", async () => {
  assert.deepEqual(randomSession(7n, 100), randomSession(7n, 100));
  assert.notDeepEqual(randomSession(7n, 100), randomSession(8n, 100));
  assert.deepEqual(await runSession(modelSubject(), randomSession(7n, 100)), await runSession(modelSubject(), randomSession(7n, 100)));
});

test("seeded sessions on the model pass, and reach every kind of outcome", async () => {
  const total: SessionCounts = {};
  for (const seed of SEEDS) for (const [k, v] of Object.entries(await session(() => modelSubject(), seed))) total[k] = (total[k] ?? 0) + v;
  if (process.env.FISSION_SEED) return; // one seed alone needn't reach everything
  const wanted = [
    ...["add-sketch", "add-face-sketch", "add-extrude", "add-preset", "set-size", "move-corner", "delete-curve", "redraw-curve", "delete-item", "reorder", "suppress", "marker", "undo", "redo", "save-open", "hold-ref", "add-move", "set-move", "add-duplicate"].map((o) => `op:${o}`),
    "unchanged:undo",
    "unchanged:redo",
    "refused:before-dependency",
    "refused:after-dependent",
    // 26e: an item built on a suppressed one is greyed (Q3), no longer failed; the owner's rule keeps every lost sketch's
    // extrude built with a warning, so a session (whose extrudes start from closed outlines) never fails one: failing with
    // no kept shape is hand-worked.
    ...["built", "suppressed", "greyed", "rolled-back"].map((s) => `status:${s}`),
    // 26e: sketches on a face following their face, held when it goes, and extrudes of held ones saying their source is lost.
    "plane:followed",
    "plane:plane-lost",
    "source-lost",
    ...["deleted-input", "open-outline", "invalid-outline"].map((c) => `warning:${c}`),
    "ref:kept",
    "ref:missing",
    "ref:missing-on-built-feature",
    // Step 24e: edits that build nothing (suppress, the marker, a lost sketch kept) and edits that build every changed body
    // (the model's own cache builds exactly the changed ones, so never "builds:some").
    "builds:none",
    "builds:most",
    // Step 24f4: a design with nothing built saved and opened, like any other.
    "save-open:nothing-built",
    // 35f1e2: the check needing no model compared sketches whose face did not move.
    "sketch-still:checked",
    // 35f1f2a: a Move of a Combine's result, built.
    "move:combine-result",
    "duplicate:combine-result",
    // SL #506 item 4: a Move moving only some of its bodies, naming the rest.
    "move:partly",
  ];
  const missing = wanted.filter((k) => !total[k]);
  assert.deepEqual(missing, [], `never reached: ${missing.join(", ")}`);
});

/** The check each planted bug must be caught by. */
const CAUGHT_BY: Record<ModelFault, string> = {
  "reorder-past-dependency": "outcome differs from the model",
  "build-suppressed": "the rebuild differs from the model",
  "ignore-marker": "the rebuild differs from the model",
  "reuse-ids": "a new id is already in use",
  "side-names-by-list": "the rebuild differs from the model",
  "stale-extrude-cache": "the rebuild differs from a rebuild from scratch",
  "cascade-delete": "the rebuild differs from the model",
  "keep-redo": "outcome differs from the model",
  "save-drops-suppressed": "save and open changed the rebuild",
  "resolve-falls-back": "a broken reference resolved to another face",
  "edit-leaks": "an edit changed an item that doesn't depend on it",
  "sphere-one-name": "two faces share a name",
  "rebuild-drifts": "rebuilding twice differs",
  "resolve-last-body-only": "a reference was lost",
  "save-stamps": "saving again changed the file",
  "uprights-as-given": "the rebuild differs from the model",
  "cap-edges-swapped": "the rebuild differs from the model",
  "end-edges-named-start": "two edges share a name",
  "lost-sketch-fails": "the rebuild differs from the model",
  "kept-not-forgotten": "the rebuild differs from the model",
  // From 35e2 the first session that catches it (seed 1) saves while a kept extrude shows; the model's own catch, a
  // save while the kept extrude is greyed under a suppressed sketch and so changes nothing shown, is the test after the loop.
  "save-drops-kept": "save and open changed the rebuild",
  "warning-dropped": "the rebuild differs from the model",
  "full-replay": "an edit rebuilt bodies that didn't change",
  "body-kept-by-item": "an edit kept a body whose shape changed",
  "suppress-fails-dependents": "the rebuild differs from the model",
  "greyed-warns": "the rebuild differs from the model",
  "lost-plane-not-held": "the rebuild differs from the model",
  "face-sketch-unbound": "outcome differs from the model",
  "move-shift-then-turn": "the rebuild differs from the model",
  "move-not-held": "the rebuild differs from the model",
  "move-all-or-none": "the rebuild differs from the model",
  "sketch-not-carried": "the rebuild differs from the model",
  // SL #759 item 4: an extrude of a carried face sketch started unmoved, so a sketch on its end cap stayed behind.
  "extrude-base-dropped": "the rebuild differs from the model",
  "move-bodies-kept": "the rebuild differs from the model",
  // SL #506 item 1: a Combine or Move dragged past the Move or Combine that placed or changed its bodies.
  "reorder-past-shaper": "outcome differs from the model",
  // SL #676 item 1: a Copy or a kept tool's Combine dragged past a later item changing the body it works on.
  "reorder-past-reader": "outcome differs from the model",
  // SL #676 item 3: a sketch on a face dragged past a Move of the body its face is on, or that Move past it.
  "reorder-past-face-body": "outcome differs from the model",
  // SL #676 item 2: a Combine put in with the marker rolled back using up a later item's tool.
  "combine-uses-up-later": "outcome differs from the model",
  // Since SL #676 items 2 and 3 refuse some reorders and Combines, the first catch (seed 4) is the kept tool's faces sharing
  // names with the target's; seeds 5 and 6 catch it as a rebuild differing from the model.
  "combine-tool-kept": "two faces share a name",
  "combine-not-held": "the rebuild differs from the model",
  "combine-pieces-dropped": "the rebuild differs from the model",
  // Bug-reports #75 M2-6: caught by the sessions of bodies coming apart (`splitSession`), which the plain ones hardly reach.
  "split-copied-in-half": "the rebuild differs from the model",
  "split-combined-in-half": "the rebuild differs from the model",
  "combine-op-ignored": "outcome differs from the model",
  "combine-refusal-changes": "the rebuild differs from the model",
  // Pieces of one face left untagged carry one name: the subject's own rebuild shows it.
  "combine-tags-dropped": "two faces share a name",
  // The first carrier taken for a split face: from 35e2's Duplicate the sessions' first catch (seed 6) was a held reference
  // sent to the wrong piece; since curved Combine (kernel 0.33.88) the sessions leave cylinder Combines out as unmodelled,
  // and the first catch (seed 64, of 1 to 400) is a reference guessed between pieces; caught by hand in timeline-combine.test.ts too.
  "combine-first-piece": "a reference guessed between pieces",
  "combine-face-moves-with-target": "the rebuild differs from the model",
  // From 35e2's Duplicate the first catch (seed 6) is the untagged edges sharing a name; seed 15's is the model's.
  "combine-edge-tags-dropped": "two edges share a name",
  // 35f1f2a: a Combine's result refused a Move, as before body_move; or moved with its faces' motions left as they were.
  "combine-move-refused": "the rebuild differs from the model",
  "combine-move-frames-kept": "the rebuild differs from the model",
  "combine-copy-refused": "the rebuild differs from the model",
  // Since ball Combines are left out (kernel 0.33.102), seed 4 duplicates a joined body first: the copy's face loses the
  // other role it is also named by, which the rebuild's names show before two faces come to share one (seed 5 still does).
  "combine-copy-roles-merged": "the rebuild differs from the model",
  // 35e2: a copy keeping its source's names shares every one of them with it.
  "duplicate-source-names": "two faces share a name",
  "duplicate-no-body": "the rebuild differs from the model",
};

// SL #676 item 1: a drag past a later item changing a body the dragged one reads is rare in the sessions; 49 is the first seed (of 1 to 600) to catch it.
/** Faults the first 24 seeds don't reach, and the seeds that do (found by searching 1 to 200; search again if the sessions change). */
// SL #676 items 2 and 3 changed the sessions (refused reorders and Combines): 26 is then the first seed to catch "extrude-base-dropped".
const LATE_SEEDS: Partial<Record<ModelFault, bigint[]>> = { "combine-face-moves-with-target": [77n], "reorder-past-reader": [49n], "extrude-base-dropped": [26n], "combine-first-piece": [64n] };

/** The first seed whose session the planted bug fails, and how. */
async function firstFailure(make: () => TimelineSubject, late: readonly bigint[] = [], session = (seed: bigint) => randomSession(seed, 150, MODEL_KNOWS)): Promise<{ seed: bigint; failure: TimelineFailure } | null> {
  // 24 seeds from 35e2: the rarest catches (a reference falling back, a lost plane not held) come at seeds 18 and 19.
  for (const seed of [...Array.from({ length: 24 }, (_, k) => BigInt(k + 1)), ...late]) {
    const failure = await failureOf(make, session(seed));
    if (failure) return { seed, failure };
  }
  return null;
}

test("the model passes its own checks over sessions of bodies coming apart (seeds 1 to 24)", async () => {
  for (let seed = 1n; seed <= 24n; seed++) assert.equal((await failureOf(() => modelSubject(), splitSession(seed, 40)))?.message, undefined, `seed ${seed}`);
});

for (const fault of MODEL_FAULTS)
  test(`planted bug "${fault}" is caught: ${CAUGHT_BY[fault]}`, async () => {
    const found = await firstFailure(() => modelSubject([fault]), LATE_SEEDS[fault], fault.startsWith("split-") ? (seed) => splitSession(seed, 40) : undefined);
    assert.ok(found, `no session caught ${fault}`);
    assert.equal(found.failure.check, CAUGHT_BY[fault], found.failure.message);
  });

// Seed 3 until 35 and 36 landed (11-06): Design's sessions then make Combines, so the sessions changed (65 then); with Duplicate's
// add-duplicate drawn too (35e2m) they changed again: 9 is the first seed (of 1 to 400) whose session the model catches this way,
// every one before it caught on save and open first.
test("dropped kept shapes are caught by the model too, when the save changes nothing shown (seed 9)", async () => {
  assert.equal((await failureOf(() => modelSubject(["save-drops-kept"]), randomSession(9n, 150)))?.check, "the rebuild differs from the model");
});

test("without a rebuild from scratch, a stale cache is still caught by the model", async () => {
  const make = (): TimelineSubject => {
    const { rebuildFromScratch: _, ...rest } = modelSubject(["stale-extrude-cache"]);
    return rest;
  };
  assert.equal((await firstFailure(make))?.failure.check, "the rebuild differs from the model");
});

test("a failing session shrinks to a list no single step can be dropped from", async () => {
  for (const fault of ["keep-redo", "cascade-delete"] as const) {
    const make = () => modelSubject([fault]);
    const found = await firstFailure(make);
    assert.ok(found);
    const steps = randomSession(found.seed, 150, MODEL_KNOWS);
    const shrunk = await shrinkSession(make, steps);
    assert.ok(shrunk.length <= found.failure.step + 1);
    assert.equal((await failureOf(make, shrunk))?.check, CAUGHT_BY[fault]);
    for (let k = 0; k < shrunk.length; k++) assert.notEqual((await failureOf(make, [...shrunk.slice(0, k), ...shrunk.slice(k + 1)]))?.check, CAUGHT_BY[fault], `step ${k} of ${fault}'s list can go`);
    // And the shrunk list still passes on the model itself.
    await assert.doesNotReject(() => runSession(modelSubject(), shrunk));
  }
});

const REGRESSIONS = new URL("./regressions/timeline/", import.meta.url);
test("saved timeline regressions replay", { skip: !existsSync(REGRESSIONS) && "none saved yet" }, async () => {
  for (const file of readdirSync(REGRESSIONS).filter((f) => f.endsWith(".json"))) {
    const saved: { seed: string; check: string; steps: SessionOp[] } = JSON.parse(readFileSync(new URL(file, REGRESSIONS), "utf8"));
    await assert.doesNotReject(() => runSession(modelSubject(), saved.steps), file);
  }
});

// bug-reports #21 (nightly timeline fuzzing, seed 15267233024303234807): a box's back+bottom edge cut in two by a kept
// tool's notch, both pieces named alike (rule 5 tells them apart only by their ends, which the model's names leave out).
// The comparer matched such twins by sorting on raw centroid x then y: Design measures on the display mesh, so x read
// 24.99999999999999 for one twin and 24.9999999999999945 for the other, the model's both 25, and the y order lost.
test("rebuildDiff matches faces and edges carrying one name by where they are, not by rounding in x", () => {
  const back = { feature: "feature-14", role: "back" } as const;
  const bottom = { feature: "feature-14", role: "bottom" } as const;
  const name = { feature: "feature-14", faces: [back, bottom] as [typeof back, typeof bottom], ordered: false };
  const body = (edges: { length: number; centroid: [number, number, number] }[]) => ({
    volume: 1000,
    faces: [
      { name: back, area: 10, centroid: [25, 8.5, 18.5] as [number, number, number] },
      { name: bottom, area: 20, centroid: [2.5, 8.5, 0] as [number, number, number] },
    ],
    edges: edges.map((e) => ({ name, ...e })),
  });
  const of = (b: ReturnType<typeof body>) => ({ order: ["feature-14"], results: { "feature-14": { status: "built" as const, body: b } } });
  // The model: exact. Design: the long twin's x a hair below the short one's (as measured), both well within MATCH_REL.
  const model = of(body([{ length: 21, centroid: [25, 17.5, 0] }, { length: 11, centroid: [25, -5.5, 0] }]));
  const design = of(body([{ length: 21, centroid: [24.99999999999999, 17.5, 0] }, { length: 11, centroid: [24.9999999999999945, -5.5, 0] }]));
  assert.equal(rebuildDiff(design, model), null);
  assert.equal(rebuildDiff(model, design), null);
  // Listed the other way round: the same.
  const listed = of(body([{ length: 11, centroid: [24.9999999999999945, -5.5, 0] }, { length: 21, centroid: [24.99999999999999, 17.5, 0] }]));
  assert.equal(rebuildDiff(listed, model), null);
  // Really swapped (the long twin where the short one is): still a difference, named.
  const swapped = of(body([{ length: 11, centroid: [25, 17.5, 0] }, { length: 21, centroid: [25, -5.5, 0] }]));
  assert.equal(rebuildDiff(swapped, model), "feature-14: feature-14/back+bottom length 11 vs 21, centroid (25, 17.5, 0) vs (25, 17.5, 0)");
  // Both twins differ, the second in length alone (it pairs first, at distance 0), the first moved off 0.5 in y: the
  // difference named is the first's, in the order the body lists them, whatever order they were paired in.
  const both = of(body([{ length: 21, centroid: [25, 18, 0] }, { length: 12, centroid: [25, -5.5, 0] }]));
  assert.equal(rebuildDiff(both, model), "feature-14: feature-14/back+bottom length 21 vs 21, centroid (25, 18, 0) vs (25, 17.5, 0)");
  // One twin moved off by more than MATCH_REL: a difference.
  const off = of(body([{ length: 21, centroid: [25, 17.5 + 1e-4, 0] }, { length: 11, centroid: [25, -5.5, 0] }]));
  assert.notEqual(rebuildDiff(off, model), null);
  // Twins at one centroid (two round edges about one axis at one height): told apart by length, in either order.
  const rings = (ls: [number, number]) => of(body(ls.map((length) => ({ length, centroid: [3, 4, 0] as [number, number, number] }))));
  assert.equal(rebuildDiff(rings([10, 20]), rings([20, 10])), null);
  assert.equal(rebuildDiff(rings([20, 10]), rings([10, 20])), null);
  assert.notEqual(rebuildDiff(rings([10, 30]), rings([20, 10])), null);
  // Twin faces too: two pieces of the bottom, x a hair apart the wrong way, y telling them apart.
  const twins = (xs: [number, number]) => of({ ...body([]), faces: [
    { name: bottom, area: 30, centroid: [xs[0], 20, 0] as [number, number, number] },
    { name: bottom, area: 5, centroid: [xs[1], -3, 0] as [number, number, number] },
  ] });
  assert.equal(rebuildDiff(twins([0, 1e-15]), twins([0, 0])), null);
  assert.notEqual(rebuildDiff(twins([0, 1e-15]), of({ ...body([]), faces: [
    { name: bottom, area: 5, centroid: [0, 20, 0] as [number, number, number] },
    { name: bottom, area: 30, centroid: [0, -3, 0] as [number, number, number] },
  ] })), null);
});
