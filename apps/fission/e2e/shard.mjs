// Splits `npm run e2e` across CI's parallel e2e jobs: `node e2e/shard.mjs 2 3`
// runs the second of three shares, and `npm run e2e` is `shard.mjs 1 1`, all
// of them. The checks are every browser check file in this folder
// (checks.mjs), so a new check runs in some shard without touching CI or
// package.json. Each share runs every one of its checks, even after a failure,
// and fails if any did.
import { spawnSync } from "node:child_process";
import { allChecks } from "./checks.mjs";

/** Seconds each check took on CI: the median of ten merge queue runs of 17 Dec 2026 (runs 49951428247 to 49988112121, every
 * share of each; 9,992 s in all, monkey.mjs alone 702), to even out the shares; a check not listed counts as `UNKNOWN`.
 * Only the balance depends on them: a wrong or missing entry makes one share slower, never skips a check. Refresh them from a run's
 * shares when one share runs well past the others, or when `heaviest` outgrows `BUDGET` (shard.test.mjs): each share prints its
 * checks' seconds on its last line. */
export const SECONDS = {
  "account.mjs": 61,
  "admin.mjs": 25,
  "app-bar.mjs": 29,
  "app-updated.mjs": 62,
  "assistant.mjs": 198,
  "beginner-mistakes.mjs": 48,
  "big-saveload.mjs": 29,
  "bodies.mjs": 72,
  "body-colour-copies.mjs": 6,
  "body-colour.mjs": 8,
  "body-mass.mjs": 7,
  "body-numbers.mjs": 10,
  "browser-tabs.mjs": 34,
  "bug-report.mjs": 6,
  "build-area.mjs": 11,
  "build-times.mjs": 165,
  "centre-arc.mjs": 26,
  "chamfer-arrow.mjs": 30,
  "chamfer-face-sketch.mjs": 8,
  "chamfer.mjs": 25,
  "chunk-lost.mjs": 22,
  "click-guard-expert.mjs": 90,
  "click-guard-jobs.mjs": 200,
  "closed-views.mjs": 106,
  "combine-check.mjs": 49,
  "combine-copy.mjs": 19,
  "combine-cut-ask.mjs": 12,
  "combine-history.mjs": 57,
  "combine-level-walls.mjs": 6,
  "combine-move.mjs": 11,
  "combine-pieces.mjs": 12,
  "combine-pins.mjs": 17,
  "combine-refused.mjs": 5,
  "combine-round.mjs": 9,
  "combine-stop.mjs": 123,
  "combine.mjs": 64,
  "command-search-button.mjs": 11,
  "construct-snap.mjs": 16,
  "construct-use.mjs": 17,
  "construct.mjs": 13,
  "copy-svg-face.mjs": 19,
  "copy-svg-hole.mjs": 5,
  "copy-svg.mjs": 11,
  "custom-theme.mjs": 12,
  "demo-early-test.mjs": 188,
  "demo-tour.mjs": 61,
  "design-defaults.mjs": 8,
  "display-name.mjs": 13,
  "double-press.mjs": 28,
  "duplicate.mjs": 12,
  "edge-lines.mjs": 69,
  "edit-preview.mjs": 8,
  "edit-sides.mjs": 30,
  "example-models.mjs": 53,
  "explode.mjs": 12,
  "export-3mf.mjs": 14,
  "export-failed.mjs": 4,
  "export-rebuilding.mjs": 16,
  "extrude-chooses.mjs": 12,
  "extrude-drag.mjs": 29,
  "extrude-operation.mjs": 22,
  "extrude-regions.mjs": 30,
  "extrude-several-curved.mjs": 4,
  "extrude-several.mjs": 6,
  "extrude-symmetric.mjs": 7,
  "extrude-through.mjs": 12,
  "extrude-units.mjs": 12,
  "extrude.mjs": 75,
  "face-corner-constraints.mjs": 6,
  "face-edges.mjs": 54,
  "face-hunt.mjs": 27,
  "face-sketch.mjs": 85,
  "feedback.mjs": 22,
  "file-notice.mjs": 4,
  "files-hunt.mjs": 14,
  "files.mjs": 31,
  "fit-tag.mjs": 15,
  "framing.mjs": 12,
  "free-placement.mjs": 34,
  "friends.mjs": 9,
  "fusion-picks.mjs": 36,
  "guide.mjs": 231,
  "held-ok.mjs": 30,
  "held-projects.mjs": 74,
  "hidden-edges.mjs": 46,
  "history.mjs": 23,
  "home-backdrop.mjs": 266,
  "home.mjs": 2,
  "hunt-22dec-view.mjs": 45,
  "image.mjs": 29,
  "insert.mjs": 27,
  "item-kinds.mjs": 26,
  "journeys.mjs": 203,
  "key-reach.mjs": 75,
  "kept-history.mjs": 36,
  "kernel-lost.mjs": 40,
  "kernel-quiet.mjs": 21,
  "kernel-restart.mjs": 12,
  "landing-kernel.mjs": 14,
  "landing.mjs": 154,
  "laser-face.mjs": 15,
  "laser-page.mjs": 34,
  "laser-select.mjs": 11,
  "later-previews.mjs": 14,
  "layout.mjs": 30,
  "leave-save.mjs": 57,
  "left-out-supports.mjs": 25,
  "library-publish.mjs": 11,
  "live-design.mjs": 185,
  "live-pen.mjs": 46,
  "live-pointers.mjs": 179,
  "live-previews-3.mjs": 27,
  "live.mjs": 53,
  "long-part.mjs": 19,
  "lost-work.mjs": 41,
  "many-bodies.mjs": 29,
  "measure.mjs": 11,
  "merged-face-sketch.mjs": 8,
  "mirror-scale.mjs": 27,
  "monkey.mjs": 702,
  "motion.mjs": 5,
  "mouse-presets.mjs": 14,
  "move-bodies.mjs": 19,
  "move-drag.mjs": 81,
  "move-face-sketch.mjs": 16,
  "move-piece-words.mjs": 6,
  "move-units.mjs": 7,
  "move.mjs": 36,
  "my-designs.mjs": 116,
  "navigation.mjs": 87,
  "new-face.mjs": 20,
  "no-jumps.mjs": 34,
  "no-webgl.mjs": 6,
  "notice-follow.mjs": 4,
  "offline-off.mjs": 17,
  "offline.mjs": 49,
  "ok-then-leave.mjs": 10,
  "ok-then-open.mjs": 84,
  "open-file.mjs": 25,
  "open-tool-export.mjs": 38,
  "parameters-follow.mjs": 6,
  "parts-follow.mjs": 20,
  "pattern-axis.mjs": 8,
  "pattern.mjs": 26,
  "phone-file-exports.mjs": 7,
  "phone-float-extrude.mjs": 19,
  "phone-leftovers.mjs": 17,
  "phone-menus.mjs": 15,
  "phone-placeholder.mjs": 3,
  "phone-review.mjs": 5,
  "phone-sheet.mjs": 104,
  "phone-short.mjs": 21,
  "phone-sideways.mjs": 63,
  "phone-sketch-pan.mjs": 12,
  "phone-sketch-row.mjs": 8,
  "phone-sketch-touch.mjs": 85,
  "phone-start.mjs": 10,
  "phone-undo-sheet.mjs": 8,
  "phone-bars.mjs": 15,
  "phone-view-fold.mjs": 8,
  "phone-widths.mjs": 19,
  "plane-tint.mjs": 65,
  "point-drag.mjs": 42,
  "presets.mjs": 41,
  "preview-password.mjs": 32,
  "preview-switches.mjs": 11,
  "print-check.mjs": 10,
  "print-log-sync.mjs": 48,
  "print-log.mjs": 12,
  "print-preview.mjs": 101,
  "printer-fits.mjs": 14,
  "project-name.mjs": 7,
  "projection-hunt.mjs": 36,
  "projection.mjs": 14,
  "projects.mjs": 53,
  "pulled-face-follow.mjs": 9,
  "reads-back.mjs": 20,
  "refit-angle.mjs": 5,
  "rename.mjs": 50,
  "reopen.mjs": 99,
  "restart-heal.mjs": 10,
  "restart-panels.mjs": 22,
  "restart-speed.mjs": 65,
  "retry-row.mjs": 36,
  "review-page.mjs": 1,
  "save-name.mjs": 30,
  "save-picker.mjs": 31,
  "screen-reader.mjs": 25,
  "select-all.mjs": 33,
  "select-lists.mjs": 9,
  "settings-follow.mjs": 54,
  "settings.mjs": 8,
  "share-likes.mjs": 9,
  "share.mjs": 30,
  "shared-computer.mjs": 95,
  "shell.mjs": 19,
  "shortcuts.mjs": 13,
  "site-hunt-1211.mjs": 55,
  "size-text.mjs": 22,
  "skeleton.mjs": 9,
  "sketch-constraints.mjs": 18,
  "sketch-construction.mjs": 10,
  "sketch-dimensions.mjs": 24,
  "sketch-join.mjs": 40,
  "sketch-pixels.mjs": 9,
  "sketch-select.mjs": 10,
  "sketch-session.mjs": 163,
  "sketch-shapes.mjs": 33,
  "sketch-shell.mjs": 25,
  "sketch-tool.mjs": 75,
  "sketch-toolbar.mjs": 33,
  "sketch-units.mjs": 38,
  "sketch-view.mjs": 22,
  "sketch.mjs": 12,
  "slice-live.mjs": 16,
  "slice-opens.mjs": 45,
  "slice-page.mjs": 49,
  "slice-presets.mjs": 13,
  "slice-print-fixes.mjs": 201,
  "slice-print.mjs": 33,
  "slice-settings-fold.mjs": 23,
  "smoke.mjs": 129,
  "snap-control.mjs": 21,
  "snap.mjs": 17,
  "solid-badge.mjs": 6,
  "start-path.mjs": 52,
  "storage-failing.mjs": 58,
  "storage-full.mjs": 129,
  "storage.mjs": 1,
  "styles.mjs": 1,
  "summary-units.mjs": 4,
  "swipe-back.mjs": 63,
  "switching.mjs": 27,
  "tablet-targets.mjs": 14,
  "tabs.mjs": 1,
  "testlab-cases.mjs": 24,
  "testlab-face-list.mjs": 8,
  "testlab-guide-words.mjs": 12,
  "testlab-heat-join.mjs": 11,
  "testlab-heat-limit.mjs": 12,
  "testlab-heat.mjs": 112,
  "testlab-join.mjs": 9,
  "testlab-new.mjs": 12,
  "testlab-next-face.mjs": 9,
  "testlab-page.mjs": 114,
  "testlab-part-pick.mjs": 25,
  "testlab-phone-frame.mjs": 9,
  "testlab-phone-sheet.mjs": 14,
  "testlab-progress.mjs": 29,
  "testlab-pro.mjs": 60,
  "testlab-quiet.mjs": 27,
  "testlab-situations.mjs": 21,
  "testlab-steps.mjs": 14,
  "testlab-tidy.mjs": 22,
  "theme.mjs": 14,
  "thin-faces.mjs": 14,
  "timeline-card.mjs": 19,
  "timeline-preview.mjs": 12,
  "timeline.mjs": 286,
  "toolbar.mjs": 21,
  "tooltip.mjs": 12,
  "touch-fingers.mjs": 75,
  "typed-entry.mjs": 82,
  "typing-reaches.mjs": 60,
  "ui-review-quiet.mjs": 6,
  "undo-open-tool.mjs": 48,
  "undo-settle-order.mjs": 11,
  "undo.mjs": 132,
  "units.mjs": 11,
  "versions.mjs": 26,
  "view-menu.mjs": 14,
  "whats-new.mjs": 3,
  "workspace-list.mjs": 15,
};
export const UNKNOWN = 30;

