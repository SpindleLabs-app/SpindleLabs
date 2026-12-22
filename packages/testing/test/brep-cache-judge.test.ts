// The solid cache (.spindle plan PR 5c, docs/open-format/spec.md section 12) through the app's own plumbing and against
// a second implementation: the Python judge (judge/package_judge.py) checks every field of a saved brep.json apart from
// the app's checker and works a flat body's volume and area from its loops; it writes a hand-worked box cache for
// SpindleLabs to read, which the kernel opens as a valid solid. Seeded random designs show save, open, save gives the
// same bytes; a cache moved by one unit in the last place is found by the compare, the rebuild winning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyProject, projectToJson, readProjectFile, writeProjectFile, type BodyHandle, type BodySpec, type CacheSource, type KernelCalls, type Motion, type WriteOptions } from "@fission/core";
import { brepDifference, brepProblem, readPackage, writePackage } from "@fission/open-format";
import { nodeKernel } from "../src/node-kernel.ts";
import { entry } from "../../core/src/kernel/entry-points.ts";

const JUDGE = join(import.meta.dirname, "../judge/package_judge.py");
const tmp = mkdtempSync(join(tmpdir(), "brep-cache-"));
const OPTIONS: WriteOptions = { now: "2026-12-17T00:00:00Z", generator: { name: "SpindleLabs", version: "test" }, newId: () => "11111111-2222-4333-8444-555555555555" };
const TEXT = projectToJson(emptyProject("Untitled"));
const PLAIN = join(tmp, "plain.spindlelabs.json");
writeFileSync(PLAIN, TEXT);
const run = (args: string[]) => spawnSync(args[0], args.slice(1), { encoding: "utf8" });
const SEED = 20261217;
const kernel: KernelCalls = nodeKernel();

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Kept { handle: BodyHandle; id: string; number: number; faces: number; edges: number }

/** Keeps `handle` as body `number` (id body:feature-n), names null (a Combine's unnamed edges) or made up, as `rand` picks. */
async function keep(handle: BodyHandle, number: number): Promise<Kept> {
  const view = await kernel.call("body_view", handle);
  return { handle, id: `body:feature-${number}`, number, faces: view.faces, edges: view.edges };
}
const named = (k: Kept, rand: () => number) => ({
  handle: k.handle, id: k.id, number: k.number,
  faceNames: Array.from({ length: k.faces }, (_, f) => (rand() < 0.3 ? null : `face:feature-${k.number}/side-${f}`)),
  edgeNames: Array.from({ length: k.edges }, (_, e) => (rand() < 0.5 ? null : `edge:feature-${k.number}/edge-${e}`)),
});
const writer = (bodies: ReturnType<typeof named>[]) => (source: CacheSource) => kernel.call("body_brep_cache", { source, bodies });

/** The judge's check and unzip -t on `bytes`, then brep-dump's bodies as Python worked them. */
function judged(bytes: Uint8Array, name: string): { bodies: { id: string; number: number; vertices: number[][]; edges: number; faces: number; shells: number; volume: number | null; area: number | null }[] } {
  const pkg = join(tmp, `${name}.spindle`);
  writeFileSync(pkg, bytes);
  const check = run(["python3", "-I", JUDGE, "check", pkg, PLAIN]);
  assert.equal(check.status, 0, `judge: ${check.stdout}${check.stderr}`);
  assert.match(check.stdout, /solid cache of \d+ bodies checked/);
  const unzip = run(["unzip", "-t", pkg]);
  assert.match(unzip.stdout, /No errors detected/, unzip.stdout + unzip.stderr);
  const dump = run(["python3", "-I", JUDGE, "brep-dump", pkg]);
  assert.equal(dump.status, 0, dump.stdout + dump.stderr);
  return JSON.parse(dump.stdout);
}

test("hand-worked: a 40 x 30 x 20 box saved by the app is, to Python, 8 corners, 12 edges, 6 faces, volume 24000 and area 5200", async () => {
  const box = await keep(await kernel.call("body_build", { box: { width: 40, depth: 30, height: 20 } }), 1);
  const bodies = [named(box, () => 0.9)];
  const saved = await writeProjectFile(TEXT, null, { ...OPTIONS, brep: { kernel: "0.33.999", write: writer(bodies) } });
  assert.equal(saved.brepLeftOut, undefined);
  const [python] = judged(saved.bytes, "box").bodies;
  // Worked by hand: volume = 40 * 30 * 20 = 24000 mm³; area = 2 (40 * 30 + 40 * 20 + 30 * 20) = 2 * 2600 = 5200 mm².
  assert.deepEqual([python!.id, python!.number, python!.edges, python!.faces, python!.shells], ["body:feature-1", 1, 12, 6, 1]);
  assert.equal(python!.volume, 24000);
  assert.equal(python!.area, 5200);
  // The corners are every (x, y, z) with x in {0, 40}, y in {0, 30}, z in {0, 20}, each once.
  const corners = python!.vertices.map((v) => v.join(",")).sort();
  assert.deepEqual(corners, ["0,0,0", "0,0,20", "0,30,0", "0,30,20", "40,0,0", "40,0,20", "40,30,0", "40,30,20"]);
  await kernel.call("body_free", box.handle);
});

