// The mesh cache writer, reader and comparison (spec section 13, .spindle plan PR 5): one body's bytes worked out by
// hand, every refusal the writer makes (each one a mesh the reader would drop), and seeded random bodies whose
// positions come from random 32-bit patterns going encode, check, decode unchanged, with any single moved number found.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meshProblem } from '../src/caches.ts';
import { decodeMeshCache, encodeMeshCache, MeshCacheError, meshDifference, type MeshBody, type MeshCache } from '../src/mesh-cache.ts';
import { MAX_PART_BYTES } from '../src/zip.ts';

const SHA = 'a'.repeat(64);
const SOURCE = { historySha256: SHA, kernel: '0.33.102' };
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

/** One triangle, face "bottom", at 0, 1 and 0.1 mm: 0.1 is no 32-bit float, so it is stored rounded. */
const TRIANGLE: MeshBody = {
  id: 'body:feature-1',
  number: 1,
  faces: ['face:feature-1/bottom', null],
  positions: [0, 0, 0, 1, 0, 0, 0, 0.1, -2],
  indices: [0, 1, 2],
  triangleFaces: [1],
};

test('hand-worked: one triangle, its bytes and its mesh.json', () => {
  const { json, bin } = encodeMeshCache({ source: SOURCE, bodies: [TRIANGLE] });
  // Worked out by hand: 0 is 00000000; 1.0f is 0x3f800000, little-endian 0000803f; 0.1 rounds to 0x3dcccccd (cdcccc3d);
  // -2.0f is 0xc0000000 (000000c0). Then the indices 0, 1, 2 and the triangle's face 1, each four bytes little-endian.
  assert.equal(
    hex(bin),
    '00000000' + '00000000' + '00000000' +
    '0000803f' + '00000000' + '00000000' +
    '00000000' + 'cdcccc3d' + '000000c0' +
    '00000000' + '01000000' + '02000000' +
    '01000000',
  );
  // The box is the stored positions': 0.1 as stored is 0.10000000149011612 (0x3dcccccd widened exactly).
  assert.equal(Math.fround(0.1), 0.10000000149011612);
  assert.equal(
    dec(json),
    `{
  "bodies": [
    {
      "faces": [
        "face:feature-1/bottom",
        null
      ],
      "id": "body:feature-1",
      "indices": {
        "count": 3,
        "offset": 36
      },
      "max": [
        1,
        0.10000000149011612,
        0
      ],
      "min": [
        0,
        0,
        -2
      ],
      "number": 1,
      "positions": {
        "count": 3,
        "offset": 0
      },
      "triangleFaces": {
        "count": 1,
        "offset": 48
      }
    }
  ],
  "data": "mesh.bin",
  "source": {
    "historySha256": "${SHA}",
    "kernel": "0.33.102"
  },
  "version": 1
}
`,
  );
  const read = decodeMeshCache(JSON.parse(dec(json)), bin);
  assert.deepEqual(read.source, SOURCE);
  assert.deepEqual([...read.bodies[0]!.positions], [0, 0, 0, 1, 0, 0, 0, 0.10000000149011612, -2]);
  assert.deepEqual([...read.bodies[0]!.indices], [0, 1, 2]);
  assert.deepEqual([...read.bodies[0]!.triangleFaces], [1]);
  assert.deepEqual(read.bodies[0]!.faces, ['face:feature-1/bottom', null]);
  assert.deepEqual([read.bodies[0]!.min, read.bodies[0]!.max], [[0, 0, -2], [1, 0.10000000149011612, 0]]);
  // Read back, it is exactly what was written: the comparison finds nothing.
  assert.equal(meshDifference(read.bodies, [TRIANGLE]), null);
});

test('hand-worked: two bodies lie one after the other, offsets counted in bytes', () => {
  const second: MeshBody = { ...TRIANGLE, id: 'body:feature-2', number: 2, faces: ['face:feature-2/top'], triangleFaces: [0] };
  const { json, bin } = encodeMeshCache({ source: SOURCE, bodies: [TRIANGLE, second] }, 'cache/mesh.bin');
  assert.equal(bin.length, 104); // 52 bytes a body: 36 of positions, 12 of indices, 4 for the one triangle's face
  const j = JSON.parse(dec(json));
  assert.equal(j.data, 'cache/mesh.bin');
  assert.deepEqual(j.bodies.map((b: any) => [b.positions.offset, b.indices.offset, b.triangleFaces.offset]), [[0, 36, 48], [52, 88, 100]]);
  assert.equal(meshProblem(j, bin, 'cache/mesh.bin'), null);
});

