// The assistant panel's "What it can do" lines (packages/ai/src/features.ts, AI_TODAY) claim only commands the
// workspace really offers the assistant (Export STL isn't one: only the person saves files) (2026-12-12: an AI summary read the whole list as a roadmap, though
// sketches, extrudes and shapes to size already worked; public text must never undersell, and never overclaim).
// The deliberate breaks claim a command that isn't offered, and leave out one that is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_RULES, AI_TODAY } from "../../../packages/ai/src/features.ts";
import { designAIView, partDocument } from "../../../workspaces/design/src/index.ts";

const OFFERED = { design: designAIView(partDocument("box", 40, 30, 20), new Set(), { width: 40, depth: 30, height: 20 }).commands.map((c) => c.op) };

/** Each line's ops that the workspace doesn't offer, as "workspace: op". */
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

/** Offered commands no line mentions (a feature that works but is listed nowhere). */
export function unlisted(today, offered) {
  return Object.entries(offered).flatMap(([w, ops]) => ops.filter((op) => !(today[w] ?? []).some((l) => l.ops.includes(op))).map((op) => `${w}: ${op}`));
}

test("every What it can do line rests on commands DesignLab really offers, and every offered command is listed", () => {
  assert.ok((AI_TODAY.design ?? []).length >= 3);
  assert.deepEqual(unbacked(AI_TODAY, OFFERED), []);
  assert.deepEqual(unlisted(AI_TODAY, OFFERED), []);
});

test("nothing planned is listed, and what it never does is said", () => {
  for (const { line } of Object.values(AI_TODAY).flat()) assert.doesNotMatch(line, /planned|soon|later|STL/i);
  assert.match(AI_RULES.join(" "), /Nothing changes until you press Accept, and Undo takes it back in one step/);
  assert.match(AI_RULES.join(" "), /never starts or sends anything to a printer, laser or CNC machine/);
});

test("the checks can fail: a claimed command that isn't offered, and an offered one left out", () => {
  const claimed = { design: [...AI_TODAY.design, { line: "Adding holes", ops: ["add_hole"] }] };
  assert.deepEqual(unbacked(claimed, OFFERED), ["design: add_hole"]);
  assert.deepEqual(unbacked({ design: [{ line: "Something", ops: [] }] }, OFFERED), ['design: "Something" names no command']);
  const left = { design: AI_TODAY.design.filter((l) => !l.ops.includes("set_part")) };
  assert.deepEqual(unlisted(left, OFFERED), ["design: set_part"]);
});
