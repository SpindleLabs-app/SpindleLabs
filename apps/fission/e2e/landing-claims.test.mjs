// The landing page's Works now list claims only tools a visitor can use (2026-12-11: it said construction planes,
// which the public app shows greyed as coming soon, behind their switch). Every tool the menus grey as coming soon
// (workspaces/design/src/coming-soon.ts, or a later window) must stay out of Works now; the deliberate break puts one
// back and must be caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { COMING_SOON } from "../../../workspaces/design/src/coming-soon.ts";
import { extrudeClaims, PREVIEW_SWITCHES, stillPreview } from "./public-claims.mjs";
import { CHAPTERS } from "../../../packages/viewport/src/guide/chapters.ts";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");

/** The Works now list's items, as words. */
export function worksNow(html) {
  const at = html.indexOf("<h3>Works now</h3>");
  if (at < 0) return null;
  const list = html.slice(at, html.indexOf("</ul>", at));
  return [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
}

/** The coming-soon tools Works now claims, by label. */
export function claimedComing(html) {
  const items = worksNow(html) ?? [];
  return COMING_SOON.filter((t) => items.some((i) => new RegExp(`\\b${t.label}s?\\b`, "i").test(i))).map((t) => t.label);
}

test("Works now is there and claims no tool the menus grey as coming soon", () => {
  assert.ok((worksNow(HTML) ?? []).length >= 4);
  assert.deepEqual(claimedComing(HTML), []);
});

test("the check can fail: construction planes and Shell put back in Works now", () => {
  const back = HTML.replace("<li>Move, rotate, scale and mirror</li>", "<li>Move, rotate, scale, mirror, construction planes</li><li>Shell a body</li>");
  assert.notEqual(back, HTML, "the break changed the page");
  assert.deepEqual(claimedComing(back).sort(), ["Construction plane", "Shell"]);
});

/** The page's words outside comments and tags. */
const words = (html) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const ROOT = new URL("../../../", import.meta.url);
const readRoot = (f) => (existsSync(new URL(f, ROOT)) ? readFileSync(new URL(f, ROOT), "utf8") : null);

/** The problems with the In preview list (Ben, 2026-12-11: previews named as previews, never hidden, never as released):
 * it is headed as a preview, each tool it names is still behind its switch, and Combine and chamfer appear nowhere else. */
export function previewListProblems(html, read = readRoot) {
  const at = html.indexOf('<h3 class="landing-status-preview">');
  if (at < 0) return ["no In preview list"];
  const end = html.indexOf("</ul>", at);
  const list = html.slice(at, end);
  const out = [];
  if (!/In preview/.test(words(list))) out.push("the list isn't headed In preview");
  const tools = Object.entries(PREVIEW_SWITCHES).filter(([t]) => new RegExp(`\\b${t.split(" ")[0]}`, "i").test(words(list)));
  if (tools.length < 4) out.push(`only ${tools.length} preview tools named`);
  for (const [t, f] of tools) if (!stillPreview(f, read)) out.push(`${t} is no longer behind its switch: move it to Works now`);
  const page = html.slice(html.indexOf('<div id="landing"'), html.indexOf('<header id="topbar">'));
  const rest = words(page.replace(list, ""));
  for (const w of [/\bCombine\b/, /chamfer/i]) if (w.test(rest)) out.push(`${w} named outside In preview`);
  return out;
}

test("In preview names the previews as previews, each still behind its switch, and nowhere else", () => {
  assert.deepEqual(previewListProblems(HTML), []);
});

test("the In preview checks can fail: each break is named", () => {
  assert.match(previewListProblems(HTML.replace("In preview, in the tour", "Also works")).join(), /headed In preview/);
  assert.match(previewListProblems(HTML, (f) => (f.includes("shell-flag") ? null : readRoot(f))).join(), /Shell is no longer behind/);
  assert.match(previewListProblems(HTML.replace("<li>Extrude a sketch into an exact solid</li>", "<li>Extrude, Combine and more</li>")).join(), /Combine.*outside In preview/);
  assert.match(previewListProblems(HTML.replace('<h3 class="landing-status-preview">', "<h3>")).join(), /no In preview list/);
});

/** The public texts that say what the app does today, without the parts headed as previews. */
const cutOut = (text, from, to) => {
  const at = text.indexOf(from);
  assert.ok(at >= 0, `no "${from}"`);
  return text.slice(0, at) + text.slice(text.indexOf(to, at));
};
const README = readRoot("README.md");
const TODAY = {
  "the home page": cutOut(HTML.slice(HTML.indexOf('<div id="landing"'), HTML.indexOf('<header id="topbar">')), '<h3 class="landing-status-preview">', "</ul>"),
  "the README": cutOut(README, "In preview: built and tested", "Not built yet:"),
  "llms.txt": cutOut(readRoot("apps/fission/public/llms.txt"), "### In preview", "### Not built yet"),
  "the guide": CHAPTERS.flatMap((c) => [...c.text, ...(c.detail ?? [])]).join("\n"),
};

for (const [name, text] of Object.entries(TODAY))
  test(`${name} doesn't say Extrude joins or cuts today while that is behind Combine's switch`, () => assert.deepEqual(extrudeClaims(text, readRoot), []));

test("the Extrude check can fail: each claim made before 22 Dec 2026 is caught, and none once the switch is gone", () => {
  for (const claim of ["<li>Extrude to add, cut or intersect</li>", "dimensions; Extrude to join, cut or intersect; Move", "Joins and cuts of flat-sided solids work today, through Extrude. Round"]) {
    assert.equal(extrudeClaims(claim, readRoot).length, 1, claim);
    assert.deepEqual(extrudeClaims(claim, () => null), [], "released");
  }
  assert.deepEqual(extrudeClaims("In preview, Extrude can join or cut as it goes.", readRoot), []);
});

test("each preview card on the home page has somewhere to go: the tour, where it is switched on", () => {
  const cards = [...HTML.matchAll(/<article [^>]*data-preview=""[^>]*>[\s\S]*?<\/article>/g)].map((m) => m[0]);
  assert.equal(cards.length, 2);
  for (const c of cards) assert.match(c, /<a class="landing-inline" href="\.\/\?demo" data-landing="tour">/);
});
