// SL #764 item 6 (E-3, app-wide hunt 2026-11-14): Export pressed while an OK was still being checked by the kernel saved
// nothing (right: the tool was still open), but said why in the tool's own error line, which closed with the panel when
// the OK landed: no file and no words. An export now waits for the OK, as Insert and the ways into a tool do
// (ok-then-tool.journey.ts), then saves the design with the OK in it. An OK that is refused leaves its panel open, so
// the export is refused in that panel's words, which stay on screen. On the real kernel, in the app around Design.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionRegistry } from "@fission/core";
import { DOWNLOAD_STL, insertCombine, insertMove, insertPreset, NO_MOVE, partDocument, registerDesignActions, setCombineShown, type DesignDocument } from "@fission/design";
import { registerMeshActions } from "../../../workspaces/design/src/mesh-export.ts";
import { app, kernel } from "./design-app.ts";

setCombineShown(true);
type App = Awaited<ReturnType<typeof app>>;
const saved: { name: string; bytes: Uint8Array }[] = [];

/** Box 1 (10 × 4 × 2) and Box 2 (2 × 6 × 4) moved 4 along x and 1 back along y and z: they cross over x 4..6. */
function start(): DesignDocument {
  const b = insertPreset(partDocument("box", 10, 4, 2), "box", 2, 6, 4);
  return insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x: 4, y: -1, z: -1 }).doc;
}

async function opened(design = start()): Promise<App> {
  // The workspace's own events (properties-reveal) are made with the page's Event, which in a browser is the global one.
  const actions = new ActionRegistry();
  registerDesignActions(actions, (bytes, name) => void saved.push({ name, bytes: bytes.slice() }), async () => {});
  registerMeshActions(actions, (bytes, name) => void saved.push({ name, bytes: bytes.slice() }));
  const a = await app(design, undefined, { actions });
  (globalThis as { Event: unknown }).Event = a.window.Event;
  return a;
}

const body = (id: string) => ({ kind: "body" as const, id });
async function cutReady(a: App) {
  a.$("#modify-menu")!.click();
  await a.settle();
  a.$("#modify-menu-combine")!.click();
  await a.settle();
  a.selection.set([body("body:feature-1")]);
  await a.settle();
  a.selection.set([body("body:feature-1"), body("body:feature-2")]);
  await a.settle();
  const select = a.$("#combine-operation") as HTMLSelectElement;
  select.value = "cut";
  select.dispatchEvent(new a.window.Event("change") as never);
  const keep = a.$("#combine-keep") as HTMLInputElement;
  if (keep.checked) (keep.checked = false), keep.dispatchEvent(new a.window.Event("change") as never);
}

/** The signed volume of a binary STL's triangles (each facing out): Σ a · (b × c) / 6. */
function stlVolume(bytes: Uint8Array): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = v.getUint32(80, true);
  let six = 0;
  for (let t = 0; t < n; t++) {
    const at = 84 + 50 * t + 12;
    const p = (k: number, c: number) => v.getFloat32(at + 12 * k + 4 * c, true);
    const [a, b, c] = [0, 1, 2].map((k) => [p(k, 0), p(k, 1), p(k, 2)]);
    six += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return six / 6;
}

test("hand-worked: Combine's OK then File > Export STL at once saves the design with the Cut in it (waited since SL #819 B-2)", async () => {
  saved.length = 0;
  const a = await opened();
  await cutReady(a);
  (a.$("#combine-ok") as HTMLButtonElement).click();
  await a.command({ op: "export_stl" });
  await a.settle();
  assert.equal(a.doc().timeline.features.filter((f) => f.intent.type === "combine").length, 1, "the Combine is recorded");
  assert.equal(saved.length, 1, `a file is saved (note: ${a.$("#action-note")?.textContent})`);
  // Box 1, 10 · 4 · 2 = 80 mm³, less the cut x 4..6 through its whole depth and height, 2 · 4 · 2 = 16: 64 mm³.
  assert.ok(Math.abs(stlVolume(saved[0].bytes) - 64) < 1e-3, `volume ${stlVolume(saved[0].bytes)}`);
  await a.close();
});

