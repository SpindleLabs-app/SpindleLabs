// SpindleLabs's own JSON writer and the duplicate-key check (src/model/json-text.ts, .spindle plan PR 1).
// Hand-worked cases with the working shown, golden files written by hand, the old writer as an oracle for
// every value it could hold (seeded), and a deliberate break of each rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyProject, findDuplicateKey, isIndexKey, numberText, projectFromJson, projectToJson, writeJson, writeOrder, type Project } from "../src/index.ts";

const golden = (name: string) => readFileSync(join(import.meta.dirname, "fixtures/exact-json", `${name}.spindlelabs.json`), "utf8");

/** The writer before PR 1, kept here as the oracle for values it could hold: sort into a new object, then JSON.stringify. */
function oldWriter(x: unknown): string {
  const sorted = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sorted);
    if (typeof v !== "object" || v === null) return v;
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => [k, sorted(o[k])]));
  };
  return JSON.stringify(sorted(x), null, 2);
}

test("numbers, by hand: the shortest text that reads back, JavaScript's layout, and −0 kept", () => {
  // −0: JSON.stringify writes "0", which reads back as +0 (1 / x = +Infinity, not −Infinity). The writer keeps the sign.
  assert.equal(JSON.stringify(-0), "0");
  assert.equal(numberText(-0), "-0");
  assert.equal(writeJson(-0), "-0");
  assert.ok(Object.is(JSON.parse(writeJson(-0)), -0));
  assert.equal(writeJson(0), "0");
  // 5e-324 is the smallest subnormal, 2^-1074 ≈ 4.94e-324: one significant digit "5" already reads back to it (the
  // doubles either side are 0 and 2 × 2^-1074 ≈ 9.88e-324, and 5e-324 is nearest the first subnormal).
  assert.equal(writeJson(5e-324), "5e-324");
  // 1e21: 22 digits before the point, past JavaScript's 21, so exponent form with an explicit "+"; 1e20 has 21 and is written out.
  assert.equal(writeJson(1e21), "1e+21");
  assert.equal(writeJson(1e20), "100000000000000000000");
  // 0.1 + 0.2 is the double 0.3000000000000000444…, one ulp above the double nearest 0.3, so it needs all 17 digits.
  assert.equal(writeJson(0.1 + 0.2), "0.30000000000000004");
  // 9007199254740993 = 2^53 + 1 is halfway between 2^53 and 2^53 + 2: ties go to the even significand, 2^53.
  assert.equal(writeJson(9007199254740993), "9007199254740992");
  // 1e-6 is written out ("0.000001", the decimal exponent n = −5 > −6); 1e-7 (n = −6) is not.
  assert.equal(writeJson(1e-6), "0.000001");
  assert.equal(writeJson(1e-7), "1e-7");
  assert.equal(writeJson(-1.5e-7), "-1.5e-7");
  assert.equal(writeJson(123.456), "123.456");
});

