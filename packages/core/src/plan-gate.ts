// Whether the extras that come with a paid plan are open in this tab. Everything is open until something says
// otherwise: a build with no accounts, a test, and the app until payments are live. The app's account side is the
// only one that closes them (apps/fission/src/plan-pass.ts), and a workspace only asks. Nothing here knows about
// accounts, and nothing free ever asks.

export interface PlanGate {
  /** Whether paid extras are locked for people without a plan that has them. */
  readonly locked: boolean;
  /** Whether this person's plan has them. */
  readonly paid: boolean;
  /** Opens the app's page about the plans, when there is one to open. */
  readonly show?: () => void;
}

const OPEN: PlanGate = { locked: false, paid: false };
let gate: PlanGate = OPEN;
const listeners = new Set<() => void>();

/** Whether paid extras may be used now. */
export function paidOpen(): boolean {
  return !gate.locked || gate.paid;
}

/** Opens the app's page about the plans; undefined when the app has none to show. */
export const showPlans = (): (() => void) | undefined => gate.show;

/** Sets the gate (null: back to everything open). Listeners hear it only when what may be used changed. */
export function setPlanGate(next: PlanGate | null): void {
  const before = paidOpen();
  gate = next ?? OPEN;
  if (paidOpen() !== before) for (const l of [...listeners]) l();
}

/** Calls `listener` whenever paid extras open or close. Returns the way to stop listening. */
export function onPlanGate(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
