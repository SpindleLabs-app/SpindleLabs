// The landing page's "Its own exact geometry engine" section (index.html .landing-kernel) and the README's
// "About the kernel" it links to (Ben, 2026-12-11: an outside reviewer reading only the public repository couldn't
// tell an exact kernel sits behind the app). Both are public claims, so their words are held here: the page keeps
// the landing page's honesty rules (public-claims.mjs: nothing unreleased named, no prices, no other products), the
// figures both give agree with each other and with the kernel the app ships (wasm/kernel.json's limits), the README
// says plainly what isn't built and that its code is source-available, not open source, and the link opens the guide's chapter on how
// the kernel is built and tested (Ben, 2026-12-12: it went to GitHub), whose own link lands on the README's numbers.
// Each rule is a function returning its problems, run on the real files (no problems) and on broken copies (the
// problem it exists to find), so a rule that can't fail is caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { UNRELEASED, PRICE, OTHER_PRODUCTS, PREVIEW_SWITCHES } from "./public-claims.mjs";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const README = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
const CHAPTERS = readFileSync(new URL("../../../packages/viewport/src/guide/chapters.ts", import.meta.url), "utf8");
const KERNEL = JSON.parse(readFileSync(new URL("../../../packages/core/src/kernel/wasm/kernel.json", import.meta.url), "utf8"));

/** The section's markup in a page. */
const sectionOf = (html) => {
  const at = html.indexOf('<section class="landing-kernel"');
  return at < 0 ? "" : html.slice(at, html.indexOf("</section>", at) + "</section>".length);
};
const words = (html) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** GitHub's anchor for a heading: lower case, spaces to dashes, punctuation other than dashes dropped. */
export const anchorOf = (heading) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N} -]/gu, "").replace(/ /g, "-");

/** The section is on the landing page, after what it does and before Where it is today, with its link to the guide's
 * chapter (which exists, and links on to a real heading of the README). */
