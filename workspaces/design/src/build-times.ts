// Build times (Ben, 2026-12-11): how long each timeline item took to build, shown quietly on its Browser row and in
// its timeline card. Local only: never saved in the file, never sent anywhere, and nothing here changes what is built.
//
// What one item's time is: the kernel's own time on every call made for it (timed inside the worker, so time waiting
// in the queue behind other calls is left out), plus the app's own work on it (the rebuild loop's time on the item
// that the kernel was not busy for). The rebuild asks the kernel for many bodies and outlines ahead, all at once
// (rebuild.ts `bodiesAtOnce`, `outlinesAtOnce`), so a call is put down to the item that asked for it (`owns`), not to
// whichever item the loop was waiting on when its answer came; any other call answered while the loop is on an item
// is that item's own. An item whose bodies came out of the cache unchanged (no kernel call, the same handles) keeps
// the time it took when it was last really built, so an edit to one item never makes the rest read "<1 ms".

import type { TimedCall } from "@fission/core";
import type { TimelineBuild } from "./rebuild.ts";

/** One item's time from one rebuild: milliseconds in all, of them the kernel's, and how many kernel calls were its own. */
export interface ItemMeasure {
  ms: number;
  kernel: number;
  calls: number;
}

/**
 * Times one rebuild (rebuild.ts `buildTimeline`). `now` is the page's clock in milliseconds (performance.now in the
 * app; a hand-wound one in the tests). Never throws and never waits: it only adds numbers up.
 */
export class ItemTiming {
  /** The calls asked ahead, by their first argument (the very spec or curves list sent), and the item each is for. */
  private readonly owners = new Map<object, string>();
  private readonly measured = new Map<string, ItemMeasure>();
  /** The item the rebuild loop is on, when it started on it, and the kernel's time on calls answered since. */
  private on: string | null = null;
  private since = 0;
  private busy = 0;
  private readonly now: () => number;
  constructor(now: () => number) {
    this.now = now;
  }

  /** The kernel call made with first argument `arg` is for `item` (asked ahead of the loop). */
  owns(arg: unknown, item: string): void {
    if (arg !== null && typeof arg === "object") this.owners.set(arg, item);
  }

  /** A call was answered (KernelCalls.onTimed). */
  heard(call: TimedCall): void {
    const first = call.args[0];
    const owner = first !== null && typeof first === "object" ? this.owners.get(first) : undefined;
    if (owner !== undefined) this.owners.delete(first as object);
    // The kernel was busy on it while the loop waited, whoever it was for: not the app's own work.
    if (this.on !== null) this.busy += call.ms;
    const item = owner ?? this.on;
    if (item === null) return; // after the loop (freeing what no item holds): nobody's
    const m = this.entry(item);
    m.ms += call.ms;
    m.kernel += call.ms;
    m.calls += 1;
  }

  /** The loop starts on `item`. */
  enter(item: string): void {
    this.leave();
    this.entry(item);
    this.on = item;
    this.since = this.now();
    this.busy = 0;
  }

  /** The loop is done with the item it was on: its own work is the time the kernel was not busy. */
  leave(): void {
    if (this.on === null) return;
    const app = this.now() - this.since - this.busy;
    if (app > 0) this.entry(this.on).ms += app;
    this.on = null;
  }

  /** Each item the loop was on (and any item a call was asked for), with its time. */
  times(): ReadonlyMap<string, ItemMeasure> {
    return this.measured;
  }

  private entry(item: string): ItemMeasure {
    let m = this.measured.get(item);
    if (m === undefined) {
      m = { ms: 0, kernel: 0, calls: 0 };
      this.measured.set(item, m);
    }
    return m;
  }
}

/** One item's shown time and the bodies it was measured with (`BuildTimes`). */
interface Kept {
  ms: number;
  handles: string;
}

/**
 * The open design's build times, by item id: the last rebuild's, except that an item that rebuild took unchanged from
 * the cache keeps the time it took when it was really built. Held by the workspace for the page's life.
 */
export class BuildTimes {
  private kept = new Map<string, Kept>();

  /**
   * Takes rebuild `build`'s times. Items not built (rolled back, suppressed) and items that took too long (their row
   * says so already) have none; an item gone from the timeline is forgotten.
   */
  record(build: Pick<TimelineBuild, "order" | "results" | "bodies">, measured: ReadonlyMap<string, ItemMeasure>): void {
    const next = new Map<string, Kept>();
    const handles = handlesByItem(build);
    for (const id of build.order) {
      const r = build.results[id];
      if (r === undefined || r.status === "rolled-back" || r.status === "suppressed") continue;
      if (r.status === "failed" && r.cause === "timed-out") continue;
      const m = measured.get(id);
      if (m === undefined) continue;
      const own = handles.get(id) ?? "";
      const before = this.kept.get(id);
      if (m.calls === 0 && before !== undefined && own !== "" && before.handles === own) next.set(id, before);
      else next.set(id, { ms: m.ms, handles: own });
    }
    this.kept = next;
  }

  /** Item `id`'s time in milliseconds, or undefined when it has none. */
  ms(id: string): number | undefined {
    return this.kept.get(id)?.ms;
  }

  /** Forgets every time (a kernel restart: the handles mean nothing now). */
  clear(): void {
    this.kept.clear();
  }
}

/** Each item's body handles in the build, sorted and joined, so the same bodies give the same words. */
function handlesByItem(build: Pick<TimelineBuild, "bodies">): Map<string, string> {
  const by = new Map<string, number[]>();
  for (const b of Object.values(build.bodies)) {
    const list = by.get(b.feature) ?? [];
    list.push(b.handle as unknown as number);
    by.set(b.feature, list);
  }
  return new Map([...by].map(([id, list]) => [id, list.sort((a, b) => a - b).join(",")]));
}

/** From this time on a build time is said in seconds, and marked slow (Ben: highlight anything over about a second). */
export const SLOW_MS = 999.5;

/** Whether a build time is slow: shown as 1.0 s or more. */
export const isSlow = (ms: number): boolean => ms >= SLOW_MS;

/**
 * A build time in words, rounded as a person reads it: "<1 ms", "12 ms", "1.4 s", "23 s", "2 min 5 s".
 * Milliseconds below a second, then seconds to one place below ten, then whole seconds, then minutes.
 */
export function buildTimeWords(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 0.5) return "<1 ms";
  if (ms < SLOW_MS) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 9.95) return `${s.toFixed(1)} s`;
  if (s < 59.5) return `${Math.round(s)} s`;
  const whole = Math.round(s);
  const min = Math.floor(whole / 60);
  const rest = whole % 60;
  return rest === 0 ? `${min} min` : `${min} min ${rest} s`;
}

/** The words a screen reader and a tooltip get: "Built in 12 ms". */
export const builtInWords = (ms: number): string => `Built in ${buildTimeWords(ms)}`;
