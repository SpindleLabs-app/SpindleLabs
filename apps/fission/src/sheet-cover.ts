// The 3D view framed above a phone sheet that stays open (UI review R2b). On a
// phone, TestLab's set-up is a sheet over the bottom of the view that stays
// open while the part is turned and tapped (its slot carries
// data-sheet-stays="true", set by the workspace). While one is open the view
// frames the strip above it (packages/viewport cover.ts), so the part is not
// hidden under the sheet. A sheet that shuts at the first tap on the view
// (Design's) is left as it was: the view would jump under the finger that
// shut it.

/** What the cover needs to know of one sheet. */
export interface SheetState {
  /** Its slot is marked to stay open while the view is used (data-sheet-stays="true"). */
  stays: boolean;
  /** It is on screen as a sheet (open, laid out over the view). */
  shown: boolean;
  /** Its top edge in client px, as laid out (a drag's transform not counted). */
  top: number;
}

/** The top edge of the highest staying sheet on screen, or null when none is: what the viewer's setCover takes. */
export function sheetCoverTop(sheets: readonly SheetState[]): number | null {
  let top: number | null = null;
  for (const s of sheets) if (s.stays && s.shown && Number.isFinite(s.top) && (top === null || s.top < top)) top = s.top;
  return top;
}

/**
 * Keeps `setCover` told where a staying sheet among `ids` starts while `phone` matches (null otherwise), each time a
 * sheet opens, shuts, changes size or is marked, and when the window changes. The slots are looked up each time, as a
 * workspace's mount replaces them.
 */
export function watchSheetCover(doc: Document, phone: MediaQueryList, ids: readonly string[], setCover: (top: number | null) => void): void {
  const view = doc.defaultView;
  let last: number | null | undefined;
  let queued = false;
  const sized = new ResizeObserver(() => queue());
  let watched: HTMLElement[] = [];
  const state = (el: HTMLElement): SheetState => {
    const style = view?.getComputedStyle(el);
    const shown = el.getClientRects().length > 0 && style?.position === "absolute";
    // offsetTop is the laid-out place in the workspace, so a sheet being dragged down (a transform) keeps the view still.
    const parent = el.offsetParent instanceof HTMLElement ? el.offsetParent.getBoundingClientRect().top + el.offsetParent.clientTop : 0;
    return { stays: el.dataset.sheetStays === "true", shown, top: parent + el.offsetTop };
  };
  const update = () => {
    queued = false;
    const els = ids.map((id) => doc.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    if (els.some((el, i) => el !== watched[i]) || els.length !== watched.length) {
      sized.disconnect();
      for (const el of els) sized.observe(el);
      watched = els;
    }
    const top = phone.matches ? sheetCoverTop(els.map(state)) : null;
    if (top === last) return;
    last = top;
    setCover(top);
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    (view?.requestAnimationFrame ?? ((f: () => void) => setTimeout(f, 0)))(update);
  };
  const workspace = doc.getElementById("workspace") ?? doc.body;
  new MutationObserver(queue).observe(workspace, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "data-sheet-stays", "data-browser", "data-properties", "style", "class"] });
  view?.addEventListener("resize", queue);
  phone.addEventListener("change", queue);
  update();
}
