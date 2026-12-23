// File ▾ > Print log… (account features 5): @fission/ui's dialog over @fission/print's log in this browser's storage.
// Works with no account and offline. The account code (src/print-log-sync.ts, in the account chunk) fills the
// dialog's account line and calls `refresh` when prints arrive from another device; a print saved from Slice for
// printing (PRINT_LOGGED_EVENT) and another tab's change (the storage event) redraw it too.

import { changePrint, printsFor, PRINT_LOG_KEY, PRINT_LOG_LIMITS, PRINT_LOGGED_EVENT, PROBLEMS, readLog, removePrint, summaryWords, type ProblemId } from "@fission/print";
import { printLogDialog, type PrintLogDialog } from "@fission/ui";

export interface PrintLogView {
  show(): void;
  refresh(): void;
  readonly dialog: PrintLogDialog;
  /** Whose prints it shows besides those of no account: the account signed in here, or null (as it starts). */
  setPerson(user: string | null): void;
  /** Called after every change made in the dialog (the account's sync sends it a few seconds later). */
  onChange(listener: () => void): void;
}

/** The store, or null where storage is blocked. */
function storageOf(win: Window): Storage | null {
  try {
    return win.localStorage;
  } catch {
    return null;
  }
}

/** The words about the `n` prints of accounts not signed in here (someone else's, when a person is), or "". */
export function othersWords(n: number, signedIn: boolean): string {
  if (n === 0) return "";
  const prints = n === 1 ? "1 print" : `${n} prints`;
  return signedIn ? `${prints} made here with another account ${n === 1 ? "is" : "are"} kept for that account and not shown.` : `${prints} made here while signed in ${n === 1 ? "is" : "are"} not shown. Sign in to see ${n === 1 ? "it" : "them"}.`;
}

let started: PrintLogView | null = null;
/** The print log started on this page (the account's code reaches it here), or null before main.ts starts it. */
export const currentPrintLog = (): PrintLogView | null => started;

export function startPrintLog(doc: Document): PrintLogView {
  const win = doc.defaultView!;
  const store = storageOf(win);
  const listeners: (() => void)[] = [];
  const changed = <T>(ok: T): T => {
    if (ok) for (const l of listeners) l();
    return ok;
  };
  let person: string | null = null;
  const theirs = () => printsFor(readLog(store).prints, person);
  const dialog = printLogDialog(doc, {
    list: () => theirs().shown.map((p) => ({ ...p, madeAt: new Date(p.madeAt) })),
    summary: () => summaryWords(theirs().shown),
    others: () => othersWords(theirs().others, person !== null),
    problems: PROBLEMS,
    change: (id, change) => changed(changePrint(store, id, { ...change, problem: change.problem as ProblemId | null | undefined }, new Date(), person) !== null),
    remove: (id) => changed(removePrint(store, id, person)),
    noteMax: PRINT_LOG_LIMITS.note,
  });
  doc.addEventListener(PRINT_LOGGED_EVENT, () => dialog.refresh());
  win.addEventListener("storage", (e) => {
    if (e.key === PRINT_LOG_KEY || e.key === null) dialog.refresh();
  });
  started = {
    show: () => dialog.show(),
    refresh: () => dialog.refresh(),
    dialog,
    setPerson(user) {
      if (user === person) return;
      dialog.keepNote(); // a note still being typed is the person's before
      person = user;
      dialog.redraw();
    },
    onChange: (l) => void listeners.push(l),
  };
  return started;
}
