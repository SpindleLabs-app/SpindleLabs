// Every kind of timeline item through every list that goes by kinds
// (bug-reports #69). Each of these lists once forgot one: a Shell's second
// body was drawn but had no row and was left out of the STL (C9-2); a Move
// dragged before a sketch on a Chamfer's or Shell's face carried the boss
// away (C9-3); a Pattern copy's face was offered and then refused (C9-4);
// Pattern refused a body every other tool takes (C9-5). item-kinds-lib.ts
// holds a design for each kind, its volume worked out by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, RepresentationRegistry } from "@fission/core";
import { bodiesChanged } from "../src/body-uses.ts";
import { bodyRows, browserTree } from "../src/browser.ts";
import { setBodyColour } from "../src/body-colour.ts";
import { insertCombine } from "../src/combine.ts";
import { bodyItem, insertPreset, isPatternItem, isPiece, partDocument, readDesignDocument, withRuledNames } from "../src/document.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { COPY_FACE, sketchableFaces, sketchSpot } from "../src/face-pick.ts";
import { itemCalled } from "../src/graph.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern } from "../src/pattern.ts";
import { projectPick } from "../src/projection.ts";
import { registerDesign } from "../src/representations.ts";
import { sceneHit } from "../src/scene.ts";
import { insertShell } from "../src/shell.ts";
import { addFaceSketch, addSketch, drawRectangle, planeOf, projectEdges } from "../src/sketch.ts";
import { timelineBarItems } from "../src/timeline-bar.ts";
import { cardFacts } from "../src/timeline-card.ts";
import { deleteItem, hideBody, reorderItem, suppressItem } from "../src/timeline-edits.ts";
import { A, cube, designOf, faceFacing, kernel, KINDS, look, moved, numbered, row, typesInTheDocument, UP, type Doc } from "./item-kinds-lib.ts";

