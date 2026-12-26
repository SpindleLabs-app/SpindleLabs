"""The limits and lock order of supabase/migrations/20261222190000_account_limits.sql, checked on a real PostgreSQL.

Same throwaway cluster and roles as test_database.py. Limits are tried either side of their edge, with the numbers
worked by hand from save_limits(); the lock order is checked by holding the person's profile row in one session and
looking, from another, at which rows the waiting request has already taken.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import random
import re
import time
import unittest

from test_database import ADA, BO, HERE, MIGRATIONS
from test_security_1211 import CY, MIB, OZ, Base, q

TAB = "7ab00000-0000-4000-8000-00000000ada0"
NOW = "select date_bin('5 minutes', now(), 'epoch')"


class Limits(Base):
    def setUp(self):
        # Saves are counted by five minutes of the clock: a test starting in the last seconds of one waits for the next.
        left = 300 - time.time() % 300
        if left < 12:
            time.sleep(left + 0.1)
        super().setUp()

    def save(self, body, uid=ADA, design=None, revision=None, picture=None):
        """save_design of `body` (SQL text); a number means that many bytes."""
        body = f"repeat('x', {body})" if isinstance(body, int) else body
        pid = f"'{design}'" if design else "null"
        pic = f"'data:image/png;base64,' || repeat('A', {picture - 22})" if picture else "null"
        return json.loads(self.value(f"select save_design({pid}, {revision or 'null'}, 'Box', 'design', {body}, {pic}, now());", uid))

    def used(self, uid, bytes_, minutes_ago, kind="designs"):
        self.owner(f"insert into save_usage (who, kind, slot, bytes) select identity_key('{uid}'), '{kind}', ({NOW}) - interval '{minutes_ago} minutes', {bytes_};")

    def nearly_full(self, database_bytes=0):
        """save_limits() with nearlyFullBytes at `database_bytes` (0: the database is past it)."""
        ok, out = self.pg.psql("select prosrc from pg_proc where proname = 'save_limits';")
        self.assertTrue(ok)
        self.assertRegex(out, r"'nearlyFullBytes', \d+::bigint")
        out = re.sub(r"(?<='nearlyFullBytes', )\d+(?=::bigint)", str(database_bytes), out)
        self.owner(f"create or replace function public.save_limits() returns jsonb language sql immutable set search_path = '' as $f$ {out} $f$;")


class SavingDesigns(Limits):
    def test_the_limits(self):
        self.assertEqual(json.loads(self.owner("select save_limits();")), {
            "hourBytes": 40 * MIB, "dayBytes": 200 * MIB, "nearlyFullBytes": 250_000_000, "nearlyFullHourBytes": 8 * MIB,
            "nearlyFullDayBytes": 40 * MIB, "nearlyFullOwnBytes": 4 * MIB, "otherHourBytes": 8 * MIB, "otherDayBytes": 40 * MIB})

    def test_a_full_account_goes_up_in_one_go(self):
        # 20 MiB is all an account holds: four designs of 5 MiB, straight after one another.
        for _ in range(4):
            self.assertEqual(self.save(5 * MIB)["status"], "saved")
        # The fifth is the person's own space, not a limit on time: the answer says nothing else.
        self.assertEqual(self.save(1), {"status": "full"})
        self.assertEqual(self.owner("select sum(bytes) from save_usage;"), str(20 * MIB))

    def test_the_hour_at_its_edge(self):
        self.used(ADA, 40 * MIB - 1000, 0)
        self.assertEqual(self.save(1000)["status"], "saved", "exactly 40 MiB")
        a = self.save(1)
        self.assertEqual((a["status"], a["why"]), ("full", "rate"))
        self.assertEqual(self.owner("select count(*) from designs;"), "1", "nothing kept, and what was there stays")
        self.assertEqual(self.save(1, BO)["status"], "saved", "someone else is not held back")

    def test_when_to_try_again(self):
        # 30 MiB 50 minutes ago, 8 MiB 20 minutes ago: 2 MiB fits now; 3 MiB once the 30 have passed (10 minutes);
        # and with 38 MiB more, not until both have (40 minutes).
        self.used(ADA, 30 * MIB, 50)
        self.used(ADA, 8 * MIB, 20)
        at = lambda b: self.owner(f"select extract(epoch from save_fits_at(identity_key('{ADA}'), 'designs', {b}, interval '1 hour', {40 * MIB}) - ({NOW})) / 60;")
        self.assertEqual(at(2 * MIB), "")
        self.assertEqual(float(at(3 * MIB)), 10)
        self.assertEqual(float(at(32 * MIB)), 10, "32 + 8 is exactly 40")
        self.assertEqual(float(at(32 * MIB + 1)), 40)
        self.assertIn("retry_at", self.save(3 * MIB))
        self.owner("update save_usage set slot = slot - interval '10 minutes' where true;")
        self.assertEqual(self.save(3 * MIB)["status"], "saved", "and it goes at the time it said")

    def test_the_day_at_its_edge(self):
        for hours in range(2, 7):
            self.used(ADA, 40 * MIB - (1000 if hours == 6 else 0), hours * 60)
        self.assertEqual(self.save(1000)["status"], "saved", "exactly 200 MiB in the day")
        a = self.save(1)
        self.assertEqual((a["status"], a["why"]), ("full", "rate"))
        # The oldest, six hours ago, passes in eighteen hours.
        left = float(self.owner(f"select extract(epoch from '{a['retry_at']}'::timestamptz - ({NOW})) / 3600;"))
        self.assertEqual(left, 18)

    def test_the_wait_matches_a_simple_model(self):
        rng = random.Random(20261222)
        for case in range(40):
            self.owner("delete from save_usage where true;")
            slots = {rng.randrange(0, 80, 5): rng.randrange(1, 100) for _ in range(rng.randrange(0, 8))}
            for ago, b in slots.items():
                self.used(ADA, b, ago)
            want, limit = rng.randrange(1, 120), 120
            # Minute by minute from now: the first at which what is younger than an hour, and this, fit.
            wait = next(m for m in range(0, 61) if sum(b for ago, b in slots.items() if ago + m < 60) + want <= limit)
            # `now` sits inside its five minutes, so a slot 60 minutes old counts as passed, as here.
            got = self.owner(f"select extract(epoch from save_fits_at(identity_key('{ADA}'), 'designs', {want}, interval '1 hour', {limit}) - ({NOW})) / 60;")
            self.assertEqual(got == "", wait == 0, f"case {case}: {slots} + {want}")
            self.assertEqual(float(got or 0), wait, f"case {case}: {slots} + {want}")

    def test_only_saves_that_are_kept_count(self):
        d = self.save(100)
        self.save(100, design=d["id"], revision=7)  # changed
        self.save(5 * MIB + 1)  # too big
        self.save(100, design="0e000000-0000-4000-8000-000000000000", revision=1)  # gone
        self.assertEqual(self.owner("select sum(bytes) from save_usage;"), "100")
        self.assertEqual(self.save(200, design=d["id"], revision=1, picture=300)["status"], "saved")
        self.assertEqual(self.owner("select sum(bytes) from save_usage;"), "600", "the picture counts too")

    def test_other_answers_come_as_before_past_the_limit(self):
        self.used(ADA, 40 * MIB, 0)
        self.assertEqual(self.save(5 * MIB + 32768 + 1), {"status": "too-big"})
        self.owner(f"update profiles set keep_designs = false where id = '{ADA}';")
        self.assertEqual(self.save(10), {"status": "off"})

    def test_a_new_account_with_the_same_address_carries_on_the_count(self):
        uid = self.new_account("again@example.com")
        self.used(uid, 40 * MIB, 0)
        self.delete_account(uid)
        again = self.new_account("Again@example.com")
        self.assertEqual(self.save(1, again)["why"], "rate")

    def test_two_saves_at_once_cannot_both_have_the_last_room(self):
        self.used(ADA, 40 * MIB - 1000, 0)
        sql = "select save_design(null, null, 'Box', 'design', repeat('x', 1000), null, now())->>'status';"
        first = self.pg.start_as("authenticated", sql + " select pg_sleep(1);", ADA)
        self.pg.wait_for_sleep()
        second = self.pg.start_as("authenticated", sql, ADA)
        self.assertEqual([first.communicate()[0].strip(), second.communicate()[0].strip()], ["saved", "full"])

    def test_day_old_counts_go_and_the_person_sees_their_own(self):
        self.used(BO, 5, 25 * 60)
        self.used(ADA, 6, 23 * 60)
        self.save(7)
        self.assertEqual(self.owner("select string_agg(bytes::text, ',' order by slot) from save_usage;"), "6,7")
        mine = json.loads(self.value("select my_data();", ADA, "postgres"))["bytes_saved_last_day"]
        self.assertEqual([(m["kind"], m["bytes"]) for m in mine], [("designs", 6), ("designs", 7)])
        self.assertEqual(json.loads(self.value("select my_data();", BO, "postgres"))["bytes_saved_last_day"], [])

    def test_the_browser_reads_and_runs_none_of_it(self):
        for role in ("anon", "authenticated"):
            for sql in ("select * from save_usage;", "select save_limits();", "select save_count('a', 'other', 1);", "select save_other_busy(1);",
                        "select save_settings_core('{}', 0);", "select save_prints_core('[]');", "select lapsed_customers(5);", "select my_data_part_save_usage();"):
                ok, out = self.as_role(role, sql, ADA)
                self.assertFalse(ok, sql)
                self.assertIn("permission denied", out)


class NearlyFull(Limits):
    """Past nearlyFullBytes small designs still save, and nobody takes the rest."""

    def test_at_the_size_it_starts(self):
        self.nearly_full(10**15)
        self.assertEqual(self.save(4 * MIB + 1)["status"], "saved")
        self.nearly_full(0)
        self.assertEqual(self.save(4 * MIB + 1, BO), {"status": "full", "why": "service"})

    def test_each_person_has_a_small_room_of_their_own(self):
        self.nearly_full()
        self.assertEqual(self.save(4 * MIB - 1000)["status"], "saved")
        self.assertEqual(self.save(1000)["status"], "saved", "exactly 4 MiB")
        self.assertEqual(self.save(1), {"status": "full", "why": "service"})
        self.assertEqual(self.save(100_000, BO)["status"], "saved")

    def test_a_design_over_the_room_can_be_saved_smaller_or_the_same_never_larger(self):
        d = self.save(5 * MIB - 1000, picture=1000)
        self.owner("delete from save_usage where true;")
        self.nearly_full()
        self.assertEqual(self.save(5 * MIB - 999, design=d["id"], revision=1), {"status": "full", "why": "service"}, "one byte more, with the kept picture")
        self.assertEqual(self.save(5 * MIB - 1000, design=d["id"], revision=1)["status"], "saved")
        self.owner("delete from save_usage where true;")
        self.assertEqual(self.save(4 * MIB, design=d["id"], revision=2)["status"], "saved")

    def test_the_smaller_hour_and_day(self):
        self.nearly_full()
        self.used(ADA, 8 * MIB - 10, 0)
        self.assertEqual(self.save(10)["status"], "saved")
        self.assertEqual(self.save(1)["why"], "rate")
        for h in range(2, 7):
            self.used(BO, 8 * MIB, h * 60)
        self.assertEqual(self.save(1, BO)["why"], "rate")

    def test_past_the_ceiling_the_answer_says_it_is_not_the_persons_space(self):
        self.owner("create or replace function public.project_limits() returns jsonb language sql immutable set search_path = '' as $$ select jsonb_build_object('maxDatabaseBytes', 1) $$;")
        self.assertEqual(self.save(1), {"status": "full", "why": "service"})


class SettingsAndPrints(Limits):
    PRINT = {"id": "aaaaaaaa-0000-4000-8000-000000000001", "made_at": "2026-12-20T01:00:00Z", "name": "Box", "settings": "", "grams": 1, "minutes": 2, "result": "well", "problem": None, "note": "", "updated_at": "2026-12-20T01:00:00Z"}

    def settings(self, n, revision=0):
        return json.loads(self.value(f"select save_settings(jsonb_build_object('spindlelabs.x', repeat('x', {n})), {revision});", ADA))

    def prints(self):
        return json.loads(self.value(f"select save_prints({q(json.dumps([self.PRINT]))}::jsonb);", ADA))

    def test_both_share_an_hour_and_a_day_apart_from_designs(self):
        self.used(ADA, 40 * MIB, 0)
        self.assertEqual(self.settings(1000)["status"], "saved")
        self.assertEqual(self.prints()["status"], "done")
        sent = int(self.owner(f"select octet_length(jsonb_build_object('spindlelabs.x', repeat('x', 1000))::text) + octet_length({q(json.dumps([self.PRINT]))}::jsonb::text);"))
        self.assertEqual(self.owner("select sum(bytes) from save_usage where kind = 'other';"), str(sent))
        self.owner(f"update save_usage set bytes = {8 * MIB} where kind = 'other';")
        self.assertEqual(self.settings(1000, 1), {"status": "busy"})
        self.assertEqual(self.prints(), {"status": "busy"})
        self.assertEqual(self.owner("select revision from account_settings;"), "1")
        self.owner("update save_usage set slot = slot - interval '60 minutes' where true;")
        self.assertEqual(self.settings(1000, 1)["status"], "saved")
        for h in range(2, 6):
            self.used(ADA, 8 * MIB, h * 60, "other")
        self.assertEqual(self.prints(), {"status": "busy"}, "the day")

    def test_their_own_answers_stay(self):
        self.used(ADA, 8 * MIB, 0, "other")
        self.assertEqual(self.settings(3 * MIB), {"status": "too-big"})
        ok, out = self.as_role("authenticated", "select save_settings('{}', 0);")
        self.assertFalse(ok)
        self.assertIn("not signed in", out)


class Payments(Base):
    def paid(self, uid, plan, customer=None, renews="now() + interval '20 days'"):
        self.owner(f"update plans set plan = '{plan}', renews_at = {renews}, cancels_at_period_end = true, updated_at = now() where user_id = '{uid}';")
        if customer:
            self.owner(f"insert into billing (user_id, stripe_customer_id) values ('{uid}', '{customer}');")

    def plan(self, uid):
        return self.owner(f"select plan || '|' || coalesce(renews_at::text, '-') || '|' || cancels_at_period_end from plans where user_id = '{uid}';")

    def test_forgetting_payments_ends_the_plan_they_paid_for(self):
        for uid, plan in ((ADA, "pro"), (BO, "supporter"), (CY, "team")):
            self.paid(uid, plan, f"cus_{plan}")
            self.value(f"select forget_billing('{uid}');", role="service_role")
        self.assertEqual((self.plan(ADA), self.plan(BO)), ("free|-|false",) * 2)
        self.assertTrue(self.plan(CY).startswith("team|"))
        self.assertEqual(self.owner("select count(*) from billing;"), "0")

    def test_plans_long_past_their_renewal(self):
        day = lambda n: f"now() - interval '{n} days'"
        self.paid(ADA, "pro", "cus_ada", day(13))
        self.paid(BO, "pro", "cus_bo", day(15))
        self.paid(CY, "supporter", None, day(15))
        self.paid(OZ, "team", None, day(15))
        ask = lambda n=5: json.loads(self.value(f"select lapsed_customers({n});", role="service_role"))
        self.assertEqual(ask(), ["cus_bo"], "13 days is still in time")
        self.assertTrue(self.plan(BO).startswith("pro|"), "Stripe decides, not the date")
        self.assertEqual(self.plan(CY), "free|-|false", "nothing linked can be paying")
        self.assertTrue(self.plan(OZ).startswith("team|"))
        self.owner(f"update plans set renews_at = {day(20)} where user_id = '{ADA}'; update plans set updated_at = now() - interval '1 hour' where user_id = '{ADA}';")
        self.assertEqual(ask(1), ["cus_ada"], "longest since looked at first")
        self.assertEqual(ask(-1), [])


class ProfileFirst(Base):
    """Each request waits for the person's profile row before it has taken any other row another request may want."""

    def waits_holding_nothing(self, sql, row, uid=ADA):
        hold = self.pg.start_as("postgres", f"select 1 from public.profiles where id = '{uid}' for update; select pg_sleep(2);")
        self.pg.wait_for_sleep()
        ask = self.pg.start_as("authenticated", sql, uid)
        end = time.monotonic() + 10
        while self.owner("select count(*) from pg_stat_activity where wait_event_type = 'Lock';") == "0":
            self.assertLess(time.monotonic(), end, "never waited for the profile row")
            self.assertIsNone(ask.poll(), "finished without taking the profile row")
            time.sleep(0.02)
        got = self.owner(f"select count(*) from (select 1 from {row} for update skip locked) x;")
        hold.communicate()
        out, err = ask.communicate()
        self.assertEqual(ask.returncode, 0, err)
        self.assertEqual(got, "1", "the row was already taken")
        return out.strip()

    def test_deleting_the_account(self):
        self.waits_holding_nothing("select delete_my_account();", f"auth.users where id = '{ADA}'")
        self.assertEqual(self.owner(f"select count(*) from auth.users where id = '{ADA}';"), "0")

    def test_deleting_the_print_log(self):
        self.owner(f"insert into print_log (user_id, id, made_at, name, settings, result, note, updated_at) values ('{ADA}', gen_random_uuid(), now(), 'p', '', 'well', '', now());")
        self.assertEqual(self.waits_holding_nothing("select delete_my_print_log();", "print_log"), "t")

    def friends(self):
        self.owner(f"insert into friend_codes (user_id, code) values ('{ADA}', 'AAAAAAAAAA'), ('{BO}', 'BBBBBBBBBB');"
                   f"insert into friend_requests (id, from_user, to_user, code) values ('b1000000-0000-4000-8000-000000000001', '{BO}', '{ADA}', 'AAAAAAAAAA');")

    def test_turning_friends_off(self):
        self.friends()
        self.assertEqual(self.waits_holding_nothing("select set_friends(false);", f"friend_codes where user_id = '{ADA}'"), "off")

    def test_accepting_and_asking(self):
        self.friends()
        # An expired request, which accepting tidies away.
        self.owner(f"insert into friend_requests (from_user, to_user, code, sent_at) values ('{CY}', '{ADA}', 'AAAAAAAAAA', now() - interval '31 days');")
        self.assertEqual(self.waits_holding_nothing("select accept_friend_request('b1000000-0000-4000-8000-000000000001');", f"friend_requests where from_user = '{CY}'"), "friends")
        self.assertEqual(self.waits_holding_nothing("select send_friend_request('BBBBB BBBBB');", f"friend_codes where user_id = '{ADA}'"), "already")

    def test_tidying_never_waits_for_another_request(self):
        self.friends()
        self.owner("update friend_requests set sent_at = now() - interval '31 days' where true;")
        hold = self.pg.start_as("postgres", "select 1 from public.friend_requests for update; select pg_sleep(1.5);")
        self.pg.wait_for_sleep()
        self.value("select my_friends();", ADA, before="set local lock_timeout = '300ms';")
        hold.communicate()
        self.value("select my_friends();", ADA)
        self.assertEqual(self.owner("select count(*) from friend_requests;"), "0", "it goes the next time")


