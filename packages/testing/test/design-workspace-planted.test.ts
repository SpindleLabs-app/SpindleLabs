// The mounted Design workspace, from the test audit of 22 December 2026: work lost or the wrong solid handed over by
// mistakes planted in workspaces/design/src/workspace.ts that no test outside the browser caught. Design in a real DOM
// (happy-dom) on the real kernel, as the live design journeys mount it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectToJson, type Command, type DisplayMesh } from "@fission/core";
import type { DesignDocument } from "@fission/design";
import { liveApp, type LiveApp } from "../journeys/live-app.ts";
import { kernel, meshVolume } from "../journeys/design-app.ts";
import { insertCombine } from "../../../workspaces/design/src/combine.ts";
import { insertPreset, partDocument } from "../../../workspaces/design/src/document.ts";
import { insertMove, NO_MOVE } from "../../../workspaces/design/src/move.ts";
import { EXAMPLES } from "../../../workspaces/design/src/samples.ts";

const width = (c: number) => ({ op: "set_part", shape: "box", width: c }) as unknown as Command;
const ref = (id: string) => ({ kind: "body", id }) as never;
const near = (got: number, want: number) => assert.ok(Math.abs(got - want) <= 1e-6 * want, `${got}, not ${want}`);
const volume = (a: LiveApp) => meshVolume(a.mesh() as DisplayMesh);
const names = (d: DesignDocument) => d.timeline.features.map((f) => f.provenance.self.label);

/** Box 1 (10 × 10 × 10, feature-1) and Box 2 (20 × 20 × 20): 1,000 + 8,000 mm³. */
const twoBoxes = () => {
  const r = insertPreset(partDocument("box", 10, 10, 10), "box", 20, 20, 20);
  return { doc: r.doc, one: "body:feature-1", two: `body:${r.id}` };
};

/** Design open on `start` for `use`, its page the global `document` meanwhile (the Delete key asks what has the focus there). */
async function withApp(start: DesignDocument, use: (a: LiveApp) => Promise<void>) {
  const page = globalThis as { document?: unknown; HTMLElement?: unknown };
  const was = { document: page.document, HTMLElement: page.HTMLElement };
  const a = await liveApp(start);
  const document = a.ctx.browser.ownerDocument;
  Object.assign(page, { document, HTMLElement: (document.defaultView as unknown as typeof globalThis).HTMLElement });
  try {
    await use(a);
  } finally {
    a.close();
    Object.assign(page, was);
  }
}

test("the solids handed to a save are the design's own at every moment of a rebuild: none while it runs, never the last design's", async () => {
  // A 40 mm wide box made 70 wide. Looked at after every promise settled (the new
  // design is called built a few of them before its solids are drawn): whatever is handed over must be as wide as
  // the design it is said to be (a save writes it into the file as that design's shape).
  await withApp(partDocument("box", 40, 30, 20), async (a) => {
    const start = a.doc();
    const wide = () => {
      const drawn = a.view().drawnMeshes!();
      if (drawn === null) return null;
      assert.equal(drawn.design, a.doc());
      const xs = Array.from(drawn.bodies[0].positions as ArrayLike<number>).filter((_, i) => i % 3 === 0);
      const got = Math.max(...xs) - Math.min(...xs);
      near(got, drawn.design === start ? 40 : 70);
      return got;
    };
    assert.equal(wide(), 40);
    const done = a.view().run!(width(70));
    let none = 0;
    for (let turn = 0; turn < 400; turn++) {
      for (let k = 0; k < 40; k++) {
        if (wide() === null) none++;
        await Promise.resolve();
      }
      await new Promise((r) => setImmediate(r));
    }
    await done;
    await a.settle();
    assert.equal(wide(), 70);
    assert.ok(none > 0, "the rebuild was looked at while it ran");
  });
});

test("an edit made while an example downloads stays: the example goes into the design as it is when it arrives", async () => {
  const drone = EXAMPLES.find((e) => e.id === "drone")!;
  const load = drone.load;
  let arrive = (_: string) => {};
  drone.load = () => new Promise<string>((r) => (arrive = r));
  try {
    await withApp(partDocument("box", 40, 30, 20), async (a) => {
      a.$("#insert")!.click();
      a.$("#insert-example-drone")!.click();
      await a.settle();
      await a.view().run!(width(70));
      await a.settle();
      near(volume(a), 70 * 30 * 20);
      arrive(projectToJson({ ...emptyProject("Example"), workspaces: { design: partDocument("box", 10, 10, 10) } }));
      await a.settle();
      assert.equal(a.doc().timeline.features.length, 2);
      near(volume(a), 70 * 30 * 20 + 1000); // 42,000, the widened box, and the example's 1,000
      // Two undo steps, the example first.
      assert.equal(a.shell.history.undo(), "Insert Racing drone frame");
      await a.settle();
      near(volume(a), 70 * 30 * 20);
    });
  } finally {
    drone.load = load;
  }
});

