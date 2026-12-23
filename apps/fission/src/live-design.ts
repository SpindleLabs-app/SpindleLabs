// The Design hook of live design on the page (LV1d2): packages/live's designLive on the shell's parts (`LiveShell`,
// built in main.ts), handed to live-session.ts as its `design` (hold while the pen is ours, follow otherwise). Made the
// first time a session needs it, so the kernel's release is known by then and a person working alone never makes it.
// Also what the page says around it, with no page in this file so node tests it: the words when a change made without
// the pen is taken back, the question before another design is opened during a session, and the quiet report sent when
// two computers drew the same design differently (no design text in it: only fingerprints, the step and the release).

import { countingAllowed, type PrivacySignals } from "@fission/ui";
import { designApp, designLive, type DesignFollowStatus, type DesignLiveOptions, type FingerprintReport, type LiveLink, type LiveShell } from "@fission/live";

/** Said when someone without the pen changed the design here and it was put back. */
export const TAKEN_BACK_WORDS = "Only the person with the pen can change the design, so your change was put back.";
/** How long that hint stays before it goes by itself. */
export const TAKEN_BACK_MS = 5_000;

/** What live-session.ts calls: start sending or following, each giving back how to stop. */
export interface DesignHook {
  hold(link: LiveLink): () => void;
  follow(link: LiveLink, onStatus: (s: DesignFollowStatus) => void): () => void;
}

/** The Design hook on `shell()` (read once, the first time a session holds or follows). */
export function liveDesign(shell: () => LiveShell, options: Omit<DesignLiveOptions, "now" | "clock" | "hash"> & Pick<DesignLiveOptions, "now" | "clock" | "hash"> = {}): DesignHook {
  let made: ReturnType<typeof designLive> | null = null;
  const live = () => (made ??= designLive(designApp(shell()), options));
  return {
    hold: (link) => live().hold(link),
    follow: (link, onStatus) => live().follow(link, onStatus),
  };
}

/** The question asked before another design takes the shared one's place during a session (File > Open, New, a project). */
export interface LeaveQuestion {
  words: string;
  /** The button that leaves (or, for the starter, stops) and opens. */
  yes: string;
  yesTitle: string;
  /** The quieter button that stays in the session and opens nothing. */
  no: string;
  noTitle: string;
}

/** Null when nothing needs asking (not in a session); the starter is asked to stop it for everyone, anyone else to leave. */
export function leaveQuestion(view: { phase: "off" | "starting" | "joining" | "on"; role: "owner" | "member" | null }): LeaveQuestion | null {
  if (view.phase === "off") return null;
  const stay = { no: "Stay", noTitle: "Stay in the live session; nothing else is opened" };
  if (view.role === "owner")
    return { words: "You started this live session. Stop it for everyone to open another design? The design stays in your browser.", yes: "Stop and open", yesTitle: "Stop the live session for everyone, then open the other design", ...stay };
  return { words: "You're in a live session. Leave it to open another design? A copy of the shared design stays in your browser.", yes: "Leave and open", yesTitle: "Leave the live session, then open the other design", ...stay };
}

/**
 * Asks `question` (null: nothing to ask, go ahead) and, on yes, leaves or stops through `out`; true once the page is out
 * of the session and may open the other design. `ask` resolves true on yes, false on no or when the question went away.
 */
export async function leaveFirst(question: LeaveQuestion | null, ask: (q: LeaveQuestion) => Promise<boolean>, out: () => Promise<void>, outNow: () => boolean): Promise<boolean> {
  if (question === null) return true;
  if (!(await ask(question))) return false;
  await out();
  return outNow(); // a leave the server refused (or that couldn't reach it) says why and stays in; nothing is opened
}

/** The report sent for a fingerprint that differed (a GitHub issue in the private bug-reports repository). */
export function reportPayload(r: FingerprintReport, facts: { app: string; browser: string }) {
  const kernelIssue = r.outcome === "after-resync";
  return {
    title: kernelIssue ? `Live design: drawn differently even after a fresh load (kernel ${r.kernel})` : `Live design: a step drawn differently, loaded afresh (kernel ${r.kernel})`,
    body: [
      "Sent by the app, not a person: two computers in a live session drew the same design text differently.",
      kernelIssue ? "It still differed after the whole design was loaded afresh, so it looks like a kernel difference between two machines: worth a kernel-results issue." : "The whole design was loaded afresh, which settles it unless a second report follows for the same step.",
      "",
      `- session: ${r.session}`,
      `- step: ${r.seq}`,
      `- outcome: ${r.outcome}`,
      `- holder's fingerprint: ${r.theirs}`,
      `- this computer's: ${r.ours}`,
      `- kernel: ${r.kernel}`,
      `- app: ${facts.app}`,
      `- browser: ${facts.browser}`,
      `- at: ${new Date(r.at).toISOString()}`,
    ].join("\n"),
    design: null,
  };
}

/**
 * Whether the app may send a report by itself: there is a service (`endpoint`), "Count my visits anonymously" is ticked
 * (`setting`), and the browser doesn't ask sites not to track (the same rule as the anonymous counts).
 */
export function reportsAllowed(endpoint: string, setting: unknown, nav: PrivacySignals, win?: { doNotTrack?: unknown }): boolean {
  return endpoint !== "" && countingAllowed(setting, nav, win);
}

/** Most reports one browser sends a day, all sessions together (LV7 C5). */
export const REPORTS_PER_DAY = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Where a browser keeps when it sent its reports (localStorage in the page), so the daily cap outlasts a reload. */
export interface ReportLog {
  get(): string | null;
  set(text: string): void;
}

/**
 * Sends each report at most once per session and outcome, and at most REPORTS_PER_DAY a day from this browser (`log`;
 * without one, from this page), so no session (and no pen holder sending made-up fingerprints, LV7 C5) can flood the
 * report service, which allows a few an hour; only when `allowed()` (the person's "Send anonymous counts" setting is on
 * and the page has a service).
 */
export function reportSender(send: (payload: ReturnType<typeof reportPayload>) => Promise<unknown>, allowed: () => boolean, facts: () => { app: string; browser: string }, log: ReportLog | null = null, now: () => number = () => Date.now()) {
  const sent = new Set<string>();
  let page: number[] = [];
  const read = (): number[] => {
    if (!log) return page;
    try {
      const kept: unknown = JSON.parse(log.get() ?? "[]");
      return Array.isArray(kept) ? kept.filter((t): t is number => typeof t === "number" && Number.isFinite(t)) : page;
    } catch {
      return page; // storage off, or a log that doesn't read: this page's own count
    }
  };
  const write = (times: number[]) => {
    page = times;
    try {
      log?.set(JSON.stringify(times));
    } catch {
      // Storage full or off: this page keeps count.
    }
  };
  return (r: FingerprintReport): boolean => {
    const key = `${r.session} ${r.outcome}`;
    if (!allowed() || sent.has(key)) return false;
    const t = now();
    const today = read().filter((at) => t - at < DAY_MS && at <= t);
    if (today.length >= REPORTS_PER_DAY) return false;
    sent.add(key);
    write([...today, t]);
    void send(reportPayload(r, facts())).catch(() => {});
    return true;
  };
}