export function placeProblems(html, readme, chapters = CHAPTERS) {
  const out = [];
  const s = sectionOf(html);
  if (!s) return ["no .landing-kernel section"];
  const page = html.slice(html.indexOf('<div id="landing"'), html.indexOf('<header id="topbar">'));
  if (!page.includes(s)) out.push("the section is outside the landing page");
  if (!(page.indexOf(s) > page.indexOf('aria-labelledby="landing-print"') && page.indexOf(s) < page.indexOf('class="landing-status"'))) out.push("not between the print row and Where it is today");
  const titled = s.match(/aria-labelledby="([\w-]+)"/)?.[1];
  if (!titled || !new RegExp(`<h2 id="${titled}"`).test(s)) out.push("its heading doesn't name it");
  const link = s.match(/<a [^>]*>/)?.[0] ?? "";
  const href = link.match(/href="([^"]+)"/)?.[1] ?? "";
  const chapter = link.match(/data-guide="([\w-]+)"/)?.[1];
  if (!chapter) out.push("the link doesn't open the guide");
  else if (href !== `./?guide=${chapter}`) out.push(`the link goes to ${href || "nowhere"}, not ?guide=${chapter}`);
  const at = chapter ? chapters.indexOf(`id: "${chapter}",`) : -1;
  if (chapter && at < 0) out.push(`the guide has no chapter ${chapter}`);
  if (at >= 0) {
    const body = chapters.slice(at, chapters.indexOf("\n  },", at));
    if (!/title: "How the kernel is built and tested"/.test(body)) out.push(`chapter ${chapter} isn't How the kernel is built and tested`);
    const readmeLink = body.match(/href: "https:\/\/github\.com\/SpindleLabs-app\/SpindleLabs#([\w-]+)"/)?.[1];
    const headings = [...readme.matchAll(/^#{1,6} (.+)$/gm)].map((m) => anchorOf(m[1]));
    if (!readmeLink || !headings.includes(readmeLink)) out.push(`the chapter's link has no README heading for #${readmeLink ?? ""}`);
  }
  if (!/landing-kernel\.css/.test(html.slice(0, html.indexOf("<body")))) out.push("its styles aren't linked");
  return out;
}

/** The section's words keep the landing page's rules. */
export function wordProblems(html) {
  const out = [];
  const text = words(sectionOf(html));
  if (PRICE.test(text)) out.push("a price");
  if (OTHER_PRODUCTS.test(text)) out.push("another product's name");
  for (const w of UNRELEASED) if (w.test(text)) out.push(`unreleased: ${w}`);
  if (/open[- ](source|core)/i.test(text)) out.push("open source or open core (the code is source-available; only the README speaks of the licence)");
  if (/opencascade/i.test(text)) out.push("the outside checker named on the page");
  return out;
}

/** The figures on the page and in the README agree, and with the kernel the app ships. */
export function figureProblems(html, readme, kernel) {
  const out = [];
  const page = words(sectionOf(html)).replace(/ /g, " ");
  const read = readme.replace(/ /g, " ");
  // LINEAR and MAX_SIZE in mm: 1e-5 mm is 10 nm, 1e6 mm is 1 km.
  const nm = Math.round(kernel.limits.LINEAR * 1e6);
  const km = kernel.limits.MAX_SIZE / 1e6;
  for (const [what, text] of [["page", page], ["README", read]]) {
    if (!text.includes(`${nm} nm`)) out.push(`${what}: not the shipped ${nm} nm tolerance`);
    if (!text.includes(`1 µm to ${km} km`)) out.push(`${what}: not the shipped 1 µm to ${km} km`);
    if (!/Over 5,000 tests|Over 5,000 automated tests/.test(text)) out.push(`${what}: the test count differs`);
    for (const w of ["Rust", "WebAssembly", "B-rep"]) if (!text.includes(w)) out.push(`${what}: ${w} missing`);
  }
  return out;
}

/** The README says what isn't built, and that the code is source-available (PolyForm Strict), not open source, with the kernel excluded, plainly. */
export function readmeProblems(readme) {
  const out = [];
  const section = readme.slice(readme.indexOf("## About the kernel"));
  if (!readme.includes("## About the kernel")) out.push("no About the kernel");
  const notYet = section.slice(section.indexOf("### Not yet"), section.indexOf("###", section.indexOf("### Not yet") + 3));
  for (const w of [/Fillets/, /NURBS/, /STEP import/, /does not export STEP yet/]) if (!w.test(notYet)) out.push(`Not yet doesn't say ${w}`);
  // PolyForm Strict, source-available (Ben, 2026-12-16): the one place "open source" may appear is the sentence
  // saying it isn't, "open core" appears nowhere, and the kernel is excluded by name.
  const available = "It is source-available, not open source";
  if (!readme.includes("under the [PolyForm Strict License 1.0.0](LICENSE)")) out.push("doesn't name PolyForm Strict");
  if (!readme.includes(available)) out.push("doesn't say it's source-available, not open source");
  if (!/## Licence\n[^#]*\[NOTICE\]\(NOTICE\)[^#]*\*\*The geometry kernel\*\*[^#]*proprietary/.test(readme)) out.push("Licence section doesn't exclude the kernel");
  if (/open[- ]core/i.test(readme)) out.push("says open core");
  const claims = readme.split(available).join("");
  if (/open[- ]source/i.test(claims)) out.push("calls something open source");
  // Never undersells (Ben, 2026-12-11): every preview tool named as a preview, none under Not built yet, and the
  // measured reliability up front.
  const preview = readme.slice(readme.indexOf("In preview:"), readme.indexOf("Not built yet:"));
  if (!readme.includes("In preview:") || !readme.includes("Not built yet:")) out.push("no In preview or Not built yet");
  for (const tool of Object.keys(PREVIEW_SWITCHES)) if (!preview.includes(tool)) out.push(`${tool} not listed as a preview`);
  const notBuilt = readme.slice(readme.indexOf("Not built yet:"), readme.indexOf("\n", readme.indexOf("Not built yet:")));
  for (const tool of Object.keys(PREVIEW_SWITCHES)) if (new RegExp(`\\b${tool}\\b`, "i").test(notBuilt)) out.push(`${tool} called not built`);
  if (!/no wrong solids/.test(readme.slice(0, readme.indexOf("## What you can do today")))) out.push("the measured reliability isn't up front");
  if (!/1 µm to 1 km, to a 10 nm tolerance/.test(readme.slice(0, readme.indexOf("## What you can do today")))) out.push("the range and tolerance aren't up front");
  if (PRICE.test(readme)) out.push("a price");
  // Whole words here: the README's longer text has "Accuracy", which holds "Cura". No other brand, not even the
  // printer SliceLab makes files for (Ben, 2026-12-11).
  if (new RegExp(`\\b(?:${OTHER_PRODUCTS.source})\\b`, "i").test(readme)) out.push("another product's name");
  return out;
}

test("the real page and README: no problems", () => {
  assert.deepEqual(placeProblems(HTML, README), []);
  assert.deepEqual(wordProblems(HTML), []);
  assert.deepEqual(figureProblems(HTML, README, KERNEL), []);
  assert.deepEqual(readmeProblems(README), []);
});

test("GitHub's heading anchors, worked by hand", () => {
  assert.equal(anchorOf("About the kernel"), "about-the-kernel");
  assert.equal(anchorOf("How it's tested"), "how-its-tested");
  assert.equal(anchorOf("Why the kernel is private"), "why-the-kernel-is-private");
});

test("deliberate breaks: each rule finds the fault it is for", () => {
  const s = sectionOf(HTML);
  assert.match(placeProblems(HTML.replace(s, ""), README).join(), /no \.landing-kernel section/);
  assert.match(placeProblems(HTML, README.replace("### Measured reliability", "### Reliability")).join(), /no README heading for #measured-reliability/);
  assert.match(placeProblems(HTML.replace('href="./?guide=testing"', 'href="https://example.com/"'), README).join(), /the link goes to https:\/\/example\.com/);
  assert.match(placeProblems(HTML.replace(' data-guide="testing">How it', ">How it"), README).join(), /doesn't open the guide/);
  assert.match(placeProblems(HTML, README, CHAPTERS.replace('id: "testing",', 'id: "tested",')).join(), /no chapter testing/);
  assert.match(placeProblems(HTML, README, CHAPTERS.replace('"How the kernel is built and tested"', '"Testing"')).join(), /isn't How the kernel/);
  assert.match(placeProblems(HTML.replace('<link rel="stylesheet" href="/src/styles/landing-kernel.css" />', ""), README).join(), /styles aren't linked/);
  // Moved to the end of the landing page: out of its place.
  const moved = HTML.replace(s, "").replace('<section class="landing-end">', `${s}\n<section class="landing-end">`);
  assert.match(placeProblems(moved, README).join(), /not between/);
  const said = (phrase) => HTML.replace("is worked out exactly.", `is worked out exactly. ${phrase}`);
  assert.match(wordProblems(said("Fillets soon.")).join(), /unreleased/);
  assert.match(wordProblems(said("Free, then US$9.")).join(), /a price/);
  assert.match(wordProblems(said("Like Fusion.")).join(), /another product/);
  assert.match(wordProblems(said("It is open source.")).join(), /open source/);
  assert.match(wordProblems(said("Checked by OpenCascade.")).join(), /outside checker/);
  assert.match(figureProblems(HTML, README, { limits: { LINEAR: 1e-4, MAX_SIZE: 1e6 } }).join(), /100 nm/);
  assert.match(figureProblems(HTML, README, { limits: { LINEAR: 1e-5, MAX_SIZE: 1e7 } }).join(), /10 km/);
  assert.match(figureProblems(HTML.replace("Over 5,000 tests", "Over 9,000 tests"), README, KERNEL).join(), /page: the test count/);
  assert.match(readmeProblems(README.replace("- **NURBS and freeform surfaces.** Research only for now.\n", "")).join(), /NURBS/);
  assert.match(readmeProblems(README.replace("PolyForm Strict License 1.0.0](LICENSE)", "Apache License 2.0](LICENSE)")).join(), /PolyForm Strict/);
  assert.match(readmeProblems(README.replace("It is source-available, not open source", "It is source-available")).join(), /source-available, not open source/);
  assert.match(readmeProblems(README.replace("is proprietary and covered only", "is covered")).join(), /doesn't exclude the kernel/);
  assert.match(readmeProblems(README.replace("](NOTICE)", "](LICENSE)")).join(), /doesn't exclude the kernel/);
  assert.match(readmeProblems(`${README}\nSpindleLabs is open core.\n`).join(), /open core/);
  assert.match(readmeProblems(`${README}\nSpindleLabs is open source.\n`).join(), /calls something open source/);
  assert.match(readmeProblems(`${README}\nThe kernel is open-source too.\n`).join(), /calls something open source/);
  assert.match(readmeProblems(`${README}\nLike Onshape, it runs in a browser.\n`).join(), /another product/);
  assert.match(readmeProblems(`${README}\nIt makes files for the Bambu Lab P1S.\n`).join(), /another product/);
  assert.match(readmeProblems(`${README}\nPro is US$9 a month.\n`).join(), /a price/);
  assert.match(readmeProblems(README.replace("**LaserLab:**", "**Laser:**")).join(), /LaserLab not listed as a preview/);
  assert.match(readmeProblems(README.replace("Not built yet: fillets,", "Not built yet: Shell, fillets,")).join(), /Shell called not built/);
  assert.match(readmeProblems(README.replace(/^[\s\S]*?## What you can do today/, (top) => top.replaceAll("no wrong solids", "good results"))).join(), /reliability isn't up front/);
  assert.match(readmeProblems(README.replace("parts from 1 µm to 1 km, to a 10 nm tolerance", "parts of many sizes")).join(), /range and tolerance/);
});