test("two bodies deleted together: asked once, one undo step; a change made while the question is open is never overwritten", async () => {
  const { doc, one, two } = twoBoxes();
  const start = insertPreset(doc, "box", 30, 30, 30).doc; // Box 3, left alone: 27,000 mm³
  for (const changed of [false, true]) {
    await withApp(start, async (a) => {
      a.ctx.selection.set([ref(one), ref(two)]);
      a.view().shortcut!("delete-selection");
      await a.settle();
      assert.ok(a.$("#delete-ask")!.hasAttribute("open"), "asked");
      // Meanwhile the design changes (the assistant's accepted change, a live session): Box 3 made 40 wide, 36,000 mm³.
      if (changed) await a.view().run!(width(40));
      await a.settle();
      a.$("#delete-ask-confirm")!.click();
      await a.settle();
      if (changed) {
        assert.deepEqual(names(a.doc()), ["Box 1", "Box 2", "Box 3"], "the question was about another design: nothing deleted");
        near(volume(a), 1000 + 8000 + 36000);
      } else {
        assert.deepEqual(names(a.doc()), ["Box 3"]);
        near(volume(a), 27000);
        assert.equal(a.shell.history.undo(), "Delete 2 bodies");
        await a.settle();
        assert.deepEqual(names(a.doc()), ["Box 1", "Box 2", "Box 3"]);
      }
    });
  }
});

test("a rectangle drawn while the last rebuild still runs stays: what that rebuild found is never written over it", async () => {
  // A bar cut right through by a tool, not yet built, so its rebuild has a new piece to number into the design. A
  // sketch is started and a rectangle drawn in it before that rebuild is done (drawing starts no rebuild of its own).
  const bar = insertPreset(partDocument("box", 100, 20, 10), "box", 10, 40, 20);
  const placed = insertMove(bar.doc, [`body:${bar.id}`], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  const cut = insertCombine(placed, "body:feature-1", [`body:${bar.id}`], "cut");
  await withApp(partDocument("box", 10, 10, 10), async (a) => {
    const opened = a.shell.open(projectToJson({ ...emptyProject("Cut"), workspaces: { design: cut.doc } }));
    const drawn = (async () => {
      await a.view().run!({ op: "create_sketch", on: "XY" } as unknown as Command);
      await a.view().run!({ op: "draw_rectangle", width: 5, height: 5, x: 0, y: 0 } as unknown as Command);
    })();
    await Promise.all([opened, drawn]);
    await a.settle();
    assert.equal(a.doc().sketches.length, 1);
    assert.equal(a.doc().sketches[0].curves.length, 4, "the rectangle's four sides");
  });
});

test("two colours picked one after the other are two undo steps", async () => {
  const { doc, one } = twoBoxes();
  await withApp(doc, async (a) => {
    a.ctx.selection.set([ref(one)]);
    await a.settle();
    const pick = (title: string) => a.$(`#body-colour .colour-swatch[title="${title}"]`)!.click();
    pick("Red");
    await a.settle();
    pick("Blue");
    await a.settle();
    assert.deepEqual(a.doc().colours, { [one]: "#2f6fdb" });
    assert.equal(a.shell.history.undo(), "Colour Body 1");
    await a.settle();
    assert.deepEqual(a.doc().colours, { [one]: "#d7263d" }, "back to Red, not to grey");
    assert.equal(a.shell.history.undo(), "Colour Body 1");
    await a.settle();
    assert.equal(a.doc().colours, undefined);
  });
});

test("the assistant's change is previewed on the body Accept changes: the last one, whatever body is selected", async () => {
  // Box 1 selected, so the size boxes describe it. A width of 30 goes to the last body, Box 2: 30 × 20 × 20 = 12,000,
  // with Box 1's 1,000 beside it.
  const { doc, one } = twoBoxes();
  await withApp(doc, async (a) => {
    a.ctx.helperKernel = () => ({ call: kernel.call, close() {} }) as never;
    a.ctx.selection.set([ref(one)]);
    await a.settle();
    await a.view().previewCommands!([width(30)]);
    await a.settle();
    near(volume(a), 13000);
    assert.equal(a.doc(), a.ctx.project.workspaces.design);
    assert.deepEqual(names(a.doc()), ["Box 1", "Box 2"], "nothing recorded by a preview");
    await a.view().previewCommands!(null);
    await a.settle();
    near(volume(a), 9000);
    await a.view().run!(width(30));
    await a.settle();
    near(volume(a), 13000);
  });
});
