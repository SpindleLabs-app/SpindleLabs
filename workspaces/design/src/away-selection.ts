// What Design's own presses pick while another workspace is on screen (private bug-reports #120). A press made just before
// Design was left has its turn once the work before it is done, which can be after. The selection is the whole app's, so a
// body picked then would take the place of what the person has just picked in LaserLab: it is kept here, where Design's
// later presses find it, and becomes the selection when Design is back.

import type { GeometryReference, Selection } from "@fission/core";

export interface AwaySelection extends Omit<Selection, "onChange"> {
  /** What was picked while away, if anything was, becomes the app's selection: on coming back, or as Design is put away. */
  land(): void;
}

const same = (a: GeometryReference) => (b: GeometryReference) => a.kind === b.kind && a.id === b.id;

/** The selection as Design reads and changes it: the app's own while `shown()`, and its own copy of it once changed while not. */
export function awaySelection(shared: Selection, shown: () => boolean): AwaySelection {
  let away: readonly GeometryReference[] | null = null;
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
    land() {
      if (away === null) return;
      const items = away;
      away = null;
      shared.set(items);
    },
  };
  return api;
}
