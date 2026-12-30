// The one frame every pop-up shares (Ben, 2026-12-26: they had six widths, four corners and four looks of main button).
// A head with the title and Close, one scrolling body, and a foot only when there is something to do. Two sizes: a
// "question" (420 px; on a phone it rises from the bottom edge, by the thumb) and a "page" (560 px; on a phone it fills
// the screen), or "wide" (860 px, else as a page), for one with its sections listed at its left. A question with a box to type in sits near the top instead, clear of a phone's keyboard.
// It also owns how a pop-up closes: Close, Escape, and a press on the dimmed page (backdrop.ts). Keys pressed in it stay
// in it, so no tool runs behind it. What goes in it, and its styles, are its feature's own.
// Styles: src/styles/dialog-shell.css.
import { closeOnBackdrop } from "./backdrop.ts";
import { arrowKeys, focusQuietly } from "./key-focus.ts";

/** How big a pop-up is, and where a phone puts it. */
export type DialogSize = "question" | "typed-question" | "page" | "wide";

export interface DialogShellParts {
  /** The dialog's id; its title's is `<id>-title` and its Close's `<id>-close`. */
  id: string;
  title: string;
  /** The feature's own class or classes, for its styles. */
  className?: string;
  /** "page" when not given. */
  size?: DialogSize;
  /** Where it is put: the page's body when not given; a workspace's own slot, so it goes when the workspace does. */
  into?: HTMLElement;
  /** What Close, Escape and a press on the page round it do; closing the dialog when not given. */
  leave?: () => void;
}

export interface DialogShell {
  readonly dialog: HTMLDialogElement;
  readonly head: HTMLElement;
  /** The h2. */
  readonly title: HTMLHeadingElement;
  readonly close: HTMLButtonElement;
  readonly body: HTMLElement;
  /** The row of buttons under the body: Cancel first, the main one last. Out of sight while it is empty. */
  readonly foot: HTMLElement;
  /** Opens it (again is harmless) with the focus on `focus`, or on Close. */
  show(focus?: HTMLElement | null): void;
  /** Closes it, saying nothing to `leave`. */
  finish(): void;
  readonly open: boolean;
}

export type DialogButtonLook = "plain" | "main" | "danger";

/** A button in the frame's look; at most one "main" in a pop-up. */
export function dialogButton(doc: Document, words: string, look: DialogButtonLook = "plain", id = ""): HTMLButtonElement {
  const b = doc.createElement("button");
  b.type = "button";
  b.textContent = words;
  dialogButtonLook(b, look);
  if (id) b.id = id;
  return b;
}

/** Puts the frame's look on a button made elsewhere, or changes it. */
export function dialogButtonLook(b: HTMLElement, look: DialogButtonLook): void {
  b.classList.add("dialog-shell-button");
  b.classList.toggle("dialog-shell-main", look === "main");
  b.classList.toggle("dialog-shell-danger", look === "danger");
}

/** The pop-up, closed, in `into` or `doc`'s body. */
export function dialogShell(doc: Document, parts: DialogShellParts): DialogShell {
  const dialog = doc.createElement("dialog");
  dialog.id = parts.id;
  dialog.className = `dialog-shell${parts.className ? ` ${parts.className}` : ""}`;
  dialog.dataset.size = parts.size ?? "page";
  const head = doc.createElement("header");
  head.className = "dialog-shell-head";
  const title = doc.createElement("h2");
  title.id = `${parts.id}-title`;
  title.textContent = parts.title;
  dialog.setAttribute("aria-labelledby", title.id);
  const close = dialogButton(doc, "Close", "plain", `${parts.id}-close`);
  close.classList.add("dialog-shell-close");
  head.append(title, close);
  const body = doc.createElement("div");
  body.className = "dialog-shell-body";
  const foot = doc.createElement("div");
  foot.className = "dialog-shell-foot";
  dialog.append(head, body, foot);
  (parts.into ?? doc.body).append(dialog);

  const finish = () => {
    if (dialog.open) dialog.close();
  };
  const leave = parts.leave ?? finish;
  close.addEventListener("click", () => leave());
  dialog.addEventListener("cancel", (e) => {
    if (e.target !== dialog) return; // a file box's own cancel, on its way up
    e.preventDefault();
    leave();
  });
  closeOnBackdrop(dialog, () => leave());
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.preventDefault(); // else the browser's cancel follows, and `leave` runs twice
      leave();
    }
    if (!e.defaultPrevented) arrowKeys(e); // along a row of choices
    // The app's shortcuts listen on the document: none hears a key pressed here, but for Ctrl+S, Ctrl+O and Ctrl+D, which
    // the app runs nothing for over a dialog and keeps from the browser's own boxes (Save page, Open, Bookmark).
    if (!((e.ctrlKey || e.metaKey) && ["s", "o", "d"].includes(e.key.toLowerCase()))) e.stopPropagation();
  });

  return {
    dialog,
    head,
    title,
    close,
    body,
    foot,
    show(focus) {
      const from = doc.activeElement; // before the browser moves it
      if (dialog.open) {
        (focus ?? close).focus();
      } else {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
        body.scrollTop = 0;
        focusQuietly(dialog, focus ?? close, from);
      }
    },
    finish,
    get open() {
      return dialog.open;
    },
  };
}
