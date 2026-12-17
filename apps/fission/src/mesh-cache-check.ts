// The saved mesh cache always loses (.spindle plan PR 5, docs/open-format/spec.md section 14): an opened package's
// design is rebuilt from its history, and once the rebuild is drawn the cache it carried is compared with it, number
// for number. A difference is logged, never kept: what shows is the rebuild. A cache made by another kernel build is
// compared too (a difference is then expected, and logged as such).

import { meshDifference, type MeshBody, type ReadMeshCache } from "@fission/open-format";

/** What came of comparing an opened package's mesh cache with the rebuild. */
export interface CacheCheck {
  result: "same" | "differs" | "not-compared";
  /** The kernel build that made the cache, and the one that rebuilt (null: not known). */
  cacheKernel: string;
  ourKernel: string | null;
  /** The whole finding in words, as logged. */
  words: string;
}

/**
 * Compares `cache` (the opened package's, made from this very history) with `drawn` (Design's drawnMeshes once the
 * opened design is drawn): `opened` is the design data opened, so a design changed, put away or still rebuilding
 * (`drawn` null, or of other data) is not compared and says why. `ours` is this app's kernel version.
 */
export function checkMeshCache(cache: ReadMeshCache, drawn: { design: unknown; bodies: readonly MeshBody[] } | null, opened: unknown, ours: string | null): CacheCheck {
  const cacheKernel = cache.source.kernel;
  const base = { cacheKernel, ourKernel: ours };
  const by = ours === cacheKernel ? `this kernel (v${cacheKernel})` : `kernel v${cacheKernel}, rebuilt here by ${ours === null ? "a kernel not yet known" : `v${ours}`}`;
  if (drawn === null) return { ...base, result: "not-compared", words: `The opened file's mesh cache (${by}) was not compared: the design was not drawn as opened (changed, still rebuilding or not on screen).` };
  if (drawn.design !== opened) return { ...base, result: "not-compared", words: `The opened file's mesh cache (${by}) was not compared: the design changed before its rebuild was drawn.` };
  const difference = meshDifference(cache.bodies, drawn.bodies);
  if (difference === null) return { ...base, result: "same", words: `The opened file's mesh cache (${by}) is exactly the rebuild.` };
  return { ...base, result: "differs", words: `The opened file's mesh cache (${by}) differs from the rebuild, which is what shows: ${difference}.` };
}
