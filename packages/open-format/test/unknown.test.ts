// What a package holds beyond draft 0.1 (unknown.ts): found, and left out on request, with everything else untouched.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPackage, writePackage } from '../src/package.ts';
import { unknownIn, withoutUnknown } from '../src/unknown.ts';
import { brepJson, build, enc, historySha, json } from './helpers.ts';

test('a package of draft 0.1 only, every optional thing in it, has nothing unknown and loses nothing', async () => {
  const sha = await historySha();
  const read = await readPackage(await build({
    parts: [
      { path: 'brep.json', role: 'brep', mediaType: 'application/json', data: json(brepJson(sha)), extra: { source: { historySha256: sha, kernel: '0.70.0' } } },
      { path: 'view.json', role: 'view', mediaType: 'application/json', data: enc('{"version":1}'), extra: { personal: true } },
      { path: 'ext/notes.json', role: 'extension', mediaType: 'application/json', data: enc('{}'), extra: { extension: 'com.example.notes' } },
    ],
    edit: (m) => {
      m.extensionsUsed = ['com.example.notes'];
      m.document.author = { displayName: 'Ben P', accountId: 'a1' };
      m.document.derivedFrom = [{ where: 'file', documentId: 'd', revision: 'r', title: 'T', licence: 'CC0-1.0', author: 'Ada L' }];
    },
  }));
  assert.deepEqual(read.warnings, []);
  assert.deepEqual(unknownIn(read.manifest), { parts: [], fields: [] });
  const same = withoutUnknown(read);
  assert.deepEqual(same.manifest, read.manifest);
  assert.deepEqual([...same.parts], [...read.parts]);
});

test('an unknown part and an unknown field at every level are listed, then left out, the rest byte for byte', async () => {
  const sha = await historySha();
  const plain = () => ({ parts: [{ path: 'brep.json', role: 'brep', mediaType: 'application/json', data: json(brepJson(sha)), extra: { source: { historySha256: sha, kernel: '0.70.0' } } }] });
  const people = (m: Record<string, any>) => {
    m.document.author = { displayName: 'Ben P' };
    m.document.derivedFrom = [{ where: 'file', documentId: 'd', revision: 'r', title: 'T', licence: 'CC0-1.0' }];
  };
  const read = await readPackage(await build({
    parts: [...plain().parts, { path: 'extra.bin', role: 'com-example', mediaType: 'application/octet-stream', data: enc('x'), extra: { more: 1 } }],
    edit: (m) => {
      people(m);
      m.top = 1;
      m.generator.a = 1;
      m.document.b = 1;
      m.document.author.c = 1;
      m.document.derivedFrom[0].d = 1;
      m.parts[0].e = 1;
      m.parts[0].source = 1; // a history part has no source
      m.parts[1].source.f = 1;
    },
  }));
  assert.deepEqual(unknownIn(read.manifest), {
    parts: ['extra.bin'], // its own fields go with it, so they aren't listed apart
    fields: ['top', 'generator.a', 'document.b', 'document.author.c', 'document.derivedFrom[0].d', 'parts[0].e', 'parts[0].source', 'parts[1].source.f'],
  });
  const before = structuredClone(read.manifest);
  const left = withoutUnknown(read);
  assert.deepEqual(read.manifest, before, 'the input is not changed');
  const clean = await readPackage(await build({ ...plain(), edit: people }));
  assert.deepEqual(left.manifest, clean.manifest);
  // The same bytes as a package that never held any of it.
  assert.deepEqual([...(await writePackage(left))], [...(await writePackage(clean))]);
});
