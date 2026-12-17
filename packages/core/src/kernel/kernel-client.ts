// Main-thread side of the kernel worker: every kernel call is an async
// message, so a slow operation never freezes the UI.
import type { BodyHandle, BodySpec, BooleanOp, Motion, BooleanResult, BuildPlate, ChamferResult, ChamferSize, ShellResult, BodyView, ConstructGiven, ConstructMade, ConstructMake, KernelErrorKind, KernelFailure, KernelInput, KernelThin, KernelTouch, Measured, MeasurePick, FilamentType, NozzleType, Outline, P1sPrintFile, SketchArc, SketchCircle, SketchLine, SketchOutline, SketchRegions, SlicedPrint, SolidReport, SliceProgress, SliceStage, StlFile, SupportStyle, PatternSpec, StressTest, StressTestResult, HeatTest, HeatTestResult, TestStage, SolidCacheAnswer, SolidCacheRequest } from "./kernel-types.ts";
import { BodyContents, exactWords } from "./body-contents.ts";
import { builtSize, callUnits, DEFAULT_UNIT_MS, facesSize, LIMIT_FLOOR_MS, limitMs, type BodySize } from "./time-limit.ts";
import { LongCalls } from "./long-calls.ts";

/** Every operation the worker supports, with its arguments and result. */
export interface KernelOps {
  kernel_version: { args: []; result: string };
  make_box: { args: [width: number, depth: number, height: number]; result: BodyView };
  make_cylinder: { args: [radius: number, height: number]; result: BodyView };
  make_sphere: { args: [radius: number]; result: BodyView };
  make_extrude: { args: [profile: Outline, distance: number]; result: BodyView };
  export_stl: { args: [spec: BodySpec, name: string]; result: StlFile };
  /** The "this is solid" check of an exported binary STL file, from its own bytes (the export badge). */
  check_solid: { args: [stl: Uint8Array<ArrayBuffer>]; result: SolidReport };
  snap_to_grid: { args: [x: number, y: number, spacing: number]; result: [number, number] };
  place_freely: { args: [x: number, y: number, pixel: number]; result: [number, number] };
  sketch_outline: { args: [lines: SketchLine[], circles: SketchCircle[], arcs: SketchArc[]]; result: SketchOutline };
  /** Every closed region the sketch's curves make, nested ones too (step 48), each named by the curves round it. */
  sketch_regions: { args: [lines: SketchLine[], circles: SketchCircle[], arcs: SketchArc[]]; result: SketchRegions };
  /** The sketch solver (step 47): the sketch as the solver's JSON text in, its answer as JSON text out (constraints.ts reads both). */
  solve_sketch: { args: [sketch: string]; result: string };
  /** The kernel's body store: build and keep a body, read it by handle, free it. */
  body_build: { args: [spec: BodySpec]; result: BodyHandle };
  body_view: { args: [body: BodyHandle]; result: BodyView };
  body_stl: { args: [body: BodyHandle, name: string]; result: StlFile };
  /** The body as a STEP AP214 file, placed where it is shown (step 29b3: the oracle reads the app's bodies with OpenCascade). */
  body_step: { args: [body: BodyHandle]; result: string };
  /**
   * The solid cache of kept bodies (.spindle plan PR 5c, open format section 12): each body's exact world geometry as
   * the kernel holds it, as the canonical text a package stores. Bodies are named by the app's handles, sent as the
   * kernel's numbers. A body the layout has no form for is `refused`; an unknown handle is thrown (unknown-body).
   */
  body_brep_cache: { args: [request: SolidCacheRequest]; result: SolidCacheAnswer };
  body_free: { args: [body: BodyHandle]; result: void };
  /** Hides a kept body: the kernel lets its display mesh go until body_view shows it again (step 35d2: bodies off screen, a timeline's earlier features, a boolean's inputs). */
  body_hide: { args: [body: BodyHandle]; result: void };
  /**
   * `op` on the kept body `target` with each of `tools` in turn (step 35d1):
   * every result kept (shown), the inputs left as they were, and where each
   * result face and edge came from, by input handle. A refusal keeps nothing.
   */
  body_boolean: { args: [target: BodyHandle, tools: BodyHandle[], op: BooleanOp]; result: BooleanResult };
  /**
   * The kept body `body` moved, turned, scaled or mirrored by `moves` in order
   * (35f1f2a: a Combine's result, which no spec builds): a new kept body, the
   * one given left as it was. Refused as a moved spec's moves are.
   */
  body_move: { args: [body: BodyHandle, moves: Motion[]]; result: BodyHandle };
  /**
   * The kept body `body` with each of `edges` (its BodyView's edge indices)
   * chamfered at `size`; `flip` measures from the other face first (step
   * 44a): a new kept body, the one given left as it was. A refusal keeps
   * nothing; its words name the edge or the size.
   */
  body_chamfer: { args: [body: BodyHandle, edges: number[], size: ChamferSize, flip: boolean]; result: ChamferResult };
  /**
   * The kept body `body` hollowed out (step 35h2c): walls `thickness` mm
   * thick inside it, the faces `open` (its BodyView's face indices) left
   * open. New kept bodies, one per piece, the one given left as it was;
   * history as body_boolean's, body {@link SHELL_INSIDE} naming the inside
   * walls. A refusal keeps nothing; its words name the face or thickness.
   */
  body_shell: { args: [body: BodyHandle, open: number[], thickness: number]; result: ShellResult };
  /**
   * Every copy's motion of a pattern (step 61), the original left out, in the
   * kernel's order: each a move or a turn, as body_move and a moved spec take
   * them. Refused naming the input at fault (along, spacing, count, across,
   * spacing2, count2, pivot, axis, angle).
   */
  pattern_motions: { args: [pattern: PatternSpec]; result: Motion[] };
  /** Measures one pick, or two (step 35e2l): their facts, the least distance with its two points, the angle and centre to centre. */
  body_measure: { args: [first: MeasurePick, second: MeasurePick | null]; result: Measured };
  /**
   * A construction plane, axis or point (step 59) from picks on kept bodies
   * (named by the app's handles) and planes, axes and points given as values;
   * refused in the kernel's words naming the slot at fault.
   */
  body_construct: { args: [make: ConstructMake]; result: ConstructMade };
  /** How many bodies the kernel keeps: tests check what they build they free. */
  body_count: { args: []; result: number };
  /** Slices one or more binary STL files (back to back, a body each) with the beginner's choices: layer height (mm), wall count, infill (%), supports under overhangs (off, normal or tree), the warm-up loop (two loops round the first layer, printed first) and Better grip (a 5 mm brim, and a slower, 5 °C hotter first layer). */
  slice_stl: { args: [stl: Uint8Array<ArrayBuffer>, layerHeight: number, wallCount: number, infillPercent: number, supports: SupportStyle, warmUp: boolean, betterGrip: boolean, filament?: FilamentType]; result: SlicedPrint };
  /** The same slice as slice_stl, as a Bambu Lab P1S print file (.gcode.3mf) for the build plate and the nozzle fitted. */
  print_file_stl: { args: [stl: Uint8Array<ArrayBuffer>, layerHeight: number, wallCount: number, infillPercent: number, supports: SupportStyle, plate: BuildPlate, nozzle: NozzleType, warmUp: boolean, betterGrip: boolean, filament?: FilamentType]; result: P1sPrintFile };
  /**
   * TestLab's stress test (T5) on the kept body `body` where the app shows it: meshed, solved and its stresses worked
   * out (StressTestResult), or refused in words ("invalid-input": no held face, a face both held and pushed, a curved
   * part, too big). Reports each stage as it starts (onTestProgress); stopped by stopTesting.
   */
  stress_test: { args: [body: BodyHandle, test: StressTest]; result: StressTestResult };
  /**
   * TestLab's heat test (H4) on the kept body `body` where the app shows it: meshed, solved and its heat flow worked
   * out (HeatTestResult), or refused in words ("invalid-input": nothing held or cooled, a face in two groups, touching
   * faces held at different temperatures, numbers out of range, a curved part). Reports each stage as it starts
   * (onTestProgress); stopped by stopTesting, as the stress test.
   */
  heat_test: { args: [body: BodyHandle, test: HeatTest]; result: HeatTestResult };
  /** The size of the kernel's WebAssembly memory in bytes (it only ever grows): the soak test checks it levels off. */
  wasm_bytes: { args: []; result: number };
}