test("layout, by hand: two-space indents, empty containers inline, keys sorted, index keys first in numeric order", () => {
  assert.equal(writeJson({}), "{}");
  assert.equal(writeJson([]), "[]");
  assert.equal(writeJson({ b: [1, { c: null }], a: true }), '{\n  "a": true,\n  "b": [\n    1,\n    {\n      "c": null\n    }\n  ]\n}');
  // "9" and "10" and "4294967294" are array indices (canonical whole numbers below 2^32 − 1), listed first by value;
  // "01" (a leading zero), "4294967295" (2^32 − 1 is not an index) and "-1" are text, sorted with the rest by UTF-16
  // code units: "-" (0x2D) < "0" (0x30) < "4" < "a" < "b".
  const keys = ["b", "10", "9", "a", "01", "4294967295", "4294967294", "-1"];
  assert.deepEqual(writeOrder(keys), ["9", "10", "4294967294", "-1", "01", "4294967295", "a", "b"]);
  assert.deepEqual([..."0 9 10 4294967294".split(" ")].map(isIndexKey), [true, true, true, true]);
  assert.deepEqual(["01", "4294967295", "-1", "1.0", "", " 1", "1e3", "99999999999"].map(isIndexKey), [false, false, false, false, false, false, false, false]);
  // Sorted by UTF-16 code units, not code points: U+FF5E (0xFF5E) comes after U+1F600 (surrogates 0xD83D 0xDE00).
  assert.deepEqual(writeOrder(["～", "\u{1f600}"]), ["\u{1f600}", "～"]);
  // Strings are escaped as JSON.stringify escapes them: a lone surrogate as \ud800, control characters as \u00XX.
  assert.equal(writeJson("a\"b\\c\n\u0001\ud800"), '"a\\"b\\\\c\\n\\u0001\\ud800"');
  // undefined as an object's value is left out, as JSON.stringify left it out.
  assert.equal(writeJson({ a: undefined, b: 1 }), '{\n  "b": 1\n}');
  assert.equal(writeJson({ a: undefined }), "{}");
  // A "__proto__" key stays a key; an object with no prototype is a plain object.
  const proto = JSON.parse('{"__proto__": 1}');
  assert.equal(writeJson(proto), '{\n  "__proto__": 1\n}');
  const bare = Object.create(null) as Record<string, unknown>;
  bare.z = 1;
  assert.equal(writeJson(bare), '{\n  "z": 1\n}');
});

