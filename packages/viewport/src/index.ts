// @fission/viewport: the one 3D viewport every workspace draws into.
export { Viewer, ViewportView } from "./viewer.ts";
export { EMPTY_PLATE_MM, FIT_SLACK, framingOrPlate, needsRefit, selectionFraming, type Framing } from "./framing.ts";
export { DOUBLE_PICK_MS, DOUBLE_PICK_PX, isDoublePick, type ViewClick } from "./double-pick.ts";
export { CLICK_SLOP_PX, clientToNdc, HOLD_MS, faceOfTriangle, isClick, ndcToClient, type ClientRect } from "./picking.ts";
export { HOVER_MIX, SELECTED_MIX, SELECTION_COLOUR, faceMixes, segmentColours, tint } from "./highlight.ts";
export { CUBE_CORNER, VIEW_NAMES, cubeView, fitDistance, orbitSafeOffset, planeSeenAs, viewBasis, viewDirection, type CornerView, type ViewBasis, type ViewName } from "./views.ts";
export { CUBE_VIEW_HALF } from "./viewcube.ts";
export { setViewFloor, type ViewFloor } from "./view-theme.ts";
export { paneViewports, type PaneCamera } from "./pane.ts";
export { snapDistance } from "./extrude-pick.ts";
export { openGuide } from "./guide/guide.ts";
export { KIND_COLOURS, PLATE_MM, printView, travelPieces, type PrintView } from "./print-view.ts";
