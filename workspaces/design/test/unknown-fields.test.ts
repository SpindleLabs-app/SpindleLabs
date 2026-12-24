// Fields this SpindleLabs doesn't know (.spindle plan PR 2): Design's reader
// keeps them, saving writes them back exactly, and every edit keeps them on
// the objects it leaves in place (packages/testing/src/unknown-fields.ts says
// which objects are open to them). Hand-worked cases first, then seeded
// random designs: unknown fields sprinkled on every open object, random
// edits (timeline, sketch and body edits), a rebuild on the real kernel taken
// in as the workspace takes it, and a save and open after each.
//
// The seeded part runs SEEDS designs (UNKNOWN_FIELDS_SEEDS sets more, for a
// longer run by hand); a failure names its seed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, projectFromJson, projectToJson, type Project } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { seeded, type SeededRandom } from "../../../packages/testing/src/index.ts";
import { projectSome, READERS, timelineEdit, timelineEdits } from "../../../packages/testing/src/project-fuzz.ts";
import { bodyIds, futureFields, lostFields, sprinkle } from "../../../packages/testing/src/unknown-fields.ts";
import { changePreset, insertPreset, isCombineItem, isMoveItem, isPatternItem, isSketchItem, partDocument, readDesignDocument, type DesignDocument } from "../src/document.ts";
import { editFeature } from "../src/feature-edit.ts";
import { changedCombine, insertCombine } from "../src/combine.ts";
import { changedMove, insertMove, NO_MOVE } from "../src/move.ts";
import { changedPattern, insertPattern } from "../src/pattern.ts";
import { insertDuplicates } from "../src/duplicate.ts";
import { PALETTE, setBodyColour } from "../src/body-colour.ts";
import { deleteItem, renameItem, reorderItem, suppressItem } from "../src/timeline-edits.ts";
import { drawCircle, drawLine, movePoint } from "../src/sketch.ts";
import { toggleConstruction } from "../src/construction.ts";
import { BodyCache, rebuildTimeline, settleKept, takenInDoc } from "../src/rebuild.ts";

const kernel = nodeKernel();
const SEEDS = Number(process.env.UNKNOWN_FIELDS_SEEDS) || 60;
const SHAPES = ["box", "cylinder", "sphere", "l-bracket", "plate", "slot", "star"] as const;

const pick = <T>(r: SeededRandom, xs: readonly T[]): T => xs[Math.floor(r.next() * xs.length)];
const below = (r: SeededRandom, n: number) => Math.floor(r.next() * n);

/** The project file SpindleLabs saves with Design's data `d`. */
const fileOf = (d: unknown): string => projectToJson({ ...emptyProject("Unknown fields"), workspaces: { design: d } } as Project);

/** `d` saved, opened with every workspace's reader and saved again: what it opened as, and both texts. */
function reopen(d: unknown): { doc: DesignDocument; first: string; second: string } {
  const first = fileOf(d);
  const project = projectFromJson(first, READERS);
  return { doc: project.workspaces.design as DesignDocument, first, second: projectToJson(project) };
}

/** Checks `d` opens, keeps every unknown field it had, and saves to the text it was opened from. */
function opensKeeping(d: DesignDocument, where: string): DesignDocument {
  const { doc, first, second } = reopen(d);
  assert.deepEqual(lostFields(d, doc), [], `${where}: opening lost unknown fields`);
  assert.equal(second, first, `${where}: saving what was opened changed the file`);
  return doc;
}

// ---- Hand-worked.

