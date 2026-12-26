// The owner's dashboard (Ben, 2026-12-12: ?admin, his account only). The database decides who may see it
// (supabase/migrations/20261212120000_admin_dashboard.sql: admin_stats() answers the owner in app_owners and refuses
// anyone else); this only asks as the signed-in person and checks the answer has the shape the database promises.
// Everything in the answer is a count, a sum or a date: never anything about one person.

import type { AuthClient } from "./auth.ts";

export interface DayCount {
  readonly day: string;
  readonly count: number;
}
export interface WeekCount {
  readonly week: string;
  readonly count: number;
}
export interface AdminStats {
  /** When the database worked it out (ISO time). */
  readonly at: string;
  readonly users: {
    readonly total: number;
    /** Signed up today, this week (last 7 days) and this month (Perth). */
    readonly today: number;
    readonly week: number;
    readonly month: number;
    /** Signed in or sign-in renewed within 1, 7 and 30 days. */
    readonly active1: number;
    readonly active7: number;
    readonly active30: number;
    /** What "active" was read from: renewed sessions, or sign-ins alone when those couldn't be read. */
    readonly activeFrom: "sessions" | "sign-ins";
    /** Sign-ups on each of the last 14 Perth days and 8 weeks (Monday-start), oldest first. */
    readonly days: readonly DayCount[];
    readonly weeks: readonly WeekCount[];
  };
  /** App opens (the anonymous visit count, UTC days): today, last 7 and last 30 days, and the last 14 days. */
  readonly visits: { readonly today: number; readonly week: number; readonly month: number; readonly days: readonly DayCount[] };
  readonly now: { readonly open: number; readonly liveSessions: number; readonly livePeople: number };
  readonly plans: {
    readonly free: number;
    readonly supporter: number;
    /** People on the founding licence (0 from a service without it): paid once, so no monthly money. */
    readonly founding: number;
    readonly pro: number;
    readonly team: number;
    readonly ai: number;
    readonly cancelling: number;
    readonly pastDue: number;
    readonly newMonth: number;
    readonly cancelledMonth: number;
    /** The first Perth day plan changes were counted on, or null before any. */
    readonly countedSince: string | null;
  };
  readonly health: { readonly databaseBytes: number; readonly storageBytes: number; readonly feedbackWeek: number; readonly reportsWeek: number };
}

/** What the page says each way of failing means. "refused" is anyone but the owner (and the page goes back to the app). */
export type AdminFailure = "refused" | "signed-out" | "offline" | "unavailable" | "malformed";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** A list of `length` {key, count} rows, dates strictly rising (oldest first), or null. */
function countsOf(v: unknown, key: "day" | "week", length: number): { when: string; count: number }[] | null {
  if (!Array.isArray(v) || v.length !== length) return null;
  const out: { when: string; count: number }[] = [];
  for (const row of v) {
    if (!isRecord(row)) return null;
    const when = row[key];
    const n = count(row.count);
    if (typeof when !== "string" || !DATE.test(when) || n === null) return null;
    if (out.length > 0 && when <= out[out.length - 1].when) return null;
    out.push({ when, count: n });
  }
  return out;
}

