// The steps after 27 that have landed (step 30d): one list for everything
// written before its step exists and held until then, so turning a step on
// is one line. Today it holds the golden models waiting for a step
// (golden.ts `plan`: their project files must then exist) and the timeline
// session bots' waiting moves (timeline-session.ts `WAITING_MOVES`: the
// model and Design must then answer them). A step's thread adds its
// number here the day it lands.

/** 37, 38, 39 and 41b (12-26: the kernel the app ships builds their golden models): drills, balls, Extrude cuts, pipes. Extrude's session moves are not on yet: they wait for 39b. 35e2: Move (its session moves, add-move and set-move); 35 and 36: Combine, with faces lying on each other (35f1f, 11-06: the kernel the app ships answers both). */
export const LANDED: ReadonlySet<string> = new Set<string>(["35e2", "35", "36", "37", "38", "39", "41b"]);

/**
 * Steps whose session moves the timeline model answers before Design's
 * sessions draw them (35f1d2: Combine, which the model's own sessions run
 * from now on; Design's join it in LANDED once the kernel the app ships
 * merges faces lying in one plane, step 36c, as rule 4 and the model say).
 */
export const MODEL_KNOWS: ReadonlySet<string> = new Set<string>(["35e2", "35"]);
