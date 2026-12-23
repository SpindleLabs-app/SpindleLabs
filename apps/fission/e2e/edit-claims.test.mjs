// What the public texts say can be edited is what a visitor with no switch can edit (public-claims.mjs `everyStepClaims`):
// no text says every step can be, and each that counts the robot arm's editable steps gives its file's own number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { everyStepClaims, openSteps, restFollowsClaims } from "./public-claims.mjs";

const read = (f) => readFileSync(new URL(`../../../${f}`, import.meta.url), "utf8");
const ARM = read("workspaces/design/src/samples/robot-arm.spindle");
const GUIDE = "packages/viewport/src/guide/chapters.ts";
const TEXTS = ["README.md", "apps/fission/public/llms.txt", "apps/fission/index.html"];

/** The counts a text gives of the arm's steps that can be changed ("226 sketches, extrudes and moves"). */
const counts = (text) => [...text.matchAll(/(\d+) sketches, extrudes and moves/g)].map((m) => Number(m[1]));

test("worked by hand: 226 of the robot arm's 272 steps can be changed by anyone", () => {
  // Counted from the file on 2026-12-23: 77 sketches + 77 extrudes + 72 moves = 226; the other 46 are 26 joins and
  // 11 patterns (Edit greyed while their switches hold) and 9 copies (nothing of their own to edit): 226 + 46 = 272.
  assert.equal(openSteps(ARM), 226);
});

for (const file of TEXTS)
  test(`${file} says what anyone can edit, with the arm's own count`, () => {
    const text = read(file);
    assert.deepEqual(everyStepClaims(text), []);
    const said = counts(text);
    assert.ok(said.length > 0, "the arm's editable steps are counted");
    for (const n of said) assert.equal(n, openSteps(ARM));
  });

test("the rule finds each way it was said, and leaves true sentences alone", () => {
  for (const wrong of [
    "Every step stays editable: change a sketch",
    "91 bodies from 272 steps, and every one stays editable",
    "a timeline where any step can be edited and everything after it rebuilds",
    "91 bodies built from 272 editable timeline steps",
    "go back and change any step, and the rest of the design follows",
    "a timeline of every step that can be edited later",
  ]) assert.equal(everyStepClaims(wrong).length, 1, wrong);
  for (const right of [
    "91 bodies, every step kept in the timeline",
    "Change any of its 226 sketches, extrudes and moves and every part built from it rebuilds",
    "a step that can't be built turns red and says why",
  ]) assert.deepEqual(everyStepClaims(right), [], right);
});

test("no public text promises that the rest of any design follows a change; each way it was said is found", () => {
  for (const file of [...TEXTS, GUIDE]) assert.deepEqual(restFollowsClaims(read(file)), [], file);
  for (const wrong of ["change any number later and the rest follows", "Change a step and the rest follows", "go back and change any step, and the rest of the design follows", "Change an early feature and everything after it replays to match"])
    assert.equal(restFollowsClaims(wrong).length, 1, wrong);
  for (const right of ["Go back and change a step", "the steps after it are built again", "Edit a sketch and its part on the bed follows"]) assert.deepEqual(restFollowsClaims(right), [], right);
});

test("while a join's or pattern's Edit is greyed the count leaves them out; released, OPEN_EDITS must take them in", () => {
  for (const flag of ["combine", "pattern"])
    assert.ok(existsSync(new URL(`../../../workspaces/design/src/${flag}-flag.ts`, import.meta.url)), `${flag} is released: add it to OPEN_EDITS (public-claims.mjs) and the new count to the texts`);
});
