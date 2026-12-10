// What a click on a browser row does with the keys held (SL #524 item 3, as Fusion does; Ben, 2026-12-10, as a file
// list does): a plain click selects only that row; Ctrl (Cmd on a Mac) adds the row or takes it out; Shift adds the
// row and every row between it and the last row clicked. Used by the browser's rows (workspace.ts, select-all.ts).

/** The keys held with a click. */
export interface ClickKeys {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** "only": select just the row; "toggle": add it or take it out; "range": add it and the rows between it and the last row clicked. */
export type ClickKind = "only" | "toggle" | "range";

/** What a click with these keys does. Shift wins over Ctrl or Cmd held with it, so Ctrl+Shift adds a range too. */
export const clickKind = (e: ClickKeys): ClickKind => (e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "only");
