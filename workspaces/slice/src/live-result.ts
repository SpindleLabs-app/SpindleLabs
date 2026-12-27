// The live result (every change shows its end result): when a print setting changes, the
// panel slices again by itself after a short pause, so the layers, plastic, time, cost and supports hint always follow
// the settings on screen without pressing Slice. This file is only the timing, kept apart so it can be tested against a
// model: one slice at a time (a change while one runs waits for it, the engine is never stopped and restarted for a
// change), the newest settings win, and a result is shown only while it is still for the settings on screen.

/** How a run ended. */
export type LiveOutcome<R> = { ok: true; value: R } | { ok: false; error: unknown };

/** The timers the scheduler uses (the page's window's, or a test's fake clock). */
export interface LiveTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface LiveResultParts<R> {
  /** The pause after the last change before slicing, so typing or stepping through a list slices once. */
  delayMs: number;
  timers: LiveTimers;
  /** Slices for the settings named by `key`. */
  run(key: string): Promise<R>;
  /** Called only with the outcome of a run for the newest key asked for, once per request, and never after cancel() until the next request. */
  show(key: string, outcome: LiveOutcome<R>): void;
}

export interface LiveResult {
  /** The settings named by `key` are on screen now: slice for them after the pause, or after `delayMs` (0 as a page opens), or once the slice running ends. */
  request(key: string, delayMs?: number): void;
  /** Drops what was asked: no slice starts and no result is shown until the next request. A slice running is left to end. */
  cancel(): void;
  /** Whether a slice of ours is with the engine now. */
  running(): boolean;
  /** Whether a result is still owed for the newest request (waiting for the pause, or slicing). */
  pending(): boolean;
}

export function liveResult<R>(parts: LiveResultParts<R>): LiveResult {
  /** The newest settings asked for, or null once cancelled. */
  let wanted: string | null = null;
  let timer: unknown = null;
  let inFlight = false;
  const clearTimer = () => {
    if (timer !== null) parts.timers.clear(timer);
    timer = null;
  };
  const start = () => {
    timer = null;
    if (inFlight || wanted === null) return; // the run under way starts the next when it ends
    const key = wanted;
    inFlight = true;
    let promise: Promise<R>;
    try {
      promise = parts.run(key);
    } catch (error) {
      promise = Promise.reject(error);
    }
    const settle = (outcome: LiveOutcome<R>) => {
      inFlight = false;
      // Shown when it is for the settings on screen now, even if they were changed and changed back while it ran.
      if (wanted === key) {
        wanted = null; // answered
        clearTimer();
        parts.show(key, outcome);
      } else if (wanted !== null && timer === null) start(); // newer settings came while it ran and their pause is over
    };
    promise.then((value) => settle({ ok: true, value }), (error) => settle({ ok: false, error }));
  };
  return {
    request(key, delayMs = parts.delayMs) {
      wanted = key;
      clearTimer();
      timer = parts.timers.set(start, delayMs);
    },
    cancel() {
      wanted = null;
      clearTimer();
    },
    running: () => inFlight,
    pending: () => wanted !== null,
  };
}
