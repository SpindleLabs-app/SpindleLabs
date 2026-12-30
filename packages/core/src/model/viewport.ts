// DRAFT: will change as the real workspaces are built.
//
// The one 3D viewport every workspace draws into (@fission/viewport
// implements it). Switching workspaces keeps it, so the camera stays put.

import type { DisplayMesh, Outline } from "../kernel/kernel-types.ts";
import type { AnalysisOverlay } from "./overlay.ts";
import type { ImageRep, Plane } from "./representation.ts";

/** A sphere around a body: what the camera frames. */
export interface Framing {
  centre: [number, number, number];
  radius: number;
}

/**
 * What a click (not a camera drag) in the viewport hit: the kernel index of
 * the body's edge within a few pixels of the pointer (step 17c), else of the
 * face under it, or neither for empty space; and whether Shift was held. An
 * edge wins over the face behind it, so at most one of the two is set. The
 * workspace on show decides what that selects.
 */
export interface ViewportPick {
  face: number | null;
  /** Absent or null when no edge was picked. */
  edge?: number | null;
  /**
   * The offered corner picked (showCorners, Measure's 35e2l3), by its place
   * in the list offered; absent when none was. A corner wins over the
   * edges and faces at it, so with it set `edge` and `face` are null.
   */
  vertex?: number;
  /**
   * The offered origin plane clicked (showPlanes), by id; absent or null
   * when none was. While planes are offered a click picks the body's face
   * under the pointer whenever there is one (never an edge), else the
   * nearest offered plane: the planes are drawn behind the body (step 26d).
   */
  plane?: string | null;
  /**
   * Where on the picked face the pointer was, in the world (mm), when a
   * face was picked while planes are offered; absent otherwise. Design
   * names a face merged from several level faces by the one under it
   * (SL #502).
   */
  point?: readonly [number, number, number];
  /**
   * Where the pointer's ray first met the body on show, in the world (mm), on a click that picks the body (TestLab's
   * probe, H5a: the reading at the very spot tapped); absent when the ray met no face (a finger's tap that reached a
   * thin face beside it) or the click picked something else (an offered plane, a sketch, Extrude's outlines).
   */
  hit?: readonly [number, number, number];
  shift: boolean;
  /**
   * The second click of a double-click, or of a finger's double-tap, on the
   * view (viewport's double-pick.ts); absent for a single click. Design takes
   * it as a pick of the whole body under it (Ben's idea, 2026-11-04).
   */
  double?: true;
  /**
   * "Next face here" (TestLab H5g2): on a finger's tap while only faces can be picked (pickWants "faces") that lands on
   * the spot of the tap before it (viewport picking.ts tapsAgain: within a double-tap's reach, the view unchanged),
   * every face under the finger: `face` first, then each other face the tap's ray meets, once, nearest first, from
   * either side (the back of the part too). Absent on any other click. A workspace that ignores it picks as before.
   */
  under?: readonly number[];
}

/** An element kept over a point of the world on the main view (SharedViewport.showPins): its id, its point (mm), the element. */
export interface ViewPin {
  id: string;
  world: readonly [number, number, number];
  element: HTMLElement;
}

/** A point in a sketch plane's own 2D frame, in mm. */
export type SketchXY = readonly [number, number];

/**
 * What a click on the body can pick now (SharedViewport.pickWants): anything (a corner offered, an edge, a face), or
 * only faces (no corner or edge can take the click, and a finger's tap reaches a face too thin to hit), or whole bodies
 * (TestLab's part to test: the face right under the pointer says which body, so a thin face of the body beside it never
 * takes a finger's tap; a tap just off the part reaches the nearest).
 */
export type PickWants = "any" | "faces" | "bodies";

