// The saved solid cache always loses too (.spindle plan PR 5c, docs/open-format/spec.md sections 12 and 14): once an
// opened package's rebuild is drawn, the kernel writes the rebuild's own solid cache under the file's source and the two
// texts are compared. The same kernel gives the same text for the same bodies, so equal texts are the same solids to the
// bit. A difference is logged, never kept: what shows is the rebuild, and the next save writes the rebuild's cache.

import { brepDifference } from "@fission/open-format";
import type { CacheSource, SolidCacheAnswer } from "@fission/core";

/** What came of comparing an opened package's solid cache with the rebuild. */
export interface SolidCacheCheck {
  result: "same" | "differs" | "not-compared";
  /** The kernel build that made the cache, and the one that rebuilt (null: not known). */
  cacheKernel: string;
  ourKernel: string | null;
  /** The whole finding in words, as logged. */
  words: string;
}

/**
 * Compares `cache` (the opened package's, made from this very history) with `rebuilt`: the kernel's text for the
 * bodies Design drew once the opened design was on screen (`design`, the data they were built from, compared with
 * `opened` by identity), or null when what is drawn was not the design opened (changed, still rebuilding, put away),
 * or `failed` when the kernel couldn't be asked (a body freed by a rebuild started since). `ours` is this app's kernel.
 */
export function checkSolidCache(
  cache: { source: CacheSource; text: string },
  rebuilt: { design: unknown; answer: SolidCacheAnswer } | { failed: string } | null,
  opened: unknown,
  ours: string | null,
): SolidCacheCheck {
  const cacheKernel = cache.source.kernel;
  const base = { cacheKernel, ourKernel: ours };
  const by = ours === cacheKernel ? `this kernel (v${cacheKernel})` : `kernel v${cacheKernel}, rebuilt here by ${ours === null ? "a kernel not yet known" : `v${ours}`}`;
  const not = (why: string): SolidCacheCheck => ({ ...base, result: "not-compared", words: `The opened file's solid cache (${by}) was not compared: ${why}.` });
  if (rebuilt === null) return not("the design was not drawn as opened (changed, still rebuilding or not on screen)");
  if ("failed" in rebuilt) return not(`the kernel couldn't write the rebuild's (${rebuilt.failed})`);
  if (rebuilt.design !== opened) return not("the design changed before its rebuild was drawn");
  if ("refused" in rebuilt.answer) return not(`the kernel has no solid cache for the rebuild (${rebuilt.answer.refused}: ${rebuilt.answer.message})`);
  const difference = brepDifference(cache.text, rebuilt.answer.text);
  if (difference === null) return { ...base, result: "same", words: `The opened file's solid cache (${by}) is exactly the rebuild.` };
  return { ...base, result: "differs", words: `The opened file's solid cache (${by}) differs from the rebuild, which is what shows: ${difference}.` };
}
