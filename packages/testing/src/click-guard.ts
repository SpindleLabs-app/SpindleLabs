// The click-count guard: no change may cost a person a click or a key on the jobs people do most, or put a button out
// of reach. Real browser walks (apps/fission/e2e/click-guard-expert.mjs and click-guard-jobs.mjs) count every press and
// key and look at the screen after each step; `judgeWalk` holds the counts to the limits here and `judgeFaults` the
// screen to the faults already known. The magic-moment journeys (magic.ts) also time their walks; these are only counted.
//
// A limit is the walk's own exact count, so one click or key more fails. A change that makes a job shorter lowers its limit
// in the same pull request; raising one is the owner's decision.

export interface Count {
  clicks: number;
  keys: number;
}

/** The screens the beginner jobs are walked at. `finger`: taps, not a mouse. */
export const SCREENS = {
  laptop: { width: 1366, height: 700, finger: false },
  phone: { width: 393, height: 760, finger: true },
  "small phone": { width: 320, height: 568, finger: true },
  // The phone with 300 px gone, as an open keyboard takes. The app shrinks its buttons on purpose at this height, so target sizes aren't judged.
  "phone, keyboard up": { width: 393, height: 460, finger: true },
} as const;
export type Screen = keyof typeof SCREENS;

/** The expert's cleanest routes at 1366 × 700 with every preview switch on, a new design tab and the saved STL included (the resize starts from the finished box and doesn't save). */
export const EXPERT_LIMITS: Record<string, Count> = {
  "name tag": { clicks: 6, keys: 23 },
  "bracket, four cuts": { clicks: 22, keys: 73 },
  "bracket, joined": { clicks: 14, keys: 52 },
  "box and lid": { clicks: 8, keys: 34 },
  "resize 60 to 70": { clicks: 5, keys: 3 },
};

/** A first visit on the plain address, by the buttons on screen, Start here's among them, to the saved STL. */
export const JOB_LIMITS: Record<string, Record<Screen, Count>> = {
  "name tag": {
    laptop: { clicks: 11, keys: 9 },
    phone: { clicks: 16, keys: 8 },
    "small phone": { clicks: 15, keys: 8 },
    "phone, keyboard up": { clicks: 15, keys: 8 },
  },
  "box with a lid": {
    laptop: { clicks: 27, keys: 32 },
    phone: { clicks: 41, keys: 28 },
    "small phone": { clicks: 41, keys: 28 },
    "phone, keyboard up": { clicks: 41, keys: 28 },
  },
  "shelf bracket": {
    laptop: { clicks: 22, keys: 22 },
    phone: { clicks: 33, keys: 20 },
    "small phone": { clicks: 33, keys: 20 },
    "phone, keyboard up": { clicks: 32, keys: 20 },
  },
  sign: {
    laptop: { clicks: 16, keys: 17 },
    phone: { clicks: 24, keys: 16 },
    "small phone": { clicks: 23, keys: 16 },
    "phone, keyboard up": { clicks: 24, keys: 16 },
  },
};

/**
 * What is wrong on screen today and known, by screen: "covered: A under B", "small: A" (under 44 px to a finger), "over
 * the shape: A". A fault not listed fails; one no longer seen is reported, to be struck off here.
 */
export const KNOWN_FAULTS: Record<Screen, string[]> = {
  laptop: ["over the shape: #start-path"],
  phone: [
    // Start here lies across the drawing, and over Undo and History while a sheet moves the view.
    "over the shape: #start-path",
    "covered: #history under #start-path",
    "covered: #undo under #start-path",
    // The typed size boxes land on the rows above the view, and are 32 px high.
    "covered: #browser-toggle under #typed-entry",
    "covered: #float-extrude under #typed-entry",
    "covered: #float-finish under #typed-entry",
    "covered: #properties-toggle under #typed-entry",
    "small: #typed-entry",
    // The header's 40 px menus, the timeline's 24 px arrows and the grid's tick box.
    "small: #menu-toggle",
    "small: #sketch-grid-snap",
    "small: #workspace-menu",
    "small: .timeline-marker-button",
  ],
  "small phone": [
    // Start here's ✕ lies on Undo: the tap closes the card and undoes nothing.
    "covered: #undo under #start-path",
    "over the shape: #start-path",
    "covered: #history under #start-path",
    "covered: .nav-button under #start-path",
    "covered: #browser-toggle under #typed-entry",
    "covered: #float-finish under #typed-entry",
    "covered: #properties-toggle under #typed-entry",
    "covered: #start-path under #typed-entry",
    "covered: .nav-button under #typed-entry",
    "small: #typed-entry",
    "small: #menu-toggle",
    "small: #sketch-grid-snap",
    "small: #workspace-menu",
    "small: .timeline-marker-button",
  ],
  "phone, keyboard up": [
    "over the shape: #start-path",
    "covered: #undo under #start-path",
    "covered: .nav-button under #start-path",
    "covered: .timeline-marker-button under #start-path",
  ],
};

export type Verdict = { ok: boolean; line: string };

/** A walk against its limit: over on clicks or keys fails, a count that is no count fails, under passes and says so. */
export function judgeWalk(name: string, got: Count, limit: Count | undefined): Verdict {
  const says = (c: Count) => `${c.clicks} clicks, ${c.keys} keys`;
  if (!limit) return { ok: false, line: `FAIL ${name}: no limit set (${says(got)})` };
  if (![got.clicks, got.keys].every((n) => Number.isInteger(n) && n >= 0) || got.clicks + got.keys === 0) return { ok: false, line: `FAIL ${name}: not counted (${says(got)})` };
  const over = [
    got.clicks > limit.clicks ? `${got.clicks - limit.clicks} more click(s)` : "",
    got.keys > limit.keys ? `${got.keys - limit.keys} more key(s)` : "",
  ].filter(Boolean);
  if (over.length > 0) return { ok: false, line: `FAIL ${name}: ${over.join(" and ")} (${says(got)}; limit ${says(limit)})` };
  const under = got.clicks < limit.clicks || got.keys < limit.keys;
  return { ok: true, line: `PASS ${name}: ${says(got)}${under ? `, under the limit of ${says(limit)}: lower it in click-guard.ts` : ""}` };
}

/** The faults seen on a screen (all its jobs together) against the known ones: `fresh` fail, `gone` can be struck off. */
export function judgeFaults(seen: Iterable<string>, known: readonly string[]): { fresh: string[]; gone: string[] } {
  const s = new Set(seen);
  return { fresh: [...s].filter((f) => !known.includes(f)).sort(), gone: known.filter((f) => !s.has(f)).sort() };
}
