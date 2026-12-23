// Which side of each edge a Chamfer's first distance is along (bug-reports
// #75 M2-5). The kernel measures it along the face that runs the edge
// forwards (`edge_faces[e][0]`), the other with Flip; an extrude flipped, or
// a cut that reaches the edge's corner, can turn that round, and an uneven
// chamfer (1 mm × 4 mm) then lay the other way without a word. So a Chamfer
// holds the name of that face for each of its edges, as it was made
// (`sides`, Design data version 35), and the kernel is asked for the flip
// that puts the first distance on it. Edges made alike can come to need
// different flips, and the kernel takes one flip for all its edges, so they
// are then cut in two goes (`chamferSided`).

import { KernelError, type BodyHandle, type BodyView, type ChamferResult, type ChamferSize, type KernelCalls } from "@fission/core";

/** Why edges that meet at a corner can't be cut when they need different flips: the kernel cuts corners only in one go, and today none. */
const MEET = "two of the edges picked meet at a corner, which a chamfer can't join yet";

/**
 * Whether edge `e` of a body now runs the other way round its faces than the face named `side` says (its first distance
 * would go on the other face): `faces` the body's faces' names. False when no name was kept, or neither face has it.
 */
export function sideTurned(view: BodyView, faces: readonly { names: readonly string[] }[], e: number, side: string | undefined): boolean {
  const pair = view.edge_faces[e];
  if (side === undefined || pair == null) return false;
  return !faces[pair[0]].names.includes(side) && faces[pair[1]].names.includes(side);
}

/** The name of the face edge `e`'s first distance is along with no flip, the edge `turned` or not; undefined for a face with none. */
export function sideOf(view: BodyView, faces: readonly { names: readonly string[] }[], e: number, turned: boolean): string | undefined {
  const pair = view.edge_faces[e];
  return pair == null ? undefined : faces[pair[turned ? 1 : 0]].names[0];
}

/**
 * The kernel's chamfer of `edges` of `handle` at `size`, each edge with its
 * own flip (`flips`, in step with `edges`). In one go when all are flipped
 * alike or the size is equal (where flip means nothing); else one go for
 * each way in turn, the edges left found again on the body so far by their
 * ends, which a go leaves where they were (no two edges cut meet), and
 * their flips worked out again there, since a go can itself turn an edge
 * round. The answer is as from one go: its faces from the body's own faces
 * and edges, a refusal naming the body's own edges. Whoever calls frees its
 * body.
 */
export async function chamferSided(kernel: KernelCalls, handle: BodyHandle, edges: readonly number[], size: ChamferSize, flips: readonly boolean[]): Promise<ChamferResult> {
  if ("equal" in size || flips.every((f) => f === flips[0])) return kernel.call("body_chamfer", handle, [...edges], size, "equal" in size ? false : flips[0]);
  const view = await kernel.call("body_view", handle);
  const corners = edges.flatMap((e) => view.edge_vertices[e]);
  if (new Set(corners).size !== corners.length) {
    // The kernel's own refusal of a corner, asked for all of them; an answer is no answer here, since one flip is wrong for some.
    const joined = await kernel.call("body_chamfer", handle, [...edges], size, false);
    await kernel.call("body_free", joined.body).catch(() => {});
    throw new Error(MEET);
  }
  const ends = (v: BodyView, e: number) => v.edge_vertices[e].map((p) => v.vertex_points[p].join()).sort().join(" ");
  // The body so far, its faces from the body's own, and the edges left: which of the body's own, there, and the flip there.
  let now: ChamferResult = { body: handle, faces: Array.from({ length: view.faces }, (_, face) => ({ from: "face", face })) };
  let left = edges.map((own, k) => ({ own, edge: own, flip: flips[k] }));
  const free = async (body: BodyHandle) => {
    if (body !== handle) await kernel.call("body_free", body).catch(() => {}); // a kernel restarted meanwhile holds it no more
  };
  try {
    for (;;) {
      const go = left.filter((x) => x.flip === left[0].flip);
      const own = (edge: number) => go.find((x) => x.edge === edge)?.own ?? edge;
      const next = await kernel.call("body_chamfer", now.body, go.map((x) => x.edge), size, go[0].flip).catch((e: unknown) => {
        // Only a refusal names edges; one that says the kernel stopped or took too long is said as it is.
        if (!(e instanceof KernelError) || e.inputs.length === 0) throw e;
        throw new KernelError({ kind: e.kind, message: e.message, inputs: e.inputs.map((i) => (i.input === "edge" ? { ...i, edge: own(i.edge) } : i)), touches: e.touches, thin: e.thin });
      });
      const faces = next.faces.map((f): ChamferResult["faces"][number] => (f.from === "face" ? now.faces[f.face] : { from: "edge", edge: own(f.edge) }));
      await free(now.body);
      now = { body: next.body, faces };
      left = left.filter((x) => !go.includes(x));
      if (left.length === 0) return now;
      const mid = await kernel.call("body_view", now.body);
      const place = new Map(mid.edge_vertices.map((_, e) => [ends(mid, e), e] as const));
      left = left.map(({ own: e }) => {
        const edge = place.get(ends(view, e));
        const pair = edge === undefined ? null : mid.edge_faces[edge];
        if (edge === undefined || pair == null) throw new Error(MEET);
        const first = now.faces[pair[0]];
        const same = first.from === "face" && first.face === view.edge_faces[e]![0];
        return { own: e, edge, flip: flips[edges.indexOf(e)] === same };
      });
    }
  } catch (e) {
    await free(now.body);
    throw e;
  }
}