class SizeFirst(Base):
    BIG = "repeat(' ', 10000000)"

    def quickly(self, sql, uid=ADA):
        # The clean-up of 10 MB took seconds here; its length alone takes milliseconds.
        return self.value(sql, uid, before="set local statement_timeout = '250ms';")

    def test_friends(self):
        self.assertEqual(self.quickly(f"select send_friend_request({self.BIG});"), "off")
        self.owner(f"insert into friend_codes (user_id, code) values ('{ADA}', 'AAAAAAAAAA');")
        self.assertEqual(self.quickly(f"select send_friend_request({self.BIG});"), "bad")
        self.assertEqual(self.value("select send_friend_request(null);", ADA), "bad")
        self.assertEqual(self.value("select send_friend_request(' AAAAA-AAAAA ' || repeat(' ', 987));", ADA), "self", "1,000 bytes")
        self.assertEqual(self.value("select send_friend_request(' AAAAA-AAAAA ' || repeat(' ', 988));", ADA), "bad", "1,001")

    def test_live(self):
        start = lambda name: json.loads(self.quickly(f"select live_start({name}, '{TAB}');"))["status"]
        self.assertEqual(start(self.BIG), "off")
        self.owner(f"insert into community_testers (user_id) values ('{ADA}');")
        self.assertEqual(start(self.BIG), "bad")
        self.assertEqual(start("'Box' || repeat(U&'\\200B', 1332)"), "started", "3,999 bytes of which three show")
        self.assertEqual(start("'Boxes' || repeat(U&'\\200B', 1332)"), "bad", "4,001 bytes")
        self.assertEqual(start("null"), "bad")


