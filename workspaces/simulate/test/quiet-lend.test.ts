// Quiet while Design rebuilds for TestLab (quiet-lend.ts, 2026-12-12; drone demo step 12: ~200 kernel calls each
// waiting behind a frame of the shown design). `quietLends` wraps the registry so the view is quiet while the owner
// rebuilds a body (facesOf, and withBody until it hands the body to `use`), never while `use` runs (the test itself,
// whose progress the view may draw), and loud again however it ends. Lends inside lends (a heat join borrows each body
// in turn) count, so the view is loud only once none is rebuilding. Hand-worked orders with a stand-in registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodyFaces, BodyReference, FaceReference, LentBody, Project, RepresentationRegistry } from "@fission/core";
import { quietLends } from "../src/quiet-lend.ts";

const FACES = { faces: [], labels: [], found: [] } as unknown as BodyFaces;
const project = {} as Project;
const body = { id: "b" } as unknown as BodyReference;
const refs: readonly FaceReference[] = [];

/** A stand-in registry whose rebuilds wait for `go()`, and the quiet calls heard. */
function setUp() {
  const heard: boolean[] = [];
  const waiting: (() => void)[] = [];
  const go = () => waiting.splice(0).forEach((f) => f());
  const later = () => new Promise<void>((r) => waiting.push(r));
  let fail = false;
  const registry = {
    async facesOf() {
      await later();
      if (fail) throw new Error("the design doesn't build it now");
      return FACES;
    },
    async withBody<T>(_w: string, _p: Project, _b: BodyReference, _r: readonly FaceReference[], use: (lent: LentBody) => Promise<T>) {
      await later();
      if (fail) throw new Error("the design doesn't build it now");
      return use({ handle: 7, faces: FACES } as unknown as LentBody);
    },
    other: () => "kept",
  } as unknown as RepresentationRegistry & { other(): string };
  const quiet = quietLends(registry, (on) => heard.push(on));
  return { heard, go, quiet, failNext: () => (fail = true) };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("facesOf: quiet while the owner rebuilds, loud once it answers; the answer passed through", async () => {
  const { heard, go, quiet } = setUp();
  const asked = quiet.facesOf("design", project, body, refs);
  assert.deepEqual(heard, [true]);
  go();
  assert.equal(await asked, FACES);
  assert.deepEqual(heard, [true, false]);
});

test("facesOf refused: loud again, the refusal passed through", async () => {
  const { heard, go, quiet, failNext } = setUp();
  failNext();
  const asked = quiet.facesOf("design", project, body, refs);
  go();
  await assert.rejects(asked, /doesn't build it now/);
  assert.deepEqual(heard, [true, false]);
});

test("withBody: quiet while the body is rebuilt, loud before `use` runs (the test drawn at full speed), its answer passed through", async () => {
  const { heard, go, quiet } = setUp();
  let quietInUse: boolean | null = null;
  const run = quiet.withBody("design", project, body, refs, async (lent) => {
    quietInUse = heard.at(-1)!;
    return lent.handle * 2;
  });
  assert.deepEqual(heard, [true]);
  go();
  assert.equal(await run, 14);
  assert.equal(quietInUse, false);
  assert.deepEqual(heard, [true, false]); // told once, not again when it ends
});

test("withBody refused before `use`: loud again", async () => {
  const { heard, go, quiet, failNext } = setUp();
  failNext();
  const run = quiet.withBody("design", project, body, refs, async () => 1);
  go();
  await assert.rejects(run, /doesn't build it now/);
  assert.deepEqual(heard, [true, false]);
});

test("a lend inside a lend (a heat join): quiet through both rebuilds, loud only once the inner one is handed over", async () => {
  const { heard, go, quiet } = setUp();
  const run = quiet.withBody("design", project, body, refs, async () => {
    // The outer body is handed over (loud), then the next body is borrowed inside it (quiet again).
    const inner = quiet.withBody("design", project, body, refs, async () => heard.at(-1));
    await tick();
    go();
    return inner;
  });
  go();
  assert.equal(await run, false);
  assert.deepEqual(heard, [true, false, true, false]);
});

test("two rebuilds at once: loud only when both have answered", async () => {
  const { heard, go, quiet } = setUp();
  const a = quiet.facesOf("design", project, body, refs);
  const b = quiet.facesOf("design", project, body, refs);
  assert.deepEqual(heard, [true]); // said once
  go();
  await Promise.all([a, b]);
  assert.deepEqual(heard, [true, false]);
});

test("everything else is the registry's own", () => {
  const { quiet } = setUp();
  assert.equal((quiet as unknown as { other(): string }).other(), "kept");
});