test('the box keeps the first of equal values: 0 before -0 stays 0, -0 before 0 stays -0 (as Python\'s min and max do)', () => {
  const box = (positions: number[]) => {
    const j = JSON.parse(dec(encodeMeshCache({ source: SOURCE, bodies: [{ ...TRIANGLE, positions }] }).json)).bodies[0];
    return [j.min, j.max].map((v: number[]) => v.map((x) => (Object.is(x, -0) ? '-0' : String(x))));
  };
  assert.deepEqual(box([0, 0, 0, -0, -0, -0, -0, -0, -0]), [['0', '0', '0'], ['0', '0', '0']]);
  assert.deepEqual(box([-0, -0, -0, 0, 0, 0, 0, 0, 0]), [['-0', '-0', '-0'], ['-0', '-0', '-0']]);
});

test('a body with no triangles has the origin as its box, and an empty cache is just its source', () => {
  const empty: MeshBody = { id: 'body:feature-1', number: 1, faces: [], positions: [], indices: [], triangleFaces: [] };
  const { json, bin } = encodeMeshCache({ source: SOURCE, bodies: [empty] });
  assert.equal(bin.length, 0);
  const j = JSON.parse(dec(json));
  assert.deepEqual([j.bodies[0].min, j.bodies[0].max], [[0, 0, 0], [0, 0, 0]]);
  assert.deepEqual(JSON.parse(dec(encodeMeshCache({ source: SOURCE, bodies: [] }).json)).bodies, []);
});

test('the writer never makes a cache the reader would drop: each such mesh throws a MeshCacheError', () => {
  const broken: [string, Partial<MeshBody>, RegExp][] = [
    ['a position past 1 km', { positions: [0, 0, 0, 1_000_001, 0, 0, 0, 1, 0] }, /1 km/],
    ['a position at -1 km and a bit', { positions: [0, 0, 0, 1, 0, 0, 0, 1, -1_000_100] }, /1 km/],
    ['NaN', { positions: [0, 0, 0, NaN, 0, 0, 0, 1, 0] }, /not finite/],
    ['Infinity', { positions: [0, 0, 0, Infinity, 0, 0, 0, 1, 0] }, /1 km/],
    ['positions not three a vertex', { positions: [0, 0, 0, 1] }, /three numbers a vertex/],
    ['an index past the vertices', { indices: [0, 1, 3] }, /not a vertex index/],
    ['a negative index (setUint32 would wrap it)', { indices: [0, 1, -1] }, /not a vertex index|whole number/],
    ['an index that is not whole', { indices: [0, 1, 1.5] }, /whole number/],
    ['an index of 2^32 + 1 (setUint32 would wrap it to 1)', { indices: [0, 2 ** 32 + 1, 2] }, /whole number/],
    ['an index of 1 - 2^32 (setUint32 would wrap it to 1)', { indices: [0, 1 - 2 ** 32, 2] }, /whole number/],
    ['a face index of 2^32 (wraps to 0)', { triangleFaces: [2 ** 32] }, /whole number/],
    ['indices not three a triangle', { indices: [0, 1, 2, 0], triangleFaces: [0] }, /multiple of 3/],
    ['a face index past the faces', { triangleFaces: [2] }, /not a face index/],
    ['a negative face index', { triangleFaces: [-1] }, /not a face index|whole number/],
    ['a face index that is not whole', { triangleFaces: [0.5] }, /whole number/],
    ['one face too few', { triangleFaces: [] }, /one per triangle/],
    ['a face name that is no face name', { faces: ['edge:x', null] }, /face names/],
    ['an id that is not a body id', { id: 'feature-1' }, /does not start "body:"/],
    ['number 0', { number: 0 }, /counting number/],
  ];
  for (const [what, change, words] of broken) {
    assert.throws(() => encodeMeshCache({ source: SOURCE, bodies: [{ ...TRIANGLE, ...change }] }), (e: unknown) => e instanceof MeshCacheError && e.name === 'MeshCacheError' && words.test(e.message), what);
  }
  // Exactly at the limit is kept: 1 km, and the largest uint32 index where the vertices are that many (checked by range).
  const atLimit = encodeMeshCache({ source: SOURCE, bodies: [{ ...TRIANGLE, positions: [1_000_000, -1_000_000, 0, 1, 0, 0, 0, 1, 0] }] });
  assert.equal(decodeMeshCache(JSON.parse(dec(atLimit.json)), atLimit.bin).bodies[0]!.positions[0], 1_000_000);
});

