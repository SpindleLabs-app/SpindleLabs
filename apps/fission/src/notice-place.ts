// Where the app's one notice (app-notice.ts) sits: just above the bottom bar, never over it (Ben's rule; LV2d found the
// notice covering the view's controls at 375 and 1280 px). Pure, so e2e/notice-place.test.mjs works it by hand.

/**
 * The bottom bar the notice must never cover (Ben's rule): the timeline, the view's own controls and the phone's
 * Undo/Redo pair. Each pane has its own view controls (split view), so every one is looked at.
 */
export const BOTTOM_BAR = "#timeline, .view-controls, #undo-redo";
/** The gap between the notice and the bar under it, px (as the notice's 56 px over the timeline before LV2d). */
export const NOTICE_GAP = 8;

type Box = { top: number; height: number; width: number };

/**
 * The notice's distance from the window's bottom edge, px: NOTICE_GAP above the highest bar in the lower half of a
 * window `height` tall (a bar higher up, such as the desktop's Undo/Redo in the top bar, is not under the notice), or
 * null when no bar shows there (the style sheet's own place then).
 */
export function noticeBottom(height: number, bars: readonly Box[]): number | null {
  let top = Infinity;
  for (const b of bars) if (b.width > 0 && b.height > 0 && b.top >= height / 2 && b.top < top) top = b.top;
  return top === Infinity ? null : Math.round(height - top + NOTICE_GAP);
}
