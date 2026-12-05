// public/llms.txt (the llms.txt proposal, llmstxt.org v2): the short Markdown
// summary of SpindleLabs for AI tools, served at https://spindlelabs.app/llms.txt.
// It must keep the proposal's shape and stay honest about what the public app
// does: only the workspaces DESIGN ▾ lists (src/listed-workspaces.ts) are
// described as working, unreleased tools appear only under "Not built yet",
// no prices, and no other company's product names (packages/CLAUDE.md).
// Run by `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_WORKSPACES } from "../src/listed-workspaces.ts";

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
const UNRELEASED = [/\bSTEP\b/, /fillet/i, /chamfer/i, /\bCombine\b/, /revolve/i, /curved boolean/i];
const OTHER_PRODUCTS = /Fusion|Tinkercad|Onshape|SolidWorks|Shapr|FreeCAD|Bambu|Prusa|Orca|Cura|LightBurn|Inkscape|Photoshop|Illustrator|KiCad|Blender|ChatGPT|OpenAI|Claude|Gemini/i;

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

test("unreleased tools are named only under Not built yet", () => {
  const not = section(FILE, "Not built yet");
  assert.ok(not);
  const rest = FILE.replace(not, "");
  for (const word of UNRELEASED) {
    assert.match(not, word, `${word} should be listed as not built`);
    assert.doesNotMatch(rest, word, `${word} is mentioned outside Not built yet`);
  }
});

test("no prices and no other company's product names", () => {
  assert.doesNotMatch(FILE, /\$|US\$|A\$|per month|a month|\/mo\b|subscription/i);
  assert.doesNotMatch(FILE, OTHER_PRODUCTS);
});

test("the honesty checks can fail: a claimed workspace, a leaked tool, a price, a product name", () => {
  const works = section(FILE, "What works today");
  assert.ok(section(FILE.replace(works, works + "- LaserLab cuts sheets.\n"), "What works today").includes("LaserLab"));
  assert.match(FILE.replace("Measure, body facts", "Fillet, Measure, body facts").replace(section(FILE, "Not built yet"), ""), UNRELEASED[1]);
  assert.match(FILE + "\nPro is US$9 a month.\n", /\$|US\$|A\$|per month|a month|\/mo\b|subscription/i);
  assert.match(FILE.replace("Millimetres or inches", "Works like Fusion, in millimetres or inches"), OTHER_PRODUCTS);
});
