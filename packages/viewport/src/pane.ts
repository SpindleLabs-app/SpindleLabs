// Split view (X3): each workspace on screen gets a SharedViewport of its
// own over one view of the one viewer. Scene methods (body, selection,
// overlays) go to the viewer, so every view draws the same thing; camera
// methods (fit, setView, fitSelection, lookAt), an image (showImage, clearImage)
// and a picture of the view (picture) go to that pane's view only.
import type { AimArrow, AimPointer, AnalysisOverlay, DisplayMesh, ExtrudePointer, ExtrudeShow, Framing, PickWants, ImageRep, MoveHandlesShow, MovePointer, OriginPlane, OriginShown, PrinterPlate, Plane, SharedViewport, SketchDrawing, SketchPointer, SketchXY, ViewName, ViewPin, ViewportHighlight, ViewportPick } from "@fission/core";

/** What a pane needs of its view: the element it fills and its camera. */
export interface PaneCamera {
  readonly element: HTMLElement;
  fit(): Framing | null;
  /** Frames the body from the direction this view already looks from (SL #819 D-10). */
  fitKeepAngle?(): Framing | null;
  setView(name: ViewName): Framing | null;
  fitSelection(): Framing | null;
  lookAt(plane: Plane, side?: 1 | -1): Framing | null;
  /** Turns this view's camera to a face of the body shown (TestLab's results card, face-look.ts). */
  lookAtFace?(face: number): Framing | null;
  /** Turns this view's camera to a place on the body shown (TestLab's heat card, face-look.ts placeLook). */
  lookAtPlace?(point: readonly number[]): Framing | null;
  /** Glides this view's camera to a ball round a point (Design's Show the gap). */
  glideToPoint?(point: readonly number[], size: number): Framing | null;
  glideToView?(name: ViewName, ms?: number): Framing | null;
  showImage(image: ImageRep | null): void;
  clearImage(): void;
  leaveNavTool(): boolean;
  /** A picture of this view as on screen, without the view cube (File > Save picture). */
  picture?(): Promise<Blob | null>;
}

type PickHandler = (pick: ViewportPick) => void;
type SketchHandler = (pointer: SketchPointer) => void;
type ExtrudeHandler = (pointer: ExtrudePointer) => void;
type MoveHandler = (pointer: MovePointer) => void;
type MenuHandler = (pick: ViewportPick, at: { x: number; y: number }) => boolean;

/**
 * Returns a maker of panes over `scene` (the Viewer). The viewer has one
 * pick handler; each pane sets its own, and the viewer uses the one set
 * most recently by a pane that still has one. So one pane clearing its
 * handler on hide never takes away another pane's (a click in any view
 * then picks for the workspace that still listens).
 */
