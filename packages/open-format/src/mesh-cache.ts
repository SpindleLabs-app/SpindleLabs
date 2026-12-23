// Writing and reading the mesh cache (spec section 13): mesh.json, which lists
// each body and where its numbers are, and mesh.bin, which holds them. The
// cache is for showing a design at once while it is rebuilt; it is never the
// truth (spec section 14), so a reader that rebuilds compares the two
// (`meshDifference`) and keeps the rebuild's.

import { meshProblem } from './caches.ts';
import type { CacheSource } from './manifest.ts';
import { canonicalJson } from './package.ts';
import { MAX_PART_BYTES } from './zip.ts';

/** A mesh cache that can't be written or read as given: what a reader would drop it for. Never a reason to refuse a file. */
export class MeshCacheError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MeshCacheError';
  }
}

/** One body's display mesh, as the program that built it drew it. */
export interface MeshBody {
  /** The body's id from the history ("body:<item>", spec 10.9). */
  id: string;
  /** Its number from the history (n in "Body n"), 1 or more. */
  number: number;
  /** Each face's name (spec 10.11), by the face index triangleFaces holds; null for a face with no name of its own. */
  faces: readonly (string | null)[];
  /** x, y, z per vertex, mm. Written as 32-bit floats. */
  positions: ArrayLike<number>;
  /** Three vertex indices per triangle, counter-clockwise seen from outside. */
  indices: ArrayLike<number>;
  /** One face index per triangle. */
  triangleFaces: ArrayLike<number>;
}

/** A whole mesh cache: what it was made from, and every body. */
export interface MeshCache {
  source: CacheSource;
  bodies: readonly MeshBody[];
}

/** The mesh cache read back: positions as the 32-bit floats stored. */
export interface ReadMeshBody extends MeshBody {
  positions: Float32Array;
  indices: Uint32Array;
  triangleFaces: Uint32Array;
  min: [number, number, number];
  max: [number, number, number];
}

export interface ReadMeshCache {
  source: CacheSource;
  bodies: ReadMeshBody[];
}

/** The mesh-data part's path when a writer names it (spec section 9). */
export const MESH_DATA_PATH = 'mesh.bin';

/**
 * mesh.json and mesh.bin for `cache`: each body's positions (rounded to 32-bit floats), then its indices, then its
 * triangles' faces, one body after another, all little-endian; mesh.json written as the manifest is (keys sorted, two
 * spaces). Its bounding box is the stored (rounded) positions' own, so a viewer frames exactly what it draws. The
 * result is checked with the reader's own rules (meshProblem) before it is handed back: a mesh that would be dropped
 * on reading (a position past 1 km or not finite, an index out of range, too few triangle faces) throws a FormatError
 * 'bad-cache' instead, so a writer never saves a cache a reader throws away.
 */
export function encodeMeshCache(cache: MeshCache, dataPath = MESH_DATA_PATH): { json: Uint8Array; bin: Uint8Array } {
  let size = 0;
  for (const b of cache.bodies) size += 4 * (b.positions.length + b.indices.length + b.triangleFaces.length);
  // A data part no package may hold (zip.ts MAX_PART_BYTES) is no cache: refused here, before anything that size is made,
  // so the writer leaves the cache out and the file still saves (app-wide hunt 2026-12-22, A3-4: the whole save failed).
  if (size > MAX_PART_BYTES) throw new MeshCacheError(`the mesh is too large for a cache: ${size} bytes, at most ${MAX_PART_BYTES}`);
  const bin = new Uint8Array(size);
  const view = new DataView(bin.buffer);
  let at = 0;
  const put = (values: ArrayLike<number>, write: (offset: number, x: number) => void) => {
    const offset = at;
    for (let k = 0; k < values.length; k++, at += 4) write(at, values[k]!);
    return offset;
  };
  const bodies = cache.bodies.map((b) => {
    if (b.positions.length % 3 !== 0) throw new MeshCacheError(`${b.id}: positions are not three numbers a vertex`);
    const min: number[] = [];
    const max: number[] = [];
    for (let k = 0; k < 3; k++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = k; i < b.positions.length; i += 3) {
        const x = Math.fround(b.positions[i]!);
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
      // A body with no vertices has no box: the origin, a point, so min <= max holds.
      min.push(lo === Infinity ? 0 : lo);
      max.push(hi === -Infinity ? 0 : hi);
    }
    const positions = { offset: put(b.positions, (o, x) => view.setFloat32(o, x, true)), count: b.positions.length / 3 };
    const indices = { offset: put(b.indices, (o, x) => view.setUint32(o, x, true)), count: b.indices.length };
    const triangleFaces = { offset: put(b.triangleFaces, (o, x) => view.setUint32(o, x, true)), count: b.triangleFaces.length };
    return { id: b.id, number: b.number, faces: [...b.faces], positions, indices, triangleFaces, min, max };
  });
  const json = { version: 1, source: { ...cache.source }, data: dataPath, bodies };
  // setUint32 wraps a negative or too-large index and setFloat32 keeps NaN: the reader's own check catches both.
  const problem = meshProblem(json, bin, dataPath) ?? wholeProblem(cache);
  if (problem !== null) throw new MeshCacheError(`the mesh cache would be dropped on reading: ${problem}`);
  const text = new TextEncoder().encode(canonicalJson(json));
  if (text.length > MAX_PART_BYTES) throw new MeshCacheError(`the mesh is too large for a cache: mesh.json is ${text.length} bytes, at most ${MAX_PART_BYTES}`);
  return { json: text, bin };
}