/**
 * A sketch as the viewport draws it (step 21c): its lines in its plane's
 * frame (x along `xAxis`, y along normal × xAxis), drawn over the body.
 * The sketch being edited also has its grid (spacing in mm), its points
 * and what the tool would draw at the pointer (the line tool's rubber
 * band, a rectangle's four sides), empty when it would draw nothing,
 * and where the pointer snapped (Design's snap.ts): its marks, drawn over
 * everything, and the snap in words ("endpoint 10,0"), absent on the grid.
 * `gridSnap` says points snap to the grid (sketch feel SF1), so the grid
 * drawn is the snapping one's multiples; without it the grid drawn is
 * powers of ten, adapting to the zoom (SF2).
 */
export interface SketchDrawing {
  plane: Plane;
  /**
   * Which way the sketch faces against its plane's normal (step 26d): −1
   * for a sketch on a back or bottom face, whose frame keeps the world's
   * axes (so its normal points into the body) and which is looked at from
   * the other side; absent means +1.
   */
  side?: 1 | -1;
  lines: readonly (readonly [SketchXY, SketchXY])[];
  /**
   * Its construction curves (step 47f, Design's construction.ts), already
   * cut into dashes, drawn in a colour of their own while it is edited and
   * as its lines are otherwise. Not in `lines`; absent when none.
   */
  construction?: readonly (readonly [SketchXY, SketchXY])[];
  /**
   * A finished sketch whose plane is lost (step 26e: its face is gone, so
   * it stays where it was): drawn red, as the reference app draws a lost
   * profile. Absent means drawn as usual.
   */
  lost?: true;
  /**
   * Edges of bodies projected into it (step 27d), drawn in a colour of
   * their own: its projected curves as segments, and the points of edges
   * seen end on. Absent means none. Not in `lines`.
   */
  projected?: { lines: readonly (readonly [SketchXY, SketchXY])[]; points: readonly SketchXY[] };
  /**
   * `picks` (step 27d, the Project tool): while it is edited, a click or a
   * hover also says which body edge or face is under the pointer
   * (SketchPointer `edge`, `face`), and lights it as a hover does.
   * `picked` and `hover` (the Select tool, Design's sketch-select.ts): the
   * curves selected, drawn lit, and the one under the pointer, drawn
   * lighter, as segments; each absent when none.
   */
  editing?: {
    grid: number;
    gridSnap?: boolean;
    points: readonly SketchXY[];
    preview: readonly (readonly [SketchXY, SketchXY])[];
    snap?: { label: string; marks: readonly (readonly [SketchXY, SketchXY])[] };
    picks?: true;
    picked?: readonly (readonly [SketchXY, SketchXY])[];
    hover?: readonly (readonly [SketchXY, SketchXY])[];
    /**
     * The sketch's constraints (step 47d2, Design's constraint-tool.ts): each
     * one's mark as segments, and `fighting`, the marks and curves of the
     * constraints and arcs that fought the one just refused, drawn red.
     * `constraintCount` is how many constraints the sketch holds. Each absent when none.
     */
    constraints?: readonly (readonly [SketchXY, SketchXY])[];
    fighting?: readonly (readonly [SketchXY, SketchXY])[];
    constraintCount?: number;
    /**
     * The sketch's dimensions' values (step 47e): each one's words ("12.5",
     * "R 4", "⌀ 10") at its spot, by the constraint's id, `fighting` when it
     * fought the one just refused. Absent when none.
     */
    labels?: readonly { id: string; at: SketchXY; text: string; fighting?: boolean }[];
    /**
     * The points a press drags (step 47d3, the Select tool): a press within
     * a pick's reach of one on screen grabs the nearest (SketchPointer
     * `grab`). Absent when none can be.
     */
    grab?: readonly SketchXY[];
  };
}

/** An origin plane drawn small at the origin to be picked (Create sketch); one not offered is drawn faint and can't be clicked. */
export interface OriginPlane {
  id: string;
  /** Written on the plane while it is offered ("Ground"); left out, it carries no name. */
  name?: string;
  plane: Plane;
  offered: boolean;
  /** Drawn round `plane.origin` (a construction plane offered for a sketch, step 59a3), else from it as the origin planes are. */
  centred?: boolean;
}

