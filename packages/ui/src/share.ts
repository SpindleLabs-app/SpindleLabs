// Sharing links (community C2c, C2d; behind the ?share switch until the legal check): File ▾ > Share a link… makes a link to a
// frozen copy of the open design, lists the person's links with Turn off; a link opened (`?share=<id>`) shows the
// shared design with "Open my own copy" and a Report button; and one that can't be opened says why, with Try again when
// that can help (`sharedProblem`: never a sign-in box, which wouldn't). The requests are the account side's (apps/fission
// src/share.ts, @fission/account shares.ts); this file is the pop-ups and their words. Styles: styles/share.css.
// Every word about terms here is a PLACEHOLDER until a lawyer has checked it.

import { dialogButton, dialogShell, type DialogShell, type DialogSize } from "./dialog-shell.ts";
import { likeRow, type LikeParts } from "./like.ts";
import { savedWhen } from "./project-list.ts";
import { askInRow } from "./row-question.ts";

export const SHARE_TITLE = "Share this design";
export const SHARE_NOTE = "Anyone with the link can look at this design and open their own copy, without an account.";
export const SHARE_FROZEN = "The link keeps a frozen copy of the design as it is now. Later changes you make are not in it; make a new link for those. You can turn a link off at any time.";
/** PLACEHOLDER words until a lawyer has checked the sharing terms. */
export const SHARE_TERMS_PLACEHOLDER = "Placeholder terms, not yet checked by a lawyer: only share designs that are yours or that you may share. Anyone with the link can copy the design. Links can be reported and taken down.";
export const NO_LINKS = "You have no sharing links on.";
export const LINK_COPIED = "Link copied.";
export const COPY_REFUSED = "Your browser wouldn't copy it. Select the link and copy it by hand.";
export const turnOffQuestion = (name: string) => `Turn off the link to “${name}”? Nobody can open it again, and its copy is deleted. This can't be undone.`;

/** PLACEHOLDER wording for an account that moderation has put on hold. */
export const HELD_WORDS = "Your account can't share or report right now.";

/** PLACEHOLDER wording while sharing is switched off at the service (until the legal check). */
export const OFF_WORDS = "Sharing links aren't switched on yet.";

/** The words for each answer to making a link that is not "shared". */
export const SHARE_REFUSALS: Readonly<Record<string, string>> = {
  "too-big": "This design is too big to share (over 5 MB).",
  full: "You have as many links on, or as much shared, as your account allows (50 links, 20 MB). Turn one off to make room.",
  held: HELD_WORDS,
  off: OFF_WORDS,
  daily: "You have made 20 links in the last day, the most a day allows. Try again tomorrow.",
};

export interface ShareLinkRow {
  id: string;
  name: string;
  picture: string | null;
  createdAt: Date;
  removedAt: Date | null;
}

export interface ShareParts {
  /** The name of the design open now. */
  name(): string;
  /** Makes a link to a frozen copy of the open design; gives its address. Throws the words to say when it can't. */
  make(): Promise<string>;
  /** The person's links that are on, newest first; throws the words to say when it can't. */
  list(): Promise<ShareLinkRow[]>;
  /** The address of a link. */
  addressOf(id: string): string;
  /** Turns a link off. */
  turnOff(id: string): Promise<void>;
  /** Copies text to the clipboard; false when the browser refuses. */
  copy(text: string): Promise<boolean>;
  now?: () => Date;
}

export interface Dialog {
  show(): Promise<void>;
  close(): void;
  readonly open: boolean;
  readonly element: HTMLDialogElement;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const capital = (s: string) => s.replace(/^./, (ch) => ch.toUpperCase());

type Doc = Document;
const make = (doc: Doc) => <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] => {
  const e = doc.createElement(tag);
  Object.assign(e, props);
  return e;
};

export interface ShareCard extends DialogShell {
  readonly el: ReturnType<typeof make>;
  /** The line that says what happened (id `<id>-status`), read out as it changes; the caller places it. */
  readonly status: HTMLElement;
  say(words: string, bad?: boolean): void;
  /**
   * Runs one thing at a time with the pop-up busy, and says why when it can't. True when it worked, false when it
   * didn't (or something was running already).
   */
  run(what: () => Promise<void>): Promise<boolean>;
}

