// The changes one live step makes to a project, as a short list of ops over
// the parsed project text (projectToJson's JSON): set a value at a path, or
// remove an object's key. Our own small format, so it can be checked whole
// against a simple model (packages/live/test/diff.test.ts). Arrays whose
// length changes are replaced whole; arrays of the same length are compared
// item by item, so moving one sketch point sends one number.
//
// The viewer applies the ops, writes the project's text again and checks its
// SHA-256 against the step's `result` (viewer.ts), so a wrong op can never
// leave two browsers quietly different.

/** A JSON value as JSON.parse gives it. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Where a value is: object keys and array indexes, from the top of the project. */
export type Path = (string | number)[];

/** One change: put `set` at `path` (the path's parent must exist), or remove the object key at `path`. */
export type Op = { path: Path; set: Json } | { path: Path; remove: true };

const isObject = (x: unknown): x is { [key: string]: Json } => typeof x === "object" && x !== null && !Array.isArray(x);

/** True when `a` and `b` are the same JSON value (object key order ignored, as projectToJson sorts keys). */
export function jsonEqual(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => jsonEqual(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k], b[k]));
}

/**
 * The ops that turn `before` into `after`, in a fixed order (object keys sorted, removals before sets at each level),
 * so the same two projects always give the same list. Neither value is changed. Empty when they are equal.
 */
export function diffProject(before: Json, after: Json): Op[] {
  const ops: Op[] = [];
  const walk = (a: Json, b: Json, path: Path) => {
    if (isObject(a) && isObject(b)) {
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      for (const k of keys) if (!Object.hasOwn(b, k)) ops.push({ path: [...path, k], remove: true });
      for (const k of keys) {
        if (!Object.hasOwn(b, k)) continue;
        if (!Object.hasOwn(a, k)) ops.push({ path: [...path, k], set: b[k] });
        else walk(a[k], b[k], [...path, k]);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      a.forEach((v, i) => walk(v, b[i], [...path, i]));
      return;
    }
    if (!jsonEqual(a, b)) ops.push({ path, set: b });
  };
  walk(before, after, []);
  return ops;
}

/** Why an op can't be applied to this project; the viewer then asks for the whole project instead. */
export class ApplyError extends Error {}

/** Puts `value` under `key` as the object's own key, even "__proto__" (plain assignment would set the prototype). */
function put(target: { [key: string]: Json }, key: string, value: Json) {
  Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
}

/**
 * Applies `ops` in order to `root` and gives the new root (a set at the empty path replaces it). Objects and arrays
 * are changed in place. Only what diffProject writes is accepted: a path through existing own keys and in-range
 * indexes; a set on an array item replaces it; a removal only of an object key that is there. Anything else throws
 * ApplyError, and `root` may then be part-changed: the caller drops it and loads the whole project.
 */
export function applyOps(root: Json, ops: readonly Op[]): Json {
  for (const op of ops) {
    const { path } = op;
    if (path.length === 0) {
      if ("remove" in op) throw new ApplyError("can't remove the whole project");
      root = op.set;
      continue;
    }
    let parent: Json = root;
    for (let i = 0; i < path.length - 1; i++) parent = child(parent, path[i], path, i);
    const last = path[path.length - 1];
    if (Array.isArray(parent)) {
      const i = itemIndex(parent, last, path, path.length - 1);
      if ("remove" in op) throw new ApplyError(`can't remove a list item at ${where(path, path.length)}`);
      parent[i] = op.set;
    } else if (isObject(parent)) {
      if (typeof last !== "string") throw new ApplyError(`${where(path, path.length - 1)} is not a list`);
      if ("remove" in op) {
        if (!Object.hasOwn(parent, last)) throw new ApplyError(`nothing to remove at ${where(path, path.length)}`);
        delete parent[last];
      } else put(parent, last, op.set);
    } else throw new ApplyError(`${where(path, path.length - 1)} holds no values`);
  }
  return root;
}

function child(parent: Json, key: string | number, path: Path, i: number): Json {
  if (Array.isArray(parent)) return parent[itemIndex(parent, key, path, i)];
  if (isObject(parent)) {
    if (typeof key !== "string" || !Object.hasOwn(parent, key)) throw new ApplyError(`no ${String(key)} at ${where(path, i)}`);
    return parent[key];
  }
  throw new ApplyError(`${where(path, i)} holds no values`);
}

/** `key` as an index of an item `list` has, or ApplyError. */
function itemIndex(list: Json[], key: string | number, path: Path, i: number): number {
  if (!Number.isInteger(key) || (key as number) < 0 || (key as number) >= list.length) throw new ApplyError(`no item ${String(key)} at ${where(path, i)}`);
  return key as number;
}

/** The first `n` parts of a path, as the messages say it: "project.workspaces.design[3]". */
function where(path: Path, n: number): string {
  return "project" + path.slice(0, n).map((p) => (typeof p === "number" ? `[${p}]` : `.${p}`)).join("");
}
