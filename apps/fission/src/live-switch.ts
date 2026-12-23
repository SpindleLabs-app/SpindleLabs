// The ?live switch for live design (docs/progress/live.md), kept apart from live.ts so the shell can read it without
// loading the account code. `?live` turns live design on for this tab (remembered in sessionStorage, so it survives
// reloads and the trip to the sign-in page and back); `?all` always turns it on (Ben, 2026-12-10). A join link is
// `<page>?live#live=<token>`: the token sits in the fragment so it never reaches a server's logs, and is moved into the
// tab's storage at once (taken out of the address), so it survives the sign-in page, which comes back without a fragment.
// A link's token is only an invite: the address alone never joins anyone (security hunt 2026-12-11 C1/D5, the same rule
// as ?offline); it becomes the tab's session token when Join is pressed (live.ts), and only that one rejoins by itself.
// The server still keeps live design to its testers list: typing the switch only shows the way in.

import { previews } from "@fission/core";

export const LIVE_SWITCH = "live";
export const LIVE_TAB_KEY = "spindle.live.on";
/** The token of the session this tab is in (or was sent to join), until it ends or is left. */
export const LIVE_TOKEN_KEY = "spindle.live.token";
/** A link's token waiting for Join or Not now (kept over the trip to the sign-in page and back). */
export const LIVE_INVITE_KEY = "spindle.live.invite";
/**
 * Whose session token it is (the account id that joined or started it, LV7 C1): a kept token rejoins by itself only for
 * that account, so someone else signing in to this tab (a shared computer) is never put into the last person's session.
 */
export const LIVE_TOKEN_USER_KEY = "spindle.live.tokenuser";
/** This tab's own id for live sessions (one page per person in a session: the newest wins, the server decides). */
export const LIVE_TAB_ID_KEY = "spindle.live.tabid";
const TOKEN = /^[0-9a-f]{64}$/;
const TAB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

export interface Switched {
  on: boolean;
  /** The session this tab is in (Join was pressed here, or it started here): a reload rejoins it. */
  token: string | null;
  /** A link's token waiting to be asked about (never joined without a press), or null. */
  invite: string | null;
  /** True when the token came in this address (a link just opened), false when remembered (a reload, back from signing in). */
  fresh: boolean;
}

const validToken = (t: string | null | undefined): string | null => (typeof t === "string" && TOKEN.test(t) ? t : null);

/**
 * Whether live design is on (the address has the switch, this tab had it, or `all`), the session token this tab is in,
 * and the invite a link brought (remembered for the tab until answered). A link to the session the tab is already in is
 * no invite.
 */
export function liveSwitch(search: string, hash: string, tab: Tab | null, all = false): Switched {
  const here = new URLSearchParams(search).has(LIVE_SWITCH);
  const linked = tokenIn(hash);
  let remembered = false;
  let kept: string | null = null;
  let invite: string | null = linked;
  try {
    if (here || linked) tab?.setItem(LIVE_TAB_KEY, "1");
    else remembered = tab?.getItem(LIVE_TAB_KEY) === "1";
    kept = validToken(tab?.getItem(LIVE_TOKEN_KEY));
    if (linked !== null && linked === kept) invite = null;
    if (linked === null) invite = validToken(tab?.getItem(LIVE_INVITE_KEY));
    if (invite === kept) invite = null;
    if (invite !== null) tab?.setItem(LIVE_INVITE_KEY, invite);
    else tab?.removeItem(LIVE_INVITE_KEY);
  } catch {
    // Storage blocked: the switch and the invite last only as long as the address has them.
  }
  const on = here || linked !== null || remembered || all;
  if (!on) return { on: false, token: null, invite: null, fresh: false };
  return { on, token: kept, invite, fresh: linked !== null };
}

/**
 * What a page does with what it found: `ask` (Join or Not now) for an invite when signed in, the sign-in dialog once for
 * a link just opened while signed out, `join` only the tab's own session, else `wait` (signing in decides again).
 */
export function arrival(s: Pick<Switched, "token" | "invite" | "fresh">, signedIn: boolean): "ask" | "sign-in" | "join" | "wait" {
  if (s.invite !== null) return signedIn ? "ask" : s.fresh ? "sign-in" : "wait";
  return s.token !== null && signedIn ? "join" : "wait";
}

/** Remembers a link's invite for the tab (until answered). */
export function keepInvite(tab: Tab | null, token: string): void {
  if (!TOKEN.test(token)) return;
  try {
    tab?.setItem(LIVE_INVITE_KEY, token);
  } catch {
    // Storage blocked: the invite lasts for this page only.
  }
}

/** The invite this tab keeps, or null. */
export function keptInvite(tab: Tab | null): string | null {
  try {
    return validToken(tab?.getItem(LIVE_INVITE_KEY));
  } catch {
    return null;
  }
}

