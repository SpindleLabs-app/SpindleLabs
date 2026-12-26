// Which part to test, picked by clicking it (UI pass 26 Dec 2026, Ben: "here i wish clicking a body selected the body
// for you"). With no part chosen, or after Change part, the view shows every body Design shows, side by side in their
// own colours (core's `bodiesDrawn`, one rebuild at most), and a click on one picks it exactly as its row in the list
// does. A mouse over a body lights the whole of it and its row; a row pointed at or focused lights its body. page.ts
// owns the data and says when the part is being picked; this file maps faces to bodies, draws them and builds the rows.
// Styles: styles/testlab-bodies.css (the rows), styles/testlab-part.css (the panel's words).

import type { BodiesDrawn, ListedObject, Project, RepresentationRegistry, SharedViewport } from "@fission/core";
import { isStress, studyFaces, type JoinedBody, type TestStudy } from "./study.ts";

/** What the panel asks for with no part chosen: clicked with a mouse, tapped with a finger; from the list when the view can't show the bodies. */
export const pickPartWords = (touch: boolean): string => `${touch ? "Tap" : "Click"} the part you want to test`;
export const PICK_FROM_LIST = "Pick the part you want to test from the list";
/** Said while Design builds the bodies to click. */
export const GETTING_PARTS = "Getting the parts ready…";

/** The bodies as drawn to be picked: which body each face is on (null: one that can't be tested) and each body's faces. */
export interface PartView {
  drawn: BodiesDrawn;
  owner: readonly (JoinedBody | null)[];
  faces: ReadonlyMap<string, readonly number[]>;
}

/** The drawn bodies matched with the list by stable reference, never by place: a body not listed takes no click. Pure. */
export function partView(drawn: BodiesDrawn, listed: readonly ListedObject[]): PartView {
  const owner: (JoinedBody | null)[] = [];
  const faces = new Map<string, number[]>();
  for (const b of drawn.bodies) {
    const o = listed.find((x) => x.ref?.id === b.ref.id);
    const body = o?.ref ? { ref: o.ref, label: o.label } : null;
    const own: number[] = [];
    for (let i = 0; i < b.faces; i++) {
      own.push(owner.length);
      owner.push(body);
    }
    if (body !== null) faces.set(body.ref.id, own);
  }
  return { drawn, owner, faces };
}

