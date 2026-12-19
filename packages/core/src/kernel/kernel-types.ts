// Shapes of the values the WASM kernel returns.

export interface DisplayMesh {
  positions: number[];
  normals: number[];
  indices: number[];
  triangle_faces: number[];
  edge_lines: number[];
  /** B-rep edge index of each segment in `edge_lines` (one per pair of points). */
  edge_line_edges: number[];
}

export interface BodyView {
  mesh: DisplayMesh;
  volume: number;
  area: number;
  /** The smallest axis-aligned box round the body in the world, [low, high] corners (mm), exact for lines, circles and arcs (step 28a). */
  bounds: [[number, number, number], [number, number, number]];
  vertices: number;
  edges: number;
  faces: number;
  /** Each face's surface type by kernel face index: "plane", "cylinder", "sphere". */
  face_types: string[];
  /** Each edge's curve type by kernel edge index: "line", "circle". */
  edge_types: string[];
  /** What each face is in the operation that made it, by kernel face index (null for a body built by hand). */
  face_roles: (FaceRole | null)[];
  /** Each face's exact area (mm²) and centroid [x, y, z] (mm), by kernel face index. */
  face_areas: number[];
  face_centroids: [number, number, number][];
  /**
   * Each planar face's outward unit normal [x, y, z] in the world, by kernel
   * face index; null for a curved face (step 26b). With the face's centroid,
   * which lies on it, it is the face's plane, exact (the display mesh's
   * normals are single precision).
   */
  face_normals: ([number, number, number] | null)[];
  /**
   * The two faces each edge joins, by kernel edge index (step 24c): first
   * the face running the edge forwards, then the one running it backwards;
   * null for an edge not used exactly once each way (only in a body that
   * failed validation). An extrude's edge between two sides lists first the
   * side before it going round the loop with the solid on the left
   * (counter-clockwise round the outline seen from the end cap).
   */
  edge_faces: ([number, number] | null)[];
  /**
   * Each vertex's point [x, y, z] in the world, exact (step 26f): what a
   * sketch point snapped to a face's corner lands on and follows (the
   * display mesh's edge lines are single precision, micrometres off).
   */
  vertex_points: [number, number, number][];
  /** Each edge's start and end vertex, by kernel edge index; the same vertex twice for a closed edge (a whole circle). */
  edge_vertices: [number, number][];
  /** The point halfway along each edge's parameter in the world: a line's midpoint, an arc's middle. Meaningless for a closed edge. */
  edge_middles: [number, number, number][];
  /** Each circular edge's centre in the world; null for a line. */
  edge_centres: ([number, number, number] | null)[];
  /** The largest tolerance (mm) any vertex or edge of the body carries (step 31a): LINEAR, 1e-5, for every body the kernel makes until intersections grow them. */
  tolerance: number;
  errors: string[];
}

/**
 * A face's role: an extrude's "start" and
 * "end" caps and the "side" of piece `piece` of profile loop `boundary` (0 the
 * outer loop; numbered as the profile was given, so through Outline.pieces a
 * side names the sketch curve it came from); a box's "bottom", "top",
 * "front" (−Y), "back", "left" (−X), "right"; a cylinder's "bottom", "top"
 * and "side" (no boundary or piece); a sphere's "upper" and "lower".
 */
export interface FaceRole {
  role: "start" | "end" | "side" | "bottom" | "top" | "front" | "back" | "left" | "right" | "upper" | "lower";
  boundary?: number;
  piece?: number;
}

/**
 * A profile in the form the kernel takes:
 * loops of corners [x0, y0, x1, y1, …] with one bulge per corner (0
 * straight, ±1 a half circle; tan of a quarter of the arc's turn), or circles.
 */
export type Loop =
  | { path: { corners: number[]; bulges: number[] } }
  | { circle: { center: [number, number]; radius: number } };

export interface Outline {
  outer: Loop;
  holes: Loop[];
  /**
   * From sketch_outline only (make_extrude ignores it): the sketch curve
   * each piece of `outer` came from, in order, by its index in the list
   * given, and whether the outline runs it backwards.
   */
  pieces?: OutlinePiece[];
  /**
   * From a sketch region only (step 48; make_extrude ignores it): each
   * hole's pieces as `pieces` are the outer loop's, hole k of `holes` the
   * k-th list. Present (even empty) only on a region's profile.
   */
  holePieces?: OutlinePiece[][];
}

