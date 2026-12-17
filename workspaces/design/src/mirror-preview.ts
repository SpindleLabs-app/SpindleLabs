// Mirror body's live preview (live previews batch 3, Ben's rule of 16 Dec 2026: a change shows its end result before
// it is made). Mirror body is a one-click Modify ▾ row, so its preview is drawn while the pointer is on the row (or
// the row has the focus, or a finger rests on it): each picked body's mirror image across the row's plane, drawn
// see-through as the copies OK makes. The rebuild mirrors the source's spec with the kernel (duplicate.ts
// `mirrorMotion`); a reflection maps the body's surface onto the mirrored body's surface exactly, so the picked
// bodies' meshes reflected across the same plane are the copies' shape, drawn from the meshes on screen.

import type { DisplayMesh } from "@fission/core";
import type { PreviewBody } from "./pattern-tool.ts";

type Point = [number, number, number];

/**
 * `p` reflected across the plane through `point` with normal `normal` (any length but 0): p − 2((p − o)·n̂)n̂, with
 * o left out for a direction (`vector`), which is how a normal is carried across.
 */
export function reflectPoint(p: readonly number[], point: readonly number[], normal: readonly number[], vector = false): Point {
  const len = Math.hypot(normal[0], normal[1], normal[2]);
  if (!(len > 0)) throw new Error("a mirror plane needs a normal");
  const n = [normal[0] / len, normal[1] / len, normal[2] / len];
  const o = vector ? [0, 0, 0] : point;
  const d = 2 * ((p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] + (p[2] - o[2]) * n[2]);
  return [p[0] - d * n[0], p[1] - d * n[1], p[2] - d * n[2]];
}

/** The most points (mesh corners and edge-line ends) drawn, as Pattern's preview caps them (pattern-tool.ts PREVIEW_POINTS). */
export const MIRROR_PREVIEW_POINTS = 600_000;

/**
 * The picked `bodies` (by id, as drawn) reflected across the plane as one mesh, or null when none is drawn or they
 * pass `maxPoints` (the row then previews nothing rather than part of them). A reflection turns a surface's sides
 * round, so each triangle's corners are put the other way round: its front stays outside, as the kernel keeps the
 * mirrored body's (duplicate.ts: "inside out never").
 */
export function mirroredMesh(drawn: readonly PreviewBody[], bodies: readonly string[], point: readonly number[], normal: readonly number[], maxPoints = MIRROR_PREVIEW_POINTS): DisplayMesh | null {
  const shown = bodies.flatMap((id) => drawn.filter((b) => b.body === id));
  if (shown.length === 0) return null;
  const points = shown.reduce((n, b) => n + (b.view.mesh.positions.length + b.view.mesh.edge_lines.length) / 3, 0);
  if (points > maxPoints) return null;
  const out: DisplayMesh = { positions: [], normals: [], indices: [], triangle_faces: [], edge_lines: [], edge_line_edges: [] };
  const reflectAll = (list: readonly number[], vector: boolean, into: number[]) => {
    for (let n = 0; n + 2 < list.length; n += 3) {
      const q = reflectPoint([list[n], list[n + 1], list[n + 2]], point, normal, vector);
      into.push(q[0], q[1], q[2]);
    }
  };
  for (const b of shown) {
    const mesh = b.view.mesh;
    const first = out.positions.length / 3;
    reflectAll(mesh.positions, false, out.positions);
    reflectAll(mesh.normals, true, out.normals);
    for (let t = 0; t + 2 < mesh.indices.length; t += 3) out.indices.push(mesh.indices[t] + first, mesh.indices[t + 2] + first, mesh.indices[t + 1] + first);
    for (const f of mesh.triangle_faces) out.triangle_faces.push(f);
    reflectAll(mesh.edge_lines, false, out.edge_lines);
    for (const e of mesh.edge_line_edges) out.edge_line_edges.push(e);
  }
  return out;
}

/** Under the view while a Mirror row is previewed. */
export const mirrorPreviewWords = (count: number, across: string) => `Preview: the see-through ${count === 1 ? "body is the mirror image" : `bodies are the ${count} mirror images`} Mirror makes across ${across}.`;
/** Too many points to draw quickly: nothing drawn, and the line says so. */
export const MIRROR_TOO_BIG = "No preview: these bodies are too detailed to draw quickly. Choose the row to make the mirror images.";