class LibraryTags(Base):
    def setUp(self):
        super().setUp()
        self.owner("update share_switch set sharing_on = true where true;")

    def publish(self, tags):
        # As the data API reads a request's JSON.
        body = json.dumps({"t": tags})
        return json.loads(self.value(f"select begin_publish('Bracket', '', 'CC-BY-4.0', r.t, null) from json_to_record({q(body)}) r(t text[]);", ADA))["status"]

    def test_one_plain_list_of_at_most_eight(self):
        eight = [f"tag-{i}" for i in range(8)]
        for tags, want in (([], "ready"), (["aa"], "ready"), (eight, "ready"), (eight + ["tag-8"], "bad"), (["aa", "aa"], "bad"), (None, "bad"),
                           ([["aa"]], "bad"), ([["aa"] * 9], "bad"), ([["aa"], ["aa"]], "bad"), (["aa", None], "bad"), (["a"], "bad")):
            self.assertEqual(self.publish(tags), want, tags)

    def test_the_table_refuses_it_too(self):
        ok, out = self.pg.psql(f"insert into library_entries (user_id, title, licence, tags) values ('{ADA}', 'x', 'CC0-1.0', '{{{{aa,aa}}}}');")
        self.assertFalse(ok)
        self.assertIn("library_entries_tags_flat", out)