export type KernelRequest = {
  [K in keyof KernelOps]: { id: number; op: K; args: KernelOps[K]["args"] };
}[keyof KernelOps];

/**
 * A failed reply's `stopped`: the call trapped (`isTrap`), so the worker's kernel can't be trusted with another call.
 * Its `missing`: the kernel's file never downloaded (KERNEL_NOT_DOWNLOADED, after the worker's own tries).
 */
export type KernelResponse = ({ id: number; ok: true; value: unknown } | { id: number; ok: false; error: KernelFailure; stopped?: true; missing?: true }) & {
  /** How long the worker spent on the call, in milliseconds, timed inside the worker (so time waiting in the queue is not in it); left out by a worker from before build times. */
  ms?: number;
};

/** A call the worker answered and how long it spent on it (`KernelCalls.onTimed`): `args` are the very values it was called with. */
export interface TimedCall {
  op: keyof KernelOps;
  args: readonly unknown[];
  ms: number;
}

/**
 * What the worker says once, when its kernel has downloaded and started: from
 * then on each call is timed (time-limit.ts). `unitMs`: how long the
 * calibration boolean took on this device (kernel.worker.ts, `calibrate`);
 * missing when the worker couldn't time it, and DEFAULT_UNIT_MS is taken.
 */
export type KernelReady = { ready: true; unitMs?: number };

/** What the worker says while a slice (call `id`) works: how far it has got (SliceProgress), at most every PROGRESS_EVERY_MS but at every new stage. */
export type KernelProgress = { id: number; progress: SliceProgress };

/** What the worker says as a TestLab test (stress or heat, call `id`) starts each stage. */
export type KernelTestProgress = { id: number; testStage: TestStage };

/** TestLab's tests: the calls stopTesting stops and onTestProgress hears. */
export const isTest = (op: keyof KernelOps): boolean => op === "stress_test" || op === "heat_test";

/** The least time between two progress messages of one stage (ms): a bar needs no more, and each costs a message. */
export const PROGRESS_EVERY_MS = 100;

/** The engine's progress callback (its last argument to slice_stl and print_file_stl): fraction 0 to 1, stage, done of total. */
export type ProgressCallback = (fraction: number, stage: SliceStage, done: number, total: number) => void;

/**
 * Call `id`'s progress callback: the engine's reports to the client as KernelProgress messages, a stage's at most every
 * PROGRESS_EVERY_MS (each new stage, and the end, at once). The worker is busy in the call, but messages still go.
 */
export function progressPoster(id: number, post: (message: KernelProgress) => void, now: () => number): ProgressCallback {
  let last = -Infinity;
  let stage: SliceStage | null = null;
  return (fraction, newStage, done, total) => {
    const t = now();
    if (newStage === stage && fraction < 1 && t - last < PROGRESS_EVERY_MS) return;
    last = t;
    stage = newStage;
    post({ id, progress: { fraction, stage: newStage, done, total } });
  };
}


/**
 * Whether a kernel call stopped the WebAssembly itself (a trap: running out
 * of memory, or an internal fault) rather than refusing its input. After a
 * trap the module's memory is left part way through the call, and every
 * later call can fail the same way, even a 10 mm box (Ben's phone project,
 * 2026-10-28: every item red at once). Such a kernel is replaced, never
 * asked again.
 */
export const isTrap = (e: unknown): boolean => typeof WebAssembly !== "undefined" && e instanceof WebAssembly.RuntimeError;

/** What the call that stopped the kernel answers (and every call still waiting on it): the app then starts a fresh kernel and builds again. */
/** What a call about a body the kernel no longer holds says (no internal number: nobody can act on one). */
/** The body number a Shell's history gives its inside walls and edges (the kernel's `ops::shell::INSIDE`, step 35h2c); never a body's handle (they start at 1). */
export const SHELL_INSIDE = 0;
export const UNKNOWN_BODY_WORDS = "That body is no longer there (it was removed, or the design was rebuilt). Reload the design and try again.";

export const KERNEL_RESTARTED = "The geometry kernel ran out of memory or stopped on an internal error, so it was started again.";

/**
 * What a call answers when it ran past its time limit (time-limit.ts: a
 * kernel stuck in a loop, or a worker the browser closed, which says nothing
 * at all), as a KernelError of kind "timed-out": the app then starts a fresh
 * kernel and builds again, this call's feature failed (step 35d3).
 */
export const KERNEL_TOOK_TOO_LONG = "This took the geometry kernel too long, so it was stopped and started again.";

/** What a slice answers when the user stopped it (stopSlicing): its kernel was let go, and nothing was made. */
export const KERNEL_SLICE_STOPPED = "The slice was stopped.";

