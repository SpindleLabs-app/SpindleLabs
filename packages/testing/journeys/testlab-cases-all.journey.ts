// TestLab step H5j2, Run all cases on the real kernel: TestLab's page (happy-dom) on Design's own data, through
// Design's real lister, face finder and body lender. A steel block 40 × 30 × 20 mm held at its x = 0 end, three load
// cases: "Pulled" 1000 N along +X on the far end, "Pressed" 500 N down on the top, and "Both" (the two loads together,
// a case of its own: never added up by TestLab). Run all sends each case alone, on one body lent once; the answers are
// linear (small strain, one material), so Both's displacement is Pulled's plus Pressed's at every point to round-off,
// which proves each case got its own loads and only them. The list puts the lowest safety factor first and shows it;
// a tap shows another case's own answer. Every body the run builds is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type DisplayMesh, type KernelCalls, type StressTest, type StressTestResult, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { partDocument, registerDesign, syncGraph } from "@fission/design";
import { mountTestLabPage, readTestLab, setLoad } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";
import { quietHistory } from "../../../workspaces/simulate/test/quiet-history.ts";
import { byHand } from "../../../workspaces/simulate/test/by-hand.ts";

const { Window } = await import("happy-dom");
const real = nodeKernel();
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 4000 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
};

/** The face of `m` whose every corner has coordinate `axis` equal to `at`. */
function faceAt(m: DisplayMesh, axis: number, at: number): number {
  const faces = new Set(m.triangle_faces.filter((_, t) => [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + axis] - at) < 1e-9)));
  assert.equal(faces.size, 1, `one face at ${"xyz"[axis]} = ${at}`);
  return [...faces][0];
}

