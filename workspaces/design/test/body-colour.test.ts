// Step 66b, a body's own colour (Design data version 31): setBodyColour's
// rules and refusals, the reader's checks on `colours` (each break of a good
// document in exactly that way refused with its own words), a delete and an
// edit that ends a body taking its colour out, the faces the view paints,
// and 3MF and OBJ carrying it. Hand-worked, then seeded sessions against a
// plain model of the rule. The wiring (the row, one undo step) is in
// test/body-colour-row.test.ts; the browser in apps/fission/e2e/body-colour.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectFromJson, projectToJson } from "@fission/core";
import { insertPreset, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { addSketch, drawRectangle } from "../src/sketch.ts";
import { extrudeSketch, setExtrudeOperation } from "../src/extrude.ts";
import { deleteItem, suppressItem } from "../src/timeline-edits.ts";
import { BODY_GREY, colourOf, colourStep, colourWords, faceColours, PALETTE, readColour, rgbOf, setBodyColour } from "../src/body-colour.ts";
import { modelXml, objText, type Mesh } from "../src/mesh-files.ts";

const DESIGN = [{ id: "design" as const, readData: readDesignDocument }];
const reopen = (d: DesignDocument) => projectFromJson(projectToJson({ ...emptyProject("Colours"), workspaces: { design: d } }), DESIGN).workspaces.design as DesignDocument;
const json = (d: DesignDocument) => JSON.parse(JSON.stringify(d)) as Record<string, unknown>;

/** Box 1 (feature-1, Body 1), Sketch 1 (a 40 × 30 rectangle) and Extrude 1 of it (Body 2), then Box 2 (Body 3). */
function part(): DesignDocument {
  const s = addSketch(partDocument("box", 40, 30, 20));
  const rect = drawRectangle(s.doc, s.id, [0, 0], [40, 30]);
  const ex = extrudeSketch(rect.doc, s.id, 10).doc;
  return insertPreset(ex, "box", 10, 10, 10).doc;
}
const ids = (d: DesignDocument) => (d.bodies ?? []).map((b) => b.id);

test("hand-worked: typed colours as the file holds them; anything else is none", () => {
  // "#RGB" doubles each digit: #F80 is #ff8800. Case and the "#" don't matter; spaces round it are dropped.
  assert.equal(readColour("#F80"), "#ff8800");
  assert.equal(readColour(" f28C28 "), "#f28c28");
  assert.equal(readColour("#f28c28"), "#f28c28");
  for (const bad of ["", "#", "#ff", "#ffff", "#fffff", "#fffffff", "orange", "#gg0000", "rgb(1,2,3)"]) assert.equal(readColour(bad), null, bad);
  // #f28c28: f2 = 242, 8c = 140, 28 = 40, each over 255.
  assert.deepEqual(rgbOf("#f28c28"), [242 / 255, 140 / 255, 40 / 255]);
  assert.deepEqual(rgbOf("#000000"), [0, 0, 0]);
  assert.deepEqual(rgbOf("#ffffff"), [1, 1, 1]);
  assert.throws(() => rgbOf("#FFFFFF"), /not a colour written "#rrggbb" in lower case/);
  assert.equal(colourWords(null), "Grey");
  assert.equal(colourWords("#f28c28"), "Orange");
  assert.equal(colourWords("#123456"), "#123456");
  assert.equal(colourStep("Body 3"), "Colour Body 3");
});

test("the palette: every colour written as the file holds it, named once, none the grey, none twice", () => {
  assert.ok(PALETTE.length >= 8);
  for (const p of PALETTE) assert.equal(readColour(p.hex), p.hex, p.name);
  assert.equal(new Set(PALETTE.map((p) => p.hex)).size, PALETTE.length);
  assert.equal(new Set(PALETTE.map((p) => p.name)).size, PALETTE.length);
  assert.ok(!PALETTE.some((p) => p.hex === BODY_GREY));
  // Far enough apart to tell on screen: every pair at least 60 apart in sRGB bytes (Euclidean), worked from the hex.
  const bytes = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  for (const a of PALETTE)
    for (const b of PALETTE) if (a !== b) assert.ok(Math.hypot(...bytes(a.hex).map((v, k) => v - bytes(b.hex)[k])) >= 60, `${a.name} and ${b.name} too close`);
});

test("hand-worked: colouring, recolouring and greying a body; the same document when nothing changes; saved and opened again", () => {
  const d = part();
  assert.equal(Object.hasOwn(d, "colours"), false, "a new design colours nothing");
  const one = setBodyColour(d, "body:feature-1", "#F28C28");
  assert.deepEqual(one.colours, { "body:feature-1": "#f28c28" });
  assert.equal(colourOf(one, "body:feature-1"), "#f28c28");
  assert.equal(colourOf(one, "body:feature-11"), null);
  const two = setBodyColour(one, "body:feature-11", "#2b2b2e");
  assert.deepEqual(two.colours, { "body:feature-1": "#f28c28", "body:feature-11": "#2b2b2e" });
  // The same colour again (in another case too): the very same document, so no undo step is recorded.
  assert.equal(setBodyColour(two, "body:feature-1", "#f28c28"), two);
  assert.equal(setBodyColour(two, "body:feature-1", "F28C28"), two);
  assert.equal(setBodyColour(d, "body:feature-1", null), d);
  const recoloured = setBodyColour(two, "body:feature-1", "#2e9e4f");
  assert.deepEqual(recoloured.colours, { "body:feature-11": "#2b2b2e", "body:feature-1": "#2e9e4f" });
  // Back to grey: the entry goes, and `colours` with it once empty.
  const grey = setBodyColour(setBodyColour(two, "body:feature-1", null), "body:feature-11", null);
  assert.equal(Object.hasOwn(grey, "colours"), false);
  // Nothing else changed: the timeline, bodies and counters are the input's.
  const { colours: _c, ...rest } = two;
  assert.deepEqual(rest, d);
  for (const x of [one, two, recoloured, grey]) assert.deepEqual(reopen(x), json(x));
  assert.equal(reopen(two).version, 31);
});

test("each refusal names what was asked: not a body id, a sketch, a body-less item, a piece not numbered, a missing item, not a colour", () => {
  const d = part();
  assert.throws(() => setBodyColour(d, "feature-1", "#ff0000"), { message: '"feature-1" is not a body id' });
  assert.throws(() => setBodyColour(d, "body:sketch-2", "#ff0000"), { message: "Sketch 1 is a sketch, which has no body to colour" });
  assert.throws(() => setBodyColour(d, "body:feature-99", "#ff0000"), /feature-99/);
  assert.throws(() => setBodyColour(d, "body:feature-1/piece:1", "#ff0000"), /left no body "body:feature-1\/piece:1"/);
  assert.throws(() => setBodyColour(d, "body:feature-1", "orange"), { message: '"orange" is not a colour: give one as #rrggbb' });
  assert.throws(() => setBodyColour(d, "body:feature-1", ""), { message: '"" is not a colour: give one as #rrggbb' });
  // The eye's words are as before, with its own verb (the check is shared).
  assert.throws(() => setBodyColour(d, "body:sketch-2", null), { message: "Sketch 1 is a sketch, which has no body to colour" });
});

test("the reader takes a coloured design and refuses each break of it, and version 30 data holding colours", () => {
  const good = json(setBodyColour(setBodyColour(part(), "body:feature-1", "#f28c28"), "body:feature-12", "#2b2b2e"));
  assert.deepEqual(readDesignDocument(good), good);
  const with_ = (colours: unknown) => ({ ...good, colours });
  assert.throws(() => readDesignDocument(with_({})), { message: "Design data's colours are not an object of body ids (left out when no body has one)" });
  assert.throws(() => readDesignDocument(with_(["#ff0000"])), /colours are not an object of body ids/);
  assert.throws(() => readDesignDocument(with_("#ff0000")), /colours are not an object of body ids/);
  assert.throws(() => readDesignDocument(with_(null)), /colours are not an object of body ids/);
  assert.throws(() => readDesignDocument(with_({ "body:sketch-2": "#ff0000" })), { message: "Design data colours body:sketch-2, which is not a body of the design (by its body id)" });
  assert.throws(() => readDesignDocument(with_({ "feature-1": "#ff0000" })), /colours feature-1, which is not a body of the design/);
  assert.throws(() => readDesignDocument(with_({ "body:feature-99": "#ff0000" })), /colours body:feature-99, which is not a body/);
  assert.throws(() => readDesignDocument(with_({ "body:feature-1/piece:1": "#ff0000" })), /not a body of the design/);
  // "x#ff0000": the colour must start the text, not just end it (nightly survivor, #220).
  for (const bad of ["#FF0000", "#f00", "ff0000", "#ff00000", "red", "", "x#ff0000"])
    assert.throws(() => readDesignDocument(with_({ "body:feature-1": bad })), { message: `Design data colours body:feature-1 ${JSON.stringify(bad)}, not a colour written "#rrggbb" in lower case` });
  assert.throws(() => readDesignDocument(with_({ "body:feature-1": 16711680 })), { message: 'Design data colours body:feature-1 16711680, not a colour written "#rrggbb" in lower case' });
  // A list holding a colour is no colour, though it reads as "#ff0000" when made text, and is named as a list
  // (nightly survivors on the typeof checks, #220).
  assert.throws(() => readDesignDocument(with_({ "body:feature-1": ["#ff0000"] })), { message: 'Design data colours body:feature-1 a list, not a colour written "#rrggbb" in lower case' });
  // Version 30 data never held colours: one that does is refused; without them it opens as 31.
  assert.throws(() => readDesignDocument({ ...good, version: 30 }), { message: "Design data says version 30 but gives a body a colour, which version 31 brought" });
  const { colours: _c, ...plain } = good;
  assert.equal(readDesignDocument({ ...plain, version: 30 }).version, 31);
});

test("a deleted item takes its body's colour with it; a suppressed one keeps it; an extrude made a Cut, which has no body of its own, loses it", () => {
  const d = setBodyColour(setBodyColour(part(), "body:feature-1", "#f28c28"), "body:feature-11", "#2f6fdb");
  const deleted = deleteItem(d, "feature-11");
  assert.deepEqual(deleted.colours, { "body:feature-1": "#f28c28" });
  assert.deepEqual(reopen(deleted), json(deleted));
  const both = deleteItem(deleted, "feature-1");
  assert.equal(Object.hasOwn(both, "colours"), false);
  const suppressed = suppressItem(d, "feature-11", true);
  assert.deepEqual(suppressed.colours, d.colours);
  assert.deepEqual(reopen(suppressed), json(suppressed));
  // Extrude 1 made a Cut of Body 1: its own body goes from the numbered list, and so does its colour, so the file opens.
  const cut = setExtrudeOperation(d, "feature-11", { operation: "cut", bodies: ["body:feature-1"] });
  assert.ok(!ids(cut).includes("body:feature-11"));
  assert.deepEqual(cut.colours, { "body:feature-1": "#f28c28" });
  assert.deepEqual(reopen(cut), json(cut));
});

test("hand-worked: the faces the view paints, body by body in drawn order; grey (null) where a body has none", () => {
  const d = setBodyColour(part(), "body:feature-12", "#ff8000");
  // A box drawn with 6 faces, then the extrude with 6, then Box 2 with 6: faces 12..17 orange (255, 128, 0 over 255).
  const drawn = [
    { body: "body:feature-1", view: { faces: 6 } },
    { body: "body:feature-11", view: { faces: 6 } },
    { body: "body:feature-12", view: { faces: 6 } },
  ];
  const orange = [1, 128 / 255, 0];
  assert.deepEqual(faceColours(drawn, d), [...Array(12).fill(null), ...Array(6).fill(orange)]);
  // Drawn in another order (a preview leaving a body out): the colours follow the bodies, not the places.
  assert.deepEqual(faceColours([drawn[2], drawn[0]], d), [...Array(6).fill(orange), ...Array(6).fill(null)]);
  assert.deepEqual(faceColours([], d), []);
  assert.deepEqual(faceColours(drawn, part()), Array(18).fill(null));
});

/** A mesh: one triangle, named, with a colour or none. */
const tri = (name: string, colour?: string): Mesh => ({ name, corners: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], ...(colour !== undefined && { colour }) });