/** A piece of an outline's source. */
export interface OutlinePiece {
  curve: "line" | "arc" | "circle";
  index: number;
  reversed: boolean;
}

/** A straight sketch line from a to b, in the sketch plane's x and y (mm). */
export interface SketchLine {
  a: [number, number];
  b: [number, number];
}

/** A sketch circle round `centre` with radius `radius`, in the sketch plane's x and y (mm). */
export interface SketchCircle {
  centre: [number, number];
  radius: number;
}

/**
 * A sketch arc from `start` to `end`, counter-clockwise round `centre`, in
 * the sketch plane's x and y (mm). The centre
 * must be midway between the ends (within the kernel's LINEAR).
 */
export interface SketchArc {
  start: [number, number];
  end: [number, number];
  centre: [number, number];
}

/**
 * What a sketch's lines, circles and arcs make: the one closed outline, ready for make_extrude (a
 * path, or a circle when the sketch is one circle), or why there is none
 * yet, in words.
 */
export type SketchOutline =
  | { closed: Outline }
  /**
   * `invalid`: only when the curves close up but break the profile rules
   * (crossing, touching, doubling back): the sketch's lines, arcs and
   * circles the rules name, by index (possibly none). Decide by it, never
   * by the words in `open`.
   */
  | { open: string; invalid?: KernelInput[] };

/**
 * One closed region of a sketch (step 48, sketch_regions): its name, the
 * curves round its outside counter-clockwise (a curve running on named
 * once, the list started at its smallest entry) and round each hole
 * (sorted); its area (mm²) and centroid in the sketch's x and y; its
 * profile, what make_extrude takes, with `holePieces` each hole's pieces.
 * `extrudes` false with `refused` the plain-words reason (and `invalid` the
 * curves to mark) for a region that can't be extruded; a doubtful one
 * ("the curves meet too closely ...") promises only a finite area and
 * centroid.
 */
export interface SketchRegion {
  outer: OutlinePiece[];
  holes: OutlinePiece[][];
  area: number;
  centroid: [number, number];
  profile: Outline & { pieces: OutlinePiece[] };
  holePieces: OutlinePiece[][];
  extrudes: boolean;
  refused?: string;
  invalid?: KernelInput[];
}

/**
 * Every region of a sketch (step 48), sorted by name; `loose` the ends
 * joined to nothing; with no regions, `why` in words and `invalid` the two
 * curves lying along each other when that is the reason.
 */
export interface SketchRegions {
  regions: SketchRegion[];
  loose: [number, number][];
  why?: string;
  invalid?: KernelInput[];
}

/** A shape to build, as the kernel takes it. */
export type ShapeSpec =
  | { box: { width: number; depth: number; height: number } }
  | { cylinder: { radius: number; height: number } }
  | { sphere: { radius: number } }
  | { extrude: { profile: Outline; distance: number; frame?: Frame; flip?: boolean } };

/**
 * What to build, as the kernel takes it: a shape, or a shape moved and
 * turned after it is built (`moves` in order; the shape can't itself be
 * moved, so a spec is at most two deep). The kernel takes at most 1000
 * moves, and refuses one that isn't finite naming it ("move 2: …").
 */
export type BodySpec = ShapeSpec | { moved: { body: ShapeSpec; moves: Motion[] } };

/**
 * One move of a moved body: a shift (mm), or a turn of `angle` radians,
 * counter-clockwise looking down `axis` (not zero; needn't be unit), about
 * the line through `pivot`; or (kernel 0.33.40) a scale by `factor` (above
 * 0) about the point `about`, or a mirror in the plane through `point`
 * square to `normal` (not zero; needn't be unit), which turns the body's
 * handedness over. The kernel refuses a scale that takes the body past its
 * size limits (or, all told, past a billion times bigger or smaller).
 */
export type Motion =
  | { move: [number, number, number] }
  | { turn: { pivot: [number, number, number]; axis: [number, number, number]; angle: number } }
  | { scale: { about: [number, number, number]; factor: number } }
  | { mirror: { point: [number, number, number]; normal: [number, number, number] } };

/**
 * Where a sketch's plane is, for an extrude built on it (step 26b): world origin, x axis and normal, the axes unit
 * and square to each other within 64 ulps (FRAME_SQUARE; anything else is
 * refused, naming "origin", "x" or "normal"). Its y axis is normal × x, so
 * sketch (u, v) is world origin + u·x + v·y and the extrude goes along the
 * normal; with `flip` it goes the other way from the same plane, its start
 * cap still on the plane. Without a frame an extrude is on XY, going up.
 */