/** The most seconds of checks, by `SECONDS`, that one share may plan for: 60% of the e2e job's 45-minute limit. On busy runners
 * the same checks run slower: on 17 Dec 2026 one share took 1.31 times its planned seconds and was cancelled at the limit, with no
 * check failing (pull request 1051 left the queue). 1,620 s times 1.31 is about 35 minutes, leaving room for the job's set-up. When
 * the checks outgrow it, shard.test.mjs fails: add a share in ci.yml (its matrix, name and `shard.mjs <k> <n>`), never a longer limit. */
export const BUDGET = 1620;

/** The planned seconds of the heaviest of `n` shares. */
export function heaviest(cmds, n, seconds = SECONDS) {
  const cost = (c) => seconds[fileOf(c)] ?? UNKNOWN;
  return Math.max(...shares(cmds, n, seconds).map((s) => s.reduce((t, c) => t + cost(c), 0)));
}

/** The file a command runs, e.g. "smoke.mjs". */
export const fileOf = (command) => command.slice(command.lastIndexOf("/") + 1);

/** `cmds` dealt into `n` shares, longest first onto the lightest share; every command lands in exactly one, in the order given. */
export function shares(cmds, n, seconds = SECONDS) {
  if (!Number.isInteger(n) || n < 1) throw new Error(`shard count must be a whole number from 1: ${n}`);
  const cost = (c) => seconds[fileOf(c)] ?? UNKNOWN;
  const order = cmds.map((c, i) => i).sort((a, b) => cost(cmds[b]) - cost(cmds[a]) || a - b);
  const load = Array(n).fill(0);
  const owner = [];
  for (const i of order) {
    let k = 0;
    for (let j = 1; j < n; j++) if (load[j] < load[k]) k = j;
    owner[i] = k;
    load[k] += cost(cmds[i]);
  }
  return load.map((_, k) => cmds.filter((_, i) => owner[i] === k));
}

