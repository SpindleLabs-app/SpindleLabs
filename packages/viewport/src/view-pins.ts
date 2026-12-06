// Pinned labels (TestLab H5a, the "world point to screen place" T5c5b was missing): elements a workspace makes and
// owns, each kept over a point of the world on the main view as the camera moves (`place`, every frame the main view
// draws, doing nothing while the camera and the pins are still). The viewport only places them: their look and their
// clicks are the workspace's. A point behind the camera, past the far plane or off the canvas hides its element (the
// layer clips what overhangs). Placed by `left`/`top` in pixels from the view's top left, so the element's own CSS
// keeps `transform` for where it sits against its point (above it, centred, ...).

import type { ViewPin } from "@fission/core";

export class ViewPins {
  readonly root: HTMLElement;
  private shown: ViewPin[] = [];
  /** What the pins were last placed for: the camera's state and the pins' points, so a still view moves nothing. */
  private placedFor = "";

  constructor(host: HTMLElement) {
    this.root = host.ownerDocument.createElement("div");
    this.root.className = "view-pins";
    // The layer takes no pointer (the view under it still hears every press); a pin's own CSS lets it take its clicks.
    // Just after the view's canvas and with no z-index of its own: over the canvas, under everything the view puts
    // over it after (the overlays' legend, the view cube, the bottom bar's controls), which stay on top of a label.
    this.root.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
    const canvas = host.querySelector(":scope > canvas");
    if (canvas) canvas.after(this.root);
    else host.prepend(this.root);
  }

  /** Replaces the pins shown (an element shown again is kept where it is in the layer); an empty list takes them all away. */
  show(pins: readonly ViewPin[]) {
    const keep = new Set(pins.map((p) => p.element));
    for (const old of this.shown) if (!keep.has(old.element)) old.element.remove();
    for (const p of pins) if (p.element.parentNode !== this.root) this.root.append(p.element);
    this.shown = [...pins];
    this.placedFor = "";
  }

  /** How many pins are shown, and how many of them are in sight now (the viewer says both on its element for the e2e test). */
  counts(): { pins: number; seen: number } {
    return { pins: this.shown.length, seen: this.shown.filter((p) => !p.element.hidden).length };
  }

  /**
   * Puts each pin over its point: `screen` gives each world point's spot in the view's pixels (null: behind the camera
   * or past the far plane), `size` the view's width and height; a spot outside them hides its pin.
   */
  place(key: string, size: { width: number; height: number }, screen: (points: readonly (readonly number[])[]) => ({ x: number; y: number } | null)[]) {
    const points = this.shown.map((p) => p.world.join(","));
    const now = `${key}|${size.width}x${size.height}|${this.shown.map((p) => p.id).join(",")}|${points.join(";")}`;
    if (this.placedFor === now) return;
    this.placedFor = now;
    const at = screen(this.shown.map((p) => p.world));
    this.shown.forEach((pin, k) => {
      const p = at[k];
      const seen = p !== null && p !== undefined && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height;
      pin.element.hidden = !seen;
      if (seen) {
        pin.element.style.left = `${p.x.toFixed(1)}px`;
        pin.element.style.top = `${p.y.toFixed(1)}px`;
      }
    });
  }
}