export interface Frame {
  origin: [number, number, number];
  x: [number, number, number];
  normal: [number, number, number];
}

/** A binary STL file from the kernel. */
export interface StlFile {
  bytes: Uint8Array<ArrayBuffer>;
  /** Largest rounding of any corner to single precision (mm). */
  rounding: number;
  /** Set when that rounding is more than the smallest feature. */
  warning: string | null;
}

/** The "this is solid" check of an exported STL file (check_solid): its answer. */
export type SolidVerdict = "solid" | "problems" | "unfinished";

/** A kind of problem the check finds, in the order it lists them. */
export type SolidProblemKind = "empty" | "gap" | "flipped" | "branching" | "collapsed" | "pinched" | "crossing" | "inside-out" | "inside";

/** Where a problem is in the file (mm): a point, or an edge from one point to another. */
export type SolidPlace = { point: [number, number, number] } | { from: [number, number, number]; to: [number, number, number] };

/** Every problem of one kind: how many, and where the first ones are (the kernel lists at most 40). */
export interface SolidProblem {
  kind: SolidProblemKind;
  count: number;
  places: SolidPlace[];
}

/** The check of an exported file's own bytes (check_solid). */
export interface SolidReport {
  verdict: SolidVerdict;
  triangles: number;
  /** Separate closed pieces (triangles joined through shared edges). */
  shells: number;
  /** The enclosed volume (mm³). */
  volume: number;
  problems: SolidProblem[];
}

/** What one path of a slice prints ("skirt": the warm-up loop round the first layer, printed before the part; "brim": Better grip's brim, printed next). */
export type PrintRole = "outer-wall" | "inner-wall" | "solid-infill" | "sparse-infill" | "support" | "skirt" | "brim";

/** One path of a slice's preview: on the bed, mm, its points flattened x, y, x, y, … */
export interface PrintPath {
  role: PrintRole;
  /** Line width, mm. */
  width: number;
  closed: boolean;
  points: number[];
}

/** One layer of a slice's preview: its top above the bed and its height (mm), its paths in printing order. */
export interface PrintLayer {
  zTop: number;
  height: number;
  paths: PrintPath[];
}

/** A slice from the slicing engine (slice_stl): the G-code for the owner's printer's defaults (Bambu Lab P1S, 0.4 mm nozzle, PLA) and what it prints. */
export interface SlicedPrint {
  gcode: string;
  layers: number;
  /** Filament pushed, net of retractions (mm), and its weight in PLA (g). */
  filamentMm: number;
  filamentG: number;
  retractions: number;
  /** mm³ of the part too thin for one wall, so not printed; the app warns when it is not 0. */
  unprintedVolume: number;
  /** The moves' time on a P1S (s), from the engine's estimate: heating, homing and levelling not included. */
  printTimeS: number;
  preview: PrintLayer[];
}

/**
 * The build plate a P1S print file is for: Bambu's textured PEI plate (its first layer prints 0.04 mm lower, as the
 * plate's peaks stop the nozzle when homing), a smooth PEI or High Temp plate, a Cool Plate or a Cool Plate SuperTack.
 * The engine heats the bed for PLA on each (55, 55, 35 and 45 °C).
 */
export type BuildPlate = "textured" | "smooth" | "cool_plate" | "supertack_plate";

/** The nozzle fitted to the P1S, named in its print file: Bambu Studio refuses to send a file whose nozzle type is not the printer's. Standard is the stock hotend; High Flow is Bambu's high-flow hotend. Both are 0.4 mm and print the same moves. */
export type NozzleType = "standard" | "high-flow";

/** The filament profile a slice is made for, as the engine names it: Generic PLA's layers take at least 8 s, Bambu PLA Basic's 4 s (kernel 0.33.82). A module from before the choice slices as Generic PLA whatever is sent. */
export type FilamentType = "generic-pla" | "bambu-pla-basic";

/** Supports under overhangs (P5d3): none, normal (columns straight down) or tree (branches merging going down), both under the same dense roof. */
export type SupportStyle = "off" | "normal" | "tree";

/** A stage of a slice, in the order the engine runs them: cutting the bodies into layers, each layer's walls, the infill, the supports, each layer's paths in order, writing the file. */
export type SliceStage = "layers" | "walls" | "infill" | "supports" | "paths" | "file";