/** The sharing pop-ups' and the library's (publish.ts) part on the shared frame: a status line and one thing at a time. */
export function shareCard(doc: Doc, id: string, title: string, options: { size?: DialogSize; className?: string } = {}): ShareCard {
  const el = make(doc);
  const shell = dialogShell(doc, { id, title, size: options.size, className: `share${options.className ? ` ${options.className}` : ""}` });
  const status = el("p", { id: `${id}-status`, className: "share-status" });
  status.setAttribute("role", "status");
  let busy = false;
  const say = (words: string, bad = false) => {
    status.textContent = words;
    status.classList.toggle("bad", bad);
  };
  return {
    ...shell,
    get open() {
      return shell.open;
    },
    el,
    status,
    say,
    async run(what) {
      if (busy) return false;
      busy = true;
      shell.dialog.setAttribute("aria-busy", "true");
      say("");
      try {
        await what();
        return true;
      } catch (e) {
        say(capital(message(e)), true);
        return false;
      } finally {
        busy = false;
        shell.dialog.removeAttribute("aria-busy");
        // What had the focus may have gone with its row.
        if (shell.open && !shell.dialog.contains(doc.activeElement)) shell.close.focus();
      }
    },
  };
}

/** `c` as the callers know a pop-up. */
export function asDialog(c: ShareCard, show: () => Promise<void>): Dialog {
  return {
    show,
    close: c.finish,
    get open() {
      return c.open;
    },
    element: c.dialog,
  };
}

/** How long a Copy link says "Copied". */
export const COPIED_FOR_MS = 1600;
function flashCopied(b: HTMLButtonElement): void {
  const words = b.dataset.words ?? b.textContent ?? "";
  b.dataset.words = words;
  b.textContent = "Copied";
  setTimeout(() => {
    b.textContent = words;
  }, COPIED_FOR_MS);
}

export const MY_LINKS_TITLE = "My links";
export const MY_LINKS_NOTE = "The sharing links you have on. Turn one off and nobody can open it again.";

/** "Made 5 minutes ago", "Made on 10 Nov 2026": when a link was made. */
export function madeWhen(at: Date, now: Date): string {
  return `Made ${sharedWhen(at, now)}`;
}

/**
 * The Share dialog (id `share`): make a link, which is copied at once and goes to the top of the links already on. With
 * `linksOnly` it is the My links dialog (id `my-links`, opened from the account dialog): just the list, no way to make a
 * link and no terms. Only a link the browser wouldn't copy is written out (id `<id>-address`), to copy by hand.
 */
export function shareDialog(doc: Doc, parts: ShareParts, options: { linksOnly?: boolean } = {}): Dialog {
  const only = options.linksOnly === true;
  const id = only ? "my-links" : "share";
  const c = shareCard(doc, id, only ? MY_LINKS_TITLE : SHARE_TITLE);
  const { el, say } = c;
  const result = el("div", { id: `${id}-result`, className: "share-result" });
  const heading = el("h3", { className: "share-heading", textContent: "Your links", hidden: true });
  const items = el("ul", { id: `${id}-items`, className: "share-items" });
  const makeButton = dialogButton(doc, "Make a link", "main", `${id}-make`);
  if (only) c.body.append(el("p", { className: "share-note", textContent: MY_LINKS_NOTE }), result, items, c.status);
  else {
    c.body.append(
      el("p", { className: "share-lead", textContent: SHARE_NOTE }),
      el("p", { className: "share-note", textContent: SHARE_FROZEN }),
      result,
      heading,
      items,
      el("p", { className: "share-note share-terms", id: `${id}-terms`, textContent: SHARE_TERMS_PLACEHOLDER }),
    );
    c.foot.append(c.status, makeButton);
  }
  let filling = 0;
  /** The address of the link just made, marked at the top of the list. */
  let fresh: string | null = null;

  async function fill(): Promise<void> {
    const ticket = ++filling;
    let rows: ShareLinkRow[];
    try {
      rows = await parts.list();
    } catch (e) {
      if (ticket !== filling) return;
      // The new link still works: it is written out, since no row can show it.
      if (fresh !== null) writeOut(fresh);
      say(`Your links can't be listed right now. ${message(e)}`, true);
      return;
    }
    if (ticket !== filling) return;
    items.replaceChildren(...rows.map(rowFor));
    heading.hidden = rows.length === 0;
    if (c.status.textContent === "" && rows.length === 0) say(NO_LINKS);
  }

  /** A link to copy by hand. */
  function writeOut(address: string): void {
    const input = el("input", { type: "text", readOnly: true, value: address, id: `${id}-address`, className: "share-address" });
    input.setAttribute("aria-label", "Sharing link");
    input.addEventListener("focus", () => input.select());
    result.replaceChildren(input);
  }

  async function copyLink(address: string, from: HTMLButtonElement | null): Promise<void> {
    const ok = await parts.copy(address);
    say(ok ? LINK_COPIED : COPY_REFUSED, !ok);
    if (ok) {
      result.replaceChildren();
      if (from) flashCopied(from);
    } else {
      writeOut(address);
      result.querySelector("input")?.focus();
    }
  }

  function rowFor(row: ShareLinkRow): HTMLLIElement {
    const li = el("li", { className: "share-item" });
    li.dataset.id = row.id;
    const address = parts.addressOf(row.id);
    if (address === fresh) li.dataset.fresh = "true";
    const name = row.name || "Untitled";
    const words = el("div", { className: "share-item-words" });
    const when = madeWhen(row.createdAt, (parts.now ?? (() => new Date()))());
    words.append(el("span", { className: "share-item-name", textContent: name }), el("span", { className: "share-item-when", textContent: row.removedAt ? `${when} · taken down after a report` : when }));
    const actions = el("div", { className: "share-item-actions" });
    if (!row.removedAt) {
      const copy = dialogButton(doc, "Copy link");
      copy.classList.add("share-item-copy");
      copy.addEventListener("click", () => void copyLink(address, copy));
      actions.append(copy);
    }
    const off = dialogButton(doc, "Turn off");
    off.classList.add("share-item-off");
    off.title = `Turn off the link to “${name}” (asks first)`;
    off.addEventListener("click", () =>
      askInRow(li, off, {
        words: turnOffQuestion(name),
        no: "Keep it on",
        yes: "Turn off",
        wordsClass: "share-item-question",
        noClass: "share-item-keep",
        yesClass: "share-item-off-sure",
        sure: () =>
          void c.run(async () => {
            try {
              await parts.turnOff(row.id);
            } finally {
              await fill();
            }
          }),
      }),
    );
    actions.append(off);
    li.append(words, actions);
    return li;
  }

  makeButton.addEventListener("click", () =>
    void c.run(async () => {
      result.replaceChildren();
      makeButton.textContent = "Making your link…";
      try {
        fresh = await parts.make();
      } finally {
        makeButton.textContent = "Make a link";
      }
      await fill();
      items.scrollIntoView?.({ block: "nearest" });
      if (!c.status.classList.contains("bad")) await copyLink(fresh, null);
    }),
  );

  return asDialog(c, async () => {
    fresh = null;
    say("");
    result.replaceChildren();
    items.replaceChildren();
    heading.hidden = true;
    c.show();
    await fill();
  });
}