/** What the origin draws in the view (showOrigin): each axis shown or not, X, Y, Z, and the planes shown, by id ("origin-xy") with where each lies. */
export interface OriginShown {
  axes: readonly [boolean, boolean, boolean];
  /** `centred`: the square is drawn round `plane.origin` (a construction plane, step 59a2), else from it as the origin planes are. */
  planes: readonly { id: string; plane: Plane; centred?: boolean }[];
  /** The printer's build area, when its eye is open (Design's build-area.ts): left out when not shown. */
  buildArea?: BuildAreaShown;
}

/**
 * The printer's build area drawn in the view: the printable box from `lo` to `hi` (world mm, z up), its floor's front
 * strip and front-left corner kept clear (each [x0, y0, x1, y1] on the floor), and whether the bodies go outside it
 * (drawn red then).
 */
export interface BuildAreaShown {
  lo: readonly [number, number, number];
  hi: readonly [number, number, number];
  strip: readonly [number, number, number, number];
  corner: readonly [number, number, number, number];
  outside: boolean;
}

/** Every axis and no plane: the origin until a workspace says otherwise. */
export const ORIGIN_AT_FIRST: OriginShown = { axes: [true, true, true], planes: [] };

/**
 * The pointer over the sketch being edited: where it meets the sketch's
 * plane in its frame, or null (off the view, or looking along the plane),
 * and how big a screen pixel is on the plane there (mm), for snapping
 * within a few pixels; absent when the viewport can't tell.
 */
export interface SketchPointer {
  /**
   * `move` a hover, `click` a click; while the edited sketch offers points
   * to drag (SketchDrawing editing.grab, step 47d3), a press on one that
   * moves further than a click is `grab` (with `grab`, which one), then a
   * `drag` for each move while it is held and a `drop` when it is let go
   * (`cancelled` when the browser called it off). A press on one let go
   * without moving is a click as usual. The camera hears none of it.
   */
  kind: "move" | "click" | "grab" | "drag" | "drop";
  at: SketchXY | null;
  /** For a `grab`: the point pressed on, by its place in editing.grab. */
  grab?: number;
  /** For a `drop`: the browser called the drag off (pointercancel), so it comes to nothing. */
  cancelled?: true;
  pixel?: number;
  /**
   * While the edited sketch asks for picks (SketchDrawing editing.picks,
   * step 27d): the body edge under the pointer, else its face, as a pick
   * names them (joined indices); null for none. Absent otherwise.
   */
  edge?: number | null;
  face?: number | null;
  /** A click with Shift held (the sketch's Select tool adds to its picks); absent for a move or without Shift. */
  shift?: true;
  /** A click made by a finger (the Select tool reaches further for one); absent for a mouse or pen. */
  touch?: true;
}

/** A closed sketch outline Extrude offers to pick in the view (UX1b), by its sketch's id, in its plane's frame (as sketch_outline gives it). */
export interface OfferedProfile {
  id: string;
  plane: Plane;
  outline: Outline;
  /** A flat face of a body (UX1c), drawn only under the pointer or chosen: the body shows it already. */
  face?: boolean;
  /** A sketch region that can't be extruded (step 48), drawn marked, and why in plain words (shown on hover, and said when it is clicked). */
  refused?: string;
}

/**
 * Extrude's distance arrow (UX1b, Fusion's): it lies on the line base +
 * s·direction (direction a unit vector; s > 0 the way an unflipped extrude
 * goes), with its foot at s = `distance`, the extrude's end, pointing on
 * the way the extrude goes (back down the line for a negative distance).
 */
export interface ExtrudeArrow {
  base: [number, number, number];
  direction: [number, number, number];
  distance: number;
}

