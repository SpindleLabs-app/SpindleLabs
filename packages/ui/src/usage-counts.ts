// Counting visits (Ben, 2026-12-10, launch): a handful of anonymous daily
// totals in SpindleLabs' own account service (supabase/migrations/
// 20261210140000_usage_counts.sql), instead of a third-party tracker. What is
// sent is the event's name and nothing else: no cookie, nothing kept on the
// device, no account id, no device id, no design. The service only adds one to
// the day's total; it never sees who (the request's address reaches Supabase,
// as any page load does, and is not stored by the counter).
//
// Any part of the app counts by firing `window.dispatchEvent(new
// CustomEvent(COUNT_EVENT, { detail: "<name>" }))`; `startCounts` listens and
// sends what is on the list. It sends nothing when the person turned counting
// off (Settings > Privacy), or when the browser asks sites not to track
// (Global Privacy Control or Do Not Track). Pure, but for `startCounts`.

/** The window event any module fires to count something (its detail is the event's name). */
export const COUNT_EVENT = "spindle-count";
/** The setting (SettingsStore) that turns counting off: "off"; anything else is on. */
export const COUNTS_KEY = "usage-counts";

/**
 * The events counted, as the service's `usage_events()` lists them, and whether each is sent only once a page load
 * (true) or each time (exports). Keep in step with the migration: packages/ui/test/usage-counts.test.ts reads it.
 */
export const COUNTED: Readonly<Record<string, boolean>> = {
  visit: true,
  "first-body": true,
  "tour-finished": true,
  "export-stl": false,
  "export-3mf": false,
  "export-obj": false,
  "export-step": false,
  "print-file": false,
  "laser-file": false,
  "feedback-sent": false,
  "landing-shown": true,
  "landing-start": true,
  "landing-tour": true,
  "landing-example": true,
};

/**
 * The event a saved file counts as, by its ending (save-file.ts fires COUNT_EVENT for each file saved), or null for a
 * file that is not counted (a project, a picture). A printer's 3MF (".gcode.3mf") is a print file, not Design's 3MF.
 */
export function savedFileEvent(fileName: string): string | null {
  const name = fileName.toLowerCase();
  if (name.endsWith(".gcode.3mf") || name.endsWith(".gcode")) return "print-file";
  if (name.endsWith(".stl")) return "export-stl";
  if (name.endsWith(".3mf")) return "export-3mf";
  if (name.endsWith(".obj")) return "export-obj";
  if (name.endsWith(".step") || name.endsWith(".stp")) return "export-step";
  if (name.endsWith(".svg") || name.endsWith(".dxf")) return "laser-file";
  return null;
}

/** What `countingAllowed` reads of the browser. */
export interface PrivacySignals {
  globalPrivacyControl?: unknown;
  doNotTrack?: unknown;
}

/**
 * Whether this page may count: not when the person turned it off (`setting` "off"), nor when the browser sends Global
 * Privacy Control or Do Not Track ("1" or "yes", as older browsers wrote it).
 */
export function countingAllowed(setting: unknown, nav: PrivacySignals, win?: { doNotTrack?: unknown }): boolean {
  if (setting === "off") return false;
  if (nav.globalPrivacyControl === true) return false;
  const dnt = nav.doNotTrack ?? win?.doNotTrack;
  return !(dnt === "1" || dnt === "yes");
}

/**
 * The counter: `count(name)` sends `name` once a page load (or each time, for the events marked so), only while
 * `allowed()` and only for names on COUNTED. Returns whether a request was made. Never throws, never retries: a lost
 * count is only a number a little low.
 */
export function makeCounter(service: { url: string; anonKey: string }, allowed: () => boolean, fetchFn: typeof fetch = fetch) {
  const sent = new Set<string>();
  return function count(name: unknown): boolean {
    if (typeof name !== "string" || !Object.hasOwn(COUNTED, name)) return false;
    if (COUNTED[name] && sent.has(name)) return false;
    if (!allowed()) return false;
    sent.add(name);
    try {
      void fetchFn(`${service.url}/rest/v1/rpc/count_event`, {
        method: "POST",
        // keepalive: an export or a tour's end just before the tab closes still lands. No credentials: no cookie,
        // and no sign-in token even when signed in, so a count can never be tied to an account.
        keepalive: true,
        credentials: "omit",
        // The publishable key goes in `apikey` alone (as packages/account does): it is not a sign-in token.
        headers: { apikey: service.anonKey, "content-type": "application/json" },
        redirect: "error",
        body: JSON.stringify({ p_event: name }),
      }).catch(() => {});
    } catch {
      // a fetch that throws at once (no network API) counts nothing
    }
    return true;
  };
}

