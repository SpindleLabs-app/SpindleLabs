// The paid plans' extras in this tab (@fission/core plan-gate.ts): locked for someone without a plan that has them, and
// open for someone whose signed pass (@fission/account pass.ts) says they have one, online or not. It only ever locks
// when there is a plan to buy (payments live, or a tester's ?payments) and this build holds the service's public keys:
// without the keys no pass could be checked, so someone who paid would be shut out. `?all` and `?demo` never lock: they
// show everything, and the public guided tour turns them on.

import { type PassKey, planPass, type PlanPassDeps } from "@fission/account";
import { setPlanGate } from "@fission/core";

/** How often an open tab looks again: whether the pass ran out, and whether the service should be asked (once a day). */
export const LOOK_MS = 60 * 60 * 1000;

/** Whether paid extras are locked in this tab for people without a plan. */
export const locksApply = (offers: boolean, keys: readonly PassKey[], preview: { all: boolean; demo?: boolean }): boolean => offers && keys.length > 0 && !preview.all && !preview.demo;

export interface PlanLocks {
  /** Looks at the pass kept here again and opens or locks to match (someone signed in or out, here or in another tab); asks the service when that is due. */
  look(): Promise<void>;
  /** The service just said which plan the person is on: a pass that doesn't match it (just paid, or just ended) is asked for again. */
  planSeen(hasExtras: boolean): Promise<void>;
  /** Signed out here: the pass goes and the extras lock at once. */
  forget(): void;
}

export interface PlanLocksDeps extends PlanPassDeps {
  /** `locksApply`: false means nothing is ever locked, and the service is never asked. */
  readonly locks: boolean;
  /** Opens the account window, where the plans are. */
  readonly show: () => void;
}

export function planLocks(deps: PlanLocksDeps): PlanLocks {
  const pass = planPass(deps);
  if (!deps.locks) return { look: async () => {}, planSeen: async () => {}, forget: () => pass.forget() };
  let paid = false;
  const set = (has: boolean) => {
    paid = has;
    setPlanGate({ locked: true, paid: has, show: deps.show });
  };
  // pass.ts reads what is kept again after checking a signature, so signing out meanwhile is seen here too.
  const read = async () => set((await pass.current()) !== null);
  let asking: Promise<void> | null = null;
  /** Asks the service, one request at a time; what it can't answer changes nothing (pass.ts). */
  const ask = () => (asking ??= pass.renew().then(read).finally(() => (asking = null)));
  return {
    async look() {
      await read();
      if (pass.due()) await ask();
    },
    async planSeen(hasExtras) {
      await read();
      if (hasExtras !== paid) await ask();
    },
    forget() {
      pass.forget();
      set(false);
    },
  };
}

/** Looks again every hour, and when the connection is back or the tab is shown again. */
export function keepLooking(locks: PlanLocks, page: Window = window): void {
  const look = () => void locks.look();
  page.setInterval(look, LOOK_MS);
  page.addEventListener("online", look);
  page.document.addEventListener("visibilitychange", () => {
    if (page.document.visibilityState === "visible") look();
  });
}
