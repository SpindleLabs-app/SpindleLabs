/**
 * Lighter frames while a slow computer moves the view.
 *
 * The scene fills the whole window, and without a graphics chip what a frame costs is its pixels, not its lights:
 * at 1280 x 800 in software drawing a frame took 37 ms, 35 without the room's light, 13 at 0.6 of the pixels each way.
 * So while the view moves and its frames come slowly, they are drawn with fewer pixels, and it is drawn whole again
 * STILL_MS after its last move. Fewer pixels are kept only where they prove to help, and the whole picture is timed again
 * now and then, sooner the less sure it is: a computer that was only busy for a moment is whole again within seconds,
 * and a screen that shows 30 frames a second gives up fewer pixels after a few frames.
 *
 * One of these serves every pane: the page's frame draws them all, so its time is theirs together.
 */

/** Moving frames slower than this on average are slow: under about 48 a second. */
export const SLOW_MS = 21;
/** How many moving frames are timed before anything changes; the slowest is left out, so one hiccup never counts. */
export const TIMED_FRAMES = 7;
/** Fewer pixels must bring a frame under this share of its time, or they aren't what is slow. */
export const HELPED = 0.85;
/** How long after the last move the view is drawn whole, ms: longer than a turning wheel's notches are apart. */
export const STILL_MS = 150;
/** How long the first finding stands before the whole picture is timed again, ms; WAIT_TIMES longer each time it comes out the same, up to LONGEST_MS. */
export const AGAIN_MS = 3000;
export const WAIT_TIMES = 5;
export const LONGEST_MS = 600_000;
/** A gap longer than this is the page having been away, not a frame. */
const AWAY_MS = 2000;

/** The pixels a light frame has, as a share of each side: 0.6 of a plain screen's, 0.4 where there are several to each. */
export const lightShare = (ratio: number): number => Math.min(0.9, Math.max(0.4, 0.6 / ratio));

export interface MovingFrame {
  /** The page frame's own time (requestAnimationFrame's): the same for every pane drawn in it. */
  time: number;
  /** The camera moves in this pane. */
  turned: boolean;
  /** Something is dragged in this pane with a button or finger down: light too, but not timed, as the page works at it. */
  dragged?: boolean;
  /** The design is rebuilding, so the page's time says nothing about drawing. */
  busy?: boolean;
  /** The page's pixel ratio. */
  ratio: number;
}

export class LightMoves {
  /** Moving frames are light. */
  private light = false;
  /** The whole picture's frame time, while light frames are timed against it. */
  private whole: number | null = null;
  private times: number[] = [];
  /** The last finding (did fewer pixels help?), and how long it stands. */
  private found: boolean | null = null;
  private wait = AGAIN_MS;
  private againAt = -Infinity;
  private movedAt = -Infinity;
  private ratio = 0;
  /** This page frame, and whether its time is to count: the camera moved in some pane, and none was busy. */
  private at = -Infinity;
  private turned = false;
  private busy = false;
  /** The next time is left out: the canvas was just made again at another size. */
  private skip = false;

  /** The share of each side's pixels to draw this pane's frame with. */
  frame({ time, turned, dragged = false, busy = false, ratio }: MovingFrame): number {
    if (ratio !== this.ratio) {
      this.ratio = ratio;
      this.found = null;
      this.wait = AGAIN_MS;
      this.againAt = -Infinity;
      this.look(false);
    }
    if (time !== this.at) {
      const took = time - this.at;
      if (this.turned && !this.busy && took > 0 && took < AWAY_MS) {
        if (this.skip) this.skip = false;
        else this.time(took, time);
      }
      this.at = time;
      this.turned = this.busy = false;
    }
    if ((turned || dragged) && time - this.movedAt >= STILL_MS) {
      this.skip = true; // a move's first frame may be waiting on whatever began it
      if (this.light && this.whole === null && time >= this.againAt) this.look(false); // whole again, to be timed
    }
    this.turned ||= turned;
    this.busy ||= busy;
    if (turned || dragged) this.movedAt = time;
    return this.light && time - this.movedAt < STILL_MS ? lightShare(this.ratio) : 1;
  }

  /** Starts timing light frames or whole ones. */
  private look(light: boolean) {
    this.light = light;
    this.whole = null;
    this.times = [];
    this.skip = true;
  }

  private time(took: number, now: number) {
    this.times.push(took);
    if (this.times.length < TIMED_FRAMES) return;
    const ms = (this.times.reduce((a, b) => a + b, 0) - Math.max(...this.times)) / (TIMED_FRAMES - 1);
    this.times = [];
    if (this.whole !== null) {
      const helped = ms <= HELPED * this.whole;
      this.wait = helped === this.found ? Math.min(LONGEST_MS, WAIT_TIMES * this.wait) : AGAIN_MS;
      this.found = helped;
      this.againAt = now + this.wait;
      this.look(helped);
    } else if (!this.light && ms > SLOW_MS && now >= this.againAt) {
      this.look(true);
      this.whole = ms;
    }
  }
}
