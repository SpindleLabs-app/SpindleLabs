// Live design with other people stays out of every public description (Ben, 2026-12-12: an outside AI praised it
// from a tester's session; "ignore live collab"): the README, llms.txt, the home page (its words, meta tags and
// picture descriptions), the in-app guide, What's new and every changelog fragment's public part. The deliberate
// breaks put it back in each place and must be caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { LIVE_COLLAB } from "./public-claims.mjs";

const ROOT = new URL("../../../", import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), "utf8");

/** The public texts, by name: the parts a reader (or a search engine) sees. */
export function publicTexts() {
  const fragments = readdirSync(new URL("changelog.d/", ROOT)).filter((f) => f.endsWith(".md"));
  return {
    README: read("README.md"),
    "llms.txt": read("apps/fission/public/llms.txt"),
    "home page": read("apps/fission/index.html").replace(/<!--[\s\S]*?-->/g, " "),
    guide: read("packages/viewport/src/guide/chapters.ts").replace(/^\s*\/\/.*$/gm, " ").replace(/\/\*[\s\S]*?\*\//g, " "),
    "What's new": read("WHATS_NEW.md"),
    ...Object.fromEntries(fragments.map((f) => [`changelog.d/${f} (public part)`, read(`changelog.d/${f}`).split(/^public:/m)[1] ?? ""])),
  };
}

/** The public texts that name live design with other people. */
export function namedIn(texts) {
  return Object.entries(texts).filter(([, t]) => LIVE_COLLAB.test(t)).map(([name]) => name);
}

test("no public text names live design with other people", () => {
  const texts = publicTexts();
  assert.ok(Object.keys(texts).length > 6, "the fragments were read");
  assert.deepEqual(namedIn(texts), []);
});

test("the check can fail: each way of saying it, put in each place, is caught", () => {
  const texts = publicTexts();
  for (const words of ["Live collaboration", "design together with friends", "real-time editing", "co-edit a part", "see who else is in the live session", "multiplayer CAD"]) {
    for (const where of ["README", "llms.txt", "home page", "guide", "What's new"]) {
      assert.deepEqual(namedIn({ ...texts, [where]: `${texts[where]}\n${words}.` }), [where], `${words} in ${where}`);
    }
  }
  assert.deepEqual(namedIn({ "a fragment": "fix\n\n- Live pointers.\n\npublic:\n- Work together on one design.\n" }), ["a fragment"]);
});

test("the words it must not catch: the app's own 'rebuilt live' and two tabs", () => {
  for (const ok of ["Twelve steps, rebuilt live as you watch.", "Two tabs opened together both open your project.", "kept together in one .spindle file"]) assert.doesNotMatch(ok, LIVE_COLLAB, ok);
});
