import { test } from "node:test";
import assert from "node:assert/strict";
import { exportMp4, videoWorkspace } from "../src/index.ts";

test("Video is a placeholder and says so", () => {
  assert.equal(videoWorkspace.id, "video");
  assert.equal(videoWorkspace.title, "VideoLab");
  assert.equal(videoWorkspace.status, "placeholder");
  assert.deepEqual(videoWorkspace.commands, []);
  // 30000/1001 fps, one 1920 × 1080 main track with nothing on it yet.
  const sequence = { id: "build", rate: { num: 30000, den: 1001 }, width: 1920, height: 1080, tracks: [{ kind: "main" as const, clips: [] }] };
  assert.throws(() => exportMp4(sequence), /not implemented/);
});
