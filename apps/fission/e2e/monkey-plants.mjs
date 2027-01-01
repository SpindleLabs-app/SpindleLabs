// Proof that the monkey tester (monkey.mjs) catches bugs before its clean
// runs are trusted: each plant below is a deliberate mistake in the real
// app's code, one or more for each of the monkey's checks, plus three of the
// timeline model's plants (packages/testing/planted/model-faults.ts). For
// each, this edits the source in place, builds the app into a folder of its
// own (vite only; the kernel's WASM is already built) and puts the file
// back; then it runs the monkey on each build, seeds 1, 2, 3… until one
// fails (MONKEY_WORKERS builds at once, default 3), and prints which check
// caught it and after how many actions. A plant nothing catches is
// reported as missed.
// `monkey.test.mjs` (in `npm test`) checks every plant still applies: each
// text it replaces is in its file exactly once.
//
// Run after `npm run build`, from apps/fission:
//   node --experimental-strip-types --no-warnings e2e/monkey-plants.mjs [plant…]
// MONKEY_PLANT_SEEDS (default 6; a plant's own `seeds` raises it for that
// plant) and MONKEY_STEPS (default 120) bound each hunt. A plant's `focus`
// (MONKEY_FOCUS, monkey-core.mjs nextAction) steers its hunt to the part of
// the app its bug is in, for a plant random seeds seldom reach. `--share K/N` in
// place of names hunts every N-th plant from the K-th (planted/run.ts
// `shareOf`), so the nightly job (nightly.yml `app-plants`, test audit 4 Dec
// AE-4) checks each plant once every N nights.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SKETCHBAR = "workspaces/design/src/styles/sketchbar.css";

