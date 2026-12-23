// Lost-work hunt 2026-12-22, round 2 (private bug-reports #79): a save that fails part way leaves the file that was
// there (M6-3), a file changed by the person since it was opened is never replaced (M6-4), and a sketch whose face a
// command takes away stays where it last was, in the design saved and in what the client is told (M6-8).
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { nodeFiles, writeWhole } from "../bin/node-files.ts";
import { MemoryFiles, ok, refused, session } from "./helpers.ts";

const bytes = (s: string) => new TextEncoder().encode(s);
const inFolder = (run: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), "mcp-lost-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
/** A disk with room for `room` bytes: the write that passes it takes what fits, the next one fails, as Linux does. */
const fullAfter = (room: number) => (write: (part: Uint8Array) => number, part: Uint8Array) => {
  if (room === 0) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
  const fits = part.subarray(0, Math.min(room, part.length));
  room -= fits.length;
  return write(fits);
};

test("M6-3: a save cut off by a full disk leaves the old file whole and nothing beside it", () =>
  inFolder((dir) => {
    const p = join(dir, "part.spindle");
    writeFileSync(p, "the old design");
    assert.throws(() => writeWhole(p, bytes("a longer new design"), true, fullAfter(8)), /ENOSPC/);
    assert.equal(readFileSync(p, "utf8"), "the old design");
    assert.deepEqual(readdirSync(dir), ["part.spindle"], "no half-written file left");
    // A name with nothing at it: no cut-off file is left there to be taken for a design.
    const fresh = join(dir, "new.spindle");
    assert.throws(() => writeWhole(fresh, bytes("a longer new design"), false, fullAfter(8)), /ENOSPC/);
    assert.equal(existsSync(fresh), false);
    // Room enough, taken in pieces: written whole.
    writeWhole(p, bytes("a longer new design"), true, fullAfter(100));
    assert.equal(readFileSync(p, "utf8"), "a longer new design");
    assert.deepEqual(readdirSync(dir), ["part.spindle"]);
  }));

test("a replaced file keeps its permissions; one that is read-only, or a folder, is refused and left", () =>
  inFolder((dir) => {
    const p = join(dir, "part.spindle");
    writeFileSync(p, "old");
    chmodSync(p, 0o640);
    nodeFiles.write(p, bytes("new"), true);
    assert.equal(statSync(p).mode & 0o777, 0o640);
    mkdirSync(join(dir, "folder.spindle"));
    assert.throws(() => nodeFiles.write(join(dir, "folder.spindle"), bytes("x"), true));
    assert.deepEqual(readdirSync(dir).sort(), ["folder.spindle", "part.spindle"]);
    if (process.getuid?.() === 0) return; // root may write anything
    chmodSync(p, 0o440);
    assert.throws(() => nodeFiles.write(p, bytes("x"), true), /EACCES|EPERM/);
    assert.equal(readFileSync(p, "utf8"), "new");
  }));

test("M6-4: a file the person saved since it was opened is not replaced, and the refusal says what to do", async () => {
  const files = new MemoryFiles();
  const { s: app } = session(files);
  await ok(app, "new_project", { name: "Bracket" });
  await ok(app, "set_part", { shape: "box", width: 20, depth: 10, height: 5 });
  await ok(app, "save_project", { path: "/w/a.spindle" });
  const { s } = session(files);
  await ok(s, "open_project", { path: "/w/a.spindle" });
  // Nothing changed there: saved over, twice in a row (its own save is no surprise to it).
  await ok(s, "rename_item", { item: "Box 1", name: "Base" });
  await ok(s, "save_project", { path: "/w/a.spindle", overwrite: true });
  await ok(s, "rename_item", { item: "Base", name: "Plate" });
  await ok(s, "save_project", { path: "/w/a.spindle", overwrite: true });
  // The person saves newer work there.
  await ok(app, "open_project", { path: "/w/a.spindle" });
  await ok(app, "rename_item", { item: "Plate", name: "Newer" });
  await ok(app, "save_project", { path: "/w/a.spindle", overwrite: true });
  const theirs = files.map.get("/w/a.spindle")!;
  const why = await refused(s, "save_project", { path: "/w/a.spindle", overwrite: true });
  assert.match(why, /changed since/);
  assert.match(why, /another name/);
  assert.equal(files.map.get("/w/a.spindle"), theirs, "the newer work is still there");
  await ok(s, "save_project", { path: "/w/b.spindle" });
  // Deleted meanwhile: there is nothing to lose, so it is written.
  files.map.delete("/w/a.spindle");
  await ok(s, "save_project", { path: "/w/a.spindle" });
  // Another file, never opened here: overwrite true is enough, as before.
  files.map.set("/w/c.spindle", bytes("other"));
  await ok(s, "save_project", { path: "/w/c.spindle", overwrite: true });
  await s.close();
  await app.close();
});

// The file, saved by the app: Box 1 made 40 wide with a circle drawn on its right face (x = 40), then widened to 60, so
// the sketch lies at x = 60. A cylinder has no right face: the sketch stays at 60, as the app leaves it, never back at 40.
test("M6-8: a sketch whose face a command takes away is saved where it last was, and the client is told", async () => {
  const { s, files } = session();
  files.map.set("/w/f.spindle", new Uint8Array(readFileSync(new URL("./files/sketch-on-right-face.spindle", import.meta.url))));
  const opened = await ok(s, "open_project", { path: "/w/f.spindle" });
  assert.ok(opened.timeline.every((t: { warning?: string }) => t.warning === undefined), "nothing to warn of yet");
  const made = await ok(s, "set_part", { shape: "cylinder", width: 60, height: 25 });
  assert.match(made.timeline.find((t: { name: string }) => t.name === "Sketch 1").warning, /face is gone/);
  await ok(s, "save_project", { path: "/w/f.spindle", overwrite: true });
  const sketch = JSON.parse(new TextDecoder().decode(files.map.get("/w/f.spindle"))).workspaces.design.sketches[0];
  assert.equal(sketch.face.frame.origin[0], 40, "where it was first drawn");
  assert.equal(sketch.face.held.origin[0], 60, "where it last was");
  await s.close();
});
