// TV3 (Ben's critique, 12 Dec 2026): a safety factor of 1,084 on a coarse linear run read as proof. The results card now
// says, on the card itself, what kind of answer it is (a linear static estimate, and what that leaves out), and links to
// the guide's TestLab chapter, which says the same in more words. Patent rule (Ben, 5 Dec): report only, no word that
// suggests a change of shape (test/shape-words.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type StableId, type StressTestResult } from "@fission/core";
import { resultOf, resultSection, summaryText, LIMITS_WORDS, SCOPE_CHAPTER, SCOPE_LINK, SCOPE_WORDS, type RunSetUp } from "../src/results.ts";
import { repoFile } from "./repo-file.ts";
import { SUGGESTS } from "./shape-words.ts";

// The guide's chapters, found by walking up (repo-file.ts): a fixed ../../../ path broke the testlab mutation run (bug-reports#25).
const { CHAPTERS } = (await import(repoFile("packages/viewport/src/guide/chapters.ts").href)) as typeof import("../../../packages/viewport/src/guide/chapters.ts");
type Chapter = (typeof CHAPTERS)[number];

const { Window } = await import("happy-dom");

const face = (label: string) => ({ ref: { kind: "face" as const, id: label as StableId }, label });
const pla = { name: "PLA", mechanical: materialLibrary().get("pla")!.mechanical! };
const setUp: RunSetUp = { body: "Body 1", held: [face("End face")], loads: [{ id: "load-1", faces: [face("Top face")], amount: 10, unit: "N", direction: "down" }] };

function answer(safetyFactor: number | null, maxVonMises: number): StressTestResult {
  return {
    points: [0, 0, 0, 32, 0, 0, 32, 10, 0],
    triangles: [0, 1, 2],
    triangleFaces: [3],
    displacement: [0, 0, 0, 0.01, 0, 0, 0.01, 0, 0],
    vonMises: [maxVonMises, maxVonMises, 0],
    maxDisplacement: 0.01,
    maxDisplacementAt: [32, 0, 0],
    maxVonMises,
    maxVonMisesAt: [0, 0, 0],
    maxPrincipal: maxVonMises,
    maxPrincipalAt: [0, 0, 0],
    safetyFactor,
    applied: [0, 0, -10],
    reaction: [0, 0, 10],
    size: 16,
    nodes: 318,
    elements: 135,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

const card = (sf: number | null, mpa: number) => {
  const doc = new Window().document as unknown as Document;
  return resultSection(doc, resultOf(answer(sf, mpa), pla, setUp), "stress", false, () => {}).querySelector(".testlab-results-card")!;
};
const chapter = (): Chapter => CHAPTERS.find((c) => c.id === SCOPE_CHAPTER)!;
const said = (c: Chapter) => [c.title, ...c.text, ...(c.detail ?? []), ...c.terms.map((t) => t.meaning)].join(" ");

test("the card says what kind of answer it is, on every verdict, with a link to the guide's TestLab chapter", () => {
  // Ben's critique part: 10 N on a 32 mm PLA prism, safety factor 1,084 (over 1,000); then a close one and a broken one.
  // By hand from run.ts's bands: 1,084 and 3 are safe, 1.2 close, 0.5 breaks; the scope line shows on all four and on
  // a run that stresses nothing (factor none).
  for (const [sf, mpa] of [[1084, 0.05], [3, 18], [1.2, 45], [0.5, 110], [null, 0]] as const) {
    const scope = card(sf, mpa).querySelector(".testlab-results-scope");
    assert.ok(scope, `no scope line at ${sf}`);
    assert.equal(scope.textContent, `${LIMITS_WORDS} ${SCOPE_LINK}`);
    assert.equal(scope.closest("details"), null, "in sight, never folded");
    const link = scope.querySelector("a")!;
    assert.equal(link.getAttribute("data-guide"), "testlab");
    assert.equal(link.getAttribute("href"), "?guide=testlab");
  }
  assert.equal(SCOPE_WORDS, "Linear static estimate: no own weight, buckling, fatigue, contact, big bends or impacts.");
});

test("the card says the same limits in plain words: nothing the summary leaves out is missing from it", () => {
  // Each of the summary's terms and the plain words for it on the card.
  const plain: [string, RegExp][] = [
    ["estimate", /An estimate, not a promise/], ["static", /a load that stays still/], ["own weight", /the part's own weight/], ["buckling", /buckling/],
    ["fatigue", /cracks from repeated loads/], ["contact", /parts touching/], ["big bends", /big bends/], ["impacts", /knocks/],
  ];
  for (const [term, words] of plain) {
    assert.ok(SCOPE_WORDS.includes(term), term);
    assert.match(LIMITS_WORDS, words, term);
  }
});

test("the link opens a chapter that exists, and that chapter names everything the card says is left out", () => {
  const c = chapter();
  assert.ok(c, `the guide has no "${SCOPE_CHAPTER}" chapter`);
  // The six things the card lists (by hand, from SCOPE_WORDS): each is in the chapter's own card words.
  for (const thing of ["own weight", "buckling", "fatigue", "contact", "big bends", "impacts"]) assert.match(c.text.join(" ").toLowerCase(), new RegExp(`\\b${thing}\\b`), thing);
  assert.match(c.text.join(" "), /linear static/);
  assert.match(c.text.join(" "), /estimate/);
  // TestLab is behind a switch: the chapter says it is not open to everyone (placeholders never pretend).
  assert.match(c.text.join(" "), /not open to everyone yet/);
});

test("the check can fail: a chapter that drops one of the five, or a missing chapter, is caught", () => {
  const c = chapter();
  const dropped = { ...c, text: c.text.map((t) => t.replace("impacts", "loads")) };
  assert.ok(!/\bimpacts\b/.test(dropped.text.join(" ").toLowerCase()));
  assert.equal(CHAPTERS.find((x) => x.id === "test-lab"), undefined);
});

test("patent rule: neither the scope line nor the chapter suggests a change of shape", () => {
  assert.doesNotMatch(`${SCOPE_WORDS} ${LIMITS_WORDS} ${SCOPE_LINK}`, SUGGESTS);
  assert.doesNotMatch(said(chapter()), SUGGESTS);
  // The list can fail on words like the ones a careless line might use.
  assert.match("Linear static estimate: add a fillet to the corner.", SUGGESTS);
});

test("Copy summary carries the scope line too, just above the estimate line, on every verdict", () => {
  // By hand: the summary ends "...limit (if any)", the scope line, then "An estimate, not a promise." (results.ts summaryText).
  for (const sf of [1084, 1.2, 0.5, null]) {
    const lines = summaryText(resultOf(answer(sf, sf === null ? 0 : 35 / sf), pla, setUp)).split("\n");
    assert.deepEqual(lines.slice(-2), [SCOPE_WORDS, "An estimate, not a promise."], `at ${sf}`);
  }
});