test("hand-worked: Python's own box cache opens in SpindleLabs as its exact text, and the kernel reads it as a valid 24000 mm³ solid", async () => {
  const cache = join(tmp, "python-box.brep.json");
  assert.equal(run(["python3", "-I", JUDGE, "brep-box", PLAIN, cache]).status, 0);
  const pkg = join(tmp, "python-box.spindle");
  const made = run(["python3", "-I", JUDGE, "write-struct", PLAIN, pkg, "--brep", cache]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  const read = await readProjectFile(new Uint8Array(readFileSync(pkg)));
  assert.deepEqual(read.dropped, []);
  assert.equal(read.brep!.text, readFileSync(cache, "utf8"));
  assert.equal(read.brep!.source.kernel, "python-1");
  const opened = entry.brep_cache_open(new TextEncoder().encode(read.brep!.text)) as { bodies: { handle: number; id: string }[] } | { refused: string; message: string };
  assert.ok(!("refused" in opened), JSON.stringify(opened));
  const [body] = opened.bodies;
  const measured = entry.body_measure({ body: body!.handle }, null) as { first: { volume: number; area: number } };
  assert.equal(measured.first.volume, 24000);
  assert.equal(measured.first.area, 5200);
  // The kernel's own text for it holds the same bodies (Python writes 1.0 and 1e-05 where the kernel writes 1 and 0.00001).
  const again = entry.body_brep_cache({ source: read.brep!.source, bodies: [{ handle: body!.handle, id: body!.id, number: 1, faceNames: Array(6).fill(null), edgeNames: Array(12).fill(null) }] }) as { text: string };
  assert.match(brepDifference(read.brep!.text, again.text)!, /^every body is the same, but the texts differ from line \d+/);
  entry.body_free(body!.handle);
  // Python's stale one (stamped with another history) is dropped, the design opening all the same.
  const staleCache = join(tmp, "python-stale.brep.json");
  const otherPlain = join(tmp, "other.spindlelabs.json");
  writeFileSync(otherPlain, `${TEXT} `);
  run(["python3", "-I", JUDGE, "brep-box", otherPlain, staleCache]);
  const stalePkg = join(tmp, "python-stale.spindle");
  assert.equal(run(["python3", "-I", JUDGE, "write-struct", PLAIN, stalePkg, "--stale-brep", staleCache]).status, 0);
  const stale = await readProjectFile(new Uint8Array(readFileSync(stalePkg)));
  assert.equal(stale.brep, null);
  assert.match(stale.dropped[0]!, /it was made from another history \(stale\)/);
  assert.equal(new TextDecoder().decode(stale.history), TEXT);
});

/** A random shape, sized and placed far and near, turned or mirrored now and then. */
function randomSpec(rand: () => number): BodySpec {
  const size = () => [0.01, 1, 7.3, 40, 950, 12_000][Math.floor(rand() * 6)]! * (0.5 + rand());
  const r = rand();
  const shape = r < 0.5 ? { box: { width: size(), depth: size(), height: size() } } : r < 0.8 ? { cylinder: { radius: size(), height: size() } } : { sphere: { radius: size() } };
  const moves: Motion[] = [];
  if (rand() < 0.7) moves.push({ move: [rand() * 2e5 - 1e5, rand() * 2e5 - 1e5, rand() * 2e5 - 1e5] });
  if (rand() < 0.4) moves.push({ turn: { pivot: [rand() * 100, 0, 0], axis: [rand() - 0.5, rand() - 0.5, rand() + 0.1], angle: rand() * 7 - 3.5 } });
  if (rand() < 0.15) moves.push({ mirror: { point: [0, 0, 0], normal: [1, rand(), 0] } });
  return moves.length === 0 ? shape : { moved: { body: shape, moves } };
}

test("seeded: save, open, save gives the same bytes; Python checks every saved cache; flat bodies' volumes agree with the kernel's", async () => {
  let saved = 0;
  let flat = 0;
  for (let c = 0; c < 40; c++) {
    const rand = mulberry32(SEED + c);
    const kept: Kept[] = [];
    for (let n = 1; n <= 1 + Math.floor(rand() * 3); n++) {
      try {
        kept.push(await keep(await kernel.call("body_build", randomSpec(rand)), n));
      } catch {
        // a spec past the kernel's limits (a size under 1 µm turned or scaled) is refused: no body, no cache
      }
    }
    if (kept.length === 0) continue;
    // Now and then the first two joined, so booleans' results (flat and curved faces met) are cached too.
    if (kept.length >= 2 && rand() < 0.5) {
      try {
        const joined = await kernel.call("body_boolean", kept[0]!.handle, [kept[1]!.handle], rand() < 0.5 ? "union" : "subtract");
        if (joined.bodies.length > 0) kept.push(await keep(joined.bodies[0]!, kept.length + 1));
      } catch {
        // a refused boolean leaves the inputs as they were
      }
    }
    const bodies = kept.map((k) => named(k, rand));
    const first = await writeProjectFile(TEXT, null, { ...OPTIONS, brep: { kernel: "0.33.999", write: writer(bodies) } });
    if (first.brepLeftOut !== undefined) {
      // Only a shape the layout has no form for yet (a cone, a torus, a crossing curve) goes without one.
      assert.match(first.brepLeftOut, /refused it \(unsupported\)/, `seed ${SEED + c}`);
      for (const k of kept) await kernel.call("body_free", k.handle);
      continue;
    }
    saved++;
    const python = judged(first.bytes, `seeded-${c}`);
    const read = await readProjectFile(first.bytes);
    assert.deepEqual(read.dropped, [], `seed ${SEED + c}`);
    const opened = entry.brep_cache_open(new TextEncoder().encode(read.brep!.text)) as { bodies: { handle: number; id: string; number: number; faceNames: (string | null)[]; edgeNames: (string | null)[] }[] };
    assert.ok(!("refused" in opened), `seed ${SEED + c}: ${JSON.stringify(opened)}`);
    // The opened bodies written again, as a later save of the same design would: the very same text, so the same package bytes.
    const again = await writeProjectFile(TEXT, null, { ...OPTIONS, brep: { kernel: "0.33.999", write: (source) => Promise.resolve(entry.body_brep_cache({ source, bodies: opened.bodies.map(({ handle, id, number, faceNames, edgeNames }) => ({ handle, id, number, faceNames, edgeNames })) })) } });
    assert.equal(brepDifference(read.brep!.text, (await readProjectFile(again.bytes)).brep!.text), null, `seed ${SEED + c}`);
    assert.deepEqual(again.bytes, first.bytes, `seed ${SEED + c}`);
    for (const [b, body] of python.bodies.entries()) {
      if (body.volume === null) continue;
      flat++;
      const kernelVolume = (entry.body_measure({ body: opened.bodies[b]!.handle }, null) as { first: { volume: number } }).first.volume;
      assert.ok(Math.abs(body.volume - kernelVolume) <= 1e-9 * Math.max(1, Math.abs(kernelVolume)), `seed ${SEED + c} body ${b}: Python ${body.volume}, kernel ${kernelVolume}`);
    }
    for (const o of opened.bodies) entry.body_free(o.handle);
    for (const k of kept) await kernel.call("body_free", k.handle);
  }
  assert.ok(saved >= 30, `only ${saved} of 40 seeded designs had a solid cache`);
  assert.ok(flat >= 10, `only ${flat} flat bodies had their volumes compared`);
});

test("a cache moved by one unit in the last place still reads (its structure is sound) and the compare names the very number", async () => {
  const box = await keep(await kernel.call("body_build", { moved: { body: { box: { width: 40, depth: 30, height: 20 } }, moves: [{ move: [0.1, 0, 0] }] } }), 1);
  const bodies = [named(box, () => 0.9)];
  const saved = await writeProjectFile(TEXT, null, { ...OPTIONS, brep: { kernel: "0.33.999", write: writer(bodies) } });
  const read = await readPackage(saved.bytes);
  const text = new TextDecoder().decode(read.parts.get("brep.json")!);
  const json = JSON.parse(text);
  const x = json.bodies[0].vertices[0][0] as number;
  // The next double up from x: the last bit of its 52-bit fraction one more.
  const bits = new BigUint64Array(new Float64Array([x]).buffer);
  bits[0]! += 1n;
  const moved = new Float64Array(bits.buffer)[0]!;
  assert.notEqual(moved, x);
  json.bodies[0].vertices[0][0] = moved;
  const damaged = JSON.stringify(json, null, 2);
  assert.equal(brepProblem(JSON.parse(damaged)), null, "one ulp is no structural fault: the reader keeps the cache");
  // Packed with its manifest's size and SHA-256 written to match, as a careful editor would: it opens, cache and all.
  const parts = new Map(read.parts);
  parts.set("brep.json", new TextEncoder().encode(damaged));
  const repacked = await writePackage({ manifest: read.manifest, parts });
  const reopened = await readProjectFile(repacked);
  assert.deepEqual(reopened.dropped, []);
  const rebuilt = await kernel.call("body_brep_cache", { source: reopened.brep!.source, bodies });
  assert.ok("text" in rebuilt);
  assert.equal(brepDifference(reopened.brep!.text, rebuilt.text), `body:feature-1.vertices[0][0] is ${moved} in the cache, ${x} in the rebuild (${moved - x} apart)`);
  await kernel.call("body_free", box.handle);
});
