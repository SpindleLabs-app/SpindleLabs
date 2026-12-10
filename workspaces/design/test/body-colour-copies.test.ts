// Step 66b3: a body made from a coloured one starts in its colour. A
// Duplicate's or a Mirror's copy takes it when put in; a piece (a Combine's
// or an extrude's Cut that splits its target, a Shell that falls apart, a
// Pattern's copies) takes the colour of the body it came from when it is
// first numbered, as the workspace takes a rebuild in (`takenInDoc`). From
// then on the colour is the new body's own: recoloured or greyed, it stays
// so, and the source's later colour is not carried over. Hand-worked cases
// on the real kernel first, then seeded sessions against a plain model.

import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectFromJson, projectToJson } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { insertPreset, numberBodies, numberPieces, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { copiesOf, insertDuplicates } from "../src/duplicate.ts";
import { insertCombine } from "../src/combine.ts";
import { insertMove, NO_MOVE } from "../src/move.ts";
import { insertPattern, type PatternValues } from "../src/pattern.ts";
import { insertShell } from "../src/shell.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { deleteItem } from "../src/timeline-edits.ts";
import { colourOf, PALETTE, setBodyColour } from "../src/body-colour.ts";
import { namedBody } from "../src/built-body.ts";
import { BodyCache, builtPieceSources, rebuildTimeline, takenInDoc } from "../src/rebuild.ts";

const kernel = nodeKernel();
const SEEDS = Number(process.env.COPY_COLOUR_SEED);
const [RED, BLUE, GREEN] = ["Red", "Blue", "Green"].map((n) => PALETTE.find((p) => p.name === n)!.hex);

const DESIGN = [{ id: "design" as const, readData: readDesignDocument }];
const reopen = (d: DesignDocument) => projectFromJson(projectToJson({ ...emptyProject("Colours"), workspaces: { design: d } }), DESIGN).workspaces.design as DesignDocument;
const json = (d: DesignDocument) => JSON.parse(JSON.stringify(d)) as Record<string, unknown>;

/** `doc` rebuilt on the real kernel and taken in as the workspace takes it (pieces numbered, coloured, remembered). */
async function taken(doc: DesignDocument): Promise<{ doc: DesignDocument; ids: string[] }> {
  const cache = new BodyCache(kernel);
  try {
    const build = await rebuildTimeline(doc, cache, kernel);
    for (const [id, r] of Object.entries(build.results)) assert.ok(r.status === "built" || r.status === "suppressed", `${id}: ${JSON.stringify(r)}`);
    return { doc: takenInDoc(doc, build), ids: Object.keys(build.bodies).sort() };
  } finally {
    await cache.close();
  }
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Duplicate and Mirror ----

test("hand-worked: a copy of a red box is red, a mirrored copy of a blue one blue, a copy of a grey one grey; each its own after", () => {
  // Box 1 red, Box 2 blue, Box 3 left grey.
  let d = partDocument("box", 10, 10, 10);
  const a = `body:${d.timeline.features[0].id}`;
  const two = insertPreset(d, "box", 5, 5, 5);
  const three = insertPreset(two.doc, "box", 3, 3, 3);
  const b = `body:${two.id}`;
  const c = `body:${three.id}`;
  d = setBodyColour(setBodyColour(three.doc, a, RED), b, BLUE);
  const dup = insertDuplicates(d, [a, c]);
  const [ca, cc] = copiesOf(dup.ids);
  assert.equal(colourOf(dup.doc, ca), RED, "the red box's copy");
  assert.equal(colourOf(dup.doc, cc), null, "the grey box's copy");
  assert.deepEqual(dup.doc.colours, { [a]: RED, [b]: BLUE, [ca]: RED });
  const mir = insertDuplicates(dup.doc, [b], "XZ");
  const [mb] = copiesOf(mir.ids);
  assert.equal(colourOf(mir.doc, mb), BLUE, "the blue box's mirror image");
  // Its own from now on: the source recoloured leaves the copy; the copy greyed stays grey; saved and opened, the same.
  let after = setBodyColour(mir.doc, a, GREEN);
  assert.equal(colourOf(after, ca), RED, "the source recoloured, the copy keeps its red");
  after = setBodyColour(after, ca, null);
  assert.equal(colourOf(after, ca), null, "greyed, the copy is grey");
  assert.equal(colourOf(after, a), GREEN, "and the source keeps its own");
  assert.deepEqual(reopen(after), json(after));
  // Deleting the copy's Duplicate takes its colour with it; the source's stays.
  const gone = deleteItem(mir.doc, mir.ids[0]);
  assert.equal(colourOf(gone, mb), null);
  assert.equal(colourOf(gone, b), BLUE);
});

test("a copy of a piece takes the piece's colour", async () => {
  // A bar cut through by a slot: the far end is Combine 1's piece 1, coloured green, then duplicated.
  let d = partDocument("box", 100, 20, 10);
  const bar = `body:${d.timeline.features[0].id}`;
  const tool = insertPreset(d, "box", 10, 40, 20);
  d = insertMove(tool.doc, [`body:${tool.id}`], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  const cut = insertCombine(d, bar, [`body:${tool.id}`], "cut");
  const piece = `body:${cut.id}/piece:1`;
  const t = await taken(cut.doc);
  const dup = insertDuplicates(setBodyColour(t.doc, piece, GREEN), [piece]);
  assert.equal(colourOf(dup.doc, copiesOf(dup.ids)[0]), GREEN);
});

// ---- Pieces: Combine, extrude Cut, Shell, Pattern ----

test("hand-worked: a red bar cut in two by a blue slot tool: the far piece is red, not the tool's blue; greyed, it stays grey through rebuilds", async () => {
  // The bar x 0..100, the slot tool x 30..40 right through: the near end keeps the bar's id, the far end is piece 1.
  let d = partDocument("box", 100, 20, 10);
  const bar = `body:${d.timeline.features[0].id}`;
  const tool = insertPreset(d, "box", 10, 40, 20);
  const slot = `body:${tool.id}`;
  d = insertMove(tool.doc, [slot], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  d = setBodyColour(setBodyColour(d, bar, RED), slot, BLUE);
  const cut = insertCombine(d, bar, [slot], "cut");
  const piece = `body:${cut.id}/piece:1`;
  const t = await taken(cut.doc);
  assert.deepEqual(t.ids, [bar, piece].sort());
  assert.equal(colourOf(t.doc, piece), RED, "the piece is the bar's");
  assert.equal(colourOf(t.doc, bar), RED);
  assert.equal(colourOf(t.doc, slot), BLUE, "the used-up tool keeps its colour in the data (it is still numbered)");
  assert.deepEqual(reopen(t.doc), json(t.doc));
  // Taken in again, nothing changes.
  const again = await taken(t.doc);
  assert.equal(again.doc.colours, t.doc.colours);
  // Greyed, the piece is never coloured again by a later rebuild; and the bar recoloured leaves the piece.
  const grey = await taken(setBodyColour(setBodyColour(t.doc, piece, null), bar, GREEN));
  assert.equal(colourOf(grey.doc, piece), null);
  assert.equal(colourOf(grey.doc, bar), GREEN);
});

test("each item names only the bodies it made as the ones they came from: a Cut of a piece, the tool kept", async () => {
  // Combine 1 cuts the bar (its far end piece 1); Combine 2 cuts that piece with a second slot at x 60..70, the tool
  // kept: the piece keeps its id and the tool its own, so Combine 2 names only its new piece, from Combine 1's piece.
  let d = partDocument("box", 100, 20, 10);
  const bar = `body:${d.timeline.features[0].id}`;
  const t1 = insertPreset(d, "box", 10, 40, 20);
  d = insertMove(t1.doc, [`body:${t1.id}`], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  const c1 = insertCombine(d, bar, [`body:${t1.id}`], "cut");
  const p1 = `body:${c1.id}/piece:1`;
  d = (await taken(c1.doc)).doc;
  const t2 = insertPreset(d, "box", 10, 40, 20);
  d = insertMove(t2.doc, [`body:${t2.id}`], { ...NO_MOVE, x: 60, y: -10, z: -5 }).doc;
  const c2 = insertCombine(d, p1, [`body:${t2.id}`], "cut", true);
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(c2.doc, cache, kernel);
  await cache.close();
  const r1 = build.results[c1.id];
  const r2 = build.results[c2.id];
  assert.deepEqual(r1.status === "built" && r1.pieceSources, { [p1]: bar });
  assert.deepEqual(r2.status === "built" && r2.pieceSources, { [`body:${c2.id}/piece:1`]: p1 });
  assert.deepEqual(Object.fromEntries(builtPieceSources(build)), { [p1]: bar, [`body:${c2.id}/piece:1`]: p1 });
});

test("a grey bar's pieces are grey, and a Join of bodies that don't meet keeps the tool's own colour on the tool", async () => {
  let d = partDocument("box", 100, 20, 10);
  const bar = `body:${d.timeline.features[0].id}`;
  const tool = insertPreset(d, "box", 10, 40, 20);
  const slot = `body:${tool.id}`;
  d = insertMove(tool.doc, [slot], { ...NO_MOVE, x: 30, y: -10, z: -5 }).doc;
  const cut = await taken(insertCombine(setBodyColour(d, slot, BLUE), bar, [slot], "cut").doc);
  assert.equal(Object.keys(cut.doc.colours ?? {}).join(), slot, "only the tool's own colour");
  // Two boxes apart, joined: two bodies, each keeping its id and its colour.
  let e = partDocument("box", 10, 10, 10);
  const one = `body:${e.timeline.features[0].id}`;
  const box2 = insertPreset(e, "box", 10, 10, 10);
  const two = `body:${box2.id}`;
  e = insertMove(box2.doc, [two], { ...NO_MOVE, x: 50 }).doc;
  const join = await taken(insertCombine(setBodyColour(setBodyColour(e, one, RED), two, BLUE), one, [two], "join", true).doc);
  assert.equal(colourOf(join.doc, one), RED);
  assert.equal(colourOf(join.doc, two), BLUE);
});

test("hand-worked: an extrude cutting through a red bar and a green bar: each far end takes its own bar's colour", async () => {
  // Bars 100 × 20 × 10, A at the origin, B at y 30..50; the slot x 30..40, y −10..60, z 0..20 cuts both across:
  // A's far end is piece 1, B's piece 2 (as extrude-cut-two-bodies.test.ts works out).
  let d = partDocument("box", 100, 20, 10);
  const a = `body:${d.timeline.features[0].id}`;
  const boxB = insertPreset(d, "box", 100, 20, 10);
  const b = `body:${boxB.id}`;
  d = insertMove(boxB.doc, [b], { ...NO_MOVE, y: 30 }).doc;
  d = setBodyColour(setBodyColour(d, a, RED), b, GREEN);
  const s = addSketch(d);
  const e = extrudeSketch(drawRectangle(s.doc, s.id, [30, -10], [40, 60]).doc, s.id, 20, false, undefined, { operation: "cut", bodies: [a, b] });
  const t = await taken(e.doc);
  const [p1, p2] = [`body:${e.id}/piece:1`, `body:${e.id}/piece:2`];
  assert.deepEqual(t.ids, [a, b, p1, p2].sort());
  assert.equal(colourOf(t.doc, p1), RED, "A's far end");
  assert.equal(colourOf(t.doc, p2), GREEN, "B's far end");
});

test("hand-worked: a blue plate with a square hole shelled open top and bottom: both tubes blue", async () => {
  // As shell-rebuild.test.ts: the cube cut through by a 4 × 4 bar, shelled with top and bottom open, falls into two tubes.
  const d0 = partDocument("box", 10, 10, 10);
  const body = `body:${d0.timeline.features[0].id}`;
  const bar = insertPreset(d0, "box", 4, 4, 12);
  const moved = insertMove(bar.doc, [`body:${bar.id}`], { ...NO_MOVE, x: 3, y: 3, z: -1 });
  const cut = insertCombine(setBodyColour(moved.doc, body, BLUE), body, [`body:${bar.id}`], "cut");
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(cut.doc, cache, kernel);
  const b = build.bodies[body];
  const nb = namedBody(body, b, await cache.view(b.handle), 0);
  const facing = (z: number) => nb.faces[nb.view.face_normals.findIndex((n) => n !== null && n !== undefined && n[2] === z && n[0] === 0 && n[1] === 0)].names[0];
  const [top, bottom] = [facing(1), facing(-1)];
  await cache.close();
  const sh = insertShell(cut.doc, body, [top, bottom], 1);
  const t = await taken(sh.doc);
  const piece = `body:${sh.id}/piece:1`;
  assert.deepEqual(t.ids, [body, piece].sort());
  assert.equal(colourOf(t.doc, piece), BLUE);
});

const row = (join: boolean): PatternValues => ({ kind: "linear", direction: "X", spacing: 15, count: 3, join }) as PatternValues;

test("hand-worked: a row of 3 of a red cube and a blue cube: each cube's copies take its own colour, joined or not", async () => {
  // The red cube x 0..10 at y 0, the blue one at y 50: copies at x 15..25 and 30..40 of each, red's pieces 1 and 2, blue's 3 and 4.
  for (const join of [false, true]) {
    let d = partDocument("box", 10, 10, 10);
    const red = `body:${d.timeline.features[0].id}`;
    const box2 = insertPreset(d, "box", 10, 10, 10);
    const blue = `body:${box2.id}`;
    d = insertMove(box2.doc, [blue], { ...NO_MOVE, y: 50 }).doc;
    const p = insertPattern(setBodyColour(setBodyColour(d, red, RED), blue, BLUE), [red, blue], row(join));
    const t = await taken(p.doc);
    const pieces = [1, 2, 3, 4].map((k) => `body:${p.id}/piece:${k}`);
    assert.deepEqual(t.ids, [red, blue, ...pieces].sort(), `join ${join}`);
    // Which copy is which piece comes from the kernel's order: read the colour off each piece's place instead.
    const cache = new BodyCache(kernel);
    const build = await rebuildTimeline(t.doc, cache, kernel);
    for (const id of pieces) {
      const y = (await cache.view(build.bodies[id].handle)).bounds[0][1];
      assert.equal(colourOf(t.doc, id), y < 25 ? RED : BLUE, `join ${join}: ${id} at y ${y}`);
    }
    await cache.close();
  }
});

test("a Pattern of a grey cube makes grey copies; a copy recoloured then rebuilt keeps its own colour", async () => {
  const d = partDocument("box", 10, 10, 10);
  const cube = `body:${d.timeline.features[0].id}`;
  const p = insertPattern(d, [cube], row(false));
  const t = await taken(p.doc);
  assert.equal(t.doc.colours, undefined);
  const piece = `body:${p.id}/piece:2`;
  const again = await taken(setBodyColour(setBodyColour(t.doc, piece, GREEN), cube, RED));
  assert.equal(colourOf(again.doc, piece), GREEN);
  assert.equal(colourOf(again.doc, `body:${p.id}/piece:1`), null, "numbered grey before the cube was red, it stays grey");
});

// ---- numberPieces, pure ----

test("hand-worked: numberPieces colours a fresh piece from its source, through a fresh piece made from a piece, never one already numbered", () => {
  // Box 1 red; Combine pieces stand for any item's: feature-2 is a Combine, feature-3 another.
  let d = partDocument("box", 10, 10, 10);
  const box = `body:${d.timeline.features[0].id}`;
  const tool = insertPreset(d, "box", 1, 1, 1);
  const c1 = insertCombine(tool.doc, box, [`body:${tool.id}`], "cut", true);
  const tool2 = insertPreset(c1.doc, "box", 1, 1, 1);
  const p1 = `body:${c1.id}/piece:1`;
  // p1 must be numbered to be a target: number it first, grey.
  d = numberPieces(setBodyColour(tool2.doc, box, RED), [p1]);
  assert.equal(colourOf(d, p1), null, "no source given: grey");
  const c2 = insertCombine(d, p1, [`body:${tool2.id}`], "cut", true);
  const [q1, q2] = [`body:${c2.id}/piece:1`, `body:${c2.id}/piece:2`];
  // q2 from q1 from p1 (grey) stays grey; with p1 red, both fresh ones red; one already numbered is left.
  const sources = new Map([[q1, p1], [q2, q1]]);
  assert.equal(numberPieces(c2.doc, [q1, q2], new Map(), sources).colours?.[q2], undefined);
  const red = setBodyColour(c2.doc, p1, RED);
  const n = numberPieces(red, [q1, q2], new Map(), sources);
  assert.equal(colourOf(n, q1), RED);
  assert.equal(colourOf(n, q2), RED, "through q1, fresh in the same numbering");
  // Handed in the other order, q2 first: its source q1 is not coloured yet, so it is followed on to p1.
  assert.deepEqual(numberPieces(red, [q2, q1], new Map(), sources).colours, { [box]: RED, [p1]: RED, [q1]: RED, [q2]: RED });
  const greyQ1 = setBodyColour(n, q1, null);
  assert.equal(numberPieces(greyQ1, [q1, q2], new Map(), sources), greyQ1, "both numbered: nothing changes");
  // A source naming itself, or a loop, is no colour and no hang.
  const loop = numberPieces(red, [q1, q2], new Map(), new Map([[q1, q2], [q2, q1]]));
  assert.equal(loop.colours?.[q1], undefined);
  assert.equal(loop.colours?.[q2], undefined);
  // A piece not handed in, or not this item's piece, is not numbered or coloured.
  assert.equal(colourOf(numberPieces(red, [q1], new Map(), sources), q2), null);
});

test("seeded: numberPieces against a plain model of fresh pieces, each coloured as its source chain ends", () => {
  const seeds = Number.isFinite(SEEDS) ? [SEEDS] : Array.from({ length: 30 }, (_, i) => 6630 + i);
  for (const seed of seeds) {
    const r = rng(seed);
    // One box and a Combine whose pieces 1..8 may or may not be numbered and coloured already.
    let d = partDocument("box", 10, 10, 10);
    const box = `body:${d.timeline.features[0].id}`;
    const tool = insertPreset(d, "box", 1, 1, 1);
    const c = insertCombine(tool.doc, box, [`body:${tool.id}`], "cut", true);
    const pieces = Array.from({ length: 8 }, (_, k) => `body:${c.id}/piece:${k + 1}`);
    d = c.doc;
    const colour = () => (r() < 0.3 ? null : PALETTE[Math.floor(r() * PALETTE.length)].hex);
    d = setBodyColour(d, box, colour());
    const already = pieces.filter(() => r() < 0.4);
    d = numberPieces(d, already);
    for (const p of already) d = setBodyColour(d, p, colour());
    const handed = pieces.filter(() => r() < 0.8);
    const all = [box, ...pieces];
    const sources = new Map(handed.filter(() => r() < 0.8).map((p) => [p, all[Math.floor(r() * all.length)]] as const));
    const before = d;
    const n = numberPieces(d, handed, new Map(), sources);
    // The model: walk fresh pieces in the order handed; a source that is fresh and not reached yet is followed on, one
    // reached already gives what it was given.
    const fresh = handed.filter((p) => !already.includes(p));
    const want = new Map(Object.entries(before.colours ?? {}));
    const reached = new Set<string>();
    const end = (p: string, seen: Set<string>): string | null => {
      const s = sources.get(p);
      if (s === undefined || seen.has(s)) return null;
      if (fresh.includes(s) && !reached.has(s)) return end(s, new Set([...seen, s]));
      return want.get(s) ?? null;
    };
    for (const p of fresh) {
      const c = end(p, new Set([p]));
      reached.add(p);
      if (c !== null) want.set(p, c);
    }
    assert.deepEqual(n.colours ?? {}, Object.fromEntries(want), `seed ${seed}`);
    assert.deepEqual(new Set(n.bodies!.map((b) => b.id)), new Set([...before.bodies!.map((b) => b.id), ...fresh]), `seed ${seed}: numbered`);
    if (fresh.length === 0) assert.equal(n, before, `seed ${seed}: nothing fresh, the same document`);
    assert.deepEqual(reopen(n), json(n), `seed ${seed}: opens again`);
  }
});

test("seeded sessions: boxes, colours, Duplicates, Mirrors and deletes against a plain map; every step opens again", () => {
  const seeds = Number.isFinite(SEEDS) ? [SEEDS] : Array.from({ length: 30 }, (_, i) => 6660 + i);
  for (const seed of seeds) {
    const r = rng(seed);
    let d = partDocument("box", 40, 30, 20);
    const model = new Map<string, string>();
    const ids = () => (d.bodies ?? []).map((b) => b.id);
    for (let step = 0; step < 40; step++) {
      const bodies = ids();
      const roll = r();
      if (roll < 0.1 || bodies.length === 0) d = insertPreset(d, "box", 10, 10, 10).doc;
      else if (roll < 0.35) {
        const picked = bodies.filter(() => r() < 0.4);
        if (picked.length === 0) picked.push(bodies[0]);
        const mirror = r() < 0.3 ? (["XY", "XZ", "YZ"] as const)[Math.floor(r() * 3)] : undefined;
        const dup = insertDuplicates(d, picked, mirror);
        d = dup.doc;
        copiesOf(dup.ids).forEach((copy, i) => model.has(picked[i]) && model.set(copy, model.get(picked[i])!));
      } else if (roll < 0.45 && d.timeline.features.length > 1) {
        const item = d.timeline.features[Math.floor(r() * d.timeline.features.length)].id;
        d = deleteItem(d, item);
      } else {
        const body = bodies[Math.floor(r() * bodies.length)];
        const colour = r() < 0.25 ? null : PALETTE[Math.floor(r() * PALETTE.length)].hex;
        d = setBodyColour(d, body, colour);
        if (colour === null) model.delete(body);
        else model.set(body, colour);
      }
      for (const b of [...model.keys()]) if (!ids().includes(b)) model.delete(b);
      assert.deepEqual(d.colours ?? {}, Object.fromEntries(model), `seed ${seed} step ${step}`);
      assert.equal(numberBodies(d), d, `seed ${seed} step ${step}: numbered`);
      assert.deepEqual(reopen(d), json(d), `seed ${seed} step ${step}: saved and opened again`);
    }
  }
});
