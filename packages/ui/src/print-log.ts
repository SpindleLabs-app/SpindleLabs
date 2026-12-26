// The print log (account features 5): File ▾ > Print log…, a line for each print file saved from Slice for printing,
// newest first, with when it was saved, the slicer's choices, the weight and time, and what the person says about
// it: Printed well or Failed (what went wrong, from a short list, and a note), or nothing said yet. Delete asks in the
// row. The log itself is @fission/print print-log.ts; the app (apps/fission src/print-log.ts) hands this dialog its
// parts and fills `account` (the box that keeps the log in the account) when signed in. Styles: styles/print-log.css.

import { dialogButton, dialogShell } from "./dialog-shell.ts";
import { iconSvg } from "./icons.ts";
import { savedWhen } from "./project-list.ts";

export type PrintLogResult = "waiting" | "well" | "failed";

/** One print as the dialog shows it. */
export interface PrintLogRow {
  id: string;
  name: string;
  madeAt: Date;
  settings: string;
  grams: number | null;
  minutes: number | null;
  result: PrintLogResult;
  problem: string | null;
  note: string;
}

export interface PrintLogParts {
  /** The prints, newest made first. */
  list(): PrintLogRow[];
  /** The counts in words ("4 prints: 2 printed well…"). */
  summary(): string;
  /** The words about prints kept here but not shown ("" for none). */
  others?(): string;
  /** What can go wrong, in the list's order. */
  problems: readonly { id: string; words: string }[];
  /** Changes print `id`; false when it couldn't be kept (storage full or blocked), which the dialog says. */
  change(id: string, change: { result?: PrintLogResult; problem?: string | null; note?: string }): boolean;
  /** Deletes print `id`; false when it couldn't be. */
  remove(id: string): boolean;
  /** The longest note, in characters. */
  noteMax: number;
  now?: () => Date;
}

export interface PrintLogDialog {
  show(): void;
  /** Draws the prints again (another tab or device changed them), keeping a note being typed. */
  refresh(): void;
  /** Keeps a note being typed now, as leaving it would. */
  keepNote(): void;
  /** Draws the prints again at once, whatever is being typed (someone else signed in: call `keepNote` first). */
  redraw(): void;
  close(): void;
  readonly open: boolean;
  readonly element: HTMLDialogElement;
  /** The account's line at the top, filled by the app (empty when signed out). */
  readonly account: HTMLElement;
}

export const PRINT_LOG_TITLE = "Print log";
export const PRINT_LOG_NOTE = "Each print file you save from Slice for printing is added here. Say how each one printed, so you can see what worked next time.";
export const NO_PRINTS = "No prints yet. Each time you save a print file from Slice for printing, it is added here.";
export const PRINT_NOT_KEPT = "That change couldn't be kept: this browser's storage is full or blocked.";
export const RESULT_WORDS: Readonly<Record<PrintLogResult, string>> = { waiting: "Not said", well: "Printed well", failed: "Failed" };
/** A note is kept this long after the last key, so closing or reloading the page while still in it loses nothing. */
export const NOTE_KEPT_AFTER_MS = 500;
export const removePrintQuestion = (name: string) => `Delete this print of “${name}” from the log? This can't be undone.`;

