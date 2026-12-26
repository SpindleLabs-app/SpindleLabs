// The owner's dashboard (Ben, 2026-12-12): spindlelabs.app/?admin, for the owner's own signed-in account only.
//
// The lock is the database's: admin_stats() (supabase/migrations/20261212120000_admin_dashboard.sql) answers only the
// account in app_owners and refuses everyone else, so what this page shows can't be had by anyone but the owner,
// whatever they do to the page. The rest is for looks: signed out, refused, or the function not there yet, the page
// goes straight to the normal app (`location.replace`, so Back doesn't return here). Loaded only with ?admin (account.ts).
// Every number is a count or a sum; the page never shows anything about one person. Styles: styles/admin.css.

import { type AdminApi, type AdminStats, adminApi, type AuthClient, type DayCount } from "@fission/account";
import { appAddress, dayWords, FREE_LIMITS, fullness, LIST_PRICES, money, monthlyAtListPrice, percentOf, perthTime, sizeWords } from "./admin-numbers.ts";
import "./styles/admin.css";

/** How often the open dashboard asks again. */
export const ADMIN_REFRESH_MS = 60_000;

export const ADMIN_WORDS = {
  title: "SpindleLabs dashboard",
  offline: "Couldn't reach the account service. Check the connection and try again.",
  unavailable: "The account service is busy or down. Try again in a minute.",
} as const;

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K];
const el: El = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};
const n = (x: number) => x.toLocaleString("en-AU");

function tile(label: string, value: string, note?: string): HTMLElement {
  const t = el("div", "admin-tile");
  t.append(el("div", "admin-tile-value", value), el("div", "admin-tile-label", label));
  if (note) t.append(el("div", "admin-tile-note", note));
  return t;
}

function card(title: string, id: string, ...parts: HTMLElement[]): HTMLElement {
  const c = el("section", "admin-card");
  c.id = id;
  const h = el("h2", "admin-card-title", title);
  h.id = `${id}-title`;
  c.setAttribute("aria-labelledby", h.id);
  c.append(h, ...parts);
  return c;
}

function tiles(...ts: HTMLElement[]): HTMLElement {
  const row = el("div", "admin-tiles");
  row.append(...ts);
  return row;
}

/**
 * One series of counts as columns (one hue, 4 px rounded tops on the baseline, a 2 px gap). Each column's hover title
 * and the list's label carry the numbers, and a column of 0 still shows a hairline, so empty days read as data.
 */
function columns(name: string, rows: readonly { label: string; count: number }[]): HTMLElement {
  const box = el("figure", "admin-chart");
  const cap = el("figcaption", "admin-chart-title", name);
  const plot = el("ol", "admin-columns");
  plot.setAttribute("aria-label", `${name}: ${rows.map((r) => `${r.label} ${r.count}`).join(", ")}`);
  const top = Math.max(1, ...rows.map((r) => r.count));
  for (const r of rows) {
    const li = el("li", "admin-column");
    li.title = `${r.label}: ${n(r.count)}`;
    const bar = el("span", "admin-column-bar");
    bar.style.height = `${(r.count / top) * 100}%`;
    li.append(bar);
    plot.append(li);
  }
  const axis = el("div", "admin-chart-axis");
  axis.append(el("span", "", rows[0]?.label ?? ""), el("span", "", `most ${n(top === 1 && rows.every((r) => r.count === 0) ? 0 : top)}`), el("span", "", rows[rows.length - 1]?.label ?? ""));
  box.append(cap, plot, axis);
  return box;
}

function meter(label: string, used: number, limit: number, words: (x: number) => string): HTMLElement {
  const pct = percentOf(used, limit);
  const m = el("div", `admin-meter admin-meter-${fullness(pct)}`);
  const head = el("div", "admin-meter-head");
  head.append(el("span", "admin-meter-label", label), el("span", "admin-meter-value", `${words(used)} of ${words(limit)} (${pct}%)`));
  const track = el("div", "admin-meter-track");
  track.setAttribute("role", "meter");
  track.setAttribute("aria-label", label);
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  track.setAttribute("aria-valuenow", String(Math.min(100, pct)));
  const fill = el("span", "admin-meter-fill");
  fill.style.width = `${Math.min(100, pct)}%`;
  track.append(fill);
  m.append(head, track);
  if (fullness(pct) !== "ok") m.append(el("div", "admin-meter-note", pct >= 90 ? "Nearly full: time to move to Supabase Pro." : "Over 70% of the free plan."));
  return m;
}

const dayRows = (days: readonly DayCount[]) => days.map((d) => ({ label: dayWords(d.day), count: d.count }));

