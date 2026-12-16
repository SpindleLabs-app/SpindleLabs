// The saved shapes shown while an opened package rebuilds (.spindle plan PR 5a2). A package's mesh cache is drawn at
// once, grey and see-through, with a note over the view saying they are the saved shapes and the design is being
// rebuilt; the rebuild then takes their place (the cache always loses: Viewer.showSavedShapes). Nothing in them can be
// picked, measured or exported, and they go whatever the rebuild comes to, failed items too. The note goes with them.
// A cache made by another kernel build is shown the same way and rebuilt the same way; a stale or damaged one never
// reaches here (the reader drops it). The comparison after the rebuild is mesh-cache-check.ts.

import type { ReadMeshCache } from "@fission/open-format";

/** The note's words while the saved shapes show. */
export const SAVED_SHAPES_WORDS = "Showing the saved shapes while the design rebuilds…";

/** What the shell needs of the viewer: draw the shapes (null takes them away, `gone` heard once they go) and frame them. */
export interface SavedShapesView {
  showSavedShapes(shapes: ReadMeshCache["bodies"] | null, gone?: () => void): void;
  fit(): unknown;
}

/** The saved shapes on show: `end` takes them and the note away (nothing if they went already). */
export interface SavedShapesShown {
  end(): void;
  /** Whether they still show. */
  readonly showing: boolean;
}

/**
 * Shows `cache`'s bodies in `view` with the note in `host` (the view's element), framed from the home view as the
 * rebuild will be, so the picture doesn't jump when it lands. The note goes when the shapes go, for any reason: the
 * next body drawn (the rebuild), another project, or `end`. A cache with no body shows nothing and no note.
 */
export function showSavedShapes(view: SavedShapesView, host: HTMLElement, cache: ReadMeshCache): SavedShapesShown {
  let showing = false;
  const note = host.ownerDocument.createElement("div");
  note.className = "saved-shapes-note";
  note.setAttribute("role", "status");
  note.textContent = SAVED_SHAPES_WORDS;
  const gone = () => {
    showing = false;
    note.remove();
  };
  if (cache.bodies.length > 0) {
    showing = true;
    host.append(note);
    view.showSavedShapes(cache.bodies, gone);
    if (showing) view.fit();
  }
  return {
    end: () => {
      if (showing) view.showSavedShapes(null); // calls `gone`
    },
    get showing() {
      return showing;
    },
  };
}
