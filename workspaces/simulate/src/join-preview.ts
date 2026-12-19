// The Join chooser's live preview (Ben's live-preview rule, 16 Dec 2026): while bodies are ticked in Join bodies…, the
// view shows every body Design lists side by side, the ticked ones tinted the moment a tick changes, and in the
// background the very union Run makes (join.ts `withJoined`, the same call with the same bodies in the same order and
// the study as Join would store it) marks what joining does: faces that become one with another body's face, faces
// that go because the bodies meet there, and "these don't touch" when the union gives separate pieces. Run checks
// again on the part it tests, so the preview can never say something Run would not: both come from one call.

import type { JoinedBody } from "./study.ts";
import { listWords, type FaceFate } from "./join.ts";

/** The chooser while open: All ticked, and the bodies ticked by stable id. */
export interface JoinPick {
  all: boolean;
  ids: ReadonlySet<string>;
}

/**
 * The bodies a Join of `pick` tests, as Join stores them: in the order Design lists them (`testable`), the study's own
 * body (`own`, by stable id) moved first; null while fewer than two are ticked and All is not (Join is off then). Pure.
 */
export function joinPlan(own: string, testable: readonly JoinedBody[], pick: JoinPick): { bodies: JoinedBody[]; all: boolean } | null {
  const ticked = testable.filter((b) => pick.all || pick.ids.has(b.ref.id));
  const at = ticked.findIndex((b) => b.ref.id === own);
  const bodies = at > 0 ? [ticked[at], ...ticked.slice(0, at), ...ticked.slice(at + 1)] : ticked;
  if (bodies.length === 0 || (!pick.all && bodies.length < 2)) return null;
  return { bodies, all: pick.all };
}

/** sRGB, 0 to 1. */
type Colour = readonly [number, number, number];
/** A ticked body's faces before the union answers, and its faces the union keeps on their own: the view's blue. */
export const TICKED: Colour = [0.37, 0.62, 0.95];
/** Faces that become one with another body's face (lying level with it). */
export const MERGED: Colour = [0.96, 0.69, 0.2];
/** Faces that go: inside another body, or pressed against one where the bodies meet. */
export const DROPPED: Colour = [0.9, 0.3, 0.3];

/**
 * One colour (or null, the view's grey) per face of the bodies drawn side by side: `owner` the body (by place in
 * `shown`) each face is on, `shown` the bodies' stable ids in that order. A body not in `plan` is grey; one in it is
 * blue, or once `fates` (the union's answer, by body in `plan`'s order, then face) is in, each face in the colour of
 * its fate. A body whose fates don't number its faces here (Design rebuilt it between the two looks) stays plain blue:
 * never a mark on the wrong face. Pure.
 */
export function previewColours(owner: readonly number[], shown: readonly string[], plan: readonly string[] | null, fates: readonly (readonly FaceFate[])[] | null): (Colour | null)[] {
  const first = shown.map((_, k) => owner.indexOf(k));
  const count = shown.map((_, k) => owner.filter((o) => o === k).length);
  return owner.map((k, face) => {
    const at = plan === null ? -1 : plan.indexOf(shown[k]);
    if (at < 0) return null;
    const f = fates?.[at];
    if (!f || f.length !== count[k]) return TICKED;
    const fate = f[face - first[k]];
    return fate === "merged" ? MERGED : fate === "dropped" ? DROPPED : TICKED;
  });
}

/** How many faces of the join each fate has. Pure. */
export function fateCounts(fates: readonly (readonly FaceFate[])[]): Record<FaceFate, number> {
  const n = { kept: 0, merged: 0, dropped: 0 };
  for (const f of fates) for (const x of f) n[x]++;
  return n;
}

/** What the union said of the ticked bodies: one part, else why not; with the picks it would move or lose. */
export type PreviewAnswer = { fates: FaceFate[][]; lost: string[]; notes: string[] } | { refused: string };

/**
 * The preview's words under the ticks: what to wait for, what the colours mean, and any pick the join loses or widens,
 * exactly as Run would say it. `names`: the ticked bodies' names; `answer` null while the union is under way. Pure.
 */
export function previewWords(names: readonly string[], answer: PreviewAnswer | null): string[] {
  if (names.length < 2) return ["Tick another body to see the join."];
  if (answer === null) return [`Joining ${listWords(names)}…`];
  if ("refused" in answer) return [answer.refused];
  const n = fateCounts(answer.fates);
  const faces = (k: number) => `${k} face${k === 1 ? "" : "s"}`;
  const parts = [`${listWords(names)} make one part: blue faces stay as they are`];
  if (n.merged > 0) parts.push(`${faces(n.merged)} in orange ${n.merged === 1 ? "becomes" : "become"} one with another body's face`);
  if (n.dropped > 0) parts.push(`${faces(n.dropped)} in red ${n.dropped === 1 ? "goes" : "go"}, where the bodies meet`);
  const first = parts.length === 1 ? `${parts[0]}.` : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
  return [first, ...answer.lost, ...answer.notes];
}

/**
 * Runs `work` for the newest key only, one at a time (core's `latestOnly` drops late answers but lets every ask run;
 * here a quick run of ticks would pile unions up in the kernel): asked while one is under way, the newest ask waits
 * and the ones between are never run; an answer for a key no longer newest is never handed on. `work` turns its own
 * failures into answers; one that throws anyway is handed to `failed`, and the waiting ask still runs.
 */
export function newestOnly<K, R>(work: (key: K) => Promise<R>, done: (key: K, answer: R) => void, failed: (e: unknown) => void = () => {}): { ask: (key: K) => void; forget: () => void; busy: () => boolean } {
  let running = false;
  let newest: K | null = null;
  let waiting: K | null = null;
  const run = async (key: K) => {
    running = true;
    try {
      const answer = await work(key);
      if (newest === key) done(key, answer);
    } catch (e) {
      failed(e);
    } finally {
      running = false;
    }
    if (waiting !== null) {
      const next = waiting;
      waiting = null;
      void run(next);
    }
  };
  return {
    /** Asks for `key` (compared by identity: give the same object for the same ask). */
    ask(key) {
      if (newest === key) return;
      newest = key;
      if (running) waiting = key;
      else void run(key);
    },
    forget() {
      newest = null;
      waiting = null;
    },
    busy: () => running,
  };
}
