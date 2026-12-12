// public/llms.txt (the llms.txt proposal, llmstxt.org v2): the short Markdown
// summary of SpindleLabs for AI tools, served at https://spindlelabs.app/llms.txt.
// It must keep the proposal's shape and stay honest about what the public app
// does: only the workspaces DESIGN ▾ lists (src/listed-workspaces.ts) are
// described as working, unreleased tools appear only under "Not built yet" or
// "In preview" (built, behind a switch, not for everyone: 2026-12-11, after an AI
// read the guided tour's tools as released and the menus' greyed ones as built),
// no prices, and no other company's product names (packages/CLAUDE.md).
// Run by `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_WORKSPACES } from "../src/listed-workspaces.ts";
import { existsSync } from "node:fs";
import { UNRELEASED, PRICE, OTHER_PRODUCTS, PREVIEW_SWITCHES, stillPreview } from "./public-claims.mjs";
import { COMING_SOON } from "../../../workspaces/design/src/coming-soon.ts";

const FILE = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");

/** The problems with an llms.txt's shape, in words (empty when it follows the proposal). */
export function shapeProblems(text) {
  const out = [];
  const lines = text.replace(/^﻿/, "").split("\n");
  if (!/^# \S/.test(lines[0] ?? "")) out.push("the first line is not an H1");
  if (lines.filter((l) => /^# /.test(l)).length !== 1) out.push("not exactly one H1");
  const firstReal = lines.slice(1).find((l) => l.trim() !== "");
  if (!firstReal?.startsWith("> ")) out.push("no blockquote summary after the H1");
  let inH2 = false;
  for (const l of lines) {
    if (/^## /.test(l)) inH2 = true;
    else if (inH2 && /^- /.test(l) && !/^- \[[^\]]+\]\(https:\/\/[^)\s]+\)(: .+)?$/.test(l)) out.push(`a file-list entry is not "- [name](https url): notes": ${l}`);
  }
  if (!inH2) out.push("no H2 file list");
  return out;
}

/** The text of the H3 section named `heading`, up to the next heading. */
export function section(text, heading) {
  const at = text.indexOf(`### ${heading}\n`);
  if (at < 0) return null;
  const rest = text.slice(at + heading.length + 5);
  const end = rest.search(/^#{1,3} /m);
  return end < 0 ? rest : rest.slice(0, end);
}

const LAB = { design: "DesignLab", render: "RenderLab", simulate: "TestLab", manufacture: "CNCLab", laser: "LaserLab", slice: "SliceLab", circuit: "PCBLab", vector: "VectorLab", image: "ImageLab", layout: "LayoutLab" };

test("the file follows the llms.txt shape: one H1, a summary, an H2 list of https links", () => {
  assert.deepEqual(shapeProblems(FILE), []);
  assert.match(FILE, /^# SpindleLabs\n/);
  assert.match(FILE, /^Base URL: https:\/\/spindlelabs\.app\/$/m);
});

test("the shape check can fail: each break is named", () => {
  assert.deepEqual(shapeProblems(FILE.replace("# SpindleLabs", "SpindleLabs")), ["the first line is not an H1", "not exactly one H1"]);
  assert.deepEqual(shapeProblems(FILE.replace("\n> ", "\n")), ["no blockquote summary after the H1"]);
  assert.match(shapeProblems(FILE.replace("](https://spindlelabs.app/privacy.html)", "](http://spindlelabs.app/privacy.html)")).join(), /file-list entry/);
  assert.deepEqual(shapeProblems(FILE.replace("## Links", "### Links")), ["no H2 file list"]);
});

test("only the workspaces the public app lists are described as working", () => {
  const works = section(FILE, "What works today");
  assert.ok(works);
  for (const [id, name] of Object.entries(LAB)) {
    assert.equal(works.includes(name), PUBLIC_WORKSPACES.includes(id), `${name} ${PUBLIC_WORKSPACES.includes(id) ? "missing from" : "claimed in"} What works today`);
  }
});

/** The problems with where unreleased tools are named, in words: each listed under Not built yet, and never outside
 * Not built yet and In preview. */
export function unreleasedProblems(text) {
  const not = section(text, "Not built yet");
  const preview = section(text, "In preview") ?? "";
  if (!not) return ["no Not built yet"];
  const rest = text.replace(not, "").replace(preview, "");
  const out = [];
  for (const word of UNRELEASED) {
    if (!word.test(not)) out.push(`${word} not listed under Not built yet`);
    if (word.test(rest)) out.push(`${word} named outside Not built yet and In preview`);
  }
  return out;
}

const ROOT = new URL("../../../", import.meta.url);

/** The problems with In preview, in words: it says these aren't for everyone, it names only tools still behind their
 * switch, TestLab is described there and only there, and no greyed menu tool is claimed under What works today. */
const readRoot = (f) => (existsSync(new URL(f, ROOT)) ? readFileSync(new URL(f, ROOT), "utf8") : null);
export function previewProblems(text, read = readRoot) {
  const out = [];
  const preview = section(text, "In preview");
  if (!preview) return ["no In preview"];
  if (!/not switched on for everyone/.test(preview)) out.push("In preview doesn't say these aren't for everyone");
  if (!/describe them as previews, not as released/.test(preview)) out.push("In preview doesn't ask for them to be described as previews");
  for (const [tool, file] of Object.entries(PREVIEW_SWITCHES)) {
    if (!preview.includes(tool)) out.push(`${tool} missing from In preview`);
    else if (!stillPreview(file, read)) out.push(`${tool} is no longer behind a switch (${file.file ?? file}): move it to What works today`);
  }
  if (!/labelled an estimate/.test(preview)) out.push("TestLab's results not called estimates");
  // The summary may name it as "TestLab, in preview" (Ben, 2026-12-12: the workflow built in is what SpindleLabs is).
  if (text.replace(preview, "").replaceAll("TestLab, in preview", "").includes("TestLab")) out.push("TestLab named outside In preview");
  const works = section(text, "What works today") ?? "";
  for (const t of COMING_SOON) if (new RegExp(`\\b${t.label}s?\\b`, "i").test(works)) out.push(`${t.label} is greyed as coming soon in the menus but under What works today`);
  if (!/greyed out with when they are expected/.test(text)) out.push("doesn't say the greyed menu items aren't built");
  return out;
}

test("unreleased tools are named only under Not built yet and In preview", () => {
  assert.deepEqual(unreleasedProblems(FILE), []);
});

test("In preview is honest: not for everyone, only tools still behind a switch, TestLab there alone, greyed tools not claimed", () => {
  assert.deepEqual(previewProblems(FILE), []);
});

test("the preview checks can fail: each break is named", () => {
  const preview = section(FILE, "In preview");
  const works = section(FILE, "What works today");
  assert.match(unreleasedProblems(FILE.replace(works, works + "- Fillet any edge.\n")).join(), /named outside/);
  assert.match(unreleasedProblems(FILE.replace(/revolve, /, "")).join(), /revolve.*not listed/);
  // "curved booleans under development" is allowed anywhere; curved booleans claimed as working are not.
  assert.match(unreleasedProblems(FILE.replace(works, works + "- Curved booleans at any angle.\n")).join(), /curved boolean.*named outside/);
  assert.deepEqual(unreleasedProblems(FILE.replace(works, works + "- (Curved booleans under development.)\n")), []);
  assert.match(previewProblems(FILE.replace("not switched on for everyone", "switched on")).join(), /aren't for everyone/);
  assert.match(previewProblems(FILE.replace("Shell (", "Hollow (")).join(), /Shell missing/);
  assert.match(previewProblems(FILE, (f) => (f.includes("shell-flag") ? null : readRoot(f))).join(), /Shell is no longer behind a switch/);
  assert.match(previewProblems(FILE, (f) => (f.includes("mcp") ? "name: spindlelabs" : readRoot(f))).join(), /MCP server is no longer behind a switch/);
  assert.match(previewProblems(FILE.replace(works, works + "- TestLab for strength.\n")).join(), /TestLab named outside/);
  assert.match(previewProblems(FILE.replace("(TestLab, in preview)", "(TestLab)")).join(), /TestLab named outside/);
  assert.match(previewProblems(FILE.replace("Mirror; a timeline", "Mirror; construction planes; a timeline")).join(), /Construction plane is greyed/);
  assert.match(previewProblems(FILE.replace("labelled an estimate", "labelled")).join(), /estimates/);
  assert.match(previewProblems(FILE.replace("greyed out with when they are expected", "greyed out")).join(), /greyed menu items/);
});

test("no prices and no other company's product names", () => {
  assert.doesNotMatch(FILE, PRICE);
  assert.doesNotMatch(FILE, OTHER_PRODUCTS);
});

test("the honesty checks can fail: a claimed workspace, a leaked tool, a price, a product name", () => {
  const works = section(FILE, "What works today");
  assert.ok(section(FILE.replace(works, works + "- LaserLab cuts sheets.\n"), "What works today").includes("LaserLab"));
  assert.match(FILE.replace("Measure, body facts", "Fillet, Measure, body facts").replace(section(FILE, "Not built yet"), "").replace(section(FILE, "In preview"), ""), UNRELEASED[1]);
  assert.match(FILE + "\nPro is US$9 a month.\n", PRICE);
  assert.match(FILE.replace("Millimetres or inches", "Works like Fusion, in millimetres or inches"), OTHER_PRODUCTS);
});
