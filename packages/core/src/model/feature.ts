// Features that know what they are, and objects that know where they came from.
//
// A timeline feature stores its INTENT (type, parameters, purpose), not
// just the geometry it made, so other workspaces can use it directly: CAM
// drills holes, Laser tells cuts from engraves, Slice treats holes
// specially. Every object also carries its PROVENANCE ("where did I come
// from?") and the ids it depends on, which feed the dependency graph
// (graph.ts).
//
// This is the structure the full timeline (step 24) uses. Today Design's
// one part is feature #1 of a one-step timeline; step 24 appends to the
// list instead of converting an old format.

import type { WorkspaceId } from "./project.ts";

export type ParameterValue = number | string | boolean;

/** A sketch region an extrude names (Design, step 48): the curves round its outside by id, and its centroid (mm) to tell two of one name apart. */
export interface RegionParameter {
  outer: readonly { curve: string; reversed: boolean }[];
  centroid: readonly [number, number];
}

/** A Design extrude's profiles after its first (Design data version 18): each a sketch and, when it has several, the region of it. */
export type ProfilesParameter = readonly { sketch: string; region?: RegionParameter }[];

/** A Design construction's names by slot (step 59a1): each a plane, axis, point, face, edge, corner or earlier construction by name. */
export type NamesParameter = Readonly<Record<string, string>>;

/** A Design construction's last answer (step 59a1): a plane, axis or point in the world, as the kernel gave it. */
export type AnswerParameter = { readonly kind: "plane" | "axis" | "point"; readonly point: readonly [number, number, number]; readonly normal?: readonly [number, number, number]; readonly direction?: readonly [number, number, number]; readonly near?: readonly [number, number, number] };

/** Which way a Design construction's line runs along its edge: two corners' names and two faces' (Design data version 35). */
export type WayParameter = { readonly ends?: readonly [string, string]; readonly faces?: readonly [string, string] };

/** The frame of the body a Design construction goes with (Design data version 35), and whether it is made from more than that body. */
export type BaseParameter = { readonly body: { readonly origin: readonly [number, number, number]; readonly xAxis: readonly [number, number, number]; readonly normal: readonly [number, number, number]; readonly size?: number }; readonly loose?: true };

/** The pieces a Design item goes on working on since an earlier edit split a body it works on (Design data version 35): each with the body it came off. */
export type SplitParameter = readonly { readonly piece: string; readonly of: string }[];

/** What a feature is for, in words and numbers. */
export interface Intent {
  /** e.g. "box", "extrude", later "hole", "pocket", "engrave". */
  type: string;
  /** Lengths in mm, angles in degrees; a list of ids where a feature names several things (a Design Move's bodies); a Design extrude's sketch region and its other profiles. */
  parameters: Record<string, ParameterValue | readonly string[] | RegionParameter | ProfilesParameter | NamesParameter | AnswerParameter | WayParameter | BaseParameter | SplitParameter>;
  /** One line for people, e.g. "Box: 40 × 30 × 20 mm". */
  summary: string;
  /** Optional: why it is there, e.g. "mounting hole for an M3 screw". */
  purpose?: string;
}

/** One object something came from, e.g. "Logo v3" in Vector. */
export interface Origin {
  workspace: WorkspaceId;
  id: string;
  label: string;
}

/** Where an object came from. */
export interface Provenance {
  /** The object itself. */
  self: Origin;
  /** What it was made from or applied to, in order. */
  from: Origin[];
}

/** One step of a timeline (Design today; CAM setups and print plates later use the same shape). */
export interface Feature {
  id: string;
  intent: Intent;
  provenance: Provenance;
  /** Ids of the objects this feature reads (profiles, sketches, earlier features). */
  dependsOn: string[];
  /** Turned off in the timeline: kept, but not built. */
  suppressed: boolean;
}

/** Features in build order. */
export interface Timeline {
  features: Feature[];
}

/**
 * Each workspace's name as people read it: the one place the names live (Ben,
 * 2026-11-12: the app is SpindleLabs and each workspace is a "Lab"). Only the
 * words change here; the ids ("simulate", "manufacture", …) stay as they are
 * in code, links and project files, so every saved project still opens.
 * Simulate is TestLab (Ben's name); Manufacture is CNCLab and Circuit is
 * PCBLab, the plain words makers use for them.
 */
export const WORKSPACE_NAMES: Readonly<Record<WorkspaceId, string>> = {
  design: "DesignLab",
  render: "RenderLab",
  simulate: "TestLab",
  manufacture: "CNCLab",
  laser: "LaserLab",
  slice: "SliceLab",
  circuit: "PCBLab",
  vector: "VectorLab",
  image: "ImageLab",
  layout: "LayoutLab",
  video: "VideoLab",
};
const workspaceNames = WORKSPACE_NAMES;

/** A workspace's name as people read it, e.g. "DesignLab". */
export const workspaceName = (id: WorkspaceId): string => workspaceNames[id];

const where = (o: Origin) => `${o.label} in ${workspaceNames[o.workspace]}`;

/**
 * "Where did I come from?" in one sentence for the properties panel, e.g.
 * "This engraving comes from Logo v3 in VectorLab, applied to Body 2 in DesignLab."
 */
export function describeProvenance(p: Provenance): string {
  if (p.from.length === 0) return `${p.self.label} was made in ${workspaceNames[p.self.workspace]}.`;
  const [first, ...rest] = p.from;
  const applied = rest.length ? `, applied to ${rest.map(where).join(", then ")}` : "";
  return `${p.self.label} comes from ${where(first)}${applied}.`;
}
