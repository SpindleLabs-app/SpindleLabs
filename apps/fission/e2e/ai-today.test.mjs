// The assistant panel's "Works today" lines (packages/ai/src/features.ts, AI_TODAY) claim only commands the
// workspace really offers the assistant (2026-12-12: an AI summary read the whole list as a roadmap, though
// sketches, extrudes and shapes to size already worked; public text must never undersell, and never overclaim).
// The deliberate breaks claim a command that isn't offered, and a planned line that is really there today.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_TODAY, AI_FEATURES } from "../../../packages/ai/src/features.ts";
import { DESIGN_COMMANDS } from "../../../workspaces/design/src/commands.ts";

const OFFERED = { design: DESIGN_COMMANDS.map((c) => c.op) };

/** Each Works today line's ops that the workspace doesn't offer, as "workspace: op". */
export function unbacked(today, offered) {
  const out = [];
  for (const [w, lines] of Object.entries(today)) {
    for (const { line, ops } of lines) {
      if (ops.length === 0) out.push(`${w}: "${line}" names no command`);
      for (const op of ops) if (!(offered[w] ?? []).includes(op)) out.push(`${w}: ${op}`);
    }
  }
  return out;
}

/** Offered commands no Works today line mentions (a feature that works but is listed nowhere). */
export function unlisted(today, offered) {
  return Object.entries(offered).flatMap(([w, ops]) => ops.filter((op) => !(today[w] ?? []).some((l) => l.ops.includes(op))).map((op) => `${w}: ${op}`));
}

test("every Works today line rests on commands DesignLab really offers, and every offered command is listed", () => {
  assert.ok((AI_TODAY.design ?? []).length >= 3);
  assert.deepEqual(unbacked(AI_TODAY, OFFERED), []);
  assert.deepEqual(unlisted(AI_TODAY, OFFERED), []);
});

test("a planned line doesn't repeat a Works today line", () => {
  for (const [w, lines] of Object.entries(AI_TODAY)) {
    for (const { line } of lines) assert.ok(!AI_FEATURES[w].includes(line), `${w}: "${line}" is listed as both`);
  }
});

test("the checks can fail: a claimed command that isn't offered, and an offered one left out", () => {
  const claimed = { design: [...AI_TODAY.design, { line: "Adding holes", ops: ["add_hole"] }] };
  assert.deepEqual(unbacked(claimed, OFFERED), ["design: add_hole"]);
  assert.deepEqual(unbacked({ design: [{ line: "Something", ops: [] }] }, OFFERED), ['design: "Something" names no command']);
  const left = { design: AI_TODAY.design.filter((l) => !l.ops.includes("export_stl")) };
  assert.deepEqual(unlisted(left, OFFERED), ["design: export_stl"]);
});
