// brepDifference (.spindle plan PR 5c): an opened package's solid cache text against the kernel's text for the rebuild.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brepDifference } from '../src/brep-cache.ts';

const body = (id: string, x: number) => ({ id, number: 1, vertices: [[x, 0, 0]], edges: [], faces: [{ name: null, surface: { type: 'plane', sense: true } }] });
const text = (...bodies: unknown[]) => JSON.stringify({ version: 1, bodies }, null, 2);

test('the same text is no difference', () => {
  assert.equal(brepDifference(text(body('body:a', 1)), text(body('body:a', 1))), null);
});

test('hand-worked: the first differing number by its path and both values, and how many more bodies differ', () => {
  // 0.1 + 0.2 is 0.30000000000000004 in doubles, 5.551115123125783e-17 above 0.3: the cache's next double up.
  assert.equal(brepDifference(text(body('body:a', 0.3)), text(body('body:a', 0.1 + 0.2))), 'body:a.vertices[0][0] is 0.3 in the cache, 0.30000000000000004 in the rebuild (5.551115123125783e-17 apart)');
  assert.equal(brepDifference(text(body('body:a', 1), body('body:b', 2), body('body:c', 3)), text(body('body:a', 1), body('body:b', 5), body('body:c', 6))), 'body:b.vertices[0][0] is 2 in the cache, 5 in the rebuild (3 apart) (and 1 more body differs)');
  assert.match(brepDifference(text(body('body:a', 1), body('body:b', 2), body('body:c', 3)), text(body('body:a', 0), body('body:b', 5), body('body:c', 6)))!, /\(and 2 more bodies differ\)$/);
});

test('0 and -0 differ (the kernel writes "-0"), as do a name, a true, a missing key and a count', () => {
  const minus = text(body('body:a', 0)).replace('"vertices": [\n        [\n          0,', '"vertices": [\n        [\n          -0,');
  assert.notEqual(minus, text(body('body:a', 0)));
  assert.equal(brepDifference(text(body('body:a', 0)), minus), 'body:a.vertices[0][0] is 0 in the cache, -0 in the rebuild (0 apart)');
  const named = { ...body('body:a', 1), faces: [{ name: 'face:x', surface: { type: 'plane', sense: true } }] };
  assert.equal(brepDifference(text(body('body:a', 1)), text(named)), 'body:a.faces[0].name is null in the cache, "face:x" in the rebuild');
  const flipped = { ...body('body:a', 1), faces: [{ name: null, surface: { type: 'plane', sense: false } }] };
  assert.equal(brepDifference(text(body('body:a', 1)), text(flipped)), 'body:a.faces[0].surface.sense is true in the cache, false in the rebuild');
  const { edges: _, ...noEdges } = body('body:a', 1);
  assert.equal(brepDifference(text(body('body:a', 1)), text(noEdges)), 'body:a.edges is only in the cache');
  assert.equal(brepDifference(text(noEdges), text(body('body:a', 1))), 'body:a.edges is only in the rebuild');
  assert.equal(brepDifference(text(body('body:a', 1)), text(body('body:a', 1), body('body:b', 1))), 'the cache holds 1 bodies, the rebuild 2');
});

test('the same bodies in another layout: the first differing line, cut at 100 characters', () => {
  const pretty = text(body('body:a', 1));
  const flat = JSON.stringify({ version: 1, bodies: [body('body:a', 1)] });
  assert.equal(brepDifference(pretty, flat), `every body is the same, but the texts differ from line 1 ("{" in the cache, ${JSON.stringify(`${flat.slice(0, 100)}…`)} in the rebuild)`);
  const other = pretty.replace('"version": 1', '"version": 1.0');
  assert.equal(brepDifference(pretty, other), `every body is the same, but the texts differ from line ${pretty.split('\n').findIndex((l) => l.includes('"version"')) + 1} ("\\"version\\": 1," in the cache, "\\"version\\": 1.0," in the rebuild)`);
});
