// The pieces an item goes on working on since a body it works on came apart
// (bug-reports #75 M2-6). An edit to an earlier item can cut a body in two:
// one piece keeps the body's id, the other is a new body. A Mirror, a Copy, a
// Pattern, a Combine or an extrude's Cut that was given the whole body then
// worked on one half without a word. Now the rebuild gives such an item
// the new piece too, as a Move takes it (rebuild.ts `moveBodies`), and the
// item keeps it as a `splits` entry: the piece and the body it came off.
// - Kept beside the bodies picked, never among them: a piece picked by hand
//   that is gone is a failure, one that came off a body and is part of it
//   again is not, nor is the item that split it an input of this one.
// - A piece the design had numbered already when the item was made is left
//   alone, as it is by a Move: it was there to be picked.
// Here are the entry, its rules and its check; rebuild.ts finds the pieces.

import type { Feature, SplitParameter } from "@fission/core";

/** A piece (`piece`, a body id) that came off body `of`: one the item was given, or an earlier entry's piece. */
export type Split = SplitParameter[number];

/** The pieces item `f` keeps beside the bodies it was given, in the order it took them. */
export const splitsOf = (f: Feature): readonly Split[] => (Array.isArray(f.intent.parameters.splits) ? (f.intent.parameters.splits as unknown as readonly Split[]) : []);

/** Those of `splits` that came off `held`, straight or through one another. */
export function splitsFrom(splits: readonly Split[], held: readonly string[]): Split[] {
  const from = new Set(held);
  return splits.filter((s) => from.has(s.of) && !held.includes(s.piece) && from.add(s.piece));
}

/** `held` with the pieces item `f` keeps that came off them. */
export const withSplits = (f: Feature, held: readonly string[]): string[] => [...held, ...splitsFrom(splitsOf(f), held).map((s) => s.piece)];

/** An item's parameters with these splits: none leaves the parameter out. */
export function splitParameters(parameters: Feature["intent"]["parameters"], splits: readonly Split[]): Feature["intent"]["parameters"] {
  const { splits: _, ...rest } = parameters;
  return splits.length === 0 ? rest : { ...rest, splits: splits.map((s) => ({ piece: s.piece, of: s.of })) };
}

/**
 * The bodies picked in a panel, which lists the pieces an item keeps with
 * the bodies it was given, told apart again: a piece still picked with the
 * body it came off stays a piece, one without it is a body picked.
 */
export function pickedApart(splits: readonly Split[], picked: readonly string[]): { bodies: string[]; splits: Split[] } {
  const pieces = new Set(splits.map((s) => s.piece));
  const kept = splitsFrom(
    splits.filter((s) => picked.includes(s.piece)),
    picked.filter((b) => !pieces.has(b)),
  );
  const stay = new Set(kept.map((s) => s.piece));
  return { bodies: picked.filter((b) => !stay.has(b)), splits: kept };
}

/**
 * Why `splits` can't be an item's, given the bodies `held` it was given, in
 * words after its name, or null: a list of one entry or more, each a body
 * id `isBody` takes (made before the item, or by one deleted since) that
 * came off a body the item has by then, no piece twice or given too. A
 * piece no item makes now is no fault: its body is whole again.
 */
export function splitsProblem(splits: unknown, held: readonly unknown[], isBody: (id: string) => boolean): string | null {
  if (!Array.isArray(splits) || splits.length === 0) return "splits are not a list of pieces (left out when it has none)";
  const has = new Set<unknown>(held);
  for (const s of splits as unknown[]) {
    if (typeof s !== "object" || s === null || Object.keys(s).sort().join() !== "of,piece") return "splits hold something that is not a piece and the body it came off";
    const { piece, of } = s as Record<string, unknown>;
    const said = typeof piece === "string" ? JSON.stringify(piece) : "something";
    if (typeof piece !== "string" || !isBody(piece)) return `splits name ${said}, which is not a body made before it in the timeline`;
    if (!has.has(of)) return `splits have ${said} off a body it doesn't work on`;
    if (has.has(piece)) return `splits name ${said}, which it has already`;
    has.add(piece);
  }
  return null;
}
