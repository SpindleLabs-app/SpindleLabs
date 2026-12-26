// The app's own code that can't start (engines hunt 2026-12-22): one start file that didn't download, or a browser too
// old to read them, left the loading shapes shimmering for good with no words. public/start-lost.js, run here over
// index.html's own loading shapes; a browser over the built app is e2e/start-lost.mjs. And app-reload.ts: Reload under
// a kept (offline) copy lets the newer version take over first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Window } from "happy-dom";
import { reloadToLatest } from "../src/app-reload.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const HTML = read("../index.html");

/** A page still loading: the shapes and one module script, with start-lost.js run. */
function page() {
  const window = new Window({ url: "https://spindlelabs.app/" });
  const { document } = window;
  document.body.innerHTML = `<div id="app-skeleton" class="skeleton" role="status" aria-label="Loading SpindleLabs…"><span class="skeleton-bone"></span></div>`;
  new Function("window", "document", read("../public/start-lost.js"))(window, document);
  const skeleton = document.getElementById("app-skeleton");
  const fail = (tag, props = {}) => {
    const el = Object.assign(document.createElement(tag), props);
    document.body.append(el);
    el.dispatchEvent(new window.Event("error")); // a file's failure does not bubble
  };
  const heard = (message, filename) => window.dispatchEvent(Object.assign(new window.Event("error"), { message, filename }));
  return { window, document, skeleton, fail, heard };
}
const APP = "https://spindlelabs.app/assets/index-AbC123.js";

test("index.html runs it before any of the app's own code, and its stylesheet needs no script", () => {
  const at = HTML.indexOf('src="./start-lost.js"');
  assert.ok(at > 0 && at < HTML.indexOf('type="module"'));
  assert.match(HTML, /<link rel="stylesheet" href="\/src\/styles\/start-lost\.css"/);
});

test("a start file that didn't download: words, said as an alert, and a Reload button in place of the shapes", () => {
  const { document, skeleton, fail } = page();
  fail("script", { type: "module" });
  assert.equal(skeleton.querySelector(".skeleton-bone"), null, "no shapes left");
  assert.match(skeleton.textContent, /couldn't finish loading.*Check the connection, then reload/);
  assert.equal(skeleton.querySelector("button").textContent, "Reload");
  assert.equal(skeleton.getAttribute("role"), "alert");
  assert.equal(skeleton.hasAttribute("aria-label"), false);
  fail("script", { type: "module" });
  assert.equal(document.querySelectorAll("button").length, 1, "said once");
});

test("a browser that can't read the code is told it is too old; files of two builds are told to reload", () => {
  const old = page();
  old.heard("SyntaxError: Unexpected token '{'", APP);
  assert.match(old.skeleton.textContent, /too old to open SpindleLabs/);
  const mixed = page();
  mixed.heard("SyntaxError: The requested module './src.js' does not provide an export named 'a'", APP);
  assert.match(mixed.skeleton.textContent, /couldn't finish loading/);
});

test("anything else leaves the shapes: a picture, the landing page's arm, a browser extension, an ordinary error", () => {
  const { skeleton, fail, heard } = page();
  fail("img");
  fail("script");
  heard("SyntaxError: Unexpected token", "chrome-extension://abc/content.js");
  heard("TypeError: x is not a function", APP);
  assert.ok(skeleton.querySelector(".skeleton-bone"));
  assert.equal(skeleton.getAttribute("role"), "status");
});

test("once the app has started (the shapes gone) it says nothing", () => {
  const { document, skeleton, fail } = page();
  skeleton.remove();
  fail("script", { type: "module" });
  assert.equal(document.querySelector("button"), null);
});

/** A browser keeping the app: `found`, whether asking the site finds a newer version; it takes over when told to. */
function keeping(found, takesOver = true) {
  const log = [];
  let changed = () => {};
  const next = { state: "installed", addEventListener() {}, postMessage: (m) => (log.push(m.type), takesOver && changed()) };
  const reg = { waiting: null, installing: null, update: async () => (log.push("look"), found && (reg.waiting = next)) };
  return { log, reg, next, workers: { controller: {}, getRegistration: async () => reg, addEventListener: (_, f) => (changed = f) } };
}

test("Reload: at once with nothing kept; with a kept copy the newer version takes over first", async () => {
  const plain = [];
  await reloadToLatest(() => plain.push("reload"), { controller: null });
  await reloadToLatest(() => plain.push("reload"), undefined);
  assert.deepEqual(plain, ["reload", "reload"]);
  const kept = keeping(true);
  await reloadToLatest(() => kept.log.push("reload"), kept.workers);
  assert.deepEqual(kept.log, ["look", "skip-waiting", "reload"]);
  const already = keeping(true);
  already.reg.waiting = already.next;
  await reloadToLatest(() => already.log.push("reload"), already.workers);
  assert.deepEqual(already.log, ["skip-waiting", "reload"], "one already waiting is not looked for again");
});

test("Reload still reloads when there is no newer version, no internet, or it never takes over", async () => {
  const none = keeping(false);
  await reloadToLatest(() => none.log.push("reload"), none.workers);
  assert.deepEqual(none.log, ["look", "reload"]);
  const away = keeping(false);
  away.reg.update = async () => { throw new TypeError("offline"); };
  await reloadToLatest(() => away.log.push("reload"), away.workers);
  assert.deepEqual(away.log, ["reload"]);
  const stuck = keeping(true, false);
  await reloadToLatest(() => stuck.log.push("reload"), stuck.workers, 20);
  assert.deepEqual(stuck.log, ["look", "skip-waiting", "reload"]);
});
