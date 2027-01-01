// The Design workspace: the CAD, and the source of truth for all geometry.
// Until the sketcher (steps 21–33) it builds primitives and ready-made
// outlines; every other workspace will refer to its bodies, faces and edges.

import { KERNEL_BOOLEAN_STOPPED, KernelError, chordLabel, parseChord, summaryInUnit, wordsInUnit, latestOnly, NO_HIGHLIGHT, ORIGIN_AT_FIRST, type AnalysisOverlay, type OriginPlane, type BodyHandle, type BodySpec, type ChamferSize, type MoveKind, type BodyView, type ExtrudeArrow, type OfferedProfile, type PickWants, type SketchPointer, type SketchXY, type Command, type Feature, type Framing, type Plane, type GeometryReference, type MountedWorkspace, type Selected, type ExtrudePointer, type SharedViewport, type ViewportPick, type WorkspaceContext, type WorkspaceId, type WorkspacePlugin, type HistoryStep, withWorkspaceDocument, type DisplayMesh, type Motion } from "@fission/core";
import { needsRefit, snapDistance } from "@fission/viewport";
import type { ShapeKind } from "./profiles.ts";
import { leavable } from "./left-behind.ts";
import { FINGERPRINT_TRIES, FINGERPRINT_WAIT_MS, liveFingerprint } from "./live-fingerprint.ts";
import { drawnMeshes } from "./drawn-meshes.ts";
import { keptOf, bodyHidden, constructOf, isConstructItem, bodyIdOf, bodyItem, bodyNumbers, combineBodies, EYE_FOLDERS, CHAMFER_MAX, isChamferItem, isShellItem, shellOf, isCombineItem, extrudeOperation, insertAt, isHidden, isMoveItem, isOperationExtrude, isPiece, isSketchExtrude, isSketchItem, ORIGIN_AXES, ORIGIN_PLANES as EYE_PLANES, builds, counted, ownShape, originDrawn, partFeature, partOf, readDesignDocument, shapeOf, withPartAt, SKETCH_PLANES, type ChamferSizing, type DesignDocument, type MoveParam, type PartKind, isPatternItem } from "./document.ts";
import { alreadyPicked, arrowOf, DEFAULT_DISTANCE, distanceRefused, DISTANCE_STEP, extrudeEnd, extrudeSketch, NO_SKETCH, NO_USABLE_SKETCH, PICK_PROFILE_STATUS, extrudeStep, featureBuild, featureSpec, itemViews, previewSpec, setExtrudeDistance, isFlipped, setExtrudeEnd, setExtrudeOperation, setExtrudeSymmetric, signedDistance, symmetricDrag, ZERO_OK } from "./extrude.ts";
import { extrudePanel, stillUsing } from "./extrude-panel.ts";
import { throughDistance, throughWords, withDistance } from "./extrude-through.ts";
import { aheadTo, canEndOn, distanceTo, endWords, sameEnd, TO_BETWEEN, type ExtrudeEnd, type FlatFace } from "./extrude-end.ts";
import { endLength } from "./found-end.ts";
import { endFaceAt, endFaceLabel, type EndFace } from "./end-face.ts";
import { FACE_ALONE, joinedView, pickedWords, severalWords, togglePick, type PickedProfile } from "./extrude-picks.ts";
import { bodyChoices, operationNote, tickedBodies, touchingOnly, type BodyChoice, type Bounds, type ExtrudeOperation, type ListedBody } from "./extrude-operation.ts";
import { bodiesUsed, operationWords } from "./body-uses.ts";
import { CHANGED_WHILE_CHECKING, editableFeature, editFeature, editStep, readTyped, refusedSizes } from "./feature-edit.ts";
import { featureEditPanel } from "./feature-edit-panel.ts";
import { SEARCH_ANSWERS, searchWords } from "./search-words.ts";
import { copyPanel, type CopyKind } from "./copy-panel.ts";
import { copiedText, copiesOf, DUPLICATE_STEP, insertDuplicates, MIRROR_STEP, mirrorMotion, mirrorPlaneProblem, pastedBodies, type MirrorPlane } from "./duplicate.ts";
import { MIRROR_TOO_BIG, mirroredMesh, mirrorPreviewWords, landsInPlace } from "./mirror-preview.ts";
import { changedMove, factorOf, insertMove, MOVE_STEP, MOVE_VERBS, moveKindOf, movedBodies, moveValues, NO_MOVE, ROTATE_STEP, SCALE_STEP, type MoveBox, type MoveValues } from "./move.ts";
import { EXPLODE_DEFAULT, explodedMesh, readSpread } from "./explode.ts";
import { draggedValues, editedBodies, editedMoveMesh, laterBuilds, movePreviewWords, type MovePreviewState, handlesCentre, heldBefore, MOVE_BOX_WORDS, movedMesh, pickedBodies, previewable, readMoveBoxes, refusedMove, startPivot, boxCentre } from "./move-tool.ts";
import { movePanel } from "./move-panel.ts";
import { changedCombine, COMBINE_STEP, forgetPieces, insertCombine, OPERATION_WORDS, refusedHere } from "./combine.ts";
import { failedSteps, failedStepsNote } from "./failed-steps.ts";
import { hiddenSteps, hiddenStepsNote, type HiddenSteps } from "./hidden-steps.ts";
import { combineDoneWords, combineHintWords, combinePanel } from "./combine-panel.ts";
import { askWords, bodyNamer, breaksWords, checkedItem, cutAsk, stoppable, type Checked } from "./cut-ask.ts";
import { faceFeature, faceReference, isFaceSketch } from "./face-sketch.ts";
import { cutBodies, type Miss } from "./misses.ts";
import { alsoWords, chooseOperation, commonHosts, REACH_UNKNOWN, ReachMemory, sketchOnFace, type Neighbour } from "./extrude-auto.ts";
import { combineShown } from "./combine-flag.ts";
import { chamferShown } from "./chamfer-flag.ts";
import { shellShown } from "./shell-flag.ts";
import { shellPanel } from "./shell-panel.ts";
import { heldFaceNames, INSIDE_WALL, NO_NAME as SHELL_NO_NAME, NO_PICKS, picksFrom as shellPicksFrom, readThickness, shellHintWords, togglePick as toggleFace, type ShellPicks } from "./shell-tool.ts";
import { changedShell, editableShell, insertShell, SHELL_STEP } from "./shell.ts";
import { drawnShell, editPreviewInput as shellEditInput, LATER_NOTE as SHELL_LATER, previewShell, previewVolume, shellPickAt, type ShellPreview } from "./shell-preview.ts";
import { chamferPanel } from "./chamfer-panel.ts";
import { chamferHintWords, heldNamesOf, NO_NAME, picksFrom, readChamferSize, togglePick as toggleEdge, type PickedEdge } from "./chamfer-tool.ts";
import { CHAMFER_STEP, changedChamfer, editableChamfer, EDIT_EDGES_NOTE, insertChamfer } from "./chamfer.ts";
import { cutAt, editPreviewInput, LATER_NOTE as CHAMFER_LATER, pickableView, previewChamfer, previewedMesh } from "./chamfer-preview.ts";
import { chamferArrow, refusedEdges, snapChamfer, wedgeMesh } from "./chamfer-arrow.ts";
import { patternShown } from "./pattern-flag.ts";
import { EDIT_TYPING_MS, NO_BUILD_WORDS, bodiesInPlace, editPreviewPlan, joinMeshes, laterChanges, type EditPreviewWay } from "./edit-preview.ts";
import { patternPanel } from "./pattern-panel.ts";
import { overlapChecks, overlapWords, touchingOffsets, turnSpan, type OverlapFound } from "./pattern-overlap.ts";
import { copiesMesh, editPreview, JOINED_NOTE, patternHintWords, readPatternBoxes, refusalWords, somePreviewed, startSpacing, type PreviewBody } from "./pattern-tool.ts";
import { changedPattern, editablePattern, insertPattern, PATTERN_STEP, patternCopyMakers, patternProblem, patternRequest, turnAxes, turnAxisItem, turnAxisProblem } from "./pattern.ts";
import type { PatternValues } from "./pattern-values.ts";
import { constructShown } from "./construct-flag.ts";
import { constructView } from "./construct-view.ts";
import { KIND_GROUPS, kindTitle } from "./construct-tool.ts";
import { KIND_WORDS as CONSTRUCT_WORDS } from "./construct.ts";
import { CONSTRUCT_OVERLAY, constructOverlay, constructPlanes, drawnConstructs } from "./construct-draw.ts";
import { constructSnapPoints } from "./construct-snap.ts";
import { CONSTRUCT_REF, type ConstructAnswer, type ConstructKind } from "./construct-data.ts";
import { snapEnds, snappedValues, snapPart, type SnapPart } from "./move-snap.ts";
import { PART_VIEW, syncGraph } from "./graph.ts";
import { noteRebuild, noteShown, registerDesign } from "./representations.ts";
import { builtFrom, DESIGN_COMMANDS, documentFor, DRAW_OPS, DRAW_STEPS, drawingFor, drawRefused, EXTRUDE_OP, commandDistance, extrudeTarget, RENAME_OP, renameTarget } from "./commands.ts";
import { buildSpec } from "./spec.ts";
import { SHAPE_LABELS, toolbarGroups, type ToolButton } from "./toolbar.ts";
import { announcer, buildTimesShown, currentDesignDefaults, currentUnit, UNIT_EVENT, commandSearch, greyOut, iconSvg, PNG_KIND, saveFile, toolGroup, type Command as SearchCommand, type IconName, type MenuButton, type MenuSection } from "@fission/ui";
import { comingItems, type ComingGroup } from "./coming-soon.ts";
import { besideX, INSERT_SIZES, INSERT_TITLE, inserted, insertSections, insertStep } from "./insert.ts";
import { exampleDesign, exampleStep, insertedDesign, type ExampleModel } from "./samples.ts";
import { startHint } from "./start-hint.ts";
import { afterLanding, pageVisit, startPath, type PathTool } from "./start-path.ts";
import { CHANGED_WHILE_EXPORTING, SOLID_OVERLAY, solidBadge } from "./solid-badge.ts";
import { bodyLabel, CONSTRUCTION_ROW, bodyRows, combineRowTags, browserTree, eyeId, failedIds, rowItem, rowReferences, type BrowserNode } from "./browser.ts";
import { barEdit, callOffDrag, editOff, explainItem, showTimelineBar, timelineBarItems, type BarAction, type MenuEntry } from "./timeline-bar.ts";
import { dropPreviewWords, dropResult, sketchEditResult, TIMELINE_PREVIEW_MS, TIMELINE_PREVIEW_WAIT_MS, type DropPreviewState, type DropResult } from "./timeline-preview.ts";
import { aiPreviewWords, AI_SLOW_WORDS, AI_WORKING_WORDS, oneAtATime, sameItemsBut, sketchLiveWords, SKETCH_LIVE_MS, SKETCH_LIVE_QUIET_MS, SKETCH_LIVE_WAIT_MS, SKETCH_SLOW_WORDS, NEW_FACE_SLOW_WORDS, SKETCH_WORKING_WORDS, type LiveState } from "./live-bodies.ts";
import { DEFAULT_SIZES, followUnit, panelSizeRefused, parameterRows, propertiesPanel, revertedNote, SIZE_KEYS, sizeRefusal, type SizeKey } from "./properties.ts";
import { FOLDED_AT_START, panelShown, propertiesFold, readPinned, type FoldState, type PropertiesFold } from "./properties-fold.ts";
import { partFailure } from "./part-failure.ts";
import { freshDesign, START_FRESH_STEP, startFresh } from "./start-fresh.ts";
import { BUILD_AREA_ROW, BUILD_AREA_TITLE, buildArea, buildAreaShownIn, keepBuildAreaShown, P1S_AREA, type BuildArea, } from "@fission/print";
import { openTool, openToolRefusal, stillRebuilding, type OpenTool } from "./open-tool.ts";
import { DOWNLOAD_3MF, DOWNLOAD_OBJ } from "./mesh-export.ts";
import { deleteAsk } from "./delete-ask.ts";
import { EXTRUDE_TINT_WORDS, tintName, tintOf } from "./preview-tint.ts";
import { COMBINE_EDIT_WORDS, COMBINE_PREVIEW_MS, combinePreviewWords, combineResult, pickOnResult, type CombinePreviewState, type CombineResult } from "./combine-result.ts";
import { deleteKeyTarget } from "./delete-key.ts";
import { renameBox } from "./rename-box.ts";
import { hideRow, itemName, renameItem, TIMELINE_STEPS, usedSketchHidden } from "./timeline-edits.ts";
import { extrudeSketches, moreProfiles } from "./extrude-profiles.ts";
import { DELETE_CHANGED, chooseBarAction, chooseEntry, menuEntries, openAction, renameEntry, type MenuHost } from "./timeline-menu.ts";
import { showEntries, viewMenuEntries, viewMenuTarget, type BodyJob } from "./view-menu.ts";
import { showAllBodies, showOnlyBody } from "./show-only.ts";
import { applyChange, pickChange } from "./picking.ts";
import { DESIGN_SHORTCUTS, designShortcut, sketchToolKey, typedSizeKey } from "./shortcuts.ts";
import { firstPressSelects, TOOL_PANELS, toolTyping } from "./tool-typing.ts";
import { sketchPlaceScene } from "./sketch-place.ts";
import { BuildTimes, ItemTiming } from "./build-times.ts";
import { showBuildTimes, buildTimeTip } from "./build-time-rows.ts";
import { BodyCache, keptUnsettled, missesMessage, placedOnBodies, rebuildTimeline, settleKept, takenInDoc, SlowItems, tookTooLong, unitedViews, type BuiltBody, type CurveIds, type TimelineBuild } from "./rebuild.ts";
import { awaySelection } from "./away-selection.ts";
import { droppedNote, followedNote, highlightOf, panelFocus, panelPart, pickedFeature, survivors } from "./selection.ts";
import { pickedRows, pickedTitle } from "./picked-words.ts";
import { measureView } from "./measure-view.ts";
import { bodyOf, findInScene, joinBodies, sceneHit, shownBodies, shownReference, type Scene, type ShownBody } from "./scene.ts";
import { colourOf, colourStep, faceColours, type DrawnBody } from "./body-colour.ts";
import { colourRow } from "./body-colour-row.ts";
import { bodyReference, readProfileReference } from "./references.ts";
import { addConstructSketch, addFaceSketch, addSketch, askOutline, outlineSourceOf, pinNewPoints, planeOf, projectEdges, setCircleFit, SKETCH_STEPS, sketchCurves, sketchItem, sketchPlane, sketchSide } from "./sketch.ts";
import { fitPicker } from "./fit-tag.ts";
import { dragTo, dropTarget, grabProblem, landOn, lostPins, startDrag, type DropTarget } from "./point-drag.ts";
import { curveToSeparate, curvesAt, SEPARATE_PROJECTED } from "./sketch-join.ts";
import { PROJECT_AGAIN, projectedOpen, projectPick, sketchEdgeCurves } from "./projection.ts";
import { sketchEdgeTargets, sketchPlaneCorners, sketchPlaneMiddles, type EdgeTarget } from "./face-edges.ts";
import { sketchableFaces, sketchSpot, type SketchSpot } from "./face-pick.ts";
import { placesFor, placeUnder, replanedSketch, type SketchPlace } from "./sketch-replane.ts";
import { faceOpen, faceProfile, faceRegion, onPlane, type FaceProfile } from "./face-extrude.ts";
import { editRegionWords, offerOf, pickRegionWords, regionOffers, regionRefusedWords, type RegionOffer } from "./extrude-regions.ts";
import { sketchRegions, type RegionRef } from "./regions.ts";
import { rounding, SNAP_PIXELS, snapOnSketch, snapsNow, withSnap, type BodySnaps, type Snap } from "./snap.ts";
import { keepTyped } from "./typed-sizes.ts";
import { ownPoints } from "./helper-points.ts";
import { wontFollow } from "./wont-follow.ts";
import { addOverHolds, changeOverHolds, GAVE_WAY, holdsOf, holdSnaps, pulledOff, withHolds, withoutHolds, type Hold } from "./snap-holds.ts";
import { addBodyDimension, bodyPickAt, type BodyDimension } from "./body-dimension.ts";
import { aimOf, anchorOf, lengthRefused, liveValues, NO_AIM, typedFields, withLocks, type Locks } from "./typed-entry.ts";
import { typedBoxes } from "./typed-boxes.ts";
import { hintOf, LET_GO, pointerHint } from "./pointer-hint.ts";
import { clickAt, CONSTRAINT_MARK_PIXELS, curveCount, hoverTool, DEFAULT_GRID_SNAP, drawStep, GRID_ATE_RADIUS, NO_RADIUS, ORIGIN_PLANES, originPlanes, sketchDrawings, startTool, dropBegun, shapeBegun, switchTool, toolBusy, unfinishedWords, type SketchTool, type ToolKind } from "./sketch-tool.ts";
import { gapLabel, gapLook, openWords, outlineGap } from "./sketch-gap.ts";
import { sketchPanel } from "./sketch-panel.ts";
import { sketchToolbar } from "./sketch-toolbar.ts";
import { PICK_PIXELS, deleteCurves, deleteStep, labelPicks, pickCurve, selectStatus, stillPicked } from "./sketch-select.ts";
import { clickKind, type ClickKind } from "./select-keys.ts";
import { bodiesName, colourBodies, deleteBodiesQuestion, deleteItems, deleteManyTarget, hideBodies, selectedBodies } from "./many-bodies.ts";
import { allBodies, clickedSelection, liveAnchor, NO_BODY_TO_SELECT, SELECT_ALL_LABEL, selectAllTitle } from "./select-all.ts";
import { changeDimensionTool, clickConstraint, constraintPickAt, constraintStep, dimensionLine, isConstraintTool, selectAt, type ConstraintTool } from "./constraint-tool.ts";
import type { NewConstraint } from "./constraints.ts";
import { toggleConstruction } from "./construction.ts";
import type { Sketch, SketchPlane } from "./document.ts";
import { rememberedBetterGrip, rememberedWarmUp, type Fit, } from "@fission/print";
import { aiFaces, designAIView } from "./ai-view.ts";
import { refusalOverlay, REFUSAL_OVERLAY } from "./refusal-overlay.ts";
import { ALL_PRINT_CHECK_IDS, checkShown, keepPrintCheckShown, printCheckShownIn, printCheckSummary, printRulesIn } from "./print-check-view.ts";
import { EXPORT_CHOICE_ID, EXPORT_CHOICE_LABEL, exportChoice } from "./export-choice.ts";
import { registerMeshActions } from "./mesh-export.ts";
import { COPY_SVG, DOWNLOAD_STL, hiddenStlNote, NO_BODY_STL, noBodyWords, registerDesignActions, shownBodyRefs, STL_OVERLAY, targetsOf, type DesignOutcome, type DesignRun } from "./actions.ts";

/**
 * What the user last entered (as typed), kept while other workspaces are
 * shown, with the document it made: when the project holds a different
 * document (a file was opened), the panel shows that one instead.
 */
let saved: { doc: DesignDocument; shape: PartKind; sizes: string[]; part: string | null } | null = null;
let framed: Framing | null = null;
let framedKind: PartKind | null = null;
/**
 * Design was put away by an Undo or Redo made in another workspace: the
 * project that restore put back, so the next mount on it is the restore's.
 * On any other project (a file opened or a new project since: undo hunt
 * 11-01, which then opened in the old sketch's id, unframed) it is not.
 */
let putAwayByRestore: object | null = null;
/**
 * What the person did on a Design that a press still in line then put away, which stands in no line itself: the toolbar
 * menu they opened (and the item the focus was on), whatever put it away (Undo, Redo, New, Open, Restore), and, for an
 * Undo or Redo, where they moved the pointer in the sketch; and Rename's box, opened while that press waited. The Design
 * mounted in its place takes it over: the menu shut under the next click (private bug-reports #106), a size typed after
 * the move had no direction to go (a line typed straight after an Undo was not drawn), and a name being typed was lost.
 * Only the Design mounted at once in its place: one opened later starts afresh.
 */
let leftBehind: { menu: { button: string; item: string } | null; pointer: KeptPointer | null; rename: KeptRename | null } | null = null;
/** Rename's box open for item `id`, called `name`: where it stands and what is typed in it. */
interface KeptRename {
  id: string;
  name: string;
  at: { x: number; y: number };
  typed: string;
}
/** The sketch's pointer: its moves counted, the last one, and where it was (`moves`, `lastMove`, `pointerAt` in `mount`). */
interface KeptPointer {
  moves: number;
  lastMove: LastMove;
  at: SketchXY | null;
}
/** The pointer's last move over the sketch: where it was, its pixel, and the kernel's rounding of it on the way. */
type LastMove = { at: SketchXY; pixel: number | undefined; rounded: Promise<SketchXY> } | null;
/**
 * Rebuilds asked for and not answered yet, per view element: its `data-rebuilding` says whether any is, so a test reads
 * the page only once it shows the last edit (the monkey). Counted across mounts: every Undo remounts Design on the same
 * view, and a rebuild of the Design put away that ends first must not say "done" while the new one's still runs
 * (real-use hunt C2, 2026-10-28).
 */
const rebuildsOn = new WeakMap<HTMLElement, number>();
/**
 * The sketch being edited and its grid, kept across mounts: Undo and Redo
 * re-mount Design, and you stay in the sketch (the chain in progress ends,
 * since the point it ran from may be gone). Cleared by Finish sketch.
 */
let editingSketch: { id: string; grid: number; typed: string; tool: ToolKind } | null = null;
/**
 * While a sketch is edited, Undo covers only its own edits, as Fusion's (issue #520: Ctrl+Z in a sketch opened again
 * with Edit Sketch took back the extrude made before it, unseen): the history is fenced at the sketch's start (before a
 * new sketch's Create sketch step, so undoing that still closes it) and let go when the sketch closes. Kept across
 * mounts, as the sketch is.
 */
let sketchFence: (() => void) | null = null;
/** No sketch edited any more: the history's fence let go. */
function stopEditingSketch() {
  editingSketch = null;
  sketchFence?.();
  sketchFence = null;
}
/** Grid snap on or off (sketch feel SF1; off by default: points go where you click), kept for every sketch until the page reloads. */
let gridSnap = DEFAULT_GRID_SNAP;
/** The Settings default for Snap to grid last taken (U2b): a new sketch takes a changed default, else keeps the toggle as left. */
let snapDefaultTaken = DEFAULT_GRID_SNAP;
/** Each sketch's grid size as typed and taken, kept until the page reloads like Snap to grid: Edit Sketch opens it on the grid it was left on (typed-sizes hunt 2026-11-01). */
const sketchGrids = new Map<string, { grid: number; typed: string }>();
/** How long (ms) Ctrl or Cmd is held with no other key before the snap under a still pointer goes: long enough for a shortcut's second key. */
/** Item `id`'s name as the timeline shows it ("Pattern 1"), else `fallback`. */
const itemLabel = (doc: DesignDocument, id: string, fallback: string): string => doc.timeline.features.find((f) => f.id === id)?.provenance.self.label ?? fallback;

const HELD_SHOW_MS = 150;
/** The Snap button on the sketch's toolbar: snapping to points, edges and line-ups on (the default) or off, kept for every sketch until the page reloads. */
let snapOn = true;
/** The properties' fold a new mount starts with (U0b): the user's pin, kept across Undo, Redo and switching; null until the first mount reads it from storage. */
let foldKept: FoldState | null = null;
/** How many times Design has framed the part, read by the e2e test (an undo must not add one). */
let fits = 0;

/**
 * The `detail` of the "properties-reveal" event Body facts sends: the shell (apps/fission main.ts) sets `phone` at phone
 * width, where the panel is a sheet, and `opened` when it opened that sheet for it, so a second press can shut only that.
 */
export interface FactsReveal {
  opened: boolean;
  phone: boolean;
}

/** What Inspect ▾ does (U0f): show the body facts (pressed again, put them away), and why there are none yet (null once a body is built). */
interface Inspecting {
  facts(): void;
  none(): string | null;
  /** Turns the print check (H1) on or off. */
  printCheck(): void;
  /** Opens Measure (35e2l2), or closes it when open. */
  measure(): void;
  /** Exploded view (explode.ts): turns it on or off. */
  explode(): void;
  /** Whether the view is exploded now. */
  exploded(): boolean;
  /** Why Exploded view is off (fewer than two bodies shown), else null. */
  noExplode(): string | null;
}

/** Duplicate, Mirror and Scale in Modify ▾ (step 35e2): what they do. */
interface Duplicating {
  /** Duplicate: the picked bodies copied, or, with none picked, asks for one first. */
  run(): void;
  /** Mirror: opens its panel, which asks for the bodies and then what to mirror across. */
  mirror(): void;
  /** Why both are off (`verb`: "copy", "mirror"): no body in the view yet; null when there is one. */
  off(verb: string): string | null;
  /** Scale: opens the Move panel as Scale. */
  scale(): void;
}

const SCALE_TITLE = "Scale: make bodies bigger or smaller by a factor you type (2 doubles every size), about a pivot. Pick the bodies, then OK. A Scale in the timeline, at the marker.";
const MIRROR_TITLE = "Mirror: make a mirror image of a body as a new body. Pick the body, then what to mirror it across (the ground, front or side plane), then OK. A Mirror in the timeline, at the marker.";
const DUPLICATE_TITLE = "Duplicate: copy a body, then move the copy where you want it. A copy follows its body's sizes. A Duplicate in the timeline, at the marker.";

/** Exploded view's tooltip. */
const EXPLODE_TITLE = "Exploded view: draw the bodies pulled apart from the middle, to see how they fit. Only the view changes: the design stays as it is.";
/** Why Exploded view is off with fewer than two bodies shown. */
const NO_EXPLODE = "Exploded view pulls bodies apart: it needs two bodies or more on screen.";
/** Why Exploded view is greyed while a tool is open (app hunt A2-5): the tool works on the bodies where they are. */
const EXPLODE_TOOL_OPEN = "Close the tool open first: a tool works on the bodies where they are, and Exploded view draws them apart.";
/** Exploded view's spread (explode.ts) while on, null while off; kept until the page reloads, across Undo and switching like Snap to grid. */
let explodeSpread: number | null = null;

/** Why Body facts is off with nothing built. */
const NO_FACTS = "Nothing built yet: insert a preset or extrude a sketch, and its volume, area and faces show here.";

/**
 * Fills the toolbar slot the way Fusion lays it out (U0f): groups of icons,
 * each over its name. Create ▾ (Create sketch, Extrude), Modify ▾ (Move,
 * 35e2b), Insert ▾ (the presets, U0d), Inspect ▾ (Body facts), then the
 * command groups. Returns
 * each command button with its element, the Insert menu and the Body facts
 * button.
 */
function toolbar(slot: HTMLElement, onClick: (b: ToolButton) => void, onSketch: () => void, onExtrude: () => void, onMove: () => void, onRotate: () => void, onCombine: () => void, onChamfer: () => void, onPattern: () => void, onShell: () => void, onConstruct: (kind: ConstructKind) => void, onInsert: (kind: ShapeKind) => void, onExample: (example: ExampleModel) => void, inspect: Inspecting, duplicate: Duplicating): { made: [ToolButton, HTMLButtonElement][]; insert: MenuButton; facts: HTMLButtonElement; printCheck: HTMLButtonElement; explode: HTMLButtonElement; measure: HTMLButtonElement; search: HTMLButtonElement; commands: () => SearchCommand[] } {
  const made: [ToolButton, HTMLButtonElement][] = [];
  const document = slot.ownerDocument; // the slot's own page, not a global one
  const button = (id: string, words: string, title: string, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.textContent = words;
    b.title = title;
    b.addEventListener("click", run);
    return b;
  };
  // The sketch tool is the user's, not a command yet: whether the AI gets
  // create_sketch and draw_line is the AI workstream's call (docs/ai.md).
  const sketchTitle = "Create sketch: draw lines, rectangles, circles and arcs on a plane. Pick the plane, then click.";
  const extrudeTitle = "Extrude: make a solid from a closed sketch or a flat face, by a distance you drag or type. A new body in the timeline, at the marker.";
  const create = button("create-sketch", "Create sketch", sketchTitle, onSketch);
  create.dataset.modelling = ""; // hidden while a sketch is edited (SF3b): the sketch's toolbar stands in
  const extrude = button("extrude", "Extrude", extrudeTitle, onExtrude);
  const patterning = patternShown();
  const createSections = (): MenuSection[] => [
    {
      items: [
        { id: "create-menu-sketch", label: "Create sketch", icon: "sketch", title: sketchTitle, run: onSketch },
        { id: "create-menu-extrude", label: "Extrude", icon: "extrude", key: "E", title: extrudeTitle, run: onExtrude },
        // Pattern (step 61c): only with ?pattern or ?all (pattern-flag.ts) until it goes public; else greyed as coming soon.
        ...(patterning ? [{ id: "create-menu-pattern", label: "Pattern", icon: "pattern" as const, title: PATTERN_TITLE, run: onPattern }] : []),
      ],
    },
    { items: comingItems("Create").filter((i) => !(patterning && i.id === "coming-pattern")) },
  ];
  const creating = toolGroup(document, { name: "Create", menu: { id: "create-menu", title: "Every way to make a solid, by name", sections: createSections } });
  creating.add([create, "sketch"], [extrude, "extrude"]);
  // While a sketch is edited its own Create ▾ stands in, and Extrude (kept, SF3b) sits over the plain name Solid.
  creating.menu!.element.dataset.modelling = "";
  const solid = document.createElement("span");
  solid.textContent = "Solid";
  solid.dataset.sketching = "";
  solid.hidden = true;
  creating.menu!.element.after(solid);
  // The presets, hidden in a menu until wanted, each a new body (insert.ts).
  const inserting = toolGroup(document, { name: "Insert", solo: "insert", menu: { id: "insert", title: INSERT_TITLE, sections: () => insertSections(onInsert, onExample) } });
  inserting.element.dataset.modelling = "";
  // The body facts (volume, area, faces), from the properties panel, folded since U0b.
  const facts = button("inspect-facts", "Body facts", "Body facts: the volume, area and faces of what is built, in the properties.", () => inspect.facts());
  facts.disabled = true; // until a body is built (workspace: after each build)
  facts.setAttribute("aria-pressed", "false"); // lit while its press shows the numbers; pressed again puts them away
  // The print check (H1, Ben 2026-11-05): a switch, lit while on (print-check-view.ts).
  const printCheckTitle = "Print check: colours what would go wrong printing it as modelled on the P1S. Red needs supports, amber is too thin, violet is a bridge that may sag, and a red ring marks the weakest spot. Updates as you model.";
  const printCheck = button("inspect-print-check", "Print check", printCheckTitle, () => inspect.printCheck());
  printCheck.setAttribute("aria-pressed", "false");
  // Measure (35e2l2, measure-view.ts): pick two things, read the distance and angle between them; lit while open.
  const measureTitle = "Measure: click a face, edge, corner or body for its size, then another for the distance and angle between them, from the exact model.";
  const measure = button("inspect-measure", "Measure", measureTitle, () => inspect.measure());
  measure.setAttribute("aria-pressed", "false");
  // Exploded view (explode.ts): the bodies drawn pulled apart, view only; pressed while on.
  const explode = button("inspect-explode", "Exploded view", EXPLODE_TITLE, () => inspect.explode());
  explode.setAttribute("aria-pressed", "false");
  greyOut(explode, true); // until two bodies are shown (workspace: after each build)
  const inspectSections = (): MenuSection[] => [
    {
      items: [
        { id: "inspect-menu-facts", label: facts.getAttribute("aria-pressed") === "true" ? "Body facts: on" : "Body facts", icon: "inspect", title: facts.title, off: inspect.none() ?? undefined, run: () => inspect.facts() },
        { id: "inspect-menu-print-check", label: printCheck.getAttribute("aria-pressed") === "true" ? "Print check: on" : "Print check", icon: "print-check", title: printCheckTitle, run: () => inspect.printCheck() },
        { id: "inspect-menu-measure", label: "Measure", icon: "measure", title: measureTitle, run: () => inspect.measure() },
        { id: "inspect-menu-explode", label: inspect.exploded() ? "Exploded view: off" : "Exploded view", icon: "explode", title: EXPLODE_TITLE, off: (inspect.exploded() ? null : inspect.noExplode()) ?? undefined, run: () => inspect.explode() },
      ],
    },
    { items: comingItems("Inspect") },
  ];
  const inspecting = toolGroup(document, { name: "Inspect", menu: { id: "inspect-menu", title: "Every way to look into the part, by name", sections: inspectSections } });
  inspecting.add([facts, "inspect"], [printCheck, "print-check"], [measure, "measure"], [explode, "explode"]);
  inspecting.element.dataset.modelling = "";
  // Groups whose tools are all still to come (coming-soon.ts), greyed: their menus list what is on the way.
  const coming = (name: string, id: string, icon: IconName, title: string) => {
    const g = toolGroup(document, { name, solo: icon, menu: { id, title, sections: () => [{ items: comingItems(name as ComingGroup) }] } });
    g.element.classList.add("coming-soon");
    g.element.dataset.modelling = "";
    return g;
  };
  // Modify ▾ (35e2b): Move and (Ben, 2026-10-29) Rotate, each its own tool, then the tools still to come.
  const moveTitle = "Move: slide bodies along X, Y and Z by distances you drag or type. Pick the bodies, then OK. A Move in the timeline, at the marker.";
  const move = button("move", "Move", moveTitle, onMove);
  const rotateTitle = "Rotate: turn bodies about X, Y and Z by angles you drag or type. Pick the bodies, then OK. A Rotate in the timeline, at the marker.";
  const rotate = button("rotate", "Rotate", rotateTitle, onRotate);
  // Combine (35f1c): in Modify ▾, and (Ben, 2026-11-04) its own button beside Move and Rotate, only with ?combine
  // (combine-flag.ts) until it goes public (35f5); else greyed as coming soon in the menu, with no button.
  const combineTitle = "Combine: join bodies into one, cut tools from a body, or keep only where they overlap. Pick the target body, then the tools, then OK. A Combine in the timeline, at the marker.";
  const combining = combineShown();
  const combine = button("combine", "Combine", combineTitle, onCombine);
  const chamfering = chamferShown();
  const shelling = shellShown();
  const modifySections = (): MenuSection[] => [
    {
      items: [
        { id: "modify-menu-move", label: "Move", icon: "move", key: "M", title: moveTitle, run: onMove },
        { id: "modify-menu-rotate", label: "Rotate", icon: "rotate", key: "Shift+R", title: rotateTitle, run: onRotate },
        { id: "modify-menu-scale", label: "Scale", icon: "scale", title: SCALE_TITLE, run: duplicate.scale },
        { id: "modify-menu-duplicate", label: "Duplicate", icon: "duplicate", key: chordLabel(parseChord("Mod+D"), /Mac|iPhone|iPad/.test(document.defaultView?.navigator.platform ?? "")), title: DUPLICATE_TITLE, off: duplicate.off("copy") ?? undefined, run: duplicate.run },
        { id: "modify-menu-mirror", label: "Mirror", icon: "mirror", title: MIRROR_TITLE, off: duplicate.off("mirror") ?? undefined, run: duplicate.mirror },
        ...(combining ? [{ id: "modify-menu-combine", label: "Combine", icon: "combine" as const, title: combineTitle, run: onCombine }] : []),
        // Chamfer (step 44a-app2): only with ?chamfer or ?all (chamfer-flag.ts) until it goes public; else greyed as coming soon.
        ...(chamfering ? [{ id: "modify-menu-chamfer", label: "Chamfer", icon: "chamfer" as const, title: CHAMFER_TITLE, run: onChamfer }] : []),
        // Shell (step 35h2c-app2): only with ?shell or ?all (shell-flag.ts) until it goes public; else greyed as coming soon.
        ...(shelling ? [{ id: "modify-menu-shell", label: "Shell", icon: "shell" as const, title: SHELL_TITLE, run: onShell }] : []),
      ],
    },
    { items: comingItems("Modify").filter((i) => !(combining && i.id === "coming-combine") && !(chamfering && i.id === "coming-chamfer") && !(shelling && i.id === "coming-shell")) },
  ];
  const modifying = toolGroup(document, { name: "Modify", menu: { id: "modify-menu", title: "Every way to change bodies, by name", sections: modifySections } });
  modifying.add([move, "move"], [rotate, "rotate"], ...(combining ? [[combine, "combine"] as [HTMLButtonElement, IconName]] : []));
  modifying.element.dataset.modelling = "";
  // Construct ▾ (step 59a2): only with ?construct or ?all (construct-flag.ts) until it goes public; else every item greyed as coming soon.
  const constructOn = constructShown();
  const constructSections = (): MenuSection[] => KIND_GROUPS.map((g) => ({ heading: g.heading, items: g.kinds.map((k) => ({ id: `construct-menu-${k.replaceAll("_", "-")}`, label: CONSTRUCT_WORDS[k], icon: g.shape as IconName, title: kindTitle(k), run: () => onConstruct(k) })) }));
  const constructing = constructOn
    ? (() => {
        const g = toolGroup(document, { name: "Construct", solo: "plane", menu: { id: "construct-menu", title: "Construct: planes, axes and points to build on", sections: constructSections } });
        g.element.dataset.modelling = "";
        return g;
      })()
    : coming("Construct", "construct-menu", "plane", "Construct: planes, axes and points to build on. Expected late 2027: open to see what is on the way.");
  // Making comes first (Create, Insert), then changing and looking (Modify, Construct, Inspect), then the exports: on a phone,
  // whose bar scrolls, Insert is one short swipe away.
  // The command search button (the S key's box for a touch screen, which has no S): first in the row so a phone's scroll never hides it.
  const search = button("command-search-button", "Search", "Search: find any tool by typing what you want to do (key S).", () => {});
  search.dataset.modelling = ""; // like the S key, not while a sketch is edited
  const searching = toolGroup(document, { name: "Search" });
  searching.element.classList.add("command-search-button", "toolbar-group-single");
  searching.element.dataset.modelling = "";
  searching.add([search, "search"]);
  slot.append(searching.element, creating.element, inserting.element, modifying.element, constructing.element, inspecting.element);
  for (const group of toolbarGroups()) {
    const g = toolGroup(document, { name: group.name });
    if (group.buttons.length === 1) g.element.classList.add("toolbar-group-single");
    g.element.dataset.modelling = "";
    for (const b of group.buttons) {
      const el = button(`tool-${b.command.op}`, b.label, `${b.label}: ${b.title}`, () => onClick(b));
      el.dataset.op = b.command.op; // read by the e2e test
      if (typeof b.command.shape === "string") el.dataset.shape = b.command.shape;
      g.add([el, b.icon]);
      made.push([b, el]);
    }
    slot.append(g.element);
  }
  // The command search box (S, Ben's keys 10-29): every menu's items as they are now, in the toolbar's order, each off
  // with its reason exactly when its menu item is, found by its name or by the plain words for its job (search-words.ts).
  // Export STL is File ▾'s, with File ▾'s reason when off, listed by the shell with Undo and Save (issue #523).
  const commands = (): SearchCommand[] => {
    const sections = [createSections(), insertSections(onInsert, onExample), modifySections(), constructOn ? constructSections() : [{ items: comingItems("Construct") }], inspectSections()].flat();
    const items = sections.flatMap((sec) => sec.items).map((i): SearchCommand => ({ id: i.id, label: i.label, key: i.key, off: i.off, note: i.note, icon: i.icon, also: searchWords(i.id, combining), run: i.run }));
    return [...items, ...SEARCH_ANSWERS];
  };
  return { made, insert: inserting.menu!, facts, printCheck, explode, measure, search, commands };
}

/** A browser row's icon (U0f3): 16 px, before its words, hidden from screen readers. */
const rowIcon = (document: Document, name: IconName) => {
  const icon = iconSvg(document, name, 16);
  icon.classList.add("browser-row-icon");
  return icon;
};

/** Whether two sets of ids hold the same ids. */
const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

/** Browser groups the user folded (false) or opened (true), kept across rebuilds and workspace switches; any other group starts as its node says (`startsFolded`). */
const folding = new Map<string, boolean>();
const isOpen = (n: { id: string; startsFolded?: boolean }) => folding.get(n.id) ?? !n.startsFolded;

/** Chamfer's tooltip (step 44a-app2). */
const CHAMFER_TITLE = "Chamfer: cut straight edges back to a sloped flat face. Pick the edges of one body, type the size, then OK. A Chamfer in the timeline, at the marker.";
/** Shell's tooltip (step 35h2c-app2). */
const SHELL_TITLE = "Shell: hollow a body out, leaving walls of one thickness inside it. Pick the faces to leave open (none for a sealed hollow), type the thickness, then OK. A Shell in the timeline, at the marker.";
/** A Shell already in the file while Shell is switched off: it builds, its Edit is greyed. */
const SHELL_OFF = "Shell is switched off, so this can't be edited.";
/** Why a Combine in the file can't be edited while Combine is switched off (#507). */
const COMBINE_OFF = "Combine is switched off, so this can't be edited.";
/** Pattern's tooltip (step 61c). */
const PATTERN_TITLE = "Pattern: repeat bodies in a row, a grid or round an axis. Pick the bodies, choose how many and how far apart, then OK. A Pattern in the timeline, at the marker.";
/** The same for a Pattern already in the file while Pattern is switched off: it builds, its Edit is greyed. */
const PATTERN_OFF = "Pattern is switched off, so this can't be edited.";
/** The same for a Chamfer already in the file while Chamfer is switched off (44a-app3): it builds, its Edit is greyed. */
const CHAMFER_OFF = "Chamfer is switched off, so this can't be edited.";
/** How long the line over the view after a Combine's OK stays (ms): long enough to read two short sentences. */
const COMBINE_DONE_MS = 8000;

/** Lights the browser rows whose geometry is selected (aria-current), and only those; `failed`, the last rebuild's failed ids, select nothing. */
/**
 * A Timeline row's Retry (35d4): shown, after its words, while its item
 * took the kernel too long; its title says so. A click tries it again.
 */
function retryOn(row: HTMLElement, slow: boolean, retry: (id: string) => void) {
  const line = row.parentElement;
  const id = row.dataset.node!;
  const had = line?.querySelector<HTMLButtonElement>(":scope > .retry-row");
  if (!slow) {
    had?.remove();
    if (row.title.startsWith("Took too long: ")) row.title = row.dataset.tip ?? "";
    return;
  }
  row.title = `Took too long: ${row.dataset.label ?? id} was stopped, so it has no body. Retry tries it again.`;
  if (had || !line) return;
  const button = row.ownerDocument.createElement("button");
  button.type = "button";
  button.className = "retry-row";
  button.dataset.retry = id; // read by the e2e test
  button.textContent = "Retry";
  button.title = `Try ${row.dataset.label ?? id} again`;
  button.addEventListener("click", () => retry(id));
  row.after(button);
}

function lightRows(slot: HTMLElement, doc: DesignDocument, failed: ReadonlySet<string>, items: readonly GeometryReference[]) {
  const refOf = rowReferences(doc, failed);
  for (const row of slot.querySelectorAll<HTMLElement>(".tree-row")) {
    const ref = refOf(row.dataset.node!);
    if (ref && items.some((i) => i.kind === ref.kind && i.id === ref.id)) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

/** What a screen reader hears of a step a rebuild could not make: "Extrude 1 failed: <why>", ending as a sentence. */
function failedWords(name: string, why: string | undefined): string {
  const words = why ? `${name} failed: ${why}` : `${name} failed.`;
  return /[.!?]$/.test(words) ? words : `${words}.`;
}

/**
 * A Timeline row's words for a failed step (bug-reports #52: it was told by its red alone): "(failed)" after its name,
 * read by a screen reader and out of sight, and in its tooltip with why. `failed` false takes both away.
 */
function markFailedRow(row: HTMLElement, failed: boolean, why: string | undefined): void {
  const mark = row.querySelector(".said");
  if (!failed) {
    if (!mark) return;
    mark.remove();
    row.title = row.dataset.tip ?? "";
    return;
  }
  if (!mark) {
    const words = row.ownerDocument.createElement("span");
    words.className = "said";
    words.textContent = " (failed)";
    row.append(words);
  }
  const [name, ...rest] = (row.dataset.tip ?? "").split("\n");
  row.title = [`${name} (failed${why ? `: ${why}` : ""})`, ...rest].join("\n");
}

/** The Browser row last pressed with a pointer, or null once a key pressed one: only a row pressed so counts as the view for Enter. */
let rowPressed: string | null = null;

/**
 * Fills the browser slot with the document's tree: groups fold (native
 * details/summary). A row for selectable geometry (Body 1, a profile) is a button
 * that selects it (Ctrl or Cmd adds or takes out, Shift adds the rows from
 * the last one clicked: `onSelect` gets the list's rows), and the Bodies
 * folder's All selects every body (`onSelectAll`); the others are plain rows
 * until features (step 24) and origin planes (step 21) can be selected.
 * A sketch's row in the Sketches group opens its menu (Delete, 24e4) on a
 * right-click, or from its ⋯ button for touch and the keyboard; a
 * double-click on it or a Timeline row opens the item (`onOpen`, 25a3).
 * The items the last rebuild failed (`failed`) have no Body row and their
 * Timeline rows select nothing. Rebuilt on every edit and after every
 * rebuild that changes `failed`; folding is kept by id. While `picking`
 * says a tool takes the picks, a double-click picks and opens nothing.
 */
function browser(slot: HTMLElement, doc: DesignDocument, failed: ReadonlySet<string>, onSelect: (ref: GeometryReference, kind: ClickKind, rows: readonly GeometryReference[]) => void, onMenu: (node: string, at: { x: number; y: number }) => void, onOpen: (node: string) => void, onEye: (node: string) => void, onSelectAll: () => void, picking: () => boolean, buildAreaShown = false) {
  // Rows with the timeline's item menu (24f3): every Timeline row by its item's id, and each sketch's row in Sketches.
  const items = new Set(doc.timeline.features.map((f) => f.id));
  const refOf = rowReferences(doc, failed);
  const document = slot.ownerDocument;
  // The toggle event fires a task after the click, so a rebuild can come
  // first: read the folding from the tree being replaced, not only events.
  for (const d of slot.querySelectorAll<HTMLDetailsElement>("details[data-node]")) folding.set(d.dataset.node!, d.open);
  // A row's eye (U0f3, Fusion's; on every row that draws something since Ben's ask 2026-10-29): hides or shows it, one undo step; a hidden row is dimmed.
  const eyeOf = (n: BrowserNode): HTMLButtonElement | null => {
    if (n.hidden === undefined) return null;
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "browser-row-eye";
    eye.dataset.eye = n.id; // read by the e2e test
    const words = `${n.hidden ? "Show" : "Hide"} ${n.label}`;
    eye.setAttribute("aria-label", words);
    // No pressed state: the name already says what a press does, and "Hide Body 1, pressed" read as hidden (bug-reports #52).
    eye.dataset.shut = String(n.hidden);
    if (n.folderHidden) eye.setAttribute("aria-description", "Its folder is hidden, so it isn't drawn now");
    eye.title = words;
    eye.append(iconSvg(document, n.hidden ? "eye-off" : "eye", 16));
    eye.addEventListener("click", () => {
      onEye(n.id);
    });
    return eye;
  };
  const list = (nodes: BrowserNode[]) => {
    const ul = document.createElement("ul");
    ul.className = "tree";
    // What this list's rows select, top to bottom: a Shift-click adds the ones between (select-all.ts).
    const rows = nodes.flatMap((n) => {
      const ref = n.children ? null : refOf(n.id);
      return ref === null ? [] : [ref];
    });
    for (const n of nodes) {
      const li = document.createElement("li");
      if (n.children) {
        const details = document.createElement("details");
        details.open = isOpen(n);
        details.dataset.node = n.id; // read by the e2e test
        details.addEventListener("toggle", () => {
          if (details.isConnected) folding.set(n.id, details.open);
        });
        const summary = document.createElement("summary");
        summary.textContent = n.label;
        summary.prepend(rowIcon(document, n.icon)); // U0f3: a folder before each group's name
        // A folder's eye (Ben, 2026-10-29): shut, nothing in it is drawn; its press doesn't fold the folder.
        // Beside the title, not in it: a button inside a button is lost to a screen reader (bug-reports #52). Laid over the
        // room the title keeps for it (browser-fold.css).
        li.className = "browser-folder";
        const shut = eyeOf(n);
        if (shut) {
          const room = document.createElement("span");
          room.className = "browser-eye-room";
          summary.prepend(room);
          li.append(shut);
        }
        // The Bodies folder's All (Ben, 2026-12-10), with two or more to select: every body its rows can select; a button, so a phone has it too.
        if (n.id === "bodies" && n.children.length > 1) li.append(selectAllButton(document, onSelectAll));
        details.append(summary, list(n.children));
        li.append(details);
      } else {
        const ref = refOf(n.id);
        const row = document.createElement(ref ? "button" : "span");
        if (ref) row.setAttribute("type", "button");
        row.className = "tree-row";
        row.textContent = n.label;
        row.prepend(rowIcon(document, n.icon)); // U0f3: the item's icon before its words (its words stay its name)
        // One line per row (U0a): a label too long for it ends in "…", and the tooltip has it whole, or an item's description (U0e).
        row.title = n.title ?? n.label;
        row.dataset.label = n.label;
        row.dataset.tip = row.title;
        row.dataset.node = n.id;
        if (ref) row.addEventListener("click", (e) => {
          // Safari on a Mac gives a pressed button no focus, and Delete is for the row that has it (B1-3).
          if (document.activeElement !== row) row.focus({ preventScroll: true });
          const { detail } = e as MouseEvent;
          rowPressed = detail > 0 ? n.id : null;
          // With a tool open that picks bodies, a double-click is one pick: its second click would take it back (C6-5).
          if (detail > 1 && picking()) return;
          onSelect(ref, clickKind(e as MouseEvent), rows);
        }); // Ctrl or Cmd toggles (SL #524), Shift adds a range (Ben, 2026-12-10)
        if (items.has(n.id) || n.id.startsWith("sketches/") || n.id.startsWith(CONSTRUCTION_ROW) || n.id.startsWith("body-")) {
          row.addEventListener("dblclick", () => !picking() && onOpen(n.id)); // never throwing away what an open tool holds (C6-5)
          // The row's menu: a right-click at the pointer, or the ⋯ button under itself.
          row.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            onMenu(n.id, { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY });
          });
          const more = document.createElement("button");
          more.type = "button";
          more.className = "delete-ask-more";
          more.dataset.more = n.id; // read by the e2e test
          more.textContent = "⋯";
          more.title = `${n.label}: more`;
          more.setAttribute("aria-label", `${n.label} options`);
          more.setAttribute("aria-haspopup", "menu");
          more.addEventListener("click", () => {
            const r = more.getBoundingClientRect();
            onMenu(n.id, { x: r.left, y: r.bottom });
          });
          const line = document.createElement("div");
          line.className = "delete-ask delete-ask-row";
          line.append(row, more);
          const eye = eyeOf(n);
          if (eye) line.prepend(eye);
          if (n.hidden || n.folderHidden) line.classList.add("browser-row-hidden");
          li.append(line);
        } else if (n.hidden !== undefined) {
          // An origin row's eye, on a line of its own as an item row's.
          const line = document.createElement("div");
          line.className = "delete-ask delete-ask-row";
          line.append(eyeOf(n)!, row);
          if (n.hidden || n.folderHidden) line.classList.add("browser-row-hidden");
          li.append(line);
        } else li.append(row);
      }
      ul.append(li);
    }
    return ul;
  };
  // The whole panel folds too (SF3d): it floats over the view, so folding it gives the view back.
  const fold = document.createElement("details");
  fold.className = "browser-fold";
  fold.dataset.node = "browser";
  fold.open = isOpen({ id: "browser" });
  fold.addEventListener("toggle", () => {
    if (fold.isConnected) folding.set("browser", fold.open);
  });
  const title = document.createElement("summary");
  title.textContent = "Browser";
  fold.append(title, list(browserTree(doc, failed, buildAreaShown, currentUnit(document))));
  slot.replaceChildren(fold);
}

/** The Bodies folder's All button (select-all.ts): on its title's line, a press that selects and never folds the folder. */
function selectAllButton(document: Document, onSelectAll: () => void): HTMLButtonElement {
  const all = document.createElement("button");
  all.type = "button";
  all.className = "select-all-bodies";
  all.textContent = SELECT_ALL_LABEL;
  const words = selectAllTitle(chordLabel(parseChord("Mod+A"), /Mac|iPhone|iPad/.test(document.defaultView?.navigator.platform ?? "")));
  all.title = words;
  all.setAttribute("aria-label", words);
  all.addEventListener("click", () => onSelectAll());
  return all;
}

/** A warning from the rebuild (24d2's kept shape; 26e's lost plane and lost source): its item, the Timeline rows it marks, the sketch it is about, its words, and whether it is a lost plane. */
interface Warned {
  item: string;
  rows: string[];
  sketch: string;
  words: string;
  lost?: true;
}

/** Bodies copied while presses waited: what Copy put on the clipboard for them, and what it stands for (`copiedText`). */
let copiedLater: { token: string; text: string } | null = null;
/** Counts each typing in a size box, whichever mount it was made in (`typedAhead`). */
let typings = 0;
/** What a click on a body says when its bodies were drawn again before its turn came, with a tool open that reads the face by its number. */
const DRAWN_AGAIN = "The bodies were drawn again as you clicked, so that click picked nothing. Click again.";
/** The open design's token for copied bodies (duplicate.ts `copiedText`). */
let designToken = "0";

function mount(ctx: WorkspaceContext): MountedWorkspace {
  const panel = propertiesPanel(ctx.properties);
  const { inputs } = panel;
  /**
   * The size boxes' texts as the presses carried out so far leave them: what an edit is made of. A box itself can be
   * ahead, showing a size typed that still waits its turn: made of the boxes, a Height took the Width typed after it into
   * its own step, or gave it to another body and lost it (private bug-reports #100, #102).
   */
  const sizeTexts = inputs.map((i) => i.value);
  /** Which typing in each box still waits its turn (0: none): the box keeps showing it. */
  const typedAhead = inputs.map(() => 0);
  const putSize = (i: number, text: string) => {
    sizeTexts[i] = text;
    if (typedAhead[i] === 0 && inputs[i].value !== text) inputs[i].value = text;
  };
  // The Body section's Colour row (step 66b): a pick is one undo step "Colour Body 3"; a drag across the custom picker is one.
  let colourRun = 0;
  const colours = colourRow(ctx.properties.querySelector<HTMLElement>("#body-colour-term")!, ctx.properties.querySelector<HTMLElement>("#body-colour")!, (body, colour, running) => press.colour(pickAhead() ? null : body, colour, running));
  /** Colour, from the menu on a body in the view: Properties opened at the selected bodies' swatches, the keyboard on the one worn now. */
  function showColours() {
    fold?.reveal();
    const Reveal = ctx.properties.ownerDocument.defaultView?.CustomEvent ?? CustomEvent;
    ctx.properties.dispatchEvent(new Reveal("properties-reveal", { bubbles: true })); // a phone opens its sheet (main.ts)
    const show = () => {
      const swatches = ctx.properties.querySelector<HTMLElement>("#body-colour .colour-swatches");
      swatches?.scrollIntoView?.({ block: "center" });
      (swatches?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? swatches?.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
    };
    show();
    ctx.properties.ownerDocument.defaultView?.requestAnimationFrame?.(show); // again once the sheet or panel that opens has its height
  }
  let shape: PartKind = "box";
  const held = ctx.project.workspaces.design as DesignDocument | undefined;
  /** A document the project holds that this panel did not make (an opened file): shown as it is, and framed. */
  let loaded: DesignDocument | undefined;
  /** The document this panel last made, mounted again (Design moved to the other pane): shown as it is, never remade from the size boxes (daily hunt 2026-10-23: a design with no body got a new box). */
  let remounted: DesignDocument | undefined;
  /**
   * The id of the body the size boxes and Shape choice describe, which a size typed changes (bug hunt 2026-11-01): the
   * selected body (`panelPart`), else the last (`partFeature`). Each change of selection brings the boxes to it (`followSelection`).
   */
  let boxesPart: string | null = null;
  if (saved && held === saved.doc) {
    shape = saved.shape;
    saved.sizes.forEach((text, i) => putSize(i, text));
    boxesPart = saved.part;
    remounted = held;
  } else if (held) {
    const part = partOf(held); // readDesignDocument checked it when the file was opened; null when it has no body (24f4)
    if (part) {
      shape = part.shape;
      for (const [i, key] of SIZE_KEYS.entries()) if (part.sizes[key] !== undefined) putSize(i, String(part.sizes[key]));
      boxesPart = partFeature(held)!.id;
    }
    loaded = held;
    framedKind = null; // an opened file is a new part: frame it (not after Undo or Redo: keepCamera)
  }
  /** Mounted by Undo or Redo (step 20c): the first build keeps the camera unless the body no longer fits, even for another shape. */
  const restored = putAwayByRestore !== null && putAwayByRestore === ctx.project;
  if (putAwayByRestore !== null && !restored) stopEditingSketch(); // that sketch was the old project's
  let keepCamera = ctx.history.restoring() || restored;
  putAwayByRestore = null;
  // A file just opened starts with its folders as they start, not as the last design's were left.
  if (loaded !== undefined && !keepCamera) folding.delete("sketches");
  const left = leftBehind && { ...leftBehind, pointer: restored ? leftBehind.pointer : null };
  leftBehind = null;
  /** Whether Body facts' press is what shows the numbers now, on a wide screen (the fold's reveal) or a phone (the sheet). */
  let factsByFold = false;
  let factsBySheet = false;
  /** Whether a tool's box was in the panel when Body facts opened it: a change is the user moving on, so it goes out. */
  let factsTool: boolean | null = null;
  const factsOn = () => factsByFold || factsBySheet;
  const drawFacts = () => factsButton.setAttribute("aria-pressed", String(factsOn()));
  const inspecting: Inspecting = {
    // Opens the folded panel until the user moves on (U0b), at the numbers; pressed again it puts away what it opened
    // (button toggles, Ben 2026-11-11): the panel's reveal on a wide screen, the Properties sheet on a phone.
    facts() {
      if (inspecting.none()) return;
      const foldedBefore = fold !== null && !panelShown(fold.state); // only a press that opens the panel can shut it again
      if (factsByFold || factsBySheet) {
        factsByFold = factsBySheet = false;
        fold?.conceal();
        ctx.properties?.dispatchEvent(new Event("properties-conceal", { bubbles: true })); // a phone shuts the sheet (main.ts)
        return drawFacts();
      }
      // A new Move with nothing moved yet (as an inserted preset starts, Ben 2026-11-04) is put away first: a phone's
      // sheet shows the Move alone (move-panel.css), so the numbers would stay out of sight behind it, and nothing is lost.
      // A phone's sheet that opened for the Move shuts as it goes (main.ts watches for that in a microtask), so the
      // numbers are shown in the microtask after it, opening the sheet again for them.
      const reveal = () => {
        fold?.reveal();
        // A phone opens its Properties sheet (main.ts), saying so in `detail`; there the fold is not drawn, so only the sheet counts.
        const asked: FactsReveal = { opened: false, phone: false };
        ctx.properties?.dispatchEvent(new CustomEvent("properties-reveal", { bubbles: true, detail: asked }));
        factsByFold = !asked.phone && foldedBefore && fold !== null && panelShown(fold.state);
        factsTool = fold ? fold.state.tool : null;
        factsBySheet = asked.opened;
        drawFacts();
        ctx.properties?.querySelector("#volume")?.closest("dl")?.scrollIntoView({ block: "nearest" });
      };
      if (!moveUntouched()) return reveal();
      leaveMove();
      queueMicrotask(reveal);
    },
    none: () => ((lastScene?.bodies.length ?? 0) > 0 ? null : NO_FACTS),
    printCheck: () => togglePrintCheck(),
    measure: () => (measureBox.shown ? measureBox.close() : void press.startMeasure()),
    explode: () => {
      if (explodeSpread === null && inspecting.noExplode() !== null) return; // greyed (the search box or a key may still ask)
      setExploded(explodeSpread === null ? EXPLODE_DEFAULT : null);
    },
    exploded: () => explodeSpread !== null,
    // App hunt A2-5: turned on with a tool open, the tool's preview and Measure's line were drawn on the bodies where
    // they are, away from the bodies drawn apart. Opening a tool turns it off (leaveExplode); turning it on waits for
    // the tool to close.
    noExplode: () => ((lastScene?.bodies.length ?? 0) < 2 ? NO_EXPLODE : aToolShown() ? EXPLODE_TOOL_OPEN : null),
  };
  // Every press on Design goes through the app's one line (core's presses.ts, private bug-reports #62, #76): it waits for
  // the presses before it and their work, then reaches the Design on screen by its name here, so a press made while an Undo
  // waits is for the design the Undo brings back. What only the code itself calls is called straight.
  const presses = ctx.history.presses;
  /** A Finish sketch still in line: what is pressed after it is pressed outside the sketch. */
  let leavingSketch = false;
  /**
   * Sketch tools still in line (a button, or its key): the boxes by the pointer are the old tool's, so they take nothing
   * until the new one is in; a digit typed meanwhile waits its turn as a key and starts the new tool's box.
   */
  let toolsWaiting = 0;
  const TOOL_KEY = /^sketch-(?!construction)/;
  const quietBoxes = () => void typed.element.toggleAttribute("inert", toolsWaiting > 0);
  const toolWaits = (atOnce: boolean) => void (atOnce || (toolsWaiting++, quietBoxes()));
  const toolIn = () => void (toolsWaiting > 0 && (toolsWaiting--, quietBoxes()));
  /** Clicks in the open sketch still in line. */
  let clicksWaiting = 0;
  /**
   * A line's chain with nothing but its own clicks before a digit: the boxes are up and stay the chain's, so the digit
   * opens them at once, and the Tab and the angle after it find them (what is typed waits there for the next side).
   */
  const typingOnLine = () => mode.kind === "edit" && mode.tool.kind === "line" && mode.tool.from !== null && !leavingSketch && presses.waiting() === clicksWaiting;
  /** Clicks on bodies still in line: a size typed after one is for the body it brings. */
  let pickedFirst = 0;
  const pressPick = (atOnce: boolean) => void (atOnce || pickedFirst++);
  /** The body picked last was picked while the bodies were being drawn again: the boxes come to it once they are. */
  let pickedUndrawn = false;
  const choosing = (run: () => void) => {
    pickedFirst = Math.max(0, pickedFirst - 1);
    run();
    pickedUndrawn = !bodiesDrawn();
  };
  /** Whether what is typed or chosen now is for a body picked that the boxes don't show yet. */
  const pickAhead = () => pickedFirst > 0 || (pickedUndrawn &&= !bodiesDrawn());
  /** `run` once the boxes and the colours show the body picked: which one it is, is read from the bodies as drawn. */
  const onPicked = (run: () => void) =>
    whenBuilt(() => {
      followSelection(designDoc());
      run();
    });
  const handlers = {
    startSketch: () => typedFirst(startSketch),
    sketchOnFace: (spot: SketchSpot & { kind: "face" }) => typedFirst(() => newSketchOn(spot)),
    startExtrude: () => typedFirst(() => whenBuilt(startExtrude)),
    startMove: (id: string | null = null, kind: MoveKind = "move") => typedFirst(() => whenBuilt(() => startMove(id, kind))),
    startCombine: () => typedFirst(() => whenBuilt(() => startCombine())),
    startChamfer: () => typedFirst(() => whenBuilt(() => startChamfer())),
    startPattern: () => typedFirst(() => whenBuilt(() => startPattern())),
    startShell: () => typedFirst(() => whenBuilt(() => startShell())),
    startConstruct: (kind: ConstructKind) => typedFirst(() => whenBuilt(() => startConstruct(kind))),
    startMeasure: () => typedFirst(() => whenBuilt(startMeasure)),
    insertBody: (kind: ShapeKind) => typedFirst(() => insertBody(kind)),
    insertExample: (example: ExampleModel) => typedFirst(() => void insertExample(example)),
    landExample,
    duplicate: (bodies?: readonly string[], mirror?: MirrorPlane) => typedFirst(() => whenBuilt(() => duplicateBodies(bodies, mirror))),
    startMirror: () => typedFirst(() => whenBuilt(() => startCopy("mirror"))),
    askFresh: () => fresh.askNow(),
    startFresh: () => (ctx.startedFresh?.(), clearDesign()),
    openItem: (id: string) => typedFirst(() => onDrawn(id, () => openItem(id))),
    menuEntry: (id: string, action: MenuEntry["action"], many: readonly string[] | null) => typedFirst(() => (action === "edit" ? onDrawn(id, () => menuEntry(id, action, many)) : menuEntry(id, action, many))),
    rename: (id: string, typed: string) => void renameEntry(menuHost, id, typed),
    showFrom,
    toggleHidden,
    /** Picked while a click on a body was still in line (null): for the bodies it brings. */
    colour: (bodies: readonly string[] | null, colour: string | null, running: boolean) => (bodies === null ? onPicked(() => colourBody(moveComing() ? pickedBodies(selection.items, sceneNow()) : coloured, colour, running)) : colourBody(bodies, colour, running)),
    showColours: () => typedFirst(() => onPicked(showColours)),
    barAction: (a: Exclude<BarAction, { kind: "menu" }>) =>
      typedFirst(() => {
        const refused = barAction(a);
        if (refused === undefined) return;
        waitedRefusal = { doc: designDoc(), words: refused };
        showBar(designDoc());
      }),
    select: (ref: GeometryReference, kind: ClickKind, rows: readonly GeometryReference[]) => choosing(() => selectRow(ref, kind, rows)),
    selectOnly: (item: GeometryReference) => choosing(() => selection.set([item])),
    selectNone: () => choosing(() => selection.clear()),
    pick: (pick: ViewportPick, drawn: Scene | null, result: ResultDrawn, faces: Scene | null) => choosing(() => pickAt(pick, drawn, result, faces)),
    // `scene`: the bodies on screen when it was clicked. A face to stop at (version 37) is measured from the bodies as they are now, so it waits for those.
    extrudePick: (pointer: ExtrudePointer, scene: Scene | null) => {
      const pick = () => (extruding?.picking || editEnd?.picking ? whenBuilt(() => extrudePointer(pointer, scene)) : extrudePointer(pointer, scene));
      return offering === null ? pick() : ctx.history.hold(offering.then(presses.within(pick)), true);
    },
    // Where an extrude ends, in its turn after the clicks in the view that still wait: a click on a sketch is not taken for the face to stop at.
    extrudeEnd: (how: "through" | "wall" | "to" | "again", on: boolean, typed: string) => (how === "through" || how === "wall" ? goThrough(on, typed) : goUpTo(how, on, typed)),
    editUpTo: (how: "to" | "again", on: boolean) => editUpTo(how, on),
    selectAllBodies: () => void selectAllBodies(),
    shape: (kind: ShapeKind, part: HeldPart) => {
      const change = () => {
        if (!boxesBackTo(part)) return;
        leaveEdit(); // as a typed size
        void setPart({ op: "set_part", shape: kind });
      };
      return part === "shown" ? onPicked(change) : change();
    },
    size: (i: number, typed: string, part: HeldPart, start: string | null, typing: number) => {
      const change = () => sizePressed(i, typed, part, start, typing);
      return part === "shown" ? onPicked(change) : change();
    },
    sizeLeft: (i: number) => restoreRefused(i),
    // Sketching.
    pickPlane,
    pickConstruct,
    placeSketch,
    toggleSeparate: () => typedFirst(toggleSeparate),
    showGapIn: (id: string) => typedFirst(() => showGapIn(id)),
    hiddenStep: (now: HiddenSteps) => typedFirst(() => bringBack(now)),
    leaveSketch: () => leaveSketch(),
    finishSketch: () => ((leavingSketch = false), typedFirst(finishSketch)),
    chooseTool: (kind: ToolKind) => (toolIn(), typedFirst(() => chooseTool(kind))),
    setGrid,
    setGridSnap,
    setSnapOn,
    pickFit,
    deletePicked,
    constructPicked,
    editDimension: (id: string) => typedFirst(() => editDimension(id)),
    pickLabel,
    placeDimension,
    placeTyped,
    sketchClick: (pointer: SketchPointer, how: ClickWith) => ((clicksWaiting = Math.max(0, clicksWaiting - 1)), whenBuilt(() => sketchPointer(pointer, how))), // it snaps to the bodies as drawn: just after an Undo there were none, and one just suppressed was still there
    // The tools' OKs, and a Cancel that has to wait.
    okExtrude: (...typed: Parameters<typeof finishExtrude>) => okHeld(finishExtrude(...typed)),
    okEdit: (...typed: Parameters<typeof finishEdit>) => okHeld(finishEdit(...typed)),
    okMove: (...typed: Parameters<typeof finishMove>) => okHeld(finishMove(...typed)),
    okCombine: () => okHeld(finishCombine()),
    okChamfer: () => okHeld(finishChamfer()),
    okShell: () => okHeld(finishShell()),
    okPattern: () => okHeld(finishPattern()),
    okMirror: () => okHeld(finishMirror()),
    okConstruct: (finish: () => Promise<void>) => okHeld(finish()),
    leave: (tool: ToolName) => LEAVE[tool](),
    // Keys, verbs, the assistant and files.
    key: (id: string, pasted: string | null, focus: ReturnType<typeof deleteFocus>) => {
      if (typedSizeKey(id) !== null && digitsHeld) (digitsHeld = false), quietPanels();
      return (readsPicked(id) ? whenBuilt : whenDrawn)(() => void shortcutNow(id, pasted === null ? undefined : ({ clipboardData: { getData: () => pasted } } as unknown as Event), focus));
    },
    copyLater: (token: string) =>
      whenDrawn(() => {
        if (designShortcut("copy-svg", selection.items) !== null) return void press.action(COPY_SVG);
        const bodies = mode.kind === "none" ? pickedBodies(selection.items, sceneNow()) : [];
        copiedLater = bodies.length === 0 ? null : { token, text: copiedText(designToken, bodies, designDoc()) };
      }),
    action: (id: string) => actionRead(id, () => selection.items),
    exportStl: () => new Promise<void>((read) => void exportShown(read).finally(read)),
    askMesh: () => meshChoice.ask(), // in its turn: an Undo still waiting puts this mount away, and its dialog with it
    exportMesh: (action: string, name: string) => actionRead(action, bodiesShown, () => hiddenStlNote(designDoc(), failedNow).replace(/\bSTL\b/g, name)),
    slice: () => sliceAsked(),
    command: (command: Command, done: () => void, failed: (error: unknown) => void) => (async () => void (await runNow(command)))().then(done, failed),
  };
  /** The OKs being checked now. */
  let checking = 0;
  /** A tool about to open starts its panel afresh, so what was typed in the one still up was lost (private bug-reports #100): it takes nothing until then. A tool's panel whose OK is being checked takes nothing more once something is pressed after it: it is about to shut, and what is typed next is for what comes up in its turn. */
  const quietPanels = () => {
    for (const id of TOOL_PANELS) ctx.properties.querySelector(`#${id}`)?.toggleAttribute("inert", digitsHeld || presses.opening() || (checking > 0 && presses.waiting() > 0));
  };
  /** Digits typed behind a tool still in line (E, then -5): the panel that opens takes no key itself before them, so they go in as they were typed. */
  let digitsHeld = false;
  const stopQuieting = presses.onChange(() => {
    if (presses.waiting() === 0) digitsHeld = false; // called off, or for a tool that never opened
    quietPanels();
    if (presses.waiting() === 0 && toolsWaiting > 0) (toolsWaiting = 0), quietBoxes(); // a tool's key that chose none in its turn
  });
  const okHeld = (finish: Promise<void>) => {
    checking++;
    void holdAsked(finish.finally(() => void checking--)).finally(quietPanels);
  };
  const ok = { cancellable: true };
  const opens = { opens: true };
  const press = presses.door("design", handlers, {
    size: (i) => ({ key: `size ${i}`, what: "the size typed" }),
    startExtrude: opens,
    startMove: opens,
    startCombine: opens,
    startChamfer: opens,
    startPattern: opens,
    startShell: opens,
    startConstruct: opens,
    startMeasure: opens,
    insertBody: opens,
    duplicate: opens,
    startMirror: opens,
    openItem: opens,
    menuEntry: (_id, action) => ({ opens: action === "edit" }),
    okExtrude: { ...ok, what: "Extrude" },
    okEdit: { ...ok, what: "Edit" },
    okMove: { ...ok, what: "Move" },
    okCombine: { ...ok, what: "Combine" },
    okChamfer: { ...ok, what: "Chamfer" },
    okShell: { ...ok, what: "Shell" },
    okPattern: { ...ok, what: "Pattern" },
    okMirror: { ...ok, what: "Mirror" },
    okConstruct: ok,
    key: (id) => ({ cancellable: id === "extrude-ok", opens: /-tool$|^(duplicate|paste)-bodies$/.test(id) }),
  });
  type ToolName = "Extrude" | "Edit" | "Move" | "Combine" | "Chamfer" | "Shell" | "Pattern" | "Copy";
  const LEAVE: Record<ToolName, () => void> = { Extrude: () => leaveExtrude(), Edit: () => leaveEdit(), Move: () => cancelMove(), Combine: () => leaveCombine(), Chamfer: () => leaveChamfer(), Shell: () => leaveShell(), Pattern: () => leavePattern(), Copy: () => leaveCopy() };
  /** Design was just opened (an Undo opens it afresh) and its bodies are still being drawn: which body is selected is read from them. */
  const undrawn = () => lastScene === null && showsRunning > 0;
  const whenDrawn = (run: () => unknown): unknown => (undrawn() ? onceBuilt(run) : run());
  /** Delete outside a sketch: whether the body picked is still one to delete (not just hidden by its eye) is read from the bodies as drawn. */
  const readsPicked = (id: string) => id === "delete-selection" && mode.kind === "none";
  /** `run` once the rebuild under way has ended, held as an OK still checked is: nothing is recorded yet. */
  const onceBuilt = (run: () => unknown) => ctx.history.hold(builtNow().then(presses.within(() => (putAway ? undefined : run()))), true);
  /** `run` once the bodies on screen are the design's as it is now: what reads the body picked, or where it is, just after an Undo or a size typed. */
  function whenBuilt(run: () => unknown): unknown {
    return bodiesDrawn() ? run() : onceBuilt(run);
  }
  /** `run`, which may edit item `id`: a Move, Combine or Pattern picks its bodies out of the ones drawn, so it waits for those (just shown by its eye, a Move's body was not there and its OK refused). */
  function onDrawn(id: string, run: () => unknown): unknown {
    const item = designDoc().timeline.features.find((f) => f.id === id);
    return item !== undefined && (isMoveItem(item) || isCombineItem(item) || isPatternItem(item)) ? whenBuilt(run) : run();
  }
  /** Whether the bodies on screen are the design's as it is now (or nothing is being drawn). */
  function bodiesDrawn(): boolean {
    return showsRunning === 0 || lastSceneFor === designDoc();
  }
  const { insert: insertMenu, facts: factsButton, printCheck: printCheckButton, explode: explodeButton, measure: measureButton, search: searchButton, commands } = toolbar(ctx.toolbar, (b) => run(b.command), () => press.startSketch(), () => press.startExtrude(), () => press.startMove(), () => press.startMove(null, "rotate"), () => press.startCombine(), () => press.startChamfer(), () => press.startPattern(), () => press.startShell(), (kind) => press.startConstruct(kind), (kind) => press.insertBody(kind), (example) => press.insertExample(example), inspecting, { run: () => press.duplicate(), mirror: () => press.startMirror(), off: nothingTo, scale: () => press.startMove(null, "scale") });
  // S: the command search box over the page (Ben's keys 10-29), listing what the toolbar offers now.
  const searchBox = commandSearch(ctx.toolbar.ownerDocument, commands);
  searchButton.addEventListener("click", () => searchBox.open());
  // File ▾ Export 3MF or OBJ… (step 77): the format asked, then every body shown, as the whole design's STL takes them.
  const meshChoice = exportChoice(ctx.toolbar, (format) => void press.exportMesh(format.action, format.name));
  // A Cut or Join whose tools change nothing asks before OK records it (Ben, 11 Nov).
  const missAsk = cutAsk(ctx.toolbar);
  const fresh = startFresh(ctx.toolbar, { current: () => designDoc(), ask: () => void press.askFresh(), confirm: () => void press.startFresh() });
  /** Draws the build area again (set once the build area's own state exists below; wake() calls it, after the Slice page may have ticked the warm-up loop or Better grip). */
  let refreshArea = () => {};
  /** File ▾ > Slice for printing (and DESIGN ▾'s Slice with the page off): the Slice page, unless a tool is still open (#639), which it says (SP5b2c). */
  async function sliceAsked() {
    if (!(await exportReady("Slice for printing"))) return;
    firstPath.exported(); // Start here's last step: slicing it counts as a file for the printer
    ctx.openWorkspace("slice");
  }
  const deleting = deleteAsk(ctx.toolbar);
  const renaming = renameBox(ctx.toolbar);
  /** Where the last item menu opened: Rename's box opens there (U0e2). */
  let menuAt = { x: 0, y: 0 };
  // An empty design's hint (U0c): its buttons do what the toolbar's and the top bar's do.
  const startCard = startHint(ctx.viewport.element, { sketch: () => void press.startSketch(), insert: () => insertMenu.open(true), shape: (kind) => press.insertBody(kind), open: ctx.openFile });
  // A first visit's Start here path (start-path.ts, Ben 2026-12-10): sketch, extrude, export, each ticking itself; while
  // it shows, the card above stays away. Its buttons do what the toolbar's and File ▾'s do.
  const startWin = ctx.viewport.element.ownerDocument.defaultView;
  const pathStorage = (() => {
    try {
      return startWin?.localStorage ?? null;
    } catch {
      return null;
    }
  })();
  const firstPath = startPath(ctx.viewport.element, { sketch: () => void press.startSketch(), extrude: () => void press.startExtrude(), export: () => void press.exportStl(), slice: () => void press.slice() }, pathStorage, pageVisit(startWin), afterLanding(startWin), (showing, closed) => {
    if (closed) startCard.close(); // ✕ on Start here puts the card away too, for this page
    if (!showing) showStart(); // gone: the empty design's card may show in its place
    else startCard.update(undefined, false);
  });
  // The export badge (Ben 2026-11-05): what the last Download STL's solid check found, for the design it was made
  // from; ✕ or any edit puts it and its red marks away.
  const solidCard = solidBadge(ctx.viewport.element, () => ctx.viewport.clearOverlay(SOLID_OVERLAY));
  let solidFor: DesignDocument | undefined;
  /**
   * Shows the hint while the design is empty and no sketch is being started, and only while Design is on screen:
   * the card sits in the shared 3D view, so asleep it would float over another workspace (owner's report, 2026-10-28).
   */
  const showStart = () => {
    const doc = shown ? (ctx.project.workspaces.design as DesignDocument | undefined) : undefined;
    const tool: PathTool = mode.kind === "edit" ? "sketch" : mode.kind === "pick" ? "plane" : extrudeBox.shown ? "extrude" : toolToCancel() !== null || moveBox.shown ? "other" : "none";
    firstPath.update(doc, tool, failedNow);
    startCard.update(firstPath.showing ? undefined : doc, mode.kind !== "none");
  };
  const { kernel, viewport } = ctx;
  /** On screen (awake); false while asleep (X7) and after unmount. */
  let shown = true;
  /** The app's selection; what a press from before Design was left picks while it is away is kept apart until it is back (away-selection.ts). */
  const selection = awaySelection(ctx.selection, () => shown);
  /** Says words to a screen reader (@fission/ui announcer.ts). */
  const say = announcer(ctx.properties.ownerDocument);
  /** A build finished while asleep and was not drawn: wake builds again. */
  let missed = false;
  /** Every body drawn, with its faces' and edges' names (steps 24c, 24d3b), which the selection holds. */
  let lastScene: Scene | null = null;
  /**
   * The design `lastScene` was drawn for. `builtFor` moves on when a build lands while Design is off screen (asleep), but
   * that build is not drawn: a save then stamped the scene before it as the design's mesh cache (app-wide hunt 2026-12-22, A3-1).
   */
  let lastSceneFor: DesignDocument | null = null;
  /** Edit feature's regions (48d4, `offerEditRegions`): the extrude edited, its sketch's regions offered, the one chosen and the one picked (null until a pick). */
  let editRegions: { id: string; sketch: string; name: string; offers: RegionOffer[]; chosen: string | null; picked: RegionRef | null } | null = null;
  /** The part's body in the last scene that showed it: the panel's numbers, marked out of date, while the part fails. */
  let partShown: ShownBody | null = null;
  /** The note about items the last rebuild dropped, and whether that drop is being applied now. */
  let note = "";
  let settling = false;

  /** The failed ids the browser's rows were last drawn with. */
  let rowsFailed: ReadonlySet<string> = new Set();
  /** Draws the browser for `doc` with the last rebuild's failed items (no Body row for them). */
  function drawBrowser(doc: DesignDocument) {
    rowsFailed = failedNow;
    browser(ctx.browser, doc, failedNow, selectPressed, openRowMenu, (node) => void press.openItem(itemOfRow(node)), (node) => void press.toggleHidden(node), () => void press.selectAllBodies(), () => clicksTaken(), buildAreaOn);
    showBuildAreaWords();
    afterBrowser();
  }
  /** Run after each drawing of the browser: Combine's Target and Tool tags, set once Combine is wired (below). */
  let afterBrowser = () => {};

  /**
   * The unit changed (Settings): the browser's and the timeline's words say it (U2c3). Held by `unmount`, since the page's
   * listener holds it only weakly (followUnit); false once unmounted, and it is dropped.
   */
  let unitWatch: (() => boolean) | null = () => {
    if (putAway || unitWatch === null) return false;
    const doc = designDoc();
    drawBrowser(doc);
    showBar(doc);
    if (mode.kind === "edit") drawSketches(); // the dimension labels' values (SL #519 item 1)
    return true;
  };
  followUnit(ctx.properties.ownerDocument, unitWatch);

  /** The origin's axes and planes as their eyes say (Ben, 2026-10-29): every axis and no plane until an eye is pressed. */
  function showOrigin(doc: DesignDocument) {
    area = buildAreaOn && !isHidden(doc, EYE_FOLDERS.origin) && lastScene !== null ? buildArea([lastScene.mesh], P1S_AREA, { warmUp: rememberedWarmUp(storage), betterGrip: rememberedBetterGrip(storage) }) : null;
    viewport.showOrigin({
      axes: [originDrawn(doc, ORIGIN_AXES[0]), originDrawn(doc, ORIGIN_AXES[1]), originDrawn(doc, ORIGIN_AXES[2])],
      planes: [...EYE_PLANES.filter((id) => originDrawn(doc, id)).map((id) => ({ id, plane: planeOf(id.slice("origin-".length).toUpperCase() as SketchPlane) })), ...constructPlanes(drawnConstructs(doc, constructPreview))],
      ...(area && { buildArea: { lo: area.lo, hi: area.hi, strip: area.strip, corner: area.corner, outside: area.outside !== null } }),
    });
    // The constructions' axes (dashed) and points (dots) as one overlay; their planes went in with the origin's (step 59a2).
    const drawn = constructOverlay(drawnConstructs(doc, constructPreview), constructReach());
    if (drawn === null) viewport.clearOverlay(CONSTRUCT_OVERLAY);
    else viewport.setOverlay(drawn);
    showBuildAreaWords();
  }
  /** The answer asked for the picks now, drawn before OK (null: none); see construct-view.ts. */
  let constructPreview: ConstructAnswer | null = null;
  /** How far an axis is drawn each way: the bodies' size, at least 60 mm. */
  function constructReach(): number {
    const p = lastScene?.mesh.positions ?? [];
    let far = 0;
    for (const x of p) far = Math.max(far, Math.abs(x));
    return Math.max(60, 1.5 * far);
  }

  /**
   * The build area (Ben, 2026-11-01: a part could be "outside the area" when sliced with no way to see it): its eye in
   * Origin, kept as a view setting of this browser; the box under the bodies shown (build-area.ts), and while they go
   * outside it, why, on a note in the view and on its row.
   */
  const storage = (() => {
    try {
      return ctx.toolbar.ownerDocument.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  })();
  let buildAreaOn = buildAreaShownIn(storage);
  /**
   * The print check (H1, Ben 2026-11-05): Inspect ▾ Print check paints what would go wrong printing the bodies shown
   * (print-check-view.ts), checked again after every build while on and while Design is on screen. A view setting of
   * this browser: no undo step, nothing saved in the design.
   */
  let printCheckOn = printCheckShownIn(storage);
  let printCheckRuns = 0;
  /** The print check's answer last said to a screen reader: said again only when it changes. */
  let printCheckSaid = "";
  function showPrintCheck() {
    const run = ++printCheckRuns;
    printCheckButton.setAttribute("aria-pressed", String(printCheckOn));
    const scene = lastScene;
    // Its marks are placed on the bodies where they really are, so none while they are drawn exploded.
    if (!printCheckOn || !shown || scene === null || explodeSpread !== null) {
      for (const id of ALL_PRINT_CHECK_IDS) viewport.clearOverlay(id);
      delete viewport.element.dataset.printCheck;
      if (!printCheckOn) printCheckSaid = "";
      return;
    }
    // After the frame that draws the build, so checking a big part never holds the new body back.
    setTimeout(() => {
      if (run !== printCheckRuns || !printCheckOn || !shown || lastScene !== scene || explodeSpread !== null) return;
      const { found, overlays } = checkShown(scene.bodies.map((b) => b.view.mesh), printRulesIn(storage), currentUnit(ctx.properties.ownerDocument));
      for (const id of ALL_PRINT_CHECK_IDS) if (!overlays.some((o) => o.id === id)) viewport.clearOverlay(id);
      // The last line ends with a ✕ that turns the check off.
      overlays.forEach((o, i) => viewport.setOverlay(i === overlays.length - 1 ? { ...o, close: { label: "Turn off the print check", run: togglePrintCheck } } : o));
      viewport.element.dataset.printCheck = printCheckSummary(found); // read by the e2e test
      const words = overlays.map((o) => o.label).join(". ");
      if (words !== printCheckSaid) say(words);
      printCheckSaid = words;
    }, 0);
  }
  function togglePrintCheck() {
    printCheckOn = !printCheckOn;
    keepPrintCheckShown(storage, printCheckOn);
    showPrintCheck();
  }
  showPrintCheck(); // lit at once when left on; painted once the first build lands
  refreshArea = () => {
    const doc = designDoc();
    if (buildAreaOn && doc) showOrigin(doc);
  };
  let area: BuildArea | null = null;
  const areaNote = ctx.viewport.element.ownerDocument.createElement("div");
  areaNote.className = "build-area";
  areaNote.setAttribute("role", "status");
  areaNote.hidden = true;
  ctx.viewport.element.append(areaNote);
  function showBuildAreaWords() {
    const words = shown ? (area?.outside ?? null) : null;
    areaNote.hidden = words === null;
    areaNote.textContent = words ?? "";
    const row = ctx.browser.querySelector<HTMLElement>(`[data-node="${BUILD_AREA_ROW}"]`);
    if (row) {
      row.title = words ?? BUILD_AREA_TITLE;
      row.classList.toggle("build-area-row", words !== null);
    }
  }

  /**
   * A Body row's eye (U0f3): hides its body, or shows it again, as one undo
   * step ("Hide Body 1"), in any mode (a sketch being drawn stays open, as
   * in Fusion). Hiding clears the selection: what was picked may be on it.
   */
  function toggleHidden(node: string): void {
    const doc = designDoc();
    // The build area's eye is a view setting, not a design change: no undo step.
    if (node === BUILD_AREA_ROW) {
      buildAreaOn = !buildAreaOn;
      keepBuildAreaShown(storage, buildAreaOn);
      drawBrowser(doc);
      showOrigin(doc);
      // Shown: framed with the part, as a slicer shows its plate (the camera is the user's again at once).
      if (buildAreaOn && area) viewport.fit();
      return;
    }
    const flat = (nodes: readonly BrowserNode[]): BrowserNode[] => nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);
    const n = flat(browserTree(doc, failedNow)).find((r) => r.id === node);
    const id = eyeId(doc, node, failedNow);
    if (n?.hidden === undefined || id === null) return;
    const hide = !n.hidden;
    // A selected body's eye (or the view menu's Hide on it) with two or more bodies selected hides them all, one undo
    // step (many-bodies.ts, 2026-12-10).
    const many = selectedBodies(selection.items);
    if (hide && many.length >= 2 && many.includes(id)) {
      selection.clear();
      void update(TIMELINE_STEPS.hide(bodiesName(many.length, n.label)), undefined, hideBodies(doc, many, true));
      return;
    }
    if (hide) selection.clear();
    void update(hide ? TIMELINE_STEPS.hide(n.label) : TIMELINE_STEPS.show(n.label), undefined, hideRow(doc, id, hide));
  }

  /**
   * Colours body `body` (step 66b), or takes its colour off (null), as one undo step named by its Body row; a run of
   * picks from the custom picker (`running`) merges into one step. A body no longer in the design changes nothing.
   */
  function colourBody(bodies: readonly string[], colour: string | null, running: boolean) {
    const doc = designDoc();
    // Every body picked (two or more selected: all of them, many-bodies.ts); one gone (deleted or undone) between showing the row and the pick is passed over.
    const next = colourBodies(doc, bodies, colour);
    if (next === doc) return;
    const place = bodies.length === 1 ? bodyNumbers(doc).get(bodies[0]) : undefined;
    // One key per run: a drag's picks and the change ending it share it, and the next pick starts another.
    void update(colourStep(bodiesName(bodies.length, place === undefined ? "body" : `Body ${place}`)), `colour:${bodies.join(",")}:${colourRun}`, next);
    if (!running) colourRun += 1;
  }

  /** Where a Shift-click on a browser row starts its range: the row last clicked without Shift (select-all.ts), while the selection is still `rowLeft`, what the rows' clicks left. */
  let rowAnchor: GeometryReference | null = null;
  let rowLeft: readonly GeometryReference[] | null = null;
  /** A browser row clicked: a plain click selects only it, Ctrl or Cmd adds or takes it out, Shift adds the rows from the last one clicked (`rows`: its list's). */
  const selectPressed = (ref: GeometryReference, kind: ClickKind, rows: readonly GeometryReference[]) => pressPick(press.select(ref, kind, rows));
  function selectRow(ref: GeometryReference, kind: ClickKind, rows: readonly GeometryReference[]) {
    // A new Move picks its bodies one click at a time, as Fusion's selection box does (35e2b).
    const how = kind === "only" && (picksBodies() || moveComing()) && ref.kind === "body" ? "toggle" : kind;
    const next = clickedSelection(selection.items, ref, how, rows, liveAnchor(rowAnchor, rowLeft, selection.items));
    rowAnchor = next.anchor;
    selection.set((rowLeft = next.items));
  }

  /**
   * Select all bodies (Ctrl+A, the Bodies folder's All; Ben, 2026-12-10): every body the Bodies list can select, in its
   * order, in place of the selection. Outside a sketch; with a tool open, only one that picks bodies (Move, Rotate, a new
   * Combine or Pattern) takes them, and any other says to finish it first, in its own panel. False when nothing was done.
   */
  function selectAllBodies(): boolean {
    if (!picksBodies() && exportWaits("Select all")) return false;
    const doc = designDoc();
    const bodies = allBodies(doc, failedNow);
    if (bodies.length === 0) {
      panel.showActionNote(NO_BODY_TO_SELECT, true, true);
      return false;
    }
    rowAnchor = bodies[0];
    selection.set((rowLeft = bodies));
    return true;
  }

  /** Combine's result before OK, once its helper has worked it out (batch 3b, drawCombineGhost): drawn in place of the bodies. Declared here, as the selection reads it. */
  type ResultDrawn = { scene: Scene; doc: DesignDocument; volume: number } | null;
  let combineResultDrawn: ResultDrawn = null;
  /** An edited Move's result before OK, the items after it built on the moved bodies by the helper (app hunt A2-6, askMoveResult), drawn while `base` is open. */
  let moveDrawn: { base: DesignDocument; next: DesignDocument; scene: Scene; volume: number } | null = null;
  const moveDrawnNow = () => (moveDrawn !== null && moveDrawn.base === designDoc() && moveBox.shown ? moveDrawn : null);
  /** A timeline drag's drop as the helper built it (live previews batch 4, previewBarDrop), drawn while `base` is open. */
  let barDrawn: { base: DesignDocument; next: DesignDocument; scene: Scene; volume: number } | null = null;
  /** The bodies as Finish Sketch would leave them, built on the helper while a sketch is edited (live previews batch 4b, noteSketchLive). */
  let sketchLive: { doc: DesignDocument; sketch: string; scene: Scene; results: DropResult["results"]; volume: number } | null = null;
  /** The AI assistant's change as Accept would leave the design, built on the helper while it waits (batch 4c, previewCommands), drawn while `base` is open. */
  let aiDrawn: { base: DesignDocument; next: DesignDocument; scene: Scene; volume: number } | null = null;
  /** The design the AI line's words were written about (null for none): shown only while that design is the one open. */
  let aiWordsBase: DesignDocument | null = null;
  /** The words of Combine's preview line now ("" for none), for the line over the view on a phone (showCombineHint). */
  let combinePreviewWordsNow = "";
  /** The properties' fold (U0b), made once the tool boxes are in the panel; a selection drawn before then folds nothing. */
  let fold: PropertiesFold | null = null;
  /** The bodies the colour row colours, as the last showSelection found them. */
  let coloured: readonly string[] = [];
  /** The ids of the sketches whose outlines are selected, as the last showSelection found them. */
  let selectedSketches: ReadonlySet<string> = new Set();
  /** Draws the selection: the viewport's colours, the lit browser rows, the properties' rows. */
  function showSelection() {
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    if (!doc) return;
    const items = selection.items;
    // Which selected outlines are sketches', for the note when a rebuild drops one (25c1); one already
    // gone from `doc` (shown again before the rebuild that drops it) keeps what it was.
    selectedSketches = new Set(
      items.flatMap((i) => {
        const id = readProfileReference(i);
        if (id === null) return [];
        const source = outlineSourceOf(i, doc);
        return (source ? source.kind === "sketch" : selectedSketches.has(id)) ? [id] : [];
      }),
    );
    followSelection(doc);
    // While Shell's preview is drawn the mesh is numbered as the preview, not the scene: no face is lit (the open faces show as openings).
    // So is Combine's result (batch 3b): the picks it would light are faces of bodies it has replaced.
    // So is a timeline drag's drop and the AI's change before Accept (batch 4); a sketch's live bodies (4b) and an edited Move's result are lit as drawn.
    viewport.showSelection(shellDrawn !== null || combineResultDrawn !== null || barDropDrawn() !== null || aiDrawnNow() !== null ? NO_HIGHLIGHT : highlightOf(items, moveDrawnNow()?.scene ?? sketchLiveDrawn()?.scene ?? lastScene));
    lightRows(ctx.browser, doc, failedNow, items);
    fold?.update({ selected: items.length > 0 });
    panel.clearPassingNote();
    const rows = pickedRows(items, lastScene, doc);
    panel.showSelection(rows, pickedTitle(items, rows));
    // The panel is about the selected feature (else the part), with the browser's number for its body.
    const focus = panelFocus(items, lastScene, doc);
    // The boxes change `boxes`: shown only when that is what is picked, so no size is typed into another body by mistake.
    const pickedOne = pickedFeature(items, lastScene, doc);
    const boxes = panelPart(items, lastScene, doc);
    const about = items.length === 0 || pickedOne !== null;
    panel.showFeature(focus?.feature ?? null, items.length === 0 || boxes?.id === pickedOne?.id ? boxes : null, about, doc.timeline.features.some(ownShape));
    showFailureNote((lastSelectedFeature = focus?.feature.id ?? null));
    if (focus?.body) panel.showBody(focus.body.view, `Body ${focus.body.place}`);
    // The part failed: the numbers it last built, marked out of date (markStale, "Out of date: these numbers are for the last part that built").
    else if (focus && partShown?.feature === focus.feature.id && focus.feature === partFeature(doc)) panel.showBody(partShown.view, `Body ${partShown.place}`);
    else panel.showNoBody(); // a body that did not build, or a design with no body (24f4)
    // Its colour (step 66b) only for a body shown now: a failed part's old numbers have no body to colour.
    // Two or more bodies shown and selected: the row colours them all (many-bodies.ts), "Mixed" when they differ.
    const many = selectedBodies(items).filter((b) => lastScene?.bodies.some((x) => x.body === b));
    if (many.length >= 2) {
      const first = colourOf(doc, many[0]);
      coloured = many;
      colours.show({ body: many[0], bodies: many, name: bodiesName(many.length, ""), colour: first, mixed: many.some((b) => colourOf(doc, b) !== first) });
    } else (coloured = focus?.body ? [focus.body.body] : []), colours.show(focus?.body ? { body: focus.body.body, name: `Body ${focus.body.place}`, colour: colourOf(doc, focus.body.body) } : null);
    // Verbs, not apps: whatever the registry offers for this selection, from any workspace.
    const verbs = ctx.actions.actionsFor(targetsOf(items, doc, failedNow));
    // A verb pressed while an OK is checked runs on the selection as the OK leaves it, as when pressed slowly (SL #764 item 6).
    panel.showActions(verbs, (id) => void press.action(id));
  }

  /** Any tool's panel or a sketch open, untouched or not (A2-5: Exploded view waits for it to close). */
  function aToolShown(): boolean {
    return mode.kind !== "none" || extruding !== null || extrudeBox.shown || editBox.editing !== null || [moveBox, combineBox, chamferBox, patternBox, shellBox, copyBox, measureBox, constructBox].some((b) => b.shown);
  }
  /** The tool open now that changes the bodies (#639), or null: an export waits for it, as the file would not be what the view shows. */
  function toolOpen(): OpenTool | null {
    return openTool(
      {
        move: moveBox.shown ? { kind: moveBox.kind, editing: moveBox.editing, still: moveStill() } : null,
        extrude: extruding !== null || extrudeBox.shown,
        edit: editBox.editing,
        combine: combineBox.shown ? { editing: combineBox.editing } : null,
        chamfer: chamferBox.shown ? { editing: chamferBox.editing } : null,
        pattern: patternBox.shown ? { editing: patternBox.editing } : null,
        shell: shellBox.shown ? { editing: shellBox.editing } : null,
        mirror: copyBox.shown && copyBox.kind === "mirror",
        sketch: mode.kind === "pick" ? { kind: "pick" } : mode.kind === "edit" ? { kind: "edit", id: editingSketch?.id ?? null } : null,
      },
      (id) => {
        const f = designDoc().timeline.features.find((x) => x.id === id);
        return f ? itemName(f) : id;
      },
    );
  }
  /**
   * True when `verb` (an export) must wait for the tool open now, saying why in that tool's own panel, where the person
   * looks (a phone's Properties sheet opened to it; a sketch's words also show by the pointer), or under the properties
   * while a sketch's plane is being picked.
   */
  function exportWaits(verb: string): boolean {
    const open = toolOpen();
    const words = openToolRefusal(open, verb);
    if (open === null || words === null) return false;
    const say = { move: moveBox.showError, extrude: extrudeBox.showError, edit: editBox.showError, combine: combineBox.showError, chamfer: chamferBox.showError, pattern: patternBox.showError, shell: shellBox.showError, mirror: copyBox.showError, sketch: sketchBox.showError, pick: (w: string) => panel.showActionNote(w, true, true) }[open.tool];
    say(words);
    if (open.tool !== "sketch") ctx.properties.dispatchEvent(new Event("properties-reveal", { bubbles: true })); // a sketch's words show by the pointer
    return true;
  }

  /** The export verbs, by action: each waits for an open tool (#639, #675 item 2) and for the rebuild (#675 item 1). */
  const EXPORT_VERBS: Record<string, string> = { [DOWNLOAD_STL]: "Export STL", [DOWNLOAD_3MF]: "Export 3MF", [DOWNLOAD_OBJ]: "Export OBJ" };
  /**
   * Waits for every rebuild under way, then says whether the bodies drawn and the failed items known (`lastScene`,
   * `failedNow`) are those of the design as it is now. An export pressed while the design rebuilt after Undo, Redo or
   * opening a file read the new design with the last rebuild's failed items: a Combine the change made fail was taken
   * as built, the body it would have used up left out and the file called "Checked solid" (SL #675 item 1).
   */
  async function builtNow(): Promise<boolean> {
    while (showsRunning > 0) await new Promise<void>((done) => showsDone.push(done));
    return !putAway && designDoc() === builtFor;
  }
  /**
   * Designs put in place from outside (live design, LV1d: a step the pen holder made, `follow`): shown as they come,
   * never taken in here (the holder sent them settled; `follow` also drops anything we were settling), and the camera
   * stays where the person left it.
   */
  const fromOutside = new WeakSet<DesignDocument>();
  /** The solid fingerprint of what is drawn, once it is the design as it is now; null when it isn't (put away, overtaken). */
  async function drawnFingerprint(): Promise<string | null> {
    // A change just made may not have started its rebuild yet: give it a moment before calling the drawing current.
    for (let tries = 0; tries < FINGERPRINT_TRIES; tries++) {
      if (await builtNow()) {
        // The hash takes a moment (crypto.subtle): a change landing meanwhile (an Undo, the person typing on) means this
        // is the fingerprint of a design no longer held, so it is worked out again for the new one (CI flake, 2026-12-11).
        const doc = designDoc();
        const fp = lastScene ? await liveFingerprint(lastScene) : null;
        if (designDoc() === doc) return fp;
        continue;
      }
      if (putAway) return null;
      await new Promise((done) => setTimeout(done, FINGERPRINT_WAIT_MS));
    }
    return null;
  }
  /** The solids drawn as a save's mesh cache holds them (.spindle plan PR 5), when they are the design as it is now; else null, at once. */
  function drawnNow(): ReturnType<NonNullable<MountedWorkspace["drawnMeshes"]>> {
    if (putAway || showsRunning > 0 || lastScene === null || builtFor === null || designDoc() !== builtFor || lastSceneFor !== builtFor) return null;
    return { design: lastSceneFor, bodies: drawnMeshes(lastScene) };
  }
  /** `follow`: the project was replaced from outside; the design it holds shown in place, from nothing when `fresh`. */
  async function followOutside(fresh: boolean): Promise<string | null> {
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    if (!doc || putAway) return null;
    fromOutside.add(doc);
    unsettled = null; // anything we were settling was ours, and the holder's design replaces it
    if (fresh) {
      // Every body built again from nothing (its fingerprint differed from the holder's): never under a rebuild running.
      while (showsRunning > 0) await new Promise<void>((done) => showsDone.push(done));
      if (designDoc() !== doc || putAway) return null;
      await bodies.clear();
      if (designDoc() !== doc || putAway) return null;
    }
    // The size boxes show the body they showed if it is still there, else the last one, as an opened design's do.
    const part = doc.timeline.features.find((f) => f.id === boxesPart) ?? partFeature(doc);
    if (part) showPartSizes(doc, part);
    keepCamera = true;
    await show(doc, shape);
    return designDoc() === doc ? drawnFingerprint() : null;
  }
  /**
   * True when `verb` (an export) may read the design: no tool is open (`exportWaits`) and the design is built as it is
   * now, waited for when a rebuild is under way; otherwise it says why and saves nothing.
   */
  async function exportReady(verb: string): Promise<boolean> {
    if (exportWaits(verb)) return false;
    if (await builtNow()) return !exportWaits(verb); // a tool opened while it waited
    sayOnScreen(() => panel.showActionNote(stillRebuilding(verb), true, true));
    return false;
  }

  /** What an action has to say that came while Design was off screen, for when it is back. */
  let sayWhenBack: (() => void) | null = null;
  /** `words`, an action's words and marks in Design's panel: now, or once Design is back on screen (a file that could not be made was never said, private bug-reports #107). */
  function sayOnScreen(words: () => void) {
    if (shown) words();
    else if (!putAway) sayWhenBack = words;
  }
  /** Design is back, its bodies drawn (drawing them takes a passing note away): what was kept is said. */
  function sayKept() {
    if (!shown || sayWhenBack === null) return;
    const words = sayWhenBack;
    sayWhenBack = null;
    words();
  }
  /** `runAction` as a press's work: over once the action has the design as it was in its turn (`read`), not once its file is written. */
  function actionRead(id: string, targets: () => readonly Selected[], note?: () => string): Promise<void> {
    return new Promise((read) => void runAction(id, targets, note, read).finally(read));
  }
  /** Runs a registered verb on these targets (read once any rebuild it waits for is done) and shows what it said. */
  async function runAction(id: string, targetsNow: () => readonly Selected[], noteNow = () => "", read = () => {}) {
    const action = ctx.actions.get(id);
    if (!action) return panel.showActionNote(`No action ${id} is registered.`, true);
    const verb = EXPORT_VERBS[id];
    if (verb !== undefined && !(await exportReady(verb))) return;
    const [targets, note] = [targetsNow(), noteNow()];
    if (verb !== undefined && targets.length === 0 && targetsNow === bodiesShown) { // the Selection's own Download says it takes a body
      const doc = ctx.project.workspaces.design as DesignDocument | undefined;
      return panel.showActionNote(doc ? noBodyWords(doc, failedNow) : NO_BODY_STL, true, true);
    }
    // Design's own runs know the bodies drawn (actions.ts, DesignRun: the precision overlay marks only those that warned);
    // the shell's context stays the prototype, so its getters (the project, the graph) read live as ever.
    // An export reads the bodies as built (`builtScene`), which are not drawn yet when Design was left while they were made:
    // checked against the ones drawn before them, the new body was "not shown" and the file was lost (private bug-reports #107).
    const run: DesignRun = Object.assign(Object.create(ctx) as WorkspaceContext, { scene: verb !== undefined ? builtScene : lastScene, failed: failedNow });
    // The project and its file's name as they are now: what is pressed next must not reach a file still being made
    // (private bug-reports #76, M1-9: the right shape saved under the next project's name).
    const [project, fileName] = [{ ...ctx.project, workspaces: { ...ctx.project.workspaces } }, ctx.fileName?.() ?? null];
    Object.defineProperties(run, { project: { value: project }, fileName: { value: () => fileName } });
    const working = action.run(targets, run);
    read();
    const outcome = await working;
    const mild = (outcome as DesignOutcome).mild === true;
    sayOnScreen(() => {
      // The design changed while the file was made and checked (seconds, on a big part): the file is the design at the press, so its card
      // and marks are not put on the new shape, and the note says so (private bug-reports #66, D1-1).
      const since = verb !== undefined && project.workspaces.design !== ctx.project.workspaces.design && (outcome.solid !== undefined || !outcome.bad);
      if (outcome.solid && !since) {
        solidCard.show(outcome.solid, (outcome as DesignOutcome).notes);
        solidFor = ctx.project.workspaces.design as DesignDocument | undefined;
      } else if (verb !== undefined && (since || solidFor !== undefined)) {
        // An export whose check could not run (or that saved nothing): the last export's card is not about this file, so
        // it must not go on saying "Checked solid" under the note that the check could not run (SL #764 item 3).
        solidCard.hide();
        ctx.viewport.clearOverlay(SOLID_OVERLAY);
        solidFor = undefined;
      }
      panel.showActionNote([outcome.message, note, since ? CHANGED_WHILE_EXPORTING : ""].filter(Boolean).join(" "), outcome.bad || since, !outcome.bad && !since, mild || (since && !outcome.bad));
    });
    if (verb !== undefined && (!outcome.bad || mild)) firstPath.exported(); // Start here's last step: a file saved
  }

  // The body is built from the part's feature intent (document.ts); an extrude of a sketch asks the kernel for the outline (extrude.ts).
  // Its faces and edges are named from the spec it was built from (naming.ts).
  // The whole timeline is rebuilt on the kernel's body store (step 24d2,
  // rebuild.ts): a feature whose spec is unchanged keeps its body, and
  // bodies no feature holds are freed. Rebuilds run one after another, so
  // one never frees a body another is about to show.
  // Settling an edit (26c, 26g) places its face sketches on these bodies too, reusing what is built: a body is never
  // held twice, and the ones a settle builds that no rebuild keeps are freed once it ends (BodyCache.using).
  const calls = leavable(kernel); // so a design left behind never holds the next project (left-behind.ts)
  const bodies = new BodyCache(calls);
  /** Each item's build time (build-times.ts, Ben 2026-12-11): shown on its Browser row and card, kept only on this page. */
  const buildTimes = new BuildTimes();
  /** How long the last rebuild took in all, shown quietly on the Browser's Timeline folder; null before the first. */
  let rebuiltMs: number | null = null;
  /** The items that took the kernel too long (35d4): failed with "took too long" and not tried again until Retry on their row. */
  const slow = new SlowItems();
  // A kernel that trapped is replaced by a fresh one (kernel-client.ts): its bodies are gone, so the design is built
  // again on the new one, and every item the trap turned red comes back (Ben's phone project, 2026-10-28). A restart
  // while that build runs (memory still tight, another call trapping) builds once more when it ends, or the design
  // stayed red until the next edit (real-use hunt E2); a design that traps every fresh kernel stops after HEALS builds
  // in a row and shows the failure, rather than restarting forever.
  const HEALS = 3;
  /** The items a stop has left out so far, as the last heal found them: a heal that left out another got further, so it doesn't count towards HEALS. */
  let leftOut = 0;
  let healing = false;
  let again = false;
  let heals = 0;
  /** The build a heal runs, for whatever waits for the design to be drawn again after a restart (issue #627 item 13). */
  let healRun: Promise<unknown> = Promise.resolve();
  const heal = () => {
    healing = true;
    again = false;
    heals++;
    healRun = show(designDoc(), shape).finally(() => {
      healing = false;
      const left = slow.left(designDoc()).length;
      if (left > leftOut) heals = 0;
      leftOut = left;
      if (!again) heals = 0;
      else if (heals < HEALS) heal();
      else heals = 0;
    });
  };
  /** Kernel restarts so far: a panel's question cut off by one is asked again on the fresh kernel (onceMoreAfterRestart). */
  let restarts = 0;
  /**
   * `ask`, and once more if the kernel restarted while it was asked: the answer it gave (often "the geometry kernel ...
   * was started again", or a body the restart left unbuilt) is the old kernel's, not the question's (weak-spot hunt C3:
   * Extrude's outline check stuck with OK off, Move's OK saying the box was not built though it was drawn again).
   */
  async function onceMoreAfterRestart<T>(ask: () => Promise<T>, stopped = () => false): Promise<T> {
    const seen = restarts;
    try {
      const answer = await ask();
      if (restarts === seen) return answer;
    } catch (e) {
      // A kernel let go because the person pressed Stop is not asked again.
      if (restarts === seen || stopped()) throw e;
    }
    return ask();
  }
  const stopHealing = kernel.onRestart?.(() => {
    restarts++;
    bodies.forget();
    if (healing) again = true;
    else heal();
  });
  let rebuilds: Promise<unknown> = Promise.resolve();
  const build = latestOnly((doc: DesignDocument) => {
    const next = rebuilds.then(() => buildPart(doc));
    rebuilds = next.catch(() => {});
    return next;
  });
  /**
   * Every body the timeline built, joined for drawing (scene.ts, 24d3b);
   * when a body is built from a kept shape, the warning (the last such);
   * and, when the part (the last solid feature) has no body, why: the
   * bodies that did build are drawn all the same (bug hunt 2026-10-19,
   * finding 5: a failed part left the scene from before, so the browser's
   * rows and the panel described bodies that were not there). A design
   * with no part (24f4) builds an empty scene.
   */
  async function buildPart(doc: DesignDocument) {
    const feature = partFeature(doc);
    // Build times: only listened to, so the build is the same without them (build-times.ts).
    const timing = new ItemTiming(() => performance.now());
    const started = performance.now();
    const build = await rebuildTimeline(doc, bodies, calls, slow, timing);
    // 35d4: a body whose view took too long is failed as its build would be, and not tried again until Retry.
    const drawn = await shownBodies(doc, build, bodies, (id, stopped) => {
      const f = doc.timeline.features.find((x) => x.id === id)!;
      if (stopped) return slow.noteStop(doc, f);
      slow.note(doc, f);
      build.results[id] = { status: "failed", cause: "timed-out", message: tookTooLong(f.provenance.self.label) };
    });
    slow.drawn(build);
    // The kernel keeps a display mesh only for the bodies on screen (35d2's store): the rest are hidden there.
    await bodies.showOnly(drawn.flatMap((b) => {
      const r = build.bodies[b.body];
      return r !== undefined ? [r.handle] : [];
    }));
    // 35f1: a Combine's numbered piece this rebuild didn't make counts as failed, so no row or STL offers it.
    failedNow = failedIds(doc, build.results, new Set(Object.keys(build.bodies)));
    noteRebuild(doc, failedNow); // what other workspaces are handed (SL #761)
    noteShown(doc, drawn);
    shownNow = drawn;
    buildTimes.record(build, timing.times());
    rebuiltMs = performance.now() - started;
    builtFor = doc;
    builtScene = joinBodies(drawn, build);
    builtBodies = new Set(Object.keys(build.bodies));
    slowNow = new Set(Object.keys(build.results).filter((id) => { const r = build.results[id]; return r.status === "failed" && r.cause === "timed-out"; }));
    stoppedNow = new Set(Object.keys(build.results).filter((id) => { const r = build.results[id]; return r.status === "failed" && r.cause === "stopped"; }));
    resultsNow = build.results;
    reasonsNow = new Map(Object.entries(build.results).flatMap(([id, r]) => (r.status === "failed" && r.message ? [[id, r.message] as const] : [])));
    handlesNow = Object.fromEntries(Object.entries(build.bodies).map(([id, b]) => [id, b.handle]));
    bodiesNow = build.bodies; // Chamfer's edges are named over them (chamfer-tool.ts `heldNamesOf`)
    // Where each sketch on a face was placed (26c), so it is drawn there.
    placedNow = new Map(Object.entries(build.results).flatMap(([id, r]) => (r.status === "built" && r.placement ? [[id, r.placement.plane] as const] : [])));
    // A part whose body a later Combine used up did not fail (part-failure.ts).
    const failure = partFailure(doc.timeline.features, feature, build);
    const followed = takenInDoc(doc, build);
    return { scene: builtScene, results: build.results, warnings: warningsOf(doc, build, followed), failure, followed };
  }
  /**
   * The rebuild's warnings in timeline order: an extrude built from its kept
   * shape (the owner's rule: on its row and its sketch's), and from 26e a
   * sketch whose plane is lost (Q1, Q6: it stays where it was, drawn red)
   * and an extrude built from one (its source is lost); from 26f a
   * sketch's points whose edges are lost, and from 27d its projections;
   * a Combine whose numbered pieces changed (hunt 11-06). `numbered` is
   * the document with this build's new pieces numbered, so a Cut or Join
   * that changes nothing names them as the Bodies list does (SL #677 item 5).
   */
  function warningsOf(doc: DesignDocument, build: TimelineBuild, numbered: DesignDocument): Warned[] {
    const out: Warned[] = [];
    for (const f of doc.timeline.features) {
      const r = build.results[f.id];
      if (r?.status !== "built") continue;
      const label = f.provenance.self.label;
      if (r.plane) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.plane.message}.`, ...(r.plane.cause !== "plane-split" && { lost: true as const }) });
      if (r.warning) out.push({ item: f.id, rows: [f.id, r.warning.sketch], sketch: r.warning.sketch, words: `${label} keeps its last shape. ${r.warning.message}.` });
      if (r.source) out.push({ item: f.id, rows: [f.id], sketch: r.source.sketch, words: `${r.source.message}.` });
      if (r.points) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.points.message}.` });
      if (r.projections) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.projections.message}.` });
      if (r.constraints) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.constraints.message}.` });
      // A Combine whose numbered pieces changed with an earlier edit (hunt 11-06): on its row, never a silent switch.
      if (r.pieces) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.pieces.message}.` });
      // A construction whose name is lost or ambiguous stays where it was (step 59a1): said on its row and card, never a silent jump.
      if (r.held) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.held.message}.` });
      // SL #506 item 4: a Move that moves only some of its bodies says which it can't move, never a silent jump.
      if (r.missing) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.missing.message}.` });
      // A Cut or Join whose tools change nothing (Ben 11 Nov): OK asked first; an earlier edit since can't ask, so the row says it.
      if (r.misses) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${missesMessage(numbered, f, r.misses.list, r.misses.operation)}.` });
    }
    return out;
  }
  /** Where the last rebuild's refused Combines would touch themselves or be too thin (36d), or null. */
  let refusalsNow: AnalysisOverlay | null = null;
  /** Points at them in the view while Design is on screen. */
  function showRefusals() {
    if (refusalsNow && shown) viewport.setOverlay(refusalsNow);
    else viewport.clearOverlay(REFUSAL_OVERLAY);
  }
  /** The last rebuild's warnings: shown on their timeline rows and items and, once the sketch each is about is finished, in the panel. */
  let warningsNow: Warned[] = [];
  /** The warnings to show now: while a sketch is being edited, none about it (the outline status says what is open; the owner's rule: a warning after Finish Sketch). */
  const shownWarnings = () => warningsNow.filter((w) => !(mode.kind === "edit" && editingSketch?.id === w.sketch));
  /** Each row's warning words, by row (a row with two warnings has both). */
  function warnedRows(): Map<string, string> {
    const rows = new Map<string, string>();
    for (const w of shownWarnings()) for (const row of w.rows) rows.set(row, rows.has(row) ? `${rows.get(row)} ${w.words}` : w.words);
    return rows;
  }
  function showKept() {
    const shown = shownWarnings();
    // A small gap in the outline a warning is about: a button that opens the sketch and zooms in on it (sketch-gap.ts).
    const doc = designDoc();
    const open = shown.map((w) => doc.sketches.find((s) => s.id === w.sketch)).find((s) => s !== undefined && outlineGap(s) !== null);
    panel.showWarning(shown.map((w) => w.words).join(" "), open === undefined ? null : { label: `${gapLabel(outlineGap(open)!)} in ${sketchItem(doc, open.id).provenance.self.label}`, go: () => void press.showGapIn(open.id) });
    const rows = warnedRows();
    for (const row of ctx.browser.querySelectorAll<HTMLElement>(".tree-row")) {
      const words = rows.get(row.dataset.node!);
      if (words !== undefined) row.title = words;
      else if (row.classList.contains("kept")) row.title = row.dataset.tip ?? "";
      row.classList.toggle("kept", words !== undefined);
    }
  }

  /** Never shows stale numbers unmarked: dims them while out of date, and says so if the rebuild failed. */
  function markStale(failed = false) {
    panel.markStale(ctx.graph.isStale(PART_VIEW), failed);
    showDownstream();
  }

  /**
   * The chips for what other workspaces make from the design, their state
   * read from the graph now: drawn after every change Design makes to the
   * graph (markStale runs after each), so none shows a state it has lost.
   */
  function showDownstream() {
    const chips = ctx.downstream.summaries("design", ctx.graph).map((s) => ({ ...s, targetName: ctx.workspaceTitle(s.target) }));
    panel.showDownstream(chips, (target) => ctx.openWorkspace(target as WorkspaceId));
  }

  /** The body the boxes describe (`part`, `boxesPart` unless told) in `doc` while it is a body that builds, else the last body; null with none. */
  function boxesFeature(doc: DesignDocument, part = boxesPart): Feature | null {
    const f = part === null ? undefined : doc.timeline.features.find((x) => x.id === part);
    return f !== undefined && ownShape(f) && builds(doc, f) ? f : partFeature(doc);
  }
  /**
   * Each size box's size (millimetres as text) from before the edit being typed in it, null while none is: a box builds
   * the part at each key typed, so the last size taken can be half of what was typed (issue #518: 2000000 typed key by
   * key built 200000 mm and went back to it). Set at an edit's first key, cleared once the box is left or Enter pressed.
   */
  const editStart: (string | null)[] = SIZE_KEYS.map(() => null);
  /** The boxes and the Shape choice show `part`'s shape and sizes, and a size typed now changes it. */
  function showPartSizes(doc: DesignDocument, part: Feature) {
    const { shape: kind, sizes } = shapeOf(doc, part);
    shape = kind;
    for (const [i, key] of SIZE_KEYS.entries()) if (sizes[key] !== undefined) putSize(i, String(sizes[key]));
    boxesPart = part.id;
    editStart.fill(null); // another body's sizes: an edit begun in the boxes was for the last one
    panel.setShape(kind, kind);
    if (saved) saved = { ...saved, shape, sizes: [...sizeTexts], part: boxesPart };
  }
  /**
   * The boxes brought to the body the Feature section describes (`panelPart`): the selected body, else the last
   * (bug hunt 2026-11-01). Only when that body changes, so a size being typed is never written over.
   */
  function followSelection(doc: DesignDocument) {
    const part = panelPart(selection.items, lastScene, doc);
    if (part !== null && part.id !== boxesPart) showPartSizes(doc, part);
  }

  /**
   * Does what a Design command says: the toolbar's buttons come here, and
   * the AI's accepted commands will too. A set_part from the toolbar names
   * only the shape and keeps the sizes; the kernel judges the sizes (a bad
   * one shows its message, as when typed).
   */
  /** The whole design's STL: the bodies are chosen once the design is built as it is now (SL #675 item 1). Hidden bodies are left out, as in Fusion; the note says which (beginner play-test 2026-10-28). */
  const exportShown = (read?: () => void) => runAction(DOWNLOAD_STL, bodiesShown, () => hiddenStlNote(designDoc(), failedNow), read);
  /** Every body shown, as an export of the whole design takes them. */
  const bodiesShown = () => shownBodyRefs(designDoc(), failedNow);
  /** An assistant's command, in its turn as every press (SL #819 B-2); with nothing before it, what it gives or throws comes at once. */
  function run(command: Command): ReturnType<typeof runNow> | Promise<void> {
    if (!presses.clear()) return new Promise((resolve, reject) => void press.command(command, resolve, reject));
    let gave = undefined as ReturnType<typeof runNow>;
    let threw: { error: unknown } | null = null as { error: unknown } | null;
    presses.press(() => {
      try {
        gave = runNow(command);
      } catch (error) {
        threw = { error };
      }
    });
    if (threw !== null) throw threw.error;
    return gave;
  }
  function runNow(command: Command) {
    // The whole design's STL, every body shown in one file (25c1): the same verb selected bodies offer, from the registry.
    if (command.op === "export_stl") return exportShown();
    if (command.op === "create_sketch") return aiSketch(String(command.on));
    if (DRAW_OPS.includes(command.op)) return aiDraw(command);
    if (command.op === EXTRUDE_OP) return aiExtrude(command);
    if (command.op === RENAME_OP) return aiRename(command);
    if (command.op !== "set_part") throw new Error(`Design has no command ${command.op}`);
    // The assistant's set_part changes the last body, as it is told (ai-view.ts), with that body's own sizes for any it
    // leaves out (`aiView` says which), whatever is selected; the boxes come back to the selection after.
    const last = partFeature(designDoc());
    if (last !== null && last.id !== boxesPart) showPartSizes(designDoc(), last);
    return setPart(command);
  }
  /** set_part on the body the boxes describe: this shape, and the sizes the command names (the rest kept). */
  function setPart(command: Command) {
    leaveEdit(); // as a typed size: an Edit feature panel left open holds the sizes from before, and its OK would write them back
    const kind = command.shape as ShapeKind;
    shape = kind;
    for (const [i, key] of SIZE_KEYS.entries()) if (typeof command[key] === "number") putSize(i, String(command[key]));
    return update(`Change shape to ${SHAPE_LABELS[kind] ?? kind}`);
  }

  /** Why the panel's sizes for `kind` can't be taken, and which box it is about (`sizeRefusal`: the first shown box that isn't from 0.001 mm to 1 km, a round shape's radius, a slot's depth), or null. */
  function refusedSize(kind: PartKind): { why: string; box: SizeKey } | null {
    const refused = sizeRefusal(kind, Object.fromEntries(SIZE_KEYS.map((k, i) => [k, sizeTexts[i]])) as Record<SizeKey, string>);
    return refused && { why: wordsInUnit(refused.why, currentUnit(ctx.properties.ownerDocument)), box: refused.box };
  }
  /** The undo step a key typed in box `i` makes: one step a box and body (the merge key). */
  const sizeStep = (i: number): [string, string] => [shape === "sketch-extrude" && SIZE_KEYS[i] === "height" ? DISTANCE_STEP : `Change ${SIZE_KEYS[i]}`, `${SIZE_KEYS[i]} ${boxesPart ?? ""}`];
  /**
   * Leaving a size box whose text was refused: the size from before the edit comes back (`editStart`), the part is built
   * at it again when a half-typed size was taken meanwhile (folding the edit's undo step back to nothing), and the panel
   * says so.
   */
  async function restoreRefused(i: number) {
    const start = editStart[i];
    editStart[i] = null;
    const why = saved === null ? null : (refusedSize(shape)?.why ?? null);
    if (saved === null || why === null) return;
    const typed = sizeTexts[i];
    const back = start ?? saved.sizes[i];
    putSize(i, back);
    if (refusedSize(shape) !== null) return;
    if (back !== saved.sizes[i]) {
      if (putAway || !shown) return; // a box left as Design was put away (an Undo's remount) builds nothing
      await update(...sizeStep(i));
      // Put away meanwhile (Undo, Redo or Open remounted Design): its panel is gone, and the new one says nothing of this edit (monkey replay monkey-units-inches).
      if (putAway || !shown) return;
    }
    // It went back without a word (beginner play-test 2026-10-28): say so, until the next size typed.
    panel.showError(wordsInUnit(revertedNote(why, typed, back, shape === "sketch-extrude"), currentUnit(ctx.properties.ownerDocument)), SIZE_KEYS[i]);
  }

  /**
   * Builds the part from the panel, or makes `next` the document (an
   * extrude); `label` and `mergeKey` name the undo step when this is a
   * user's edit (none while mounting).
   */
  async function update(label?: string, mergeKey?: string, next?: DesignDocument) {
    const kind = shape;
    // A size typed in the panel that isn't one is refused there, and the design keeps its last sizes: no number, or one
    // no file can hold ("Infinity" where the box takes it as typed; hunt 26g: it took the size, its undo step couldn't
    // be saved, and nothing said so), and an empty box, 0 or below (Ben's Fusion answer 8: -5 and 0 are not accepted;
    // hunt 26h: they went to the kernel and the failed part was recorded and saved). Leaving the box puts the last
    // size back (`restoreRefused`). Under 0.001 mm or over 1 km is refused there too (`lengthRefused`), and a round shape's radius under 0.001 mm and a slot no wider than deep
    // (`panelSizeRefused`, clumsy hunt 2026-11-04); the kernel judges the rest.
    if (next === undefined && loaded === undefined) {
      const refused = refusedSize(kind);
      if (refused !== null) return panel.showError(refused.why, refused.box);
    }
    // Made and recorded at once, in the order asked, even while an edit before it is still being settled on the kernel
    // (#537): that settle is written into its own step when it comes (`settledBy`), so every step is the settled design.
    // A size that waited its turn instead was not in the project until then, so a reload or another project dropped it
    // (#627: "10" kept as 1), and an action meanwhile went ahead of it (#622: a Suppress made at the first digit).
    await makeEdit(kind, [...sizeTexts], label, mergeKey, next);
  }
  /** `update`'s edit made, recorded and shown as far as asking the kernel to settle it; resolves when it is drawn. `sizes` are the boxes' as typed, for the body they describe (`boxesPart`). */
  function makeEdit(kind: PartKind, sizes: string[], label?: string, mergeKey?: string, next?: DesignDocument): Promise<void> {
    viewport.clearOverlay(STL_OVERLAY); // it described the part before this edit
    // The panel edits the part's one solid feature, keeping the sketches; the
    // project holds it. An opened file's document is kept as it is until the
    // first edit. An extrude of a sketch has one size, its distance (the height box).
    const current = ctx.project.workspaces.design as DesignDocument | undefined;
    // The body the boxes describe (the selected one, else the last) is the one changed (bug hunt 2026-11-01).
    const target = current && next === undefined && loaded === undefined && remounted === undefined ? boxesFeature(current) : null;
    let doc: DesignDocument;
    if (next ?? loaded ?? remounted) doc = (next ?? loaded ?? remounted)!;
    else {
      const made = partEdit(current, kind, sizes, target);
      doc = made.doc;
      // A new body (a preset shape chosen for an extruded sketch, which has none to become) is added at the marker;
      // the selection stays as it was (nothing leaves it unannounced, refind.journey.ts), so the boxes go back to
      // the selected body when it is not the new one, as the Feature section does.
      if (made.part !== null) boxesPart = made.part;
    }
    // No shape is the part's while the design has no body (24f4): the Shape choice says "—".
    panel.setShape(kind, partFeature(doc) === null ? null : kind);
    // An opened document is all new to the graph: out of date until it builds.
    const before = loaded ? null : (current ?? null);
    loaded = undefined;
    remounted = undefined;
    saved = { doc, shape, sizes, part: boxesPart };
    syncGraph(ctx.graph, doc, before, ctx.changeNotes);
    const changed = ctx.project.workspaces.design !== doc;
    // A user's edit is settled once recorded (`settled`), from the design before the first edit not yet settled.
    if (changed && label !== undefined && current) unsettled ??= current;
    ctx.project.workspaces.design = doc;
    if (changed) ctx.projectChanged(label, mergeKey); // the shell autosaves (19c) and records the undo step (20b)
    // Mounted anew (an Undo, an opened design): the panel says what it is about before the first build lands, so it never
    // blinks empty and the size box typed in is there to take its focus back (keep-typing.ts).
    if (lastScene === null) showSelection();
    return show(doc, kind);
  }

  /**
   * The boxes' edit made on `current` (none: a fresh design): `kind` at `sizes` (the boxes' text) on body `target`, an
   * extrude's distance for an extruded sketch. `part`: the body the boxes then describe, when the edit says (a shape's).
   * makeEdit's, and the AI's preview plays set_part with it (aiPlayed), so the two can't differ.
   */
  function partEdit(current: DesignDocument | undefined, kind: PartKind, sizes: readonly string[], target: Feature | null): { doc: DesignDocument; part: string | null } {
    if (kind === "sketch-extrude" && current) return { doc: setExtrudeDistance(current, Number(sizes[2]), target?.id), part: null };
    const [width, depth, height] = sizes.map(Number);
    if (!current) return { doc: documentFor({ op: "set_part", shape: kind, width, depth, height }, current), part: null };
    const made = withPartAt(current, target, kind as ShapeKind, width, depth, height);
    return { doc: made.doc, part: made.id };
  }

  /**
   * Start fresh (start-fresh.ts), once its dialog is confirmed: out of any
   * sketch or Extrude panel, the selection cleared, the panel back to the
   * box at its default sizes, and the fresh design as one undo step, framed.
   */
  function clearDesign() {
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch(false); // update() below shows the fresh design
    selection.clear();
    shape = "box";
    inputs.forEach((_, i) => putSize(i, DEFAULT_SIZES[SIZE_KEYS[i]]));
    boxesPart = null;
    framedKind = null; // a new part: frame it
    return update(START_FRESH_STEP, undefined, freshDesign());
  }

  /**
   * Insert ▾ (insert.ts): a whole new `kind` body at the marker at the
   * default sizes, as one undo step, never changing a body already there.
   * The panel then edits it (the boxes take its sizes) and opens to show
   * them; the first body of an empty design is framed, a later one keeps
   * the camera. Once built, the new body starts picked in a Move (Ben,
   * 2026-11-04), so it can go where it is wanted straight away; not if it
   * failed, or anything else changed or opened while it was built. With a
   * body already there its Move starts beside it (`besideX`), 10 mm clear;
   * Cancel leaves it where every shape is put in.
   */
  async function insertBody(kind: ShapeKind) {
    // The shape before it, still in its Move beside the others, stays where it is shown (its Move recorded), not back inside them.
    if (moveFromInsert && moveBox.shown && moveBox.ready && !moveStill()) await finishMove(moveBox.typed);
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch(false);
    const doc = designDoc();
    selection.clear();
    shape = kind;
    inputs.forEach((_, i) => putSize(i, String(INSERT_SIZES[SIZE_KEYS[i]])));
    if (partFeature(doc) === null) framedKind = null;
    const added = inserted(doc, kind);
    boxesPart = added.id;
    const seen = restarts;
    const made = update(insertStep(kind), undefined, added.doc);
    fold?.reveal(true); // its sizes; not on a crowded screen (issue #522: a sideways phone's card covered most of the view)
    await made;
    // A restart cut the box's first build off: the heal builds it again on the fresh kernel, and the Move opens once
    // it is drawn (issue #627 item 13: the box was inserted and saved but its Move never opened).
    while (restarts !== seen && healing) await healRun.catch(() => {});
    await onceDrawn((picked) => {
      const body = bodyIdOf(added.id);
      const built = (lastScene?.bodies ?? []).some((b) => b.body === body);
      if (!built || designDoc() !== added.doc || mode.kind !== "none" || extruding || extrudeBox.shown || editBox.editing !== null || moveBox.shown || combineBox.shown || chamferBox.shown || patternBox.shown || shellBox.shown || copyBox.shown || deleting.open !== null) return;
      if (!picked) selection.set([bodyReference(body)]);
      startMove();
      // Beside what is there, never inside it: the Move starts that far along X.
      const boxOf = (b: { view: BodyView }) => b.view.bounds;
      const here = lastScene!.bodies;
      const x = besideX(boxOf(here.find((b) => b.body === body)!), here.filter((b) => b.body !== body).map(boxOf));
      const read = readMoveBoxes(moveBox.typed);
      if (x !== 0 && "values" in read) {
        moveBox.setValues({ ...read.values, x });
        previewMove();
      }
      moveFromInsert = true;
      moveAfterStep = true;
    }, { doc: added.doc, bodies: [bodyIdOf(added.id)], copies: false });
  }

  /** The example being fetched for Insert, null when none is. */
  let exampleComing: ExampleModel | null = null;
  const comingWords = (example: ExampleModel) => `Loading ${example.label}…`;
  /**
   * Insert ▾ > Example models (samples.ts): the example's project file fetched, its items put in at the marker as new
   * bodies, one undo step. Refused in words (Design's error line) when the file can't be fetched or read, or the
   * design can't hold that many more ids; a design changed while it was fetched gets it on top of the change. While it
   * is fetched the Feature section says so and a second press does nothing: it landed twice (bug-reports #46, B7-5). A
   * Design put away meanwhile (another file opened, an Undo) gets nothing. No press waits for the download, which may
   * never end: the file, once here, stands in line itself (`landExample`).
   */
  async function insertExample(example: ExampleModel) {
    if (exampleComing) return panel.showActionNote(comingWords(exampleComing), false);
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch(false);
    selection.clear();
    try {
      exampleComing = example;
      panel.showActionNote(comingWords(example), false);
      const text = await example.load().finally(() => {
        exampleComing = null;
        if (!putAway) panel.showActionNote("", false);
      });
      if (!putAway) press.landExample(example, text);
    } catch {
      // Only its file can fail here: never the browser's own words with the file's address (offline, one never opened before isn't kept).
      if (!putAway) panel.showError(`${example.label} couldn't be added: it didn't download. Check the connection, then reload.`);
    }
  }
  const exampleRefused = (example: ExampleModel, e: unknown) => panel.showError(`${example.label} couldn't be added: ${e instanceof Error ? e.message : String(e)}`);
  /** The example's file `text`, here at last: its items put into the design as it is now. */
  function landExample(example: ExampleModel, text: string) {
    let added: DesignDocument;
    try {
      added = insertedDesign(designDoc(), exampleDesign(text)).doc;
      counted(added.nextId);
    } catch (e) {
      return exampleRefused(example, e);
    }
    return update(exampleStep(example), undefined, added);
  }

  // A new token for copied bodies whenever Design opens other than by Undo or Redo putting it back (a project opened,
  // another workspace left): a paste finds only bodies copied from the design on screen, through any undo.
  if (!ctx.history.restoring()) designToken = Math.floor(Math.random() * 2 ** 48).toString(36);

  /** The construction planes a new Mirror can use (59a3): before the marker, not suppressed, in timeline order. */
  function mirrorPlanes(): { plane: MirrorPlane; label: string }[] {
    const doc = designDoc();
    return doc.timeline.features.flatMap((f): { plane: MirrorPlane; label: string }[] => {
      const plane: MirrorPlane = `${CONSTRUCT_REF}${f.id}`;
      return isConstructItem(f) && mirrorPlaneProblem(doc, plane) === null ? [{ plane, label: f.provenance.self.label }] : [];
    });
  }

  /** Whether a tool is open (its panel, a sketch): the view's Extrude layer is its own then, and no menu preview draws on it. */
  const layerTaken = () => mode.kind !== "none" || extruding !== null || extrudeBox.shown || editBox.editing !== null || moveBox.shown || combineBox.shown || chamferBox.shown || patternBox.shown || shellBox.shown || copyBox.shown || measureBox.shown;
  /** Whether the bodies a delete takes are drawn red now. */
  let goingShown = false;
  /**
   * Delete's live preview (batch 3): while the box asks, the bodies that go with the item (delete-ask.ts `goes`: its
   * own, and those of items built from it that fail) drawn red see-through over themselves, as Cut draws what it takes
   * away; put away (null) when the box closes. Bodies a later item only changes are left as they are: the box says so.
   */
  function showGoing(items: readonly string[] | null) {
    const going = items === null || layerTaken() || lastScene === null ? [] : lastScene.bodies.filter((b) => items.includes(bodyItem(b.body) ?? ""));
    if (going.length > 0) viewport.showExtrude({ profiles: [], chosen: null, preview: joinBodies(going).mesh, arrow: null, pickBodies: true, cut: true });
    else if (goingShown) viewport.showExtrude(null);
    goingShown = going.length > 0;
    viewport.element.dataset.deleteGoes = going.map((b) => b.body).join(" "); // read by the e2e test
  }

  // Mirror and Duplicate (copy-panel.ts): chosen first, then asked what for. Mirror's bodies are picked one click at a
  // time (the selection is the bodies while it is open), then the plane, and OK records them; Duplicate's first body
  // makes the copy at once and opens Move on it.
  const copyBox = copyPanel(ctx.properties, {
    changed: () => mirrorPreview(),
    ok: () => void press.okMirror(),
    cancel: () => cancelTool("Copy"),
  });
  /** Mirror's bodies (body ids), in the order picked. */
  let copyBodies: string[] = [];
  /** Over the view while no body is picked yet: on a phone the panel's own words wait in the shut sheet. */
  const copyHint = viewport.element.ownerDocument.createElement("p");
  copyHint.id = "copy-hint"; // read by the e2e test
  copyHint.className = "move-panel-hint";
  copyHint.setAttribute("role", "status");
  copyHint.hidden = true;
  viewport.element.append(copyHint);
  function showCopyHint() {
    copyHint.textContent = copyBox.kind === "mirror" ? "Mirror: click or tap the body to mirror" : "Duplicate: click or tap the body to copy";
    copyHint.hidden = !(shown && copyBox.shown && copyBodies.length === 0);
  }

  /** Why Mirror and Duplicate are off with no body in the view. */
  function nothingTo(verb: string): string | null {
    return lastScene !== null && lastScene.bodies.length === 0 ? `Nothing to ${verb} yet: add a shape from Insert, or extrude a sketch.` : null;
  }

  /** Opens Mirror (with the bodies selected, if any) or, with none selected, Duplicate, out of any sketch or other panel first. */
  function startCopy(kind: CopyKind) {
    leaveExplode(); // a tool works on the bodies where they are
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine(); // which puts every other panel away too
    copyBodies = [];
    copyBox.show(kind, kind === "mirror" && constructShown() ? mirrorPlanes() : []);
    toolsChanged();
    fold?.reveal(); // the folded panel opens at it (U0b)
    pickCopyBodies();
  }

  /** The bodies from the selection, as it changes (a click in the view or a browser row adds a body or takes it out). */
  function pickCopyBodies() {
    if (!copyBox.shown) return;
    const picked = pickedBodies(selection.items, lastScene);
    if (copyBox.kind === "duplicate") {
      if (picked.length === 0) return showCopyHint();
      leaveCopy();
      return void press.duplicate(picked);
    }
    const kept = copyBodies.filter((b) => picked.includes(b));
    const bodies = [...kept, ...picked.filter((b) => !kept.includes(b))]; // in the order picked
    const refs = bodies.map(bodyReference);
    const items = selection.items;
    if (items.length !== refs.length || items.some((r, i) => r.kind !== "body" || r.id !== refs[i].id)) return selection.set(refs); // comes back here
    copyBodies = bodies;
    copyBox.setBodies(bodies.map((b) => bodyLabel(designDoc(), b, failedNow)));
    showCopyHint();
    mirrorPreview();
  }

  /** The panel put away, its preview with it; the bodies stay selected. */
  function leaveCopy() {
    if (!copyBox.shown) return;
    copyBox.hide();
    copyBodies = [];
    mirrorPreview();
    showCopyHint();
    toolsChanged();
  }

  /** Mirror's OK: the mirror images made, as one undo step. */
  async function finishMirror() {
    const plane = copyBox.plane;
    if (!copyBox.ready || plane === null) return;
    await duplicateBodies([...copyBodies], plane);
  }

  /** Whether a mirror image is drawn now. */
  let mirrorShowing = false;
  /**
   * Mirror's live preview (batch 3, mirror-preview.ts): each picked body's mirror image across the plane chosen, or the
   * one pointed at, drawn see-through on the view's Extrude layer as OK's copies come out, and said in the panel.
   */
  function mirrorPreview() {
    const plane = shown && copyBox.shown && copyBox.kind === "mirror" ? copyBox.previewed : null;
    let mesh: DisplayMesh | null = null;
    let words = "";
    if (plane !== null && copyBodies.length > 0 && lastScene !== null) {
      const origin = (SKETCH_PLANES as readonly string[]).includes(plane);
      const answer = origin ? undefined : drawnConstructs(designDoc(), null).find((d) => `${CONSTRUCT_REF}${d.item}` === plane)?.answer;
      try {
        const motion = mirrorMotion(plane, answer);
        if ("mirror" in motion) {
          const { point, normal } = motion.mirror;
          mesh = mirroredMesh(lastScene.bodies, copyBodies, point, normal);
          words = mesh === null ? MIRROR_TOO_BIG : mirrorPreviewWords(copyBodies.length, landsInPlace(lastScene.bodies, copyBodies, point, normal));
        }
      } catch {
        mesh = null; // a construction plane with no answer: nothing drawn, and OK says why
      }
    }
    if (mesh !== null) viewport.showExtrude({ profiles: [], chosen: null, preview: mesh, arrow: null, pickBodies: true });
    else if (mirrorShowing) viewport.showExtrude(null);
    mirrorShowing = mesh !== null;
    copyBox.showPreview(words);
    viewport.element.dataset.mirrorPreview = mirrorShowing ? plane! : ""; // read by the e2e test, with the box round what is drawn
    viewport.element.dataset.mirrorPreviewBox = mesh === null ? "" : meshBox(mesh.positions);
  }

  /**
   * Duplicate (step 35e2), from Modify ▾: a Duplicate of each picked body
   * at the marker (`insertDuplicates`), one undo step, then, as Insert does,
   * the Move panel opens on the copies so they can be slid off their bodies
   * straight away (Fusion's copy and paste); Cancel takes them away again.
   * With `mirror` (Mirror body) each copy is mirrored across that origin
   * plane, already away from its body, so the copies are only picked.
   */
  async function duplicateBodies(bodies?: readonly string[], mirror?: MirrorPlane) {
    let picked = bodies ?? pickedBodies(selection.items, sceneNow());
    if (bodies !== undefined) {
      // SL #820 B-4: a pasted body a later Combine used up is no longer built, so it pastes nothing, as a deleted one
      // (`pastedBodies`); read from the design as built now (`whenBuilt`).
      picked = bodies.filter((b) => builtBodies.has(b));
    }
    // Duplicate with nothing picked asks for the body, as Move does.
    if (picked.length === 0) return bodies === undefined ? startCopy("duplicate") : undefined;
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch(false);
    let added: ReturnType<typeof insertDuplicates>;
    try {
      added = insertDuplicates(designDoc(), picked, mirror);
    } catch (err) {
      return panel.showError(err instanceof Error ? err.message : String(err));
    }
    selection.clear();
    await update(mirror === undefined ? DUPLICATE_STEP : MIRROR_STEP, undefined, added.doc);
    await onceDrawn((picked) => {
      const shownNow = new Set((lastScene?.bodies ?? []).map((b) => b.body));
      const copies = copiesOf(added.ids).filter((b) => shownNow.has(b));
      if (copies.length === 0 || designDoc() !== added.doc || mode.kind !== "none" || extruding || extrudeBox.shown || editBox.editing !== null || moveBox.shown || combineBox.shown || chamferBox.shown || patternBox.shown || shellBox.shown || copyBox.shown || deleting.open !== null) return;
      if (!picked) selection.set(copies.map(bodyReference));
      if (mirror === undefined) {
        startMove();
        moveAfterStep = true;
        moveOfCopy = true;
      }
    }, mirror === undefined ? { doc: added.doc, bodies: copiesOf(added.ids), copies: true } : undefined);
  }

  /** What `onceDrawn` kept for when Design is back on screen. */
  let whenBack: (() => void) | null = null;
  /** A step's new bodies and the design they were made in, whose Move opens on them; `copies`: a Duplicate's, which Cancel takes away again. */
  interface NewBodies { doc: DesignDocument; bodies: readonly string[]; copies: boolean }
  /**
   * The Move that opens once Design is back on screen. What was pressed before Design was left still has its turn
   * meanwhile, and goes as if that Move were open already: its bodies are picked, a body clicked is added to them or taken
   * out, Copy takes them all and Escape cancels it (private bug-reports #120: the second of two quick pastes copied one
   * body where the same presses made slowly copy two).
   */
  let comingMove: NewBodies | null = null;
  /** Whether it is still to open: not once the design has changed again. */
  const moveComing = () => comingMove !== null && comingMove.doc === designDoc();
  /** Escape before it opened, as `cancelMove`. */
  function cancelComing() {
    const copied = comingMove!.copies && ctx.history.undoLabel() === DUPLICATE_STEP;
    comingMove = null;
    if (copied) ctx.undo?.();
    else selection.clear(); // an Insert's new body was picked for its Move, not by the user
  }
  /** The bodies as last built: the ones drawn, or the ones still to draw because Design is off screen. */
  const sceneNow = () => (missed && builtFor === designDoc() ? builtScene : lastScene);
  /**
   * `run` once the bodies are drawn. Design left meanwhile draws them when it is back, so `run` waits for that (`wake`),
   * holding nothing: a Duplicate made just before leaving still comes back picked, in its Move. `opens`: the bodies that
   * Move opens on, picked already while it waits (`comingMove`); `run` is told so, as more may have been picked since.
   */
  async function onceDrawn(run: (picked: boolean) => void, opens?: NewBodies) {
    await builtNow();
    if (shown || !missed || putAway) return run(false);
    const built = new Set((sceneNow()?.bodies ?? []).map((b) => b.body));
    const bodies = opens?.doc === designDoc() ? opens.bodies.filter((b) => built.has(b)) : [];
    const coming = bodies.length > 0 ? opens! : null;
    comingMove = coming;
    if (coming !== null) selection.set(bodies.map(bodyReference));
    whenBack = () => {
      if (coming === null) return run(false);
      if (comingMove !== coming) return; // called off, or another step's since
      const picked = moveComing();
      comingMove = null;
      run(picked);
    };
  }

  /** The sketches whose plane the last rebuild found lost (26e): drawn red where they stay. */
  const lostSketches = () => new Set(warningsNow.flatMap((w) => (w.lost ? [w.item] : [])));
  /** The items the last rebuild failed (24f3: red in the bar and the browser's Timeline rows); the data's own failures are added by `timelineBarItems`. */
  let failedNow: ReadonlySet<string> = new Set();
  /** The bodies the last rebuild showed (noteShown). */
  let shownNow: readonly ShownBody[] = [];
  /** The design `failedNow` was last worked out for (the same design with its points followed counts, `takeIn`): an export reads nothing until it is the design as it is now (`builtNow`). */
  let builtFor: DesignDocument | null = null;
  /** The bodies the rebuild of `builtFor` shows, drawn or not (`lastScene` stays behind while Design is off screen): what an export takes. */
  let builtScene: Scene | null = null;
  /** The bodies the rebuild of `builtFor` made: a paste copies only these (SL #820 B-4). */
  let builtBodies: ReadonlySet<string> = new Set();
  /** show() calls not yet ended, and who waits for the last to end (`builtNow`). */
  let showsRunning = 0;
  const showsDone: (() => void)[] = [];
  /** Those of them that took the kernel too long (35d4): each with a Retry on its row. */
  let slowNow: ReadonlySet<string> = new Set();
  /** Those the kernel stopped on, or that a design too big for the device leaves out (`SlowItems`): a Retry too, with words of their own. */
  let stoppedNow: ReadonlySet<string> = new Set();
  /** Retry on a row (35d4): the item that took too long is tried once more, and the design built again with it. */
  function retry(id: string) {
    if (!slow.retry(id)) return;
    void show(designDoc(), shape);
  }
  /** Where the last rebuild placed each sketch on a face (26c), by sketch id: drawn and looked at there. */
  let placedNow: ReadonlyMap<string, Plane> = new Map();
  /** What the last rebuild made of each item (built, failed, greyed…): an edited Move's preview starts from it (35e2c). */
  /** #505: why each failed item failed, in the rebuild's words (its title, card, Properties and Edit panel). */
  let reasonsNow: ReadonlyMap<string, string> = new Map();
  let resultsNow: Readonly<Record<string, { status: string; bodies?: readonly string[]; holds?: readonly number[]; pieces?: { renumbered: readonly string[] }; chamfered?: { edges: readonly number[]; body: number; turned?: readonly boolean[] }; patterned?: { from: readonly number[] } }>> = {};
  /** Each built body's handle in the kernel's store, by body id, from the last rebuild: Measure (35e2l2) asks the kernel about them. */
  let handlesNow: Readonly<Record<string, BodyHandle>> = {};
  /** Every body the last rebuild built, by body id (step 44a-app2: a Chamfer's picked edges are named over them, as its rebuild names them). */
  let bodiesNow: Readonly<Record<string, BuiltBody>> = {};
  /** The last sketchPlaceScene worked out, and what from: worked again only when one of them changes. */
  let placeMemo: { scene: Scene; features: unknown; results: unknown; id: string; out: Scene } | null = null;
  /**
   * The bodies as sketch `id` sees them (#540 item 1, sketch-place.ts): those made before it where they are at its
   * place in the timeline, which is where its pins and projections follow them; drawn so while it is edited, and what
   * it snaps to and projects from.
   */
  const sceneFor = (id: string, from = lastScene): Scene | null => {
    if (from === null) return null;
    // While the sketch's bodies are live (batch 4b), it sees them as its edits leave them: drawn, snapped to and picked so.
    const live = from === lastScene ? sketchLiveDrawn() : null;
    const scene = live?.scene ?? from;
    const results = live?.results ?? resultsNow;
    const features = designDoc().timeline.features;
    const m = placeMemo;
    if (m && m.scene === scene && m.features === features && m.results === results && m.id === id) return m.out;
    const out = sketchPlaceScene(scene, designDoc(), results, id);
    placeMemo = { scene, features, results, id, out };
    return out;
  };
  /**
   * What a pointer on sketch `id` may snap to on its face's edges (26f):
   * their ends, middles and centres in the plane the sketch is drawn in
   * (the last rebuild's placement, or, for a sketch just made on a face and
   * not rebuilt since, the frame it was made in).
   */
  const edgeTargets = (id: string) => sketchEdgeTargets(designDoc(), id, sceneFor(id), sketchPlane(designDoc(), id, placedNow));
  /** The body edges sketch `id` lands on part way along ("on edge", projection.ts `sketchEdgeCurves`) and the corners in its plane it lines up with. */
  const bodySnaps = (id: string): BodySnaps => {
    const plane = sketchPlane(designDoc(), id, placedNow);
    const scene = sceneFor(id);
    // 59a3b2: every construction point drawn (showOrigin draws them, flag or not) and made before the sketch.
    return { curves: sketchEdgeCurves(designDoc(), id, scene, plane), corners: sketchPlaneCorners(designDoc(), id, scene, plane), middles: sketchPlaneMiddles(designDoc(), id, scene, plane), constructs: constructSnapPoints(designDoc(), id, plane) };
  };
  /** Ctrl (Cmd on a Mac) held over the view: snapping and the grid are off while it is (snap.ts `snapsNow`). */
  let modHeld = false;
  /** Where the pointer landed on `doc`'s sketch for `tool`: snap.ts `snapOnSketch` with the body's corners and edges, unless snapping is off now. */
  const snapHere = (doc: DesignDocument, tool: SketchTool, at: SketchXY, rounded: SketchXY, pixel: number | undefined, edges = edgeTargets(tool.sketch), held = modHeld) =>
    snapOnSketch(doc, tool, at, rounded, pixel, edges, bodySnaps(tool.sketch), snapsNow(snapOn, held, gridSnap).points);
  /** What the clicks of the shape being drawn are to be held to when it is made (snap-holds.ts). */
  let holdsAsked: readonly Hold[] = [];
  /** `holdsAsked` with a click's own: where it lands (`at`) and the snap that put it there, null for none. */
  const holdsNow = (snap: Snap | null, at: SketchXY, edges: readonly EdgeTarget[]): readonly Hold[] => {
    if (mode.kind !== "edit") return [];
    const { tool } = mode;
    const sketch = designDoc().sketches.find((s) => s.id === tool.sketch);
    return (holdsAsked = sketch ? withHolds(holdsAsked, sketch, tool, at, snap === null ? [] : holdsOf(snap, at, edges, bodySnaps(tool.sketch))) : []);
  };
  /** The bar's item whose ⋯ shows (a click or tap picked it). */
  let picked: string | null = null;
  /** The body the last clicked timeline step selected, or null. */
  let stepBody: string | null = null;
  const onlyStepBody = () => stepBody !== null && selection.items.length === 1 && selection.items[0]!.kind === "body" && selection.items[0]!.id === stepBody;
  /** The sketch being edited, whose own Suppress and Delete are off. */
  const editingId = () => (mode.kind === "edit" && editingSketch ? editingSketch.id : null);

  /**
   * #505: the panel says why a failed item failed: the item picked on the bar (a failed Combine has no body to select),
   * else the selected feature, else, with nothing selected, the first that failed (the folded panel's ⚠ opened onto no words).
   */
  function showFailureNote(selected: string | null = null) {
    const first = selection.items.length === 0 ? (designDoc().timeline.features.find((f) => failedNow.has(f.id))?.id ?? null) : null;
    const id = [picked, selected, first].find((i) => i !== null && failedNow.has(i)) ?? null;
    const item = id === null ? undefined : designDoc().timeline.features.find((f) => f.id === id);
    panel.showFeatureFailure(id === null ? "" : (reasonsNow.get(id) ?? ""), item && itemName(item));
  }
  let lastSelectedFeature: string | null = null;
  /** The timeline bar for `doc`, wired to the item menu. */
  /**
   * A bar action's refusal that waited for an OK (SL #819 B-2), shown beside the bar while the design is the one it
   * was refused on: the OK's rebuild draws the bar again after it, which would otherwise take the words away.
   */
  let waitedRefusal: { doc: DesignDocument; words: string } | null = null;
  function showBar(doc: DesignDocument) {
    showHiddenSteps();
    if (!ctx.timeline) return;
    showFailureNote(lastSelectedFeature);
    if (waitedRefusal !== null && waitedRefusal.doc !== doc) waitedRefusal = null;
    showTimelineBar(ctx.timeline, doc, {
      note: waitedRefusal?.words ?? null,
      describe: (summary) => summaryInUnit(summary, currentUnit(ctx.timeline!.ownerDocument)),
      failed: failedNow,
      slow: slowNow,
      stopped: stoppedNow,
      onRetry: retry,
      warnings: warnedRows(),
      reasons: reasonsNow,
      picked,
      scene: () => lastScene,
      buildTime: (id) => buildTimeTip(buildTimes.ms(id)),
      onPick: (id) => {
        picked = picked === id ? null : id;
        showBar(designDoc());
        // The step's body with it, so Properties shows this step's sizes, not the last one's (private bug-reports #68).
        // A tool open takes its own picks, and a step with no body of its own leaves what is selected.
        const body = bodyReference(bodyIdOf(id));
        const itsBody = lastScene?.bodies.some((b) => b.body === body.id) === true;
        if (mode.kind !== "none" || extruding || clicksTaken() || !itsBody) return;
        // A second click puts the step's ⋯ away and lets its body go with it.
        if (picked === id) {
          // A face or edge already picked on this body stays: Properties shows the body's sizes for it too.
          const on = pickedBodies(selection.items, lastScene);
          if (on.length === 1 && on[0] === body.id) return;
          stepBody = body.id;
          pressPick(press.selectOnly(body));
        } else if (onlyStepBody()) pressPick(press.selectNone());
      },
      onMenu: (id, at) => openMenu(id, at),
      // 25a3: a double-click opens the item: Edit Sketch, or Edit feature.
      onOpen: (id) => void press.openItem(id),
      // 24f5: the playback buttons, the marker dragged and a tap between items, each one undo step.
      editing: editingId(),
      // Live previews batch 4: the drop a drag would make, built on the helper kernel and drawn while dragging.
      onDragPreview: (a) => previewBarDrop(a),
      // A refusal goes to the error line and back to the bar, which shows it beside itself (timeline hunt, finding 4).
      onAction: (a) => {
        if (a.kind === "menu") return;
        // In its turn (SL #819 B-2), on the design the presses before it left; a refusal is then drawn beside the bar.
        // A dimension typed and not entered is taken first (`typedFirst`): the sketch a dragged item closes dropped it.
        if (!presses.clear() || dimensionTyped() !== null || dimensionRefused() !== null) return void press.barAction(a);
        let refused: string | undefined;
        presses.press(() => void (refused = barAction(a)));
        return refused;
      },
    });
  }

  /**
   * The bar's items and the browser's Timeline rows red for every failed
   * item (24f3), greyed for every item after the marker (24f5), and from 26e
   * greyed for every item built on a suppressed one (Q3), its title saying
   * which. Rows with a warning are `showKept`'s.
   */
  function showFailed(doc: DesignDocument) {
    showBar(doc);
    const { items } = timelineBarItems(doc, failedNow);
    const failed = new Set(items.filter((i) => i.failed).map((i) => i.id));
    const rolledBack = new Set(items.filter((i) => i.rolledBack).map((i) => i.id));
    const greyed = new Map(items.flatMap((i) => (i.greyed === null ? [] : [[i.id, i.greyed] as const])));
    for (const row of ctx.browser.querySelectorAll<HTMLElement>('[data-node="timeline"] .tree-row')) {
      const id = row.dataset.node!;
      const red = failed.has(id);
      const grey = rolledBack.has(id);
      const by = greyed.get(id);
      row.classList.toggle("timeline-menu", red || grey || by !== undefined);
      row.classList.toggle("timeline-menu-failed", red);
      row.classList.toggle("timeline-menu-rolled-back", grey);
      row.classList.toggle("timeline-menu-greyed", by !== undefined);
      if (by !== undefined) row.title = `Off while ${by} is turned off`;
      else if (row.title.startsWith("Off while ")) row.title = row.dataset.tip ?? "";
      markFailedRow(row, red, reasonsNow.get(id));
      retryOn(row, slowNow.has(id) || stoppedNow.has(id), retry);
    }
    showTimes();
    panel.showFailedItems(failed.size > 0);
    // A step that breaks is said once, not only drawn red (bug-reports #52): when a rebuild adds it, with why.
    const broken = items.flatMap((i) => (i.failed ? [failedWords(i.label.replace(/^\d+\. /, ""), reasonsNow.get(i.id))] : []));
    if (!shown) return; // another workspace is on screen: said once Design is back
    const added = broken.filter((w) => !brokenSaid.has(w));
    brokenSaid = new Set(broken);
    if (added.length > 0) say(added.join(" "));
  }
  /** The failed steps already said (`showFailed`). */
  let brokenSaid: ReadonlySet<string> = new Set();
  /** The build times on the Browser's Timeline rows and folder, always or only on hover as Settings says. */
  function showTimes() {
    showBuildTimes(ctx.browser, (id) => buildTimes.ms(id), rebuiltMs, buildTimesShown(ctx.browser.ownerDocument));
  }
  // Settings' Show build times changes what the page wears: drawn again at once.
  const timesWatch = new (ctx.browser.ownerDocument.defaultView?.MutationObserver ?? MutationObserver)(() => showTimes());
  timesWatch.observe(ctx.browser.ownerDocument.documentElement, { attributes: true, attributeFilter: ["data-build-times"] });

  /** The timeline item of a browser row with a menu: "sketches/<id>" or an item's id. */
  /** The item a row stands for (browser.ts rowItem), or "" for none. */
  const itemOfRow = (node: string) => rowItem(node, designDoc(), failedNow) ?? "";
  /** A row's menu (24e4 for sketches, 24f3 for every timeline item, U0a for bodies: their feature's). */
  function openRowMenu(node: string, at: { x: number; y: number }) {
    openMenu(itemOfRow(node), at, node.startsWith("body-") ? node : undefined);
  }

  /**
   * Show only this body, or Show all bodies (quick wins, Ben 2026-11-04), from Body row `row`'s menu or the view's:
   * only eyes change, one undo step ("Show only Body 2", "Show all bodies"); nothing is recorded when nothing changes.
   */
  function showFrom(action: "show-only" | "show-all", row: string) {
    const doc = designDoc();
    const r = bodyRows(doc, failedNow).find((x) => x.id === row);
    if (!r) return;
    try {
      const next = action === "show-only" ? showOnlyBody(doc, r.body, failedNow) : showAllBodies(doc, failedNow);
      if (next !== doc) void update(action === "show-only" ? TIMELINE_STEPS.showOnly(r.label) : TIMELINE_STEPS.showAll, undefined, next);
    } catch (err) {
      panel.showError(err instanceof Error ? err.message : String(err));
    }
  }

  /** A playback button, a marker drop or an item dropped on the bar, carried out: a refusal's words, or undefined. */
  function barAction(a: Exclude<BarAction, { kind: "menu" }>): string | undefined {
    let refused: string | undefined;
    try {
      chooseBarAction({ ...menuHost, refuse: (message) => (menuHost.refuse(message), (refused = message)) }, a, editingId());
    } catch (err) {
      panel.showError(err instanceof Error ? err.message : String(err));
    }
    return refused;
  }
  /** Entry `action` of item `id`'s menu, chosen; a Delete with `many`, the items of every body selected, deletes them all. */
  function menuEntry(id: string, action: MenuEntry["action"], many: readonly string[] | null = null): Promise<void> {
    if (action === "delete" && many !== null) return deleteBodies(selectedBodies(selection.items).length, many);
    return chooseEntry(menuHost, id, action, editingId()).catch((err) => panel.showError(err instanceof Error ? err.message : String(err)));
  }

  /** Entry `action` pressed. Rename opens its box at once, since it only asks for a name (its Save waits its turn); the others wait theirs. */
  const entryPressed = (id: string, action: MenuEntry["action"], many: readonly string[] | null) => void (action === "rename" ? menuEntry(id, action, many) : press.menuEntry(id, action, many));

  /** A double-click on item `id` (25a3): its menu's Edit Sketch or Edit feature, refused with the menu's words when that is off. */
  function openItem(id: string) {
    const doc = designDoc();
    if (!doc.timeline.features.some((f) => f.id === id)) return;
    return menuEntry(id, openAction(doc, id));
  }

  /**
   * Cancel in a tool's panel: straight after its OK it calls that OK off (SL #706: nothing waits for it, and its answer
   * finds the panel shut); with presses since still in line it stands behind them.
   */
  function cancelTool(tool: ToolName) {
    if (presses.callOff() || presses.waiting() === 0) return LEAVE[tool]();
    press.leave(tool);
  }

  /** Ben 2026-11-11 (#507): with Combine switched off, a Combine already in the file builds but can't be edited: Edit is greyed out, saying why. */
  function switchedOff(id: string, e: MenuEntry): MenuEntry {
    const item = designDoc().timeline.features.find((f) => f.id === id);
    if (item === undefined) return e;
    return e.action === "edit" && isCombineItem(item) && !combineShown() ? { ...e, off: COMBINE_OFF } : e.action === "edit" && isChamferItem(item) && !chamferShown() ? { ...e, off: CHAMFER_OFF } : e.action === "edit" && isPatternItem(item) && !patternShown() ? { ...e, off: PATTERN_OFF } : e.action === "edit" && isShellItem(item) && !shellShown() ? { ...e, off: SHELL_OFF } : e;
  }

  /** Item `id`'s menu (timeline-menu.ts): Go back to this step, Turn off or on, Delete; an entry that is off says why. */
  function openMenu(id: string, at: { x: number; y: number }, row?: string) {
    const doc = designDoc();
    const item = doc.timeline.features.find((f) => f.id === id);
    if (!item) return;
    const editing = editingId();
    // A Body row's menu starts with Show only this body and Show all bodies (its eye is the row's Hide).
    const shows = row === undefined ? [] : showEntries(doc, row, failedNow).map((e) => ({ ...e, run: () => void press.showFrom(e.action as "show-only" | "show-all", row) }));
    // A Body row's Delete with it among two or more bodies selected deletes them all, asked once (many-bodies.ts).
    const many = row === undefined ? null : deleteManyTarget(doc, selection.items, id, failedNow);
    const entries = [...shows, ...menuEntries(doc, id, editing).map((e) => switchedOff(id, e)).map((e) => ({ ...e, run: () => entryPressed(id, e.action, e.off === null ? many : null) }))];
    menuAt = at;
    deleting.menu(itemName(item), at, entries);
  }

  /** Whether an open tool takes the view's clicks and holds for its own picks, so no menu opens over it and Delete is not the body's (Measure and Construct were left out: a slow tap opened the body's menu, C1-2). */
  const clicksTaken = () => [moveBox, combineBox, chamferBox, patternBox, shellBox, copyBox, measureBox, constructBox].some((b) => b.shown);

  /**
   * The menu on a body in the view (missing basics, Ben 2026-11-04): a right-click or a held finger on a body's face
   * or edge selects it, as a click does (unless it is selected already, so a Shift-picked set stays), and opens its
   * menu of body jobs (view-menu.ts). Nothing opens on empty space, while a sketch is being placed or edited, in
   * Extrude or in a Move (their clicks pick other things), or with a box or menu already open.
   */
  function openViewMenu(pick: Parameters<NonNullable<SharedViewport["onMenu"]>>[0], at: { x: number; y: number }): boolean {
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    if (!doc || mode.kind !== "none" || extruding || clicksTaken() || deleting.open !== null) return false;
    const target = viewMenuTarget(doc, lastScene, pick, failedNow);
    const item = doc.timeline.features.find((f) => f.id === target?.feature);
    if (!target || !item) return false;
    const selected = selection.items.some((r) => r.kind === target.item.kind && r.id === target.item.id);
    if (!selected) pressPick(press.selectOnly(target.item));
    // Its Delete with two or more bodies selected deletes them all, asked once (many-bodies.ts); its Hide hides them all (toggleHidden).
    const many = deleteManyTarget(doc, selected ? selection.items : [target.item], target.feature, failedNow);
    // Each job goes in as its toolbar button's press does, on the bodies selected; one on the face has the face alone picked first.
    const spot = target.item.kind === "face" ? sketchSpot(pick, lastScene) : null;
    const made = spot?.kind === "face" ? faceProfile(doc, lastScene, pick.face!) : null;
    const jobs: Record<BodyJob, () => unknown> = {
      "sketch-face": () => spot?.kind === "face" && press.sketchOnFace(spot),
      "extrude-face": () => (pressPick(press.selectOnly(target.item)), press.startExtrude()),
      move: () => press.startMove(),
      duplicate: () => press.duplicate(),
      colour: () => press.showColours(),
      hide: () => press.toggleHidden(target.row),
      "show-only": () => press.showFrom("show-only", target.row),
      "show-all": () => press.showFrom("show-all", target.row),
    };
    const entries = viewMenuEntries(doc, target.feature, target.row, { sketch: spot?.kind === "face", extrude: made !== null && !("refused" in made) }, failedNow, (e) => switchedOff(target.feature, e)).map((e) => ({
      ...e,
      run: () => void (e.action in jobs ? jobs[e.action as BodyJob]() : entryPressed(target.feature, e.action as MenuEntry["action"], many)),
    }));
    menuAt = at;
    deleting.menu(itemName(item), at, entries);
    return true;
  }

  /**
   * Delete or Backspace with no sketch open (round 2 hunt E5): asks to delete
   * the item of the timeline row or bar item that has focus, else the item
   * whose body everything selected lies on (`deleteKeyTarget`), as the row
   * menu's Delete does: the are-you-sure box when something is built from
   * it, one undo step. Not while a panel or box is open, and nothing (the
   * key does what it would) when there is no one item to ask about.
   */
  function deleteKey(focus = deleteFocus()): boolean {
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    if (!doc || extruding || clicksTaken() || deleting.open !== null) return false;
    // A row that takes no click any more by this key's turn (its body hidden meanwhile) was not there to press Delete on.
    if (focus !== null && "row" in focus && !rowPressable(focus.node)) focus = null;
    // Two or more bodies selected, and the focus on none of anything else: one Delete of them all, asked once (many-bodies.ts).
    const items = deleteManyTarget(doc, selection.items, focus === null ? undefined : "item" in focus ? focus.item : rowItem(focus.node, doc, failedNow), failedNow);
    if (items !== null) return deleteBodies(selectedBodies(selection.items).length, items), true;
    const target = deleteKeyTarget(doc, lastScene, selection.items, focus, failedNow);
    if (target === null) return false;
    void menuEntry(target, "delete");
    return true;
  }
  const rowPressable = (node: string) => [...ctx.browser.querySelectorAll<HTMLElement>("button[data-node], details[data-node]")].some((b) => b.dataset.node === node);
  /** The timeline row or bar item with the focus, which Delete is for; read as the key is pressed. */
  function deleteFocus(): { item: string } | { node: string; row?: true } | null {
    const on = ctx.browser.ownerDocument.activeElement;
    const barItem = on?.closest<HTMLElement>("[data-item]") ?? null;
    const row = on && ctx.browser.contains(on) ? on.closest<HTMLElement>("[data-node], [data-more]") : null;
    return barItem?.dataset.item !== undefined ? { item: barItem.dataset.item } : row ? (row.dataset.node !== undefined ? { node: row.dataset.node, row: true } : { node: row.dataset.more! }) : null;
  }

  /**
   * Deletes `items`, the items of `count` selected bodies (many-bodies.ts), as one undo step "Delete 3 bodies", after
   * one question with the count, as the row menu's Delete does for one: planned on the bodies drawn (kept shapes
   * settled), held in the undo history meanwhile, and nothing recorded when the design changed while it was asked.
   */
  function deleteBodies(count: number, items: readonly string[]): Promise<void> {
    const before = designDoc();
    const planned = (async () => {
      const next = await settleKept(kernel, before, deleteItems(before, items), bodies);
      if (designDoc() !== before) return menuHost.refuse(DELETE_CHANGED);
      menuHost.ask(deleteBodiesQuestion(before, count, items), () => {
        if (designDoc() !== before) return menuHost.refuse(DELETE_CHANGED);
        menuHost.record(TIMELINE_STEPS.delete(bodiesName(count, "")), next);
      });
    })();
    return menuHost.hold!(planned).catch((err) => panel.showError(err instanceof Error ? err.message : String(err)));
  }

  /** Resolves once no saved shapes show in the view (`data-saved-shapes`, viewer.ts showSavedShapes): at once when none do. */
  function savedShapesGone(): Promise<void> {
    const el = viewport.element;
    if (el.dataset.savedShapes === undefined) return Promise.resolve();
    return new Promise((done) => {
      const watch = new MutationObserver(() => {
        if (el.dataset.savedShapes !== undefined) return;
        watch.disconnect();
        done();
      });
      watch.observe(el, { attributes: true, attributeFilter: ["data-saved-shapes"] });
    });
  }
  /**
   * File > Save picture (PNG) (quick wins, Ben 2026-11-04): the view as it is
   * on screen, without the view cube, saved under the project's name (the
   * browser's save picker, or the name box), as Export STL saves.
   */
  async function savePicture() {
    try {
      if (!viewport.picture) throw new Error("This browser couldn't make a picture of the view.");
      // Taken once an opened package's saved shapes (grey, its mesh cache) have given way to the design's own solids:
      // taken at once, the picture was of the cache, with nothing in it to say so (app-wide hunt 2026-12-22, A3-3). The
      // wait comes after the save picker, which needs the press.
      const bytes = async () => {
        await savedShapesGone();
        const picture = await viewport.picture?.();
        if (!picture) throw new Error("This browser couldn't make a picture of the view.");
        return picture;
      };
      const r = await saveFile(ctx.toolbar.ownerDocument, { suggestedName: ctx.project.name || "Untitled", kind: PNG_KIND, bytes });
      if (r.status === "failed") throw new Error(r.message);
    } catch (err) {
      panel.showError(err instanceof Error ? err.message : String(err));
    }
  }

  /**
   * How a menu choice reaches the project: the document recorded as one
   * undo step (out of any sketch or Extrude panel first, the panel showing
   * the part the edit leaves), the delete box asking first (24e4), and a
   * refusal shown as the part's error line.
   */
  const menuHost: MenuHost = {
    kernel,
    bodies,
    current: () => designDoc(),
    record(step, next) {
      leaveExtrude();
      leaveEdit();
      sayJustSuppressed(designDoc(), next);
      leaveMove();
      leaveCombine();
      if (mode.kind !== "none") leaveSketch(false); // update() below shows the new design
      // The part the panel shows may now be another feature (the last body that still builds), or none (24f4):
      // then the boxes stay, and a size typed adds a preset of the shape shown. After an extrude of a sketch, that is a
      // new box at a fresh design's sizes: the boxes held its distance as a height and older numbers (hunt 26g).
      const part = partOf(next);
      if (part) {
        shape = part.shape;
        for (const [i, key] of SIZE_KEYS.entries()) if (part.sizes[key] !== undefined) putSize(i, String(part.sizes[key]));
        boxesPart = partFeature(next)!.id;
      } else if (shape === "sketch-extrude") {
        shape = "box";
        inputs.forEach((_, i) => putSize(i, DEFAULT_SIZES[SIZE_KEYS[i]]));
        boxesPart = null;
      } else boxesPart = null;
      void update(step, undefined, next);
    },
    ask: (q, go) => (showGoing(q.goes), deleting.ask(q, () => void presses.press(go), () => showGoing(null))),
    hold: (work) => holdAsked(work), // a delete the kernel still plans, held like an OK it still checks (#537)
    refuse: (message) => panel.showError(message),
    edit: (id) => openEdit(id),
    editSketch: (id) => openSketch(id),
    newFace: (id) => startSketch(id),
    rename: (id) => showRename(id),
  };
  /** Rename's box last opened, and whether a press stood in line then, which may put this Design away under it. */
  let renamed: (Omit<KeptRename, "typed"> & { behind: boolean }) | null = null;
  /** Rename's box for item `id`; `kept`: as it stood on the Design before this one, unless the item is gone or another now. */
  function showRename(id: string, kept?: KeptRename) {
    const item = designDoc().timeline.features.find((f) => f.id === id);
    if (!item || (kept && itemName(item) !== kept.name)) return;
    renamed = { id, name: itemName(item), at: kept?.at ?? menuAt, behind: !presses.clear() };
    renaming.show(renamed.name, renamed.at, (typed) => renamePressed(id, typed), kept?.typed);
  }

  /** Rename's box saved: refused there with its words, else in its turn. */
  function renamePressed(id: string, typed: string): string | null {
    const refused = renameEntry({ current: () => designDoc(), record: () => {} }, id, typed);
    if (refused === null) press.rename(id, typed);
    return refused;
  }

  /** Shows a document the project now holds and builds its part: the browser, sketches, selection, then the body or the reason it failed. */
  /** The design last shown and built: a sketch left after edits to it differs, and is rebuilt (25a3). */
  let shownDoc: DesignDocument | null = null;
  /** The design the line after a Combine's OK speaks of (`sayCombineDone`), null while it is not shown. */
  let combineDoneFor: DesignDocument | null = null;
  /** Counts show() calls: one overtaken while its settle waited on the kernel draws nothing (app hunt 2026-11-04). */
  let showing = 0;
  /** Set once unmounted: a show() still waiting on the kernel then draws nothing. */
  let putAway = false;
  /**
   * `work`, something the person asked for that records once the kernel has answered (an OK it checks, a delete it
   * plans), held in the history so that an Undo or Redo pressed meanwhile waits for it. When it ends with nothing
   * recorded (refused, cancelled, a question left open) the presses that waited are called off: they were for this,
   * and carried out they took back the step before (Undo hunt 2026-11-12, #622).
   */
  function holdAsked<T>(work: Promise<T>): Promise<T> {
    const before = ctx.history.present();
    const told = () => {
      // Called off by Cancel or Escape: an Undo pressed since then is for what stands now.
      if (!putAway && ctx.history.present() === before && !presses.calledOff(held)) ctx.history.callOff();
    };
    const held: Promise<T> = work.finally(told);
    return ctx.history.hold(held, true); // nothing recorded yet: leaving now asks first (SL #708 item 1)
  }
  async function show(doc: DesignDocument, kind: PartKind) {
    if (combineDoneFor !== null && doc !== combineDoneFor) sayCombineDone(null); // Undo, Redo or any later step: the Combine's line no longer holds (SL #820 D-8)
    shownDoc = doc;
    const n = ++showing;
    const view = viewport.element;
    rebuildsOn.set(view, (rebuildsOn.get(view) ?? 0) + 1);
    view.dataset.rebuilding = "true";
    viewport.setQuiet?.(true); // its frames drawn only when something moves until the rebuild ends (quiet-frames.ts)
    showsRunning++;
    try {
      // The bar and the browser show `doc` at once, before the kernel settles it (a slow kernel: a phone, a big design):
      // a second drag on a bar still showing the last design would land elsewhere than its line showed (hunt2 C1).
      // showBuilt draws them again for the settled design.
      drawBrowser(doc);
      showFailed(doc);
      const next = await settled(doc);
      // A newer show() started while the kernel settled this one: it draws the newer design (an older ask answered
      // later must not show over it). Put away meanwhile (an Undo that unmounted this Design), the bar and browser
      // belong to the Design mounted in its place: this one draws nothing more.
      if (n !== showing || putAway) return;
      await showBuilt(next, kind);
    } finally {
      const left = rebuildsOn.get(view)! - 1;
      rebuildsOn.set(view, left);
      view.dataset.rebuilding = String(left > 0);
      viewport.setQuiet?.(left > 0);
      if (--showsRunning === 0) for (const done of showsDone.splice(0)) done();
    }
  }
  /**
   * The design before the first edit recorded since the last settle (26g),
   * or null: an edit made outside a sketch (Edit feature, a shape or size
   * from the panel or the assistant, the timeline's verbs) can lose a face
   * sketch's face, find it again or move it, so the edit is settled as the
   * naming harness settles Design after every edit (`settleKept`): a sketch
   * whose face goes holds where it last was (Fusion's last place, not where
   * it was first drawn), one found again holds nothing, pinned points follow.
   * Sketch clicks and deletes settle themselves before they are recorded.
   */
  let unsettled: DesignDocument | null = null;
  /**
   * `doc`, the design just recorded, settled against `unsettled` and taken
   * into the edit's own undo step (the typing in a box still one step), or
   * `doc` itself: when nothing is unsettled, when it has no sketch on a face or following a body
   * and asks no extrude for another outline (`keptUnsettled`; nothing else
   * a non-sketch edit changes is settled), or when the design
   * changed again while the kernel looked (the next edit settles from the
   * same `unsettled`).
   */
  async function settled(doc: DesignDocument): Promise<DesignDocument> {
    const from = unsettled;
    if (from === null || ctx.history.restoring()) return doc;
    // A sketch on a face, or one with points pinned to edges or edges projected (hunt A, 2026-11-04: a followed point
    // can lose an origin sketch, whose extrude then keeps its last shape); or an extrude given another region by Edit
    // feature, which forgets the shape kept for the old one (timeline hunt 2026-11-11).
    if (!doc.timeline.features.some((f) => placedOnBodies(doc, f)) && !keptUnsettled(from, doc)) {
      unsettled = null;
      return doc;
    }
    // Held in the history until the kernel has answered and the step is settled (#537): Undo, Redo or a jump pressed
    // meanwhile waits (main.ts), so it never puts back a step still as first recorded. Let go however it ends (taken
    // in, failed, timed out, the design replaced or Design put away).
    const kept = settledBy(from, doc, ctx.history.present());
    void ctx.history.hold(kept).catch(() => {}); // `show` hears how it ended
    return kept;
  }
  /**
   * `settled`'s work on the kernel: `doc` settled from `from` and taken into its undo step `step`, or `doc` itself.
   * When another action was recorded on top meanwhile (an eye, Insert, Rename, an OK, a size typed, an AI accept: #624,
   * #622), the settled design is still written into `doc`'s own step (`History.amendStep`), so Undo, Redo and a history
   * jump land on it settled; the steps on top settle from the same `unsettled`, since they were made on `doc`.
   */
  async function settledBy(from: DesignDocument, doc: DesignDocument, step: HistoryStep): Promise<DesignDocument> {
    const drawing = showing;
    let next: DesignDocument;
    try {
      next = await settleKept(kernel, from, doc, bodies);
    } catch {
      return doc; // the rebuild says what failed
    }
    if (ctx.history.restoring()) return doc;
    if (designDoc() !== doc) {
      if (next !== doc) ctx.history.amendStep(step, (snapshot) => withWorkspaceDocument(snapshot, "design", doc, next));
      return doc;
    }
    unsettled = null;
    if (next !== doc) {
      takeIn(doc, next);
      // A later draw of the same design (the kernel stopped and it was built again) began before it was settled: a
      // sketch that lost its face stayed where it was drawn first (private bug-reports #73).
      if (showing !== drawing) void show(next, shape);
    }
    return next;
  }
  /**
   * `next`, `doc` settled or with its pinned points followed, taken in as
   * the design in `doc`'s own undo step: it follows from that step, so the
   * typing in a box stays one step.
   */
  function takeIn(doc: DesignDocument, next: DesignDocument) {
    ctx.project.workspaces.design = next;
    if (saved?.doc === doc) saved = { ...saved, doc: next };
    if (shownDoc === doc) shownDoc = next;
    if (builtFor === doc) {
      builtFor = next;
      noteRebuild(next, failedNow);
      noteShown(next, shownNow);
    }
    if (lastSceneFor === doc) lastSceneFor = next;
    ctx.history.amend(true);
  }
  async function showBuilt(doc: DesignDocument, kind: PartKind) {
    const [seenRestarts, seenShowing] = [restarts, showing];
    // The item the Edit feature panel is open on was deleted (the bar, Undo in another way): the panel goes with it.
    if (editBox.editing !== null && !doc.timeline.features.some((f) => f.id === editBox.editing)) leaveEdit();
    // So does the Move panel's Move (35e2b).
    if (moveBox.editing !== null && !doc.timeline.features.some((f) => f.id === moveBox.editing)) leaveMove();
    // And the Combine panel's Combine (35f1c).
    if (combineBox.editing !== null && !doc.timeline.features.some((f) => f.id === combineBox.editing)) leaveCombine();
    // And the Chamfer panel's Chamfer (44a-app3).
    if (chamferBox.editing !== null && !doc.timeline.features.some((f) => f.id === chamferBox.editing)) leaveChamfer();
    // And the Pattern panel's Pattern (61c).
    if (patternBox.editing !== null && !doc.timeline.features.some((f) => f.id === patternBox.editing)) leavePattern();
    // And the Shell panel's Shell (35h2c-app2).
    if (shellBox.editing !== null && !doc.timeline.features.some((f) => f.id === shellBox.editing)) leaveShell();
    drawBrowser(doc);
    showOrigin(doc);
    showStart();
    if (solidFor !== undefined && doc !== solidFor) {
      solidCard.hide();
      ctx.viewport.clearOverlay(SOLID_OVERLAY);
      solidFor = undefined;
    }
    showFailed(doc);
    showKept();
    drawSketches();
    showSelection();
    markStale();
    try {
      const { current, value } = await build(doc);
      if (!current) return;
      // Points pinned to a face's edges (26f) where this rebuild found them, taken into the edit's own undo step (the
      // typing in a box still one step): drawn there, and held there should their edge go. An edit's settling has
      // followed them already, so this takes in a file opened with its points elsewhere (or an edit whose settling
      // failed). Not while an undo or redo is putting a snapshot back (it was taken in when that step was made), nor
      // once the design has changed again.
      // Off screen too: a Combine's new piece has no number until then, so a file made meanwhile was without it (private bug-reports #107).
      const taken = !putAway && value.followed !== doc && designDoc() === doc && !ctx.history.restoring() && !fromOutside.has(doc);
      if (taken) takeIn(doc, value.followed);
      if (!shown) return void (missed = true);
      missed = false;
      const { scene, failure } = value;
      // The app's own rebuild has the bodies now: a sketch's live ones (batch 4b) give way, asked again if still ahead.
      sketchLive = null;
      sketchLiveAsked = null;
      // The rows were drawn before the rebuild said what failed: a failed item has no Body row. Nor had a Combine's new
      // piece its number then (numberPieces, in what was just taken in): 35f4, Fusion check F2's Body 3 had no row.
      if (taken || !sameIds(rowsFailed, failedNow)) drawBrowser(taken ? value.followed : doc);
      warningsNow = value.warnings;
      showKept();
      // The bar from the design taken in too: a Move that took in a new piece (SL #583 item 2) counts it in its words, as
      // the file and the reopened design do (SL #641 item 3: "Move Box 1" stayed until something drew the bar again).
      showFailed(taken ? value.followed : doc);
      // Built from the current inputs: the feature and the numbers are fresh. A failed part is not (its numbers stay, marked).
      if (failure === undefined) {
        for (const f of doc.timeline.features) ctx.graph.markFresh(f.id);
        ctx.graph.markFresh(PART_VIEW);
      }
      markStale(failure !== undefined);
      showBodies(scene); // Edit feature offering regions leaves the edited body out (48d4, bodyMesh)
      // 36d: where a refused Combine would touch itself or be too thin, pointed at over everything.
      refusalsNow = refusalOverlay(doc.timeline.features, value.results);
      showRefusals();
      // A sketch on a face is drawn where this rebuild placed it (26c).
      drawSketches();
      const empty = scene.bodies.length === 0;
      // A different shape is a new part: frame it (not when Undo or Redo put
      // it back: the camera stays unless the body no longer fits). With no
      // body (24f4) the camera stays where it is, for the body's return; so
      // it does while the part fails, for its return.
      if (failure === undefined) {
        const newPart = kind !== framedKind && !keepCamera;
        keepCamera = false;
        // A design put in place from outside (live design) never moves the camera: the person looks where they chose.
        if (!empty && !fromOutside.has(doc) && (newPart || needsRefit(framed, viewport.bodyFraming()))) {
          // A new part is framed from the home view; a part that outgrew the view keeps the angle the person looks
          // from, as the Fit button does (SL #819 D-10: a person working in Top was spun round).
          framed = newPart || viewport.fitKeepAngle === undefined ? viewport.fit() : viewport.fitKeepAngle();
          viewport.element.dataset.framedRadius = String(framed?.radius); // read by the e2e test
          viewport.element.dataset.fits = String(++fits);
        }
        if (!empty) framedKind = kind;
      }
      panel.showError(failure ?? "");
      // Faces and edges the edit took off the body leave the selection, with a
      // note (17e); so do ones whose name now names two (25a4: never a guess);
      // the rest follow their names, however the kernel numbers them now.
      const outlines = [...doc.profiles.map((p) => p.id), ...doc.sketches.flatMap((s) => (s.curves.length > 0 ? [s.id] : []))];
      // A step's body no longer built (suppressed, rolled back) is let go, so the panel shows the part again rather than a dash.
      const chosen = onlyStepBody() && !scene.bodies.some((b) => b.body === stepBody) ? [] : selection.items;
      const { kept, dropped, shared, followed } = survivors(chosen, scene, outlines, (id) => doc.timeline.features.some((f) => f.id === id), (b) => bodyHidden(doc, b));
      lastScene = scene;
      lastSceneFor = taken ? value.followed : doc;
      measureBox.rebuilt(); // the bodies picked may have changed
      constructBox.rebuilt(); // so may Construct's
      if (buildAreaOn) showOrigin(doc);
      showPrintCheck();
      // A snap's "from" was read off the bodies as they were: picked again on these (35e2d).
      if (snapping) (snapping.from = null), showMoveHint();
      // A new Move's preview drawn again on the bodies as now built (a body it picked that no longer shows is let go); an edited one's too (35e2c).
      if (picksBodies()) pickBodies();
      else if (moveBox.shown) previewMove();
      if (chamferBox.shown) syncChamferPicks(); // the edges picked, found again on the bodies as now built
      if (patternBox.shown && patternBox.editing !== null) void refreshPatternPreview(); // an edited Pattern's preview drawn on the bodies as now built (a new one's comes through pickBodies)
      if (shellBox.shown) syncShellPicks(); // the faces picked, found again on the bodies as now built
      if (combineBox.shown && combineBox.editing !== null) drawCombineGhost(); // an edited Combine's result worked out again on the design as now built (a new one's comes through pickBodies)
      factsButton.disabled = inspecting.none() !== null;
      greyExplode(); // on, it can always be turned off
      if (mode.kind === "pick") {
        // The design changed under a new face being picked (another person's edit): asked afresh, or let go with its sketch.
        const again = newFace();
        if (again === null || again.doc === designDoc()) offerPlanes(); // the faces offered are this scene's
        else if (designDoc().timeline.features.some((f) => f.id === again.id)) startSketch(again.id);
        else leaveSketch();
      }
      // Extrude opened before this build landed (a slow kernel, a file just opened, an Undo) offered the faces of the scene
      // before it, or none: they are offered again from this one, so a face is never missing or where the body was.
      if (extruding && designDoc() === doc) void offerProfiles(doc, [...extruding.usable]);
      const part = partFeature(doc);
      partShown = scene.bodies.find((b) => b.feature === part?.id) ?? (failure === undefined ? null : partShown);
      note = [droppedNote(dropped, shared, selectedSketches), followedNote(followed)].filter((x) => x !== "").join(" ");
      if (kept.length < selection.items.length) {
        settling = true;
        selection.set(kept);
        settling = false;
      }
      panel.showSelectionNote(note);
      showSelection();
      if (failure === undefined) viewport.element.dataset.shape = empty ? "none" : kind; // read by the e2e test: what is on screen
    } catch (e) {
      // The kernel restarted under this build (a call that took too long) and the build after it is already on its way
      // (a newer show, or the heal's next round): its error ("body 9 is not in this cache") is the old kernel's, so it
      // is not shown for the 2 s until that build draws (app hunt A8-3). A heal out of rounds still shows its failure.
      if (restarts !== seenRestarts && (showing !== seenShowing || (healing && again && heals < HEALS))) return;
      if (!shown) return void (missed = true);
      missed = false;
      warningsNow = [];
      if (designDoc() === doc && !sameIds(rowsFailed, failedNow)) drawBrowser(doc);
      showKept();
      if (designDoc() === doc) showFailed(doc);
      panel.showError(e instanceof Error ? e.message : String(e));
      markStale(true);
    }
  }

  // The sketch tool (step 21c, docs/document-model.md section 3).
  /** While editing: the tool, the grid, where the pointer landed (snapped) and why, with the pixel size it was snapped at. */
  type Mode = { kind: "none" } | { kind: "pick"; again?: NewFace } | { kind: "edit"; tool: SketchTool; grid: number; pointer: SketchXY | null; snap: Snap | null; pixel?: number };
  /** Pick a new face (bug-reports #44 item 2, sketch-replane.ts): the sketch, the places there for it in design `doc` (null while they are found), and the design with it on the one picked. */
  type NewFace = { id: string; doc: DesignDocument; places: ReadonlyMap<string, SketchPlace> | null; staged: DesignDocument | null };
  let mode: Mode = { kind: "none" };
  const newFace = (): NewFace | null => (mode.kind === "pick" ? (mode.again ?? null) : null);
  const sketchPanelBox = sketchPanel(ctx.properties, {
    pickPlane: (id) => void press.pickPlane(id),
    placed: () => void press.placeSketch(),
    pickConstruct: (item) => void press.pickConstruct(item),
    cancel: () => void press.leaveSketch(),
    grid: (typed) => void press.setGrid(typed),
    shapeSnap: (on) => void press.setSnapOn(on),
    gridSnap: (on) => void press.setGridSnap(on),
    extrude: () => void press.startExtrude(),
    gap: () => void (mode.kind === "edit" && lookAtGap(mode.tool.sketch)),
  });
  /**
   * Why the last click or press did nothing, also shown by the pointer
   * (`hint`) while sketching: on a phone the panel is in the Properties
   * sheet, closed while drawing, so a refused click said nothing at all
   * (beginner play-test 2026-10-28). Empty when there is nothing to say.
   */
  let sketchNote = "";
  const sketchBox: typeof sketchPanelBox = {
    ...sketchPanelBox,
    showError(message) {
      sketchPanelBox.showError(message);
      if (message === sketchNote) return;
      sketchNote = message;
      if (mode.kind === "edit") drawSketches();
      else showPickNote();
    },
    // A panel shown afresh has no note, and neither has the pointer.
    showPick: (...args) => ((sketchNote = ""), showPickNote(), sketchPanelBox.showPick(...args)),
    showEditing: (...args) => ((sketchNote = ""), sketchPanelBox.showEditing(...args)),
    hide: () => ((sketchNote = ""), sketchPanelBox.hide()),
  };
  /**
   * `run`, a press that leaves the sketch or its tool, once a dimension with its size typed (no Enter yet) has been taken
   * as Enter takes it, its live sketch already showing that size: dropped, the sketch went back to the size before without
   * a word (app-wide hunt 2026-12-22, A1-2). A size the box refuses, or the solver, stops the press and keeps the sketch
   * open with the reason.
   */
  function typedFirst(run: () => unknown): unknown {
    const text = dimensionRefused();
    if (text !== null) return sketchBox.showError(`"${text}" is not a size, so the dimension waits: type it again, or press Escape in its box to leave it out.`);
    if (dimensionTyped() === null) return run();
    placeDimension();
    if (dimensionOpen()) return;
    const then = presses.within(() => (dimensionOpen() ? undefined : run()));
    return ctx.history.hold(clicks.then(then, then));
  }
  /** Why Create sketch refused the face picked, by the pointer too: on a phone the panel's words wait in the shut sheet. */
  function showPickNote() {
    if (mode.kind !== "pick" || sketchNote === "") return hint.hide();
    hint.show(sketchNote, Math.min(screen.x, Math.max(0, viewport.element.clientWidth - 200)), screen.y, true);
  }
  /** The tool whose unfinished shape Extrude or Finish sketch last warned of: pressed again with it unchanged, it goes on (`unfinishedWords`). */
  let warnedUnfinished: SketchTool | null = null;
  /** True when `verb` must wait: the tool has a shape half drawn that it would drop, and this is the first press since. */
  function holdUnfinished(verb: "Extrude" | "Finish Sketch"): boolean {
    if (mode.kind !== "edit") return false;
    if (warnedUnfinished === mode.tool) return false;
    const words = unfinishedWords(mode.tool, verb, Object.keys(locks).length > 0);
    if (words === null) return false;
    warnedUnfinished = mode.tool;
    sketchBox.showError(words);
    return true;
  }
  /** The sketch's own toolbar (SF3b), standing in for the modelling buttons while a sketch is edited; Extrude stays. */
  const sketchBar = sketchToolbar(ctx.toolbar, { tool: (kind) => toolWaits(press.chooseTool(kind)), finish: () => void (press.finishSketch() || (leavingSketch = true)), snap: () => showSnapping(), type: () => typed.start(""), remove: () => void press.deletePicked(), construction: () => void press.constructPicked(), separate: () => void press.toggleSeparate() });
  /** Typed sizes (SF4): what the boxes by the pointer lock, and where the pointer is over the view (px), where they float. */
  let locks: Locks = {};
  let screen = { x: 0, y: 0 };
  /** Where on the edited sketch's plane the pointer was last (the raw point, before snapping): `screen` again after the view changes size. */
  let pointerAt: SketchXY | null = left?.pointer?.at ?? null;
  const typed = typedBoxes(viewport.element, {
    locks: (next) => ((locks = next), scheduleDimensionLive(), drawSketches()),
    enter: () => enterTyped(),
    escape: () => {
      locks = {};
      // Escape in a dimension's box (47e) leaves the dimension: nothing is added or changed.
      if (mode.kind === "edit" && isConstraintTool(mode.tool) && mode.tool.pending) mode.tool = { ...mode.tool, pending: null, changing: undefined };
      scheduleDimensionLive(); // its live sketch put away
      drawSketches();
    },
  });
  // FK2: the fit list under the Diameter box tags the circle a diameter dimension sizes (at once, its own undo step),
  // or each circle the Circle tool draws next. The number stays the design's size.
  const fitList = fitPicker(viewport.element.ownerDocument, (fit) => void press.pickFit(fit));
  typed.under("diameter", fitList.element);
  /** The fit the list shows now: the Circle tool's, or the dimensioned circle's. */
  function fitNow(): Fit | null {
    if (mode.kind !== "edit") return null;
    const tool = mode.tool;
    if (tool.kind === "circle") return tool.fit ?? null;
    if (isConstraintTool(tool) && tool.pending?.kind === "diameter") {
      const circle = tool.pending.circle;
      const c = designDoc().sketches.find((s) => s.id === tool.sketch)?.curves.find((q) => q.id === circle);
      return c?.kind === "circle" ? (c.fit ?? null) : null;
    }
    return null;
  }
  function pickFit(fit: Fit | null) {
    if (mode.kind !== "edit") return;
    const tool = mode.tool;
    if (tool.kind === "circle") {
      const { fit: _old, ...rest } = tool;
      mode.tool = fit ? { ...rest, fit } : rest;
    } else if (isConstraintTool(tool) && tool.pending?.kind === "diameter") {
      const got = setCircleFit(designDoc(), tool.sketch, tool.pending.circle, fit);
      if ("refused" in got) sketchBox.showError(got.refused);
      else if (got.step) applySketchEdit(got.doc, got.step, tool.sketch);
    }
    fitList.set(fitNow());
    drawSketches();
    // Back to the number, so Enter places the circle or the dimension as before.
    viewport.element.ownerDocument.getElementById("typed-diameter")?.focus();
  }
  /** What the next click places, by the pointer ("Specify next point"). */
  const hint = pointerHint(viewport.element);
  /** Empties the boxes: a point placed, the tool changed or ended, the sketch left. */
  function unlock(keepFocus = false) {
    locks = {};
    typed.clear(keepFocus);
  }
  /** Shows the modelling buttons (true) or the sketch's toolbar in their place (false). */
  function modelling(on: boolean) {
    for (const el of ctx.toolbar.querySelectorAll<HTMLElement>("[data-modelling]")) el.hidden = !on;
    for (const el of ctx.toolbar.querySelectorAll<HTMLElement>("[data-sketching]")) el.hidden = on;
    ctx.toolbar.scrollLeft = 0; // a different row of buttons: start from its left end, not where the last one was scrolled to
  }
  const designDoc = () => ctx.project.workspaces.design as DesignDocument;
  /** Counts tool changes (a tool chosen, Escape, the sketch entered again): a click the kernel was still snapping across one is dropped. */
  let toolChanges = 0;
  /** The sketch point being dragged (47d3, onPointDrag), if one is. */
  let pointDrag: PointDrag | null = null;
  /** The edited sketch's points a press can grab, by id, in the order last drawn (editing.grab). */
  let grabbable: string[] = [];
  /** The drag the pointer is pressing now, until it is let go (it may still wait for its turn). */
  let liveDrag: PointDrag | null = null;
  /** Read by the e2e tests: how many drags have ended (recorded or not), and how many steps have been solved. */
  // Counted on from what the view says: an undo mounts Design again, and the tests wait for the count to go up.
  let dragsEnded = Number(viewport.element.dataset.pointDrags ?? 0);
  let dragSolves = Number(viewport.element.dataset.dragSolves ?? 0);

  /** Millimetres a screen pixel on the edited sketch's plane at `at` (its origin when null), from the camera as it is now; undefined when not on screen. */
  function pixelNow(at: SketchXY | null): number | undefined {
    const [x, y] = at ?? [0, 0];
    const a = viewport.sketchScreenPoint([x, y]);
    const b = viewport.sketchScreenPoint([x + 1, y]);
    const c = viewport.sketchScreenPoint([x, y + 1]);
    if (!a || !b || !c) return undefined;
    const across = Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y));
    return across > 0 && Number.isFinite(across) ? 1 / across : undefined;
  }

  /** Whether the shell was last told a shape is half drawn (its Undo button says what it would do). */
  let toldDrawing = false;
  /** Draws every sketch, the edited one with its grid, points and preview; nothing while asleep (wake draws them). */
  function drawSketches() {
    if (drawingBegun() !== toldDrawing) {
      toldDrawing = !toldDrawing;
      queueMicrotask(() => putAway || ctx.toolChanged?.());
    }
    if (!shown) return;
    // A point being dragged (47d3) shows the sketch as its last solved step left it, until it is let go and recorded.
    // A dimension's value being typed (batch 3) shows the sketch as the solver puts it at that value, until Enter or Escape.
    const again = newFace();
    const doc = pointDrag && dragStillFor(pointDrag) ? (pointDrag.landed?.doc ?? pointDrag.doc) : (again?.staged ?? dimensionLiveDoc() ?? (ctx.project.workspaces.design as DesignDocument | undefined));
    if (!doc) return;
    noteSketchLive(doc); // the bodies built from the sketch follow it as drawn (batch 4b)
    // A sketch on the new face picked is drawn there, not where the last rebuild has it.
    const elsewhere = again?.staged ? again.id : null;
    const placed = elsewhere === null ? placedNow : new Map([...placedNow].filter(([id]) => id !== elsewhere));
    const lost = elsewhere === null ? lostSketches() : new Set([...lostSketches()].filter((id) => id !== elsewhere));
    const editing = mode.kind === "edit" ? mode : null;
    // The points a press drags, as drawn (sketch-tool.ts editing.grab): a grab names one by its place here, which a delete landing
    // since may have shifted in the document (47d4 review).
    grabbable = editing?.tool.kind === "select" ? doc.sketches.filter((s) => s.id === editing.tool.sketch).flatMap((s) => ownPoints(s).map((p) => p.id)) : [];
    // With a size typed the preview goes where the locks put it, and the snap marks (which the locks overrule) are left out.
    const locked = Object.keys(locks).length > 0;
    const aim = editing && aimOf(doc, editing.tool, editing.pointer, locks);
    // A typed arc angle goes the pointer's way round however little it went (typed-entry.ts withLocks): the preview from the tool the click will use.
    // Marks and dimension labels are sized in screen pixels at the camera as it is now, never at the pointer's last move: a camera
    // that moved since left them sized for the old view, and the next click jumped a label from under the pointer (47e, Firefox).
    const pixel = editing ? (pixelNow(editing.pointer) ?? editing.pixel) : undefined;
    viewport.showSketches(withSnap(sketchDrawings(doc, editing && { ...editing, pixel, tool: withLocks(editing.tool, locks, editing.pointer), pointer: aim, gridSnap, unit: currentUnit(ctx.properties.ownerDocument) }, placed, lost), locked ? null : (editing?.snap ?? null), editing?.pixel));
    // A dimension's number takes the press only from the tools that use it; to one that draws, it is part of the picture (sketch-labels.css).
    viewport.element.dataset.sketchLabelsTake = String(editing !== null && (editing.tool.kind === "select" || editing.tool.kind === "dimension"));
    const anchor = editing && anchorOf(doc, editing.tool);
    sketchBar.showPicked(editing?.tool.kind === "select" ? stillPicked(doc.sketches.find((s) => s.id === editing.tool.sketch), editing.tool.picked).length : 0);
    sketchBar.showSeparate(editing?.tool.kind === "select" && editing.tool.separate === true);
    if (!editing) return (typed.hide(), sketchBar.showType(false), showPickNote());
    const width = viewport.element.clientWidth;
    sketchBar.showType(typedFields(editing.tool).length > 0);
    // A dimension waiting for its value (47e): its box by its label, starting at the size as drawn.
    const tool = editing.tool;
    const pending = isConstraintTool(tool) && tool.pending ? tool.pending : null;
    const sketch = pending ? doc.sketches.find((s) => s.id === tool.sketch) : undefined;
    const spot = pending && sketch ? dimensionLine(sketch, pending, 10 * (editing.pixel ?? 0.1)) : null;
    const box = (spot && viewport.sketchScreenPoint(spot.label)) || screen;
    const live = pending ? drawnSizes(tool, pending) : anchor && aim ? liveValues(anchor, aim, tool) : {};
    // A dimension's box stays by its label: the next thing is typing, not a tap on a point, and moving it off the points sent it
    // to the view's far corner on almost any small sketch (the solver bug hunt, 2026-11-06).
    fitList.set(fitNow());
    // The fit list tags a circle: a polygon's Diameter box (52c) takes no fit, so the list stays under circles' boxes only.
    typed.under("diameter", tool.kind === "circle" || pending?.kind === "diameter" ? fitList.element : null);
    typed.show(typedFields(tool), live, Math.min(box.x, Math.max(0, width - 200)), box.y, pending ? undefined : viewport.editedScreenPoints());
    // A note shows where the pointer last was even once it has left the view (a finger lifted, the mouse gone to Extrude).
    if (editing.pointer || sketchNote) hint.show(sketchNote || (pointDrag?.landed ? LET_GO : hintOf(editing.tool)), Math.min(screen.x, Math.max(0, width - 200)), screen.y, sketchNote !== "");
    else hint.hide();
  }

  /**
   * Applies a sketch edit to the project: one undo step named `label`
   * (SKETCH_STEPS), the timeline in the graph (a sketch has nothing to
   * build: its outline is asked of the kernel when read), the browser
   * and the drawing. What is built from the sketch is marked out of date
   * and rebuilt when the sketch is left (Finish Sketch, 25a3), as the
   * reference app does: never part way through drawing an outline.
   */
  function applySketchEdit(next: DesignDocument, label: string, sketchId: string) {
    const before = designDoc();
    syncGraph(ctx.graph, next, before, ctx.changeNotes);
    ctx.graph.markFresh(sketchId);
    ctx.project.workspaces.design = next;
    saved = { doc: next, shape, sizes: [...sizeTexts], part: boxesPart };
    ctx.projectChanged(label);
    drawBrowser(next);
    showStart();
    showFailed(next);
    showKept(); // the rows are new: mark them again until the rebuild says otherwise
    markStale();
  }

  /** Create sketch: the origin planes appear at the origin, the flat faces of the bodies on screen light under the pointer (26d), and the panel asks for one. */
  function startSketch(again?: string) {
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind === "edit") leaveSketch();
    leaveExplode(); // a tool works on the bodies where they are
    mode = again === undefined ? { kind: "pick" } : { kind: "pick", again: { id: again, doc: designDoc(), places: null, staged: null } };
    toolsChanged();
    showStart();
    offerPlanes();
    sketchBox.showPick(offeredConstructs(), again && sketchItem(designDoc(), again).provenance.self.label);
    void findPlaces();
  }

  /** The bodies drawn while a plane or face is picked: with a new face picked, the design as its OK leaves it. */
  const pickScene = () => (newFace() === null ? lastScene : (sketchLiveDrawn()?.scene ?? lastScene));

  /** The planes offered and the faces that light under the pointer: for a sketch picking a new face, those there before it. */
  function offerPlanes() {
    const again = newFace();
    const scene = pickScene();
    const { places } = again ?? { places: null };
    const there = (face: number) => again !== null && places !== null && placeUnder(again.doc, again.id, places, { face, shift: false }, scene)?.kind === "face";
    const faces = again === null ? sketchableFaces(scene) : sketchableFaces(scene).filter(there);
    viewport.showPlanes(offeredPlanes(), faces);
    viewport.element.dataset.offeredFaces = String(faces.length); // read by the e2e test
  }

  /** The faces there where the sketch picking a new one comes in the timeline, found on bodies of their own (the app's are the design's at its end). */
  async function findPlaces() {
    const again = newFace();
    if (again === null) return;
    const store = BodyCache.ofItsOwn(kernel);
    try {
      again.places = await placesFor(again.doc, again.id, store, kernel);
    } catch (e) {
      if (newFace() === again) sketchBox.showError(e instanceof Error ? e.message : String(e));
    } finally {
      await store.close();
    }
    if (newFace() === again) offerPlanes();
  }

  /** The sketch drawn on the place picked, with what is built from it as it will be (noteSketchLive); nothing recorded before OK. */
  function stageSketch(place: ReturnType<typeof placeUnder>) {
    const again = newFace();
    if (again === null || place === null) return;
    if (place.kind === "refused") return sketchBox.showError(place.message);
    try {
      again.staged = replanedSketch(again.doc, again.id, place);
    } catch (e) {
      return sketchBox.showError(e instanceof Error ? e.message : String(e));
    }
    sketchBox.showError("");
    sketchBox.showPicked(true);
    drawSketches();
    if (lastScene) showBodies(lastScene);
    offerPlanes();
  }

  /** OK: the sketch on the place picked, one undo step. */
  function placeSketch() {
    const again = newFace();
    if (again === null || again.staged === null || again.doc !== designDoc()) return;
    menuHost.record(TIMELINE_STEPS.newFace(sketchItem(again.doc, again.id).provenance.self.label), again.staged);
  }

  /** The construction planes Create sketch offers as panel buttons (59a3): the same ones as the view's, named as the timeline names them. */
  function offeredConstructs(): { item: string; label: string }[] {
    if (!constructShown()) return [];
    const doc = designDoc();
    return drawnConstructs(doc, null).flatMap((d) => {
      const f = doc.timeline.features.find((g) => g.id === d.item);
      return d.answer.kind === "plane" && f !== undefined ? [{ item: d.item, label: f.provenance.self.label }] : [];
    });
  }

  /**
   * The planes Create sketch offers: the origin's, then (59a3, behind
   * ?construct) every construction plane before the marker that is on and
   * shown, by its name ("construct:feature-7"), drawn round where the
   * construction itself is drawn.
   */
  function offeredPlanes(): OriginPlane[] {
    if (!constructShown()) return originPlanes();
    const doc = designDoc();
    const planes = constructPlanes(drawnConstructs(doc, null));
    return [...originPlanes(), ...planes.map((p) => ({ id: `${CONSTRUCT_REF}${p.id.slice("construct-".length)}`, plane: p.plane, offered: true, centred: true }))];
  }

  /** A construction plane picked (59a3): the new sketch on it (one undo step), looked at straight down; refused in the panel's words. */
  function pickConstruct(item: string) {
    if (mode.kind !== "pick") return;
    const again = newFace();
    if (again !== null) return stageSketch(placeUnder(again.doc, again.id, new Map(), { plane: `${CONSTRUCT_REF}${item}`, face: null, shift: false }, null));
    let made: ReturnType<typeof addConstructSketch>;
    try {
      made = addConstructSketch(designDoc(), item);
    } catch (e) {
      return sketchBox.showError(e instanceof Error ? e.message : String(e));
    }
    startNewSketch(made);
  }

  /** A plane picked: the new sketch (one undo step), looked at straight down, ready to draw on. */
  function pickPlane(plane: SketchPlane) {
    if (mode.kind !== "pick" || !ORIGIN_PLANES.some((p) => p.id === plane)) return;
    if (newFace() !== null) return stageSketch({ kind: "plane", plane });
    startNewSketch(addSketch(designDoc(), plane));
  }

  /**
   * A face picked (26d, face-pick.ts): a flat one gets the new sketch on it,
   * drawn with the frame its face gives it (rule 8) and looked at from
   * outside the body; a curved one, or one with no name of its own, is
   * refused in the panel's words and the planes stay offered.
   */
  function pickFace(spot: SketchSpot & { kind: "face" | "refused" }) {
    if (mode.kind !== "pick") return;
    if (spot.kind === "refused") return sketchBox.showError(spot.message);
    let made: ReturnType<typeof addFaceSketch>;
    try {
      made = addFaceSketch(designDoc(), spot.face, spot.drawn);
    } catch (e) {
      return sketchBox.showError(e instanceof Error ? e.message : String(e));
    }
    startNewSketch(made);
  }

  /** Sketch on this face, from the menu on a body in the view: Create sketch, then a click on the face, as one press. */
  function newSketchOn(spot: SketchSpot & { kind: "face" }) {
    startSketch();
    pickFace(spot);
  }

  /**
   * create_sketch (AI7a): what Create sketch then a click on the plane or
   * face does, out of any tool open first. A face is found by its name on
   * the bodies on screen, as the AI was told of them (ai-view.ts
   * `aiFaces`); a name no flat face there has is refused, so the
   * assistant puts the project back.
   */
  function aiSketch(on: string) {
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch();
    startNewSketch(sketchOn(designDoc(), on));
  }

  /** The sketch create_sketch makes on a plane or a named face of the bodies on screen, added to `doc` (a name no flat face there has is refused). */
  function sketchOn(doc: DesignDocument, on: string): { doc: DesignDocument; id: string } {
    if ((SKETCH_PLANES as readonly string[]).includes(on)) return addSketch(doc, on as SketchPlane);
    const spot = lastScene === null ? null : sketchableFaces(lastScene).map((face) => sketchSpot({ face, shift: false }, lastScene)).find((x) => x?.kind === "face" && x.face.plane === on);
    if (spot?.kind !== "face") throw new Error(`There is no flat face ${on} on the bodies shown to start a sketch on.`);
    return addFaceSketch(doc, spot.face, spot.drawn);
  }

  /**
   * extrude_sketch (AI7c): what the Extrude tool's OK does with a typed
   * distance, for the sketch named, else the one open, else the newest.
   * Out of the sketch first without a rebuild (the extrude's own shows the
   * new design). `check` has already had the kernel build it, so only a
   * design that changed meanwhile can fail here, and the assistant puts
   * the project back.
   */
  function aiExtrude(command: Command) {
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    const doc = designDoc();
    const id = extrudeTarget(doc, command, mode.kind === "edit" ? mode.tool.sketch : null);
    const d = commandDistance(command);
    const made = extrudeSketch(doc, id, Math.abs(d), d < 0);
    if (mode.kind !== "none") leaveSketch(false);
    shape = "sketch-extrude";
    putSize(SIZE_KEYS.indexOf("height"), String(Math.abs(d)));
    boxesPart = made.id;
    return update(extrudeStep(doc, id), undefined, usedSketchHidden(made.doc, id));
  }

  /**
   * rename_item (AI7d): what Rename in an item's menu does with the name
   * typed, for the item named, else the one just made. An open sketch stays
   * open (a draw may follow in the same answer); anything else is recorded as one
   * step, the part the panel shows left as it is.
   */
  function aiRename(command: Command) {
    const doc = designDoc();
    const id = renameTarget(doc, command);
    const renamed = renameItem(doc, id, String(command.name));
    if ("refused" in renamed) throw new Error(renamed.message);
    if (renamed.doc === doc) return;
    const step = TIMELINE_STEPS.rename(itemName(doc.timeline.features.find((f) => f.id === id)!));
    if (mode.kind === "edit") return applySketchEdit(renamed.doc, step, mode.tool.sketch);
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    return update(step, undefined, renamed.doc);
  }

  /**
   * Whether the kernel can build what `commands` would do, played out on a
   * copy of the design (null: yes; else the reason, in words): the same
   * steps `run` takes, sketches started and drawn in, and each extrude
   * built by the kernel (an open or empty outline, or a size it refuses).
   * Asked before the preview, so the user is never shown a change that
   * cannot be made. Changes nothing.
   */
  async function aiCheck(commands: readonly Command[]): Promise<string | null> {
    try {
      await aiPlayed(commands, true);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    return null;
  }

  /**
   * The design `commands` would leave, played out on a copy exactly as `run` does them one after another (the boxes'
   * sizes and the body they describe carried along as `run` changes them); throws the reason one can't be done.
   * `check`: each extrude built on the app's kernel too (aiCheck); the AI's preview leaves that to the helper's rebuild.
   * Changes nothing.
   */
  async function aiPlayed(commands: readonly Command[], check: boolean): Promise<DesignDocument> {
    let doc = designDoc();
    let open: string | null = mode.kind === "edit" ? mode.tool.sketch : null;
    const sizes = [...sizeTexts];
    let part = boxesPart;
    for (const c of commands) {
      if (c.op === "create_sketch") {
        const made = sketchOn(doc, String(c.on));
        doc = made.doc;
        open = made.id;
      } else if (DRAW_OPS.includes(c.op)) {
        if (open === null) throw new Error("No sketch is open to draw in: ask for a new sketch first, or open one with Edit Sketch.");
        const refused = drawRefused(doc, open);
        if (refused) throw new Error(refused);
        doc = drawingFor(doc, open, c);
      } else if (c.op === RENAME_OP) {
        const renamed = renameItem(doc, renameTarget(doc, c), String(c.name));
        if ("refused" in renamed) throw new Error(renamed.message);
        doc = renamed.doc;
      } else if (c.op === EXTRUDE_OP) {
        const id = extrudeTarget(doc, c, open);
        const d = commandDistance(c);
        const made = extrudeSketch(doc, id, Math.abs(d), d < 0);
        if (check) {
          const built = await buildSpec(kernel, await featureSpec(kernel, made.doc, made.doc.timeline.features.find((f) => f.id === made.id)!));
          if (built.errors.length > 0) throw new Error(`the kernel's checks failed: ${built.errors.join("; ")}`);
        }
        doc = usedSketchHidden(made.doc, id);
        sizes[SIZE_KEYS.indexOf("height")] = String(Math.abs(d));
        part = made.id;
        open = null;
      } else if (c.op === "set_part") {
        // runNow: the last body's own sizes in the boxes first, then the ones the command names.
        const last = partFeature(doc);
        if (last !== null && last.id !== part) {
          const own = shapeOf(doc, last).sizes;
          for (const [i, key] of SIZE_KEYS.entries()) if (own[key] !== undefined) sizes[i] = String(own[key]);
          part = last.id;
        }
        for (const [i, key] of SIZE_KEYS.entries()) if (typeof c[key] === "number") sizes[i] = String(c[key]);
        const kind = c.shape as PartKind;
        const why = panelSizeRefused(kind, Object.fromEntries(SIZE_KEYS.map((k, i) => [k, sizes[i]])) as Record<SizeKey, string>);
        if (why !== null) throw new Error(wordsInUnit(why, currentUnit(ctx.properties.ownerDocument)));
        const made = partEdit(doc, kind, sizes, boxesFeature(doc, part));
        doc = made.doc;
        if (made.part !== null) part = made.part;
      }
    }
    return doc;
  }

  /**
   * A draw command (AI7b): drawn in the sketch open, as its tool would
   * draw it with typed sizes, the tool's step in the undo list ("Draw
   * circle", inside the AI's one step). Refused, so the assistant puts the
   * project back, with no sketch open or one an extrude is built from (its
   * edits are settled on the kernel first, which an AI step can't wait
   * for: `drawRefused`). Anything part drawn with the tool is dropped first,
   * as Escape would.
   */
  function aiDraw(command: Command) {
    if (mode.kind !== "edit") throw new Error("No sketch is open to draw in: ask for a new sketch first, or open one with Edit Sketch.");
    const id = mode.tool.sketch;
    const refused = drawRefused(designDoc(), id);
    if (refused) throw new Error(refused);
    const next = drawingFor(designDoc(), id, command);
    if (toolBusy(mode.tool)) {
      mode.tool = startTool(mode.tool.kind, id);
      mode.snap = null;
      toolChanges++;
      unlock();
    }
    applySketchEdit(next, DRAW_STEPS[command.op], id);
    drawSketches();
    void showOutline();
  }

  /** A new sketch made on a plane or a face: recorded (one undo step), opened with the line tool, looked at square on. */
  function startNewSketch(made: { doc: DesignDocument; id: string }) {
    viewport.showPlanes([]);
    sketchFence?.();
    sketchFence = ctx.history.fence(); // the sketch's own steps from here: its Create sketch first
    toolsChanged(); // the plane prompt is over
    applySketchEdit(made.doc, SKETCH_STEPS.create, made.id);
    // A new sketch starts with the grid size and Snap to grid chosen in Settings (U2b), the built-in ones when none is.
    const start = currentDesignDefaults(ctx.properties.ownerDocument);
    if (start.snap !== snapDefaultTaken) gridSnap = snapDefaultTaken = start.snap;
    editingSketch = { id: made.id, grid: start.grid, typed: String(start.grid), tool: "line" };
    enterSketch();
    lookAtSketch();
  }

  /**
   * Edit Sketch (25a3, from an item's menu or a double-click): sketch `id`
   * open again with the line tool, out of any other sketch (rebuilt when
   * changed), Extrude or Edit feature panel first, looked at straight down.
   * Nothing is recorded until something is drawn; the kept-shape warning
   * of what is built from it waits for Finish Sketch.
   */
  function openSketch(id: string) {
    leaveExtrude();
    leaveEdit();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch();
    const kept = sketchGrids.get(id);
    sketchFence?.();
    sketchFence = ctx.history.fence(); // only what is drawn from now on can be undone while it is open (issue #520)
    editingSketch = { id, grid: kept?.grid ?? currentDesignDefaults(ctx.properties.ownerDocument).grid, typed: kept?.typed ?? String(currentDesignDefaults(ctx.properties.ownerDocument).grid), tool: "line" };
    enterSketch();
    if (mode.kind !== "edit") return;
    showKept();
    lookAtSketch();
  }

  /** Zooms in on the small gap in `sketchId`'s outline, square onto its plane; nothing when it has none. */
  function lookAtGap(sketchId: string) {
    const doc = designDoc();
    const sketch = doc.sketches.find((s) => s.id === sketchId);
    const gap = sketch && outlineGap(sketch);
    if (!gap) return;
    const { at, size } = gapLook(gap);
    viewport.glideToPoint?.(onPlane(sketchPlane(doc, sketchId, placedNow), [at[0], at[1]]), size);
  }
  /** The warning's button: the sketch opened with the Select tool, ready to drag an end, looking at its gap. */
  function showGapIn(sketchId: string) {
    openSketch(sketchId);
    if (mode.kind !== "edit") return;
    chooseTool("select");
    lookAtGap(sketchId);
  }

  /** Look At (SF2): the camera square onto the edited sketch's plane, framing the body and what is drawn; from outside the body on a back or bottom face (26d). */
  function lookAtSketch() {
    if (mode.kind !== "edit" || !editingSketch) return;
    const doc = designDoc();
    viewport.lookAt(sketchPlane(doc, editingSketch.id, placedNow), sketchSide(doc, editingSketch.id));
  }

  /** Edits the sketch named in editingSketch with its tool, nothing clicked yet. */
  function enterSketch() {
    const doc = designDoc();
    if (!editingSketch || !doc.sketches.some((s) => s.id === editingSketch!.id)) return void stopEditingSketch();
    leaveExplode(); // a tool works on the bodies where they are
    mode = { kind: "edit", tool: startTool(editingSketch.tool, editingSketch.id), grid: editingSketch.grid, pointer: null, snap: null };
    pointerAt = null;
    toolChanges++;
    sketchBox.showEditing(sketchItem(doc, editingSketch.id).provenance.self.label, editingSketch.typed, gridSnap, editingSketch.tool, snapOn);
    modelling(false);
    sketchBar.show(editingSketch.tool);
    drawSketches();
    if (lastScene) showBodies(lastScene); // where the sketch sees them (#540 item 1)
    showBar(doc); // the playback buttons that would roll the sketch back are off (24f5)
    showLines();
    void showOutline();
    showStart(); // Start here moves on: the plane is picked (A8)
  }

  /** Line, Rectangle, Circle or an arc (3-point, centre or tangent; the buttons and Create menu, or L, R, C, A and T): what was part way through is dropped, as Escape would, except that a line chain and a tangent arc carry on from each other's last point (`switchTool`). */
  function chooseTool(kind: ToolKind) {
    if (mode.kind !== "edit" || !editingSketch) return;
    editingSketch.tool = kind;
    mode.tool = switchTool(designDoc(), mode.tool, kind);
    mode.snap = null;
    toolChanges++;
    unlock();
    sketchBox.showTool(kind);
    sketchBar.showTool(kind);
    sketchBox.showError("");
    showSketchStatus(); // a tool chosen drops the Select tool's picks, and their words (app hunt 2026-11-04)
    drawSketches();
  }

  /**
   * Cancel, Finish sketch, Extrude, another sketch or item opened: back to
   * modelling; the sketch stays as drawn. When the design changed since it
   * was last built (something was drawn), everything is rebuilt from it
   * (25a3): what is built from the sketch, and everything after that; the
   * rebuild keeps every body whose spec is unchanged. `rebuild` false: the
   * caller shows a new design straight after.
   */
  function leaveSketch(rebuild = true) {
    // A point held or waiting its turn (47d4 review: Cancel or an AI step left the sketch mid-drag, and the drag's turn never ended).
    for (const d of [pointDrag, liveDrag]) if (d) cancelDrag(d);
    const drew = mode.kind === "edit" && rebuild && designDoc() !== shownDoc;
    const left = drew && mode.kind === "edit" ? mode.tool.sketch : null;
    mode = { kind: "none" };
    stopSketchLive(); // the bodies worked out for this design stay drawn until the rebuild below has them
    unlock();
    stopEditingSketch();
    toolsChanged();
    showStart();
    viewport.showPlanes([]);
    sketchBox.hide();
    sketchBar.hide();
    modelling(true);
    drawSketches();
    if (lastScene) showBodies(lastScene); // back where the timeline's end has them (#540 item 1)
    showKept();
    showBar(designDoc());
    if (drew) void show(designDoc(), shape);
    if (left !== null) sayWontFollow(left);
  }

  /** Finish Sketch (the toolbar's or the panel's): back to modelling, the camera at the home view (as the owner's CAD suite does, not the view from before the sketch). */
  function finishSketch() {
    if (mode.kind !== "edit") return leaveSketch();
    if (holdUnfinished("Finish Sketch")) return;
    leaveSketch();
    viewport.setView("home");
  }

  /**
   * A grid size typed: under 0.001 mm or over 1 km is refused in plain words before the kernel is asked (1e300 got the
   * kernel's refusal with all 301 digits), then the kernel judges it (snapping 0, 0 to it). A refused one keeps the
   * grid, puts its size back in the box and says why and that the old grid is still in use (typed-sizes hunt 2026-11-01).
   */
  async function setGrid(typed: string) {
    if (mode.kind !== "edit" || !editingSketch) return;
    const sketch = editingSketch;
    const grid = Number(typed);
    try {
      if (typed.trim() === "" || !Number.isFinite(grid)) throw new Error("Type the grid size in mm.");
      const refused = lengthRefused(grid);
      if (refused !== null) throw new Error(refused.replace(/^A length/, "The grid size"));
      await kernel.call("snap_to_grid", 0, 0, grid);
    } catch (e) {
      if (mode.kind !== "edit" || editingSketch !== sketch) return;
      sketchBox.showGrid(sketch.typed);
      return sketchBox.showError(`${e instanceof Error ? e.message : String(e)} The grid stays at ${sketch.typed} mm.`);
    }
    // The kernel answered after an Undo, Escape or Finish put this sketch away: the size is for a sketch no longer open.
    if (mode.kind !== "edit" || editingSketch !== sketch) return;
    sketchBox.showError("");
    mode.grid = sketch.grid = grid;
    sketch.typed = typed;
    sketchGrids.set(sketch.id, { grid, typed });
    drawSketches();
  }

  /** The Snap button pressed: snapping to points, edges and line-ups on or off, from the snap shown now. */
  /** The Properties sheet was opened (a phone) for the Snapping block: pressed again, the button shuts it. */
  let snappingSheet = false;
  /** The toolbar's Snapping: the panel's Snapping block in sight, wherever the panel is folded away. */
  function showSnapping() {
    const inSight = ctx.properties.getClientRects().length > 0;
    if (snappingSheet && inSight) {
      snappingSheet = false;
      return void ctx.properties.dispatchEvent(new Event("properties-conceal", { bubbles: true }));
    }
    fold?.reveal();
    const asked: FactsReveal = { opened: false, phone: false };
    ctx.properties.dispatchEvent(new CustomEvent("properties-reveal", { bubbles: true, detail: asked }));
    snappingSheet = asked.opened;
    sketchBox.showSnapping();
  }
  function setSnapOn(on: boolean) {
    snapOn = on;
    if (mode.kind === "edit") mode.snap = null;
    if (mode.kind === "edit" && lastHover) onSketchPointer(lastHover);
    drawSketches();
  }

  /** Grid snap ticked or unticked: from the next pointer move, points land on the grid or where you click. */
  function setGridSnap(on: boolean) {
    gridSnap = on;
    if (mode.kind === "edit") mode.snap = null;
    drawSketches();
  }

  /** Says what the edited sketch holds and whether it makes one closed outline, or the kernel's reason it doesn't. */
  // Every answer goes through one latestOnly, those needing no kernel too, so an older ask answered later never shows over a newer one.
  const outlineOf = latestOnly(async (sketch: Sketch) => {
    if (sketch.curves.length === 0) return null;
    const out = projectedOpen(sketch) ?? (await askOutline(kernel, sketchCurves(sketch)));
    // Separate closed loops are not one outline, but Extrude offers each region since step 48: said as such (SL #820 D-5).
    if (typeof out === "string" || "closed" in out || !/separate loops/.test(out.open)) return out;
    const regions = (await sketchRegions(kernel, sketch)).regions.filter((r) => r.extrudes).length;
    return regions === 0 ? out : { regions };
  });
  async function showOutline() {
    if (mode.kind !== "edit") return;
    const id = mode.tool.sketch;
    const sketch = designDoc().sketches.find((s) => s.id === id);
    if (!sketch) return;
    const n = curveCount(sketch);
    try {
      const { current, value } = await outlineOf(sketch);
      if (current) outlineWords = value === null ? `${n}.` : typeof value === "string" ? `${n}, not closed: ${value}.` : "closed" in value ? `${n}, a closed outline.` : "regions" in value ? `${n}, closed: ${value.regions} ${value.regions === 1 ? "region" : "regions"} to extrude.` : `${n}, not closed: ${openWords(value.open)}.`;
      if (current) {
        const gap = value !== null && typeof value !== "string" && "open" in value ? outlineGap(sketch) : null;
        sketchBox.showGap(gap === null ? null : gapLabel(gap));
      }
      // Start here's first step ticks once the kernel says the outline is closed (one outline, or regions to extrude).
      if (current) firstPath.outline(value !== null && typeof value !== "string" && ("closed" in value || "regions" in value));
    } catch (e) {
      outlineWords = `${n}: ${e instanceof Error ? e.message : String(e)}`;
    }
    showSketchStatus();
  }
  /** The outline's words as last asked (`showOutline`), shown with what the Select tool has picked. */
  let outlineWords = "";
  function showSketchStatus() {
    if (mode.kind !== "edit") return;
    const tool = mode.tool;
    const picks = tool.kind === "select" ? selectStatus(designDoc().sketches.find((s) => s.id === tool.sketch), tool.picked) : "";
    sketchBox.showStatus(picks ? `${outlineWords} ${picks}` : outlineWords);
  }

  /**
   * A constraint the picks made (47d2): added on the kernel's solver as one
   * undo step ("Level", "Lock"…), in turn behind the clicks before it,
   * or refused with the reason in the sketch panel and the constraints and
   * arcs that fight drawn red. A tool change, undo or Escape while the
   * solver works drops the answer: it was for a sketch no longer there.
   */
  /**
   * A sketch point being dragged with the Select tool (47d3, point-drag.ts):
   * the document before the press, the last solved step (`doc`, drawn), the
   * newest pointer not yet solved toward (`want`), whether it was let go,
   * and what the press's turn in line waits on.
   */
  interface PointDrag {
    sketch: string;
    point: string;
    /** The design when its turn came (after the clicks, deletes and drags before it landed); null until then. */
    before: DesignDocument | null;
    doc: DesignDocument | null;
    /** What the drag started from (point-drag.ts `startDrag`: the corner joined, or parted): nothing is recorded while `doc` is still it. */
    start: DesignDocument | null;
    /** The curve Separate takes off the corner, and where the corner is: let go there again, nothing was separated. */
    off: { curve: string; at: SketchXY } | null;
    /** The point or body corner the pointer is over, and the design with the dragged point joined to it, as letting go would record it. */
    landed: { target: DropTarget; from: DesignDocument; doc: DesignDocument } | null;
    want: SketchXY | null;
    /** A finger: it lands on a point from further away. */
    touch: boolean;
    pixel: number | undefined;
    running: boolean;
    dropped: "drop" | "cancel" | null;
    changes: number;
    ended: boolean;
    finished: () => void;
  }

  /** Whether a drag is still for what is shown: its turn has come, the same sketch is open with the same tool, the design not changed under it (Undo). */
  function dragStillFor(drag: PointDrag): drag is PointDrag & { before: DesignDocument; doc: DesignDocument } {
    return !drag.ended && drag.before !== null && mode.kind === "edit" && toolChanges === drag.changes && designDoc() === drag.before;
  }

  /**
   * The Select tool's press on a point that moved (`grab`), its moves
   * (`drag`) and its release (`drop`). A point that can't be dragged says
   * why and nothing moves. The drag takes its turn behind the clicks,
   * deletes and drags before it (each on the document the last left, so a
   * second quick drag starts from the first one's result); its moves are
   * kept meanwhile, and each is solved toward from the last solved step,
   * the newest winning (pumpDrag); the release records one undo step
   * ("Move point"). Moves and a release go to the drag the press began
   * (`liveDrag`), never to one already let go.
   */
  function onPointDrag(pointer: SketchPointer) {
    if (mode.kind !== "edit") return;
    if (pointer.kind === "grab") {
      if (mode.tool.kind !== "select") return;
      if (liveDrag) cancelDrag(liveDrag); // a press whose release never came (the view lost it): it comes to nothing
      const sketchId = mode.tool.sketch;
      const sketch = designDoc().sketches.find((s) => s.id === sketchId);
      const pointId = pointer.grab === undefined ? undefined : grabbable[pointer.grab];
      if (!sketch || pointId === undefined) return void (viewport.element.dataset.pointDrags = String(++dragsEnded));
      const lit = mode.tool.hover; // the line lit under the press: what is lit when its turn comes is for where the pointer is then
      const pressed = pointer.at;
      let finished = () => {};
      const done = new Promise<void>((resolve) => (finished = resolve));
      const drag: PointDrag = { sketch: sketchId, point: pointId, before: null, doc: null, start: null, off: null, landed: null, want: null, touch: pointer.touch === true, pixel: pointer.pixel, running: false, dropped: null, changes: toolChanges, ended: false, finished };
      liveDrag = drag;
      inTurn(async () => {
        // Its turn: what came before it has landed. Gone with the sketch, the tool, or the point (a delete before it took it): it comes to nothing.
        const now = designDoc();
        const open = now.sketches.find((s) => s.id === sketchId);
        const point = open?.points.find((p) => p.id === pointId);
        if (drag.ended || mode.kind !== "edit" || mode.tool.kind !== "select" || !open || !point || drag.dropped === "cancel") return endDrag(drag);
        // Whether Separate is on is read here, not as the point is pressed: the tool press or the drag before this one may
        // have been waiting then, and it is what turns Separate off (private bug-reports #100).
        if (mode.tool.separate === true) {
          const curve = curveToSeparate(open, point.id, lit, pressed);
          if (curve !== null) drag.off = { curve, at: [point.x, point.y] };
          // A corner only projected curves meet at: none of them comes off. A point on its own has nothing to part, and is dragged.
          else if (curvesAt(open, point.id).length > 0) return refuseDrag(drag, SEPARATE_PROJECTED);
        }
        const problem = drag.off === null ? grabProblem(open, point.id, lostPinsOf(open)) : null;
        if (problem !== null) return refuseDrag(drag, problem);
        sketchBox.showError("");
        drag.changes = toolChanges; // Select pressed again before the grab came in first
        // The corner joined as one point (or, with Separate, one curve's end taken off it) before anything moves.
        const start = startDrag(now, sketchId, drag.point, drag.off?.curve ?? null);
        if ("refused" in start) {
          sketchBox.showError(start.refused);
          return endDrag(drag);
        }
        drag.point = start.point;
        drag.before = now;
        drag.doc = drag.start = start.doc;
        pointDrag = drag;
        void pumpDrag(drag);
        await done;
      });
      return;
    }
    const drag = liveDrag;
    if (!drag) return;
    if (pointer.at) drag.want = pointer.at;
    if (pointer.pixel !== undefined) drag.pixel = pointer.pixel;
    if (pointer.kind === "drop") {
      drag.dropped = pointer.cancelled ? "cancel" : "drop";
      liveDrag = null;
    }
    void pumpDrag(drag);
  }

  /** The sketch's pinned points whose edge the last rebuild didn't find: they can be dragged (bug-reports #44). */
  function lostPinsOf(sketch: Sketch): Set<string> {
    const found = resultsNow[sketch.id] as { status: string; pinned?: { point: string }[] } | undefined;
    return lostPins(sketch, shownDoc?.sketches.find((s) => s.id === sketch.id), found?.status === "built" ? found.pinned : undefined);
  }

  /** Separate pressed: on until the next drag (the Select tool chosen first), or off again. */
  function toggleSeparate() {
    if (mode.kind !== "edit") return;
    if (mode.tool.kind !== "select") chooseTool("select");
    if (mode.tool.kind !== "select") return; // a typed dimension refused keeps its tool
    const { separate, ...tool } = mode.tool;
    mode.tool = separate ? tool : { ...tool, separate: true };
    sketchBox.showError("");
    drawSketches();
  }

  /** What the dragged point would be joined to with the pointer at `at`: a point of the sketch or a body's corner in reach, unless snapping is off or Ctrl (Cmd) is held. */
  function dropTargetAt(drag: PointDrag & { doc: DesignDocument }, at: SketchXY): DropTarget | null {
    if (drag.pixel === undefined || !(drag.pixel > 0) || !snapsNow(snapOn, modHeld, gridSnap).points) return null;
    return dropTarget(drag.doc.sketches.find((s) => s.id === drag.sketch)!, drag.point, at, PICK_PIXELS[drag.touch ? "touch" : "mouse"] * drag.pixel, edgeTargets(drag.sketch));
  }

  /** Marks what a dragged point would join, as drawing marks what it snaps to; null takes the mark away. */
  function markJoin(drag: PointDrag, target: DropTarget | null) {
    if (mode.kind !== "edit") return;
    mode.pixel = drag.pixel;
    if (target === null) return void (mode.snap = null);
    const at: SketchXY = [target.at[0], target.at[1]];
    if ("edge" in target) return void (mode.snap = { kind: target.edge.kind, at, edge: true, joins: true });
    const ends = drag.doc!.sketches.find((s) => s.id === drag.sketch)!.curves.some((c) => c.kind !== "circle" && (c.start === target.point || c.end === target.point));
    mode.snap = { kind: ends ? "endpoint" : "centre", at, joins: true };
  }

  /** A drag called off (Escape, the sketch left, a new press): nothing it did is kept. */
  function cancelDrag(drag: PointDrag) {
    drag.dropped = "cancel";
    if (liveDrag === drag) liveDrag = null;
    endDrag(drag);
  }

  /** Solves a drag toward its newest pointer, one at a time, each from the last solved step, and records it once let go. */
  async function pumpDrag(drag: PointDrag) {
    if (drag.running || drag.before === null || drag.ended) return;
    drag.running = true;
    try {
      while (!drag.ended) {
        if (!dragStillFor(drag)) return endDrag(drag);
        const to = drag.want;
        if (to === null) return drag.dropped ? await finishDrag(drag) : undefined;
        drag.want = null;
        const stale = () => !dragStillFor(drag);
        const goTo = (at: SketchXY) =>
          dragTo(kernel, drag.doc!, drag.sketch, drag.point, at, drag.pixel, () => drag.want !== null || stale(), (doc) => {
            if (stale()) return;
            drag.doc = doc;
            drag.landed = null; // the point has moved on: the join shown was for where it was
            if (mode.kind === "edit") mode.snap = null;
            // Counted on the view at once: the drag's end (pointDrags) can be said before this loop's finally runs.
            viewport.element.dataset.dragSolves = String(++dragSolves);
            drawSketches();
          });
        try {
          const target = dropTargetAt(drag, to);
          // The pointer still over what it was joined to: nothing to work out again.
          const same = (a: DropTarget, b: DropTarget) => a.at[0] === b.at[0] && a.at[1] === b.at[1] && ("point" in a ? "point" in b && a.point === b.point : "edge" in b && a.edge.name === b.edge.name && a.edge.feature === b.edge.feature);
          if (target !== null && drag.landed !== null && drag.landed.from === drag.doc && same(target, drag.landed.target)) continue;
          let refused: string | null = null;
          let landed: PointDrag["landed"] = null;
          if (target !== null) {
            // Joined as letting go would record it, from where the drag has got to: what is shown is what is kept.
            let got = await landOn(kernel, withoutHolds(drag.doc, drag.sketch, [drag.point]), drag.sketch, drag.point, target);
            if (stale()) return endDrag(drag);
            if ("refused" in got) {
              // A long jump turns an arc over where small steps don't (dragSteps): walked there first, then joined.
              const walked = await goTo([target.at[0], target.at[1]]);
              if (stale()) return endDrag(drag);
              drag.doc = walked.doc;
              if (drag.want !== null) continue;
              got = await landOn(kernel, withoutHolds(drag.doc, drag.sketch, [drag.point]), drag.sketch, drag.point, target);
              if (stale()) return endDrag(drag);
            }
            if ("doc" in got) landed = { target, from: drag.doc, doc: got.doc };
            else refused = got.refused;
          }
          if (landed === null) {
            // Pulled well off the body's edge or line it was held to, it comes away (snap-holds.ts).
            if (drag.pixel !== undefined) drag.doc = pulledOff(drag.doc, drag.sketch, drag.point, to, 2 * PICK_PIXELS[drag.touch ? "touch" : "mouse"] * drag.pixel);
            const got = await goTo(to);
            if (stale()) return endDrag(drag);
            drag.doc = got.doc;
            refused ??= got.refused;
          }
          drag.landed = landed;
          markJoin(drag, landed?.target ?? null);
          sketchBox.showError(refused ?? "");
        } catch (e) {
          sketchBox.showError(e instanceof Error ? e.message : String(e));
        }
        drawSketches();
      }
    } finally {
      drag.running = false;
      viewport.element.dataset.dragSolves = String(dragSolves);
    }
  }

  /** A drag let go: nothing recorded for one called off or that moved nothing; else settled as a click is (an extrude it breaks keeps its shape) and recorded as one undo step. */
  async function finishDrag(drag: PointDrag & { before: DesignDocument; doc: DesignDocument }) {
    const { landed, off } = drag;
    // Let go on the corner it was just separated from: nothing was separated.
    const back = landed !== null && off !== null && landed.target.at[0] === off.at[0] && landed.target.at[1] === off.at[1];
    if (drag.dropped === "cancel" || back || (landed === null && drag.doc === drag.start)) return endDrag(drag);
    let next: DesignDocument;
    try {
      next = await settleKept(kernel, drag.before, landed?.doc ?? drag.doc, bodies);
    } catch (e) {
      sketchBox.showError(e instanceof Error ? e.message : String(e));
      return endDrag(drag);
    }
    if (!dragStillFor(drag)) return endDrag(drag);
    pointDrag = null;
    applySketchEdit(next, off !== null ? SKETCH_STEPS.separate : landed !== null ? SKETCH_STEPS.join : SKETCH_STEPS.move, drag.sketch);
    endDrag(drag);
    await showOutline();
  }

  /** A point that can't be dragged: it says why and nothing moves. Separate stays on, for the corner pressed next (off if the corner is fixed: startDrag's refusals end the drag). */
  function refuseDrag(drag: PointDrag, problem: string) {
    sketchBox.showError(problem);
    endDrag(drag, true);
  }

  /** The drag over (once): what it showed goes unless it was recorded, and its turn in line ends. */
  function endDrag(drag: PointDrag, keepSeparate = false) {
    if (drag.ended) return;
    drag.ended = true;
    if (pointDrag === drag) pointDrag = null;
    if (liveDrag === drag) liveDrag = null; // still pressed, but nothing is held any more: Escape is for what comes next
    if (mode.kind === "edit") {
      mode.snap = null;
      if (!keepSeparate && mode.tool.kind === "select" && mode.tool.separate) {
        const { separate: _once, ...tool } = mode.tool; // one press parts one corner
        mode.tool = tool;
      }
    }
    viewport.element.dataset.pointDrags = String(++dragsEnded);
    drag.finished();
    if (!putAway) drawSketches();
  }

  /**
   * Enter in a dimension's box (47e): the dimension added with the value
   * typed (the size as drawn when nothing is), or the double-clicked one
   * changed to it, as one undo step ("Dimension", "Change dimension"); a
   * size the solver can't reach, or one that fights the others, is refused
   * with the reason, the box keeping what was typed.
   */
  function placeDimension() {
    if (mode.kind !== "edit" || !isConstraintTool(mode.tool) || !mode.tool.pending) return;
    const tool = mode.tool;
    const pending = tool.pending!;
    // A box holding text it refused keeps the keys there: its reason shows under it.
    if (dimensionRefused() !== null) return;
    const asked = withTyped(pending, locks);
    const changes = toolChanges;
    // The live sketch at this value, if drawn, stays drawn until what Enter records lands (no flash back meanwhile).
    const live = dimensionLiveDoc();
    dimensionHeld = live !== null && dimensionLive?.value === sizesOf(asked) ? { doc: live, for: designDoc(), changes } : null;
    mode.tool = { ...tool, pending: null, changing: undefined };
    unlock();
    scheduleDimensionLive(); // its live sketch put away: what Enter records is drawn once it lands
    drawSketches();
    // Refused: the box opens again with the value typed, so it can be corrected (the solver bug hunt, 2026-11-06: it closed and lost it).
    const reopen = () => {
      if (mode.kind === "edit" && isConstraintTool(mode.tool) && !mode.tool.pending) mode.tool = { ...mode.tool, pending: asked, pendingField: tool.pendingField, changing: tool.changing };
    };
    if (tool.changing === undefined || asked.kind === "body") return constrain(tool.sketch, asked, reopen);
    const id = tool.changing;
    const value = asked.value;
    inTurn(async () => {
      if (mode.kind !== "edit" || toolChanges !== changes) return;
      const before = designDoc();
      let got: Awaited<ReturnType<typeof changeOverHolds>>;
      try {
        got = await changeOverHolds(kernel, before, tool.sketch, id, value);
        // Settled as a constraint is (`constrain`): an extrude whose outline the new size spoils keeps its last shape.
        if (!("refused" in got)) got = { ...got, doc: await settleKept(kernel, before, got.doc, bodies) };
      } catch (e) {
        letDimensionGo();
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      if (mode.kind !== "edit" || toolChanges !== changes || designDoc() !== before) return;
      if ("refused" in got) {
        dimensionHeld = null;
        if (isConstraintTool(mode.tool)) mode.tool = { ...mode.tool, fighting: got.fighting };
        reopen();
        drawSketches();
        return sketchBox.showError(got.refused);
      }
      applySketchEdit(got.doc, SKETCH_STEPS.redimension, tool.sketch);
      if (got.gave) sketchBox.showError(GAVE_WAY);
      drawSketches();
      await showOutline();
    });
  }

  /**
   * A dimension's live preview (live previews batch 3, Ben's rule of 16 Dec 2026): while its value is typed, the
   * sketch solved at that value as Enter would solve it (the same `addConstraint` or `changeDimension`, the kernel's
   * solver), drawn in place of the sketch as it is; nothing recorded until Enter. A value the solver refuses leaves the
   * sketch drawn as it is and says why, as Enter would. `for`: the design and the dimension it was solved for, so a
   * preview is never drawn over anything else.
   */
  let dimensionLive: { doc: DesignDocument; for: DesignDocument; pending: object; value: string } | null = null;
  let dimensionAsks = 0;
  /**
   * The live sketch held from Enter until what Enter records lands (batch 3b: the sketch flashed back to its old sizes
   * for the moment the solve was recorded): drawn while the design is the one Enter was pressed on, the tool unchanged
   * and no new value typed; let go on a refusal or an error, which leave the sketch as it is.
   */
  let dimensionHeld: { doc: DesignDocument; for: DesignDocument; changes: number } | null = null;
  let dimensionTimer: ReturnType<typeof setTimeout> | null = null;
  /** Typing waits this long after the last key before the sketch is solved again (Pattern's and Edit feature's pause). */
  const DIMENSION_TYPING_MS = 120;
  /** A waiting dimension's sizes as drawn, by the box each is typed in: one, or a body's corner's two (across and up). */
  function drawnSizes(tool: SketchTool, d: NonNullable<ConstraintTool["pending"]>): Locks {
    const fields = typedFields(tool);
    return d.kind !== "body" ? { [fields[0]]: d.value } : fields.length === 2 ? { across: d.across, up: d.up } : { length: d.across ?? d.up };
  }
  /** The waiting dimension with the sizes typed in its boxes in place of the ones drawn. */
  function withTyped(d: NonNullable<ConstraintTool["pending"]>, typedNow: Locks): NonNullable<ConstraintTool["pending"]> {
    if (d.kind === "diameter") return { ...d, value: typedNow.diameter ?? d.value };
    if (d.kind === "distance") return { ...d, value: typedNow.length ?? typedNow.radius ?? d.value };
    const [across, up] = [typedNow.across ?? typedNow.length, typedNow.up ?? typedNow.length];
    return { ...d, ...(d.across === undefined ? {} : { across: across ?? d.across }), ...(d.up === undefined ? {} : { up: up ?? d.up }) };
  }
  /** A dimension's sizes as one text, to tell whether they changed. */
  const sizesOf = (d: NonNullable<ConstraintTool["pending"]>) => (d.kind === "body" ? `${d.across} ${d.up}` : String(d.value));
  /** The pending dimension with what is typed now, or null (no dimension waiting, nothing typed that reads); `value` its sizes as text. */
  function dimensionTyped(): { sketch: string; pending: NonNullable<ConstraintTool["pending"]>; asked: NonNullable<ConstraintTool["pending"]>; changing: string | undefined; value: string } | null {
    if (mode.kind !== "edit" || !isConstraintTool(mode.tool) || !mode.tool.pending) return null;
    if (!typedFields(mode.tool).some((f) => locks[f] !== undefined)) return null;
    const asked = withTyped(mode.tool.pending, locks);
    return { sketch: mode.tool.sketch, pending: mode.tool.pending, asked, changing: mode.tool.changing, value: sizesOf(asked) };
  }
  /** What is typed in the pending dimension's box when it reads as no size there ("1/2"), or null. */
  function dimensionRefused(): string | null {
    if (mode.kind !== "edit" || !isConstraintTool(mode.tool) || !mode.tool.pending) return null;
    const texts = typed.texts();
    const field = typedFields(mode.tool).find((f) => (texts[f] ?? "").trim() !== "" && locks[f] === undefined);
    return field === undefined ? null : texts[field]!.trim();
  }
  /** Whether a dimension waits for its value (its box open). */
  const dimensionOpen = () => mode.kind === "edit" && isConstraintTool(mode.tool) && !!mode.tool.pending;
  /** The solved design to draw, while it is still for the design, the dimension and the value typed now. */
  function dimensionLiveDoc(): DesignDocument | null {
    const live = dimensionLive;
    const now = dimensionTyped();
    if (live !== null && now !== null && live.for === designDoc() && live.pending === now.pending && live.value === now.value) return live.doc;
    const held = dimensionHeld;
    return held !== null && now === null && mode.kind === "edit" && held.for === designDoc() && held.changes === toolChanges ? held.doc : null;
  }
  /** A held live sketch let go (an error after Enter): the sketch drawn as it is. */
  function letDimensionGo() {
    if (dimensionHeld === null) return;
    dimensionHeld = null;
    drawSketches();
  }
  function scheduleDimensionLive() {
    if (dimensionTimer !== null) clearTimeout(dimensionTimer);
    dimensionTimer = null;
    const now = dimensionTyped();
    if (now === null) {
      if (dimensionLive !== null) (dimensionLive = null), (viewport.element.dataset.dimensionLive = "");
      return;
    }
    dimensionTimer = setTimeout(() => ((dimensionTimer = null), void solveDimensionLive()), DIMENSION_TYPING_MS);
  }
  async function solveDimensionLive() {
    const now = dimensionTyped();
    if (now === null) return;
    const asked = ++dimensionAsks;
    const before = designDoc();
    let got: { doc: DesignDocument } | { refused: string };
    try {
      got = now.changing === undefined || now.asked.kind === "body" ? await addPicked(before, now.sketch, now.asked) : await changeOverHolds(kernel, before, now.sketch, now.changing, now.asked.value);
    } catch (e) {
      got = { refused: e instanceof Error ? e.message : String(e) };
    }
    const still = dimensionTyped();
    if (asked !== dimensionAsks || designDoc() !== before || still === null || still.pending !== now.pending || still.value !== now.value) return;
    dimensionLive = "refused" in got ? null : { doc: got.doc, for: before, pending: now.pending, value: now.value };
    sketchBox.showError("refused" in got ? got.refused : "");
    viewport.element.dataset.dimensionLive = "refused" in got ? "refused" : now.value; // read by the e2e test
    drawSketches();
  }

  /** Gives the keys to the first typed box after the click a tap makes (47e), or after 400 ms when none comes. */
  function keysAfterTap() {
    const changes = toolChanges;
    let done = false;
    const heard = new AbortController(); // taken off when given, so no click listener outlives the tap (or this workspace)
    const give = () => {
      if (done) return;
      done = true;
      heard.abort();
      if (mode.kind === "edit" && toolChanges === changes && typedFields(mode.tool).length > 0) typed.start("");
    };
    viewport.element.ownerDocument.addEventListener("click", give, { capture: true, once: true, signal: heard.signal });
    setTimeout(give, 400);
  }

  /** A dimension's label double-clicked, or tapped with the Dimension tool (47e): the Dimension tool changing it, its value in the box. */
  function editDimension(id: string) {
    if (mode.kind !== "edit" || pointDrag || liveDrag) return;
    const sketchId = mode.tool.sketch;
    const sketch = designDoc().sketches.find((s) => s.id === sketchId);
    const next = sketch && changeDimensionTool(sketch, id);
    if (!next) return;
    if (editingSketch) editingSketch.tool = "dimension";
    toolChanges++;
    mode.tool = next;
    mode.snap = null;
    sketchBox.showTool("dimension");
    sketchBar.showTool("dimension");
    sketchBox.showError("");
    unlock();
    drawSketches();
    typed.start("");
  }
  // A label's double-click, or its tap with the Dimension tool; heard from `listen` to `sleep` only, since the view's
  // element outlives this workspace (a listener left on it kept every closed workspace's panels in memory).
  const onLabelDblclick = (e: MouseEvent) => {
    const label = e.target instanceof Element ? (e.target.closest<HTMLElement>(".sketch-label") ?? passedLabel(e)) : null;
    if (label?.dataset.dimension) press.editDimension(label.dataset.dimension);
  };
  /** What was drawn, and whether a shape was begun, as the first press of a possible double-click went down. */
  let pressedOn: { doc: DesignDocument; busy: boolean } | null = null;
  const onLabelMousedown = (e: MouseEvent) => {
    if (e.detail <= 1) pressedOn = mode.kind === "edit" ? { doc: designDoc(), busy: toolBusy(mode.tool) } : null;
  };
  /**
   * The number under a double-click a drawing tool let through (sketch-labels.css): it is changed as with any tool, the shape the
   * first of the two clicks began dropped. Null while a shape was begun before it, or when the clicks drew something.
   */
  function passedLabel(e: MouseEvent): HTMLElement | null {
    if (mode.kind !== "edit" || pressedOn === null || pressedOn.busy || pressedOn.doc !== designDoc()) return null;
    const under = [...viewport.element.querySelectorAll<HTMLElement>(".sketch-label:not([hidden])")].filter((l) => {
      const b = l.getBoundingClientRect();
      return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
    });
    return under.at(-1) ?? null;
  }
  const onLabelClick = (e: MouseEvent) => {
    const label = e.target instanceof Element ? e.target.closest<HTMLElement>(".sketch-label") : null;
    if (label?.dataset.dimension && mode.kind === "edit" && mode.tool.kind === "dimension") press.editDimension(label.dataset.dimension);
    // With Select a click on a dimension's number picks the dimension, as a click on its line does (SL #524 item 4).
    if (label?.dataset.dimension && mode.kind === "edit" && mode.tool.kind === "select") press.pickLabel(label.dataset.dimension, e.shiftKey);
  };
  function pickLabel(id: string, shift: boolean) {
    if (mode.kind !== "edit" || mode.tool.kind !== "select") return;
    const tool = mode.tool;
    const picks = labelPicks(designDoc().sketches.find((s) => s.id === tool.sketch), tool.picked, id, shift);
    if (picks === null) return;
    mode.tool = { ...tool, picked: picks, hover: null };
    sketchBox.showError("");
    showSketchStatus();
    drawSketches();
  }

  /** A constraint or a dimension put in sketch `sketchId`, one from a body with the points it needs (body-dimension.ts). */
  const addPicked = (doc: DesignDocument, sketchId: string, add: NewConstraint | BodyDimension) => (add.kind === "body" ? addBodyDimension(kernel, doc, sketchId, add) : addOverHolds(kernel, doc, sketchId, add));

  function constrain(sketchId: string, add: NewConstraint | BodyDimension, refused: () => void = () => {}) {
    const changes = toolChanges;
    inTurn(async () => {
      if (mode.kind !== "edit" || !isConstraintTool(mode.tool) || toolChanges !== changes) return;
      const before = designDoc();
      let got: Awaited<ReturnType<typeof addPicked>>;
      try {
        got = await addPicked(before, sketchId, add);
        // Settled as a drag or a delete is before it is recorded (timeline hunt 2026-11-11): an extrude whose outline
        // the solved sketch no longer makes keeps its last shape, and one whose outline it closes again forgets it.
        if (!("refused" in got)) got = { ...got, doc: await settleKept(kernel, before, got.doc, bodies) };
      } catch (e) {
        letDimensionGo();
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      if (mode.kind !== "edit" || !isConstraintTool(mode.tool) || toolChanges !== changes || designDoc() !== before) return;
      if ("refused" in got) {
        dimensionHeld = null;
        mode.tool = { ...mode.tool, fighting: got.fighting };
        refused();
        drawSketches();
        return sketchBox.showError(got.refused);
      }
      applySketchEdit(got.doc, constraintStep(add.kind), sketchId);
      if (got.gave) sketchBox.showError(GAVE_WAY);
      drawSketches();
      await showOutline();
    });
  }

  /**
   * Delete (the key, Backspace or the sketch toolbar's button) with the Select
   * tool's picks: they go from the sketch as one undo step ("Delete line",
   * "Delete 3 curves"), in turn behind the clicks before it, settled as a
   * click is, so an extrude whose outline this breaks keeps its last shape
   * (the owner's rule, rebuild.ts). False when nothing is picked, so the key
   * does what it would.
   */
  /**
   * Construction (47f: X, or the sketch toolbar's button) with the Select
   * tool's picks: they become construction curves, or ordinary ones again
   * when every one already is (construction.ts), as one undo step, settled
   * as a delete is (an extrude whose outline this breaks keeps its last
   * shape). The picks stay, so a second press turns them back. False when
   * nothing is picked, so the key does what it would.
   */
  function constructPicked(): boolean {
    if (mode.kind !== "edit" || mode.tool.kind !== "select") return false;
    const sketchId = mode.tool.sketch;
    if (stillPicked(designDoc().sketches.find((s) => s.id === sketchId), mode.tool.picked).length === 0) return false;
    const changes = toolChanges;
    inTurn(async () => {
      if (mode.kind !== "edit" || mode.tool.kind !== "select" || toolChanges !== changes) return;
      const before = designDoc();
      const ids = stillPicked(before.sketches.find((s) => s.id === sketchId), mode.tool.picked);
      if (ids.length === 0) return;
      const turned = toggleConstruction(before, sketchId, ids);
      if ("refused" in turned) return sketchBox.showError(turned.refused);
      let next: DesignDocument;
      try {
        next = await settleKept(kernel, before, turned.doc, bodies);
      } catch (e) {
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      if (mode.kind !== "edit" || mode.tool.kind !== "select" || toolChanges !== changes || designDoc() !== before) return;
      sketchBox.showError("");
      applySketchEdit(next, turned.step, sketchId);
      drawSketches();
      await showOutline();
    });
    return true;
  }

  function deletePicked(): boolean {
    if (mode.kind !== "edit" || mode.tool.kind !== "select") return false;
    const sketchId = mode.tool.sketch;
    if (stillPicked(designDoc().sketches.find((s) => s.id === sketchId), mode.tool.picked).length === 0) return false;
    const changes = toolChanges;
    inTurn(async () => {
      if (mode.kind !== "edit" || mode.tool.kind !== "select" || toolChanges !== changes) return;
      const before = designDoc();
      const sketch = before.sketches.find((s) => s.id === sketchId);
      const ids = stillPicked(sketch, mode.tool.picked);
      if (ids.length === 0) return;
      let next: DesignDocument;
      try {
        next = await settleKept(kernel, before, deleteCurves(before, sketchId, ids), bodies);
      } catch (e) {
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      // Undo, Escape or a tool change while the kernel looked: the delete was for a sketch no longer there.
      if (mode.kind !== "edit" || mode.tool.kind !== "select" || toolChanges !== changes || designDoc() !== before) return;
      mode.tool = { ...mode.tool, picked: [], hover: null };
      sketchBox.showError("");
      applySketchEdit(next, deleteStep(sketch, ids), sketchId);
      drawSketches();
      await showOutline();
    });
    return true;
  }

  // Extrude (step 21d; UX1b, Fusion's feel): click a closed sketch in the view (or its row in the
  // browser), see the extrude as OK would make it, drag its arrow or type the distance; OK when the
  // kernel says the outline closes. Nothing is recorded until OK, as one undo step.
  /**
   * While the Extrude panel is open: the sketches it can use (before the
   * marker, not suppressed), the one chosen, the closed outlines offered in
   * the view, the distance (signed mm; null while the box holds none), the
   * chosen sketch's extrude going 1 mm (`previewSpec` turns it into any
   * distance; worked out once per sketch and document, so a drag never asks
   * for the outline again), the preview built and its arrow.
   */
  let extruding: {
    usable: ReadonlySet<string>;
    /** The flat faces of the bodies on screen it can use (UX1c), by face name, each with its sketch of the face's edges (face-extrude.ts). */
    faces: ReadonlyMap<string, FaceProfile>;
    /** The flat faces not offered, by name, with why (a face with holes until step 48). */
    refusedFaces: ReadonlyMap<string, string>;
    /** A face selected before Extrude (Fusion: select, then the command): chosen once it is offered. */
    wanted: string | null;
    /** The sketch or face chosen (a face by its name). */
    sketch: string | null;
    /** The kernel said the chosen sketch's outline closes (checkExtrude): only then is a preview built. */
    closed: boolean;
    /** The design the chosen sketch's outline was last checked in: a newer one checks and previews it again (`offerProfiles`). */
    checked: DesignDocument | null;
    offered: OfferedProfile[];
    /** Step 48: every sketch region offered, by its id in the view (extrude-regions.ts `offerId`). */
    regions: ReadonlyMap<string, RegionOffer>;
    /** The region of the chosen sketch picked (its id in the view, drawn chosen) and what its extrude saves; null while none is. */
    offer: string | null;
    region: RegionRef | null;
    distance: number | null;
    base: { doc: DesignDocument; sketch: string; region: RegionRef | null; spec: BodySpec; curves?: CurveIds } | null;
    preview: BodyView | null;
    /** The box round each body the preview's profiles make: what the extrude reaches. */
    reach: Bounds[];
    arrow: ExtrudeArrow | null;
    /** Fusion's Operation (only with Combine shown): a new body, or Join, Cut or Intersect with the bodies listed and ticked. */
    operation: ExtrudeOperation;
    /** The bodies listed for Join, Cut or Intersect (those the preview reaches), and those unticked while the panel is open. */
    choices: BodyChoice[];
    unticked: Set<string>;
    /** The sketch whose operation was picked by hand (Extrude chooses for any other drawn on a body's face, extrude-auto.ts); null for none. */
    byHand: string | null;
    /** The operation now is Extrude's own choice, for this distance and this scene; `also` the bodies it goes into besides its host. */
    auto: { distance: number; symmetric: boolean; scene: Scene | null; region: RegionRef | null; more: PickedProfile[]; also: string[] } | null;
    /** What it goes into at the lengths already asked, for these profiles in this scene. */
    reached: { base: object; more: PickedProfile[]; scene: Scene | null; memory: ReachMemory } | null;
    /** The bodies ticked by hand: a choice of Extrude's own never unticks them. */
    ticked: Set<string>;
    /** The profiles picked after the first (Ctrl, Cmd or Shift click, or Pick several; Design data version 18), each a new array when they change. */
    more: PickedProfile[];
    /** Each of those profiles' extrude going 1 mm, by its id in the view, in the design it was worked out in. */
    moreBases: Map<string, { doc: DesignDocument; spec: BodySpec; curves?: CurveIds }>;
    /** Pick several is on (a phone's Ctrl): every tap adds or takes away a profile. */
    pickMany: boolean;
    /** Up to a face (version 37): the face picked, and whether the next click in the view picks it. */
    to: Pick<EndFace, "to" | "label"> | null;
    picking: boolean;
  } | null = null;
  const extrudeBox = extrudePanel(ctx.properties, {
    distance: (typed) => extrudeDistance(signedDistance(typed)),
    flip: (typed) => extrudeDistance(signedDistance(typed)),
    // Symmetric (53a1): the same distance built centred on the plane, so the preview and arrow are built again.
    symmetric: (_on, typed) => {
      if (extruding) extruding.distance = null; // a distance the same as before still builds afresh
      extrudeDistance(signedDistance(typed));
    },
    // Through all (version 23): the preview as long as the bodies ticked reach, built afresh; the arrow is put away meanwhile.
    // Pressed for a profile on a body's face it starts into that body (a positive distance goes out of a face): out of it,
    // it reached nothing, or went on to cut the next body. Flip turns it round as ever.
    through: (on, typed) => void press.extrudeEnd("through", on, typed),
    // Through this wall only (version 37): the same, as far as the first wall.
    wall: (on, typed) => void press.extrudeEnd("wall", on, typed),
    // Up to a face (version 37): the next click in the view picks the face; let go, the distance it went is the one typed.
    to: (on, typed) => void press.extrudeEnd("to", on, typed),
    toAgain: () => void press.extrudeEnd("again", true, ""),
    clear: () => chooseProfile(null),
    ok: (typed) => void press.okExtrude(typed),
    cancel: () => cancelTool("Extrude"),
    operation: (op) => {
      if (!extruding) return;
      extruding.operation = op;
      handPicked();
      extrudeBox.showError("");
      showOperationBodies();
      showPicks();
    },
    tick: (body, on) => {
      if (!extruding) return;
      if (on) extruding.unticked.delete(body), extruding.ticked.add(body);
      else extruding.unticked.add(body), extruding.ticked.delete(body);
      showOperationBodies();
      // Through all, or through one wall: as long as the bodies ticked now reach.
      if (extrudeBox.through || extrudeBox.end === "wall") refreshPreview();
    },
    several: (on) => {
      if (extruding) extruding.pickMany = on;
    },
  });
  /**
   * Join, Cut or Intersect chosen: the bodies on screen the preview reaches,
   * as Fusion lists them, ticked unless unticked, and what OK will do (OK
   * off with none ticked). Listed again with each new preview.
   */
  function showOperationBodies() {
    const e = extruding;
    if (!e || e.operation === "new") return;
    const listed = (lastScene?.bodies ?? []).map((b) => ({ body: b.body, label: `Body ${b.place}`, bounds: b.view.bounds }));
    e.choices = e.preview === null ? [] : bodyChoices(e.reach, listed, e.unticked);
    const note = e.preview === null ? { text: OPERATION_WAITS, ready: false } : operationNote(e.operation, e.choices, touchingOnly(e.reach, listed));
    // Batch 3 (16 Dec): the preview's colour and what OK does with it, once there is a preview and a body to use it on.
    const also = (e.auto?.also ?? []).flatMap((b) => e.choices.filter((c) => c.body === b && !c.ticked).map((c) => c.label));
    extrudeBox.showBodies(e.choices, note.ready ? `${note.text} ${EXTRUDE_TINT_WORDS[e.operation]}${alsoWords(also)}` : note.text, note.ready);
  }

  /** Up to a face pressed or let go, or its face to be picked again: the next click in the view picks the face; let go, the distance it went is the one typed. */
  function goUpTo(how: "to" | "again", on: boolean, typed: string) {
    if (!extruding) return;
    Object.assign(extruding, { to: null, picking: on, auto: null }, how === "to" ? { distance: null, reached: null } : {});
    if (how === "again") extrudeBox.showTo(null);
    extrudeDistance(on ? null : signedDistance(typed));
  }
  /** The same in Edit feature: ticked, the next click picks the face; the face it had is kept for ticking it again. */
  function editUpTo(how: "to" | "again", on: boolean) {
    if (editEnd === null) return;
    if (how === "again") {
      editEnd.to = null;
      editBox.showTo(null);
    }
    editEnd.picking = on && editEnd.to === null;
    drawEditPreview();
    if (editEnd.picking) offered(offerEditFaces());
  }
  /** Through all or Through this wall only pressed or let go: into the body the profile lies on when pressed, the preview built afresh. */
  function goThrough(on: boolean, typed: string) {
    if (extruding) {
      Object.assign(extruding, { distance: null, to: null, picking: false });
      if (on) handPicked(); // going through what is cut: a Cut from now on, whichever way it is turned
    }
    const into = on && profileOnFace() && Number(typed) > 0 ? String(-Number(typed)) : typed;
    if (into !== typed) extrudeBox.showDistance(into);
    extrudeDistance(signedDistance(into));
  }

  /** The plane the face named `to` lies in on screen now, or null when no body on screen has it. */
  function endPlane(to: string): FlatFace | null {
    if (lastScene === null) return null;
    const found = findInScene(faceReference(to), lastScene);
    const hit = found.status === "found" ? sceneHit(lastScene, "face", found.index) : null;
    if (hit === null) return null;
    const { view } = lastScene.bodies[hit.body];
    const normal = view.face_normals[hit.index];
    return normal ? { normal, point: view.face_centroids[hit.index] } : null;
  }

  /** The offered faces extrude `spec` could end on: those level with its sketch, ahead or behind (all of them while there is no spec). */
  const endOffers = (faces: readonly OfferedProfile[], spec: BodySpec | null): OfferedProfile[] =>
    faces.filter((o) => o.face === true && (spec === null || canEndOn(spec, { normal: o.plane.normal, point: o.plane.origin })));

  /** A click while Up to a face waits for its face: the face clicked, or why it can't be the one (the pick goes on). */
  function pickEnd(pointer: { profile: string | null; face?: number | null }, scene: Scene | null) {
    const e = extruding;
    if (!e) return;
    const offered = pointer.profile === null ? undefined : e.faces.get(pointer.profile);
    const picked = offered ? { to: offered.face, label: offered.label } : pointer.face != null ? endFaceAt(designDoc(), scene, pointer.face, null) : null;
    if (picked === null) return;
    if ("refused" in picked) return void extrudeBox.showError(picked.refused);
    const plane = endPlane(picked.to);
    if (plane !== null && e.base !== null) {
      const ahead = aheadTo(e.base.spec, plane);
      if (ahead === "slanted") return void extrudeBox.showError(endWords("The extrude", ahead));
    }
    Object.assign(e, { to: { to: picked.to, label: picked.label }, picking: false });
    extrudeBox.showTo(picked.label);
    extrudeBox.showError("");
    showExtrudeView();
    refreshPreview();
  }

  /** The operation shown was picked by hand: Extrude chooses no more for this sketch. */
  function handPicked() {
    if (extruding) Object.assign(extruding, { byHand: extruding.sketch, auto: null });
  }

  /**
   * The bodies Extrude chooses New body or Cut against (extrude-auto.ts): those every profile's sketch is drawn on; null
   * when the choice isn't its to make (no Operation row, picked by hand for this sketch, a face picked, a sketch on a plane).
   */
  function autoHosts(): string[] | null {
    const e = extruding;
    if (!e || !combineShown() || e.sketch === null || e.byHand === e.sketch || !e.usable.has(e.sketch)) return null;
    const hosts = commonHosts(designDoc(), [e.sketch, ...e.more.map((m) => m.sketch)], lastScene);
    return hosts.length > 0 ? hosts : null;
  }

  /** Whether the operation shown is the one Extrude chose for `distance` as everything stands now. */
  const autoSettled = (distance: number): boolean => {
    const a = extruding?.auto;
    return a != null && a.distance === distance && a.symmetric === extrudeBox.symmetric && a.scene === lastScene && a.region === extruding!.region && a.more === extruding!.more;
  };

  /**
   * Chooses the operation for the profiles' prisms `specs` going `d` (signed; 0 for none yet) whose bodies' boxes are
   * `reach`: hands back what to do once the preview it goes with is shown, null when it isn't Extrude's to choose or the
   * kernel gave no answer (OK asks again, and makes nothing on a guess).
   */
  async function chooseAuto(e: NonNullable<typeof extruding>, specs: readonly BodySpec[], d: number, symmetric: boolean, reach: readonly Bounds[]): Promise<(() => void) | null> {
    const hosts = autoHosts();
    const scene = lastScene;
    if (hosts === null) return null;
    const { region, more } = e;
    if (e.reached?.base !== e.base || e.reached?.more !== more || e.reached?.scene !== scene) e.reached = { base: e.base!, more, scene, memory: new ReachMemory() };
    const memory = e.reached!.memory;
    const listed = (scene?.bodies ?? []).map((b) => ({ body: b.body, label: "", bounds: b.view.bounds }));
    const met = new Set(d === 0 ? [] : bodyChoices(reach, listed, new Set()).map((b) => b.body));
    const thin = touchingOnly(reach, listed);
    const near = (b: { body: string }): Neighbour => ({ body: b.body, handle: handlesNow[b.body], near: met.has(b.body) && !thin.has(b.body) });
    const chosen = await bodies.using(() =>
      chooseOperation(kernel, {
        specs,
        way: symmetric ? "both " : d < 0 ? "- " : "+ ",
        length: Math.abs(d),
        hosts: listed.filter((b) => hosts.includes(b.body)).map(near),
        others: listed.filter((b) => !hosts.includes(b.body)).map(near),
        memory,
        release: (h) => bodies.release(h),
      }),
    ).catch(() => null);
    if (chosen === null) return null;
    return () => {
      e.auto = { distance: d, symmetric, scene, region, more, also: chosen.also };
      // Only the host is cut: every other body reached stays unticked unless ticked by hand.
      if (chosen.operation === "cut") for (const b of met) if (b !== chosen.host && !e.ticked.has(b)) e.unticked.add(b);
      setOperation(e, chosen.operation);
    };
  }

  /** A choice of Extrude's own never outlives what it was made for: another sketch picked, on a plane or on another body. */
  function dropAuto() {
    const e = extruding;
    if (!e || e.auto === null || autoHosts() !== null) return;
    e.auto = null;
    setOperation(e, "new");
  }

  /** Extrude's own choice put in the panel, the picks' words following it. */
  function setOperation(e: NonNullable<typeof extruding>, operation: "new" | "cut") {
    if (e.operation === operation) return;
    e.operation = operation;
    extrudeBox.showOperation(operation);
    showPicks();
  }
  const sketchLabel = (id: string) => sketchItem(designDoc(), id).provenance.self.label;
  /** What the chosen `id` extrudes: a sketch of the design, or a face's sketch in the design it was offered in (UX1c). */
  const sourceOf = (id: string): { doc: DesignDocument; sketch: string; label: string; face: FaceProfile | null } => {
    const face = extruding?.faces.get(id) ?? null;
    return face ? { doc: face.doc, sketch: face.sketch, label: face.label, face } : { doc: designDoc(), sketch: id, label: sketchLabel(id), face: null };
  };

  /** Whether the profile chosen lies on a body's flat face: a face picked itself, or a sketch drawn on one. */
  const profileOnFace = (): boolean => {
    const id = extruding?.sketch ?? null;
    if (id === null) return false;
    const { doc, sketch } = sourceOf(id);
    return isFaceSketch(sketchItem(doc, sketch));
  };

  /**
   * Extrude: like Finish sketch first when a sketch is being drawn (that
   * sketch is the one chosen); else a sketch selected in the browser (picked
   * before the command, as in Fusion); else the newest. Every usable
   * sketch's closed outline is offered in the view to click.
   */
  function startExtrude() {
    if (holdUnfinished("Extrude")) return;
    leaveEdit();
    leaveMove();
    leaveCombine();
    extrudeOpenings++;
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    const editing = mode.kind === "edit" ? mode.tool.sketch : null;
    if (mode.kind !== "none") leaveSketch();
    // Extrude from inside a sketch: back to the home view, as Finish Sketch does, so the person sees what the extrude makes (Ben 11-05).
    if (editing !== null) viewport.setView("home");
    // Only sketches an extrude put in at the marker can use: before it, and not suppressed (hunt 2026-10-21).
    const sketches = doc ? doc.timeline.features.filter(isSketchItem) : [];
    const items = doc ? sketches.filter((f) => !f.suppressed && doc.timeline.features.indexOf(f) < insertAt(doc)) : [];
    const selected = selection.items.length === 1 ? readProfileReference(selection.items[0]) : null;
    // A flat face selected first is chosen once it is offered (UX1c); meanwhile nothing is.
    const wanted = editing === null && selection.items.length === 1 && selection.items[0].kind === "face" ? String(selection.items[0].id) : null;
    const chosen = items.find((f) => f.id === editing)?.id ?? items.find((f) => f.id === selected)?.id ?? (wanted ? undefined : items.at(-1)?.id) ?? null;
    extruding = { usable: new Set(items.map((f) => f.id)), faces: new Map(), refusedFaces: new Map(), wanted, sketch: chosen, closed: false, checked: null, offered: [], regions: new Map(), offer: null, region: null, distance: DEFAULT_DISTANCE, base: null, preview: null, reach: [], arrow: null, operation: "new", choices: [], unticked: new Set(), byHand: null, auto: null, reached: null, ticked: new Set(), more: [], moreBases: new Map(), pickMany: false, to: null, picking: false };
    leaveExplode(); // a tool works on the bodies where they are
    extrudeBox.show(chosen ? sketchLabel(chosen) : null, String(DEFAULT_DISTANCE), combineShown(), profileOnFace());
    toolsChanged();
    // No usable sketch: say why (a body's flat faces are still offered to click, UX1c); with no sketch at all and a body, just how to pick.
    if (items.length > 0 ? !chosen : sketches.length === 0 && (lastScene?.bodies.length ?? 0) > 0) extrudeBox.showStatus(PICK_PROFILE_STATUS, false);
    else if (items.length === 0) extrudeBox.showStatus(sketches.length > 0 ? NO_USABLE_SKETCH : NO_SKETCH, false);
    showExtrudeView();
    if (doc) offered(offerProfiles(doc, items.map((f) => f.id)));
    if (chosen) void checkExtrude(chosen);
  }

  /** The tool's panel last brought to the top of Properties. */
  let toolOnTop: HTMLElement | null = null;
  /** A tool's panel opened or closed: the shell's Undo and Redo say what they would do now (`openTool`), once this change is done. */
  function toolsChanged() {
    panel.clearPassingNote(); // a refusal naming a tool that has closed (or another opened) no longer applies
    showStart(); // the Start here path's words follow the tool open
    showHiddenSteps();
    queueMicrotask(() => {
      if (putAway) return;
      const opened = keysToTool.panel();
      if (opened !== toolOnTop && opened !== null) ctx.properties.scrollTop = 0; // a tool opens at its top, wherever the panel was scrolled (A10)
      toolOnTop = opened;
      greyExplode(); // greyed while a tool is open (A2-5)
      ctx.toolChanged?.();
    });
  }
  /**
   * The tool open now, which Undo cancels alone (issue #520, as Fusion's), or null. Nothing a tool's panel holds is
   * recorded before its OK, so cancelling it takes back everything it did. A Move that Insert or Duplicate opened on
   * what it made is that command's own (`moveAfterStep`): Undo takes the command back.
   */
  function toolToCancel(): { name: string; cancel(): void; drawing?: true } | null {
    if (!shown) return null;
    if (mode.kind === "edit" && drawingBegun()) return { name: "the shape being drawn", cancel: dropDrawing, drawing: true };
    if (mode.kind === "pick") return { name: mode.again === undefined ? "Create sketch" : "Pick a new face", cancel: () => leaveSketch() };
    if (extruding || extrudeBox.shown) return { name: "Extrude", cancel: () => leaveExtrude() };
    if (editBox.editing !== null) return { name: "Edit sizes", cancel: () => leaveEdit() };
    if (moveBox.shown && !moveAfterStep) return { name: moveBox.editing !== null ? "Edit sizes" : MOVE_VERBS[moveBox.kind], cancel: () => leaveMove() };
    if (combineBox.shown) return { name: combineBox.editing !== null ? "Edit Combine" : "Combine", cancel: () => leaveCombine() };
    if (chamferBox.shown) return { name: chamferBox.editing !== null ? "Edit sizes" : "Chamfer", cancel: () => leaveChamfer() };
    if (patternBox.shown) return { name: patternBox.editing !== null ? "Edit sizes" : "Pattern", cancel: () => leavePattern() };
    if (shellBox.shown) return { name: shellBox.editing !== null ? "Edit sizes" : "Shell", cancel: () => leaveShell() };
    if (copyBox.shown) return { name: copyBox.kind === "mirror" ? "Mirror" : "Duplicate", cancel: () => leaveCopy() };
    if (measureBox.shown) return { name: "Measure", cancel: () => measureBox.close() };
    if (constructBox.shown) return { name: "Construct", cancel: () => constructBox.close() };
    return null;
  }

  /** Whether a sketch shape is begun and not drawn (sketch-tool.ts `shapeBegun`). */
  function drawingBegun(): boolean {
    return mode.kind === "edit" && shapeBegun(mode.tool);
  }
  /** Drops what the sketch tool had begun, the tool still lit: Escape's, and Undo's with a shape half drawn. */
  function dropDrawing() {
    if (mode.kind !== "edit") return;
    mode.tool = dropBegun(mode.tool);
    mode.snap = null;
    toolChanges++;
    unlock();
    sketchBox.showError("");
    drawSketches();
  }

  /** Each opening and closing of the Extrude panel counted: an OK whose build lands after it changed is out of date (bug hunt 11-04, E2). */
  let extrudeOpenings = 0;
  function leaveExtrude() {
    extrudeOpenings++;
    extruding = null;
    extrudeBox.hide();
    viewport.showExtrude(null);
    toolsChanged();
  }

  /** What the view shows while Extrude is open: the outlines offered, the chosen one, the preview and its arrow at the distance now. */
  function showExtrudeView() {
    // Asleep or put away (an Undo before a preview build answered), the view is not this Design's to draw on (app hunt 2026-11-04).
    if (!shown) return;
    const e = extruding;
    // Edit feature's regions (48d4) stay drawn while it is open.
    if (!e) return editRegions !== null || editDrawn !== null ? drawEditPreview() : viewport.showExtrude(null);
    // Symmetric (53a1): the arrow is half the thickness long, its tip on the end cap, as `arrowOf` and `symmetricDrag` have it
    // (app-wide hunt 2026-11-14, R-2: at the whole thickness each grab of the arrow doubled the distance).
    // Through all (version 23): no length to drag, so no arrow.
    const arrow = e.arrow && e.distance !== null && extrudeBox.end === "distance" ? { ...e.arrow, distance: extrudeBox.symmetric ? Math.abs(e.distance) / 2 : e.distance } : null;
    // Up to a face waiting for its face: only the faces it could end on are offered. The face picked is drawn chosen too.
    const also = [...e.more.map((m) => m.id), ...(e.to !== null ? [e.to.to] : [])];
    viewport.showExtrude({ profiles: e.picking ? endOffers(e.offered, e.base?.spec ?? null) : e.offered, chosen: e.offer ?? e.sketch, ...(also.length > 0 ? { alsoChosen: also } : {}), preview: e.preview?.mesh ?? null, arrow, ...tintOf(e.operation) });
    viewport.element.dataset.previewTint = e.preview ? tintName(e.operation) : ""; // read by the e2e test
    // Read by the tests: the sketches it can use, the one chosen (and its region picked), and the volume of the body OK would make, as the kernel worked it out.
    const box = ctx.properties.querySelector<HTMLElement>("#extrude-panel");
    if (box) Object.assign(box.dataset, { usable: [...e.usable].join(" "), faces: [...e.faces.keys()].join(" "), chosen: e.sketch ?? "", region: e.offer ?? "", more: e.more.map((m) => m.id).join(" "), previewVolume: e.preview ? String(e.preview.volume) : "" });
  }

  /**
   * Every usable sketch that makes a closed outline, then every flat face of
   * the bodies on screen whose edges do (UX1c), offered to click (asked of
   * the kernel at once, none waiting on another). Sketches come first, so a
   * sketch drawn on a face wins a click on both.
   */
  /** Extrude's or Edit feature's outlines still being worked out on the kernel, which a click on one waits for: clicked as the panel opened, it was for nothing yet. */
  let offering: Promise<void> | null = null;
  function offered(work: Promise<void>) {
    const done: Promise<void> = work.finally(() => void (offering === done && (offering = null)));
    offering = done;
  }
  /** Every flat face of the bodies in `scene` whose edges make a closed outline, by name, each to click; and why the others aren't offered. */
  async function offerFaces(doc: DesignDocument, scene: Scene | null): Promise<{ faces: Map<string, FaceProfile>; refusedFaces: Map<string, string>; offers: OfferedProfile[] }> {
    const faces = new Map<string, FaceProfile>();
    const refusedFaces = new Map<string, string>();
    for (const f of sketchableFaces(scene)) {
      const made = faceProfile(doc, scene, f);
      if (made !== null && !("refused" in made)) faces.set(made.face, made);
    }
    // A face with holes (48d2) is offered as the region of its edges that is the face, holes and all; a face whose edges make
    // no such region is not offered, and a click on it says why.
    const offers = await Promise.all([...faces.values()].map(async (f): Promise<OfferedProfile | null> => {
      try {
        const sketch = f.doc.sketches.find((s) => s.id === f.sketch)!;
        const out = await askOutline(kernel, sketchCurves(sketch));
        if ("closed" in out) return { id: f.face, plane: f.plane, outline: out.closed, face: true };
        const region = /separate loops/.test(out.open) ? await faceRegion(kernel, f, sketch) : { refused: faceOpen(out.open) };
        if ("outline" in region) {
          faces.set(f.face, { ...f, region: region.ref });
          return { id: f.face, plane: f.plane, outline: region.outline, face: true };
        }
        refusedFaces.set(f.face, region.refused);
      } catch (e) {
        refusedFaces.set(f.face, `This face can't be extruded: ${e instanceof Error ? e.message : String(e)}`);
      }
      return null;
    }));
    return { faces, refusedFaces, offers: offers.filter((p) => p !== null) };
  }
  async function offerProfiles(doc: DesignDocument, ids: readonly string[]) {
    const scene = lastScene;
    const faceOffers = offerFaces(doc, scene);
    // Every region of every usable sketch (step 48), each shaded to click; the ones that can't be extruded marked.
    const offered = (
      await Promise.all(ids.map(async (id): Promise<RegionOffer[]> => {
        const sketch = doc.sketches.find((s) => s.id === id);
        if (!sketch) return [];
        try {
          return (await regionOffers(kernel, sketch, sketchPlane(doc, id, placedNow))).offers;
        } catch {
          return []; // a sketch the kernel refuses is not offered; its status says why when it is chosen
        }
      }))
    ).flat();
    const { faces, refusedFaces, offers: facesOffered } = await faceOffers;
    if (!extruding || designDoc() !== doc) return;
    extruding.offered = [...offered, ...facesOffered];
    extruding.regions = new Map(offered.map((o) => [o.id, o]));
    // The region picked keeps its place in the view by its curves (an id in the view can move when a region comes or goes).
    if (extruding.sketch !== null && extruding.region !== null) extruding.offer = offerOf(offered, extruding.sketch, extruding.region)?.id ?? null;
    // So do the others picked (version 18); one gone from the design is let go.
    const more = extruding.more.flatMap((m) => {
      const o = m.region === null ? undefined : offerOf(offered, m.sketch, m.region);
      return o === undefined || o.refused !== undefined ? [] : [{ ...m, id: o.id }];
    });
    if (more.length !== extruding.more.length || more.some((m, k) => m.id !== extruding!.more[k].id)) {
      extruding.more = more;
      showPicks();
      refreshPreview();
    }
    const before = extruding.faces;
    extruding.faces = new Map(facesOffered.map((p) => [p.id, faces.get(p.id)!]));
    extruding.refusedFaces = refusedFaces;
    // Offered again from a newer scene: a face chosen from the old one is checked and previewed again from its new
    // outline, or let go if this scene has no such flat face.
    const was = extruding.sketch;
    if (was !== null && before.has(was)) {
      if (!extruding.faces.has(was)) chooseProfile(null);
      else if (before.get(was) !== extruding.faces.get(was)) void checkExtrude(was);
    } else if (was !== null && extruding.usable.has(was) && extruding.checked !== null && extruding.checked !== doc) {
      // A sketch chosen before the design changed (a size typed: the face under it moved, its projected edges changed
      // shape): its outline is checked and previewed again, so OK makes the body shown (extrude hunt 2026-11-01).
      Object.assign(extruding, { closed: false, base: null, preview: null });
      void checkExtrude(was);
    }
    const wanted = extruding.wanted;
    extruding.wanted = null;
    // A sketch drawn on the face selected beats the face under it (with Combine shown).
    const drawn = wanted !== null && extruding.sketch === null && combineShown() ? sketchOnFace(doc, wanted, new Set(offered.filter((o) => o.refused === undefined).map((o) => o.sketch)), scene) : null;
    if (drawn !== null) chooseProfile(drawn);
    else if (wanted !== null && extruding.sketch === null && extruding.faces.has(wanted)) chooseProfile(wanted);
    else if (extruding.sketch === null && extruding.offered.length === 0 && ids.length === 0) extrudeBox.showStatus(doc.sketches.length > 0 ? NO_USABLE_SKETCH : NO_SKETCH, false);
    showExtrudeView();
  }

  /**
   * Another sketch chosen (a click in the view, its row in the browser, or ✕ for none): its preview and arrow start
   * again. The other profiles picked go (a plain click picks one, as Fusion's), unless `keepMore` (the first of
   * several taken away, `addProfile`).
   */
  function chooseProfile(id: string | null, keepMore = false) {
    const e = extruding;
    // A sketch region (step 48): its sketch is chosen with it; one that can't be extruded says why and changes nothing.
    const offer = id === null ? undefined : e?.regions.get(id);
    if (e && offer?.refused !== undefined) return void extrudeBox.showError(regionRefusedWords(sketchLabel(offer.sketch), offer.refused));
    const sketch = offer?.sketch ?? id;
    if (!e || (sketch !== null && !e.usable.has(sketch) && !e.faces.has(sketch))) return;
    const dropMore = !keepMore && e.more.length > 0;
    if (dropMore) e.more = [];
    if (e.sketch === sketch && (offer === undefined || e.offer === offer.id)) {
      if (dropMore) showPicks(), refreshPreview();
      return;
    }
    // A face with holes extrudes its region (48d2), saved like a sketch region's.
    Object.assign(e, { sketch, offer: offer?.id ?? null, region: offer?.ref ?? (sketch === null ? null : e.faces.get(sketch)?.region) ?? null, closed: false, checked: null, base: null, preview: null, arrow: null });
    id = sketch;
    dropAuto();
    extrudeBox.showProfile(picksLabel(), profileOnFace());
    extrudeBox.showError("");
    if (id) void checkExtrude(id);
    else extrudeBox.showStatus(PICK_PROFILE_STATUS, false);
    showExtrudeView();
  }

  /** The distance typed, flipped or dragged to (signed mm, null for none): the arrow moves at once, the preview follows. */
  function extrudeDistance(d: number | null) {
    const e = extruding;
    if (!e) return;
    e.distance = d;
    // Under 0.001 mm or over 1 km: refused in OK's words, never sent to the kernel (extrude hunt 2026-11-01).
    const refused = d === null ? null : distanceRefused(d);
    extrudeBox.showError(refused ?? "");
    if (d === null || refused !== null) e.preview = null;
    showExtrudeView();
    if (refused !== null) return;
    if (d !== null) refreshPreview();
  }

  // The pointer while Extrude is shown (UX1b): a click on an offered outline chooses it (one on
  // none keeps the choice, as Fusion does); the arrow dragged sets the distance in whole mm.
  /** What the arrow's drag now under way began from, in which Extrude; null between drags. */
  let arrowFrom: { of: object; typed: string; distance: number | null } | null = null;
  /** The profile is a sketch's, and one that can be extruded; while one of a sketch's several shapes is still to be picked, nothing is in use yet. */
  const sketchInUse = (): boolean => {
    const e = extruding;
    if (!e || e.sketch === null || e.faces.has(e.sketch)) return false;
    return e.closed || [...e.regions.values()].filter((o) => o.sketch === e.sketch && o.refused === undefined).length === 1;
  };
  const onExtrudePointer: SharedViewport["onExtrudePointer"] = (pointer) => void (pointer.kind === "pick" ? press.extrudePick(pointer, lastScene) : extrudePointer(pointer));
  const extrudePointer = (pointer: ExtrudePointer, scene: Scene | null = lastScene) => {
    // Chamfer's arrow (Ben, 2026-11-16): its drag sets the distance; its clicks pick edges through onPick.
    if (chamferBox.shown && chamferShowing) return void (pointer.kind === "drag" && chamferDrag(pointer.distance, pointer.done, pointer.cancelled === true));
    if (!extruding) {
      if (editEnd?.picking && pointer.kind === "pick") return pickEditEnd(pointer, scene);
      if (editRegions !== null && pointer.kind === "pick" && pointer.profile !== null) pickEditRegion(pointer.profile);
      return;
    }
    if (pointer.kind === "pick") {
      if (extruding.picking) return pickEnd(pointer, scene);
      // Ctrl, Cmd or Shift held, or Pick several on: adds the profile, or takes it away (version 18).
      if (pointer.profile !== null && (pointer.add === true || extruding.pickMany)) return void addProfile(pointer.profile);
      // A face beside the sketch in use never takes its place unasked: a cut would take the whole face with it.
      if (extruding.faces.has(pointer.profile ?? "") && sketchInUse()) return void extrudeBox.showError(stillUsing(sketchLabel(extruding.sketch!)), false);
      if (pointer.profile !== null) return void chooseProfile(pointer.profile);
      // On no outline but on a face that can't be extruded (a curved one, one with holes): say why, keeping the choice.
      const made = pointer.face != null ? faceProfile(designDoc(), lastScene, pointer.face) : null;
      const why = made === null ? undefined : "refused" in made ? made.refused : extruding.refusedFaces.get(made.face);
      if (why) extrudeBox.showError(why);
      return;
    }
    const from = arrowFrom?.of === extruding ? arrowFrom : { of: extruding, typed: extrudeBox.typed, distance: extruding.distance };
    arrowFrom = pointer.done ? null : from;
    // Through all, one wall and up to a face have no arrow (a drag begun before one was pressed changes nothing).
    if (extrudeBox.end !== "distance") return;
    extrudeBox.dragging(!pointer.done); // the distance box glows while the arrow is held
    // A drag called off (a call, a pinch that began on the arrow) puts back what was typed, word for word.
    if (pointer.cancelled) {
      if (extruding.distance === from.distance) return;
      extrudeBox.showDistance(from.typed);
      return extrudeDistance(from.distance);
    }
    // Symmetric (53a1): the arrow is half the thickness long, so its tip at s is a distance of 2s.
    const d = extrudeBox.symmetric ? symmetricDrag(pointer.distance, snapDistance) : snapDistance(pointer.distance);
    if (d === extruding.distance) return;
    extrudeBox.showDistance(String(d));
    extrudeDistance(d);
  };

  /**
   * Builds the preview for the distance now, at most one at a time: a
   * change while one builds asks for one more after it, so a fast drag
   * never queues a build per pointer move. The built body is freed at once;
   * only its view is kept. A preview the kernel refuses (a distance too
   * long) shows why, and OK says it again.
   */
  let previewing = false;
  let previewAgain = false;
  /** The preview build now under way, for an OK that waits for the operation it chooses. */
  let previewWork: Promise<void> = Promise.resolve();
  function refreshPreview() {
    if (previewing) return void (previewAgain = true);
    previewing = true;
    previewWork = buildPreview().finally(() => {
      previewing = false;
      if (previewAgain) {
        previewAgain = false;
        refreshPreview();
      }
    });
  }
  async function buildPreview() {
    const e = extruding;
    const id = e?.sketch;
    const end = extrudeBox.end;
    // Up to a face finds its own distance, below, once there is a face.
    let d = end === "to" ? (e?.to ? 0 : null) : e?.distance;
    if (!e || !id || !e.closed || d === null || d === undefined || distanceRefused(d) !== null) return;
    const to = e.to;
    // A face's sketch lives in the design it was offered in (UX1c), a sketch in the design now.
    const { doc, sketch } = sourceOf(id);
    const region = e.region;
    try {
      if (e.base?.doc !== doc || e.base.sketch !== id || e.base.region !== region) {
        const made = extrudeSketch(doc, sketch, 1, false, region ?? undefined);
        const { spec, curves } = await featureBuild(kernel, made.doc, made.doc.timeline.features.find((f) => f.id === made.id)!);
        if (extruding !== e || e.sketch !== id || e.region !== region) return;
        e.base = { doc, sketch: id, region, spec, ...(curves ? { curves } : {}) };
      }
      // At 0 mm (where Extrude starts) nothing is drawn, but the arrow still stands on the profile: it is found from a 1 mm build.
      const both = extrudeBox.symmetric;
      const through = end === "through" || end === "wall";
      // The other profiles picked (version 18), each built as its own extrude, then joined as OK's rebuild joins them
      // (SL #632 item 3: drawn apart, an overlap was counted twice in the preview's volume).
      const extras = e.more;
      const prisms: { spec: BodySpec; curves?: CurveIds }[] = [e.base];
      for (const m of extras) {
        let b = e.moreBases.get(m.id);
        if (b?.doc !== doc) {
          const made = extrudeSketch(doc, m.sketch, 1, false, m.region ?? undefined);
          const { spec, curves } = await featureBuild(kernel, made.doc, made.doc.timeline.features.find((f) => f.id === made.id)!);
          b = { doc, spec, ...(curves ? { curves } : {}) };
          e.moreBases.set(m.id, b);
        }
        prisms.push(b);
      }
      const stale = () => extruding !== e || e.sketch !== id || e.region !== region || e.more !== extras || extrudeBox.symmetric !== both || extrudeBox.end !== end || e.to !== to;
      /** No preview, and the words why its end can't be found. */
      const refuseEnd = (words: string) => {
        if (stale()) return;
        e.preview = null;
        extrudeBox.showError(words);
        showOperationBodies();
        showExtrudeView();
      };
      // Up to a face (version 37): each profile from its own sketch's plane to the face's, the way the first one lies, as the
      // rebuild measures it (found-end.ts). The signed distance is the panel's from here on, kept if the face is let go.
      let ends: number[] | null = null;
      if (end === "to") {
        if (stale()) return;
        const plane = endPlane(to!.to);
        const ahead = plane === null ? null : aheadTo(prisms[0].spec, plane);
        const sign = typeof ahead === "number" && ahead < 0 ? -1 : 1;
        const all = plane === null ? ["lost" as const] : prisms.map((p) => distanceTo(previewSpec(p.spec, sign), plane));
        const why = all.find((x) => typeof x === "string");
        if (why !== undefined) {
          e.distance = null;
          return refuseEnd(why === "behind" ? TO_BETWEEN : endWords("The extrude", why));
        }
        ends = (all as number[]).map((x) => sign * x);
        d = ends[0];
        e.distance = d;
        extrudeBox.showDistance(String(d));
      }
      const at = d === 0 ? 1 : d;
      /** The bodies the profiles make, each going its own signed distance. */
      const viewsAt = async (far: readonly number[]): Promise<BodyView[]> => {
        if (prisms.length > 1) return unitedViews(kernel, prisms.map((p, k) => ({ spec: previewSpec(p.spec, far[k], both), ...(p.curves ? { curves: p.curves } : {}) })));
        const handle = await kernel.call("body_build", previewSpec(prisms[0].spec, far[0], both));
        return [await kernel.call("body_view", handle).finally(() => void bodies.release(handle))];
      };
      // Through all (version 23), the rebuild's own rule (rebuild.ts `throughNow`: each profile from its own sketch's plane) on
      // the bodies on screen: first as long as every body not unticked reaches, to find the bodies listed; then as long as
      // those listed and ticked reach.
      let views: BodyView[];
      try {
        if (!through) views = await viewsAt(ends ?? prisms.map(() => at));
        else {
          const sign = at < 0 ? -1 : 1;
          const listed = (lastScene?.bodies ?? []).map((b) => ({ body: b.body, label: `Body ${b.place}`, bounds: b.view.bounds }));
          // Through one wall (version 37): the first wall of the same bodies, found by the kernel as the rebuild finds it.
          const lengths = async (picked: readonly { body: string; bounds: Bounds }[]): Promise<number[] | string> => {
            const one = async (p: { spec: BodySpec }): Promise<number | string> => {
              const spec = previewSpec(p.spec, sign);
              if (end === "wall") return (await bodies.using(() => endLength("wall", spec, bodiesNow, picked.map((b) => b.body), "The extrude", bodies))) ?? endWords("The extrude", "no-wall");
              const d = throughDistance(spec, picked.map((b) => b.bounds));
              return typeof d === "string" ? throughWords("The extrude", d) : d;
            };
            const all = await Promise.all(prisms.map(one));
            return all.find((d) => typeof d === "string") ?? (all as number[]).map((d) => sign * d);
          };
          const first = await lengths(listed.filter((b) => !e.unticked.has(b.body)));
          if (typeof first === "string") return refuseEnd(first);
          views = await viewsAt(first);
          const ticked = new Set(tickedBodies(bodyChoices(views.map((v) => v.bounds), listed, e.unticked)));
          const then = await lengths(listed.filter((b) => ticked.has(b.body)));
          if (typeof then !== "string" && then.some((d, k) => d !== first[k])) views = await viewsAt(then);
          if (!stale()) extrudeBox.showError("");
        }
      } catch (err) {
        if (prisms.length === 1) throw err;
        // Each prism builds (a profile that can't let go above), so a refusal here is of joining them, which OK would refuse
        // in the same words: the picks stay, with no preview under the words (as for a refused distance).
        if (extruding !== e || e.sketch !== id || e.region !== region || e.more !== extras || e.distance !== d) return;
        e.preview = null;
        extrudeBox.showError(err instanceof Error ? err.message : String(err));
        return void showExtrudeView();
      }
      const view = joinedView(views);
      // Out of date: another sketch or region chosen or the panel closed. A newer distance only means another build follows.
      if (stale()) return;
      // New body or Cut, chosen for what this preview goes into (extrude-auto.ts), before it is shown.
      let choose: (() => void) | null = null;
      if (!through) {
        choose = await chooseAuto(e, prisms.map((p, k) => previewSpec(p.spec, ends?.[k] ?? at, both)), d, both, views.map((v) => v.bounds));
        if (stale()) return;
      }
      // A distance refused since this build began (extrudeDistance said why) shows no preview under the words.
      e.preview = e.distance === null || d === 0 || distanceRefused(e.distance) !== null ? null : view;
      e.reach = views.map((v) => v.bounds);
      e.arrow = arrowOf(view, d === 0 ? 1 : d, both) ?? e.arrow;
      if (e.byHand !== e.sketch) choose?.();
      showOperationBodies();
    } catch (err) {
      // Out of date too when another region was picked since (48d hunt): its words are not this one's.
      if (extruding !== e || e.sketch !== id || e.region !== region || extrudeBox.end !== end || e.to !== to || (e.distance !== d && end !== "to")) return;
      // A profile picked after the first that can't be built: let go of it, saying why (the first's preview builds again).
      if (e.more.length > 0) {
        e.more = [];
        showPicks();
        refreshPreview();
      }
      e.preview = null;
      extrudeBox.showError(err instanceof Error ? err.message : String(err));
    }
    showExtrudeView();
  }

  /** Says whether the chosen sketch makes a closed outline (OK on, and its preview built) or the kernel's reason it doesn't (OK off). */
  const extrudeOutline = latestOnly((curves: ReturnType<typeof sketchCurves>) => askOutline(kernel, curves));
  async function checkExtrude(id: string) {
    const source = sourceOf(id);
    const sketch = source.doc.sketches.find((s) => s.id === source.sketch);
    if (!sketch) return;
    const name = source.label;
    if (extruding?.sketch === id) extruding.checked = source.doc;
    extrudeBox.showStatus(sketch.curves.length === 0 ? `${name} has nothing drawn yet.` : `Checking ${name}…`, false);
    if (sketch.curves.length === 0) return;
    // Only projected curves, none joining another: the outline leaves them all out, so the kernel would be asked about no
    // curves and say none are drawn (extrude hunt 2026-11-01); say why, as the sketch panel and the rebuild do.
    const projectedOnly = projectedOpen(sketch);
    if (projectedOnly !== null) return extrudeBox.showStatus(`${name} can't be extruded: ${projectedOnly}.`, false);
    try {
      if (!source.face) return await checkRegions(id, sketch, name);
      // A face with holes: the region that is the face was found when it was offered (48d2).
      if (source.face.region !== undefined) {
        if (extruding?.sketch !== id) return;
        Object.assign(extruding, { region: source.face.region, closed: true });
        extrudeBox.showStatus("", true);
        return refreshPreview();
      }
      const { current, value } = await onceMoreAfterRestart(() => extrudeOutline(sketchCurves(sketch)));
      if (!current || extruding?.sketch !== id) return;
      if ("closed" in value) {
        extrudeBox.showStatus("", true);
        extruding.closed = true;
        refreshPreview();
      } else extrudeBox.showStatus(`${name} can't be extruded: ${openWords(value.open)}.`, false);
    } catch (e) {
      if (extruding?.sketch === id) extrudeBox.showStatus(`${name} can't be extruded: ${e instanceof Error ? e.message : String(e)}`, false);
    }
  }

  /**
   * A sketch chosen (step 48): its region picked, found again by its curves
   * (OK on, and its preview built); else its only region, picked for it (as
   * a sketch of one outline always was); else how many it has, to click
   * one; or the kernel's reason it has none (OK off). A region that can't
   * be extruded says why.
   */
  const extrudeRegions = latestOnly((sketch: Sketch, plane: Plane) => regionOffers(kernel, sketch, plane));
  async function checkRegions(id: string, sketch: Sketch, name: string) {
    const { current, value } = await onceMoreAfterRestart(() => extrudeRegions(sketch, sketchPlane(designDoc(), id, placedNow)));
    const e = extruding;
    if (!current || !e || e.sketch !== id) return;
    const { offers, why } = value;
    let offer = e.region === null ? undefined : offerOf(offers, id, e.region);
    if (offer === undefined && offers.length === 1) offer = offers[0];
    if (offer === undefined || offer.refused !== undefined) Object.assign(e, { offer: null, region: null });
    if (offer?.refused !== undefined) extrudeBox.showStatus(regionRefusedWords(name, offer.refused), false);
    else if (offer !== undefined) {
      Object.assign(e, { offer: offer.id, region: offer.ref, closed: true });
      extrudeBox.showStatus(e.more.length > 0 ? severalWords(e.more.length + 1, e.operation) : "", true);
      refreshPreview();
    } else if (offers.length === 0) extrudeBox.showStatus(`${name} can't be extruded: ${openWords(why ?? "it has no closed outline")}.`, false);
    else extrudeBox.showStatus(pickRegionWords(name), false);
    showExtrudeView();
  }

  /** The panel's profile row: the one profile's name, or "3 selected" for several (version 18). */
  function picksLabel(): string | null {
    const e = extruding;
    if (!e) return null;
    return pickedWords({ first: e.sketch === null ? null : { id: e.offer ?? e.sketch, sketch: e.sketch, region: e.region }, more: e.more }, e.sketch === null ? null : sourceOf(e.sketch).label);
  }

  /** The profiles picked shown again: the panel's row and, with several all closed, the status line. */
  function showPicks() {
    const e = extruding;
    if (!e) return;
    extrudeBox.showProfile(picksLabel(), profileOnFace());
    if (e.more.length > 0 && e.closed) extrudeBox.showStatus(severalWords(e.more.length + 1, e.operation), true);
    showExtrudeView();
  }

  /**
   * A click with Ctrl, Cmd or Shift held, or any while Pick several is on
   * (version 18, Fusion's Ctrl-click): the sketch region is added to the
   * profiles picked, or taken away when picked already (`togglePick`); the
   * first taken away makes the next one first. A flat face extrudes alone
   * for now (`FACE_ALONE`), and a region that can't be extruded says why.
   */
  function addProfile(id: string) {
    const e = extruding;
    if (!e) return;
    const offer = e.regions.get(id);
    const faceFirst = e.sketch !== null && e.faces.has(e.sketch);
    if (offer === undefined || faceFirst) {
      if (e.sketch === null || (faceFirst && e.sketch === id)) return chooseProfile(e.sketch === id ? null : id);
      return void extrudeBox.showError(FACE_ALONE);
    }
    if (offer.refused !== undefined) return void extrudeBox.showError(regionRefusedWords(sketchLabel(offer.sketch), offer.refused));
    if (!e.usable.has(offer.sketch)) return;
    // A sketch chosen whose region isn't picked yet (it has several) counts as nothing picked.
    const first: PickedProfile | null = e.sketch === null || e.offer === null ? null : { id: e.offer, sketch: e.sketch, region: e.region };
    const next = togglePick({ first, more: e.more }, { id: offer.id, sketch: offer.sketch, region: offer.ref });
    extrudeBox.showError("");
    e.more = next.more;
    if (next.first?.id !== first?.id) return chooseProfile(next.first?.id ?? null, true);
    dropAuto();
    showPicks();
    refreshPreview();
  }

  /**
   * OK: the kernel builds the extrude first; only one that builds is
   * recorded, as one undo step ("Extrude Sketch 1"; a face's sketch and its
   * extrude together, "Extrude Face of Box 1", UX1c). A negative distance
   * goes the other way (recorded as Flip). A refused distance keeps the
   * panel open and says why.
   */
  async function finishExtrude(typed: string) {
    const id = extruding?.sketch;
    if (!id) return;
    const opened = extrudeOpenings;
    // Up to a face (version 37): as far as the preview found it; the panel says why while it finds none.
    const end = extrudeBox.end;
    if (end === "to") {
      while (previewing) await previewWork;
      if (extrudeOpenings !== opened || extruding?.sketch !== id || extrudeBox.end !== end) return;
      if (extruding.to === null || extruding.distance === null) return;
      typed = String(extruding.distance);
    }
    const to = extruding!.to;
    const distance = Number(typed);
    if (typed.trim() === "" || !Number.isFinite(distance)) return extrudeBox.showError("Type the distance in mm.");
    if (distance === 0) return extrudeBox.showError(ZERO_OK);
    // Under 0.001 mm or over 1 km, either way: the one rule for typed lengths, in short words (1e300 gave the kernel's
    // 350-character refusal, weak-spot hunt 10-29).
    const tooFar = lengthRefused(Math.abs(distance));
    if (tooFar !== null) return extrudeBox.showError(`The distance${tooFar.slice("A length".length)}`);
    // The operation is Extrude's to choose: chosen for this very distance before anything is made, however fast OK came.
    for (let tries = 0; autoHosts() !== null && !autoSettled(distance); tries++) {
      if (tries === 2) return extrudeBox.showError(REACH_UNKNOWN);
      if (!previewing) {
        if (extruding!.distance !== distance) extrudeDistance(distance);
        else refreshPreview();
      }
      while (previewing) await previewWork;
      if (extrudeOpenings !== opened || extruding?.sketch !== id) return;
    }
    const before = designDoc();
    const source = sourceOf(id);
    const region = extruding?.region ?? null;
    // A face offered in another design is out of date (that design changed since).
    if (source.face && source.face.from !== before) return extrudeBox.showError(EXTRUDE_CHANGED);
    // Join, Cut or Intersect (with Combine shown): the bodies ticked, which the kernel's boolean must take (else the panel says why).
    const operation = extruding?.operation ?? "new";
    const choice = operation === "new" ? null : { operation, bodies: tickedBodies(extruding?.choices ?? []) };
    // The other profiles picked (version 18), as the extrude saves them.
    const picked = extruding?.more ?? [];
    const more = picked.map((m) => ({ sketch: m.sketch, ...(m.region ? { region: m.region } : {}) }));
    if (choice !== null && choice.bodies.length === 0) return extrudeBox.showError(`Tick a body to ${operation === "join" ? "join to" : operation} first.`);
    let made: ReturnType<typeof extrudeSketch>;
    let misses: Miss[] = [];
    // The design with the pieces the check made numbered, recorded by this OK (SL #622 item 7).
    let numbered: DesignDocument | undefined;
    try {
      // Symmetric (53a1): the whole thickness, never flipped.
      const both = extrudeBox.symmetric;
      made = extrudeSketch(source.doc, source.sketch, Math.abs(distance), !both && distance < 0, region ?? undefined, choice, more);
      if (both) made = { ...made, doc: setExtrudeSymmetric(made.doc, true, made.id) };
      // Through all (version 23): the distance typed kept for when it is let go; the rebuild finds its length.
      // Through one wall or up to a face (version 37) the same.
      if (end !== "distance") made = { ...made, doc: setExtrudeEnd(made.doc, end === "to" ? { to: to!.to } : end, made.id) };
      // Asked once more on a fresh kernel when a restart cut it off (issue #627 item 13: OK had to be pressed twice).
      await onceMoreAfterRestart(async () => buildSpec(kernel, await featureSpec(kernel, made.doc, made.doc.timeline.features.find((f) => f.id === made.id)!)));
      // Several profiles are joined only in the rebuild (SL #611 C1): the whole item is built before it is recorded.
      // So is one going up to a face: the rebuild finds the face by its name.
      if (choice !== null || more.length > 0 || end === "to") {
        const checked = await onceMoreAfterRestart(() => checkedItem(kernel, made.doc, made.id));
        if (checked.refused !== null) throw new Error(checked.refused);
        misses = checked.misses;
        numbered = checked.numbered;
      }
    } catch (e) {
      if (extrudeOpenings === opened && extruding?.sketch === id && extruding.region === region && extruding.more === picked) extrudeBox.showError(e instanceof Error ? e.message : String(e));
      return;
    }
    // A Cut or Join that reaches nothing (#521): asked first, as a Combine's; Cancel leaves the panel open.
    if (choice !== null && choice.operation !== "intersect" && misses.length > 0 && extrudeOpenings === opened && extruding?.sketch === id && extruding.region === region && designDoc() === before) {
      if (!(await askExtrudeMisses(made.doc, made.id, choice.operation, misses))) return;
    }
    // Closed or opened again, another sketch chosen, or something else changed the design, while the kernel worked: this extrude is out of date.
    // Another region of the sketch picked meanwhile is another sketch chosen (48d hunt): the one picked last is what OK makes.
    if (extrudeOpenings !== opened || extruding?.sketch !== id || extruding.region !== region || extruding.more !== picked || extrudeBox.end !== end || extruding.to !== to) return;
    if (designDoc() !== before) return extrudeBox.showError(EXTRUDE_CHANGED);
    leaveExtrude();
    shape = "sketch-extrude";
    putSize(SIZE_KEYS.indexOf("height"), String(Math.abs(distance)));
    boxesPart = made.id;
    // Recorded as update starts (before its first wait), so the Undo held for this OK (`hold`) can go while it shows.
    // SL #611 C6: every sketch its profiles come from is hidden, not only the first's.
    const madeItem = made.doc.timeline.features.find((x) => x.id === made.id)!;
    const hidden = extrudeSketches(madeItem).reduce((d, sk) => usedSketchHidden(d, sk), numbered ?? made.doc);
    void update(source.face ? `Extrude ${source.label}` : extrudeStep(before, id), undefined, hidden);
  }

  const EXTRUDE_CHANGED = "The design changed while the Extrude was checked: nothing was changed. Press OK again.";
  /** Asks whether to record operation extrude `id` of `doc` whose Cut or Join changes nothing (#521); true to record. */
  function askExtrudeMisses(doc: DesignDocument, id: string, op: "cut" | "join", misses: readonly Miss[]): Promise<boolean> {
    const f = doc.timeline.features.find((x) => x.id === id)!;
    const own = bodyIdOf(id);
    const label = f.provenance.self.label;
    const name = bodyNamer(doc, (b) => {
      if (b === own) return label;
      const item = doc.timeline.features.find((x) => x.id === bodyItem(b));
      return item === undefined ? b : isPiece(b) ? `a piece of ${itemName(item)}` : itemName(item);
    });
    // A wait for the person, not work (SL #397): the OK asking stays held, but nothing runs until the answer.
    return ctx.history.asking(missAsk.ask(askWords(op, misses, name, { kind: "extrude", label, own, cuts: cutBodies(extrudeOperation(f)?.bodies ?? [], misses) })));
  }

  /** What the bodies list says before the preview shows where the extrude reaches. */
  const OPERATION_WAITS = "Type a distance or drag the arrow: the bodies the extrude reaches are listed here.";

  // Edit feature (step 25a2): an earlier feature's sizes from its timeline item or browser row.
  const editBox = featureEditPanel(ctx.properties, {
    ok: (typed, flip, symmetric) => void press.okEdit(typed, flip, symmetric),
    cancel: () => cancelTool("Edit"),
    operation: (op) => {
      if (editOps === null) return;
      editOps.operation = op;
      showEditBodies();
      scheduleEditPreview();
    },
    tick: (body, on) => {
      if (editOps === null) return;
      if (on) editOps.unticked.delete(body);
      else editOps.unticked.add(body);
      showEditBodies();
      if (editBox.through === true || editBox.wall === true) scheduleEditPreview(); // as long as the bodies ticked now reach
    },
    // Up to a face (version 37): ticked, the next click in the view picks the face; the face it had is kept for ticking it again.
    to: (on) => void press.editUpTo("to", on),
    toAgain: () => void press.editUpTo("again", true),
    sizes: (typed, flip, symmetric) => (void reachAgain(typed, flip, symmetric), scheduleEditPreview()),
  });
  /**
   * Edit feature's live preview (edit-preview.ts; Ben, 16 Dec 2026): the item's own body built again at the sizes
   * typed, drawn in place of the old body when nothing after it changes that body, else see-through (red for a Cut)
   * over the bodies as they are; null while there is none (nothing typed yet, sizes that build nothing, Through all).
   */
  let editDrawn: { id: string; views: BodyView[]; way: EditPreviewWay; op: string | null } | null = null;
  /** Each preview asked counted: an answer for older sizes never draws over newer ones. */
  let editPreviewAsks = 0;
  let editTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleEditPreview() {
    if (editTimer !== null) clearTimeout(editTimer);
    editTimer = setTimeout(() => ((editTimer = null), void refreshEditPreview()), EDIT_TYPING_MS);
  }
  async function refreshEditPreview() {
    const id = editBox.editing;
    if (id === null) return;
    const asked = ++editPreviewAsks;
    const opened = editOpenings;
    const doc = designDoc();
    const current = () => asked === editPreviewAsks && editOpenings === opened && designDoc() === doc && editBox.editing === id;
    const { typed, flip, symmetric } = editBox.typedNow;
    let views: BodyView[];
    try {
      const read = readTyped(editableFeature(doc, id).keys, typed);
      if (!("sizes" in read)) return setEditDrawn(null, NO_BUILD_WORDS);
      // The item as OK records it (finishEdit): Through all let go first, then the sizes, the operation, Through all ticked last.
      if (editBox.to === true && editEnd?.to == null) return setEditDrawn(null, null); // its own box says so
      let next = editFeature(endLetGo(doc, id), id, read.sizes, flip, editRegions?.id === id ? (editRegions.picked ?? undefined) : undefined, symmetric);
      const op = editOps?.id === id ? editBox.operation : null;
      if (op !== null && editOps !== null && (op === "new" || editOps.candidates !== null)) next = setExtrudeOperation(next, id, op === "new" ? null : { operation: op, bodies: tickedBodies(editOps.choices) });
      next = endTaken(next, id);
      const item = next.timeline.features.find((f) => f.id === id)!;
      const made = await itemViews(kernel, next, item, lengthBefore(doc, item));
      if (!current()) return;
      if (typeof made === "string") return setEditDrawn(null, made);
      views = made;
    } catch {
      if (current()) setEditDrawn(null, NO_BUILD_WORDS);
      return;
    }
    if (!current()) return;
    const item = doc.timeline.features.find((f) => f.id === id)!;
    const op = editOps?.id === id ? editBox.operation : (extrudeOperation(item)?.operation ?? null);
    // Drawn in place only when every body it makes is on screen: one hidden would be drawn though OK keeps it hidden.
    const onScreen = new Set(lastScene?.bodies.map((b) => b.body));
    const own = ownBodies(id);
    const bodiless = isOperationExtrude(item) && resultsNow[id]?.status === "built";
    const plan = editPreviewPlan(op, laterChanges(doc, id), { drawn: own.some((b) => onScreen.has(b)), all: own.every((b) => onScreen.has(b)), bodiless });
    setEditDrawn({ id, views, way: plan.way, op }, plan.words);
  }
  /** The lengths found just before item `id` of `doc`, by the end, the bodies picked and the profile, kept for the design and item asked. */
  let lengthsHeld: { doc: DesignDocument; id: string; found: Map<string, Promise<number | string | null>> } | null = null;
  /**
   * How far each profile of `item` goes, as the rebuild makes it (rebuild.ts `endNow`): Through all, through one wall or
   * up to a face, from the bodies as they are built just before it in `doc`; with none of them there, at the distance typed.
   */
  function lengthBefore(doc: DesignDocument, item: Feature): (spec: BodySpec) => Promise<number | string | null> {
    const id = item.id;
    return (spec) => {
      const end = extrudeEnd(item);
      if (end === "distance") return Promise.resolve(null);
      const picked = isOperationExtrude(item) ? bodiesUsed(item) : [];
      if (lengthsHeld?.doc !== doc || lengthsHeld.id !== id) lengthsHeld = { doc, id, found: new Map() };
      const { found } = lengthsHeld;
      const key = JSON.stringify([end, picked, withDistance(spec, 1)]);
      const had = found.get(key);
      if (had !== undefined) return had;
      const asked = builtBefore(doc, id, (build, store) => endLength(end, spec, build.bodies, picked, item.provenance.self.label, store));
      found.set(key, asked);
      asked.catch(() => found.delete(key)); // a refusal is asked again next time
      return asked;
    };
  }
  /** What `read` makes of the design as built just before item `id` of `doc`, in a body store of its own. */
  async function builtBefore<T>(doc: DesignDocument, id: string, read: (build: TimelineBuild, store: BodyCache) => Promise<T>): Promise<T> {
    const at = doc.timeline.features.findIndex((f) => f.id === id);
    const rolled: DesignDocument = { ...doc, timeline: { ...doc.timeline, marker: at === 0 ? "start" : doc.timeline.features[at - 1].id } };
    const store = BodyCache.ofItsOwn(kernel);
    try {
      return await read(await rebuildTimeline(rolled, store, kernel), store);
    } finally {
      await store.close();
    }
  }
  /** Edit feature's Up to a face (version 37), on an extrude of a sketch: the face it goes to, and while a click picks one, the faces offered and the extrude as it is built now. */
  let editEnd: { id: string; to: string | null; picking: boolean; faces: OfferedProfile[]; spec: BodySpec | null } | null = null;
  /** How the panel says extrude `id` ends; null when the panel doesn't say (not an extrude of a sketch). */
  const editEndNow = (): ExtrudeEnd | null => {
    if (editBox.to === null) return null;
    if (editBox.to) return editEnd?.to != null ? { to: editEnd.to } : null;
    return editBox.wall === true ? "wall" : editBox.through === true ? "through" : "distance";
  };
  /** `doc` with the end extrude `id` had let go when the panel says another, so Symmetric or an operation in the same edit can take its place. */
  const endLetGo = (doc: DesignDocument, id: string): DesignDocument => {
    const now = editEndNow();
    return now === null || sameEnd(now, extrudeEnd(doc.timeline.features.find((f) => f.id === id)!)) ? doc : setExtrudeEnd(doc, "distance", id);
  };
  /** `doc` with extrude `id` ending as the panel says: last, once it is what the edit makes it. */
  const endTaken = (doc: DesignDocument, id: string): DesignDocument => {
    const now = editEndNow();
    return now === null ? doc : setExtrudeEnd(doc, now, id);
  };
  /** The flat faces extrude `editEnd.id` could go up to, offered to click: of the items before it, level with its sketch. */
  async function offerEditFaces() {
    const e = editEnd;
    const doc = designDoc();
    if (e === null) return;
    if (!bodiesDrawn()) await builtNow(); // opened straight after an Undo or a size typed: the faces are the bodies' as they are now
    if (editEnd !== e || designDoc() !== doc) return;
    const item = doc.timeline.features.find((f) => f.id === e.id)!;
    const [{ offers }, spec] = await Promise.all([offerFaces(doc, lastScene), featureSpec(kernel, doc, item).catch(() => null)]);
    if (editEnd !== e || designDoc() !== doc) return;
    const place = doc.timeline.features.indexOf(item);
    e.spec = spec;
    e.faces = endOffers(offers, spec).filter((o) => doc.timeline.features.findIndex((f) => f.id === faceFeature(o.id)) < place);
    if (e.picking) drawEditPreview();
  }
  /** A click while Edit feature's Up to a face waits for its face: Flip is set to the side the face lies on. */
  function pickEditEnd(pointer: { profile: string | null; face?: number | null }, scene: Scene | null) {
    const e = editEnd;
    if (e === null) return;
    const doc = designDoc();
    const picked = pointer.profile !== null && e.faces.some((o) => o.id === pointer.profile) ? { to: pointer.profile, label: endFaceLabel(doc, pointer.profile) } : pointer.face != null ? endFaceAt(doc, scene, pointer.face, e.id) : null;
    if (picked === null) return;
    if ("refused" in picked) return void editBox.showError(picked.refused);
    const plane = endPlane(picked.to);
    const ahead = e.spec === null || plane === null ? null : aheadTo(e.spec, plane);
    if (ahead === "slanted") return void editBox.showError(endWords("The extrude", ahead));
    if (ahead !== null) editBox.showFlip(ahead < 0 !== isFlipped(doc.timeline.features.find((f) => f.id === e.id)!));
    Object.assign(e, { to: picked.to, picking: false });
    editBox.showError("");
    editBox.showTo(picked.label);
    const { typed, flip, symmetric } = editBox.typedNow;
    void reachAgain(typed, flip, symmetric);
    drawEditPreview();
    scheduleEditPreview();
  }
  function setEditDrawn(drawn: typeof editDrawn, words: string | null) {
    editDrawn = drawn;
    editBox.showPreview(words);
    drawEditPreview();
  }
  /** The edited item's see-through preview, for the view's Extrude layer (regions, when offered, drawn with it). */
  function editGhost() {
    const d = editDrawn;
    return d !== null && (d.way === "see-through" || editRegions !== null) ? { preview: d.views.length === 1 ? d.views[0].mesh : joinMeshes(d.views.map((v) => v.mesh)), ...tintOf(d.op) } : { preview: null };
  }
  /** The preview's volume as the kernel built it (every body of it), for the tests; "" with none. */
  const editDrawnVolume = () => (editDrawn === null ? "" : String(editDrawn.views.reduce((sum, v) => sum + v.volume, 0)));
  /** Item `id`'s own bodies as the last build numbered them (an extrude of profiles apart makes several), or its one; the pieces of a Join, Cut or Intersect came off other bodies, so they are not its own. */
  const ownBodies = (id: string): readonly string[] => {
    const f = designDoc().timeline.features.find((x) => x.id === id);
    const r = f !== undefined && isOperationExtrude(f) ? undefined : resultsNow[id];
    const made = r?.status === "built" ? (r.bodies ?? []).filter((b) => bodyItem(b) === id) : [];
    return made.length > 0 ? made : [bodyIdOf(id)];
  };
  function drawEditPreview() {
    if (!shown) return;
    if (lastScene) showBodies(lastScene);
    if (editEnd?.picking) {
      viewport.showExtrude({ profiles: editEnd.faces, chosen: null, arrow: null, preview: null });
      const box = ctx.properties.querySelector<HTMLElement>("#feature-edit");
      if (box) Object.assign(box.dataset, { endFaces: editEnd.faces.map((o) => o.id).join(" "), previewWay: "", previewVolume: "" });
      return;
    }
    if (editRegions !== null) return showEditRegions();
    const ghost = editGhost();
    viewport.showExtrude(ghost.preview === null ? null : { profiles: [], chosen: null, arrow: null, pickBodies: true, ...ghost });
    // Read by the tests: how the preview is drawn, and its volume as the kernel built it.
    const box = ctx.properties.querySelector<HTMLElement>("#feature-edit");
    if (box) Object.assign(box.dataset, { previewWay: editDrawn?.way ?? "", previewVolume: editDrawnVolume(), previewTint: ghost.preview === null ? "" : tintName(editDrawn?.op) });
  }
  /**
   * Edit feature on an extrude of a sketch with Combine shown: its operation
   * as Extrude's panel has it, the bodies built before it (each with its box)
   * and the boxes of its own bodies (one for each its profiles make), found once the panel opens (null meanwhile); the
   * bodies its operation uses are ticked, any of the others reached unticked.
   */
  let editOps: { id: string; operation: ExtrudeOperation; candidates: ListedBody[] | null; own: Bounds[] | null; kept: Set<string>; unticked: Set<string>; choices: BodyChoice[]; asked: number } | null = null;
  /** The bodies an edited extrude can work on, and what OK will do, in the Edit panel. */
  function showEditBodies() {
    const e = editOps;
    if (e === null || e.operation === "new") return;
    if (e.candidates === null || e.own === null) return editBox.showBodies([], "Finding the bodies the extrude reaches…", false);
    e.choices = bodyChoices(e.own, e.candidates, e.unticked, e.kept);
    const note = operationNote(e.operation, e.choices, touchingOnly(e.own, e.candidates));
    editBox.showBodies(e.choices, note.text, note.ready);
  }
  /**
   * The bodies built just before extrude `id` (the design rolled back to the item before it, on a body store of its own)
   * with their boxes, and its own body's box; the bodies its operation uses ticked, the rest unticked. Shown when the
   * Edit panel is still on it.
   */
  async function loadEditBodies(id: string) {
    const doc = designDoc();
    const at = doc.timeline.features.findIndex((f) => f.id === id);
    const f = doc.timeline.features[at];
    const rolled: DesignDocument = { ...doc, timeline: { ...doc.timeline, marker: at === 0 ? "start" : doc.timeline.features[at - 1].id } };
    const store = BodyCache.ofItsOwn(kernel);
    let found: { candidates: ListedBody[]; own: Bounds[] } | null = null;
    try {
      const build = await rebuildTimeline(rolled, store, kernel);
      const numbers = bodyNumbers(doc);
      const candidates = await Promise.all(Object.entries(build.bodies).map(async ([body, b]) => ({ body, label: `Body ${numbers.get(body) ?? "?"}`, bounds: (await store.view(b.handle)).bounds })));
      found = { candidates, own: await ownBoxes(doc, f) };
    } catch {
      // Its sketch makes no outline now, or the kernel refused: no list, and Join, Cut or Intersect can't be picked anew.
      found = { candidates: [], own: [[[0, 0, 0], [0, 0, 0]]] };
    } finally {
      await store.close();
    }
    const e = editOps;
    if (e === null || e.id !== id || editBox.editing !== id || designDoc() !== doc) return;
    const saved = isOperationExtrude(f) ? bodiesUsed(f) : null; // the pieces that came off its bodies too, ticked as they are cut (splits.ts)
    // Its own bodies first in their order, reached or not; the others reached, unticked when it already has bodies.
    const listed = [...(saved ?? []).map((b) => found.candidates.find((c) => c.body === b) ?? { body: b, label: `Body ${bodyNumbers(doc).get(b) ?? "?"}`, bounds: found.own[0] }), ...found.candidates.filter((c) => !(saved ?? []).includes(c.body))];
    e.candidates = listed;
    e.own ??= found.own;
    e.kept = new Set(saved ?? []);
    if (saved !== null) for (const c of found.candidates) if (!saved.includes(c.body)) e.unticked.add(c.body);
    showEditBodies();
  }

  /** The box round each body the profiles of extrude `f` of `doc` make, as the kernel builds them. */
  async function ownBoxes(doc: DesignDocument, f: Feature, now = doc): Promise<Bounds[]> {
    // Up to a face, as far as it goes from the design as it is `now`; Through all and one wall list what the distance typed reaches.
    const views = await itemViews(kernel, doc, f, typeof extrudeEnd(f) === "string" ? undefined : lengthBefore(now, f));
    return typeof views === "string" ? [] : views.map((v) => v.bounds);
  }
  /**
   * A distance typed or Flip changed in the Edit panel: the extrude's own box found again at the sizes typed, so the list
   * holds the bodies it reaches now (as the new extrude's preview does); a size that can't be read or built leaves it as it was.
   */
  async function reachAgain(typed: Partial<Record<SizeKey, string>>, flip?: boolean, symmetric?: boolean) {
    const e = editOps;
    if (e === null) return;
    const asked = ++e.asked;
    const doc = designDoc();
    let own: Bounds[];
    try {
      const read = readTyped(editableFeature(doc, e.id).keys, typed);
      if (!("sizes" in read)) return;
      let next = editFeature(endLetGo(doc, e.id), e.id, read.sizes, flip, editRegions?.id === e.id ? (editRegions.picked ?? undefined) : undefined, symmetric);
      if (editBox.to === true) next = endTaken(next, e.id);
      own = await ownBoxes(next, next.timeline.features.find((f) => f.id === e.id)!, doc);
    } catch {
      return;
    }
    if (editOps !== e || e.asked !== asked || designDoc() !== doc) return;
    e.own = own;
    showEditBodies();
  }

  // Move (step 35e2b): a new Move of the bodies picked, or a Move's numbers edited from its timeline item.
  const moveBox = movePanel(ctx.properties, {
    typed: () => previewMove(),
    ok: (typed) => void press.okMove(typed),
    cancel: () => cancelTool("Move"),
    snap: () => (snapping ? stopSnap() : startSnap()),
    centre: () => void centreOfBodies(),
  });
  // Exploded view (explode.ts): a bar over the view with the spread and Done, while on.
  const explodeBar = viewport.element.ownerDocument.createElement("div");
  explodeBar.id = "explode-bar"; // read by the e2e test
  explodeBar.className = "explode explode-bar";
  explodeBar.hidden = true;
  const spreadLabel = viewport.element.ownerDocument.createElement("label");
  spreadLabel.className = "explode-bar-label";
  spreadLabel.textContent = "Spread";
  const spreadInput = viewport.element.ownerDocument.createElement("input");
  Object.assign(spreadInput, { id: "explode-spread", type: "range", min: "0", max: "100", step: "1", title: "How far apart the bodies are drawn: 0 where they are, 100 twice as far from the middle" });
  spreadLabel.append(spreadInput);
  const explodeDone = viewport.element.ownerDocument.createElement("button");
  Object.assign(explodeDone, { id: "explode-done", type: "button", textContent: "Done", title: "Back to the bodies where they are" });
  explodeDone.className = "explode-bar-done";
  explodeBar.append(spreadLabel, explodeDone);
  viewport.element.append(explodeBar);
  spreadInput.addEventListener("input", () => setExploded(readSpread(spreadInput.value)));
  explodeDone.addEventListener("click", () => setExploded(null));

  /** The bodies' mesh as the view draws it: pulled apart while Exploded view is on. */
  function bodyMesh(scene: Scene) {
    // A sketch being edited sees the bodies at its own place in the timeline (#540 item 1): drawn there too.
    // Its bodies as Finish Sketch leaves them (batch 4b) stay drawn after it, until the rebuild Finish starts has them.
    const at = mode.kind === "edit" ? (sceneFor(mode.tool.sketch, scene) ?? scene) : scene === lastScene ? (sketchLiveDrawn()?.scene ?? scene) : scene;
    return explodeSpread === null ? editMesh(at) : { mesh: explodedMesh(at, explodeSpread), bodies: at.bodies };
  }

  /**
   * Draws the bodies (pulled apart while Exploded view is on) and notes the box around them as drawn, in mm to 0.001,
   * "lo x y z hi x y z" (read by the e2e test: the view's pixels never hold still, so they can't say where the bodies are).
   */
  function showBodies(scene: Scene) {
    const { mesh, bodies } = bodyMesh(scene);
    drawBody(mesh);
    // Each body in its own colour (step 66b), face by face as drawn.
    viewport.showFaceColours?.(faceColours(bodies, barDropDrawn()?.next ?? aiDrawnNow()?.next ?? combineResultDrawn?.doc ?? moveDrawnNow()?.next ?? designDoc()));
    viewport.element.dataset.drawnBox = meshBox(mesh.positions);
    viewport.element.dataset.drawnVolume = String(bodies.reduce((v, b) => v + ((b.view as { volume?: number }).volume ?? 0), 0)); // read by the e2e tests: what is drawn, frame by frame
    showLines(); // a line about a design no longer open (the AI's, A6-6) goes as the new design is drawn
  }
  /** The mesh Design last drew: another workspace's in its place (TestLab's bent part, SliceLab's plate) is found by it on the way back. */
  let drawnMesh: DisplayMesh | null = null;
  function drawBody(mesh: DisplayMesh) {
    viewport.showBody(mesh);
    drawnMesh = viewport.bodyShown?.() ?? null;
  }
  /** Design's own bodies, colours and eyes back in the shared view if another workspace drew over them: from the meshes kept, nothing rebuilt. */
  function drawAgain() {
    if (lastScene === null || missed || (viewport.bodyShown?.() ?? null) === drawnMesh) return;
    if (moveBox.shown) previewMove();
    else showBodies(lastScene);
  }
  /** The box round mesh corners `p`, in mm to 0.001, "lo x y z hi x y z" ("" for none): read by the e2e tests. */
  function meshBox(p: readonly number[]): string {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let n = 0; n + 2 < p.length; n += 3) {
      for (let k = 0; k < 3; k++) {
        if (p[n + k] < lo[k]) lo[k] = p[n + k];
        if (p[n + k] > hi[k]) hi[k] = p[n + k];
      }
    }
    return p.length < 3 ? "" : [...lo, ...hi].map((v) => v.toFixed(3)).join(" ");
  }

  /** Exploded view greyed while it can't be turned on, its description saying why as the Inspect menu does (bug-reports #52). */
  function greyExplode() {
    const why = explodeSpread === null ? inspecting.noExplode() : null;
    greyOut(explodeButton, why !== null);
    const title = why === null ? EXPLODE_TITLE : `${EXPLODE_TITLE}\n${why}`;
    if (explodeButton.title !== title) explodeButton.title = title;
  }
  /** Exploded view on at `spread`, or off (null): the view only, nothing recorded. */
  function setExploded(spread: number | null) {
    const opens = spread !== null && explodeSpread === null;
    explodeSpread = spread;
    explodeButton.setAttribute("aria-pressed", String(spread !== null));
    greyExplode();
    explodeBar.hidden = spread === null || !shown; // DesignLab's own bar: never over another workspace's view (A6-9)
    if (spread !== null && spreadInput.ownerDocument.activeElement !== spreadInput) spreadInput.value = String(Math.round(spread * 100));
    viewport.element.dataset.exploded = spread === null ? "" : String(spread); // read by the e2e test
    // Framed once as it opens, from the angle looked from, with room for the whole slider: no body leaves the view at 100, and
    // the slider and Done leave the camera where it is.
    if (opens && lastScene && shown) {
      explodeSpread = 1;
      showBodies(lastScene);
      viewport.element.dataset.explodeFramed = String(viewport.fitKeepAngle?.()?.radius); // read by the e2e test
      explodeSpread = spread;
    }
    if (lastScene && shown) showBodies(lastScene); // asleep, the shared view is another workspace's
    showPrintCheck();
  }

  /** Out of Exploded view, if on: a tool opening works on the bodies where they are. */
  function leaveExplode() {
    if (explodeSpread !== null) setExploded(null);
  }

  /** The bodies the Move panel moves (body ids, 35eb): the selection's, and an edited Move's hidden or unbuilt ones it still holds (35e2i). */
  let moveBodies: string[] = [];
  /** Whether the Move panel is picking its bodies: a new Move's, or since 35e2i an edited one's (a click adds a body or takes it out). */
  const picksBodies = () => moveBox.shown || (combineBox.shown && combineBox.editing === null) || (patternBox.shown && patternBox.editing === null) || copyBox.shown;
  /** The picked bodies handed to the panel picking them. */
  const pickBodies = () => (moveBox.shown ? pickMoveBodies() : patternBox.shown ? pickPatternBodies() : copyBox.shown ? pickCopyBodies() : pickCombineBodies());
  /** Over the view while a new Move has no body yet: on a phone the panel's own words wait in the shut sheet, so the view stays clear to tap. */
  const moveHint = viewport.element.ownerDocument.createElement("p");
  moveHint.id = "move-hint"; // read by the e2e test
  moveHint.className = "move-panel-hint";
  moveHint.textContent = "";
  moveHint.hidden = true;
  viewport.element.append(moveHint);
  /** What the hint says while Snap picks (35e2d): first what to snap, then where it lands. */
  const SNAP_FROM = "Snap: click or tap a face or edge to move";
  const SNAP_TO = "Now click or tap where it lands, on another body";
  /** Words when a snap pick is on the wrong body. */
  const SNAP_NOT_MOVING = "Pick a face or edge of the bodies being moved first.";
  const SNAP_MOVING = "That body is being moved: pick where it lands on another body.";
  /** Snap (35e2d) while it picks: null when off, else the face or edge to snap once picked (on body `body`, as the scene shows it). */
  let snapping: { from: { body: string; part: SnapPart } | null } | null = null;
  function showMoveHint() {
    moveHint.textContent = snapping ? (snapping.from === null ? SNAP_FROM : SNAP_TO) : moveBox.kind === "rotate" ? "Rotate: click or tap the bodies to turn" : moveBox.kind === "scale" ? "Scale: click or tap the bodies to resize" : "Move: click or tap the bodies to move";
    if (moveBox.shown) moveBox.snapping(snapping && moveHint.textContent);
    moveHint.hidden = !(shown && moveBox.shown && (snapping !== null || (picksBodies() && moveBodies.length === 0)));
    viewport.element.dataset.moveSnap = snapping ? (snapping.from === null ? "from" : "to") : ""; // read by the e2e test
  }
  /** The names of bodies `ids` (body ids, 35eb) as the browser lists them ("Body 2"). */
  const bodyLabels = (ids: readonly string[]) => ids.map((id) => bodyLabel(designDoc(), id, failedNow));
  /** An edited Move's bodies' names: a body deleted since keeps the name the Move knew it by. */
  const heldLabels = (ids: readonly string[]) => {
    const doc = designDoc();
    const move = moveBox.editing === null ? undefined : doc.timeline.features.find((f) => f.id === moveBox.editing);
    return ids.map((id) => bodyLabel(doc, id, failedNow, move));
  };

  // Combine (step 35f1c, behind ?combine until 35f5): a new Combine of a target body and tool bodies picked one click at a
  // time, or a Combine's operation and Keep tools edited from its timeline item (its bodies stay as made).
  const combineBox = combinePanel(ctx.properties, {
    field: (which) => {
      combineBox.setField(which);
      showCombineHint();
    },
    changed: () => (combineBox.showError(""), drawCombineGhost()),
    ok: () => void press.okCombine(),
    cancel: () => cancelTool("Combine"),
    // Stop while the kernel checks (robot arm join, 2026-12-11): the kernel's boolean let go, the panel kept open.
    stop: () => {
      combineStopped = true;
      stopCombineCheck();
      kernel.stopCalls?.();
    },
  });
  /** Stop was pressed while this OK's check ran: it is not asked again on the fresh kernel (`onceMoreAfterRestart`), and asks nothing more. */
  let combineStopped = false;
  /** Ends the wait of the OK being checked at once, as stopped (set while one is). */
  let stopCombineCheck: () => void = () => {};
  // Measure (35e2l2, measure-view.ts): Inspect ▾ Measure's panel; while open the view's clicks pick what to measure, and select nothing.
  /** Whether the Properties sheet on show is one Measure opened (a phone's). */
  let measureSheet = false;
  const measureBox = measureView({
    slot: ctx.properties,
    scene: () => lastScene,
    handle: (b) => {
      const body = lastScene?.bodies[b]?.body;
      return body === undefined ? null : (handlesNow[body] ?? null);
    },
    measure: (first, second) => kernel.call("body_measure", first, second),
    unit: () => currentUnit(ctx.properties.ownerDocument),
    showOverlay: (o) => viewport.setOverlay(o),
    clearOverlay: (id) => viewport.clearOverlay(id),
    changed: () => {
      measureButton.setAttribute("aria-pressed", String(measureBox.shown));
      toolsChanged();
      if (measureBox.shown) return fold?.reveal(); // the folded panel opens at it (U0b)
      // Closed: a phone's sheet it opened goes with it, or it lay over the whole bottom bar (C2-1).
      if (measureSheet) ctx.properties.dispatchEvent(new Event("properties-conceal", { bubbles: true }));
      measureSheet = false;
    },
    over: viewport.element,
    // A phone opens its Properties sheet (main.ts) once there is a distance to read, not before: the view stays clear for the picks.
    reveal: () => {
      const asked: FactsReveal = { opened: false, phone: false };
      ctx.properties.dispatchEvent(new CustomEvent("properties-reveal", { bubbles: true, detail: asked }));
      measureSheet ||= asked.opened;
    },
    offerCorners: (corners) => viewport.showCorners(corners), // corners to pick (35e2l3)
  });
  // Chamfer (step 44a-app2, behind ?chamfer and ?all): straight edges of one body picked one click at a time (the
  // selection is the edges while it is open), the size typed, then OK records a Chamfer at the marker. 44a-app3: Edit
  // feature on a Chamfer (its type, sizes and Flip; its edges stay) and the live preview of the cut before OK.
  const chamferBox = chamferPanel(ctx.properties, {
    changed: () => (chamferBox.showError(""), void refreshChamferPreview()),
    ok: () => void press.okChamfer(),
    cancel: () => cancelTool("Chamfer"),
  });
  /** The edges picked, in the order picked: each on the body (body id) and kernel edge index the scene shows. */
  let chamferPicks: PickedEdge[] = [];
  /** Each opening and closing of the Chamfer panel counted: an OK whose check lands after it changed is out of date. */
  let chamferOpenings = 0;
  /** Over the view while no edge is picked: on a phone the panel's words wait in the shut sheet. */
  const chamferHint = viewport.element.ownerDocument.createElement("p");
  chamferHint.id = "chamfer-hint"; // read by the e2e test
  chamferHint.className = "move-panel-hint";
  chamferHint.setAttribute("role", "status");
  chamferHint.hidden = true;
  viewport.element.append(chamferHint);
  function showChamferHint() {
    chamferHint.textContent = chamferHintWords(lastScene?.bodies.length ?? 0);
    chamferHint.hidden = !(shown && chamferBox.shown && chamferBox.editing === null && chamferPicks.length === 0);
  }
  /** The cut drawn before OK (44a-app3, chamfer-preview.ts): the body's id and its view as the kernel chamfers it at the size typed; null when none is drawn. */
  let chamferDrawn: { body: string; view: BodyView; cuts: number[] } | null = null;
  /** An edited Chamfer whose body a later item changed: the body it was made from, chamfered at the new size, drawn see-through (LATER_NOTE). */
  let chamferGhost: DisplayMesh | null = null;
  /** The kernel's chamfer for the preview, the latest ask only (a late answer to an older size never draws over a newer one); a refusal comes back as its words. */
  const chamferAsk = latestOnly(async (handle: BodyHandle, edges: readonly number[], size: ChamferSize, flip: readonly boolean[], shownAs: BodyHandle): Promise<{ view: BodyView; cuts: number[]; from: BodyView } | { why: string; edges: number[]; from: BodyView | null }> => {
    // The body chamfered, as it is before the cut: the arrow stands on it and a refusal's red wedge is drawn on it.
    const from = await bodies.using(() => bodies.view(handle)).catch(() => null);
    try {
      // Numbered as the body drawn now (`shownAs`), so the tool's clicks on the drawn preview pick that body's own edges.
      return await bodies.using(async () => {
        const [made, body] = await Promise.all([previewChamfer(kernel, handle, edges, size, flip), bodies.view(shownAs)]);
        return { ...pickableView(body, made.view, made.faces), from: from ?? body };
      });
    } catch (e) {
      // The edges it names (Chamfer's refusals name the edge they are about), else every edge asked.
      return { why: e instanceof Error ? e.message : String(e), edges: refusedEdges(e instanceof KernelError ? e.inputs : [], edges), from };
    }
  });
  /**
   * What Chamfer shows in the view besides the body (Ben, 2026-11-16): the arrow on the last edge
   * (`chamfer-arrow.ts`, dragged to set the distance; Extrude's arrow, with clicks still picking edges) and,
   * when the kernel refuses, the wedge it would cut off each edge it names, in see-through red. Null: none.
   */
  let chamferShow: { from: BodyView; edge: number; flip: (edge: number) => boolean; size: ChamferSize; refused: number[] | null } | null = null;
  let chamferShowing = false;
  function showChamferView() {
    const c = shown && chamferBox.shown ? chamferShow : null;
    const d1 = c === null ? 0 : "equal" in c.size ? c.size.equal : "two" in c.size ? c.size.two[0] : c.size.angle[0];
    const arrow = c === null ? null : chamferArrow(c.from, c.edge, c.flip(c.edge), d1);
    const wedge = c === null || c.refused === null ? null : wedgeMesh(c.from, c.refused, c.size, c.flip);
    const ghost = shown && chamferBox.shown ? chamferGhost : null;
    if (arrow === null && wedge === null && ghost === null) {
      if (chamferShowing) viewport.showExtrude(null);
      chamferShowing = false;
      return;
    }
    chamferShowing = true;
    // A refusal's red wedge, else a later-changed body's see-through preview (not red: it is the body, not what is cut).
    viewport.showExtrude({ profiles: [], chosen: null, preview: wedge ?? ghost, arrow, ...(wedge !== null ? { cut: true } : {}), pickBodies: true });
  }
  /** The arrow dragged (`onExtrudePointer`): the first distance snapped to 0.1 mm, put in the box, previewed live. */
  let chamferDragMoved = false;
  /** The first size as typed when the arrow's drag now under way began, or null between drags. */
  let chamferFrom: string | null = null;
  function chamferDrag(distance: number, done: boolean, cancelled: boolean) {
    chamferBox.dragging(!done);
    chamferFrom ??= chamferBox.typed.first;
    const from = Number(chamferFrom);
    if (done) chamferFrom = null;
    // A press on the arrow let go where it was is a click (the view picks under it): the typed size stays as typed.
    const moved = chamferDragMoved || !done;
    chamferDragMoved = !done;
    if (!moved) return;
    // Called off (as Extrude's arrow): back to the size at the press, exactly.
    const d = cancelled ? from : snapChamfer(distance, CHAMFER_MAX);
    const typed = chamferBox.typed;
    if (Number(typed.first) === d) return;
    chamferBox.setFirst(d);
    chamferBox.showError("");
    void refreshChamferPreview();
  }
  /** The preview drawn as `next` (null: none), with the panel told the volume drawn or why there is none. */
  function drawChamferPreview(next: { body: string; view: BodyView; cuts: number[] } | null, why = "", refused = false) {
    const had = chamferDrawn !== null;
    chamferDrawn = next;
    if (chamferGhost !== null) (chamferGhost = null), showChamferView();
    chamferBox.showPreview(next?.view.volume ?? null, why, refused);
    if ((had || next !== null) && shown && lastScene) showBodies(lastScene);
  }
  /**
   * The preview asked again for the picks and the boxes as they are now: a new Chamfer chamfers the body its edges are
   * on as last built; an edited one the body it was made from, with its edges as the rebuild found them, while no later
   * item has changed that body (`editPreviewInput`). Sizes that don't read, no picks or a refusal draw none (OK says why).
   */
  async function refreshChamferPreview() {
    if (!chamferBox.shown) return drawChamferPreview(null);
    const typed = chamferBox.typed;
    const read = readChamferSize(typed.kind, typed.first, typed.second);
    let input: { body: string; handle: BodyHandle; edges: readonly number[]; turned?: readonly boolean[]; shownAs: BodyHandle; later?: boolean } | null = null;
    let why = "";
    const editing = chamferBox.editing;
    if (editing !== null) {
      const f = designDoc().timeline.features.find((x) => x.id === editing);
      const body = f === undefined ? undefined : (f.intent.parameters.body as string);
      const from = body === undefined ? null : editPreviewInput(resultsNow[editing], bodiesNow[body]?.handle);
      if (from !== null && "why" in from) why = from.why;
      // A later item changed its body: chamfered as it was made from, numbered as itself (the see-through ghost picks nothing).
      else if (from !== null && body !== undefined) input = { body, ...from, shownAs: from.later ? from.handle : bodiesNow[body].handle };
    } else if (chamferPicks.length > 0) {
      const body = chamferPicks[0].body;
      const handle = bodiesNow[body]?.handle;
      if (handle !== undefined) input = { body, handle, edges: chamferPicks.map((p) => p.edge), shownAs: handle };
    }
    if (input === null || "why" in read) {
      // The arrow stays where it was while a box holds no size (half typed); with no edges there is none.
      if (input === null) chamferShow = null;
      showChamferView();
      return drawChamferPreview(null, why);
    }
    const opened = chamferOpenings;
    // As the rebuild cuts it: an edge that has turned round since the Chamfer was made is flipped the other way (chamfer-sides.ts).
    const { edges, turned } = input;
    const flips = edges.map((_, k) => (turned?.[k] === true) !== typed.flip);
    const got = await chamferAsk(input.handle, edges, read.size, flips, input.shownAs);
    if (!got.current || chamferOpenings !== opened || !chamferBox.shown) return;
    const v = got.value;
    const last = input.edges[input.edges.length - 1];
    chamferShow = v.from === null ? null : { from: v.from, edge: last, flip: (e) => flips[edges.indexOf(e)] ?? typed.flip, size: read.size, refused: "why" in v ? v.edges : null };
    showChamferView();
    if ("why" in v) return drawChamferPreview(null, v.why, true);
    if (input.later === true) {
      drawChamferPreview(null, CHAMFER_LATER);
      chamferBox.showPreview(v.view.volume, CHAMFER_LATER);
      chamferGhost = v.view.mesh;
      return showChamferView();
    }
    drawChamferPreview({ body: input.body, view: v.view, cuts: v.cuts });
  }
  /** A scene body's view by its body id, or null when it is not shown. */
  const shownView = (body: string) => lastScene?.bodies.find((b) => b.body === body)?.view ?? null;
  /** The picks as selection references (for the highlight), or null for a pick whose edge has no name of its own. */
  function chamferRefs(picks: readonly PickedEdge[]): GeometryReference[] | null {
    const scene = lastScene;
    if (scene === null) return null;
    const refs: GeometryReference[] = [];
    for (const p of picks) {
      const b = scene.bodies.findIndex((x) => x.body === p.body);
      const ref = b < 0 ? null : shownReference(scene, b, "edge", p.edge);
      if (ref === null) return null;
      refs.push(ref);
    }
    return refs;
  }
  /** The selection's edges as picks on the scene now, in the order selected (faces, bodies and edges gone are left out). */
  function selectedEdges(): PickedEdge[] {
    const scene = lastScene;
    if (scene === null) return [];
    return selection.items.flatMap((ref) => {
      if (ref.kind !== "edge") return [];
      const found = findInScene(ref, scene);
      const hit = found.status === "found" ? sceneHit(scene, "edge", found.index) : null;
      return hit === null ? [] : [{ body: scene.bodies[hit.body].body, edge: hit.index }];
    });
  }
  /** Sets the selection to `picks` (the view lights them), or says why one can't be held; true when set. */
  function selectPicks(picks: readonly PickedEdge[]): boolean {
    const refs = chamferRefs(picks);
    if (refs === null) {
      chamferBox.showError(NO_NAME);
      return false;
    }
    const items = selection.items;
    if (items.length !== refs.length || items.some((r, i) => r.kind !== refs[i].kind || r.id !== refs[i].id)) selection.set(refs); // comes back through syncChamferPicks
    return true;
  }
  /**
   * The picks from the selection, as it changes (a browser row, Undo, a
   * rebuild finding the edges again by name): taken one by one as clicks,
   * so what the tool refuses is left out with its words; the selection
   * becomes the picks.
   */
  function syncChamferPicks() {
    if (!chamferBox.shown) return;
    if (chamferBox.editing !== null) return void refreshChamferPreview(); // its edges are its own: only its preview is drawn again on the bodies as built
    const { picks, refused } = picksFrom(selectedEdges(), shownView);
    chamferPicks = picks;
    if (refused !== null) chamferBox.showError(refused);
    chamferBox.setEdges(picks.length);
    showChamferHint();
    selectPicks(picks);
    void refreshChamferPreview();
  }
  /** A click in the view while Chamfer is open: an edge is added or taken out (`togglePick`); a face says to pick edges. */
  function chamferClick(pick: Parameters<NonNullable<SharedViewport["onPick"]>>[0]) {
    const scene = lastScene;
    if (scene === null) return;
    // An edited Chamfer keeps its edges (44a-app3): a click says so.
    if (chamferBox.editing !== null) return void ((pick.edge != null || pick.face !== null) && chamferBox.showError(EDIT_EDGES_NOTE));
    // A click on a previewed chamfer's face is a click on the edge it cut (the edge itself is cut away in the drawing).
    const cut = pick.edge == null && pick.face !== null && chamferDrawn !== null ? cutAt(scene, chamferDrawn.body, chamferDrawn, pick.face) : null;
    if (pick.edge == null && cut === null) {
      if (pick.face !== null) chamferBox.showError(CHAMFER_FACE);
      return;
    }
    const hit = cut !== null ? { body: scene.bodies.findIndex((b) => b.body === chamferDrawn!.body), index: cut } : sceneHit(scene, "edge", pick.edge!);
    if (hit === null) return;
    const body = scene.bodies[hit.body];
    const next = toggleEdge(chamferPicks, { body: body.body, edge: hit.index }, body.view);
    chamferBox.showError(next.refused ?? "");
    if (next.refused !== null) return;
    if (!selectPicks(next.picks)) return;
    chamferPicks = next.picks;
    chamferBox.setEdges(chamferPicks.length);
    showChamferHint();
    void refreshChamferPreview();
  }
  /**
   * Modify ▾ Chamfer (with ?chamfer or ?all): out of any sketch or other
   * panel first; starts with the edges selected (those the tool takes, the
   * first refusal said), the size at 1 mm. Edit feature on a Chamfer
   * (44a-app3, `id`): its type, sizes and Flip in the boxes, its edges as
   * they are (the selection let go), its cut previewed at once.
   */
  function startChamfer(id: string | null = null) {
    leaveExplode(); // a tool works on the bodies where they are
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine(); // which puts an open Chamfer and Measure away too
    chamferOpenings++;
    chamferDragMoved = false; // a drag the last Chamfer closed under is no part of this one
    chamferFrom = null;
    if (id !== null) {
      const edit = editableChamfer(designDoc(), id);
      chamferPicks = [];
      selection.clear();
      chamferBox.show(edit.edges, edit);
      if (failedNow.has(id)) chamferBox.showError(reasonsNow.get(id) ?? "");
    } else {
      const { picks, refused } = picksFrom(selectedEdges(), shownView);
      chamferPicks = picks;
      chamferBox.show(picks.length);
      if (refused !== null) chamferBox.showError(refused);
      selectPicks(picks);
    }
    toolsChanged();
    fold?.reveal(); // the folded panel opens at it (U0b)
    showChamferHint();
    void refreshChamferPreview();
  }
  /** The Chamfer panel put away; its edges let go. */
  function leaveChamfer() {
    if (!chamferBox.shown) return;
    chamferOpenings++;
    chamferBox.hide();
    chamferPicks = [];
    chamferShow = null;
    showChamferView(); // the arrow and any red wedge put away
    drawChamferPreview(null); // the body drawn as it is again
    showChamferHint();
    toolsChanged();
    if (selection.items.length > 0) selection.clear();
  }
  /** What OK was pressed on: the picks and the boxes. */
  const chamferAsked = () => JSON.stringify([chamferPicks, chamferBox.typed]);
  /**
   * OK: the size read (refused in words before the kernel), the picked
   * edges named over the bodies as last built (as the rebuild will name
   * them), the Chamfer put in at the marker (`insertChamfer`), checked by
   * building the design on the kernel (its refusal in its own words: too
   * big for the edge, an inside corner, a sliver) and recorded as one undo
   * step, "Chamfer edges".
   */
  async function finishChamfer() {
    if (!chamferBox.shown || !chamferBox.ready || (chamferBox.editing === null && chamferPicks.length === 0)) return;
    const typed = chamferBox.typed;
    const read = readChamferSize(typed.kind, typed.first, typed.second);
    if ("why" in read) return chamferBox.showError(read.why);
    if (chamferBox.editing !== null) return finishChamferEdit(chamferBox.editing, read.size, typed.flip);
    const opened = chamferOpenings;
    const asked = chamferAsked();
    const picks = [...chamferPicks];
    // The edges are named over the bodies as last built: wait for a rebuild under way, so they are the design's now.
    if (!(await builtNow())) return chamferOpenings === opened ? chamferBox.showError(CHAMFER_CHANGED) : undefined;
    if (chamferOpenings !== opened) return;
    if (chamferAsked() !== asked) return chamferBox.showError(CHAMFER_PICKS_CHANGED);
    const before = designDoc();
    const built = bodiesNow;
    chamferBox.busy(true);
    let checked: Checked;
    let next: DesignDocument | null = null;
    try {
      const held = await bodies.using(() => heldNamesOf(built, (b) => bodies.view(b.handle), picks, patternCopyMakers(before)));
      if (chamferOpenings !== opened) return;
      if (held.some((h) => h === null)) checked = { refused: NO_NAME, misses: [] };
      else {
        const made = insertChamfer(before, picks[0].body, held as string[], read.size, typed.flip);
        next = made.doc;
        checked = await onceMoreAfterRestart(() => checkedItem(kernel, made.doc, made.id));
      }
    } catch (e) {
      checked = { refused: e instanceof Error ? e.message : String(e), misses: [] };
    }
    // Closed, or opened again, while the kernel looked: this OK is out of date.
    if (chamferOpenings !== opened) return;
    chamferBox.busy(false);
    if (designDoc() !== before) return chamferBox.showError(CHAMFER_CHANGED);
    if (chamferAsked() !== asked) return chamferBox.showError(CHAMFER_PICKS_CHANGED);
    if (checked.refused !== null || next === null) return chamferBox.showError(checked.refused ?? NO_NAME);
    leaveChamfer();
    menuHost.record(CHAMFER_STEP, checked.numbered ?? next);
  }
  /**
   * Edit feature's OK on Chamfer `id` (44a-app3): the item given the size and
   * Flip typed (`changedChamfer`; nothing recorded when they are as they
   * were), checked by building the design on the kernel (its refusal in its
   * own words, the panel kept open) and recorded as one undo step, "Edit
   * Chamfer 1".
   */
  async function finishChamferEdit(id: string, size: ChamferSizing, flip: boolean) {
    const opened = chamferOpenings;
    const asked = chamferAsked();
    const before = designDoc();
    let next: DesignDocument;
    try {
      next = changedChamfer(before, id, size, flip);
    } catch (e) {
      return chamferBox.showError(e instanceof Error ? e.message : String(e));
    }
    if (next === before) return leaveChamfer();
    chamferBox.busy(true);
    let checked: Checked;
    try {
      checked = await onceMoreAfterRestart(() => checkedItem(kernel, next, id, resultsNow)); // a later step it breaks is asked about (A1-4)
    } catch (e) {
      checked = { refused: e instanceof Error ? e.message : String(e), misses: [] };
    }
    if (chamferOpenings !== opened) return;
    chamferBox.busy(false);
    if (designDoc() !== before) return chamferBox.showError(CHAMFER_CHANGED);
    if (chamferAsked() !== asked) return chamferBox.showError(CHAMFER_PICKS_CHANGED);
    if (checked.refused !== null) return chamferBox.showError(checked.refused);
    if ((checked.breaks?.length ?? 0) > 0) {
      const yes = await ctx.history.asking(missAsk.ask(breaksWords(itemLabel(before, id, "Chamfer"), checked.breaks!)));
      if (!yes || chamferOpenings !== opened) return;
      if (designDoc() !== before) return chamferBox.showError(CHAMFER_CHANGED);
      if (chamferAsked() !== asked) return chamferBox.showError(CHAMFER_PICKS_CHANGED);
    }
    leaveChamfer();
    menuHost.record(editStep(before, id), checked.numbered ?? next);
  }
  // Shell (step 35h2c-app2, behind ?shell and ?all): the faces of one body to leave open picked one click at a time
  // (the selection is those faces while it is open; a body picked from its row is shelled sealed), the thickness
  // typed, the hollow previewed live by the kernel, then OK records a Shell at the marker. Edit feature on a Shell
  // changes its thickness (its open faces stay).
  const shellBox = shellPanel(ctx.properties, {
    changed: () => (shellBox.showError(""), void refreshShellPreview()),
    ok: () => void press.okShell(),
    cancel: () => cancelTool("Shell"),
  });
  /** A new Shell's body and open faces, on the scene as last shown. */
  let shellPicks: ShellPicks = NO_PICKS;
  /** Each opening and closing of the Shell panel counted: an OK or preview whose answer lands after it changed is out of date. */
  let shellOpenings = 0;
  /** Over the view while nothing is picked (read by the e2e test). */
  const shellHint = viewport.element.ownerDocument.createElement("p");
  shellHint.id = "shell-hint";
  shellHint.className = "move-panel-hint";
  shellHint.setAttribute("role", "status");
  shellHint.hidden = true;
  viewport.element.append(shellHint);
  function showShellHint() {
    shellHint.textContent = shellHintWords(lastScene?.bodies.length ?? 0);
    shellHint.hidden = !(shown && shellBox.shown && shellBox.editing === null && shellPicks.body === null);
  }
  /** The hollow drawn before OK (shell-preview.ts): the bodies it stands in for (body ids), the body hollowed, and the kernel's pieces; null when none is drawn. */
  let shellDrawn: { replaced: string[]; body: string; preview: ShellPreview } | null = null;
  /** An edited Shell a later item changed a body of: the body it was made from, hollowed at the new thickness, drawn see-through (LATER_NOTE). */
  let shellGhost = false;
  /** The kernel's shell for the preview, the latest ask only (a late answer to an older thickness never draws over a newer one); a refusal comes back as its words. */
  const shellAsk = latestOnly(async (handle: BodyHandle, open: readonly number[], thickness: number): Promise<ShellPreview | { why: string }> => {
    try {
      return await bodies.using(() => previewShell(kernel, handle, open, thickness));
    } catch (e) {
      return { why: e instanceof Error ? e.message : String(e) };
    }
  });
  /** The preview drawn as `next` (null: none), the panel told the volume drawn or why there is none, the lit faces put away while it is drawn. */
  function drawShellPreview(next: typeof shellDrawn, why = "", refused = false) {
    const had = shellDrawn !== null;
    shellDrawn = next;
    if (shellGhost) (shellGhost = false), viewport.showExtrude(null);
    shellBox.showPreview(next === null ? null : previewVolume(next.preview), why, refused);
    if ((had || next !== null) && shown && lastScene) showBodies(lastScene);
    if (had !== (next !== null)) showSelection();
  }
  /**
   * The preview asked again for the picks and the box as they are now: a new Shell hollows the body picked as last
   * built; an edited one the body it was made from, with its open faces as the rebuild found them, while no later
   * item has changed what it made (`editPreviewInput`). A thickness that doesn't read, no body or a refusal draws none.
   */
  async function refreshShellPreview() {
    if (!shellBox.shown) return drawShellPreview(null);
    const read = readThickness(shellBox.typed);
    let input: { body: string; replaced: string[]; handle: BodyHandle; open: readonly number[]; later?: boolean } | null = null;
    let why = "";
    const editing = shellBox.editing;
    if (editing !== null) {
      const f = designDoc().timeline.features.find((x) => x.id === editing);
      if (f !== undefined && isShellItem(f)) {
        const body = shellOf(f).body;
        const replaced = Object.keys(bodiesNow).filter((k) => k === body || bodiesNow[k].by === editing);
        const from = shellEditInput(resultsNow[editing], replaced.map((k) => bodiesNow[k]?.handle));
        if (from !== null && "why" in from) why = from.why;
        else if (from !== null) input = { body, replaced, ...from };
      }
    } else if (shellPicks.body !== null) {
      const handle = bodiesNow[shellPicks.body]?.handle;
      if (handle !== undefined) input = { body: shellPicks.body, replaced: [shellPicks.body], handle, open: shellPicks.faces };
    }
    if (input === null || "why" in read) return drawShellPreview(null, why);
    const opened = shellOpenings;
    const got = await shellAsk(input.handle, input.open, read.thickness);
    if (!got.current || shellOpenings !== opened || !shellBox.shown) return;
    const v = got.value;
    if ("why" in v) return drawShellPreview(null, v.why, true);
    if (input.later === true) {
      drawShellPreview(null, SHELL_LATER);
      shellBox.showPreview(previewVolume(v), SHELL_LATER);
      if (!shown) return;
      shellGhost = true;
      return viewport.showExtrude({ profiles: [], chosen: null, preview: joinMeshes(v.views.map((x) => x.mesh)), arrow: null, pickBodies: true });
    }
    drawShellPreview({ replaced: input.replaced, body: input.body, preview: v });
  }
  /** The picks as selection references (for the highlight and the rows): the open faces, else the body (sealed); null for a face with no name. */
  function shellRefs(picks: ShellPicks): GeometryReference[] | null {
    const scene = lastScene;
    if (scene === null || picks.body === null) return [];
    const b = scene.bodies.findIndex((x) => x.body === picks.body);
    if (b < 0) return null;
    if (picks.faces.length === 0) return [bodyReference(picks.body)];
    const refs: GeometryReference[] = [];
    for (const face of picks.faces) {
      const ref = shownReference(scene, b, "face", face);
      if (ref === null) return null;
      refs.push(ref);
    }
    return refs;
  }
  /** Sets the selection to `picks`, or says why one can't be held; true when set. */
  function selectShellPicks(picks: ShellPicks): boolean {
    const refs = shellRefs(picks);
    if (refs === null) {
      shellBox.showError(SHELL_NO_NAME);
      return false;
    }
    const items = selection.items;
    if (items.length !== refs.length || items.some((r, i) => r.kind !== refs[i].kind || r.id !== refs[i].id)) selection.set(refs); // comes back through syncShellPicks
    return true;
  }
  /** The selection's bodies and faces as picks on the scene now, in the order selected (edges and anything gone left out). */
  function selectedShellItems(): ({ body: string; face: number } | { body: string })[] {
    const scene = lastScene;
    if (scene === null) return [];
    return selection.items.flatMap((ref) => {
      if (ref.kind === "body") {
        const b = bodyOf(scene, ref);
        return b < 0 ? [] : [{ body: scene.bodies[b].body }];
      }
      if (ref.kind !== "face") return [];
      const found = findInScene(ref, scene);
      const hit = found.status === "found" ? sceneHit(scene, "face", found.index) : null;
      return hit === null ? [] : [{ body: scene.bodies[hit.body].body, face: hit.index }];
    });
  }
  /** The picks from the selection, as it changes (a browser row, Undo, a rebuild finding the faces again by name): taken one by one as clicks, refusals said. */
  function syncShellPicks() {
    if (!shellBox.shown) return;
    if (shellBox.editing !== null) return void refreshShellPreview(); // its faces are its own: only its preview is drawn again on the bodies as built
    const { picks, refused } = shellPicksFrom(selectedShellItems(), shownView);
    shellPicks = picks;
    if (refused !== null) shellBox.showError(refused);
    shellBox.setPicks(picks);
    showShellHint();
    selectShellPicks(picks);
    void refreshShellPreview();
  }
  /** A click in the view while Shell is open: a face is opened or closed again (`togglePick`); on the preview, read back through the kernel's history. */
  function shellClick(pick: Parameters<NonNullable<SharedViewport["onPick"]>>[0]) {
    const scene = lastScene;
    if (scene === null || pick.face === null) return;
    // An edited Shell keeps its open faces: a click says so.
    if (shellBox.editing !== null) return void shellBox.showError(EDIT_FACES_WORDS);
    const d = shellDrawn;
    const hit = d === null ? sceneHit(scene, "face", pick.face) : (() => {
      const at = shellPickAt(scene, drawnShell(scene, d.replaced, d.preview), d.preview, d.body, pick.face);
      return at === null || at === "inside" ? at : { body: at.body, index: at.face };
    })();
    if (hit === "inside") return void shellBox.showError(INSIDE_WALL);
    if (hit === null) return;
    const body = scene.bodies[hit.body];
    const next = toggleFace(shellPicks, body.body, hit.index, body.view);
    shellBox.showError(next.refused ?? "");
    if (next.refused !== null) return;
    if (!selectShellPicks(next.picks)) return;
    shellPicks = next.picks;
    shellBox.setPicks(shellPicks);
    showShellHint();
    void refreshShellPreview();
  }
  /** Edit feature's words for a click on an edited Shell. */
  const EDIT_FACES_WORDS = "Its open faces stay as they were picked: to open other faces, make another Shell.";
  /**
   * Modify ▾ Shell (with ?shell or ?all): out of any sketch or other panel first; starts with the faces or body
   * selected (those the tool takes, the first refusal said), the thickness at 1 mm. Edit feature on a Shell (`id`):
   * its thickness in the box, its faces as they are (the selection let go), its hollow previewed at once.
   */
  function startShell(id: string | null = null) {
    leaveExplode();
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine(); // which puts an open Chamfer, Shell and Measure away too
    shellOpenings++;
    if (id !== null) {
      const edit = editableShell(designDoc(), id);
      shellPicks = NO_PICKS;
      selection.clear();
      shellBox.show(NO_PICKS, edit);
      if (failedNow.has(id)) shellBox.showError(reasonsNow.get(id) ?? "");
    } else {
      const { picks, refused } = shellPicksFrom(selectedShellItems(), shownView);
      shellPicks = picks;
      shellBox.show(picks);
      if (refused !== null) shellBox.showError(refused);
      selectShellPicks(picks);
    }
    toolsChanged();
    fold?.reveal(); // the folded panel opens at it (U0b)
    showShellHint();
    void refreshShellPreview();
  }
  /** The Shell panel put away; its faces let go, the body drawn as it is again. */
  function leaveShell() {
    if (!shellBox.shown) return;
    shellOpenings++;
    shellBox.hide();
    shellPicks = NO_PICKS;
    drawShellPreview(null);
    showShellHint();
    toolsChanged();
    if (selection.items.length > 0) selection.clear();
  }
  /** Shell's words: the design or picks changed while the kernel checked. */
  const SHELL_CHANGED = "The design changed while the Shell was checked: nothing was changed. Press OK again.";
  const SHELL_PICKS_CHANGED = "The faces or thickness changed while the Shell was checked: nothing was changed. Press OK again.";
  /** What OK was pressed on: the picks and the box. */
  const shellAsked = () => JSON.stringify([shellPicks, shellBox.typed]);
  /**
   * OK: the thickness read (refused in words before the kernel), the open faces named over the bodies as last built
   * (as the rebuild will find them), the Shell put in at the marker (`insertShell`), checked by building the design on
   * the kernel (its refusal in its own words) and recorded as one undo step, "Shell body".
   */
  async function finishShell() {
    if (!shellBox.shown || !shellBox.ready || (shellBox.editing === null && shellPicks.body === null)) return;
    const read = readThickness(shellBox.typed);
    if ("why" in read) return shellBox.showError(read.why);
    if (shellBox.editing !== null) return finishShellEdit(shellBox.editing, read.thickness);
    const opened = shellOpenings;
    const asked = shellAsked();
    const picks = { body: shellPicks.body!, faces: [...shellPicks.faces] };
    // The faces are named over the bodies as last built: wait for a rebuild under way, so they are the design's now.
    if (!(await builtNow())) return shellOpenings === opened ? shellBox.showError(SHELL_CHANGED) : undefined;
    if (shellOpenings !== opened) return;
    if (shellAsked() !== asked) return shellBox.showError(SHELL_PICKS_CHANGED);
    const before = designDoc();
    const built = bodiesNow;
    shellBox.busy(true);
    let checked: Checked;
    let next: DesignDocument | null = null;
    try {
      const held = await bodies.using(() => heldFaceNames(built, (b) => bodies.view(b.handle), picks.body, picks.faces, patternCopyMakers(before)));
      if (shellOpenings !== opened) return;
      if (held.some((h) => h === null)) checked = { refused: SHELL_NO_NAME, misses: [] };
      else {
        const made = insertShell(before, picks.body, held as string[], read.thickness);
        next = made.doc;
        checked = await onceMoreAfterRestart(() => checkedItem(kernel, made.doc, made.id));
      }
    } catch (e) {
      checked = { refused: e instanceof Error ? e.message : String(e), misses: [] };
    }
    // Closed, or opened again, while the kernel looked: this OK is out of date.
    if (shellOpenings !== opened) return;
    shellBox.busy(false);
    if (designDoc() !== before) return shellBox.showError(SHELL_CHANGED);
    if (shellAsked() !== asked) return shellBox.showError(SHELL_PICKS_CHANGED);
    if (checked.refused !== null || next === null) return shellBox.showError(checked.refused ?? SHELL_NO_NAME);
    leaveShell();
    menuHost.record(SHELL_STEP, checked.numbered ?? next);
  }
  /** Edit feature's OK on Shell `id`: the thickness typed (`changedShell`; nothing recorded when unchanged), checked on the kernel, recorded as "Edit Shell 1". */
  async function finishShellEdit(id: string, thickness: number) {
    const opened = shellOpenings;
    const asked = shellAsked();
    const before = designDoc();
    let next: DesignDocument;
    try {
      next = changedShell(before, id, thickness);
    } catch (e) {
      return shellBox.showError(e instanceof Error ? e.message : String(e));
    }
    if (next === before) return leaveShell();
    shellBox.busy(true);
    let checked: Checked;
    try {
      checked = await onceMoreAfterRestart(() => checkedItem(kernel, next, id, resultsNow)); // a later step it breaks is asked about (A1-4)
    } catch (e) {
      checked = { refused: e instanceof Error ? e.message : String(e), misses: [] };
    }
    if (shellOpenings !== opened) return;
    shellBox.busy(false);
    if (designDoc() !== before) return shellBox.showError(SHELL_CHANGED);
    if (shellAsked() !== asked) return shellBox.showError(SHELL_PICKS_CHANGED);
    if (checked.refused !== null) return shellBox.showError(checked.refused);
    if ((checked.breaks?.length ?? 0) > 0) {
      const yes = await ctx.history.asking(missAsk.ask(breaksWords(itemLabel(before, id, "Shell"), checked.breaks!)));
      if (!yes || shellOpenings !== opened) return;
      if (designDoc() !== before) return shellBox.showError(SHELL_CHANGED);
      if (shellAsked() !== asked) return shellBox.showError(SHELL_PICKS_CHANGED);
    }
    leaveShell();
    menuHost.record(editStep(before, id), checked.numbered ?? next);
  }
  // Construct ▾ (step 59a2, construct-view.ts): the panel for one kind; while open the view's clicks fill what it is made from, and select nothing.
  const constructBox = constructView({
    slot: ctx.properties,
    over: viewport.element,
    doc: () => designDoc(),
    scene: () => lastScene,
    handle: (b) => {
      const body = lastScene?.bodies[b]?.body;
      return body === undefined ? null : (handlesNow[body] ?? null);
    },
    heldNames: (edges) => bodies.using(() => heldNamesOf(bodiesNow, (b) => bodies.view(b.handle), edges)),
    ask: (make) => kernel.call("body_construct", make),
    check: (next, id) => onceMoreAfterRestart(() => checkedItem(kernel, next, id)),
    record: (step, next) => menuHost.record(step, next),
    ok: (finish) => void press.okConstruct(finish),
    preview: (a) => {
      constructPreview = a;
      if (shown) showOrigin(designDoc());
    },
    offerCorners: (corners) => viewport.showCorners(corners),
    changed: () => {
      toolsChanged();
      if (constructBox.shown) fold?.reveal(); // the folded panel opens at it (U0b)
    },
  });
  /** Construct ▾'s items: every other tool put away first, and the selection let go (a click now fills the construction). */
  function startConstruct(kind: ConstructKind) {
    leaveExplode();
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine(); // which puts an open Chamfer, Measure and Construct away too
    selection.clear();
    constructBox.open(kind);
  }
  /** Inspect ▾ Measure: every other tool put away first, and the selection let go (a click now picks for Measure). */
  function startMeasure() {
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine();
    selection.clear();
    measureBox.open();
  }
  const onUnitChange = () => (measureBox.unitChanged(), showPrintCheck()); // the print check's words in the new unit (issue #519)
  /** The Combine's bodies (body ids): the target (null: none yet) and the tools, in the order picked. */
  let combineTarget: string | null = null;
  let combineTools: string[] = [];
  /** Each opening and closing of the Combine panel counted: an OK whose check lands after it changed is out of date. */
  let combineOpenings = 0;
  /** Over the view while a new Combine lacks its target or a tool: on a phone the panel's words wait in the shut sheet. */
  const combineHint = viewport.element.ownerDocument.createElement("p");
  combineHint.id = "combine-hint"; // read by the e2e test
  combineHint.className = "move-panel-hint";
  combineHint.setAttribute("role", "status"); // read out as it changes (#504)
  combineHint.hidden = true;
  viewport.element.append(combineHint);
  /** Over the view on a phone: Combine's preview line (batch 3b), as the panel says it on a wider screen. */
  const combineLine = viewport.element.ownerDocument.createElement("p");
  combineLine.id = "combine-line"; // read by the e2e test
  combineLine.className = "move-panel-hint combine-preview"; // combine-preview.css
  combineLine.setAttribute("role", "status");
  combineLine.hidden = true;
  viewport.element.append(combineLine);
  function showCombineHint() {
    combineHint.textContent = combineHintWords(combineBox.field, bodyRows(designDoc(), failedNow).length);
    combineHint.hidden = !(shown && combineBox.shown && combineBox.editing === null && (combineTarget === null || combineTools.length === 0));
    // Once picked (or edited), the preview's line: on a phone the sheet is kept to three short rows (combine-panel.css),
    // so the line says it over the view instead; on a wider screen the panel says it (combine-preview.css hides this).
    combineLine.textContent = combinePreviewWordsNow;
    combineLine.hidden = !(combineHint.hidden && shown && combineBox.shown && combinePreviewWordsNow !== "");
    showCombineTags();
  }
  /**
   * While Combine is open, "Target" and "Tool" beside the picked bodies' rows in the browser (SL #677 item 5, the
   * coordinator's call: words, not a second colour, so they don't rest on colour alone); gone when it shuts.
   */
  function showCombineTags() {
    for (const t of ctx.browser.querySelectorAll(".combine-tag")) t.remove();
    if (!combineBox.shown) return;
    for (const [node, tag] of combineRowTags(designDoc(), failedNow, combineTarget, combineTools)) {
      const row = ctx.browser.querySelector<HTMLElement>(`.tree-row[data-node="${node}"]`);
      if (row === null) continue;
      const span = row.ownerDocument.createElement("span");
      span.className = `combine-tag combine-tag-${tag.toLowerCase()}`; // styles/combine-tag.css
      span.textContent = tag;
      row.after(span);
    }
  }
  afterBrowser = showCombineTags;
  /** Over the view after a Combine's OK: one line saying what it did and that Undo puts it back (SL #677 item 5); gone after `COMBINE_DONE_MS`, or as Combine opens again. */
  const combineDone = viewport.element.ownerDocument.createElement("p");
  combineDone.id = "combine-done"; // read by the e2e test
  combineDone.className = "move-panel-hint";
  combineDone.setAttribute("role", "status");
  combineDone.hidden = true;
  viewport.element.append(combineDone);
  let combineDoneTimer: ReturnType<typeof setTimeout> | null = null;
  function sayCombineDone(words: string | null) {
    if (combineDoneTimer !== null) clearTimeout(combineDoneTimer);
    combineDoneTimer = null;
    combineDoneFor = words === null ? null : designDoc();
    combineDone.textContent = words ?? "";
    combineDone.hidden = words === null;
    if (words !== null) combineDoneTimer = setTimeout(() => sayCombineDone(null), COMBINE_DONE_MS);
  }
  /** Steps the timeline hides, said over the view with the button that brings them back (hidden-steps.ts); never while a tool or sketch is open, whose own words come there. */
  const hiddenNote = hiddenStepsNote(viewport.element, (now) => void press.hiddenStep(now));
  /** A step that didn't work, said in the same place: Fix it opens it as a double-click does, Why? its card on the timeline (failed-steps.ts). */
  const failedNote = failedStepsNote(viewport.element, { fix: (id) => void press.openItem(id), why: (id) => ctx.timeline && explainItem(ctx.timeline, id) });
  function bringBack(now: HiddenSteps) {
    if (now.does === "end") return void barAction({ kind: "button", button: "end" });
    return menuEntry(now.id, "unsuppress");
  }
  function showHiddenSteps() {
    // The shell puts Design to sleep after the project has given way to another, which may have no design yet.
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    const said = doc === undefined || !shown || toolOpen() !== null ? undefined : doc; // asleep: another lab has the view
    hiddenNote.show(said === undefined ? null : hiddenSteps(said, justSuppressed?.id ?? null));
    const failing = said === undefined ? null : failedSteps(said, failedNow);
    failedNote.show(failing, failing !== null && menuEntries(said!, failing.id, editingId()).map((e) => switchedOff(failing.id, e)).some((e) => e.action === openAction(said!, failing.id) && e.off === null));
  }
  /** The step the person has just suppressed, named over the view for a few seconds or until the next step. */
  let justSuppressed: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
  function forgetJustSuppressed() {
    if (justSuppressed) clearTimeout(justSuppressed.timer);
    justSuppressed = null;
  }
  function sayJustSuppressed(before: DesignDocument, next: DesignDocument | null) {
    forgetJustSuppressed();
    const was = new Set(before.timeline.features.flatMap((f) => (f.suppressed ? [f.id] : [])));
    const f = next?.timeline.features.find((x) => x.suppressed && !was.has(x.id));
    if (f) justSuppressed = { id: f.id, timer: setTimeout(() => ((justSuppressed = null), showHiddenSteps()), COMBINE_DONE_MS) };
  }
  /** What the panel calls body `id`: its Bodies row ("Body 2"), else its item's name; a deleted one as the edited Combine remembers it (browser.ts `bodyLabel`, SL #677 item 5). */
  const combineLabel = (id: string) => {
    const doc = designDoc();
    const editing = combineBox.editing;
    return bodyLabel(doc, id, failedNow, editing === null ? undefined : doc.timeline.features.find((f) => f.id === editing));
  };

  /**
   * Combine (35f1c), from Modify ▾ with ?combine, or Edit feature on a
   * Combine: out of any sketch or other panel first. A new one starts with
   * the selection's bodies (a face or edge picks its body), the first the
   * target and the rest tools, Join and Keep tools off (Fusion's); an
   * edited one shows its bodies, operation and Keep tools.
   */
  function startCombine(id: string | null = null) {
    leaveExplode(); // a tool works on the bodies where they are
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine();
    sayCombineDone(null);
    combineOpenings++;
    const doc = designDoc();
    if (id !== null) {
      const f = doc.timeline.features.find((x) => x.id === id)!;
      const c = combineBodies(f);
      combineTarget = c.target;
      combineTools = [...c.tools];
      toolsChanged();
      const label = (b: string) => bodyLabel(doc, b, failedNow, f);
      combineBox.show({ id, name: itemName(f), target: label(c.target), tools: c.tools.map(label), operation: c.operation, keepTools: c.keepTools, failed: failedNow.has(id) ? reasonsNow.get(id) : undefined });
      selection.clear();
      drawCombineGhost();
      return showCombineHint();
    }
    const picked = pickedBodies(selection.items, lastScene);
    combineTarget = picked[0] ?? null;
    combineTools = picked.slice(1);
    toolsChanged();
    combineBox.show({ id: null, name: "Combine", target: combineTarget && combineLabel(combineTarget), tools: combineTools.map(combineLabel), operation: "join", keepTools: false });
    pickCombineBodies();
  }

  /**
   * A new Combine's bodies from the selection, as it changes (a click in
   * the view or a browser row adds a body or takes it out): a body taken
   * out leaves its field (the target's leaves the target field picking
   * again); a body added fills the field picking now, the target's
   * replacing the one there and passing the picking on to the tools. The
   * selection becomes the bodies, target first; bodies no longer shown
   * (deleted, hidden) are let go.
   */
  function pickCombineBodies() {
    if (!combineBox.shown || combineBox.editing !== null) return;
    const picked = pickedBodies(selection.items, lastScene);
    const now = new Set(picked);
    const was = new Set([combineTarget, ...combineTools]);
    let target = combineTarget !== null && now.has(combineTarget) ? combineTarget : null;
    const tools = combineTools.filter((b) => now.has(b));
    if (target === null && combineTarget !== null) combineBox.setField("target");
    for (const b of picked) {
      if (was.has(b)) continue;
      if (combineBox.field === "target") {
        target = b;
        combineBox.setField("tools");
      } else tools.push(b);
    }
    combineTarget = target;
    combineTools = tools.filter((b) => b !== target);
    const refs = [...(target === null ? [] : [target]), ...combineTools].map(bodyReference);
    const items = selection.items;
    if (items.length !== refs.length || items.some((r, i) => r.kind !== "body" || r.id !== refs[i].id)) return selection.set(refs); // comes back here
    combineBox.setBodies(target && combineLabel(target), combineTools.map(combineLabel));
    drawCombineGhost();
    showCombineHint();
  }

  /** Whether Combine's ghost is drawn on the view's Extrude layer (so only Combine puts away what it drew). */
  let combineGhostShown = false;
  /**
   * Combine's exact preview (batch 3b, combine-result.ts): the helper kernel it is worked out on (with a body store of
   * its own, kept while the panel stays open so each pick builds only what changed), the picks it was last asked for,
   * how far that got, and the bodies to draw once it is exact (with the design they were built from, for their colours).
   */
  let previewHelper: { kernel: NonNullable<ReturnType<NonNullable<typeof ctx.helperKernel>>>; cache: BodyCache } | null = null;
  let combineAskedFor: string | null = null;
  let combineAskedDoc: DesignDocument | null = null;
  let combineState: CombinePreviewState = { kind: "ghost" };
  let combineResultAsks = 0;
  /** The helper is still on an answer that went past the time limit: the next ask lets it go and starts a fresh one. */
  let previewHelperStuck = false;
  /** The helper let go (Cancel, OK, another tool): its worker stopped, everything it built gone with it. */
  function closePreviewHelper() {
    const h = previewHelper;
    previewHelper = null;
    previewHelperStuck = false;
    h?.kernel.close();
  }
  /** The helper's one lane: Combine, timeline drags, live sketch bodies and the AI's preview never build two designs on it at once. */
  const onHelper = oneAtATime();
  /** Nothing is using the helper now (a drag over, no Combine, Move, sketch or AI preview): it may be let go. */
  const helperIdle = () => !combineBox.shown && barAsked === null && mode.kind !== "edit" && aiAsked === null && moveAsked === null;
  function previewHelperNow() {
    if (previewHelper === null) {
      const k = ctx.helperKernel?.() ?? null;
      if (k !== null) previewHelper = { kernel: k, cache: BodyCache.onHelperKernel(k) };
    }
    return previewHelper;
  }
  /**
   * Combine's live preview (batch 3, Ben's rule of 16 Dec 2026), drawn again as anything it shows changes: a new
   * Combine's tool bodies see-through over themselves in their operation's colour (blue Join, red Cut, amber
   * Intersect), and once the helper has worked it out (batch 3b), the result itself in place of the target and the
   * tools, exactly as OK makes it. An edited Combine's tools were used up by it, so it shows only its new result. Too
   * slow, refused, or no helper on this computer: the ghost stays, and the line says which.
   */
  function drawCombineGhost() {
    const scene = lastScene;
    const open = shown && combineBox.shown && scene !== null;
    const ready = open && combineTarget !== null && (combineBox.editing !== null || combineTools.length > 0);
    const asked = ready ? `${combineBox.editing ?? ""} ${combineAsked()}` : null;
    if (asked !== combineAskedFor || (asked !== null && designDoc() !== combineAskedDoc)) {
      combineAskedFor = asked;
      combineAskedDoc = asked === null ? null : designDoc();
      const had = combineResultDrawn !== null;
      combineResultDrawn = null;
      combineState = { kind: "ghost" };
      combineResultAsks++;
      if (asked !== null) void askCombineResult(asked);
      if (had) redrawCombineScene();
    }
    const op = combineBox.operation;
    const tools = ready && combineBox.editing === null ? scene!.bodies.filter((b) => combineTools.includes(b.body)) : [];
    if (tools.length === 0) {
      if (combineGhostShown) viewport.showExtrude(null);
      combineGhostShown = false;
    } else {
      combineGhostShown = true;
      viewport.showExtrude({ profiles: [], chosen: null, preview: joinBodies(tools).mesh, arrow: null, pickBodies: true, ...tintOf(op) });
    }
    combinePreviewWordsNow = ready ? combinePreviewWords(op, combineBox.keepTools, combineBox.editing !== null, combineState) : open && combineBox.editing !== null ? COMBINE_EDIT_WORDS : "";
    if (open) combineBox.showPreview(combinePreviewWordsNow, tools.length === 0 ? "" : tintName(op));
    // Read by the tests: how far the preview got, and the drawn bodies' volume once exact.
    const box = ctx.properties.querySelector<HTMLElement>("#combine-panel");
    if (box) Object.assign(box.dataset, { previewState: ready ? combineState.kind : "", previewVolume: combineResultDrawn !== null ? String(combineResultDrawn.volume) : ready && combineState.kind === "exact" ? String(scene!.bodies.reduce((v, b) => v + b.view.volume, 0)) : "" }); // an edit that changes nothing: the bodies shown
    showCombineHint();
  }
  /** The bodies drawn again, with or without Combine's result, and the selection lit only where it matches what is drawn. */
  function redrawCombineScene() {
    if (!shown || lastScene === null) return;
    showBodies(lastScene);
    showSelection();
  }
  /** The design as OK would record it with the picks `asked`, built on the helper; drawn if still asked for when it comes. */
  async function askCombineResult(asked: string) {
    const ask = combineResultAsks;
    const opened = combineOpenings;
    const before = designDoc();
    const id = combineBox.editing;
    const current = () => ask === combineResultAsks && combineOpenings === opened && designDoc() === before && combineAskedFor === asked && combineAskedDoc === before;
    let next: DesignDocument;
    let made: string;
    try {
      if (id === null) ({ doc: next, id: made } = insertCombine(before, combineTarget!, combineTools, combineBox.operation, combineBox.keepTools));
      else [next, made] = [changedCombine(before, id, combineTarget!, combineTools, combineBox.operation, combineBox.keepTools, resultsNow[id]?.pieces?.renumbered ?? []), id];
    } catch (e) {
      combineState = { kind: "refused", why: e instanceof Error ? e.message : String(e) };
      return drawCombineGhost();
    }
    // An edit that changes nothing: the bodies shown are already its result.
    if (next === before) {
      combineState = { kind: "exact" };
      return drawCombineGhost();
    }
    // An answer past the time limit still holds the helper: it is let go, so this one starts at once.
    if (previewHelperStuck) closePreviewHelper();
    const helper = previewHelperNow();
    if (helper === null) return drawCombineGhost(); // no helper on this computer: the ghost alone
    combineState = { kind: "working" };
    drawCombineGhost();
    let done = false;
    const limit = setTimeout(() => {
      if (done) return;
      if (previewHelper === helper) previewHelperStuck = true;
      if (current() && combineState.kind === "working") (combineState = { kind: "slow" }), drawCombineGhost();
    }, COMBINE_PREVIEW_MS);
    let got: CombineResult;
    try {
      got = await onHelper(async () => combineResult(helper.kernel, helper.cache, await settleKept(helper.kernel, before, next, helper.cache), made)); // A2-2: a sketch whose face this edit removes stays where it last was, as OK settles it
    } catch (e) {
      got = { refused: e instanceof Error ? e.message : String(e) };
    } finally {
      done = true;
      clearTimeout(limit);
      if (previewHelper === helper) previewHelperStuck = false;
    }
    // Let go meanwhile (Cancel, OK, another tool), or other picks asked: this answer is out of date.
    if (!current() || previewHelper !== helper) return;
    if ("refused" in got) {
      combineState = { kind: "refused", why: got.refused };
      return drawCombineGhost();
    }
    combineState = { kind: "exact" };
    combineResultDrawn = { scene: got.scene, doc: next, volume: got.volume };
    redrawCombineScene();
    drawCombineGhost();
  }

  /**
   * Timeline drag previews (live previews batch 4, Ben's rule of 16 Dec 2026): while the marker or an item is dragged
   * along the bar, the design as letting go there leaves it (`barEdit`'s own edit, so never an estimate) is built on
   * the helper kernel Combine's exact preview uses (timeline-preview.ts) and drawn in place of the bodies, with a line
   * over the view that names any item that would fail there. A place that changes nothing or is refused draws nothing
   * (the bar marks it). Not while Combine is open: its preview has the helper and its body store then. The helper is
   * let go a while after a drag ends (BAR_HELPER_IDLE_MS), so the next drag reuses what it built.
   */
  let barAsked: string | null = null;
  let barAsks = 0;
  let barTimer: ReturnType<typeof setTimeout> | null = null;
  let barIdle: ReturnType<typeof setTimeout> | null = null;
  const BAR_HELPER_IDLE_MS = 3000;
  const barLine = viewport.element.ownerDocument.createElement("p");
  barLine.id = "timeline-preview-line"; // read by the e2e test
  barLine.className = "move-panel-hint timeline-preview";
  barLine.setAttribute("role", "status");
  barLine.hidden = true;
  viewport.element.append(barLine);
  /** The drag's drop drawn in place of the bodies, while the design it was built from is still the one open. */
  function barDropDrawn() {
    return barDrawn !== null && barDrawn.base === designDoc() ? barDrawn : null;
  }
  function showBarLine(words: string, state: DropPreviewState["kind"] | "") {
    barLine.textContent = words;
    showLines();
    // Read by the tests: how far the drag's preview got, and the drawn bodies' volume once exact.
    Object.assign(viewport.element.dataset, { barPreview: state, barPreviewVolume: barDrawn !== null && state === "exact" ? String(barDrawn.volume) : "" });
  }
  function previewBarDrop(a: BarAction | null) {
    const base = designDoc();
    let next: DesignDocument | null = null;
    if (a !== null && shown && !combineBox.shown) {
      try {
        const r = barEdit(base, a, editingId());
        if (r.kind === "edit") next = r.doc;
      } catch {
        next = null; // a place the bar no longer has: nothing previewed
      }
    }
    const key = next === null ? null : JSON.stringify(a);
    if (key === barAsked && (barDrawn === null || barDrawn.base === base)) return;
    barAsked = key;
    barAsks++;
    if (barTimer !== null) clearTimeout(barTimer);
    barTimer = null;
    if (barIdle !== null) clearTimeout(barIdle);
    barIdle = null;
    const had = barDrawn;
    barDrawn = null;
    showBarLine("", "");
    if (had !== null && had.base === designDoc()) redrawCombineScene(); // the bodies as they are (a drop's own rebuild draws its result)
    if (next === null) {
      if (a === null && !combineBox.shown) barIdle = setTimeout(() => ((barIdle = null), helperIdle() && closePreviewHelper()), BAR_HELPER_IDLE_MS);
      return;
    }
    const ask = barAsks;
    const to = next;
    barTimer = setTimeout(() => ((barTimer = null), void askBarDrop(ask, base, to)), TIMELINE_PREVIEW_WAIT_MS);
  }
  async function askBarDrop(ask: number, base: DesignDocument, next: DesignDocument) {
    const current = () => ask === barAsks && designDoc() === base && !combineBox.shown;
    if (!current()) return;
    if (previewHelperStuck) closePreviewHelper();
    const helper = previewHelperNow();
    if (helper === null) return; // no helper on this computer: the bar's own marks alone
    showBarLine(dropPreviewWords(next, failedNow, { kind: "working" }), "working");
    let done = false;
    const limit = setTimeout(() => {
      if (done) return;
      if (previewHelper === helper) previewHelperStuck = true;
      if (current()) showBarLine(dropPreviewWords(next, failedNow, { kind: "slow" }), "slow");
    }, TIMELINE_PREVIEW_MS);
    let got: Awaited<ReturnType<typeof dropResult>> | { refused: string };
    try {
      got = await onHelper(async () => dropResult(helper.kernel, helper.cache, await settleKept(helper.kernel, base, next, helper.cache))); // settled as OK settles it (app hunt A2-2)
    } catch (e) {
      got = { refused: e instanceof Error ? e.message : String(e) };
    } finally {
      done = true;
      clearTimeout(limit);
      if (previewHelper === helper) previewHelperStuck = false;
    }
    if (!current() || previewHelper !== helper) return;
    if ("refused" in got) return showBarLine(dropPreviewWords(next, failedNow, { kind: "refused", why: got.refused }), "refused");
    barDrawn = { base, next, scene: got.scene, volume: got.volume };
    redrawCombineScene();
    showBarLine(dropPreviewWords(next, failedNow, { kind: "exact", failed: got.failed }), "exact");
  }

  /** The lines over the view, one at a time (a timeline drag's first, then the AI's, then a sketch's, then that a sketch won't follow): each hidden while it has no words. */
  function showLines() {
    let taken = false;
    for (const line of [barLine, aiLine, sketchLine, followLine]) {
      // The AI's words are about the design they were written for: once the design changes they are stale (app hunt A6-6).
      const on: boolean = shown && !taken && line.textContent !== "" && (line !== aiLine || aiWordsBase === designDoc()) && (line !== followLine || (followBase === designDoc() && mode.kind === "none"));
      line.hidden = !on;
      taken ||= on;
    }
  }

  /** That the sketch just left won't move with the bodies before it (wont-follow.ts): once for each sketch, until the design changes or another sketch opens. */
  const followLine = viewport.element.ownerDocument.createElement("p");
  followLine.id = "wont-follow-line"; // read by the e2e test
  followLine.className = "move-panel-hint wont-follow";
  followLine.setAttribute("role", "status");
  followLine.hidden = true;
  viewport.element.append(followLine);
  let followBase: DesignDocument | null = null;
  const followSaid = new Set<string>();
  function sayWontFollow(sketchId: string) {
    const words = followSaid.has(sketchId) ? null : wontFollow(designDoc(), sketchId);
    if (words !== null) followSaid.add(sketchId);
    followLine.textContent = words ?? "";
    followBase = designDoc();
    showLines();
  }

  /**
   * Live bodies while a sketch is edited (live previews batch 4b, D8; Ben's rule of 16 Dec 2026): whatever is built
   * from the sketch (its extrudes, and everything after them) follows it as it is drawn, dragged or dimensioned, not
   * only on Finish Sketch. The design as the sketch now leaves it is built on the helper kernel with the app's own
   * rebuild (timeline-preview.ts `dropResult`) SKETCH_LIVE_WAIT_MS after the sketch stops changing, newest only, and
   * drawn in place of the bodies (where the sketch sees them, sketch-place.ts), snapped to and picked so. Nothing is
   * worked out for a sketch nothing is built from. A line over the view says while it takes a while, past
   * SKETCH_LIVE_MS that Finish Sketch shows them, and names any item the sketch as it is now makes fail.
   */
  let sketchLiveAsked: DesignDocument | null = null;
  let sketchLiveAsks = 0;
  let sketchLiveTimer: ReturnType<typeof setTimeout> | null = null;
  const sketchLine = viewport.element.ownerDocument.createElement("p");
  sketchLine.id = "sketch-live-line"; // read by the e2e test
  sketchLine.className = "move-panel-hint timeline-preview";
  sketchLine.setAttribute("role", "status");
  sketchLine.hidden = true;
  viewport.element.append(sketchLine);
  /** The sketch's live bodies to draw now: while it is edited and nothing but it changed since they were built, or once left, while they are the design's. */
  function sketchLiveDrawn() {
    const live = sketchLive;
    if (live === null) return null;
    const doc = designDoc();
    const again = newFace();
    if (again !== null) return live.doc === again.staged ? live : null;
    if (mode.kind === "edit") return mode.tool.sketch === live.sketch && sameItemsBut(live.doc, doc, live.sketch) ? live : null;
    return live.doc === doc ? live : null;
  }
  function showSketchLine(words: string, state: LiveState["kind"] | "") {
    sketchLine.textContent = words;
    showLines();
    // Read by the tests: how far the live bodies got, and their volume once exact.
    Object.assign(viewport.element.dataset, { sketchLive: state, sketchLiveVolume: state === "exact" && sketchLive !== null ? String(sketchLive.volume) : "" });
  }
  /** Nothing more asked for the sketch (left, or Design put away); bodies already worked out stay while they are the design's. */
  function stopSketchLive() {
    sketchLiveAsks++;
    sketchLiveAsked = null;
    if (sketchLiveTimer !== null) clearTimeout(sketchLiveTimer);
    sketchLiveTimer = null;
    if (sketchLive !== null && sketchLive.doc !== designDoc()) sketchLive = null;
    showSketchLine("", "");
    if (helperIdle() && combineResultDrawn === null) closePreviewHelper();
  }
  /** The sketch whose bodies follow it live: the one edited, or the one on a new face picked for it. */
  const liveSketch = (): string | null => (mode.kind === "edit" ? mode.tool.sketch : newFace()?.staged ? newFace()!.id : null);
  /** The sketch as drawn now (drawSketches: a dragged point's or a typed dimension's too): its bodies worked out a moment after it stops changing. */
  function noteSketchLive(doc: DesignDocument) {
    const id = liveSketch();
    if (doc === sketchLiveAsked || id === null || !shown) return;
    sketchLiveAsked = doc;
    sketchLiveAsks++;
    if (sketchLiveTimer !== null) clearTimeout(sketchLiveTimer);
    sketchLiveTimer = null;
    // As built already (nothing changed, or an Undo back to it), or nothing built from it: the bodies drawn are right.
    if (doc === shownDoc || builtFrom(doc, id) === null) {
      const had = sketchLiveDrawn() !== null;
      sketchLive = null;
      showSketchLine("", "");
      if (had) queueMicrotask(redrawCombineScene); // not from inside drawSketches
      return;
    }
    const ask = sketchLiveAsks;
    sketchLiveTimer = setTimeout(() => ((sketchLiveTimer = null), void askSketchLive(ask, id, doc)), SKETCH_LIVE_WAIT_MS);
  }
  async function askSketchLive(ask: number, id: string, doc: DesignDocument) {
    const current = () => ask === sketchLiveAsks && shown && liveSketch() === id;
    if (!current()) return;
    if (previewHelperStuck) closePreviewHelper();
    const helper = previewHelperNow();
    if (helper === null) return; // no helper on this computer: Finish Sketch builds them, as before
    let done = false;
    showSketchLine(sketchLine.textContent ?? "", "working"); // words only if it takes a while
    const quiet = setTimeout(() => !done && current() && showSketchLine(SKETCH_WORKING_WORDS, "working"), SKETCH_LIVE_QUIET_MS);
    const limit = setTimeout(() => {
      if (done) return;
      if (previewHelper === helper) previewHelperStuck = true;
      if (current()) showSketchLine(newFace() === null ? SKETCH_SLOW_WORDS : NEW_FACE_SLOW_WORDS, "slow");
    }, SKETCH_LIVE_MS);
    let got: DropResult | { refused: string };
    // Settled first, as letting go settles it (timeline-preview.ts `sketchEditResult`, A1-3): the preview is the end result.
    const before = designDoc();
    try {
      got = await onHelper(() => sketchEditResult(helper.kernel, helper.cache, before, doc));
    } catch (e) {
      got = { refused: e instanceof Error ? e.message : String(e) };
    } finally {
      done = true;
      clearTimeout(quiet);
      clearTimeout(limit);
      if (previewHelper === helper) previewHelperStuck = false;
    }
    if (!current() || previewHelper !== helper) return;
    if ("refused" in got) return showSketchLine(sketchLiveWords(doc, failedNow, { kind: "refused", why: got.refused }), "refused");
    sketchLive = { doc, sketch: id, scene: got.scene, results: got.results, volume: got.volume };
    redrawCombineScene();
    drawSketches(); // a sketch on a face is drawn on it as these bodies place it
    if (mode.kind === "pick") offerPlanes(); // the faces are these bodies' now
    showSketchLine(sketchLiveWords(doc, failedNow, { kind: "exact", failed: got.failed }), "exact");
  }

  /**
   * The AI assistant's change drawn before Accept (live previews batch 4c, D13): the commands it proposes played out on
   * a copy of the design exactly as `run` would do them (`aiPlayed`), that design built on the helper kernel and drawn
   * in place of the bodies until Accept, Reject or any change to the design, with a line over the view saying so and
   * naming any item that would fail. The panel's list of sizes stays what Accept is decided on; with no helper on this
   * computer it is all there is, as before.
   */
  let aiAsks = 0;
  let aiAsked: readonly Command[] | null = null;
  const aiLine = viewport.element.ownerDocument.createElement("p");
  aiLine.id = "ai-preview-line"; // read by the e2e test
  aiLine.className = "move-panel-hint timeline-preview";
  aiLine.setAttribute("role", "status");
  aiLine.hidden = true;
  viewport.element.append(aiLine);
  function aiDrawnNow() {
    return aiDrawn !== null && aiDrawn.base === designDoc() ? aiDrawn : null;
  }
  function showAiLine(words: string, state: LiveState["kind"] | "") {
    aiLine.textContent = words;
    aiWordsBase = words === "" ? null : designDoc();
    showLines();
    // Read by the tests: how far the AI's preview got, and the drawn bodies' volume once exact.
    Object.assign(viewport.element.dataset, { aiPreview: state, aiPreviewVolume: state === "exact" && aiDrawn !== null ? String(aiDrawn.volume) : "" });
  }
  /** The assistant's `commands` drawn as Accept would leave the design, or (null) its preview taken away. Changes nothing. */
  async function previewCommands(commands: readonly Command[] | null) {
    const ask = ++aiAsks;
    const had = aiDrawnNow() !== null;
    aiDrawn = null;
    aiAsked = commands;
    showAiLine("", "");
    if (had) redrawCombineScene();
    if (commands === null || !shown) {
      aiAsked = null;
      if (helperIdle() && combineResultDrawn === null) closePreviewHelper();
      return;
    }
    const base = designDoc();
    const current = () => ask === aiAsks && shown && designDoc() === base;
    let next: DesignDocument;
    try {
      next = await aiPlayed(commands, false);
    } catch (e) {
      if (current()) showAiLine(aiPreviewWords(base, failedNow, { kind: "refused", why: e instanceof Error ? e.message : String(e) }), "refused");
      return;
    }
    if (!current() || next === base) return; // nothing to draw: the bodies shown are Accept's
    if (previewHelperStuck) closePreviewHelper();
    const helper = previewHelperNow();
    if (helper === null) return; // no helper on this computer: the panel's list alone
    showAiLine(AI_WORKING_WORDS, "working");
    let done = false;
    const limit = setTimeout(() => {
      if (done) return;
      if (previewHelper === helper) previewHelperStuck = true;
      if (current()) showAiLine(AI_SLOW_WORDS, "slow");
    }, TIMELINE_PREVIEW_MS);
    let got: DropResult | { refused: string };
    try {
      got = await onHelper(async () => dropResult(helper.kernel, helper.cache, await settleKept(helper.kernel, base, next, helper.cache))); // settled as OK settles it (app hunt A2-2)
    } catch (e) {
      got = { refused: e instanceof Error ? e.message : String(e) };
    } finally {
      done = true;
      clearTimeout(limit);
      if (previewHelper === helper) previewHelperStuck = false;
    }
    if (!current() || previewHelper !== helper) return;
    if ("refused" in got) return showAiLine(aiPreviewWords(next, failedNow, { kind: "refused", why: got.refused }), "refused");
    aiDrawn = { base, next, scene: got.scene, volume: got.volume };
    redrawCombineScene();
    showAiLine(aiPreviewWords(next, failedNow, { kind: "exact", failed: got.failed }), "exact");
  }

  /**
   * The Combine panel put away; a new Combine's bodies stay selected, an edited one's are let go. Every other tool
   * calls this as it starts, so Measure (35e2l2) is put away here too: one tool at a time.
   */
  function leaveCombine() {
    sayCombineDone(null); // its "Undo puts it back" stops being true once anything else is opened or recorded (SL #820 D-8)
    measureBox.close();
    constructBox.close(); // Construct (59a2) is put away by every other tool the same way
    leaveChamfer(); // Chamfer (44a-app2) is put away by every other tool the same way
    leavePattern(); // and Pattern (61c)
    leaveShell(); // and Shell (35h2c-app2)
    leaveCopy(); // and Mirror's and Duplicate's panel
    if (!combineBox.shown) return;
    toolsChanged();
    combineOpenings++;
    const edited = combineBox.editing !== null;
    combineBox.hide();
    closePreviewHelper();
    drawCombineGhost(); // put away
    combineTarget = null;
    combineTools = [];
    showCombineHint();
    if (edited) selection.clear();
  }

  // Pattern (step 61c, behind ?pattern and ?all): bodies picked one click at a time (the selection is the bodies while a
  // new one is open), then repeated in a row, a grid or round an axis; the copies previewed see-through as the kernel
  // places them, OK records a Pattern at the marker. Edit feature on a Pattern changes its values and Join, its bodies stay.
  const patternBox = patternPanel(ctx.properties, {
    changed: () => (patternBox.showError(""), schedulePatternPreview()),
    ok: () => void press.okPattern(),
    cancel: () => cancelTool("Pattern"),
  });
  /** The Pattern's bodies (body ids), in the order picked. */
  let patternBodies: string[] = [];
  /** Each opening and closing of the Pattern panel counted: an OK whose check lands after it changed is out of date. */
  let patternOpenings = 0;
  /** The edited Pattern whose own copies are put out of the way while its new ones are previewed (`editMesh`), or null. */
  let patternHides: string | null = null;
  /** An edited joined Pattern's bodies drawn as it copies them, in place of the bodies joined with its old copies (`editMesh`), or null. */
  let patternSwap: ReadonlyMap<string, BodyView> | null = null;
  /** An edited Pattern's bodies as it copies them (`editPreview`), asked of the kernel once per opening. */
  let patternHeld: { opened: number; from: string; views: Promise<BodyView[]> } | null = null;
  /** Typing waits this long after the last key before the preview is worked out again, so a fast typist's every key isn't drawn. */
  const PATTERN_TYPING_MS = 120;
  let patternTimer: ReturnType<typeof setTimeout> | null = null;
  function schedulePatternPreview() {
    if (patternTimer !== null) clearTimeout(patternTimer);
    patternTimer = setTimeout(() => ((patternTimer = null), void refreshPatternPreview()), PATTERN_TYPING_MS);
  }
  /** Whether the copies are drawn (Extrude's see-through preview, with clicks still picking bodies). */
  let patternShowing = false;
  /** The kernel's motions for the preview, the latest ask only (a late answer to older values never draws over newer ones). */
  const patternAsk = latestOnly((request: ReturnType<typeof patternRequest>) => kernel.call("pattern_motions", request));
  /** Over the view while a new Pattern has no body yet: on a phone the panel's own words wait in the shut sheet. */
  const patternHint = viewport.element.ownerDocument.createElement("p");
  patternHint.id = "pattern-hint"; // read by the e2e test
  patternHint.className = "move-panel-hint";
  patternHint.setAttribute("role", "status");
  patternHint.hidden = true;
  viewport.element.append(patternHint);
  const touchNow = () => viewport.element.ownerDocument.defaultView?.matchMedia?.("(pointer: coarse)").matches === true;
  function showPatternHint() {
    patternHint.textContent = patternHintWords(touchNow());
    patternHint.hidden = !(shown && patternBox.shown && patternBox.editing === null && patternBodies.length === 0);
  }
  /** What the panel calls body `id`: its Bodies row ("Body 2"), else its item's name (browser.ts `bodyLabel`). */
  const patternLabel = (id: string) => bodyLabel(designDoc(), id, failedNow);
  /** The copies drawn in the view (`mesh`), or none. */
  function drawPatternCopies(mesh: DisplayMesh | null) {
    if (mesh === null || !shown || !patternBox.shown) {
      if (patternShowing) viewport.showExtrude(null);
      patternShowing = false;
      return;
    }
    patternShowing = true;
    viewport.showExtrude({ profiles: [], chosen: null, preview: mesh, arrow: null, pickBodies: true });
  }
  /**
   * The preview asked again for the bodies and boxes as they are now: values `patternProblem` refuses say why (red)
   * before the kernel is asked, with no copies drawn; else the kernel's motions (`pattern_motions`) place a see-through
   * copy of each body (`copiesMesh`, at most `PREVIEW_POINTS`); a kernel refusal says which value in the pattern's own
   * words. A new Pattern copies its bodies as shown; an edited one the bodies as the rebuild held them just before it
   * (`editPreview`), its own copies put out of the way and, joined with nothing after it, its bodies drawn as they were
   * before its copies were joined in. Join is never drawn done: the copies are drawn unjoined, and the panel says so.
   */
  async function refreshPatternPreview() {
    if (patternTimer !== null) clearTimeout(patternTimer), (patternTimer = null);
    const overlapAsked = ++patternOverlapAsks; // an overlap check under way for older values says nothing
    patternBox.showOverlap("");
    if (!patternBox.shown || lastScene === null) return drawPatternCopies(null);
    // A new Pattern's spacings follow its bodies and directions until typed in, so the copies start side by side and apart.
    if (patternBox.editing === null) {
      const boxes = lastScene.bodies.filter((b) => patternBodies.includes(b.body)).map((b) => b.view.bounds);
      patternBox.followSpacing((axis) => startSpacing(boxes, axis));
    }
    const values = readPatternBoxes(patternBox.typed);
    const editing = patternBox.editing;
    // Round a construction axis (59a3b): one this Pattern can use, turned round as the design last answered it.
    const doc = designDoc();
    const around = values.kind === "circular" ? turnAxisItem(values.axis) : null;
    const axisItem = around === null ? undefined : doc.timeline.features.find((f) => f.id === around);
    const at = editing === null ? insertAt(doc) : doc.timeline.features.findIndex((f) => f.id === editing);
    const axisProblem = values.kind === "circular" ? turnAxisProblem(doc, values.axis, at) : null;
    const problem = patternProblem(values) ?? (axisProblem === null ? null : `${axisProblem.charAt(0).toUpperCase()}${axisProblem.slice(1)}.`);
    const plan = editing === null ? null : editPreview(doc, editing, resultsNow);
    const held = plan !== null && "from" in plan ? plan : null;
    const hides = editing !== null && held !== null ? editing : null;
    if (hides !== patternHides) (patternHides = hides), showBodies(lastScene);
    if (problem !== null) return drawPatternCopies(null), patternBox.showPreview(null, problem, true);
    if (plan !== null && "off" in plan) return drawPatternCopies(null), patternBox.showPreview(null, plan.off);
    if (patternBodies.length === 0) return drawPatternCopies(null), patternBox.showPreview(null);
    const opened = patternOpenings;
    const scene = lastScene;
    const bodiesAsked = [...patternBodies];
    let got: Awaited<ReturnType<typeof patternAsk>>;
    let drawn: readonly PreviewBody[];
    let sources: { body: string; handle: BodyHandle; view: BodyView }[];
    try {
      // The bodies it copies, by the same ids, as the rebuild held them (an edited one), else as shown.
      const views = held === null ? null : await heldPatternViews(opened, held.from);
      drawn = views === null ? scene.bodies : bodiesAsked.map((body, k) => ({ body, view: views[k] }));
      sources = views !== null && held !== null ? bodiesAsked.map((body, k) => ({ body, handle: held.from[k], view: views[k] })) : bodiesAsked.flatMap((body) => {
        const b = scene.bodies.find((x) => x.body === body);
        const handle = handlesNow[body];
        return b === undefined || handle === undefined ? [] : [{ body, handle, view: b.view }];
      });
      if (patternOpenings === opened && held !== null) swapPatternBodies(held.swap && views !== null ? new Map(bodiesAsked.map((b, k) => [b, views[k]] as const)) : null);
      got = await patternAsk(patternRequest(values, axisItem === undefined ? undefined : constructOf(axisItem).answer));
    } catch (e) {
      if (patternOpenings !== opened || !patternBox.shown) return;
      if (!(e instanceof KernelError) || e.kind !== "invalid-input") return drawPatternCopies(null), patternBox.showPreview(null, e instanceof Error ? e.message : String(e), true);
      return drawPatternCopies(null), patternBox.showPreview(null, refusalWords(e.inputs), true);
    }
    if (!got.current || patternOpenings !== opened || !patternBox.shown || lastScene !== scene) return;
    const made = copiesMesh(drawn, bodiesAsked, got.value);
    drawPatternCopies(made?.mesh ?? null);
    const all = got.value.length * bodiesAsked.filter((b) => drawn.some((x) => x.body === b)).length;
    const notes = [held?.note ?? (values.join ? JOINED_NOTE : ""), made !== null && made.copies < all ? somePreviewed(made.copies, all) : ""].filter((w) => w !== "");
    patternBox.showPreview(made === null ? null : made.copies, notes.join(" "));
    if (made !== null) {
      patternBox.showOverlap("checking");
      setTimeout(() => void patternOverlap(overlapAsked, values, sources, got.value), PATTERN_OVERLAP_MS);
    }
  }

  /** Each preview drawn counted: an overlap check for an older one says nothing. */
  let patternOverlapAsks = 0;
  /** How long a drawn preview stays before its overlap check starts, so typing never queues kernel work. */
  const PATTERN_OVERLAP_MS = 250;
  /** A body with more faces than this is not measured (each check measures every face against every face): said as unchecked, never as clear. */
  const PATTERN_OVERLAP_FACES = 400;
  /**
   * Whether the preview's copies touch each other (pattern-overlap.ts): for each body, the offsets its box can't rule
   * out (at most MAX_EXACT, nearest first) measured exactly by the kernel (`body_measure` between the body and itself
   * moved), touching within the body's own tolerance. Calm words under the preview, or nothing; never a refusal.
   */
  async function patternOverlap(asked: number, values: PatternValues, sources: readonly { body: string; handle: BodyHandle; view: BodyView }[], motions: readonly Motion[]) {
    const current = () => asked === patternOverlapAsks && patternBox.shown;
    if (!current()) return;
    const found: OverlapFound[] = [];
    let unchecked = 0;
    try {
      for (const s of sources) {
        if (!current()) return;
        const tolerance = s.view.tolerance;
        const { checks, more } = overlapChecks(values, s.view.bounds, motions, tolerance);
        unchecked += more;
        if (checks.length > 0 && s.view.faces > PATTERN_OVERLAP_FACES) {
          unchecked += checks.length;
          continue;
        }
        const distanceTo = (m: Motion) =>
          bodies.using(async () => {
            if (!current()) return null;
            // Moved for this one question and freed at once, so typing many values never piles bodies up in the kernel.
            const moved = await kernel.call("body_move", s.handle, [m]);
            try {
              return (await kernel.call("body_measure", { body: s.handle }, { body: moved })).distance?.distance ?? null;
            } finally {
              void kernel.call("body_free", moved).catch(() => {});
            }
          }).catch(() => null); // a body the kernel can't measure yet: unchecked, never said apart or touching
        const got = await touchingOffsets(checks, tolerance, distanceTo);
        unchecked += got.unchecked;
        const first = motions[0];
        const span = values.kind === "circular" && first !== undefined && "turn" in first ? turnSpan(s.view.bounds, first.turn.pivot, first.turn.axis, tolerance) : undefined;
        found.push({ name: patternLabel(s.body), touching: got.touching, box: s.view.bounds, tolerance, ...(span === undefined ? {} : { span }) });
      }
    } catch {
      unchecked++;
    }
    if (!current()) return;
    const words = overlapWords(values, found);
    patternBox.showOverlap(words !== "" ? "touch" : unchecked > 0 ? "unchecked" : "clear", words, values.join);
  }

  /** An edited Pattern's bodies as it copies them (`from`, the rebuild's handles), asked once per opening while the handles are the same. */
  function heldPatternViews(opened: number, from: readonly number[]): Promise<BodyView[]> {
    const key = from.join(" ");
    if (patternHeld === null || patternHeld.opened !== opened || patternHeld.from !== key) {
      const views = bodies.using(() => Promise.all(from.map((h) => bodies.view(h))));
      patternHeld = { opened, from: key, views };
      views.catch(() => (patternHeld?.views === views ? (patternHeld = null) : undefined)); // asked again next time
    }
    return patternHeld.views;
  }

  /** An edited joined Pattern's bodies drawn as `swap` has them (null: as built), redrawn when that changes. */
  function swapPatternBodies(swap: ReadonlyMap<string, BodyView> | null) {
    if (swap === null && patternSwap === null) return;
    patternSwap = swap;
    if (shown && lastScene) showBodies(lastScene);
  }

  /**
   * Create ▾ Pattern (with ?pattern or ?all): out of any sketch or other
   * panel first; starts with the selection's bodies (a face or edge picks
   * its body), a row of 3 along X spaced by their length along it and a gap
   * (`startSpacing`, followed until typed in). Edit feature on a Pattern (`id`): its values in the
   * boxes, its bodies as they are (the selection let go).
   */
  function startPattern(id: string | null = null) {
    leaveExplode(); // a tool works on the bodies where they are
    leaveExtrude();
    leaveEdit();
    leaveMove();
    if (mode.kind !== "none") leaveSketch();
    leaveCombine(); // which puts an open Chamfer, Pattern and Measure away too
    patternOpenings++;
    // The construction axes it can turn round (59a3b): before the marker for a new one, before it for an edited one.
    const doc = designDoc();
    patternBox.setAxes(turnAxes(doc, id === null ? insertAt(doc) : doc.timeline.features.findIndex((f) => f.id === id)));
    if (id !== null) {
      const edit = editablePattern(doc, id);
      patternBodies = edit.bodies;
      selection.clear();
      patternBox.show(edit.bodies.map(patternLabel), undefined, edit);
      if (failedNow.has(id)) patternBox.showError(reasonsNow.get(id) ?? "");
    } else {
      patternBodies = pickedBodies(selection.items, lastScene);
      patternBox.show(patternBodies.map(patternLabel)); // its spacings follow the bodies (refreshPatternPreview)
    }
    toolsChanged();
    fold?.reveal(); // the folded panel opens at it (U0b)
    showPatternHint();
    if (id === null) pickPatternBodies();
    else void refreshPatternPreview();
  }

  /**
   * A new Pattern's bodies from the selection, as it changes (a click in the view or a browser row adds a body or takes
   * it out): the selection becomes the bodies; bodies no longer shown (deleted, hidden) are let go. An edited Pattern's
   * bodies stay as made; its preview is drawn again on the bodies as now built.
   */
  function pickPatternBodies() {
    if (!patternBox.shown) return;
    if (patternBox.editing === null) {
      const picked = pickedBodies(selection.items, lastScene);
      const kept = patternBodies.filter((b) => picked.includes(b));
      const bodies = [...kept, ...picked.filter((b) => !kept.includes(b))]; // in the order picked
      const refs = bodies.map(bodyReference);
      const items = selection.items;
      if (items.length !== refs.length || items.some((r, i) => r.kind !== "body" || r.id !== refs[i].id)) return selection.set(refs); // comes back here
      patternBodies = bodies;
      patternBox.setBodies(bodies.map(patternLabel));
    }
    showPatternHint();
    void refreshPatternPreview();
  }

  /** The Pattern panel put away, its preview with it; a new Pattern's bodies stay selected, an edited one's are let go. */
  function leavePattern() {
    if (!patternBox.shown) return;
    patternOpenings++;
    const edited = patternBox.editing !== null;
    patternBox.hide();
    patternBodies = [];
    drawPatternCopies(null);
    if (patternTimer !== null) clearTimeout(patternTimer), (patternTimer = null);
    patternHeld = null;
    if (patternHides !== null || patternSwap !== null) {
      patternHides = null;
      patternSwap = null;
      if (lastScene) showBodies(lastScene);
    }
    showPatternHint();
    toolsChanged();
    if (edited) selection.clear();
  }

  /** OK's words when the design, or the panel, changed while the kernel checked the Pattern: nothing was recorded. */
  const PATTERN_CHANGED = "The design changed while the Pattern was checked: nothing was changed. Press OK again.";
  const PATTERN_PICKS_CHANGED = "The bodies or values changed while the Pattern was checked: nothing was changed. Press OK again.";
  /** What OK was pressed on: the bodies and the boxes. */
  const patternAsked = () => JSON.stringify([patternBodies, patternBox.typed]);

  /**
   * OK: the boxes read (refused in `patternProblem`'s words before the
   * kernel), the Pattern put in at the marker (`insertPattern`) or changed
   * (`changedPattern`), checked by building the design on the kernel (its
   * refusal in the rebuild's words) and recorded as one undo step, "Pattern
   * bodies" or "Edit Pattern 1". A Join whose copies meet nothing asks
   * nothing (Ben's F2, as Combine's Join). An edit that changes nothing
   * closes the panel and records nothing.
   */
  async function finishPattern() {
    if (!patternBox.shown || !patternBox.ready || patternBodies.length === 0) return;
    const values = readPatternBoxes(patternBox.typed);
    const id = patternBox.editing;
    const before = designDoc();
    let next: DesignDocument;
    let made: string;
    try {
      if (id === null) ({ doc: next, id: made } = insertPattern(before, patternBodies, values));
      else [next, made] = [changedPattern(before, id, values), id];
    } catch (e) {
      return patternBox.showError(e instanceof Error ? e.message : String(e));
    }
    if (next === before) return leavePattern();
    const opened = patternOpenings;
    const asked = patternAsked();
    patternBox.busy(true);
    let checked: Checked;
    try {
      // An edit is compared with the build shown now, so a later step it would break is asked about, as Combine's (A1-4).
      checked = await onceMoreAfterRestart(() => checkedItem(kernel, next, made, id === null ? {} : resultsNow));
    } catch (e) {
      checked = { refused: e instanceof Error ? e.message : String(e), misses: [] };
    }
    // Closed, or opened again, while the kernel looked: this OK is out of date.
    if (patternOpenings !== opened) return;
    patternBox.busy(false);
    if (designDoc() !== before) return patternBox.showError(PATTERN_CHANGED);
    if (patternAsked() !== asked) return patternBox.showError(PATTERN_PICKS_CHANGED);
    if (checked.refused !== null) return patternBox.showError(checked.refused);
    if (id !== null && (checked.breaks?.length ?? 0) > 0) {
      const yes = await ctx.history.asking(missAsk.ask(breaksWords(itemLabel(before, id, "Pattern"), checked.breaks!)));
      if (!yes || patternOpenings !== opened) return;
      if (designDoc() !== before) return patternBox.showError(PATTERN_CHANGED);
      if (patternAsked() !== asked) return patternBox.showError(PATTERN_PICKS_CHANGED);
    }
    // A Join whose copies meet nothing records without a question: they stay bodies of their own, as a Combine Join of
    // bodies that don't meet does (Ben's Fusion answer F2; the rebuild gives such a Join no misses).
    if (id === null) selection.clear();
    leavePattern();
    // Its copies numbered as the check built them, in this step (SL #622 item 7).
    menuHost.record(id === null ? PATTERN_STEP : editStep(before, id), checked.numbered ?? next);
  }

  /** Chamfer's words (44a-app2): a face clicked, and the design or picks changed while the kernel checked. */
  const CHAMFER_FACE = "Click or tap an edge: a chamfer cuts back the edges you pick, not a whole face.";
  const CHAMFER_CHANGED = "The design changed while the Chamfer was checked: nothing was changed. Press OK again.";
  const CHAMFER_PICKS_CHANGED = "The edges or sizes changed while the Chamfer was checked: nothing was changed. Press OK again.";
  /** OK's words when the design changed while the kernel checked the Combine: nothing was recorded. */
  const COMBINE_CHANGED = "The design changed while the Combine was checked: nothing was changed. Press OK again.";
  const COMBINE_PICKS_CHANGED = "The bodies or choices changed while the Combine was checked: nothing was changed. Press OK again.";

  /**
   * OK: the Combine made (`insertCombine` at the marker, or
   * `changedCombine`), checked by building the design on the kernel (a
   * Combine the kernel can't make, such as an Intersect of bodies that
   * don't overlap, is refused with its words) and recorded as one undo
   * step, "Combine bodies" or "Edit Combine 1". An edit that changes
   * nothing closes the panel and records nothing.
   */
  /** The panel's choices as one string: target, tools in order, operation, Keep tools. */
  const combineAsked = () => JSON.stringify([combineTarget, combineTools, combineBox.operation, combineBox.keepTools]);
  async function finishCombine() {
    if (!combineBox.shown || !combineBox.ready || combineTarget === null) return;
    const id = combineBox.editing;
    const before = designDoc();
    let next: DesignDocument;
    let made: string;
    try {
      if (id === null) ({ doc: next, id: made } = insertCombine(before, combineTarget, combineTools, combineBox.operation, combineBox.keepTools));
      else [next, made] = [changedCombine(before, id, combineTarget, combineTools, combineBox.operation, combineBox.keepTools, resultsNow[id]?.pieces?.renumbered ?? []), id];
    } catch (e) {
      return combineBox.showError(e instanceof Error ? e.message : String(e));
    }
    if (next === before) return leaveCombine();
    const opened = combineOpenings;
    // What OK was pressed on: a pick, operation or Keep tools changed while the kernel looked is not recorded unseen (hunt 11-06).
    const asked = combineAsked();
    const op = combineBox.operation;
    const tools = [...combineTools];
    // What is checked, said under the buttons with the time so far (robot arm join, 2026-12-11: 91 bodies took minutes, OK greyed out with no word).
    combineBox.busy(true, `Checking the ${OPERATION_WORDS[op]} of ${tools.length + 1} bodies`);
    combineStopped = false;
    // Stop ends the wait at once: the kernel is let go (`stopCalls`), and the check, which may be between kernel calls
    // as Stop is pressed, asks nothing more of it (`stoppable`), so no boolean of minutes starts on the fresh kernel.
    const stopped = new Promise<"stopped">((resolve) => (stopCombineCheck = () => resolve("stopped")));
    const gated = stoppable(kernel, () => combineStopped);
    let checked: Checked;
    try {
      // An edit is compared with the build shown now, so a later step it would break is asked about (SL #676 item 2).
      const got = await Promise.race([onceMoreAfterRestart(() => checkedItem(gated, next, made, id === null ? {} : resultsNow), () => combineStopped), stopped]);
      checked = got === "stopped" ? { refused: KERNEL_BOOLEAN_STOPPED, misses: [] } : got;
    } catch (e) {
      checked = { refused: e instanceof Error ? e.message : String(e), misses: [] };
    } finally {
      stopCombineCheck = () => {};
    }
    // Closed, or opened again, while the kernel looked: this OK is out of date.
    if (combineOpenings !== opened) return;
    combineBox.busy(false);
    if (combineStopped) return combineBox.showError(KERNEL_BOOLEAN_STOPPED);
    if (designDoc() !== before) return combineBox.showError(COMBINE_CHANGED);
    if (combineAsked() !== asked) return combineBox.showError(COMBINE_PICKS_CHANGED);
    if (checked.refused !== null) {
      // A new Combine has no row yet, so "Combine 27" is said as what it is (Ben: what is Combine 27?).
      const label = next.timeline.features.find((f) => f.id === made)?.provenance.self.label;
      const words = id === null && label !== undefined ? refusedHere(checked.refused, label, OPERATION_WORDS[op]) : checked.refused;
      // The tool the refusal names that was picked last (the one the kernel was working in), left out at a press, when others remain.
      const out = id === null && tools.length > 1 ? [...tools].reverse().find((b) => checked.bodies?.includes(b)) : undefined;
      const leaveOut = out === undefined ? undefined : { words: `Leave out ${combineLabel(out)} and try again`, run: () => leaveOutTool(out) };
      return combineBox.showError(words, leaveOut);
    }
    // A Cut or Join whose tools change nothing (Ben, 11 Nov): asked first; Cancel leaves the panel open, nothing recorded.
    if (checked.misses.length > 0 && op !== "intersect") {
      // Held while asked, so an Undo waits for the answer; but a wait for the person, not work (`asking`, SL #397).
      const yes = await ctx.history.asking(missAsk.ask(askWords(op, checked.misses, combineLabel, { kind: "combine", keepTools: combineBox.keepTools })));
      if (!yes || combineOpenings !== opened) return;
      if (designDoc() !== before) return combineBox.showError(COMBINE_CHANGED);
      if (combineAsked() !== asked) return combineBox.showError(COMBINE_PICKS_CHANGED);
    }
    // SL #676 item 2: an edit that breaks a later step (a Cut made a Join, so a piece a later Move moves is gone) asks first.
    if (id !== null && (checked.breaks?.length ?? 0) > 0) {
      const label = before.timeline.features.find((f) => f.id === id)?.provenance.self.label ?? "Combine";
      const yes = await ctx.history.asking(missAsk.ask(breaksWords(label, checked.breaks!)));
      if (!yes || combineOpenings !== opened) return;
      if (designDoc() !== before) return combineBox.showError(COMBINE_CHANGED);
      if (combineAsked() !== asked) return combineBox.showError(COMBINE_PICKS_CHANGED);
    }
    // Named as the panel named them, before the Combine uses them up and the selection lets them go.
    const words = combineDoneWords(next.timeline.features.find((f) => f.id === made)?.provenance.self.label ?? "Combine", op, combineLabel(combineTarget), combineTools.map(combineLabel), combineBox.keepTools, checked.pieces);
    if (id === null) selection.clear();
    // Its pieces numbered as the check built them, in this step (SL #622 item 7).
    menuHost.record(id === null ? COMBINE_STEP : editStep(before, id), checked.numbered ?? next);
    sayCombineDone(words);
  }

  /** A refusal's "Leave out … and try again": tool `body` taken out of the new Combine's picks (the selection), then OK pressed again. */
  function leaveOutTool(body: string) {
    if (!combineBox.shown || combineBox.editing !== null || !combineTools.includes(body)) return;
    combineTools = combineTools.filter((b) => b !== body);
    selection.set([combineTarget!, ...combineTools].map(bodyReference));
    press.okCombine();
  }

  // The panel folds away until something is selected or a tool's box is in it (U0b); the user's pin is kept across mounts.
  fold = propertiesFold(
    ctx.properties,
    ["sketch-panel", "extrude-panel", "feature-edit", "move-panel", "combine-panel", "chamfer-panel", "shell-panel", "pattern-panel", "copy-panel", "construct-panel", "measure-panel"].map((id) => ctx.properties.querySelector<HTMLElement>(`#${id}`)!),
    foldKept ?? { ...FOLDED_AT_START, pinned: readPinned() },
  );
  fold.update({ selected: selection.items.length > 0 });
  // Body facts goes out once the panel it opened folds some other way or a tool's box comes or goes, or the sheet it opened shuts.
  fold.onChange((state) => {
    // A tool's box coming or going is the user moving on (Body facts must never fold a tool's box away); a selection that
    // changes either folds the panel (caught here as not shown) or leaves the numbers up, still Body facts' to put away.
    const movedOn = factsTool !== null && state.tool !== factsTool;
    if (factsByFold && (!panelShown(state) || movedOn)) (factsByFold = false), drawFacts();
  });
  // Taken off at unmount (timeline hunt 2026-11-11: left on the shell's properties slot, each Undo's remount kept the
  // old mount alive with its DOM, design and caches, and long sessions ran out of memory).
  const onPropertiesSheet = (e: Event) => {
    if (factsBySheet && !(e as CustomEvent<{ open: boolean }>).detail?.open) (factsBySheet = false), drawFacts();
  };
  ctx.properties.addEventListener("properties-sheet", onPropertiesSheet);
  // Number boxes and the keys of the open tool (tool-typing.ts), taken off with the workspace too.
  const typing = new AbortController();
  for (const root of [ctx.properties, viewport.element]) firstPressSelects(root, typing.signal);
  const keysToTool = toolTyping(ctx.properties, viewport.element, typing.signal);

  /** Opens item `id`'s sizes in the Edit feature panel, out of any sketch or Extrude panel first. */
  function openEdit(id: string) {
    const item = designDoc().timeline.features.find((f) => f.id === id)!;
    if (isCombineItem(item) && !combineShown()) return panel.showActionNote(COMBINE_OFF, true, true);
    if (isMoveItem(item)) return startMove(id);
    if (isCombineItem(item)) return startCombine(id);
    if (isChamferItem(item)) return chamferShown() ? startChamfer(id) : panel.showActionNote(CHAMFER_OFF, true, true);
    if (isPatternItem(item)) return patternShown() ? startPattern(id) : panel.showActionNote(PATTERN_OFF, true, true);
    if (isShellItem(item)) return shellShown() ? startShell(id) : panel.showActionNote(SHELL_OFF, true, true);
    // Asked before any open tool is left (hunt 11-11, E2: a Copy, which has nothing to edit, shut an open Move and lost
    // what was typed in it before the refusal): an item with nothing to edit says why, in the menu's words, and nothing changes.
    const off = editOff(item);
    if (off !== null) return panel.showError(off);
    const feature = editableFeature(designDoc(), id);
    leaveExtrude();
    leaveMove();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch();
    leaveExplode(); // a tool works on the bodies where they are
    editOpenings++;
    if (editTimer !== null) clearTimeout(editTimer), (editTimer = null);
    editDrawn = null; // another item's preview, if one was open
    editBox.show(feature);
    toolsChanged();
    const end = isSketchExtrude(item) ? extrudeEnd(item) : null;
    editEnd = end === null ? null : { id, to: typeof end === "string" ? null : end.to, picking: false, faces: [], spec: null };
    leaveEditRegions(); // another item's, still offered: its body is drawn again
    editOps = null;
    // Extrude's Operation row (with Combine shown), as Fusion's Extrude edited.
    if (combineShown() && isSketchExtrude(item)) {
      const op = extrudeOperation(item)?.operation ?? "new";
      editOps = { id, operation: op, candidates: null, own: null, kept: new Set(), unticked: new Set(), choices: [], asked: 0 };
      editBox.showOperation(op);
      showEditBodies();
      void loadEditBodies(id);
    } else {
      const op = extrudeOperation(item);
      if (op !== null) editBox.showOperationWords(operationWords(designDoc(), op));
    }
    offered(offerEditRegions(id));
  }

  /** How many times Edit feature was opened or left: an OK still with the kernel is for the panel as it was open then. */
  let editOpenings = 0;
  function leaveEdit() {
    editOpenings++;
    editBox.hide();
    toolsChanged();
    editOps = null;
    if (editTimer !== null) clearTimeout(editTimer), (editTimer = null);
    const drew = editDrawn !== null || editEnd?.picking === true;
    editDrawn = null;
    editEnd = null;
    leaveEditRegions();
    if (drew && shown) {
      if (lastScene) showBodies(lastScene);
      if (!extruding) viewport.showExtrude(null);
    }
  }

  /**
   * Out of the regions Edit feature offers (48d4), by whichever way they are left: the panel closed, or opened on
   * another item (hunt 11-11, A2: that way forgot them without drawing, so the edited extrude's body stayed out of the
   * view and the regions shaded after Cancel). None is shaded, and the body left out while they were is drawn again.
   */
  function leaveEditRegions() {
    if (editRegions === null) return;
    editRegions = null;
    viewport.showExtrude(null);
    if (shown && lastScene) showBodies(lastScene);
  }

  /**
   * Edit feature on an extrude of a sketch (48d4, as Fusion's Extrude edited): its sketch's regions are shaded in the view,
   * the one it extrudes chosen (found by its curves, `offerOf`), so a click or tap picks another, which OK saves with the
   * sizes as one undo step. The sketch's one region is shown too, chosen. An old extrude without a region chooses none
   * while its sketch has several (picking one gives it a region); a sketch gone, or one the kernel refuses, offers none.
   */
  async function offerEditRegions(id: string) {
    const doc = designDoc();
    const f = doc.timeline.features.find((x) => x.id === id);
    if (!f || !isSketchExtrude(f)) return;
    const sketchId = f.intent.parameters.sketch as string;
    const sketch = doc.sketches.find((x) => x.id === sketchId);
    if (!sketch || !doc.timeline.features.some((x) => x.id === sketchId)) return;
    let offers: RegionOffer[];
    try {
      offers = (await regionOffers(kernel, sketch, sketchPlane(doc, sketchId, placedNow))).offers;
    } catch {
      return;
    }
    // Closed, opened on another item, or the design changed while the kernel looked: out of date.
    if (editBox.editing !== id || designDoc() !== doc || offers.length === 0) return;
    const saved = f.intent.parameters.region as RegionRef | undefined;
    const found = saved === undefined ? (offers.length === 1 ? offers[0] : undefined) : offerOf(offers, sketchId, saved);
    // Bug-reports #61 L4-2: while the extrude keeps a last shape its sketch doesn't make its region, so one that can be
    // extruded and has the same curves is another, never shown as the one it extrudes.
    const chosen = found === undefined || (saved !== undefined && found.refused === undefined && keptOf(doc, f) !== undefined) ? null : found.id;
    // The sketch's one region, the one it extrudes: nothing to pick, so nothing shaded and its body stays drawn.
    if (offers.length === 1 && chosen !== null) return;
    editRegions = { id, sketch: sketchId, name: sketchLabel(sketchId), offers, chosen, picked: null };
    editBox.showRegion(editRegionWords(editRegions.name, offers.length, chosen !== null, false));
    showEditRegions();
  }

  /**
   * The bodies drawn while Edit feature offers regions: every one but the edited extrude's own, which stands on its
   * sketch and would hide the regions (Fusion rolls the timeline back to before it while it is edited); the whole
   * scene otherwise.
   */
  /** The bodies' mesh as drawn while a tool previews, and the bodies drawn in it in order (each body's colour goes on its faces, step 66b). */
  function editMesh(scene: Scene): { mesh: DisplayMesh; bodies: readonly DrawnBody[] } {
    // A timeline drag's drop before letting go (batch 4): every body as the drop's rebuild makes them, on the helper.
    const drop = barDropDrawn();
    if (drop !== null) return { mesh: drop.scene.mesh, bodies: drop.scene.bodies };
    // The AI's change before Accept (batch 4c): every body as Accept's rebuild makes them, on the helper.
    const ai = aiDrawnNow();
    if (ai !== null) return { mesh: ai.scene.mesh, bodies: ai.scene.bodies };
    // Combine's result before OK (batch 3b): every body as OK's rebuild makes them, worked out on the helper kernel.
    if (combineResultDrawn !== null) return { mesh: combineResultDrawn.scene.mesh, bodies: combineResultDrawn.scene.bodies };
    // An edited Move's result before OK (A2-6): the items after it built on the moved bodies, on the helper kernel.
    const moved = moveDrawnNow();
    if (moved !== null) return { mesh: moved.scene.mesh, bodies: moved.scene.bodies };
    // An edited Pattern's own copies (61c) put out of the way while its new ones are previewed, and a joined one's
    // bodies drawn as it copies them, not joined with its old copies.
    const swap = patternSwap;
    if ((patternHides !== null && scene.bodies.some((b) => bodyItem(b.body) === patternHides)) || (swap !== null && scene.bodies.some((b) => swap.has(b.body)))) {
      const bodies = scene.bodies.filter((b) => bodyItem(b.body) !== patternHides).map((b) => (swap?.has(b.body) ? { ...b, view: swap.get(b.body)! } : b));
      return { mesh: joinBodies(bodies).mesh, bodies };
    }
    // The Chamfer's cut before OK (44a-app3): its body drawn as the kernel chamfers it.
    if (chamferDrawn !== null) {
      const c = chamferDrawn;
      const swapped = scene.bodies.some((b) => b.body === c.body);
      return { mesh: previewedMesh(scene, c.body, c.view), bodies: swapped ? scene.bodies.map((b) => (b.body === c.body ? { body: b.body, view: c.view } : b)) : scene.bodies };
    }
    // The Shell's hollow before OK (35h2c-app2): its body (an edited Shell's every body) drawn as the kernel hollows it.
    if (shellDrawn !== null) {
      const drawn = drawnShell(scene, shellDrawn.replaced, shellDrawn.preview).scene;
      return { mesh: drawn.mesh, bodies: drawn.bodies };
    }
    // Edit feature waiting for the face to go up to: every body as it is, so the faces clicked are the ones on screen.
    if (editEnd?.picking) return { mesh: scene.mesh, bodies: scene.bodies };
    // Edit feature's preview in place (edit-preview.ts): the edited Box, Cylinder or Sphere drawn at the sizes typed.
    const d = editDrawn;
    if (d !== null && d.way === "in-place" && editRegions === null && scene.bodies.some((b) => ownBodies(d.id).includes(b.body))) {
      const own = ownBodies(d.id);
      if (own.length === 1 && d.views.length === 1) return { mesh: previewedMesh(scene, own[0], d.views[0]), bodies: scene.bodies.map((b) => (b.body === own[0] ? { body: b.body, view: d.views[0] } : b)) };
      const bodies = bodiesInPlace(scene.bodies, own, d.views);
      return { mesh: joinMeshes(bodies.map((b) => b.view.mesh)), bodies };
    }
    // Every body of the edited extrude is out of the way of its regions, not only its first (several profiles make several).
    const hidden = new Set(editRegions === null ? [] : ownBodies(editRegions.id));
    if (!scene.bodies.some((b) => hidden.has(b.body))) return { mesh: scene.mesh, bodies: scene.bodies };
    const bodies = scene.bodies.filter((b) => !hidden.has(b.body));
    return { mesh: joinBodies(bodies).mesh, bodies };
  }

  /** The regions Edit feature offers, drawn in the view with the chosen one, the edited body put out of the way; read by the tests from the panel. */
  function showEditRegions() {
    const r = editRegions;
    if (!shown || r === null || editEnd?.picking) return;
    if (lastScene) showBodies(lastScene);
    viewport.showExtrude({ profiles: r.offers, chosen: r.chosen, arrow: null, ...editGhost() });
    const edit = ctx.properties.querySelector<HTMLElement>("#feature-edit");
    if (edit) Object.assign(edit.dataset, { previewWay: editDrawn?.way ?? "", previewVolume: editDrawnVolume() });
    const box = ctx.properties.querySelector<HTMLElement>("#feature-edit");
    if (box) Object.assign(box.dataset, { regions: r.offers.map((o) => o.id).join(" "), regionChosen: r.chosen ?? "" });
  }

  /** A click or tap on a region while Edit feature is open: it is the one OK saves; one that can't be extruded says why. */
  function pickEditRegion(offerId: string) {
    const r = editRegions;
    const offer = r?.offers.find((o) => o.id === offerId);
    if (!r || !offer || offer.sketch !== r.sketch) return;
    if (offer.refused !== undefined) return void editBox.showError(regionRefusedWords(r.name, offer.refused));
    // SL #611 C2: a region that is already another of the extrude's profiles can't be its first as well.
    const f = designDoc().timeline.features.find((x) => x.id === r.id);
    if (f && moreProfiles(f).some((p) => p.sketch === r.sketch && p.region !== undefined && offerOf(r.offers, r.sketch, p.region)?.id === offer.id)) return void editBox.showError(alreadyPicked(f.provenance.self.label));
    Object.assign(r, { chosen: offer.id, picked: offer.ref });
    editBox.showError("");
    editBox.showRegion(editRegionWords(r.name, r.offers.length, true, true));
    showEditRegions();
  }

  /**
   * OK: the typed sizes made the item's (`editFeature`), checked by the
   * kernel (`refusedSizes`) and recorded as one undo step ("Edit Extrude
   * 1") only when it takes them; the rebuild builds the item and everything
   * after it. A refused size keeps the panel open with the kernel's words
   * and records nothing; sizes that change nothing close it.
   */
  async function finishEdit(typed: Partial<Record<SizeKey, string>>, flip?: boolean, symmetric?: boolean) {
    const id = editBox.editing;
    if (id === null) return;
    // The panel as it is open now: closed and opened again on the same item while the kernel checks, this OK is still
    // the closed one's and records nothing (Undo hunt 2026-11-12, #622: OK, Cancel, open again recorded the cancelled
    // edit and shut the new panel). Extrude, Move and Combine count their openings the same way.
    const opened = editOpenings;
    const before = designDoc();
    let next: DesignDocument;
    try {
      const f = editableFeature(before, id);
      const read = readTyped(f.keys, typed);
      if (!("sizes" in read)) {
        const key = "bad" in read ? read.bad : read.refused;
        const label = f.shape === "sketch-extrude" ? "distance" : parameterRows(f.shape).find((r) => r.key === key)!.label.toLowerCase();
        if ("bad" in read) return editBox.showError(`Type the ${label} in mm.`);
        // A length's limits say "A length …"; a comma that could separate thousands says what it could mean (issue #518).
        return editBox.showError(read.why.startsWith("A length") ? `The ${label}${read.why.slice("A length".length)}` : `The ${label}: ${read.why}`);
      }
      // Through all (version 23) let go first, so Symmetric ticked in the same edit can take its place.
      if (editBox.to === true && editEnd?.to == null) return;
      next = editFeature(endLetGo(before, id), id, read.sizes, flip, editRegions?.id === id ? (editRegions.picked ?? undefined) : undefined, symmetric);
      // Its operation (with Combine shown): New body, or Join, Cut or Intersect with the bodies ticked.
      const op = editOps?.id === id ? editBox.operation : null;
      if (op !== null && editOps !== null) {
        if (op !== "new" && editOps.candidates === null) return editBox.showError("Wait a moment: the bodies the extrude reaches are still being found.");
        next = setExtrudeOperation(next, id, op === "new" ? null : { operation: op, bodies: tickedBodies(editOps.choices) });
      }
      // Ticked: last, once it is a Cut or Intersect.
      next = endTaken(next, id);
    } catch (e) {
      return editBox.showError(e instanceof Error ? e.message : String(e));
    }
    if (next === before) return leaveEdit();
    // Editing an extrude confirms its pieces the last build warned about as they are now, as editing a Combine does (hunt 11-08).
    next = forgetPieces(next, id, resultsNow[id]?.pieces?.renumbered ?? []);
    editBox.busy(true);
    let refused: string | null;
    let misses: Miss[] = [];
    let numbered: DesignDocument | undefined;
    let breaks: string[] | undefined;
    try {
      refused = await refusedSizes(kernel, before, next, id);
      // An extrude that joins, cuts or intersects: its boolean must work too, or the edit says why and records nothing.
      const now = next.timeline.features.find((f) => f.id === id);
      if (refused === null && now !== undefined && (isOperationExtrude(now) || (isSketchExtrude(now) && typeof extrudeEnd(now) !== "string"))) ({ refused, misses, numbered, breaks } = await onceMoreAfterRestart(() => checkedItem(kernel, next, id, resultsNow)));
    } catch (e) {
      refused = e instanceof Error ? e.message : String(e);
    }
    // Closed, or the design changed while the kernel looked: this edit is out of date.
    if (editBox.editing !== id || editOpenings !== opened) return;
    editBox.busy(false);
    if (designDoc() !== before) return editBox.showError(CHANGED_WHILE_CHECKING);
    if (refused !== null) return editBox.showError(refused);
    // Its Cut or Join now reaches nothing (#521): asked first; Cancel leaves the panel open.
    const op = extrudeOperation(next.timeline.features.find((f) => f.id === id)!)?.operation;
    if (misses.length > 0 && (op === "cut" || op === "join")) {
      if (!(await askExtrudeMisses(next, id, op, misses)) || editBox.editing !== id || editOpenings !== opened) return;
      if (designDoc() !== before) return editBox.showError(CHANGED_WHILE_CHECKING);
    }
    // SL #676 item 2: an operation changed so a later step no longer finds its body asks first, as a Combine's edit does.
    if ((breaks?.length ?? 0) > 0) {
      const label = before.timeline.features.find((f) => f.id === id)?.provenance.self.label ?? "the extrude";
      if (!(await ctx.history.asking(missAsk.ask(breaksWords(label, breaks!)))) || editBox.editing !== id || editOpenings !== opened) return;
      if (designDoc() !== before) return editBox.showError(CHANGED_WHILE_CHECKING);
    }
    // Its pieces numbered as the check built them, in this step (SL #622 item 7).
    menuHost.record(editStep(before, id), numbered ?? next);
  }

  /**
   * Move (35e2b), from Modify ▾, M, or Edit feature on a Move; Rotate (Ben,
   * 2026-10-29, its own tool) from Modify ▾ or Shift+R: out of any sketch
   * or other panel first. A new one starts with the selection's bodies (a
   * face or edge picks its body) and turns about their centre; an edited
   * one opens in the tool its numbers say (move.ts moveKindOf), shows them
   * and keeps its bodies.
   */
  function startMove(id: string | null = null, kind: MoveKind = "move") {
    leaveExplode(); // a tool works on the bodies where they are
    moveFromInsert = false;
    moveAfterStep = false;
    moveOfCopy = false;
    leaveExtrude();
    leaveEdit();
    leaveCombine();
    if (mode.kind !== "none") leaveSketch();
    moveOpenings++;
    dragCalledOff = false;
    const doc = designDoc();
    if (id !== null) {
      const f = doc.timeline.features.find((x) => x.id === id)!;
      moveBodies = movedBodies(f);
      toolsChanged();
      moveBox.show({ id, kind: moveKindOf(f), name: itemName(f), bodies: moveBodies.map((b) => bodyLabel(doc, b, failedNow, f)), values: moveValues(f) });
      // Its bodies picked as a new Move's are (35e2i), so a click adds one or takes one out; this comes back through pickMoveBodies.
      const shownNow = new Set((lastScene?.bodies ?? []).map((b) => b.body));
      selection.set(moveBodies.filter((b) => shownNow.has(b)).map(bodyReference));
      return pickMoveBodies();
    }
    moveBodies = pickedBodies(selection.items, lastScene);
    const [pivotX, pivotY, pivotZ] = startPivot(moveBodies, lastScene);
    toolsChanged();
    moveBox.show({ id: null, kind, name: MOVE_VERBS[kind], bodies: bodyLabels(moveBodies), values: { ...NO_MOVE, pivotX, pivotY, pivotZ } });
    pickMoveBodies();
  }

  /**
   * A new Move's bodies from the selection, as it changes: a face or edge
   * picked stands for its body, so the selection becomes the bodies (they
   * light as picked); the names, the pivot (unless typed) and the preview
   * follow.
   */
  function pickMoveBodies() {
    const id = moveBox.editing;
    let picked = pickedBodies(selection.items, lastScene);
    // An edited Move (35e2i) can't move a body made after it: the pick is let go, saying why.
    const edited = id === null ? null : editedBodies(designDoc(), id, moveBodies, picked, lastScene);
    if (edited?.refused) {
      moveBox.showError(edited.refused);
      picked = picked.filter((b) => edited.bodies.includes(b));
    }
    const refs = picked.map(bodyReference);
    const items = selection.items;
    if (items.length !== refs.length || items.some((r, i) => r.kind !== "body" || r.id !== refs[i].id)) return selection.set(refs); // comes back here
    moveBodies = edited ? edited.bodies : picked;
    if (snapping?.from && !picked.includes(snapping.from.body)) snapping.from = null;
    if (snapping && picked.length === 0) snapping = null;
    showMoveHint();
    moveBox.setBodies(edited ? heldLabels(moveBodies) : bodyLabels(picked));
    // The pivot follows the bodies unless typed. A new Move's are where the scene shows them. An edited Move's, once its
    // Centre of the bodies was pressed, are found where they were before it, as the button finds them (hunt 11-11, E1:
    // read off the scene here, a click on a body or a rebuild put the pivot where the bodies end up).
    if (id === null) moveBox.setPivot(startPivot(picked, lastScene));
    else if (!moveBox.pivotTyped) void centreOfBodies();
    previewMove();
  }

  /**
   * The preview: a new Move's bodies drawn turned and shifted by the boxes
   * as typed (move-tool.ts `movedMesh`, no kernel call), the rest as built;
   * an edited Move's bodies where OK will put them (35e2c, `editedMoveMesh`:
   * out of where the Move put them as built, into where the boxes say); a
   * box that isn't a number shows them as built. The arrows and rings
   * follow (`showMoveHandles`).
   */
  /**
   * Centre of the bodies: the centre of the box round the Move's bodies
   * where they are before it. A new Move's are where the scene shows them;
   * an edited Move's are found as the Moves from it on hold them
   * (`heldBefore`), since the scene shows them after it and every later
   * Move. Nothing changes if the panel moved on while the kernel answered.
   */
  async function centreOfBodies() {
    const id = moveBox.editing;
    const scene = lastScene;
    const picked = [...moveBodies];
    let boxes: (readonly [readonly [number, number, number], readonly [number, number, number]])[];
    if (id === null) boxes = (scene?.bodies ?? []).filter((b) => picked.includes(b.body)).map((b) => b.view.bounds);
    else {
      const held = heldBefore(designDoc(), resultsNow, id, picked);
      try {
        boxes = [];
        for (const [n, body] of picked.entries()) {
          const h = held[n];
          const shown = scene?.bodies.find((b) => b.body === body);
          if (h !== null) boxes.push((await bodies.view(h)).bounds);
          else if (shown) boxes.push(shown.view.bounds);
        }
      } catch {
        return; // the kernel didn't answer: the pivot stays as typed
      }
    }
    if (!moveBox.shown || moveBox.editing !== id || lastScene !== scene || picked.join() !== moveBodies.join()) return;
    moveBox.setPivot(boxCentre(boxes));
    previewMove();
  }

  function previewMove() {
    if (!lastScene) return;
    const read = readMoveBoxes(moveBox.typed);
    const v = moveBox.shown && "values" in read && previewable(read.values) ? read.values : null;
    const id = moveBox.editing;
    askMoveResult(id, v);
    if (moveDrawnNow() !== null) return showBodies(lastScene), showMoveHandles();
    drawBody(v === null ? lastScene.mesh : id === null ? movedMesh(lastScene, moveBodies, v) : editedMoveMesh(lastScene, designDoc(), resultsNow, id, v, moveBodies));
    viewport.showFaceColours?.(faceColours(lastScene.bodies, designDoc())); // a Move's preview keeps every face where it was in the list
    showMoveHandles();
  }

  /**
   * An edited Move's whole result (app hunt A2-6; Ben, 16 Dec 2026: every change shows its end result before it is
   * committed): with items after it that build on the moved bodies (`laterBuilds`), the design as OK records it is built
   * on the helper kernel once the values have rested MOVE_RESULT_WAIT_MS, and drawn in place of the instant preview,
   * which `previewMove` goes on drawing until then. So a drag asks no kernel and draws as before; only the newest values
   * are worked out, the app's own kernel never. Not while Snap picks: a pick is read on the bodies `lastScene` numbers.
   */
  let moveAsked: string | null = null;
  let moveAskedDoc: DesignDocument | null = null;
  let moveAsks = 0;
  let moveTimer: ReturnType<typeof setTimeout> | null = null;
  const MOVE_RESULT_WAIT_MS = 120;
  function askMoveResult(id: string | null, v: MoveValues | null) {
    const base = designDoc();
    let next: DesignDocument | null = null;
    if (shown && id !== null && v !== null && snapping === null && laterBuilds(base, resultsNow, id)) {
      try {
        next = changedMove(base, id, v, moveBodies);
      } catch {
        next = null; // no bodies picked: OK says why
      }
    }
    const key = next === null || next === base ? null : JSON.stringify([id, v, moveBodies]);
    if (key === moveAsked && (key === null || moveAskedDoc === base)) return;
    moveAsked = key;
    moveAskedDoc = key === null ? null : base;
    const ask = ++moveAsks;
    if (moveTimer !== null) clearTimeout(moveTimer);
    moveTimer = null;
    const had = moveDrawn !== null;
    moveDrawn = null;
    if (had) lightDrawn();
    if (key === null) return showMoveState(null, null);
    showMoveState(next!, { kind: "working" });
    moveTimer = setTimeout(() => ((moveTimer = null), void buildMoveResult(ask, base, next!)), MOVE_RESULT_WAIT_MS);
  }
  function showMoveState(next: DesignDocument | null, state: MovePreviewState | null) {
    moveBox.showLater(next === null || state === null ? null : movePreviewWords(next, failedNow, state));
    // Read by the tests: how far the result got, and the drawn bodies' volume once exact.
    const box = ctx.properties.querySelector<HTMLElement>("#move-panel");
    if (box) Object.assign(box.dataset, { previewState: state?.kind ?? "", previewVolume: state?.kind === "exact" && moveDrawn !== null ? String(moveDrawn.volume) : "" });
  }
  async function buildMoveResult(ask: number, base: DesignDocument, next: DesignDocument) {
    const current = () => ask === moveAsks && shown && moveBox.shown && designDoc() === base;
    if (!current()) return;
    if (previewHelperStuck) closePreviewHelper();
    const helper = previewHelperNow();
    if (helper === null) return showMoveState(next, { kind: "ghost" });
    let done = false;
    const limit = setTimeout(() => {
      if (done) return;
      if (previewHelper === helper) previewHelperStuck = true;
      if (current()) showMoveState(next, { kind: "slow" });
    }, TIMELINE_PREVIEW_MS);
    let got: DropResult | { refused: string };
    try {
      got = await onHelper(async () => dropResult(helper.kernel, helper.cache, await settleKept(helper.kernel, base, next, helper.cache))); // settled as OK settles it (app hunt A2-2)
    } catch (e) {
      got = { refused: e instanceof Error ? e.message : String(e) };
    } finally {
      done = true;
      clearTimeout(limit);
      if (previewHelper === helper) previewHelperStuck = false;
    }
    if (!current() || previewHelper !== helper) return;
    if ("refused" in got) return showMoveState(next, { kind: "refused", why: got.refused });
    moveDrawn = { base, next, scene: got.scene, volume: got.volume };
    previewMove();
    lightDrawn();
    showMoveState(next, { kind: "exact", failed: got.failed });
  }
  /** The bodies picked lit on the bodies drawn now: the result's faces are numbered apart from the scene's. */
  function lightDrawn() {
    viewport.showSelection(highlightOf(selection.items, moveDrawnNow()?.scene ?? lastScene));
  }

  /**
   * Move's arrows and rings (35e2c) where the pivot ends up, while the panel
   * is open on bodies and every box reads as a number (a box half typed
   * hides them, as it stops the preview); taken away otherwise.
   */
  function showMoveHandles() {
    const read = readMoveBoxes(moveBox.typed);
    // Not while Snap picks (35e2d): a click on the bodies is a pick then, never a grab of an arrow or ring over them.
    const on = shown && moveBox.shown && moveBodies.length > 0 && snapping === null && "values" in read && previewable(read.values);
    viewport.showMoveHandles(on ? { centre: handlesCentre(read.values), kind: moveBox.kind } : null);
  }

  /** The Move's numbers as a handle's drag began (the boxes then), or null while none is held. */
  let dragFrom: MoveValues | null = null;
  /**
   * A Move handle dragged (35e2c): the handle's box set to its number at the
   * press moved by the drag in whole millimetres or 15° steps
   * (`draggedValues`), so the typed values follow the drag and the preview
   * and handles follow the box; a box typed after the drag is the user's.
   */
  /** Escape called the held drag off (bug hunt 11-04, E6): the viewer still holds it, so its moves are let go until its release. */
  let dragCalledOff = false;
  /** The handle held while `dragFrom` is set. */
  let dragHandle: MoveParam | null = null;
  const onMovePointer: SharedViewport["onMovePointer"] = (pointer) => {
    if (dragCalledOff) {
      if (pointer.done) dragCalledOff = false;
      return;
    }
    if (!moveBox.shown) return;
    if (dragFrom === null) {
      const read = readMoveBoxes(moveBox.typed);
      if ("bad" in read) return moveBox.showError(`Type the ${MOVE_BOX_WORDS[read.bad]}.`);
      dragFrom = read.values;
    }
    dragHandle = pointer.handle;
    moveBox.setValue(pointer.handle, draggedValues(dragFrom, pointer.handle, pointer.amount)[pointer.handle]);
    moveBox.dragging(pointer.done ? null : pointer.handle); // the box being changed glows while the drag lasts
    if (pointer.done) dragFrom = null;
    previewMove();
  };

  /** The held handle's drag called off: its box back to its number at the press, the rest of the drag let go. */
  function callOffMoveDrag() {
    if (dragFrom === null) return;
    if (dragHandle !== null) moveBox.setValue(dragHandle, dragFrom[dragHandle]);
    dragFrom = null;
    dragCalledOff = true;
    moveBox.dragging(null);
    previewMove();
  }

  function startSnap() {
    if (!moveBox.shown || moveBodies.length === 0) return;
    snapping = { from: null };
    moveBox.showError("");
    showMoveHint();
    previewMove(); // an edited Move's result put away: a pick is read on the bodies as numbered in the scene
  }
  function stopSnap() {
    snapping = null;
    showMoveHint();
    previewMove(); // the items after an edited Move, left as they are while Snap picked, worked out again
  }
  /**
   * A click while Snap picks: the first, a face or edge of a body the Move
   * moves; the second, one of another body, where it lands. The boxes are
   * then set to the numbers that lay the one on the other (move-snap.ts,
   * on top of the turn they held) and the preview follows; OK records them
   * as typed numbers. A curved face, a body on the wrong side or a face
   * onto an edge says why and waits for another pick; empty space does
   * nothing.
   */
  function snapPick(pick: Parameters<NonNullable<SharedViewport["onPick"]>>[0]) {
    const at = pick.edge != null ? ({ kind: "edge", index: pick.edge } as const) : pick.face !== null ? ({ kind: "face", index: pick.face } as const) : null;
    const hit = at && lastScene ? sceneHit(lastScene, at.kind, at.index) : null;
    if (!snapping || !at || !hit || !lastScene) return;
    const body = lastScene.bodies[hit.body];
    const got = snapPart(body.view, at.kind, hit.index);
    if ("refused" in got) return moveBox.showError(got.refused);
    const moving = moveBodies.includes(body.body);
    if (snapping.from === null) {
      if (!moving) return moveBox.showError(SNAP_NOT_MOVING);
      snapping.from = { body: body.body, part: got.part };
      moveBox.showError("");
      return showMoveHint();
    }
    if (moving) return moveBox.showError(SNAP_MOVING);
    const read = readMoveBoxes(moveBox.typed);
    if ("bad" in read) return moveBox.showError(`Type the ${MOVE_BOX_WORDS[read.bad]}.`);
    const ends = snapEnds(designDoc(), resultsNow, moveBox.editing, snapping.from.body, snapping.from.part, got.part, { body: body.body, bodies: moveBodies });
    const r = snappedValues(read.values, ends.from, ends.to);
    if ("refused" in r) return moveBox.showError(r.refused);
    moveBox.setValues(r.values);
    moveBox.showError("");
    stopSnap();
    previewMove();
  }

  /** Each opening and closing of the Move panel counted: an OK whose check lands after it changed is out of date (bug hunt 11-04, E2). */
  let moveOpenings = 0;
  /** The open Move is the one an Insert started on its new body (Ben, 2026-11-04): leaving it lets that body go again, as Insert left nothing picked before. */
  let moveFromInsert = false;
  /**
   * The Move open is the one Insert or Duplicate opened on what it just made (issue #520): part of that command, so Undo
   * takes back the Insert or Duplicate, the Move with it, as before; any other open Move is cancelled alone.
   */
  let moveAfterStep = false;
  /** The Move panel put away, its preview with it; a new Move's picked bodies stay selected, an edited one's are let go (35e2i). */
  /** A new Move open whose boxes move and turn nothing yet: Cancel would lose nothing. */
  /** The Move panel's boxes read and moving, turning and scaling nothing (an empty box counts as 0); a box that can't be read is not still. */
  function moveStill(): boolean {
    const read = readMoveBoxes(moveBox.typed);
    return "values" in read && read.values.scale === undefined && (["x", "y", "z", "turnX", "turnY", "turnZ"] as const).every((k) => read.values[k] === 0);
  }
  function moveUntouched(): boolean {
    if (!moveBox.shown || moveBox.editing !== null) return false;
    const read = readMoveBoxes(moveBox.typed);
    return "values" in read && (["x", "y", "z", "turnX", "turnY", "turnZ"] as const).every((k) => read.values[k] === 0);
  }

  /** The Move open is the one a Duplicate (or a paste) opened on its copies, which lie exactly on their bodies until moved. */
  let moveOfCopy = false;
  /** Cancel of the Move panel: after a Duplicate it takes the copies away too, as one Undo does, or they would stay out of sight inside their bodies. */
  function cancelMove() {
    const copied = moveOfCopy && ctx.history.undoLabel() === DUPLICATE_STEP;
    leaveMove();
    if (copied) ctx.undo?.();
  }

  function leaveMove() {
    if (!moveBox.shown) return;
    moveAfterStep = false;
    moveOfCopy = false;
    toolsChanged();
    moveOpenings++;
    // An edited Move's bodies, and the new body an Insert picked for its Move, were picked by the tool, not the user.
    const edited = moveBox.editing !== null || moveFromInsert;
    const fromInsert = moveFromInsert;
    moveFromInsert = false;
    moveBox.hide();
    moveBodies = [];
    dragFrom = null;
    snapping = null;
    showMoveHint();
    viewport.showMoveHandles(null);
    askMoveResult(null, null); // nothing more asked, and its result put away
    if (helperIdle() && combineResultDrawn === null) closePreviewHelper();
    if (lastScene) showBodies(lastScene);
    if (edited) selection.clear();
    // And the panel stays open at the new body's sizes, as Insert left it (U0d): the fold sees the Move's box go in a
    // microtask (properties-fold.ts), queued as it hid above, so it is opened again in the one after.
    if (fromInsert) queueMicrotask(() => fold?.reveal(true));
    // A phone's toolbar, swiped along to Insert, goes back to its start: Create sketch is what comes next.
    if (fromInsert) ctx.toolbar.scrollLeft = 0;
  }

  /** OK's words when the design changed while the kernel checked the Move: nothing was recorded. */
  const MOVE_CHANGED = "The design changed while the Move was checked: nothing was changed. Press OK again.";

  /**
   * OK: the boxes read (one that isn't a number says which), the Move made
   * (`insertMove` at the marker, or `changedMove`), checked by building the
   * design on the kernel (`refusedMove`: a body moved out past model space
   * is refused with the kernel's words) and recorded as one undo step,
   * "Move bodies" or "Edit Move 1". A new Move that moves, turns and scales nothing, or an
   * edit that changes nothing, closes the panel and records nothing.
   */
  async function finishMove(typed: Record<MoveBox, string>) {
    if (!moveBox.shown) return;
    const id = moveBox.editing;
    const before = designDoc();
    const read = readMoveBoxes(typed);
    if ("bad" in read) return moveBox.showError(`Type the ${MOVE_BOX_WORDS[read.bad]}.`);
    const v = read.values;
    let next: DesignDocument;
    let moved: string;
    try {
      if (id === null) {
        // A Scale of 2 moves nothing yet changes everything (the browser check found it closing as if nothing was asked).
        if (v.x === 0 && v.y === 0 && v.z === 0 && v.turnX === 0 && v.turnY === 0 && v.turnZ === 0 && factorOf(v) === 1 && moveBodies.length > 0) return leaveMove();
        ({ doc: next, id: moved } = insertMove(before, moveBodies, v, moveBox.kind));
      } else [next, moved] = [changedMove(before, id, v, moveBodies), id];
    } catch (e) {
      return moveBox.showError(e instanceof Error ? e.message : String(e));
    }
    if (next === before) return leaveMove();
    const opened = moveOpenings;
    moveBox.busy(true);
    let refused: string | null;
    try {
      refused = await onceMoreAfterRestart(() => refusedMove(kernel, next, moved));
    } catch (e) {
      refused = e instanceof Error ? e.message : String(e);
    }
    // Closed, or opened again (on this Move or another), while the kernel looked: this OK is out of date.
    if (moveOpenings !== opened) return;
    moveBox.busy(false);
    if (designDoc() !== before) return moveBox.showError(MOVE_CHANGED);
    if (refused !== null) return moveBox.showError(refused);
    if (id === null) selection.clear();
    menuHost.record(id === null ? { move: MOVE_STEP, rotate: ROTATE_STEP, scale: SCALE_STEP }[moveBox.kind] : editStep(before, id), next);
  }

  /** The pointer rounded by the kernel: onto the grid with grid snap on, else where it is to within half a pixel (snap.ts `rounding`). */
  const roundPointer = (at: SketchXY, grid: number, pixel: number | undefined, held = modHeld): Promise<SketchXY> => {
    const r = rounding(at, grid, snapsNow(snapOn, held, gridSnap).grid, pixel);
    return r.op === "snap_to_grid" ? kernel.call("snap_to_grid", ...r.args) : kernel.call("place_freely", ...r.args);
  };
  /** The pointer's moves counted, the pointer leaving the view among them: a move's rounding answered after a later move is dropped, so it never shows a snap where the pointer was. */
  let moves = left?.pointer?.moves ?? 0;
  /** The last hover the kernel has answered (its move's count, where the pointer was, rounded, its pixel); null once the pointer left the view. */
  let hovered: { move: number; at: SketchXY; rounded: SketchXY; pixel: number | undefined } | null = null;
  /**
   * The pointer's last move since the last click (its count, where it was, its pixel, and the kernel's rounding of it
   * on the way), or null: an Enter places from where the pointer was as Enter was pressed, once that move is rounded.
   */
  let lastMove: LastMove = left?.pointer?.lastMove ?? null;
  /**
   * An Enter in the typed boxes placed a point and the pointer has not moved since: a second Enter with nothing typed
   * places nothing (typed-sizes hunt 2026-11-01: "10, Tab, 0, Enter, Enter" drew a stray line to where the pointer had
   * been before the typed point). A move clears it, so Enter after a real move still places as a click.
   */
  let enteredStill = false;
  /** The pointer's last move over the sketch, snapped again when Ctrl or Cmd is pressed or let go with the pointer still. */
  let lastHover: SketchPointer | null = null;
  /** A press of Ctrl or Cmd waiting to show: dropped when another key follows, a shortcut like Ctrl+Z rather than a hold. */
  let heldShow: ReturnType<typeof setTimeout> | undefined;
  /** Another key pressed while Ctrl or Cmd is held (a shortcut, not a hold). */
  let chord = false;
  /**
   * Ctrl or Cmd pressed or let go: the snap under a still pointer shows the change, as Fusion's does. A press shows it
   * after HELD_SHOW_MS unless another key comes first, and a release after another key shows nothing until the pointer
   * moves, so Ctrl+Z never snaps a hover again just as Undo puts the sketch state away (a hover answered after Undo
   * would draw the old tool on the new document: sketch-session.mjs, seed 1).
   */
  const onHeldKey = (e: KeyboardEvent) => {
    clearTimeout(heldShow);
    const now = e.ctrlKey || e.metaKey;
    if (now && e.type === "keydown" && e.key !== "Control" && e.key !== "Meta") chord = true;
    if (now === modHeld) return;
    modHeld = now;
    const show = () => {
      if (shown && mode.kind === "edit" && lastHover) onSketchPointer(lastHover);
    };
    // Let go after a shortcut: the next pointer move shows the snap, never a hover snapped while the shortcut's change lands.
    if (now) heldShow = setTimeout(show, HELD_SHOW_MS);
    else if (!chord) show();
    if (!now) chord = false;
  };
  /** The window lost focus (Alt-Tab, Ctrl+Tab): a held Ctrl or Cmd's release will never arrive here, so it counts as let go now. */
  const onLostFocus = () => {
    clearTimeout(heldShow);
    chord = false;
    if (!modHeld) return;
    modHeld = false;
    if (shown && mode.kind === "edit" && lastHover) onSketchPointer(lastHover);
  };
  /** Clicks are handled one after another, each on the document the last one left. */
  let clicks = Promise.resolve();
  /**
   * `turn`, a sketch press's work, behind the presses before it and holding those after it (presses.ts). Held in the
   * history until it is recorded, as an OK the kernel still checks is: every turn asks the kernel before it records, and
   * an Undo pressed meanwhile was carried out first, taking back the shape before and dropping this one (Undo hunt
   * 2026-11-12, #622: within 0.2 s of the click in a browser). Not called off when it records nothing: a line's first
   * point is no step, and Undo after it does what it does when waited for.
   */
  const inTurn = (turn: () => Promise<void>) =>
    void presses.press(() => {
      const done = clicks.then(presses.within(turn));
      // One that throws is told of by the line (the press gives it back), and the clicks after it are still taken: chained
      // on it, every later click of the sketch was dropped without a word (private bug-reports #97).
      clicks = ctx.history.hold(done.then(() => {}, () => {}), true);
      return done;
    });
  /** What a click on the sketch is made with, read as it is pressed: the sizes typed, Ctrl or Cmd held, and the moves before it (`moves`). */
  type ClickWith = { took: Locks; held: boolean; movedAt: number };
  const onSketchPointer = (pointer: SketchPointer) => {
    if (mode.kind !== "edit") return;
    const how = { took: locks, held: modHeld, movedAt: moves };
    if (pointer.kind === "click") return void (press.sketchClick(pointer, how) || clicksWaiting++);
    sketchPointer(pointer, how);
    // A move made while presses wait, a tool among them perhaps: an Enter after it places from here, whatever the tool now makes of it.
    if (pointer.kind === "move" && pointer.at && presses.waiting() > 0) {
      const rounded = roundPointer(pointer.at, mode.grid, pointer.pixel);
      rounded.catch(() => {}); // heard where it is used (placeTyped)
      lastMove = { at: pointer.at, pixel: pointer.pixel, rounded };
    }
  };
  const sketchPointer = (pointer: SketchPointer, { took, held, movedAt }: ClickWith) => {
    if (mode.kind !== "edit") return;
    const at = pointer.at;
    // A click whose turn came after the pointer moved on leaves that move alone: an Enter pressed since places from it.
    const forgetMoves = () => void (moves === movedAt && (hovered = lastMove = null));
    if (at) pointerAt = at;
    if (pointer.kind === "grab" || pointer.kind === "drag" || pointer.kind === "drop") return onPointDrag(pointer);
    // Step 27d: the Project tool snaps nothing and places nothing; a click projects what the viewport says is under it.
    if (mode.tool.kind === "project") {
      forgetMoves();
      ++moves;
      mode.snap = null;
      mode.pointer = at;
      if (pointer.kind === "click") projectAt(pointer);
      return drawSketches();
    }
    // The Select tool snaps nothing and places nothing: the curve within a snap's reach of the pointer lights, and a click picks it (Shift adds).
    if (mode.tool.kind === "select") {
      forgetMoves();
      ++moves;
      mode.snap = null;
      mode.pointer = at;
      const tool = mode.tool;
      const sketch = designDoc().sketches.find((s) => s.id === tool.sketch);
      const reach = PICK_PIXELS[pointer.touch ? "touch" : "mouse"] * (pointer.pixel ?? 0);
      // A constraint's mark (47d2) or a curve, whichever is nearer (constraint-tool.ts selectAt).
      const hit = at && sketch ? selectAt(sketch, at, reach, CONSTRAINT_MARK_PIXELS * (pointer.pixel ?? 0.1)) : null;
      mode.pixel = pointer.pixel;
      if (pointer.kind !== "click") mode.tool = { ...tool, hover: hit };
      else {
        mode.tool = { ...tool, picked: pickCurve(stillPicked(sketch, tool.picked), hit, pointer.shift === true), hover: hit };
        sketchBox.showError("");
        showSketchStatus();
      }
      return drawSketches();
    }
    // The constraint tools (47d2) snap nothing and place nothing either: the point (or, for Horizontal and Vertical, the
    // line) within reach lights, and a click picks it; once the picks make a constraint it is added on the solver.
    if (isConstraintTool(mode.tool)) {
      forgetMoves();
      ++moves;
      mode.snap = null;
      mode.pointer = at;
      const tool = mode.tool;
      const sketch = designDoc().sketches.find((s) => s.id === tool.sketch);
      const within = PICK_PIXELS[pointer.touch ? "touch" : "mouse"] * (pointer.pixel ?? 0);
      const mine = at && sketch ? constraintPickAt(sketch, tool.kind, at, within) : null;
      // Dimension takes a body's corner or edge too, where nothing of the sketch is, shown with the snaps' own marks.
      const body = at && sketch && mine === null && tool.kind === "dimension" ? bodyPickAt(edgeTargets(tool.sketch), bodySnaps(tool.sketch).curves, at, within) : null;
      const hit = body === null ? mine : { body };
      if (body !== null) mode.snap = body.on === "edge" ? { kind: "on", at: body.at, edge: { kind: "line", a: body.line[0], b: body.line[1] } } : { kind: body.target.kind, at: body.at, edge: true };
      mode.pixel = pointer.pixel;
      if (pointer.kind !== "click" || !sketch) mode.tool = { ...tool, hover: hit };
      else if (tool.pending && dimensionTyped() !== null) {
        // A click while a dimension's size is typed takes it, as Enter does (A1-2: a tap on empty space dropped it); a
        // size the box refuses keeps the keys there. The click picks nothing more: the next one starts a new dimension.
        placeDimension();
      } else {
        const { tool: next, add, note } = clickConstraint(tool, sketch, hit);
        mode.tool = next;
        sketchBox.showError(note ?? "");
        if (add) constrain(tool.sketch, add);
        // A dimension's picks done (47e): the keys go to its value's box, which starts at the size as drawn.
        if (next.pending && next.pending !== tool.pending) {
          unlock();
          drawSketches();
          if (!pointer.touch) return typed.start("");
          // A tap: the browser's own click comes after it and would take the keys back to the page, so the box takes
          // them in that click (a tap's gesture, so a phone shows its keyboard), or a moment later when none comes.
          return keysAfterTap();
        }
      }
      return drawSketches();
    }
    if (pointer.kind === "move") {
      lastHover = at ? pointer : null;
      enteredStill = false;
      const move = ++moves;
      if (!at) {
        mode.pointer = mode.snap = null;
        hovered = lastMove = null;
        return drawSketches();
      }
      // The centre arc follows which way the pointer goes round its centre, from every move (a reply the kernel drops as stale must not lose a turn).
      mode.tool = hoverTool(mode.tool, at);
      // A hover off the modelling range just doesn't move the preview.
      const rounded = roundPointer(at, mode.grid, pointer.pixel);
      lastMove = { at, pixel: pointer.pixel, rounded };
      void rounded.then((value) => {
        if (move !== moves || mode.kind !== "edit") return;
        hovered = { move, at, rounded: value, pixel: pointer.pixel };
        mode.snap = snapHere(designDoc(), mode.tool, at, value, pointer.pixel);
        mode.pointer = mode.snap.at;
        mode.pixel = pointer.pixel;
        drawSketches();
      }, () => {});
      return;
    }
    if (!at) return;
    const changes = toolChanges;
    // `took`: what was typed as the click was made (hunt 26h), since the kernel may answer after more is typed, which is for
    // the next point. `held`: Ctrl or Cmd then, since it may answer after it is let go.
    if (moves === movedAt) lastMove = null; // an Enter from now on places from this click's point, or from a hover after it
    inTurn(async () => {
      if (mode.kind !== "edit") return;
      let rounded: SketchXY;
      try {
        // Once more on a fresh kernel when a restart cut the rounding off (issue #627 item 13: the click placed no point).
        const grid = mode.grid;
        rounded = await onceMoreAfterRestart(() => roundPointer(at, grid, pointer.pixel, held));
      } catch (e) {
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      // The tool changed while the kernel snapped (L, R, C or Escape): the click was for the old tool, so it is dropped.
      if (mode.kind !== "edit" || toolChanges !== changes) return;
      // The click lands where the hover showed it would: where it was rounded to (free or on the grid), or on the point or line-up snap.ts finds.
      const edges = edgeTargets(mode.tool.sketch);
      const snap = snapHere(designDoc(), mode.tool, at, rounded, pointer.pixel, edges, held);
      const snapped = snap.at;
      // A typed size overrules the pointer for what it locks (SF4): the point goes where the locks put it, exactly.
      const aim = aimOf(designDoc(), mode.tool, snapped, took);
      if (!aim) return sketchBox.showError(NO_AIM);
      const before = designDoc();
      const given = withLocks(mode.tool, took, snapped);
      const holds = holdsNow(snap, aim, edges);
      const done = clickAt(before, given, aim);
      // The owner's rule (rebuild.ts): an extrude whose sketch this edit breaks keeps the sketch as it was, in the same undo step.
      // A new point on the face's edges is pinned there (26f), in the same step.
      let next = pinNewPoints(before, done.doc, done.tool.sketch, edges);
      if (done.drew) {
        try {
          next = await keepTyped(kernel, before, next, given, took); // a size typed for it stays as a dimension (typed-sizes.ts)
          next = await holdSnaps(kernel, before, next, done.tool.sketch, holds); // on a body's edge or in line with its corner, it stays so (snap-holds.ts)
          next = await settleKept(kernel, before, next, bodies);
        } catch (e) {
          return sketchBox.showError(e instanceof Error ? e.message : String(e));
        }
        // Undo, Escape or a tool change while the kernel looked: the click was for a sketch that is no longer there.
        if (mode.kind !== "edit" || toolChanges !== changes || designDoc() !== before) return;
      }
      // A circle's rim the grid rounded onto its centre from further out than a snap's reach (so not a click on the centre)
      // says the grid did it (a small circle at phone zoom; beginner play-test 2026-10-28).
      sketchBox.showError(done.note === NO_RADIUS && snapsNow(snapOn, held, gridSnap).grid && rounded[0] === snapped[0] && rounded[1] === snapped[1] && pointer.pixel !== undefined && Math.sqrt((at[0] - snapped[0]) ** 2 + (at[1] - snapped[1]) ** 2) > SNAP_PIXELS * pointer.pixel ? GRID_ATE_RADIUS : (done.note ?? ""));
      if (done.tool !== given && locks === took) unlock(); // the sizes it placed with, not any typed since; a refusal hands `given` back
      mode.tool = done.tool;
      // What the pointer snaps to now, with the new point and the tool's next step: where a hover answered since the
      // click has it (the click waited its turn behind the kernel while the pointer moved on: hunt 26h), else still at
      // the click. (A finger has left the view by now, and this keeps the hint and the boxes by the tap; sketch-hover.journey.ts.)
      const now = hovered !== null && hovered.move > movedAt ? hovered : { at, rounded, pixel: pointer.pixel };
      mode.snap = snapHere(done.doc, done.tool, now.at, now.rounded, now.pixel, edges);
      mode.pointer = mode.snap.at;
      mode.pixel = now.pixel;
      if (done.drew) applySketchEdit(next, drawStep(done.tool), done.tool.sketch);
      drawSketches();
      if (done.drew) await showOutline();
    });
  };

  /**
   * A click with the Project tool (27d): the edge under the pointer, else
   * every edge of the face there, of a body before the sketch, projected
   * into it as one undo step ("Project"), in turn with the clicks before it
   * (each on the document the last left); settled as a click is, so an
   * extrude of the sketch keeps its shape if this breaks its outline. What
   * was refused, left out or projected already is said in the panel.
   */
  function projectAt(pointer: SketchPointer) {
    const changes = toolChanges;
    inTurn(async () => {
      if (mode.kind !== "edit" || mode.tool.kind !== "project" || toolChanges !== changes) return;
      const id = mode.tool.sketch;
      const before = designDoc();
      const pick = projectPick(before, id, sceneFor(id), sketchPlane(before, id, placedNow), pointer);
      let made: ReturnType<typeof projectEdges>;
      try {
        made = projectEdges(before, id, pick.edges);
      } catch (e) {
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      sketchBox.showError(pick.note ?? (pick.edges.length > 0 && made.ids.length === 0 ? PROJECT_AGAIN : ""));
      if (made.ids.length === 0) return;
      let next: DesignDocument;
      try {
        next = await settleKept(kernel, before, made.doc, bodies);
      } catch (e) {
        return sketchBox.showError(e instanceof Error ? e.message : String(e));
      }
      // Undo, Escape or a tool change while the kernel looked: the click was for a sketch that is no longer there.
      if (mode.kind !== "edit" || toolChanges !== changes || designDoc() !== before) return;
      applySketchEdit(next, SKETCH_STEPS.project, id);
      drawSketches();
      await showOutline();
    });
  }

  /**
   * Enter in a typed box (SF4): the point placed where the locks and the
   * pointer put it as Enter is pressed, as a click there would; the keys
   * stay in the boxes for the next line. Enter takes the boxes and empties
   * them at once (hunt 26h): placing waits behind the kernel's last answer,
   * and the next side typed meanwhile must go into fresh boxes, not be read
   * by this Enter (a fast "10, Tab, 90, Enter" placed a point 180 mm off).
   * An Enter that places nothing gives its sizes back, unless something was
   * typed since.
   */
  function enterTyped() {
    if (mode.kind !== "edit") return;
    if (isConstraintTool(mode.tool) && mode.tool.pending) return void press.placeDimension();
    // Nothing typed and the pointer still since the last Enter: that Enter placed its point already (enteredStill).
    if (enteredStill && Object.keys(locks).length === 0) return;
    enteredStill = true;
    const entered: Entered = { took: locks, texts: typed.texts(), from: lastMove };
    unlock(true);
    drawSketches();
    press.placeTyped(entered);
  }
  /** An Enter as it was pressed: the sizes in the boxes, their text, and the pointer's last move. */
  type Entered = { took: Locks; texts: ReturnType<typeof typed.texts>; from: LastMove };
  function placeTyped({ took, texts, from }: Entered) {
    if (mode.kind !== "edit") return;
    const changes = toolChanges;
    const giveBack = () => void (mode.kind === "edit" && typed.restore(texts));
    inTurn(async () => {
      // A tool chosen (or Escape) since: the sizes were for the old tool, so the Enter is dropped, as a click is.
      if (mode.kind !== "edit" || toolChanges !== changes) return;
      // Where the pointer was as Enter was pressed: its last move, rounded and snapped on the sketch as it is now (the
      // points placed before this one in), else where the last click or hover left it.
      let pointer = mode.pointer;
      let snap = mode.snap;
      if (from) {
        const rounded = await from.rounded.catch(() => null);
        if (mode.kind !== "edit" || toolChanges !== changes) return;
        if (rounded) pointer = (snap = snapHere(designDoc(), mode.tool, from.at, rounded, from.pixel)).at;
      }
      const aim = aimOf(designDoc(), mode.tool, pointer, took);
      if (!aim) return (sketchBox.showError(NO_AIM), giveBack());
      const before = designDoc();
      const given = withLocks(mode.tool, took, pointer);
      const edges = edgeTargets(mode.tool.sketch);
      const holds = holdsNow(snap, aim, edges);
      const done = clickAt(before, given, aim);
      // As a click: an extrude whose sketch this breaks keeps the sketch as it was (rebuild.ts), in the same undo step, and a point on the face's edges is pinned (26f).
      let next = pinNewPoints(before, done.doc, done.tool.sketch, edges);
      if (done.drew) {
        try {
          next = await keepTyped(kernel, before, next, given, took); // a size typed for it stays as a dimension (typed-sizes.ts)
          next = await holdSnaps(kernel, before, next, done.tool.sketch, holds); // on a body's edge or in line with its corner, it stays so (snap-holds.ts)
          next = await settleKept(kernel, before, next, bodies);
        } catch (e) {
          return (sketchBox.showError(e instanceof Error ? e.message : String(e)), giveBack());
        }
        if (mode.kind !== "edit" || toolChanges !== changes || designDoc() !== before) return;
      }
      sketchBox.showError(done.note ?? "");
      if (done.tool === given) giveBack();
      mode.tool = done.tool;
      mode.snap = null;
      if (done.drew) applySketchEdit(next, drawStep(done.tool), done.tool.sketch);
      drawSketches();
      if (done.drew) await showOutline();
    });
  }
  const onViewportMove = (e: PointerEvent) => {
    modHeld = e.ctrlKey || e.metaKey;
    if (e.target instanceof Node && typed.element.contains(e.target)) return; // over the boxes themselves: they stay put
    const r = viewport.element.getBoundingClientRect();
    screen = { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Picking (17b): a click on a face selects it, Shift adds, empty space or Escape clears.
  const onPick: SharedViewport["onPick"] = (pick) => pressPick(press.pick(pick, lastScene, combineResultDrawn ?? moveResultDrawn(), pickScene()));
  /** An edited Move's result as a click reads it: a face clicked is numbered on the bodies drawn. */
  const moveResultDrawn = (): ResultDrawn => {
    const m = moveDrawnNow();
    return m === null ? null : { scene: m.scene, doc: m.next, volume: m.volume };
  };
  /** `drawn`: the bodies on screen as the click was made, which its face and edge numbers count in; `drawnResult`: a Combine's or an edited Move's result drawn in their place then; `faces`: the bodies a new face was offered on. */
  const pickAt = (pick: ViewportPick, drawn: Scene | null, drawnResult: ResultDrawn, faces: Scene | null) => {
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    if (!doc) return;
    // Choosing where Create sketch puts the sketch: an origin plane, or a flat face of a body on screen (26d).
    if (drawn !== lastScene && pick.face !== null && aToolShown()) return panel.showActionNote(DRAWN_AGAIN, true, true);
    if (mode.kind === "pick") {
      const again = newFace();
      // Its places still being looked for: the faces light up once they are found.
      if (again !== null) return again.places === null && pick.face !== null ? undefined : stageSketch(placeUnder(again.doc, again.id, again.places ?? new Map(), pick, faces));
      const spot = sketchSpot(pick, lastScene);
      if (spot?.kind === "plane") pickPlane(spot.plane);
      else if (spot?.kind === "construct") pickConstruct(spot.item);
      else if (spot) pickFace(spot);
      return;
    }
    // The AI's change drawn before Accept (app hunt A6-2): the faces and bodies on screen are the preview's, numbered
    // as the preview, not the design, so a click would name (and Delete remove) something else. It picks nothing.
    if (aiDrawnNow() !== null) return;
    // Measure (35e2l2): the click picks what to measure, and selects nothing.
    if (measureBox.shown) return measureBox.pick(pick);
    // Construct (59a2): the click fills the slot being picked, and selects nothing.
    if (constructBox.shown) return constructBox.pick(pick);
    // Chamfer (44a-app2): a click on an edge adds it or takes it out; anything else picks nothing.
    if (chamferBox.shown) return chamferClick(pick);
    // Shell (35h2c-app2): a click on a face opens it or closes it again; anything else picks nothing.
    if (shellBox.shown) return shellClick(pick);
    // Snap (35e2d): the click picks what to snap, then where it lands, and picks no bodies.
    if (moveBox.shown && snapping) return snapPick(pick);
    // A Move (35e2b; an edited one too since 35e2i), a new Combine (35f1c) or a new Pattern (61c): a click on a body adds it or takes it out; empty space keeps what is picked.
    // Combine's result drawn (batch 3b): a click is read on the bodies drawn; one on the result picks the target (combine-result.ts).
    if (combineBox.shown && drawnResult !== null && lastScene !== null) {
      const c = pickChange({ ...pick, shift: true, double: undefined }, drawnResult.scene);
      const b = c.change === "toggle" ? bodyOf(drawnResult.scene, c.item) : -1;
      const scene = lastScene;
      const used = [combineTarget, ...combineTools].flatMap((id) => scene.bodies.filter((x) => x.body === id).map((x) => ({ body: id!, mesh: x.view.mesh })));
      const picked = picksBodies() && b >= 0 ? pickOnResult(drawnResult.scene.bodies[b].body, new Set(scene.bodies.map((x) => x.body)), used, pick.hit) : null;
      if (picked !== null) selection.toggle(bodyReference(picked));
      return;
    }
    if (moveComing()) {
      const c = pickChange({ ...pick, shift: true, double: undefined }, drawn);
      const b = c.change === "toggle" && drawn ? bodyOf(drawn, c.item) : -1;
      if (b >= 0) selection.toggle(bodyReference(drawn!.bodies[b].body));
      return;
    }
    if (moveBox.shown || combineBox.shown || patternBox.shown || copyBox.shown) {
      const on = moveBox.shown && drawnResult !== null ? drawnResult.scene : lastScene;
      const c = pickChange({ ...pick, shift: true, double: undefined }, on); // every click toggles a body here, a quick second one too
      const b = c.change === "toggle" && on ? bodyOf(on, c.item) : -1;
      if (picksBodies() && b >= 0 && lastScene?.bodies.some((x) => x.body === on!.bodies[b].body)) selection.toggle(bodyReference(on!.bodies[b].body));
      return;
    }
    applyChange(selection, pickChange(pick, drawn)); // a double-click picks the whole body (picking.ts)
  };
  // Shell opens faces: no edge or corner takes a click on a thin one (Ben, 2026-11-19); every other click can pick anything.
  const pickWants = (): PickWants => (shellBox.shown ? "faces" : "any");
  let stopWatching = () => {};
  // The phone turned or the window resized (a keyboard, a panel): the line's point moved on screen, so the typed
  // boxes and the hint go beside it again rather than staying where they were, maybe past the view's edge (hunt D2).
  // The viewer's own observer, made first, has already fitted the camera to the new size. (None outside a browser: the journeys.)
  const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
    if (mode.kind !== "edit" || !pointerAt) return;
    const at = viewport.sketchScreenPoint(pointerAt);
    if (at) screen = at;
    drawSketches();
  });
  /** Listens to picks and the selection: from mount, and again on each wake. Keys come from the shell (X7b), only while shown. */
  function listen() {
    viewport.onPick = onPick;
    viewport.pickWants = pickWants;
    viewport.onMenu = openViewMenu;
    viewport.onSketchPointer = onSketchPointer;
    viewport.onExtrudePointer = onExtrudePointer;
    viewport.onMovePointer = onMovePointer;
    showExtrudeView();
    showMoveHandles();
    viewport.element.addEventListener("pointermove", onViewportMove);
    viewport.element.addEventListener("pointerdown", onViewportMove); // a tap moves no pointer first
    viewport.element.addEventListener("dblclick", onLabelDblclick);
    viewport.element.addEventListener("mousedown", onLabelMousedown, true);
    viewport.element.addEventListener("click", onLabelClick);
    resized?.observe(viewport.element);
    globalThis.addEventListener?.("keydown", onHeldKey);
    globalThis.addEventListener?.("keyup", onHeldKey);
    globalThis.addEventListener?.("blur", onLostFocus);
    ctx.properties.ownerDocument.addEventListener(UNIT_EVENT, onUnitChange);
    if (mode.kind === "pick") offerPlanes();
    drawSketches();
    showMoveHint();
    stopWatching = ctx.selection.onChange(() => {
      // Extrude (UX1b): a sketch's row clicked in the browser chooses it, as a click on its outline in the view does.
      const items = selection.items;
      const sketch = extruding && items.length === 1 ? readProfileReference(items[0]) : null;
      if (sketch !== null) chooseProfile(sketch);
      if (picksBodies()) pickBodies();
      if (chamferBox.shown) syncChamferPicks();
      if (shellBox.shown) syncShellPicks();
      // The user's next change of selection retires the note about dropped items.
      if (!settling && note) panel.showSelectionNote((note = ""));
      showSelection();
    });
  }
  function sleep() {
    if (!shown) return;
    shown = false;
    selection.leave();
    toolsChanged(); // a tool open here is off screen: Undo is the project's again
    // Design's own overlay goes with it: another workspace's view says nothing about a Combine (36d).
    viewport.clearOverlay(REFUSAL_OVERLAY);
    showPrintCheck(); // asleep: cleared
    measureBox.close(); // its line is drawn in the shared view
    constructBox.close(); // its preview too
    leaveCopy(); // and Mirror's
    explodeBar.hidden = true; // Exploded view's bar is DesignLab's: in SliceLab its Spread threw the parts off the plate (app hunt A6-9)
    ctx.properties.ownerDocument.removeEventListener(UNIT_EVENT, onUnitChange);
    showBuildAreaWords();
    viewport.onPick = null;
    viewport.pickWants = null;
    viewport.onMenu = null;
    viewport.onSketchPointer = null;
    viewport.onExtrudePointer = null;
    viewport.showExtrude(null);
    viewport.onMovePointer = null;
    viewport.showMoveHandles(null);
    viewport.element.removeEventListener("pointermove", onViewportMove);
    viewport.element.removeEventListener("pointerdown", onViewportMove);
    viewport.element.removeEventListener("dblclick", onLabelDblclick);
    viewport.element.removeEventListener("mousedown", onLabelMousedown, true);
    viewport.element.removeEventListener("click", onLabelClick);
    resized?.disconnect();
    globalThis.removeEventListener?.("keydown", onHeldKey);
    globalThis.removeEventListener?.("keyup", onHeldKey);
    globalThis.removeEventListener?.("blur", onLostFocus);
    clearTimeout(heldShow);
    typed.sleep(); // a size typed still locks, so it is there to see on coming back
    sketchBar.showType(false);
    hint.hide();
    moveHint.hidden = true;
    showStart(); // hidden while asleep; wake shows it again if it still applies
    sketchBar.closeMenu();
    // Asleep, nothing of Design's own is over the view: no lines of words, no planes to pick, no sketches (they are not
    // part of what a slicer or a strength test shows).
    showLines();
    viewport.showPlanes([]);
    viewport.showSketches([]);
    viewport.showSelection(NO_HIGHLIGHT);
    stopWatching();
  }

  // The Shape choice (U0d) does what the toolbar's shape buttons did: set_part with this shape and the boxes' sizes.
  // Asleep or put away, the panel is out of the page and edits nothing (issue #267, monkey seed 202611010): Chromium
  // fired a Shape change as Open took the panel out of the page (main.ts replaceProject: the new project first, then
  // each view's sleep), and the opened file's box became a cylinder. Its size boxes are held the same way.
  panel.shapeChoice.addEventListener("change", () => {
    if (!shown) return;
    const kind = panel.shapeChoice.value as ShapeKind;
    if (!kind) return;
    press.shape(kind, pickAhead() ? "shown" : heldPart());
  });
  /** The body a size or Shape is for; "shown": a click on a body was still in line, so what is typed after it is for the body it brings (private bug-reports #76, rule 2). */
  type HeldPart = { id: string; label: string } | null | "shown";
  /** The body the boxes describe now, by id and name, for a size or Shape that may wait for an OK (`boxesBackTo`); null with none. */
  function heldPart(): { id: string; label: string } | null {
    const doc = ctx.project.workspaces.design as DesignDocument | undefined;
    const f = doc === undefined ? null : boxesFeature(doc);
    return f === null ? null : { id: f.id, label: f.provenance.self.label };
  }
  /**
   * The boxes back on `part`, the body they described when a size was typed or a Shape chosen, once the OK it waited
   * for has landed: that OK clears the selection or makes a new last body, so the boxes moved to another one, and the
   * size went to a body the person never typed it for, with nothing said (app bug hunt 2026-11-18, E-2: a Move's OK
   * then Width 20 for Box 1 made Box 2 20 wide; an Extrude's OK then Box 1's Height made the extrude 20 mm). False,
   * and the panel says so, when `part` is no longer a body the boxes can change; true with no body held (none then).
   */
  function boxesBackTo(part: HeldPart): boolean {
    const doc = designDoc();
    if (part === null || part === "shown" || part.id === boxesFeature(doc)?.id) return true;
    const f = boxesFeature(doc, part.id);
    if (f === null || f.id !== part.id) {
      panel.showActionNote(`The size typed was for ${part.label}, which has no sizes to change now, so nothing changed.`, true);
      return false;
    }
    showPartSizes(doc, f);
    return true;
  }
  /**
   * A size typed in the Size boxes (or a Shape chosen) changes the design under an open Edit feature panel, whose boxes
   * would go on showing the sizes from before and whose OK wrote them back over the one just typed (Undo hunt
   * 2026-11-12, #623: Height 35 typed below an open Edit Box 1, OK, 20 again). The panel goes, as it does when its
   * item is deleted (`showBuilt`); always true, for the listener's chain.
   */
  function sizeTyped(): true {
    leaveEdit();
    return true;
  }
  // Typing in one box is one undo step (the merge key), named for the box; typing for another body is another step
  // (the key names the body: Undo after typing for Body 1 put back Body 2's width typed before it, bug hunt 2026-11-01).
  /** A size typed in box `i`, kept through the redraws since and put back in the box, for the body it was typed for (`boxesBackTo`), not the one the boxes show once the presses before it have landed. */
  function sizePressed(i: number, typed: string, part: HeldPart, start: string | null, typing: number) {
    if (typedAhead[i] === typing) typedAhead[i] = 0;
    for (const [j, box] of inputs.entries()) if (j !== i && typedAhead[j] === 0) sizeTexts[j] = box.value; // nothing waits in it: it is as it shows
    if (!boxesBackTo(part)) return putSize(i, sizeTexts[i]);
    editStart[i] = part === "shown" ? (saved?.sizes[i] ?? null) : start;
    putSize(i, typed);
    sizeTyped();
    void update(...sizeStep(i));
  }
  inputs.forEach((input, i) => {
    input.addEventListener("input", () => {
      if (!shown) return;
      if (editStart[i] === null && saved !== null) editStart[i] = saved.sizes[i];
      typedAhead[i] = ++typings;
      press.size(i, input.value, pickAhead() ? "shown" : heldPart(), editStart[i], typedAhead[i]);
    });
    // Left (or Enter): a refused size gives way to the one from before the edit. Blur too: Firefox gave no change for a
    // number box left empty after 0 and -5 (hunt 26h, CI's browsers job).
    input.addEventListener("change", () => void (shown && press.sizeLeft(i)));
    input.addEventListener("blur", () => void (shown && press.sizeLeft(i)));
  });
  /** The text on a paste's clipboard. */
  const clipboardText = (e?: Event) => (e as ClipboardEvent | undefined)?.clipboardData?.getData("text/plain") ?? "";
  /**
   * A key (shortcuts.ts), in its turn as every press: at once when nothing is before it, and then whether it was taken.
   * While others wait it is taken and waits too; what is only on the screen (a drag held, a menu open) is let go at once.
   */
  function shortcut(id: string, e?: Event): boolean {
    if (!shown) return false; // the shell only asks while shown; never act asleep
    const question = viewport.element.ownerDocument.querySelector("dialog[open]") !== null;
    if (id === "clear-selection" && !question) {
      if (!presses.clear() && letGo()) return true;
      presses.callOff(); // an OK just pressed (no question of its open), as Cancel does (SL #706)
    }
    if (presses.clear() && (id === "clear-selection" || mode.kind !== "none" || !(readsPicked(id) ? !bodiesDrawn() : undrawn()))) {
      let taken = false;
      presses.press(() => void (taken = shortcutNow(id, e)));
      return taken;
    }
    if (question) return false;
    // The clipboard is this event's alone: Copy writes what stands for the bodies it will find in its turn, and Paste brings the text along.
    if (id === "copy-svg" && (mode.kind === "none" || leavingSketch || presses.waiting() > clicksWaiting)) {
      const data = (e as ClipboardEvent | undefined)?.clipboardData;
      if (!data) return false;
      const token = `SpindleLabs bodies copied ${Math.floor(Math.random() * 2 ** 48).toString(36)}`;
      data.setData("text/plain", token);
      return void press.copyLater(token), true;
    }
    if (typedSizeKey(id) !== null && typingOnLine()) return shortcutNow(id, e);
    const atOnce = press.key(id, id === "paste-bodies" ? clipboardText(e) : null, deleteFocus());
    if (TOOL_KEY.test(id)) toolWaits(atOnce);
    if (typedSizeKey(id) !== null && !atOnce) (digitsHeld = true), quietPanels();
    return true;
  }
  /** Escape for what is only on the screen, whatever waits: a drag on the bar, of a sketch point or a Move handle, Pan or Zoom, the Create menu. */
  function letGo(): boolean {
    if (callOffDrag() || viewport.leaveNavTool?.()) return true;
    if (sketchBar.menuOpen) return sketchBar.closeMenu(), true;
    // A point let go already is moved, however long its place takes to work out: only a drag still held is called off.
    const held = [pointDrag, liveDrag].filter((d) => d !== null && d.dropped === null);
    if (held.length > 0) {
      for (const d of held) cancelDrag(d!);
      return true;
    }
    if (moveBox.shown && dragFrom !== null) return callOffMoveDrag(), true;
    return false;
  }
  /** What key `id` does, in its turn; false when it does nothing here. Escape clears the selection; Copy with one profile selected runs Copy as SVG (shortcuts.ts). */
  function shortcutNow(id: string, e?: Event, focus?: ReturnType<typeof deleteFocus>): boolean {
    // Ctrl+D duplicates the picked bodies, or asks for one; Ctrl+C copies them (with no profile picked) and Ctrl+V pastes a Duplicate
    // of each, outside a sketch (missing basics: Fusion's keys); the pasted copies open in Move as Duplicate's do.
    if (id === "duplicate-bodies") return mode.kind === "none" && nothingTo("copy") === null ? (void press.duplicate(), true) : false;
    // Ctrl+A selects every body (select-all.ts) outside a sketch; in a sketch the key does what it would. Taken even when
    // it says why it selects nothing, so the page's words are never all highlighted instead.
    if (id === "select-all-bodies") return mode.kind === "edit" ? false : (selectAllBodies(), true);
    if (id === "copy-svg" && mode.kind === "none" && designShortcut(id, selection.items) === null) {
      const picked = pickedBodies(selection.items, lastScene);
      const data = (e as ClipboardEvent | undefined)?.clipboardData;
      if (picked.length === 0 || !data) return false;
      data.setData("text/plain", copiedText(designToken, picked, designDoc()));
      return true;
    }
    if (id === "paste-bodies") {
      const text = clipboardText(e);
      const bodies = mode.kind === "none" ? pastedBodies(copiedLater?.token === text ? copiedLater.text : text, designToken, designDoc()) : null;
      return bodies === null ? false : (void press.duplicate(bodies), true);
    }
    // Escape during a drag on the timeline bar calls the drag off, and only that (timeline hunt, finding 7).
    if (id === "clear-selection" && callOffDrag()) return true;
    // Escape with Pan or Zoom lit on the view bar turns it off, back to Orbit, and only that (U7b, as in Fusion).
    if (id === "clear-selection" && viewport.leaveNavTool?.()) return true;
    // Escape with the Create menu open closes the menu, and only that.
    if (id === "clear-selection" && sketchBar.menuOpen) return sketchBar.closeMenu(), true;
    // Escape in the sketch tool: leaves the plane prompt, or ends the line, rectangle, circle, arc or tangent arc being drawn.
    if (id === "clear-selection" && mode.kind === "pick") return leaveSketch(), true;
    if (id === "clear-selection" && extrudeBox.shown) return leaveExtrude(), true;
    // Enter is the Extrude panel's OK with the focus on the view (after a drag of the arrow) or nowhere; anything else focused (a button, a timeline item) takes its own Enter.
    if (id === "extrude-ok") {
      const active = ctx.properties.ownerDocument.activeElement;
      // A browser row clicked to pick a body or sketch keeps the focus; it counts as the view, or Enter would click it again and let the pick go (bug hunt 11-04, E3).
      // One reached with Tab takes its Enter, as Space, to pick its body (B5-3).
      const onView = !active || active === active.ownerDocument.body || viewport.element.contains(active) || (ctx.browser.contains(active) && active.matches(".tree-row") && (active as HTMLElement).dataset.node === rowPressed);
      // Enter is the Move panel's OK the same way (35e2b).
      if (moveBox.shown && !extrudeBox.shown) {
        if (!onView) return false;
        if (moveBox.ready) press.okMove(moveBox.typed); // busy while the kernel checks: a second Enter records nothing twice
        return true;
      }
      // And the Chamfer panel's (44a-app2); its own boxes take their Enter themselves.
      if (chamferBox.shown && !extrudeBox.shown) {
        if (!onView) return false;
        if (chamferBox.ready) press.okChamfer();
        return true;
      }
      // And the Pattern panel's (61c); its own boxes take their Enter themselves.
      if (patternBox.shown && !extrudeBox.shown) {
        if (!onView) return false;
        if (patternBox.ready) press.okPattern();
        return true;
      }
      // And Mirror's.
      if (copyBox.shown && !extrudeBox.shown) {
        if (!onView) return false;
        if (copyBox.ready) press.okMirror();
        return true;
      }
      // And the Shell panel's (35h2c-app2).
      if (shellBox.shown && !extrudeBox.shown) {
        if (!onView) return false;
        if (shellBox.ready) press.okShell();
        return true;
      }
      // And the Combine panel's (35f1c).
      if (combineBox.shown && !extrudeBox.shown) {
        if (!onView) return false;
        if (combineBox.ready) press.okCombine();
        return true;
      }
      // And Edit feature's and Construct's (A10): their OK is their own button's.
      const plain = editBox.editing !== null ? "feature-edit" : constructBox.shown ? "construct-panel" : null;
      if (plain !== null && !extrudeBox.shown) return onView && (keysToTool.ok(plain), true);
      // Extrude's own Distance box counts as the view too: it has the focus as the panel opens with a mouse (UI audit
      // 2026-11-12, `typesStraightAway`), and its Enter is this OK. In the app the box's keydown takes Enter itself (the
      // shell sends no plain key from a text field), so this never records twice.
      const inDistance = active !== null && active.id === "extrude-distance" && ctx.properties.contains(active);
      if (!extrudeBox.shown || !(onView || inDistance)) return false;
      if (extrudeBox.ready) press.okExtrude(extrudeBox.typed);
      return true;
    }
    if (id === "clear-selection" && editBox.editing !== null) return leaveEdit(), true;
    // Escape while Snap picks stops the snap, and only that (35e2d).
    if (id === "clear-selection" && moveBox.shown && snapping) return stopSnap(), true;
    // Escape while a Move handle is held calls off the drag, and only that: its box back to its number at the press (E6).
    if (id === "clear-selection" && moveBox.shown && dragFrom !== null) return callOffMoveDrag(), true;
    if (id === "clear-selection" && moveComing()) return cancelComing(), true;
    if (id === "clear-selection" && moveBox.shown) return cancelMove(), true;
    if (id === "clear-selection" && combineBox.shown) return leaveCombine(), true;
    if (id === "clear-selection" && chamferBox.shown) return leaveChamfer(), true;
    if (id === "clear-selection" && patternBox.shown) return leavePattern(), true;
    if (id === "clear-selection" && copyBox.shown) return leaveCopy(), true;
    if (id === "clear-selection" && shellBox.shown) return leaveShell(), true;
    if (id === "clear-selection" && measureBox.shown) return measureBox.close(), true;
    if (id === "clear-selection" && constructBox.shown) return constructBox.close(), true;
    // M opens Move outside a sketch (Fusion's key); in a sketch the key does what it would.
    if (id === "move-tool") return mode.kind === "none" ? (void press.startMove(), true) : false;
    // E is Extrude (Fusion's key), in a sketch too (Extrude leaves it, as its toolbar button does); not while a plane is
    // being picked, nor with Extrude already open. S opens the command search box outside a sketch (Ben's keys 10-29).
    // The letters of Extrude's pictures (operation-pictures.ts), which are a sketch's tools while one is drawn.
    const letter = mode.kind === "none" && extrudeBox.shown ? DESIGN_SHORTCUTS.find((k) => k.id === id)?.keys : undefined;
    if (letter?.length === 1 && extrudeBox.pickKey(letter)) return true;
    if (id === "extrude-tool") return mode.kind === "pick" || extrudeBox.shown ? false : (void press.startExtrude(), true);
    if (id === "command-search") return mode.kind === "none" ? (searchBox.open(), true) : false;
    if (id === "rotate-tool") return mode.kind === "none" ? (void press.startMove(null, "rotate"), true) : false;
    if (id === "clear-selection" && mode.kind === "edit" && toolBusy(mode.tool)) {
      return dropDrawing(), true;
    }
    // Escape while a sketch point is held (47d3): the drag comes to nothing, the point back where it was pressed.
    if (id === "clear-selection" && (pointDrag || liveDrag)) {
      for (const d of [pointDrag, liveDrag]) if (d) cancelDrag(d);
      return true;
    }
    // Escape with nothing half drawn (missing basics, 2026-11-04, as in Fusion): the picks go, else the Select tool is chosen.
    if (id === "clear-selection" && mode.kind === "edit" && mode.tool.kind === "select" && mode.tool.separate) return toggleSeparate(), true; // only that comes off
    if (id === "clear-selection" && mode.kind === "edit" && mode.tool.kind === "select" && mode.tool.picked.length > 0) {
      mode.tool = { ...mode.tool, picked: [] };
      showSketchStatus();
      drawSketches();
      return true;
    }
    if (id === "clear-selection" && mode.kind === "edit" && mode.tool.kind !== "select") return void press.chooseTool("select"), true;
    // Delete or Backspace in a sketch with curves picked takes them out; otherwise the key does what it would.
    if ((id === "delete-selection" || id === "delete-selection-back") && mode.kind === "edit") return deletePicked();
    // X in a sketch with curves picked turns them into construction curves and back (47f, Fusion's key).
    if (id === "sketch-construction" && mode.kind === "edit") return constructPicked();
    // L, R, C and A choose the line, rectangle, circle and arc tools while a sketch is edited; otherwise the key does what it would.
    // A digit, point or minus while a line or rectangle is part drawn starts typing its size in the first box (SF4).
    const typedKey = typedSizeKey(id);
    if (typedKey !== null && mode.kind === "none") return keysToTool.type(typedKey); // the open tool's number box (A10)
    if (typedKey !== null) return mode.kind === "edit" && typedFields(mode.tool).length > 0 ? (typed.start((typed.focused ? (typed.texts()[typedFields(mode.tool)[0]] ?? "") : "") + typedKey), true) : false;
    const kind = sketchToolKey(id);
    if (kind) return mode.kind === "edit" ? (void press.chooseTool(kind), true) : false;
    // Delete or Backspace outside a sketch (round 2 hunt E5): the focused row's or the selected body's item, the menu's way.
    if ((id === "delete-selection" || id === "delete-selection-back") && mode.kind === "none") return deleteKey(focus);
    const items = selection.items;
    const what = designShortcut(id, items);
    if (what === "clear") selection.clear();
    else if (what === "copy") press.action(COPY_SVG);
    return what !== null;
  }
  listen();
  // A new project's design starts empty (U0c, the owner's ask), never as a box made from the size boxes.
  const first = held === undefined ? update(undefined, undefined, freshDesign()) : update();
  enterSketch(); // after an Undo or Redo inside a sketch: still in it
  // Exploded view is the view's, not the design's, and is kept beside the workspace (`explodeSpread`), so an Undo or
  // Redo, which opens Design anew, still drew the bodies pulled apart, with this one's Spread bar hidden and its
  // button unlit: nothing said why they were out of place or how to put them back (Undo hunt 2026-11-12, #623). The
  // bar and the button say so again. Opened any other way (another project, another workspace left) it starts off.
  if (explodeSpread !== null) setExploded(ctx.history.restoring() ? explodeSpread : null);
  if (left?.rename) showRename(left.rename.id, left.rename);
  if (left?.menu) {
    // A menu opened behind the Undo or New that mounted this Design: open still, unless its button is not there now (a sketch open or shut by it).
    const button = ctx.toolbar.querySelector<HTMLElement>(`#${left.menu.button}`);
    const Click = button?.ownerDocument.defaultView?.MouseEvent;
    if (button && Click && button.closest("[hidden]") === null) {
      button.dispatchEvent(new Click("click", { bubbles: true, detail: 1 })); // as a pointer opens it: the focus stays on the button
      if (left.menu.item !== "") button.parentElement!.querySelector<HTMLElement>(`#${left.menu.item}`)?.focus();
    }
  }

  return {
    ready: first.then(
      () => {},
      () => {},
    ),
    follow: followOutside,
    fingerprint: drawnFingerprint,
    drawnMeshes: drawnNow,
    sleep() {
      // Leaving is a press too: Escape after coming back is no longer the one straight after an OK, which it took back unsaid (#100).
      if (shown && !presses.clear()) presses.press(() => {});
      sleep();
    },
    run,
    check: aiCheck,
    previewCommands,
    openTool: toolToCancel,
    // File ▾ (U0f2a): New clears the design after asking (start-fresh.ts); Export STL downloads every body shown, as the toolbar's STL does.
    fileEntries: () => {
      const doc = designDoc();
      const stl = DESIGN_COMMANDS.find((c) => c.op === "export_stl")!;
      const bodies = shownBodyRefs(doc, failedNow);
      return {
        new: fresh.entry(doc, mode.kind !== "none"),
        exports: [
          { id: "file-export-stl", label: "Export STL", title: `Export STL: ${stl.summary}`, off: bodies.length === 0 ? noBodyWords(doc, failedNow) : undefined, run: () => void press.exportStl() },
          { id: EXPORT_CHOICE_ID, label: EXPORT_CHOICE_LABEL, title: `Export 3MF or OBJ: every body shown, as one 3MF file for a slicer (sizes in millimetres, each body its own object) or one OBJ file for another 3D program`, off: bodies.length === 0 ? noBodyWords(doc, failedNow) : undefined, run: () => void press.askMesh() },
          { id: "file-save-picture", label: "Save picture (PNG)", title: "Save picture: the view as it is on screen, as a PNG file", off: viewport.picture ? undefined : "This browser can't make a picture of the view", run: () => void savePicture() },
          { id: "file-slice-print", label: "Slice for printing", title: "Slice for printing: turn the bodies shown into a print file for a Bambu Lab P1S (0.4 mm nozzle, PLA).", off: bodies.length === 0 ? noBodyWords(doc, failedNow) : undefined, run: () => void press.slice() },
        ],
      };
    },
    // What the AI assistant is told before a request (25c3): the timeline as last built, and the panel's sizes, which a set_part keeps for each it leaves out.
    aiView: () => {
      const doc = ctx.project.workspaces.design as DesignDocument | undefined;
      // The sizes set_part keeps are the last body's (`run`), even while the boxes show a selected one.
      const last = doc ? partFeature(doc) : null;
      const kept = last !== null && last.id !== boxesPart ? shapeOf(doc!, last).sizes : {};
      const [width, depth, height] = SIZE_KEYS.map((key, i) => kept[key] ?? Number(sizeTexts[i]));
      const label = (id: string) => doc?.timeline.features.find((f) => f.id === id)?.provenance.self.label ?? id;
      return designAIView(doc, failedNow, { width, depth, height }, aiFaces(lastScene, label), mode.kind === "edit" ? mode.tool.sketch : null);
    },
    shortcut,
    wake() {
      if (shown) return drawAgain(); // on screen already: a workspace beside it (split view) has closed
      shown = true;
      explodeBar.hidden = explodeSpread === null; // its bar back with DesignLab (A6-9)
      toolsChanged();
      selection.land();
      listen();
      showStart();
      // The Slice page may have ticked or unticked the warm-up loop or Better grip meanwhile: what is remembered counts again.
      refreshArea();
      showBuildAreaWords();
      showRefusals();
      drawAgain();
      drawSketches();
      showLines();
      showPrintCheck();
      // A build that finished while asleep was not drawn: show the document again
      // (never rebuilt from the size boxes, which would add a box to a design with
      // no body; hunt 2026-10-21). Otherwise the body is still in the viewport;
      // redraw what others may have changed (drawAgain, above).
      if (missed) {
        const back = whenBack;
        whenBack = null;
        if (back === null) return void show(designDoc(), shape).then(sayKept);
        return void presses.press(() => show(designDoc(), shape).then(sayKept).then(presses.within(back)), { opens: true });
      }
      showSelection();
      markStale();
      sayKept();
    },
    unmount() {
      putAway = true;
      // Never into another project (New, Open, Restore a project): its bodies can have the same ids.
      if (ctx.history.restoring()) selection.landUntouched();
      presses.shut("design", handlers);
      stopQuieting();
      // A Cut or Join question still up goes as a Cancel with the design it was about: taken off the page unanswered,
      // its OK stayed held for good, so the page asked "Leave site?" on every reload though it said Saved, and Undo
      // waited for it (nightly monkey #749: a file opened as the question came up).
      missAsk.close();
      // The command search box goes too: left open over the Design mounted next, a command clicked in it ran this
      // mount's code on a panel that had left the page (SL #891: a file opened while the box was open).
      searchBox.close();
      unitWatch = null;
      for (const d of [pointDrag, liveDrag]) if (d) cancelDrag(d);
      putAwayByRestore = ctx.history.restoring() ? ctx.project : null;
      if (putAwayByRestore === null) stopEditingSketch();
      const menu = ctx.toolbar.querySelector<HTMLElement>('.menu-button-toggle[aria-expanded="true"]');
      const item = menu === null ? "" : (menu.parentElement!.querySelector<HTMLElement>(".menu-button-item:focus")?.id ?? "");
      const rename = renaming.open && renamed?.behind ? { id: renamed.id, name: renamed.name, at: renamed.at, typed: renaming.typed } : null;
      const behind = { rename, menu: menu && { button: menu.id, item }, pointer: putAwayByRestore !== null && mode.kind === "edit" && presses.waiting() > 0 ? { moves, lastMove, at: pointerAt } : null };
      leftBehind = behind;
      queueMicrotask(() => { if (leftBehind === behind) leftBehind = null; }); // the shell mounts the next Design at once, or not at all
      // A click, Enter or hover still waiting on the kernel was for the sketch shown until now; an undo that puts the
      // workspace away may have taken that sketch out, so it is dropped as a tool change drops it (app sweep 2026-10-28).
      toolChanges++;
      moves++;
      sleep();
      ctx.properties.removeEventListener("properties-sheet", onPropertiesSheet);
      typing.abort();
      stopHealing?.();
      // Another project's design is open now (not an undo, nor Design let go to save memory).
      if (putAwayByRestore === null && designDoc() !== shownDoc) calls.leave();
      timesWatch.disconnect();
      void bodies.close();
      areaNote.remove();
      viewport.showSketches([]);
      viewport.showOrigin(ORIGIN_AT_FIRST);
      typed.hide();
      typed.under("diameter", null);
      fitList.dispose();
      typed.element.remove();
      hint.element.remove();
      moveHint.remove();
      explodeBar.remove();
      combineHint.remove();
      combineLine.remove();
      barLine.remove();
      barAsks++; // a drag preview still out draws nothing
      if (barTimer !== null) clearTimeout(barTimer);
      if (barIdle !== null) clearTimeout(barIdle);
      barDrawn = null;
      sketchLine.remove();
      followLine.remove();
      aiLine.remove();
      stopSketchLive();
      sketchLive = null;
      aiAsks++; // an AI preview still out draws nothing
      aiAsked = null;
      aiDrawn = null;
      chamferHint.remove();
      patternHint.remove();
      shellHint.remove();
      copyHint.remove();
      if (dimensionTimer !== null) clearTimeout(dimensionTimer);
      dimensionAsks++; // a live dimension solve still out draws nothing
      dimensionHeld = null;
      moveAsks++; // an edited Move's result still out draws nothing
      if (moveTimer !== null) clearTimeout(moveTimer);
      moveDrawn = null;
      closePreviewHelper(); // its worker stopped with Design
      sayCombineDone(null);
      combineDone.remove();
      forgetJustSuppressed(); // reads no design: the project may already be another, with none yet
      hiddenNote.element.remove();
      failedNote.element.remove();
      measureBox.dispose();
      constructBox.dispose();
      viewport.clearOverlay(CONSTRUCT_OVERLAY);
      startCard.element.remove();
      firstPath.remove();
      solidCard.element.remove();
      ctx.viewport.clearOverlay(SOLID_OVERLAY); // the card that explained the marks is gone (an Undo mounts Design again)
      if (fold) {
        foldKept = { ...FOLDED_AT_START, pinned: fold.state.pinned };
        fold.close();
      }
      for (const slot of [ctx.toolbar, ctx.browser, ctx.properties, ctx.timeline]) slot?.replaceChildren();
    },
  };
}

export const designWorkspace: WorkspacePlugin = {
  id: "design",
  title: "DesignLab",
  summary: "Parametric modelling: sketches, features and the timeline. The source of truth for all geometry.",
  status: "working",
  representations: { produces: ["solid", "mesh", "outline"], accepts: [] },
  registerRepresentations: registerDesign,
  registerActions: (registry) => {
    registerDesignActions(registry);
    registerMeshActions(registry);
  },
  readData: readDesignDocument,
  commands: DESIGN_COMMANDS,
  shortcuts: DESIGN_SHORTCUTS,
  mount,
};