/**
 * How far a slice (slice_stl, print_file_stl) has got, as the engine reports it while it works: `done` of the stage's
 * `total` steps (layers, or 1 for a stage done at once), and the whole slice's `fraction`, 0 to 1, which only goes
 * forward. Each stage owns a rough share of the bar (walls and supports the most), so it says where the work is, not a
 * time. An engine from before progress reports (kernel 0.33.17 and older) sends none.
 */
export interface SliceProgress {
  fraction: number;
  stage: SliceStage;
  done: number;
  total: number;
}

/** A Bambu Lab P1S print file from the slicing engine (print_file_stl): the .gcode.3mf's bytes, with the P1S's own start and end routines for the plate, and what the slice came to (as SlicedPrint's). */
export interface P1sPrintFile {
  package: Uint8Array<ArrayBuffer>;
  layers: number;
  filamentMm: number;
  filamentG: number;
  unprintedVolume: number;
  printTimeS: number;
}

/**
 * TestLab's stress test (stress_test, TestLab T5): a static test of a kept body where the app shows it. Stiffness
 * (`youngsModulus`) and `strength` in MPa; `held` the body's faces held still in every direction (a clamp), by its
 * display mesh's `triangle_faces` numbers; each load on some faces, either a total `force` [x, y, z] in N spread evenly
 * over their area, or a `pressure` in MPa pushing into the part. `size` is the mesh size in mm (left out: the kernel's
 * own choice for the body).
 */
export interface StressTest {
  youngsModulus: number;
  poissonsRatio: number;
  strength: number;
  held: number[];
  loads: StressLoad[];
  size?: number;
}

/** One load of a stress test: a total force (N) or a pressure (MPa) on some of the body's faces. */
export type StressLoad = { faces: number[]; force: [number, number, number] } | { faces: number[]; pressure: number };

/** A stage of a stress test, in the order the kernel runs them. */
export type StressStage = "meshing" | "solving" | "stresses";

/**
 * A stress test's answer (stress_test): the body's surface where it is before it bends (flat `points` in world mm,
 * `triangles` into them, each triangle's face), each point's `displacement` (flat, mm) and `vonMises` stress (MPa),
 * the largest of each with where, the largest tension (`maxPrincipal`, the largest principal stress, MPa, 0 when
 * nothing is pulled; kernel 0.33.102) with where, the safety factor (the strength over the larger of the largest von
 * Mises stress and the largest tension, so a part pulled several ways at once is not rated stronger than it is; null
 * when nothing is stressed), the balance check (`applied` loads and the holds' `reaction`, equal and opposite in a sound answer), and
 * the mesh's and solver's numbers.
 */
export interface StressTestResult {
  points: number[];
  triangles: number[];
  triangleFaces: number[];
  displacement: number[];
  vonMises: number[];
  maxDisplacement: number;
  maxDisplacementAt: [number, number, number];
  maxVonMises: number;
  maxVonMisesAt: [number, number, number];
  maxPrincipal: number;
  maxPrincipalAt: [number, number, number];
  safetyFactor: number | null;
  applied: [number, number, number];
  reaction: [number, number, number];
  size: number;
  nodes: number;
  elements: number;
  worstQuality: number;
  method: string;
  iterations: number;
  relativeResidual: number;
}

/**
 * TestLab's heat test (heat_test, TestLab H4): steady heat flow through a kept body where the app shows it, in SI
 * units. `conductivity` in W/(m·K) (0.001 to 10,000); faces by the display mesh's `triangle_faces` numbers. Faces
 * `held` at a temperature (°C); `heated` by a total `power` (W) spread evenly over their area or a `flux` (W/m²),
 * exactly one; `cooled` by a fluid at `ambient` °C with a film `coefficient` in W/(m²·K) (0.1 to 1,000,000). At least
 * one group held or cooled (else no temperature settles). `size`: the mesh size in mm (left out: the kernel's own).
 */
export interface HeatTest {
  conductivity: number;
  held?: HeatHeld[];
  heated?: HeatHeated[];
  cooled?: HeatCooled[];
  size?: number;
}

/** Faces held at one temperature, °C. */
export interface HeatHeld {
  faces: number[];
  temperature: number;
}

/** Faces heated by a total power (W) or a flux (W/m²): exactly one. */
export type HeatHeated = { faces: number[]; power: number } | { faces: number[]; flux: number };