/** "#rrggbb" as sRGB numbers 0 to 1; null (the view's grey) for none. */
const rgb = (hex: string | undefined): readonly [number, number, number] | null => (hex === undefined ? null : ([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as readonly [number, number, number]));

/**
 * What another part would take off a study, in words ("2 held faces and 1 load"), or null when nothing would be lost:
 * its faces are the old part's, so they can't go along. The material and a heat study's boxes stay (study.ts `chooseBody`).
 */
export function lostByChange(study: TestStudy): string | null {
  const count = (n: number, one: string, many: string) => (n === 0 ? [] : [`${n.toLocaleString("en")} ${n === 1 ? one : many}`]);
  const parts = isStress(study)
    ? [...count(study.fixtures.reduce((n, f) => n + f.faces.length, 0), "held face", "held faces"), ...count(study.loads.length, "load", "loads")]
    : count(studyFaces(study).length, "picked face", "picked faces");
  return parts.length === 0 ? null : parts.join(" and ");
}

/** What the picker needs of the page. */
export interface PartPickerUi {
  /** A body clicked in the view. */
  choose(body: JoinedBody): void;
  /** The body lit now (by stable id), or null: its row is lit too. */
  lit(id: string | null): void;
}

/** The view while the part is being picked: the bodies drawn, lit and clicked. */
export class PartPicker {
  private view: PartView | null = null;
  /** The design the bodies were drawn from (its data object: a new one after every edit). */
  private of: unknown = undefined;
  private on: string | null = null;
  private readonly viewport: SharedViewport;
  private readonly ui: PartPickerUi;
  constructor(viewport: SharedViewport, ui: PartPickerUi) {
    this.viewport = viewport;
    this.ui = ui;
  }

  /** Gets every body to click, unless those in hand are of this very design. False when Design can't draw them: the list is the way then. */
  async load(registry: RepresentationRegistry, owner: string, project: Project, listed: readonly ListedObject[]): Promise<boolean> {
    const design = project.workspaces[owner as keyof Project["workspaces"]];
    if (this.view !== null && this.of === design) return true;
    try {
      const drawn = await registry.bodiesDrawn(owner, project);
      this.view = drawn === null ? null : partView(drawn, listed);
    } catch {
      this.view = null; // the list still names every body; Design itself says what is wrong with it
    }
    this.of = design;
    return this.view !== null;
  }

  /** The bodies in hand are of this very design, so nothing has to be built before they are clicked. */
  has(design: unknown): boolean {
    return this.view !== null && this.of === design;
  }

  /** Draws the bodies in their own colours. */
  draw(listed: readonly ListedObject[]): void {
    if (this.view === null) return;
    this.on = null;
    this.viewport.showBody(this.view.drawn.mesh);
    const colours = new Map(listed.map((o) => [o.ref?.id as string | undefined, rgb(o.colour)]));
    this.viewport.showFaceColours?.(this.view.drawn.bodies.flatMap((b) => Array.from({ length: b.faces }, () => colours.get(b.ref.id) ?? null)));
  }

  /** The body face `face` is on; null for empty space or a body that can't be tested. */
  bodyAt(face: number | null): JoinedBody | null {
    return face === null ? null : (this.view?.owner[face] ?? null);
  }

  /** A click in the view: on a body it picks it, on empty space it does nothing. */
  click(face: number | null): void {
    const body = this.bodyAt(face);
    if (body !== null) this.ui.choose(body);
  }

  /** The body under the mouse, or of the row pointed at, lit as a whole; null puts the light out. */
  light(id: string | null): void {
    if (id === this.on) return;
    this.on = id;
    this.viewport.showSelection({ body: false, faces: [...(id === null ? [] : (this.view?.faces.get(id) ?? []))], edges: [] });
    this.ui.lit(id);
  }

  /** The light put out, before the view shows something else. */
  dark(): void {
    this.light(null);
  }
}

/** One body of the list: its row's words and what it is. */
export interface PartRow {
  object: ListedObject;
  picked: boolean;
  joined: boolean;
}

/** What the rows call back. */
export interface PartRowsUi {
  disabled: boolean;
  choose(object: ListedObject): void;
  /** The row pointed at or focused (its body's stable id), or left (null). */
  point(id: string | null): void;
}

/** The rows of the list of parts: real radio buttons (arrow keys, "1 of 26" to a screen reader), each with its body's colour. */
export function partRows(doc: Document, rows: readonly PartRow[], ui: PartRowsUi): HTMLElement[] {
  return rows.map(({ object: o, picked, joined }) => {
    const li = doc.createElement("li");
    if (o.ref) li.dataset.body = o.ref.id;
    li.dataset.picked = String(picked);
    const label = doc.createElement("label");
    const radio = doc.createElement("input");
    radio.type = "radio";
    radio.name = "testlab-body";
    radio.disabled = o.ref === undefined || ui.disabled;
    radio.checked = picked;
    radio.addEventListener("change", () => ui.choose(o));
    const swatch = doc.createElement("span");
    swatch.className = "testlab-bodies-swatch";
    swatch.setAttribute("aria-hidden", "true");
    if (o.colour !== undefined) swatch.style.background = o.colour;
    label.append(radio, swatch, ` ${o.label}`);
    li.append(label);
    if (joined) {
      li.dataset.joined = "true";
      const tag = doc.createElement("span");
      tag.className = "testlab-join-tag";
      tag.textContent = " joined";
      li.append(tag);
    }
    const id = o.ref?.id ?? null;
    li.addEventListener("pointerenter", (e) => e.pointerType !== "touch" && ui.point(id));
    li.addEventListener("pointerleave", () => ui.point(null));
    radio.addEventListener("focus", () => ui.point(id));
    radio.addEventListener("blur", () => ui.point(null));
    return li;
  });
}

/** Brings a row into its list's sight by scrolling the list alone, never the page round it. */
export function rowInSight(list: HTMLElement, row: HTMLElement | null): void {
  if (row === null) return;
  const [box, r] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
  if (r.top < box.top) list.scrollTop -= box.top - r.top;
  else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom;
}