test("hand-worked: unknown fields on a box open and save back to the bytes written by hand", () => {
  const d = partDocument("box", 10, 20, 30);
  const [f] = d.timeline.features;
  const odd = {
    ...d,
    zzNote: "made later ✓",
    timeline: { ...d.timeline, features: [{ ...f, zzLocked: true, intent: { ...f.intent, zzWhy: null, parameters: { ...f.intent.parameters, zzTaper: -0 } } }], zzView: [1e21, 5e-324] },
    bodies: [{ ...d.bodies![0], zzMass: 0.30000000000000004 }],
  };
  // Written by hand: keys sorted by UTF-16 code units at every level ("z" after every lower-case key here), two-space indents,
  // −0 as "-0", 1e21 as "1e+21", 5e-324 and 0.1 + 0.2 to the digit.
  const expected = `{
  "formatVersion": 2,
  "links": [],
  "materials": [],
  "name": "Unknown fields",
  "units": {
    "length": "mm"
  },
  "workspaces": {
    "design": {
      "bodies": [
        {
          "id": "body:feature-1",
          "number": 1,
          "zzMass": 0.30000000000000004
        }
      ],
      "nextBody": 2,
      "nextId": 2,
      "profiles": [],
      "sketches": [],
      "timeline": {
        "features": [
          {
            "dependsOn": [],
            "id": "feature-1",
            "intent": {
              "parameters": {
                "depth": 20,
                "height": 30,
                "width": 10,
                "zzTaper": -0
              },
              "summary": "Box: 10 × 20 × 30 mm",
              "type": "box",
              "zzWhy": null
            },
            "provenance": {
              "from": [],
              "self": {
                "id": "feature-1",
                "label": "Box 1",
                "workspace": "design"
              }
            },
            "suppressed": false,
            "zzLocked": true
          }
        ],
        "zzView": [
          1e+21,
          5e-324
        ]
      },
      "version": 38,
      "zzNote": "made later ✓"
    }
  }
}
`;
  const { doc, first, second } = reopen(odd);
  assert.equal(first, expected);
  assert.equal(second, expected, "opened and saved again");
  assert.ok(Object.is((doc.timeline.features[0].intent.parameters as Record<string, unknown>).zzTaper, -0), "−0 read as −0");
  assert.equal(futureFields(doc).size, 6, "the six objects that had unknown fields (data, timeline, item, intent, parameters, body) still have them");
});

test("hand-worked: Edit feature and a preset's shape changed keep its unknown fields, and its profile's", () => {
  // A plate (a profile shape: item, intent, parameters and profile), made a box by the panel, then a cylinder sized again.
  const made = partDocument("plate", 40, 30, 5);
  const [f] = made.timeline.features;
  const d: DesignDocument = {
    ...made,
    profiles: [{ ...made.profiles[0], zzCut: "laser" } as never],
    timeline: { ...made.timeline, features: [{ ...f, zzLocked: 1, intent: { ...f.intent, zzWhy: "x", parameters: { ...f.intent.parameters, zzTaper: 2 } } } as never] },
  };
  const sized = editFeature(d, f.id, { width: 50, depth: 30, height: 5 });
  const item = sized.timeline.features[0] as unknown as Record<string, unknown> & { intent: Record<string, unknown> & { parameters: Record<string, unknown> } };
  assert.equal(item.zzLocked, 1);
  assert.equal(item.intent.zzWhy, "x");
  assert.equal(item.intent.parameters.zzTaper, 2);
  assert.equal(item.intent.parameters.width, undefined, "a plate's width is its profile's");
  assert.equal((sized.profiles[0] as unknown as Record<string, unknown>).zzCut, "laser");
  assert.equal(sized.profiles[0].width, 50);
  // Another shape: the same item, so its unknown fields stay; the plate's profile, no longer used, goes with its own.
  const box = changePreset(sized, f.id, "box", 5, 6, 7);
  assert.deepEqual(box.profiles, []);
  const b = box.timeline.features[0] as unknown as Record<string, unknown> & { intent: Record<string, unknown> & { parameters: Record<string, unknown> } };
  assert.deepEqual([b.zzLocked, b.intent.zzWhy, b.intent.parameters.zzTaper], [1, "x", 2]);
  assert.deepEqual(b.intent.parameters, { width: 5, depth: 6, height: 7, zzTaper: 2 }, "a known parameter of the plate (its profile, distance) never carried to the box");
  const cyl = editFeature(changePreset(box, f.id, "cylinder", 5, 5, 7), f.id, { width: 9, height: 3 });
  const c = cyl.timeline.features[0].intent.parameters as Record<string, unknown>;
  assert.deepEqual(c, { diameter: 9, height: 3, zzTaper: 2 });
  opensKeeping(cyl, "the cylinder");
});