/** The dashboard's cards for `s`. */
export function adminCards(s: AdminStats): HTMLElement[] {
  const u = s.users;
  const p = s.plans;
  const money$ = monthlyAtListPrice(p);
  const since = p.countedSince ? `counted since ${dayWords(p.countedSince)}` : "counted from when the dashboard's SQL went in";
  return [
    card("Right now", "admin-now", tiles(
      tile("app open now", n(s.now.open), "tabs open in the last 5 minutes (anonymous)"),
      tile("live sessions", n(s.now.liveSessions)),
      tile("people in them", n(s.now.livePeople)),
    )),
    card("Users", "admin-users",
      tiles(tile("accounts", n(u.total)), tile("new today", n(u.today)), tile("new this week", n(u.week), "last 7 days"), tile("new this month", n(u.month))),
      tiles(
        tile("active today", n(u.active1), "last 24 hours"),
        tile("active this week", n(u.active7), "last 7 days"),
        tile("active this month", n(u.active30), u.activeFrom === "sessions" ? "signed in or used the app signed in, 30 days" : "signed in, 30 days (sessions couldn't be read)"),
      ),
      columns("Sign-ups a day (last 14 days, Perth)", dayRows(u.days)),
      columns("Sign-ups a week (last 8 weeks, from Monday)", u.weeks.map((w) => ({ label: dayWords(w.week), count: w.count }))),
    ),
    card("Subscribers", "admin-subs",
      tiles(tile("Pro", n(p.pro)), tile("Supporter", n(p.supporter)), tile("Team", n(p.team)), tile("Founding licence", n(p.founding), "paid once"), tile("AI allowance", n(p.ai), "part of Pro and Team")),
      tiles(
        tile("new this month", n(p.newMonth), since),
        tile("cancelled this month", n(p.cancelledMonth), "back to free, or account deleted"),
        tile("ending at period end", n(p.cancelling)),
        tile("card being retried", n(p.pastDue), "Stripe says past due"),
      ),
      (() => {
        const line = el("p", "admin-mrr");
        line.append(
          el("strong", "", `About ${money(money$.usdCents, "US$")} + ${money(money$.audCents, "A$")} a month`),
          document.createTextNode(` at list price (Pro US$${LIST_PRICES.proUsd}, Supporter A$${LIST_PRICES.supporterAud}, Team US$${LIST_PRICES.teamSeatUsd} a seat counted once). Yearly plans make the real figure lower: Stripe has the exact money.`),
        );
        return line;
      })(),
    ),
    card("Visits", "admin-visits",
      tiles(tile("app opened today", n(s.visits.today), "UTC day"), tile("last 7 days", n(s.visits.week)), tile("last 30 days", n(s.visits.month))),
      columns("App opens a day (last 14 days, UTC)", dayRows(s.visits.days)),
    ),
    card("Health", "admin-health",
      meter("Database (free plan 500 MB)", s.health.databaseBytes, FREE_LIMITS.databaseBytes, sizeWords),
      meter("Files (free plan 1 GB)", s.health.storageBytes, FREE_LIMITS.storageBytes, sizeWords),
      meter("Active accounts this month (free plan 50,000)", u.active30, FREE_LIMITS.monthlyUsers, n),
      tiles(tile("feedback this week", n(s.health.feedbackWeek)), tile("latest reports", n(s.health.reportsWeek), "bug reports and feedback in the 24 hours up to the newest, if that was this week")),
    ),
  ];
}

export interface AdminPage {
  readonly element: HTMLDialogElement;
  /** Asks again and redraws (or leaves for the app when refused). */
  refresh(): Promise<void>;
}

/**
 * Starts the dashboard: asks the database and, for the owner, opens the page over the app. Anyone else (and the owner
 * signed out) is sent to the app at once. `leave` is how the page goes (tests pass their own).
 */
export async function startAdmin(client: AuthClient, leave: (to: string) => void = (to) => location.replace(to), api: AdminApi = adminApi(client)): Promise<AdminPage | null> {
  const home = appAddress(location.href);
  const first = await api.stats();
  if (first.kind === "failed" && first.reason !== "offline" && first.reason !== "unavailable") {
    leave(home);
    return null;
  }
  const dialog = el("dialog", "admin");
  dialog.id = "admin";
  dialog.setAttribute("aria-labelledby", "admin-title");
  const head = el("header", "admin-head");
  const titles = el("div", "admin-titles");
  const h1 = el("h1", "admin-title", ADMIN_WORDS.title);
  h1.id = "admin-title";
  const when = el("p", "admin-when");
  titles.append(h1, when);
  const buttons = el("div", "admin-buttons");
  const again = el("button", "admin-button", "Refresh");
  again.type = "button";
  again.id = "admin-refresh";
  const back = el("button", "admin-button", "Back to the app");
  back.type = "button";
  back.id = "admin-close";
  buttons.append(again, back);
  head.append(titles, buttons);
  const status = el("p", "admin-status");
  status.setAttribute("role", "status");
  const body = el("div", "admin-body");
  dialog.append(head, status, body);
  document.body.append(dialog);

  let timer: ReturnType<typeof setInterval> | null = null;
  const show = (r: Awaited<ReturnType<AdminApi["stats"]>>) => {
    if (r.kind === "ok") {
      const cards = el("div", "admin-cards");
      cards.append(...adminCards(r.value));
      body.replaceChildren(cards);
      when.textContent = `Updated ${perthTime(r.value.at)} (Perth)`;
      status.textContent = "";
      dialog.dataset.state = "shown";
    } else {
      status.textContent = r.reason === "offline" ? ADMIN_WORDS.offline : ADMIN_WORDS.unavailable;
      dialog.dataset.state = "failed";
    }
  };
  const refresh = async () => {
    again.disabled = true;
    try {
      const r = await api.stats();
      if (r.kind === "failed" && r.reason !== "offline" && r.reason !== "unavailable") {
        close();
        leave(home);
        return;
      }
      show(r);
    } finally {
      again.disabled = false;
    }
  };
  const close = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    if (dialog.open) dialog.close();
    dialog.remove();
    // The app stays, without ?admin in the address.
    history.replaceState(history.state, "", home + location.hash);
  };
  again.addEventListener("click", () => void refresh());
  back.addEventListener("click", close);
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  show(first);
  dialog.showModal();
  timer = setInterval(() => void refresh(), ADMIN_REFRESH_MS);
  return { element: dialog, refresh };
}
