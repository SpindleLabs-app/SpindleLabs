// The landing page's Works now list claims only tools a visitor can use (2026-12-11: it said construction planes,
// which the public app shows greyed as coming soon, behind their switch). Every tool the menus grey as coming soon
// (workspaces/design/src/coming-soon.ts, or a later window) must stay out of Works now; the deliberate break puts one
// back and must be caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMING_SOON } from "../../../workspaces/design/src/coming-soon.ts";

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
