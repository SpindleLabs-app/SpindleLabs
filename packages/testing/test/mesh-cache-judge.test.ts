// The mesh cache (.spindle plan PR 5) against a second implementation: the Python judge (judge/package_judge.py)
// unpacks every number of a saved cache with struct and checks it as spec section 13 says, and builds caches of its own
// for SpindleLabs to read. Seeded random bodies of hard 32-bit numbers both ways; unzip -t on every saved file; and the
// judge's checks shown to fail on a cache that breaks a rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyProject, projectToJson, readProjectFile, writeProjectFile, type WriteOptions } from "@fission/core";
import { readPackage, writePackage, type MeshBody } from "@fission/open-format";

const JUDGE = join(import.meta.dirname, "../judge/package_judge.py");
const tmp = mkdtempSync(join(tmpdir(), "mesh-cache-"));
const OPTIONS: WriteOptions = { now: "2026-12-17T00:00:00Z", generator: { name: "SpindleLabs", version: "test" }, newId: () => "11111111-2222-4333-8444-555555555555" };
const TEXT = projectToJson(emptyProject("Untitled"));
const run = (args: string[]) => spawnSync(args[0], args.slice(1), { encoding: "utf8" });
const SEED = 20261217;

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

/** A coordinate weighted to the hard cases: ±0, subnormals, ±1 km exactly, doubles the cache must round, random 32-bit patterns. */
function coordinate(rand: () => number): number {
  const r = rand();
  if (r < 0.05) return r < 0.025 ? 0 : -0;
  if (r < 0.1) return (rand() < 0.5 ? -1 : 1) * 1_000_000;
  if (r < 0.15) return new Float32Array(new Uint32Array([Math.floor(rand() * 0x007fffff) + 1]).buffer)[0]!;
  if (r < 0.3) return rand() * 2e6 - 1e6;
  for (;;) {
    const x = new Float32Array(new Uint32Array([Math.floor(rand() * 2 ** 32)]).buffer)[0]!;
    if (Number.isFinite(x) && Math.abs(x) <= 1_000_000) return x;
  }
}

function randomBodies(rand: () => number): MeshBody[] {
  const pick = (n: number) => Math.floor(rand() * n);
  return Array.from({ length: 1 + pick(3) }, (_, b) => {
    const vertices = 1 + pick(15);
    const faces = Array.from({ length: 1 + pick(4) }, (_, f) => (rand() < 0.2 ? null : `face:feature-${b + 1}/side:line-${f}`));
    const triangles = pick(20);
    return {
      id: `body:feature-${b + 1}`,
      number: b + 1,
      faces,
      positions: Array.from({ length: 3 * vertices }, () => coordinate(rand)),
      indices: Array.from({ length: 3 * triangles }, () => pick(vertices)),
      triangleFaces: Array.from({ length: triangles }, () => pick(faces.length)),
    };
  });
}

/** The judge's check and unzip -t on `bytes`; then mesh-dump's numbers, read by Python. */
function judged(bytes: Uint8Array, name: string): { bodies: { id: string; number: number; faces: (string | null)[]; positions: number[]; indices: number[]; triangleFaces: number[] }[] } {
  const pkg = join(tmp, `${name}.spindle`);
  const txt = join(tmp, `${name}.spindlelabs.json`);
  writeFileSync(pkg, bytes);
  writeFileSync(txt, TEXT);
  const check = run(["python3", "-I", JUDGE, "check", pkg, txt]);
  assert.equal(check.status, 0, `judge: ${check.stdout}${check.stderr}`);
  assert.match(check.stdout, /mesh cache of \d+ bodies checked/);
  const unzip = run(["unzip", "-t", pkg]);
  assert.match(unzip.stdout, /No errors detected/, unzip.stdout + unzip.stderr);
  const dump = run(["python3", "-I", JUDGE, "mesh-dump", pkg]);
  assert.equal(dump.status, 0, dump.stdout + dump.stderr);
  return JSON.parse(dump.stdout);
}

test("seeded: what SpindleLabs saves, Python unpacks to the very same 32-bit numbers, faces and indices", async () => {
  for (let c = 0; c < 40; c++) {
    const rand = mulberry32(SEED + c);
    const bodies = randomBodies(rand);
    const { bytes } = await writeProjectFile(TEXT, null, { ...OPTIONS, mesh: { kernel: "0.33.102", bodies } });
    const python = judged(bytes, `saved-${c}`);
    assert.equal(python.bodies.length, bodies.length, `seed ${SEED + c}`);
    for (const [b, body] of bodies.entries()) {
      const p = python.bodies[b]!;
      assert.deepEqual([p.id, p.number, p.faces, p.indices, p.triangleFaces], [body.id, body.number, body.faces, [...body.indices], [...body.triangleFaces]], `seed ${SEED + c}`);
      // JSON has no -0 from Python's json.dumps of -0.0 ("-0.0" parses back to -0), so even the sign of zero is compared.
      for (let k = 0; k < body.positions.length; k++) assert.ok(Object.is(p.positions[k], Math.fround(body.positions[k]!)), `seed ${SEED + c} body ${b} position ${k}: ${p.positions[k]} vs ${Math.fround(body.positions[k]!)}`);
    }
  }
});

