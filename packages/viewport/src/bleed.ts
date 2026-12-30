// A 3D view whose picture carries on under what stands round it: on a wide window the tools, the tree and the timeline
// float over one scene that fills the window, instead of boxing it in. The view itself (its element) keeps its place in
// the page, between the panels, and everything is still framed in, measured from and picked in it: a part fitted to the
// view is whole and in the middle of what can be seen. Only the canvas is bigger, and the camera draws the extra with
// three.js's view offset (as cover.ts does under a phone's sheet), so nothing in the view moves by a pixel for it.
// A page asks for it in its styles: `--view-bleed: window` on the view's element (packages/ui tool-dock.css).

import type { ViewWindow } from "./cover.ts";

/** How many px the canvas runs past the view on each side. */
export interface Bleed {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const NO_BLEED: Bleed = Object.freeze({ left: 0, top: 0, right: 0, bottom: 0 });

/** From a view at `view` (client px) out to a window `width` by `height`; never less than none on a side. */
export function bleedTo(view: { left: number; top: number; right: number; bottom: number }, width: number, height: number): Bleed {
  const out = { left: view.left, top: view.top, right: width - view.right, bottom: height - view.bottom };
  if (!Object.values(out).every(Number.isFinite)) return NO_BLEED;
  const some = (n: number) => Math.max(0, Math.round(n));
  const bleed = { left: some(out.left), top: some(out.top), right: some(out.right), bottom: some(out.bottom) };
  return bleed.left + bleed.top + bleed.right + bleed.bottom === 0 ? NO_BLEED : bleed;
}

/** The bleed `element` asks for in its styles, its place being `box`. */
export function bleedOf(element: HTMLElement, box: { left: number; top: number; right: number; bottom: number }): Bleed {
  const page = element.ownerDocument.defaultView;
  if (!page || page.getComputedStyle(element).getPropertyValue("--view-bleed").trim() !== "window") return NO_BLEED;
  // The page's own room, not innerWidth: on a phone that grows with anything wider than the page, this canvas too, and the page with it.
  const { clientWidth, clientHeight } = element.ownerDocument.documentElement;
  return bleedTo(box, clientWidth, clientHeight);
}

/** The camera's window (cover.ts) for a `width` by `height` view whose canvas runs past it by `bleed`: the same lens, more of its picture. */
export function bledWindow(lens: ViewWindow, width: number, height: number, bleed: Bleed): ViewWindow {
  if (bleed === NO_BLEED) return lens;
  const [full, shown] = lens.offset ? [lens.offset[0], lens.offset[1]] : [width, height];
  return { aspect: lens.aspect, offset: [full, shown, -bleed.left, -bleed.top, width + bleed.left + bleed.right, height + bleed.top + bleed.bottom] };
}
