// A field of the saved Design data must never land without a version bump or a line in docs/project-format.md.
// Cold read 2026-10-31: step 35e2h added `face.body` (it changes what is built) to version 4 with neither, so a
// version 4 reader of an older build opened such a file and silently built the sketch in the wrong place.
//
// This test reads the saved types' property names from the source and holds them to a ledger for the current
// version. Adding a field fails it until its author (1) adds the name below, (2) writes it into
// docs/project-format.md, and (3) if an older reader would build something different without it, raises
// DesignDocument.version and writes the migration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const read = (p: string) => readFileSync(root(p), "utf8");

/** The property names of `export interface name { … }`, found by their indentation of two spaces. */
export function propertyNames(source: string, name: string): string[] {
  const start = source.indexOf(`export interface ${name} {`);
  if (start < 0) throw new Error(`no interface ${name}`);
  const end = source.indexOf("\n}", start);
  const body = source.slice(start, end);
  return [...body.matchAll(/^ {2}([A-Za-z_]\w*)\??:/gm)].map((m) => m[1]);
}

// Design data version 13 (hunt 11-06): each Combine piece's remembered faces (`faces` on BodyRecord), which a version 12
// reader would renumber pieces without. Version 12 (35e2n): a Move's `scale` (Scale) and a Duplicate's `mirror` (Mirror body), in parameters, which
// hold no typed fields, so nothing new below; a version 11 reader would refuse the Move and build the copy unmirrored.
// Version 11 (35e2m): a Duplicate item (`intent.type` "duplicate", its `body` in its parameters, which hold
// no typed fields, so nothing new below), which a version 10 reader would refuse as an unknown item. Version 10: an extrude of a sketch may join, cut or intersect bodies made before it (`operation` and
// `bodies` in its parameters, which hold no typed fields, so nothing new below), which a version 9 reader would build
// as a new body. Version 9 (48): an extrude of a sketch may name its region (`region`, held to its fields below), which
// a version 8 reader would build as the sketch's one outline. Version 8 (47e, 47f): construction curves
// (`construction` on each curve kind) and dimensions (two new constraint kinds), which a version 7 reader would build
// without. Changing any list: see the top of this file.
// Design data version 14 (FK2): a circle tagged with its fit (`fit` on SketchCircleCurve), which a version 13 reader
// would drop on saving, losing what the hole is for.
// Design data version 15 (35f1f2b): a pin's `name` or a projection's `edge` may hold a Combine result's edge by its name
// across the design ("design:…", its `feature` the Combine), in fields already listed, so nothing new below; a version 14
// reader would hold such a point where it was.
// Design data version 16 (hunt 11-08): an Extrude Join's piece holding only the extrude is `body:<the extrude>`, where
// version 15 named it piece 1 (the upgrade renames every body id in the data), in fields already listed (a BodyRecord's
// `id` and `faces`), so nothing new below; a version 15 reader would refuse the extrude's own id as a body.
// Design data version 17 (#517): a constraint may name a point that follows a body beside a point of the sketch's own, in
// fields already listed, so nothing new below; a version 16 reader would refuse the file.
// Design data version 18 (Ben 11-11): an extrude of a sketch may hold more profiles (`more` in its parameters, a list of
// ProfileRef, held to its fields below), which a version 17 reader would build as the first profile alone.
// Design data version 19 (SL #583 item 3): a face sketch's `face` may record `reversed`, whether its face was its name's
// face turned round when drawn (a Cut's wall); it changes what is built (a face found the other way about holds the
// sketch with its plane lost), and a version 18 reader would place it silently.
// Design data version 20 (SL #632): each profile of an extrude after its first keeps its own shape, under the key
// "<extrude>/profile:k" of `kept` (a map, its keys not listed here), where version 19 filed every profile of a sketch
// under one; a version 19 reader would refuse the key.
// Design data version 21 (step 53a1): an extrude of a sketch may say `symmetric: true` in its parameters (going half its
// distance each way from the sketch's plane), which a version 20 reader would build all on one side.
// Design data version 22 (SL #707): a face sketch's `body` is the frame of the input face its name names (on a face a Join
// merged from level faces, that input's); one drawn before recorded the merged face's first input's, and is marked
// `first` as it is read, so it is carried as before; a version 21 reader would carry a new one by the wrong input.
// Design data version 23 (Ben 2026-11-14): a Cut or Intersect extrude may say `through: true` in its parameters (going
// through every body it picks, its length worked out on each rebuild), which a version 22 reader would stop at its distance.
// Design data version 24 (step 44a): a timeline item may be a Chamfer (`intent.type` "chamfer", its parameters a body, the
// edges by their design-wide names, a distance, a second distance or an angle, and flip), which a version 23 reader would refuse as an unknown feature.
// Design data version 25 (step 61): a timeline item may be a Pattern (`intent.type` "pattern", its parameters the bodies, kind
// linear (direction, spacing, count, an optional direction2, spacing2 and count2) or circular (axis, centre, count, angle), and
// join), which a version 24 reader would refuse as an unknown feature.
// Design data version 26 (step 59a1): a timeline item may be a construction plane, axis or point (`intent.type` "construct",
// its parameters the kind, its inputs by name, a distance or angle, and its last answer), which a version 25 reader would refuse as an unknown feature.
// Design data version 27 (step 35h2c): a timeline item may be a Shell (`intent.type` "shell", its parameters the body, the
// faces left open by name and the wall thickness), which a version 26 reader would refuse as an unknown feature.
// Design data version 28 (step 59a3): a sketch may be on a construction plane (`plane` "construct:<id>", its content keeping
// `drawn`), a Duplicate may mirror across one, and the hidden list may name a construction or "folder-constructions".
// Design data version 29 (step 59a3b): a circular Pattern's axis may be a construction axis ("construct:<id>"), with no
// centre, depending on it after its bodies' items.
// Design data version 30 (SL #759 item 4): a body extruded from a sketch the rebuild places starts its own frame from
// that sketch's, so a face sketch's `body` on it holds it; one drawn before is marked `unbased` as it is read, so it is
// carried as before until a rebuild writes its frame by today's rule; a version 29 reader would carry a new one wrong.
// Design data version 31 (step 66b): a body may have its own colour (`colours`, by body id, "#rrggbb" in lower case),
// which a version 30 reader would drop on its next save.
// Design data version 32 (bug-reports #43): a pin or projection on a body names the item its corner or edge comes from, not
// the last to change the body, in fields already listed; a version 31 reader refuses a design-wide name on a plain item.
// Design data version 33 (bug-reports #61): an extrude's kept shape says when it lay on an origin plane (`origin`), so
// what is drawn on it stays put, and a sketch on a Chamfer's sloping face records the frame of the body it was cut on;
// one drawn before is marked `unchamfered` as it is read and carried as before until a rebuild writes its frame by
// today's rule. A version 32 reader would move what is drawn on either.
// Design data version 34 (bug-reports #75): a projected line names the corners its two ends are on (`corners`), so a side
// drawn again beside its edge leaves them where they were; a version 33 reader would drop the names and swap the ends.
// Design data version 35 (bug-reports #75): a construction keeps the way its line runs (`way`) and its body's frame (`base`),
// a sketch on its plane that body's frame (`drawnOn`), a Chamfer the faces its distances are along (`sides`), and an item
// working on whole bodies the pieces that came off them since (`splits`); a version 34 reader would drop them and turn,
// swap or leave out what they hold.
// Design data version 36: an extrude with an `operation` may hold more profiles (`more`); a version 35 reader would refuse it as broken.
// Design data version 37: an extrude may go up to a face (`to`) or through the first wall only (`wall`); a version 36 reader would build it at the distance last typed.
// Design data version 38 (bug-reports #75): a face sketch turns round with its face when an extrude is flipped; one drawn
// before is marked `sided` as it is read and keeps its side; a version 37 reader would leave its extrude inside the body.
const LEDGER_VERSION = 38;
const LEDGER: { file: string; type: string; names: string[] }[] = [
  { file: "workspaces/design/src/document.ts", type: "DesignDocument", names: ["version", "nextId", "profiles", "sketches", "timeline", "kept", "bodies", "nextBody", "hidden", "shownPlanes", "colours"] },
  { file: "workspaces/design/src/document.ts", type: "Sketch", names: ["id", "points", "curves", "constraints", "face", "drawn", "drawnOn", "pins", "projected"] },
  { file: "workspaces/design/src/document.ts", type: "KeptShape", names: ["points", "curves", "placement", "origin"] },
  { file: "workspaces/design/src/document.ts", type: "SketchLineCurve", names: ["id", "kind", "start", "end", "construction"] },
  { file: "workspaces/design/src/document.ts", type: "SketchCircleCurve", names: ["id", "kind", "centre", "radius", "construction", "fit"] },
  { file: "workspaces/design/src/document.ts", type: "SketchArcCurve", names: ["id", "kind", "start", "end", "centre", "construction"] },
  { file: "workspaces/design/src/document.ts", type: "SketchDistance", names: ["id", "kind", "a", "b", "value"] },
  { file: "workspaces/design/src/document.ts", type: "SketchDiameter", names: ["id", "kind", "circle", "value"] },
  { file: "workspaces/design/src/face-sketch.ts", type: "SketchFace", names: ["frame", "side", "held", "body", "reversed", "first", "unbased", "unchamfered", "sided"] },
  { file: "workspaces/design/src/projection.ts", type: "SketchProjection", names: ["id", "feature", "edge", "made", "corners"] },
  { file: "workspaces/design/src/regions.ts", type: "RegionRef", names: ["outer", "centroid"] },
  { file: "workspaces/design/src/regions.ts", type: "RegionPiece", names: ["curve", "reversed"] },
  { file: "workspaces/design/src/document.ts", type: "BodyRecord", names: ["id", "number", "faces"] },
  { file: "workspaces/design/src/extrude-profiles.ts", type: "ProfileRef", names: ["sketch", "region"] },
];

