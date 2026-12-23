// What a TestLab answer was worked out from in Design (bug-reports #33, A4-1 and A4-2). The study's graph node reads
// the features there when it was last looked up, so a feature added afterwards (a new id nothing reads) or a body hidden
// (which changes what Join all joins) marked nothing, and a Run whose design changed while it worked marked itself up
// to date over the change. Each time a study is marked up to date, the Design data it was worked out from is kept here
// by its node; a look-up that finds other data marks the study out of date.
import type { DependencyGraph, Project } from "@fission/core";

/**
 * Design's data as text, less what only changes how the part looks (each body's colour, the origin's planes shown):
 * the same text, the same part. Anything else that changes (a feature added, edited or moved, a body hidden) reads as
 * a change, the safe side.
 */
export function designKey(project: Pick<Project, "workspaces">): string {
  const design = project.workspaces.design;
  if (design === null || typeof design !== "object") return JSON.stringify(design ?? null);
  const { colours: _colours, shownPlanes: _planes, ...part } = design as Record<string, unknown>;
  return JSON.stringify(part);
}

/** By graph, each study node's Design data when it was last marked up to date (kept across TestLab's unmounts, as the graph's marks are). */
const freshFrom = new WeakMap<DependencyGraph, Map<string, string>>();

/**
 * A run of study `node` finished: marked up to date when Design's data now (`now`) is what it was when the run began
 * (`from`), and that data kept; otherwise marked out of date (the design changed while it ran), the answer kept to show.
 * Returns whether it was marked up to date.
 */
export function markRunDone(graph: DependencyGraph, node: string, from: string, now: string): boolean {
  if (!graph.has(node)) return false;
  if (from !== now) {
    graph.markStale(node);
    return false;
  }
  graph.markFresh(node);
  let kept = freshFrom.get(graph);
  if (!kept) freshFrom.set(graph, (kept = new Map()));
  kept.set(node, from);
  return true;
}

/** A look-up of study `node`: marked out of date when it was last marked up to date from other Design data than `now`. */
export function markIfDesignChanged(graph: DependencyGraph, node: string, now: string): void {
  const from = freshFrom.get(graph)?.get(node);
  if (from !== undefined && from !== now && graph.has(node) && !graph.isStale(node)) graph.markStale(node);
}