test("anything a file can't hold is refused with where it is, never written as something else", () => {
  const refuses = (x: unknown, said: RegExp) => assert.throws(() => writeJson({ w: [x] }, "project"), said);
  refuses(NaN, /^Error: can't save: project\.w\[0\] is NaN/);
  refuses(Infinity, /project\.w\[0\] is Infinity/);
  refuses(-Infinity, /project\.w\[0\] is -Infinity/);
  // JSON.stringify wrote these as null in a list: a value that changed.
  refuses(undefined, /project\.w\[0\] is missing \(undefined\)/);
  refuses(() => 1, /project\.w\[0\] is a function/);
  refuses(Symbol("s"), /project\.w\[0\] is a symbol/);
  refuses(10n, /project\.w\[0\] is a bigint/);
  // JSON.stringify (after the old sort) wrote these as {} or as an object keyed "0", "1", "10", …
  refuses(new Map([[1, 2]]), /project\.w\[0\] is a Map, not a plain object/);
  refuses(new Date(0), /project\.w\[0\] is a Date/);
  refuses(new Uint8Array(2), /project\.w\[0\] is a Uint8Array/);
  refuses(new (class Shape {})(), /project\.w\[0\] is a Shape/);
  // A list with a hole: the hole is undefined.
  refuses([1, , 3], /project\.w\[0\]\[1\] is missing/);
  class Listy extends Array {}
  refuses(Listy.from([1]), /project\.w\[0\] is not a plain list/);
  // Functions and symbols as an object's value: refused too (JSON.stringify left them out without a word).
  assert.throws(() => writeJson({ f: () => 1 }, "p"), /p\.f is a function/);
  // And projectToJson says the same, from "project".
  assert.throws(() => projectToJson({ ...emptyProject(), workspaces: { render: { at: [0, NaN] } } }), /can't save: project\.workspaces\.render\.at\[1\] is NaN/);
});

test("golden files written by hand: the writer gives exactly their bytes, and opening and saving them changes nothing", () => {
  // An empty project.
  assert.equal(projectToJson(emptyProject()), golden("empty"));
  // One box, as Design's partDocument("box", 40, 30, 20) makes it (written out by hand from docs/project-format.md).
  const box: Project = {
    ...emptyProject("One box"),
    workspaces: {
      design: {
        version: 34,
        nextId: 2,
        profiles: [],
        sketches: [],
        timeline: { features: [{ id: "feature-1", intent: { type: "box", parameters: { width: 40, depth: 30, height: 20 }, summary: "Box: 40 × 30 × 20 mm" }, provenance: { self: { workspace: "design", id: "feature-1", label: "Box 1" }, from: [] }, dependsOn: [], suppressed: false }] },
        bodies: [{ id: "body:feature-1", number: 1 }],
        nextBody: 2,
      },
    },
  };
  assert.equal(projectToJson(box), golden("box"));
  // A sketch holding −0, 5e-324, 1e21, 0.1 + 0.2 and 9007199254740993 (which is the double 2^53: see the hand-worked test).
  const point = (id: string, x: number, y: number) => ({ id, x, y });
  const numbers: Project = {
    ...emptyProject("Awkward numbers"),
    workspaces: {
      design: {
        version: 34,
        nextId: 7,
        profiles: [],
        sketches: [{ id: "sketch-1", points: [point("point-2", -0, 5e-324), point("point-3", 1e21, 0.1 + 0.2), point("point-4", 9007199254740993, -0)], curves: [], constraints: [] }],
        timeline: { features: [{ id: "sketch-1", intent: { type: "sketch", parameters: { plane: "XY" }, summary: "Sketch 1 on the XY plane" }, provenance: { self: { workspace: "design", id: "sketch-1", label: "Sketch 1" }, from: [] }, dependsOn: [], suppressed: false }] },
        bodies: [],
        nextBody: 1,
      },
    },
  };
  assert.equal(projectToJson(numbers), golden("numbers"));
  // The old writer lost both −0s (this is the break the new writer fixes: the same golden file fails with it).
  assert.notEqual(oldWriter(numbers) + "\n", golden("numbers"));
  assert.equal(oldWriter(numbers) + "\n", golden("numbers").replaceAll('": -0', '": 0'));
  for (const name of ["empty", "box", "numbers"]) {
    const text = golden(name);
    assert.equal(projectToJson(projectFromJson(text, [])), text, name);
  }
  // Every number comes back the same double, −0 included (Object.is).
  const opened = projectFromJson(golden("numbers"), []) as { workspaces: { design: { sketches: { points: { x: number; y: number }[] }[] } } };
  const got = opened.workspaces.design.sketches[0].points.flatMap((p) => [p.x, p.y]);
  const want = [-0, 5e-324, 1e21, 0.30000000000000004, 2 ** 53, -0];
  got.forEach((x, i) => assert.ok(Object.is(x, want[i]), `number ${i}: ${x} is not ${want[i]}`));
});

test("a file writing its numbers another way opens to the same doubles and saves in the writer's form", () => {
  // "-0.0" and "-0e5" are −0; "1E21" and "1000000000000000000000" are 1e21; "0.30000000000000004441" rounds to the
  // same double as "0.30000000000000004"; "9007199254740993" is 2^53 (tie to even); "4.9406564584124654e-324" is 5e-324.
  const text = golden("numbers").replace('"x": -0,', '"x": -0.0,').replace('"y": 5e-324', '"y": 4.9406564584124654e-324').replace('"x": 1e+21', '"x": 1E21').replace('"y": 0.30000000000000004', '"y": 0.30000000000000004441').replace('"x": 9007199254740992', '"x": 9007199254740993').replace('"y": -0\n', '"y": -0e5\n');
  assert.notEqual(text, golden("numbers"));
  assert.equal(projectToJson(projectFromJson(text, [])), golden("numbers"));
});

/** A small seeded random source (SplitMix64), so this file needs nothing from @fission/testing. */
function random(seed: bigint) {
  let s = seed;
  return () => {
    s = (s + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
    let z = s;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
    return Number((z ^ (z >> 31n)) >> 11n) / 2 ** 53;
  };
}

test("seeded: for every value the old writer could hold (no −0), the new one writes exactly its bytes", () => {
  const r = random(0x15a7n);
  const below = (n: number) => Math.floor(r() * n);
  const KEYS = ["a", "b", "id", "10", "9", "0", "01", "4294967294", "4294967295", "-1", "__proto__", "constructor", "Ä", "\u{1f600}", "～", "", " ", "a\"b", "\ud800"];
  const text = () => Array.from({ length: below(6) }, () => String.fromCharCode(pick([below(0x20), 0x22, 0x5c, 0x7f, 0x2028, 0xd800 + below(0x800), 0xe000 + below(0x2000), 0x41 + below(26)]))).join("");
  const pick = <T,>(xs: readonly T[]): T => xs[below(xs.length)];
  const num = () => {
    const x = pick([0, 1, -1, 0.1, 1e21, 1e-7, 5e-324, 2 ** 53, -1.7976931348623157e308, r() * 10 ** (below(40) - 20), Number(`${below(1e9)}e${below(600) - 300}`)]);
    return Number.isFinite(x) ? x : 1;
  };
  const tree = (depth: number): unknown => {
    const n = r();
    if (depth > 4 || n < 0.35) return pick<() => unknown>([num, text, () => null, () => r() < 0.5])();
    if (n < 0.65) return Array.from({ length: below(4) }, () => tree(depth + 1));
    const o: Record<string, unknown> = {};
    for (let i = below(5); i > 0; i--) Object.defineProperty(o, pick(KEYS), { value: r() < 0.1 ? undefined : tree(depth + 1), enumerable: true, writable: true, configurable: true });
    return o;
  };
  for (let i = 0; i < 4000; i++) {
    const x = tree(0);
    assert.equal(writeJson(x), oldWriter(x), `case ${i}`);
  }
});

test("duplicate keys, by hand: the first key used twice in one object, with its object's path and line", () => {
  assert.equal(findDuplicateKey('{"a": 1, "b": 2}'), null);
  assert.deepEqual(findDuplicateKey('{"a": 1, "a": 2}'), { key: "a", path: "project", line: 1 });
  // Equal keys spelled differently: "a" is "a".
  assert.deepEqual(findDuplicateKey('{"a": 1, "\\u0061": 2}'), { key: "a", path: "project", line: 1 });
  // The same key in two different objects is fine, nested or side by side.
  assert.equal(findDuplicateKey('{"a": {"a": 1}, "b": [{"a": 1}, {"a": 2}]}'), null);
  // A string value equal to a key is not a key; nor is a string in a list.
  assert.equal(findDuplicateKey('{"a": "a", "b": ["b", "b"]}'), null);
  // Strings holding quotes, backslashes, braces and commas don't confuse it.
  assert.equal(findDuplicateKey('{"a\\"": 1, "a\\\\": 2, "{,}": 3, "a": "\\\\", "x": "\\"}, \\"a\\": "}'), null);
  assert.deepEqual(findDuplicateKey('{"q\\\\": 1, "q\\u005c": 2}'), { key: "q\\", path: "project", line: 1 });
  // Path and line of the second use: in workspaces.render.list[1], on line 4.
  assert.deepEqual(findDuplicateKey('{\n "workspaces": {"render": {"list": [{"k": 1},\n {"k": 1,\n  "k": 2}]}}}'), { key: "k", path: "project.workspaces.render.list[1]", line: 4 });
  // Keys after a nested object and list still belong to the outer object.
  assert.deepEqual(findDuplicateKey('{"a": {"x": [1, {"y": 2}]}, "b": 0, "a": 3}'), { key: "a", path: "project", line: 1 });
  // Not an object at the top: nothing to check.
  assert.equal(findDuplicateKey('["a", "a"]'), null);
  assert.equal(findDuplicateKey('"a"'), null);
});

test("opening refuses a plain file with a key twice, naming it; JSON.parse would have kept the last without a word", () => {
  const text = golden("box").replace('"width": 40', '"width": 40,\n                "width": 4');
  assert.equal((JSON.parse(text) as { workspaces: { design: { timeline: { features: { intent: { parameters: { width: number } } }[] } } } }).workspaces.design.timeline.features[0].intent.parameters.width, 4);
  assert.throws(() => projectFromJson(text, []), {
    message: 'not a SpindleLabs project: the key "width" appears twice in project.workspaces.design.timeline.features[0].intent.parameters (line 31), so it is unclear which value the file means',
  });
  // Twice at the top, one spelled with an escape.
  assert.throws(() => projectFromJson(golden("empty").replace('"name": "Untitled"', '"name": "Untitled",\n  "n\\u0061me": "Other"'), []), /the key "name" appears twice in project \(line 6\)/);
  // "__proto__" twice: JSON.parse keeps it as an own key, and it is refused like any other.
  assert.throws(() => projectFromJson(golden("empty").replace("{\n", '{\n  "__proto__": 1,\n  "__proto__": 2,\n'), []), /the key "__proto__" appears twice in project \(line 3\)/);
  // A huge key is quoted cut short, so the message stays small.
  const long = "k".repeat(1000);
  assert.throws(() => projectFromJson(golden("empty").replace("{\n", `{\n  "${long}": 1,\n  "${long}": 2,\n`), []), (e: Error) => e.message.length < 400 && e.message.includes(`"${"k".repeat(200)}…"`));
  // The bytes form (a file read from disk) is checked the same way.
  assert.throws(() => projectFromJson(new TextEncoder().encode(text), []), /the key "width" appears twice/);
});

test("messages at their limits: a key of exactly 200 characters is quoted whole, 201 is cut; the default root; an object with no constructor", () => {
  const dup = (key: string) => {
    try {
      projectFromJson(`{"${key}": 1, "${key}": 2}`, []);
    } catch (e) {
      return (e as Error).message;
    }
    return "";
  };
  assert.ok(dup("k".repeat(200)).includes(`"${"k".repeat(200)}" appears`));
  assert.ok(dup("k".repeat(201)).includes(`"${"k".repeat(200)}…" appears`));
  // The same limit for a key in the path.
  const inPath = (key: string) => findDuplicateKey(`{"${key}": {"a": 1, "a": 2}}`)!.path;
  assert.equal(inPath("p".repeat(200)), `project.${"p".repeat(200)}`);
  assert.equal(inPath("p".repeat(201)), `project.${"p".repeat(200)}…`);
  // writeJson's own root name when none is given.
  assert.throws(() => writeJson(NaN), { message: "can't save: value is NaN, not a number a file can hold" });
  assert.throws(() => writeJson({ a: [Infinity] }), { message: "can't save: value.a[0] is Infinity, not a number a file can hold" });
  // An object whose prototype is a bare object: not plain, and it has no constructor to name.
  const odd = Object.create(Object.create(null)) as object;
  assert.throws(() => writeJson({ odd }), { message: "can't save: value.odd is a special object, not a plain object a file can hold" });
  // A string in a list is never taken for a key, even one equal to a key before it.
  assert.equal(findDuplicateKey('{"a": ["a"], "b": 1}'), null);
  assert.deepEqual(findDuplicateKey('{"a": ["x", {"y": 1, "y": 2}]}'), { key: "y", path: "project.a[1]", line: 1 });
});

test("the engine's fast path and the writer's own code give the same text, −0 and strings like its marker included", async () => {
  const { ownText, NEGATIVE_ZERO } = await import("../src/index.ts");
  const r = random(0x0e9an);
  const below = (n: number) => Math.floor(r() * n);
  const pick = <T,>(xs: readonly T[]): T => xs[below(xs.length)];
  // Strings that look like the marker or its written form, which must never turn into -0.
  const TEXTS = ["a", "", NEGATIVE_ZERO, `x${NEGATIVE_ZERO}y`, JSON.stringify(NEGATIVE_ZERO), "\\u0000-0 (negative zero)\\u0000", "\u0000-0 (negative zero)", "-0", '"-0"', "\u0000"];
  const tree = (depth: number): unknown => {
    const n = r();
    if (depth > 3 || n < 0.4) return pick<() => unknown>([() => pick([-0, 0, 1.5, -2, 5e-324]), () => pick(TEXTS), () => null, () => true])();
    if (n < 0.7) return Array.from({ length: below(4) }, () => tree(depth + 1));
    const o: Record<string, unknown> = {};
    for (let i = below(4); i > 0; i--) Object.defineProperty(o, pick([...TEXTS, "10", "9", "k"]), { value: tree(depth + 1), enumerable: true, writable: true, configurable: true });
    return o;
  };
  let marked = 0;
  for (let i = 0; i < 3000; i++) {
    const x = tree(0);
    const text = writeJson(x);
    assert.equal(text, ownText(x), `case ${i}`);
    if (text.includes("\\u0000-0 (negative zero)")) marked++;
    // Every −0 comes back −0, and every string comes back as it was.
    assert.equal(ownText(JSON.parse(text)), text, `case ${i} reread`);
  }
  assert.ok(marked > 100, `${marked} cases held the marker's text`);
  // By hand: a −0 beside a string that is the marker: the string stays a string, the number a −0.
  assert.equal(writeJson([-0, NEGATIVE_ZERO]), '[\n  -0,\n  "\\u0000-0 (negative zero)\\u0000"\n]');
  assert.equal(writeJson({ [NEGATIVE_ZERO]: -0 }), '{\n  "\\u0000-0 (negative zero)\\u0000": -0\n}');
});

test("key counts, by hand: the text's keys and the parsed objects' keys differ exactly when a key comes twice", async () => {
  const { countKeys, countKeyTokens } = await import("../src/index.ts");
  // 3 keys: "a", "b" and the inner "a"; a string value "c" followed by "," or "}" is not a key; whitespace before ":" is.
  const text = '{"a": {"a" : 1}, "b": "c", "l": ["k", "k"]}';
  assert.equal(countKeyTokens(text), 4);
  assert.equal(countKeys(JSON.parse(text)), 4);
  // Escaped quotes and backslashes inside strings: '"x\\"' ends at the quote after two backslashes.
  assert.equal(countKeyTokens('{"q\\"": "\\\\", "r\\\\": "\\"}\\":"}'), 2);
  assert.equal(countKeyTokens('{\n\t"a"\r\n :1}'), 1);
  // A key twice: the text has one more key than the parsed object keeps.
  const twice = '{"a": 1, "a": 2, "b": {"c": [{"d": 1, "d": 2}]}}';
  assert.equal(countKeyTokens(twice), 6);
  assert.equal(countKeys(JSON.parse(twice)), 4);
  assert.equal(countKeys([1, "a", null, [{}]]), 0);
  assert.equal(countKeyTokens('"a"'), 0);
});

test("key counts and the writer's own path at their edges", async () => {
  const { countKeyTokens, ownText } = await import("../src/index.ts");
  // A value string that starts with ":" is not a key; an escaped quote inside a key doesn't end it; a tab before ":".
  assert.equal(countKeyTokens('{"a": ":x"}'), 1);
  assert.equal(countKeyTokens('{"a\\"b": 1, "c": "d"}'), 2);
  assert.equal(countKeyTokens('{"a\\"": ":", "b": 2}'), 2);
  assert.equal(countKeyTokens('{"a"\t: 1}'), 1);
  assert.equal(countKeyTokens(' {"a":"b"}'), 1);
  // The writer's own path: undefined values left out, its own root name in refusals.
  assert.equal(ownText({ a: undefined, b: 1 }), '{\n  "b": 1\n}');
  assert.throws(() => ownText([NaN]), { message: "can't save: value[0] is NaN, not a number a file can hold" });
});
