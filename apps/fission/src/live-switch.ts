// The ?live switch for live design (docs/progress/live.md), kept apart from live.ts so the shell can read it without
// loading the account code. `?live` turns live design on for this tab (remembered in sessionStorage, so it survives
// reloads and the trip to the sign-in page and back); `?all` always turns it on (Ben, 2026-12-10). A join link is
// `<page>?live#live=<token>`: the token sits in the fragment so it never reaches a server's logs, and is moved into the
// tab's storage at once (taken out of the address), so it survives the sign-in page, which comes back without a fragment.
// The server still keeps live design to its testers list: typing the switch only shows the way in.

import { previews } from "@fission/core";

export const LIVE_SWITCH = "live";
export const LIVE_TAB_KEY = "spindle.live.on";
/** The token of the session this tab is in (or was sent to join), until it ends or is left. */
export const LIVE_TOKEN_KEY = "spindle.live.token";
const TOKEN = /^[0-9a-f]{64}$/;

export interface Tab {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** The token a join link carries in its fragment (`#live=<64 hex>`), or null. */
export function tokenIn(hash: string): string | null {
  const m = /^#live=([0-9a-f]{64})$/.exec(hash);
  return m ? m[1] : null;
}

/**
 * Whether live design is on (the address has the switch, this tab had it, or `all`), and the session token to join: the
 * address's (which is then remembered for the tab) or the one this tab remembered. `fresh` is true when the token came
 * in this address (a link just opened), false when it was remembered (a reload, or back from signing in).
 */
export function liveSwitch(search: string, hash: string, tab: Tab | null, all = false): { on: boolean; token: string | null; fresh: boolean } {
  const here = new URLSearchParams(search).has(LIVE_SWITCH);
  const linked = tokenIn(hash);
  let remembered = false;
  let kept: string | null = null;
  try {
    if (here || linked) tab?.setItem(LIVE_TAB_KEY, "1");
    else remembered = tab?.getItem(LIVE_TAB_KEY) === "1";
    if (linked) tab?.setItem(LIVE_TOKEN_KEY, linked);
    else {
      const t = tab?.getItem(LIVE_TOKEN_KEY) ?? null;
      kept = t !== null && TOKEN.test(t) ? t : null;
    }
  } catch {
    // Storage blocked: the switch and the token last only as long as the address has them.
  }
  const on = here || linked !== null || remembered || all;
  if (!on) return { on: false, token: null, fresh: false };
  return { on, token: linked ?? kept, fresh: linked !== null };
}

/** Forgets the tab's session token (the session ended, or was left); the switch stays on. */
export function forgetToken(tab: Tab | null): void {
  try {
    tab?.removeItem(LIVE_TOKEN_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** The session token this tab keeps, or null. */
export function keptToken(tab: Tab | null): string | null {
  try {
    const t = tab?.getItem(LIVE_TOKEN_KEY) ?? null;
    return t !== null && TOKEN.test(t) ? t : null;
  } catch {
    return null;
  }
}

/** Remembers the session this tab is in, so a reload rejoins it. */
export function keepToken(tab: Tab | null, token: string): void {
  if (!TOKEN.test(token)) return;
  try {
    tab?.setItem(LIVE_TOKEN_KEY, token);
  } catch {
    // Storage blocked: a reload then leaves the session.
  }
}

/** The address of a join link on the page `base` (origin and path). */
export const joinAddress = (base: string, token: string) => `${base}?${LIVE_SWITCH}#live=${token}`;

/** The address without the join token in its fragment (the switch kept), or null when there is none to take out. */
export function withoutToken(href: string): string | null {
  const url = new URL(href);
  if (tokenIn(url.hash) === null) return null;
  url.hash = "";
  // The query text is left exactly as typed (URLSearchParams would turn `?all` into `?all=`); the switch is added once.
  if (!url.searchParams.has(LIVE_SWITCH)) url.search = url.search ? `${url.search}&${LIVE_SWITCH}` : `?${LIVE_SWITCH}`;
  return url.href;
}

function tabStore(): Tab | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

let read: { on: boolean; token: string | null; fresh: boolean; tab: Tab | null } | null = null;

/**
 * The same, read from this page (?all turns it on) once per page load, the first time anything asks: the shell asks
 * while it builds File ▾, before it puts the workspace's name in the fragment (#design), so a link's token is caught.
 */
export function pageLiveSwitch(): { on: boolean; token: string | null; fresh: boolean; tab: Tab | null } {
  if (read === null) {
    const tab = tabStore();
    read = { ...liveSwitch(location.search, location.hash, tab, previews().all), tab };
  }
  return read;
}