test("hand-worked: a box made a plate takes a new profile; a second plate's edit keeps its own profile's fields, never the first's", () => {
  // A box with a "__proto__" field (defined, as JSON.parse defines it), made a plate: a profile from the counter, which has no old one.
  const made = partDocument("box", 10, 10, 10);
  const [f] = made.timeline.features;
  const odd = { ...f, intent: { ...f.intent, parameters: JSON.parse('{"width":10,"depth":10,"height":10,"__proto__":{"zz":1}}') } };
  const plate = changePreset({ ...made, timeline: { ...made.timeline, features: [odd] } }, f.id, "plate", 20, 30, 4);
  const p = plate.timeline.features[0].intent.parameters;
  assert.deepEqual(Object.keys(p), ["profile", "distance", "__proto__"]);
  assert.deepEqual(Object.getOwnPropertyDescriptor(p, "__proto__")?.value, { zz: 1 }, "kept as a field, not taken as the prototype");
  assert.equal(Object.getPrototypeOf(p), Object.prototype);
  assert.deepEqual(plate.profiles.map((x) => Object.keys(x).filter((k) => k.startsWith("zz"))), [[]], "the new profile has no fields it never had");
  // Two plates, each profile with its own field: the second edited keeps the second's.
  const two = insertPreset(plate, "plate", 5, 5, 2);
  const d = { ...two.doc, profiles: two.doc.profiles.map((x, i) => ({ ...x, [`zz${i}`]: i })) };
  const edited = editFeature(d, two.id, { width: 6, depth: 5, height: 2 });
  assert.deepEqual(edited.profiles.map((x) => Object.keys(x).filter((k) => k.startsWith("zz"))), [["zz0"], ["zz1"]]);
  assert.equal(edited.profiles[1].width, 6);
  opensKeeping(edited, "two plates");
});