test('decode refuses what meshProblem refuses, as a MeshCacheError', () => {
  const { json, bin } = encodeMeshCache({ source: SOURCE, bodies: [TRIANGLE] });
  const j = JSON.parse(dec(json));
  assert.throws(() => decodeMeshCache(j, bin.subarray(0, 51)), MeshCacheError);
  assert.throws(() => decodeMeshCache(j, bin, 'other.bin'), MeshCacheError);
  // A data part inside a larger buffer (as a zip reader hands it back) reads from its own start.
  const inside = new Uint8Array(bin.length + 8);
  inside.set(bin, 4);
  assert.deepEqual([...decodeMeshCache(j, inside.subarray(4, 4 + bin.length)).bodies[0]!.positions], [0, 0, 0, 1, 0, 0, 0, Math.fround(0.1), -2]);
});

test('meshDifference: the same is null; each kind of difference is named, the first one found', () => {
  const same = (b: Partial<MeshBody>) => meshDifference([TRIANGLE], [{ ...TRIANGLE, ...b }]);
  assert.equal(same({}), null);
  // A position the 32-bit float can't tell apart is the same (the cache can only hold the rounded value).
  assert.equal(same({ positions: [0, 0, 0, 1, 0, 0, 0, 0.1 + 1e-12, -2] }), null);
  // One float32 step away is a difference, and says how far it moved.
  const next = new Float32Array([0.1]);
  new Uint32Array(next.buffer)[0]! += 1;
  assert.match(same({ positions: [0, 0, 0, 1, 0, 0, 0, next[0]!, -2] })!, /^body:feature-1 positions\[7\] is 0\.10000000149011612 in the cache, 0\.10000000894069672 in the rebuild \(moved 7\.4505805969238\d*e-9 mm\)$/);
  // 0 and -0 are told apart: a rebuild by the same kernel gives the same bits.
  assert.match(same({ positions: [-0, 0, 0, 1, 0, 0, 0, 0.1, -2] })!, /positions\[0\] is 0 in the cache, 0 in the rebuild/);
  // Only a position says how far it moved.
  assert.equal(same({ indices: [0, 2, 1] }), 'body:feature-1 indices[1] is 1 in the cache, 2 in the rebuild');
  assert.equal(same({ triangleFaces: [0] }), 'body:feature-1 triangleFaces[0] is 1 in the cache, 0 in the rebuild');
  assert.match(same({ faces: ['face:feature-1/top', null] })!, /face 0 is face:feature-1\/bottom in the cache, face:feature-1\/top in the rebuild/);
  assert.match(same({ faces: ['face:feature-1/bottom', 'face:feature-1/x'] })!, /face 1 is null in the cache, face:feature-1\/x in the rebuild/);
  assert.match(same({ faces: ['face:feature-1/bottom'] })!, /2 faces in the cache, 1 in the rebuild/);
  assert.match(same({ id: 'body:feature-2' })!, /is body:feature-2 \(number 1\) in the rebuild/);
  assert.match(same({ number: 2 })!, /\(number 2\) in the rebuild/);
  assert.match(same({ positions: [0, 0, 0, 1, 0, 0] })!, /9 positions numbers in the cache, 6 in the rebuild/);
  assert.match(same({ indices: [] })!, /3 indices numbers in the cache, 0 in the rebuild/);
  assert.match(same({ triangleFaces: [1, 1] })!, /1 triangleFaces numbers in the cache, 2 in the rebuild/);
  assert.equal(meshDifference([TRIANGLE], []), 'the cache holds 1 bodies, the rebuild 0');
  // Several bodies: the first difference, and how many more differ.
  const moved = { ...TRIANGLE, positions: [5, 0, 0, 1, 0, 0, 0, 0.1, -2] };
  assert.equal(meshDifference([TRIANGLE, TRIANGLE], [TRIANGLE, TRIANGLE]), null);
  assert.match(meshDifference([TRIANGLE, TRIANGLE], [moved, TRIANGLE])!, /positions\[0\] is 0 in the cache, 5 in the rebuild \(moved 5 mm\)$/);
  assert.match(meshDifference([TRIANGLE, TRIANGLE], [TRIANGLE, moved])!, /positions\[0\] is 0 in the cache, 5 in the rebuild \(moved 5 mm\)$/);
  assert.match(meshDifference([TRIANGLE, TRIANGLE], [moved, moved])!, /\(and 1 more body differs\)$/);
  assert.match(meshDifference([TRIANGLE, TRIANGLE, TRIANGLE], [moved, moved, moved])!, /\(and 2 more bodies differ\)$/);
});

/** mulberry32: the same sequence for the same seed. */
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

