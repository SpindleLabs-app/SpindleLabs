// My designs (account features 1): the designs kept in the signed-in person's account, newest first, each with a
// small picture, its name, the workspace it came from and when it was saved. Open brings one into this browser (the
// shell's `open`), Delete removes it from the account after asking in the row; the copy in this browser, if any,
// stays. At the top: how much of the account's space is used, and the switch that keeps designs in the account.
// The account side (apps/fission src/my-designs.ts, @fission/account designs.ts and sync.ts) does the requests; this
// file is the dialog and its words. Styles: src/styles/my-designs.css.

import { closeOnBackdrop } from "./backdrop.ts";
import { WORKSPACE_NAMES } from "@fission/core";
import { savedWhen } from "./project-list.ts";

/** What the dialog needs of a design in the account (@fission/account DesignRow). */
export interface AccountDesign {
  id: string;
  name: string;
  source: string;
  picture: string | null;
  savedAt: Date;
}

export interface DesignRowWords {
  id: string;
  name: string;
  /** The workspace's name: the tag. */
  tag: string;
  when: string;
  picture: string | null;
  /** The one open in this browser now. */
  open: boolean;
  /** Open here, and the account holds a newer one, saved on another device. */
  newer: boolean;
}

/** The workspaces' names as tags ("SliceLab"); a tag this build doesn't know shows as it is, capitalised. */
const TAGS: Readonly<Record<string, string>> = WORKSPACE_NAMES;
export const tagOf = (source: string) => TAGS[source] ?? source.replace(/^./, (c) => c.toUpperCase());

/** The rows, in the order given (the account's: newest first). Pure, so it is tested by hand. */
export function designRows(designs: readonly AccountDesign[], openRemote: string | null, now: Date, date?: (d: Date) => string, newerRemote: string | null = null): DesignRowWords[] {
  return designs.map((d) => {
    const open = d.id === openRemote;
    const newer = open && d.id === newerRemote;
    const saved = savedWhen(d.savedAt, now, date);
    return { id: d.id, name: d.name || "Untitled", tag: tagOf(d.source), when: newer ? `${saved} on another device · an older one is open now` : open ? `${saved} · open now` : saved, picture: d.picture, open, newer };
  });
}

/** Sizes as people read them: whole kB under 1 MB (at least 1 kB for anything), then MB to one decimal place. */
export function sizeWords(bytes: number): string {
  if (bytes <= 0) return "0 kB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} kB`;
  return `${(Math.floor((bytes / (1024 * 1024)) * 10) / 10).toFixed(1)} MB`;
}

/** The account's space: what is used, what the person's plan gives, and whether the designs alone are past that. */
export interface DesignSpace {
  readonly designs: number;
  readonly bytes: number;
  readonly maxDesigns: number;
  readonly maxBytes: number;
  readonly over: boolean;
}
export const OVER_SPACE = "That's more than your account has room for now, but nothing here will be deleted. You can open every design, and save it as long as it doesn't get bigger. To add designs, delete some you don't need.";

/** "3 of 200 designs · 1.2 MB of 20 MB used", and what being past it means. */
export function spaceWords(s: DesignSpace): string {
  return `${s.designs} of ${s.maxDesigns} designs · ${sizeWords(s.bytes)} of ${sizeWords(s.maxBytes)} used${s.over ? `. ${OVER_SPACE}` : ""}`;
}

export const MY_DESIGNS_TITLE = "My designs";
export const MY_DESIGNS_NOTE = "Kept in your account, so you can open them on any device you sign in on. Every project you work on in this browser is kept here as you save, unless you turn it off.";
export const NO_DESIGNS = "No designs are kept in your account yet. Projects you change in this browser appear here within a few seconds.";
export const KEEPING_OFF_NOTE = "Keeping designs in your account is off. Nothing is sent; the designs already here stay until you delete them.";
/** The words about projects that were in this browser before signing in. */
export function othersWords(state: "ask" | "left", count: number): string {
  const n = count === 1 ? "1 project was" : `${count} projects were`;
  return state === "ask"
    ? `${n} in this browser before you signed in. Keep ${count === 1 ? "it" : "them"} in your account too? On a shared computer ${count === 1 ? "it" : "they"} may be someone else's. ${count === 1 ? "It isn't" : "They aren't"} sent until you choose.`
    : `${n} in this browser before you signed in and ${count === 1 ? "isn't" : "aren't"} kept in your account.`;
}
/** The offer to keep again projects whose designs were deleted from the account but changed here since. */
export function goneWords(count: number): string {
  return count === 1
    ? "1 project changed in this browser was deleted from your account, so it isn't kept there any more."
    : `${count} projects changed in this browser were deleted from your account, so they aren't kept there any more.`;
}
export const KEEP_GONE = "Keep in my account again";
export const removeQuestion = (name: string) => `Delete “${name}” from your account? The copy in this browser, if there is one, stays. This can't be undone.`;

