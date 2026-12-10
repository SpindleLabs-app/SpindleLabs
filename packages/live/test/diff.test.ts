// diffProject and applyOps: hand-worked ops, refusals, and seeded random projects checked against the text and its hash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectToJson, type Project } from "@fission/core";
import { applyOps, diffProject, jsonEqual, ApplyError, type Json, type Op } from "../src/diff.ts";
import { sha256 } from "../src/hash.ts";
import { seededRandom } from "../src/transport.ts";
import { clone, randomEdit, randomProject } from "./random-project.ts";

const text = (x: Json) => projectToJson(x as unknown as Project);

test("hand-worked diffs", () => {
  // Same value: nothing.
  assert.deepEqual(diffProject({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), []);
  // One number moved deep inside a same-length list: one op at its path.
  assert.deepEqual(diffProject({ pts: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }, { pts: [{ x: 1, y: 2 }, { x: 3, y: 5 }] }), [{ path: ["pts", 1, "y"], set: 5 }]);
  // A list that grew is replaced whole.
  assert.deepEqual(diffProject({ f: [1, 2] }, { f: [1, 2, 3] }), [{ path: ["f"], set: [1, 2, 3] }]);
  // Keys sorted, removals before sets at a level: c removed, a changed, d added.
  assert.deepEqual(diffProject({ a: 1, c: 3, b: 2 }, { a: 9, b: 2, d: 4 }), [{ path: ["c"], remove: true }, { path: ["a"], set: 9 }, { path: ["d"], set: 4 }]);
  // A type change (object to list, number to string) is a set.
  assert.deepEqual(diffProject({ a: { x: 1 } }, { a: [1] }), [{ path: ["a"], set: [1] }]);
  assert.deepEqual(diffProject({ a: 1 }, { a: "1" }), [{ path: ["a"], set: "1" }]);
  // null vs missing are different.
  assert.deepEqual(diffProject({ a: null }, {}), [{ path: ["a"], remove: true }]);
  assert.deepEqual(diffProject({}, { a: null }), [{ path: ["a"], set: null }]);
  // Different top-level kinds: the whole thing.
  assert.deepEqual(diffProject([1], { a: 1 }), [{ path: [], set: { a: 1 } }]);
  assert.deepEqual(diffProject(1, 2), [{ path: [], set: 2 }]);
});

test("hand-worked applies, objects changed in place", () => {
  const p: Json = { pts: [{ x: 1 }, { x: 2 }], name: "A" };
  const out = applyOps(p, [{ path: ["pts", 1, "x"], set: 7 }, { path: ["name"], remove: true }, { path: ["units"], set: "mm" }]);
  assert.equal(out, p);
  assert.deepEqual(p, { pts: [{ x: 1 }, { x: 7 }], units: "mm" });
  assert.deepEqual(applyOps({ a: 1 }, [{ path: [], set: [1, 2] }]), [1, 2]);
});

test("a __proto__ key is set and removed as an own key, never the prototype", () => {
  const before = JSON.parse('{"a":{}}');
  const after = JSON.parse('{"a":{"__proto__":{"polluted":true}}}');
  const ops = diffProject(before, after);
  assert.deepEqual(ops, [{ path: ["a", "__proto__"], set: { polluted: true } }]);
  const got = applyOps(clone(before), ops) as { a: object };
  assert.equal(Object.getPrototypeOf(got.a), Object.prototype);
  assert.ok(Object.hasOwn(got.a, "__proto__"));
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  assert.ok(jsonEqual(got, after));
  assert.equal(text(got), text(after));
  const back = applyOps(got, diffProject(after, before));
  assert.ok(!Object.hasOwn((back as { a: object }).a, "__proto__"));
});

test("inherited names (toString, constructor) are not found on a plain object", () => {
  assert.throws(() => applyOps({}, [{ path: ["toString", "x"], set: 1 }]), ApplyError);
  assert.throws(() => applyOps({}, [{ path: ["constructor"], remove: true }]), ApplyError);
  assert.deepEqual(diffProject({}, JSON.parse('{"constructor":1}')), [{ path: ["constructor"], set: 1 }]);
});

test("ops diffProject never writes are refused with ApplyError", () => {
  const bad: [Json, Op][] = [
    [{ a: [1, 2] }, { path: ["a", 2], set: 0 }], // past the end
    [{ a: [1, 2] }, { path: ["a", -1], set: 0 }],
    [{ a: [1, 2] }, { path: ["a", 0.5], set: 0 }],
    [{ a: [1, 2] }, { path: ["a", "0"], set: 0 }], // a key on a list
    [{ a: [1, 2] }, { path: ["a", 0], remove: true }], // lists shrink only by a whole set
    [{ a: { b: 1 } }, { path: ["a", 0], set: 0 }], // an index on an object
    [{ a: { b: 1 } }, { path: ["a", "c"], remove: true }], // nothing there
    [{ a: { b: 1 } }, { path: ["x", "b"], set: 0 }], // no parent
    [{ a: 5 }, { path: ["a", "b"], set: 0 }], // a number holds nothing
    [{ a: 5 }, { path: ["a", "b", "c"], set: 0 }],
    [{ a: [[1]] }, { path: ["a", 3, 0], set: 0 }],
    [{ a: [[1]] }, { path: ["a", "k", 0], set: 0 }],
    [{ a: 1 }, { path: [], remove: true }],
  ];
  for (const [root, op] of bad) assert.throws(() => applyOps(clone(root), [op]), ApplyError, JSON.stringify(op));
});

test("jsonEqual: key order ignored, everything else counts", () => {
  assert.ok(jsonEqual({ a: 1, b: 2 }, { b: 2, a: 1 }));
  assert.ok(!jsonEqual({ a: 1 }, { a: 1, b: undefined as unknown as Json }));
  assert.ok(!jsonEqual({ a: 1, c: 1 }, { a: 1, b: 1 }));
  assert.ok(!jsonEqual([1, 2], [2, 1]));
  assert.ok(!jsonEqual([1], { 0: 1 }));
  assert.ok(!jsonEqual({ 0: 1 }, [1]));
  assert.ok(!jsonEqual(null, {}));
  assert.ok(!jsonEqual([1, 2], [1]));
  assert.ok(jsonEqual(0, -0));
});

test("600 seeded random project pairs: apply(diff(a, b), a) is b, as text and as SHA-256", async () => {
  const r = seededRandom(20261211);
  let ops = 0;
  for (let i = 0; i < 600; i++) {
    const a = randomProject(r);
    const b = i % 7 === 0 ? randomProject(r) : randomEdit(r, a, 4);
    const diff = diffProject(a, b);
    ops += diff.length;
    const aCopy = clone(a);
    const got = applyOps(clone(a), diff);
    assert.ok(jsonEqual(got, b), `seed pair ${i}`);
    assert.equal(text(got), text(b), `seed pair ${i}`);
    assert.equal(await sha256(text(got)), await sha256(text(b)));
    assert.deepEqual(a, aCopy, "diffProject must not change its inputs");
    // Every op is needed: each path's value differs between a and b (or is missing in one).
    for (const op of diff) {
      const va = at(a, op.path);
      const vb = at(b, op.path);
      assert.ok(va === undefined ? vb !== undefined : vb === undefined || !jsonEqual(va, vb), JSON.stringify(op.path));
    }
    // The same pair always gives the same ops (same order).
    assert.deepEqual(diffProject(a, b), diff);
    // Round trip through the message text keeps the ops.
    assert.deepEqual(JSON.parse(JSON.stringify(diff)), diff);
    if (jsonEqual(a, b)) assert.deepEqual(diff, []);
  }
  assert.ok(ops > 600, "random edits make real diffs");
});

function at(root: Json, path: (string | number)[]): Json | undefined {
  let v: Json | undefined = root;
  for (const p of path) {
    if (v === null || typeof v !== "object") return undefined;
    if (Array.isArray(v)) v = typeof p === "number" ? v[p] : undefined;
    else v = typeof p === "string" && Object.hasOwn(v, p) ? v[p] : undefined;
  }
  return v;
}
