// checks.mjs: `npm run e2e` finds its browser checks by reading e2e/, so a
// check can never be left out of CI by a forgotten package.json line, and a
// helper module is never run as if it were a check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { allChecks, checkCommands, ELSEWHERE, FIRST, HELPERS, importsTypeScript } from "./checks.mjs";

const here = new URL("./", import.meta.url);
const sources = Object.fromEntries(
  readdirSync(here).filter((f) => f.endsWith(".mjs")).map((f) => [f, readFileSync(new URL(f, here), "utf8")]),
);
const fileOf = (command) => command.slice(command.lastIndexOf("/") + 1);

test("hand-worked: a folder of checks, tests, helpers and files run elsewhere", () => {
  // The folder holds zeta, smoke, alpha (which imports TypeScript), a test, a
  // helper (browser.mjs), the runner (shard.mjs), a seed file and a picture.
  // Kept: alpha, smoke, zeta. smoke goes first, then alpha before zeta by
  // name; alpha imports "./x.ts", so it runs with type stripping.
  const files = ["zeta.mjs", "smoke.mjs", "alpha.mjs", "zeta.test.mjs", "browser.mjs", "shard.mjs", "plate.spindle", "shot.png"];
  const source = { "alpha.mjs": 'import { solve } from "../../packages/core/src/x.ts";' };
  assert.deepEqual(checkCommands(files, (f) => source[f] ?? 'import { launch } from "./browser.mjs";'), [
    "node e2e/smoke.mjs",
    "node --experimental-strip-types --no-warnings e2e/alpha.mjs",
    "node e2e/zeta.mjs",
  ]);
  // A file added to the folder is a check from then on, with no list to edit.
  assert.deepEqual(checkCommands([...files, "new-check.mjs"], () => "").map(fileOf), ["smoke.mjs", "alpha.mjs", "new-check.mjs", "zeta.mjs"]);
});

test("a TypeScript import is told from a JavaScript one", () => {
  for (const yes of ['import { a } from "./a.ts";', "import {a} from '../b/c.ts'", 'const m = await import("./m.ts");', 'import "./side.ts";'])
    assert.equal(importsTypeScript(yes), true, yes);
  for (const no of ['import { a } from "./a.mjs";', 'import { a } from "./a.tsx.mjs";', "// a .ts file", 'const name = "./notes.ts.txt";', ""])
    assert.equal(importsTypeScript(no), false, no);
});

test("the checks found in e2e/ start with smoke, are sorted, exist, and leave out tests, helpers and the rest", () => {
  const all = allChecks();
  const names = all.map(fileOf);
  assert.ok(names.length >= 90, `only ${names.length} checks found`);
  assert.equal(names[0], FIRST);
  assert.deepEqual(names.slice(1), [...names.slice(1)].sort(), "the checks after smoke are not in name order");
  for (const n of names) assert.ok(existsSync(new URL(n, here)), n);
  for (const n of [...HELPERS, ...Object.keys(ELSEWHERE)]) assert.equal(names.includes(n), false, `${n} is run as a check`);
  assert.equal(names.some((n) => n.endsWith(".test.mjs")), false);
  // Named by hand, not read from the lists above: the 40-minute soak, the
  // plants (each breaks the app on purpose), scratch shots, the runner and
  // the launcher must never run in CI's e2e shares.
  for (const n of ["soak.mjs", "soak-plants.mjs", "monkey-plants.mjs", "_shots.mjs", "shard.mjs", "checks.mjs", "browser.mjs"])
    assert.equal(names.includes(n), false, `${n} is run as a check`);
  // The two checks known to import TypeScript keep their flags.
  for (const n of ["sketch-session.mjs", "journeys.mjs"])
    assert.ok(all.includes(`node --experimental-strip-types --no-warnings e2e/${n}`), n);
  assert.ok(all.includes("node e2e/smoke.mjs"));
});