/** What the shared view needs of an opened link (never who shared it). */
export interface SharedCopy {
  name: string;
  picture: string | null;
  createdAt: Date;
}

export const REPORT_KIND_WORDS: readonly (readonly [string, string])[] = [
  ["copied", "It copies someone else's work"],
  ["weapon", "It is a weapon or part of one"],
  ["sexual", "Sexual content"],
  ["hateful", "Hateful or harassing"],
  ["illegal", "Something illegal"],
  ["not-a-design", "Not a design (spam or a joke)"],
  ["personal-info", "Shows someone's personal information"],
  ["other", "Something else"],
];

export const REPORT_ANSWERS: Readonly<Record<string, string>> = {
  kept: "Thanks. Your report was sent for review.",
  gone: "That link has been turned off already, so there is nothing to report.",
  enough: "You have already reported this as often as is allowed. It is waiting for review.",
  held: HELD_WORDS,
  off: OFF_WORDS,
  own: "This is your link: turn it off instead.",
  bad: "That report wasn't accepted. Pick a reason, and keep the details under 1,000 characters.",
};

export interface SharedParts {
  /** Opens the shared copy as a new project in this browser; throws the words to say when it can't (damaged, newer). */
  openCopy(): Promise<void>;
  /** Reports the link; gives the report's answer ("kept", "gone", "enough", "bad"); throws the words to say when it can't. */
  report(kind: string, reason: string): Promise<string>;
  /** Called when the view closes, with or without opening the copy (the app takes the link out of the address). */
  closed(): void;
  /** The like button and count (community C7b); left out when not given. */
  like?: LikeParts;
  now?: () => Date;
}

/** "just now", "5 minutes ago", "on 10 Nov 2026": savedWhen's words without its "Saved". */
function sharedWhen(at: Date, now: Date): string {
  const w = savedWhen(at, now).replace(/^Saved /, "");
  return w === "just now" || w.endsWith(" ago") ? w : `on ${w}`;
}

export const SHARED_TITLE = "A shared design";

