"""The owner's dashboard (supabase/migrations/20261212120000_admin_dashboard.sql), checked on a real PostgreSQL.

admin_stats() gives the owner (app_owners) totals only, and refuses everyone else; count_presence() is an anonymous
count of open tabs by five-minute slot; a trigger counts plan changes with no account id. Same throwaway cluster and
roles as test_database.py; auth_stub.sql adds auth.sessions as Supabase has it.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import random
import re
import unittest
from datetime import datetime, timedelta, timezone

import test_database
from test_database import ADA, BO

PERTH = timezone(timedelta(hours=8))
CY = "33333333-3333-4333-8333-333333333333"
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


class AdminDashboard(unittest.TestCase):
    setUpClass = classmethod(test_database.AccountsDatabase.setUpClass.__func__)
    tearDownClass = classmethod(test_database.AccountsDatabase.tearDownClass.__func__)
    setUp = test_database.AccountsDatabase.setUp
    owner = test_database.AccountsDatabase.owner
    as_role = test_database.AccountsDatabase.as_role
    as_user = test_database.AccountsDatabase.as_user
    denied = test_database.AccountsDatabase.denied

    def make_owner(self, uid=ADA):
        self.owner(f"insert into app_owners (user_id) values ('{uid}');")

    def stats(self, uid=ADA):
        ok, out = self.as_user(uid, "select admin_stats();")
        self.assertTrue(ok, out)
        return json.loads(out)

    def db_now(self):
        return datetime.fromisoformat(self.owner("select to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS.US') || '+00:00';"))

    # Who may ask

    def test_someone_signed_in_who_is_not_the_owner_is_refused(self):
        self.make_owner(ADA)
        ok, out = self.as_user(BO, "select admin_stats();")
        self.assertFalse(ok, out)
        self.assertIn("not allowed", out)
        # The refusal's code is 42501 (insufficient_privilege), which the data API sends as 403.
        ok, out = self.as_user(BO, "do $$ begin perform admin_stats(); exception when insufficient_privilege then raise notice 'code-42501'; end $$;")
        self.assertTrue(ok, out)

    def test_with_no_owner_at_all_even_a_signed_in_person_is_refused(self):
        ok, out = self.as_user(ADA, "select admin_stats();")
        self.assertFalse(ok, out)
        self.assertIn("not allowed", out)

    def test_the_browser_signed_out_may_not_call_it_at_all(self):
        self.make_owner(ADA)
        self.denied(self.as_role("anon", "select admin_stats();"))
        # Even naming the owner's id in the anonymous role's token changes nothing.
        self.denied(self.as_role("anon", "select admin_stats();", ADA))

    def test_authenticated_with_no_id_is_refused(self):
        self.make_owner(ADA)
        ok, out = self.as_role("authenticated", "select admin_stats();")
        self.assertFalse(ok, out)
        self.assertIn("not allowed", out)

    def test_the_browser_can_not_read_or_write_the_new_tables_or_the_owner_list(self):
        self.make_owner(ADA)
        for role, uid in [("anon", None), ("authenticated", BO), ("authenticated", ADA)]:
            for table in ["presence_counts", "plan_changes", "app_owners"]:
                self.denied(self.as_role(role, f"select * from {table};", uid))
            self.denied(self.as_role(role, "insert into presence_counts (slot, count) values (now(), 999);", uid))
            self.denied(self.as_role(role, f"insert into app_owners (user_id) values ('{BO}');", uid))
            self.denied(self.as_role(role, "select note_plan_change();", uid))
            self.denied(self.as_role(role, "select presence_slot(now());", uid))
        # And a non-owner did not get onto the list by trying.
        self.assertEqual(self.owner("select count(*) from app_owners;"), "1")

    def test_the_answer_holds_no_email_and_no_id(self):
        self.make_owner(ADA)
        self.owner(f"insert into auth.users (id, email) values ('{CY}', 'cy@example.com');")
        self.owner(f"update plans set plan = 'pro' where user_id = '{CY}';")
        out = self.as_user(ADA, "select admin_stats();")[1]
        self.assertNotIn("@", out)
        self.assertNotIn("example", out)
        self.assertIsNone(UUID.search(out), out)

    # Users, worked by hand

    def test_sign_ups_by_day_and_week_and_the_month_worked_by_hand(self):
        self.make_owner(ADA)
        now = self.db_now()
        today = now.astimezone(PERTH).date()
        # Ada and Bo signed up just now (setUp). Cy 3 days ago, Di 8 days ago, Ed 20 days ago (Perth days, no DST).
        for uid, days in [(CY, 3), ("44444444-4444-4444-8444-444444444444", 8), ("55555555-5555-4555-8555-555555555555", 20)]:
            self.owner(f"insert into auth.users (id, email, created_at) values ('{uid}', 'x{days}@example.com', now() - interval '{days} days');")
        s = self.stats()["users"]
        self.assertEqual(s["total"], 5)
        self.assertEqual(s["today"], 2)
        self.assertEqual(s["week"], 3)  # Ada, Bo, Cy: within 7 days
        month_start = today.replace(day=1)
        expected_month = sum(1 for d in [0, 0, 3, 8, 20] if today - timedelta(days=d) >= month_start)
        self.assertEqual(s["month"], expected_month)
        days = {d["day"]: d["count"] for d in s["days"]}
        self.assertEqual(len(s["days"]), 14)
        self.assertEqual([d["day"] for d in s["days"]], sorted(days))  # oldest first
        self.assertEqual(s["days"][-1]["day"], today.isoformat())
        self.assertEqual(days[today.isoformat()], 2)
        self.assertEqual(days[(today - timedelta(days=3)).isoformat()], 1)
        self.assertEqual(days[(today - timedelta(days=8)).isoformat()], 1)
        self.assertEqual(sum(days.values()), 4)  # Ed (20 days) is before the 14 shown
        weeks = s["weeks"]
        self.assertEqual(len(weeks), 8)
        monday = today - timedelta(days=today.weekday())
        self.assertEqual(weeks[-1]["week"], monday.isoformat())
        per_week = {w["week"]: w["count"] for w in weeks}
        for d in [0, 0, 3, 8, 20]:
            day = today - timedelta(days=d)
            per_week_key = (day - timedelta(days=day.weekday())).isoformat()
            self.assertIn(per_week_key, per_week)
        self.assertEqual(sum(per_week.values()), 5)

    def test_active_counts_sign_ins_and_renewed_sessions(self):
        self.make_owner(ADA)
        # Ada signed in 2 hours ago; Bo signed in 40 days ago but his session was renewed 3 days ago; Cy signed in 10
        # days ago, session renewed 20 days ago; Di never signed in.
        self.owner(f"update auth.users set last_sign_in_at = now() - interval '2 hours' where id = '{ADA}';")
        self.owner(f"update auth.users set last_sign_in_at = now() - interval '40 days' where id = '{BO}';")
        self.owner(f"insert into auth.sessions (user_id, updated_at) values ('{BO}', now() - interval '3 days'), ('{BO}', now() - interval '39 days');")
        self.owner(f"insert into auth.users (id, email, last_sign_in_at) values ('{CY}', 'cy@example.com', now() - interval '10 days');")
        self.owner(f"insert into auth.sessions (user_id, updated_at) values ('{CY}', now() - interval '20 days');")
        self.owner("insert into auth.users (id, email) values ('44444444-4444-4444-8444-444444444444', 'di@example.com');")
        s = self.stats()["users"]
        self.assertEqual((s["active_1"], s["active_7"], s["active_30"], s["active_from"]), (1, 2, 3, "sessions"))

    def test_with_no_sessions_table_sign_ins_alone_are_counted_and_it_says_so(self):
        self.make_owner(ADA)
        self.owner(f"update auth.users set last_sign_in_at = now() - interval '2 hours' where id = '{ADA}';")
        self.owner(f"insert into auth.sessions (user_id, updated_at) values ('{BO}', now() - interval '1 hour');")
        self.owner("drop table auth.sessions;")
        s = self.stats()["users"]
        self.assertEqual((s["active_1"], s["active_7"], s["active_30"], s["active_from"]), (1, 1, 1, "sign-ins"))

    def test_sixty_seeded_crowds_against_a_plain_model(self):
        self.make_owner(ADA)
        for seed in range(60):
            rng = random.Random(seed)
            # Two psql calls a seed (clear and read the clock, then fill and ask): the whole suite shares a 15-minute CI job.
            now = datetime.fromisoformat(self.owner(
                "delete from auth.sessions where true; delete from auth.users where id not in (select user_id from app_owners);\n"
                f"update auth.users set created_at = now() - interval '400 days', last_sign_in_at = null where id = '{ADA}';\n"
                "select to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS.US') || '+00:00';"))
            people = []
            rows = []
            for i in range(rng.randint(0, 25)):
                # Whole minutes plus half a minute, never within 2 minutes of a window's edge or Perth midnight.
                while True:
                    made = now - timedelta(minutes=rng.randint(0, 70 * 24 * 60), seconds=30)
                    edges = [now - timedelta(days=k) for k in (1, 7, 30)]
                    local = made.astimezone(PERTH)
                    if all(abs((made - e).total_seconds()) > 120 for e in edges) and 2 < local.hour * 60 + local.minute < 24 * 60 - 2:
                        break
                signed = None if rng.random() < 0.3 else made + (now - made) * rng.random()
                renewed = [made + (now - made) * rng.random() for _ in range(rng.randint(0, 2))]
                seen = max([t for t in [signed, *renewed] if t is not None], default=None)
                if seen is not None and any(abs((seen - e).total_seconds()) < 120 for e in [now - timedelta(days=k) for k in (1, 7, 30)]):
                    seen = signed = None
                    renewed = []
                uid = f"{seed:08x}-0000-4000-8000-{i:012x}"
                people.append((made, seen))
                si = "null" if signed is None else f"'{signed.isoformat()}'"
                rows.append(f"insert into auth.users (id, email, created_at, last_sign_in_at) values ('{uid}', 'p{i}@example.com', '{made.isoformat()}', {si});")
                rows += [f"insert into auth.sessions (user_id, updated_at) values ('{uid}', '{r.isoformat()}');" for r in renewed]
            ok, out = self.pg.psql("\n".join(rows) + "\n" + "begin;\nset local role authenticated;\n\\o /dev/null\n"
                                   f"select set_config('request.jwt.claim.sub', '{ADA}', true);\n\\o\nselect admin_stats();\ncommit;")
            self.assertTrue(ok, out)
            s = json.loads(out)["users"]
            today = now.astimezone(PERTH).date()
            made_days = [m.astimezone(PERTH).date() for m, _ in people]
            model = {
                "total": len(people) + 1,
                "today": made_days.count(today),
                "week": sum(1 for m, _ in people if m > now - timedelta(days=7)),
                "month": sum(1 for d in made_days if d >= today.replace(day=1)),
                "active_1": sum(1 for _, a in people if a and a > now - timedelta(days=1)),
                "active_7": sum(1 for _, a in people if a and a > now - timedelta(days=7)),
                "active_30": sum(1 for _, a in people if a and a > now - timedelta(days=30)),
            }
            got = {k: s[k] for k in model}
            self.assertEqual(got, model, f"seed {seed}")
            days = {d["day"]: d["count"] for d in s["days"]}
            for k in range(14):
                day = today - timedelta(days=k)
                self.assertEqual(days[day.isoformat()], made_days.count(day), f"seed {seed} day {day}")
            weeks = {w["week"]: w["count"] for w in s["weeks"]}
            monday = today - timedelta(days=today.weekday())
            for k in range(8):
                start = monday - timedelta(weeks=k)
                expect = sum(1 for d in made_days if start <= d < start + timedelta(days=7))
                self.assertEqual(weeks[start.isoformat()], expect, f"seed {seed} week {start}")

    # Right now

    def one_moment(self, *steps):
        """Runs (role, uid, sql) steps in ONE transaction, so every now() in them is the same instant (a transaction's
        start) and no step can fall into the next five-minute slot; returns the last step's output. Separate psql calls
        straddled a slot edge now and then (SL merge queue, 17 Dec 2026: 3 != 4)."""
        script = ["begin;"]
        for role, uid, sql in steps:
            script += ["reset role;", "\\o /dev/null", f"select set_config('request.jwt.claim.sub', '{uid or ''}', true);", "\\o"]
            if role != "postgres":
                script.append(f"set local role {role};")
            script.append(sql)
        ok, out = self.pg.psql("\n".join(script + ["commit;"]))
        self.assertTrue(ok, out)
        return out.splitlines()[-1] if out else ""

    def test_open_now_is_the_larger_of_the_slot_just_ended_and_the_one_filling(self):
        self.make_owner(ADA)
        ask = ("authenticated", ADA, "select admin_stats();")
        tab = ("anon", None, "select count_presence();")
        # Three anonymous tabs and one signed in (which counts the same, and says nothing) in the slot now filling: 4.
        self.assertEqual(self.one_moment(("authenticated", BO, "select count_presence();")), "")
        out = self.one_moment(("postgres", None, "delete from presence_counts where true;"), tab, tab, tab,
                              ("authenticated", BO, "select count_presence();"), ask)
        self.assertEqual(json.loads(out)["now"]["open"], 4)
        # The slot before had 7 (the current one is still filling): 7.
        out = self.one_moment(("postgres", None, "delete from presence_counts where true;"), tab, tab, tab, tab,
                              ("postgres", None, "insert into presence_counts (slot, count) values (presence_slot(now()) - interval '5 minutes', 7);"), ask)
        self.assertEqual(json.loads(out)["now"]["open"], 7)
        # Ten minutes back is too old to count: still the larger of 7 and 4.
        out = self.one_moment(("postgres", None, "delete from presence_counts where true;"), tab, tab, tab, tab,
                              ("postgres", None, "insert into presence_counts (slot, count) values (presence_slot(now()) - interval '5 minutes', 7), (presence_slot(now()) - interval '10 minutes', 50);"), ask)
        self.assertEqual(json.loads(out)["now"]["open"], 7)

    def test_open_now_counts_the_same_tabs_on_either_side_of_a_slot_edge(self):
        # The edge is the database clock's own: the start of now()'s slot, all in one moment (one transaction, one now()).
        # 3 tabs 0.1 s before it and 2 tabs 0.1 s after land in two slots (edge - 5 min and edge), and open now is
        # max(3, 2) = 3, never 3 + 2 nor the 2 still filling. No fixed date, so it tests the same thing on any day.
        self.make_owner(ADA)
        edge = "presence_slot(now())"
        out = self.one_moment(
            ("postgres", None, f"insert into presence_counts (slot, count) values (presence_slot({edge} - interval '0.1 second'), 3),"
                               f" (presence_slot({edge} + interval '0.1 second'), 2);"),
            ("postgres", None, f"select string_agg(extract(epoch from {edge} - slot)::int || 's=' || count, ' ' order by slot) from presence_counts;"))
        self.assertEqual(out, "300s=3 0s=2")
        out = self.one_moment(
            ("postgres", None, "delete from presence_counts where true;"),
            ("postgres", None, f"insert into presence_counts (slot, count) values (presence_slot({edge} - interval '0.1 second'), 3),"
                               f" (presence_slot({edge} + interval '0.1 second'), 2);"),
            ("authenticated", ADA, "select admin_stats();"))
        self.assertEqual(json.loads(out)["now"]["open"], 3)

    def test_presence_keeps_only_slot_and_count_and_forgets_after_a_day(self):
        self.owner("insert into presence_counts (slot, count) values (presence_slot(now() - interval '25 hours'), 5), (presence_slot(now() - interval '23 hours'), 6);")
        self.assertTrue(self.as_role("anon", "select count_presence();")[0])
        self.assertEqual(self.owner("select count(*) from presence_counts where slot < now() - interval '1 day';"), "0")
        self.assertEqual(self.owner("select count(*) from presence_counts;"), "2")
        cols = self.owner("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'presence_counts';")
        self.assertEqual(cols, "slot,count")

    def test_a_slot_stops_at_a_million(self):
        # One moment, so the slot filled, counted into and read is the same one even on a slot edge.
        out = self.one_moment(("postgres", None, "insert into presence_counts (slot, count) values (presence_slot(now()), 1000000);"),
                              ("anon", None, "select count_presence();"),
                              ("postgres", None, "select count from presence_counts where slot = presence_slot(now());"))
        self.assertEqual(out, "1000000")

    def test_slots_are_five_minutes_on_the_clock(self):
        self.assertEqual(self.owner("select presence_slot('2026-12-12 03:04:59.9+00') at time zone 'utc';"), "2026-12-12 03:00:00")
        self.assertEqual(self.owner("select presence_slot('2026-12-12 03:05:00+00') at time zone 'utc';"), "2026-12-12 03:05:00")
        self.assertEqual(self.owner("select presence_slot('2026-12-12 23:59:59+00') at time zone 'utc';"), "2026-12-12 23:55:00")

    def test_live_sessions_and_people_active_in_the_last_ten_minutes(self):
        self.make_owner(ADA)
        self.owner(f"""
          insert into live_sessions (id, owner_id, design_name, topic, token_hash, last_active_at) values
            ('aaaaaaaa-0000-4000-8000-000000000001', '{ADA}', 'Arm', repeat('a', 32), '\\x01', now() - interval '1 minute'),
            ('aaaaaaaa-0000-4000-8000-000000000002', '{BO}', 'Old', repeat('b', 32), '\\x02', now() - interval '30 minutes');
          insert into live_members (session_id, user_id, colour, seen_at, left_at) values
            ('aaaaaaaa-0000-4000-8000-000000000001', '{ADA}', 0, now(), null),
            ('aaaaaaaa-0000-4000-8000-000000000001', '{BO}', 1, now() - interval '20 minutes', null),
            ('aaaaaaaa-0000-4000-8000-000000000002', '{BO}', 2, now(), null);
        """)
        n = self.stats()["now"]
        self.assertEqual((n["live_sessions"], n["live_people"]), (1, 1))

    # Plans

    def test_plans_and_this_months_changes_worked_by_hand(self):
        self.make_owner(ADA)
        di, ed = "44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555"
        self.owner(f"insert into auth.users (id, email) values ('{CY}', 'cy@example.com'), ('{di}', 'di@example.com'), ('{ed}', 'ed@example.com');")
        # Bo: free -> pro (new). Cy: free -> supporter (new), cancelling at period end. Di: free -> pro -> free (new,
        # cancelled). Ed: free -> pro, then the account deleted (new, cancelled as 'deleted'). Ada's AI allowance on.
        self.owner(f"update plans set plan = 'pro' where user_id = '{BO}';")
        self.owner(f"update plans set plan = 'supporter', cancels_at_period_end = true where user_id = '{CY}';")
        self.owner(f"update plans set plan = 'pro' where user_id = '{di}'; update plans set plan = 'free' where user_id = '{di}';")
        self.owner(f"update plans set plan = 'pro' where user_id = '{ed}';")
        self.owner(f"delete from auth.users where id = '{ed}';")
        self.owner(f"update ai_allowance set limit_micro_usd = 2250000 where user_id = '{ADA}';")
        # An update that leaves the plan as it was is no change.
        self.owner(f"update plans set renews_at = now() where user_id = '{BO}';")
        self.owner(f"insert into billing (user_id, stripe_customer_id, status) values ('{BO}', 'cus_Bo1', 'past_due');")
        p = self.stats()["plans"]
        self.assertEqual({k: p[k] for k in ["free", "supporter", "pro", "team", "ai", "cancelling", "past_due"]},
                         {"free": 2, "supporter": 1, "pro": 1, "team": 0, "ai": 1, "cancelling": 1, "past_due": 1})
        self.assertEqual((p["new_month"], p["cancelled_month"]), (4, 2))
        self.assertEqual(p["counted_since"], self.db_now().astimezone(PERTH).date().isoformat())
        self.assertEqual(self.owner("select string_agg(from_plan || '>' || to_plan || '=' || count, ',' order by from_plan, to_plan) from plan_changes;"),
                         "free>pro=3,free>supporter=1,pro>deleted=1,pro>free=1")
        cols = self.owner("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'plan_changes';")
        self.assertEqual(cols, "day,from_plan,to_plan,count")

    def test_last_months_changes_are_not_this_months(self):
        self.make_owner(ADA)
        self.owner("insert into plan_changes (day, from_plan, to_plan, count) values (date_trunc('month', now() at time zone 'Australia/Perth')::date - 1, 'free', 'pro', 9), (date_trunc('month', now() at time zone 'Australia/Perth')::date - 1, 'pro', 'free', 4);")
        p = self.stats()["plans"]
        self.assertEqual((p["new_month"], p["cancelled_month"]), (0, 0))

    def test_a_free_account_deleted_is_no_plan_change(self):
        self.owner(f"delete from auth.users where id = '{BO}';")
        self.assertEqual(self.owner("select count(*) from plan_changes;"), "0")

    def test_stripe_making_someone_pro_is_counted(self):
        self.make_owner(ADA)
        ok, out = self.as_role("service_role", f"select link_stripe_customer('{BO}', 'cus_Bo1'); select set_plan_from_stripe('cus_Bo1', 'sub_B1', 'active', now() + interval '30 days', false); select set_plan_from_stripe('cus_Bo1', 'sub_B1', 'canceled', null, false);")
        self.assertTrue(ok, out)
        p = self.stats()["plans"]
        self.assertEqual((p["pro"], p["new_month"], p["cancelled_month"]), (0, 1, 1))

    # Health

    def test_health_worked_by_hand(self):
        self.make_owner(ADA)
        self.owner("""insert into storage.objects (bucket_id, name, metadata) values
            ('library', 'a', '{"size": 100}'), ('library', 'b', '{"size": 23}'), ('library', 'c', '{"size": "oops"}'), ('library', 'd', null);""")
        self.owner("""insert into usage_counts (day, event, count) values
            ((now() at time zone 'utc')::date, 'feedback-sent', 2), ((now() at time zone 'utc')::date - 6, 'feedback-sent', 3),
            ((now() at time zone 'utc')::date - 7, 'feedback-sent', 50);""")
        self.owner(f"""insert into bug_report_log (sender, at) values (repeat('a', 64), now()), (repeat('a', 64), now() - interval '6 days'),
            (repeat('b', 64), now() - interval '8 days');""")
        h = self.stats()["health"]
        self.assertEqual((h["storage_bytes"], h["feedback_week"], h["reports_week"]), (123, 5, 2))
        self.assertEqual(h["database_bytes"], int(self.owner("select pg_database_size(current_database());")))

    def test_visits_today_week_and_month_worked_by_hand(self):
        self.make_owner(ADA)
        self.owner("""insert into usage_counts (day, event, count) values
            ((now() at time zone 'utc')::date, 'visit', 4), ((now() at time zone 'utc')::date - 6, 'visit', 10),
            ((now() at time zone 'utc')::date - 7, 'visit', 100), ((now() at time zone 'utc')::date - 29, 'visit', 1000),
            ((now() at time zone 'utc')::date - 30, 'visit', 10000), ((now() at time zone 'utc')::date, 'export-stl', 7);""")
        v = self.stats()["visits"]
        self.assertEqual((v["today"], v["week"], v["month"]), (4, 14, 1114))
        self.assertEqual(len(v["days"]), 14)
        self.assertEqual(v["days"][-1]["count"], 4)
        self.assertEqual(v["days"][-7]["count"], 10)
        self.assertEqual(v["days"][-8]["count"], 100)
        self.assertEqual(sum(d["count"] for d in v["days"]), 114)

    def test_an_empty_service_answers_zeros_not_nulls(self):
        self.make_owner(ADA)
        s = self.stats()
        self.assertEqual(s["now"], {"open": 0, "live_sessions": 0, "live_people": 0})
        self.assertEqual(s["health"]["storage_bytes"], 0)
        self.assertEqual(s["plans"]["new_month"], 0)
        self.assertIsNone(s["plans"]["counted_since"])
        self.assertEqual(s["visits"]["today"], 0)
        self.assertEqual(s["users"]["total"], 2)


if __name__ == "__main__":
    unittest.main()
