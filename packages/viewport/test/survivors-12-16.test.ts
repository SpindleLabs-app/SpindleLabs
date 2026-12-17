// Mutation survivors of the 2026-12-15 nightly (bug-reports#19): a pane's quiet frames. Each pane says for itself
// whether the scene may draw quietly (Design's rebuild, TestLab's lend), under a key of its own, so one pane ending
// its quiet never makes another's loud (quiet-frames.ts). The test checks the pane passes its word and its own key on,
// and that a viewer with no quiet frames (a test viewer, an older one) is left alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SharedViewport } from "@fission/core";
import { paneViewports, type PaneCamera } from "../src/pane.ts";

function scene(extra: Partial<SharedViewport> = {}): SharedViewport {
  return { onPick: null, onSketchPointer: null, onExtrudePointer: null, onMovePointer: null, ...extra } as unknown as SharedViewport;
}
const view = () => ({ element: {} as HTMLElement }) as unknown as PaneCamera;

test("each pane's quiet frames reach the viewer with its own key, the same key every time", () => {
  const got: { on: boolean; key: unknown }[] = [];
  const panes = paneViewports(scene({ setQuiet: (on: boolean, key: unknown) => void got.push({ on, key }) } as Partial<SharedViewport>));
  const a = panes(view());
  const b = panes(view());
  a.setQuiet?.(true);
  b.setQuiet?.(true);
  a.setQuiet?.(false);
  assert.deepEqual(got.map((g) => g.on), [true, true, false]);
  // Compared by identity: a's two calls share one key, and b's is another, so a's "false" ends only a's quiet.
  assert.equal(typeof got[0].key, "object");
  assert.notEqual(got[0].key, null);
  assert.ok(got[0].key === got[2].key, "a pane says on and off under one key");
  assert.ok(got[0].key !== got[1].key, "two panes have keys of their own");
});

test("a viewer without quiet frames is left alone: the pane's call does nothing rather than throw", () => {
  const bare = paneViewports(scene())(view());
  assert.doesNotThrow(() => bare.setQuiet?.(true));
  assert.doesNotThrow(() => bare.setQuiet?.(false));
});
