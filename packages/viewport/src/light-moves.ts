/**
 * Lighter frames while a slow computer moves the view.
 *
 * The scene fills the whole window, and without a graphics chip what a frame costs is its pixels, not its lights:
 * at 1280 x 800 in software drawing a frame took 37 ms, 35 without the room's light, 13 at 0.6 of the pixels each way.
 * So while the view moves and its frames come slower than SLOW_MS, they are drawn with fewer pixels, and the first frame
 * after it stops has them all again. A computer that keeps up is never changed. Where fewer pixels don't help (a screen
 * that shows 30 frames a second, a page busy with something else) the full picture comes straight back.
 */

/** A frame slower than this while moving is slow: under about 42 a second. */
export const SLOW_MS = 24;
/** What a slow view aims for: 60 a second. */
export const AIM_MS = 1000 / 60;
/** How many moving frames are timed before anything changes; their middle one counts, so one hiccup never does. */
export const TIMED_FRAMES = 7;
/** Fewer pixels must bring a frame under this share of its time, or they aren't what is slow. */
export const HELPED = 0.85;
/** How long after the last move the full picture is drawn, ms. */
export const STILL_MS = 100;
/** How long a choice stands before the full picture is timed again, ms: a computer is often only busy for a while. */
export const AGAIN_MS = 60_000;
/** The same after fewer pixels didn't help, ms. */
export const NO_HELP_MS = 600_000;
/** A gap longer than this is the page having been away, not a frame. */
const AWAY_MS = 2000;

/** The fewest pixels a moving frame has, as a share of each side: 0.6 of the page's own pixels, 0.4 on a screen with several to each. */
export const fewest = (ratio: number): number => Math.min(0.9, Math.max(0.4, 0.6 / ratio));

const middle = (times: readonly number[]): number => [...times].sort((a, b) => a - b)[times.length >> 1];

export class LightMoves {
  /** The share of each side's pixels a moving frame has. */
  private share = 1;
  /** The share before the last step down and the frame time there, while that step is still being timed. */
  private trial: { from: number; ms: number } | null = null;
  private times: number[] = [];
  private againAt = Infinity;
  private noTryUntil = -Infinity;
  private movedAt = -Infinity;
  private lastAt = -Infinity;
  private lastMoving = false;
  private ratio = 0;

  /** The share of each side's pixels to draw this frame with. `now` in ms, `moving` whether the view moves in it, `ratio` the page's pixel ratio. */
  frame(now: number, moving: boolean, ratio: number): number {
    if (ratio !== this.ratio) {
      Object.assign(this, { ratio, share: 1, trial: null, times: [], againAt: Infinity, noTryUntil: -Infinity, lastMoving: false });
    }
    const took = now - this.lastAt;
    const timed = moving && this.lastMoving && took > 0 && took < AWAY_MS;
    if (moving && !this.lastMoving && now - this.movedAt > STILL_MS && now >= this.againAt) this.set(1); // a new move, a while on
    this.lastAt = now;
    this.lastMoving = moving;
    if (moving) this.movedAt = now;
    if (timed) this.time(took, now);
    return now - this.movedAt < STILL_MS ? this.share : 1;
  }

  private set(share: number) {
    this.share = share;
    this.trial = null;
    this.times = [];
    this.againAt = Infinity;
  }

  private time(took: number, now: number) {
    this.times.push(took);
    if (this.times.length < TIMED_FRAMES) return;
    const ms = middle(this.times);
    this.times = [];
    if (this.trial) {
      const { from, ms: before } = this.trial;
      this.trial = null;
      if (ms > HELPED * before) {
        this.set(from);
        this.noTryUntil = now + NO_HELP_MS;
        if (from < 1) this.againAt = now + AGAIN_MS;
        return;
      }
    }
    const least = fewest(this.ratio);
    if (ms <= SLOW_MS || this.share <= least || now < this.noTryUntil) return;
    // A frame's cost goes with its pixels, the share squared.
    const share = Math.max(least, Math.min(0.9 * this.share, this.share * Math.sqrt(AIM_MS / ms)));
    const from = this.share;
    this.set(share);
    this.trial = { from, ms };
    this.againAt = now + AGAIN_MS;
  }
}