export interface MyDesignsParts {
  /** The account's designs, newest first; a refusal (offline, signed out) is said in the dialog. */
  list(): Promise<AccountDesign[]>;
  /** The account's id for the design open in this browser now, if it is kept there. */
  openRemote(): string | null;
  /** The same, when the account holds a newer one than is open here (saved on another device): its row offers to open it. Read once the list is. */
  newer?(): string | null;
  /** Brings design `id` into this browser and opens it; a refusal is said in the dialog, which stays. */
  open(id: string): Promise<void>;
  /** Deletes design `id` from the account. */
  remove(id: string): Promise<void>;
  /** Space used, or null when it can't be read (the line is then left out). */
  space(): Promise<DesignSpace | null>;
  /** Whether keeping designs in the account is on; null when it can't be read. */
  keeping(): Promise<boolean | null>;
  /** Turns keeping designs on or off for this account, on every device; a refusal is said in the dialog. */
  setKeeping(yes: boolean): Promise<void>;
  /**
   * Projects in this browser from before this person first signed in here: "ask" while they haven't said whether to
   * keep them in their account (nothing is sent until then), "left" once they said not now; null when there are none.
   */
  others(): { state: "ask" | "left"; count: number } | null;
  /** Keeps those projects in the account (true), or leaves them out for now (false). */
  keepOthers(keep: boolean): Promise<void>;
  /** Words about the last sending round ("Your account's space is full…"), or "" when there is nothing to say. */
  syncWords(): string;
  /** How many projects changed here had their designs deleted from the account (read when the list is), offered back (#628 item 2). */
  gone?(): number;
  /** Keeps those projects in the account again, each as a new design. */
  keepGone?(): Promise<void>;
  now?: () => Date;
}