/** Faces cooled by a fluid: film `coefficient` W/(m²·K), the fluid at `ambient` °C. */
export interface HeatCooled {
  faces: number[];
  coefficient: number;
  ambient: number;
}

/** A stage of a heat test, in the order the kernel runs them. */
export type HeatStage = "meshing" | "solving" | "flux";

/** A stage of either TestLab test, as the worker reports it. */
export type TestStage = StressStage | HeatStage;

/**
 * A heat test's answer (heat_test): the body's surface (flat `points` in world mm, `triangles` into them, each
 * triangle's face), each point's `temperature` (°C) and heat `flux` (flat, W/m²), the hottest and coldest with where,
 * the largest flux with where, the heat each group moves in watts in the test's order (`supplied` into the part by
 * each held group, `heated` by each heated group, `convected` out by each cooled group: in a sound answer they sum to
 * zero), `outside` (K: how far the farthest point lies outside the temperatures the test allows; above 0 the mesh is
 * too coarse to trust the numbers near where a held face meets a strongly cooled one), and the mesh's and solver's
 * numbers.
 */
export interface HeatTestResult {
  points: number[];
  triangles: number[];
  triangleFaces: number[];
  temperature: number[];
  flux: number[];
  hottest: number;
  hottestAt: [number, number, number];
  coldest: number;
  coldestAt: [number, number, number];
  maxFlux: number;
  maxFluxAt: [number, number, number];
  supplied: number[];
  heated: number[];
  convected: number[];
  outside: number;
  size: number;
  nodes: number;
  elements: number;
  worstQuality: number;
  method: string;
  iterations: number;
  relativeResidual: number;
}

/** A body the kernel keeps between calls: a whole number from 1, never reused. Free it with body_free. */
export type BodyHandle = number;

/** A boolean's operation (Combine's Join, Cut and Intersect). */
export type BooleanOp = "union" | "subtract" | "intersect";

/** Where one face of a boolean's result came from: face `face` of the input `body`, all of it or a piece (`whole`), turned over or not. */
export interface FaceFrom {
  body: BodyHandle;
  face: number;
  whole: boolean;
  turned: boolean;
}

/** Where one edge of a boolean's result came from: the input edges it lies along, or the two input faces whose crossing made it (the earlier body's face first). */
export interface EdgeFrom {
  along: { body: BodyHandle; edge: number; whole: boolean }[];
  crossing: [{ body: BodyHandle; face: number }, { body: BodyHandle; face: number }][];
}

/**
 * What body_boolean gives: the result bodies' handles, and for each, where its faces and edges came from (indexed like
 * its faces and edges). `faces[i]` is face i's first origin, the input face whose surface it is on; `also[i]` the other
 * input faces merged into it, side by side in one plane (empty for most faces; a kernel from before merges sends none).
 */
export interface BooleanResult {
  bodies: BodyHandle[];
  history: { faces: FaceFrom[]; also?: FaceFrom[][]; edges: EdgeFrom[] }[];
}

/**
 * body_shell's answer (step 35h2c): body_boolean's shape. A face or edge
 * named by the body given is that face or edge of it; one named by body 0
 * (SHELL_INSIDE, kernel-client.ts) is the inside wall moved in from the given body's
 * face of that number (turned over), or the inside edge moved in from its
 * edge. Several bodies when the walls fall apart into pieces.
 */
export type ShellResult = BooleanResult;

/**
 * A chamfer's size as the kernel takes it (step 44a): `{ equal: d }` the same
 * distance back along both faces, `{ two: [d1, d2] }` d1 along the first face
 * and d2 along the second, `{ angle: [d, degrees] }` d along the first face,
 * leaning that many degrees off it. Millimetres and degrees.
 */
export type ChamferSize = { equal: number } | { two: [number, number] } | { angle: [number, number] };

/**
 * body_chamfer's answer: the new kept body and where each of its faces came
 * from, indexed as its BodyView numbers them: a face of the body given (by
 * that body's face index), or the chamfer of one of its edges (by that body's
 * edge index).
 */
export interface ChamferResult {
  body: BodyHandle;
  faces: ({ from: "face"; face: number } | { from: "edge"; edge: number })[];
}

/**
 * A pattern as the kernel's `pattern_motions` takes it (step 61): a row along
 * `along` (a unit direction), `count` instances `spacing` mm apart, with an
 * optional second row `across` (a grid); or `count` instances round `axis`
 * through `pivot`, over `angle` radians or, left out, evenly over a full
 * turn. Counts include the original.
 */
