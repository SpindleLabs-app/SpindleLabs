import * as THREE from "three";
import { dropTapClick, Fingers } from "./fingers.ts";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { CANVAS_BLOCKED, canvasReads, NO_HIGHLIGHT, PATTERN_SIDE, legendSwatch, worstSeverity, type AimArrow, type AimPointer, type AnalysisOverlay, type DisplayMesh, type ExtrudePointer, type ExtrudeShow, type Framing, type MoveHandle, type MoveHandlesShow, type MovePointer, type ImageRep, type OriginPlane, type OriginShown, type PrinterPlate, type PickWants, type Plane, type SharedViewport, type SketchDrawing, type SketchPointer, type SketchXY, type ViewPin, type ViewportHighlight, type ViewportPick } from "@fission/core";
import { beyondNeeded, clientToNdc, CORNER_PICK_PX, EDGE_PICK_PX, edgeOfSegment, edgeTakesPick, faceForTap, fanRays, faceOfTriangle, facesInDepth, HOLD_MS, isClick, ndcToClient, nearestWithin, planeOrFace, pointsNear, segmentsNear, SKETCH_GRAB_PX, tapsAgain, unhidden, type FaceTap } from "./picking.ts";
import { fitDistance, keepAngleBasis, orbitSafeOffset, planeViewBasis, refitScale, viewBasis, type ViewName } from "./views.ts";
import { ViewCube } from "./viewcube.ts";
import { releaseShared } from "./release.ts";
import { allHits, firstHit, treeOf } from "./ray-pick.ts";
import { copyChanged, edgeColourArray, faceColourArray, linearOf, mapColourArray } from "./body-colours.ts";
import { isDoublePick, type ViewClick } from "./double-pick.ts";
import { faceFraming, framingOrPlate, lookAtFraming, partFraming, pieceCount, pointsInPlane, selectionFraming } from "./framing.ts";
import { checkTextureSize, imageSheet, imageZoomRange, topDownDistance } from "./image-sheet.ts";
import { gridSheet, pixelSize, rayOnPlane, sketchGrid, toWorld } from "./sketch-view.ts";
import { MOUSE_ATTRIBUTE, MOUSE_EVENT, leftDragOf, readMousePreset } from "@fission/core";
import { clampZoom, clipRange, cubeDragAngles, FARTHEST_VIEW, NEAREST_VIEW, dragAction, orbitBy, dragZoomFactor, panBy, wheelFactor, zoomAt, type CameraPose, type NavMode, type Vec3 } from "./navigation.ts";
import { navBar } from "./nav-bar.ts";
import { faceLook, faceLookPose, placeLook } from "./face-look.ts";
import { GLIDE_MS, glidePose, glideStep, lookPose, lookSize, reducedMotion, type GlidePose } from "./glide.ts";
import { ARROW_GRAB_PX, ARROW_PX, arrowDistance, arrowLength } from "./extrude-pick.ts";
import { ExtrudeLayer } from "./extrude-layer.ts";
import { gripPoint, handleAxis, handleNear, isRing, MOVE_GRAB_PX, placedLine, placeHandles, ringAngle, turnBetween, type Placed } from "./move-handles.ts";
import { PlacesLayer } from "./places-layer.ts";
import { SavedShapesLayer, type SavedShape } from "./saved-shapes.ts";
import { MoveLayer } from "./move-layer.ts";
import { AimLayer } from "./aim-layer.ts";
import { AIM_GRAB_PX, AIM_PX, aimNear, aimOnSphere, facesCamera, gripShare, type AimOnScreen } from "./aim-arrows.ts";
import { paintBackdrop } from "./backdrop.ts";
import { SketchLabels, type PlacedLabel } from "./sketch-labels.ts";
import { ViewPins } from "./view-pins.ts";
import { bledWindow, bleedOf, NO_BLEED, type Bleed } from "./bleed.ts";
import { onPlate, PlateLayer } from "./plate.ts";
import { groundGrid, Stage, UNDER } from "./stage.ts";
import { studioRoom } from "./studio.ts";
import { BUILD_AREA_COLOURS, GROUND_GRID, SKETCH_COLOURS, STAGE_LIGHT, onViewTheme, viewTheme } from "./view-theme.ts";
import { edgeSegments, EDGE_COLOUR, EDGE_WIDTH_PX, MARKED_EDGE_PX, MARKED_EDGE_RIM, SELECTION_COLOUR, type Rgb } from "./highlight.ts";
import { LightMoves } from "./light-moves.ts";
import { quietFrame, resting, samePose } from "./quiet-frames.ts";
import { pictureKey } from "./same-picture.ts";
import { coverOf, coverShare, shownHeight, shownNdc, sphereWhole, viewWindow, WHOLE_SLACK, wholeScale } from "./cover.ts";

// The kernel is Z-up (like most CAD); Three.js defaults to Y-up.
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

/** Layers 1–31 show one view's image (layer 0 is the body, grid and axes); each view showing an image takes one. */
/** A live pointer counts as hidden behind the body only when something of it is nearer by more than this share of the distance (a pointer on the surface is never hidden by the surface it is on). */
export const HIDDEN_SLACK = 1e-3;

const freeImageLayers = Array.from({ length: 31 }, (_, i) => i + 1);

/** What a view needs from the viewer it shows: the one scene, body, selection and picking. */
interface ViewHost {
  readonly scene: THREE.Scene;
  /** Fewer pixels while a slow computer moves any pane (light-moves.ts). */
  readonly lightMoves: LightMoves;
  readonly body: THREE.Group;
  mesh(): DisplayMesh | null;
  faceMesh(): THREE.Mesh | null;
  highlight(): ViewportHighlight;
  picking(): boolean;
  /** What a click can pick now (SharedViewport.pickWants; "any" when unset). */
  pickWants(): PickWants;
  pick(pick: ViewportPick): void;
  /** The view's menu on what is under the pointer (SharedViewport.onMenu); whether one opened. */
  menu(pick: ViewportPick, at: { x: number; y: number }): boolean;
  /** At most one of the three set: the offered corner under the pointer (by its place in corners()), else the edge, else the face. */
  setHover(face: number | null, edge: number | null, corner?: number | null): void;
  /** The corners a click can pick (showCorners, Measure 35e2l3), world points; null while none are offered. */
  corners(): readonly (readonly number[])[] | null;
  bodyFraming(): Framing;
  /** The body and the finished sketches drawn: what Fit and the standard views frame. */
  fitFraming(edited?: boolean): Framing;
  /** The plane of the sketch being edited, while a workspace listens to the pointer on it; else null. */
  sketchPlane(): Plane | null;
  /** Which way the edited sketch faces against its plane's normal (SketchDrawing.side), for Look At. */
  sketchSide(): 1 | -1;
  sketchPointer(pointer: SketchPointer): void;
  /** Whether the edited sketch asks which body edge or face is under the pointer (step 27d, the Project tool: SketchDrawing editing.picks). */
  sketchPicks(): boolean;
  /** The edited sketch's points a press drags (SketchDrawing editing.grab, step 47d3), in world coordinates, while a workspace hears the pointer; else null. */
  sketchGrab(): readonly (readonly number[])[] | null;
  /** The offered origin planes on screen (showPlanes), to be clicked. */
  planeMeshes(): THREE.Mesh[];
  /** While planes are offered (showPlanes), the body's faces that can be picked with them (26d); null when none are offered. */
  offeredFaces(): ReadonlySet<number> | null;
  /** The offered plane under the pointer, drawn brighter; null for none. */
  setPlaneHover(plane: string | null): void;
  /** What Look At frames on a plane: the body and the edited sketch. */
  lookAtFraming(plane: Plane): Framing;
  /** Called by each view before it draws a frame (the sketch grid follows the main view's camera). */
  frame(view: ViewportView): void;
  /** Extrude's outlines, preview and arrow (UX1b). */
  readonly extrude: ExtrudeLayer;
  /** Whether Extrude is shown and a workspace hears its pointer: clicks pick outlines and the arrow can be dragged. */
  extruding(): boolean;
  extrudePointer(pointer: ExtrudePointer): void;
  /** The outline under the pointer and whether it is on the arrow, drawn brighter. */
  setExtrudeHover(profile: string | null, arrow: boolean): void;
  /** The Move tool's arrows and rings (35e2c). */
  readonly move: MoveLayer;
  /** Whether Move's handles are shown and a workspace hears their drags. */
  moving(): boolean;
  movePointer(pointer: MovePointer): void;
  /** The handle under the pointer or held, drawn orange; null for none. */
  setMoveHot(handle: MoveHandle | null): void;
  /** TestLab's load arrows to drag (H5c3). */
  readonly aims: AimLayer;
  /** Whether aim arrows are shown and a workspace hears their drags. */
  aiming(): boolean;
  aimPointer(pointer: AimPointer): void;
  /** The aim arrow under the pointer or held, lit; null for none. */
  setAimHot(id: string | null): void;
}

/**
 * One camera on the viewer's scene (X3, split view): its own canvas, orbit,
 * view cube, framing and picking, drawing the same body, selection and
 * overlays as every other view. The scene is shared, never copied (the
 * "one viewport" rule); only the camera differs.
 */