test("hand-worked: closed values still refuse a field they don't know", () => {
  // A Move's parameters (a parameter makes the shape: a newer one comes with a newer data version) and an extrude's region.
  const two = insertPreset(partDocument("box", 10, 10, 10), "box", 5, 5, 5);
  const moved = insertMove(two.doc, [`body:${two.id}`], { ...NO_MOVE, x: 3 });
  const m = moved.doc.timeline.features.find((x) => x.id === moved.id)!;
  const bad = { ...moved.doc, timeline: { ...moved.doc.timeline, features: moved.doc.timeline.features.map((x) => (x === m ? { ...x, intent: { ...x.intent, parameters: { ...x.intent.parameters, zzTaper: 1 } } } : x)) } };
  assert.throws(() => readDesignDocument(JSON.parse(JSON.stringify(bad))), /has a number "zzTaper" a move doesn't have/);
  // The same field on the Move item itself (open) is kept.
  const fine = { ...moved.doc, timeline: { ...moved.doc.timeline, features: moved.doc.timeline.features.map((x) => (x === m ? { ...x, zzTaper: 1 } : x)) } };
  assert.equal((opensKeeping(fine as DesignDocument, "a Move with an unknown field").timeline.features.find((x) => x.id === moved.id) as unknown as Record<string, unknown>).zzTaper, 1);
});

// ---- Seeded.

/**
 * One seeded body or sketch edit beyond `timelineEdit`'s, made with Design's own functions: Combine, Move, Duplicate
 * or Pattern put in, one already there changed, a body's colour, an item renamed, a sketch's curve drawn, a point
 * moved or a curve made construction. A refused edit leaves `doc` as it was.
 */
function bodyEdit(r: SeededRandom, doc: DesignDocument): DesignDocument {
  const bodies = bodyIds(doc);
  const items = doc.timeline.features;
  const e = r.next();
  try {
    if (e < 0.12 && bodies.length >= 2) {
      const [target, ...rest] = [...bodies].sort(() => r.next() - 0.5);
      return insertCombine(doc, target, rest.slice(0, 1 + below(r, rest.length)), pick(r, ["join", "cut", "intersect"] as const), r.next() < 0.3).doc;
    }
    if (e < 0.24 && bodies.length > 0) return insertMove(doc, [pick(r, bodies)], { ...NO_MOVE, x: below(r, 40) - 20, turnZ: pick(r, [0, 15, 90]) }).doc;
    if (e < 0.32 && bodies.length > 0) return insertDuplicates(doc, [pick(r, bodies)], r.next() < 0.5 ? undefined : pick(r, ["XY", "XZ", "YZ"] as const)).doc;
    if (e < 0.4 && bodies.length > 0) return insertPattern(doc, [pick(r, bodies)], { kind: "linear", direction: pick(r, ["X", "Y", "Z"] as const), spacing: 5 + below(r, 40), count: 2 + below(r, 3), join: r.next() < 0.3 }).doc;
    if (e < 0.5) {
      const f = items.find((x) => isMoveItem(x) && r.next() < 0.6);
      if (f) return changedMove(doc, f.id, { ...NO_MOVE, y: below(r, 30), turnX: pick(r, [0, 45]) });
      const c = items.find((x) => isCombineItem(x) && r.next() < 0.6);
      if (c) {
        const p = c.intent.parameters as { target: string; tools: string[]; operation: "join" | "cut" | "intersect"; keepTools?: boolean };
        return changedCombine(doc, c.id, p.target, p.tools, pick(r, ["join", "cut", "intersect"] as const), r.next() < 0.5);
      }
      const p = items.find((x) => isPatternItem(x));
      if (p) return changedPattern(doc, p.id, { kind: "linear", direction: "X", spacing: 3 + below(r, 9), count: 2 + below(r, 4), join: false });
      return doc;
    }
    if (e < 0.6 && bodies.length > 0) return setBodyColour(doc, pick(r, bodies), r.next() < 0.2 ? null : pick(r, PALETTE).hex);
    if (e < 0.68 && items.length > 0) {
      const got = renameItem(doc, pick(r, items).id, pick(r, ["Part", "Lid ✓", "Base 2", "x"]) + below(r, 99));
      return "doc" in got ? got.doc : doc;
    }
    const drawn = doc.sketches.filter((s) => s.points.length > 0 && !(s.projected?.length));
    if (drawn.length === 0) return doc;
    const s = pick(r, drawn);
    if (e < 0.78) return drawLine(doc, s.id, pick(r, s.points).id, [below(r, 60) - 30, below(r, 60) - 30]).doc;
    if (e < 0.84) return drawCircle(doc, s.id, [below(r, 60) - 30, below(r, 60) - 30], 1 + below(r, 9)).doc;
    if (e < 0.93) {
      const p = pick(r, s.points);
      return movePoint(doc, s.id, p.id, p.x + below(r, 5) - 2, p.y + below(r, 5) - 2);
    }
    if (s.curves.length === 0) return doc;
    const t = toggleConstruction(doc, s.id, [pick(r, s.curves).id]);
    return "doc" in t ? (t.doc as DesignDocument) : doc;
  } catch {
    return doc; // refused, as the tool would refuse it
  }
}

/** A random edit of any kind: mostly the timeline's, often a body's or sketch's, sometimes edges projected. */
function anyEdit(r: SeededRandom, doc: DesignDocument): DesignDocument {
  const k = r.next();
  if (k >= 0.08 && k < 0.5) return bodyEdit(r, doc);
  try {
    return k < 0.08 ? projectSome(r, doc) : timelineEdit(r, doc);
  } catch {
    return doc; // refused (an edge of a Combine's tool, gone since), as the tool would refuse it
  }
}

/** `doc` rebuilt on the real kernel and taken in as the workspace takes it (points followed, pieces numbered and coloured). */
async function rebuilt(doc: DesignDocument): Promise<DesignDocument> {
  const cache = new BodyCache(kernel);
  try {
    return takenInDoc(doc, await rebuildTimeline(doc, cache, kernel));
  } finally {
    await cache.close();
  }
}

test(`seeded: ${SEEDS} random designs keep their unknown fields through open, save, edits and rebuilds`, async () => {
  let sprinkled = 0;
  let checked = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = seeded(BigInt(seed) + 2_000_000n);
    const at = `seed ${seed}`;
    // A design as the edits leave it, with bodies made and moved, then fields from a newer SpindleLabs on it.
    let doc = timelineEdits(r, partDocument(pick(r, SHAPES), 5 + below(r, 40), 5 + below(r, 40), 5 + below(r, 40)));
    for (let k = below(r, 6); k > 0; k--) doc = bodyEdit(r, doc);
    const made = sprinkle(r, doc, 0.6);
    sprinkled += made.count;
    doc = opensKeeping(made.doc, `${at}, opened`);
    for (let k = 4 + below(r, 10); k > 0; k--) {
      const before = doc;
      doc = anyEdit(r, before);
      assert.deepEqual(lostFields(before, doc), [], `${at}: an edit lost unknown fields`);
      checked += futureFields(doc).size;
    }
    // Rebuilt and taken in, a deleted sketch's extrudes keeping its shape (settleKept), then saved and opened.
    const before = doc;
    doc = await rebuilt(doc);
    assert.deepEqual(lostFields(before, doc), [], `${at}: taking in a rebuild lost unknown fields`);
    const sketch = doc.timeline.features.find(isSketchItem);
    if (sketch) {
      const was = doc;
      const cache = new BodyCache(kernel);
      try {
        doc = await settleKept(kernel, was, deleteItem(was, sketch.id), cache);
      } finally {
        await cache.close();
      }
      assert.deepEqual(lostFields(was, doc), [], `${at}: a delete settled lost unknown fields`);
    }
    const items = doc.timeline.features;
    if (items.length > 1) {
      const got = reorderItem(doc, items.at(-1)!.id, 0);
      const next = "doc" in got ? got.doc : suppressItem(doc, items[0].id, !items[0].suppressed);
      assert.deepEqual(lostFields(doc, next), [], `${at}: a reorder or suppress lost unknown fields`);
      doc = next;
    }
    opensKeeping(doc, `${at}, at the end`);
  }
  // The run checked something: fields were given, and most survived to be compared.
  assert.ok(sprinkled > SEEDS * 5, `only ${sprinkled} unknown fields given`);
  assert.ok(checked > SEEDS * 5, `only ${checked} objects with unknown fields checked`);
});