/** The database's answer as AdminStats, or null when anything is missing, negative, out of order or of the wrong kind. */
export function adminStatsFrom(body: unknown): AdminStats | null {
  if (!isRecord(body) || typeof body.at !== "string" || Number.isNaN(Date.parse(body.at))) return null;
  const { users: u, visits: v, now: n, plans: p, health: h } = body;
  if (!isRecord(u) || !isRecord(v) || !isRecord(n) || !isRecord(p) || !isRecord(h)) return null;
  const dayRows = countsOf(u.days, "day", 14);
  const weekRows = countsOf(u.weeks, "week", 8);
  const visitRows = countsOf(v.days, "day", 14);
  const nums = {
    total: count(u.total), today: count(u.today), week: count(u.week), month: count(u.month),
    active1: count(u.active_1), active7: count(u.active_7), active30: count(u.active_30),
    vToday: count(v.today), vWeek: count(v.week), vMonth: count(v.month),
    open: count(n.open), liveSessions: count(n.live_sessions), livePeople: count(n.live_people),
    free: count(p.free), supporter: count(p.supporter), founding: p.founding === undefined ? 0 : count(p.founding), pro: count(p.pro), team: count(p.team), ai: count(p.ai),
    cancelling: count(p.cancelling), pastDue: count(p.past_due), newMonth: count(p.new_month), cancelledMonth: count(p.cancelled_month),
    databaseBytes: count(h.database_bytes), storageBytes: count(h.storage_bytes), feedbackWeek: count(h.feedback_week), reportsWeek: count(h.reports_week),
  };
  if (Object.values(nums).some((x) => x === null) || !dayRows || !weekRows || !visitRows) return null;
  const days = dayRows.map((r) => ({ day: r.when, count: r.count }));
  const weeks = weekRows.map((r) => ({ week: r.when, count: r.count }));
  const visitDays = visitRows.map((r) => ({ day: r.when, count: r.count }));
  const c = nums as { [K in keyof typeof nums]: number };
  if (u.active_from !== "sessions" && u.active_from !== "sign-ins") return null;
  if (!(p.counted_since === null || (typeof p.counted_since === "string" && DATE.test(p.counted_since)))) return null;
  // Counts that can't disagree: active within a day <= a week <= a month <= everyone, and so on.
  if (!(c.active1 <= c.active7 && c.active7 <= c.active30 && c.active30 <= c.total && c.today <= c.total && c.week <= c.total && c.month <= c.total)) return null;
  if (!(c.vToday <= c.vWeek && c.vWeek <= c.vMonth)) return null;
  if (c.cancelling > c.supporter + c.pro + c.team) return null;
  return {
    at: body.at,
    users: { total: c.total, today: c.today, week: c.week, month: c.month, active1: c.active1, active7: c.active7, active30: c.active30, activeFrom: u.active_from, days, weeks },
    visits: { today: c.vToday, week: c.vWeek, month: c.vMonth, days: visitDays },
    now: { open: c.open, liveSessions: c.liveSessions, livePeople: c.livePeople },
    plans: { free: c.free, supporter: c.supporter, founding: c.founding, pro: c.pro, team: c.team, ai: c.ai, cancelling: c.cancelling, pastDue: c.pastDue, newMonth: c.newMonth, cancelledMonth: c.cancelledMonth, countedSince: (p.counted_since as string | null) },
    health: { databaseBytes: c.databaseBytes, storageBytes: c.storageBytes, feedbackWeek: c.feedbackWeek, reportsWeek: c.reportsWeek },
  };
}

export type AdminResult = { readonly kind: "ok"; readonly value: AdminStats } | { readonly kind: "failed"; readonly reason: AdminFailure };

export function adminApi(client: Pick<AuthClient, "asPerson" | "state">) {
  return {
    /** The owner's totals. Anyone else, or someone signed out, gets "refused" or "signed-out" (never any numbers). */
    async stats(): Promise<AdminResult> {
      if (client.state().kind !== "signed-in") return { kind: "failed", reason: "signed-out" };
      const r = await client.asPerson("POST", "rpc/admin_stats", {});
      if (r.kind === "signed-out") return { kind: "failed", reason: "signed-out" };
      if (r.kind === "failed") return { kind: "failed", reason: r.reason === "rejected" ? "refused" : r.reason === "offline" ? "offline" : r.reason === "unavailable" ? "unavailable" : "malformed" };
      const stats = adminStatsFrom(r.body);
      return stats ? { kind: "ok", value: stats } : { kind: "failed", reason: "malformed" };
    },
  };
}
export type AdminApi = ReturnType<typeof adminApi>;
