// Splits `npm run e2e` across CI's parallel e2e jobs: `node e2e/shard.mjs 2 3`
// runs the second of three shares, and `npm run e2e` is `shard.mjs 1 1`, all
// of them. The checks are every browser check file in this folder
// (checks.mjs), so a new check runs in some shard without touching CI or
// package.json. Each share runs every one of its checks, even after a failure,
// and fails if any did.
import { spawnSync } from "node:child_process";
import { allChecks } from "./checks.mjs";

/** Seconds each check took on CI: the full run of 30 Dec 2026 on the new look (run 52795493740; about a fifth more than before
 * it, as the bigger 3D view takes longer to draw without a graphics chip; undo, versions and whats-new, which that run didn't
 * reach, are 1.5 times the merge queue's of the same day), to even out the shares; a check not listed counts as `UNKNOWN`.
 * Only the balance depends on them: a wrong or missing entry makes one share slower, never skips a check. Refresh them from a run's
 * shares when one share runs well past the others, or when `heaviest` outgrows `BUDGET` (shard.test.mjs): each share prints its
 * checks' seconds on its last line. */
export const SECONDS = {
  "account.mjs": 270,
  "admin.mjs": 79,
  "app-bar.mjs": 67,
  "app-updated.mjs": 107,
  "assistant.mjs": 199,
  "back-to-design.mjs": 33,
  "beginner-mistakes.mjs": 107,
  "big-saveload.mjs": 15,
  "bodies.mjs": 70,
  "body-colour-copies.mjs": 11,
  "body-colour.mjs": 7,
  "body-mass.mjs": 10,
  "body-numbers.mjs": 13,
  "browser-tabs.mjs": 48,
  "bug-report.mjs": 14,
  "build-area.mjs": 20,
  "build-times.mjs": 49,
  "centre-arc.mjs": 46,
  "chamfer-arrow.mjs": 48,
  "chamfer-face-sketch.mjs": 15,
  "chamfer.mjs": 27,
  "chunk-lost.mjs": 27,
  "click-guard-expert.mjs": 133,
  "click-guard-jobs.mjs": 327,
  "closed-views.mjs": 265,
  "combine-check.mjs": 56,
  "combine-copy.mjs": 24,
  "combine-cut-ask.mjs": 31,
  "combine-history.mjs": 66,
  "combine-level-walls.mjs": 8,
  "combine-move.mjs": 17,
  "combine-pieces.mjs": 19,
  "combine-pins.mjs": 24,
  "combine-refused.mjs": 9,
  "combine-round.mjs": 17,
  "combine-stop.mjs": 48,
  "combine.mjs": 125,
  "command-search-button.mjs": 22,
  "construct-snap.mjs": 33,
  "construct-use.mjs": 34,
  "construct.mjs": 15,
  "copy-svg-face.mjs": 24,
  "copy-svg-hole.mjs": 8,
  "copy-svg.mjs": 14,
  "custom-theme.mjs": 20,
  "cut-names-bodies.mjs": 15,
  "demo-early-test.mjs": 199,
  "demo-tour.mjs": 71,
  "design-defaults.mjs": 22,
  "dialogs.mjs": 40,
  "display-name.mjs": 22,
  "double-press.mjs": 34,
  "duplicate.mjs": 16,
  "edge-lines.mjs": 39,
  "edit-preview.mjs": 8,
  "edit-sides.mjs": 30,
  "example-models.mjs": 53,
  "explode.mjs": 17,
  "export-3mf.mjs": 14,
  "export-failed.mjs": 7,
  "export-rebuilding.mjs": 27,
  "extrude-chooses.mjs": 15,
  "extrude-drag.mjs": 48,
  "extrude-end.mjs": 31,
  "extrude-operation.mjs": 58,
  "extrude-regions.mjs": 68,
  "extrude-several-curved.mjs": 7,
  "extrude-several.mjs": 34,
  "extrude-symmetric.mjs": 26,
  "extrude-through.mjs": 11,
  "extrude-units.mjs": 23,
  "extrude.mjs": 94,
  "face-corner-constraints.mjs": 12,
  "face-edges.mjs": 111,
  "face-hunt.mjs": 32,
  "face-sketch.mjs": 133,
  "failed-steps.mjs": 20,
  "feedback.mjs": 46,
  "file-notice.mjs": 21,
  "files-hunt.mjs": 16,
  "files.mjs": 35,
  "first-user-finds.mjs": 9,
  "fit-tag.mjs": 30,
  "flip-pegs.mjs": 6,
  "follow-side.mjs": 9,
  "framing.mjs": 26,
  "free-placement.mjs": 37,
  "friends.mjs": 18,
  "fusion-picks.mjs": 37,
  "guide.mjs": 235,
  "held-ok.mjs": 20,
  "held-projects.mjs": 77,
  "hidden-edges.mjs": 27,
  "hidden-steps.mjs": 15,
  "history.mjs": 21,
  "home-backdrop.mjs": 207,
  "home.mjs": 4,
  "hunt-22dec-view.mjs": 49,
  "image.mjs": 23,
  "insert.mjs": 55,
  "item-kinds.mjs": 17,
  "journeys.mjs": 127,
  "kept-history.mjs": 66,
  "kernel-lost.mjs": 58,
  "kernel-quiet.mjs": 27,
  "kernel-restart.mjs": 15,
  "key-reach.mjs": 115,
  "landing-kernel.mjs": 21,
  "landing.mjs": 216,
  "laser-face.mjs": 16,
  "laser-page.mjs": 66,
  "laser-select.mjs": 11,
  "later-previews.mjs": 18,
  "layout.mjs": 43,
  "leave-save.mjs": 66,
  "left-out-supports.mjs": 25,
  "library-publish.mjs": 12,
  "light-moves.mjs": 31,
  "linked-house.mjs": 206,
  "live-design.mjs": 230,
  "live-pen.mjs": 79,
  "live-pointers.mjs": 116,
  "live-previews-3.mjs": 44,
  "live-sketch-bodies.mjs": 34,
  "live.mjs": 46,
  "lone-point-reload.mjs": 14,
  "long-part.mjs": 22,
  "lost-work.mjs": 41,
  "many-bodies.mjs": 38,
  "measure.mjs": 24,
  "merged-face-sketch.mjs": 14,
  "mirror-scale.mjs": 32,
  "monkey.mjs": 809,
  "motion.mjs": 9,
  "mouse-presets.mjs": 28,
  "move-bodies.mjs": 22,
  "move-drag.mjs": 74,
  "move-face-sketch.mjs": 24,
  "move-piece-words.mjs": 11,
  "move-result.mjs": 18,
  "move-units.mjs": 12,
  "move.mjs": 53,
  "my-designs.mjs": 172,
  "navigation.mjs": 124,
  "new-face.mjs": 12,
  "no-jumps.mjs": 65,
  "no-webgl.mjs": 7,
  "notice-follow.mjs": 17,
  "off-buttons.mjs": 29,
  "offline-off.mjs": 33,
  "offline.mjs": 154,
  "ok-then-leave.mjs": 15,
  "ok-then-open.mjs": 90,
  "ok-then-save.mjs": 86,
  "open-file.mjs": 32,
  "open-over-build.mjs": 10,
  "open-package.mjs": 28,
  "open-tool-export.mjs": 55,
  "parameters-follow.mjs": 9,
  "parts-follow.mjs": 65,
  "pattern-axis.mjs": 15,
  "pattern.mjs": 41,
  "phone-bars.mjs": 41,
  "phone-file-exports.mjs": 21,
  "phone-float-extrude.mjs": 38,
  "phone-leftovers.mjs": 34,
  "phone-menus.mjs": 25,
  "phone-placeholder.mjs": 8,
  "phone-review.mjs": 17,
  "phone-sheet.mjs": 126,
  "phone-short.mjs": 31,
  "phone-sideways.mjs": 102,
  "phone-sketch-pan.mjs": 16,
  "phone-sketch-row.mjs": 19,
  "phone-sketch-touch.mjs": 136,
  "phone-start.mjs": 52,
  "phone-undo-sheet.mjs": 13,
  "phone-view-fold.mjs": 14,
  "phone-widths.mjs": 46,
  "plane-tint.mjs": 61,
  "point-drag.mjs": 83,
  "presets.mjs": 46,
  "preview-password.mjs": 56,
  "preview-switches.mjs": 23,
  "print-check.mjs": 20,
  "print-log-sync.mjs": 54,
  "print-log.mjs": 18,
  "print-preview.mjs": 74,
  "printer-fits.mjs": 17,
  "project-name.mjs": 16,
  "projection-hunt.mjs": 40,
  "projection.mjs": 20,
  "projects.mjs": 61,
  "pulled-face-follow.mjs": 15,
  "quick-sizes.mjs": 47,
  "reads-back.mjs": 52,
  "refit-angle.mjs": 7,
  "rename.mjs": 57,
  "reopen.mjs": 134,
  "restart-heal.mjs": 10,
  "restart-panels.mjs": 26,
  "restart-speed.mjs": 70,
  "retry-row.mjs": 39,
  "review-page.mjs": 2,
  "save-name.mjs": 35,
  "save-package.mjs": 31,
  "save-picker.mjs": 39,
  "saved-shapes.mjs": 19,
  "screen-reader.mjs": 32,
  "select-all.mjs": 39,
  "select-lists.mjs": 85,
  "selection-panel.mjs": 36,
  "settings-follow.mjs": 62,
  "settings.mjs": 38,
  "share-likes.mjs": 19,
  "share.mjs": 44,
  "shared-browser.mjs": 67,
  "shared-computer.mjs": 63,
  "shell.mjs": 27,
  "shortcuts.mjs": 24,
  "site-hunt-1211.mjs": 93,
  "size-text.mjs": 33,
  "skeleton.mjs": 28,
  "sketch-constraints.mjs": 27,
  "sketch-construction.mjs": 14,
  "sketch-dimensions.mjs": 44,
  "sketch-gap.mjs": 13,
  "sketch-join.mjs": 63,
  "sketch-pixels.mjs": 11,
  "sketch-select.mjs": 17,
  "sketch-session.mjs": 194,
  "sketch-shapes.mjs": 41,
  "sketch-shell.mjs": 32,
  "sketch-tool.mjs": 182,
  "sketch-toolbar.mjs": 78,
  "sketch-units.mjs": 36,
  "sketch-view.mjs": 41,
  "sketch.mjs": 26,
  "slice-live.mjs": 29,
  "slice-opens.mjs": 48,
  "slice-page.mjs": 55,
  "slice-presets.mjs": 15,
  "slice-print-fixes.mjs": 213,
  "slice-print.mjs": 51,
  "slice-settings-fold.mjs": 24,
  "smoke.mjs": 136,
  "snap-control.mjs": 45,
  "snap.mjs": 26,
  "solid-badge.mjs": 13,
  "start-lost.mjs": 17,
  "start-path.mjs": 88,
  "storage-failing.mjs": 86,
  "storage-full.mjs": 216,
  "storage.mjs": 2,
  "styles.mjs": 2,
  "summary-units.mjs": 3,
  "swipe-back.mjs": 77,
  "switching.mjs": 34,
  "tablet-targets.mjs": 43,
  "tabs.mjs": 2,
  "testlab-cases.mjs": 30,
  "testlab-face-list.mjs": 9,
  "testlab-guide-words.mjs": 14,
  "testlab-heat-join.mjs": 16,
  "testlab-heat-limit.mjs": 11,
  "testlab-heat.mjs": 177,
  "testlab-hold-body.mjs": 10,
  "testlab-join.mjs": 16,
  "testlab-new.mjs": 14,
  "testlab-next-face.mjs": 14,
  "testlab-page.mjs": 146,
  "testlab-part-pick.mjs": 57,
  "testlab-phone-frame.mjs": 12,
  "testlab-phone-sheet.mjs": 17,
  "testlab-pro.mjs": 41,
  "testlab-progress.mjs": 96,
  "testlab-quiet.mjs": 28,
  "testlab-situations.mjs": 34,
  "testlab-steps.mjs": 24,
  "testlab-tidy.mjs": 29,
  "theme.mjs": 22,
  "thin-faces.mjs": 22,
  "timeline-card.mjs": 34,
  "timeline-preview.mjs": 18,
  "timeline.mjs": 479,
  "tool-panels.mjs": 90,
  "toolbar.mjs": 70,
  "tooltip.mjs": 45,
  "touch-fingers.mjs": 72,
  "typed-entry.mjs": 78,
  "typing-reaches.mjs": 45,
  "ui-review-quiet.mjs": 20,
  "undo-open-tool.mjs": 46,
  "undo-settle-order.mjs": 19,
  "undo.mjs": 171,
  "units.mjs": 15,
  "versions.mjs": 36,
  "view-menu.mjs": 35,
  "whats-new.mjs": 9,
  "works-now.mjs": 30,
  "workspace-list.mjs": 26,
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