class Claims(Base):
    """A link is up again after a rejected claim only when claims alone kept it down."""

    def setUp(self):
        super().setUp()
        self.owner("update share_switch set sharing_on = true where true;")
        self.link = json.loads(self.value("select share_design('Box', '{}', null);", ADA))["id"]

    def server(self, sql):
        return self.value(f"select {sql};", role="service_role")

    def up(self):
        return self.value(f"select open_share('{self.link}') is not null;", BO) == "t"

    def claim(self):
        return self.server(f"record_claim('{self.link}', 'c', 'c@x', 'w', 'mod')")

    def decide(self, claim, outcome):
        self.assertEqual(self.server(f"decide_claim({claim}, '{outcome}', 'mod', 'n')"), "t")

    def act(self, what):
        return self.server(f"decide_share('{self.link}', '{what}', 'mod', 'n')")

    def test_claims_alone(self):
        one, two = self.claim(), self.claim()
        self.assertFalse(self.up())
        self.decide(one, "rejected")
        self.assertFalse(self.up(), "one still open")
        self.decide(two, "rejected")
        self.assertTrue(self.up())

    def test_another_claim_was_upheld(self):
        one, two = self.claim(), self.claim()
        self.decide(two, "upheld")
        self.decide(one, "rejected")
        self.assertFalse(self.up())

    def test_a_moderator_took_it_down_before_the_claim(self):
        self.decide(self.claim(), "rejected")
        self.assertTrue(self.up())
        self.assertEqual(self.act("take-down"), "t")
        self.decide(self.claim(), "rejected")
        self.assertFalse(self.up())

    def test_a_moderator_takes_it_down_during_the_claim(self):
        c = self.claim()
        self.assertEqual(self.act("take-down"), "t", "counted, and in the record")
        self.assertEqual(self.act("take-down"), "f", "the second changes nothing")
        self.decide(c, "rejected")
        self.assertFalse(self.up())

    def test_the_owners_remove_share_during_the_claim(self):
        c = self.claim()
        self.assertEqual(self.server(f"remove_share('{self.link}')"), "t")
        self.decide(c, "rejected")
        self.assertFalse(self.up())

    def test_the_account_is_held_with_its_links_during_the_claim(self):
        c = self.claim()
        self.server(f"hold_account('{ADA}', null, 'r', true, 'mod', 'n')")
        self.decide(c, "rejected")
        self.server(f"end_hold('{ADA}', 'mod', 'n')")
        self.assertFalse(self.up())

    def test_put_back_after_an_upheld_claim_then_a_false_one(self):
        self.decide(self.claim(), "upheld")
        self.assertEqual(self.act("put-back"), "t")
        self.decide(self.claim(), "rejected")
        self.assertTrue(self.up())

    def test_turned_off_by_its_owner_stays_off(self):
        c = self.claim()
        self.value(f"select unshare('{self.link}');", ADA)
        self.decide(c, "rejected")
        self.assertFalse(self.up())