// ---- Old files and real designs.

const OLD_FILES = new URL("../../../packages/testing/old-files/", import.meta.url);
const SAMPLES = new URL("../src/samples/", import.meta.url);

test("every frozen old file (versions 1 to 15) keeps unknown fields given to it through its upgrade", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const names = ["", "later/"].flatMap((dir) => readdirSync(new URL(dir, OLD_FILES)).filter((n) => n.endsWith(".json")).map((n) => dir + n));
  assert.ok(names.length >= 25, `only ${names.length} old files found`);
  for (const [i, name] of names.entries()) {
    const file = JSON.parse(readFileSync(new URL(name, OLD_FILES), "utf8")) as Project;
    const r = seeded(BigInt(i) + 3_000_000n);
    const { doc: data } = sprinkle(r, file.workspaces.design, 1);
    const opened = projectFromJson(projectToJson({ ...file, workspaces: { ...file.workspaces, design: data } }), READERS).workspaces.design as DesignDocument;
    assert.deepEqual(lostFields(data, opened), [], `${name}: the upgrade lost unknown fields`);
    // Every field came through, even on an object the upgrade moved or renamed (version 1's ids, version 5's body lists).
    const all = (d: unknown) => [...futureFields(d).values()].map((t) => Object.keys(JSON.parse(t)).length).reduce((a, b) => a + b, 0);
    assert.equal(all(opened), all(data), `${name}: unknown fields given and kept`);
    opensKeeping(opened, name);
  }
});

test("the robot arm and the gingerbread house keep unknown fields through open, rebuild and save", async () => {
  const { readFileSync } = await import("node:fs");
  for (const [i, name] of ["robot-arm.spindle", "gingerbread-house.spindle"].entries()) {
    const file = JSON.parse(readFileSync(new URL(name, SAMPLES), "utf8")) as Project;
    const { doc: data, count } = sprinkle(seeded(BigInt(i) + 4_000_000n), file.workspaces.design, 0.3);
    assert.ok(count > 100, `${name}: only ${count} unknown fields given`);
    const opened = opensKeeping(data as DesignDocument, `${name}, opened`);
    const built = await rebuilt(opened);
    assert.deepEqual(lostFields(opened, built), [], `${name}: taking in its rebuild lost unknown fields`);
    opensKeeping(built, `${name}, rebuilt`);
  }
});
