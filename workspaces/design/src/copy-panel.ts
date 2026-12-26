// Mirror's and Duplicate's panel, at the top of the properties as Move's is:
// each asks for what it needs after it is chosen, one thing at a time.
// Mirror: the bodies, then what to mirror across (the ground, the front or
// the side plane, or a construction plane by its name), the mirror image
// drawn see-through from then on, then OK. Duplicate: only the body, and as
// soon as one is clicked the copy is made and Move opens on it, so it has no
// OK. The workspace drives it. Styles: src/styles/copy-panel.css.

import type { MirrorPlane } from "./duplicate.ts";

export type CopyKind = "mirror" | "duplicate";

/** The origin planes in plain words, and what mirroring across each does. */
export const MIRROR_PLANES: readonly { plane: MirrorPlane; label: string; letters: string; does: string }[] = [
  { plane: "XY", label: "Ground", letters: "XY", does: "Mirror across the ground: the image is upside down, below it" },
  { plane: "XZ", label: "Front", letters: "XZ", does: "Mirror across the front plane: front and back swap over" },
  { plane: "YZ", label: "Side", letters: "YZ", does: "Mirror across the side plane: left and right swap over" },
];

/** The first line: how to pick a body, or the bodies picked. */
export function copyBodiesWords(kind: CopyKind, names: readonly string[], touch: boolean): string {
  if (names.length === 0) return `${touch ? "Tap" : "Click"} the body to ${kind === "mirror" ? "mirror" : "copy"}.`;
  return `${kind === "mirror" ? "Mirroring" : "Copying"} ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}`;
}

/** Why Mirror's OK is off, or null when it is on. */
export function mirrorWaits(bodies: number, plane: MirrorPlane | null, touch: boolean): string | null {
  if (bodies === 0) return copyBodiesWords("mirror", [], touch);
  return plane === null ? "Now choose what to mirror it across." : null;
}

export interface CopyEvents {
  /** Another plane chosen, or one pointed at (null: none now). */
  changed(): void;
  ok(): void;
  cancel(): void;
}

export interface CopyPanel {
  show(kind: CopyKind, planes: readonly { plane: MirrorPlane; label: string }[]): void;
  /** The names of the bodies picked, as the picks change. */
  setBodies(names: readonly string[]): void;
  readonly kind: CopyKind;
  /** The plane chosen, null until one is. */
  readonly plane: MirrorPlane | null;
  /** The plane to preview: the one pointed at, else the one chosen. */
  readonly previewed: MirrorPlane | null;
  /** The preview's words ("" for none). */
  showPreview(words: string): void;
  /** Why nothing was made, or why an export waits ("" hides it). */
  showError(message: string): void;
  readonly ready: boolean;
  hide(): void;
  readonly shown: boolean;
}

export function copyPanel(slot: HTMLElement, on: CopyEvents): CopyPanel {
  const document = slot.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = "", className = "", text = ""): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const touch = () => document.defaultView?.matchMedia?.("(pointer: coarse)").matches === true;
  const box = el("section", "copy-panel", "copy-panel tool-panel"); // the ids are read by the e2e test
  box.hidden = true;
  slot.prepend(box);
  const title = el("h2", "copy-title");
  const bodies = el("p", "copy-bodies", "tool-picked");
  bodies.setAttribute("role", "status");
  const across = el("div", "copy-across", "copy-planes");
  across.setAttribute("role", "group");
  const acrossName = el("span", "copy-across-name", "tool-name", "Mirror across");
  across.setAttribute("aria-labelledby", acrossName.id);
  const message = el("div", "", "tool-message");
  const error = el("p", "copy-error", "bad");
  error.setAttribute("role", "alert");
  const shownWords = el("p", "copy-preview", "tool-note");
  shownWords.setAttribute("role", "status");
  const wait = el("p", "copy-wait", "tool-wait");
  message.append(error, shownWords, wait);
  const buttons = el("div", "", "tool-buttons");
  const ok = el("button", "copy-ok", "tool-ok", "OK");
  ok.type = "button";
  ok.setAttribute("aria-describedby", wait.id);
  ok.addEventListener("click", () => on.ok());
  const cancel = el("button", "copy-cancel", "tool-cancel", "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", () => on.cancel());
  buttons.append(ok, cancel);
  box.append(title, bodies, across, message, buttons);

  let kind: CopyKind = "mirror";
  let picked = 0;
  let plane: MirrorPlane | null = null;
  let pointed: MirrorPlane | null = null;
  const say = (line: HTMLElement, words: string) => {
    if (line.textContent !== words) line.textContent = words;
    line.hidden = words === "";
  };
  /** The plane buttons' marks, and OK with the reason it is off. */
  const refresh = () => {
    for (const b of across.querySelectorAll<HTMLButtonElement>("[data-plane]")) b.setAttribute("aria-pressed", String(b.dataset.plane === plane));
    const why = kind === "mirror" ? mirrorWaits(picked, plane, touch()) : null;
    ok.disabled = why !== null;
    // The line above says to pick a body already: once is enough.
    say(wait, picked === 0 ? "" : (why ?? ""));
  };
  const planeButton = (id: MirrorPlane, label: string, letters: string, does: string) => {
    const b = el("button", `mirror-plane-${id.toLowerCase().replace(":", "-")}`, "copy-plane");
    b.type = "button";
    b.dataset.plane = id;
    b.title = does;
    b.append(el("span", "", "copy-plane-name", label), ...(letters ? [" ", el("span", "", "copy-plane-letters", letters)] : []));
    b.addEventListener("click", () => ((plane = id), refresh(), on.changed()));
    // Pointed at with a mouse, its mirror image is drawn before it is chosen.
    b.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && ((pointed = id), on.changed()));
    b.addEventListener("pointerleave", () => pointed === id && ((pointed = null), on.changed()));
    return b;
  };
  return {
    show(next, planes) {
      kind = next;
      picked = 0;
      plane = null;
      pointed = null;
      box.dataset.kind = kind;
      const name = kind === "mirror" ? "Mirror" : "Duplicate";
      title.textContent = name;
      box.setAttribute("aria-label", name);
      across.replaceChildren(acrossName, ...MIRROR_PLANES.map((p) => planeButton(p.plane, p.label, p.letters, p.does)), ...planes.map((p) => planeButton(p.plane, p.label, "", `Mirror across ${p.label}`)));
      across.hidden = ok.hidden = kind !== "mirror";
      say(error, "");
      say(shownWords, "");
      box.hidden = false;
      this.setBodies([]);
    },
    setBodies(names) {
      picked = names.length;
      bodies.textContent = copyBodiesWords(kind, names, touch());
      bodies.classList.toggle("tool-empty", picked === 0);
      say(error, "");
      refresh();
    },
    get kind() {
      return kind;
    },
    get plane() {
      return plane;
    },
    get previewed() {
      return pointed ?? plane;
    },
    // Said once a plane is chosen, never while one is only pointed at: words that come and go with the pointer move the
    // buttons under it (a phone's sheet grows upward), so the pointer left the button, the words went, and it began again.
    showPreview(words) {
      if (plane === null) say(shownWords, "");
      else if (pointed === null || pointed === plane) say(shownWords, words);
    },
    showError: (words) => say(error, words),
    get ready() {
      return !box.hidden && kind === "mirror" && !ok.disabled;
    },
    hide() {
      box.hidden = true;
      pointed = null;
    },
    get shown() {
      return !box.hidden;
    },
  };
}
