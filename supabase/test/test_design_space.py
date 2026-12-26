"""How much an account keeps by plan (supabase/migrations/20261226200000_design_space.sql), on a real PostgreSQL.

Same throwaway cluster, roles and helpers as test_account_limits.py. The points: Free stays 200 designs, 20 MiB and
20 versions, and its new versions run out after 30 days; Pro, the founding licence and Team have Pro's row, a setting;
and nobody loses anything when a limit comes down: every design still opens and saves no larger, and the versions
kept with Pro stay. A seeded run of saves, plan changes and lowered settings is held against a plain model.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import random
import unittest

import test_account_limits  # as with test_database: a class imported by name would be run twice
from test_database import ADA, BO, HERE, MIGRATIONS

MIB = 1024 * 1024
DAY = 24 * 60


class Space(test_account_limits.Limits):
    def setUp(self):
        super().setUp()
        self.tick = 0

    def plan(self, plan, uid=ADA):
        self.owner(f"update plans set plan = '{plan}' where user_id = '{uid}';")

    def setting(self, plan, **values):
        self.owner(f"update design_space_settings set {', '.join(f'{k} = {v}' for k, v in values.items())} where plan = '{plan}';")

    def pass_time(self, minutes):
        """The server's clock moving on: every server time already written moves back instead (and what was sent is
        forgotten: these tests are not about the hour)."""
        self.owner(f"update designs set updated_at = updated_at - interval '{minutes} minutes' where true; "
                   f"update design_versions set kept_at = kept_at - interval '{minutes} minutes', keep_until = keep_until - interval '{minutes} minutes' where true; "
                   "delete from save_usage where true;")

    def put(self, size, design=None, uid=ADA, letter=None):
        """Saves `size` bytes of one letter, into `design` when given; the answer."""
        self.tick += 1
        letter = letter or "abcdefghijklmnopqrstuvwxyz"[self.tick % 26]
        did = f"'{design}'" if design else "null"
        revision = f"(select revision from designs where id = {did})"
        at = f"'2026-01-01 00:00+00'::timestamptz + interval '{self.tick} seconds'"
        expected = self.owner(f"select {revision};") if design else "null"
        return json.loads(self.value(f"select save_design({did}, {expected}, 'Box', 'design', repeat('{letter}', {size}), null, {at});", uid))

    def again(self, design, size, times, gap=11, uid=ADA):
        """`times` saves over `design`, `gap` minutes apart: each keeps the copy it replaces."""
        for _ in range(times):
            self.pass_time(gap)
            self.assertEqual(self.put(size, design, uid)["status"], "saved")

    def versions(self, design):
        return int(self.owner(f"select count(*) from design_versions where design_id = '{design}';"))

    def times(self, design):
        return self.owner(f"select coalesce(string_agg(saved_at::text, ',' order by saved_at), '') from design_versions where design_id = '{design}';").split(",")

    def space(self, uid=ADA):
        return json.loads(self.value("select my_design_space();", uid))


class Plans(Space):
    def test_each_plan_and_its_numbers(self):
        free = {"max_designs": 200, "max_bytes": 20 * MIB, "max_design_bytes": 5 * MIB, "max_picture_bytes": 32768,
                "versions_kept": 20, "version_gap_seconds": 600, "version_days": 30}
        pro = {**free, "max_designs": 500, "max_bytes": 50 * MIB, "versions_kept": 200, "version_days": None}
        for plan, want in [("free", free), ("supporter", free), ("founding", pro), ("pro", pro), ("team", pro)]:
            self.plan(plan)
            self.assertEqual(json.loads(self.value("select design_limits();", ADA)), want, plan)
            self.assertEqual({k: v for k, v in self.space().items() if k in want}, want, plan)
        self.assertEqual(json.loads(self.value("select design_limits();", BO)), free, "nobody else's plan counts")

    def test_the_pro_space_at_its_edge(self):
        self.plan("founding")
        for _ in range(9):
            self.assertEqual(self.put(5 * MIB)["status"], "saved")
        last = self.put(5 * MIB - 1)
        self.assertEqual(last["status"], "saved", "one byte under 50 MiB, all in one hour")
        self.assertEqual(self.put(2), {"status": "full"})
        self.assertEqual(self.put(1)["status"], "saved", "exactly 50 MiB")
        self.assertEqual(self.put(1), {"status": "full"})
        self.assertFalse(self.space()["over"])

    def test_the_pro_hour_at_its_edge(self):
        self.used(ADA, 100 * MIB - 1000, 0)
        self.assertEqual(self.put(1)["why"], "rate", "40 MiB an hour on Free")
        self.plan("pro")
        self.assertEqual(self.put(1000)["status"], "saved", "exactly 100 MiB")
        self.assertEqual(self.put(1)["why"], "rate")

    def test_while_the_database_is_nearly_full_pro_keeps_20_mib(self):
        self.nearly_full()
        self.plan("pro")
        for size in (5 * MIB, 3 * MIB, 5 * MIB, 3 * MIB):
            self.assertEqual(self.put(size)["status"], "saved")
            self.owner("delete from save_usage where true;")
        self.assertEqual(self.put(4 * MIB)["status"], "saved", "exactly 20 MiB")
        self.assertEqual(self.put(1), {"status": "full", "why": "service"})

    def test_raising_the_setting_holds_from_the_next_save(self):
        self.plan("pro")
        self.setting("pro", max_bytes=5 * MIB)
        self.assertEqual(self.put(5 * MIB)["status"], "saved")
        self.assertEqual(self.put(1), {"status": "full"})
        self.setting("pro", max_bytes=5 * MIB + 1)
        self.assertEqual(self.put(1)["status"], "saved")

    def test_a_size_typed_in_the_wrong_unit_is_refused(self):
        for bad in ("max_bytes = 50", "max_bytes = 5242879", "max_bytes = 10737418241", "versions_kept = 0", "max_designs = 0", "version_days = 0", "hour_bytes = 100"):
            ok, out = self.pg.psql(f"update design_space_settings set {bad} where plan = 'pro';")
            self.assertFalse(ok, bad)
            self.assertIn("check constraint", out)
        self.setting("pro", max_bytes=10 * 1024 * MIB)
        self.assertEqual(self.owner("select max_bytes from design_space_settings where plan = 'pro';"), str(10 * 1024 * MIB))

    def test_closed_to_the_browser(self):
        for role in ("anon", "authenticated"):
            for sql in ("select * from design_space_settings;", "update design_space_settings set max_bytes = 10737418240 where plan = 'free';",
                        f"select space_plan('{ADA}');", "select save_design_core(null, null, 'a', 'design', 'a', null, now());"):
                ok, out = self.as_role(role, sql, ADA)
                self.assertFalse(ok, sql)
                self.assertIn("permission denied", out)


class Versions(Space):
    def test_free_keeps_the_newest_20_and_pro_200(self):
        self.setting("pro", versions_kept=23)  # the rule, without 200 saves
        d = self.put(10)["id"]
        self.again(d, 10, 21)
        self.assertEqual(self.versions(d), 20)
        self.plan("pro")
        self.again(d, 10, 5)
        self.assertEqual(self.versions(d), 23)

    def test_free_versions_run_out_30_days_after_they_were_replaced(self):
        d = self.put(10)["id"]
        other = self.put(10)["id"]
        self.again(d, 10, 1)
        self.pass_time(30 * DAY - 1)
        self.assertEqual(self.put(10, other)["status"], "saved")
        self.assertEqual(self.versions(d), 1, "a minute short of 30 days")
        self.pass_time(1)
        self.assertEqual(self.put(10, other)["status"], "saved")
        self.assertEqual(self.versions(d), 0)

    def test_back_after_two_months_the_design_as_it_was_left_is_kept(self):
        d = self.put(10, letter="q")["id"]
        self.again(d, 20, 1)
        left = self.owner(f"select left(body, 1) from designs where id = '{d}';")
        self.again(d, 30, 1, gap=60 * DAY)
        self.assertEqual(self.owner(f"select string_agg(left(body, 1), ',') from design_versions where design_id = '{d}';"), left)

    def test_versions_from_before_this_never_run_out(self):
        d = self.put(10)["id"]
        self.owner(f"insert into design_versions (design_id, user_id, saved_at, body, kept_at) values ('{d}', '{ADA}', '2025-01-01', 'old', '2025-01-01');")
        self.again(d, 10, 1, gap=300 * DAY)
        self.assertIn("2025-01-01 00:00:00+00", self.times(d))

    def test_pro_versions_never_run_out_and_pro_takes_on_the_ones_before_it(self):
        d = self.put(10)["id"]
        self.again(d, 10, 3)
        self.plan("pro")
        self.again(d, 10, 1, gap=29 * DAY)
        self.again(d, 10, 1, gap=400 * DAY)
        self.assertEqual(self.versions(d), 5)
        self.plan("free")
        self.again(d, 10, 1, gap=400 * DAY)
        self.assertEqual(self.versions(d), 6, "nor after Pro ends")

    def test_download_my_data_says_how_long(self):
        d = self.put(10)["id"]
        self.again(d, 10, 1)
        v = json.loads(self.value("select my_data();", ADA, "postgres"))["design_versions"]
        self.assertEqual([(x["design_id"], x["kept_with_pro"], len(x["file"])) for x in v], [(d, False, 10)])
        self.assertEqual(self.owner(f"select '{v[0]['keep_until']}'::timestamptz > now() + interval '29 days 23 hours';"), "t")


class ComingDown(Space):
    """A limit that comes down: everything stays, opens, and saves no larger."""

    def test_pro_ends_with_45_mib(self):
        self.plan("pro")
        ids = [self.put(5 * MIB)["id"] for _ in range(6)]
        self.again(ids[0], 5 * MIB, 3)
        times = self.times(ids[0])
        self.plan("free")
        s = self.space()
        # 30 MiB of designs over Free's 20; the 15 MiB of versions Pro kept are apart.
        self.assertEqual((s["bytes"], s["version_bytes"], s["pro_version_bytes"], s["over"]), (30 * MIB, 0, 15 * MIB, True))
        for d in ids:
            self.assertEqual(self.value(f"select length(get_design('{d}')->>'body');", ADA), str(5 * MIB))
        self.pass_time(61)
        self.assertEqual(self.put(1), {"status": "full"}, "nothing new")
        self.assertEqual(self.put(5 * MIB, ids[0])["status"], "saved", "the same size")
        self.assertEqual(self.put(4 * MIB, ids[1])["status"], "saved", "smaller")
        self.assertEqual(self.put(4 * MIB + 1, ids[1]), {"status": "full"}, "a byte larger")
        self.assertEqual(self.owner("select count(*) from designs;"), "6")
        self.assertTrue(set(times) <= set(self.times(ids[0])), "no version Pro kept is gone")
        for at in times:
            self.assertEqual(self.value(f"select length(get_design_version('{ids[0]}', '{at}')->>'body');", ADA), str(5 * MIB))

    def test_frees_own_versions_still_take_turns_beside_the_ones_pro_kept(self):
        self.plan("pro")
        d = self.put(10)["id"]
        self.again(d, 10, 30)
        times = self.times(d)
        self.plan("free")
        self.again(d, 10, 22)
        self.assertEqual(self.versions(d), 50)
        self.assertTrue(set(times) <= set(self.times(d)))
        self.plan("pro")
        self.again(d, 10, 1)
        self.assertEqual(self.owner("select count(*) from design_versions where not from_pro or keep_until is not null;"), "0")
        self.assertEqual(self.space()["pro_version_bytes"], 0)

    def test_too_many_designs(self):
        self.setting("free", max_designs=2)
        self.plan("pro")
        ids = [self.put(10)["id"] for _ in range(3)]
        self.assertFalse(self.space()["over"])
        self.plan("free")
        self.assertTrue(self.space()["over"])
        self.assertEqual(self.put(10), {"status": "full"})
        self.assertEqual(self.put(20, ids[0])["status"], "saved", "a design already there may grow within the space")

    def test_a_lowered_setting_deletes_nothing_to_get_under(self):
        a = self.put(MIB)["id"]
        self.again(a, MIB, 9)
        self.setting("free", max_bytes=5 * MIB, versions_kept=3)
        self.pass_time(11)
        self.assertEqual(self.put(MIB, a)["status"], "saved")
        self.assertEqual((self.versions(a), self.space()["bytes"]), (9, 10 * MIB), "the new version took the oldest's place")


class Model(Space):
    def test_a_seeded_run_against_a_plain_model(self):
        rng = random.Random(20261226)  # picks from the designs in the order made: their ids are random, so sorted by id no two runs were the same
        unit = MIB // 2
        self.owner("update design_space_settings set hour_bytes = 10737418240 where true;")
        self.owner("create or replace function public.save_limits() returns jsonb language sql immutable set search_path = '' as $$ select jsonb_build_object('hourBytes', 10737418240, 'dayBytes', 10737418240, 'nearlyFullBytes', 10737418240, 'nearlyFullHourBytes', 1, 'nearlyFullDayBytes', 1, 'nearlyFullOwnBytes', 1) $$;")
        limits = {"free": [3, 10, 3], "pro": [5, 20, 6]}  # designs, units, versions
        for p, (n, u, v) in limits.items():
            self.setting(p, max_designs=n, max_bytes=u * unit, versions_kept=v)
        plan, designs, seen = "free", {}, {"full": 0, "saved": 0, "kept": 0}
        # designs: id -> [units, {second saved: [units, minutes since kept, from pro, minutes left or None]}, second saved, minutes stood]
        for step in range(160):
            pro = plan != "free"
            n_max, u_max, v_max = limits["pro" if pro else "free"]
            do = rng.random()
            if do < 0.1:
                plan = rng.choice(["free", "pro", "founding"])
                self.plan(plan)
                continue
            if do < 0.14:
                which = rng.choice(["free", "pro"])
                limits[which][1] = rng.randrange(10, 24)
                limits[which][2] = rng.randrange(1, 8)
                self.setting(which, max_bytes=limits[which][1] * unit, versions_kept=limits[which][2])
                continue
            if do < 0.2 and designs:
                gone = rng.choice(list(designs))
                self.assertEqual(self.value(f"select delete_design('{gone}');", ADA), "t")
                del designs[gone]
                continue
            minutes = rng.choice([11, 60, 9 * DAY, 20 * DAY])
            self.pass_time(minutes)
            for d in designs.values():
                d[3] += minutes
                for v in d[1].values():
                    v[1] += minutes
                    v[3] = None if v[3] is None else v[3] - minutes
            pick = rng.choice(list(designs)) if designs and rng.random() < 0.7 else None
            size = rng.randrange(1, 9)
            answer = self.put(size * unit, pick)
            old = designs[pick][0] if pick else 0
            total = sum(d[0] for d in designs.values())
            want = "saved"
            if (pick is None and len(designs) >= n_max) or (size > old and total - old + size > u_max):
                want = "full"
            self.assertEqual(answer["status"], want, f"step {step}")
            seen[want] += 1
            if want == "full":
                continue
            counts = lambda v: pro or not v[2]
            counted = lambda: [(v[1], -at, i) for i, d in designs.items() for at, v in d[1].items() if counts(v)]
            room = max(u_max, total + sum(v[0] for d in designs.values() for v in d[1].values() if counts(v)))
            if pick is None:
                designs[answer["id"]] = [size, {}, self.tick, 0]
            else:
                d = designs[pick]
                v_room = max(v_max, sum(counts(v) for v in d[1].values()))
                d[1][d[2]] = [d[0], d[3], pro, None if pro else 30 * DAY]
                for at, _ in sorted(((at, v) for at, v in d[1].items() if counts(v)), key=lambda x: (x[1][1], -x[0]))[v_room:]:
                    del d[1][at]
                designs[pick] = [size, d[1], self.tick, 0]
            for d in designs.values():
                for at in list(d[1]):
                    if pro:
                        d[1][at][2:] = [True, None]
                    elif d[1][at][3] is not None and d[1][at][3] <= 0:
                        del d[1][at]
            while sum(d[0] + sum(v[0] for v in d[1].values() if counts(v)) for d in designs.values()) > room and counted():
                _, at, i = max(counted())
                del designs[i][1][-at]
            seen["kept"] += sum(v[2] for d in designs.values() for v in d[1].values()) if not pro else 0
            got = self.owner("select coalesce(string_agg(design_id || ' ' || extract(epoch from saved_at - '2026-01-01 00:00+00')::integer || ' ' || bytes || ' ' || from_pro, ',' order by design_id, saved_at), '') from design_versions;")
            mine = ",".join(f"{i} {at} {v[0] * unit} {str(v[2]).lower()}" for i in sorted(designs) for at, v in sorted(designs[i][1].items()))
            self.assertEqual(got, mine, f"step {step}")
        for what, n in seen.items():
            self.assertGreater(n, 10, f"the run met too little of: {what}")


def changed(cls, find, replace):
    """`cls` on a database whose design space migration has its one `find` replaced."""
    sources = []
    for path in [os.path.join(HERE, "auth_stub.sql"), *MIGRATIONS]:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        if path.endswith("_design_space.sql"):
            assert text.count(find) == 1, (text.count(find), find)
            text = text.replace(find, replace)
        sources.append((os.path.basename(path), text))

    class Changed(cls):
        @classmethod
        def setUpClass(c):
            super().setUpClass()
            fresh = c.pg.fresh
            c.pg.fresh = lambda: fresh(sources)
    return Changed


class Breaks(unittest.TestCase):
    """Each rule broken on purpose, and the test that must notice. The first six are of save_design as
    20261222190000_account_limits.sql wrote it, replaced here."""

    SAVING, NEARLY = test_account_limits.SavingDesigns, test_account_limits.NearlyFull
    BREAKS = [
        ("day not checked", "'nearlyFullDayBytes' else 'dayBytes' end))::bigint)", "'nearlyFullDayBytes' else 'dayBytes' end))::bigint * 2)", SAVING, "test_the_day_at_its_edge"),
        ("refused saves counted", "  if answer->>'status' = 'saved' then\n    perform public.save_count(who_key", "  if true then\n    perform public.save_count(who_key", SAVING, "test_only_saves_that_are_kept_count"),
        ("counted before the lock", "  select keep_designs into keep from public.profiles where id = me for update;\n  -- Off,", "  select keep_designs into keep from public.profiles where id = me;\n  -- Off,", SAVING, "test_two_saves_at_once_cannot_both_have_the_last_room"),
        ("own room not checked", "if new_bytes > old_bytes and used - old_bytes + new_bytes > coalesce", "if false and used - old_bytes + new_bytes > coalesce", NEARLY, "test_each_person_has_a_small_room_of_their_own"),
        ("kept picture forgotten", "case when p_picture is null then coalesce", "case when false then coalesce", NEARLY, "test_a_design_over_the_room_can_be_saved_smaller_or_the_same_never_larger"),
        ("any save over the room refused", "if new_bytes > old_bytes and used - old_bytes + new_bytes > coalesce", "if used - old_bytes + new_bytes > coalesce", NEARLY, "test_a_design_over_the_room_can_be_saved_smaller_or_the_same_never_larger"),
        ("a founder has Free's space", "('founding', 'pro', 'team')", "('pro', 'team')", Plans, "test_each_plan_and_its_numbers"),
        ("Pro's own hour ignored", "coalesce(mine.hour_bytes, ", "coalesce(null::bigint, ", Plans, "test_the_pro_hour_at_its_edge"),
        ("Pro's own room ignored", "coalesce(mine.nearly_full_own_bytes, ", "coalesce(null::bigint, ", Plans, "test_while_the_database_is_nearly_full_pro_keeps_20_mib"),
        ("no smaller save over the space", "if new_bytes > old_bytes and used - old_bytes + new_bytes > (lim", "if used - old_bytes + new_bytes > (lim", ComingDown, "test_pro_ends_with_45_mib"),
        ("Pro's versions deleted for room", "where user_id = me and (paid or not from_pro) order by kept_at", "where user_id = me order by from_pro desc, kept_at", Model, "test_a_seeded_run_against_a_plain_model"),
        ("Pro's versions count for Free", "from public.design_versions where user_id = me and (paid or not from_pro)) into used;", "from public.design_versions where user_id = me) into used;", Model, "test_a_seeded_run_against_a_plain_model"),
        ("Pro's versions deleted past the newest 20", "where design_id = p_id and (paid or not from_pro) and saved_at not in", "where design_id = p_id and saved_at not in", ComingDown, "test_frees_own_versions_still_take_turns_beside_the_ones_pro_kept"),
        ("Free's end date never set", "make_interval(days => (lim->>'version_days')::integer)", "null::interval", Versions, "test_free_versions_run_out_30_days_after_they_were_replaced"),
        ("Pro doesn't take on earlier versions", "set from_pro = true, keep_until = null where user_id = me and (not", "set from_pro = from_pro where user_id = me and (not", Versions, "test_pro_versions_never_run_out_and_pro_takes_on_the_ones_before_it"),
        ("deleted to get under the space", "exit when used <= room;", "exit when used <= (lim->>'max_bytes')::bigint;", ComingDown, "test_a_lowered_setting_deletes_nothing_to_get_under"),
        ("deleted to get under the number", "limit versions_room);", "limit (lim->>'versions_kept')::integer);", ComingDown, "test_a_lowered_setting_deletes_nothing_to_get_under"),
    ]

    def test_each_break_fails_its_test(self):
        for name, find, replace, base, test in self.BREAKS:
            with self.subTest(name):
                cls = changed(base, find, replace)
                result = unittest.TestResult()
                cls.setUpClass()
                try:
                    cls(test).run(result)
                finally:
                    cls.tearDownClass()
                self.assertGreater(len(result.failures) + len(result.errors), 0, f"breaking '{name}' went unnoticed")


if __name__ == "__main__":
    unittest.main()