class Reports(Base):
    def test_the_day_holds_however_many_come_at_once(self):
        self.owner("update share_switch set sharing_on = true where true;")
        self.owner(f"insert into shares (id, user_id, name, body) select ('a0000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '{BO}', 's', 'b' from generate_series(1, 60) g;"
                   f"insert into share_reports (share_id, reporter, kind, reason) select id, '{ADA}', 'other', '' from shares order by id limit 48;")
        report = lambda n: f"select report_share('a0000000-0000-4000-8000-{n:012d}', 'other', '');"
        first = self.pg.start_as("authenticated", report(50) + " select pg_sleep(1.5);", ADA)
        self.pg.wait_for_sleep()
        rest = [self.pg.start_as("authenticated", report(n), ADA) for n in range(51, 59)]
        answers = [p.communicate()[0].strip() for p in (first, *rest)]
        self.assertEqual(sorted(answers), ["enough"] * 7 + ["kept"] * 2)
        self.assertEqual(self.owner("select count(*) from share_reports;"), "50")
        self.assertEqual(self.value(report(1), role="anon"), "kept", "signed out, as before")


class PreviewPeople(Base):
    def test_the_300th_person(self):
        self.value("select set_preview_password('printer-goblin-42');", OZ)
        self.owner("insert into preview_password_tries (who) select encode(sha256(g::text::bytea), 'hex') from generate_series(1, 299) g;")
        self.assertEqual(self.value("select enter_preview_password('printer-goblin-42');", ADA), "in")
        self.owner("insert into preview_password_tries (who) values (repeat('a', 64));")
        self.assertEqual(self.value("select enter_preview_password('printer-goblin-42');", BO), "busy")


