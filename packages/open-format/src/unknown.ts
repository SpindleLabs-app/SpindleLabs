// What a package holds beyond draft 0.1: parts of a role this reader doesn't
// know, and manifest fields it doesn't know. Both are kept on re-save (spec
// 6.2), so a reader can say so, and leave them out when asked to.

import { CACHE_ROLES, SINGLE_ROLES } from './manifest.ts';
import type { Manifest } from './manifest.ts';
import type { PackageContents } from './package.ts';

type Obj = Record<string, unknown>;

/** The roles draft 0.1 names: the single ones and an extension's parts, which its extension speaks for. */
const KNOWN_ROLES: readonly string[] = [...SINGLE_ROLES, 'extension'];
const TOP = ['format', 'version', 'minReaderVersion', 'generator', 'units', 'document', 'extensionsUsed', 'extensionsRequired', 'parts'];
const GENERATOR = ['name', 'version'];
const DOCUMENT = ['id', 'revision', 'title', 'created', 'modified', 'licence', 'author', 'derivedFrom'];
const AUTHOR = ['displayName', 'accountId'];
const DERIVED_FROM = ['where', 'documentId', 'revision', 'title', 'licence', 'author'];
const PART = ['path', 'role', 'mediaType', 'size', 'sha256', 'personal'];
const SOURCE = ['historySha256', 'kernel'];

/** The manifest's objects with the fields draft 0.1 gives each, and what to call each in a field's path. */
function* objects(m: Manifest): Generator<{ at: string; object: Obj; known: readonly string[] }> {
  yield { at: '', object: m as Obj, known: TOP };
  yield { at: 'generator.', object: m.generator, known: GENERATOR };
  yield { at: 'document.', object: m.document, known: DOCUMENT };
  if (m.document.author) yield { at: 'document.author.', object: m.document.author, known: AUTHOR };
  for (const [k, d] of (m.document.derivedFrom ?? []).entries()) yield { at: `document.derivedFrom[${k}].`, object: d, known: DERIVED_FROM };
  for (const [k, p] of m.parts.entries()) {
    // "extension" belongs to an extension's part and "source" to a cache; anywhere else no rule of the draft reads them.
    const cache = CACHE_ROLES.includes(p.role);
    yield { at: `parts[${k}].`, object: p, known: [...PART, ...(p.role === 'extension' ? ['extension'] : []), ...(cache ? ['source'] : [])] };
    if (cache && p.source) yield { at: `parts[${k}].source.`, object: p.source, known: SOURCE };
  }
}

/** The paths of the parts of an unknown role, and of the unknown fields of the manifest ("document.colour"), in order. */
export function unknownIn(manifest: Manifest): { parts: string[]; fields: string[] } {
  const known = { ...manifest, parts: manifest.parts.filter((p) => KNOWN_ROLES.includes(p.role)) } as Manifest;
  const fields: string[] = [];
  for (const { at, object, known: names } of objects(known)) for (const key of Object.keys(object)) if (!names.includes(key)) fields.push(at + key);
  return { parts: manifest.parts.filter((p) => !KNOWN_ROLES.includes(p.role)).map((p) => p.path), fields };
}

/** A copy of the package with none of what `unknownIn` lists. Every other part keeps its exact bytes; the input is not changed. */
export function withoutUnknown(contents: PackageContents): PackageContents {
  const manifest = structuredClone(contents.manifest) as Manifest;
  manifest.parts = manifest.parts.filter((p) => KNOWN_ROLES.includes(p.role));
  for (const { object, known } of objects(manifest)) for (const key of Object.keys(object)) if (!known.includes(key)) delete object[key];
  const listed = new Set(manifest.parts.map((p) => p.path));
  return { manifest, parts: new Map([...contents.parts].filter(([path]) => listed.has(path))) };
}
