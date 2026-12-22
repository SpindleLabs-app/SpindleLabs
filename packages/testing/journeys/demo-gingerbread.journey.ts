// Insert ▾'s Gingerbread house (src/demo-gingerbread.ts) on the real kernel: the shipped file is exactly what the code
// makes today, every item builds, every body's mesh is closed with the kernel's volume, eight volumes worked by hand
// agree, no body is pushed into another and every body is coloured; each check also shown failing on a deliberately
// broken input. Then its links (Ben 2026-12-22: a taller board swallowed the old house, and a wider door left its arch
// behind): every sketch on a part hangs wholly on the parts it belongs to, and the board, floor, walls and door each
// changed as a person would, with every part following.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BodyView } from "@fission/core";
import { exampleDesign } from "../../../workspaces/design/src/samples.ts";
import { changeDimension } from "../../../workspaces/design/src/constraints.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";
import { editFeature } from "../../../workspaces/design/src/feature-edit.ts";
import { BodyCache, followedDoc, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { nodeKernel } from "../src/node-kernel.ts";
import { CAP_TOP, DOOR, FLOOR_TOP, HOUSE_COLOURS, TIP, arcCentre, houseColour, houseDesign, houseProject, paintHouse, roofTop, snowTop, underside } from "../src/demo-gingerbread.ts";
import { checkFollows, checkHouse, handVolumes, touching, type Rebuilt } from "../src/gingerbread-checks.ts";
import { clashes, uncoloured } from "../src/robot-checks.ts";

const SHIPPED = new URL("../../../workspaces/design/src/samples/gingerbread-house.spindle", import.meta.url);

test("hand-worked: the roof's lines and an arc's centre", () => {
  // Board 6, snow 4, floor 4: the walls stand at 14; eave 100 up, ridge 170 up, half width 80: the underside climbs 70.
  assert.equal(FLOOR_TOP, 14);
  assert.equal(underside(-80), 114);
  assert.equal(underside(0), 184);
  // 12 thick and 8 of snow, both straight up; the cap's flat 5 over that.
  assert.equal(roofTop(0), 196);
  assert.equal(snowTop(-40), 114 + 35 + 20);
  assert.equal(CAP_TOP, 209);
  assert.deepEqual(TIP, [-96, 100]);
  // A chord from (0,0) to (12,0) on a circle of radius 6.5: the centre 2.5 to the left of the way, above it.
  assert.deepEqual(arcCentre([0, 0], [12, 0], 6.5), [6, 2.5]);
  assert.deepEqual(arcCentre([12, 0], [0, 0], 6.5), [6, -2.5]);
});

test("the gingerbread house: shipped file is what the code makes, and every check passes", async () => {
  const { builder: b, groups } = await houseDesign(nodeKernel());
  try {
    const { failures, lines } = await checkHouse(b);
    assert.deepEqual(failures, []);
    assert.ok(lines.includes("items 247, bodies 234"), lines[0]);
    assert.ok(lines.includes("no body pushed into another"));
    assert.ok(lines.includes("every body coloured"));
    assert.equal(lines.filter((l) => l.startsWith("hand-worked")).length, 8);
    assert.equal(readFileSync(SHIPPED, "utf8"), await houseProject(b), "regenerate with scripts/demo-gingerbread.ts");
    assert.equal(b.doc.timeline.features.filter((f) => f.intent.type === "combine").length, 0);

    // Every sketch that follows a body follows it wholly: its constraints leave no point free.
    assert.ok(b.loose.length >= 50, `${b.loose.length} linked sketches`);
    assert.deepEqual(b.loose.filter((l) => l.free !== 0), []);

    // Deliberate breaks, each on the house's own bodies.
    const views = (await b.views()) as Record<string, BodyView>;
    const ids = Object.keys(views);
    const label = (id: string) => b.doc.timeline.features.find((f) => f.id === id.slice(5).split("/")[0])?.provenance.self.label;
    // The door's arch pushed 2 mm into the wall behind it is found; 0.2 mm (under the 0.3 mm the check allows) is not.
    const arch = ids.find((id) => label(id) === "Door arch")!;
    const pushed = (dy: number): BodyView => ({ ...views[arch], mesh: { ...views[arch].mesh, positions: views[arch].mesh.positions.map((x, i) => (i % 3 === 1 ? x + dy : x)) }, bounds: views[arch].bounds.map((c) => [c[0], c[1] + dy, c[2]]) as BodyView["bounds"] });
    const deep = clashes({ ...views, [arch]: pushed(2) }, 0.3);
    assert.ok(deep.some((h) => [h.a, h.b].includes(arch) && [h.a, h.b].some((x) => label(x) === "Front wall") && Math.abs(h.deepest - 2) < 0.05), JSON.stringify(deep.map((h) => [label(h.a), label(h.b), h.deepest])));
    assert.deepEqual(clashes({ ...views, [arch]: pushed(0.2) }, 0.3), []);
    // A hand-worked volume 0.1% off would be caught: the kernel's door is exact to 1e-9.
    const door = handVolumes().find(([n]) => n === "Door")![1];
    const built = views[ids.find((id) => label(id) === "Door")!].volume;
    assert.ok(Math.abs(built - door) <= 1e-9 * door);
    assert.ok(Math.abs(built - door * 1.001) > 1e-9 * door);

    // Colours (step 66b): gingerbread walls, icing trim, a brick chimney.
    assert.equal(b.doc.colours?.[groups["Walls (ginger)"][0]], "#b06a34");
    assert.equal(b.doc.colours?.[groups["Chimney (brick)"][0]], "#a8432c");
    assert.equal(b.doc.colours?.[groups["Gable trim (icing)"][2]], "#fbfaf4", "the back trim, a mirrored copy, coloured too");
    for (const g of Object.keys(groups)) assert.ok(Object.values(HOUSE_COLOURS).includes(houseColour(g)), g);
    assert.throws(() => houseColour("Walls"), /names no known colour/);
    assert.throws(() => houseColour("Walls (gingr)"), /names no known colour/);
    // A body left out is found; a group naming an id that is no body is refused by Design's own edit.
    const wall = groups["Walls (ginger)"][0];
    const { [wall]: _gone, ...missing } = b.doc.colours ?? {};
    assert.deepEqual(uncoloured(missing, ids), [wall]);
    assert.deepEqual(uncoloured(b.doc.colours, ids), []);
    assert.throws(() => paintHouse(b.doc, { "Ghost (red)": ["body:feature-99999"] }), /no item feature-99999/);
  } finally {
    await b.done();
  }
});

// --- its links, on the shipped file as Insert ▾ gives it ---

const kernel = nodeKernel();
const cache = new BodyCache(kernel);
const doc = exampleDesign(readFileSync(SHIPPED, "utf8"));
const item = (name: string): string => {
  const found = doc.timeline.features.filter((f) => f.provenance.self.label === name);
  assert.equal(found.length, 1, `one item named ${name}`);
  return found[0].id;
};

async function rebuilt(d: DesignDocument): Promise<Rebuilt> {
  const build = await rebuildTimeline(d, cache, kernel);
  const views: Record<string, BodyView> = {};
  for (const [id, b] of Object.entries(build.bodies)) views[id] = await cache.view((b as { handle: number }).handle);
  return { doc: d, build, views };
}
let asShipped: Promise<Rebuilt> | undefined;
const shipped = () => (asShipped ??= rebuilt(doc));

/** The one distance of `value` in the sketch named `sketch` retyped as `to`, as a double click on it does. */
async function retyped(sketch: string, value: number, to: number): Promise<DesignDocument> {
  const id = item(sketch);
  const at = doc.sketches.find((s) => s.id === id)!.constraints.filter((c) => c.kind === "distance" && Math.abs(c.value - value) < 1e-9);
  assert.equal(at.length, 1, `one ${value} mm in ${sketch}`);
  const got = await changeDimension(kernel, doc, id, at[0].id, to);
  assert.ok("doc" in got, JSON.stringify(got));
  return got.doc;
}
/** The box round the (first) body of the item named `name`. */
const box = (r: Rebuilt, name: string): BodyView["bounds"] => r.views[Object.keys(r.views).find((id) => id.slice(5).split("/")[0] === item(name))!].bounds;
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a}, not ${b}`);

test("only the cake board and the roof are drawn on an origin plane, the roof's points on the gable's corners", () => {
  const free = doc.timeline.features.filter((f) => ["XY", "XZ", "YZ"].includes((f.intent.parameters as { plane?: string }).plane ?? "") && f.intent.type === "sketch");
  assert.deepEqual(free.map((f) => f.provenance.self.label), ["Cake board sketch", "Left roof sketch"]);
  assert.equal(doc.sketches.find((s) => s.id === free[1].id)!.pins?.length, 3, "the eave, the ridge and halfway between");
});

test("hand-worked: the cake board made 34 mm taller lifts everything else by 34 mm, and moves nothing sideways", async () => {
  const [before, after] = [await shipped(), await rebuilt(editFeature(doc, item("Cake board"), { height: 40 }))];
  assert.deepEqual(checkFollows(before, after), []);
  const board = `body:${item("Cake board")}`;
  for (const [id, v] of Object.entries(after.views))
    v.bounds.forEach((c, k) => c.forEach((x, i) => near(x, before.views[id].bounds[k][i] + (i === 2 && !(id === board && k === 0) ? 34 : 0), `${id} ${k} ${"xyz"[i]}`)));
});

test("hand-worked: a wider, then a taller door takes the wall's opening, its arch and its step along", async () => {
  const before = await shipped();
  const wide = await rebuilt(await retyped("Door sketch", DOOR.half, 21));
  assert.deepEqual(checkFollows(before, wide), []);
  // The arch is 4 wide round the door and the step 7 past it: 21 + 4 and 21 + 7.
  near(box(wide, "Door arch")[1][0], 25, "the arch's right side");
  near(box(wide, "Door arch")[0][0], -25, "the arch's left side");
  near(box(wide, "Door step")[1][0], 28, "the step's right side");
  // The door's top is its arch's centre and half its width up from the floor: 14 + 52 + 21, the arch's 4 over that.
  near(box(wide, "Door")[1][2], 87, "the door's top");
  near(box(wide, "Door arch")[1][2], 91, "the arch's top");
  // The wall's opening is the door's shape: 34 → 42 wide, and the half disc r 17 → 21.
  const wall = (r: Rebuilt) => r.views[`body:${item("Front wall")}`].volume;
  near(wall(before) - wall(wide), (8 * 52 + 0.5 * Math.PI * (21 * 21 - 17 * 17)) * 8, "gingerbread gone from the wall");
  const tall = await rebuilt(await retyped("Door sketch", DOOR.spring, 60));
  assert.deepEqual(checkFollows(before, tall), []);
  near(box(tall, "Door arch")[1][2], 14 + 60 + 17 + 4, "the taller arch's top");
});

test("hand-worked: a wider or deeper floor, a higher eave and a higher ridge take the walls, windows, roof and trims along", async () => {
  const before = await shipped();
  const wide = await rebuilt(await retyped("Floor sketch", 80, 95));
  assert.deepEqual(checkFollows(before, wide), []);
  near(box(wide, "Front wall")[0][0], -95, "the wall's side");
  near(box(wide, "Left roof")[0][0], -95 - 16, "the roof's tip, 16 past the wall");
  const deep = await rebuilt(await retyped("Floor sketch", 60, 70));
  assert.deepEqual(checkFollows(before, deep), []);
  near(box(deep, "Front wall")[0][1], -70, "the front wall's face");
  // The roof's length is typed (nothing can end an extrude on a face yet), so it stays 152 long over the house's middle.
  near(box(deep, "Left roof")[0][1], -76, "the roof's front");
  near(box(deep, "Left roof")[1][1], 76, "the roof's back");
  const eave = await rebuilt(await retyped("Front wall sketch", 100, 130));
  assert.deepEqual(checkFollows(before, eave), []);
  near(box(eave, "Left roof")[0][2], 100 + 30, "the roof's tip, 30 higher");
  near(box(eave, "Ridge cap")[1][2], CAP_TOP, "the ridge where it was");
  const ridge = await rebuilt(await retyped("Front wall sketch", 170, 190));
  assert.deepEqual(checkFollows(before, ridge), []);
  near(box(ridge, "Ridge cap")[1][2], CAP_TOP + 20, "the ridge cap, 20 higher");
  near(box(ridge, "Left roof")[0][2], 100, "the roof's tip where it was");
});

test("a part that did not follow is found: come away, pushed in, gone or warned", async () => {
  const before = await shipped();
  const arch = `body:${item("Door arch")}`;
  const lifted = (dy: number): Rebuilt => {
    const v = before.views[arch];
    const shift = (p: readonly number[]) => [p[0], p[1] + dy, p[2]];
    return { ...before, views: { ...before.views, [arch]: { ...v, mesh: { ...v.mesh, positions: v.mesh.positions.map((x, i) => (i % 3 === 1 ? x + dy : x)) }, bounds: v.bounds.map(shift), face_centroids: v.face_centroids.map(shift) } as unknown as BodyView } };
  };
  assert.deepEqual(checkFollows(before, before), []);
  assert.ok(touching(before.views).size > 200, String(touching(before.views).size));
  assert.match(checkFollows(before, lifted(-1)).join("\n"), /came away from/);
  assert.match(checkFollows(before, lifted(1)).join("\n"), /reaches 1\.00 mm into/);
  const { [arch]: _gone, ...rest } = before.views;
  assert.match(checkFollows(before, { ...before, views: rest }).join("\n"), /^Door arch is gone/);
  // The door's arch let go of the door: the wider door leaves it behind, as the old house did.
  const sketch = item("Door arch sketch");
  const loose: DesignDocument = { ...doc, sketches: doc.sketches.map((s) => (s.id === sketch ? { ...s, pins: undefined, constraints: [] } : s)) } as DesignDocument;
  const id = item("Door sketch");
  const half = loose.sketches.find((s) => s.id === id)!.constraints.find((c) => c.kind === "distance" && c.value === DOOR.half)!;
  const got = await changeDimension(kernel, loose, id, half.id, 21);
  assert.ok("doc" in got);
  assert.notDeepEqual(checkFollows(await rebuilt(loose), await rebuilt(followedDoc(got.doc, (await rebuilt(got.doc)).build))), []);
});
