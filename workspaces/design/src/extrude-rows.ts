// The rows Extrude's panel and Edit feature share, so making an extrude and
// changing one are the same rows in the same order: Distance with its Flip,
// and Ends, one list of how it ends (the face it stops at under it). Ends
// says how long the extrude is, so Distance shows only when a distance is
// what's wanted; Flip stays where there is a way to turn. The look:
// src/styles/tool-panel.css and extrude.css.

import { TO_PICK, type EndKind } from "./extrude-end.ts";
import type { ExtrudeOperation } from "./extrude-operation.ts";

/** How an extrude ends, as the list has it: a typed distance one way or half each way, or a length it finds itself. */
export type Ends = EndKind | "symmetric";

export const ENDS_WORDS: Record<Ends, string> = { distance: "At a distance", symmetric: "Half each way", to: "At a face", through: "Through everything", wall: "Through this wall" };
/** What each does, as the list's tooltip while it is the one chosen. */
const ENDS_TITLES: Record<Ends, string> = {
  distance: "The extrude goes as far as the distance, one way",
  symmetric: "Half the distance goes each way, with the sketch in the middle",
  to: "The extrude stops at a flat face you click, and still reaches it if that face moves later",
  through: "The cut goes through every body ticked, however thick it gets",
  wall: "The cut goes through the first wall only and leaves what is behind it",
};

/** The ends an extrude doing `operation` can have: only a cut has something to go through, and Intersect may go right through. */
export const endsFor = (operation: ExtrudeOperation | null): readonly Ends[] => ["distance", "symmetric", "to", ...(operation === "cut" ? (["through", "wall"] as const) : operation === "intersect" ? (["through"] as const) : [])];

export interface EndsRows {
  /** The Ends row, and the face it stops at (shown only for At a face). */
  parts: [HTMLElement, HTMLElement];
  value: Ends;
  /** Offers what `operation` can do; the end that had to be let go for At a distance, or null. */
  offer(operation: ExtrudeOperation | null): Ends | null;
  /** The face it stops at, in words, kept while another end is chosen; null while the next click in the view picks it. */
  showTo(label: string | null): void;
  /** Waiting for its face to be picked. */
  readonly waiting: boolean;
}

/**
 * The Ends row, `id` on its list and `faceId` on the face's button. `on.pick`
 * hears a choice made by hand, with the one before it; `keep` is an end the
 * extrude was saved with, offered whatever its operation.
 */
export function endsRows(document: Document, id: string, faceId: string, first: Ends, on: { pick(now: Ends, was: Ends): void; again(): void }, keep: Ends | null = null): EndsRows {
  const row = Object.assign(document.createElement("label"), { className: "tool-row" });
  const list = document.createElement("select");
  list.id = id;
  row.append(Object.assign(document.createElement("span"), { className: "tool-name", textContent: "Ends" }), list);
  const face = document.createElement("button");
  Object.assign(face, { id: faceId, type: "button", className: "tool-field extrude-face", title: "Pick another face" });
  face.addEventListener("click", () => on.again());
  let now = first;
  let picked = false;
  const shown = () => {
    list.value = now;
    list.title = ENDS_TITLES[now];
    face.hidden = now !== "to";
  };
  const showTo = (label: string | null) => {
    picked = label !== null;
    face.textContent = label ?? TO_PICK;
    face.toggleAttribute("data-wait", label === null); // read by the phone's floating bar (phone-float.ts)
    face.setAttribute("aria-pressed", String(label === null));
  };
  const offer = (operation: ExtrudeOperation | null): Ends | null => {
    const can = endsFor(operation);
    const offered = (Object.keys(ENDS_WORDS) as Ends[]).filter((e) => can.includes(e) || (operation === null && e === keep));
    if (offered.join() !== [...list.options].map((o) => o.value).join())
      list.replaceChildren(...offered.map((e) => Object.assign(document.createElement("option"), { value: e, textContent: ENDS_WORDS[e] })));
    const gone = offered.includes(now) ? null : now;
    if (gone !== null) now = "distance";
    shown();
    return gone;
  };
  list.addEventListener("change", () => {
    const was = now;
    now = list.value as Ends;
    if (now === was) return;
    shown();
    on.pick(now, was);
  });
  showTo(null);
  offer(null);
  return {
    parts: [row, face],
    get value() {
      return now;
    },
    set value(e) {
      now = e;
      shown();
    },
    offer,
    showTo,
    get waiting() {
      return now === "to" && !picked;
    },
  };
}

export interface DistanceRow {
  row: HTMLElement;
  /** Shows what `ends` needs: the box for a distance, Flip alone for a cut going through, nothing for a face. */
  follow(ends: Ends): void;
}

/** The Distance row: `input`, its unit and `flip`, which turns the extrude to the other side of its sketch. */
export function distanceRow(document: Document, input: HTMLInputElement, unit: HTMLElement, flip: HTMLElement): DistanceRow {
  const row = Object.assign(document.createElement("div"), { className: "tool-row extrude-distance-row" });
  const name = Object.assign(document.createElement("label"), { className: "tool-name", textContent: "Distance", htmlFor: input.id });
  row.append(name, input, unit, flip);
  return {
    row,
    follow(ends) {
      const typed = ends === "distance" || ends === "symmetric";
      input.hidden = unit.hidden = !typed;
      name.textContent = typed ? "Distance" : "Direction";
      flip.hidden = ends === "symmetric";
      row.hidden = ends === "to";
    },
  };
}

/** The bodies an extrude works on, each with its tick. */
export function bodyTicks(document: Document, list: readonly { body: string; label: string; ticked: boolean }[], on: (body: string, ticked: boolean) => void): HTMLElement[] {
  const legend = Object.assign(document.createElement("legend"), { className: "tool-name", textContent: "Bodies" });
  return [
    legend,
    ...list.map((b) => {
      const row = Object.assign(document.createElement("label"), { className: "tool-tick" });
      const tick = document.createElement("input");
      tick.type = "checkbox";
      tick.checked = b.ticked;
      tick.dataset.body = b.body; // read by the e2e test
      tick.addEventListener("change", () => on(b.body, tick.checked));
      row.append(tick, ` ${b.label}`);
      return row;
    }),
  ];
}
