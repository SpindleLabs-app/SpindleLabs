// Independent checks of the gingerbread house's bodies (demo-gingerbread.ts), on top of the kernel's own validation
// at every step, with the robot arm's tools (robot-checks.ts): each display mesh closed and wound one way, its
// enclosed volume agreeing with the kernel's exact volume, hand-worked volumes, no body pushed into another, and every
// body coloured.
import type { BodyView } from "@fission/core";
import type { Builder } from "./robot-builder.ts";
import { clashes, closedMesh, meshVolume, uncoloured } from "./robot-checks.ts";
import { CAP_TOP, HOUSE, snowTop } from "./demo-gingerbread.ts";

/** The volumes worked by hand (mm³), the working in each comment. */
export function handVolumes(): [string, number][] {
  const slope = Math.hypot(HOUSE.halfW, HOUSE.ridge - HOUSE.eave); // 106.30 mm, the roof's underside from eave to ridge
  const tan = (HOUSE.ridge - HOUSE.eave) / HOUSE.halfW; // 70 / 80
  const T = HOUSE.roof;
  return [
    // A disc r 210, 6 thick.
    ["Cake board", Math.PI * 210 * 210 * 6],
    // The gable 160 × 100 plus a triangle ½ × 160 × 70, less the door (34 × 52 and a half disc r 17) and two 30 mm
    // square windows; 8 thick.
    ["Front wall", (160 * 100 + 0.5 * 160 * 70 - 34 * 52 - 0.5 * Math.PI * 17 * 17 - 2 * 30 * 30) * 8],
    // The door's opening: 34 × 52 and a half disc r 17, 4 thick.
    ["Door", (34 * 52 + 0.5 * Math.PI * 17 * 17) * 4],
    // A strip T wide along the underside (slope + overhang long), and at the ridge a right triangle, legs T and
    // T·tan(slope angle), out to the upright cut at x = 0; 152 long.
    ["Left roof", (T * (slope + HOUSE.overhang) + 0.5 * T * T * tan) * 2 * HOUSE.roofHalfY],
    // 32 wide from the snow's top at x = ±16 to the cap's flat top, less the V of snow rising 16 × 7/8 = 14 to the
    // ridge: 32 × 19 − ½ × 32 × 14 = 384 mm², 152 long.
    ["Ridge cap", (32 * (CAP_TOP - snowTop(-16)) - 0.5 * 32 * (snowTop(0) - snowTop(-16))) * 2 * HOUSE.roofHalfY],
    // A ball r 8 cut 5 above its foot: a cap h = 11, πh²(3r − h)/3.
    ["Gumdrop", (Math.PI * 11 * 11 * (3 * 8 - 11)) / 3],
    // A ball r 16.
    ["Snowman ball 1", (4 / 3) * Math.PI * 16 ** 3],
  ];
}

/**
 * Every check of the built house: each item built, each body's mesh closed with its volume agreeing with the
 * kernel's, the hand-worked volumes, no body pushed into another, every body coloured. The failures (empty when all
 * pass) and what was checked.
 */
export async function checkHouse(b: Builder): Promise<{ failures: string[]; lines: string[] }> {
  const failures: string[] = [];
  const lines: string[] = [];
  const fail = (what: string) => failures.push(what);
  const build = await b.build();
  const items = b.doc.timeline.features;
  const bad = items.filter((f) => build.results[f.id]?.status !== "built" || (build.results[f.id] as { warning?: unknown }).warning !== undefined);
  for (const f of bad) fail(`${f.provenance.self.label} did not build: ${JSON.stringify(build.results[f.id]).slice(0, 300)}`);
  const views = await b.views();
  const label = (body: string) => {
    const item = body.slice("body:".length).split("/")[0];
    const piece = body.includes("/piece:") ? ` (piece ${body.split("/piece:")[1]})` : "";
    return (items.find((f) => f.id === item)?.provenance.self.label ?? body) + piece;
  };
  lines.push(`items ${items.length}, bodies ${Object.keys(views).length}`);

  // 1. Each body: display mesh closed and wound one way; its volume within 1% of the kernel's exact volume (the mesh
  //    cuts across curves by its sag, so it can't be exact).
  let total = 0;
  for (const [id, v] of Object.entries(views)) {
    total += v.volume;
    const closed = closedMesh(v.mesh);
    if (closed !== null) fail(`${label(id)}: mesh not closed: ${closed}`);
    const mv = meshVolume(v.mesh);
    if (!(v.volume > 0) || Math.abs(mv - v.volume) > 0.01 * v.volume) fail(`${label(id)}: mesh volume ${mv.toFixed(3)} vs kernel ${v.volume.toFixed(3)}`);
  }
  lines.push(`every body: closed mesh, volume agrees (${Object.keys(views).length} bodies, ${(total / 1e6).toFixed(4)} litres in all)`);

  // 2. Hand-worked volumes.
  const byName = (name: string) => {
    const ids = Object.keys(views).filter((id) => label(id) === name);
    if (ids.length !== 1) throw new Error(`${ids.length} bodies named ${name}`);
    return views[ids[0]];
  };
  for (const [name, want] of handVolumes()) {
    const got = byName(name).volume;
    if (Math.abs(got - want) > 1e-9 * want + 1e-6) fail(`${name}: volume ${got} by the kernel, ${want} by hand`);
    else lines.push(`hand-worked ${name}: ${want.toFixed(3)} mm³ ok`);
  }

  // 3. No body pushed into another more than 0.3 mm (pieces only touch; the display mesh's sag is below that).
  const hits = clashes(views as Record<string, BodyView>, 0.3);
  for (const h of hits) fail(`${label(h.a)} reaches ${h.deepest.toFixed(2)} mm into ${label(h.b)} at ${h.at.map((x) => x.toFixed(1)).join(", ")}`);
  if (hits.length === 0) lines.push("no body pushed into another");

  // 4. Every body has a colour of its own (step 66b).
  const bare = uncoloured(b.doc.colours, Object.keys(views));
  for (const id of bare) fail(`${label(id)} has no colour`);
  if (bare.length === 0) lines.push("every body coloured");
  return { failures, lines };
}
