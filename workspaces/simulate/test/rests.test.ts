// A part that only rests on what holds it (bug-reports #40): TestLab clamps every held face, so no situation offers a
// resting shelf, and a study that could be one (an old one set up that way too) says its answer isn't for that.
import { test } from "node:test";
import assert from "node:assert/strict";
import { couldRest, REST_WORDS } from "../src/results.ts";
import { SITUATIONS } from "../src/situations.ts";
import { SUGGESTS } from "./shape-words.ts";
import type { HeldFace, Load } from "../src/study.ts";

const face = (label: string) => ({ ref: { kind: "face", id: label }, label }) as unknown as HeldFace;
const load = (direction: Load["direction"], unit: Load["unit"] = "kg") => ({ direction, unit });
const [left, right, back, bottom] = ["Left face", "Right face", "Back face", "Bottom face"].map(face);

test("no situation says a part rests on supports", () => {
  for (const s of SITUATIONS.filter((x) => x.kind === "static")) assert.doesNotMatch([s.name, s.about, ...s.steps.map((t) => t.ask)].join(" "), /resting on supports|rests on at its ends/i, s.id);
});

test("the shelf as the old situation set it up says so, and so does a plate held by its bottom; a bracket, a handle or no load doesn't", () => {
  assert.equal(couldRest({ held: [left, right], loads: [load("down")] }), true, "the shelf's two ends, 10 kg down");
  assert.equal(couldRest({ held: [left, right], loads: [load("into")] }), true, "pushed square into its top");
  assert.equal(couldRest({ held: [left, right], loads: [load("into", "kPa")] }), true, "a pressure");
  assert.equal(couldRest({ held: [bottom], loads: [load("down")] }), true, "the underside clamped whole");
  assert.equal(couldRest({ held: [back], loads: [load("down")] }), false, "one face screwed to a wall");
  assert.equal(couldRest({ held: [left, right], loads: [load("up", "N")] }), false, "pulled up, it can't be resting");
  // A weight falls whichever way the part was drawn ("Which way is down when it's in use?"): a shelf drawn on its side.
  for (const way of ["-y", "+x", "up"] as const) for (const unit of ["kg", "lb"] as const) assert.equal(couldRest({ held: [left, right], loads: [load(way, unit)] }), true, `${unit} falling ${way}`);
  assert.equal(couldRest({ held: [left, right], loads: [load("-y", "N")] }), false, "a push sideways");
  assert.equal(couldRest({ held: [bottom], loads: [load("-y")] }), false, "a weight falling along the held bottom doesn't rest on it");
  assert.equal(couldRest({ held: [left, right], loads: [] }), false);
  assert.equal(couldRest({ held: [], loads: [load("down")] }), false);
});

test("patent rule: the words suggest no change of shape", () => assert.doesNotMatch(REST_WORDS, SUGGESTS));
