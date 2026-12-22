// Runs the WASM kernel off the main thread. Every request is a message
// { id, op, args }; every reply is { id, ok: true, value } or { id, ok: false, error },
// the error as plain data (kind, inputs, message), since a thrown Error's own
// fields don't survive the trip between threads.
import init from "./wasm/fission_kernel.js";
import { entry as kernel } from "./entry-points.ts";
import release from "./wasm/kernel.json";
import { startKernel } from "./handshake.ts";
import { paddedArgs } from "./slice-args.ts";
import type { KernelTestProgress, ProgressCallback } from "./kernel-client.ts";
import { isTrap, KERNEL_NOT_DOWNLOADED, kernelFailure, progressPoster, type KernelReady, type KernelRequest, type KernelResponse } from "./kernel-client.ts";
import { calibrate } from "./time-limit.ts";
import type { BodyHandle, BodySpec, BooleanOp, Motion, BooleanResult, BuildPlate, ChamferResult, ChamferSize, ShellResult, ConstructMade, ConstructMake, Measured, MeasurePick, FilamentType, NozzleType, Outline, SketchArc, SketchCircle, SketchLine, SupportStyle, PatternSpec, StressStage, StressTest, HeatStage, HeatTest, TestStage } from "./kernel-types.ts";

// A .wasm that didn't download or compile fails every call with the app's
// words, not the browser's; a build that doesn't take the app's key keeps
// its own. Handled here once, so a failed start is never an uncaught error
// before the first call awaits it (app sweep 2026-10-28, finding 7). A
// download that fails is tried again twice, after half a second and two
// seconds, so a phone's network blinking never leaves the kernel out
// (blind spots B2); then the replies say `missing`, and the client tells
// the app (kernel-client.ts, onMissing). Each later try asks past the
// browser's cache: a failed answer kept there would answer every one.
let memory: WebAssembly.Memory | null = null;
let missing = false;
const DOWNLOAD_RETRIES_MS = [500, 2000];
async function download() {
  for (const [tries, wait] of [...DOWNLOAD_RETRIES_MS, null].entries()) {
    try {
      return await (tries === 0 ? init() : init({ module_or_path: fetch(new URL("./wasm/fission_kernel_bg.wasm", import.meta.url), { cache: "reload" }) }));
    } catch {
      if (wait === null) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  missing = true;
  throw new Error(KERNEL_NOT_DOWNLOADED);
}
const ready = download().then((exports) => {
  memory = exports.memory;
  return startKernel(kernel.begin, release);
});
ready.catch(() => {});
/**
 * Started: the calibration boolean timed (step 35d3, time-limit.ts), and
 * from now on the client times each call by it, never the download or the
 * calibration. A calibration that fails says none (the client takes its
 * default); a trap in it fails the first call, which replaces this kernel.
 */
ready.then(
  () => {
    let unitMs: number | undefined;
    try {
      unitMs = calibrate({ build: (spec) => kernel.body_build(spec), boolean: (t, tools, op) => kernel.body_boolean(t, tools, op), free: (b) => kernel.body_free(b), now: () => performance.now() });
    } catch {
      unitMs = undefined;
    }
    self.postMessage({ ready: true, ...(unitMs !== undefined && { unitMs }) } satisfies KernelReady);
  },
  () => {},
);

// The released engine's typings may not have the progress argument yet (an older build ignores it): called loosely.
const loose = (f: unknown) => f as (...args: unknown[]) => unknown;

const ops = {
  // The release's own version (kernel.json, written with the build by the kernel's Release workflow and checked
  // against it by CI), not the kernel crate's, which is never bumped from 0.1.0 (bug-reports #1, #2). The call
  // still goes to the kernel, so an answer still means the kernel is up.
  kernel_version: () => (kernel.kernel_version(), release.version),
  make_box: (w: number, d: number, h: number) => kernel.make_box(w, d, h),
  make_cylinder: (r: number, h: number) => kernel.make_cylinder(r, h),
  make_sphere: (r: number) => kernel.make_sphere(r),
  make_extrude: (profile: Outline, distance: number) => kernel.make_extrude(profile, distance),
  export_stl: (spec: BodySpec, name: string) => kernel.export_stl(spec, name),
  check_solid: (stl: Uint8Array<ArrayBuffer>) => kernel.check_solid(stl),
  snap_to_grid: (x: number, y: number, spacing: number) => kernel.snap_to_grid(x, y, spacing),
  place_freely: (x: number, y: number, pixel: number) => kernel.place_freely(x, y, pixel),
  sketch_outline: (lines: SketchLine[], circles: SketchCircle[], arcs: SketchArc[]) => kernel.sketch_outline(lines, circles, arcs),
  sketch_regions: (lines: SketchLine[], circles: SketchCircle[], arcs: SketchArc[]) => kernel.sketch_regions(lines, circles, arcs),
  solve_sketch: (sketch: string) => kernel.solve_sketch(sketch),
  body_build: (spec: BodySpec) => kernel.body_build(spec),
  body_view: (body: BodyHandle) => kernel.body_view(body),
  body_stl: (body: BodyHandle, name: string) => kernel.body_stl(body, name),
  body_step: (body: BodyHandle) => kernel.body_step(body),
  body_free: (body: BodyHandle) => kernel.body_free(body),
  body_hide: (body: BodyHandle) => kernel.body_hide(body),
  body_boolean: (target: BodyHandle, tools: BodyHandle[], op: BooleanOp): BooleanResult => kernel.body_boolean(target, tools, op),
  body_move: (body: BodyHandle, moves: Motion[]): BodyHandle => kernel.body_move(body, moves),
  body_chamfer: (body: BodyHandle, edges: number[], size: ChamferSize, flip: boolean): ChamferResult => kernel.body_chamfer(body, edges, size, flip),
  pattern_motions: (pattern: PatternSpec): Motion[] => kernel.pattern_motions(pattern),
  body_shell: (body: BodyHandle, open: number[], thickness: number): ShellResult => kernel.body_shell(body, open, thickness),
  body_measure: (first: MeasurePick, second: MeasurePick | null): Measured => kernel.body_measure(first, second),
  body_construct: (make: ConstructMake): ConstructMade => kernel.body_construct(make),
  body_count: () => kernel.body_count(),
  slice_stl: (stl: Uint8Array<ArrayBuffer>, layerHeight: number, wallCount: number, infillPercent: number, supports: SupportStyle, warmUp: boolean, betterGrip: boolean, filament?: FilamentType, told?: ProgressCallback) =>
    // The filament goes after the progress callback: an older module ignores it, and an app that sends none gets Generic PLA.
    loose(kernel.slice_stl)(stl, layerHeight, wallCount, infillPercent, supports, warmUp, betterGrip, told, filament),
  print_file_stl: (stl: Uint8Array<ArrayBuffer>, layerHeight: number, wallCount: number, infillPercent: number, supports: SupportStyle, plate: BuildPlate, nozzle: NozzleType, warmUp: boolean, betterGrip: boolean, filament?: FilamentType, told?: ProgressCallback) =>
    loose(kernel.print_file_stl)(stl, layerHeight, wallCount, infillPercent, supports, plate, nozzle, warmUp, betterGrip, told, filament),
  stress_test: (body: BodyHandle, test: StressTest, told?: (stage: StressStage) => void) => loose(kernel.stress_test)(body, test, told),
  heat_test: (body: BodyHandle, test: HeatTest, told?: (stage: HeatStage) => void) => loose(kernel.heat_test)(body, test, told),
  wasm_bytes: () => memory?.buffer.byteLength ?? 0,
} satisfies Record<KernelRequest["op"], (...args: never[]) => unknown>;

self.onmessage = async (event: MessageEvent<KernelRequest>) => {
  const { id, op, args } = event.data;
  let reply: KernelResponse;
  // Timed in here, so a call's build time leaves out its wait in the queue (Design's build times; never sent anywhere).
  let start = performance.now();
  try {
    await ready;
    start = performance.now(); // not the wait for the kernel to download and start
    const fn = ops[op] as (...a: unknown[]) => unknown;
    // A slice gets its progress callback after its own arguments (it reports while the call runs).
    const told =
      op === "slice_stl" || op === "print_file_stl"
        ? [progressPoster(id, (m) => self.postMessage(m), () => performance.now())]
        : op === "stress_test" || op === "heat_test"
          ? [(testStage: TestStage) => self.postMessage({ id, testStage } satisfies KernelTestProgress)]
          : [];
    // The callback follows the slice's own arguments, filament included, so a call that left the later ones off is padded to its length.
    const given = paddedArgs(op, args); // slice-args.ts
    reply = { id, ok: true, value: fn(...given, ...told) };
  } catch (e) {
    // A trap leaves this kernel unfit for another call: the client replaces this worker (kernel-client.ts, restart).
    // A kernel that never downloaded says so, so the client can tell the app (kernel-client.ts, onMissing).
    reply = isTrap(e) ? { id, ok: false, error: kernelFailure(e), stopped: true } : { id, ok: false, error: kernelFailure(e), ...(missing && { missing: true as const }) };
  }
  reply.ms = performance.now() - start;
  self.postMessage(reply);
};