test("seeded: a cache Python builds opens in SpindleLabs as the same numbers; Python's stale one is dropped, the design opening all the same", async () => {
  const plain = join(tmp, "plain.spindlelabs.json");
  writeFileSync(plain, TEXT);
  for (let c = 0; c < 20; c++) {
    const rand = mulberry32(SEED + 1000 + c);
    const bodies = randomBodies(rand);
    const spec = join(tmp, `spec-${c}.json`);
    // JSON can't hold -0 as written by JSON.stringify ("0"): Python gets 0 there, so the comparison below expects 0.
    writeFileSync(spec, JSON.stringify({ kernel: "python-1", bodies: bodies.map((b) => ({ ...b, positions: [...b.positions] })) }));
    for (const [flag, fresh] of [["--mesh", true], ["--stale-mesh", false]] as const) {
      const out = join(tmp, `python-${c}${flag}.spindle`);
      const made = run(["python3", "-I", JUDGE, "write-struct", plain, out, flag, spec]);
      assert.equal(made.status, 0, made.stdout + made.stderr);
      const read = await readProjectFile(new Uint8Array(await import("node:fs").then((fs) => fs.readFileSync(out))));
      assert.equal(new TextDecoder().decode(read.history), TEXT);
      if (!fresh) {
        assert.equal(read.mesh, null, `seed ${SEED + 1000 + c}`);
        assert.match(read.dropped[0]!, /it was made from another history \(stale\)/);
        continue;
      }
      assert.deepEqual(read.dropped, [], `seed ${SEED + 1000 + c}`);
      assert.equal(read.mesh!.source.kernel, "python-1");
      for (const [b, body] of bodies.entries()) {
        const r = read.mesh!.bodies[b]!;
        assert.deepEqual([r.id, r.number, r.faces, [...r.indices], [...r.triangleFaces]], [body.id, body.number, body.faces, [...body.indices], [...body.triangleFaces]]);
        for (let k = 0; k < body.positions.length; k++) {
          const want = Math.fround(JSON.parse(JSON.stringify(body.positions[k])));
          assert.ok(Object.is(r.positions[k], want), `seed ${SEED + 1000 + c} body ${b} position ${k}`);
        }
      }
    }
  }
});

test("the judge's mesh checks can fail: a wrong stamp, a wrong box, an index out of range", async () => {
  const body: MeshBody = { id: "body:feature-1", number: 1, faces: ["face:feature-1/top"], positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], triangleFaces: [0] };
  const good = await writeProjectFile(TEXT, null, { ...OPTIONS, mesh: { kernel: "k", bodies: [body] } });
  judged(good.bytes, "judge-good");
  /** The saved package with its mesh.json and mesh.bin replaced (the manifest's sizes and hashes put right, so only the judge's own checks can object). */
  async function tampered(change: (json: any, bin: Uint8Array) => Uint8Array | void, stamp?: string) {
    const pkg = await readPackage(good.bytes);
    const json = JSON.parse(new TextDecoder().decode(pkg.parts.get("mesh.json")!));
    const bin = new Uint8Array(pkg.parts.get("mesh.bin")!);
    const newBin = change(json, bin) ?? bin;
    const manifest = structuredClone(pkg.manifest);
    if (stamp !== undefined) {
      json.source.historySha256 = stamp;
      manifest.parts.find((p) => p.role === "mesh")!.source!.historySha256 = stamp;
    }
    const parts = new Map(pkg.parts);
    parts.set("mesh.json", new TextEncoder().encode(JSON.stringify(json)));
    parts.set("mesh.bin", newBin);
    return writePackage({ manifest, parts });
  }
  const cases: [string, Promise<Uint8Array>, RegExp][] = [
    ["stamped with another history", tampered(() => {}, "c".repeat(64)), /not stamped with this history/],
    ["a box that isn't the positions'", tampered((j) => { j.bodies[0].max = [2, 1, 0]; }), /min\/max is not the stored positions' own box/],
    ["an index past the vertices", tampered((_j, bin) => { new DataView(bin.buffer).setUint32(44, 3, true); }), /an index out of range/],
    ["a position past 1 km", tampered((j, bin) => { new DataView(bin.buffer).setFloat32(0, 2e6, true); j.bodies[0].max = [2e6, 1, 0]; }), /not finite or past 1 km/],
    ["a span past the data", tampered((_j, bin) => bin.subarray(0, 48)), /runs past the mesh data/],
  ];
  for (const [what, made, words] of cases) {
    const pkg = join(tmp, `judge-bad-${what.replaceAll(" ", "-")}.spindle`);
    const txt = join(tmp, "judge-bad.spindlelabs.json");
    writeFileSync(pkg, await made);
    writeFileSync(txt, TEXT);
    const check = run(["python3", "-I", JUDGE, "check", pkg, txt]);
    assert.equal(check.status, 1, `${what}: ${check.stdout}`);
    assert.match(check.stdout, words, what);
  }
  // And SpindleLabs's own reader drops the same broken caches (all but the wrong box, which only a viewer's framing would notice).
  for (const [what, made] of cases.slice(0, 1).concat(cases.slice(2))) assert.equal((await readProjectFile(await made)).mesh, null, what);
});