test("hand-worked: the 3MF names a base material per colour and points each object at its own; no colour, nothing new", () => {
  const plain = modelXml([tri("Body 1"), tri("Body 2")]);
  assert.ok(!plain.includes("basematerials") && !plain.includes("pid="), "an uncoloured file is as before");
  // Body 1 orange, Body 2 grey (none), Body 3 orange again: two materials, in the order first met, id 4 (after 3 objects).
  const x = modelXml([tri("Body 1", "#f28c28"), tri("Body 2"), tri("Body 3", "#f28c28")]);
  assert.ok(x.includes('<basematerials id="4">\n<base name="Colour #f28c28" displaycolor="#F28C28"/>\n<base name="Grey" displaycolor="#9AA7B8"/>\n</basematerials>'), x);
  assert.ok(x.includes('<object id="1" type="model" name="Body 1" pid="4" pindex="0">'));
  assert.ok(x.includes('<object id="2" type="model" name="Body 2" pid="4" pindex="1">'));
  assert.ok(x.includes('<object id="3" type="model" name="Body 3" pid="4" pindex="0">'));
  // The materials come before the objects that point at them (the specification reads resources in order).
  assert.ok(x.indexOf("<basematerials") < x.indexOf("<object"));
});

test("hand-worked: the OBJ puts each corner's colour after it; no colour, nothing new", () => {
  const plain = objText([tri("Body 1")]);
  assert.ok(plain.includes("\nv 0 0 0\n"), plain);
  assert.ok(!plain.includes("colours"));
  const x = objText([tri("Body 1", "#ff8000"), tri("Body 2")]);
  // #ff8000: 255/255 = 1, 128/255 = 0.50196… written 0.502, 0. Body 2's grey #9aa7b8: 154, 167, 184 over 255.
  assert.ok(x.includes("\nv 0 0 0 1 0.502 0\nv 1 0 0 1 0.502 0\nv 0 1 0 1 0.502 0\n"), x);
  assert.ok(x.includes(`\nv 0 0 0 ${[154, 167, 184].map((b) => String(Number((b / 255).toFixed(4)))).join(" ")}\n`), x);
  assert.equal(String(Number((154 / 255).toFixed(4))), "0.6039");
  // Every byte reads back exactly from what is written (0 to 255).
  for (let b = 0; b < 256; b++) assert.equal(Math.round(Number((b / 255).toFixed(4)) * 255), b);
});