/** What each plant breaks, and the monkey check that should catch it. */
export const MONKEY_PLANTS = {
  "throw-on-empty-length": {
    what: "a length box left empty throws instead of saying what to type",
    expect: "no errors",
    // 25a5: on the box's own reading of its text (typed-boxes.ts `mark`), since readLength never sees an empty box: `mark` and `locks` skip one first, so the plant in readLength was dead.
    edits: [{ file: "workspaces/design/src/typed-boxes.ts", find: '    const r = held(f, unitNow());\n    const locked', replace: '    const r = held(f, unitNow());\n    if (r === null) throw new Error("planted: an empty length");\n    const locked' }],
  },
  "bar-forgets-suppressed": {
    what: "the timeline bar draws a suppressed item as if it were built",
    expect: "timeline bar matches the file",
    // Missed in 6 seeds (nightly 10 Dec): at 120 steps a seed seldom has an item and then suppresses it. With `focus`
    // "timeline" the hunt adds solids and suppresses items through file edits and item menus far more often.
    focus: "timeline",
    edits: [{ file: "workspaces/design/src/timeline-bar.ts", find: '    if (item.suppressed) li.dataset.suppressed = "true";', replace: "" }],
  },
  "bodies-ignore-builds": {
    what: "the Bodies group lists every solid, built or not",
    expect: "Bodies group matches the file",
    // In designBodies, which the Bodies group draws from since 35f1 (test audit 4 Dec): planted in bodyFeatures, which only
    // hands solids to other workspaces, the group never changed and 6 seeds missed it.
    edits: [{ file: "workspaces/design/src/browser.ts", find: "if (!building.has(f) || failed.has(f.id)) continue;", replace: "if (failed.has(f.id)) continue;" }],
  },
  "redo-does-nothing": {
    what: "Redo says it redid the step but puts nothing back",
    expect: "undo then redo gives the same file",
    edits: [{ file: "packages/core/src/model/history.ts", find: "      go(index + 1, { kind: \"redo\", label: entries[index + 1].label });", replace: "      index++;" }],
  },
  "escape-keeps-delete-ask": {
    what: "Escape (and Close) no longer closes the delete-ask box",
    expect: "never stuck",
    // Missed in 6 seeds (nightly 6 Dec): the ask needs a sketch an extrude uses, its menu's Delete, then Escape before a
    // click answers it. Missed in 6 again with `focus` "timeline" (private bug-reports #112), which left those steps in a row
    // to chance; "ask" goes for each as soon as the page offers it.
    focus: "ask",
    edits: [{ file: "workspaces/design/src/delete-ask.ts", find: "leave: () => shut(box) }", replace: "leave: () => {} }" }],
  },
  "no-finish-on-phone": {
    what: "at phone width the sketch has no Finish Sketch on screen",
    expect: "never stuck",
    // Missed in seeds 1-6 on main and with 25a3's double-clicks; with them the first seed to catch it at 120 steps is 29 (1-40 hunted 2026-10-19).
    // Missed in 40 (nightly 7 Dec): dead since the phone's tool bar (phone-float.ts, 10-28) put its own Finish Sketch over the
    // view, so the sketch still had a way out. It hides that bar's Finish and Cancel too while a sketch is open; the monkey
    // checks the way out after every action, and `focus` "phone" goes to phone width more often (and only there).
    seeds: 40,
    focus: "phone",
    edits: [{ file: SKETCHBAR, find: ".sketchbar.sketchbar-finish:not(#none) { margin-left: auto; }", replace: ".sketchbar.sketchbar-finish:not(#none) { margin-left: auto; }\n@media (max-width: 640px) { #finish-sketch, .sketch .sketch-finish, #sketch-cancel, body:has(#viewport[data-sketching=\"true\"]) :is(#float-finish, #float-cancel) { display: none !important; } }" }],
  },
  "body-row-off-by-one": {
    what: "a Bodies row selects the next body",
    expect: "selection agrees",
    // Since #192 (no Body rows for failed features) the first seed to catch it at 120 steps is 31 (then 36, 38; 1-40 hunted 2026-10-19).
    seeds: 40,
    edits: [{ file: "workspaces/design/src/browser.ts", find: "  const rows = new Map(bodyRows(doc, failed).flatMap((r) => (bodyHidden(doc, r.body) ? [] : [[r.id, r.body] as const])));", replace: "  const rows = new Map(bodyRows(doc, failed).flatMap((r, i, all) => (bodyHidden(doc, r.body) ? [] : [[r.id, all[(i + 1) % all.length].body] as const])));" }],
  },
  "failed-body-rows": {
    what: "a feature the kernel refused still gets a Body row (bug hunt 2026-10-19, finding 5)",
    expect: "Bodies group matches the file",
    // Missed in 6 seeds (nightly 30 Dec, private bug-reports #116): a file edit gave a solid a size the kernel refuses once in
    // 15, and the sessions had moved on from the one seed that got there. `focus` "refused" makes it every other file edit.
    focus: "refused",
    edits: [{ file: "workspaces/design/src/browser.ts", find: "if (!building.has(f) || failed.has(f.id)) continue;", replace: "if (!building.has(f)) continue;" }],
  },
  "sketch-extrudes-fail": {
    what: "every extrude of a sketch is refused, as if the kernel could not extrude any outline (test audit 4 Dec, AE-3)",
    expect: "failed items match the file",
    // The monkey seldom extrudes a sketch itself; one "add-solid" file edit in four adds a plain one (monkey-core.mjs). At 120
    // steps the first seed to catch it is 7 (then 10, 13; 1-27 hunted 2026-12-04, Perth evening), so 12 seeds.
    seeds: 12,
    // In the rebuild only, so the Extrude panel's preview still works and OK still adds the item (planted in extrude.ts's
    // featureBuild, the preview failed too and OK never added one, so 6 seeds had nothing to judge).
    edits: [{ file: "workspaces/design/src/rebuild.ts", find: '      const asked = await extrudeSpec(kernel, doc, part, index, placed);\n      if ("status" in asked) return asked;', replace: '      const asked = await extrudeSpec(kernel, doc, part, index, placed);\n      if ("status" in asked) return asked;\n      throw new Error("planted: the kernel could not extrude this outline.");' }],
  },
  "top-bar-spills-on-phone": {
    what: "at phone width the top bar is wider than the window",
    expect: "no sideways scrolling",
    // The timeline bar and the toolbar scroll inside their own boxes, so a wide one never widens the page; the top bar does.
    edits: [{ file: "packages/ui/src/theme.css", find: "#topbar h1 { font-size: 16px; margin: 0; white-space: nowrap; }", replace: "#topbar h1 { font-size: 16px; margin: 0; white-space: nowrap; }\n@media (max-width: 400px) { #topbar { min-width: 420px; } }" }],
  },
};

/** The timeline model's plants the monkey should catch too (by name in model-faults.ts). */
// Not "edit-leaks" (25a5): it only shows when a second sketch extrude is edited, which 40 monkey seeds never did (MONKEY_FOCUS=edit too);
// the monkey's "an edit changes only its item" check is there for it, and the timeline sessions and edit-chaos.journey.ts (seed 3) catch it.
const MODEL_PLANTS = {
  // Missed in 6 seeds (nightly 26 Dec): it shows once the newest ids are deleted and a sketch is drawn in. With `focus`
  // "edit" (item menus and double-clicks into sketches) seeds 1, 2, 10 and 11 of the eight hunted on 27 Dec caught it, all by action 73: 12 seeds.
  "reuse-ids": { expect: "ids come from the counter", focus: "edit", seeds: 12 },
  "save-stamps": { expect: "save then open gives the same file" },
  "ignore-marker": { expect: "timeline bar matches the file" },
};

