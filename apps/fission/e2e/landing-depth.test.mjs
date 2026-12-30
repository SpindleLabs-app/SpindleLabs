// The home page's deeper claims (Ben, 2026-12-12: the public pages undersold the app) sit where each is shown: the robot
// arm's history on its own picture, TestLab and LaserLab in the drone frame's story, the measured run beside the engine,
// so each figure is checked against what it describes: the robot arm's bodies and steps against the example's own
// project file, the material count against the material library, the previews against their switches, and the
// reliability figures against the README's measured run. Each rule returns its problems; the real page has none,
// and each deliberate break finds the one it is for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { STARTER_MATERIALS, MORE_MATERIALS } from "../../../packages/core/src/model/material.ts";
import { openSteps, PREVIEW_SWITCHES, stillPreview } from "./public-claims.mjs";

const ROOT = new URL("../../../", import.meta.url);
const read = (f) => (existsSync(new URL(f, ROOT)) ? readFileSync(new URL(f, ROOT), "utf8") : null);
const HTML = read("apps/fission/index.html");
const README = read("README.md");
const ARM = read("workspaces/design/src/samples/robot-arm.spindle");

const words = (html) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const landing = (html) => html.slice(html.indexOf('<div id="landing"'), html.indexOf('<header id="topbar">'));
/** One section of the landing page, nested sections and all: up to the next one at its own depth. */
const between = (html, from, to) => {
  const at = html.indexOf(from);
  const end = html.indexOf(to, at);
  return at < 0 || end < 0 ? "" : html.slice(at, end);
};
const articles = (html) => [...html.matchAll(/<article [^>]*>[\s\S]*?<\/article>/g)].map((m) => m[0]);
/** The four claims in the order they are checked: the arm's history, TestLab, LaserLab, the measured run. Each is looked
 * for only in the section it belongs to, so one that moves or doubles up is a missing or extra card, not a pass. */
const cards = (html) => {
  const page = landing(html);
  const story = between(page, '<section class="landing-story"', '<section class="landing-depth"');
  const depth = between(page, '<section class="landing-depth"', '<section class="landing-kernel"');
  const kernel = between(page, '<section class="landing-kernel"', '<section class="landing-status"');
  return [...articles(depth), ...articles(story), ...articles(kernel)];
};

/** The robot arm's bodies and timeline steps, counted from its project file. */
export function armCounts(projectText) {
  const design = JSON.parse(projectText).workspaces.design;
  const steps = design.timeline.features;
  // Bodies are counted by the app as it rebuilds (joins merge some), so the card's body count is held to the example's
  // own menu words instead (samples.ts), which e2e/example-models.mjs checks in the real app (272 items, 91 bodies, all built).
  return { steps: steps.length, sketches: steps.filter((s) => s.intent.type === "sketch").length, extrudes: steps.filter((s) => s.intent.type === "extrude").length };
}

/** The problems with the cards' claims. */
export function depthProblems(html, readme, arm, readFile = read) {
  const out = [];
  const all = cards(html);
  if (all.length !== 4) return [`${all.length} cards, not 4`];
  const [history, testlab, laser, measured] = all.map(words);
  const a = armCounts(arm);
  const steps = /(\d+) steps/.exec(history)?.[1];
  if (Number(steps) !== a.steps) out.push(`the arm card says ${steps} steps, its file has ${a.steps}`);
  const samples = readFile("workspaces/design/src/samples.ts") ?? "";
  const bodies = /(\d+) bodies/.exec(history)?.[1];
  if (!bodies || !samples.includes(`${bodies} bodies`)) out.push(`the arm card's ${bodies} bodies isn't what the example says`);
  const open = /(\d+) sketches, extrudes and moves/.exec(history)?.[1];
  if (Number(open) !== openSteps(arm)) out.push(`the arm card says ${open} steps can be changed, its file has ${openSteps(arm)}`);
  if (!/rebuilds/.test(history) || !/turns red and says why/.test(history)) out.push("the history card doesn't say edits rebuild and failures say why");
  const materials = /(\d+) materials/.exec(testlab)?.[1];
  const library = STARTER_MATERIALS.length + MORE_MATERIALS.length;
  if (Number(materials) !== library) out.push(`TestLab card says ${materials} materials, the library has ${library}`);
  if (!STARTER_MATERIALS.concat(MORE_MATERIALS).every((m) => m.mechanical.sources)) out.push("a material without sources");
  if (!/across their layers/.test(testlab) || !STARTER_MATERIALS.some((m) => m.mechanical.printed && m.mechanical.strength.acrossLayers < m.mechanical.strength.alongLayers)) out.push("the across-layers claim isn't backed");
  if (!/an estimate/.test(testlab)) out.push("TestLab's results not called estimates");
  if (!/mesh check/i.test(testlab)) out.push("no mesh check named");
  for (const [card, tool] of [[testlab, "TestLab"], [laser, "LaserLab"]]) {
    if (!/\bPreview\b/.test(card)) out.push(`${tool} card not tagged Preview`);
    if (!stillPreview(PREVIEW_SWITCHES[tool], readFile)) out.push(`${tool} is no longer behind its switch: untag it`);
  }
  if (!/SVG or DXF/.test(laser)) out.push("LaserLab's files not named");
  const runs = /In ([\d,]+) random/.exec(measured)?.[1];
  if (runs !== "800,000" || !/\*\*800,000 flat-faced booleans/.test(readme)) out.push("the run size differs from the README");
  // Held to the flat run's own table, not the mixed run's below it.
  const flatRun = readme.slice(readme.indexOf("**800,000 flat-faced booleans"), readme.indexOf("**30,000 mixed booleans"));
  // The refused share, rounded to a whole percent, is the README's (4,073 of 400,000 = 1.02%).
  const refusedShare = /The ([\d.]+)% it refused/.exec(measured)?.[1];
  const readmeShare = /\| Refused with a reason, and checked as right \| [\d,]+ \| ([\d.]+)% \|/.exec(readme)?.[1];
  if (!refusedShare || !readmeShare || Number(refusedShare) !== Math.round(Number(readmeShare))) out.push(`the refused share ${refusedShare}% isn't the README's ${readmeShare}%`);
  // The README's count of false refusals over both runs is kept: "all but N" while there are N, "would all have" at
  // none; never "never refused a part it could have built" (the near-flush stress run's too-cautious refusals).
  const falseAll = /Over both runs that is (\d+) false refusals? in 800,000/.exec(readme)?.[1];
  const kept = falseAll === "0" ? /The [\d.]+% it refused would all have/.test(measured) && /every one of those was checked as right/.test(readme)
    : falseAll !== undefined && /all but /.test(measured) && readme.includes(`all but ${falseAll} in 800,000`);
  if (/never refused a part it could have built/.test(measured) || !kept) out.push("the false refusal count isn't kept");
  if (!/edge or a point/.test(measured) || !/thinner than 1 µm/.test(measured)) out.push("the refusal reasons aren't given");
  if (!/no wrong part/.test(measured) || !/\| \*\*Wrong solid handed back\*\* \| \*\*0\*\* \|/.test(flatRun)) out.push("no wrong part isn't backed by the README");
  if (!/never crashed/.test(measured) || !/\| Crashed \| 0 \|/.test(flatRun)) out.push("never crashed isn't backed by the README");
  if (/\bTestLab|LaserLab|strength|laser/i.test(history + measured)) out.push("a preview named in an untagged card");
  return out;
}

