// Independent checks of the starship's bodies (demo-starship.ts), on top of the kernel's own validation at every
// step, with the robot arm's tools (robot-checks.ts): each display mesh closed and wound one way, its enclosed volume
// agreeing with the kernel's exact volume, volumes worked by hand, no body pushed into another, and every body
// coloured.
import type { BodyView } from "@fission/core";
import type { Builder } from "./robot-builder.ts";
import { clashes, closedMesh, meshVolume, uncoloured } from "./robot-checks.ts";
import { area2, BRIDGE, HULL, SHIP } from "./demo-starship.ts";

/** The volumes worked by hand (mm³), the working in each comment. */
export function handVolumes(): [string, number][] {
  const t = Math.tan(Math.PI / 8);
  return [
    // A regular hexagon 300 across its flats: area (√3 / 2) × 300², 24 tall.
    ["Stand base", (Math.sqrt(3) / 2) * 300 * 300 * 24],
    // A ring r 58 to 66, 2 thick.
    ["Stand glow ring", Math.PI * (66 * 66 - 58 * 58) * 2],
    // 198 × 18 × 8.
    ["Spine", 198 * 18 * 8],
    // 20 × 56 × 20, less four vents 2 wide, 44 long and 3 deep (x = -212, -208, -204, -200).
    ["Engine block", 20 * 56 * 20 - 4 * 2 * 44 * 3],
    // The main hull's outline (shoelace) × 24, less the nose's chamfer: over x from 150 to 230 the hull is
    // 2 × 24 × (230 − x) / 80 wide and loses 12 × (x − 150) / 80 of its top: ∫ = (2·24·12 / 80²) × 80³ / 6 = 7680.
    ["Main hull", (area2(HULL) / 2) * (SHIP.hullTop - SHIP.hull) - 7680],
    // The bridge's upper storey: its outline (shoelace) × 16.
    ["Bridge", (area2(BRIDGE) / 2) * 16],
    // A ball d 5.
    ["Dish joint", (4 / 3) * Math.PI * 2.5 ** 3],
    // The stand's column foot: a regular octagon 52 across its flats, area 2 × 52² × tan(22.5°), 8 tall.
    ["Stand column foot", 2 * 52 * 52 * t * 8],
  ];
}

/**
 * Every check of the built ship: each item built, each body's mesh closed with its volume agreeing with the kernel's,
 * the hand-worked volumes, no body pushed into another, every body coloured. The failures (empty when all pass) and
 * what was checked.
 */
export async function checkShip(b: Builder): Promise<{ failures: string[]; lines: string[] }> {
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

  // 1. Each body: display mesh closed and wound one way; its volume within 1% of the kernel's exact volume.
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
