// The landing page's one pick that needs the app (index.html #landing; the gate and the links are
// public/landing-init.js, which runs before this bundle loads): "Open the robot arm" puts the arm into the blank
// design through Insert ▾ > Example models > Robot arm, pressed as a person would, so it is Design's own one undo
// step (workspaces/design insert.ts). If the app can't offer it in time, the tour (?demo) is shown instead, so the
// pick never ends on nothing.

/** What landing-init.js leaves on the window. */
export interface LandingState {
  pending: string | null;
  on(): boolean;
}

/** Insert ▾ and its Robot arm item (workspaces/design insert.ts, samples.ts). */
export const INSERT_MENU = "#insert";
export const ROBOT_ARM_ITEM = "#insert-example-robot-arm";
/** How long the robot arm pick waits for the app's Insert ▾ before taking the tour instead. */
export const EXAMPLE_WAIT_MS = 60_000;

/** `selector` once it is on the page, shown and not off; null after `ms`. */
function ready(selector: string, ms: number): Promise<HTMLElement | null> {
  const end = performance.now() + ms;
  return new Promise((resolve) => {
    const look = () => {
      const el = document.querySelector<HTMLElement>(selector);
      if (el && el.getClientRects().length > 0 && !(el as HTMLButtonElement).disabled) return resolve(el);
      if (performance.now() > end) return resolve(null);
      setTimeout(look, 100);
    };
    look();
  });
}

/** The robot arm put in through Insert ▾; the tour if the app has no such item. */
export async function openRobotArm(go: (url: string) => void = (url) => location.assign(url)): Promise<"inserted" | "tour"> {
  const menu = await ready(INSERT_MENU, EXAMPLE_WAIT_MS);
  if (menu) {
    menu.click();
    const item = await ready(ROBOT_ARM_ITEM, 3000);
    if (item) {
      item.click();
      return "inserted";
    }
    menu.click(); // shut it again
  }
  go("./?demo");
  return "tour";
}

/** Takes a pick left waiting by the page, now or when the page closes. */
export function finishLandingPicks(state: LandingState | undefined = (window as { spindleLanding?: LandingState }).spindleLanding): void {
  if (!state) return;
  const take = () => {
    if (state.pending !== "example") return;
    state.pending = null;
    void openRobotArm();
  };
  if (!state.on()) take();
  else window.addEventListener("spindle-landing-closed", take);
}
