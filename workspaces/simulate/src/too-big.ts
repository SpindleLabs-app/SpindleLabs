// TestLab H4o: a run the solver can't take, said in TestLab's own words. The kernel refuses a mesh with too many points
// in words written for the kernel's callers: they tell the person to type a mesh size (TestLab offers only Coarse,
// Normal and Fine) or to make a wall thicker (a change of shape, which TestLab never suggests: Ben's patent rule,
// test/shape-words.ts), and for a Fine run they blame a thin wall even where Fine's halved spacing alone is the cause.
// Only those refusals are reworded, found by the cap they name; every other refusal is the kernel's words, as before.
import { FINE_REFUSED } from "./heat-mesh.ts";
import type { HeatMesh } from "./heat-study.ts";

const MESH_NAME: Record<HeatMesh, string> = { coarse: "Coarse", normal: "Normal", fine: "Fine" };

/** The solver's cap on a mesh's nodes, as each of the kernel's too-many-nodes refusals names it. */
const SOLVER_CAP = /\bthe solver takes at most (\d+)\b(?!\.\d)/;
/** The volume mesher's cap on its corner points. */
const VOLUME_CAP = /^The volume mesh would need more than (\d+) points\b/;

/** Fine's reason is its own spacing: half Normal's in each direction, so about 2³ = 8 times the points. */
const FINE_EIGHTH = " Normal asks for about an eighth of the points.";
/** Normal is the kernel's own size and Coarse coarser: past the cap, the part's thinness or detail is why. */
const THIN_WHY =
  " A mesh's points must be about as close together as the part's thinnest walls and smallest details are small, so a part that is large for how thin it is needs a great many.";

/**
 * The words for a run (or one of Check the mesh's runs) the kernel refused, `message` its words and `mesh` the mesh
 * that run asked for. A too-many-points refusal is said as what happened and why, nothing to change; anything else is
 * `message`, with `FINE_REFUSED` after it for a Fine run.
 */
export function kernelRefusalWords(message: string, mesh: HeatMesh): string {
  const why = mesh === "fine" ? FINE_EIGHTH : THIN_WHY;
  const volume = VOLUME_CAP.exec(message);
  if (volume) return `This part's ${MESH_NAME[mesh]} mesh needs more than ${Number(volume[1]).toLocaleString("en")} corner points, more than TestLab can mesh.${why}`;
  const solver = SOLVER_CAP.exec(message);
  if (solver) return `This part's ${MESH_NAME[mesh]} mesh needs more points than TestLab can solve (at most ${Number(solver[1]).toLocaleString("en")}).${why}`;
  return mesh === "fine" ? `${message}${FINE_REFUSED}` : message;
}
