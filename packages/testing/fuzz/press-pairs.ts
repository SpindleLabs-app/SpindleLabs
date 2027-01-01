// Quick presses by the thousand (private bug-reports #76): rows of presses made fast, each judged against the same row
// made slowly (journeys/press-pairs.ts has the rule). Needs the WASM build.
//
//   npm run presses -w @fission/testing                                rows of 2 to 5 presses by seed, for FISSION_FUZZ_SECONDS
//   npm run presses -w @fission/testing -- all [through] [part/parts]  every pair; `through`: the kernel's answers let through between presses (0)
//   npm run presses -w @fission/testing -- row "model 0 edit-ok width" one row (or a file of them), and what differs
//
// The first seed is FISSION_SEED (decimal) or a fresh random one; the same seed is the same row. With
// FISSION_FUZZ_OUT=<dir> the run is a line of <dir>/log.csv, and a row that ends differently writes
// <dir>/seed-presses-<seed>/fuzz-report.txt (the row, what differs, and how to replay it). PRESS_PREVIEW=1 presses the tools
// behind switches too; PRESS_CACHE=<dir> keeps the slow runs between processes. Exits 1 if anything failed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { seeded } from "../src/index.ts";
import { actions, build, callsOffAnOk, check, play, PREVIEW, readRow, type Result, type Row, type Scene } from "../journeys/press-pairs.ts";

await build();
const cache = process.env.PRESS_CACHE;
/** The row pressed slowly, kept in PRESS_CACHE: the same whatever is let through. */
async function slowly({ scene, names }: Row): Promise<Result> {
  if (!cache) return play(scene, names, false);
  mkdirSync(cache, { recursive: true });
  const at = join(cache, `${[PREVIEW ? "preview" : "", scene, ...names].filter(Boolean).join("_")}.json`);
  if (existsSync(at)) return JSON.parse(readFileSync(at, "utf8")) as Result;
  const r = await play(scene, names, false);
  writeFileSync(at, JSON.stringify(r));
  return r;
}
const names = Object.entries(actions()).flatMap(([name, a]) => (a.byHand ? [] : [name]));
let failed = 0;
let judged = 0;
/** What went wrong with `row`, or null when nothing did; a run that threw is a failure. */
async function wrong(row: Row, allFast: boolean): Promise<string | null> {
  if (callsOffAnOk(row)) return null;
  let said: string | null;
  try {
    said = await check(row, allFast, slowly);
  } catch (e) {
    said = `${row.scene} ${row.through} ${row.names.join(" ")}: ${e instanceof Error ? e.stack : String(e)}`;
  }
  if (said === null) return null; // not possible even slowly
  judged++;
  if (said === "") return null;
  failed++;
  return said;
}

const out = process.env.FISSION_FUZZ_OUT;
if (out) mkdirSync(out, { recursive: true });
/** A failure said, and kept in its own folder in the format file_issues.py reads: the target, then "failure: <kind> | <example>". */
function report(id: string, row: Row, said: string) {
  const text = `Quick presses, ${id}: 1 kind(s) of failure\nfailure: ${said.split("\n")[0].split(": ").slice(1).join(": ")} | ${said.split("\n").map((l) => l.trim()).join(" | ")} | replay: npm run presses -w @fission/testing -- row "${row.scene} ${row.through} ${row.names.join(" ")}"\n`;
  process.stdout.write(text);
  if (!out) return;
  mkdirSync(join(out, `seed-presses-${id}`), { recursive: true });
  writeFileSync(join(out, `seed-presses-${id}`, "fuzz-report.txt"), text);
}
function log(seed: string, since: number) {
  if (!out) return;
  const at = join(out, "log.csv");
  if (!existsSync(at)) writeFileSync(at, "target,seed,cases,failures,seconds\n");
  appendFileSync(at, `presses,${seed},${judged},${failed},${((Date.now() - since) / 1000).toFixed(1)}\n`);
}

const start = Date.now();
const [mode, ...rest] = process.argv.slice(2);
if (mode === "row") {
  const rows = existsSync(rest[0]) ? readFileSync(rest[0], "utf8").split("\n").filter((l) => l.trim() !== "") : [rest.join(" ")];
  for (const text of rows) console.log((await wrong(readRow(text), true)) ?? `${text}: the same`);
} else if (mode === "all") {
  const [part, parts] = (rest[1] ?? "1/1").split("/").map(Number);
  const pairs = (["model", "sketch"] as Scene[]).flatMap((scene) => names.flatMap((x) => names.map((y) => ({ scene, through: Number(rest[0] ?? 0), names: [x, y] }))));
  for (const [i, row] of pairs.entries()) {
    if (i % parts !== part - 1) continue;
    const said = await wrong(row, false);
    if (said !== null) report(`${row.scene}-${row.through}-${row.names.join("-")}`, row, said);
  }
  log("0", start);
} else {
  const first = process.env.FISSION_SEED;
  if (first !== undefined && !/^\d+$/.test(first.trim())) throw new Error("FISSION_SEED is a decimal number");
  const seed = first !== undefined ? BigInt(first.trim()) : randomBytes(6).readUIntBE(0, 6);
  const until = start + 1000 * Number(process.env.FISSION_FUZZ_SECONDS ?? "60");
  for (let n = 0n; Date.now() < until; n++) {
    const random = seeded(BigInt(seed) + n);
    const pick = <T>(of: readonly T[]) => of[Math.floor(random.next() * of.length)];
    const row: Row = { scene: pick<Scene>(["model", "sketch"]), through: pick([0, 0, 1, 3]), names: Array.from({ length: pick([2, 3, 3, 4, 5]) }, () => pick(names)) };
    const said = await wrong(row, true);
    if (said !== null) report(String(BigInt(seed) + n), row, said);
  }
  log(String(seed), start);
}
console.log(`${judged} rows judged, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