/** Why a share must not run with this environment, or null. Nineteen checks
 * skip every case whose name lacks `ONLY`, so a leftover ONLY would run none
 * of them and still pass (test audit E-11): a share runs every check. */
export function refusal(env) {
  return env.ONLY ? `ONLY is set (${JSON.stringify(env.ONLY)}): a share runs every check, so unset it` : null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const why = refusal(process.env);
  if (why) {
    console.log(why);
    process.exit(1);
  }
  const [k, n] = process.argv.slice(2).map(Number);
  if (!Number.isInteger(k) || k < 1 || k > n) throw new Error(`usage: node e2e/shard.mjs <1..n> <n>, got ${k} ${n}`);
  const mine = shares(allChecks(), n)[k - 1];
  console.log(`e2e share ${k} of ${n}: ${mine.map(fileOf).join(", ")}`);
  const failed = [];
  const took = [];
  for (const c of mine) {
    console.log(`\n=== ${c}`);
    const start = Date.now();
    const r = spawnSync(c, { shell: true, stdio: "inherit" });
    took.push(`${fileOf(c)} ${Math.round((Date.now() - start) / 1000)} s`);
    if (r.status !== 0) failed.push(fileOf(c));
  }
  console.log(`\n${took.join(", ")}`);
  if (failed.length) {
    console.log(`FAILED: ${failed.join(", ")}`);
    process.exit(1);
  }
}