test("Combine's OK then Export 3MF at once: the file is saved once the OK lands", async () => {
  saved.length = 0;
  const a = await opened();
  await cutReady(a);
  (a.$("#combine-ok") as HTMLButtonElement).click();
  a.$("#export-choice-3mf")!.click();
  await a.settle();
  assert.equal(saved.length, 1, `a file is saved (note: ${a.$("#action-note")?.textContent})`);
  assert.match(saved[0].name, /\.3mf$/);
  await a.close();
});

test("Combine's OK then the Selection's Download STL at once: run on the selection as the OK leaves it, and said in words", async () => {
  saved.length = 0;
  const a = await opened();
  await cutReady(a);
  (a.$("#combine-ok") as HTMLButtonElement).click();
  const download = a.$(`[data-action="${DOWNLOAD_STL}"]`) as HTMLButtonElement | null;
  assert.ok(download, "the Selection offers Download STL for the picked bodies");
  download.click();
  await a.settle();
  assert.equal(a.doc().timeline.features.filter((f) => f.intent.type === "combine").length, 1, "the Combine is recorded");
  // The OK clears the selection (pressed a moment later, the button would be gone): nothing to save, and it says so where
  // it stays on screen, never in the closed Combine panel.
  assert.equal(a.selection.items.length, 0);
  assert.equal(saved.length, 0);
  assert.match(a.$("#action-note")?.textContent ?? "", /takes at least one body/);
  await a.close();
});

test("control: Export with the Combine still open and no OK pressed is refused in the panel's own words, which stay", async () => {
  saved.length = 0;
  const a = await opened();
  await cutReady(a);
  await a.command({ op: "export_stl" });
  await a.settle();
  assert.equal(saved.length, 0, "nothing is saved while the tool is open");
  assert.match(a.$("#combine-error")?.textContent ?? a.$("#combine-panel")?.textContent ?? "", /Combine is still open/);
  await a.close();
});

/** The export's own check held back until `go`: on a big part it takes seconds, and the design can change under it. */
function heldCheck() {
  const call = kernel.call;
  let go = () => {};
  const gate = new Promise<void>((r) => (go = r));
  let asked = () => {};
  const reached = new Promise<void>((r) => (asked = r));
  (kernel as { call: unknown }).call = (op: string, ...x: unknown[]) =>
    op === "check_solid" ? (asked(), gate.then(() => (call as (...a: unknown[]) => unknown).call(kernel, op, ...x))) : (call as (...a: unknown[]) => unknown).call(kernel, op, ...x);
  return { go, reached, back: () => void ((kernel as { call: unknown }).call = call) };
}

for (const edit of [true, false])
  test(`bug-reports #66 (D1-1): a size ${edit ? "changed" : "left alone"} while an export is checked: the file is the design at the press, ${edit ? "and it says so, with no Checked solid card beside the new part" : "and its card shows (control)"}`, async () => {
    saved.length = 0;
    const a = await opened();
    a.selection.set([body("body:feature-1")]);
    await a.settle();
    const check = heldCheck();
    try {
      const done = a.command({ op: "export_stl" });
      await check.reached;
      if (edit) {
        const height = a.$("#height") as HTMLInputElement;
        height.value = "30";
        for (const e of ["input", "change", "blur"]) height.dispatchEvent(new a.window.Event(e, { bubbles: true }) as never);
        for (let i = 0; i < 100 && a.doc().timeline.features[0].intent.parameters.height !== 30; i++) await new Promise((r) => setTimeout(r, 10));
        assert.equal(a.doc().timeline.features[0].intent.parameters.height, 30, "Box 1 is 30 high now");
      }
      check.go();
      await done;
      await a.settle();
    } finally {
      check.back();
    }
    assert.equal(saved.length, 1);
    // Both boxes as they were at the press: 10 · 4 · 2 + 2 · 6 · 4 = 80 + 48 = 128 mm³.
    assert.ok(Math.abs(stlVolume(saved[0].bytes) - 128) < 1e-3, `volume ${stlVolume(saved[0].bytes)}`);
    assert.equal(a.$("#solid-badge")!.hidden, edit);
    const note = a.$("#action-note")?.textContent ?? "";
    if (edit) assert.match(note, /The design changed while the file was being made: the file holds it as it was when you pressed Export\./);
    else assert.doesNotMatch(note, /design changed/);
    await a.close();
  });

