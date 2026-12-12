// The ?demo tour's steps (Ben, 2026-12-10): each step's words, the timeline item it shows up to and its camera view, and
// the pure rules the player (demo-tour.ts) moves the timeline's marker by. Kept apart from the player so the unit tests
// (e2e/demo-tour.test.mjs) read them in Node.

import type { Project, ViewName } from "@fission/core";

/** What a step does when it is shown, beyond moving the marker. */
export type StepAction = "none" | "six-arms" | "testlab" | "finish";

/** One step of the tour: its heading and caption, the last timeline item it shows (by name), and the camera's view. */
export interface DemoStep {
  title: string;
  caption: string;
  /** The timeline item the marker goes after (its name as the timeline shows it), "start" for none, "end" for all. */
  upto: string;
  view: ViewName;
  action: StepAction;
}

/** The tour, in order. Item names are packages/testing demo-drone.ts's DRONE_NAMES; test/demo-tour checks every one is in the shipped file. */
export const DEMO_STEPS: readonly DemoStep[] = [
  {
    title: "A racing drone frame",
    caption: "This frame was designed in SpindleLabs, in about twenty steps. Each step is kept in the timeline at the bottom, so the whole design can be replayed, or changed later. Press Next to watch it being built from nothing.",
    upto: "end",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "1. Sketch, then extrude",
    caption: "Every solid starts as a flat drawing. An octagon is sketched on the ground, then extruded: pulled up 5 mm into a solid plate. Each size is exact, down to a thousandth of a millimetre.",
    upto: "Centre plate",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "2. One arm",
    caption: "A long rectangle sketched along the diagonal becomes the first arm. Only one arm is drawn by hand. The other three come later, for free.",
    upto: "Arm",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "3. A motor pad, joined on",
    caption: "A 12-sided pad is extruded 8 mm tall at the end of the arm, and joined to it, so the arm and pad are one solid piece.",
    upto: "Motor pad",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "4. Cutting holes",
    caption: "Extrude can cut as well as add. A hexagon cut through the pad makes the hole the motor's shaft goes through.",
    upto: "Shaft hole",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "5. Saving weight",
    caption: "A diamond-shaped pocket is cut down the arm. Racing drones are all about weight: this takes material out where the arm doesn't need it.",
    upto: "Lightening pocket",
    view: "top",
    action: "none",
  },
  {
    title: "6. A pattern makes four",
    caption: "Here is the trick. A circular pattern copies the finished arm, pad, hole and pocket four times round the middle. Change the one arm and every copy follows.",
    upto: "Four arms",
    view: "top",
    action: "none",
  },
  {
    title: "7. One part",
    caption: "Combine joins the four arms and the plate into a single solid, so it prints and tests as one piece.",
    upto: "Join arms to plate",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "8. Battery strap slots",
    caption: "Two slots are cut through the plate for the strap that holds the battery down.",
    upto: "Back strap slot",
    view: "top",
    action: "none",
  },
  {
    title: "9. A canopy with chamfers",
    caption: "A box becomes the canopy that covers the electronics. Chamfer cuts its two long top edges at an angle, for a sleeker shape.",
    upto: "Canopy chamfer",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "10. Hollow it out, put it on",
    caption: "Shell hollows the canopy into a 1.6 mm thin cover, open underneath. A Move lifts it onto the plate. The frame is done.",
    upto: "end",
    view: "top-front-right",
    action: "none",
  },
  {
    title: "11. Change one number",
    caption: "This is what makes it parametric. The pattern's count goes from 4 to 6, and the whole frame rebuilds itself as a six-armed drone: every hole, pocket and pad, in a moment. Next puts it back with Undo.",
    upto: "end",
    view: "top",
    action: "six-arms",
  },
  {
    title: "12. Will it hold?",
    caption: "TestLab holds the frame by its battery straps and pulls up 4 N on one motor pad, a small racing motor at full power, in PETG plastic. The colours show the stress, red highest, and the bend is drawn exaggerated so you can see it. Worked out by the real solver, not an animation, so it takes a little while.",
    upto: "end",
    view: "top-front-right",
    action: "testlab",
  },
  {
    title: "Your turn",
    caption: "That's SpindleLabs: exact solids, a timeline you can change, and testing built in. Export this frame as an STL for a 3D printer, or start your own design.",
    upto: "end",
    view: "top-front-right",
    action: "finish",
  },
];