/** What Extrude shows in the view while its panel is open (UX1b). */
export interface ExtrudeShow {
  /** The outlines a click picks, drawn as see-through fills on their planes (brighter under the pointer, brightest when chosen). */
  profiles: readonly OfferedProfile[];
  chosen: string | null;
  /** The other profiles chosen with it (several profiles extruded at once, Design data version 18), drawn chosen too. */
  alsoChosen?: readonly string[];
  /** The extrude as OK would make it, drawn see-through; null while there is none (nothing chosen yet, or the kernel refused it). */
  preview: DisplayMesh | null;
  arrow: ExtrudeArrow | null;
  /** The preview is a Cut (Extrude's Operation): drawn red, as Fusion draws what a cut takes away. */
  cut?: boolean;
  /** The preview is an Intersect (an Extrude's or Combine's): drawn amber, the colour of "only where they overlap is kept". */
  intersect?: boolean;
  /**
   * Only the arrow (and the preview) are Extrude's: clicks, hovers and the
   * menu pick on the bodies as usual, and only a drag of the arrow goes to
   * onExtrudePointer (Chamfer's distance arrow, which picks edges meanwhile).
   */
  pickBodies?: boolean;
}

/**
 * The pointer while Extrude is shown: a click on an offered outline, by
 * id (the nearest one the body doesn't hide), or on none (null), with
 * the body's face under the pointer when no outline is (`face`, joined
 * numbering, so a curved face can be refused in words; UX1c), `add` when
 * Ctrl, Cmd or Shift was held (adds or takes away a profile, as Fusion's
 * Ctrl-click; Design data version 18); or the
 * arrow dragged, with the distance where the pointer's ray passes nearest
 * the arrow's line (not snapped), `done` when the button is let go
 * (`cancelled` when the browser called the drag off: `distance` is then
 * the one at the press, to go back to).
 */
export type ExtrudePointer = { kind: "pick"; profile: string | null; face?: number | null; add?: true } | { kind: "drag"; distance: number; done: boolean; cancelled?: true };

/** A handle of the Move tool's gizmo (35e2c): the arrow along X, Y or Z, or the ring turning about it. */
export type MoveHandle = "x" | "y" | "z" | "turnX" | "turnY" | "turnZ";

/** Which tool's handles are shown (Ben, 2026-10-29: Move and Rotate are separate tools): Move's arrows or Rotate's grips; Scale (step 35e2) shows none, its factor typed. */
export type MoveKind = "move" | "rotate" | "scale";

/** What the Move or Rotate tool shows in the view while its panel is open (35e2c): Move's three arrows along X, Y and Z, or Rotate's three grips turning about them, at `centre` (mm), where the pivot ends up. */
export interface MoveHandlesShow {
  centre: [number, number, number];
  kind: MoveKind;
}

/**
 * A load's drag arrow (TestLab H5c3, SharedViewport.showAimArrows): standing on `foot` (mm) along unit `direction`,
 * the same length on screen at any zoom, drawn over everything.
 */
export interface AimArrow {
  id: string;
  foot: readonly [number, number, number];
  direction: readonly [number, number, number];
}

/**
 * An aim arrow dragged: where the pointer turns it (a unit vector from its foot, not snapped: the workspace snaps);
 * `done` when it is let go, and `cancelled` too when the browser called the drag off (the aim should go back).
 */
export interface AimPointer {
  id: string;
  direction: [number, number, number];
  done: boolean;
  cancelled?: true;
}

/**
 * A Move handle dragged (35e2c): how far since the press, not snapped:
 * along an arrow in mm (where the pointer's ray passes nearest the arrow's
 * line), round a ring in degrees (counter-clockwise looking down its axis,
 * counted on past a whole turn); `done` when the button is let go.
 */
export interface MovePointer {
  handle: MoveHandle;
  amount: number;
  done: boolean;
}

/**
 * What the viewport draws in the selection colour (step 17d): the whole
 * body, and faces and edges by kernel index. Indices the body on screen
 * does not have draw nothing. Analysis overlays stay visible under it.
 */
export interface ViewportHighlight {
  body: boolean;
  faces: readonly number[];
  edges: readonly number[];
}

/** Nothing highlighted. */
export const NO_HIGHLIGHT: ViewportHighlight = Object.freeze({ body: false, faces: [], edges: [] });

/** A corner of the view cube: an isometric view from that corner (front is −Y, right is +X). */
export type CornerView = `${"top" | "bottom"}-${"front" | "back"}-${"left" | "right"}`;

