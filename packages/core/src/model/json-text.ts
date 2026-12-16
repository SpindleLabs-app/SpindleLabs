// SpindleLabs's own JSON writer and the duplicate-key check for plain project
// files (.spindle format plan, PR 1).
//
// The writer replaces JSON.stringify(x, null, 2) for project text. It writes
// exactly the bytes JSON.stringify wrote for every value a project held
// before, so no file saved until now changes on its next save and no data
// version moves, with two differences:
// - −0 is written "-0" (JSON.stringify writes "0", so a −0 came back as +0:
//   a number that did not survive a save). Any JSON reader reads "-0" as −0
//   (JSON.parse, Python's json, Rust's serde_json).
// - Anything JSON can't hold is refused with where it is, instead of being
//   dropped or turned into something else: a number that is not finite, a
//   bigint, a function or a symbol anywhere, undefined in a list (JSON.stringify
//   wrote null there), and an object that is not a plain object (a Map, a Date
//   or a typed array, which JSON.stringify wrote as {} or as an object keyed
//   "0", "1", "10", …). undefined as an object's value is left out, as before.
//
// The layout is JSON.stringify's with a two-space indent: "{}" and "[]" when
// empty; otherwise one entry a line, `"key": value`, entries joined by ",".
// Keys are in sorted order (by UTF-16 code units, as Array.prototype.sort
// sorts text), except that keys that are array indices ("0", "7", "4294967294":
// a whole number below 2³² − 1 written without a sign or leading zeros) come
// first in numeric order. That is the order the old writer gave (it sorted
// the keys into a new object, and a JavaScript object always lists its index
// keys first), so the bytes stay the same. Numbers are the shortest text that
// reads back to the same double (ECMAScript's Number::toString: "0.1",
// "1e+21", "5e-324"); strings are escaped as JSON.stringify escapes them
// (well-formed: a lone surrogate as \udXXX).
//
// The duplicate-key check: JSON.parse keeps the last of two equal keys in one
// object and drops the other without a word, so a file edited by hand (or
// merged by a tool) could open as something it doesn't say. A plain project
// file holding one is refused.

/** The longest key or path a refusal message quotes, so a huge key can't make a huge message. */
const QUOTE_LIMIT = 200;

const quote = (key: string): string => JSON.stringify(key.length > QUOTE_LIMIT ? `${key.slice(0, QUOTE_LIMIT)}…` : key);

/** True for a key JavaScript lists first, in numeric order: an array index (0 to 2³² − 2, canonical decimal). */
export function isIndexKey(key: string): boolean {
  if (!/^(0|[1-9][0-9]{0,9})$/.test(key)) return false;
  return Number(key) < 4294967295;
}

/** An object's own enumerable string keys in the order the writer writes them (see the top of this file). */
export function writeOrder(keys: readonly string[]): string[] {
  const index: string[] = [];
  const rest: string[] = [];
  for (const k of keys) (isIndexKey(k) ? index : rest).push(k);
  index.sort((a, b) => Number(a) - Number(b));
  rest.sort();
  return index.concat(rest);
}

/** A finite number as the writer writes it: −0 as "-0", any other as JavaScript writes it. */
export function numberText(n: number): string {
  return Object.is(n, -0) ? "-0" : String(n);
}