/** The timeline's items in order and where the marker stands (0: before the first, items.length: after the last), from Design's data. */
export function timelineOf(project: Pick<Project, "workspaces">): { ids: string[]; labels: string[]; marker: number } {
  const design = project.workspaces.design as { timeline?: { features?: { id: string; provenance?: { self?: { label?: string } } }[]; marker?: string } } | undefined;
  const features = design?.timeline?.features ?? [];
  const ids = features.map((f) => f.id);
  const labels = features.map((f) => f.provenance?.self?.label ?? f.id);
  const m = design?.timeline?.marker;
  const after = m === undefined || m === "start" ? -1 : ids.indexOf(m);
  // No marker, or one on no item: everything is built.
  const marker = m === "start" ? 0 : after < 0 ? ids.length : after + 1;
  return { ids, labels, marker };
}

/** The count at the start of the summary of the item named `label` ("6 of Arm round the Z axis" → 6); null with no such item or number. */
export function patternCountOf(project: Pick<Project, "workspaces">, label: string): number | null {
  const design = project.workspaces.design as { timeline?: { features?: { intent?: { summary?: string }; provenance?: { self?: { label?: string } } }[] } } | undefined;
  const item = (design?.timeline?.features ?? []).find((f) => f.provenance?.self?.label === label);
  const n = /^(\d+) /.exec(item?.intent?.summary ?? "");
  return n ? Number(n[1]) : null;
}

/** Where step `step` puts the marker in a timeline with these item names; throws for a name it doesn't have. */
export function placeOf(step: Pick<DemoStep, "upto">, labels: readonly string[]): number {
  if (step.upto === "start") return 0;
  if (step.upto === "end") return labels.length;
  const at = labels.indexOf(step.upto);
  if (at < 0) throw new Error(`the demo's timeline has no item called ${step.upto}`);
  return at + 1;
}

/** The playback button that takes the marker from `marker` toward `target` of `count` items; null when it is there. */
export function buttonToward(marker: number, target: number, count: number): "start" | "back" | "forward" | "end" | null {
  if (marker === target) return null;
  if (target === 0) return "start";
  if (target === count) return "end";
  // Far back (more than the target from the start): to the start, then forward, as a person would.
  if (target < marker && marker - target > target) return "start";
  return marker < target ? "forward" : "back";
}

/** The card's count line for step `at`: the welcome and the end by name, the numbered steps between as "Step n of N". */
export function countWords(at: number): string {
  const last = DEMO_STEPS.length - 1;
  if (at <= 0) return "Tour";
  if (at >= last) return "The end";
  return `Step ${at} of ${last - 1}`;
}

/** Step 12's words while TestLab opens. */
export const TEST_OPENING = "Opening TestLab…";
/** Step 12's words once the result is in: what to look at, and what next. */
export const TEST_DONE = "Done. Red is where the stress is highest, near the held straps, and the bend is drawn bigger than it really is so you can see it. The result card says whether it holds. Press Next to finish.";

/** Step 12's words while the test runs: TestLab's own stage ("Solving…") and the whole seconds so far. */
export function testWaitWords(stage: string, seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const what = stage === "" ? "Starting…" : stage;
  return `Running the stress test: ${what} ${s} s so far.`;
}

/**
 * Whether this computer can spare a helper kernel for the early test (Ben's grandad, 2026-12-12: an old computer took
 * 46 s and more on step 12): a second worker, with a kernel and the test's mesh of its own, so at least two cores, and
 * at least 2 GB of memory where the browser says (Chrome's deviceMemory, rounded down; others don't say).
 */
export function helperFits(nav: { hardwareConcurrency?: number; deviceMemory?: number } = navigator): boolean {
  const cores = nav.hardwareConcurrency ?? 1;
  const memory = nav.deviceMemory;
  return cores >= 2 && (memory === undefined || memory >= 2);
}