test("the saved types' fields are exactly the ledger of the current data version", () => {
  const doc = read("workspaces/design/src/document.ts");
  assert.match(doc, new RegExp(`^ {2}version: ${LEDGER_VERSION};`, "m"), "DesignDocument.version changed: update LEDGER_VERSION and the ledger");
  for (const { file, type, names } of LEDGER) {
    assert.deepEqual(propertyNames(read(file), type), names, `${type} changed: add the field to the ledger, to docs/project-format.md, and bump the version if older readers would build it differently`);
  }
});

test("every ledger field is written in docs/project-format.md", () => {
  const format = read("docs/project-format.md");
  for (const { type, names } of LEDGER) {
    for (const n of names) assert.ok(new RegExp(`\`${n}\`|\\b${n}\\??:|"${n}"`).test(format), `docs/project-format.md never mentions ${type}.${n}`);
  }
});

test("the ledger can fail: an extra field, a missing one and an unknown interface are all seen", () => {
  const src = "export interface Thing {\n  a: number;\n  b?: string;\n  /** doc */\n  c: boolean;\n    nested: number;\n}\n";
  assert.deepEqual(propertyNames(src, "Thing"), ["a", "b", "c"], "nested (deeper indent) is not a field");
  assert.notDeepEqual(propertyNames(src.replace("  c: boolean;\n", "  c: boolean;\n  d: number;\n"), "Thing"), ["a", "b", "c"]);
  assert.throws(() => propertyNames(src, "Other"), /no interface Other/);
});