export interface MyDesigns {
  show(): Promise<void>;
  close(): void;
  readonly open: boolean;
  readonly element: HTMLDialogElement;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The dialog, appended to `doc`'s body (id `my-designs`). */
export function myDesigns(doc: Document, parts: MyDesignsParts): MyDesigns {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}) => Object.assign(doc.createElement(tag), props);
  const dialog = el("dialog", { id: "my-designs", className: "my-designs" });
  dialog.setAttribute("aria-labelledby", "my-designs-title");
  const head = el("div", { className: "my-designs-head" });
  const close = el("button", { type: "button", id: "my-designs-close", className: "my-designs-button", textContent: "Close" });
  head.append(el("h2", { id: "my-designs-title", textContent: MY_DESIGNS_TITLE }), close);
  const note = el("p", { className: "my-designs-note", textContent: MY_DESIGNS_NOTE });
  const keepRow = el("label", { className: "my-designs-keep" });
  const keep: HTMLInputElement = doc.createElement("input");
  Object.assign(keep, { type: "checkbox", id: "my-designs-keep", disabled: true });
  const keepWords = doc.createElement("span");
  keepWords.textContent = "Keep my designs in my account";
  keepRow.append(keep, keepWords);
  const space = el("p", { id: "my-designs-space", className: "my-designs-space" });
  const others = el("div", { id: "my-designs-others", className: "my-designs-others" });
  const goneRow = el("div", { id: "my-designs-gone", className: "my-designs-others my-designs-gone" });
  const status = el("p", { id: "my-designs-status", className: "my-designs-status" });
  status.setAttribute("role", "status"); // read out as it changes
  const items = el("ul", { id: "my-designs-items", className: "my-designs-items" });
  const body = el("div", { className: "my-designs-body" });
  body.append(note, keepRow, space, others, goneRow, status, items);
  dialog.append(head, body);
  doc.body.append(dialog);

  let filling = 0;
  let busy = false;
  const say = (words: string, bad = false) => {
    status.textContent = words;
    status.classList.toggle("bad", bad);
  };

  async function fill(): Promise<void> {
    const ticket = ++filling;
    const [listed, used, on] = await Promise.all([parts.list().then((v) => ({ ok: true as const, v }), (e) => ({ ok: false as const, e })), parts.space().catch(() => null), parts.keeping().catch(() => null)]);
    if (ticket !== filling) return;
    keep.disabled = on === null;
    keep.checked = on === true;
    space.textContent = used ? spaceWords(used) : "";
    fillOthers(on !== false);
    fillGone(on !== false);
    if (!listed.ok) {
      items.replaceChildren();
      return say(`Your designs can't be listed right now. ${message(listed.e)}`, true);
    }
    const rows = designRows(listed.v, parts.openRemote(), (parts.now ?? (() => new Date()))(), undefined, parts.newer?.() ?? null);
    items.replaceChildren(...rows.map(rowFor));
    if (status.classList.contains("bad")) return;
    say(on === false ? KEEPING_OFF_NOTE : parts.syncWords() || (rows.length === 0 ? NO_DESIGNS : ""), false);
  }

  /** The question about projects from before signing in, or the offer to keep the ones left out after all. */
  function fillOthers(keeping: boolean): void {
    const o = keeping ? parts.others() : null;
    if (!o || o.count === 0) return others.replaceChildren();
    const words = el("p", { className: "my-designs-others-words", textContent: othersWords(o.state, o.count) });
    const yes = el("button", { type: "button", className: "my-designs-button my-designs-keep-others", textContent: o.state === "ask" ? "Keep them in my account" : "Keep them too" });
    yes.addEventListener("click", () => void act(() => parts.keepOthers(true), false));
    others.replaceChildren(words, yes);
    if (o.state === "ask") {
      const no = el("button", { type: "button", className: "my-designs-button my-designs-leave-others", textContent: "Not now" });
      no.addEventListener("click", () => void act(() => parts.keepOthers(false), false));
      others.append(no);
    }
  }

  /** The offer to keep again the projects whose designs were deleted from the account (only while keeping is on). */
  function fillGone(keeping: boolean): void {
    const n = keeping && parts.keepGone ? (parts.gone?.() ?? 0) : 0;
    if (n === 0) return goneRow.replaceChildren();
    const yes = el("button", { type: "button", className: "my-designs-button my-designs-keep-gone", textContent: KEEP_GONE });
    yes.addEventListener("click", () => void act(() => parts.keepGone!(), false));
    goneRow.replaceChildren(el("p", { className: "my-designs-others-words", textContent: goneWords(n) }), yes);
  }

  function rowFor(row: DesignRowWords): HTMLLIElement {
    const li = el("li", { className: "my-design" });
    li.dataset.id = row.id;
    if (row.open) li.dataset.open = "true";
    const picture = row.picture ? el("img", { className: "my-design-picture", src: row.picture, alt: "" }) : el("span", { className: "my-design-picture my-design-no-picture" });
    if (row.picture) {
      (picture as HTMLImageElement).width = 96;
      (picture as HTMLImageElement).height = 64;
    }
    const words = el("div", { className: "my-design-words" });
    words.append(el("span", { className: "my-design-name", textContent: row.name }), el("span", { className: "my-design-tag", textContent: row.tag }), el("span", { className: "my-design-when", textContent: row.when }));
    const actions = el("div", { className: "my-design-actions" });
    const plain = () => {
      actions.replaceChildren();
      const open = el("button", { type: "button", className: "my-designs-button my-design-open", textContent: row.newer ? "Open newer" : "Open", title: row.newer ? `Open the newer “${row.name}” in place of the one open here` : `Open “${row.name}” in this browser` });
      const del = el("button", { type: "button", className: "my-designs-button my-design-delete", textContent: "Delete", title: `Delete “${row.name}” from your account (asks first)` });
      open.addEventListener("click", () => void act(() => parts.open(row.id), true));
      del.addEventListener("click", asking);
      if (!row.open || row.newer) actions.append(open);
      actions.append(del);
    };
    const asking = () => {
      const q = el("span", { className: "my-design-question", textContent: removeQuestion(row.name) });
      const no = el("button", { type: "button", className: "my-designs-button my-design-keep", textContent: "Keep it" });
      const sure = el("button", { type: "button", className: "my-designs-button my-design-delete-sure", textContent: "Delete" });
      no.addEventListener("click", () => (plain(), actions.querySelector<HTMLButtonElement>(".my-design-delete")?.focus()));
      sure.addEventListener("click", () => void act(() => parts.remove(row.id), false));
      actions.replaceChildren(q, no, sure);
      no.focus();
    };
    plain();
    li.append(picture, words, actions);
    return li;
  }

  async function act(run: () => Promise<void>, closes: boolean) {
    if (busy) return;
    busy = true;
    dialog.setAttribute("aria-busy", "true");
    say("");
    try {
      await run();
      if (closes) finish();
      else await fill();
    } catch (e) {
      say(message(e).replace(/^./, (c) => c.toUpperCase()), true);
      await fill();
    } finally {
      busy = false;
      dialog.removeAttribute("aria-busy");
    }
  }

  keep.addEventListener("change", () => {
    const want = keep.checked;
    void act(async () => {
      try {
        await parts.setKeeping(want);
      } catch (e) {
        keep.checked = !want;
        throw e;
      }
    }, false);
  });

  const finish = () => {
    filling++;
    if (dialog.open) dialog.close();
  };
  close.addEventListener("click", finish);
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    finish();
  });
  closeOnBackdrop(dialog, () => finish());
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      finish();
    }
    e.stopPropagation();
  });

  return {
    async show() {
      say("");
      items.replaceChildren();
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
      }
      close.focus();
      await fill();
    },
    close: finish,
    get open() {
      return dialog.open;
    },
    element: dialog,
  };
}