def changed(cls, find=None, replace=None):
    """`cls` on a database whose account_limits migration has `find` replaced (or, with no `find`, is left out)."""
    sources = []
    for path in [os.path.join(HERE, "auth_stub.sql"), *MIGRATIONS]:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        if path.endswith("_account_limits.sql"):
            if find is None:
                continue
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


class DeliberateBreaks(unittest.TestCase):
    """Each break of the migration must make its test fail: the tests above can fail."""

    PROFILE = "  perform 1 from public.profiles where id = auth.uid() for update;\n"
    MINE = "  perform 1 from public.profiles where id = me for update;\n"
    BREAKS = [
        ("hour not checked", "p_bytes > p_limit\n", "p_bytes > p_limit + 1\n", SavingDesigns, "test_the_hour_at_its_edge"),
        ("window kept a slot too long", "u.slot > now() - p_window", "u.slot > now() - p_window - interval '5 minutes'", SavingDesigns, "test_when_to_try_again"),
        ("the wait to the newest, not the oldest", "select min(s.slot + p_window)", "select max(s.slot + p_window)", SavingDesigns, "test_the_wait_matches_a_simple_model"),
        ("day not checked", "'nearlyFullDayBytes' else 'dayBytes' end))::bigint)", "'nearlyFullDayBytes' else 'dayBytes' end))::bigint * 2)", SavingDesigns, "test_the_day_at_its_edge"),
        ("refused saves counted", "  if answer->>'status' = 'saved' then\n    perform public.save_count(who_key", "  if true then\n    perform public.save_count(who_key", SavingDesigns, "test_only_saves_that_are_kept_count"),
        ("counted before the lock", "  select keep_designs into keep from public.profiles where id = me for update;", "  select keep_designs into keep from public.profiles where id = me;", SavingDesigns, "test_two_saves_at_once_cannot_both_have_the_last_room"),
        ("counts never dropped", "x.slot <= now() - interval '1 day'", "false", SavingDesigns, "test_day_old_counts_go_and_the_person_sees_their_own"),
        ("own room not checked", "if new_bytes > old_bytes and", "if false and", NearlyFull, "test_each_person_has_a_small_room_of_their_own"),
        ("kept picture forgotten", "case when p_picture is null then coalesce", "case when false then coalesce", NearlyFull, "test_a_design_over_the_room_can_be_saved_smaller_or_the_same_never_larger"),
        ("any save over the room refused", "new_bytes > old_bytes and ", "", NearlyFull, "test_a_design_over_the_room_can_be_saved_smaller_or_the_same_never_larger"),
        ("prints not counted", "answer->>'status' = 'done'", "false", SettingsAndPrints, "test_both_share_an_hour_and_a_day_apart_from_designs"),
        ("team ended too", "where user_id = p_user and plan in ('pro', 'supporter')", "where user_id = p_user", Payments, "test_forgetting_payments_ends_the_plan_they_paid_for"),
        ("linked plans ended", "      and not exists (select from public.billing b where b.user_id = p.user_id)", "", Payments, "test_plans_long_past_their_renewal"),
        ("deleting the account out of order", PROFILE + "  delete from auth.users", "  delete from auth.users", ProfileFirst, "test_deleting_the_account"),
        ("the print log out of order", PROFILE + "  delete from public.print_log", "  delete from public.print_log", ProfileFirst, "test_deleting_the_print_log"),
        ("friends off out of order", MINE + "  if p_on", "  if p_on", ProfileFirst, "test_turning_friends_off"),
        ("accepting out of order", MINE + "  if not exists (select from public.friend_codes", "  if not exists (select from public.friend_codes", ProfileFirst, "test_accepting_and_asking"),
        ("tidying waits", "::integer) for update skip locked);", "::integer) for update);", ProfileFirst, "test_tidying_never_waits_for_another_request"),
        ("any length of ID", "octet_length(p_code) <= 1000", "true", SizeFirst, "test_friends"),
        ("any length of name", "octet_length(p_design_name) > 4000", "false", SizeFirst, "test_live"),
        ("a list of lists", "coalesce(pg_catalog.array_ndims(p_tags), 1) <> 1", "false", LibraryTags, "test_one_plain_list_of_at_most_eight"),
        ("no tags refused", "coalesce(pg_catalog.array_ndims(p_tags), 1) <> 1", "pg_catalog.array_ndims(p_tags) is distinct from 1", LibraryTags, "test_one_plain_list_of_at_most_eight"),
        ("upheld forgotten", "  if p_outcome = 'upheld' then", "  if false then", Claims, "test_another_claim_was_upheld"),
        ("take-down during a claim ignored", "s.removed_at is not null and not s.removed_by_claim", "s.removed_at is not null", Claims, "test_a_moderator_takes_it_down_during_the_claim"),
        ("held links forgotten", "where user_id = p_user and (removed_at is null or removed_by_claim)", "where user_id = p_user and removed_at is null", Claims, "test_the_account_is_held_with_its_links_during_the_claim"),
        ("reports counted together", "  if me is not null then\n    perform 1", "  if false then\n    perform 1", Reports, "test_the_day_holds_however_many_come_at_once"),
        ("30 people", "'wrong_people_everyone', 300", "'wrong_people_everyone', 299", PreviewPeople, "test_the_300th_person"),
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