/** A seeded number source (mulberry32), so a failing seed replays. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEEDS = Number(process.env.FISSION_SEED ?? NaN);

test("seeded sessions: colours, greys, inserts and deletes against a plain map of body to colour; every step opens again", () => {
  const seeds = Number.isFinite(SEEDS) ? [SEEDS] : Array.from({ length: 30 }, (_, i) => 6600 + i);
  for (const seed of seeds) {
    const r = rng(seed);
    let d = partDocument("box", 40, 30, 20);
    const model = new Map<string, string>();
    for (let step = 0; step < 40; step++) {
      const bodies = ids(d);
      const roll = r();
      if (roll < 0.15 || bodies.length === 0) {
        d = insertPreset(d, "box", 10, 10, 10).doc;
      } else if (roll < 0.25 && d.timeline.features.length > 1) {
        const item = d.timeline.features[Math.floor(r() * d.timeline.features.length)].id;
        d = deleteItem(d, item);
        model.delete(`body:${item}`);
      } else {
        const body = bodies[Math.floor(r() * bodies.length)];
        const pick = r();
        const colour = pick < 0.2 ? null : pick < 0.7 ? PALETTE[Math.floor(r() * PALETTE.length)].hex : `#${Math.floor(r() * 0x1000000).toString(16).padStart(6, "0")}`;
        const before = d;
        d = setBodyColour(d, body, colour);
        if ((model.get(body) ?? null) === colour) assert.equal(d, before, `seed ${seed} step ${step}: no change is the same document`);
        if (colour === null) model.delete(body);
        else model.set(body, colour);
      }
      const want = Object.fromEntries([...model].filter(([b]) => ids(d).includes(b)));
      assert.deepEqual(d.colours ?? {}, want, `seed ${seed} step ${step}`);
      assert.equal(Object.hasOwn(d, "colours"), Object.keys(want).length > 0, `seed ${seed} step ${step}: left out when empty`);
      assert.deepEqual(reopen(d), json(d), `seed ${seed} step ${step}: saved and opened again`);
    }
  }
});
