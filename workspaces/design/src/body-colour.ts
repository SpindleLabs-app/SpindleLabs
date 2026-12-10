// A body's own colour (step 66b, Design data version 31): what the Body
// section of Properties sets (body-colour-row.ts), the view draws its faces
// in, and 3MF and OBJ files carry. A colour belongs to one body, by its body
// id, so a Join's target keeps its colour and a deleted body's goes with it.
// It is the design's, so a change is one undo step and saved with the file.
// A body with no colour of its own shows the app's grey (BODY_GREY), the
// viewport's own; an STL has no colours at all.

import { COLOUR_SHAPE, type DesignDocument } from "./document.ts";
import { checkBodyOf } from "./timeline-edits.ts";

/** A colour as three sRGB numbers from 0 to 1. */
export type Rgb = readonly [number, number, number];

/** The grey every body shows until it is given a colour (the viewport's BASE_COLOUR, #9aa7b8). */
export const BODY_GREY = "#9aa7b8";

/** One colour offered in the palette: its words for a tooltip and a screen reader, and its value. */
export interface PaletteColour {
  name: string;
  hex: string;
}

/**
 * The palette Properties offers first (a beginner picks a colour by its
 * name, the way filament is sold), each far enough from the others and from
 * the selection's blue tint to tell apart on screen. Custom… takes any other.
 */
export const PALETTE: readonly PaletteColour[] = [
  { name: "White", hex: "#f4f4f2" },
  { name: "Black", hex: "#2b2b2e" },
  { name: "Silver", hex: "#c4c8cc" },
  { name: "Red", hex: "#d7263d" },
  { name: "Orange", hex: "#f28c28" },
  { name: "Yellow", hex: "#f5c518" },
  { name: "Green", hex: "#2e9e4f" },
  { name: "Blue", hex: "#2f6fdb" },
  { name: "Purple", hex: "#7b4fc9" },
  { name: "Pink", hex: "#ec6fa8" },
  { name: "Brown", hex: "#8a5a33" },
];

/** The undo step a colour change is recorded as: "Colour Body 3". */
export const colourStep = (bodyName: string): string => `Colour ${bodyName}`;

/**
 * A colour as typed or picked, as the file holds it ("#rrggbb" in lower
 * case): "#RGB" and "#RRGGBB" in either case are taken, with or without the
 * "#"; anything else is null.
 */
export function readColour(typed: string): string | null {
  const t = typed.trim().toLowerCase().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/.test(t)) return `#${[...t].map((c) => c + c).join("")}`;
  if (/^[0-9a-f]{6}$/.test(t)) return `#${t}`;
  return null;
}

/** "#rrggbb" as sRGB numbers 0 to 1 (each byte over 255). Bad input throws. */
export function rgbOf(hex: string): Rgb {
  if (!COLOUR_SHAPE.test(hex)) throw new Error(`${JSON.stringify(hex)} is not a colour written "#rrggbb" in lower case`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;
}

/** Body `bodyId`'s own colour, or null when it has none (it shows BODY_GREY). */
export const colourOf = (doc: Pick<DesignDocument, "colours">, bodyId: string): string | null => doc.colours?.[bodyId] ?? null;

/** The palette's name for a colour ("Orange"), else the colour itself ("#12abef"); "Grey" for none. */
export function colourWords(hex: string | null): string {
  if (hex === null) return "Grey";
  return PALETTE.find((p) => p.hex === hex)?.name ?? hex;
}

/**
 * The document with body `bodyId` coloured `colour` ("#rrggbb", any case,
 * as `readColour` takes it), or back to grey (null). The same document back
 * when nothing changes. Refuses (throws) an id that is not a body of the
 * design, as the eye does (`checkBodyOf`), and a colour that is not one.
 */
export function setBodyColour(doc: DesignDocument, bodyId: string, colour: string | null): DesignDocument {
  checkBodyOf(doc, bodyId, "colour");
  const hex = colour === null ? null : readColour(colour);
  if (colour !== null && hex === null) throw new Error(`${JSON.stringify(colour)} is not a colour: give one as #rrggbb`);
  if (colourOf(doc, bodyId) === hex) return doc;
  const { colours, ...rest } = doc;
  const left = Object.fromEntries(Object.entries(colours ?? {}).filter(([id]) => id !== bodyId));
  if (hex !== null) left[bodyId] = hex;
  return Object.keys(left).length === 0 ? rest : { ...rest, colours: left };
}

/** A body as drawn: its id and how many faces its view has. */
export interface DrawnBody {
  body: string;
  view: { faces: number };
}

/**
 * Each face of a mesh joined from `bodies` in this order (scene.ts
 * `joinBodies`), its body's colour (sRGB 0 to 1), or null where the body has
 * none (the view's own grey): what the viewport paints under overlays and
 * the selection's tint.
 */
export function faceColours(bodies: readonly DrawnBody[], doc: Pick<DesignDocument, "colours">): (Rgb | null)[] {
  const out: (Rgb | null)[] = [];
  for (const b of bodies) {
    const hex = colourOf(doc, b.body);
    const rgb = hex === null ? null : rgbOf(hex);
    for (let f = 0; f < b.view.faces; f++) out.push(rgb);
  }
  return out;
}
