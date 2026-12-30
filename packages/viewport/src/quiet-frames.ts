/**
 * Quiet frames (2026-12-12): while the design rebuilds, a view draws only the frames that show something new.
 *
 * Every frame of a big scene costs the page its time (the robot arm, 91 bodies: 66 ms a frame in software drawing),
 * and a rebuild after a kernel restart asks the kernel ~900 short questions one after another, each answer waiting
 * behind the frame being drawn: 48 s, where a reload, whose view is empty while it builds, took 3.4 s. While it
 * rebuilds the scene on show does not change until the rebuilt one is put in, so a frame is drawn only when the
 * camera or a glide moved, within POKE_MS of input on the view, or after a pause since the last frame was done
 * (`quietPause`: QUIET_FRAME_MS, longer after a slow frame; anything else that changes meanwhile, a highlight from
 * the Browser, shows within that). Not quiet, every frame
 * is drawn as before. Only when frames are drawn changes: never what they draw.
 */

/** The shortest pause a quiet view takes after a frame before drawing a still one: at most 4 a second. */
export const QUIET_FRAME_MS = 250;
/**
 * The pause after a frame is at least this many times as long as the frame took, so drawing keeps at most a
 * quarter of the page's time however slow it is: on CI's software drawing one robot-arm frame took longer than
 * QUIET_FRAME_MS, so a pause counted from the frame's start left none at all, and the rebuild after a restart
 * still ran past 180 s (merge queue 2026-12-12).
 */
export const QUIET_COST_TIMES = 3;
/** The longest pause, so even a view that takes seconds a frame shows a still change within about QUIET_LONGEST_MS. */
export const QUIET_LONGEST_MS = 4000;
/** How long after input on a quiet view (a press, a wheel turn, a key) every frame is drawn, so it answers at once. */
export const POKE_MS = 500;

export interface QuietFrame {
  /** The design is rebuilding (ViewportView.setQuiet). */
  quiet: boolean;
  /** This frame's time, ms (performance.now). */
  now: number;
  /** When this view's last frame was done (the first page frame after it), or -Infinity for never. */
  endedAt: number;
  /** How long that frame took (from drawing it to the next page frame), ms; 0 for never. */
  costMs: number;
  /** When there was last input on this view, or -Infinity for never. */
  pokedAt: number;
  /** The camera or a glide moved this frame. */
  moved: boolean;
}

/** The pause a quiet view takes after a frame that took `costMs`: QUIET_COST_TIMES of it, within QUIET_FRAME_MS and QUIET_LONGEST_MS. */
export function quietPause(costMs: number): number {
  return Math.min(QUIET_LONGEST_MS, Math.max(QUIET_FRAME_MS, QUIET_COST_TIMES * costMs));
}

/** Whether this frame is drawn. A clock that seems to have gone back (endedAt after now) draws, never freezes the view. */
export function quietFrame({ quiet, now, endedAt, costMs, pokedAt, moved }: QuietFrame): boolean {
  if (!quiet || moved) return true;
  if (now - pokedAt < POKE_MS) return true;
  return !resting(now, endedAt, costMs);
}

/** Whether the pause after the last frame (done at `endedAt`, having taken `costMs`) still runs; never on a clock gone back. */
export function resting(now: number, endedAt: number, costMs: number): boolean {
  const since = now - endedAt;
  return since >= 0 && since < quietPause(costMs);
}

/**
 * The largest change in a camera or canvas number that is not a move: relative to the number (and to 1 for numbers
 * below 1). The orbit controls put the camera back each frame from its angles, with differences of ~1e-14 mm and
 * ~1e-16 in the turn, which would count as a move every frame; a change of 1e-9 of the view shifts the picture by
 * a millionth of a pixel at 1,000 px.
 */
export const POSE_SLACK = 1e-9;

/** Whether two poses (ViewportView.pose: the camera's place, turn and lens and the canvas's size) draw the same picture. */
export function samePose(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => Math.abs(x - b[i]) <= POSE_SLACK * Math.max(1, Math.abs(x), Math.abs(b[i])));
}