/** Starts counting in `win`: listens for COUNT_EVENT, and counts this visit. Returns the counter (for tests). */
export function startCounts(win: Window, service: { url: string; anonKey: string }, setting: () => unknown): (name: unknown) => boolean {
  const count = makeCounter(service, () => countingAllowed(setting(), win.navigator as PrivacySignals, win as unknown as { doNotTrack?: unknown }), win.fetch.bind(win));
  win.addEventListener(COUNT_EVENT, (e) => count((e as CustomEvent).detail));
  count("visit");
  // Counts fired before this listener existed (the landing page's classic script in <head>, public/landing-init.js,
  // keeps each name it fired in window.spindleLanding.counted): each counted now, the once-a-page rule dropping repeats.
  const early = (win as unknown as { spindleLanding?: { counted?: unknown } }).spindleLanding?.counted;
  if (Array.isArray(early)) for (const name of early.slice(0, 50)) count(name);
  return count;
}

/**
 * "Open right now" for the owner's dashboard (Ben, 2026-12-12; supabase 20261212120000_admin_dashboard.sql): an open,
 * visible tab adds one to the service's total for the current five-minute slot, once a slot. As anonymous as the
 * visit count (no cookie, no sign-in, no id: only that a tab is open) and sent only when counting is allowed. The slot
 * is read from this device's clock and the service files it by its own, so a clock far out can now and then count a
 * tab twice in one slot or miss one; the dashboard reads the larger of the last two slots.
 */
export const PRESENCE_SLOT_MS = 5 * 60_000;
/** How often an open tab looks whether a new slot has begun (and on every return to the tab). */
export const PRESENCE_CHECK_MS = 30_000;

/** The presence counter: `tick()` sends one count_presence when a new slot has begun, the tab is visible and counting is allowed. */
export function makePresence(service: { url: string; anonKey: string }, allowed: () => boolean, visible: () => boolean, now: () => number, fetchFn: typeof fetch = fetch) {
  let last: number | null = null;
  return function tick(): boolean {
    const slot = Math.floor(now() / PRESENCE_SLOT_MS);
    if (slot === last || !visible() || !allowed()) return false;
    last = slot;
    try {
      void fetchFn(`${service.url}/rest/v1/rpc/count_presence`, {
        method: "POST",
        credentials: "omit",
        headers: { apikey: service.anonKey, "content-type": "application/json" },
        redirect: "error",
        body: "{}",
      }).catch(() => {});
    } catch {
      // no network API: nothing counted
    }
    return true;
  };
}

/** Starts the presence count in `win` (now, every PRESENCE_CHECK_MS and on each return to the tab). Returns its tick (for tests). */
export function startPresence(win: Window, service: { url: string; anonKey: string }, setting: () => unknown): () => boolean {
  const tick = makePresence(
    service,
    () => countingAllowed(setting(), win.navigator as PrivacySignals, win as unknown as { doNotTrack?: unknown }),
    () => win.document.visibilityState === "visible",
    () => Date.now(),
    win.fetch.bind(win),
  );
  tick();
  win.setInterval(tick, PRESENCE_CHECK_MS);
  win.document.addEventListener("visibilitychange", () => void tick());
  return tick;
}

/** Fires COUNT_EVENT for `name` in `win` (any module may count without importing the counter). */
export function countUsage(win: Window | null | undefined, name: string): void {
  try {
    if (win) win.dispatchEvent(new (win as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent(COUNT_EVENT, { detail: name }));
  } catch {
    // a page without CustomEvent (a test's fake window) counts nothing
  }
}

/**
 * Whether this change made the person's first body of the page: the design went from no bodies to some, by an edit
 * they made (`byEdit`: a step they can undo, not a file opened). `before` and `after` are the design's body counts.
 */
export const firstBodyMade = (before: number, after: number, byEdit: boolean): boolean => byEdit && before === 0 && after > 0;