const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${what}: ${got}, expected ${want}`);
const reopened = (d: Doc) => readDesignDocument(JSON.parse(JSON.stringify(d)));
const rowsOf = (d: Doc, failed: ReadonlySet<string>) => bodyRows(d, failed).map((r) => r.body).sort();

/** The volume (mm³) a binary STL encloses: the sum over its triangles of the signed tetrahedra to the origin. */
function stlVolume(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let sum = 0;
  for (let t = 0; t < v.getUint32(80, true); t++) {
    const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => v.getFloat32(84 + 50 * t + 12 + 12 * k + 4 * i, true)));
    sum += p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]);
  }
  return sum / 6;
}

/** What the other workspaces are given of `d`: each body listed, and the volume of its STL. */
async function handedOver(d: Doc): Promise<number[]> {
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const project = { ...emptyProject("kinds"), workspaces: { design: d } };
  await registry.settled("design", project);
  const out: number[] = [];
  for (const o of registry.objectsOf("design", project)) {
    const { representation } = await registry.deliver(o, ["data"]);
    out.push(stlVolume((representation as unknown as { values: { bytes: Uint8Array } }).values.bytes));
  }
  return out;
}

test("every item type the document knows has a design here", () => {
  const types = typesInTheDocument();
  assert.ok(types.length >= 8 && types.includes("shell"), `read from document.ts: ${types}`);
  const held = new Set(Object.values(KINDS).map((k) => k.type));
  assert.deepEqual(types.filter((t) => t !== "sketch" && !held.has(t)), [], "add a design for it to item-kinds-lib.ts");
});

for (const [kind, { bodies, volume, type }] of Object.entries(KINDS)) {
  test(`${kind}: every body built is in the Bodies list, the STL and what SliceLab is given`, async () => {
    const { doc } = await designOf(kind);
    const seen = await look(doc);
    assert.deepEqual(seen.refused, []);
    assert.equal(seen.ids.length, bodies + 1);
    near(seen.volume, volume + 1000, "built");
    assert.deepEqual(rowsOf(doc, seen.failed), [...seen.ids].sort(), "one row each");
    const given = await handedOver(doc);
    assert.equal(given.length, bodies + 1, "bodies handed over");
    // A round body's STL is its facets', a little inside it: the ball 2 across is held to 2 %, flat bodies to a float's rounding.
    const slack = type === "cylinder" || type === "sphere" ? 0.02 * (volume - 1000) : 0.01;
    assert.ok(Math.abs(given.reduce((a, b) => a + b, 0) - volume - 1000) <= slack, `STL ${given}`);
  });

  test(`${kind}: its item has a name, an icon and a card of its own`, async () => {
    const { doc } = await designOf(kind);
    const at = doc.timeline.features.findIndex((f) => f.intent.type === type);
    const f = doc.timeline.features[at];
    const bar = timelineBarItems(doc).items;
    assert.notEqual(bar[at].icon, "feature");
    assert.notEqual(cardFacts(doc, f, bar[at], at).kind, "Feature");
    const rows = browserTree(doc).flatMap((n) => n.children ?? []);
    assert.notEqual(rows.find((n) => n.id === f.id)?.icon, "feature");
    assert.notEqual(itemCalled(f), "");
    // Its name lost from the file: named after its kind again, never "Item 1".
    const blank = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((x) => (x === f ? { ...x, provenance: { ...x.provenance, self: { ...x.provenance.self, label: "" } } } : x)) } };
    assert.doesNotMatch(withRuledNames(blank).timeline.features[at].provenance.self.label, /^Item/);
  });

  test(`${kind}: every tool takes every body of it, and no body goes missing after`, async () => {
    const { doc, far } = await designOf(kind);
    const before = await look(doc);
    const all = volume + 1000;
    for (const nb of before.list) {
      if (nb.id === far) continue;
      const w = nb.view.volume;
      // What each leaves, by hand: a copy adds the body's volume, a Scale by 2 makes 8 of it, a tool used up takes its own away.
      const tools: Record<string, [() => Doc, number | null]> = {
        Move: [() => moved(doc, nb.id, { y: 40 }), all],
        Scale: [() => insertMove(doc, [nb.id], { ...NO_MOVE, scale: 2 }, "scale").doc, all + 7 * w],
        Duplicate: [() => insertDuplicates(doc, [nb.id]).doc, all + w],
        Mirror: [() => insertDuplicates(doc, [nb.id], "XZ").doc, all + w],
        Pattern: [() => insertPattern(doc, [nb.id], row({ direction: "Y", spacing: 60, count: 3 })).doc, all + 2 * w],
        "Pattern, joined": [() => insertPattern(doc, [nb.id], row({ direction: "Y", spacing: 60, join: true })).doc, all + w],
        "Combine, its target": [() => insertCombine(doc, nb.id, [far], "join").doc, all],
        "Combine, its tool": [() => insertCombine(doc, far, [nb.id], "cut").doc, all - w],
        Colour: [() => setBodyColour(doc, nb.id, "#00ff00"), all],
        Hide: [() => hideBody(doc, nb.id, true), all],
      };
      // Not the kernel's to do yet, or not worked out by hand: a hollow or a cut through a round body.
      if (type !== "sphere" && type !== "cylinder") {
        tools["Shell, sealed"] = [() => insertShell(doc, nb.id, [], 0.2).doc, null];
        tools["Extrude, cut"] = [() => { const s = addSketch(doc, "XY"); return extrudeSketch(drawRectangle(s.doc, s.id, [-300, -300], [300, 300]).doc, s.id, 0.5, false, undefined, { operation: "cut", bodies: [nb.id] }).doc; }, null];
      }
      for (const [tool, [use, want]] of Object.entries(tools)) {
        const what = `${tool} on ${nb.id}`;
        const after = await numbered(use());
        assert.doesNotThrow(() => reopened(after), what);
        const seen = await look(after);
        assert.deepEqual(seen.refused, [], what);
        if (want !== null) near(seen.volume, want, what);
        assert.deepEqual(rowsOf(after, seen.failed), [...seen.ids].sort(), `${what}: one row each`);
      }
    }
  });

  test(`${kind}: with any item suppressed or deleted, the rows are the bodies built`, async () => {
    const { doc } = await designOf(kind);
    for (const f of doc.timeline.features)
      for (const [did, edit] of [["suppress", () => suppressItem(doc, f.id, true)], ["delete", () => deleteItem(doc, f.id)]] as const) {
        const after = await numbered(edit());
        assert.doesNotThrow(() => reopened(after), `${did} ${f.id}`);
        const seen = await look(after);
        assert.deepEqual(rowsOf(after, seen.failed), [...seen.ids].sort(), `${did} ${f.id}`);
      }
  });

  test(`${kind}: a face offered takes a sketch, and no Move of its body goes before that sketch`, async () => {
    const { doc, far } = await designOf(kind);
    const { scene } = await look(doc);
    const offered = new Set(sketchableFaces(scene));
    assert.ok(offered.size >= 6, "at least the far cube's");
    for (let face = 0; face < scene.bodies.reduce((n, b) => n + b.view.faces, 0); face++) {
      const spot = sketchSpot({ face, shift: false }, scene)!;
      const on = scene.bodies[sceneHit(scene, "face", face)!.body];
      if (!offered.has(face)) {
        assert.equal(spot.kind, "refused");
        // Only what a Pattern made, and round faces, take none.
        assert.ok(kind.startsWith("pattern") || on.view.face_types[sceneHit(scene, "face", face)!.index] !== "plane", `face ${face} of ${on.body} is not offered`);
        continue;
      }
      assert.ok(spot.kind === "face");
      const s = addFaceSketch(doc, spot.face, spot.drawn);
      assert.doesNotThrow(() => reopened(s.doc), `a sketch on ${spot.face.plane}`);
      const at = s.doc.timeline.features.findIndex((f) => f.id === s.id);
      const m = insertMove(s.doc, [on.body], { ...NO_MOVE, z: 50 });
      const drag = reorderItem(m.doc, m.id, at);
      assert.ok("refused" in drag, `the Move of ${on.body} went before the sketch on ${spot.face.plane}`);
      assert.match(drag.message, /Sketch \d+ is drawn on .* as it is before Move/);
      // And a Move of another body may go there: the refusal is about this body, not any.
      const other = on.body === far ? A : far;
      const free = insertMove(s.doc, [other], { ...NO_MOVE, z: 50 });
      if (bodyItem(other) !== spot.face.feature) assert.ok("doc" in reorderItem(free.doc, free.id, at), `a Move of ${other} may go before the sketch on ${spot.face.plane}`);
    }
  });
}

test("hand-worked: a block with a hole, hollowed with both ends open, is two tubes in every list", async () => {
  // 40 × 30 × 20 with a 10 × 10 hole, 2 mm walls: the outer tube (40·30 − 36·26)·20 = 5280, the one round the hole (14·14 − 10·10)·20 = 1920.
  const t = insertPreset(partDocument("box", 40, 30, 20), "box", 10, 10, 30);
  const cut = insertCombine(moved(t.doc, `body:${t.id}`, { x: 15, y: 10, z: -5 }), A, [`body:${t.id}`], "cut").doc;
  const shell = insertShell(cut, A, [await faceFacing(cut, A, UP), await faceFacing(cut, A, [0, 0, -1])], 2);
  const doc = reopened(await numbered(shell.doc));
  const seen = await look(doc);
  assert.deepEqual(bodyRows(doc, seen.failed).map((r) => [r.label, r.body]), [["Body 1", A], ["Body 3", `body:${shell.id}/piece:1`]]);
  const given = await handedOver(doc);
  assert.deepEqual(given.map((v) => Math.round(v * 100) / 100).sort((a, b) => a - b), [1920, 5280]);
  // Before any rebuild has answered (a file just opened) the rows are the same.
  assert.equal(bodyRows(doc).length, 2);
  // The Shell failed: it left the block as it was, one body, whatever pieces are numbered.
  assert.deepEqual(bodyRows(doc, new Set([shell.id])).map((r) => r.body), [A]);
  // The rebuild made no such piece (the hole gone since): no row for it.
  assert.deepEqual(bodyRows(doc, new Set([`body:${shell.id}/piece:1`])).map((r) => r.body), [A]);
});

test("a Shell of a body used up before it adds no piece to the list", async () => {
  const { doc } = await designOf("shell in two");
  const shell = doc.timeline.features.find((f) => f.intent.type === "shell")!;
  // The box that is hollowed did not build, so neither its row nor the piece's is there; the far cube's is.
  const rows = bodyRows(doc, new Set(["feature-1"])).map((r) => r.body);
  assert.ok(!rows.includes(A) && !rows.includes(`body:${shell.id}/piece:1`), rows.join());
});

test("a Move of both halves of a Shell warns of nothing once the Shell makes one body again", async () => {
  const { doc } = await designOf("shell in two");
  const shell = doc.timeline.features.find((f) => f.intent.type === "shell")!;
  const move = insertMove(doc, [A, `body:${shell.id}/piece:1`], { ...NO_MOVE, z: 5 });
  assert.equal(((await look(move.doc)).build.results[move.id] as { missing?: unknown }).missing, undefined);
  // Without the hole the cube hollowed is one tube, (100 − 64)·10 = 360, and it holds what was the second.
  const whole = suppressItem(move.doc, doc.timeline.features.find((f) => f.intent.type === "combine")!.id, true);
  const seen = await look(whole);
  const r = seen.build.results[move.id];
  assert.equal(r.status, "built");
  assert.equal((r as { missing?: unknown }).missing, undefined);
  near(seen.list[seen.ids.indexOf(A)].view.volume, 360, "one tube");
});

test("a face a Pattern made says why it takes no sketch, on a copy of its own and joined", async () => {
  for (const kind of ["pattern", "pattern join"]) {
    const { doc } = await designOf(kind);
    const { scene } = await look(doc);
    const pattern = doc.timeline.features.find(isPatternItem)!.id;
    const said = scene.bodies.flatMap((b, k) => b.view.face_types.map((_, i) => sketchSpot({ face: scene.faceStart[k] + i, shift: false }, scene)!)).filter((s) => s.kind === "refused");
    assert.ok(said.length > 0, kind);
    for (const s of said) assert.equal(s.message, COPY_FACE);
    // The reader's rule is the same one: a sketch on such a face is refused, by the item's name.
    assert.throws(() => addFaceSketch(doc, { plane: `face:${pattern}/top`, feature: pattern }, { plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, side: 1 }), { message: "Pattern 1 has no faces of its own to sketch on: pick a face of a body, or a plane." });
  }
});

test("a sketch on the body a joined Pattern copies stays free of the Pattern's loose copies", async () => {
  const { doc } = await designOf("pattern join apart");
  const { scene } = await look(doc);
  const piece = scene.bodies.find((b) => isPiece(b.body))!.body;
  const k = scene.bodies.findIndex((b) => b.body === A);
  const spot = sketchSpot({ face: scene.faceStart[k], shift: false }, scene)!;
  assert.ok(spot.kind === "face");
  const s = addFaceSketch(doc, spot.face, spot.drawn);
  const m = insertMove(s.doc, [piece], { ...NO_MOVE, z: 50 });
  assert.ok("doc" in reorderItem(m.doc, m.id, m.doc.timeline.features.findIndex((f) => f.id === s.id)));
});

test("a sketch following an edge a joined Pattern made stays behind the Moves of the body it is on", async () => {
  const { doc } = await designOf("pattern join");
  const { scene } = await look(doc);
  // The joined block is 15 × 10 × 10: its end at x = 15 is the copy's, so the Pattern's, and so are that face's edges.
  const k = scene.bodies.findIndex((b) => b.body === A);
  const end = scene.bodies[k].view.face_centroids.findIndex((c) => Math.abs(c[0] - 15) < 1e-9);
  const s = addSketch(doc, "XY");
  const pick = projectPick(s.doc, s.id, scene, planeOf("XY"), { face: scene.faceStart[k] + end });
  const pattern = doc.timeline.features.find(isPatternItem)!.id;
  const edges = pick.edges.filter((e) => e.feature === pattern);
  assert.ok(edges.length > 0, "an edge named after the Pattern");
  const held = projectEdges(s.doc, s.id, edges).doc;
  const m = insertMove(held, [A], { ...NO_MOVE, z: 50 });
  const drag = reorderItem(m.doc, m.id, m.doc.timeline.features.findIndex((f) => f.id === s.id));
  assert.ok("refused" in drag);
  assert.equal(drag.message, "Move 2 can't go before Sketch 1: Sketch 1 is following an edge of Box 1 as it is before Move 2");
});

test("two bodies moved together are not taken for one: a later Move of the other may still go before the sketch", async () => {
  const { doc: d0, far } = await designOf("box");
  const doc = insertMove(d0, [A, far], { ...NO_MOVE, y: 5 }).doc;
  const { scene } = await look(doc);
  const spot = sketchSpot({ face: scene.faceStart[scene.bodies.findIndex((b) => b.body === A)], shift: false }, scene)!;
  assert.ok(spot.kind === "face");
  const s = addFaceSketch(doc, spot.face, spot.drawn);
  const m = insertMove(s.doc, [far], { ...NO_MOVE, z: 50 });
  assert.ok("doc" in reorderItem(m.doc, m.id, m.doc.timeline.features.findIndex((f) => f.id === s.id)));
});

test("Pattern takes an Extrude Join's own body only once a rebuild has made and numbered it", async () => {
  // The extrude 20 mm clear of the cube stays a body of its own: its copy 15 mm along makes three 10 mm cubes.
  const fresh = await KINDS["extrude join apart"].make();
  const own = `body:${fresh.timeline.features.at(-1)!.id}`;
  assert.throws(() => insertPattern(fresh, [own], row()), { message: `${own} is not a body in the design` });
  const p = insertPattern(await numbered(fresh), [own], row());
  assert.equal(p.doc.timeline.features.at(-1)!.intent.summary, "2 of Extrude 1 in a row along X, 15 mm apart");
  near((await look(p.doc)).volume, 3000, "three cubes");
});

test("words name items, never ids, and call each kind what it is", async () => {
  const m = insertMove(cube(), [A], { ...NO_MOVE, x: 1 });
  const s = addSketch(m.doc, "XY");
  assert.throws(() => projectEdges(s.doc, s.id, [{ feature: m.id, edge: "top+front", shape: { kind: "point", at: [0, 0] } }]), { message: "Move 1 is not a solid item before Sketch 1 in the timeline, so its edges can't be projected into it" });
  assert.throws(() => projectEdges(s.doc, s.id, [{ feature: "feature-99", edge: "top+front", shape: { kind: "point", at: [0, 0] } }]), /^Error: "?feature-99"? is not a solid item/);
  for (const [kind, words] of [["combine join", "Combine 1 is a combine"], ["chamfer", "Chamfer 1 is a chamfer"], ["shell", "Shell 1 is a shell"], ["pattern", "Pattern 1 is a pattern"], ["move", "Move 1 is a move"]] as const) {
    const { doc } = await designOf(kind);
    const f = doc.timeline.features.find((x) => x.intent.type === KINDS[kind].type)!;
    assert.throws(() => hideBody(doc, `body:${f.id}`, true), { message: `${words}, which has no body of its own to hide` });
    assert.ok(bodiesChanged(f).length > 0 || kind === "pattern");
  }
});