export function paneViewports(scene: SharedViewport): (view: PaneCamera) => SharedViewport {
  const pickers = new Map<object, PickHandler>(); // in the order they were set
  const sketchers = new Map<object, SketchHandler>(); // the same rule for the sketch pointer
  const extruders = new Map<object, ExtrudeHandler>(); // and for Extrude's (UX1b)
  const movers = new Map<object, MoveHandler>(); // and for Move's handles (35e2c)
  const menus = new Map<object, MenuHandler>(); // and for the view's menu on a body
  const wants = new Map<object, () => PickWants>(); // what each pane's clicks can pick: the one whose pick handler is used says
  const hovers = new Map<object, (face: number | null) => void>(); // and who hears what its pointer is over: the same rule
  const sync = () => {
    scene.onPick = [...pickers.values()].at(-1) ?? null;
    const picking = [...pickers.keys()].at(-1);
    scene.pickWants = picking === undefined ? null : (wants.get(picking) ?? null);
    scene.onHover = picking === undefined ? null : (hovers.get(picking) ?? null);
    scene.onSketchPointer = [...sketchers.values()].at(-1) ?? null;
    scene.onExtrudePointer = [...extruders.values()].at(-1) ?? null;
    scene.onMovePointer = [...movers.values()].at(-1) ?? null;
    scene.onMenu = [...menus.values()].at(-1) ?? null;
  };
  return (view) => {
    const key = {};
    return {
      element: view.element,
      showBody: (mesh: DisplayMesh) => scene.showBody(mesh),
      ...(scene.bodyShown ? { bodyShown: () => scene.bodyShown!() } : {}),
      // Quiet frames are the scene's: while the design rebuilds, every view of it draws only what moves (quiet-frames.ts).
      // Each pane says for itself (Design's rebuild, TestLab's lend), so one ending never makes another's loud.
      setQuiet: (on: boolean) => scene.setQuiet?.(on, key),
      showColourMap: (colours: readonly number[] | null) => scene.showColourMap?.(colours),
      showFaceColours: (colours: readonly (readonly [number, number, number] | null)[] | null) => scene.showFaceColours?.(colours),
      // The pins are the scene's (one layer, placed on the main view), as the sketch's dimension labels are.
      showPins: (pins: readonly ViewPin[]) => scene.showPins?.(pins),
      // The aim arrows are the scene's too (TestLab's, H5c3): the pane that shows them last hears their drags.
      showAimArrows: (arrows: readonly AimArrow[], onAim: ((pointer: AimPointer) => void) | null) => scene.showAimArrows?.(arrows, onAim),
      bodyFraming: () => scene.bodyFraming(),
      fit: () => view.fit(),
      ...(view.fitKeepAngle ? { fitKeepAngle: () => view.fitKeepAngle!() } : {}),
      // The picture is this pane's view, as the camera methods are (split view: the pane the File menu is for).
      ...(view.picture ? { picture: () => view.picture!() } : {}),
      setView: (name: ViewName) => view.setView(name),
      fitSelection: () => view.fitSelection(),
      lookAt: (plane: Plane, side?: 1 | -1) => view.lookAt(plane, side),
      ...(view.lookAtFace ? { lookAtFace: (face: number) => view.lookAtFace!(face) } : {}),
      ...(view.lookAtPlace ? { lookAtPlace: (point: readonly number[]) => view.lookAtPlace!(point) } : {}),
      ...(view.glideToPoint ? { glideToPoint: (point: readonly number[], size: number) => view.glideToPoint!(point, size) } : {}),
      ...(view.glideToView ? { glideToView: (name: ViewName, ms?: number) => view.glideToView!(name, ms) } : {}),
      leaveNavTool: () => view.leaveNavTool(),
      editedScreenPoints: () => scene.editedScreenPoints(),
      sketchScreenPoint: (at: SketchXY) => scene.sketchScreenPoint(at),
      showImage: (image: ImageRep | null) => view.showImage(image),
      clearImage: () => view.clearImage(),
      setOverlay: (overlay: AnalysisOverlay) => scene.setOverlay(overlay),
      clearOverlay: (id: string) => scene.clearOverlay(id),
      showPlate: (plate: PrinterPlate | null) => scene.showPlate?.(plate),
      showSelection: (highlight: ViewportHighlight) => scene.showSelection(highlight),
      showSketches: (drawings: readonly SketchDrawing[]) => scene.showSketches(drawings),
      showPlanes: (planes: readonly OriginPlane[], faces?: readonly number[]) => scene.showPlanes(planes, faces),
      showCorners: (corners: readonly (readonly [number, number, number])[] | null) => scene.showCorners(corners),
      showOrigin: (shown: OriginShown) => scene.showOrigin(shown),
      showExtrude: (show: ExtrudeShow | null) => scene.showExtrude(show),
      get onExtrudePointer() {
        return extruders.get(key) ?? null;
      },
      set onExtrudePointer(handler: ExtrudeHandler | null) {
        extruders.delete(key);
        if (handler) extruders.set(key, handler);
        sync();
      },
      showMoveHandles: (show: MoveHandlesShow | null) => scene.showMoveHandles(show),
      get onMovePointer() {
        return movers.get(key) ?? null;
      },
      set onMovePointer(handler: MoveHandler | null) {
        movers.delete(key);
        if (handler) movers.set(key, handler);
        sync();
      },
      get onSketchPointer() {
        return sketchers.get(key) ?? null;
      },
      set onSketchPointer(handler: SketchHandler | null) {
        sketchers.delete(key);
        if (handler) sketchers.set(key, handler);
        sync();
      },
      get onMenu() {
        return menus.get(key) ?? null;
      },
      set onMenu(handler: MenuHandler | null | undefined) {
        menus.delete(key);
        if (handler) menus.set(key, handler);
        sync();
      },
      get onPick() {
        return pickers.get(key) ?? null;
      },
      get pickWants() {
        return wants.get(key) ?? null;
      },
      set pickWants(said: (() => PickWants) | null | undefined) {
        wants.delete(key);
        if (said) wants.set(key, said);
        sync();
      },
      get onHover() {
        return hovers.get(key) ?? null;
      },
      set onHover(handler: ((face: number | null) => void) | null | undefined) {
        hovers.delete(key);
        if (handler) hovers.set(key, handler);
        sync();
      },
      set onPick(handler: PickHandler | null) {
        pickers.delete(key); // a new handler moves to the end
        if (handler) pickers.set(key, handler);
        sync();
      },
    };
  };
}