/** What a stress test answers when the user stopped it (stopTesting): its kernel was let go, and nothing was worked out. */
export const KERNEL_TEST_STOPPED = "The test was stopped.";

/** What a boolean answers when the user stopped it (stopCalls, a Combine's Stop): its kernel was let go, and nothing was changed. */
export const KERNEL_BOOLEAN_STOPPED = "The Combine was stopped, so nothing was changed.";

/** What every other call sent to that kernel answers: it was never done, and the app builds again on the fresh kernel. */
export const KERNEL_STOPPED_FOR_ANOTHER = "The geometry kernel was started again, because a call before this one took too long.";

/**
 * What every call answers when the kernel's own file (the .wasm) didn't
 * download or compile, in the words the app uses for a worker that didn't
 * load, never the browser's ("Failed to fetch", a 404's text): app sweep
 * 2026-10-28, finding 7.
 */
export const KERNEL_NOT_DOWNLOADED = "The geometry kernel didn't start (its file didn't download). Reload the page to try again.";

/** A watch that fires this much later than it was due means the device slept or the page was frozen. */
const LATE_TIMER_MS = 1000;

const KINDS: readonly KernelErrorKind[] = ["invalid-input", "invalid-result", "non-manifold-result", "thin-result", "bad-request", "unknown-body", "too-many-bodies", "internal"];

/**
 * A failed kernel call: `message` to show the user, `kind` and `inputs` for
 * the app to decide by (never parse the message).
 */
export class KernelError extends Error {
  readonly kind: KernelErrorKind;
  readonly inputs: KernelInput[];
  /** Where a "non-manifold-result" would touch itself; empty for every other kind. */
  readonly touches: KernelTouch[];
  /** Where a "thin-result" would be too thin; empty for every other kind. */
  readonly thin: KernelThin[];
  constructor(failure: KernelFailure) {
    // Its name stays "Error", so String(e) reads as it always has.
    super(failure.message);
    this.kind = failure.kind;
    this.inputs = failure.inputs;
    this.touches = failure.touches ?? [];
    this.thin = failure.thin ?? [];
  }
}

const isPoint = (p: unknown): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number" && Number.isFinite(x));

/** The places of a "non-manifold-result" the kernel sent, each checked; any malformed place is left out. */
function touchesOf(value: unknown): KernelTouch[] {
  if (!Array.isArray(value)) return [];
  const out: KernelTouch[] = [];
  for (const t of value as { at?: unknown; from?: unknown; to?: unknown; point?: unknown }[]) {
    if (typeof t !== "object" || t === null) continue;
    if (t.at === "edge" && isPoint(t.from) && isPoint(t.to)) out.push({ at: "edge", from: [...t.from], to: [...t.to] });
    else if (t.at === "corner" && isPoint(t.point)) out.push({ at: "corner", point: [...t.point] });
  }
  return out;
}

/** The places of a "thin-result" the kernel sent, each checked; any malformed place is left out. */
function thinOf(value: unknown): KernelThin[] {
  if (!Array.isArray(value)) return [];
  const out: KernelThin[] = [];
  for (const t of value as { at?: unknown; from?: unknown; to?: unknown }[]) {
    if (typeof t !== "object" || t === null) continue;
    if ((t.at === "edge" || t.at === "gap") && isPoint(t.from) && isPoint(t.to)) out.push({ at: t.at, from: [...t.from], to: [...t.to] });
  }
  return out;
}

/**
 * Anything a kernel call threw, as plain data: the WASM kernel throws an
 * Error carrying `kind` and `inputs`; anything else (a crash, a worker bug)
 * is "internal" with no inputs.
 */
export function kernelFailure(e: unknown): KernelFailure {
  const message = e instanceof Error ? e.message : String(e);
  const fields = (typeof e === "object" && e !== null ? e : {}) as { kind?: unknown; inputs?: unknown; touches?: unknown; thin?: unknown };
  const kind = KINDS.includes(fields.kind as KernelErrorKind) ? (fields.kind as KernelErrorKind) : "internal";
  const inputs = kind !== "internal" && Array.isArray(fields.inputs) ? (fields.inputs as KernelInput[]) : [];
  if (kind === "non-manifold-result") return { kind, inputs, message, touches: touchesOf(fields.touches) };
  if (kind === "thin-result") return { kind, inputs, message, thin: thinOf(fields.thin) };
  return { kind, inputs, message };
}