/** The standard views: "home" (three-quarter, the default), the six faces of the view cube and its eight corners. */
export type ViewName = "home" | "top" | "bottom" | "front" | "back" | "left" | "right" | CornerView;

/** A 3D printer's plate, shown under what is to be printed (`SharedViewport.showPlate`), in the design's mm. */
export interface PrinterPlate {
  /** The printable box's corners: the plate at `lo`'s height, `hi`'s the highest the printer reaches. */
  lo: readonly [number, number, number];
  hi: readonly [number, number, number];
  /** Parts of the plate the printer keeps for its own moves, each [x0, y0, x1, y1]. */
  kept: readonly (readonly [number, number, number, number])[];
  /** Written on it: the printer and the plate's size. */
  name: string;
  /** What is on it doesn't fit. */
  outside: boolean;
}

export interface SharedViewport {
  /** The element the viewport fills. */
  readonly element: HTMLElement;
  /**
   * The design is rebuilding (true) or done (false): meanwhile each view draws only the frames that show something
   * new (input, the camera moving) or 4 a second, so a big scene isn't drawn between every two kernel answers
   * (quiet-frames.ts). Never changes what is drawn. `owner`: who says so (each pane passes its own; quiet while any
   * one is). Absent on a stand-in view.
   */
  setQuiet?(on: boolean, owner?: object): void;
  showBody(mesh: DisplayMesh): void;
  /** The mesh on show now, whoever drew it (the very object given to showBody), so a workspace coming back knows whether its own still is. Absent on a stand-in view. */
  bodyShown?(): DisplayMesh | null;
  /**
   * Paints the body on show vertex by vertex (TestLab's results, T5b): `colours` are sRGB, 0 to 1, three a vertex of
   * the mesh last given to showBody, in place of its face colours, overlays and selection tints, until null or a new
   * body. A list of another length paints nothing. Absent on a stand-in view.
   */
  showColourMap?(colours: readonly number[] | null): void;
  /**
   * Paints each face of the body on show in its own colour (Design's body colours, step 66b): one sRGB colour (0 to 1)
   * or null (the view's grey) per face of the mesh last given to showBody, under overlays and the selection's tint,
   * until null or a new body. Absent on a stand-in view.
   */
  showFaceColours?(colours: readonly (readonly [number, number, number] | null)[] | null): void;
  /** Sphere around the current body (radius 0 if none); fit frames the finished sketches drawn too. */
  bodyFraming(): Framing;
  /** Frames the current body; returns what it framed (null if none). */
  fit(): Framing | null;
  /**
   * Frames the current body from the direction the camera already looks from (only pan and zoom change), as the Fit
   * button does; Design's own refit when a part outgrows the view uses it (SL #819 D-10). Left out, `fit` is used.
   */
  fitKeepAngle?(): Framing | null;
  /** A picture of the main view as it is on screen, without the view cube, as a PNG (File > Save picture); null when the browser can't make one. */
  picture?(): Promise<Blob | null>;
  /** Turns the camera to a standard view framing the current body; returns what it framed (null if none). */
  setView(name: ViewName): Framing | null;
  /** Frames the selection (as last shown) from the current direction; null, camera untouched, when nothing is selected. */
  fitSelection(): Framing | null;
  /**
   * Look At (sketch feel SF2): the camera square onto the plane, its y axis
   * up on screen, framing the body and the edited sketch (or 50 mm round
   * the plane's origin when there is neither); returns what it framed. The
   * camera is on the side the normal points to, or the other side for
   * `side` −1 (a sketch on a back or bottom face, step 26d), with up on
   * screen then the plane's y or −y, whichever the standard view looking
   * that way has nearer its up (a bottom face is seen as the bottom view
   * sees it, the front at the top).
   */
  lookAt(plane: Plane, side?: 1 | -1): Framing | null;
  /**
   * Turns the camera to face face `face` (an index of the body shown) square on from outside, framed round it, gliding
   * there in about half a second (at once under reduced motion; a press or the wheel stops it): TestLab's results card
   * shows where a face it names is. Returns what it framed; null, camera untouched, with no such face. Absent on a stand-in view.
   */
  lookAtFace?(face: number): Framing | null;
  /**
   * Turns the camera to a place on the body shown (a vertex of its mesh), seen from outside along the faces' normals
   * there and framed round it, gliding as lookAtFace: TestLab's heat card shows where its hottest and coldest are.
   * Returns what it framed; null, camera untouched, with no vertex there. Absent on a stand-in view.
   */
  lookAtPlace?(point: readonly number[]): Framing | null;
  /**
   * The camera glided to frame a ball `size` mm across round `point`, from the direction it looks now (live design's "look
   * here", a sketch's gap). Null, camera untouched, for a point or size that is not finite and positive. Absent on a stand-in view.
   */
  glideToPoint?(point: readonly number[], size: number): Framing | null;
  /** The named view, framed as setView frames it, glided to over `ms` (default about half a second) instead of jumped to; at once under reduced motion. Absent on a stand-in view. */
  glideToView?(name: ViewName, ms?: number): Framing | null;
  /** Escape on the view bar (U7b): Pan or Zoom lit goes back to Orbit, true; Orbit lit, nothing changes, false. Absent on a stand-in view. */
  leaveNavTool?(): boolean;
  /** The edited sketch's points on screen (pixels from the view's top left), so a box can keep clear of them. */
  editedScreenPoints(): { x: number; y: number }[];
  /** A point of the edited sketch's plane on screen (pixels from the view's top left); null with no sketch edited or the point behind the camera. */
  sketchScreenPoint(at: SketchXY): { x: number; y: number } | null;
  /**
   * Keeps elements the workspace made over points of the world on the main view as the camera moves (TestLab's probe
   * labels, H5a): each placed by its `left` and `top` in pixels from the view's top left, hidden while its point is
   * behind the camera or off the view; the layer takes no pointer, so an element takes clicks only if its own CSS says
   * so. Replaces the pins shown before; an empty list takes them all away. The shown workspace puts back an empty list on
   * hide. Absent on a stand-in view.
   */
  showPins?(pins: readonly ViewPin[]): void;
  /**
   * Draws drag arrows on the part (TestLab's loads, H5c3) and hears their drags: a press on one grabs it whatever the
   * navigation mode (neither the camera nor onPick hears it) and each move hands `onAim` the way it points now. Replaces
   * the arrows shown before; an empty list (or a null `onAim`) takes them away. The shown workspace puts back an empty
   * list on hide. Absent on a stand-in view.
   */
  showAimArrows?(arrows: readonly AimArrow[], onAim: ((pointer: AimPointer) => void) | null): void;
  /** Paints an analysis overlay on the current body (replaces one with the same id). */
  setOverlay(overlay: AnalysisOverlay): void;
  clearOverlay(id: string): void;
  /** Shows a printer's plate under the bodies in place of the ground's grid (SliceLab), null for the grid again. */
  showPlate?(plate: PrinterPlate | null): void;
  /** Draws the selection; it stays (across new bodies) until the next call. The shown workspace sets it and puts back NO_HIGHLIGHT on hide. */
  showSelection(highlight: ViewportHighlight): void;
  /**
   * Called on every click in the viewport; the shown workspace sets it and
   * puts back null on hide. While it is set, the face or edge under the
   * pointer is drawn hovered.
   */
  onPick: ((pick: ViewportPick) => void) | null;
  /**
   * Called on a right-click, or a finger held still (HOLD_MS), on the view
   * while onPick is set and nothing else hears the pointer (no Extrude,
   * sketch or offered planes): what is under it as a click would pick it
   * (`shift` false), and where on the screen (client pixels). Returns
   * whether it opened a menu: then the browser's own stays shut and the
   * held finger's release picks nothing. The shown workspace sets it and
   * puts back null on hide; absent, a right-click does nothing of the app's.
   */
  onMenu?: ((pick: ViewportPick, at: { x: number; y: number }) => boolean) | null;
  /**
   * What the shown workspace's clicks can pick now, asked at each click and hover (thin faces, 2026-11-19): TestLab
   * picking holds and loads, and Shell, say "faces". Absent or null: "any". The shown workspace sets
   * it with onPick and puts back null on hide.
   */
  pickWants?: (() => PickWants) | null;
  /**
   * Called when the face under a mouse changes while onPick is set (null: none, an edge, or the pointer gone), so a
   * workspace can light what a click there would take (TestLab: the whole body and its row). The shown workspace sets it
   * with onPick and puts back null on hide. Absent on a stand-in view.
   */
  onHover?: ((face: number | null) => void) | null;
  /** Draws these sketches (replacing the ones drawn before); an empty list draws none. While one is being edited the ground grid gives way to its own. */
  showSketches(drawings: readonly SketchDrawing[]): void;
  /**
   * Draws the origin planes small at the origin for picking (a click on an
   * offered one picks it); an empty list takes them away. `faces` (step
   * 26d) are the body's faces that can be picked as well (by index, as
   * picks give them): while planes are shown, the pointer lights only an
   * offered plane or one of these faces, never an edge.
   */
  showPlanes(planes: readonly OriginPlane[], faces?: readonly number[]): void;
  /**
   * Offers these points (world mm, the body's exact corners) to be picked
   * (Measure, 35e2l3): while offered, a click or hover within a few pixels
   * of one in sight (CORNER_PICK_PX, wider for a finger) picks it ahead of
   * an edge or face, the one under the pointer drawn as a dot; null offers
   * none.
   */
  showCorners(corners: readonly (readonly [number, number, number])[] | null): void;
  /**
   * Which of the origin's axes and planes the browser's eyes show
   * (Ben, 2026-10-29: an eye on everything): `axes` X, Y and Z, each drawn
   * from the origin as before or not; `planes` drawn as faint squares
   * from the origin (none at first, as in Fusion). Until called, every
   * axis shows and no plane does; a workspace that calls it puts that back
   * when it is put away.
   */
  showOrigin(shown: OriginShown): void;
  /**
   * Draws Extrude's outlines to pick, its preview and its arrow (UX1b);
   * null takes them away. While shown, clicks and arrow drags in the
   * viewport go to onExtrudePointer instead of onPick.
   */
  showExtrude(show: ExtrudeShow | null): void;
  /** Hears the pointer while Extrude is shown; the shown workspace sets it and puts back null on hide. */
  onExtrudePointer: ((pointer: ExtrudePointer) => void) | null;
  /**
   * Draws the Move tool's arrows and rings (35e2c); null takes them away.
   * While shown, a press on one drags it (whatever the navigation mode) and
   * the drag goes to onMovePointer, never to onPick.
   */
  showMoveHandles(show: MoveHandlesShow | null): void;
  /** Hears the Move handles' drags; the shown workspace sets it and puts back null on hide. */
  onMovePointer: ((pointer: MovePointer) => void) | null;
  /**
   * While set and a sketch is being edited (showSketches), clicks and
   * hovers over the viewport come here instead of onPick, with where they
   * meet that sketch's plane. The shown workspace sets it and puts back
   * null on hide.
   */
  onSketchPointer: ((pointer: SketchPointer) => void) | null;
  /**
   * Shows an image as a flat sheet at its real size in mm, lying on the XY
   * plane with its centre at the origin and its top towards +Y, in a
   * top-down 2D view (pan and zoom, no orbit; the standard views and fit
   * all frame the sheet). The body is hidden meanwhile. A second call
   * replaces the image and keeps the camera. Throws a readable Error when
   * the screen's graphics can't hold an image that large. Null shows the
   * same 2D view with nothing in it (a workspace with no image open yet):
   * the background only, never the body.
   */
  showImage(image: ImageRep | null): void;
  /** Leaves the 2D view, removing any image, and gives back the body and the 3D camera as they were before showImage. Does nothing when no image is shown. */
  clearImage(): void;
}
