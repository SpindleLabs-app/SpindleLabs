// The owner's dashboard's sums and words (src/admin.ts), kept apart so they are tested without a page
// (e2e/admin.test.mjs). Every number comes from the database's admin_stats(); nothing here is about one person.

/**
 * List prices a month (Ben's plans): Pro US$9 flat (US$90 a year paid yearly), Supporter A$5, Team US$40 a seat. The
 * built-in AI is part of Pro and Team, so an AI allowance adds no money. The database keeps each person's plan, not
 * what they pay, so the monthly total is an estimate at list price: yearly Pro pays less, and a Team account counts as
 * one seat. Stripe has the exact money.
 */
export const LIST_PRICES = { proUsd: 9, supporterAud: 5, teamSeatUsd: 40 } as const;

/** Supabase's free plan (supabase.com/pricing, checked 12 Dec 2026): 500 MB database, 1 GB files, 50,000 monthly active users. */
export const FREE_LIMITS = { databaseBytes: 500 * 1024 * 1024, storageBytes: 1024 * 1024 * 1024, monthlyUsers: 50_000 } as const;

export interface PlanCounts {
  readonly supporter: number;
  readonly pro: number;
  readonly team: number;
  /** Accounts with a built-in AI allowance (part of Pro and Team: not a plan of its own, and no money of its own). */
  readonly ai: number;
}

/** The monthly money at list price, by currency (cents, so the sum is exact). */
export function monthlyAtListPrice(p: PlanCounts): { usdCents: number; audCents: number } {
  return {
    usdCents: p.pro * LIST_PRICES.proUsd * 100 + p.team * LIST_PRICES.teamSeatUsd * 100,
    audCents: p.supporter * LIST_PRICES.supporterAud * 100,
  };
}

/** Cents as money: "US$1,234.50"; whole amounts without cents ("A$10"). */
export function money(cents: number, prefix: string): string {
  const whole = Math.floor(cents / 100);
  const rest = cents % 100;
  return `${prefix}${whole.toLocaleString("en-AU")}${rest === 0 ? "" : "." + String(rest).padStart(2, "0")}`;
}

/** Bytes in plain words: "812 KB", "12.3 MB", "1.02 GB" (1024s, as Supabase's dashboard counts). */
export function sizeWords(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  if (i === 0) return `${bytes} bytes`;
  const shown = n >= 100 ? Math.round(n).toString() : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  return `${shown} ${units[i]}`;
}

/** A share of a limit as a whole percent, rounded up so anything used shows at least 1% (100% and over shows as it is). */
export function percentOf(used: number, limit: number): number {
  if (used <= 0 || limit <= 0) return 0;
  return Math.ceil((used * 100) / limit);
}

/** How full a free-plan limit is: "ok" under 70%, "warn" from 70%, "full" from 90%. */
export function fullness(percent: number): "ok" | "warn" | "full" {
  return percent >= 90 ? "full" : percent >= 70 ? "warn" : "ok";
}

/** A Perth date (YYYY-MM-DD) as "Sat 12 Dec". */
export function dayWords(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-AU", { ...o, timeZone: "UTC" });
  return `${part({ weekday: "short" })} ${part({ day: "numeric" })} ${part({ month: "short" })}`;
}

/** A time as Perth's clock: "11:05 am, 12 Dec". */
export function perthTime(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Australia/Perth" });
  const date = d.toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" });
  return `${time.replace(/\s/g, " ")}, ${date}`;
}

/** The address the dashboard sends anyone else to: the app itself, with ?admin (and any other query) taken off. */
export function appAddress(href: string): string {
  const u = new URL(href);
  return u.origin + u.pathname;
}

/** Whether this address asks for the dashboard (?admin, any value). */
export const wantsAdmin = (href: string): boolean => new URL(href).searchParams.has("admin");