export type PatternSpec =
  | { linear: { along: [number, number, number]; spacing: number; count: number; across?: { along: [number, number, number]; spacing: number; count: number } } }
  | { circular: { pivot: [number, number, number]; axis: [number, number, number]; count: number; angle?: number } };

/** What kind of failure a kernel call had. */
export type KernelErrorKind =
  /** The kernel refuses an input; the user's to fix. */
  | "invalid-input"
  /** A result failed validation: a kernel bug. */
  | "invalid-result"
  /** A boolean's result would touch itself (two parts meeting only along an edge or at a corner): the user's to fix, by overlapping the parts or moving them apart; `touches` says where. */
  | "non-manifold-result"
  /** A boolean's result would have a wall, gap or step thinner than 0.001 mm, or an edge shorter: the user's to fix, by making it at least that or lining the faces up exactly; `thin` says where. */
  | "thin-result"
  /** The call was malformed (wrong form, a handle that isn't a whole number from 1): the app's bug. */
  | "bad-request"
  /** A body handle the kernel doesn't hold: freed, or never made. */
  | "unknown-body"
  /** The kernel already holds its most bodies (MAX_LIVE_BODIES); free some. */
  | "too-many-bodies"
  /** Any other kernel failure (including a crash): a kernel bug. */
  | "internal"
  /** Never the kernel's own: the call ran past its time limit (kernel-client.ts, time-limit.ts), so the kernel was started again. */
  | "timed-out";

/**
 * Which input a failure is about, so the app
 * can point at it without reading the message. Indices count from 0, as the
 * app's lists do; a profile loop's `boundary` is 0 for the outer loop and k
 * for hole k − 1, numbered as FaceRole numbers them.
 */
export type KernelInput =
  | { input: "param"; name: string }
  | { input: "profile" }
  | { input: "loop"; boundary: number }
  | { input: "piece"; boundary: number; piece: number }
  | { input: "sketch" }
  | { input: "line"; index: number }
  | { input: "arc"; index: number }
  | { input: "circle"; index: number }
  /** A vertex, edge or face of a body the call was given (`body` 0 the first, a boolean's target; 1 its tool), by kernel index: Chamfer's refusals name the edge they are about. */
  | { input: "vertex"; body: number; vertex: number }
  | { input: "edge"; body: number; edge: number }
  | { input: "face"; body: number; face: number };

/** A failed kernel call in plain data, as it crosses from the worker. */
export interface KernelFailure {
  kind: KernelErrorKind;
  inputs: KernelInput[];
  message: string;
  /** Where a "non-manifold-result" would touch itself (always there for that kind, never for another). */
  touches?: KernelTouch[];
  /** Where a "thin-result" would be too thin (always there for that kind, never for another). */
  thin?: KernelThin[];
}

/** One place a boolean's result would touch itself, in world mm: a stretch of edge, or a corner. */
export type KernelTouch = { at: "edge"; from: [number, number, number]; to: [number, number, number] } | { at: "corner"; point: [number, number, number] };

/** One place a boolean's result would be too thin, in world mm: an edge too short (its two ends), or a gap (the nearest points of its two sides). */
export type KernelThin = { at: "edge" | "gap"; from: [number, number, number]; to: [number, number, number] };

/**
 * A pick to measure (step 35e2l): a kept body's corner, edge or face by its
 * kernel index (as `BodyView` numbers them), or the whole body with none.
 */
export type MeasurePick = { body: BodyHandle; vertex?: number; edge?: number; face?: number };

/** What one measured pick is; points and directions in the world (mm), each of length 1. */
export interface MeasureFacts {
  kind: "vertex" | "line" | "arc" | "circle" | "plane" | "cylinder" | "sphere" | "body";
  /** A corner's point. */
  point?: [number, number, number];
  /** An edge's length. */
  length?: number;
  /** A round edge's or face's radius. */
  radius?: number;
  /** A round edge's or sphere's centre; a cylinder's point on its axis level with its lowest rim. */
  centre?: [number, number, number];
  /** A line's direction, a round edge's or cylinder's axis, a flat face's outward normal. */
  direction?: [number, number, number];
  /** How far round an arc goes (degrees). */
  sweep?: number;
  /** A face's or body's area (mm²). */
  area?: number;
  /** A body's volume (mm³). */
  volume?: number;
}