test("Run all cases on the real kernel: each case alone, Both = Pulled + Pressed at every point, worst first and shown", async () => {
  const before = await real.call("body_count");
  // The kernel the page uses: the real one, each stress test and its answer kept in the order sent.
  const sent: { test: StressTest; answer: StressTestResult }[] = [];
  const kernel: KernelCalls = {
    ...real,
    call: (async (op: string, ...args: unknown[]) => {
      const answer = await (real.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args);
      if (op === "stress_test") sent.push({ test: structuredClone(args[1] as StressTest), answer: answer as StressTestResult });
      return answer;
    }) as KernelCalls["call"],
  };
  const doc = new Window().document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const registry = new RepresentationRegistry();
  registerDesign(registry, real);
  const graph = new DependencyGraph();
  const notes = new ChangeNotes();
  const project = emptyProject();
  const start = partDocument("box", 40, 30, 20);
  project.workspaces.design = start;
  syncGraph(graph, start, null, notes);
  let mesh: DisplayMesh | null = null;
  const viewport = { element: el(), onPick: null as ((p: ViewportPick) => void) | null, showBody: (m: DisplayMesh) => void (mesh = m), showColourMap: () => {}, fit: () => null, setOverlay: () => {}, clearOverlay: () => {} };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, history: quietHistory(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const last = (sel: string) => [...ctx.properties.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const click = async (sel: string) => {
    last(sel)!.click();
    await settle(() => false);
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle(() => false);
  };
  const data = () => readTestLab(project.workspaces.simulate);
  /** The newest load of the study (the one just added) set to `amount` N along `direction`. */
  const setNewest = (amount: number, direction: "+x" | "down") => {
    const s = data().studies[0];
    const r = setLoad(data(), s.id, s.loads.at(-1)!.id, { amount, direction });
    assert.ok("data" in r);
    project.workspaces.simulate = r.data;
  };
  const page = mountTestLabPage(ctx);
  await page.ready;
  await settle(() => false);
  const m = mesh!;
  const held = faceAt(m, 0, 0);
  const far = faceAt(m, 0, 40);
  const top = faceAt(m, 2, 20);
  byHand(ctx.properties);
  const material = last("select[name=material]") as HTMLSelectElement;
  material.value = "steel-a36";
  material.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).Event("change"));
  await click("[data-testlab=pick-held]");
  await tap(held);
  // Case 1, "Pulled": 1000 N along +X on the far end.
  await click("[data-testlab=add-load]");
  await tap(far);
  await click("[data-testlab=pick-load]");
  setNewest(1000, "+x");
  // Case 2, "Pressed": 500 N down on the top.
  await click("[data-testlab=add-case]");
  await click("[data-testlab=add-load]");
  await tap(top);
  await click("[data-testlab=pick-load]");
  setNewest(500, "down");
  // Case 3, "Both": the two loads again, together.
  await click("[data-testlab=add-case]");
  await click("[data-testlab=add-load]");
  await tap(far);
  await click("[data-testlab=pick-load]");
  setNewest(1000, "+x");
  await click("[data-testlab=add-load]");
  await tap(top);
  await click("[data-testlab=pick-load]");
  setNewest(500, "down");
  const s = data().studies[0];
  assert.equal(s.cases?.length, 3);
  assert.deepEqual(s.cases!.map((c) => s.loads.filter((l) => l.case === c.id).length), [1, 1, 2]);
  // The page draws from the data on its next look-up: show the first case so it reads the loads set above.
  await click(`.testlab-case[data-case=${s.cases![0].id}]`);

  await click("[data-testlab=run-all]");
  await settle(() => last("[data-testlab=cancel]") === null && last(".testlab-case-verdicts") !== null);
  assert.equal(last(".testlab-page-status")!.textContent, "");
  assert.equal(sent.length, 3, "one kernel test a case");
  const [pulled, pressed, both] = sent;
  // Each case sent its own loads only, every one with the same holds and material.
  assert.deepEqual(pulled.test.loads, [{ faces: [far], force: [1000, 0, 0] }]);
  assert.deepEqual(pressed.test.loads, [{ faces: [top], force: [0, 0, -500] }]);
  assert.deepEqual(both.test.loads, [{ faces: [far], force: [1000, 0, 0] }, { faces: [top], force: [0, 0, -500] }]);
  for (const x of sent) {
    assert.deepEqual(x.test.held, [held]);
    assert.equal(x.test.youngsModulus, pulled.test.youngsModulus);
    assert.equal(x.test.strength, pulled.test.strength);
  }
  // One mesh for all three (the same body, the same size): the same points in the same order.
  assert.deepEqual(pressed.answer.points, pulled.answer.points);
  assert.deepEqual(both.answer.points, pulled.answer.points);
  // Linear: Both = Pulled + Pressed at every point, to round-off of the biggest movement.
  let worst = 0;
  for (let k = 0; k < both.answer.displacement.length; k++) worst = Math.max(worst, Math.abs(both.answer.displacement[k] - pulled.answer.displacement[k] - pressed.answer.displacement[k]));
  assert.ok(both.answer.maxDisplacement > 0 && worst <= 1e-6 * both.answer.maxDisplacement, `superposition off by ${worst} mm of ${both.answer.maxDisplacement} mm`);

  // Worst first: the list's order is the safety factors', lowest first, and the shown case is that first one.
  const factors = new Map(s.cases!.map((c, i) => [c.id, sent[i].answer.safetyFactor ?? Infinity]));
  const listed = [...ctx.properties.querySelectorAll<HTMLElement>(".testlab-case-verdict")];
  assert.equal(listed.length, 3);
  const ids = listed.map((b) => b.dataset.case!);
  for (let i = 1; i < ids.length; i++) assert.ok(factors.get(ids[i - 1])! <= factors.get(ids[i])!, `${ids[i - 1]} before ${ids[i]}`);
  assert.equal(listed[0].getAttribute("aria-pressed"), "true");
  const worstName = s.cases!.find((c) => c.id === ids[0])!.name;
  assert.equal(last("h2")!.textContent, `Strength test: ${worstName}`);
  const shownFactor = () => last(".testlab-results-factor-value")!.textContent;
  assert.equal(listed[0].querySelector(".testlab-case-verdict-factor")!.textContent, `Safety factor ${shownFactor()}`);
  // A tap shows another case's own answer, with no new test.
  await click(`.testlab-case-verdict[data-case=${ids[2]}]`);
  const best = [...ctx.properties.querySelectorAll<HTMLElement>(".testlab-case-verdict")].find((b) => b.dataset.case === ids[2])!;
  assert.equal(best.getAttribute("aria-pressed"), "true");
  assert.equal(best.querySelector(".testlab-case-verdict-factor")!.textContent, `Safety factor ${shownFactor()}`);
  assert.equal(sent.length, 3);
  assert.equal(last(".testlab-page-state")!.textContent, "Up to date with the design.");

  page.unmount();
  assert.equal(await real.call("body_count"), before, "every body the runs built is freed");
});