/** A coordinate from a random 32-bit pattern, weighted to the hard ones: ±0, subnormals, the 1 km edge, tiny and huge exponents. */
function coordinate(rand: () => number): number {
  const r = rand();
  if (r < 0.05) return r < 0.025 ? 0 : -0;
  if (r < 0.1) return (rand() < 0.5 ? -1 : 1) * 1_000_000;
  if (r < 0.15) return new Float32Array(new Uint32Array([Math.floor(rand() * 0x007fffff) + 1]).buffer)[0]!; // a subnormal
  if (r < 0.25) return rand() * 2e6 - 1e6; // a double: the cache keeps it rounded
  for (;;) {
    const x = new Float32Array(new Uint32Array([Math.floor(rand() * 2 ** 32)]).buffer)[0]!;
    if (Number.isFinite(x) && Math.abs(x) <= 1_000_000) return x;
  }
}

function randomCache(rand: () => number): MeshCache {
  const pick = (n: number) => Math.floor(rand() * n);
  const bodies: MeshBody[] = Array.from({ length: pick(4) }, (_, b) => {
    const vertices = pick(20);
    const faces = Array.from({ length: 1 + pick(5) }, (_, f) => (rand() < 0.2 ? null : `face:feature-${b}/side:${f}`));
    const triangles = vertices === 0 ? 0 : pick(30);
    return {
      id: `body:feature-${b}`,
      number: b + 1,
      faces,
      positions: Array.from({ length: 3 * vertices }, () => coordinate(rand)),
      indices: Array.from({ length: 3 * triangles }, () => pick(vertices)),
      triangleFaces: Array.from({ length: triangles }, () => pick(faces.length)),
    };
  });
  return { source: SOURCE, bodies };
}

test('seeded: random bodies of random 32-bit numbers go encode, check, decode with every number identical, and one moved number is found', () => {
  const SEED = 20261216;
  for (let c = 0; c < 400; c++) {
    const rand = mulberry32(SEED + c);
    const cache = randomCache(rand);
    const { json, bin } = encodeMeshCache(cache);
    const read = decodeMeshCache(JSON.parse(dec(json)), bin);
    assert.equal(meshDifference(read.bodies, cache.bodies), null, `seed ${SEED + c}`);
    for (const [b, body] of read.bodies.entries()) {
      for (let k = 0; k < body.positions.length; k++) assert.ok(Object.is(body.positions[k], Math.fround(cache.bodies[b]!.positions[k]!)), `seed ${SEED + c} body ${b} position ${k}`);
    }
    // Encoding is deterministic: the same cache, the same bytes.
    const again = encodeMeshCache(cache);
    assert.deepEqual([hex(again.json), hex(again.bin)], [hex(json), hex(bin)], `seed ${SEED + c}`);
    // Move one stored position by one float32 step (towards zero, so it stays within 1 km): always found.
    const body = read.bodies.find((b) => b.positions.length > 0);
    if (body === undefined) continue;
    const k = Math.floor(rand() * body.positions.length);
    const moved = body.positions.slice();
    const bits = new Uint32Array(moved.buffer);
    bits[k] = (bits[k]! & 0x7fffffff) === 0 ? 1 : bits[k]! - 1;
    const rebuilt = read.bodies.map((b) => (b === body ? { ...b, positions: moved } : b));
    assert.match(meshDifference(read.bodies, rebuilt)!, new RegExp(`^${body.id} positions\\[${k}\\]`), `seed ${SEED + c}`);
  }
});

test('a mesh-data part past MAX_PART_BYTES is refused as a MeshCacheError before anything is read or made', () => {
  // App-wide hunt 2026-12-22, A3-4. Sizes only claimed: every number read would throw, so passing means none was.
  const claims = (length: number) => new Proxy({ length }, { get: (t, k) => (k === 'length' ? t.length : assert.fail(`read ${String(k)}`)) }) as unknown as number[];
  // Exactly at the limit is a part a package may hold (4 bytes a number): positions 3k numbers, then 3 indices and 1 face.
  const at = (MAX_PART_BYTES / 4 - 4) - ((MAX_PART_BYTES / 4 - 4) % 3);
  const over = { ...TRIANGLE, positions: claims(at + 3), indices: claims(3), triangleFaces: claims(1) };
  assert.ok(4 * (at + 3 + 4) > MAX_PART_BYTES);
  assert.throws(() => encodeMeshCache({ source: SOURCE, bodies: [over] }), (e: unknown) => e instanceof MeshCacheError && /too large/.test(e.message));
  // Split over two bodies, the sum counts.
  const half = { ...TRIANGLE, positions: claims(at / 3 - ((at / 3) % 3) + 3), indices: claims(3), triangleFaces: claims(1) };
  assert.throws(() => encodeMeshCache({ source: SOURCE, bodies: [half, half, half, { ...half, id: 'body:x' }] }), (e: unknown) => e instanceof MeshCacheError && /too large/.test(e.message));
});