/** What meshProblem can't see once the numbers are stored: an index that was not a whole number from 0 to 2^32 - 1 (setUint32 wraps it). */
function wholeProblem(cache: MeshCache): string | null {
  for (const b of cache.bodies) {
    for (const list of [b.indices, b.triangleFaces]) {
      for (let k = 0; k < list.length; k++) {
        const x = list[k]!;
        if (!Number.isInteger(x) || x < 0 || x > 0xffffffff) return `${b.id} has an index that is not a whole number from 0`;
      }
    }
  }
  return null;
}

/**
 * The mesh cache in mesh.json (`json`, parsed) and its data part, read. Throws a MeshCacheError when
 * meshProblem finds anything wrong, so call it on a cache readPackage kept (it already checked), or catch it.
 */
export function decodeMeshCache(json: unknown, bin: Uint8Array, dataPath = MESH_DATA_PATH): ReadMeshCache {
  const problem = meshProblem(json, bin, dataPath);
  if (problem !== null) throw new MeshCacheError(problem);
  const j = json as { source: CacheSource; bodies: { id: string; number: number; faces: (string | null)[]; positions: Span; indices: Span; triangleFaces: Span; min: number[]; max: number[] }[] };
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const floats = (s: Span, width: number) => Float32Array.from({ length: s.count * width }, (_, k) => view.getFloat32(s.offset + 4 * k, true));
  const whole = (s: Span) => Uint32Array.from({ length: s.count }, (_, k) => view.getUint32(s.offset + 4 * k, true));
  return {
    source: { ...j.source },
    bodies: j.bodies.map((b) => ({
      id: b.id,
      number: b.number,
      faces: [...b.faces],
      positions: floats(b.positions, 3),
      indices: whole(b.indices),
      triangleFaces: whole(b.triangleFaces),
      min: [b.min[0]!, b.min[1]!, b.min[2]!],
      max: [b.max[0]!, b.max[1]!, b.max[2]!],
    })),
  };
}

interface Span { offset: number; count: number }

/**
 * How a mesh cache differs from the bodies a rebuild drew, or null when it holds exactly what the rebuild would store:
 * the same bodies in the same order (id, number), the same face names, and every position (rounded to a 32-bit float,
 * as stored; Object.is, so even 0 and -0 differ), index and triangle face the same. Says the first difference found
 * and how many bodies differ. A difference is never a reason to refuse anything: the rebuild is the truth (spec 14).
 */
export function meshDifference(cache: readonly MeshBody[], built: readonly MeshBody[]): string | null {
  if (cache.length !== built.length) return `the cache holds ${cache.length} bodies, the rebuild ${built.length}`;
  let first: string | null = null;
  let differ = 0;
  for (let b = 0; b < cache.length; b++) {
    const why = bodyDifference(cache[b]!, built[b]!);
    if (why === null) continue;
    differ++;
    first ??= why;
  }
  if (first === null) return null;
  return differ === 1 ? first : `${first} (and ${differ - 1} more ${differ === 2 ? 'body differs' : 'bodies differ'})`;
}

function bodyDifference(c: MeshBody, r: MeshBody): string | null {
  if (c.id !== r.id || c.number !== r.number) return `body ${c.id} (number ${c.number}) is ${r.id} (number ${r.number}) in the rebuild`;
  const at = `${c.id}`;
  if (c.faces.length !== r.faces.length) return `${at} has ${c.faces.length} faces in the cache, ${r.faces.length} in the rebuild`;
  for (let f = 0; f < c.faces.length; f++) {
    if (c.faces[f] !== r.faces[f]) return `${at} face ${f} is ${String(c.faces[f])} in the cache, ${String(r.faces[f])} in the rebuild`;
  }
  const lists: [string, ArrayLike<number>, ArrayLike<number>, (x: number) => number][] = [
    ['positions', c.positions, r.positions, Math.fround],
    ['indices', c.indices, r.indices, (x) => x],
    ['triangleFaces', c.triangleFaces, r.triangleFaces, (x) => x],
  ];
  for (const [name, a, b, as] of lists) {
    if (a.length !== b.length) return `${at} has ${a.length} ${name} numbers in the cache, ${b.length} in the rebuild`;
    for (let k = 0; k < a.length; k++) {
      const [x, y] = [as(a[k]!), as(b[k]!)];
      if (!Object.is(x, y)) {
        const moved = name === 'positions' ? ` (moved ${Math.abs(x - y)} mm)` : '';
        return `${at} ${name}[${k}] is ${x} in the cache, ${y} in the rebuild${moved}`;
      }
    }
  }
  return null;
}