/** The weight and time in words: "About 12.3 g, 1 h 21 min", or "" when the slicer gave neither. */
export function amountWords(grams: number | null, minutes: number | null): string {
  const parts: string[] = [];
  if (grams !== null) parts.push(`${grams < 0.1 ? "under 0.1" : grams.toFixed(1).replace(/\.0$/, "")} g`);
  if (minutes !== null) parts.push(minutes < 1 ? "under a minute" : minutes < 60 ? `${minutes} min` : minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
  return parts.length ? `About ${parts.join(", ")}` : "";
}

/** The pop-up, appended to `doc`'s body (id `print-log`). */
export function printLogDialog(doc: Document, parts: PrintLogParts): PrintLogDialog {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}) => Object.assign(doc.createElement(tag), props);
  const shell = dialogShell(doc, { id: "print-log", title: PRINT_LOG_TITLE, className: "print-log" });
  const { dialog, close } = shell;
  const note = el("p", { className: "print-log-note dialog-shell-note", textContent: PRINT_LOG_NOTE });
  const account = el("div", { id: "print-log-account", className: "print-log-account" });
  const summary = el("p", { id: "print-log-summary", className: "print-log-summary" });
  const status = el("p", { id: "print-log-status", className: "print-log-status" });
  status.setAttribute("role", "status");
  const others = el("p", { id: "print-log-not-shown", className: "print-log-note dialog-shell-note" });
  const items = el("ul", { id: "print-log-items", className: "print-log-items" });
  shell.body.append(note, account, summary, status, items, others);
  const now = () => (parts.now ?? (() => new Date()))();
  const say = (words: string, bad = false) => {
    status.textContent = words;
    status.classList.toggle("bad", bad);
  };
  const kept = (ok: boolean) => (ok ? say("") : say(PRINT_NOT_KEPT, true));
  /** A redraw asked while a note is being typed waits until it is left, so the typing is never lost. */
  let waiting = false;
  /** Keeps the note being typed (null when none waits), and the timer that calls it. */
  let unkept: (() => void) | null = null;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  function keepNote(): void {
    clearTimeout(noteTimer);
    const keep = unkept;
    unkept = null;
    keep?.();
  }

  function fill(): void {
    const rows = parts.list();
    note.hidden = rows.length === 0; // the one sentence under it says how a first one gets here
    summary.textContent = rows.length ? parts.summary() : NO_PRINTS;
    items.replaceChildren(...rows.map(rowFor));
    others.textContent = parts.others?.() ?? "";
    others.hidden = others.textContent === "";
  }

  function rowFor(row: PrintLogRow): HTMLLIElement {
    const li = el("li", { className: "print-log-item" });
    li.dataset.id = row.id;
    li.dataset.result = row.result;
    const words = el("div", { className: "print-log-words" });
    words.append(el("span", { className: "print-log-name", textContent: row.name }), el("span", { className: "print-log-when", textContent: savedWhen(row.madeAt, now()) }));
    if (row.settings) words.append(el("span", { className: "print-log-settings", textContent: row.settings }));
    const amount = amountWords(row.grams, row.minutes);
    if (amount) words.append(el("span", { className: "print-log-amount", textContent: amount }));
    const choice = el("div", { className: "print-log-results" });
    choice.setAttribute("role", "group");
    choice.setAttribute("aria-label", `How “${row.name}” printed`);
    for (const r of ["well", "failed", "waiting"] as const) {
      const b = dialogButton(doc, RESULT_WORDS[r]);
      b.classList.add("print-log-result", `print-log-${r}`);
      b.setAttribute("aria-pressed", String(row.result === r));
      b.addEventListener("click", () => {
        if (row.result === r) return;
        kept(parts.change(row.id, { result: r }));
        fill();
        dialog.querySelector<HTMLButtonElement>(`.print-log-item[data-id="${row.id}"] .print-log-${r}`)?.focus();
      });
      choice.append(b);
    }
    const more = el("div", { className: "print-log-more" });
    if (row.result === "failed") {
      const problemLabel: HTMLLabelElement = doc.createElement("label");
      problemLabel.className = "print-log-field";
      const problem: HTMLSelectElement = doc.createElement("select");
      problem.className = "print-log-problem";
      const option = (value: string, words: string) => {
        const o: HTMLOptionElement = doc.createElement("option");
        o.value = value;
        o.textContent = words;
        return o;
      };
      problem.append(option("", "Choose what happened"), ...parts.problems.map((p) => option(p.id, p.words)));
      problem.value = row.problem ?? "";
      problem.addEventListener("change", () => kept(parts.change(row.id, { problem: problem.value || null })));
      problemLabel.append(el("span", { className: "print-log-field-name", textContent: "What went wrong" }), problem);
      more.append(problemLabel);
    }
    const noteLabel: HTMLLabelElement = doc.createElement("label");
    noteLabel.className = "print-log-field print-log-note-field";
    const noteBox: HTMLTextAreaElement = doc.createElement("textarea");
    Object.assign(noteBox, { className: "print-log-note-box", rows: 1, maxLength: parts.noteMax, value: row.note, placeholder: row.result === "failed" ? "What you'd change next time" : "Anything to remember" });
    noteBox.addEventListener("input", () => {
      unkept = () => kept(parts.change(row.id, { note: noteBox.value }));
      clearTimeout(noteTimer);
      noteTimer = setTimeout(keepNote, NOTE_KEPT_AFTER_MS);
    });
    noteBox.addEventListener("change", () => {
      unkept = () => kept(parts.change(row.id, { note: noteBox.value }));
      keepNote();
    });
    noteLabel.append(el("span", { className: "print-log-field-name", textContent: "Note" }), noteBox);
    more.append(noteLabel);
    const del = dialogButton(doc, "");
    del.classList.add("print-log-delete");
    del.title = `Delete this print of “${row.name}” from the log (asks first)`;
    del.setAttribute("aria-label", `Delete “${row.name}”`);
    del.append(iconSvg(doc, "delete", 18));
    const plain = () => li.replaceChildren(words, del, choice, more);
    /** The question takes the row's place; what is typed in the note's box stays in it for Keep it. */
    const asking = () => {
      const q = el("p", { className: "print-log-question", textContent: removePrintQuestion(row.name) });
      const answers = el("div", { className: "print-log-actions" });
      const no = dialogButton(doc, "Keep it");
      no.classList.add("print-log-keep");
      const sure = dialogButton(doc, "Delete", "danger");
      sure.classList.add("print-log-delete-sure");
      no.addEventListener("click", () => (plain(), del.focus()));
      sure.addEventListener("click", () => {
        clearTimeout(noteTimer);
        unkept = null; // a note typed on a print now deleted
        kept(parts.remove(row.id));
        fill();
        close.focus();
      });
      answers.append(no, sure);
      li.replaceChildren(q, answers);
      no.focus();
    };
    del.addEventListener("click", asking);
    plain();
    return li;
  }

  /** Whether a note in the list is being typed in. */
  const typing = () => {
    const a = doc.activeElement;
    return !!a && items.contains(a) && a.tagName === "TEXTAREA";
  };
  dialog.addEventListener("focusout", () => {
    // After the change event, so a note left is kept before the redraw reads it.
    if (waiting) setTimeout(() => {
      if (!waiting || typing()) return;
      waiting = false;
      fill();
    });
  });
  dialog.addEventListener("close", keepNote);
  doc.defaultView?.addEventListener("pagehide", keepNote);
  return {
    show() {
      say("");
      fill();
      shell.show();
    },
    refresh() {
      if (!dialog.open) return;
      if (typing()) {
        waiting = true;
        return;
      }
      fill();
    },
    keepNote,
    redraw() {
      waiting = false;
      if (dialog.open) fill();
    },
    close: () => shell.finish(),
    get open() {
      return dialog.open;
    },
    element: dialog,
    account,
  };
}
