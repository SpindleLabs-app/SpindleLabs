// The ?payments switch: while payments are in Stripe's test mode, the Supporter and Pro offers show only to someone
// testing them. `?payments` turns them on for this tab (remembered in sessionStorage, so it survives the trips to the
// sign-in page and Stripe, whose way back drops the address's switches); `?payments=off` forgets it. `?all` leaves it
// off on purpose: the public guided tour (?demo) turns `?all` on, and a visitor must never be shown a test payment.

export const PAYMENTS_SWITCH = "payments";
export const PAYMENTS_TAB_KEY = "spindlelabs.payments.on";

interface Tab {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** Whether the switch is on: the address has it, or this tab had it and the address doesn't say off. */
export function paymentsSwitch(search: string, tab?: Tab): boolean {
  const v = new URLSearchParams(search).get(PAYMENTS_SWITCH);
  try {
    if (v === "off") {
      tab?.removeItem(PAYMENTS_TAB_KEY);
      return false;
    }
    if (v !== null) {
      tab?.setItem(PAYMENTS_TAB_KEY, "1");
      return true;
    }
    return tab?.getItem(PAYMENTS_TAB_KEY) === "1";
  } catch {
    // Storage blocked: the switch then lasts only as long as the address has it.
    return v !== null && v !== "off";
  }
}

/** The same, read from this page. */
export function pagePaymentsSwitch(): boolean {
  let tab: Tab | undefined;
  try {
    tab = window.sessionStorage;
  } catch {
    tab = undefined;
  }
  return paymentsSwitch(location.search, tab);
}

/** Whether someone on the free plan is offered Supporter and Pro: in test mode only with the switch, live to everyone. */
export function offersShown(testMode: boolean, switched: boolean): boolean {
  return !testMode || switched;
}
