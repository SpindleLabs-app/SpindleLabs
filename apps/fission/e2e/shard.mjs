// Splits `npm run e2e` across CI's parallel e2e jobs: `node e2e/shard.mjs 2 3`
// runs the second of three shares, and `npm run e2e` is `shard.mjs 1 1`, all
// of them. The checks are every browser check file in this folder
// (checks.mjs), so a new check runs in some shard without touching CI or
// package.json. Each share runs every one of its checks, even after a failure,
// and fails if any did.
import { spawnSync } from "node:child_process";
import { allChecks } from "./checks.mjs";

/** Seconds each check took on CI (merge queue run 48541318958, 2026-12-10, all five shares: 10,136 s in all, plus landing.mjs from run 48551949626), to even out the shares; a check not listed counts as `UNKNOWN`.
 * Only the balance depends on them: a wrong or missing entry makes one share slower, never skips a check. Refresh them from a run's
 * shares when one share runs well past the others: each prints its checks' seconds on its last line. */
export const SECONDS = {
  "smoke.mjs": 193,
  "restart-speed.mjs": 100,
  "testlab-quiet.mjs": 60,
  "kernel-quiet.mjs": 60,
  "account.mjs": 82,
  "app-bar.mjs": 50,
  "app-updated.mjs": 65,
  "assistant.mjs": 264,
  "beginner-mistakes.mjs": 75,
  "big-saveload.mjs": 42,
  "bodies.mjs": 93,
  "body-colour.mjs": 13,
  "body-mass.mjs": 9,
  "body-numbers.mjs": 14,
  "browser-tabs.mjs": 33,
  "bug-report.mjs": 7,
  "build-area.mjs": 14,
  "centre-arc.mjs": 36,
  "chamfer-arrow.mjs": 39,
  "chamfer-face-sketch.mjs": 11,
  "chamfer.mjs": 19,
  "closed-views.mjs": 142,
  "combine-check.mjs": 50,
  "combine-copy.mjs": 16,
  "combine-cut-ask.mjs": 15,
  "combine-history.mjs": 62,
  "combine-level-walls.mjs": 10,
  "combine-move.mjs": 12,
  "combine-pieces.mjs": 21,
  "combine-pins.mjs": 21,
  "combine-refused.mjs": 6,
  "combine.mjs": 67,
  "command-search-button.mjs": 14,
  "construct-snap.mjs": 20,
  "construct-use.mjs": 14,
  "construct.mjs": 19,
  "copy-svg-face.mjs": 24,
  "copy-svg-hole.mjs": 7,
  "copy-svg.mjs": 16,
  "custom-theme.mjs": 13,
  "design-defaults.mjs": 7,
  "display-name.mjs": 19,
  "double-press.mjs": 31,
  "duplicate.mjs": 18,
  "edge-lines.mjs": 108,
  "explode.mjs": 11,
  "export-3mf.mjs": 18,
  "export-failed.mjs": 6,
  "export-rebuilding.mjs": 23,
  "extrude-drag.mjs": 41,
  "extrude-operation.mjs": 32,
  "extrude-regions.mjs": 38,
  "extrude-several-curved.mjs": 6,
  "extrude-several.mjs": 10,
  "extrude-symmetric.mjs": 11,
  "extrude-through.mjs": 9,
  "extrude-units.mjs": 18,
  "extrude.mjs": 120,
  "face-corner-constraints.mjs": 10,
  "face-edges.mjs": 51,
  "face-hunt.mjs": 40,
  "face-sketch.mjs": 88,
  "file-notice.mjs": 6,
  "files-hunt.mjs": 17,
  "files.mjs": 38,
  "fit-tag.mjs": 18,
  "framing.mjs": 14,
  "free-placement.mjs": 50,
  "friends.mjs": 17,
  "fusion-picks.mjs": 41,
  "guide.mjs": 214,
  "hidden-edges.mjs": 70,
  "history.mjs": 25,
  "home-backdrop.mjs": 271,
  "home.mjs": 2,
  "image.mjs": 35,
  "insert.mjs": 26,
  "journeys.mjs": 389,
  "kept-history.mjs": 45,
  "kernel-lost.mjs": 32,
  "kernel-restart.mjs": 21,
  "laser-face.mjs": 19,
  "laser-page.mjs": 34,
  "laser-select.mjs": 10,
  "layout.mjs": 40,
  "leave-save.mjs": 55,
  "library-publish.mjs": 11,
  "long-part.mjs": 23,
  "lost-work.mjs": 37,
  "many-bodies.mjs": 45,
  "measure.mjs": 16,
  "merged-face-sketch.mjs": 13,
  "mirror-scale.mjs": 38,
  "monkey.mjs": 668,
  "motion.mjs": 5,
  "mouse-presets.mjs": 22,
  "move-bodies.mjs": 30,
  "move-drag.mjs": 103,
  "move-face-sketch.mjs": 27,
  "move-units.mjs": 13,
  "move.mjs": 51,
  "my-designs.mjs": 121,
  "navigation.mjs": 94,
  "no-webgl.mjs": 7,
  "offline-off.mjs": 20,
  "offline.mjs": 63,
  "ok-then-leave.mjs": 11,
  "ok-then-open.mjs": 82,
  "open-file.mjs": 33,
  "open-tool-export.mjs": 52,
  "parameters-follow.mjs": 8,
  "pattern-axis.mjs": 13,
  "pattern.mjs": 15,
  "phone-community.mjs": 5,
  "phone-placeholder.mjs": 4,
  "phone-file-exports.mjs": 11,
  "phone-float-extrude.mjs": 25,
  "phone-leftovers.mjs": 17,
  "phone-menus.mjs": 15,
  "phone-review.mjs": 6,
  "phone-sheet.mjs": 103,
  "phone-short.mjs": 26,
  "phone-sideways.mjs": 82,
  "phone-sketch-pan.mjs": 11,
  "phone-sketch-row.mjs": 9,
  "phone-sketch-touch.mjs": 99,
  "phone-start.mjs": 12,
  "phone-undo-sheet.mjs": 10,
  "phone-widths.mjs": 21,
  "plane-tint.mjs": 67,
  "point-drag.mjs": 64,
  "presets.mjs": 55,
  "preview-switches.mjs": 15,
  "print-check.mjs": 14,
  "print-log-sync.mjs": 49,
  "print-log.mjs": 18,
  "print-preview.mjs": 173,
  "printer-fits.mjs": 24,
  "project-name.mjs": 7,
  "projection-hunt.mjs": 46,
  "projection.mjs": 28,
  "projects.mjs": 89,
  "refit-angle.mjs": 7,
  "rename.mjs": 64,
  "reopen.mjs": 121,
  "restart-heal.mjs": 14,
  "restart-panels.mjs": 35,
  "retry-row.mjs": 41,
  "review-page.mjs": 2,
  "save-name.mjs": 43,
  "save-picker.mjs": 46,
  "select-all.mjs": 40,
  "select-lists.mjs": 16,
  "settings-follow.mjs": 59,
  "settings.mjs": 14,
  "share-likes.mjs": 12,
  "share.mjs": 49,
  "shell.mjs": 19,
  "shortcuts.mjs": 14,
  "size-text.mjs": 38,
  "skeleton.mjs": 12,
  "sketch-constraints.mjs": 19,
  "sketch-construction.mjs": 11,
  "sketch-dimensions.mjs": 33,
  "sketch-pixels.mjs": 9,
  "sketch-select.mjs": 14,
  "sketch-session.mjs": 245,
  "sketch-shapes.mjs": 48,
  "sketch-shell.mjs": 37,
  "sketch-tool.mjs": 74,
  "sketch-toolbar.mjs": 32,
  "sketch-units.mjs": 41,
  "sketch-view.mjs": 28,
  "sketch.mjs": 19,
  "slice-page.mjs": 83,
  "slice-presets.mjs": 12,
  "slice-print-fixes.mjs": 266,
  "slice-print.mjs": 49,
  "slice-settings-fold.mjs": 32,
  "snap-control.mjs": 25,
  "snap.mjs": 16,
  "solid-badge.mjs": 6,
  "storage-failing.mjs": 67,
  "storage-full.mjs": 137,
  "storage.mjs": 1,
  "styles.mjs": 1,
  "summary-units.mjs": 3,
  "switching.mjs": 37,
  "tablet-targets.mjs": 18,
  "tabs.mjs": 2,
  "testlab-page.mjs": 133,
  "theme.mjs": 15,
  "timeline-card.mjs": 24,
  "timeline.mjs": 377,
  "toolbar.mjs": 33,
  "tooltip.mjs": 21,
  "typed-entry.mjs": 111,
  "undo-open-tool.mjs": 53,
  "undo-settle-order.mjs": 15,
  "undo.mjs": 149,
  "units.mjs": 17,
  "versions.mjs": 28,
  "view-menu.mjs": 22,
  "whats-new.mjs": 4,
  "workspace-list.mjs": 20,
  "combine-round.mjs": 13,
  "testlab-heat-limit.mjs": 14,
  "testlab-steps.mjs": 16,
  "demo-tour.mjs": 72,
  "move-piece-words.mjs": 6,
  "swipe-back.mjs": 57,
  "testlab-heat.mjs": 125,
  "thin-faces.mjs": 11,
  "feedback.mjs": 31,
  "preview-password.mjs": 44,
  "testlab-face-list.mjs": 12,
  "testlab-next-face.mjs": 10,
  "example-models.mjs": 41,
  "phone-view-fold.mjs": 10,
  "testlab-cases.mjs": 29,
  "testlab-join.mjs": 12,
  "ui-review-quiet.mjs": 8,
  "held-projects.mjs": 78,
  "pulled-face-follow.mjs": 17,
  "testlab-heat-join.mjs": 16,
  "testlab-situations.mjs": 28,
  "landing.mjs": 104,
  "build-times.mjs": 150,
};
export const UNKNOWN = 30;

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
