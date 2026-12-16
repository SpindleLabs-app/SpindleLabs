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
  const out: string[] = [];
  // The path to the value being written, as keys and indices; joined only for a refusal's message.
  const at: (string | number)[] = [];
  const where = () => root + at.map((k) => (typeof k === "number" ? `[${k}]` : `.${k}`)).join("");
  write(value, at, where, "", out);
  return out.join("");
}

function write(x: unknown, at: (string | number)[], where: () => string, indent: string, out: string[]): void {
  if (x === null) {
    out.push("null");
    return;
  }
  switch (typeof x) {
    case "string":
      out.push(JSON.stringify(x));
      return;
    case "boolean":
      out.push(x ? "true" : "false");
      return;
    case "number":
      if (!Number.isFinite(x)) throw new Error(`can't save: ${where()} is ${x}, not a number a file can hold`);
      out.push(numberText(x));
      return;
    case "object":
      break;
    default:
      throw new Error(`can't save: ${where()} is ${typeof x === "undefined" ? "missing (undefined)" : `a ${typeof x}`}, not something a file can hold`);
  }
  const inner = `${indent}  `;
  if (Array.isArray(x)) {
    if (!plainArray(x)) throw new Error(`can't save: ${where()} is not a plain list`);
    if (x.length === 0) {
      out.push("[]");
      return;
    }
    out.push("[\n");
    for (let i = 0; i < x.length; i++) {
      if (i > 0) out.push(",\n");
      out.push(inner);
      at.push(i);
      write(x[i], at, where, inner, out);
      at.pop();
    }
    out.push(`\n${indent}]`);
    return;
  }
  if (!plain(x as object)) throw new Error(`can't save: ${where()} is a ${(x as object).constructor?.name ?? "special object"}, not a plain object a file can hold`);
  const obj = x as Record<string, unknown>;
  let first = true;
  for (const key of writeOrder(Object.keys(obj))) {
    const v = obj[key];
    if (v === undefined) continue;
    out.push(first ? "{\n" : ",\n", inner, JSON.stringify(key), ": ");
    first = false;
    at.push(key);
    write(v, at, where, inner, out);
    at.pop();
  }
  out.push(first ? "{}" : `\n${indent}}`);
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

/** The refusal message for a duplicate key, after "not a SpindleLabs project: ". */
export function duplicateKeyMessage(d: DuplicateKey): string {
  return `the key ${quote(d.key)} appears twice in ${d.path} (line ${d.line}), so it is unclear which value the file means`;
}
