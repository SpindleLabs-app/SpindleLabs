"""Counting visits (supabase/migrations/20261210140000_usage_counts.sql), checked on a real PostgreSQL.

The app calls count_event(event) for a handful of anonymous events (a visit, the first body made, the tour finished,
an export); the day's total goes up by one. Nothing about a person is stored, anyone may count, nobody in a browser
may read, and only events on the fixed list are counted. Same throwaway cluster and roles as test_database.py.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import random
import unittest

from test_database import ADA, HERE, MIGRATIONS, Cluster

EVENTS = {
    "visit", "first-body", "tour-finished", "export-stl", "export-3mf", "export-obj", "export-step", "print-file",
    "laser-file", "feedback-sent", "landing-shown", "landing-start", "landing-tour", "landing-example",
}


class UsageCounts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()

    @classmethod
    def tearDownClass(cls):
        cls.pg.stop()

    def setUp(self):
        self.pg.psql("drop database if exists accounts; create database accounts;", db="postgres")
        for path in [os.path.join(HERE, "auth_stub.sql"), *MIGRATIONS]:
            with open(path, encoding="utf-8") as f:
                ok, out = self.pg.psql(f.read())
            self.assertTrue(ok, f"{os.path.basename(path)} failed to load: {out}")
        self.owner(f"insert into auth.users (id, email) values ('{ADA}', 'ada@example.com');")

    def owner(self, sql):
        ok, out = self.pg.psql(sql)
        self.assertTrue(ok, out)
        return out

    def as_role(self, role, sql, uid=None):
        claim = f"select set_config('request.jwt.claim.sub', '{uid}', true);" if uid else ""
        return self.pg.psql(f"begin;\nset local role {role};\n\\o /dev/null\nselect 1; {claim}\n\\o\n{sql}\ncommit;")

    def count(self, event, role="anon", uid=None):
        literal = "null" if event is None else "'" + event.replace("'", "''") + "'"
        ok, out = self.as_role(role, f"select count_event({literal});", uid)
        self.assertTrue(ok, out)

    def totals(self):
        rows = self.owner("select event || '=' || count from usage_counts where day = (now() at time zone 'utc')::date order by event;")
        return dict(line.split("=") for line in rows.splitlines()) if rows else {}

    def test_three_visits_and_one_export_by_hand(self):
        # Worked: visit, visit, export-stl, visit, signed in or not, make today's visit total 3 and export-stl 1.
        self.count("visit")
        self.count("visit", "authenticated", ADA)
        self.count("export-stl")
        self.count("visit")
        self.assertEqual(self.totals(), {"visit": "3", "export-stl": "1"})

    def test_the_list_is_the_documented_one(self):
        self.assertEqual(set(json.loads(self.owner("select usage_events();"))), EVENTS)

    def test_an_event_not_on_the_list_is_ignored_and_says_nothing(self):
        for bad in [None, "", "Visit", "visit ", "visit;drop table usage_counts", "x" * 41, "ada@example.com", "export-png"]:
            self.count(bad)
        self.assertEqual(self.totals(), {})
        self.assertEqual(self.owner("select count(*) from usage_counts;"), "0")

    def test_a_day_is_a_utc_day_and_yesterday_is_left_alone(self):
        self.owner("insert into usage_counts (day, event, count) values ((now() at time zone 'utc')::date - 1, 'visit', 41);")
        self.count("visit")
        self.assertEqual(self.owner("select string_agg(count::text, ',' order by day) from usage_counts where event = 'visit';"), "41,1")

    def test_a_day_stops_at_ten_million(self):
        # Worked: 9,999,999 (just under the cap) + 1 reaches 10,000,000; another stays there.
        self.owner("insert into usage_counts (day, event, count) values ((now() at time zone 'utc')::date, 'visit', 9999999);")
        self.count("visit")
        self.assertEqual(self.totals()["visit"], "10000000")
        self.count("visit")
        self.assertEqual(self.totals()["visit"], "10000000")

    def test_nobody_in_a_browser_may_read_change_or_list(self):
        for role, uid in [("anon", None), ("authenticated", ADA)]:
            for sql in ["select count(*) from usage_counts;", "insert into usage_counts (day, event, count) values (now(), 'visit', 99);",
                        "update usage_counts set count = 0 where true;", "delete from usage_counts where true;",
                        "select usage_totals(14);", "select usage_events();"]:
                ok, out = self.as_role(role, sql, uid)
                self.assertFalse(ok, f"{role} ran {sql}: {out}")
                self.assertIn("permission denied", out)

    def test_nothing_about_the_person_is_kept(self):
        # The table holds only the day, the event's name and a number: no column could hold an address, id or time.
        cols = self.owner("select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) from information_schema.columns where table_name = 'usage_counts';")
        self.assertEqual(cols, "day:date,event:text,count:bigint")
        self.count("visit", "authenticated", ADA)
        self.assertNotIn(ADA, self.owner("select string_agg(u::text, ',') from usage_counts u;"))

    def test_usage_totals_for_the_owner(self):
        self.owner("insert into usage_counts (day, event, count) select (now() at time zone 'utc')::date - g, 'visit', g + 1 from generate_series(0, 20) g;")
        rows = self.owner("select count(*) from usage_totals(14);")
        self.assertEqual(rows, "14", "today and the 13 days before")
        self.assertEqual(self.owner("select count(*) from usage_totals(null);"), "14")
        self.assertEqual(self.owner("select count(*) from usage_totals(0);"), "1", "at least today")

    def test_seeded_random_counts_match_a_simple_model(self):
        rng = random.Random(20261210)
        names = sorted(EVENTS) + ["nope", "VISIT", ""]
        model = {}
        calls = []
        for _ in range(300):
            e = rng.choice(names)
            calls.append(e)
            if e in EVENTS:
                model[e] = model.get(e, 0) + 1
        # One psql run for all 300 calls, as anon.
        sql = "\n".join(f"select count_event('{e}');" for e in calls)
        ok, out = self.as_role("anon", sql)
        self.assertTrue(ok, out)
        self.assertEqual(self.totals(), {k: str(v) for k, v in model.items()})

    def test_two_at_once_both_count(self):
        procs = [self.pg.start_as("anon", "select count_event('visit');") for _ in range(6)]
        for p in procs:
            p.communicate()
        self.assertEqual(self.totals(), {"visit": "6"})


if __name__ == "__main__":
    unittest.main()
