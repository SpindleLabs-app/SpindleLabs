// The rules for a part of the app's code that couldn't download (Ben,
// 2026-12-18: opening a .spindle file said "Couldn't open …: Failed to fetch
// dynamically imported module: …/assets/live-BJKi1zXm.js", a tab left open
// across a deploy asking for its live design code, gone from the site).
// src/chunk-error.ts says which errors are that, from each browser's own
// words; src/live-switch.ts `liveStarted` makes live design's start answer
// "no session" when it fails, so opening a file never waits on its failure.
// The browser check is e2e/chunk-lost.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHUNK_FAILURES, isChunkLoadError, lostFile } from "../src/chunk-error.ts";
import { liveStarted } from "../src/live-switch.ts";

// Each browser's message, as it words a module script whose download answered 404 (read off the browser, not the code):
// Ben's screenshot gives Chromium's word for word.
const BROWSERS = {
  chromium: "Failed to fetch dynamically imported module: https://spindlelabs.app/assets/live-BJKi1zXm.js",
  firefox: "error loading dynamically imported module: https://spindlelabs.app/assets/live-BJKi1zXm.js",
  webkit: "Importing a module script failed.",
  webkitPage: "'text/html' is not a valid JavaScript MIME type.",
  viteCss: "Unable to preload CSS for assets/live-Bzg5GURG.css",
};

for (const [browser, words] of Object.entries(BROWSERS)) {
  test(`${browser}'s words for a chunk that didn't download are one`, () => {
    assert.equal(isChunkLoadError(new TypeError(words)), true, "as the TypeError a failed import() rejects with");
    assert.equal(isChunkLoadError(new Error(words)), true, "as Vite's own Error (the CSS)");
    assert.equal(isChunkLoadError(words), true, "as plain words (a rejection with a string)");
  });
}

test("each pattern is needed: every one matches exactly one browser's words", () => {
  // A pattern no browser needs is dead (and a new browser's words need their own line above, read off that browser).
  for (const pattern of CHUNK_FAILURES) {
    const matching = Object.values(BROWSERS).filter((w) => pattern.test(w));
    assert.equal(matching.length, 1, `${pattern} matches ${matching.length} browsers' words`);
  }
});

test("the app's own errors are not a chunk that didn't download", () => {
  // Each would be a real bug in the app: reloading for it, or saying the network failed, would hide it.
  for (const e of [
    new TypeError("Cannot read properties of undefined (reading 'startLive')"), // a module that loaded but lacks what is called
    new SyntaxError("Unexpected token '<'"), // a classic script handed a page: not a module import
    new Error("Couldn't open “f1.spindle”: it isn't a SpindleLabs project"), // the app's own refusal
    new Error("Failed to fetch"), // a fetch() that failed: the network, not code (no "dynamically imported module")
    new Error("dynamically imported module"), // the topic alone, with neither browser's verb
    new Error(""),
  ]) {
    assert.equal(isChunkLoadError(e), false, e.message || "(empty)");
  }
});

test("things that aren't errors are never a chunk that didn't download", () => {
  for (const v of [undefined, null, 0, 404, {}, { message: BROWSERS.chromium }, [BROWSERS.chromium]]) {
    // An object only shaped like an error (a payload someone else made) is not trusted to be one.
    assert.equal(isChunkLoadError(v), false, JSON.stringify(v) ?? String(v));
  }
});

test("live design that fails to start answers no session, and the failure is still reported", async () => {
  // Ben's open: `leaveLiveFirst` waited on this promise; it rejected with the chunk's error, so Open did too.
  const failure = new TypeError(BROWSERS.chromium);
  const reported = [];
  const started = liveStarted(Promise.reject(failure), (e) => reported.push(e));
  assert.equal(await started, null);
  assert.deepEqual(reported, [failure], "reported once, as it was");
  // What account.ts builds on it: no session, so nothing to leave first: opening goes on.
  assert.equal(await started.then((l) => (l ? l.leaveFirst() : true)), true);
});

test("live design that starts is handed on untouched, and nothing is reported", async () => {
  const session = { leaveFirst: async () => false }; // in a session, staying
  const reported = [];
  assert.equal(await liveStarted(Promise.resolve(session), (e) => reported.push(e)), session);
  assert.equal(await liveStarted(Promise.resolve(null), (e) => reported.push(e)), null, "live design off: no session");
  assert.deepEqual(reported, []);
});

test("a failure of any kind, not only a download, answers no session (there is no session to leave)", async () => {
  const reported = [];
  assert.equal(await liveStarted(Promise.reject(new Error("the kernel's release never came")), (e) => reported.push(e)), null);
  assert.equal(reported.length, 1);
});

test("the file that didn't load is read from the words that name it, and only when it is the app's own", () => {
  const page = "https://spindlelabs.app/?demo#design";
  const file = "https://spindlelabs.app/assets/live-BJKi1zXm.js";
  assert.equal(lostFile(new TypeError(BROWSERS.chromium), page), file);
  assert.equal(lostFile(new TypeError(BROWSERS.firefox), page), file);
  assert.equal(lostFile(new Error(BROWSERS.viteCss), page), "https://spindlelabs.app/assets/live-Bzg5GURG.css");
  assert.equal(lostFile(new Error("Unable to preload CSS for /app/assets/a.css"), "https://x.test/app/index.html"), "https://x.test/app/assets/a.css");
  for (const words of [BROWSERS.webkit, BROWSERS.webkitPage]) assert.equal(lostFile(new TypeError(words), page), null, "WebKit names none");
  const said = (address) => lostFile(new TypeError(`Failed to fetch dynamically imported module: ${address}`), page);
  assert.equal(said("https://elsewhere.test/assets/a.js"), null, "another site's");
  assert.equal(said("https://spindlelabs.app/privacy.html"), null, "not a part of the code");
  assert.equal(said("https://spindlelabs.app/assets/../privacy.html"), null);
  assert.equal(said("https://["), null, "no address at all");
  assert.equal(lostFile(new Error("no such module: https://spindlelabs.app/assets/a.js"), page), null, "not a failed download");
});