/** Anything that answers kernel calls: the worker client in the app, the WASM module directly in tests. */
export interface KernelCalls {
  call<K extends keyof KernelOps>(op: K, ...args: KernelOps[K]["args"]): Promise<KernelOps[K]["result"]>;
  /**
   * Calls `listener` each time the kernel was replaced by a fresh one (the
   * old one trapped): every body it kept is gone, its handles mean nothing
   * now, and what is shown is built again. Returns the way to stop listening.
   * The app's client has it; a kernel that is never replaced (tests) may not.
   */
  onRestart?(listener: () => void): () => void;
  /**
   * Calls `listener` as each call is answered, before its answer is handed on, with how long the worker spent on it
   * (Design's build times). Never sent anywhere. Returns the way to stop listening. The app's client has it.
   */
  onTimed?(listener: (call: TimedCall) => void): () => void;
  /**
   * Calls `listener` when the kernel's files didn't download: its worker
   * script or its .wasm (a failing network, or a new build deployed since
   * this page loaded, whose old files are gone). Every call fails until
   * `retry` starts a kernel that does download. Returns the way to stop.
   */
  onMissing?(listener: () => void): () => void;
  /** Starts a fresh kernel in place of one that is missing or gone (the listeners of onRestart hear of it); does nothing to one that works. */
  retry?(): void;
  /**
   * Calls `listener` as a slice (slice_stl, print_file_stl) reports how far it has got (SliceProgress). Returns the way
   * to stop listening. The app's client has it; a kernel without a worker (tests) may not, and an engine from before
   * progress reports never calls it.
   */
  onProgress?(listener: (progress: SliceProgress) => void): () => void;
  /**
   * Stops every slice sent and not yet answered (slice_stl, print_file_stl), as the Slice dialog's Cancel and Close do:
   * a kernel can't be asked to stop mid-call, so it is let go and a fresh one started, as for a call past its time
   * limit. The slices fail with KERNEL_SLICE_STOPPED, every other call waiting with KERNEL_RESTARTED, and the listeners
   * of onRestart hear of it (the design is built again at once, instead of waiting behind the slice: slicer hunt
   * 2026-11-04, ui 3). True if a slice was stopped; with none waiting, the kernel is kept. The app's client has it.
   */
  stopSlicing?(): boolean;
  /**
   * Calls `listener` with true once a call has been out (sent and not yet answered) LONG_CALL_MS, and with false when no
   * such call is left (long-calls.ts): the app's views draw quiet frames meanwhile, so the kernel's worker gets the
   * computer (old computers, 16 Dec 2026). Returns the way to stop listening. The app's client has it.
   */
  onLong?(listener: (on: boolean) => void): () => void;
  /** Calls `listener` as a TestLab test (stress_test or heat_test) starts each stage. Returns the way to stop listening. The app's client has it. */
  onTestProgress?(listener: (stage: TestStage) => void): () => void;
  /**
   * Stops every TestLab test (stress or heat) sent and not yet answered, as TestLab's Cancel does, the way stopSlicing stops a slice:
   * the kernel is let go and a fresh one started. The tests fail with KERNEL_TEST_STOPPED, every other call waiting
   * with KERNEL_RESTARTED, and the listeners of onRestart hear of it. True if a test was stopped. The app's client has it.
   */
  stopTesting?(): boolean;
  /**
   * Stops every call sent and not yet answered, as Combine's Stop does (a join of many bodies kept the kernel busy for
   * minutes: Ben's robot arm, 2026-12-11), the way stopSlicing stops a slice: the kernel is let go and a fresh one
   * started. A boolean fails with KERNEL_BOOLEAN_STOPPED, every other call with KERNEL_RESTARTED, and the listeners of
   * onRestart hear of it (the design is built again). True if a call was stopped; with none waiting, the kernel is
   * kept. The app's client has it.
   */
  stopCalls?(): boolean;
  /**
   * The demo tour's early stress test (2026-12-11): starts the stress test `test` on `body` now, before anyone asks for
   * it, and keeps its answer for the next stress_test that sends the very same test (every value the same) on a body
   * made by the very same kernel calls with the very same values (body-contents.ts), on a kernel of the same version:
   * that call is given the kept answer, the kernel's own, once, instead of working it out again; any other is sent as
   * always. While it works, its stages are heard by no one; a stress_test that matches it then waits on it as its own,
   * hearing the stage it is at and the rest. Starting one drops the one before. True once its answer is kept; false when
   * it couldn't start (a body this client didn't follow), was refused or stopped, or another took its place. The app's
   * client has it.
   *
   * With `aside` (2026-12-12: an old computer took 46 s and more on step 12), `body` is a body of `aside`, a helper
   * client on a worker of its own, and the test is worked out there, so this client's kernel stays free meanwhile; the
   * match is the same, by the body's whole recipe (every call and value, written alike in any client) and the version
   * of the kernel that answered. Dropping it, or TestLab's Cancel once a Run waits on it, lets the helper go for good
   * (`close`), never this client's kernel.
   */
  startTestEarly?(body: BodyHandle, test: StressTest, aside?: KernelClient): Promise<boolean>;
  /**
   * Drops the early test: its answer, if it has one, is let go; if it still works and no stress_test waits on it, it is
   * stopped as stopTesting stops a test (the kernel is let go and the design built again). One a stress_test waits on is
   * that call's own now, and only stopTesting stops it. The app's client has it.
   */
  dropEarlyTest?(): void;
  /** The stage the early test is at while it works and no stress_test waits on it (null before its first stage, or with none working): the demo tour says it. */
  earlyTestStage?(): TestStage | null;
}