/** Forgets the invite (Join or Not now was pressed). */
export function forgetInvite(tab: Tab | null): void {
  try {
    tab?.removeItem(LIVE_INVITE_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** Forgets the tab's session token (the session ended, or was left); the switch stays on. */
export function forgetToken(tab: Tab | null): void {
  try {
    tab?.removeItem(LIVE_TOKEN_KEY);
    tab?.removeItem(LIVE_TOKEN_USER_KEY);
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

/**
 * The session token this tab keeps for this account (`user`, the signed-in account's id), or null: null when signed
 * out, and null when the token was kept for another account (LV7 C1), which is forgotten then.
 */
export function keptTokenFor(tab: Tab | null, user: string | null): string | null {
  const token = keptToken(tab);
  if (token === null || user === null) return null;
  try {
    if (tab?.getItem(LIVE_TOKEN_USER_KEY) === user) return token;
  } catch {
    return null;
  }
  forgetToken(tab);
  return null;
}

/** Remembers the session this tab is in, and for whom (`user`, the account's id), so a reload rejoins it. */
export function keepToken(tab: Tab | null, token: string, user: string): void {
  if (!TOKEN.test(token) || user === "") return;
  try {
    tab?.setItem(LIVE_TOKEN_USER_KEY, user);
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

let read: (Switched & { tab: Tab | null }) | null = null;

// LV2c: a join link opened in this tab after the page read the switch changes only the fragment (no reload). Live waits
// for the kernel's release before it starts listening, so a link opened in that gap was missed. From the moment the
// switch is read as on, this listener sees such a link, keeps it as the tab's invite and takes it out of the address,
// exactly as live's own listener does; live's start takes it (takeEarlyLink) and asks about it through the same "Join
// their session?" question. It never joins anything: only a press does.
let early: string | null = null;
let stopEarly: (() => void) | null = null;

function watchEarlyLinks(tab: Tab | null): void {
  if (typeof addEventListener !== "function") return;
  const seen = (e: HashChangeEvent) => {
    const token = tokenIn(new URL(e.newURL).hash);
    if (token === null) return;
    const clean = withoutToken(location.href);
    if (clean) history.replaceState(history.state, "", clean);
    // A link to the session this tab is already in is no invite (the same rule as liveSwitch's).
    if (token === keptToken(tab)) return;
    keepInvite(tab, token);
    early = token;
  };
  addEventListener("hashchange", seen);
  stopEarly = () => removeEventListener("hashchange", seen);
}

/** For live's start, once: the last link opened in this tab since the switch was read, or null; stops listening. */
export function takeEarlyLink(): string | null {
  stopEarly?.();
  stopEarly = null;
  const token = early;
  early = null;
  return token;
}

/** What the page found, with a link opened before live started: an invite just opened, asked about like any other. */
export function withEarlyLink<S extends Switched>(s: S, token: string | null): S {
  return token === null ? s : { ...s, invite: token, fresh: true };
}

/**
 * The same, read from this page (?all turns it on) once per page load, the first time anything asks: the shell asks
 * while it builds File ▾, before it puts the workspace's name in the fragment (#design), so a link's token is caught.
 */
export function pageLiveSwitch(): Switched & { tab: Tab | null } {
  if (read === null) {
    const tab = tabStore();
    read = { ...liveSwitch(location.search, location.hash, tab, previews().all), tab };
    if (read.on) watchEarlyLinks(tab);
  }
  return read;
}

/**
 * This tab's id for live sessions (20261212180000_live_one_tab.sql): a random UUID kept in the tab's storage, so a
 * reload or the trip to the sign-in page is the same tab, while another tab or browser is another. With storage
 * blocked, an id for this page only. `make` gives a fresh random UUID (crypto.randomUUID in the page).
 */
export function liveTabId(tab: Tab | null, make: () => string): string {
  try {
    const kept = tab?.getItem(LIVE_TAB_ID_KEY);
    if (typeof kept === "string" && TAB_ID.test(kept)) return kept;
  } catch {
    // Storage blocked: a fresh id below.
  }
  const id = make();
  try {
    tab?.setItem(LIVE_TAB_ID_KEY, id);
  } catch {
    // Storage blocked: the id lasts for this page only.
  }
  return id;
}

/**
 * Live design's start, as everything else waits on it (Ben, 2026-12-18): a session, or null when there is none, which
 * includes one that failed to start (its code gone with a deploy, the kernel's release never told, anything). Opening a
 * file, New and a tab wait on it only to ask whether to leave a session first (account.ts `leaveLiveFirst`), so a start
 * that failed must answer "no session", never pass its failure on: Open said "Couldn't open …: Failed to fetch
 * dynamically imported module". The failure is still reported, to `report` (the console by default).
 */
export function liveStarted<L>(start: Promise<L | null>, report: (e: unknown) => void = (e) => console.error("Live design couldn't start:", e)): Promise<L | null> {
  return start.catch((e: unknown) => {
    report(e);
    return null;
  });
}
