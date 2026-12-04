// The worker's arrangement of a slice's arguments (kernel.worker.ts), kept apart so Node's tests can run it: a slice's
// progress callback follows its own arguments, filament included, so a call that left the later ones off is padded with
// `undefined` to its length first. A wrong count puts the callback in the filament's place (progress stops, and the
// engine gets a function where it wants a filament) or the filament in the callback's.

import type { KernelRequest } from "./kernel-client.ts";

/** How many arguments each slice has of its own (the progress callback comes after them). */
export const SLICE_ARGS: Partial<Record<KernelRequest["op"], number>> = { slice_stl: 8, print_file_stl: 10 };

/** `args` as the worker hands them on before the callbacks: a slice's padded to its own count, any other op's as they came. */
export function paddedArgs(op: KernelRequest["op"], args: readonly unknown[]): unknown[] {
  const own = SLICE_ARGS[op];
  return own === undefined ? [...args] : Array.from({ length: Math.max(own, args.length) }, (_, i) => args[i]);
}