/** A distance and the two points it runs between (world mm). */
export interface MeasureGap {
  distance: number;
  from: [number, number, number];
  to: [number, number, number];
}

/**
 * The kernel's measurement of one or two picks: each pick's facts, and with
 * two, the least distance between them (from a point of the first to one of
 * the second), the distance between their centres or axes, and the angle
 * between their directions in degrees (lines either way along 0–90, a line
 * and a flat face 0 lying along it to 90 straight through, two flat faces
 * their outward normals' 0–180).
 */
export interface Measured {
  first: MeasureFacts;
  second?: MeasureFacts;
  distance?: MeasureGap;
  centres?: MeasureGap;
  angle?: number;
}

/** A point in the world, in mm. */
export type WorldPoint = [number, number, number];

/**
 * One thing a construction is made from (step 59): a pick on a kept body (a
 * corner, edge or face by its kernel index, as `MeasurePick` names one, never
 * the whole body), or a plane, axis or point given as a value (one made
 * before, or an origin plane or axis). A given plane or axis is only its
 * point and normal or direction: the kernel refuses any other key.
 */
export type ConstructGiven = { pick: MeasurePick } | { plane: { point: WorldPoint; normal: WorldPoint } } | { axis: { point: WorldPoint; direction: WorldPoint } } | { point: WorldPoint };

/**
 * What to make (step 59, the kernel's `body_construct`): its kind and its
 * slots, each a `ConstructGiven`. Distances in mm, angles in degrees.
 */
export type ConstructMake =
  | { kind: "offset_plane"; plane: ConstructGiven; distance: number }
  | { kind: "angle_plane"; plane: ConstructGiven; line: ConstructGiven; angle: number }
  | { kind: "mid_plane"; first: ConstructGiven; second: ConstructGiven }
  | { kind: "plane_through_points"; first: ConstructGiven; second: ConstructGiven; third: ConstructGiven }
  | { kind: "plane_through_line_and_point"; line: ConstructGiven; point: ConstructGiven }
  | { kind: "axis_through_points"; first: ConstructGiven; second: ConstructGiven }
  | { kind: "axis_along"; line: ConstructGiven }
  | { kind: "axis_where_planes_meet"; first: ConstructGiven; second: ConstructGiven }
  | { kind: "axis_square_to_plane"; plane: ConstructGiven; point: ConstructGiven }
  | { kind: "point_at"; point: ConstructGiven }
  | { kind: "point_midway"; edge: ConstructGiven }
  | { kind: "point_centre"; round: ConstructGiven }
  | { kind: "point_where_line_crosses"; line: ConstructGiven; plane: ConstructGiven }
  | { kind: "point_where_planes_meet"; first: ConstructGiven; second: ConstructGiven; third: ConstructGiven };

/**
 * What `body_construct` made, in the world, each within 10 nm of what it was
 * made from: a plane's or axis's `point` is the foot of the world's origin
 * on it (the same however it was made), `near` a point of it beside what it
 * was made from, where the app draws it; normals and directions are unit.
 */
export type ConstructMade =
  | { kind: "plane"; point: WorldPoint; normal: WorldPoint; near: WorldPoint }
  | { kind: "axis"; point: WorldPoint; direction: WorldPoint; near: WorldPoint }
  | { kind: "point"; point: WorldPoint };

/** Where a solid cache came from (the open format's `source`, spec section 14): the history's SHA-256 and the kernel's version. */
export interface CacheSource {
  historySha256: string;
  kernel: string;
}

/**
 * One kept body for `body_brep_cache` (.spindle plan PR 5c): its handle, the history's id and number for it (spec 10.9),
 * and the name of each face and edge in the order its `BodyView` counts them, null for one with no name of its own.
 */
export interface SolidCacheBody {
  handle: BodyHandle;
  id: string;
  number: number;
  faceNames: (string | null)[];
  edgeNames: (string | null)[];
}

/** What `body_brep_cache` writes: the bodies, in order, under `source`. */
export interface SolidCacheRequest {
  source: CacheSource;
  bodies: SolidCacheBody[];
}

/**
 * The solid cache's text (spec section 12, the same bytes from the same kernel for the same bodies), or why the
 * kernel can't write one (`refused`: "unsupported" for a cone, a torus or a crossing curve, which the layout has no
 * form for yet; "out-of-range" past 1 km): no fault, the file saves without it.
 */
export type SolidCacheAnswer = { text: string } | { refused: string; message: string };
