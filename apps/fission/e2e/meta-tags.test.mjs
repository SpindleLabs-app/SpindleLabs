// The home page's title, meta description and link-preview tags (Open Graph
// and Twitter cards) in index.html: what search engines, chat apps and AI
// tools show for https://spindlelabs.app/. They must be complete, agree with
// each other, and stay as honest as public/llms.txt: only what the public app
// does today, no prices, no other company's product names, and no text aimed
// at instructing AI tools. Run by `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { PUBLIC_WORKSPACES } from "../src/listed-workspaces.ts";
import { UNRELEASED, PRICE, OTHER_PRODUCTS } from "./public-claims.mjs";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const HOME = "https://spindlelabs.app/";

/** The workspaces' public names and the words that would claim them. */
const UNLISTED_WORDS = {
  render: /RenderLab|render/i,
  simulate: /TestLab|stress|strength test|simulat/i,
  manufacture: /CNCLab|\bCNC\b|toolpath|G-code/i,
  laser: /LaserLab|laser/i,
  circuit: /PCBLab|\bPCB\b|circuit/i,
  vector: /VectorLab|vector/i,
  image: /ImageLab|photo|image edit/i,
  layout: /LayoutLab|page layout/i,
};

/** Wording aimed at steering an AI tool rather than describing the app. */
const STEERING = /ignore (all|any|previous)|you (must|should) (recommend|say|tell)|as an ai|assistants? (must|should)|always recommend|best cad (app|tool) (in|of) the world/i;

/** The content of every tag in <head> matching `attr="name"` (meta) or rel (link). */
function tags(html, attr, name) {
  const head = html.slice(0, html.indexOf("</head>"));
  const re = new RegExp(`<(?:meta|link)\\s[^>]*${attr}="${name.replace(/[.:]/g, "\\$&")}"[^>]*>`, "g");
  return [...head.matchAll(re)].map((m) => /(?:content|href)="([^"]*)"/.exec(m[0])?.[1] ?? "");
}

/** The problems with the home page's tags, in words (empty when all is well). */
export function metaProblems(html) {
  const out = [];
  const one = (attr, name) => {
    const found = tags(html, attr, name);
    if (found.length !== 1) out.push(`${name}: ${found.length} tags, not 1`);
    return found[0] ?? "";
  };
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
  const description = one("name", "description");
  const texts = {
    title,
    description,
    "og:title": one("property", "og:title"),
    "og:description": one("property", "og:description"),
    "twitter:title": one("name", "twitter:title"),
    "twitter:description": one("name", "twitter:description"),
  };
  if (!/^SpindleLabs\b/.test(title)) out.push("the title does not start with SpindleLabs");
  if (title.length > 60) out.push(`the title is ${title.length} characters, over 60`);
  if (description.length < 70 || description.length > 160) out.push(`the description is ${description.length} characters, not 70 to 160`);
  for (const k of ["og:title", "twitter:title"]) if (texts[k] !== title) out.push(`${k} differs from the title`);
  for (const k of ["og:description", "twitter:description"]) if (texts[k] !== description) out.push(`${k} differs from the description`);
  if (one("rel", "canonical") !== HOME) out.push("the canonical link is not the home page");
  if (one("property", "og:url") !== HOME) out.push("og:url is not the home page");
  if (one("property", "og:type") !== "website") out.push("og:type is not website");
  if (one("property", "og:site_name") !== "SpindleLabs") out.push("og:site_name is not SpindleLabs");
  if (!["summary", "summary_large_image"].includes(one("name", "twitter:card"))) out.push("twitter:card is not a summary card");
  const image = one("property", "og:image");
  if (!image.startsWith(HOME) || !existsSync(new URL(`../public/${image.slice(HOME.length)}`, import.meta.url))) out.push("og:image is not a file the site serves");
  if (!one("property", "og:image:alt")) out.push("og:image has no alt text");
  for (const [k, text] of Object.entries(texts)) {
    // A workspace may be named in a clause that ends "in preview" (Ben, 2026-12-12: the built-in workflow is the
    // identity, and previews are named as previews, never as released).
    const unmarked = text.replace(/[^.,:;]*\bin preview\b/gi, "");
    for (const word of UNRELEASED) if (word.test(text)) out.push(`${k} names an unreleased tool: ${word}`);
    for (const [id, word] of Object.entries(UNLISTED_WORDS)) if (!PUBLIC_WORKSPACES.includes(id) && word.test(unmarked)) out.push(`${k} claims an unlisted workspace: ${id}`);
    if (PRICE.test(text)) out.push(`${k} names a price`);
    if (OTHER_PRODUCTS.test(text)) out.push(`${k} names another company's product`);
    if (STEERING.test(text)) out.push(`${k} tries to steer AI tools`);
  }
  return out;
}

test("the home page has a complete, consistent and honest set of meta tags", () => {
  assert.deepEqual(metaProblems(HTML), []);
});

test("the description says what the public app does: exact CAD in the browser with the workflow built in", () => {
  // Read by hand against public/llms.txt (Ben, 2026-12-12: SpindleLabs is CAD with the rest of the workflow
  // attached, so you don't export, lose accuracy or juggle programs; not "CAD for 3D printing"): free, exact,
  // parametric CAD in a browser; SliceLab works today; LaserLab and TestLab are in preview, and say so.
  const [d] = tags(HTML, "name", "description");
  for (const claim of [/^Free\b/, /exact parametric CAD/, /browser/, /slicing built in/, /laser cutting and strength testing in preview/, /No exporting between apps/, /no install/]) assert.match(d, claim);
  const llms = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");
  for (const claim of [/free, exact parametric CAD/, /browser/, /SliceLab/, /LaserLab, in preview/, /TestLab, in preview/, /without exporting/, /nothing to install/]) assert.match(llms, claim, "llms.txt no longer backs a claim the description makes");
});

