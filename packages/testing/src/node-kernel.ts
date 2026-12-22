// The WASM kernel in Node, for the journey tests: the same module the app
// runs in its Web Worker, answering the same KernelCalls interface, loaded
// directly instead of through a worker, from the committed kernel build
// (packages/core/src/kernel/wasm/).
// Node-only, like the tests, so the type check (browser types) skips it.

import { readFileSync } from "node:fs";
import { KernelError, kernelFailure, type KernelCalls, type KernelOps, type TestStage } from "@fission/core";
import { startKernel } from "../../core/src/kernel/handshake.ts";
import { entry } from "../../core/src/kernel/entry-points.ts";
import * as wasm from "../../core/src/kernel/wasm/fission_kernel.js";

let loaded: ReturnType<typeof wasm.initSync> | null = null;
/** The release's version (kernel.json), which kernel_version answers with, as the app's worker does. */
let releaseVersion = "";

/** Loads and starts the kernel once (with the app's key, kernel-key.ts); its WebAssembly exports, for memory readings. */
export function loadKernel(): ReturnType<typeof wasm.initSync> {
  if (!loaded) {
    const exports = wasm.initSync({ module: readFileSync(new URL("../../core/src/kernel/wasm/fission_kernel_bg.wasm", import.meta.url)) });
    const release = JSON.parse(readFileSync(new URL("../../core/src/kernel/wasm/kernel.json", import.meta.url), "utf8"));
    startKernel(entry.begin, release);
    releaseVersion = release.version;
    loaded = exports;
  }
  return loaded;
}

/** Every kernel call, run at once on this thread and throwing as the kernel throws; `told` hears a test's stages. */
export function nodeOps(told: (stage: TestStage) => void): { [K in keyof KernelOps]: (...a: KernelOps[K]["args"]) => KernelOps[K]["result"] } {
  loadKernel();
  return {
    kernel_version: () => (entry.kernel_version(), releaseVersion), // the release's version, as the app's worker answers (a TestLab test file keeps it)
    make_box: (w, d, h) => entry.make_box(w, d, h),
    make_cylinder: (r, h) => entry.make_cylinder(r, h),
    make_sphere: (r) => entry.make_sphere(r),
    make_extrude: (p, d) => entry.make_extrude(p, d),
    export_stl: (spec, name) => entry.export_stl(spec, name),
    check_solid: (stl) => entry.check_solid(stl),
    snap_to_grid: (x, y, s) => entry.snap_to_grid(x, y, s),
    place_freely: (x, y, pixel) => entry.place_freely(x, y, pixel),
    sketch_outline: (lines, circles, arcs) => entry.sketch_outline(lines, circles, arcs),
    sketch_regions: (lines, circles, arcs) => entry.sketch_regions(lines, circles, arcs),
    solve_sketch: (sketch) => entry.solve_sketch(sketch),
    body_build: (spec) => entry.body_build(spec),
    body_view: (body) => entry.body_view(body),
    body_stl: (body, name) => entry.body_stl(body, name),
    body_step: (body) => entry.body_step(body),
    body_free: (body) => entry.body_free(body),
    body_hide: (body) => entry.body_hide(body),
    body_boolean: (target, tools, op) => entry.body_boolean(target, tools, op),
    body_move: (body, moves) => entry.body_move(body, moves),
    body_chamfer: (body, edges, size, flip) => entry.body_chamfer(body, edges, size, flip),
    pattern_motions: (pattern) => entry.pattern_motions(pattern),
    body_shell: (body, open, thickness) => entry.body_shell(body, open, thickness),
    body_count: () => entry.body_count(),
    body_measure: (first, second) => entry.body_measure(first, second),
    body_construct: (make) => entry.body_construct(make),
    slice_stl: (stl, layerHeight, wallCount, infillPercent, supports, warmUp, betterGrip, filament) => entry.slice_stl(stl, layerHeight, wallCount, infillPercent, supports, warmUp, betterGrip, undefined, filament),
    print_file_stl: (stl, layerHeight, wallCount, infillPercent, supports, plate, nozzle, warmUp, betterGrip, filament) => entry.print_file_stl(stl, layerHeight, wallCount, infillPercent, supports, plate, nozzle, warmUp, betterGrip, undefined, filament),
    stress_test: (body, test) => entry.stress_test(body, test, told),
    heat_test: (body, test) => entry.heat_test(body, test, told),
    wasm_bytes: () => loaded!.memory.buffer.byteLength,
  };
}

export function nodeKernel(): KernelCalls {
  const testListeners = new Set<(stage: TestStage) => void>();
  const ops = nodeOps((stage) => testListeners.forEach((l) => l(stage)));
  return {
    // Async like the worker, and errors become KernelError rejections as
    // the app's client gives them (through the same plain-data form).
    call: (async (op: keyof KernelOps, ...args: unknown[]) => {
      try {
        return (ops[op] as (...a: unknown[]) => unknown)(...args);
      } catch (e) {
        throw new KernelError(kernelFailure(e));
      }
    }) as KernelCalls["call"],
    onTestProgress: (listener) => {
      testListeners.add(listener);
      return () => void testListeners.delete(listener);
    },
  };
}
