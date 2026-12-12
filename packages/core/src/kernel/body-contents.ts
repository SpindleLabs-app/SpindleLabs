// What each body the kernel client hands out is made of, as a number (the demo tour's early stress test, 2026-12-11): two
// handles get the same number only when the kernel made their bodies by the very same calls, with the very same values,
// from bodies that have the same number in turn. The kernel answers the same call on the same body with the same body
// (its calls are pure, and its own tests hold it to that), so the same number means the same body, down to the last bit,
// whatever its handle; a rebuild of the same design (TestLab's Run builds the design afresh, on its own body store) gets
// the same numbers. Anything less than the same calls with the same values (a moved sketch, another order of tools, a
// size one bit apart, 0 for -0) gets a new number, and a body made by a call this file doesn't follow gets none.

/**
 * `value` written out so that two values give the same words only when they are the same: numbers as JavaScript
 * writes them back exactly (the shortest form that reads as that very double), -0, NaN and the infinities by name;
 * every key of an object, in sorted order (the order a spec was written in doesn't change the body), and a key that
 * is there but undefined told apart from one that isn't there; typed arrays by their type and every element.
 */
export function exactWords(value: unknown): string {
  if (value === undefined) return "u";
  if (value === null) return "n";
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "t" : "f";
  if (typeof value === "bigint") return `${value}n`;
  if (ArrayBuffer.isView(value)) return `${value.constructor.name}[${Array.from(value as unknown as ArrayLike<number>, exactWords).join(",")}]`;
  if (Array.isArray(value)) return `[${value.map(exactWords).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${exactWords((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  // A function or a symbol is never in a call to the kernel (it can't be sent to the worker): nothing equals it.
  throw new Error(`a ${typeof value} can't be written exactly`);
}

/** One recipe: its number, how many hold it (handles, later recipes made from it, kept answers), and the numbers it was made from. */
interface Recipe {
  id: number;
  holds: number;
  from: readonly number[];
  words: string;
}

/**
 * The body contents of the client's handles. A number lives while anything holds it (a live handle, a recipe made from
 * it, an answer kept for it); once nothing does it goes, and a body made the same way later gets a new number (so the
 * only cost is a miss). Numbers are never used twice, so a recipe that names a number names that one body.
 */
export class BodyContents {
  private byWords = new Map<string, Recipe>();
  private byId = new Map<number, Recipe>();
  private ofHandle = new Map<number, number>();
  private next = 1;

  /** Handle `handle`'s content number, if this file followed how its body was made. */
  of(handle: number): number | undefined {
    return this.ofHandle.get(handle);
  }

  /**
   * Notes that handle `handle` holds the body made by call `op` with `values` (everything the call was sent but the
   * bodies), from the bodies `from` (handles), `piece` being which body of the answer it is (a boolean's or a shell's
   * results). A handle from a body this file doesn't know gets no number.
   */
  made(handle: number, op: string, from: readonly number[], values: readonly unknown[], piece = 0): void {
    const ids = from.map((h) => this.ofHandle.get(h));
    if (ids.some((id) => id === undefined)) return;
    const words = `${op}(${ids.join(",")})#${piece}:${exactWords(values)}`;
    const before = this.ofHandle.get(handle);
    this.ofHandle.set(handle, this.hold(words, ids as number[]));
    this.release(before);
  }

  /** Handle `handle` was freed or its kernel let go: it holds its number no more. */
  forget(handle: number): void {
    const id = this.ofHandle.get(handle);
    this.ofHandle.delete(handle);
    this.release(id);
  }

  /** Holds content number `id` (an answer kept for it), so a rebuild of the same body gets the same number. */
  keep(id: number): void {
    const r = this.byId.get(id);
    if (r) r.holds++;
  }

  /** Lets go of a hold taken by `keep` (or by a handle). */
  release(id: number | undefined): void {
    const r = this.byId.get(id as number); // undefined finds none
    if (!r) return;
    r.holds--;
    if (r.holds > 0) return;
    this.byId.delete(r.id);
    this.byWords.delete(r.words);
    for (const f of r.from) this.release(f);
  }

  /** How many recipes are held: for the tests, that nothing is kept once nothing holds it. */
  get size(): number {
    return this.byId.size;
  }

  private hold(words: string, from: number[]): number {
    const known = this.byWords.get(words);
    if (known) {
      known.holds++;
      return known.id;
    }
    const r: Recipe = { id: this.next++, holds: 1, from, words };
    for (const f of from) this.byId.get(f)!.holds++;
    this.byWords.set(words, r);
    this.byId.set(r.id, r);
    return r.id;
  }
}