test("worked by hand: the robot arm's file is 272 steps, 77 sketches each extruded", () => {
  // Counted once by hand from the file on 2026-12-12: 77 sketch + 77 extrude + 72 move + 26 join + 11 pattern + 9 duplicate = 272.
  assert.deepEqual(armCounts(ARM), { steps: 272, sketches: 77, extrudes: 77 });
});

test("the real cards: every claim backed", () => {
  assert.deepEqual(depthProblems(HTML, README, ARM), []);
});

test("its styles are linked and its section is on the landing page, after the story and before the kernel's", () => {
  assert.match(HTML.slice(0, HTML.indexOf("<body")), /landing-depth\.css/);
  const at = HTML.indexOf('<section class="landing-depth"');
  assert.ok(at > HTML.indexOf('<section class="landing-story"') && HTML.indexOf('<section class="landing-story"') > HTML.indexOf('<div id="landing"') && at < HTML.indexOf('<section class="landing-kernel"'));
});

test("a claim gone or doubled is a wrong number of cards", () => {
  assert.deepEqual(depthProblems(HTML.replace('<article class="landing-measured"', '<div class="landing-measured"'), README, ARM), ["3 cards, not 4"]);
  assert.deepEqual(depthProblems(HTML.replace("<!-- How deep it goes", '<article class="x">Another claim</article><!-- How deep it goes'), README, ARM), ["5 cards, not 4"]);
});

test("deliberate breaks: each rule finds the fault it is for", () => {
  const swap = (text, from, to) => {
    assert.ok(text.includes(from), `the break's text is gone: ${from}`);
    return text.replace(from, to);
  };
  assert.match(depthProblems(swap(HTML, "91 bodies from 272 steps", "91 bodies from 300 steps"), README, ARM).join(), /says 300 steps/);
  assert.match(depthProblems(swap(HTML, "91 bodies from 272 steps", "95 bodies from 272 steps"), README, ARM).join(), /95 bodies/);
  assert.match(depthProblems(swap(HTML, "any of its 226 sketches", "any of its 272 sketches"), README, ARM).join(), /says 272 steps can be changed, its file has 226/);
  assert.match(depthProblems(swap(HTML, "23 materials", "40 materials"), README, ARM).join(), /says 40 materials/);
  assert.match(depthProblems(swap(HTML, '<span>TestLab</span><span class="landing-depth-tag">Preview</span>', "<span>TestLab</span>"), README, ARM).join(), /TestLab card not tagged/);
  assert.match(depthProblems(HTML, README, ARM, (f) => (f.includes("laser/src/flag") ? null : read(f))).join(), /LaserLab is no longer behind/);
  assert.match(depthProblems(swap(HTML, "The 1% it refused", "The 2% it refused"), README, ARM).join(), /refused share 2% isn't the README's/);
  assert.match(depthProblems(swap(HTML, "In 800,000 random", "In 80,000 random"), README, ARM).join(), /run size differs/);
  assert.match(depthProblems(swap(HTML, "The 1% it refused would all have", "The 1% it refused, all but one, would have"), README, ARM).join(), /false refusal count isn't kept/);
  assert.match(depthProblems(HTML, swap(README, "Over both runs that is 0 false refusals", "Over both runs that is 1 false refusal"), ARM).join(), /false refusal count isn't kept/);
  assert.match(depthProblems(swap(HTML, "handed back no wrong part and never crashed.", "handed back no wrong part, never crashed and never refused a part it could have built."), README, ARM).join(), /false refusal count isn't kept/);
  assert.match(depthProblems(HTML, swap(README, "| **Wrong solid handed back** | **0** |", "| **Wrong solid handed back** | **1** |"), ARM).join(), /no wrong part isn't backed/);
  assert.match(depthProblems(swap(HTML, "Every result is an estimate.", "Every result is exact."), README, ARM).join(), /estimates/);
  assert.match(depthProblems(swap(HTML, "all kept in the timeline.", "all kept in the timeline, strength tested."), README, ARM).join(), /preview named in an untagged card/);
});
