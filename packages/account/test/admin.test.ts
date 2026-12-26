import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PersonReply } from "../src/auth.ts";
import { adminApi, adminStatsFrom } from "../src/admin.ts";
import { repoFile } from "./repo-file.ts";

const days = (from: string, n: number, counts: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ day: new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10), count: counts(i) }));
const weeks = (from: string, counts: (i: number) => number) =>
  Array.from({ length: 8 }, (_, i) => ({ week: new Date(Date.parse(from) + i * 7 * 86400000).toISOString().slice(0, 10), count: counts(i) }));

/** An answer as admin_stats() gives it (supabase/migrations/20261212120000_admin_dashboard.sql), worked by hand. */
export function sampleAnswer(): Record<string, unknown> {
  return {
    at: "2026-12-12T03:00:00.123+00:00",
    users: {
      total: 42, today: 2, week: 9, month: 15, active_1: 5, active_7: 12, active_30: 30, active_from: "sessions",
      days: days("2026-11-29", 14, (i) => i % 3), weeks: weeks("2026-10-20", (i) => i + 1),
    },
    visits: { today: 10, week: 80, month: 300, days: days("2026-11-29", 14, (i) => 10 + i) },
    now: { open: 3, live_sessions: 1, live_people: 2 },
    plans: { free: 36, supporter: 2, pro: 3, team: 1, ai: 2, cancelling: 1, past_due: 0, new_month: 4, cancelled_month: 1, counted_since: "2026-12-12" },
    health: { database_bytes: 12_345_678, storage_bytes: 1_000, feedback_week: 3, reports_week: 5 },
  };
}

function client(reply: () => PersonReply, signedIn = true) {
  const calls: { path: string; body: unknown }[] = [];
  const api = adminApi({
    state: () => (signedIn ? { kind: "signed-in", user: { id: "x", email: "x@example.com", name: "X" } } : { kind: "signed-out" }) as never,
    asPerson: async (_m, path, body) => (calls.push({ path, body }), reply()),
  });
  return { api, calls };
}

test("hand-worked: the sample answer read field by field, in the app's names", () => {
  const s = adminStatsFrom(sampleAnswer())!;
  assert.ok(s);
  assert.equal(s.at, "2026-12-12T03:00:00.123+00:00");
  assert.deepEqual([s.users.total, s.users.today, s.users.week, s.users.month], [42, 2, 9, 15]);
  assert.deepEqual([s.users.active1, s.users.active7, s.users.active30, s.users.activeFrom], [5, 12, 30, "sessions"]);
  assert.equal(s.users.days.length, 14);
  assert.deepEqual(s.users.days[0], { day: "2026-11-29", count: 0 });
  assert.deepEqual(s.users.days[13], { day: "2026-12-12", count: 1 });
  assert.deepEqual(s.users.weeks[7], { week: "2026-12-08", count: 8 });
  assert.deepEqual(s.visits, { today: 10, week: 80, month: 300, days: s.visits.days });
  assert.equal(s.visits.days[13]!.count, 23);
  assert.deepEqual(s.now, { open: 3, liveSessions: 1, livePeople: 2 });
  assert.deepEqual(s.plans, { free: 36, supporter: 2, founding: 0, pro: 3, team: 1, ai: 2, cancelling: 1, pastDue: 0, newMonth: 4, cancelledMonth: 1, countedSince: "2026-12-12" });
  assert.deepEqual(s.health, { databaseBytes: 12_345_678, storageBytes: 1_000, feedbackWeek: 3, reportsWeek: 5 });
  // Before any plan change was counted the date is null, and sign-ins alone is a promised answer too.
  const early = sampleAnswer();
  (early.plans as Record<string, unknown>).counted_since = null;
  (early.users as Record<string, unknown>).active_from = "sign-ins";
  assert.equal(adminStatsFrom(early)!.plans.countedSince, null);
  assert.equal(adminStatsFrom(early)!.users.activeFrom, "sign-ins");
});

