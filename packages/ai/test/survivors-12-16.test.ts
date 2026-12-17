// Mutation survivors of the 2026-12-15 nightly (bug-reports#16): the assistant panel's "Works today" lines (AI_TODAY).
// What the list is for, not a copy of it: each line is words a person reads, resting on commands DesignLab really
// offers the assistant (DESIGN_COMMANDS, so a line can't claim a command that isn't there), and between them the lines
// name every command it offers (so a working feature is never left off, which would undersell it). The panel shows the
// lines as they are (apps/fission/src/assistant.ts); apps/fission/e2e/ai-today.test.mjs checks the same from the app.
// @fission/design is reached through the workspace link, as packages/testing's tests reach it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DESIGN_COMMANDS } from "@fission/design";
import { AI_FEATURES, AI_TODAY } from "../src/features.ts";

const offered = DESIGN_COMMANDS.map((c) => c.op);

test("DesignLab's Works today lines are words, each resting on commands it really offers", () => {
  const lines = AI_TODAY.design ?? [];
  assert.ok(lines.length >= 3, "the panel lists what works today in DesignLab");
  for (const { line, ops } of lines) {
    assert.equal(typeof line, "string");
    assert.ok(line.trim().length >= 10, `"${line}" says what works, in words`);
    assert.ok(Array.isArray(ops) && ops.length > 0, `"${line}" names the commands it rests on`);
    for (const op of ops) assert.ok(offered.includes(op), `"${line}": ${op} is a command DesignLab offers`);
  }
  // No two lines say the same, and none is also listed as planned.
  assert.equal(new Set(lines.map((l) => l.line)).size, lines.length);
  for (const { line } of lines) assert.ok(!AI_FEATURES.design.includes(line), `"${line}" is listed as both`);
});

test("between them the Works today lines name every command DesignLab offers the assistant", () => {
  const named = new Set((AI_TODAY.design ?? []).flatMap((l) => l.ops));
  assert.deepEqual(offered.filter((op) => !named.has(op)), []);
  // Each command is named by one line only, so each line says what its own commands do.
  assert.equal((AI_TODAY.design ?? []).flatMap((l) => l.ops).length, named.size);
});

test("a line about a command says what that command does", () => {
  // Hand-checked pairs: the line resting on a command must mention what it makes, in the words a person would use.
  const lineFor = (op: string) => (AI_TODAY.design ?? []).find((l) => l.ops.includes(op))?.line ?? "";
  assert.match(lineFor("set_part"), /shapes/i);
  assert.match(lineFor("create_sketch"), /sketch/i);
  assert.match(lineFor("draw_circle"), /circles/i);
  assert.match(lineFor("draw_rectangle"), /rectangles/i);
  assert.match(lineFor("draw_line"), /lines/i);
  assert.match(lineFor("extrude_sketch"), /extrud/i);
  assert.match(lineFor("rename_item"), /renam/i);
  assert.match(lineFor("export_stl"), /STL/);
});
