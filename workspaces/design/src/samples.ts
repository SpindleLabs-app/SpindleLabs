// Insert ▾ > Example models (Ben, 2026-12-10): whole ready-made designs, the robot arm, the gingerbread house and
// the starship (Ben, 2026-12-12) and the ?demo drone frame, added into the open design as their own timeline items and
// bodies, the way a preset is added as a new body. Each is a project file shipped with the app and fetched only when picked, so first
// load stays as it was.
// `insertedDesign` is the document change, a pure function: every id the example holds (items, sketches, points,
// curves, profiles, constraints, and every name made from them: "body:feature-12", "face:feature-3/top") moves past
// the open design's counter, so no id is ever used twice; its bodies take the next body numbers; a name already used
// in the design takes the next free number, as the app's own names do.

import type { Feature } from "@fission/core";
import { eyeOrder, insertAt, nameKey, numberBodies, readDesignDocument, takenNames, type DesignDocument } from "./document.ts";

export interface ExampleModel {
  id: string;
  label: string;
  /** What the menu item's tooltip says. */
  title: string;
  /** The project file's text, fetched when asked. */
  load: () => Promise<string>;
}

export const EXAMPLES: readonly ExampleModel[] = [
  {
    id: "robot-arm",
    label: "Robot arm",
    title: "Add a six-axis robot arm (about 1.9 m tall, 91 bodies), built step by step in the timeline",
    load: async () => (await import("./samples/robot-arm.spindle?raw")).default,
  },
  {
    id: "gingerbread-house",
    label: "Gingerbread house",
    title: "Add a Christmas gingerbread house on a snowy cake board (about 42 cm across, 207 bodies), built step by step in the timeline",
    load: async () => (await import("./samples/gingerbread-house.spindle?raw")).default,
  },
  {
    id: "starship",
    label: "Starship",
    title: "Add a sci-fi starship on a display stand (about 47 cm long, 499 bodies), built step by step in the timeline",
    load: async () => (await import("./samples/starship.spindle?raw")).default,
  },
  {
    id: "drone",
    label: "Racing drone frame",
    title: "Add the racing drone frame from the demo tour (4 arms, a canopy), built step by step in the timeline",
    load: async () => (await import("../../../apps/fission/src/demo/drone.spindle?raw")).default,
  },
];

/** The undo step an example's insert is recorded as: "Insert Robot arm". */
export const exampleStep = (e: Pick<ExampleModel, "label">) => `Insert ${e.label}`;

/**
 * The id kinds the design's one counter gives ("feature-3", "point-7"…), standing alone or inside a name, plain or
 * percent-encoded as a held edge's name holds them ("design:face%3Afeature-119%2Ftop…").
 */
export const COUNTED = /(?:(?<![A-Za-z0-9_-])|(?<=%[0-9A-Fa-f]{2}))(feature|sketch|point|line|circle|arc|profile|constraint|construct)-(\d+)(?![0-9])/g;

/** The design part of a project file's text, read as Design reads any file (migrated to this version). */
export function exampleDesign(projectText: string): DesignDocument {
  const project = JSON.parse(projectText) as { workspaces?: { design?: unknown } };
  if (project.workspaces?.design === undefined) throw new Error("this example has no design in it");
  return readDesignDocument(project.workspaces.design);
}

/**
 * `doc` with every item of `example` put in at its marker, in order, ids moved past `doc`'s counter, bodies
 * numbered after `doc`'s, names made unique; the ids of the items added, in order.
 */
export function insertedDesign(doc: DesignDocument, example: DesignDocument): { doc: DesignDocument; ids: string[] } {
  const shift = doc.nextId - 1;
  const moved = JSON.parse(JSON.stringify(example).replace(COUNTED, (_, kind: string, n: string) => `${kind}-${Number(n) + shift}`)) as DesignDocument;
  // Names: one already in the design (or met earlier in the example) takes the next free number.
  const taken = takenNames(doc);
  const renamed = new Map<string, string>();
  for (const f of moved.timeline.features) {
    const name = f.provenance.self.label;
    let fresh = name;
    for (let n = 2; taken.has(nameKey(fresh)); n++) fresh = `${name} ${n}`;
    taken.add(nameKey(fresh));
    if (fresh !== name) renamed.set(f.id, fresh);
  }
  const labelOf = (id: string, label: string) => renamed.get(id) ?? label;
  const features: Feature[] = moved.timeline.features.map((f) => ({
    ...f,
    provenance: { ...f.provenance, self: { ...f.provenance.self, label: labelOf(f.id, f.provenance.self.label) }, from: f.provenance.from.map((p) => ({ ...p, label: labelOf(p.id, p.label) })) },
  }));
  const at = insertAt(doc);
  const all = [...doc.timeline.features];
  all.splice(at, 0, ...features);
  const timeline = doc.timeline.marker === undefined || features.length === 0 ? { ...doc.timeline, features: all } : { ...doc.timeline, features: all, marker: features.at(-1)!.id };
  const firstBody = doc.nextBody ?? 1;
  const bodies = [...(doc.bodies ?? []), ...(moved.bodies ?? []).map((b) => ({ ...b, number: b.number + firstBody - 1 }))];
  const nextBody = firstBody + (moved.nextBody ?? 1) - 1;
  let next: DesignDocument = {
    ...doc,
    nextId: doc.nextId + example.nextId - 1,
    profiles: [...doc.profiles, ...moved.profiles],
    sketches: [...doc.sketches, ...moved.sketches],
    timeline,
    ...(doc.kept || moved.kept ? { kept: { ...doc.kept, ...moved.kept } } : {}),
    // Colours (step 66b): the example's under its moved ids, beside the design's own (no id is in both).
    ...(doc.colours || moved.colours ? { colours: { ...doc.colours, ...moved.colours } } : {}),
    bodies,
    nextBody,
  };
  const shut = new Set([...(doc.hidden ?? []), ...(moved.hidden ?? [])]);
  if (shut.size > 0) next = { ...next, hidden: eyeOrder(next, shut) };
  return { doc: numberBodies(next), ids: features.map((f) => f.id) };
}