/** The shared view (id `shared`): the frozen copy's name and picture, Open my own copy, Report. */
export function sharedView(doc: Doc, copy: SharedCopy, parts: SharedParts): Dialog {
  const c = shareCard(doc, "shared", SHARED_TITLE);
  const { el, say } = c;
  const name = el("p", { className: "share-shared-name", id: "shared-name", textContent: copy.name || "Untitled" });
  const picture = copy.picture ? Object.assign(el("img", { className: "share-picture", src: copy.picture, alt: "" }), { width: 192, height: 128 }) : null;
  const when = el("p", { className: "share-note", textContent: `A frozen copy, shared ${sharedWhen(copy.createdAt, (parts.now ?? (() => new Date()))())}. Opening it makes your own copy in this browser; the link and the person who shared it are never changed.` });
  const openButton = dialogButton(doc, "Open my own copy", "main", "shared-open");
  const reportButton = dialogButton(doc, "Report this design", "plain", "shared-report");
  const form = el("div", { id: "shared-report-form", className: "share-report" });
  form.hidden = true;
  reportButton.setAttribute("aria-expanded", "false");
  reportButton.setAttribute("aria-controls", form.id);
  const label = (forId: string, words: string) => Object.assign(el("label", { className: "share-label", textContent: words }), { htmlFor: forId });
  const select = el("select", { id: "shared-report-kind", className: "share-field dark-select" });
  select.append(...REPORT_KIND_WORDS.map(([value, words]) => Object.assign(el("option"), { value, textContent: words })));
  const reason = el("textarea", { id: "shared-report-reason", className: "share-field", maxLength: 1000, rows: 3, placeholder: "Optional, up to 1,000 characters" });
  const send = dialogButton(doc, "Send report", "plain", "shared-report-send");
  form.append(label("shared-report-kind", "What's wrong with it?"), select, label("shared-report-reason", "Details"), reason, send);
  const like = parts.like ? likeRow(doc, "shared", parts.like) : null;
  const about = el("div", { className: "share-shared" });
  const words = el("div", { className: "share-shared-words" });
  words.append(name, when, ...(like ? [like.element] : []));
  about.append(...(picture ? [picture] : []), words);
  c.body.append(about, form, c.status, el("p", { className: "share-note share-terms", textContent: SHARE_TERMS_PLACEHOLDER }));
  c.foot.append(reportButton, openButton);
  const showForm = (yes: boolean) => {
    form.hidden = !yes;
    reportButton.setAttribute("aria-expanded", String(yes));
  };
  openButton.addEventListener("click", () =>
    void c.run(async () => {
      await parts.openCopy();
      c.finish();
    }),
  );
  reportButton.addEventListener("click", () => {
    showForm(form.hidden === true);
    if (!form.hidden) select.focus();
  });
  send.addEventListener("click", () =>
    void c.run(async () => {
      const answer = await parts.report(select.value, reason.value.slice(0, 1000));
      say(REPORT_ANSWERS[answer] ?? REPORT_ANSWERS.bad ?? "", answer !== "kept");
      if (answer === "kept") {
        showForm(false);
        reason.value = "";
        reportButton.focus();
      }
    }),
  );
  c.dialog.addEventListener("close", () => parts.closed());
  return asDialog(c, async () => {
    c.show(openButton);
    await like?.load();
  });
}

/** Why a link couldn't be opened: it names nothing (any more), there is no network, or the service is in trouble. */
export type SharedTrouble = "gone" | "offline" | "trouble";
export const SHARED_TROUBLE_WORDS: Readonly<Record<SharedTrouble, { title: string; words: string }>> = {
  gone: { title: "This link doesn't open a design", words: "It may have been turned off, or copied without its last letters. Ask whoever sent it for a new one." },
  offline: { title: "Couldn't open the shared design", words: "Check your internet, then try again." },
  trouble: { title: "Couldn't open the shared design", words: "The sharing service is having trouble right now. Please try again in a few minutes." },
};

export interface SharedProblemParts {
  /** Asks for the link again: true once the design is on screen, else why not. */
  again(): Promise<true | SharedTrouble>;
  /** Opens a new, empty design. */
  startNew(): Promise<void>;
  /** Closed, with nothing opened. */
  closed(): void;
}

/** A link that couldn't be opened (id `shared-problem`): why, and the one thing to do about it. */
export function sharedProblem(doc: Doc, why: SharedTrouble, parts: SharedProblemParts): Dialog {
  const c = shareCard(doc, "shared-problem", SHARED_TITLE, { size: "question" });
  const go = dialogButton(doc, "", "main", "shared-problem-go");
  c.status.className = "share-lead";
  c.body.append(c.status);
  c.foot.append(go);
  let now = why;
  const tell = (w: SharedTrouble) => {
    now = w;
    c.title.textContent = SHARED_TROUBLE_WORDS[w].title;
    c.status.textContent = SHARED_TROUBLE_WORDS[w].words;
    go.textContent = w === "gone" ? "Start a new design" : "Try again";
  };
  go.addEventListener("click", async () => {
    go.disabled = true;
    try {
      if (now === "gone") {
        c.finish();
        return await parts.startNew();
      }
      go.textContent = "Trying…";
      const r = await parts.again();
      if (r === true) return c.finish();
      if (c.open) tell(r);
    } finally {
      go.disabled = false;
      if (c.open) go.focus();
    }
  });
  c.dialog.addEventListener("close", () => parts.closed());
  tell(why);
  return asDialog(c, async () => c.show(go));
}