test("every way an answer can be wrong is refused whole", () => {
  const broken: [string, (a: Record<string, any>) => void][] = [
    ["not an object", (a) => Object.assign(a, { users: [] })],
    ["no time", (a) => delete a.at],
    ["time not a time", (a) => (a.at = "yesterday")],
    ["negative", (a) => (a.users.total = -1)],
    ["fraction", (a) => (a.health.database_bytes = 1.5)],
    ["text number", (a) => (a.plans.pro = "3")],
    ["missing count", (a) => delete a.now.open],
    ["huge", (a) => (a.health.storage_bytes = 2 ** 60)],
    ["13 days", (a) => a.users.days.pop()],
    ["7 weeks", (a) => a.users.weeks.pop()],
    ["days out of order", (a) => ([a.users.days[0], a.users.days[1]] = [a.users.days[1], a.users.days[0]])],
    ["a day twice", (a) => (a.visits.days[1].day = a.visits.days[0].day)],
    ["bad date", (a) => (a.users.days[3].day = "2026-12-1")],
    ["unknown active source", (a) => (a.users.active_from = "guess")],
    ["bad since", (a) => (a.plans.counted_since = "soon")],
    ["active a day over a week", (a) => (a.users.active_1 = 13)],
    ["active a week over a month", (a) => (a.users.active_7 = 31)],
    ["active over everyone", (a) => (a.users.active_30 = 43)],
    ["today over everyone", (a) => (a.users.today = 43)],
    ["visits today over the week", (a) => (a.visits.today = 81)],
    ["visits week over the month", (a) => (a.visits.week = 301)],
    ["more cancelling than paying", (a) => (a.plans.cancelling = 7)],
  ];
  assert.ok(adminStatsFrom(sampleAnswer()), "the untouched sample is fine");
  for (const [name, breakIt] of broken) {
    const a = sampleAnswer() as Record<string, any>;
    breakIt(a);
    assert.equal(adminStatsFrom(a), null, name);
  }
  for (const v of [null, undefined, 3, "x", []]) assert.equal(adminStatsFrom(v), null);
});

test("seeded: 300 random single-field changes are kept only when the answer still holds together", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const paths: string[][] = [];
  const walk = (o: Record<string, unknown>, at: string[]) => {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "number") paths.push([...at, k]);
      else if (v && typeof v === "object" && !Array.isArray(v)) walk(v as Record<string, unknown>, [...at, k]);
    }
  };
  walk(sampleAnswer(), []);
  for (let i = 0; i < 300; i++) {
    const a = sampleAnswer() as Record<string, any>;
    const path = paths[Math.floor(rnd() * paths.length)]!;
    const value = [-1, 0, 1, 7, 50, 1000, 0.5, NaN][Math.floor(rnd() * 8)]!;
    let o = a;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path[path.length - 1]!] = value;
    const u = a.users, v = a.visits, p = a.plans;
    // The model: whole and not negative, and the orders the page relies on.
    const whole = Number.isSafeInteger(value) && value >= 0;
    const ordered = u.active_1 <= u.active_7 && u.active_7 <= u.active_30 && u.active_30 <= u.total && u.today <= u.total && u.week <= u.total && u.month <= u.total
      && v.today <= v.week && v.week <= v.month && p.cancelling <= p.supporter + p.pro + p.team;
    assert.equal(adminStatsFrom(a) !== null, whole && ordered, `${path.join(".")} = ${value}`);
  }
});

test("it asks admin_stats as the person, and each failure is said as the page needs it", async () => {
  const ok = client(() => ({ kind: "ok", body: sampleAnswer() }));
  const r = await ok.api.stats();
  assert.equal(r.kind, "ok");
  assert.deepEqual(ok.calls, [{ path: "rpc/admin_stats", body: {} }]);
  const cases: [PersonReply, string][] = [
    [{ kind: "failed", reason: "rejected" }, "refused"], // 403 for anyone but the owner, 404 before the migration
    [{ kind: "failed", reason: "offline" }, "offline"],
    [{ kind: "failed", reason: "unavailable" }, "unavailable"],
    [{ kind: "failed", reason: "malformed" }, "malformed"],
    [{ kind: "failed", reason: "storage" }, "malformed"],
    [{ kind: "signed-out" }, "signed-out"],
    [{ kind: "ok", body: { at: "x" } }, "malformed"],
  ];
  for (const [reply, reason] of cases) assert.deepEqual(await client(() => reply).api.stats(), { kind: "failed", reason }, reason);
});

test("signed out, nothing is sent at all", async () => {
  const c = client(() => assert.fail("asked while signed out"), false);
  assert.deepEqual(await c.api.stats(), { kind: "failed", reason: "signed-out" });
  assert.deepEqual(c.calls, []);
});

test("every field read here is one the migration gives", () => {
  const sql = readFileSync(repoFile("supabase/migrations/20261212120000_admin_dashboard.sql"), "utf8");
  const keys = new Set<string>();
  const walk = (o: unknown) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) (keys.add(k), walk(v));
  };
  walk(sampleAnswer());
  for (const k of keys) assert.match(sql, new RegExp(`'${k}'`), `${k} is in admin_stats()`);
});