export class ViewportView {
  readonly element: HTMLElement;
  private renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  private camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100000);
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private cube: ViewCube;
  private legend = document.createElement("ul");
  private legendLines: AnalysisOverlay[] = [];
  private resizer: ResizeObserver;
  /** Where a phone sheet that stays open over this view starts (client y of its top edge), or null (setCover, cover.ts). */
  private coverTop: number | null = null;
  /** The px at the bottom of this view under that sheet: the camera frames the strip above (cover.ts). */
  private cover = 0;
  /** Ends the listeners this view puts on its element, which outlives it (split view's pane): dispose aborts it. */
  private listening = new AbortController();
  private queuedHover = 0;
  /** While the design rebuilds (setQuiet): frames are drawn only when something moves (quiet-frames.ts). */
  private quiet = false;
  /** When this view last drew a frame (performance.now), and the camera and canvas it drew with, to see a move. */
  private drawnAt = -Infinity;
  private drawnPose: number[] = [];
  /** What the last frame drawn showed (same-picture.ts). */
  private drawnKey = "";
  /** The last frame drawn is not known to be done yet: the next page frame says when it was, and so how long it took. */
  private drawing = false;
  /** When the last frame drawn was done, and how long it took (quiet-frames.ts `quietPause`). */
  private endedAt = -Infinity;
  private costMs = 0;
  /** The frames quiet frames left out so far. */
  private leftOut = 0;
  /** When there was last input on this view (a press, a move of the pointer, a wheel turn, a key). */
  private pokedAt = -Infinity;
  /**
   * This view's 2D mode (showImage): the sheet it shows, or null for the
   * empty view of a workspace with no image open yet, on a layer only this
   * view's camera sees, so another view of the same scene keeps the body;
   * and this view's 3D camera to give back when it goes.
   */
  private image: { sheet: { mesh: THREE.Mesh; texture: THREE.DataTexture; widthMm: number; heightMm: number } | null; layer: number; saved: { position: THREE.Vector3; target: THREE.Vector3; near: number; far: number } } | null = null;

  private host: ViewHost;
  /** What a left-button drag does (SF3a): picked on the navigation bar. */
  private mode: NavMode = "orbit";
  /** What a left drag does with no bar tool lit: orbit, or select (the Shift to look mouse preset, U2d). */
  private home: "orbit" | "select" = "orbit";
  private bar: ReturnType<typeof navBar>;
  /** Extrude's arrow while it is held (UX1b): the pointer, how far along the arrow it grabbed, the distance last handed on and the one at the press. */
  private arrowDrag: { id: number; offset: number; last: number; from: number; at: { x: number; y: number } } | null = null;
  /**
   * A Move handle while it is held (35e2c): the pointer, the handle, its
   * centre at the press, where along the arrow (mm) or round the ring
   * (radians) the press was and the pointer last was, and the turn so far.
   */
  /** The kind of pointer last pressed on the view, whose reach places and grabs the Move handles (a finger's wider); a coarse pointer's at first. */
  private pointerKind: "mouse" | "touch" = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? "touch" : "mouse";
  /** The last click that picked on the body (not one of a double-click), to tell a double-click's second (double-pick.ts). */
  private lastClick: ViewClick | null = null;
  /** The last finger's tap while only faces could be picked ("Next face here", H5g2); null after any other click or a press elsewhere. */
  private lastFaceTap: FaceTap | null = null;
  private moveDrag: { id: number; handle: MoveHandle; centre: [number, number, number]; start: number; last: number; turned: number; amount: number } | null = null;
  /**
   * An aim arrow while it is held (H5c3): the pointer, the arrow, its foot, the share of its length the press gripped
   * (gripShare), whether it pointed towards the camera at the press (the side of the sphere kept), and the way it was
   * last turned.
   */
  private aimDrag: { id: number; arrow: string; foot: [number, number, number]; grip: number; front: boolean; last: [number, number, number] } | null = null;
  /** The pointers down on this view's canvas (fingers.ts), and the press being heard now when it is the first of them. */
  private fingers = new Fingers();
  private firstPress: number | null = null;
  /** The handle or sketch point being dragged, whichever: its pointer, and its drag's own end, to call it off (watchFingers). */
  private held: { id: number; end: (e: PointerEvent) => void } | null = null;
  /** A sketch point pressed on (47d3): which (editing.grab), where the press was, whether it has moved past a click yet. */
  private pointDrag: { id: number; grab: number; start: { x: number; y: number }; moved: boolean; touch: boolean } | null = null;
  /** The camera gliding to a face (lookAtFace): from, to, how much of its time is done and when that was (ms); any press, wheel or other framing stops it. */
  private glide: { from: GlidePose; to: GlidePose; done: number; seen: number; ms?: number } | null = null;

  constructor(host: ViewHost, container: HTMLElement) {
    this.host = host;
    this.element = container;
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.autoClearColor = false; // paintBackdrop paints the colour every frame; depth and stencil still clear
    // The canvas fills the view by its style and never sizes it: in the page's flow, its width and height in pixels
    // (set by the renderer) held the view at its last size until the next resize ran, so while the page loaded (the
    // toolbar and timeline filling in under a canvas sized before them) it stuck out of the window for a frame or two,
    // and with scroll bars that take room (Windows) both bars flashed in and out until it settled (Ben 11-04).
    Object.assign(this.renderer.domElement.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block" });
    container.appendChild(this.renderer.domElement);
    this.legend.className = "overlay-legend";
    this.legend.hidden = true;
    container.appendChild(this.legend);
    this.cube = new ViewCube((name) => this.setView(name), (dx, dy) => {
      const { dTheta, dPhi } = cubeDragAngles(dx, dy);
      this.setPose(orbitBy(this.cameraPose(), dTheta, dPhi));
    });
    container.appendChild(this.cube.element);
    this.bar = navBar({
      // A lit tool pressed again puts itself away where the left button rests as a picker (Fusion's way).
      mode: (mode) => {
        this.panTouchOnly = false; // a mode picked on the bar is the mouse's too
        this.setMode(mode === this.mode && this.home === "select" ? "select" : mode);
      },
      fit: () => this.fitSelection() ?? this.fitKeepAngle(),
      lookAt: () => {
        const plane = this.host.sketchPlane();
        if (plane) this.lookAt(plane, this.host.sketchSide());
      },
      view: (name) => this.setView(name),
    }, this.listening.signal);
    container.appendChild(this.bar.element);

    this.camera.position.set(80, -100, 70);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    // No damping: an orbit, pan or zoom stops the moment the button is let
    // go, as the owner's reference CAD does. With OrbitControls' easing the
    // camera spun on after a fast flick, frame by frame, so for seconds where
    // frames are slow, and could roll under the sketch plane (25a5's hunt).
    this.controls.enableDamping = false;
    // Moving the camera by hand (SF3a, the owner's bindings): middle-drag pans and
    // the wheel zooms toward the pointer (navigate(), with the maths in
    // navigation.ts); Shift+middle-drag orbits, which OrbitControls does
    // for its pan button with Shift held, the only middle press it gets;
    // the right button is kept for a menu. Touch stays OrbitControls':
    // one finger orbits (pans in Pan mode), two pinch toward the fingers.
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    this.controls.mouseButtons.RIGHT = null;
    this.controls.zoomToCursor = true;
    // Never so far out or close in that the camera's numbers break: the wheel, a drag in Zoom mode and a pinch all stop here.
    this.controls.minDistance = NEAREST_VIEW;
    this.controls.maxDistance = FARTHEST_VIEW;
    // OrbitControls' own moves (an orbit, a finger's pinch) set the clipping range too: a pinch in kept the near plane
    // of the distance before and cut the part away close up.
    this.controls.addEventListener("change", () => this.clip());
    this.watchFingers(); // first of all: what counts as a press on this view
    this.dragArrow(); // first, so a press on Extrude's arrow is a drag whatever the navigation mode
    this.dragMoveHandle(); // and a press on a Move handle (35e2c)
    this.dragAimArrow(); // and a press on a load's aim arrow (TestLab H5c3)
    this.dragSketchPoint(); // and a press on a sketch point the Select tool can drag (47d3)
    this.navigate();
    // A press or the wheel on the view stops a glide where it is (glide.ts): the person has taken the camera.
    for (const type of ["pointerdown", "wheel"] as const) this.element.addEventListener(type, () => void (this.glide = null), { capture: true, passive: true, signal: this.listening.signal });
    this.followMouse();
    this.setMode(this.home);

    // A click picks; a press that moves further is the camera orbiting.
    let down: { x: number; y: number; id: number } | null = null;
    const canvas = this.renderer.domElement;
    // The menu on a body (missing basics, Ben 2026-11-04): a right-click, or a finger held still HOLD_MS, on what a
    // click would pick; only while a click picks bodies (not in Extrude, a sketch, or while planes are offered).
    let hold: { x: number; y: number; id: number; timer: ReturnType<typeof setTimeout> } | null = null;
    let held = false; // this press opened the menu: its release picks nothing
    let heldUp = false; // and its finger has just lifted: the click that lift makes is not made (touchend below)
    const endHold = () => {
      if (hold) clearTimeout(hold.timer);
      hold = null;
    };
    const menuAt = (x: number, y: number): boolean => {
      if (!this.host.picking() || this.extrudePicks() || this.host.sketchPlane() || this.host.offeredFaces()) return false;
      const { face, edge } = this.bodyTarget(x, y, this.pointerKind === "touch");
      return this.host.menu({ face, edge, shift: false }, { x, y });
    };
    // A press anywhere else (a browser row, a button, the view cube) comes between two clicks: they are no double-click.
    document.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas) this.lastClick = this.lastFaceTap = null;
    }, { capture: true, signal: this.listening.signal });
    canvas.addEventListener("pointerdown", (e) => {
      down = this.first(e) && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
      endHold(); // a second finger (a pinch) is no hold
      held = heldUp = false;
      if (e.pointerType !== "touch" || !this.first(e)) return;
      const at = { x: e.clientX, y: e.clientY };
      hold = { ...at, id: e.pointerId, timer: setTimeout(() => ((hold = null), (held = menuAt(at.x, at.y))), HOLD_MS) };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (hold && hold.id === e.pointerId && !isClick(hold, { x: e.clientX, y: e.clientY })) endHold();
    });
    canvas.addEventListener("pointercancel", endHold);
    // The held finger's lift would end in a click, which lands on the menu's backdrop (the page under a modal dialog is
    // inert) and shuts it: a touchend's default (that click) is not made.
    canvas.addEventListener(
      "touchend",
      (e) => {
        if (heldUp) e.preventDefault();
        heldUp = false;
      },
      { passive: false },
    );
    canvas.addEventListener("contextmenu", (e) => {
      // A finger's long press: the hold above times it (Safari on iOS fires none), so the browser's own stays shut.
      if ((e as PointerEvent).pointerType === "touch" || hold || held) return e.preventDefault();
      if (menuAt(e.clientX, e.clientY)) e.preventDefault();
    });
    canvas.addEventListener("pointerup", (e) => {
      const start = down;
      down = null;
      endHold();
      if (held) return void ((held = false), (heldUp = true));
      if (!start || start.id !== e.pointerId || !isClick(start, { x: e.clientX, y: e.clientY })) return;
      // Extrude (UX1b): a click picks the closed outline under the pointer, or none (a click on Chamfer's arrow's picks bodies).
      if (this.extrudePicks()) {
        const profile = this.profileAt(e.clientX, e.clientY);
        // Ctrl, Cmd or Shift held adds or takes away a profile (several extruded at once), as Fusion's Ctrl-click.
        const add = e.ctrlKey || e.metaKey || e.shiftKey;
        return this.host.extrudePointer({ kind: "pick", profile, face: profile === null ? this.faceAt(e.clientX, e.clientY) : null, ...(add ? { add: true as const } : {}) });
      }
      // Sketching: a click places a point on the sketch's plane, it picks nothing.
      const plane = this.host.sketchPlane();
      if (plane) return this.host.sketchPointer({ kind: "click", ...this.pointerOn(e.clientX, e.clientY, plane), ...this.sketchPick(e.clientX, e.clientY), ...(e.shiftKey ? { shift: true as const } : {}), ...(e.pointerType === "touch" ? { touch: true as const } : {}) });
      // Picking where a sketch goes: the face under the pointer, else the nearest offered plane, never an edge (26d).
      if (this.host.offeredFaces()) return this.host.pick({ ...this.planeTarget(e.clientX, e.clientY), edge: null, shift: e.shiftKey });
      this.pickBody(e);
    });
    // Hover: what a click would pick, looked up at most once a frame, never while a button is held.
    let pointer: { x: number; y: number } | null = null;
    canvas.addEventListener("pointermove", (e) => {
      pointer = e.buttons === 0 ? { x: e.clientX, y: e.clientY } : null;
      if (this.queuedHover) return;
      this.queuedHover = requestAnimationFrame(() => {
        this.queuedHover = 0;
        if (this.pointDrag) return; // a held sketch point hears its drags only (dragSketchPoint)
        // A load's aim arrow (H5c3): the one under the pointer lights, and nothing else does; held, it stays lit.
        if (this.host.aiming()) {
          if (this.aimDrag) return;
          const under = pointer ? this.aimUnder(pointer.x, pointer.y, "mouse") : null;
          this.host.setAimHot(under?.id ?? null);
          if (under) return this.host.setHover(null, null);
        }
        // Move's handles (35e2c): one under the pointer lights, and nothing else does; held, it stays lit.
        if (this.host.moving()) {
          if (this.moveDrag) return;
          const handle = pointer ? this.handleAt(pointer.x, pointer.y, this.pointerKind) : null;
          this.host.setMoveHot(handle);
          if (handle) return this.host.setHover(null, null);
        }
        // Chamfer's arrow (`pickBodies`): the arrow under the pointer lights alone; elsewhere the body's hover goes on as usual.
        if (this.host.extruding() && !this.extrudePicks()) {
          if (this.arrowDrag) return;
          const hot = pointer ? this.onArrow(pointer.x, pointer.y, "mouse") : false;
          this.host.setExtrudeHover(null, hot);
          if (hot) return this.host.setHover(null, null);
        }
        if (this.extrudePicks()) {
          if (this.arrowDrag) return; // the arrow stays lit while it is held
          // Only what a click would pick lights: an outline, and the arrow under the pointer.
          this.host.setHover(null, null);
          return this.host.setExtrudeHover(pointer ? this.profileAt(pointer.x, pointer.y) : null, pointer ? this.onArrow(pointer.x, pointer.y, "mouse") : false);
        }
        const plane = this.host.sketchPlane();
        if (plane) {
          // The Project tool (27d): what a click would project lights as a hover does; any other tool lights nothing.
          const under = pointer ? this.sketchPick(pointer.x, pointer.y) : {};
          this.host.setHover(under.face ?? null, under.edge ?? null);
          return this.host.sketchPointer(pointer ? { kind: "move", ...this.pointerOn(pointer.x, pointer.y, plane), ...under } : { kind: "move", at: null });
        }
        if (!pointer || !this.host.picking()) {
          this.host.setPlaneHover(null);
          return this.host.setHover(null, null);
        }
        const offered = this.host.offeredFaces();
        if (offered) {
          // Only what a click would pick and could sketch on lights: an offered plane, or an offered face.
          const target = this.planeTarget(pointer.x, pointer.y);
          this.host.setPlaneHover(target.plane);
          return this.host.setHover(target.face !== null && offered.has(target.face) ? target.face : null, null);
        }
        // What a click there would pick (a hover is a mouse's: a finger's fan is only for its tap).
        const { face, edge, corner } = this.bodyTarget(pointer.x, pointer.y, false, this.pointerKind === "touch");
        if (corner !== null) return this.host.setHover(null, null, corner);
        this.host.setHover(face, edge);
      });
    });
    canvas.addEventListener("pointerleave", () => {
      pointer = null;
      this.host.setHover(null, null);
      this.host.setExtrudeHover(null, false);
      if (!this.moveDrag) this.host.setMoveHot(null);
      if (!this.aimDrag) this.host.setAimHot(null);
      this.host.setPlaneHover(null);
      if (this.host.sketchPlane() && !this.pointDrag) this.host.sketchPointer({ kind: "move", at: null });
    });

    for (const type of ["pointerdown", "pointermove", "pointerup", "wheel", "keydown", "touchstart", "touchmove"] as const) {
      this.element.addEventListener(type, () => void (this.pokedAt = performance.now()), { capture: true, passive: true, signal: this.listening.signal });
    }

    this.element.addEventListener("pointermove", (e) => void (e.buttons !== 0 && (this.dragged = true)), { capture: true, passive: true, signal: this.listening.signal });

    this.renderer.domElement.addEventListener("webglcontextrestored", () => void (this.cleared = true), { signal: this.listening.signal }); // empty again

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(container);
    this.resize();
    this.renderer.setAnimationLoop(this.draw);
  }

  /**
   * A picture of this view as on screen, without the view cube, as a PNG
   * (File > Save picture, quick wins): drawn once more and read at once, as
   * the canvas keeps its drawing buffer until the next frame.
   */
  picture(): Promise<Blob | null> {
    // A browser that answers with noise says nothing about it: the picture would be stripes (bug-reports #53).
    const probe = document.createElement("canvas");
    probe.width = probe.height = PATTERN_SIDE;
    const c = probe.getContext("2d");
    if (c && !canvasReads(c)) return Promise.reject(new Error(CANVAS_BLOCKED));
    this.setShare(1);
    this.controls.update();
    this.host.frame(this);
    paintBackdrop(this.renderer);
    this.renderer.render(this.host.scene, this.camera);
    this.cleared = true; // no view cube in it: the next frame draws it back
    const canvas = this.renderer.domElement;
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  /** A small picture of the middle of this view, `width` by `height` pixels, as a data URL (the home screen's cards); null when the browser won't let one be read. */
  thumbnail(width: number, height: number): string | null {
    const small = document.createElement("canvas");
    small.width = PATTERN_SIDE;
    small.height = PATTERN_SIDE;
    const c = small.getContext("2d");
    const view = this.element.getBoundingClientRect();
    if (!c || !canvasReads(c) || !(view.width > 0 && view.height > 0)) return null;
    this.setShare(1);
    this.host.frame(this);
    paintBackdrop(this.renderer);
    this.renderer.render(this.host.scene, this.camera);
    this.cleared = true; // no view cube in it: the next frame draws it back
    const canvas = this.renderer.domElement;
    const across = canvas.width / canvas.getBoundingClientRect().width; // canvas pixels a page pixel
    // The largest piece of the picture's shape in the middle of the view.
    const w = Math.min(view.width, (view.height * width) / height);
    const h = (w * height) / width;
    small.width = width;
    small.height = height;
    c.drawImage(canvas, (this.bleed.left + (view.width - w) / 2) * across, (this.bleed.top + (view.height - h) / 2) * across, w * across, h * across, 0, 0, width, height);
    return small.toDataURL("image/webp", 0.8);
  }

  private draw = (time: number) => {
    // App hunt A6-7: the page's pixel ratio changed (the window moved to a sharper screen, zoom) with the view's size the
    // same, so no resize ran and the canvas stayed blurry until a reload. One number compared a frame; resize sets it.
    if (window.devicePixelRatio !== this.pageRatio) this.resize();
    const gliding = this.glide !== null;
    this.stepGlide();
    this.controls.update();
    this.bar.canLookAt(!this.image && this.host.sketchPlane() !== null);
    // While the design rebuilds or a kernel call works a while, a frame that would show the same picture is left out
    // (quiet-frames.ts): the canvas keeps the last one (preserveDrawingBuffer), and the kernel's answers aren't each
    // held behind a frame. The labels, pins and arrows over the view are placed only with a frame drawn, so they stay
    // with the picture, and a left-out frame costs the page next to nothing (16 Dec 2026, slow-PC bench: placing them
    // every page frame of a long robot-arm Join kept an old computer's page busier than drawing the frames had).
    const now = performance.now();
    const camera = this.pose();
    const turned = gliding || !samePose(camera.slice(0, -2), this.drawnPose.slice(0, -2)); // the canvas's size aside
    // On a slow computer a moving view is drawn with fewer pixels (light-moves.ts), and whole again once it stops.
    this.setShare(this.host.lightMoves.frame({ time, turned, dragged: this.dragged, busy: this.quiet, ratio: this.pageRatio }));
    this.dragged = false;
    const pose = this.pose();
    if (this.drawing) {
      // This page frame comes once the last one drawn is done (its drawing kept the page until then).
      this.drawing = false;
      this.endedAt = now;
      this.costMs = now - this.drawnAt;
    }
    const moved = this.cleared || gliding || !samePose(pose, this.drawnPose);
    this.cleared = false;
    if (!quietFrame({ quiet: this.quiet, now, endedAt: this.endedAt, costMs: this.costMs, pokedAt: this.pokedAt, moved })) {
      this.element.dataset.framesLeftOut = String(++this.leftOut); // read by the e2e test
      return;
    }
    this.host.frame(this);
    this.sizeArrow();
    this.placeMoveHandles();
    this.placeAimArrows();
    // A still view whose scene is as it was drawn isn't drawn again (same-picture.ts), but for one frame now and then.
    const key = pictureKey(this.image ? [this.host.scene] : [this.host.scene, this.cube.scene]) + (this.image ? "" : this.cube.place());
    if (!moved && key === this.drawnKey && resting(now, this.endedAt, this.costMs)) return;
    this.drawnKey = key;
    this.drawnAt = now;
    this.drawnPose = pose;
    this.drawing = true;
    paintBackdrop(this.renderer); // the near-black blue gradient behind the scene (UX2)
    this.renderer.render(this.host.scene, this.camera);
    if (!this.image) this.cube.render(this.renderer, this.camera);
  };

  /** Something was dragged on this view with a button or finger down since the last frame. */
  private dragged = false;
  /** The page's pixel ratio the canvas was sized by, and the share of its pixels drawn now (under 1 only while a slow view moves). */
  private pageRatio = window.devicePixelRatio;
  private share = 1;
  /** The canvas was made again at another size, which empties it: the next frame is drawn even when quiet. */
  private cleared = false;

  private setShare(share: number) {
    if (share === this.share) return;
    this.share = share;
    this.renderer.setPixelRatio(this.pageRatio * share);
    this.cleared = true;
    this.element.dataset.pixels = share.toFixed(2); // read by the e2e test
  }

  /** The camera's place, turn and lens, and the canvas's size: what a frame is drawn with besides the scene. */
  private pose(): number[] {
    const c = this.camera;
    const canvas = this.renderer.domElement;
    return [...c.position.toArray(), ...c.quaternion.toArray(), ...c.projectionMatrix.elements, canvas.width, canvas.height];
  }

  /**
   * Quiet while the design rebuilds (quiet-frames.ts): frames are drawn only when something moves, or after a pause
   * (at most 4 a second, fewer when frames are slow). Off again, every frame is drawn.
   */
  setQuiet(on: boolean) {
    this.quiet = on;
    this.element.dataset.quiet = String(on); // read by the e2e test
  }

  /**
   * Stops or restarts drawing this view: off, its canvas, view cube and
   * navigation bar are hidden and no frame is drawn (a pane showing a
   * workspace with no 3D view, such as a placeholder), its camera kept as
   * it was for when it comes back. `data-drawing` is read by the e2e test.
   */
  setDrawing(on: boolean) {
    if ((this.element.dataset.drawing !== "off") === on) return;
    this.renderer.setAnimationLoop(on ? this.draw : null);
    for (const el of [this.renderer.domElement, this.cube.element, this.bar.element, this.legend]) el.style.display = on ? "" : "none";
    if (on) delete this.element.dataset.drawing;
    else this.element.dataset.drawing = "off";
  }

  /** Writes what the viewer shows onto this view's element (read by the e2e test) and lists the overlays in its legend. */
  label(overlays: AnalysisOverlay[], highlight: ViewportHighlight, hover: { face: number | null; edge: number | null; corner: number | null }) {
    this.element.dataset.overlays = overlays.map((o) => o.id).join(" ");
    const { body, faces, edges } = highlight;
    this.element.dataset.highlight = `${body ? "body " : ""}faces ${faces.join(",")} edges ${edges.join(",")}`;
    this.element.dataset.hover = hover.corner !== null ? `corner ${hover.corner}` : hover.edge !== null ? `edge ${hover.edge}` : hover.face !== null ? `face ${hover.face}` : "";
    const lines = overlays.filter((o) => o.label !== "" && o.ownKey !== true);
    // Written again only when they change, so a ✕ under a press or with the keyboard on it is not swapped away by a hover.
    if (lines.length === this.legendLines.length && lines.every((o, i) => o === this.legendLines[i])) return;
    this.legendLines = lines;
    this.legend.hidden = lines.length === 0;
    this.legend.replaceChildren(
      ...lines.map((o) => {
        const li = document.createElement("li");
        li.textContent = o.label;
        if (o.detail) li.title = o.detail;
        // In the colour of its worst mark or place, as they are drawn (an error red, not the warnings' amber: 36d).
        li.dataset.severity = o.good ? "good" : worstSeverity(o);
        // Its swatch round for an overlay of dots only, so "Red dot" reads as one mark, not a square and a dot (R3c).
        li.dataset.swatch = legendSwatch(o);
        const { close } = o;
        if (close) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "overlay-legend-close"; // its ✕ is the css's, so the line's text is its words alone
          button.title = close.label;
          button.setAttribute("aria-label", close.label);
          button.addEventListener("click", () => close.run());
          li.append(button);
        }
        return li;
      }),
    );
  }

  /** Escape on the view bar: Pan or Zoom lit goes back to Orbit and this says true; with Orbit lit (or a sketch's own Pan, sketchPans) nothing changes and it says false. */
  leaveNavTool(): boolean {
    // Pan lit for a sketch on a touch screen (sketchPans) is the sketch's resting mode, not a tool picked: Escape goes on to
    // the sketch (ending a line's chain), as with Orbit lit.
    if (this.mode === this.home || (this.sketchPanned && this.mode === "pan")) return false;
    this.setMode(this.home);
    return true;
  }

  /**
   * The mouse preset (U2d): the page wears it as `data-mouse` and sends `mousechange` when Settings changes it; the left
   * button rests as an orbit or as a picker, and a view resting (no bar tool lit) follows at once.
   */
  private followMouse() {
    const doc = this.element.ownerDocument;
    const read = () => leftDragOf(readMousePreset(doc.documentElement.dataset[MOUSE_ATTRIBUTE]));
    this.home = read();
    doc.addEventListener(MOUSE_EVENT, () => {
      this.home = read();
      if (this.mode === "orbit" || this.mode === "select") this.setMode(this.home);
    }, { signal: this.listening.signal });
  }

  /**
   * A sketch being edited on a touch screen (SL #648, Ben 2026-11-12): one finger pans by default, since a drag meant to
   * draw spun the sketch with no word; the view bar shows Pan lit, and its Orbit brings the spin back. While `on` and the
   * view rests in its home mode, Pan is lit; once off, Pan lit by this goes back to the home mode (a mode the person chose
   * on the bar meanwhile stays). With a mouse nothing changes.
   */
  sketchPans(on: boolean) {
    if (on && !this.sketchPanned && this.mode === this.home && typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) {
      this.sketchPanned = true;
      this.panTouchOnly = true;
      this.setMode("pan");
    } else if (!on && this.sketchPanned) {
      this.sketchPanned = false;
      this.panTouchOnly = false;
      if (this.mode === "pan") this.setMode(this.home);
    }
  }
  /** Pan was lit by sketchPans for the sketch being edited. */
  private sketchPanned = false;
  /**
   * Pan lit by sketchPans is the finger's only: a mouse on the same touch screen keeps its home mode's left button, so
   * its clicks still draw (merge queue 2026-11-12: Pan took the mouse's press and a rectangle never drew). A mode picked
   * on the bar clears it.
   */
  private panTouchOnly = false;
  /** The mode the mouse's buttons follow. */
  private mouseMode(): NavMode {
    return this.panTouchOnly && this.mode === "pan" ? this.home : this.mode;
  }

  /** What a left-button drag does from now on: orbit, pan, zoom or nothing (the navigation bar's first three buttons, or none lit). */
  setMode(mode: NavMode) {
    this.mode = mode;
    this.element.dataset.nav = mode; // read by the e2e test
    this.bar.showMode(mode);
    this.applyButtons();
  }

  /** OrbitControls' share of the buttons for the mode: the left button orbits only in Orbit mode (Pan and Zoom are navigate()'s), and pans in the 2D view; one finger pans in Pan mode and in 2D. */
  private applyButtons() {
    const flat = this.image !== null;
    // A flat (2D image) view keeps its left-drag pan whichever mouse preset rests the left button as a picker in 3D (U2d).
    const mouse = this.mouseMode();
    this.controls.mouseButtons.LEFT = mouse === "orbit" || (flat && mouse === "select") ? (flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE) : null;
    this.controls.touches.ONE = this.mode === "pan" || flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }

  /** The camera as navigation.ts sees it: position, orbit target and the screen's up (also read by the e2e test). */
  cameraPose(): CameraPose {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    return { position: this.camera.position.toArray(), target: this.controls.target.toArray(), up: up.toArray() };
  }

  /**
   * Puts the camera back at `pose` from `cameraPose()` earlier (a design tab returned to, tabs step 2), the near and far
   * planes set for its distance (`clip`). A pose with a number that is not finite is ignored. The pose's up is the
   * screen's up, so it only picks the roll straight down or up (`orbitSafeOffset`, as the standard views do): the camera's
   * own up stays Z, the orbit's axis. It once became the screen's up, tilted, and from then on that view's camera rolled
   * and flipped wherever it looked along that tilt, the view cube with it (Ben's tabs, 2026-11-19).
   */
  restorePose(pose: CameraPose) {
    if (![...pose.position, ...pose.target, ...pose.up].every(Number.isFinite)) return;
    const offset = orbitSafeOffset(pose.position.map((x, i) => x - pose.target[i]) as Vec3, pose.up);
    this.camera.up.set(0, 0, 1);
    this.setPose({ position: offset.map((x, i) => x + pose.target[i]) as Vec3, target: pose.target, up: [0, 0, 1] });
  }

  /** The camera's near and far clipping distances now, mm (read by the e2e test). */
  clipRange(): { near: number; far: number } {
    return { near: this.camera.near, far: this.camera.far };
  }

  /** Moves the camera to `pose` (same direction, so OrbitControls only re-aims), with the near and far planes set for where it is now (`clip`), so nothing is clipped close up or far off. */
  private setPose(pose: CameraPose) {
    this.camera.position.set(...pose.position);
    this.controls.target.set(...pose.target);
    this.controls.update();
    this.clip();
  }

  /**
   * The near and far planes for the camera where it is (navigation.ts `clipRange`): from its distance to the target and
   * its reach past everything Fit frames. Called after every move of ours, and on OrbitControls' own (orbit, a pinch).
   * A flat image view keeps the range it was given.
   */
  private clip() {
    if (this.image) return;
    const distance = this.camera.position.distanceTo(this.controls.target);
    if (!(distance > 0)) return;
    const framing = this.host.fitFraming();
    const reach = framing.radius > 0 ? this.camera.position.distanceTo(new THREE.Vector3(...framing.centre)) + framing.radius : Number.NaN;
    const { near, far } = clipRange(distance, reach);
    if (near === this.camera.near && far === this.camera.far) return;
    this.camera.near = near;
    this.camera.far = far;
    this.camera.updateProjectionMatrix();
  }

  /** Zooms by `factor` toward the point under (clientX, clientY), within the view's allowed distances. */
  private zoomToward(clientX: number, clientY: number, factor: number) {
    const ndc = shownNdc({ x: clientX, y: clientY }, this.element.getBoundingClientRect(), this.cover); // the lens maths' -1…1 run over the strip framed (cover.ts)
    if (!ndc) return;
    const distance = this.camera.position.distanceTo(this.controls.target);
    const f = clampZoom(distance, factor, this.controls.minDistance, this.controls.maxDistance);
    if (f === 1 || !(f > 0)) return;
    // Toward the part's own point under the cursor when there is one (navigation.ts zoomAt). While a sketch is edited,
    // toward the sketch plane's point instead: the body is see-through then and the sketch is what is drawn on, and
    // closing in on a body face above the plane stopped the zoom tens of mm short of the sketch (free-placement.mjs).
    const plane = this.host.sketchPlane();
    const onPlane = plane ? this.onPlane(clientX, clientY, plane) : null;
    const onBody = plane && onPlane ? toWorld(plane, onPlane) : (this.faceHitAt(clientX, clientY)?.point ?? null);
    this.setPose(zoomAt(this.cameraPose(), [ndc.x, ndc.y], { fov: this.camera.fov, aspect: this.camera.aspect }, f, onBody));
  }

  /**
   * The wheel, middle-drag, and left-drag in Pan and Zoom modes (SF3a).
   * Listens on the view's element before the canvas hears anything
   * (capture), so OrbitControls never sees what is handled here.
   */
  private navigate() {
    const canvas = this.renderer.domElement;
    const lens = () => ({ fov: this.camera.fov, aspect: this.camera.aspect });
    this.element.addEventListener("wheel", (e) => {
      if (e.target !== canvas) return;
      e.preventDefault();
      e.stopPropagation();
      // A trackpad pinch comes as a wheel turn with Ctrl held.
      this.zoomToward(e.clientX, e.clientY, wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey));
    }, { capture: true, passive: false, signal: this.listening.signal });
    let drag: { id: number; action: "pan" | "zoom"; x: number; y: number; start: { x: number; y: number } } | null = null;
    this.element.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas || e.pointerType === "touch" || drag) return;
      const action = dragAction(e.button, e.shiftKey, this.mouseMode());
      if (action === null || action === "orbit" || action === "select") return; // orbits are OrbitControls', and a picking left button is the click picker's
      e.preventDefault(); // no middle-button autoscroll
      e.stopPropagation(); // neither OrbitControls nor the click picker hears it
      canvas.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, action, x: e.clientX, y: e.clientY, start: { x: e.clientX, y: e.clientY } };
    }, { capture: true, signal: this.listening.signal });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (releaseLost(e)) return end(e);
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.action === "pan") this.setPose(panBy(this.cameraPose(), dx, dy, lens(), this.shownHeight()));
      else this.zoomToward(drag.start.x, drag.start.y, dragZoomFactor(dy));
    });
    const end = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /** A click on the bodies (not in Extrude, a sketch or a plane prompt): the corner, edge or face under it, a double-click said. */
  private pickBody(e: PointerEvent) {
    const touch = e.pointerType === "touch";
    const { face, edge, corner } = this.bodyTarget(e.clientX, e.clientY, touch);
    // The second of a double-click or double-tap (double-pick.ts) says so; the next click starts afresh.
    const click = { x: e.clientX, y: e.clientY, at: e.timeStamp, touch, shift: e.shiftKey, view: [...this.camera.position.toArray(), ...this.camera.quaternion.toArray()] };
    const double = isDoublePick(this.lastClick, click);
    this.lastClick = double ? null : click;
    // "Next face here" (H5g2): a finger's tap on the spot of the one before, the view unchanged, while only faces can be
    // picked, also hands over every face under it, so the workspace can move on to the next (Design never asks "faces"
    // on a tap but for Shell, which ignores it).
    const facesTap = touch && corner === null && this.host.pickWants() === "faces" ? { x: e.clientX, y: e.clientY, view: click.view } : null;
    const under = facesTap !== null && tapsAgain(this.lastFaceTap, facesTap) ? this.facesUnder(e.clientX, e.clientY, face) : null;
    this.lastFaceTap = facesTap;
    // Where the ray met the body (TestLab's probe, H5a): only a pick of the body, never of a corner offered.
    const hit = corner === null ? this.faceHitAt(e.clientX, e.clientY) : null;
    this.host.pick({ face, edge, ...(corner !== null ? { vertex: corner } : {}), ...(hit !== null ? { hit: hit.point } : {}), shift: e.shiftKey, ...(double ? { double: true as const } : {}), ...(under !== null && under.length > 0 ? { under } : {}) });
  }

  /** Every face under a point on screen, `tapped` first, then each other face its ray meets, nearest first, from either side (picking.ts facesInDepth). */
  private facesUnder(clientX: number, clientY: number, tapped: number | null): number[] {
    const mesh = this.host.mesh();
    const faceMesh = this.host.faceMesh();
    const geometry = faceMesh?.geometry;
    const position = geometry?.attributes.position;
    if (!mesh || !faceMesh || !geometry?.index || !position || this.image || !this.aim(clientX, clientY)) return tapped === null ? [] : [tapped];
    // In the mesh's own space; any transform keeps the order along the ray.
    const ray = this.raycaster.ray.clone().applyMatrix4(faceMesh.matrixWorld.clone().invert());
    const hits = allHits(position.array, geometry.index.array, treeOf(geometry), ray.origin.toArray(), ray.direction.toArray());
    return facesInDepth(hits.map((h) => ({ distance: h.distance, face: faceOfTriangle(mesh.triangle_faces, h.triangle) })), tapped);
  }

  /** Whether this press (being heard now) is the only one on the view: what a click, a hold or a handle's grab starts from. */
  private first(e: PointerEvent): boolean {
    return this.firstPress === e.pointerId;
  }

  /**
   * Counts the fingers, pens and mouse buttons down on this view's canvas before anything else hears them (touch hunt
   * 22 Dec 2026; the rules are in fingers.ts), and carries out what the count says: a muted pointer is heard by nobody
   * here until it lifts (a palm beside a pen made OrbitControls throw); a pinch that began on a handle gives both fingers
   * to the camera, the handle put back as if never touched; a pen or mouse pressed beside resting fingers has the camera
   * to itself.
   */
  private watchFingers() {
    const canvas = this.renderer.domElement;
    const signal = this.listening.signal;
    const mute = (e: PointerEvent) => {
      if (e.type === "pointerdown") e.preventDefault();
      e.stopImmediatePropagation();
    };
    let handing = false;
    this.element.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas || handing) return;
      const held = this.held;
      const kind = this.fingers.press(e, held?.id ?? null);
      this.firstPress = kind === "first" || kind === "takeover" ? e.pointerId : null;
      if (kind === "muted") return mute(e);
      if (kind === "takeover") {
        // OrbitControls forgets its fingers only by being taken off the canvas and put back.
        this.controls.disconnect();
        this.controls.connect(canvas);
      }
      const at = kind === "pinch" && held ? this.fingers.at(held.id) : null;
      if (!held || !at) return;
      const finger = { pointerId: held.id, pointerType: "touch", isPrimary: true, clientX: at.x, clientY: at.y };
      held.end(new PointerEvent("pointercancel", finger));
      // The camera never heard the first finger land: it hears it now, where it is, just before the second.
      handing = true;
      canvas.dispatchEvent(new PointerEvent("pointerdown", { ...finger, button: 0, buttons: 1 }));
      handing = false;
    }, { capture: true, signal });
    this.element.addEventListener("pointermove", (e) => {
      if (this.fingers.move(e)) mute(e);
    }, { capture: true, signal });
    for (const type of ["pointerup", "pointercancel"] as const) {
      this.element.addEventListener(type, (e) => {
        const { muted, tap } = this.fingers.release(e);
        if (muted) return mute(e);
        if (tap && type === "pointerup") dropTapClick(canvas);
      }, { capture: true, signal });
      // Let go anywhere else on the page: no longer down here.
      document.addEventListener(type, (e) => {
        if (!(e.target instanceof Node && this.element.contains(e.target))) this.fingers.forget(e.pointerId);
      }, { capture: true, signal });
    }
  }

  /**
   * Dragging Extrude's arrow (UX1b): a press within ARROW_GRAB_PX of it
   * (more room for a finger) grabs it, whatever the navigation mode, and
   * neither OrbitControls nor the click picker hears it; while held, the
   * distance follows the point of the arrow's line nearest the pointer's
   * ray (extrude-pick.ts arrowDistance), kept as far from where it was
   * grabbed as at the press, so the arrow never jumps under the pointer.
   */
  private dragArrow() {
    const canvas = this.renderer.domElement;
    this.element.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas || this.arrowDrag || !this.first(e) || e.button !== 0 || !this.host.extruding()) return;
      const arrow = this.host.extrude.state?.arrow;
      if (!arrow || !this.onArrow(e.clientX, e.clientY, e.pointerType === "touch" ? "touch" : "mouse")) return;
      const s = this.arrowAt(e.clientX, e.clientY);
      if (s === null) return;
      e.preventDefault(); // which also keeps the focus where it was, so it is let go by hand: Enter after a drag is the panel's OK, not a toolbar button's
      // Immediate: navigate()'s listener is on this element too, and in Pan or Zoom mode it moved the camera as well (clumsy-user hunt 11-04).
      e.stopImmediatePropagation();
      if (canvas.ownerDocument.activeElement instanceof HTMLElement) canvas.ownerDocument.activeElement.blur();
      canvas.setPointerCapture(e.pointerId);
      this.arrowDrag = { id: e.pointerId, offset: s - arrow.distance, last: arrow.distance, from: arrow.distance, at: { x: e.clientX, y: e.clientY } };
      this.held = { id: e.pointerId, end };
      this.host.setExtrudeHover(null, true);
    }, { capture: true, signal: this.listening.signal });
    canvas.addEventListener("pointermove", (e) => {
      const drag = this.arrowDrag;
      if (!drag || e.pointerId !== drag.id) return;
      if (releaseLost(e)) return end(e);
      const s = this.arrowAt(e.clientX, e.clientY);
      if (s === null) return;
      drag.last = s - drag.offset;
      this.host.extrudePointer({ kind: "drag", distance: drag.last, done: false });
    });
    const end = (e: PointerEvent) => {
      const drag = this.arrowDrag;
      if (!drag || drag.id !== e.pointerId) return;
      this.arrowDrag = this.held = null;
      // Read by the e2e tests: once a drag's end is counted, every move it made has been heard.
      this.element.dataset.arrowDrags = String(Number(this.element.dataset.arrowDrags ?? 0) + 1);
      // Called off by the browser, or a pinch that began on the arrow: the distance goes back to the one at the press, as Move's does.
      const cancelled = e.type === "pointercancel";
      this.host.extrudePointer({ kind: "drag", distance: cancelled ? drag.from : drag.last, done: true, ...(cancelled ? { cancelled: true as const } : {}) });
      // Chamfer's arrow (`pickBodies`) stands over the body: a press on it that never moved is a click on what is under it
      // (an edge picked, or a previewed chamfer's face taken out), as it would be with no arrow there.
      if (this.host.extrude.state?.pickBodies === true && this.host.picking() && isClick(drag.at, { x: e.clientX, y: e.clientY }) && e.type === "pointerup") this.pickBody(e);
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /**
   * Dragging a Move handle (35e2c), as Extrude's arrow is dragged: a press
   * within MOVE_GRAB_PX of one (more room for a finger) grabs it, whatever
   * the navigation mode, and neither the camera nor the click picker hears
   * it. An arrow hands on how far the point of its line nearest the
   * pointer's ray has gone since the press (extrude-pick.ts arrowDistance);
   * a ring how far the pointer has gone round it (move-handles.ts
   * ringAngle, added up a step at a time so it counts on past a whole
   * turn), in degrees. A move the pointer can't say (looking along the
   * arrow, or side-on to the ring) is skipped.
   */
  private dragMoveHandle() {
    const canvas = this.renderer.domElement;
    this.element.addEventListener("pointerdown", (e) => {
      const centre = this.host.move.state?.centre;
      if (e.target !== canvas || this.moveDrag || !this.first(e) || e.button !== 0 || !this.host.moving() || !centre) return;
      this.pointerKind = e.pointerType === "touch" ? "touch" : "mouse";
      const handle = this.handleAt(e.clientX, e.clientY, this.pointerKind);
      const at = handle === null ? null : this.alongHandle(handle, centre, e.clientX, e.clientY);
      if (handle === null || at === null) return;
      e.preventDefault(); // keeps the focus where it was, so Enter after a drag is the panel's OK
      // Immediate: navigate()'s listener is on this element too, and in Pan or Zoom mode it moved the camera as well (clumsy-user hunt 11-04).
      e.stopImmediatePropagation();
      if (canvas.ownerDocument.activeElement instanceof HTMLElement) canvas.ownerDocument.activeElement.blur();
      canvas.setPointerCapture(e.pointerId);
      this.moveDrag = { id: e.pointerId, handle, centre: [...centre], start: at, last: at, turned: 0, amount: 0 };
      this.held = { id: e.pointerId, end };
      this.host.setMoveHot(handle);
    }, { capture: true, signal: this.listening.signal });
    canvas.addEventListener("pointermove", (e) => {
      const drag = this.moveDrag;
      if (!drag || e.pointerId !== drag.id) return;
      if (releaseLost(e)) return end(e);
      const at = this.alongHandle(drag.handle, drag.centre, e.clientX, e.clientY);
      if (at === null) return;
      if (isRing(drag.handle)) {
        drag.turned += turnBetween(drag.last, at);
        drag.amount = (drag.turned * 180) / Math.PI;
      } else drag.amount = at - drag.start;
      drag.last = at;
      this.host.movePointer({ handle: drag.handle, amount: drag.amount, done: false });
    });
    const end = (e: PointerEvent) => {
      const drag = this.moveDrag;
      if (!drag || drag.id !== e.pointerId) return;
      this.moveDrag = this.held = null;
      // Read by the e2e tests: once a drag's end is counted, every move it made has been heard.
      this.element.dataset.moveDrags = String(Number(this.element.dataset.moveDrags ?? 0) + 1);
      this.host.setMoveHot(null);
      // The browser called the drag off (a system gesture, an incoming call, the page losing the touch): the handle's
      // box goes back to its number at the press, as Escape on a drag would, rather than keeping wherever it stopped.
      this.host.movePointer({ handle: drag.handle, amount: e.type === "pointercancel" ? 0 : drag.amount, done: true });
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /**
   * Dragging a load's aim arrow (TestLab H5c3), as Move's handles are dragged: a press within AIM_GRAB_PX of one on
   * screen (more room for a finger) grabs it whatever the navigation mode, and neither the camera nor the click picker
   * hears it (a second finger: watchFingers). Each move hands on the way the arrow points now
   * (aim-arrows.ts aimOnSphere: the gripped point on its sphere about the foot, on the side it was at the press); a
   * move the pointer can't say is skipped. Let go, the last way is handed on as done; called off by the browser, as
   * cancelled.
   */
  private dragAimArrow() {
    const canvas = this.renderer.domElement;
    this.element.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas || this.aimDrag || !this.first(e) || e.button !== 0 || !this.host.aiming()) return;
      this.pointerKind = e.pointerType === "touch" ? "touch" : "mouse";
      const under = this.aimUnder(e.clientX, e.clientY, this.pointerKind);
      const arrow = under === null ? undefined : this.host.aims.state.find((a) => a.id === under.id);
      if (!under || !arrow) return;
      e.preventDefault(); // keeps the focus where it was
      // Immediate: navigate()'s listener is on this element too, and in Pan or Zoom mode it would move the camera as well.
      e.stopImmediatePropagation();
      if (canvas.ownerDocument.activeElement instanceof HTMLElement) canvas.ownerDocument.activeElement.blur();
      canvas.setPointerCapture(e.pointerId);
      const front = facesCamera(arrow.foot, arrow.direction, this.camera.position.toArray());
      this.aimDrag = { id: e.pointerId, arrow: arrow.id, foot: [...arrow.foot], grip: gripShare(under.t), front, last: [...arrow.direction] };
      this.held = { id: e.pointerId, end };
      this.host.setAimHot(arrow.id);
    }, { capture: true, signal: this.listening.signal });
    canvas.addEventListener("pointermove", (e) => {
      const drag = this.aimDrag;
      if (!drag || e.pointerId !== drag.id) return;
      if (releaseLost(e)) return end(e);
      const pixel = this.aimPixel(drag.foot);
      if (pixel === null || this.image || !this.aim(e.clientX, e.clientY)) return;
      const { origin, direction } = this.raycaster.ray;
      const way = aimOnSphere(origin.toArray(), direction.toArray(), drag.foot, drag.grip * AIM_PX * pixel, drag.front);
      if (way === null) return;
      drag.last = way;
      this.host.aimPointer({ id: drag.arrow, direction: way, done: false });
    });
    const end = (e: PointerEvent) => {
      const drag = this.aimDrag;
      if (!drag || drag.id !== e.pointerId) return;
      this.aimDrag = this.held = null;
      // Read by the e2e tests: once a drag's end is counted, every move it made has been heard.
      this.element.dataset.aimDrags = String(Number(this.element.dataset.aimDrags ?? 0) + 1);
      this.host.setAimHot(null);
      this.host.aimPointer({ id: drag.arrow, direction: drag.last, done: true, ...(e.type === "pointercancel" ? { cancelled: true as const } : {}) });
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /** One CSS pixel in mm at a point in this view (an aim arrow's foot), or null under an image or with no size. */
  private aimPixel(at: readonly number[]): number | null {
    if (this.image) return null;
    const mm = arrowLength(this.camera.position.distanceTo(new THREE.Vector3(at[0], at[1], at[2])), this.camera.fov, this.shownHeight());
    return mm === null ? null : mm / ARROW_PX;
  }

  /** Each aim arrow's foot and tip on screen in this view (client px, NaN behind the camera); empty while none are shown. */
  private aimScreen(): AimOnScreen[] {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!this.host.aiming() || rect.width === 0 || rect.height === 0) return [];
    const at = (p: readonly number[]) => {
      const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
      return v.z >= -1 && v.z <= 1 ? ndcToClient(v, rect) : { x: NaN, y: NaN };
    };
    return this.host.aims.state.flatMap((a) => {
      const pixel = this.aimPixel(a.foot);
      if (pixel === null) return [];
      const len = AIM_PX * pixel;
      return [{ id: a.id, foot: at(a.foot), tip: at(a.foot.map((x, k) => x + len * a.direction[k])) }];
    });
  }

  /** The aim arrow under a point on screen (within AIM_GRAB_PX) and how far along it, or null. */
  private aimUnder(clientX: number, clientY: number, pointer: "mouse" | "touch"): { id: string; t: number } | null {
    return this.host.aiming() ? aimNear(this.aimScreen(), { x: clientX, y: clientY }, AIM_GRAB_PX[pointer]) : null;
  }

  /**
   * Sizes the aim arrows for this view as it draws, and says on the element where each is on screen (`data-aim-arrows`:
   * "id fx,fy tx,ty; …", client px, foot then tip; read by the e2e test).
   */
  private placeAimArrows() {
    const arrows = this.host.aims.state;
    for (const a of arrows) this.host.aims.placeAt(a.id, this.host.aiming() ? this.aimPixel(a.foot) : null);
    const said = this.aimScreen()
      .filter((a) => [a.foot.x, a.foot.y, a.tip.x, a.tip.y].every(Number.isFinite))
      .map((a) => `${a.id} ${a.foot.x.toFixed(1)},${a.foot.y.toFixed(1)} ${a.tip.x.toFixed(1)},${a.tip.y.toFixed(1)}`)
      .join("; ");
    if ((this.element.dataset.aimArrows ?? "") === said) return;
    if (said) this.element.dataset.aimArrows = said;
    else delete this.element.dataset.aimArrows;
  }

  /**
   * Dragging a sketch point (step 47d3, Fusion's): while the edited sketch
   * offers points to drag (editing.grab), a press within SKETCH_GRAB_PX of
   * one on screen (more room for a finger) is held for it, whatever the
   * navigation mode, and neither the camera nor the click picker hears it.
   * Let go before it moves past a click, it is a click as usual; once it
   * has, the workspace hears a `grab` of the nearest point, a `drag` for
   * each move and a `drop` when it is let go (`cancelled` when the browser
   * calls it off). A second finger is watchFingers' to judge: a pinch before the point has moved, else heard by nobody.
   */
  private dragSketchPoint() {
    const canvas = this.renderer.domElement;
    const on = (e: PointerEvent, plane: Plane) => ({ ...this.pointerOn(e.clientX, e.clientY, plane), ...(e.pointerType === "touch" ? { touch: true as const } : {}) });
    this.element.addEventListener("pointerdown", (e) => {
      if (e.target !== canvas || this.pointDrag || !this.first(e) || e.button !== 0 || this.image) return;
      const grab = this.host.sketchGrab();
      if (!grab) return;
      const rect = this.element.getBoundingClientRect();
      const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const touch = e.pointerType === "touch";
      const index = nearestWithin(this.screenPoints(grab), at, SKETCH_GRAB_PX[touch ? "touch" : "mouse"]);
      if (index === null) return;
      e.preventDefault(); // keeps the focus where it was
      // Immediate: navigate()'s listener is on this element too, and in Pan or Zoom mode it would move the camera as well (47d4 review).
      e.stopImmediatePropagation();
      if (canvas.ownerDocument.activeElement instanceof HTMLElement) canvas.ownerDocument.activeElement.blur();
      canvas.setPointerCapture(e.pointerId);
      this.pointDrag = { id: e.pointerId, grab: index, start: { x: e.clientX, y: e.clientY }, moved: false, touch };
      this.held = { id: e.pointerId, end };
    }, { capture: true, signal: this.listening.signal });
    canvas.addEventListener("pointermove", (e) => {
      const drag = this.pointDrag;
      if (!drag || e.pointerId !== drag.id) return;
      if (releaseLost(e)) return end(e);
      const plane = this.host.sketchPlane();
      if (!plane) return;
      if (!drag.moved) {
        if (isClick(drag.start, { x: e.clientX, y: e.clientY })) return;
        drag.moved = true;
        const start = this.pointerOn(drag.start.x, drag.start.y, plane);
        this.host.sketchPointer({ kind: "grab", grab: drag.grab, ...start, ...(drag.touch ? { touch: true as const } : {}) });
      }
      this.host.sketchPointer({ kind: "drag", ...on(e, plane) });
    });
    const end = (e: PointerEvent) => {
      const drag = this.pointDrag;
      if (!drag || drag.id !== e.pointerId) return;
      this.pointDrag = this.held = null;
      const plane = this.host.sketchPlane();
      if (!plane) return;
      // Read by the e2e tests: once a press's end is counted, every move it made has been heard.
      this.element.dataset.pointPresses = String(Number(this.element.dataset.pointPresses ?? 0) + 1);
      if (!drag.moved) {
        // Let go where it was pressed: a click, as the canvas's own would have made it.
        if (e.type === "pointercancel") return;
        return this.host.sketchPointer({ kind: "click", ...on(e, plane), ...this.sketchPick(e.clientX, e.clientY), ...(e.shiftKey ? { shift: true as const } : {}) });
      }
      if (e.type === "pointercancel") return this.host.sketchPointer({ kind: "drop", at: null, cancelled: true });
      this.host.sketchPointer({ kind: "drop", ...on(e, plane) });
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }

  /** Where the ray through a point on screen is along a Move arrow's line (mm) or round a ring (radians) centred at `centre`; null when it can't say. */
  private alongHandle(handle: MoveHandle, centre: [number, number, number], clientX: number, clientY: number): number | null {
    if (this.image || !this.aim(clientX, clientY)) return null;
    const { origin, direction } = this.raycaster.ray;
    const axis = handleAxis(handle);
    if (isRing(handle)) return ringAngle(origin.toArray(), direction.toArray(), centre, axis);
    return arrowDistance(origin.toArray(), direction.toArray(), centre, [axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0]);
  }

  /** One CSS pixel in mm at the Move handles' centre in this view, or null while none are shown. */
  private movePixel(): number | null {
    const centre = this.host.move.state?.centre;
    if (!centre || this.image) return null;
    const mm = arrowLength(this.camera.position.distanceTo(new THREE.Vector3(...centre)), this.camera.fov, this.shownHeight());
    return mm === null ? null : mm / ARROW_PX;
  }

  /**
   * Where each Move or Rotate handle sits in this view now (move-handles.ts
   * placeHandles: none whose press area overlaps another's, at the reach of
   * the last pointer used) and its line on screen (client pixels, NaN for a
   * point behind the camera); empty while none are shown.
   */
  private handleScreen(): { handle: MoveHandle; placed: Placed; screen: { x: number; y: number }[] }[] {
    const pixel = this.movePixel();
    const state = this.host.move.state;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (pixel === null || !state || rect.width === 0 || rect.height === 0) return [];
    const project = (p: readonly number[]) => {
      const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
      return v.z >= -1 && v.z <= 1 ? ndcToClient(v, rect) : null;
    };
    const view = new THREE.Vector3(...state.centre).sub(this.camera.position).toArray();
    return placeHandles(state.kind, state.centre, pixel, view, project, MOVE_GRAB_PX[this.pointerKind]).map((placed) => ({
      handle: placed.handle,
      placed,
      screen: placedLine(state.centre, pixel, placed).map((p) => project(p) ?? { x: NaN, y: NaN }),
    }));
  }

  /** The Move or Rotate handle under a point on screen (within MOVE_GRAB_PX), or null. */
  private handleAt(clientX: number, clientY: number, pointer: "mouse" | "touch"): MoveHandle | null {
    return this.host.moving() ? handleNear(this.handleScreen(), { x: clientX, y: clientY }, MOVE_GRAB_PX[pointer]) : null;
  }

  /**
   * Sizes and places the Move or Rotate handles for this view as it draws,
   * and says on the element where a press grabs each (`data-move-handles`:
   * "x 412.0,300.5 y …", client pixels, an arrow's middle and a grip's
   * dot; read by the e2e test).
   */
  private placeMoveHandles() {
    const pixel = this.movePixel();
    const lines = pixel === null ? [] : this.handleScreen();
    if (pixel !== null) this.host.move.placeAt(pixel, lines.map((l) => l.placed));
    const said = lines.flatMap(({ handle, screen }) => {
      const p = gripPoint(screen, handle);
      return Number.isFinite(p.x) && Number.isFinite(p.y) ? [`${handle} ${p.x.toFixed(1)},${p.y.toFixed(1)}`] : [];
    }).join(" ");
    if ((this.element.dataset.moveHandles ?? "") === said) return;
    if (said) this.element.dataset.moveHandles = said;
    else delete this.element.dataset.moveHandles;
  }

  /** Whether clicks and hovers go to Extrude's outlines: Extrude shown, and not only its arrow (`ExtrudeShow.pickBodies`, Chamfer's). */
  private extrudePicks(): boolean {
    return this.host.extruding() && this.host.extrude.state?.pickBodies !== true;
  }

  /** How long Extrude's arrow is in this view, in mm: ARROW_PX on screen where its foot is. */
  private arrowMm(): number | null {
    const ends = this.host.extrude.arrowEnds(1);
    if (!ends || this.image) return null;
    const away = this.camera.position.distanceTo(new THREE.Vector3(...ends[0]));
    return arrowLength(away, this.camera.fov, this.shownHeight());
  }

  /** The arrow's foot and tip on screen (client pixels), as segmentsNear takes them; null while there is none in view. */
  private arrowScreen(): Float64Array | null {
    const length = this.arrowMm();
    const ends = length === null ? null : this.host.extrude.arrowEnds(length);
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!ends || rect.width === 0 || rect.height === 0) return null;
    const screen = new Float64Array(4);
    ends.forEach((p, i) => {
      const v = new THREE.Vector3(...p).project(this.camera);
      const at = ndcToClient(v, rect);
      const drawable = v.z >= -1 && v.z <= 1;
      screen[2 * i] = drawable ? at.x : NaN;
      screen[2 * i + 1] = drawable ? at.y : NaN;
    });
    return screen;
  }

  /** Whether a point on screen is on Extrude's arrow: within ARROW_GRAB_PX of its line on screen. */
  private onArrow(clientX: number, clientY: number, pointer: "mouse" | "touch"): boolean {
    const screen = this.arrowScreen();
    return screen !== null && segmentsNear(screen, { x: clientX, y: clientY }, ARROW_GRAB_PX[pointer]).length > 0;
  }

  /** The distance along Extrude's arrow's line nearest the ray through a point on screen (extrude-pick.ts arrowDistance), or null. */
  private arrowAt(clientX: number, clientY: number): number | null {
    const arrow = this.host.extrude.state?.arrow;
    if (!arrow || this.image || !this.aim(clientX, clientY)) return null;
    const { origin, direction } = this.raycaster.ray;
    return arrowDistance(origin.toArray(), direction.toArray(), arrow.base, arrow.direction);
  }

  /** Sizes Extrude's arrow for this view as it draws; says where it is on screen on the element (`data-arrow`, foot then tip, read by the e2e test). */
  private sizeArrow() {
    const length = this.arrowMm();
    if (length !== null) this.host.extrude.placeArrow(length);
    const screen = length === null ? null : this.arrowScreen();
    const said = screen && [...screen].every(Number.isFinite) ? `${screen[0].toFixed(1)},${screen[1].toFixed(1)} ${screen[2].toFixed(1)},${screen[3].toFixed(1)}` : "";
    if ((this.element.dataset.arrow ?? "") === said) return;
    if (said) this.element.dataset.arrow = said;
    else delete this.element.dataset.arrow;
  }

  /** The offered outline under a point on screen that the body doesn't hide (ExtrudeLayer.profileAt), or null. */
  private profileAt(clientX: number, clientY: number): string | null {
    if (this.image || !this.aim(clientX, clientY)) return null;
    const faceMesh = this.host.faceMesh();
    const hit = faceMesh ? firstHit(faceMesh, this.raycaster) : null;
    const { origin, direction } = this.raycaster.ray;
    return this.host.extrude.profileAt(origin.toArray(), direction.toArray(), hit ? hit.distance : null);
  }

  /** The camera's ray through a point on screen (client pixels) in the raycaster; false when the view has no size. */
  private aim(clientX: number, clientY: number): boolean {
    const ndc = clientToNdc({ x: clientX, y: clientY }, this.renderer.domElement.getBoundingClientRect());
    if (!ndc) return false;
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    return true;
  }

  /** Where the ray through a point on screen meets a sketch plane, in its frame (null when it doesn't, or under an image). */
  private onPlane(clientX: number, clientY: number, plane: Plane): SketchXY | null {
    if (this.image || !this.aim(clientX, clientY)) return null;
    const { origin, direction } = this.raycaster.ray;
    return rayOnPlane(origin.toArray(), direction.toArray(), plane);
  }

  /** While the edited sketch asks for picks (27d): the body edge under a point on screen, else its face; nothing otherwise. */
  private sketchPick(clientX: number, clientY: number): { edge?: number | null; face?: number | null } {
    if (!this.host.sketchPicks()) return {};
    const edge = this.edgeAt(clientX, clientY);
    return { edge, face: edge === null ? this.faceAt(clientX, clientY) : null };
  }

  /** Where a point on screen meets a sketch plane and the size of a pixel there (sketch-view's pixelSize). */
  private pointerOn(clientX: number, clientY: number, plane: Plane): { at: SketchXY | null; pixel?: number } {
    const at = this.onPlane(clientX, clientY, plane);
    const pixel = at ? pixelSize(at, this.onPlane(clientX + 1, clientY, plane), this.onPlane(clientX, clientY + 1, plane)) : undefined;
    return pixel === undefined ? { at } : { at, pixel };
  }

  /**
   * Where the middle of this view meets a sketch plane and how big a pixel
   * is there (mm), and the view's diagonal in pixels, for the sketch grid.
   * When the middle misses the plane (looking along it or away), the
   * plane's origin and the pixel size at the camera's distance from it.
   * Null while the view has no size or shows an image.
   */
  planeLook(plane: Plane): { centre: SketchXY; pixel: number; diagonal: number } | null {
    const size = this.renderer.getSize(new THREE.Vector2());
    if (this.image || !(size.x > 0 && size.y > 0)) return null;
    const { left, top, right, bottom } = this.bleed;
    // The middle of the view, not of its canvas, which may run further one way than the other (bleed.ts).
    const hit = (dx: number, dy: number) => {
      this.raycaster.setFromCamera(new THREE.Vector2((2 * dx + left - right) / size.x, (2 * dy + bottom - top) / size.y), this.camera);
      return rayOnPlane(this.raycaster.ray.origin.toArray(), this.raycaster.ray.direction.toArray(), plane);
    };
    const [across2, down2] = [size.x + Math.abs(left - right), size.y + Math.abs(top - bottom)];
    const diagonal = Math.sqrt(across2 * across2 + down2 * down2); // to the canvas's furthest corner and as far the other way
    const centre = hit(0, 0);
    const pixel = pixelSize(centre, hit(1, 0), hit(0, -1));
    if (centre && pixel !== undefined) return { centre, pixel, diagonal };
    const away = this.camera.position.distanceTo(new THREE.Vector3(...plane.origin));
    const across = (2 * away * Math.tan((this.camera.fov * Math.PI) / 360)) / shownHeight(size.y - top - bottom, this.cover);
    return across > 0 && Number.isFinite(across) ? { centre: [0, 0], pixel: across, diagonal } : null;
  }

  /** World points on this view, in pixels from its top left; null for a point behind the camera or past the far plane. */
  screenPoints(points: readonly (readonly number[])[]): ({ x: number; y: number } | null)[] {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (this.image || rect.width === 0 || rect.height === 0) return points.map(() => null);
    return points.map((p) => {
      const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
      return v.z >= -1 && v.z <= 1 ? ndcToClient(v, { left: -this.bleed.left, top: -this.bleed.top, width: rect.width, height: rect.height }) : null;
    });
  }

  /** This view's size in CSS pixels (pinned labels hide off it). */
  canvasSize(): { width: number; height: number } {
    const rect = this.element.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }

  /** A number that changes whenever this view's camera or size does (the sketch grid is worked out again only then). */
  cameraState(): string {
    const size = this.renderer.getSize(new THREE.Vector2());
    return `${this.camera.matrixWorld.elements.join(",")}|${this.camera.projectionMatrix.elements.join(",")}|${size.x}x${size.y}`;
  }

  /** The offered origin plane under a point on screen, by id (the nearest), or null. */
  private planeAt(clientX: number, clientY: number): string | null {
    const meshes = this.host.planeMeshes();
    if (meshes.length === 0 || this.image || !this.aim(clientX, clientY)) return null;
    const [hit] = this.raycaster.intersectObjects(meshes, false);
    return hit ? (hit.object.userData.plane as string) : null;
  }

  /**
   * What a click (or tap) at a point on screen picks among the body's corners, edges and faces: at most one set. What
   * the shown workspace can pick (SharedViewport.pickWants) comes first: only faces, and no corner or edge is asked,
   * and a finger's tap fans out round itself (picking.ts faceForTap) so a face too thin to hit is still tapped. Else an offered corner, then an edge, then the face under the pointer, where a
   * corner or edge takes the pick only in the outer quarter of that face across the pointer (edgeTakesPick), so a face
   * a few pixels wide keeps its middle. `cornerTouch`: the corner's reach is a finger's (a hover after a tap).
   */
  private bodyTarget(clientX: number, clientY: number, touch: boolean, cornerTouch = touch): { face: number | null; edge: number | null; corner: number | null } {
    const wants = this.host.pickWants();
    if (wants === "bodies") return { face: this.faceAt(clientX, clientY) ?? (touch ? this.faceTapped(clientX, clientY) : null), edge: null, corner: null };
    if (wants === "faces") return { face: touch ? this.faceTapped(clientX, clientY) : this.faceAt(clientX, clientY), edge: null, corner: null };
    const under = this.faceAt(clientX, clientY);
    const corner = this.cornerAt(clientX, clientY, cornerTouch, under);
    if (corner !== null) return { face: null, edge: null, corner };
    const edge = this.edgeAt(clientX, clientY, under);
    return { face: edge === null ? under : null, edge, corner: null };
  }

  /** The face a finger's tap at a point on screen picks while only faces can be: the fan of faceForTap round it. */
  private faceTapped(clientX: number, clientY: number): number | null {
    return faceForTap(fanRays((dx, dy) => this.faceAt(clientX + dx, clientY + dy)));
  }

  /**
   * How far (px) face `face` runs on past a point on screen, going on away from `from` (where an edge or corner near it
   * is on screen), sampled a pixel at a time out to `upTo` px: the first pixel off the face less a half; Infinity past
   * `upTo` or with no face. Right on `from`, it goes along `along` (a unit direction) instead.
   */
  private faceBeyond(face: number | null, at: { x: number; y: number }, from: { x: number; y: number }, along: { x: number; y: number }, upTo: number): number {
    if (face === null) return Infinity;
    const d = Math.hypot(at.x - from.x, at.y - from.y);
    const u = d > 0 ? { x: (at.x - from.x) / d, y: (at.y - from.y) / d } : along;
    for (let k = 1; k <= upTo; k++) if (this.faceAt(at.x + k * u.x, at.y + k * u.y) !== face) return k - 0.5;
    return Infinity;
  }

  /** The kernel face index under a point on screen (client pixels), or null for empty space. */
  private faceAt(clientX: number, clientY: number): number | null {
    return this.faceHitAt(clientX, clientY)?.face ?? null;
  }

  /** The face under a point on screen (client pixels) and where the ray meets it in the world, or null. */
  private faceHitAt(clientX: number, clientY: number): { face: number; point: [number, number, number] } | null {
    const mesh = this.host.mesh();
    const faceMesh = this.host.faceMesh();
    if (!mesh || !faceMesh || this.image) return null; // the body is not drawn under an image
    const ndc = clientToNdc({ x: clientX, y: clientY }, this.renderer.domElement.getBoundingClientRect());
    if (!ndc) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.camera);
    // Nearest hit first; for indexed geometry faceIndex is the triangle number.
    const hit = firstHit(faceMesh, this.raycaster);
    const face = faceOfTriangle(mesh.triangle_faces, hit?.faceIndex);
    return face === null || hit === null ? null : { face, point: hit.point };
  }

  /** While planes are offered (26d): the plane or the face a click there picks (picking.ts planeOrFace), any face, offered or not, so a curved one can be refused in words. */
  private planeTarget(clientX: number, clientY: number): { plane: string | null; face: number | null; point?: [number, number, number] } {
    const hit = this.faceHitAt(clientX, clientY);
    const face = hit?.face ?? null;
    const plane = face === null ? this.planeAt(clientX, clientY) : null;
    const which = planeOrFace(plane !== null, face !== null);
    // Where on the face (SL #502: a face merged from level faces is named by the one under the pointer).
    return { plane: which === "plane" ? plane : null, face: which === "face" ? face : null, ...(which === "face" && hit !== null ? { point: hit.point } : {}) };
  }

  /**
   * The offered corner (host.corners(), Measure 35e2l3) nearest a point on
   * screen (client pixels) within CORNER_PICK_PX and not hidden by a face,
   * by its place in the list; null when none is offered or near.
   */
  private cornerAt(clientX: number, clientY: number, touch: boolean, under: number | null = null): number | null {
    const corners = this.host.corners();
    const faceMesh = this.host.faceMesh();
    if (!corners || corners.length === 0 || !faceMesh || this.image) return null;
    const rect = this.element.getBoundingClientRect();
    const at = { x: clientX - rect.left, y: clientY - rect.top };
    const reach = CORNER_PICK_PX[touch ? "touch" : "mouse"];
    const screen = this.screenPoints(corners);
    for (const i of pointsNear(screen, at, reach)) {
      const c = corners[i];
      const towards = new THREE.Vector3(c[0], c[1], c[2]).sub(this.camera.position);
      const distance = towards.length();
      this.raycaster.set(this.camera.position, towards.normalize());
      const hit = firstHit(faceMesh, this.raycaster);
      if (!unhidden(distance, hit ? hit.distance : null)) continue;
      // Seen: it takes the pick unless the pointer is in the middle of a thin face under it (edgeTakesPick).
      const p = screen[i]!;
      const away = this.faceBeyond(under, { x: clientX, y: clientY }, { x: p.x + rect.left, y: p.y + rect.top }, { x: 1, y: 0 }, beyondNeeded(reach));
      if (edgeTakesPick(Math.hypot(p.x - at.x, p.y - at.y), away, reach)) return i;
    }
    return null;
  }

  /**
   * The kernel edge index whose line passes within a few pixels of a point
   * on screen (client pixels) and is not hidden by a face there, or null.
   */
  private edgeAt(clientX: number, clientY: number, under: number | null = null): number | null {
    const mesh = this.host.mesh();
    const faceMesh = this.host.faceMesh();
    if (!mesh || !faceMesh || this.image) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const lines = mesh.edge_lines;
    const point = (i: number) => new THREE.Vector3(lines[3 * i], lines[3 * i + 1], lines[3 * i + 2]);
    const screen = this.edgeScreen(lines, rect);
    for (const { segment, t } of segmentsNear(screen, { x: clientX, y: clientY })) {
      // The edge's point nearest the pointer, and the first face towards it.
      const target = point(2 * segment).lerp(point(2 * segment + 1), t);
      const towards = target.clone().sub(this.camera.position);
      const distance = towards.length();
      this.raycaster.set(this.camera.position, towards.normalize());
      const hit = firstHit(faceMesh, this.raycaster);
      if (!unhidden(distance, hit ? hit.distance : null)) continue;
      // Seen: it takes the pick unless the pointer is in the middle of a thin face under it (edgeTakesPick); right on
      // its line, the face's run is looked for across the line.
      const [ax, ay, bx, by] = [screen[4 * segment], screen[4 * segment + 1], screen[4 * segment + 2], screen[4 * segment + 3]];
      const length = Math.hypot(bx - ax, by - ay);
      const across = length > 0 ? { x: -(by - ay) / length, y: (bx - ax) / length } : { x: 1, y: 0 };
      const nearest = { x: ax + t * (bx - ax), y: ay + t * (by - ay) };
      const away = this.faceBeyond(under, { x: clientX, y: clientY }, nearest, across, beyondNeeded(EDGE_PICK_PX));
      if (edgeTakesPick(Math.hypot(nearest.x - clientX, nearest.y - clientY), away, EDGE_PICK_PX)) return edgeOfSegment(mesh.edge_line_edges, segment);
    }
    return null;
  }

  /** The last edge ends worked out on screen (edgeAt), and what for: the lines, the camera's two matrices and the canvas's place. */
  private edgeScreenFor: { lines: ArrayLike<number>; camera: Float64Array; rect: readonly number[]; screen: Float64Array } | null = null;

  /**
   * Every edge-line end on screen (client pixels), x then y; NaN for ends
   * outside the camera's depth range. The same numbers as projecting each
   * end afresh: worked out again only when the lines, the camera or the
   * canvas's place changed, so a hover with the camera still projects none.
   */
  private edgeScreen(lines: ArrayLike<number>, rect: DOMRect): Float64Array {
    const key = new Float64Array(32);
    key.set(this.camera.matrixWorldInverse.elements, 0);
    key.set(this.camera.projectionMatrix.elements, 16);
    const place = [rect.left, rect.top, rect.width, rect.height];
    const was = this.edgeScreenFor;
    if (was && was.lines === lines && was.rect.every((v, i) => v === place[i]) && was.camera.every((v, i) => v === key[i])) return was.screen;
    const screen = new Float64Array((lines.length / 3) * 2);
    const v = new THREE.Vector3();
    for (let i = 0; i < lines.length / 3; i++) {
      v.set(lines[3 * i], lines[3 * i + 1], lines[3 * i + 2]).project(this.camera);
      const drawable = v.z >= -1 && v.z <= 1;
      const at = ndcToClient(v, rect);
      screen[2 * i] = drawable ? at.x : NaN;
      screen[2 * i + 1] = drawable ? at.y : NaN;
    }
    this.edgeScreenFor = { lines, camera: key, rect: place, screen };
    return screen;
  }

  /** Frames the current body from the home view (with none, the printer's plate; or the image from above while this view shows one); returns what it framed. */
  fit(): Framing | null {
    return this.setView("home");
  }

  /**
   * Fit with nothing selected: frames the whole body (and sketches, the one being drawn too) from the direction this view already looks from,
   * so only the pan and zoom change; Home (fit) is the one that turns the camera. While this view shows an image it
   * frames the image like every view. Returns what it framed (null if none).
   */
  fitKeepAngle(): Framing | null {
    if (this.image) return this.frameImage();
    const all = this.host.fitFraming(true);
    // Nothing to frame (an empty project): no angle of a part to keep, so the home view of the printer's plate
    // (framingOrPlate). In a sketch with nothing drawn yet the plate is framed as it is looked at: Fit never tips a sketch.
    if (!(all.radius > 0) && this.host.sketchPlane() === null) return this.setView("home");
    const framing = framingOrPlate(all);
    const towardCamera = this.camera.position.clone().sub(this.controls.target);
    const { position, target } = keepAngleBasis(towardCamera.toArray(), framing, this.camera.fov, this.camera.aspect);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.place(position, target, up.toArray());
    return framing;
  }

  /** Turns this view's camera to a standard view, framing the current body (with none, the printer's plate: framingOrPlate); while this view shows an image every view frames it from above. Returns what it framed (null if none). */
  setView(name: ViewName): Framing | null {
    if (this.image) return this.frameImage();
    const framing = framingOrPlate(this.host.fitFraming());
    const { position, target, up } = viewBasis(name, framing, this.camera.fov, this.camera.aspect);
    this.place(position, target, up);
    return framing;
  }

  /**
   * The named view (as setView: the body framed from there), glided to over `ms` (the ?demo tour: about 0.8 s, eased in
   * and out) instead of jumped to; at once under reduced motion. A press or wheel on the view stops it, as every glide.
   */
  glideToView(name: ViewName, ms = GLIDE_MS): Framing | null {
    if (this.image) return null;
    const framing = framingOrPlate(this.host.fitFraming());
    const to = viewBasis(name, framing, this.camera.fov, this.camera.aspect);
    if (reducedMotion(window)) this.place(to.position, to.target, to.up);
    else this.glide = { from: this.cameraPose(), to, done: 0, seen: performance.now(), ms };
    return framing;
  }

  /** Look At (SF2): square onto the plane from `side` of it (26d), its y axis (or −y from below) up, framing the body and the edited sketch (planeViewBasis); null while this view shows an image. */
  lookAt(plane: Plane, side: 1 | -1 = 1): Framing | null {
    if (this.image) return null;
    const framing = this.host.lookAtFraming(plane);
    const { position, target, up } = planeViewBasis(plane, framing, this.camera.fov, this.camera.aspect, side);
    this.place(position, target, up);
    return framing;
  }

  /**
   * Frames what is selected (faces and edges; a selected body is the whole
   * body) from this view's current direction; returns what it framed, or
   * null when nothing is selected, leaving the camera alone.
   */
  fitSelection(): Framing | null {
    const { body, faces, edges } = this.host.highlight();
    const mesh = this.host.mesh();
    if (!mesh || this.image) return null;
    const framing = faces.length || edges.length ? selectionFraming(mesh, faces, edges) : body ? this.host.bodyFraming() : null;
    if (!framing || !(framing.radius > 0)) return null;
    const towardCamera = this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = fitDistance(framing.radius, this.camera.fov, this.camera.aspect);
    const target = new THREE.Vector3(...framing.centre);
    const position = target.clone().addScaledVector(towardCamera, dist);
    // The camera's current screen-up keeps the roll when looking straight down.
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.place(position.toArray(), framing.centre, up.toArray());
    return framing;
  }

  /**
   * Turns the camera to face `face` of the body shown (TestLab's results card): square onto its outward side (a face round
   * on itself, from where the camera looks now), framed round the face, gliding there in about half a second, or at once
   * under reduced motion (face-look.ts, glide.ts). Null, camera untouched, with no such face or while this view shows an image.
   */
  lookAtFace(face: number): Framing | null {
    const mesh = this.host.mesh();
    if (!mesh || this.image) return null;
    const look = faceLook(mesh, face);
    if (look === null) return null;
    const towardNow = this.camera.position.clone().sub(this.controls.target).toArray();
    const to = faceLookPose(look, towardNow, this.camera.fov, this.camera.aspect);
    if (reducedMotion(window)) this.place(to.position, to.target, to.up);
    else this.glide = { from: this.cameraPose(), to, done: 0, seen: performance.now() };
    return look.framing;
  }

  /**
   * Turns the camera to a place on the body shown (TestLab's heat card, H4f: the hottest or coldest dot): from outside
   * along the faces' normals there, framed round it, gliding as lookAtFace does (face-look.ts placeLook). Null, camera
   * untouched, with no vertex there or while this view shows an image.
   */
  lookAtPlace(point: readonly number[]): Framing | null {
    const mesh = this.host.mesh();
    if (!mesh || this.image) return null;
    const look = placeLook(mesh, point);
    if (look === null) return null;
    const towardNow = this.camera.position.clone().sub(this.controls.target).toArray();
    const to = faceLookPose(look, towardNow, this.camera.fov, this.camera.aspect);
    if (reducedMotion(window)) this.place(to.position, to.target, to.up);
    else this.glide = { from: this.cameraPose(), to, done: 0, seen: performance.now() };
    return look.framing;
  }

  /**
   * Live design's "look here" (LV1f): the camera glides to frame a ball `size` mm across round `point`, still looking from
   * the direction it looks from now (never a direction someone else chose), the screen's up kept; at once under reduced
   * motion. Null, camera untouched, for a point or size that is not finite and positive, or while this view shows an image.
   */
  glideToPoint(point: readonly number[], size: number): Framing | null {
    if (this.image) return null;
    const toward = this.camera.position.clone().sub(this.controls.target).toArray();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).toArray();
    const to = lookPose(toward, up, point, size, this.camera.fov, this.camera.aspect);
    if (to === null) return null;
    this.glideOrPlace(to);
    return { centre: [point[0], point[1], point[2]], radius: size / 2 };
  }

  /**
   * What this view shows now, as a "look here" says it (LV1f): the point the camera orbits and the size of the ball round
   * it that just fills the narrower side of the view (the inverse of glideToPoint). Null while this view shows an image.
   */
  lookNow(): { point: [number, number, number]; size: number } | null {
    if (this.image) return null;
    const size = lookSize(this.camera.position.distanceTo(this.controls.target), this.camera.fov, this.camera.aspect);
    const point = this.controls.target.toArray() as [number, number, number];
    return [...point, size].every(Number.isFinite) && size > 0 ? { point, size } : null;
  }

  /** The camera glided back to a pose from `cameraPose()` (live design's "Back" after a look, LV1f); a pose with a number that is not finite is ignored. */
  glideToPose(pose: CameraPose) {
    if (this.image || ![...pose.position, ...pose.target, ...pose.up].every(Number.isFinite)) return;
    this.glideOrPlace(pose);
  }

  private glideOrPlace(to: GlidePose) {
    if (reducedMotion(window)) this.place(to.position, to.target, to.up);
    else this.glide = { from: this.cameraPose(), to, done: 0, seen: performance.now() };
  }

  /** Whether the camera is gliding now (a glide started by a look, a face looked at, a view on the cube's tour). */
  gliding(): boolean {
    return this.glide !== null;
  }

  /** Where the ray through a point on screen (client pixels) first meets the body shown, in the world, or null (live design's pointer, LV1f). */
  pointOnBody(clientX: number, clientY: number): [number, number, number] | null {
    return this.faceHitAt(clientX, clientY)?.point ?? null;
  }

  /**
   * A world point on screen in client pixels (live design's pointers, LV1f), and whether the body shown hides it from the
   * camera (something of it nearer along the line of sight by more than `HIDDEN_SLACK` of the distance). Null behind the
   * camera, past the far plane, or while this view shows an image.
   */
  whereOnScreen(point: readonly number[]): { x: number; y: number; hidden: boolean } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (this.image || rect.width === 0 || rect.height === 0) return null;
    const p = new THREE.Vector3(point[0], point[1], point[2]);
    const v = p.clone().project(this.camera);
    if (!(v.z >= -1 && v.z <= 1)) return null;
    const at = ndcToClient(v, rect);
    const faceMesh = this.host.faceMesh();
    let hidden = false;
    if (faceMesh) {
      const eye = this.camera.position.clone();
      const along = p.clone().sub(eye);
      const dist = along.length();
      if (dist > 0) {
        this.raycaster.set(eye, along.normalize());
        const hit = firstHit(faceMesh, this.raycaster);
        hidden = hit !== null && hit.distance < dist * (1 - HIDDEN_SLACK);
      }
    }
    return { x: at.x, y: at.y, hidden };
  }

  /** One frame of a glide: the camera where it is by now, the glide over once it arrives. */
  private stepGlide() {
    const glide = this.glide;
    if (glide === null) return;
    const now = performance.now();
    glide.done += glideStep(now - glide.seen);
    glide.seen = now;
    const t = glide.done / (glide.ms ?? GLIDE_MS);
    const at = glidePose(glide.from, glide.to, t);
    this.place(at.position, at.target, at.up); // place stops a glide: put it back until it arrives
    this.glide = t < 1 ? glide : null;
  }

  private place(position: readonly number[], target: readonly number[], up: readonly number[]) {
    this.glide = null;
    // The orbit stays about Z (camera.up); straight down or up, the view's
    // own up picks the camera's roll (orbitSafeOffset).
    const raw = new THREE.Vector3(...position).sub(new THREE.Vector3(...target));
    const dist = raw.length();
    const offset = new THREE.Vector3(...orbitSafeOffset(raw.toArray(), [up[0], up[1], up[2]]));
    this.controls.target.set(target[0], target[1], target[2]);
    this.camera.position.copy(this.controls.target).add(offset);
    if (dist > 0) {
      this.camera.near = dist / 1000;
      this.camera.far = dist * 100;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();
    this.clip();
    // A press before the next frame is drawn is read by this view, not by the one drawn last.
    this.camera.updateMatrixWorld();
  }

  /**
   * Shows an image as a flat sheet at its real size in this view (see
   * SharedViewport): nearest-neighbour when zoomed in, so each pixel stays
   * a crisp square, smoothed with mipmaps when zoomed out. The texture is
   * sRGB and the material unlit, so the screen shows the image's own
   * colours. The sheet is in the one scene, on a layer only this view's
   * camera sees, and this view stops seeing the body. Null shows the same
   * 2D view with no sheet: only the background.
   */
  showImage(image: ImageRep | null) {
    if (image === null) return this.showEmpty();
    checkTextureSize(image.width, image.height, this.renderer.capabilities.maxTextureSize);
    const sheet = imageSheet(image.width, image.height, image.mmPerPixel);
    const layer = this.image?.layer ?? freeImageLayers.shift();
    if (layer === undefined) throw new Error("Too many views are showing images at once.");
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(sheet.positions, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(sheet.uvs, 2));
    geometry.setIndex(sheet.indices);
    // The same bytes viewed as Uint8Array, no copy; decoded pixels never live in shared memory.
    const bytes = new Uint8Array(image.rgba.buffer as ArrayBuffer, image.rgba.byteOffset, image.rgba.byteLength);
    const texture = new THREE.DataTexture(bytes, image.width, image.height, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
    mesh.layers.set(layer);
    const first = !this.image?.sheet;
    this.enter2d(layer);
    this.removeSheet();
    this.image!.sheet = { mesh, texture, widthMm: sheet.widthMm, heightMm: sheet.heightMm };
    this.host.scene.add(mesh);
    this.element.dataset.image = `${image.width} x ${image.height} px, ${+sheet.widthMm.toPrecision(12)} x ${+sheet.heightMm.toPrecision(12)} mm`; // read by the e2e test
    this.element.classList.remove("image-empty");
    if (first) this.frameImage();
  }

  /** The 2D view with no sheet (showImage(null)): the background alone, never the body; an image shown before goes, the camera stays. */
  private showEmpty() {
    const layer = this.image?.layer ?? freeImageLayers.shift();
    if (layer === undefined) throw new Error("Too many views are showing images at once.");
    this.enter2d(layer);
    this.removeSheet();
    this.element.dataset.image = "none"; // read by the e2e test
    this.element.classList.add("image-empty"); // styles/image-empty.css: the prompt over an empty view
  }

  /** Switches this view to the top-down 2D mode on `layer`, keeping its 3D camera to give back; does nothing more when already there. */
  private enter2d(layer: number) {
    if (this.image) return;
    const saved = { position: this.camera.position.clone(), target: this.controls.target.clone(), near: this.camera.near, far: this.camera.far };
    this.image = { sheet: null, layer, saved };
    this.camera.layers.set(layer); // only the image: no body, grid or axes
    this.cube.element.hidden = true;
    // Top-down 2D: the left button pans instead of orbiting.
    this.controls.enableRotate = false;
    this.controls.screenSpacePanning = true;
    this.applyButtons();
    this.place([0, 0, this.camera.position.distanceTo(this.controls.target)], [0, 0, 0], [0, 1, 0]); // looking straight down
  }

  /** Leaves the 2D mode, removing any image, and gives back the body and the 3D camera as they were; does nothing when not in it. */
  clearImage() {
    if (!this.image) return;
    const { saved, layer } = this.image;
    this.removeSheet();
    this.image = null;
    freeImageLayers.push(layer);
    delete this.element.dataset.image;
    this.element.classList.remove("image-empty");
    this.camera.layers.set(0);
    this.cube.element.hidden = false;
    this.controls.enableRotate = true;
    this.applyButtons();
    this.controls.minDistance = NEAREST_VIEW;
    this.controls.maxDistance = FARTHEST_VIEW;
    this.controls.target.copy(saved.target);
    this.camera.position.copy(saved.position);
    this.camera.near = saved.near;
    this.camera.far = saved.far;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private removeSheet() {
    const sheet = this.image?.sheet;
    if (!sheet) return;
    this.host.scene.remove(sheet.mesh);
    sheet.mesh.geometry.dispose();
    (sheet.mesh.material as THREE.Material).dispose();
    sheet.texture.dispose();
    this.image!.sheet = null;
  }

  /** Looks straight down on the image's sheet, the whole of it in view; +Y up on screen. */
  private frameImage(): Framing | null {
    if (!this.image?.sheet) return null;
    const { widthMm, heightMm } = this.image.sheet;
    const dist = topDownDistance(widthMm, heightMm, this.camera.fov, this.camera.aspect);
    this.imageFrom = dist;
    this.place([0, 0, dist], [0, 0, 0], [0, 1, 0]);
    const range = imageZoomRange(dist);
    this.controls.minDistance = range.minDistance;
    this.controls.maxDistance = range.maxDistance;
    this.camera.near = range.near;
    this.camera.far = range.far;
    this.camera.updateProjectionMatrix();
    return { centre: [0, 0, 0], radius: Math.hypot(widthMm, heightMm) / 2 };
  }

  /** How far up the image was last framed from, mm. */
  private imageFrom = 0;
  /** The image is as it was framed, not moved or zoomed since: a view that changes size frames it again. */
  private imageAsFramed(): boolean {
    if (!this.image?.sheet || this.imageFrom === 0) return false;
    const [p, t] = [this.camera.position, this.controls.target];
    return Math.hypot(p.x, p.y, p.z - this.imageFrom, t.x, t.y, t.z) <= 1e-6 * this.imageFrom;
  }

  /** The width the view last had (0 before its first real size), so a resize knows whether the phone was turned. */
  private lastWidth = 0;
  /** The camera's distance is this share of the one it would have with no sheet over the view (cover.ts coverShare). */
  private coverShareNow = 1;

  /**
   * Frames this view above a phone sheet that stays open over its bottom (UI review R2b, cover.ts): `top` is the client y
   * of the sheet's top edge, null for none. The camera does not move: what was on the canvas is in the strip above.
   */
  setCover(top: number | null) {
    this.coverTop = top;
    this.resize();
  }

  /** How far the canvas runs past this view on each side, under the panels round it (bleed.ts). */
  private bleed: Bleed = NO_BLEED;

  /** The height in px the picture is framed in: the view's, less a sheet's cover (cover.ts). */
  private shownHeight(): number {
    return shownHeight(this.element.clientHeight, this.cover);
  }

  private resize() {
    // A6-7: the canvas's pixels follow the page's ratio now (a sharper screen, zoom); set before setSize, which sizes by it.
    this.pageRatio = window.devicePixelRatio;
    if (this.renderer.getPixelRatio() !== this.pageRatio * this.share) this.renderer.setPixelRatio(this.pageRatio * this.share);
    const { clientWidth: w, clientHeight: h } = this.element;
    if (w === 0 || h === 0) return;
    const box = this.element.getBoundingClientRect();
    const imageAsFramed = this.imageAsFramed();
    const coverBefore = this.cover;
    const lensBefore = { fov: this.camera.fov, aspect: this.camera.aspect };
    this.cover = coverOf(box.top, box.top + h, this.coverTop);
    // A sheet's cover keeps the part's size on screen: the camera's distance is held at coverShare of the sheetless one.
    const share = coverShare(h, this.cover);
    const coverScale = share / this.coverShareNow;
    this.coverShareNow = share;
    if (this.cover > 0) this.element.dataset.viewCover = String(Math.round(this.cover));
    else delete this.element.dataset.viewCover;
    this.element.style.setProperty("--view-cover", `${Math.round(this.cover)}px`); // where a key over the view can sit clear of the sheet
    this.bleed = bleedOf(this.element, box);
    const lens = bledWindow(viewWindow(w, h, this.cover), w, h, this.bleed);
    const { left, top, right, bottom } = this.bleed;
    const [wide, tall] = [w + left + right, h + top + bottom];
    Object.assign(this.renderer.domElement.style, this.bleed === NO_BLEED ? { inset: "0", width: "100%", height: "100%" } : { inset: `${-top}px auto auto ${-left}px`, width: `${wide}px`, height: `${tall}px` });
    this.cleared = true; // a canvas given a size, even its own, may come back empty
    this.renderer.setSize(wide, tall, false); // the drawing size only: the style above is the canvas's size on the page
    // A phone turned upright (or a view made narrower) kept the camera, so the part that filled the wide view ran
    // off both sides of the tall one (phone hunt 11-01): when the width changes, the camera moves along its line of
    // sight so the narrower field of view covers what it did (`refitScale`; turning back undoes it exactly). Not on the
    // first size (the camera was placed for it) nor when only the height changes (a toolbar or a keyboard settling).
    // A sheet opening or shutting keeps the part's size on screen (cover.ts coverShare).
    const scale = (this.lastWidth > 0 && w !== this.lastWidth ? refitScale(this.camera.fov, this.camera.aspect, lens.aspect) : 1) * coverScale;
    this.lastWidth = w;
    if (lens.offset) this.camera.setViewOffset(...lens.offset); // sets the aspect from the strip's size too
    else this.camera.clearViewOffset();
    this.camera.aspect = lens.aspect;
    this.camera.updateProjectionMatrix();
    // OrbitControls' finger and right-button pan turn pixels into mm by the canvas's height; the strip's is the one drawn.
    this.controls.panSpeed = tall / shownHeight(h, this.cover);
    this.controls.rotateSpeed = tall / h;
    // A sheet coming up over a part that was whole on the canvas: moved out, if need be, so it is whole in the strip.
    let whole = 1;
    const framing = this.cover > coverBefore && !this.image ? this.host.fitFraming() : null;
    if (framing && framing.radius > 0 && sphereWhole(this.cameraPose(), lensBefore, framing.centre, framing.radius * (1 - WHOLE_SLACK))) {
      const { position, target, up } = this.cameraPose();
      const moved = { position: position.map((p, i) => target[i] + (p - target[i]) * scale), target, up };
      whole = wholeScale(moved, { fov: this.camera.fov, aspect: lens.aspect }, framing.centre, framing.radius);
    }
    if (imageAsFramed) this.frameImage();
    else if (scale * whole !== 1) {
      const { position, target, up } = this.cameraPose();
      const away = this.camera.position.distanceTo(this.controls.target);
      const k = away > 0 ? Math.min(Math.max(away * scale * whole, this.controls.minDistance), this.controls.maxDistance) / away : 1;
      if (Number.isFinite(k) && k > 0 && k !== 1) this.setPose({ position: position.map((p, i) => target[i] + (p - target[i]) * k) as CameraPose["position"], target, up });
    }
  }

  /** What this view's renderer holds on the graphics card (the soak test's leak check): geometries, textures and shader programs. */
  gpuCounts(): { geometries: number; textures: number; programs: number } {
    const { memory, programs } = this.renderer.info;
    return { geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0 };
  }

  /** Stops drawing and takes this view's canvas, cube and legend out of its element. */
  /** The view cube's faces drawn again (the theme changed). */
  repaintCube() {
    this.cube.repaint();
  }

  dispose() {
    this.clearImage();
    this.renderer.setAnimationLoop(null);
    if (this.queuedHover) cancelAnimationFrame(this.queuedHover);
    this.resizer.disconnect();
    this.listening.abort(); // its listeners on the element, which outlives it, and the document's
    this.controls.dispose();
    this.renderer.domElement.remove();
    this.cube.element.remove();
    this.bar.element.remove();
    this.legend.remove();
    releaseShared(this.renderer, [this.host.scene]); // the scene outlives this view: let it forget this renderer
    this.renderer.dispose();
    // Give the WebGL context back now, not when the canvas is collected: a page has 16 at most, and the oldest (the main view's) is the one dropped.
    this.renderer.forceContextLoss();
  }
}

/**
 * How opaque the sketch grid's major lines are (minor ones fade in up to
 * this as they spread apart, sketch-view's minorStrength): light and see-
 * through, so the grid reads as paper under the sketch, never as the
 * body's dark edges.
 */
export const GRID_OPACITY = 0.16;
/** How opaque the tint of the sketch plane is (U7a): enough to see the plane as a surface from any side, light enough to leave the body and the sketch clear. */
export const PLANE_TINT_OPACITY = 0.07;
/** How opaque the origin axes are while sketching. */
export const AXIS_OPACITY = 1;
/** The dot on the offered corner under the pointer (Measure, 35e2l3), in CSS pixels across: bigger than an edge is wide, so it reads as the corner. */
export const CORNER_DOT_PX = 9;

/** How opaque an origin plane offered for a sketch is, under the pointer, and one not offered. */
export const PLANE_OPACITY = { offered: 0.2, hover: 0.45, off: 0.12 };
/** A mesh with no edges of its own gets a line where two faces meet at more than this, up to this many triangles. */
const CREASE_DEGREES = 30;
const CREASE_TRIANGLES = 150_000;
/** How opaque the body's faces and edges are while a sketch is edited, so what is drawn shows through it (SF2). On the dark
 * sheet the faces are lighter, or the body's near-black edges are lost and it reads as a smudge. */
export const BODY_FADE = { faces: { dark: 0.42, light: 0.3 }, edges: { dark: 0.9, light: 0.35 } };
/**
 * Draw order of the opaque lines and the body (three.js draws opaque objects
 * by renderOrder). The ground grid and axes come first and write no depth,
 * like a backdrop: every body and sketch is drawn over them, and a body edge
 * or sketch line lying on one (an extrude's bottom edges on the grid's
 * centre line, a box's corner edge on the Z axis) never fights it for the
 * pixels. Then finished sketches, then the body (0): a later line at the
 * same depth wins, so a body edge on a sketch line keeps its selection or
 * hover colour.
 */
const GROUND_ORDER = -2;
/** The corner dot (Measure, 35e2l3) comes last, over the analysis places too: it shows what a click picks. */
const CORNER_DOT_ORDER = 13;
/** The origin planes offered for a sketch: over the ground grid, under everything else (showPlanes). */
const PLANE_ORDER = -1.5;
const FINISHED_SKETCH_ORDER = -1;
/** A finished sketch whose plane is lost (26e): after the body, so its red shows on the edges it lies on. */
const LOST_SKETCH_ORDER = 0.5;

/** Empties a group, freeing its geometry and materials. */
/**
 * A mouse or pen moving with no button held while a drag is under way: its release went somewhere else (Alt-Tab, the
 * Windows key, a dialog mid-drag), so the drag has ended. A finger always holds its button while it moves.
 */
export const releaseLost = (e: PointerEvent) => e.pointerType !== "touch" && e.buttons === 0;

/** A kept Float32Array of `length` under `key` (paint's working arrays), made again only when the length changes. */
function scratchOf(kept: Map<string, Float32Array>, key: string, length: number): Float32Array {
  let a = kept.get(key);
  if (!a || a.length !== length) kept.set(key, (a = new Float32Array(length)));
  return a;
}

function clearGroup(group: THREE.Group) {
  for (const o of group.children) {
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  }
  group.clear();
}

/**
 * The one viewport: one scene with the current body, its selection, hover
 * and analysis overlays, seen through one or more views (split view, X3).
 * The main view fills the element the viewer was made with; the camera
 * methods of SharedViewport (fit, setView, fitSelection) act on it.
 */
export class Viewer implements SharedViewport {
  private scene = new THREE.Scene();
  private body = new THREE.Group();
  private mesh: DisplayMesh | null = null;
  private faces: THREE.BufferGeometry | null = null;
  private faceMesh: THREE.Mesh | null = null;
  private edges: LineSegmentsGeometry | null = null;
  /** paint's working colour arrays, kept between paints (body-colours.ts). */
  private paintScratch = new Map<string, Float32Array>();
  /** TestLab's colour map on the body on show (linear, three a vertex), drawn in place of the face colours; null when none. */
  private colourMap: Float32Array | null = null;
  /** Each face's own colour (sRGB 0–1, null for the grey) of the body on show, from showFaceColours; none until given. */
  private faceBase: readonly (Rgb | null)[] | null = null;
  private picker: ((pick: ViewportPick) => void) | null = null;
  private wanted: (() => PickWants) | null = null;
  /** Who hears which face the pointer is over (SharedViewport.onHover). */
  onHover: ((face: number | null) => void) | null = null;
  private menuHandler: ((pick: ViewportPick, at: { x: number; y: number }) => boolean) | null = null;
  private highlight: ViewportHighlight = NO_HIGHLIGHT;
  /** The offered corner, edge or face under the pointer while picking is on (at most one is set). */
  private hover: { face: number | null; edge: number | null; corner: number | null } = { face: null, edge: null, corner: null };
  /** The corners offered to pick (showCorners, Measure 35e2l3), and the dot drawn on the one under the pointer. */
  private cornerPoints: (readonly [number, number, number])[] | null = null;
  private cornerDot = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: CORNER_DOT_PX, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true }));
  private overlays = new Map<string, AnalysisOverlay>();
  private host: ViewHost;
  /** The ground grid and the model's axes, hidden while a sketch with its own grid and axes is edited. */
  private grid!: ReturnType<typeof groundGrid>;
  private stage = new Stage(GROUND_ORDER);
  /** SliceLab's printer plate (showPlate), over the pool of light and under the part's shadow. */
  private plateLayer = new PlateLayer(GROUND_ORDER - 0.15);
  /** The picked and hovered edges' wider lines (markEdges), and what they were drawn for. */
  private markedEdges = new THREE.Group();
  private marked: { mesh: DisplayMesh | null; key: string } = { mesh: null, key: "" };
  /** What was last shown, so a theme change draws it again in the new colours. */
  private lastSketches: readonly SketchDrawing[] | null = null;
  private lastPlanes: { planes: readonly OriginPlane[]; faces: readonly number[] } | null = null;
  private lastOrigin: OriginShown | null = null;
  private axes = new THREE.Group();
  /** The origin's planes the browser's eyes show (showOrigin): faint squares, none at first. */
  private originPlanes = new THREE.Group();
  /** The printer's build area when its eye is open (showOrigin): its box's edges, its floor and the floor's kept-clear parts. */
  private buildArea = new THREE.Group();
  /** The build area's box corners while it is drawn: Fit and the standard views frame it with the part (as a slicer shows its plate). */
  private areaCorners: number[][] = [];
  /** The edited sketch's grid and axes (redrawn when the main view's camera moves), what it was drawn for, and its minor lines' material (faded by zoom). */
  private sketchGridGroup = new THREE.Group();
  private gridFor: { plane: Plane; step: number | null } | null = null;
  private gridCamera = "";
  private gridKey = "";
  private minorMaterial: THREE.LineBasicMaterial | null = null;
  /** The edited sketch's ends in model space, for Look At. */
  private editedWorld: number[][] = [];
  /** The edited sketch's dimension values (47e), kept over their spots each frame of the main view. */
  private sketchLabels: SketchLabels;
  /** Elements a workspace keeps over points of the world (showPins, TestLab's probe labels H5a), placed each frame of the main view. */
  private pins: ViewPins;
  /** The names of the planes offered (showPlanes), kept over them the same way. */
  private planeNames: ViewPins;
  /** Every finished sketch's line ends in world space (lost ones too), framed with the body by Fit (fitFraming). */
  private finishedWorld: number[][] = [];
  /** The sketches drawn (showSketches) and the plane of the one being edited. */
  private sketches = new THREE.Group();
  private editedPlane: Plane | null = null;
  private editedSide: 1 | -1 = 1;
  /** Whether the edited sketch asks for picks (27d: SketchDrawing editing.picks). */
  private editedPicks = false;
  /** The edited sketch's points a press drags (editing.grab), in world coordinates; null when none can be. */
  private editedGrab: number[][] | null = null;
  private sketchHandler: ((pointer: SketchPointer) => void) | null = null;
  /** The origin planes drawn for picking (showPlanes). */
  private planes = new THREE.Group();
  private planeHits: THREE.Mesh[] = [];
  /** The body's faces offered with the planes (showPlanes), null while no planes are offered, and the offered plane under the pointer. */
  private pickFaces: ReadonlySet<number> | null = null;
  private planeHover: string | null = null;
  /** Extrude's outlines, preview and arrow (UX1b), and who hears its pointer. */
  private extrude = new ExtrudeLayer();
  private extrudeHandler: ((pointer: ExtrudePointer) => void) | null = null;
  /** Move's arrows and rings (35e2c), and who hears their drags. */
  private moveLayer = new MoveLayer();
  private aimLayer = new AimLayer();
  private aimHandler: ((pointer: AimPointer) => void) | null = null;
  /** The overlays' places in the world (36d: where a refused Combine would touch itself or be too thin). */
  private placesLayer = new PlacesLayer();
  /** An opened package's saved shapes while its design rebuilds (.spindle plan PR 5a2), and who hears them go. */
  private savedShapes = new SavedShapesLayer();
  private savedGone: (() => void) | null = null;
  private moveHandler: ((pointer: MovePointer) => void) | null = null;
  /** The main view first, then any added ones. */
  private views: ViewportView[] = [];
  readonly element: HTMLElement;

  constructor(container: HTMLElement) {
    this.element = container;
    const grid = (this.grid = this.makeGrid());
    // The model's axes, three.js's own, one helper per axis (each drawing only its own two points) so an eye can hide one.
    for (let k = 0; k < 3; k++) {
      const axis = new THREE.AxesHelper(20);
      axis.geometry.setDrawRange(2 * k, 2);
      axis.userData.axis = k;
      this.axes.add(axis);
    }
    for (const ground of [grid, ...this.axes.children as THREE.AxesHelper[]]) {
      ground.renderOrder = GROUND_ORDER;
      (ground.material as THREE.Material).depthWrite = false;
    }
    onViewTheme(() => this.refreshTheme()); // lives as long as the viewer
    this.element.dataset.origin = "x y z"; // read by the e2e test
    // Lit like a part on a workshop bench: a warm lamp up and to the right of the front, a cool window behind it to the
    // left, and light off the floor, so no two sides of a box are the same shade.
    const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
    key.position.set(1.1, -1.5, 3.4);
    const fill = new THREE.DirectionalLight(0xcfe6ff, 0.12);
    fill.position.set(-2.4, 0.6, 0.6);
    // A cool light from behind draws a bright line round the far side of a round part.
    const rim = new THREE.DirectionalLight(0xbfdcf4, 0.4);
    rim.position.set(0.6, 3, 1.2);
    // The room round it, mirrored faintly (studio.ts): a flat side shades from end to end as a real one does.
    this.scene.environment = studioRoom();
    this.scene.environmentIntensity = 0.62;
    this.scene.add(this.stage.group, this.plateLayer.group, grid, this.axes, this.originPlanes, this.buildArea, new THREE.HemisphereLight(0xf4f8ff, 0x5b6c86, 0.12), key, fill, rim, this.body, this.markedEdges, this.sketches, this.sketchGridGroup, this.planes, this.extrude.group, this.moveLayer.group, this.aimLayer.group, this.placesLayer.group, this.cornerDot);

    this.cornerDot.visible = false; // until a corner is under the pointer
    this.scene.add(this.savedShapes.group); // empty until an opened package's saved shapes are shown (showSavedShapes)
    this.cornerDot.renderOrder = CORNER_DOT_ORDER;
    this.host = {
      scene: this.scene,
      lightMoves: new LightMoves(),
      body: this.body,
      mesh: () => this.mesh,
      faceMesh: () => this.faceMesh,
      highlight: () => this.highlight,
      picking: () => this.picker !== null,
      pick: (pick) => this.picker?.(pick),
      pickWants: () => this.wanted?.() ?? "any",
      menu: (pick, at) => (this.picker ? (this.menuHandler?.(pick, at) ?? false) : false),
      setHover: (face, edge, corner) => this.setHover(face, edge, corner ?? null),
      corners: () => (this.picker ? this.cornerPoints : null),
      bodyFraming: () => this.bodyFraming(),
      fitFraming: (edited) => this.fitFraming(edited),
      sketchPlane: () => (this.sketchHandler ? this.editedPlane : null),
      sketchSide: () => this.editedSide,
      sketchPointer: (pointer) => this.sketchHandler?.(pointer),
      sketchPicks: () => this.sketchHandler !== null && this.editedPlane !== null && this.editedPicks,
      sketchGrab: () => (this.sketchHandler !== null && this.editedPlane !== null ? this.editedGrab : null),
      planeMeshes: () => this.planeHits,
      offeredFaces: () => this.pickFaces,
      setPlaneHover: (plane) => this.setPlaneHover(plane),
      lookAtFraming: (plane) => this.lookAtFraming(plane),
      frame: (view) => this.frame(view),
      extrude: this.extrude,
      extruding: () => this.extrudeHandler !== null && this.extrude.state !== null,
      extrudePointer: (pointer) => this.extrudeHandler?.(pointer),
      setExtrudeHover: (profile, arrow) => {
        if (!this.extrude.setHover(profile, arrow)) return;
        if (profile) this.element.dataset.extrudeHover = profile;
        else delete this.element.dataset.extrudeHover;
        // A region that can't be extruded says why under the pointer (step 48); a tap says it in the panel.
        const why = arrow ? null : this.extrude.refusal(profile);
        if (why) this.element.title = why;
        else this.element.removeAttribute("title");
        this.element.dataset.arrowHot = String(arrow);
      },
      move: this.moveLayer,
      moving: () => this.moveHandler !== null && this.moveLayer.state !== null,
      movePointer: (pointer) => this.moveHandler?.(pointer),
      setMoveHot: (handle) => {
        if (!this.moveLayer.setHot(handle)) return;
        if (handle) this.element.dataset.moveHot = handle;
        else delete this.element.dataset.moveHot;
      },
      aims: this.aimLayer,
      aiming: () => this.aimHandler !== null && this.aimLayer.state.length > 0,
      aimPointer: (pointer) => this.aimHandler?.(pointer),
      setAimHot: (id) => {
        if (!this.aimLayer.setHot(id)) return;
        if (id) this.element.dataset.aimHot = id;
        else delete this.element.dataset.aimHot;
      },
    };
    this.views.push(new ViewportView(this.host, container));
    this.sketchLabels = new SketchLabels(container);
    this.pins = new ViewPins(container);
    this.planeNames = new ViewPins(container);
    this.paint();
  }

  /** The ground grid in the theme's colours (stage.ts), drawn first and writing no depth like the axes. */
  private makeGrid() {
    const grid = groundGrid(GROUND_GRID.centre, GROUND_GRID.lines);
    grid.renderOrder = GROUND_ORDER;
    this.stage.colour(STAGE_LIGHT.colour, STAGE_LIGHT.glow, STAGE_LIGHT.shade);
    grid.visible = this.grid ? this.grid.visible : true;
    return grid;
  }

  /** The theme changed (U1b): the backdrop follows by itself (painted every frame); the ground grid, the body's colours and everything drawn with a theme colour are drawn again. */
  private refreshTheme() {
    const old = this.grid;
    this.grid = this.makeGrid();
    this.scene.remove(old);
    old.geometry.dispose();
    (old.material as THREE.Material).dispose();
    this.scene.add(this.grid);
    this.paint();
    this.drawCornerDot();
    if (this.lastSketches) this.showSketches(this.lastSketches);
    if (this.lastPlanes) this.showPlanes(this.lastPlanes.planes, this.lastPlanes.faces);
    if (this.lastOrigin) this.showOrigin(this.lastOrigin);
    if (this.plateLayer.plate) this.plateLayer.show(this.plateLayer.plate, viewTheme());
    for (const view of this.views) view.repaintCube();
  }

  /** The view filling the viewer's own element. */
  get main(): ViewportView {
    return this.views[0];
  }

  /** The body on show as edge lines (pairs of x y z points), for the home screen's turning picture; null with no body. */
  outline(): ArrayLike<number> | null {
    return this.mesh ? this.mesh.edge_lines : null;
  }

  /**
   * The body on show as triangles (corner points x y z, three corner numbers a triangle, counter-clockwise seen from
   * outside), for the home screen's turning picture to paint solid; null with no body. The same array each time until the
   * body changes.
   */
  surface(): { positions: ArrayLike<number>; indices: ArrayLike<number> } | null {
    const mesh = this.mesh;
    if (!mesh) return null;
    if (this.surfaceOf?.mesh !== mesh) this.surfaceOf = { mesh, surface: { positions: mesh.positions, indices: mesh.indices } };
    return this.surfaceOf.surface;
  }
  private surfaceOf: { mesh: DisplayMesh; surface: { positions: ArrayLike<number>; indices: ArrayLike<number> } } | null = null;

  /** The main view's renderer counts and how many objects the scene holds (the soak test's leak check). */
  memoryCounts(): { geometries: number; textures: number; programs: number; objects: number } {
    let objects = 0;
    this.scene.traverse(() => objects++);
    return { ...this.views[0].gpuCounts(), objects };
  }

  /** Another view of the same scene, filling `container`, with its own camera; it starts at the home view of the current body. */
  addView(container: HTMLElement): ViewportView {
    if (this.views.some((v) => v.element === container)) throw new Error("That element already shows a view");
    const view = new ViewportView(this.host, container);
    view.setQuiet(this.quiet);
    this.views.push(view);
    this.paint();
    view.fit();
    return view;
  }

  /**
   * A phone sheet that stays open over the bottom of the view starts at client y `top` (null: none): every view frames
   * the strip above it, each by how much of it the sheet covers (UI review R2b, cover.ts). The app's sheet-cover.ts says.
   */
  setCover(top: number | null) {
    for (const view of this.views) view.setCover(top);
  }

  /** Who says the design is rebuilding (SharedViewport.setQuiet; each pane for itself): quiet while any one does. */
  private quietFor = new Set<object>();
  private get quiet(): boolean {
    return this.quietFor.size > 0;
  }
  /** Quiet frames (quiet-frames.ts) while `owner` (a pane; the viewer itself by default) has the design rebuilding. */
  setQuiet(on: boolean, owner: object = this) {
    if (on) this.quietFor.add(owner);
    else this.quietFor.delete(owner);
    for (const view of this.views) view.setQuiet(this.quiet);
  }

  /** Takes an added view away; false for the main view or one already removed. */
  removeView(view: ViewportView): boolean {
    const i = this.views.indexOf(view);
    if (i <= 0) return false;
    this.views.splice(i, 1);
    view.dispose();
    return true;
  }

  /** How many views show the scene (1 unless split). */
  get viewCount(): number {
    return this.views.length;
  }

  /** Takes the body on show away (its geometry released): none is drawn, picked or framed until the next showBody. */
  private dropBody() {
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.body.clear();
    this.stage.show(null);
    this.mesh = null;
    this.faces = null;
    this.faceMesh = null;
    this.edges = null;
    this.hover = { face: null, edge: null, corner: null };
    this.colourMap = null;
    delete this.element.dataset.colourMap;
    this.faceBase = null;
    delete this.element.dataset.faceColours;
    this.markEdges();
  }

  /**
   * An opened package's saved shapes (.spindle plan PR 5a2: its mesh cache), drawn grey and see-through in place of
   * the body while the design is rebuilt from its history. The body on show until now (the project before) goes, so
   * nothing can be picked; Fit and the standard views frame the shapes until a body is drawn. They go at the next
   * showBody, whatever it shows (the rebuild: the cache always loses), or at `showSavedShapes(null)`; `gone` is called
   * once when they do. `data-saved-shapes` on the element says "bodies triangles" while they show.
   */
  showSavedShapes(shapes: readonly SavedShape[] | null, gone?: () => void) {
    const before = this.savedGone;
    this.savedGone = null;
    if (shapes === null) {
      if (this.savedShapes.counts.bodies > 0) this.savedShapes.show(null);
      delete this.element.dataset.savedShapes;
    } else {
      this.dropBody();
      this.savedShapes.show(shapes);
      const { bodies, triangles } = this.savedShapes.counts;
      if (bodies > 0) {
        this.element.dataset.savedShapes = `${bodies} ${triangles}`;
        this.savedGone = gone ?? null;
      } else delete this.element.dataset.savedShapes;
    }
    before?.();
    if (shapes !== null && this.savedGone === null) gone?.(); // nothing to show: gone at once
  }

  /** The mesh on show, as it was given to showBody; null with none. */
  bodyShown(): DisplayMesh | null {
    return this.mesh;
  }

  /** How many sketches are drawn (read by the e2e tests). */
  get sketchesShown(): number {
    return this.lastSketches?.length ?? 0;
  }

  showBody(mesh: DisplayMesh) {
    this.showSavedShapes(null); // a body drawn is the design: the saved shapes shown while it rebuilt go
    this.dropBody();

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(mesh.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(mesh.normals, 3));
    geometry.setIndex(mesh.indices);
    this.mesh = mesh;
    this.stage.show(mesh, this.plateLayer.plate?.lo[2]);
    this.faces = geometry;
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.2,
      roughness: 0.34,
      polygonOffset: true, // keep edges drawn on top of faces
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    // Edges as screen-space strips EDGE_WIDTH_PX wide (a WebGL line is one
    // device pixel, faint and jagged); the width is in CSS pixels, so each
    // view's own size is the material's resolution, set as it draws. The
    // strips are triangles, so they take a polygon offset too: pulled the
    // other way from the faces, so a finished sketch's line lying on an edge
    // (an extrude's sketch on its bottom edges) never speckles through it.
    // They write no depth, so a lost sketch's red, drawn after the body
    // (LOST_SKETCH_ORDER), still shows on the edges it lies on.
    const edges = new LineSegmentsGeometry();
    edges.setPositions(mesh.edge_lines);
    this.edges = edges;
    const edgeMaterial = new LineMaterial({ vertexColors: true, linewidth: EDGE_WIDTH_PX, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false });
    const edgeLines = new LineSegments2(edges, edgeMaterial);
    edgeLines.onBeforeRender = (renderer) => renderer.getSize(edgeMaterial.resolution);
    this.faceMesh = new THREE.Mesh(geometry, material);
    this.body.add(this.faceMesh, edgeLines);
    // A mesh that comes with no edges (SliceLab's plate) gets the lines of its own creases, so it reads as the same part.
    if (mesh.edge_lines.length === 0 && mesh.indices.length > 0 && mesh.indices.length <= 3 * CREASE_TRIANGLES) {
      const creases = new THREE.EdgesGeometry(geometry, CREASE_DEGREES);
      const lines = new LineSegmentsGeometry();
      lines.setPositions((creases.getAttribute("position") as THREE.BufferAttribute).array as Float32Array);
      creases.dispose();
      this.body.add(this.edgeStrip(lines, new THREE.Color(...EDGE_COLOUR).convertSRGBToLinear(), EDGE_WIDTH_PX, -1));
    }
    this.hover = { face: null, edge: null, corner: null }; // indices of the old body
    this.fadeBody();
    this.paint();
  }

  get onPick() {
    return this.picker;
  }

  /** Picking also turns hover on; null turns both off. A click in any view picks. */
  set onPick(handler: ((pick: ViewportPick) => void) | null) {
    this.picker = handler;
    if (!handler) this.setHover(null, null);
  }

  get onMenu() {
    return this.menuHandler;
  }

  get pickWants() {
    return this.wanted;
  }

  set pickWants(wants: (() => PickWants) | null | undefined) {
    this.wanted = wants ?? null;
  }

  set onMenu(handler: ((pick: ViewportPick, at: { x: number; y: number }) => boolean) | null | undefined) {
    this.menuHandler = handler ?? null;
  }

  get onSketchPointer() {
    return this.sketchHandler;
  }

  get onExtrudePointer() {
    return this.extrudeHandler;
  }

  set onExtrudePointer(handler: ((pointer: ExtrudePointer) => void) | null) {
    this.extrudeHandler = handler;
    if (!handler) this.extrude.setHover(null, false);
  }

  /**
   * Extrude in the view (UX1b): the closed outlines to pick as see-through
   * fills on their planes, the extrude as OK would make it see-through, and
   * the distance arrow on its end; null takes them away. Says on the
   * element what is offered, chosen and previewed (read by the e2e test).
   */
  showExtrude(show: ExtrudeShow | null) {
    this.extrude.show(show);
    const said = { extrudeProfiles: show?.profiles.map((p) => p.id).join(" "), extrudeChosen: show?.chosen ?? undefined, extrudeAlso: show?.alsoChosen?.length ? show.alsoChosen.join(" ") : undefined, extrudePreview: show ? String(show.preview !== null) : undefined, extrudeDistance: show?.arrow ? String(show.arrow.distance) : undefined };
    for (const [key, value] of Object.entries(said)) {
      if (value === undefined) delete this.element.dataset[key];
      else this.element.dataset[key] = value;
    }
    if (!show) {
      delete this.element.dataset.extrudeHover;
      this.element.removeAttribute("title");
    }
  }

  get onMovePointer() {
    return this.moveHandler;
  }

  set onMovePointer(handler: ((pointer: MovePointer) => void) | null) {
    this.moveHandler = handler;
    if (!handler) this.host.setMoveHot(null);
  }

  /** TestLab's load arrows to drag (H5c3); an empty list or no handler takes them away. */
  showAimArrows(arrows: readonly AimArrow[], onAim: ((pointer: AimPointer) => void) | null) {
    this.aimHandler = onAim;
    this.aimLayer.show(onAim === null ? [] : arrows);
    if (this.aimLayer.state.length === 0) {
      this.aimHandler = null;
      this.host.setAimHot(null);
    }
  }

  /** Move's arrows and rings at `show.centre` (35e2c); null takes them away. Says the centre on the element (`data-move-centre`, read by the e2e test). */
  showMoveHandles(show: MoveHandlesShow | null) {
    this.moveLayer.show(show);
    if (!show) this.host.setMoveHot(null);
    if (show) this.element.dataset.moveCentre = show.centre.join(",");
    else delete this.element.dataset.moveCentre;
  }

  set onSketchPointer(handler: ((pointer: SketchPointer) => void) | null) {
    this.sketchHandler = handler;
    this.labelSketches();
  }

  /**
   * Draws the sketches: lines, and for the one being edited its grid, its
   * points, the rubber-band line and the snap's marks. The edited one is
   * drawn over everything (no depth test; the body is see-through meanwhile).
   * A finished one is depth-tested like the body's edges, so the body hides
   * what is behind it (as an extruded sketch's back lines) and the faces'
   * polygon offset keeps a line lying on a face in front of it; drawn after
   * the ground grid and axes but before the body (FINISHED_SKETCH_ORDER), so
   * where it lies on a body edge the edge, with its selection or hover
   * colour, is drawn over it. A finished one whose plane is lost (26e) is
   * red and drawn after the body (LOST_SKETCH_ORDER): it most often lies on
   * the edges of the extrude built from it, and the warning must show
   * there. Edges projected into a sketch (27d) are drawn in a colour of
   * their own, brighter while it is edited, their points as dots.
   * Replaces what was drawn.
   */
  showSketches(drawings: readonly SketchDrawing[]) {
    this.lastSketches = drawings;
    clearGroup(this.sketches);
    this.editedPlane = null;
    this.editedSide = 1;
    this.editedPicks = false;
    this.editedGrab = null;
    this.gridFor = null;
    this.editedWorld = [];
    this.finishedWorld = [];
    let lines = 0;
    let lost = 0;
    let projected = 0;
    let labels: PlacedLabel[] = [];
    let construction = 0;
    for (const d of drawings) {
      const at = (p: SketchXY) => toWorld(d.plane, p);
      const segments = (pairs: readonly (readonly [SketchXY, SketchXY])[], colour: number, order: number) => {
        if (pairs.length === 0) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pairs.flatMap(([a, b]) => [...at(a), ...at(b)]), 3));
        const finished = order === FINISHED_SKETCH_ORDER || order === LOST_SKETCH_ORDER;
        const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial(finished ? { color: colour } : { color: colour, depthTest: false, transparent: true }));
        l.renderOrder = order;
        this.sketches.add(l);
      };
      const dots = (points: readonly SketchXY[], colour: number, order: number) => {
        if (points.length === 0) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(points.flatMap((p) => at(p)), 3));
        const finished = order === FINISHED_SKETCH_ORDER;
        const dot = new THREE.Points(g, new THREE.PointsMaterial({ color: colour, size: 7, sizeAttenuation: false, ...(finished ? {} : { depthTest: false, transparent: true }) }));
        dot.renderOrder = order;
        this.sketches.add(dot);
      };
      lines += d.lines.length;
      construction += d.construction?.length ?? 0;
      const shown = d.projected ?? { lines: [], points: [] };
      projected += shown.lines.length + shown.points.length;
      const projectedWorld = [...shown.lines.flatMap(([a, b]) => [at(a), at(b)]), ...shown.points.map(at)];
      if (!d.editing) {
        this.finishedWorld.push(...[...d.lines, ...(d.construction ?? [])].flatMap(([a, b]) => [at(a), at(b)]), ...projectedWorld);
        // 27d: projected edges in their own colour (red with the rest when the sketch is lost).
        segments(shown.lines, d.lost ? SKETCH_COLOURS.lost : SKETCH_COLOURS.projectedFinished, d.lost ? LOST_SKETCH_ORDER : FINISHED_SKETCH_ORDER);
        dots(shown.points, d.lost ? SKETCH_COLOURS.lost : SKETCH_COLOURS.projectedFinished, FINISHED_SKETCH_ORDER);
        // 26e: a sketch whose plane is lost red, where it stays.
        if (d.lost) segments(d.lines, SKETCH_COLOURS.lost, LOST_SKETCH_ORDER);
        else segments(d.lines, SKETCH_COLOURS.finished, FINISHED_SKETCH_ORDER);
        if (d.construction) segments(d.construction, d.lost ? SKETCH_COLOURS.lost : SKETCH_COLOURS.finished, d.lost ? LOST_SKETCH_ORDER : FINISHED_SKETCH_ORDER);
        if (d.lost) lost += d.lines.length;
        continue;
      }
      this.editedPlane = d.plane;
      this.editedSide = d.side === -1 ? -1 : 1;
      this.editedPicks = d.editing.picks === true;
      this.editedGrab = d.editing.grab && d.editing.grab.length > 0 ? d.editing.grab.map(at) : null;
      this.gridFor = { plane: d.plane, step: d.editing.gridSnap ? d.editing.grid : null };
      this.editedWorld = [...d.lines.flatMap(([a, b]) => [at(a), at(b)]), ...d.editing.points.map(at), ...projectedWorld];
      labels = (d.editing.labels ?? []).map((l) => ({ id: l.id, world: at(l.at), text: l.text, fighting: l.fighting }));
      segments(d.lines, SKETCH_COLOURS.line, 3);
      if (d.construction) segments(d.construction, SKETCH_COLOURS.construction, 3);
      segments(shown.lines, SKETCH_COLOURS.projected, 3);
      // The Select tool's: the curve under the pointer lighter, the selected ones lit over it.
      if (d.editing.hover && d.editing.hover.length > 0) segments(d.editing.hover, SKETCH_COLOURS.hover, 3.5);
      if (d.editing.picked && d.editing.picked.length > 0) segments(d.editing.picked, SKETCH_COLOURS.picked, 3.6);
      if (d.editing.constraints && d.editing.constraints.length > 0) segments(d.editing.constraints, SKETCH_COLOURS.constraint, 3.7);
      if (d.editing.fighting && d.editing.fighting.length > 0) segments(d.editing.fighting, SKETCH_COLOURS.lost, 3.8);
      if (d.editing.preview.length > 0) segments(d.editing.preview, SKETCH_COLOURS.preview, 4);
      if (d.editing.points.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(d.editing.points.flatMap((p) => at(p)), 3));
        const dots = new THREE.Points(g, new THREE.PointsMaterial({ color: SKETCH_COLOURS.point, size: 7, sizeAttenuation: false, depthTest: false, transparent: true }));
        dots.renderOrder = 5;
        this.sketches.add(dots);
      }
      if (d.editing.snap) segments(d.editing.snap.marks, SKETCH_COLOURS.snap, 7);
    }
    this.showGround();
    this.gridCamera = this.gridKey = ""; // drawn again on the next frame, for this sketch
    if (!this.gridFor) this.drawGrid(null);
    this.fadeBody();
    // Read by the e2e test: how many lines are drawn, and the edited sketch's points and preview.
    const edited = drawings.find((d) => d.editing)?.editing;
    const xy = (p: SketchXY) => `${p[0]},${p[1]}`;
    this.element.dataset.sketchLines = String(lines);
    this.element.dataset.sketchConstruction = String(construction);
    this.element.dataset.sketchLost = String(lost);
    this.element.dataset.sketchProjected = String(projected);
    this.element.dataset.sketchPicks = String(this.editedPicks);
    this.element.dataset.sketchPoints = edited ? edited.points.map(xy).join(" ") : "";
    this.element.dataset.sketchPreview = edited ? edited.preview.map((s) => s.map(xy).join(" ")).join(" | ") : "";
    this.element.dataset.sketchSnap = edited?.snap?.label ?? "";
    this.element.dataset.sketchPicked = String(edited?.picked?.length ?? 0);
    this.element.dataset.sketchConstraints = String(edited?.constraintCount ?? 0);
    this.element.dataset.sketchFighting = String(edited?.fighting?.length ?? 0);
    this.sketchLabels.show(labels);
    this.element.dataset.sketchLabels = labels.map((l) => l.text).join(" | ");
    this.labelSketches();
  }

  /**
   * Before each frame of the main view: when its camera or size moved, the
   * edited sketch's grid for where the view's middle meets the plane and
   * the pixel size there (sketch-view's sketchGrid), drawn again only when
   * its spacing or reach changed; the minor lines' strength follows the zoom.
   */
  private frame(view: ViewportView) {
    if (view !== this.main) return;
    const state = view.cameraState();
    this.sketchLabels.place(state, (points) => view.screenPoints(points));
    this.pins.place(state, view.canvasSize(), (points) => view.screenPoints(points));
    this.planeNames.place(state, view.canvasSize(), (points) => view.screenPoints(points));
    this.sayPins();
    if (!this.gridFor) return;
    if (state === this.gridCamera) return;
    this.gridCamera = state;
    const look = view.planeLook(this.gridFor.plane);
    if (!look) return;
    this.drawGrid(sketchGrid(look.centre, look.pixel, look.diagonal, this.gridFor.step));
  }

  /** Draws the sketch grid and axes (null takes them away); says the spacing on the element (read by the e2e test). */
  private drawGrid(grid: ReturnType<typeof sketchGrid>) {
    const plane = this.gridFor?.plane;
    if (!grid || !plane) {
      clearGroup(this.sketchGridGroup);
      this.minorMaterial = null;
      this.gridKey = "";
      delete this.element.dataset.sketchGrid;
      delete this.element.dataset.sketchAxes;
      return;
    }
    if (this.minorMaterial) this.minorMaterial.opacity = GRID_OPACITY * grid.strength;
    this.element.dataset.sketchGrid = `minor ${grid.minor} major ${grid.major} strength ${grid.strength.toFixed(2)}`;
    const key = `${grid.minor} ${grid.bounds.join(" ")}`;
    if (key === this.gridKey) return;
    this.gridKey = key;
    clearGroup(this.sketchGridGroup);
    const at = (p: SketchXY) => toWorld(plane, p);
    const segments = (pairs: readonly (readonly [SketchXY, SketchXY])[], colour: number, opacity: number, order: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pairs.flatMap(([a, b]) => [...at(a), ...at(b)]), 3));
      const material = new THREE.LineBasicMaterial({ color: colour, depthTest: false, depthWrite: false, transparent: true, opacity });
      const l = new THREE.LineSegments(g, material);
      l.renderOrder = order;
      this.sketchGridGroup.add(l);
      return material;
    };
    // The plane itself, tinted (U7a), under the lines: it shows from the back and edge on too.
    const sheet = gridSheet(grid.bounds).flatMap((p) => at(p));
    const tint = new THREE.BufferGeometry();
    tint.setAttribute("position", new THREE.Float32BufferAttribute(sheet, 3));
    tint.setIndex([0, 1, 2, 0, 2, 3]);
    const fill = new THREE.Mesh(tint, new THREE.MeshBasicMaterial({ color: SKETCH_COLOURS.plane, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, opacity: PLANE_TINT_OPACITY }));
    fill.renderOrder = 0.5;
    this.sketchGridGroup.add(fill);
    this.minorMaterial = segments(grid.lines.filter((l) => !l.major).map((l) => [l.a, l.b]), SKETCH_COLOURS.grid, GRID_OPACITY * grid.strength, 1);
    segments(grid.lines.filter((l) => l.major).map((l) => [l.a, l.b]), SKETCH_COLOURS.grid, GRID_OPACITY, 1);
    if (grid.axes.x) segments([grid.axes.x], SKETCH_COLOURS.axisX, AXIS_OPACITY, 2);
    if (grid.axes.y) segments([grid.axes.y], SKETCH_COLOURS.axisY, AXIS_OPACITY, 2);
    this.element.dataset.sketchAxes = [grid.axes.x ? "x" : "", grid.axes.y ? "y" : ""].filter(Boolean).join(" ");
  }

  /** While a sketch is edited the body is drawn see-through (BODY_FADE), so the sketch shows through it; solid again after. */
  private fadeBody() {
    const faded = this.editedPlane !== null;
    for (const o of this.body.children) {
      if (!(o instanceof THREE.Mesh)) continue; // the faces, and the edges (LineSegments2 is a Mesh)
      const m = o.material as THREE.Material;
      if (m.transparent !== faded) m.needsUpdate = true;
      m.transparent = faded;
      m.depthWrite = !faded && o === this.faceMesh; // the edges never write depth (showBody)
      m.opacity = faded ? (o === this.faceMesh ? BODY_FADE.faces[viewTheme()] : BODY_FADE.edges[viewTheme()]) : 1;
    }
    this.element.dataset.bodyFaded = String(faded);
  }

  /**
   * What Look At frames (framing.ts): the body's box corners and the edited sketch's ends, else round the plane's origin;
   * when the plane holds a face of the body smaller than the body (a sketch on a small face) that face and the sketch (U7a2).
   */
  private lookAtFraming(plane: Plane): Framing {
    const box = new THREE.Box3().setFromObject(this.body);
    const corners = box.isEmpty() ? [] : [box.min.toArray(), box.max.toArray()];
    const whole = lookAtFraming([...corners, ...this.editedWorld], plane.origin);
    const inPlane = this.mesh ? pointsInPlane(this.mesh.positions, plane) : [];
    return faceFraming(inPlane, this.editedWorld, whole, plane.origin, this.mesh && inPlane.length >= 3 ? pieceCount(this.mesh.positions, this.mesh.indices) : 1);
  }

  /** Look At in the main view. */
  lookAt(plane: Plane, side: 1 | -1 = 1): Framing | null {
    return this.main.lookAt(plane, side);
  }

  lookAtFace(face: number): Framing | null {
    return this.main.lookAtFace(face);
  }

  lookAtPlace(point: readonly number[]): Framing | null {
    return this.main.lookAtPlace(point);
  }

  /** Live design (LV1f): the main view's camera, to glide back to after a look. */
  cameraPose(): CameraPose {
    return this.main.cameraPose();
  }

  /** Live design's "look here" in the main view (ViewportView.glideToPoint). */
  glideToPoint(point: readonly number[], size: number): Framing | null {
    return this.main.glideToPoint(point, size);
  }

  /** What the main view shows now as a "look here" says it (ViewportView.lookNow). */
  lookNow(): { point: [number, number, number]; size: number } | null {
    return this.main.lookNow();
  }

  /** The main view glided back to a pose from cameraPose (ViewportView.glideToPose). */
  glideToPose(pose: CameraPose) {
    this.main.glideToPose(pose);
  }

  /** Whether the main view's camera is gliding now. */
  gliding(): boolean {
    return this.main.gliding();
  }

  /** Where a point on screen (client pixels) meets the body in the main view, or null (ViewportView.pointOnBody). */
  pointOnBody(clientX: number, clientY: number): [number, number, number] | null {
    return this.main.pointOnBody(clientX, clientY);
  }

  /** A world point on the main view's screen and whether the body hides it (ViewportView.whereOnScreen). */
  whereOnScreen(point: readonly number[]): { x: number; y: number; hidden: boolean } | null {
    return this.main.whereOnScreen(point);
  }

  /** The edited sketch's points (line ends, placed points) on screen, in the main view's pixels, for keeping a box clear of them. */
  editedScreenPoints(): { x: number; y: number }[] {
    return this.main.screenPoints(this.editedWorld).filter((p): p is { x: number; y: number } => p !== null);
  }

  /** A point of the edited sketch's plane on screen, in the main view's pixels (where the pointer now is after the view changed size). */
  sketchScreenPoint(at: SketchXY): { x: number; y: number } | null {
    return this.editedPlane ? this.main.screenPoints([toWorld(this.editedPlane, at)])[0] : null;
  }

  /** Says on the element whether a sketch is being edited with the pointer on it (read by the e2e test). */
  private labelSketches() {
    const editing = this.sketchHandler !== null && this.editedPlane !== null;
    this.element.dataset.sketching = String(editing);
    this.main.sketchPans(editing);
  }

  /**
   * Draws the origin planes as squares from the origin, as wide as the
   * 1.6 times the body's framing radius (at least 20 mm), so each sticks
   * out past the body. An offered one can be clicked, with the body's
   * `faces` (26d). The planes are drawn behind the body wherever it is,
   * even where a plane is nearer (drawn first, in the opaque pass with
   * blending of their own, so the body then covers them), since a face
   * under the pointer is what a click picks (picking.ts planeOrFace).
   */
  showPlanes(planes: readonly OriginPlane[], faces: readonly number[] = []) {
    this.lastPlanes = { planes, faces };
    clearGroup(this.planes);
    this.planeHits = [];
    this.planeHover = null;
    this.pickFaces = planes.length > 0 || faces.length > 0 ? new Set(faces) : null;
    if (!this.pickFaces) this.setHover(null, null);
    const half = Math.max(10, 0.8 * this.bodyFraming().radius);
    // See-through, but drawn with the opaque objects (before the body, PLANE_ORDER): three.js keeps a material's
    // own blending when it is not `transparent` only for CustomBlending, so the alpha is mixed by hand.
    const behindBody = { ...UNDER, depthTest: false, depthWrite: false };
    for (const p of planes) {
      const from = p.centred ? -half : 0;
      const corners: SketchXY[] = [[from, from], [from + 2 * half, from], [from + 2 * half, from + 2 * half], [from, from + 2 * half]];
      const world = corners.map((c) => toWorld(p.plane, c));
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(world.flat(), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: p.offered ? SKETCH_COLOURS.plane : SKETCH_COLOURS.planeOff, opacity: p.offered ? PLANE_OPACITY.offered : PLANE_OPACITY.off, side: THREE.DoubleSide, ...behindBody }));
      fill.renderOrder = PLANE_ORDER;
      fill.userData.plane = p.id;
      const outline = new THREE.BufferGeometry();
      outline.setAttribute("position", new THREE.Float32BufferAttribute(world.flat(), 3));
      const rim = new THREE.LineLoop(outline, new THREE.LineBasicMaterial({ color: p.offered ? SKETCH_COLOURS.plane : SKETCH_COLOURS.planeOff, opacity: p.offered ? 1 : 0.4, ...behindBody }));
      rim.renderOrder = PLANE_ORDER;
      this.planes.add(fill, rim);
      if (p.offered) this.planeHits.push(fill);
    }
    // Each name lies on its plane's outer half, where the other planes and a part at the origin are not: the ground's by its side edge, past the part standing on it.
    this.planeNames.show(
      planes.filter((p) => p.name !== undefined).map((p) => {
        const element = Object.assign(this.element.ownerDocument.createElement("span"), { className: "view-plane-name", textContent: p.name });
        const [along, up] = p.centred ? [0.6, 0.6] : Math.abs(p.plane.normal[2]) > 0.5 ? [1.95, 0.7] : Math.abs(p.plane.normal[1]) > 0.5 ? [1.7, 1.6] : [1.5, 1.5];
        return { id: `plane-${p.id}`, world: toWorld(p.plane, [along * half, up * half]), element };
      }),
    );
    this.element.dataset.planes = planes.map((p) => `${p.id}${p.offered ? "" : " (not offered)"}`).join(", "); // read by the e2e test
    this.element.dataset.pickFaces = faces.join(" "); // read by the e2e test
    delete this.element.dataset.hoverPlane;
  }

  /**
   * The origin's axes and planes the browser's eyes show (Ben, 2026-10-29):
   * each axis drawn or not; each plane shown a faint square from the
   * origin, as an offered plane is drawn but quieter (never clicked: the
   * planes offered for a sketch are showPlanes'). Hidden with the grid while
   * a sketch is edited, which has its own axes.
   */
  showOrigin(shown: OriginShown) {
    this.lastOrigin = shown;
    for (const a of this.axes.children) a.visible = shown.axes[a.userData.axis as number];
    clearGroup(this.originPlanes);
    const half = Math.max(10, 0.8 * this.bodyFraming().radius);
    const behindBody = { ...UNDER, depthTest: false, depthWrite: false };
    for (const { plane, centred } of shown.planes) {
      const lo = centred === true ? -half : 0;
      const hi = centred === true ? half : 2 * half;
      const world = ([[lo, lo], [hi, lo], [hi, hi], [lo, hi]] as SketchXY[]).map((c) => toWorld(plane, c));
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(world.flat(), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: SKETCH_COLOURS.planeOff, opacity: PLANE_OPACITY.off, side: THREE.DoubleSide, ...behindBody }));
      const outline = new THREE.BufferGeometry();
      outline.setAttribute("position", new THREE.Float32BufferAttribute(world.flat(), 3));
      const rim = new THREE.LineLoop(outline, new THREE.LineBasicMaterial({ color: SKETCH_COLOURS.planeOff, opacity: 0.4, ...behindBody }));
      fill.renderOrder = rim.renderOrder = PLANE_ORDER;
      this.originPlanes.add(fill, rim);
    }
    const names = ["x", "y", "z"].filter((_, k) => shown.axes[k]);
    this.element.dataset.origin = [...names, ...shown.planes.map((p) => p.id)].join(" "); // read by the e2e test
    this.drawBuildArea(shown.buildArea);
  }

  /**
   * The printer's build area (Ben, 2026-11-01): the printable box's twelve edges, a faint floor with its front strip
   * and front-left corner shaded (kept clear for the printer's own moves), all red when the bodies go outside it. The
   * body hides what is behind it; the floor sits just under the part's lowest face (a polygon offset), never over it.
   */
  private drawBuildArea(area: OriginShown["buildArea"]) {
    clearGroup(this.buildArea);
    this.areaCorners = area ? [[...area.lo], [...area.hi]] : [];
    if (!area) {
      delete this.element.dataset.buildArea;
      return;
    }
    const colour = area.outside ? BUILD_AREA_COLOURS.outside : BUILD_AREA_COLOURS.fits;
    const [x0, y0, z0] = area.lo;
    const [x1, y1, z1] = area.hi;
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]);
    const edges = [0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(edges.flatMap((k) => corners[k]), 3));
    const box = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: area.outside ? 0.95 : 0.6, depthWrite: false }));
    const rect = ([a, b, c, d]: readonly number[], fill: number, opacity: number) => {
      const r = new THREE.BufferGeometry();
      r.setAttribute("position", new THREE.Float32BufferAttribute([a, b, z0, c, b, z0, c, d, z0, a, d, z0], 3));
      r.setIndex([0, 1, 2, 0, 2, 3]);
      const m = new THREE.Mesh(r, new THREE.MeshBasicMaterial({ color: fill, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      m.renderOrder = PLANE_ORDER;
      return m;
    };
    box.renderOrder = PLANE_ORDER;
    this.buildArea.add(
      rect([x0, y0, x1, y1], colour, area.outside ? 0.1 : 0.05),
      rect(area.strip, BUILD_AREA_COLOURS.keptClear, 0.22),
      rect(area.corner, BUILD_AREA_COLOURS.keptClear, 0.22),
      box,
    );
    this.element.dataset.buildArea = area.outside ? "outside" : "fits"; // read by the e2e test
  }

  /** The offered plane under the pointer drawn brighter (PLANE_OPACITY.hover); said on the element for the e2e test. */
  private setPlaneHover(plane: string | null) {
    if (plane === this.planeHover) return;
    this.planeHover = plane;
    for (const m of this.planeHits) (m.material as THREE.MeshBasicMaterial).opacity = m.userData.plane === plane ? PLANE_OPACITY.hover : PLANE_OPACITY.offered;
    if (plane) this.element.dataset.hoverPlane = plane;
    else delete this.element.dataset.hoverPlane;
  }

  showSelection(highlight: ViewportHighlight) {
    this.highlight = { body: highlight.body, faces: [...highlight.faces], edges: [...highlight.edges] };
    this.paint();
  }

  private setHover(face: number | null, edge: number | null, corner: number | null = null) {
    if (face === this.hover.face && edge === this.hover.edge && corner === this.hover.corner) return;
    const was = this.hover.face;
    this.hover = { face, edge, corner };
    this.drawCornerDot();
    this.paint();
    if (face !== was) this.onHover?.(face);
  }

  showCorners(corners: readonly (readonly [number, number, number])[] | null) {
    this.cornerPoints = corners && corners.length > 0 ? corners.map((c) => [c[0], c[1], c[2]] as const) : null;
    if (this.cornerPoints) this.element.dataset.corners = String(this.cornerPoints.length); // read by the e2e test
    else delete this.element.dataset.corners;
    if (this.hover.corner !== null) this.setHover(null, null, null);
  }

  /** The dot on the corner under the pointer, in the hover colour, drawn over the body; none while no corner is. */
  private drawCornerDot() {
    const c = this.hover.corner === null ? undefined : this.cornerPoints?.[this.hover.corner];
    this.cornerDot.visible = c !== undefined;
    if (!c) return;
    this.cornerDot.geometry.setAttribute("position", new THREE.Float32BufferAttribute([...c], 3));
    (this.cornerDot.material as THREE.PointsMaterial).color.setHex(SKETCH_COLOURS.hover);
  }

  showPins(pins: readonly ViewPin[]) {
    this.pins.show(pins);
    this.sayPins();
  }

  /** Says on the element how many pins are shown and in sight (read by the e2e test). */
  private sayPins() {
    const { pins, seen } = this.pins.counts();
    const said = pins === 0 ? undefined : `${seen}/${pins}`;
    if (this.element.dataset.viewPins === said) return;
    if (said === undefined) delete this.element.dataset.viewPins;
    else this.element.dataset.viewPins = said;
  }

  showColourMap(colours: readonly number[] | null) {
    if (colours === null) this.colourMap = null;
    else {
      const out = new Float32Array(colours.length);
      for (let i = 0; i + 2 < colours.length; i += 3) out.set(linearOf([colours[i], colours[i + 1], colours[i + 2]]), i);
      this.colourMap = out;
    }
    if (this.colourMap) this.element.dataset.colourMap = String(this.colourMap.length / 3); // read by the e2e test
    else delete this.element.dataset.colourMap;
    this.paint();
  }

  /**
   * Paints each face of the body on show in its own colour (Design's body colours, step 66b): `colours` holds one
   * sRGB colour (0 to 1) or null (the grey) per face of the mesh last given to showBody, under overlays and the
   * selection's tint, until null or a new body. A list that doesn't cover every face paints them all grey.
   */
  showFaceColours(colours: readonly (readonly [number, number, number] | null)[] | null) {
    this.faceBase = colours === null ? null : colours.map((c) => (c === null ? null : ([c[0], c[1], c[2]] as Rgb)));
    const n = this.faceBase?.filter((c) => c !== null).length ?? 0;
    if (n > 0) this.element.dataset.faceColours = String(n); // read by the e2e test: how many faces have a colour of their own
    else delete this.element.dataset.faceColours;
    this.paint();
  }

  setOverlay(overlay: AnalysisOverlay) {
    this.overlays.set(overlay.id, overlay);
    this.paint();
  }

  showPlate(plate: PrinterPlate | null) {
    const was = this.plateLayer.plate;
    if (JSON.stringify(was) === JSON.stringify(plate)) return;
    this.plateLayer.show(plate, viewTheme());
    if (was?.lo[2] !== plate?.lo[2]) this.stage.show(this.mesh, plate?.lo[2]);
    if (plate) this.element.dataset.plate = plate.outside ? "outside" : "fits"; // read by the e2e test
    else delete this.element.dataset.plate;
    this.showGround();
  }

  /** What is under the part: nothing while a sketch is edited, a printer's plate where one is shown, else the grid and the axes. */
  private showGround() {
    const on = this.editedPlane === null;
    this.stage.group.visible = this.plateLayer.group.visible = this.originPlanes.visible = this.buildArea.visible = on;
    this.grid.visible = this.axes.visible = on && this.plateLayer.plate === null;
  }

  clearOverlay(id: string) {
    if (this.overlays.delete(id)) this.paint();
  }

  /**
   * Colours the body's faces from the overlays, tints the selected and
   * hovered ones, colours selected and hovered edges, and lists the
   * overlays in every view's legend.
   */
  /** Edge segments as strips `px` wide of one colour, pulled `pull` steps towards the eye off the faces they lie on. */
  private edgeStrip(lines: LineSegmentsGeometry, colour: THREE.ColorRepresentation, px: number, pull: number): LineSegments2 {
    const material = new LineMaterial({ color: colour, linewidth: px, polygonOffset: true, polygonOffsetFactor: pull, polygonOffsetUnits: pull, depthWrite: false });
    const strip = new LineSegments2(lines, material);
    strip.onBeforeRender = (renderer) => renderer.getSize(material.resolution);
    return strip;
  }

  /** The picked edges (blue in a dark rim) and the hovered one, drawn wider over the body's own; again only when they change. */
  private markEdges() {
    const mesh = this.mesh;
    const picked = mesh ? [...this.highlight.edges] : [];
    const hovered = mesh && this.hover.edge !== null && !picked.includes(this.hover.edge) ? [this.hover.edge] : [];
    const key = `${picked.join()}|${hovered.join()}`;
    if (this.marked.mesh === mesh && this.marked.key === key) return;
    this.marked = { mesh, key };
    clearGroup(this.markedEdges);
    if (!mesh) return;
    const blue = new THREE.Color(...SELECTION_COLOUR).convertSRGBToLinear();
    const add = (edges: readonly number[], colour: THREE.ColorRepresentation, px: number, order: number) => {
      const at = edgeSegments(mesh.edge_lines, mesh.edge_line_edges, edges);
      if (at.length === 0) return;
      const lines = new LineSegmentsGeometry();
      lines.setPositions(at);
      const strip = this.edgeStrip(lines, colour, px, -2 - order);
      strip.renderOrder = order; // the rim first, the blue over it
      this.markedEdges.add(strip);
    };
    add(picked, MARKED_EDGE_RIM, MARKED_EDGE_PX.rim, 1);
    add(picked, blue, MARKED_EDGE_PX.selected, 2);
    add(hovered, blue, MARKED_EDGE_PX.hover, 2);
  }

  private paint() {
    this.markEdges();
    const overlays = [...this.overlays.values()];
    for (const view of this.views) view.label(overlays, this.highlight, this.hover);
    this.placesLayer.show(overlays);
    const { points, lines } = this.placesLayer.counts;
    if (points + lines > 0) this.element.dataset.overlayPlaces = `points ${points} lines ${lines}`; // read by the e2e test
    else delete this.element.dataset.overlayPlaces;
    if (!this.mesh || !this.faces) return;
    // The colours are worked out into arrays kept between paints (body-colours.ts) and only the run that changed is
    // sent to the GPU: a hover on a big design used to allocate a colour per vertex and upload every vertex again.
    const faces = this.faces;
    // A run alone only with one renderer: each view's renderer uploads by itself and three.js forgets the runs after
    // the first upload, so with two views (split) a second renderer could miss a run; it gets the whole array then.
    const ranged = this.views.length === 1;
    const nextFaces = this.colourMap && this.colourMap.length === this.mesh.positions.length ? mapColourArray(this.mesh, this.colourMap, this.highlight, scratchOf(this.paintScratch, "faces", this.mesh.positions.length)) : faceColourArray(this.mesh, overlays, this.highlight, this.hover.face, scratchOf(this.paintScratch, "faces", this.mesh.positions.length), this.faceBase);
    const colour = faces.getAttribute("color") as THREE.BufferAttribute | undefined;
    if (colour && colour.array.length === nextFaces.length && colour.array instanceof Float32Array) {
      const changed = copyChanged(colour.array, nextFaces);
      if (changed) {
        if (ranged) colour.addUpdateRange(changed.start, changed.count);
        colour.needsUpdate = true;
      }
    } else faces.setAttribute("color", new THREE.BufferAttribute(nextFaces.slice(), 3));
    if (!this.edges) return;
    const nextEdges = edgeColourArray(this.mesh.edge_line_edges, this.highlight, this.hover.edge, scratchOf(this.paintScratch, "edges", this.mesh.edge_lines.length));
    const start = this.edges.getAttribute("instanceColorStart") as THREE.InterleavedBufferAttribute | undefined;
    const buffer = start?.data;
    if (buffer && buffer.array.length === nextEdges.length && buffer.array instanceof Float32Array) {
      const changed = copyChanged(buffer.array, nextEdges);
      if (changed) {
        if (ranged) buffer.addUpdateRange(changed.start, changed.count);
        buffer.needsUpdate = true;
      }
    } else this.edges.setColors(nextEdges.slice());
  }

  /** Sphere around the current body's bounding box (radius 0 if none). */
  bodyFraming(): Framing {
    return partFraming(this.bodyCorners());
  }

  /**
   * Sphere around the current body and the finished sketches drawn, lost
   * ones too (partFraming; radius 0 if none): what Fit and the standard
   * views frame, so a sketch whose face went is never left out of view
   * (hunt 26h). Not what a change must keep in view (bodyFraming): finishing
   * a sketch never moves the camera.
   */
  fitFraming(edited = false): Framing {
    return onPlate(this.framedByFit(edited), this.plateLayer.plate);
  }

  private framedByFit(edited: boolean): Framing {
    return partFraming([...this.bodyCorners(), ...this.finishedWorld, ...(edited ? this.editedWorld : []), ...this.areaCorners]);
  }

  private bodyCorners(): number[][] {
    const box = new THREE.Box3().setFromObject(this.body);
    // While an opened package's saved shapes stand in for the body (no body is drawn meanwhile), they are what is framed.
    const saved = this.savedShapes.corners();
    return box.isEmpty() ? saved : [box.min.toArray(), box.max.toArray(), ...saved];
  }

  /** Frames the current body from the home view in the main view; returns what it framed (null if none). */
  fit(): Framing | null {
    return this.main.fit();
  }

  /** Frames the current body in the main view from the direction it already looks from; returns what it framed (null if none). */
  fitKeepAngle(): Framing | null {
    return this.main.fitKeepAngle();
  }

  /** A picture of the main view as on screen, without the view cube (File > Save picture). */
  picture(): Promise<Blob | null> {
    return this.main.picture();
  }

  thumbnail(width: number, height: number): string | null {
    return this.main.thumbnail(width, height);
  }

  /** Turns the main view's camera to a standard view, framing the current body. */
  setView(name: ViewName): Framing | null {
    return this.main.setView(name);
  }

  /** Frames the selection in the main view, from its current direction. */
  fitSelection(): Framing | null {
    return this.main.fitSelection();
  }

  /** Shows an image, or the empty 2D view for null, in the main view (see ViewportView.showImage). */
  showImage(image: ImageRep | null) {
    this.main.showImage(image);
  }

  /** Takes the main view's image away. */
  clearImage() {
    this.main.clearImage();
  }
}
