// TestLab H4o: a run the solver can't take, said in TestLab's own words. The kernel refuses a mesh with too many points
// in words written for the kernel's callers: they tell the person to type a mesh size (TestLab offers only Coarse,
// Normal and Fine) or to make a wall thicker (a change of shape, which TestLab never suggests: Ben's patent rule,
// test/shape-words.ts), and for a Fine run they blame a thin wall even where Fine's halved spacing alone is the cause.
// Only those refusals are reworded, found by the cap they name; every other refusal is the kernel's words, as before.
// H4q adds the other mesh refusals whose words ask for a mesh size: the surface mesh's own cap (a 40 × 30 × 0.2 mm box
// on Normal, where no size was chosen at all), a mesh that never settles, and a size under the mesher's floor.
import { UNKNOWN_BODY_WORDS } from "@fission/core";
import { FINE_REFUSED } from "./heat-mesh.ts";
import type { HeatMesh } from "./heat-study.ts";

const MESH_NAME: Record<HeatMesh, string> = { coarse: "Coarse", normal: "Normal", fine: "Fine" };

/** The solver's cap on a mesh's nodes, as each of the kernel's too-many-nodes refusals names it. */
const SOLVER_CAP = /\bthe solver takes at most (\d+)\b(?!\.\d)/;
/** The volume mesher's cap on its corner points. */
const VOLUME_CAP = /^The volume mesh would need more than (\d+) points\b/;

/** The surface mesher's cap on the points over the part's faces (H4q: a 40 × 30 × 0.2 mm box reaches it on Normal). */
const SURFACE_CAP = /^The surface mesh would need more than (\d+) points\b/;
/** The meshers' refusals when a mesh never settles: they tell the person to type another mesh size. */
const UNSETTLED = /^The (surface mesh kept changing after \d+ rounds|volume mesh could not be finished \(.*\)); try another mesh size\.$/s;
/** The surface mesher's floor on a mesh size, as the kernel words it (only a Fine or Coarse run sends a size). */
const SIZE_FLOOR = /^The mesh size must be a number of at least ([\d.e-]+) mm\.$/;

/** Fine's surface reason: half Normal's spacing over each face, so about 2² = 4 times the points there. */
const FINE_QUARTER = " Normal asks for about a quarter of the points on the surface.";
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
  // The kernel was started again under the run, and the design with it: the file is as it was, so there is nothing to reload.
  if (message === UNKNOWN_BODY_WORDS) return "The design was built again while this ran. Run it again.";
  const why = mesh === "fine" ? FINE_EIGHTH : THIN_WHY;
  const volume = VOLUME_CAP.exec(message);
  if (volume) return `This part's ${MESH_NAME[mesh]} mesh needs more than ${Number(volume[1]).toLocaleString("en")} corner points, more than TestLab can mesh.${why}`;
  const surface = SURFACE_CAP.exec(message);
  if (surface) return `This part's ${MESH_NAME[mesh]} mesh needs more than ${Number(surface[1]).toLocaleString("en")} points over its faces, more than TestLab can mesh.${mesh === "fine" ? FINE_QUARTER : THIN_WHY}`;
  if (UNSETTLED.test(message)) return `TestLab couldn't finish this part's ${MESH_NAME[mesh]} mesh: its points kept moving and never settled. ${mesh === "normal" ? "Coarse and Fine" : mesh === "fine" ? "Coarse and Normal" : "Normal and Fine"} space the points differently and may settle.`;
  const floor = SIZE_FLOOR.exec(message);
  if (floor && Number.isFinite(Number(floor[1])))
    return `This part's ${MESH_NAME[mesh]} mesh would put its points closer together than TestLab can mesh (at least ${Number(floor[1]).toLocaleString("en", { maximumSignificantDigits: 6 })} mm apart), as the part is so small.`;
  const solver = SOLVER_CAP.exec(message);
  if (solver) return `This part's ${MESH_NAME[mesh]} mesh needs more points than TestLab can solve (at most ${Number(solver[1]).toLocaleString("en")}).${why}`;
  return mesh === "fine" ? `${message}${FINE_REFUSED}` : message;
}
