// The landing page's one pick that needs the app (index.html #landing; the gate and the links are
// public/landing-init.js, which runs before this bundle loads): "Open the robot arm" opens the arm as a project of
// its own, as Open does with a file, so a design kept here is never changed by it. The page stays up, saying the arm
// is opening (index.html #landing-opening, styles/landing-opening.css), until the arm is drawn: the design that was
// open behind the page is never seen on the way (Ben, 2026-12-11: ?welcome showed his last design for about five
// seconds, with the arm being added into it, before the arm appeared).

/** What landing-init.js leaves on the window. */
export interface LandingState {
  pending: string | null;
  /** Set once this file has started on the pick: the page's own fallback (landing-init.js) then leaves it be. */
  taken?: boolean;
  on(): boolean;
  close(): void;
}

/** How the app opens the arm (main.ts): its project file's text, then that text opened in place of the open project. */
export interface ArmOpener {
  /** The arm's project file (fetched once; asked again it is the same answer). */
  load(): Promise<string>;
  /** Opens it, settling once the arm is drawn. */
  open(text: string): Promise<void>;
  /** Says why it couldn't be opened, once the page has gone. */
  failed(why: string): void;
}

/** The robot arm's project file, the one Insert ▾ > Example models adds (workspaces/design samples.ts); one fetch. */
let armText: Promise<string> | null = null;
export function loadRobotArm(): Promise<string> {
  armText ??= import("../../../workspaces/design/src/samples/robot-arm.spindle?raw").then(
    (m) => m.default,
    (e: unknown) => {
      armText = null; // a fetch that failed (offline for a moment) is tried again on the next ask
      throw e;
    },
  );
  return armText;
}

/** What the opening card says it is doing (index.html #landing-opening-step). */
export const STEP_BUILDING = "Building its 91 bodies in your browser";

function say(words: string) {
  const step = document.getElementById("landing-opening-step");
  if (step) step.textContent = words;
}

/** Opens the arm: "opened", or the reason it couldn't be. */
export async function openRobotArm(opener: ArmOpener): Promise<"opened" | string> {
  try {
    const text = await opener.load();
    say(STEP_BUILDING);
    await opener.open(text);
    return "opened";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Takes the page's robot arm pick, now (picked before this bundle loaded) or when it is made; the page goes once the
 * arm is drawn, or once it couldn't be opened, with the reason said in the app. Pointing at the pick (or focusing
 * it) starts the file's fetch, so a press finds it there.
 */
export function finishLandingPicks(opener: ArmOpener, state: LandingState | undefined = (window as { spindleLanding?: LandingState }).spindleLanding): void {
  if (!state) return;
  const take = () => {
    if (state.pending !== "example") return;
    state.pending = null;
    state.taken = true;
    void openRobotArm(opener).then((how) => {
      state.close();
      if (how !== "opened") opener.failed(how);
    });
  };
  take();
  window.addEventListener("spindle-landing-opening", take);
  if (!state.on()) return;
  const early = (e: Event) => {
    if (!state.on()) return;
    if ((e.target as Element | null)?.closest?.("#landing a[data-landing=example]")) void opener.load().catch(() => {});
  };
  for (const type of ["pointerover", "focusin", "touchstart"]) document.addEventListener(type, early, { passive: true });
}