export async function allPlants() {
  const { PLANTS } = await import("../../../packages/testing/planted/model-faults.ts");
  const out = { ...MONKEY_PLANTS };
  for (const [name, hunt] of Object.entries(MODEL_PLANTS)) out[name] = { ...hunt, what: PLANTS[name].what, edits: PLANTS[name].edits };
  return out;
}

const root = new URL("../../../", import.meta.url);
const app = new URL("../", import.meta.url);

/** Applies `edits`, each text found exactly once; returns the files as they were. */
function plant(edits) {
  const before = new Map();
  for (const e of edits) {
    const path = new URL(e.file, root);
    const text = before.has(e.file) ? readFileSync(path, "utf8") : (before.set(e.file, readFileSync(path, "utf8")), readFileSync(path, "utf8"));
    if (text.split(e.find).length !== 2) throw new Error(`${e.file}: the plant's text is not there exactly once: ${e.find}`);
    writeFileSync(path, text.replace(e.find, () => e.replace));
  }
  return before;
}
function restore(before) {
  for (const [file, text] of before) writeFileSync(new URL(file, root), text);
}
/** Builds the app as it is into `outDir` (vite only). */
const build = (outDir) => execFileSync("npx", ["vite", "build", "--logLevel", "error", "--emptyOutDir", "--outDir", outDir], { cwd: app, stdio: "inherit" });
/** One monkey seed on the build in `outDir`: the failing check, or null. */
function hunt(outDir, port, seed, focus) {
  return new Promise((done) => {
    const env = { ...process.env, FISSION_SEED: String(seed), MONKEY_SHRINK: "0", MONKEY_STEPS: process.env.MONKEY_STEPS || "120", MONKEY_NO_REGRESSIONS: "1", MONKEY_OUT: outDir, MONKEY_PORT: String(port), ...(focus && { MONKEY_FOCUS: focus }) };
    let out = "";
    const child = spawn("node", ["e2e/monkey.mjs"], { cwd: app, env });
    child.stdout.on("data", (d) => (out += d));
    child.on("close", () => {
      const m = /FAIL at action (\d+): ([^:]+): (.*)/.exec(out);
      done(m ? { seed, actions: Number(m[1]), caught: m[2], message: m[3].slice(0, 160) } : null);
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const plants = await allPlants();
  const args = process.argv.slice(2);
  const { shareOf } = await import("../../../packages/testing/planted/run.ts");
  const names = args[0] === "--share" && args.length === 2 ? shareOf(Object.keys(plants), args[1]) : args.length ? args : Object.keys(plants);
  for (const name of names) if (!plants[name]) throw new Error(`no plant ${name} (${Object.keys(plants).join(", ")})`);
  console.log(`plants: ${names.join(", ")}`);
  const seeds = Number(process.env.MONKEY_PLANT_SEEDS || 6);
  const workers = Number(process.env.MONKEY_WORKERS || 3);
  const base = mkdtempSync(join(tmpdir(), "monkey-plants-"));
  // Each plant is built into a folder of its own and its file put back at once, so the hunts can run side by side.
  for (const name of names) {
    const before = plant(plants[name].edits);
    try {
      build(join(base, name));
    } finally {
      restore(before);
    }
  }
  const rows = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: workers }, async (_, w) => {
      while (next < names.length) {
        const name = names[next++];
        const p = plants[name];
        let row = { name, what: p.what, expect: p.expect, caught: null };
        for (let seed = 1; seed <= Math.max(seeds, p.seeds ?? 0) && !row.caught; seed++) {
          const found = await hunt(join(base, name), 4230 + w, seed, p.focus);
          if (found) row = { ...row, ...found };
        }
        rows.push(row);
        console.log(row.caught ? `${name}: caught by "${row.caught}" (seed ${row.seed}, action ${row.actions})${row.caught === row.expect ? "" : `, expected "${row.expect}"`}: ${row.message}` : `${name}: MISSED in ${Math.max(seeds, p.seeds ?? 0)} seeds (${p.what})`);
      }
    }),
  );
  rmSync(base, { recursive: true, force: true });
  const missed = rows.filter((r) => !r.caught);
  console.log(missed.length ? `plants: ${missed.length} of ${rows.length} missed` : `plants: all ${rows.length} caught`);
  process.exitCode = missed.length ? 1 : 0;
}
