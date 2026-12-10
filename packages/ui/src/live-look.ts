// Pointers and "look here" in a live design session (LV1f, docs/progress/live.md), the page's parts only: there only
// while a session is on, never for someone working alone.
//
// - The pointer layer: each other person's pointer on the model, a small arrow in their colour with their name beside
//   it, placed by a transform each frame (the app eases where it goes; packages/live pointers.ts). A pointer the model
//   hides from this camera is drawn faint. The layer takes no pointer, so it never gets in the way of picking.
// - The Show button, at the end of the people row (only with someone else here): one press shows everyone what this
//   view looks at; each of them glides there, from their own direction.
// - The look chip, under the people row: "Sam showed you this" with Back (the camera glides back to where it was),
//   or, when someone was dragging the view as the look came, "Sam wants to show you something" with Look. It goes by
//   itself after LOOK_CHIP_MS, waiting while the pointer rests on it. Never a pop-up, never a sound.
// Styles: apps/fission styles/live.css.

import { iconSvg } from "./icons.ts";
import { colourOf } from "./live-people.ts";

export const SHOW_LABEL = "Show everyone what you're looking at";
export const SHOWN_LABEL = "Shown to everyone";
export const BACK_LABEL = "Back";
export const LOOK_LABEL = "Look";
/** How long the look chip stays, ms. */
export const LOOK_CHIP_MS = 5000;
/** How long the Show button says it was shown, ms. */
export const SHOWN_MS = 1500;

export const lookedWords = (name: string) => `${name} showed you this`;
export const askedWords = (name: string) => `${name} wants to show you something`;

/** One other person's pointer as drawn this frame: where on the layer (px), how strongly, and whether the model hides it. */
export interface DrawnPointer {
  id: string;
  name: string;
  colour: number;
  x: number;
  y: number;
  opacity: number;
  hidden: boolean;
}

/** How much fainter a pointer the model hides is drawn. */
export const HIDDEN_FAINT = 0.4;

/** The pointer layer. `draw` puts every pointer where it is this frame; anyone not listed is taken away. */
export function pointerLayer(doc: Document) {
  const element = doc.createElement("div");
  element.className = "live-pointers";
  element.id = "live-pointers";
  element.setAttribute("aria-hidden", "true");
  const shown = new Map<string, HTMLDivElement>();

  function make(p: DrawnPointer): HTMLDivElement {
    const e = doc.createElement("div");
    e.className = "live-pointer";
    e.dataset.person = p.id;
    const arrow = doc.createElement("span");
    arrow.className = "live-pointer-arrow";
    const tag = doc.createElement("span");
    tag.className = "live-pointer-name";
    e.append(arrow, tag);
    element.append(e);
    return e;
  }

  function draw(pointers: readonly DrawnPointer[]) {
    const keep = new Set<string>();
    for (const p of pointers) {
      if (!(p.opacity > 0) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      keep.add(p.id);
      let e = shown.get(p.id);
      if (!e) shown.set(p.id, (e = make(p)));
      e.style.setProperty("--live-colour", colourOf(p.colour));
      e.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
      e.style.opacity = (p.opacity * (p.hidden ? HIDDEN_FAINT : 1)).toFixed(3);
      e.classList.toggle("live-pointer-hidden", p.hidden);
      const tag = e.lastChild as HTMLElement;
      if (tag.textContent !== p.name) tag.textContent = p.name;
    }
    for (const [id, e] of shown) if (!keep.has(id)) (e.remove(), shown.delete(id));
    element.dataset.pointers = String(shown.size);
  }

  return { element, draw };
}

export interface LookParts {
  /** The Show button was pressed. */
  show(): void;
  /** The chip's Back: the camera back to where it was. */
  back(): void;
  /** The chip's Look: glide to what was shown. */
  look(): void;
  /** A timer; gives back how to cancel it. */
  later(ms: number, run: () => void): () => void;
}

/** The Show button and the look chip. */
export function lookControls(doc: Document, parts: LookParts) {
  const show = doc.createElement("button");
  show.type = "button";
  show.className = "live-show";
  show.id = "live-show";
  show.title = SHOW_LABEL;
  show.setAttribute("aria-label", SHOW_LABEL);
  show.hidden = true;
  show.append(iconSvg(doc, "eye", 20));
  let unflash: (() => void) | null = null;
  show.addEventListener("click", () => {
    parts.show();
    unflash?.();
    show.classList.add("live-shown");
    show.setAttribute("aria-label", SHOWN_LABEL);
    show.title = SHOWN_LABEL;
    unflash = parts.later(SHOWN_MS, () => {
      unflash = null;
      show.classList.remove("live-shown");
      show.setAttribute("aria-label", SHOW_LABEL);
      show.title = SHOW_LABEL;
    });
  });

  const chip = doc.createElement("div");
  chip.className = "live-look";
  chip.id = "live-look";
  chip.setAttribute("role", "status");
  chip.hidden = true;
  const words = doc.createElement("span");
  words.className = "live-look-words";
  const act = doc.createElement("button");
  act.type = "button";
  act.className = "live-look-act";
  act.id = "live-look-act";
  chip.append(words, act);
  let kind: "looked" | "asked" | null = null;
  let stopTimer: (() => void) | null = null;
  let resting = false;

  const hide = () => {
    stopTimer?.();
    stopTimer = null;
    kind = null;
    chip.hidden = true;
    delete chip.dataset.kind;
  };
  const time = () => {
    stopTimer?.();
    stopTimer = resting ? null : parts.later(LOOK_CHIP_MS, hide);
  };
  chip.addEventListener("pointerenter", () => {
    resting = true;
    stopTimer?.();
    stopTimer = null;
  });
  chip.addEventListener("pointerleave", () => {
    resting = false;
    if (kind) time();
  });
  act.addEventListener("click", () => {
    const was = kind;
    hide();
    if (was === "looked") parts.back();
    else if (was === "asked") parts.look();
  });

  function put(k: "looked" | "asked", name: string) {
    kind = k;
    chip.dataset.kind = k;
    words.textContent = k === "looked" ? lookedWords(name) : askedWords(name);
    act.textContent = k === "looked" ? BACK_LABEL : LOOK_LABEL;
    // Shown again (a second look): the animation runs again, so the change is seen.
    if (!chip.hidden) {
      chip.classList.remove("live-look-in");
      void chip.offsetWidth;
    }
    chip.classList.add("live-look-in");
    chip.hidden = false;
    time();
  }

  return {
    show,
    chip,
    /** The Show button is there only when someone else is in the session to see. */
    render(v: { on: boolean; others: number }) {
      show.hidden = !(v.on && v.others > 0);
      if (!v.on) hide();
    },
    /** The camera glided to what `name` showed: the chip offers Back. */
    looked(name: string) {
      put("looked", name);
    },
    /** `name` showed something while this view was being dragged: the chip offers Look. */
    asked(name: string) {
      put("asked", name);
    },
    hide,
    /** What the chip offers now (null when it's gone). */
    get kind() {
      return kind;
    },
  };
}

export type LookControls = ReturnType<typeof lookControls>;
export type PointerLayer = ReturnType<typeof pointerLayer>;
