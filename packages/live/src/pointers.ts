// Live pointers (LV1f): where each person's pointer is on the model, as the page draws it. Pure, no page and no clock
// of its own: the page hands in what the link hears and the time of each frame, and gets back where to draw each
// pointer and how strongly.
//
// The feel (the plan's headline rule: calm, smooth): a pointer comes at most 4 times a second (link.ts POINTER_GAP_MS,
// kept low for Supabase's Free plan message count), so drawn as heard it would jump. Instead each drawn pointer eases toward the newest place heard, closing the same share
// of the gap in the same time whatever the frame rate (an exponential ease with time constant POINTER_EASE_MS), so it
// glides and never overshoots. A pointer still for POINTER_STILL_MS fades out over POINTER_FADE_MS; one heard again after
// fading out (or heard for the first time) appears where it is, fading in, rather than gliding from where it was left.
// Places go over the air in whole tenths of a millimetre (messages.ts), the quantising done here both ways.

import { AIR_COORD_MAX, type PointerMessage } from "./messages.ts";

export type Point = [number, number, number];

/**
 * The ease's time constant, ms: after this long a drawn pointer has closed 1 − 1/e (63%) of its gap; after 3× it, 95%.
 * A pointer gap (250 ms) closes 92%, so a pointer being swept keeps gliding into the next place rather than waiting.
 */
export const POINTER_EASE_MS = 100;
/** A pointer not moved for this long starts to fade, ms. */
export const POINTER_STILL_MS = 3000;
/** How long a still pointer takes to fade out, ms. */
export const POINTER_FADE_MS = 600;
/** How long an appearing pointer takes to fade in, ms. */
export const POINTER_APPEAR_MS = 150;

/** A place in mm as the whole tenths of a millimetre a pointer or look carries; null for a number that isn't finite or is beyond AIR_COORD_MAX. */
export function toTenths(mm: number): number | null {
  const t = Math.round(mm * 10);
  // NaN and ±Infinity fail the comparison below too (NaN compares false), so they come out null.
  // Math.round(-0.04) is -0, which JSON writes as 0 anyway; keep it a plain 0.
  return Math.abs(t) <= AIR_COORD_MAX ? t + 0 : null;
}

/** The pointer message for a place on the model (mm), or null when the place can't be said (not finite, too far out). */
export function pointerAt(session: string, user: string, at: readonly number[]): PointerMessage | null {
  if (at.length !== 3) return null;
  const [x, y, z] = at.map(toTenths);
  if (x === null || y === null || z === null) return null;
  return { type: "pointer", session, user, x, y, z };
}

/** A pointer or look's place back in mm. */
export function inMm(m: { x: number; y: number; z: number }): Point {
  return [m.x / 10, m.y / 10, m.z / 10];
}

/** How strongly a pointer is drawn (0…1), `sinceMoved` ms after it last moved and `sinceAppeared` ms after it appeared. */
export function pointerOpacity(sinceMoved: number, sinceAppeared: number): number {
  const fadeIn = Math.min(1, Math.max(0, sinceAppeared / POINTER_APPEAR_MS));
  const fadeOut = Math.min(1, Math.max(0, 1 - (sinceMoved - POINTER_STILL_MS) / POINTER_FADE_MS));
  return Math.min(fadeIn, fadeOut);
}

/** The share of the gap an ease closes in `dt` ms (0 for none or a clock going back). */
export function easeShare(dt: number): number {
  return 1 - Math.exp(-Math.max(0, dt) / POINTER_EASE_MS);
}

/** One pointer as drawn this frame. */
export interface ShownPointer {
  user: string;
  at: Point;
  opacity: number;
}

interface Track {
  target: Point;
  shown: Point;
  movedAt: number;
  appearedAt: number;
}

/** Whether a pointer has faded out by `now`: still for the whole of POINTER_STILL_MS and POINTER_FADE_MS. */
const fadedOut = (t: Track, now: number) => now - t.movedAt >= POINTER_STILL_MS + POINTER_FADE_MS;

/** Everyone's pointers: heard places in, drawn places out. */
export class PointerTracks {
  private tracks = new Map<string, Track>();
  private last: number | null = null;

  /** A pointer heard from `user` at `at` (mm) at time `now` (ms). */
  heard(user: string, at: readonly number[], now: number): void {
    if (at.length !== 3 || !at.every(Number.isFinite)) return;
    const target: Point = [at[0], at[1], at[2]];
    const t = this.tracks.get(user);
    if (!t || fadedOut(t, now)) {
      // New, or faded out: appear where it is now.
      this.tracks.set(user, { target, shown: [...target], movedAt: now, appearedAt: now });
      return;
    }
    if (t.target[0] === target[0] && t.target[1] === target[1] && t.target[2] === target[2]) return; // not moved
    t.target = target;
    t.movedAt = now;
  }

  /** Someone left, or their pointer is to go at once (a session ended). */
  gone(user: string): void {
    this.tracks.delete(user);
  }

  /** Everyone's pointers gone. */
  clear(): void {
    this.tracks.clear();
    this.last = null;
  }

  /** Whether anyone's pointer is still drawn (or moving): the page keeps drawing frames while so. */
  busy(): boolean {
    return this.tracks.size > 0;
  }

  /**
   * A frame at time `now` (ms): every drawn pointer eased toward its newest place by the time since the last frame, and
   * how strongly each is drawn; pointers faded out are let go (not listed, and `busy` false once none is left).
   */
  step(now: number): ShownPointer[] {
    const share = this.last === null ? 1 : easeShare(now - this.last);
    this.last = now;
    const out: ShownPointer[] = [];
    for (const [user, t] of this.tracks) {
      if (fadedOut(t, now)) {
        this.tracks.delete(user);
        continue;
      }
      const opacity = pointerOpacity(now - t.movedAt, now - t.appearedAt);
      t.shown = t.shown.map((s, k) => s + (t.target[k] - s) * share) as Point;
      out.push({ user, at: [t.shown[0], t.shown[1], t.shown[2]], opacity });
    }
    return out;
  }
}
