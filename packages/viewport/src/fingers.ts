// Which pointers are down on one view's canvas (touch hunt 22 Dec 2026), so
// a press on the view is judged by what is on the view and not by the whole
// page: `isPrimary` is one finger for the page, so with a thumb resting on a
// bar beside the view no tap picked and no handle could be dragged. `Fingers`
// keeps the count, as numbers only; viewer.ts `watchFingers` acts on it.
//
// The rules, in the order `press` applies them:
// 1. The page's first finger (isPrimary) means every finger counted before it
//    is gone, whether its lift was heard or not.
// 2. A finger landing while a pen or a mouse button works on the view is a
//    palm: muted. Nothing on the view hears it, nor its moves and its lift.
// 3. A second pointer while one drags a handle: when both are fingers and the
//    first has not left its spot yet, the two are a pinch that happened to
//    begin on the handle, so the handle is let go and the camera gets both
//    ("pinch"); else the newcomer is muted and the drag goes on.
// 4. A pen or mouse pressed while fingers rest on the view takes over: those
//    fingers are muted ("takeover").
import { isClick } from "./picking.ts";

/** What Fingers needs of a PointerEvent. */
export interface Press {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  clientX: number;
  clientY: number;
}

interface Down {
  touch: boolean;
  start: { x: number; y: number };
  at: { x: number; y: number };
  /** Whether it has moved further than a click may since it was pressed. */
  strayed: boolean;
  muted: boolean;
}

/** What a press on the canvas is: the first there, one more, one nobody hears, or one that changes who drives the camera. */
export type PressKind = "first" | "more" | "muted" | "pinch" | "takeover";

export class Fingers {
  private down = new Map<number, Down>();

  /** A press on the canvas; `held` is the pointer dragging a handle now, or null. */
  press(e: Press, held: number | null): PressKind {
    const touch = e.pointerType === "touch";
    if (touch && e.isPrimary) for (const [id, d] of [...this.down]) if (d.touch) this.down.delete(id);
    this.down.delete(e.pointerId); // pressed again, so its last release was never heard
    const others = [...this.down.values()].filter((d) => !d.muted);
    const kind = this.kindOf(touch, held === e.pointerId ? null : held, others);
    if (kind === "takeover") for (const d of others) d.muted = true;
    const at = { x: e.clientX, y: e.clientY };
    this.down.set(e.pointerId, { touch, start: at, at, strayed: false, muted: kind === "muted" });
    return kind;
  }

  private kindOf(touch: boolean, held: number | null, others: readonly Down[]): PressKind {
    const holder = held === null ? undefined : this.down.get(held);
    if (holder) return touch && holder.touch && !holder.strayed ? "pinch" : "muted";
    if (touch && others.some((d) => !d.touch)) return "muted";
    if (!touch && others.some((d) => d.touch)) return "takeover";
    return others.length === 0 ? "first" : "more";
  }

  /** A pointer moved; true when nobody may hear it. */
  move(e: Press & { buttons: number }): boolean {
    const d = this.down.get(e.pointerId);
    if (!d) return false;
    // A mouse or pen moving with nothing pressed was let go somewhere else (viewer.ts releaseLost).
    if (!d.touch && e.buttons === 0) return this.down.delete(e.pointerId), false;
    d.at = { x: e.clientX, y: e.clientY };
    if (!isClick(d.start, d.at)) d.strayed = true;
    return d.muted;
  }

  /** A pointer lifted or was called off: whether nobody may hear it, and whether it was a finger's tap (its lift is followed by a click). */
  release(e: Press): { muted: boolean; tap: boolean } {
    this.move({ ...e, buttons: 1 });
    const d = this.down.get(e.pointerId);
    this.down.delete(e.pointerId);
    return { muted: d?.muted === true, tap: d !== undefined && d.touch && !d.muted && !d.strayed };
  }

  /** A pointer let go away from the canvas. */
  forget(pointerId: number): void {
    this.down.delete(pointerId);
  }

  /** Where a pointer down on the canvas is now, or null. */
  at(pointerId: number): { x: number; y: number } | null {
    return this.down.get(pointerId)?.at ?? null;
  }
}

/** How long after a tap its click may still come (ms); browsers send it at once, a busy phone a little later. */
export const TAP_CLICK_MS = 700;

/**
 * A finger's tap on `canvas` has just been acted on. The browser sends that tap's click only now, to whatever is under
 * the finger by then: with Move open, a tap on the part opened the Properties sheet, Undo rose with it under the
 * finger, and the same tap pressed Undo (C5-1). So the one click still to come, with its mouse press, is dropped unless
 * it lands on the canvas. The next press of anything ends the wait; a click made by script or a key (detail 0) is let through.
 */
export function dropTapClick(canvas: HTMLElement, ms = TAP_CLICK_MS): void {
  const window = canvas.ownerDocument.defaultView;
  if (!window) return;
  const done = new AbortController();
  const timer = setTimeout(() => done.abort(), ms);
  const end = () => (clearTimeout(timer), done.abort());
  const stray = (e: Event) => (e as MouseEvent).detail !== 0 && e.target !== canvas;
  const on = { capture: true, signal: done.signal };
  const drop = (e: Event) => {
    if (!stray(e)) return;
    e.preventDefault(); // a mouse press on a number box would give it the focus and raise the keyboard
    e.stopImmediatePropagation();
  };
  window.addEventListener("pointerdown", end, on);
  window.addEventListener("mousedown", drop, on);
  window.addEventListener("mouseup", drop, on);
  window.addEventListener("click", (e) => {
    if ((e as MouseEvent).detail === 0) return;
    drop(e);
    end();
  }, on);
}