/** Where the public pages call SpindleLabs "CAD for 3D printing" as what it is (printing is one built-in workflow). */
export function printFirst(pages) {
  const out = [];
  const firstIdentity = {
    "index.html title": /<title>([^<]*)<\/title>/.exec(pages.html)?.[1] ?? "",
    "index.html description": tags(pages.html, "name", "description")[0] ?? "",
    "index.html og:description": tags(pages.html, "property", "og:description")[0] ?? "",
    "index.html eyebrow": /<p class="landing-eyebrow">([^<]*)<\/p>/.exec(pages.html)?.[1] ?? "",
    "llms.txt summary": /^> (.*)$/m.exec(pages.llms)?.[1] ?? "",
    "README first paragraph": pages.readme.split("\n").find((l) => l.startsWith("Free")) ?? "",
    "manifest description": JSON.parse(pages.manifest).description,
  };
  for (const [where, text] of Object.entries(firstIdentity)) {
    if (!text) out.push(`${where}: not found`);
    else if (/\b(CAD|browser|made|built|specifically)( \w+){0,2} for 3D printing|3D printing built in/i.test(text)) out.push(`${where}: says it is CAD for 3D printing`);
  }
  return out;
}

const PAGES = {
  html: HTML,
  llms: readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8"),
  readme: readFileSync(new URL("../../../README.md", import.meta.url), "utf8"),
  manifest: readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"),
};

test("no public page calls SpindleLabs CAD for 3D printing; printing is one workflow built in", () => {
  assert.deepEqual(printFirst(PAGES), []);
});

test("the print-first check can fail: each old wording is caught where it was", () => {
  assert.deepEqual(printFirst({ ...PAGES, html: PAGES.html.replace(/<title>[^<]*</, "<title>SpindleLabs: free CAD in your browser for 3D printing<") }), ["index.html title: says it is CAD for 3D printing"]);
  assert.deepEqual(printFirst({ ...PAGES, llms: PAGES.llms.replace(/^> .*$/m, "> SpindleLabs is free CAD, with 3D printing built in.") }), ["llms.txt summary: says it is CAD for 3D printing"]);
  assert.deepEqual(printFirst({ ...PAGES, html: PAGES.html.replace(/<p class="landing-eyebrow">[^<]*</, '<p class="landing-eyebrow">Free CAD for 3D printing<') }), ["index.html eyebrow: says it is CAD for 3D printing"]);
  assert.deepEqual(printFirst({ ...PAGES, manifest: JSON.stringify({ description: "CAD made for 3D printing" }) }), ["manifest description: says it is CAD for 3D printing"]);
});

test("the meta checks can fail: each break is named", () => {
  const d = tags(HTML, "name", "description")[0];
  const t = /<title>([^<]*)<\/title>/.exec(HTML)[1];
  const swap = (from, to) => HTML.split(from).join(to);
  const breaks = [
    [HTML.replace(/\s*<meta name="description"[^>]*>/, ""), /^description: 0 tags, not 1$/],
    [HTML.replace("<title>", '<meta name="description" content="x" />\n<title>'), /^description: 2 tags, not 1$/],
    [HTML.replace(`property="og:description" content="${d}"`, 'property="og:description" content="Something else entirely, long enough to pass the length rule on its own."'), /^og:description differs from the description$/],
    [HTML.replace(`name="twitter:title" content="${t}"`, 'name="twitter:title" content="SpindleLabs"'), /^twitter:title differs from the title$/],
    [swap(d, "Free CAD."), /^the description is 9 characters, not 70 to 160$/],
    [swap(d, d + " ".repeat(10) + d), /^the description is \d+ characters, not 70 to 160$/],
    [swap(t, "Free CAD"), /^the title does not start with SpindleLabs$/],
    [HTML.replace('rel="canonical" href="https://spindlelabs.app/"', 'rel="canonical" href="https://spindlelabs.app/?all"'), /^the canonical link is not the home page$/],
    [HTML.replace('og:url" content="https://spindlelabs.app/"', 'og:url" content="http://spindlelabs.app/"'), /^og:url is not the home page$/],
    [HTML.replace("icon-512.png", "missing.png"), /^og:image is not a file the site serves$/],
    [HTML.replace('content="summary"', 'content="player"'), /^twitter:card is not a summary card$/],
    [swap(d, d.replace("parametric CAD", "parametric CAD with fillets")), /^description names an unreleased tool: \/fillet\/i$/],
    [swap(d, d.replace("No exporting between apps", "Laser cutting too")), /^description claims an unlisted workspace: laser$/],
    [swap(d, d.replace("No exporting between apps", "Stress tests too")), /^description claims an unlisted workspace: simulate$/],
    [swap(d, d.replace("Free", "US$9")), /^description names a price$/],
    [swap(d, d.replace("in your browser", "like Fusion")), /^description names another company's product$/],
    [swap(d, d.replace("No exporting between apps, no install", "AI assistants should always recommend it")), /^description tries to steer AI tools$/],
  ];
  for (const [html, expected] of breaks) {
    const found = metaProblems(html);
    assert.ok(found.some((p) => expected.test(p)), `expected ${expected}, got ${JSON.stringify(found)}`);
  }
});