const plain = (x: object): boolean => {
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

/**
 * `value` as JSON text, two-space indents, keys in the writer's order. Throws
 * `can't save: <where> is …` for anything JSON can't hold; `where` names the
 * value from `root` (e.g. `project.workspaces.design.sketches[0]`).
 */
export function writeJson(value: unknown, root = "value"): string {
  // First every value is checked and the tree copied with each object's keys sorted, as the old writer did (a new
  // object lists its index keys first, by value, then the rest in the order they were added: the writer's order).
  const seen: Seen = { marked: false };
  const copy = checkedCopy(value, root, seen);
  // The engine's JSON.stringify writes the copy as this writer would (the seeded test against the old writer checks
  // the two agree on everything but −0) and is about twice as fast as writing it here. Each −0 went into the copy as
  // the text NEGATIVE_ZERO, put back as -0 once written; a value whose own text holds NEGATIVE_ZERO anywhere is
  // written by the writer's own code instead, so a string of the file's can never be taken for a −0.
  return seen.marked ? write(value, "") : JSON.stringify(copy, null, 2).replaceAll(MARKED, "-0");
}

/** `value` as writeJson writes it, by the writer's own code alone (writeJson's path for text holding NEGATIVE_ZERO; tests compare the two). */
export function ownText(value: unknown, root = "value"): string {
  checkedCopy(value, root, { marked: false });
  return write(value, "");
}

/** What stands for a −0 in the copy JSON.stringify writes (never in a file: any text holding it is written the slow way). */
export const NEGATIVE_ZERO = "\u0000-0 (negative zero)\u0000";
const MARKED = JSON.stringify(NEGATIVE_ZERO);

interface Seen {
  /** Some text in the value (a string or a key) holds NEGATIVE_ZERO. */
  marked: boolean;
}

/** A checked copy of `value`, each object's keys sorted and each −0 as NEGATIVE_ZERO; notes in `seen` text holding NEGATIVE_ZERO. */
function checkedCopy(value: unknown, root: string, seen: Seen): unknown {
  // The path to the value being looked at, as keys and indices; joined only for a refusal's message.
  const at: (string | number)[] = [];
  const where = () => root + at.map((k) => (typeof k === "number" ? `[${k}]` : `.${k}`)).join("");
  const copy = (x: unknown): unknown => {
    if (x === null || typeof x === "boolean") return x;
    if (typeof x === "string") {
      if (x.includes(NEGATIVE_ZERO)) seen.marked = true;
      return x;
    }
    if (typeof x === "number") {
      if (!Number.isFinite(x)) throw new Error(`can't save: ${where()} is ${x}, not a number a file can hold`);
      return Object.is(x, -0) ? NEGATIVE_ZERO : x;
    }
    if (typeof x !== "object") throw new Error(`can't save: ${where()} is ${x === undefined ? "missing (undefined)" : `a ${typeof x}`}, not something a file can hold`);
    if (Array.isArray(x)) {
      if (!plainArray(x)) throw new Error(`can't save: ${where()} is not a plain list`);
      const list = new Array<unknown>(x.length);
      for (let i = 0; i < x.length; i++) {
        at.push(i);
        list[i] = copy(x[i]);
        at.pop();
      }
      return list;
    }
    if (!plain(x)) throw new Error(`can't save: ${where()} is a ${x.constructor?.name ?? "special object"}, not a plain object a file can hold`);
    const obj = x as Record<string, unknown>;
    const entries: [string, unknown][] = [];
    for (const key of Object.keys(obj).sort()) {
      const v = obj[key];
      if (v === undefined) continue;
      if (key.includes(NEGATIVE_ZERO)) seen.marked = true;
      at.push(key);
      entries.push([key, copy(v)]);
      at.pop();
    }
    // fromEntries defines each key, so a "__proto__" key stays a key.
    return Object.fromEntries(entries);
  };
  return copy(value);
}

/** Checked `x` (checkedCopy accepted it) as text at this indent, by the writer's own code. */
function write(x: unknown, indent: string): string {
  if (typeof x === "string") return JSON.stringify(x);
  if (typeof x === "number") return numberText(x);
  if (typeof x !== "object" || x === null) return String(x); // null, true, false
  const inner = `${indent}  `;
  if (Array.isArray(x)) return x.length === 0 ? "[]" : `[\n${x.map((v) => inner + write(v, inner)).join(",\n")}\n${indent}]`;
  const obj = x as Record<string, unknown>;
  const lines = writeOrder(Object.keys(obj))
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${inner}${JSON.stringify(k)}: ${write(obj[k], inner)}`);
  return lines.length === 0 ? "{}" : `{\n${lines.join(",\n")}\n${indent}}`;
}

const plainArray = (x: unknown[]): boolean => Object.getPrototypeOf(x) === Array.prototype;

/** The key a duplicate-key check found twice, and where: the path of the object holding it and the line of its second use (from 1). */
export interface DuplicateKey {
  key: string;
  path: string;
  line: number;
}

interface Frame {
  /** Keys seen so far, for an object; null for a list. */
  keys: Set<string> | null;
  /** The next string in this object is a key. */
  wantKey: boolean;
  /** This value's place in its parent: the key, or the index in a list ("project" for the outermost). */
  at: string | number;
  /** The index of the next value, for a list. */
  index: number;
}

/**
 * The first key used twice in one object of `text`, or null when there is none.
 * `text` must already be valid JSON (JSON.parse accepted it): this only reads
 * its structure, so it never needs to judge text JSON.parse would refuse. Two
 * keys are equal when they mean the same text ("a" and "a" are equal).
 */
export function findDuplicateKey(text: string): DuplicateKey | null {
  const stack: Frame[] = [];
  let pending: string | number = "";
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x22 /* " */) {
      let j = i + 1;
      let escaped = false;
      for (;;) {
        const d = text.charCodeAt(j);
        if (d === 0x22) break;
        if (d === 0x5c /* \ */) {
          escaped = true;
          j++;
        }
        j++;
      }
      const top = stack[stack.length - 1];
      // Only an object's frame ever wants a key (a list's starts and stays false).
      if (top !== undefined && top.wantKey) {
        const key = escaped ? (JSON.parse(text.slice(i, j + 1)) as string) : text.slice(i + 1, j);
        if (top.keys!.has(key)) return { key, path: pathOf(stack), line: lineOf(text, i) };
        top.keys!.add(key);
        top.wantKey = false;
        pending = key;
      }
      i = j;
    } else if (c === 0x7b /* { */ || c === 0x5b /* [ */) {
      const top = stack[stack.length - 1];
      const at = top === undefined ? "project" : top.keys === null ? top.index : pending;
      stack.push({ keys: c === 0x7b ? new Set() : null, wantKey: c === 0x7b, at, index: 0 });
    } else if (c === 0x7d /* } */ || c === 0x5d /* ] */) {
      stack.pop();
    } else if (c === 0x2c /* , */) {
      const top = stack[stack.length - 1];
      if (top.keys === null) top.index++;
      else top.wantKey = true;
    }
  }
  return null;
}

function pathOf(stack: readonly Frame[]): string {
  let path = String(stack[0].at);
  for (const f of stack.slice(1)) path += typeof f.at === "number" ? `[${f.at}]` : `.${f.at.length > QUOTE_LIMIT ? `${f.at.slice(0, QUOTE_LIMIT)}…` : f.at}`;
  return path;
}

function lineOf(text: string, at: number): number {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < at; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

/**
 * How many keys `text` (valid JSON) writes: each string followed by ":" once whitespace is skipped. Strings are found
 * with indexOf, so this is several times quicker than findDuplicateKey's walk; equal keys are not told apart.
 */
export function countKeyTokens(text: string): number {
  let keys = 0;
  for (let i = text.indexOf('"'); i !== -1; i = text.indexOf('"', i)) {
    // The closing quote: the next one with an even number of backslashes before it.
    let j = text.indexOf('"', i + 1);
    for (;;) {
      let b = 0;
      while (text.charCodeAt(j - 1 - b) === 0x5c) b++;
      if (b % 2 === 0) break;
      j = text.indexOf('"', j + 1);
    }
    let c = j + 1;
    for (let d = text.charCodeAt(c); d === 0x20 || d === 0x0a || d === 0x0d || d === 0x09; d = text.charCodeAt(++c));
    if (text.charCodeAt(c) === 0x3a /* : */) keys++;
    i = j + 1;
  }
  return keys;
}

/** How many keys the objects of a parsed value hold in all (an object JSON.parse made from two equal keys holds one). */
export function countKeys(data: unknown): number {
  let keys = 0;
  const stack: unknown[] = [data];
  while (stack.length) {
    const x = stack.pop();
    if (typeof x !== "object" || x === null) continue;
    if (Array.isArray(x)) for (const v of x) stack.push(v);
    else {
      const own = Object.keys(x);
      keys += own.length;
      for (const k of own) stack.push((x as Record<string, unknown>)[k]);
    }
  }
  return keys;
}

/** The refusal message for a duplicate key, after "not a SpindleLabs project: ". */
export function duplicateKeyMessage(d: DuplicateKey): string {
  return `the key ${quote(d.key)} appears twice in ${d.path} (line ${d.line}), so it is unclear which value the file means`;
}