export class KernelClient implements KernelCalls {
  private progressListeners = new Set<(progress: SliceProgress) => void>();
  /** The calls out a while (long-calls.ts), heard by onLong. */
  private longCalls = new LongCalls();
  private testListeners = new Set<(stage: TestStage) => void>();
  private worker!: Worker;
  private nextId = 1;
  /** The calls sent and not yet answered, in the order sent, which is the order the worker answers them; each with its size (time-limit.ts). */
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; units: number; op: keyof KernelOps; args: readonly unknown[] }>();
  private timedListeners = new Set<(call: TimedCall) => void>();
  /** Set once the worker is gone (its error event): every call fails with it. */
  private failed: KernelError | null = null;
  private restartListeners = new Set<() => void>();
  /** What each live handle's body is made of (body-contents.ts), for the early test's match. */
  private contents = new BodyContents();
  /**
   * The early test (startTestEarly): the body's recipe and its content number in the contents of the client it works
   * on (`on`: this one, or the helper), what it was asked, on which kernel version, its call, its answer once in, the
   * stage it is at, and the helper it works on.
   */
  private early: { on: KernelClient; content: number; recipe: string; test: string; version: string; id: number; answer: Promise<StressTestResult>; done: StressTestResult | null; stage: TestStage | null; joined: boolean; aside: KernelClient | null } | null = null;
  /** An early test on a helper that a Run waits on, until its answer is in: TestLab's Cancel stops it there. */
  private asideRun: KernelClient | null = null;
  /** Counts the early tests asked for: the last one asked wins. */
  private earlyTicket = 0;
  /** Each worker's kernel version, asked once (the early test's key). */
  private versions = new WeakMap<Worker, Promise<string>>();
  private missingListeners = new Set<() => void>();
  /** This worker's files didn't download (told once per worker). */
  private missing = false;
  /**
   * The handles this client gave out, each to the worker whose kernel holds
   * the body and that kernel's own number for it. A fresh kernel numbers its
   * bodies from 1 again, so the app never sees a kernel's numbers: a handle
   * from a kernel that was replaced must never reach the new one, where the
   * same number is another body (real-use hunt E1, 2026-10-28: an old
   * preview's free removed a body the healed design held). Handles count
   * on across kernels and are never reused.
   */
  private bodies = new Map<BodyHandle, { worker: Worker; body: BodyHandle }>();
  private nextBody = 1;
  /** Handles whose kernel was replaced: their bodies are gone, so freeing one is done at once (once), and nothing else is asked of them. */
  private retired = new Set<BodyHandle>();
  /** Each live handle's size, for the time limits of the calls that read it (time-limit.ts). */
  private sizes = new Map<BodyHandle, BodySize>();
  /**
   * Step 35d3 (blind spots B2b before it): each call has a time limit from
   * its size and this device's calibration (time-limit.ts), and a call past
   * it is failed alone (KERNEL_TOOK_TOO_LONG) and its kernel let go, as a
   * trapped one is. The worker does one call at a time, in the order sent,
   * so the call timed is the oldest waiting, from when the one before it was
   * answered (or from when it was sent, if none waited): how long the calls
   * take together never counts, and a call sent while the time runs never
   * puts it back. The download and calibration before the worker's `ready`
   * are never timed (a slow phone network).
   */
  private readonly floorMs: number;
  private unitMs = DEFAULT_UNIT_MS;
  private started = false;
  private watch: ReturnType<typeof setTimeout> | null = null;
  /** The id of the call being timed. */
  private timed: number | null = null;
  /** When the watch is due (Date.now), to see a timer that fired late. */
  private dueAt = 0;
  /** The page was hidden or frozen while the call was timed: the worker may have had no CPU time. */
  private sawHidden = false;

  /** `floorMs`: the shortest limit (LIMIT_FLOOR_MS; the browser checks shorten it). */
  constructor(options: { floorMs?: number } = {}) {
    this.floorMs = options.floorMs ?? LIMIT_FLOOR_MS;
    // A phone that backgrounds the tab, or a laptop that sleeps, stops the
    // worker as well as the page: that time must not count against a call.
    const doc = (globalThis as { document?: { hidden?: boolean; addEventListener?(type: string, fn: () => void): void } }).document;
    if (doc?.addEventListener) {
      doc.addEventListener("visibilitychange", () => {
        if (doc.hidden) this.sawHidden = true;
      });
      doc.addEventListener("freeze", () => (this.sawHidden = true));
    }
    this.start();
  }

  /** Times the oldest call waiting on a started kernel, from now if it wasn't timed already; stops when none waits. */
  private watchHead() {
    const head = this.started ? this.pending.entries().next().value : undefined;
    if (head && head[0] === this.timed) return;
    if (this.watch !== null) clearTimeout(this.watch);
    this.watch = null;
    this.timed = null;
    if (!head) return;
    const [id, call] = head;
    this.timed = id;
    this.sawHidden = false;
    this.arm(id, limitMs(call.units, this.unitMs, this.floorMs));
  }

  /**
   * Sets the watch for `ms`. When it fires, a page that was hidden or frozen
   * meanwhile (or a timer more than a second late: the device slept) tells
   * nothing about the kernel, whose worker got no CPU time either, so the call
   * is given its whole limit again from now instead of the healthy kernel being
   * let go. A kernel that is really stuck is still caught: the first time the
   * limit passes with the page awake and on time.
   */
  private arm(id: number, ms: number) {
    this.dueAt = Date.now() + ms;
    this.watch = setTimeout(() => {
      this.watch = null;
      const late = Date.now() - this.dueAt;
      const doc = (globalThis as { document?: { hidden?: boolean } }).document;
      if (this.sawHidden || doc?.hidden || late > LATE_TIMER_MS) {
        this.sawHidden = false;
        return this.arm(id, ms);
      }
      this.restart(KERNEL_STOPPED_FOR_ANOTHER, id);
    }, ms);
  }

  private start() {
    const worker = new Worker(new URL("./kernel.worker.ts", import.meta.url), { type: "module" });
    this.worker = worker;
    this.started = false;
    this.watchHead();
    worker.onmessage = (event: MessageEvent<KernelResponse | KernelReady | KernelProgress | KernelTestProgress>) => {
      if (worker !== this.worker) return; // a kernel already replaced
      if ("testStage" in event.data) {
        // The early test's stages, while no one waits on it, are only noted: a Run that joins it hears the last one.
        if (this.early !== null && this.early.id === event.data.id) return void (this.early.stage = event.data.testStage);
        if (this.pending.has(event.data.id)) for (const listener of this.testListeners) listener(event.data.testStage);
        return;
      }
      if ("progress" in event.data) {
        // Only for a call still waiting (a late one, after its answer, says nothing).
        if (this.pending.has(event.data.id)) for (const listener of this.progressListeners) listener(event.data.progress);
        return;
      }
      if ("ready" in event.data) {
        const unitMs = event.data.unitMs;
        this.unitMs = typeof unitMs === "number" && Number.isFinite(unitMs) && unitMs > 0 ? unitMs : DEFAULT_UNIT_MS;
        this.started = true;
        return this.watchHead();
      }
      const reply = event.data;
      if (!reply.ok && reply.stopped) return this.restart();
      if (!reply.ok && reply.missing) this.lost();
      const p = this.pending.get(reply.id);
      if (!p) return;
      this.pending.delete(reply.id);
      this.watchHead();
      if (typeof reply.ms === "number" && Number.isFinite(reply.ms) && reply.ms >= 0) this.told({ op: p.op, args: p.args, ms: reply.ms });
      if (reply.ok) p.resolve(reply.value);
      else p.reject(new KernelError(reply.error));
    };
    // The worker answers every call, a failing one too (kernel.worker.ts), so
    // an error event means its script didn't load or threw while it started:
    // the worker is gone. Every call waiting and every later one fails with
    // the same words, never waits for an answer that can't come, and the
    // event is taken as handled (the app says it, not the browser's console).
    // A kernel that had started and then crashes (an uncaught error in the
    // middle of a call) is started again instead, as a trapped one is: a
    // fresh one works (B2b), and one that fails as it starts never loops.
    worker.onerror = (event) => {
      event.preventDefault();
      if (worker !== this.worker) return;
      if (this.started && event.message) return this.restart();
      const why = event.message ? "stopped unexpectedly" : "didn't start (its worker didn't load)";
      this.failed = new KernelError({ kind: "internal", inputs: [], message: `The geometry kernel ${why}. Reload the page to try again.` });
      this.pending.forEach((p) => p.reject(this.failed!));
      this.pending.clear();
      this.watchHead();
      if (!event.message) this.lost();
    };
  }

  /**
   * A call trapped (or the started kernel crashed, or call `slow` ran past
   * its time limit: `message` then KERNEL_STOPPED_FOR_ANOTHER): that kernel
   * is let go and a fresh one started. Every call sent to the old kernel
   * fails with `message` (none of them can be trusted, and the old kernel
   * never answers again), except `slow`, which fails alone with
   * KERNEL_TOOK_TOO_LONG ("timed-out"); then the listeners hear of it, so
   * the bodies the old one kept are forgotten and the design is built again
   * on the new one.
   */
  private restart(message = KERNEL_RESTARTED, slow?: number, stopping?: { calls: (op: keyof KernelOps) => boolean; words: string }) {
    this.worker.terminate();
    const stopped = new KernelError({ kind: "internal", inputs: [], message });
    const tooLong = new KernelError({ kind: "timed-out", inputs: [], message: KERNEL_TOOK_TOO_LONG });
    const asked = stopping && new KernelError({ kind: "internal", inputs: [], message: stopping.words });
    const waiting = [...this.pending];
    this.pending.clear();
    this.retire();
    this.start();
    waiting.forEach(([id, p]) => p.reject(id === slow ? tooLong : asked && stopping.calls(p.op) ? asked : stopped));
    this.restartListeners.forEach((listener) => listener());
  }

  stopSlicing(): boolean {
    if (this.failed || ![...this.pending.values()].some((p) => isSlice(p.op))) return false;
    this.restart(KERNEL_RESTARTED, undefined, { calls: isSlice, words: KERNEL_SLICE_STOPPED });
    return true;
  }

  stopTesting(): boolean {
    // A Run waiting on the early test's helper: the helper is let go, this kernel and its bodies kept.
    const aside = this.asideRun;
    this.asideRun = null;
    aside?.close(KERNEL_TEST_STOPPED);
    if (this.failed || ![...this.pending.values()].some((p) => isTest(p.op))) return aside !== null;
    this.restart(KERNEL_RESTARTED, undefined, { calls: isTest, words: KERNEL_TEST_STOPPED });
    return true;
  }

  stopCalls(): boolean {
    if (this.failed || this.pending.size === 0) return false;
    this.restart(KERNEL_RESTARTED, undefined, { calls: (op) => op === "body_boolean", words: KERNEL_BOOLEAN_STOPPED });
    return true;
  }

  /**
   * Lets this client's kernel go for good (the demo tour's helper, once its one test is done or dropped): its worker
   * is stopped and no fresh one started, and every call waiting, and every later one, fails with `words`. Closing
   * again changes nothing.
   */
  close(words: string = KERNEL_RESTARTED): void {
    if (this.failed) return;
    this.worker.terminate();
    this.failed = new KernelError({ kind: "internal", inputs: [], message: words });
    const waiting = [...this.pending.values()];
    this.pending.clear();
    this.watchHead();
    waiting.forEach((p) => p.reject(this.failed!));
  }

  /** The kernel's files didn't download: the listeners hear of it once for this worker. */
  private lost() {
    if (this.missing) return;
    this.missing = true;
    this.missingListeners.forEach((listener) => listener());
  }

  retry(): void {
    if (!this.missing && !this.failed) return;
    this.worker.terminate();
    const waiting = [...this.pending.values()];
    this.pending.clear();
    this.failed = null;
    this.missing = false;
    this.retire();
    this.start();
    // A missing kernel answers every call at once, so none is normally left waiting; one that is fails as before.
    waiting.forEach((p) => p.reject(new KernelError({ kind: "internal", inputs: [], message: KERNEL_NOT_DOWNLOADED })));
    this.restartListeners.forEach((listener) => listener());
  }

  /** The kernel is being replaced: every handle it held now names a body that is gone. */
  private retire() {
    for (const handle of this.bodies.keys()) this.retired.add(handle), this.contents.forget(handle);
    this.bodies.clear();
    this.sizes.clear();
  }

  onMissing(listener: () => void): () => void {
    this.missingListeners.add(listener);
    return () => void this.missingListeners.delete(listener);
  }

  onRestart(listener: () => void): () => void {
    this.restartListeners.add(listener);
    return () => void this.restartListeners.delete(listener);
  }

  onTimed(listener: (call: TimedCall) => void): () => void {
    this.timedListeners.add(listener);
    return () => void this.timedListeners.delete(listener);
  }

  /** Tells the build-time listeners of one answered call; one that throws never stops the answer. */
  private told(call: TimedCall) {
    for (const listener of this.timedListeners) {
      try {
        listener(call);
      } catch {
        // build times are only shown, never needed: the call's answer goes on
      }
    }
  }

  onTestProgress(listener: (stage: TestStage) => void): () => void {
    this.testListeners.add(listener);
    return () => void this.testListeners.delete(listener);
  }

  onProgress(listener: (progress: SliceProgress) => void): () => void {
    this.progressListeners.add(listener);
    return () => void this.progressListeners.delete(listener);
  }

  call<K extends keyof KernelOps>(op: K, ...args: KernelOps[K]["args"]): Promise<KernelOps[K]["result"]> {
    const answered = this.longCalls.start(); // out LONG_CALL_MS, the views go quiet until it is answered (long-calls.ts)
    const out =
      op === "stress_test" && this.early !== null
        ? (this.earlyOr(...(args as KernelOps["stress_test"]["args"])) as Promise<KernelOps[K]["result"]>)
        : this.callNow(op, ...args);
    return out.then(
      (value) => (answered(), value),
      (e: unknown) => {
        answered();
        throw e;
      },
    );
  }

  onLong(listener: (on: boolean) => void): () => void {
    return this.longCalls.listen(listener);
  }

  /**
   * stress_test with the early test kept: its answer (once in) or its call (still working), when `test` is the very
   * same and `body` is made the very same way on a kernel of the same version; else the test is sent as always.
   */
  private async earlyOr(body: BodyHandle, test: StressTest): Promise<StressTestResult> {
    const early = this.early!;
    const sent = () => this.callNow("stress_test", body, test);
    if (exactWords(test) !== early.test || this.contents.recipeOf(body) !== early.recipe) return sent();
    // The same kernel: this worker's version, asked of it.
    let same = false;
    try {
      same = (await this.versionNow()) === early.version;
    } catch {
      // a kernel that can't say its version matches nothing
    }
    if (this.early !== early || !same) return sent();
    this.early = null; // used once
    early.joined = true;
    early.on.contents.release(early.content);
    if (early.done !== null) return early.done;
    if (early.stage !== null) for (const listener of this.testListeners) listener(early.stage);
    // On a helper its stages now reach this client's listeners (startTestEarly passes them on), and Cancel stops it
    // there until its answer is in (none on this client's own kernel: Cancel stops that as any test).
    const aside = early.aside;
    this.asideRun = aside;
    const done = () => {
      if (this.asideRun === aside) this.asideRun = null;
    };
    void early.answer.then(done, done);
    return early.answer;
  }

  /** This worker's kernel version, asked of it once. */
  private versionNow(): Promise<string> {
    const worker = this.worker;
    let version = this.versions.get(worker);
    if (version === undefined) {
      version = this.callNow("kernel_version");
      this.versions.set(worker, version);
      version.catch(() => this.versions.delete(worker)); // asked again next time
    }
    return version;
  }

  async startTestEarly(body: BodyHandle, test: StressTest, aside?: KernelClient): Promise<boolean> {
    this.dropEarlyTest();
    const ticket = ++this.earlyTicket;
    const on = aside ?? this;
    const recipe = on.contents.recipeOf(body);
    if (recipe === undefined || this.failed || on.failed) return false;
    const version = await on.versionNow().catch(() => null);
    if (version === null) return false;
    // Dropped, or another early test asked for, meanwhile: this one is not started (one freed meanwhile is refused as unknown).
    if (ticket !== this.earlyTicket) return false;
    // Held where it was made, so a rebuild of the same body there gets the same number (its recipe has a number while held).
    const content = on.contents.of(body)!;
    on.contents.keep(content);
    const id = on.nextId;
    const early = { on, content, recipe, test: exactWords(test), version, id, answer: null as unknown as Promise<StressTestResult>, done: null as StressTestResult | null, stage: null as TestStage | null, joined: false, aside: aside ?? null };
    // On a helper its stages come from the helper's own listeners: noted while no one waits, a waiting Run's once one does.
    const unhear = aside?.onTestProgress((stage) => {
      early.stage = stage;
      if (early.joined) for (const listener of this.testListeners) listener(stage);
    });
    early.answer = on.callNow("stress_test", body, test);
    this.early = early;
    try {
      early.done = await early.answer;
      return this.early === early || early.joined;
    } catch {
      // Refused, or stopped (the kernel let go: dropped already, or by a trap).
      if (this.early === early) this.dropEarlyTest();
      return false;
    } finally {
      unhear?.();
    }
  }

  earlyTestStage(): TestStage | null {
    return this.early !== null && this.early.done === null ? this.early.stage : null;
  }

  dropEarlyTest(): void {
    this.earlyTicket++; // one still asking the version is not started
    const early = this.early;
    if (early === null) return;
    this.early = null;
    early.on.contents.release(early.content);
    if (early.aside !== null) early.aside.close(KERNEL_TEST_STOPPED); // the helper is for this test alone
    else if (this.pending.has(early.id)) this.stopTesting(); // still working (an answer in is no longer waited on)
  }

  private callNow<K extends keyof KernelOps>(op: K, ...args: KernelOps[K]["args"]): Promise<KernelOps[K]["result"]> {
    if (this.failed) return Promise.reject(this.failed);
    const units = callUnits(op, args, (h) => this.sizes.get(h));
    if (op === "body_build") {
      const worker = this.worker;
      return this.send(op, args, units).then((body) => {
        const handle = this.nextBody++;
        // Built by a kernel replaced while it was on its way: the body went with it.
        if (worker === this.worker) {
          this.bodies.set(handle, { worker, body: body as BodyHandle });
          this.sizes.set(handle, builtSize(args[0] as BodySpec));
          this.contents.made(handle, op, [], args);
        } else this.retired.add(handle);
        return handle as KernelOps[K]["result"];
      });
    }
    if (op === "body_move") return this.move(...(args as KernelOps["body_move"]["args"]), units) as Promise<KernelOps[K]["result"]>;
    if (op === "body_chamfer") return this.chamfer(...(args as KernelOps["body_chamfer"]["args"]), units) as Promise<KernelOps[K]["result"]>;
    if (op === "body_shell") return this.shell(...(args as KernelOps["body_shell"]["args"]), units) as Promise<KernelOps[K]["result"]>;
    if (op === "body_boolean") return this.boolean(...(args as KernelOps["body_boolean"]["args"]), units) as Promise<KernelOps[K]["result"]>;
    // Measure's picks name bodies by the app's handles: each sent as the kernel's number (35e2l2).
    if (op === "body_measure") {
      const picks = (args as KernelOps["body_measure"]["args"]).map((p) => (p === null ? null : { pick: p, held: this.bodies.get(p.body) }));
      const unknown = picks.find((p) => p !== null && !p.held);
      if (unknown) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
      return this.send(op, picks.map((p) => (p === null ? null : { ...p.pick, body: p.held!.body })) as KernelOps[K]["args"], units) as Promise<KernelOps[K]["result"]>;
    }
    // A solid cache names its bodies by the app's handles: each sent as the kernel's number (.spindle plan PR 5c).
    if (op === "body_brep_cache") {
      const [request] = args as KernelOps["body_brep_cache"]["args"];
      const held = request.bodies.map((b) => this.bodies.get(b.handle));
      if (held.some((h) => !h)) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
      const sent = { ...request, bodies: request.bodies.map((b, k) => ({ ...b, handle: held[k]!.body })) };
      return this.send(op, [sent] as KernelOps[K]["args"], units) as Promise<KernelOps[K]["result"]>;
    }
    // A construction's picks name bodies by the app's handles too: each sent as the kernel's number (step 59).
    if (op === "body_construct") {
      const [make] = args as KernelOps["body_construct"]["args"];
      const slots = Object.entries(make).filter(([key]) => key !== "kind") as [string, unknown][];
      const picks = slots.flatMap(([, g]) => (isPickGiven(g) ? [g.pick.body] : []));
      if (picks.some((h) => !this.bodies.has(h))) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
      const sent = Object.fromEntries(Object.entries(make).map(([key, g]) => [key, isPickGiven(g) ? { pick: { ...g.pick, body: this.bodies.get(g.pick.body)!.body } } : g]));
      return this.send(op, [sent] as KernelOps[K]["args"], units) as Promise<KernelOps[K]["result"]>;
    }
    if (op === "body_view" || op === "body_stl" || op === "body_step" || op === "body_free" || op === "body_hide" || op === "stress_test" || op === "heat_test") {
      const handle = args[0] as BodyHandle;
      const held = this.bodies.get(handle);
      if (!held) {
        // A body that went with its kernel is gone already: freeing it is done. Anything else asked of it is refused, in the kernel's words.
        if (op === "body_free" && this.retired.delete(handle)) return Promise.resolve() as Promise<KernelOps[K]["result"]>;
        return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
      }
      const sent = this.send(op, [held.body, ...args.slice(1)] as KernelOps[K]["args"], units);
      if (op === "body_free") void sent.then(() => this.bodies.get(handle) === held && this.bodies.delete(handle) && this.sizes.delete(handle) && this.contents.forget(handle), () => {});
      // A view counts the body's faces exactly, and says its box (the stress test's limit).
      if (op === "body_view")
        void sent.then(
          (view) => {
            const size = this.sizes.get(handle);
            const box = (view as Partial<BodyView>).bounds;
            const sides = box ? ([box[1][0] - box[0][0], box[1][1] - box[0][1], box[1][2] - box[0][2]] as const) : size?.sides;
            if (size && this.bodies.get(handle) === held) this.sizes.set(handle, { ...size, faces: (view as BodyView).faces, sides });
          },
          () => {},
        );
      return sent as Promise<KernelOps[K]["result"]>;
    }
    return this.send(op, args, units) as Promise<KernelOps[K]["result"]>;
  }

  /**
   * body_boolean with the app's handles: the inputs' kernel numbers sent,
   * the results given handles of their own (sized by their faces), and the
   * history's input bodies named by the app's handles again.
   */
  private boolean(target: BodyHandle, tools: BodyHandle[], op: BooleanOp, units: number): Promise<BooleanResult> {
    const inputs = [target, ...tools];
    const held = inputs.map((handle) => this.bodies.get(handle));
    const unknown = inputs.find((_, k) => !held[k]);
    if (unknown !== undefined) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
    const worker = this.worker;
    const app = new Map(held.map((h, k) => [h!.body, inputs[k]]));
    const call = "body_boolean";
    return this.send(call, [held[0]!.body, held.slice(1).map((h) => h!.body), op], units).then((reply) => this.keepResults(reply as BooleanResult, worker, app, { op: call, from: inputs, values: [op] }));
  }

  /**
   * body_shell with the app's handles (step 35h2c): the body's kernel number
   * sent, each piece given a handle of its own, sized by its faces, the
   * history named by the app's handles as a boolean's is; body
   * {@link SHELL_INSIDE} (the inside walls) stays as it is.
   */
  private shell(body: BodyHandle, open: number[], thickness: number, units: number): Promise<ShellResult> {
    const held = this.bodies.get(body);
    if (!held) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
    const worker = this.worker;
    const call = "body_shell";
    return this.send(call, [held.body, open, thickness], units).then((reply) => this.keepResults(reply as ShellResult, worker, new Map([[held.body, body]]), { op: call, from: [body], values: [open, thickness] }));
  }

  /**
   * A boolean's or a shell's answer with the app's handles: each result body
   * given a handle of its own (retired if the worker restarted meanwhile),
   * sized by its faces, and every history body the kernel numbered as one of
   * the inputs (`app`) named by that input's handle; any other number (a
   * shell's inside, 0) is left as it is.
   */
  private keepResults({ bodies, history }: BooleanResult, worker: Worker, app: Map<number, BodyHandle>, made: { op: string; from: BodyHandle[]; values: unknown[] }): BooleanResult {
    const handles = bodies.map((body, k) => {
      const handle = this.nextBody++;
      if (worker === this.worker) {
        this.bodies.set(handle, { worker, body });
        this.sizes.set(handle, facesSize(history[k].faces.length));
        this.contents.made(handle, made.op, made.from, made.values, k);
      } else this.retired.add(handle);
      return handle;
    });
    const named = (body: BodyHandle) => app.get(body) ?? body;
    return {
      bodies: handles,
      history: history.map(({ faces, also, edges }) => ({
        faces: faces.map((f) => ({ ...f, body: named(f.body) })),
        // A face merged from several input faces lying level (kernel 36c1): the others it lies on (SL #502: dropped before).
        ...(also !== undefined ? { also: also.map((list) => list.map((f) => ({ ...f, body: named(f.body) }))) } : {}),
        edges: edges.map((e) => ({ along: e.along.map((a) => ({ ...a, body: named(a.body) })), crossing: e.crossing.map(([p, q]) => [{ ...p, body: named(p.body) }, { ...q, body: named(q.body) }] as [typeof p, typeof q]) })),
      })),
    };
  }

  /**
   * body_move with the app's handles (35f1f2a): the input's kernel number
   * sent, the moved body given a handle of its own, sized as the input
   * (a move changes where a body is, never how many faces it has).
   */
  private move(body: BodyHandle, moves: Motion[], units: number): Promise<BodyHandle> {
    const held = this.bodies.get(body);
    if (!held) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
    const worker = this.worker;
    const size = this.sizes.get(body);
    const call = "body_move";
    return this.send(call, [held.body, moves], units).then((reply) => {
      const handle = this.nextBody++;
      if (worker === this.worker) {
        this.bodies.set(handle, { worker, body: reply as BodyHandle });
        if (size) this.sizes.set(handle, size);
        this.contents.made(handle, call, [body], [moves]);
      } else this.retired.add(handle);
      return handle;
    });
  }

  /**
   * body_chamfer with the app's handles (step 44a): the body's kernel number
   * sent, the chamfered body given a handle of its own, sized by its faces.
   */
  private chamfer(body: BodyHandle, edges: number[], size: ChamferSize, flip: boolean, units: number): Promise<ChamferResult> {
    const held = this.bodies.get(body);
    if (!held) return Promise.reject(new KernelError({ kind: "unknown-body", inputs: [], message: UNKNOWN_BODY_WORDS }));
    const worker = this.worker;
    const call = "body_chamfer";
    return this.send(call, [held.body, edges, size, flip], units).then((reply) => {
      const { body: kept, faces } = reply as ChamferResult;
      const handle = this.nextBody++;
      if (worker === this.worker) {
        this.bodies.set(handle, { worker, body: kept });
        this.sizes.set(handle, facesSize(faces.length));
        this.contents.made(handle, call, [body], [edges, size, flip]);
      } else this.retired.add(handle);
      return { body: handle, faces };
    });
  }

  private send<K extends keyof KernelOps>(op: K, args: KernelOps[K]["args"], units: number): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, units, op, args });
      this.watchHead();
      this.worker.postMessage({ id, op, args } as KernelRequest);
    });
  }
}

/** The calls a slice makes, which stopSlicing stops. */
const isSlice = (op: keyof KernelOps) => op === "slice_stl" || op === "print_file_stl";

/**
 * Wraps an async function so only the result of the most recent call is
 * used: replies to older calls that arrive late are dropped.
 */
export function latestOnly<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  let latest = 0;
  return async (...args: A): Promise<{ current: boolean; value: R }> => {
    const ticket = ++latest;
    const value = await fn(...args);
    return { current: ticket === latest, value };
  };
}

/** Whether a construction's slot is a pick on a body (`{ pick }`), not a value. */
function isPickGiven(g: unknown): g is Extract<ConstructGiven, { pick: unknown }> {
  return typeof g === "object" && g !== null && Object.hasOwn(g, "pick");
}
