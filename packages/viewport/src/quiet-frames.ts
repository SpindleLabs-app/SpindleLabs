/**
 * Quiet frames (2026-12-12): while the design rebuilds, a view draws only the frames that show something new.
 *
 * Every frame of a big scene costs the page its time (the robot arm, 91 bodies: 66 ms a frame in software drawing),
 * and a rebuild after a kernel restart asks the kernel ~900 short questions one after another, each answer waiting
 * behind the frame being drawn: 48 s, where a reload, whose view is empty while it builds, took 3.4 s. While it
 * rebuilds the scene on show does not change until the rebuilt one is put in, so a frame is drawn only when the
 * camera or a glide moved, within POKE_MS of input on the view, or once QUIET_FRAME_MS has passed since the last
 * (anything else that changes meanwhile, a highlight from the Browser, shows within that). Not quiet, every frame
 * is drawn as before. Only when frames are drawn changes: never what they draw.
 */

/** The longest a quiet view goes without a frame: 4 a second. */
export const QUIET_FRAME_MS = 250;
/** How long after input on a quiet view (a press, a wheel turn, a key) every frame is drawn, so it answers at once. */
export const POKE_MS = 500;

export interface QuietFrame {
  /** The design is rebuilding (ViewportView.setQuiet). */
  quiet: boolean;
  /** This frame's time, ms (performance.now). */
  now: number;
  /** When this view last drew a frame, or -Infinity for never. */
  drawnAt: number;
  /** When there was last input on this view, or -Infinity for never. */
  pokedAt: number;
  /** The camera or a glide moved this frame. */
  moved: boolean;
}

/** Whether this frame is drawn. A clock that seems to have gone back (drawnAt after now) draws, never freezes the view. */
export function quietFrame({ quiet, now, drawnAt, pokedAt, moved }: QuietFrame): boolean {
  if (!quiet || moved) return true;
  if (now - pokedAt < POKE_MS) return true;
  const since = now - drawnAt;
  return !(since >= 0 && since < QUIET_FRAME_MS);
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