// Private bug-reports #107 (26 Dec 2026): Design left while the bodies an OK made were still being built. The build ends
// off screen and is not drawn, and an export checked its bodies against the ones drawn before it: the new body was "not
// shown", so no file came, and nothing was said, not even back in Design; a body cut in two gave a file with half of it. The file must come, whole, while Design is away.
// (An Extrude's OK, Export and away: press-pairs.journey.ts.)
for (const format of ["stl", "3mf"] as const)
  test(`bug-reports #107: a size that cuts Box 1 in two, Export ${format.toUpperCase()}, then straight to another workspace: the whole file comes, and its words are there on coming back`, async () => {
    saved.length = 0;
    // Box 1, 5 · 4 · 2, less Box 2's x 4..6 over all its depth and height: one piece, x 0..4. Made 10 wide it is two,
    // x 0..4 and 6..10, each 4 · 4 · 2 = 32 mm³. The second is a new body, with no number until the build is taken in.
    const b = insertPreset(partDocument("box", 5, 4, 2), "box", 2, 6, 4);
    const moved = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, x: 4, y: -1, z: -1 }).doc;
    const a = await opened(insertCombine(moved, "body:feature-1", [`body:${b.id}`], "cut").doc);
    assert.ok(Math.abs(a.volume() - 32) < 1e-6, `one piece at the start: ${a.volume()}`);
    a.selection.set([body("body:feature-1")]);
    await a.settle();
    a.hold(); // a slow kernel: nothing is built until Design is left
    const width = a.$("#width") as HTMLInputElement;
    width.value = "10";
    for (const e of ["input", "change"]) width.dispatchEvent(new a.window.Event(e, { bubbles: true }) as never);
    if (format === "stl") void a.command({ op: "export_stl" });
    else a.$("#export-choice-3mf")!.click();
    a.sleep();
    await a.release();
    assert.equal(a.doc().timeline.features[0].intent.parameters.width, 10);
    assert.equal(saved.length, 1, "a file is saved while Design is away");
    if (format === "stl") assert.ok(Math.abs(stlVolume(saved[0].bytes) - 64) < 1e-3, `volume ${stlVolume(saved[0].bytes)}`);
    await a.away(); // back in Design
    assert.match(a.$("#action-note")?.textContent ?? "", new RegExp(`^Exported .*\\.${format}\\.`), "said on coming back");
    assert.equal(a.$("#solid-badge")!.hidden, false, "with the file's check");
    assert.ok(Math.abs(a.volume() - 64) < 1e-6, `drawn: ${a.volume()}`);
    await a.close();
  });

test("bug-reports #107: an export that can't be made while Design is away says so on coming back", async () => {
  saved.length = 0;
  const a = await opened();
  const call = kernel.call;
  const check = heldCheck();
  try {
    a.$("#export-choice-3mf")!.click();
    await check.reached;
    a.sleep();
    check.go();
    // The file itself fails: the saver throws, as a browser out of space does.
    const push = saved.push;
    saved.push = () => {
      throw new Error("The disk is full.");
    };
    try {
      await a.settle();
    } finally {
      saved.push = push;
    }
  } finally {
    check.back();
  }
  assert.equal(kernel.call, call);
  assert.equal(saved.length, 0);
  await a.away();
  await a.settle();
  assert.match(a.$("#action-note")?.textContent ?? "", /The disk is full\./);
  await a.close();
});