test("every file left out still exists, and every helper is still imported by another file here", () => {
  for (const f of [...HELPERS, ...Object.keys(ELSEWHERE)]) assert.ok(f in sources, `${f} is listed but gone`);
  for (const h of HELPERS) {
    const users = Object.keys(sources).filter((f) => f !== h && sources[f].includes(`"./${h}"`));
    assert.ok(users.length > 0, `${h} is a helper no file imports: a check now, or deleted?`);
  }
});

test("a module other checks import is a helper, so it is not run as a check by mistake", () => {
  // offline.mjs is a check that offline-off.mjs also imports (it runs the same
  // pages with offline mode off), so it is the one check allowed here.
  const importedChecks = new Set(["offline.mjs"]);
  const checks = new Set(allChecks().map(fileOf));
  for (const [f, src] of Object.entries(sources)) {
    for (const m of src.matchAll(/from\s*["']\.\/([a-z0-9_-]+\.mjs)["']/g)) {
      if (checks.has(m[1]) && !importedChecks.has(m[1])) assert.fail(`${f} imports ${m[1]}, which is run as a check: add it to HELPERS`);
    }
  }
});

// Test audit 2026-11-18 E-7: page errors collected and never read, or never listened for, let an uncaught exception after
// the feature's visible part pass. browser.mjs's watchErrors records them and assertNoErrors fails on them.
/** A file's source with every ./*.mjs file it imports, and theirs (a check may listen through a helper). */
function withImports(file, seen = new Set()) {
  // browser.mjs defines the watcher (its own "pageerror" listener), so importing it alone is not listening.
  if (seen.has(file) || !(file in sources) || file === "browser.mjs") return "";
  seen.add(file);
  let all = sources[file];
  for (const m of sources[file].matchAll(/from\s*["']\.\/([a-z0-9_-]+\.mjs)["']/g)) all += "\n" + withImports(m[1], seen);
  return all;
}

test("every check listens for page errors, and every file that watches them with watchErrors asserts on them", () => {
  for (const f of allChecks().map(fileOf)) {
    const src = withImports(f);
    assert.ok(/watchErrors\(|listenErrors\(|["']pageerror["']/.test(src), `${f} never listens for page errors: use watchErrors(page) and assertNoErrors() from browser.mjs`);
  }
  for (const [f, src] of Object.entries(sources)) {
    if (f === "browser.mjs" || f === "checks.test.mjs" || !/\bwatchErrors\(/.test(src)) continue;
    assert.ok(/\bassertNoErrors\(\)/.test(src), `${f} calls watchErrors but never assertNoErrors(): what it records is never read`);
  }
  // The files the audit found blind, held to the shared helper by name.
  for (const f of ["copy-svg-face.mjs", "extrude-several-curved.mjs", "phone-sketch-touch.mjs", "lost-work.mjs", "browser-tabs.mjs", "copy-svg-hole.mjs", "motion.mjs", "select-lists.mjs", "slice-settings-fold.mjs", "styles.mjs", "closed-views.mjs", "open-file.mjs", "save-picker.mjs", "offline.mjs", "offline-off.mjs"])
    assert.ok(/\bwatchErrors\(/.test(sources[f]) && /\bassertNoErrors\(\)/.test(sources[f]), `${f} no longer uses watchErrors and assertNoErrors`);
  // Test audit 2026-12-04 AE-2: a "pageerror" listener that only prints the error passed the check above while an
  // uncaught exception left the check green (open-file, save-picker, offline, offline-off did). Not in a check file.
  for (const [f, src] of Object.entries(sources))
    if (!f.startsWith("_")) assert.ok(!/\.on\(\s*["']pageerror["']\s*,\s*\(?\w*\)?\s*=>\s*console\.log/.test(src), `${f} only prints page errors: use watchErrors(page) and assertNoErrors() from browser.mjs`);
});

test("hand-worked: watchErrors records each kind of error but the allowed and the aborted, and assertNoErrors fails, then starts afresh", async () => {
  const { watchErrors, assertNoErrors, errorsSeen } = await import("./browser.mjs");
  const { EventEmitter } = await import("node:events");
  assertNoErrors(); // nothing recorded yet by this process
  const page = new EventEmitter();
  const context = Object.assign(new EventEmitter(), { newPage() {}, pages: () => [page] });
  assert.equal(watchErrors(context, ["planted on purpose", /^Not saved/]), context);
  page.emit("pageerror", new Error("boom"));
  page.emit("pageerror", new Error("planted on purpose: a crash"));
  page.emit("console", { type: () => "error", text: () => "Not saved: storage full" });
  page.emit("console", { type: () => "warning", text: () => "a warning is not an error" });
  page.emit("console", { type: () => "error", text: () => "late rejection" });
  page.emit("requestfailed", { url: () => "http://x/kernel.wasm", failure: () => ({ errorText: "net::ERR_FAILED" }) });
  page.emit("requestfailed", { url: () => "http://x/a.js", failure: () => ({ errorText: "net::ERR_ABORTED" }) });
  // A page the context opens later is watched too.
  const later = new EventEmitter();
  context.emit("page", later);
  later.emit("pageerror", new Error("in a second tab"));
  // Recorded: boom, late rejection, the .wasm and the second tab; not the two allowed, the warning or the aborted request.
  assert.deepEqual(errorsSeen(), ["uncaught: boom", "console.error: late rejection", "request failed: http://x/kernel.wasm net::ERR_FAILED", "uncaught: in a second tab"]);
  assert.throws(() => assertNoErrors(), /but 4:\n {2}uncaught: boom\n/);
  assertNoErrors(); // the list was emptied by the failure: a later check is not failed again by the same errors
});

test("hand-worked: listenErrors puts uncaught errors and console errors in the check's own list, less the allowed", async () => {
  const { listenErrors, errorsSeen } = await import("./browser.mjs");
  const { EventEmitter } = await import("node:events");
  const page = new EventEmitter();
  const list = [];
  assert.equal(listenErrors(page, list, ["planted on purpose", /^console\.error: Not saved/]), page);
  page.emit("pageerror", new Error("boom"));
  page.emit("pageerror", new Error("planted on purpose: a crash"));
  page.emit("console", { type: () => "error", text: () => "Not saved: storage full" });
  page.emit("console", { type: () => "warning", text: () => "a warning is not an error" });
  page.emit("console", { type: () => "log", text: () => "a log line is not an error" });
  page.emit("console", { type: () => "error", text: () => "caught and logged" });
  page.emit("console", { type: () => "error", text: () => "Failed to load resource: the server responded with a status of 404 (Not Found)" });
  // An uncaught error by its message alone (as the checks' old listener pushed it), a console error marked as one;
  // not the two allowed, the warning, the log line or the browser's own failed-request line. Nothing goes to watchErrors' shared record.
  assert.deepEqual(list, ["boom", "console.error: caught and logged"]);
  assert.deepEqual(errorsSeen(), []);
  // With no allow list every console error counts.
  const bare = [];
  const other = new EventEmitter();
  listenErrors(other, bare);
  other.emit("console", { type: () => "error", text: () => "Not saved: storage full" });
  assert.deepEqual(bare, ["console.error: Not saved: storage full"]);
});

// Test audit 2026-11-18 E-11: a check that skips by ONLY goes through browser.mjs's chosen(), so a file where ONLY matched
// nothing fails instead of printing "all passed" having run no check.
test("every check that reads ONLY does it through chosen()", () => {
  for (const [f, src] of Object.entries(sources)) {
    if (f === "browser.mjs" || f === "checks.test.mjs" || !allChecks().map(fileOf).includes(f)) continue;
    assert.ok(!/process\.env\.ONLY/.test(src), `${f} reads ONLY itself: use chosen(name) from browser.mjs`);
  }
});

test("hand-worked: ONLY matching no check fails the file as it exits; matching one, or unset, does not", async () => {
  const { spawnSync } = await import("node:child_process");
  const browser = new URL("./browser.mjs", import.meta.url).href;
  // A file of two checks, "alpha one" and "beta two", that prints what it ran and exits 0 itself.
  const file = `import { chosen } from ${JSON.stringify(browser)};
    for (const n of ["alpha one", "beta two"]) if (chosen(n)) console.log("ran " + n);
    process.exit(0);`;
  const run = (only) => spawnSync(process.execPath, ["--input-type=module", "-e", file], { env: { ...process.env, ONLY: only }, encoding: "utf8" });
  const none = run("gamma");
  assert.equal(none.status, 1, "ONLY=gamma: no check chosen, so the file fails");
  assert.match(none.stdout, /not ok - ONLY="gamma" matched no check in this file/);
  const one = run("beta");
  assert.equal(one.status, 0);
  assert.equal(one.stdout, "ran beta two\n");
  const all = run("");
  assert.equal(all.status, 0);
  assert.equal(all.stdout, "ran alpha one\nran beta two\n");
});

test("hand-worked: extent and bounds take a mesh of any size, and keep a NaN (test audit 2026-12-04 AE-6)", async () => {
  const { bounds, extent } = await import("./browser.mjs");
  // 300,000 values 0, 1, …, 299,999 in a shuffled order (i * 7 mod 300,000; 7 and 300,000 share no factor, so each comes once):
  // the least is 0 and the most 299,999. Math.min(...list) throws on so many arguments, which is why the loop exists.
  const many = Array.from({ length: 300000 }, (_, i) => (i * 7) % 300000);
  assert.throws(() => Math.min(...many), RangeError);
  assert.deepEqual(extent(many), [0, 299999]);
  // The corners of a 2 × 3 × 4 box from (1, -1, 0): x from 1 to 3, y from -1 to 2, z from 0 to 4.
  const box = [[1, -1, 0], [3, 2, 4], [1, 2, 0], [3, -1, 4]];
  assert.deepEqual(bounds(box), [[1, 3], [-1, 2], [0, 4]]);
  // A NaN anywhere spoils the answer, as Math.min/Math.max do, so a broken STL never reads as in bounds.
  assert.deepEqual(extent([1, NaN, 2]), [NaN, NaN]);
  assert.deepEqual(extent([]), [Infinity, -Infinity]);
});

test("no check spreads an STL's points into Math.min or Math.max (use extent or bounds from browser.mjs)", () => {
  // AE-6: 34 copies of [Math.min(...pts.map((p) => p[i])), …] broke insert.mjs and presets.mjs as "RangeError" once spheres got finer.
  const spread = /Math\.(min|max)\(\.\.\.(\w+\.map\(\(p\) => p\[i\]\)|xs|ys|pts|tris|left)\)/;
  for (const [f, src] of Object.entries(sources)) if (f !== "checks.test.mjs") assert.ok(!spread.test(src), `${f} spreads a point list into Math.min/Math.max: use extent or bounds from browser.mjs`);
});

// Test audit 2026-12-04 AE-2: a check that listens for uncaught exceptions only passes an error the app catches and logs
// with console.error. Each check hears console errors too: watchErrors, listenErrors into its own list, or its own
// "console" listener that keeps the messages of type "error" (most checks have had one since E-7). PAGE_ERRORS_ONLY
// names any check allowed to be deaf to them for now; the list only shrinks: a check that hears them must leave it.
const PAGE_ERRORS_ONLY = [];
test("every check hears console errors too, but the files still listed as not converted", () => {
  const hears = (f) => /\bwatchErrors\(|\blistenErrors\(|\.on\(\s*["']console["'][\s\S]{0,300}?type\(\)\s*={2,3}\s*["']error["']/.test(withImports(f));
  const deaf = allChecks().map(fileOf).filter((f) => !hears(f));
  assert.deepEqual(deaf.filter((f) => !PAGE_ERRORS_ONLY.includes(f)), [], "these checks never hear console errors: use listenErrors(page, errors) or watchErrors(page) from browser.mjs");
  assert.deepEqual(PAGE_ERRORS_ONLY.filter((f) => !deaf.includes(f)), [], "these now hear console errors (or are gone): take them off PAGE_ERRORS_ONLY");
});
