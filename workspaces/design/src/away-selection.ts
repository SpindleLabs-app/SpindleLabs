// What Design's own presses pick while another workspace is on screen (private bug-reports #120). A press made just before
// Design was left has its turn once the work before it is done, which can be after. The selection is the whole app's, so a
// body picked then would take the place of what the person has just picked in LaserLab: it is kept here, where Design's
// later presses find it, and becomes the selection when Design is back.

import type { GeometryReference, Selection } from "@fission/core";

export interface AwaySelection extends Omit<Selection, "onChange"> {
  /** Design is left: what the app has selected now is what nobody has changed since (`landUntouched`). */
  leave(): void;
  /** What was picked while away, if anything was, becomes the app's selection: Design is back. */
  land(): void;
  /** The same for an Undo that mounts Design afresh while it is away, unless another workspace has picked something since. */
  landUntouched(): void;
}

const same = (a: GeometryReference) => (b: GeometryReference) => a.kind === b.kind && a.id === b.id;

/** The selection as Design reads and changes it: the app's own while `shown()`, and its own copy of it once changed while not. */
export function awaySelection(shared: Selection, shown: () => boolean): AwaySelection {
  let away: readonly GeometryReference[] | null = null;
  let left: readonly GeometryReference[] | null = null; // the app's list itself: a change of selection makes a new one
  const api: AwaySelection = {
    get items() {
      return away ?? shared.items;
    },
    set(items) {
      if (shown()) shared.set(items);
      else away = items.filter((r, i) => items.findIndex(same(r)) === i);
    },
    toggle(item) {
      if (shown()) return shared.toggle(item);
      api.set(api.items.some(same(item)) ? api.items.filter((r) => !same(item)(r)) : [...api.items, item]);
    },
    clear() {
      api.set([]);
    },
    leave() {
      left = shared.items;
    },
    landUntouched() {
      if (left === shared.items) api.land();
    },
    land() {
      if (away === null) return;
      const items = away;
      away = null;
      shared.set(items);
    },
  };
  return api;
}
