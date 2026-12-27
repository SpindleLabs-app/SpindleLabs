// A row that scrolls sideways says so (UI review 2026-11-18, finding 12): at phone width the workspace's toolbar is one
// row you swipe (theme.css; the sketch row too, SL #672), and cut off at the screen's edge ("MODIF…") it gave no sign
// that more lay past it. `watchScrollMore` keeps `data-more` on the row: "left", "right", both or empty, for the sides
// with tools out of sight; styles/scroll-more.css fades those edges (the left not where Search is
// pinned). The shell watches the toolbar and the view bar. The row itself is not changed.

/** Pixels of slack: a row scrolled to within this of its end counts as at the end (fractional scroll positions at zoom). */
export const SLACK = 1;

/** The sides of a sideways-scrolling row with more out of sight, from its three widths: hand-checked in the tests. */
export function moreSides(scrollLeft: number, clientWidth: number, scrollWidth: number): string {
  const sides: string[] = [];
  if (scrollLeft > SLACK) sides.push("left");
  if (scrollLeft + clientWidth < scrollWidth - SLACK) sides.push("right");
  return sides.join(" ");
}

/** The most of an edge that fades, in px. */
export const FADE = 40;

/** How much of the row's left and right edges to fade, in px: as much as lies past each, at most FADE, so a tool all but in sight is not dimmed. */
export function fadeWidths(scrollLeft: number, clientWidth: number, scrollWidth: number): [left: number, right: number] {
  const fade = (past: number) => Math.round(Math.min(FADE, Math.max(0, past)));
  return [fade(scrollLeft), fade(scrollWidth - clientWidth - scrollLeft)];
}

/** Keeps `data-more` and the fades' widths (`--scroll-more-left`, `--scroll-more-right`) on `row` current as it scrolls, resizes or its tools change; returns a function that stops it. */
export function watchScrollMore(row: HTMLElement): () => void {
  row.classList.add("scroll-more");
  const update = () => {
    const sides = moreSides(row.scrollLeft, row.clientWidth, row.scrollWidth);
    if (row.dataset.more !== sides) row.dataset.more = sides;
    const [left, right] = fadeWidths(row.scrollLeft, row.clientWidth, row.scrollWidth);
    // Only when changed: the observer below hears the row's own style too.
    if (row.style.getPropertyValue("--scroll-more-left") !== `${left}px`) row.style.setProperty("--scroll-more-left", `${left}px`);
    if (row.style.getPropertyValue("--scroll-more-right") !== `${right}px`) row.style.setProperty("--scroll-more-right", `${right}px`);
  };
  const view = row.ownerDocument.defaultView;
  const sizes = view && "ResizeObserver" in view ? new view.ResizeObserver(update) : null;
  sizes?.observe(row);
  const tools = view && "MutationObserver" in view ? new view.MutationObserver(update) : null;
  tools?.observe(row, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style"] });
  row.addEventListener("scroll", update, { passive: true });
  update();
  return () => {
    sizes?.disconnect();
    tools?.disconnect();
    row.removeEventListener("scroll", update);
  };
}
