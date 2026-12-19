// The solid cache compared with a rebuild's (.spindle plan PR 5c, spec sections 12 and 14). SpindleLabs' kernel writes
// the same text for the same bodies, so an opened package's brep.json is compared with the text the kernel writes for
// the rebuild: equal texts are the same bodies to the bit. A difference is only ever logged: the rebuild is the truth.

import { parseStrictJson } from './strict-json.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The first place two JSON values differ (numbers by Object.is, so 0 and -0 differ), as a path and both values; null when the same. */
function firstDifference(a: Json, b: Json, path: string): string | null {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Object.is(a, b)) return null;
    return `${path} is ${Object.is(a, -0) ? '-0' : a} in the cache, ${Object.is(b, -0) ? '-0' : b} in the rebuild (${Math.abs(a - b)} apart)`;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path} has ${a.length} entries in the cache, ${b.length} in the rebuild`;
    for (let k = 0; k < a.length; k++) {
      const d = firstDifference(a[k]!, b[k]!, `${path}[${k}]`);
      if (d !== null) return d;
    }
    return null;
  }
  const isObj = (v: Json): v is { [key: string]: Json } => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (isObj(a) && isObj(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const key of keys) {
      if (!Object.hasOwn(a, key)) return `${path}.${key} is only in the rebuild`;
      if (!Object.hasOwn(b, key)) return `${path}.${key} is only in the cache`;
      const d = firstDifference(a[key]!, b[key]!, `${path}.${key}`);
      if (d !== null) return d;
    }
    return null;
  }
  return a === b ? null : `${path} is ${JSON.stringify(a)} in the cache, ${JSON.stringify(b)} in the rebuild`;
}

/** The text's line `n` (from 1), cut to 100 characters. */
const lineOf = (text: string, n: number): string => {
  const line = (text.split('\n')[n - 1] ?? '').trim();
  return line.length > 100 ? `${line.slice(0, 100)}…` : line;
};

/**
 * How a solid cache's text differs from the text the kernel writes for the rebuild, or null when they are the same,
 * byte for byte (the same bodies, every number to the bit). Says the first differing body and place in it (a path such
 * as body:feature-1 edges[3].curve.origin[1], with both values) and how many bodies differ; when every body is the same
 * but the texts are not (their source, or their layout), the first differing line. Both texts must be JSON (the cache's
 * was checked on reading, the rebuild's is the kernel's own).
 */
export function brepDifference(cacheText: string, rebuiltText: string): string | null {
  if (cacheText === rebuiltText) return null;
  const cache = parseStrictJson(cacheText, 'the solid cache') as { bodies?: Json[] };
  const rebuilt = parseStrictJson(rebuiltText, 'the rebuild\'s solid cache') as { bodies?: Json[] };
  const [cb, rb] = [cache.bodies ?? [], rebuilt.bodies ?? []];
  if (cb.length !== rb.length) return `the cache holds ${cb.length} bodies, the rebuild ${rb.length}`;
  let first: string | null = null;
  let differ = 0;
  for (let b = 0; b < cb.length; b++) {
    const c = cb[b] as { id?: Json };
    const why = firstDifference(cb[b]!, rb[b]!, typeof c.id === 'string' ? c.id : `bodies[${b}]`);
    if (why === null) continue;
    differ++;
    first ??= why;
  }
  if (first !== null) return differ === 1 ? first : `${first} (and ${differ - 1} more ${differ === 2 ? 'body differs' : 'bodies differ'})`;
  const a = cacheText.split('\n');
  const b = rebuiltText.split('\n');
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return `every body is the same, but the texts differ from line ${n + 1} (${JSON.stringify(lineOf(cacheText, n + 1))} in the cache, ${JSON.stringify(lineOf(rebuiltText, n + 1))} in the rebuild)`;
}
