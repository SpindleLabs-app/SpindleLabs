// Long kernel calls (16 Dec 2026, speed on old computers): tells the views when a kernel call has been working a while,
// so they draw quiet frames meanwhile (viewport quiet-frames.ts: only what moves, input, or 4 a second at most).
//
// On an old computer the page's frames and the kernel's worker share two cores: while TestLab's stress test of the
// demo drone worked, the view drew 1,566 frames of a scene that did not change, and with software drawing those
// frames took more of the machine than the kernel (slow-PC bench: solve 52.5 s, 27.9 s with no frames drawn). A call
// counts once it has been out LONG_CALL_MS, so the many short calls of a rebuild, a drag's live preview or a pick
// never change how a view draws; nothing about what is drawn or what the kernel answers changes, only when frames are.

/** How long a kernel call has been out (sent and not yet answered) before it counts as long: views go quiet. */
export const LONG_CALL_MS = 300;

/** Timers, so a test can step its own clock. */
export interface LongCallTimers {
  set(run: () => void, ms: number): unknown;
  clear(timer: unknown): void;
}

const pageTimers: LongCallTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/**
 * Counts the calls out longer than LONG_CALL_MS and tells each listener true when the first becomes long and false
 * when the last long one is answered (never twice the same in a row).
 */
export class LongCalls {
  private long = 0;
  private listeners = new Set<(on: boolean) => void>();

  private readonly timers: LongCallTimers;
  private readonly ms: number;

  constructor(timers: LongCallTimers = pageTimers, ms = LONG_CALL_MS) {
    this.timers = timers;
    this.ms = ms;
  }

  /** Whether a call is long now. */
  get on(): boolean {
    return this.long > 0;
  }

  /** Calls `listener` as calls become long (true) and none is left (false). Returns the way to stop listening. */
  listen(listener: (on: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** A call is sent: gives back what to call once it is answered or failed (more than once does nothing). */
  start(): () => void {
    let long = false;
    const timer = this.timers.set(() => {
      long = true;
      if (this.long++ === 0) this.tell(true);
    }, this.ms);
    return () => {
      this.timers.clear(timer); // answered in time: never long
      if (!long) return; // answered in time, or answered twice (a failure after a stop): nothing to take back
      long = false;
      if (--this.long === 0) this.tell(false);
    };
  }

  private tell(on: boolean) {
    for (const listener of this.listeners) listener(on);
  }
}
