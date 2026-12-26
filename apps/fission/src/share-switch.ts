// The ?share switch for sharing links (community C2), kept apart from share.ts so the shell can read it without loading
// the account code. `?share` turns sharing links on for this tab (remembered in sessionStorage, so it survives the trip
// to the sign-in page and back); `?share=<id>` also opens that link. Off by default until the lawyer has checked the
// sharing terms.

import { previews } from "@fission/core";

export const SHARE_SWITCH = "share";
export const SHARE_TAB_KEY = "spindle.share.on";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface Tab {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** Whether sharing is on (the address has the switch, this tab had it, or `preview`: ?community or ?all) and the link the address names, if any. */
export function shareSwitch(search: string, tab?: Tab, preview = false): { on: boolean; id: string | null } {
  const p = new URLSearchParams(search);
  const here = p.has(SHARE_SWITCH);
  let remembered = false;
  try {
    if (here) tab?.setItem(SHARE_TAB_KEY, "1");
    else remembered = tab?.getItem(SHARE_TAB_KEY) === "1";
  } catch {
    // Storage blocked: the switch then lasts only as long as the address has it.
  }
  const v = p.get(SHARE_SWITCH) ?? "";
  return { on: here || remembered || preview, id: here && UUID.test(v) ? v : null };
}

/**
 * Whether the address was meant to name a link but doesn't: long enough to be one, so it was cut or changed on its way
 * (`?share=1` is only the switch). Such a page says so rather than nothing.
 */
export function brokenLink(search: string): boolean {
  const v = new URLSearchParams(search).get(SHARE_SWITCH) ?? "";
  return v.length >= 8 && !UUID.test(v);
}

/** `shareSwitch`, read from this page. */
export function pageShareSwitch(): { on: boolean; id: string | null } {
  let tab: Tab | undefined;
  try {
    tab = window.sessionStorage;
  } catch {
    tab = undefined;
  }
  // `?community` and `?all` turn it on too (@fission/core preview.ts; the server still keeps sharing to its testers).
  return shareSwitch(location.search, tab, previews().community);
}
