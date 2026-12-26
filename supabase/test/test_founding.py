"""The founding licence (supabase/migrations/20261226180000_founding_licence.sql), on a real PostgreSQL.

Same throwaway cluster, roles and helpers as test_database.py. The points: closed until opened; the last place goes
to one of two people asking at the same moment; places sold and held never pass the number for sale, against a plain
model; a licence never lapses, outlives a Pro subscription, goes with a refund or a dispute and comes back with a
dispute won; Team is never touched; the browser can call only founding_offer_now.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import random
import unittest

import test_account_limits  # as with test_database: a class imported by name would be run twice
import test_database  # its class, imported by name, would be run twice
from test_database import ADA, BO, HERE, MIGRATIONS

CY = "33333333-3333-4333-8333-333333333333"
NAMES = {ADA: "Ada", BO: "Bo", CY: "Cy"}


class Founding(unittest.TestCase):
    setUpClass = classmethod(test_database.AccountsDatabase.setUpClass.__func__)
    tearDownClass = classmethod(test_database.AccountsDatabase.tearDownClass.__func__)
    owner = test_database.AccountsDatabase.owner
    as_role = test_database.AccountsDatabase.as_role
    as_user = test_database.AccountsDatabase.as_user
    denied = test_database.AccountsDatabase.denied
    server = test_database.AccountsDatabase.server
    plan_of = test_database.AccountsDatabase.plan_of

    def setUp(self):
        test_database.AccountsDatabase.setUp(self)
        self.owner(f"insert into auth.users (id, email) values ('{CY}', 'cy@example.com') on conflict do nothing;")
        for uid, name in NAMES.items():
            self.server(f"select link_stripe_customer('{uid}', 'cus_{name}');")

    def offer(self, places, more=""):
        self.owner(f"update founding_offer set open = true, places = {places}, price_words = 'US$1 once'{more} where only_row;")

    def hold(self, uid):
        return json.loads(self.server(f"select hold_founding_place('{uid}');"))["status"]

    def name(self, uid, session, until="now() + interval '31 minutes'"):
        return self.server(f"select name_founding_hold('{uid}', '{session}', {until});")

    def pay(self, uid, state="paid", payment=None, session="null"):
        name = NAMES[uid]
        return self.server(f"select set_founding_from_stripe('cus_{name}', {session}, '{payment or 'pi_' + name}', 100, 'usd', '{state}', '2026-12-26 04:00+00');")

    def subscribe(self, uid, status="active", plan="pro", cancels=False):
        self.server(f"select set_paid_plan_from_stripe('cus_{NAMES[uid]}', 'sub_{NAMES[uid]}', '{status}', '2027-01-10 00:00+00', {str(cancels).lower()}, '{plan}');")

    def shown(self, uid):
        ok, out = self.as_user(uid, "select founding_offer_now();")
        self.assertTrue(ok, out)
        return json.loads(out)


class Offer(Founding):
    def test_closed_until_someone_opens_it(self):
        self.assertEqual(self.hold(ADA), "closed")
        self.assertEqual(self.shown(ADA), {"open": False, "left": 0, "price": "", "yours": False})
        ok, _ = self.pg.psql("update founding_offer set open = true where only_row;")
        self.assertFalse(ok, "it can't open without a price")
        self.offer(2)
        self.assertEqual(self.shown(ADA), {"open": True, "left": 2, "price": "US$1 once", "yours": False})
        self.assertEqual(self.hold(ADA), "held")
        self.assertEqual(self.shown(BO)["left"], 1)

    def test_the_end_date_and_the_number_are_settings(self):
        self.offer(1, ", closes_at = now() + interval '1 hour'")
        self.assertTrue(self.shown(ADA)["open"])
        self.assertEqual(self.hold(ADA), "held")
        self.assertEqual(self.hold(BO), "sold-out")
        self.offer(2)
        self.assertEqual(self.hold(BO), "held")
        self.offer(3, ", closes_at = now() - interval '1 second'")
        self.assertEqual(self.hold(CY), "closed")
        self.assertFalse(self.shown(CY)["open"])
        self.offer(0, ", closes_at = null")
        self.assertEqual(self.shown(CY)["left"], 0, "fewer for sale than sold is none left, never below")

    def test_only_one_offer_can_exist(self):
        self.assertFalse(self.pg.psql("insert into founding_offer default values;")[0])
        self.assertFalse(self.pg.psql("insert into founding_offer (only_row) values (false);")[0])


class Places(Founding):
    def test_two_people_at_the_same_moment_cannot_both_get_the_last_one(self):
        self.offer(1)
        # Ada's request has taken the place but not finished; Bo's must wait for it, then hear the truth.
        first = self.pg.start_as("service_role", f"select hold_founding_place('{ADA}'); select pg_sleep(1.5);")
        self.pg.wait_for_sleep()
        self.assertEqual(self.hold(BO), "sold-out")
        out, _ = first.communicate(timeout=30)
        self.assertIn('"held"', out)
        self.assertEqual(self.owner("select founding_taken();"), "1")

    def test_a_hold_and_its_page(self):
        self.offer(1)
        self.assertEqual(self.hold(ADA), "held")
        self.assertEqual(self.hold(ADA), "busy", "another tab is making the page")
        self.assertEqual(self.name(ADA, "cs_test_1"), "t")
        self.assertEqual(self.name(ADA, "cs_test_2"), "f", "a hold has one page")
        self.assertEqual(json.loads(self.server(f"select hold_founding_place('{ADA}');")), {"status": "mine", "session": "cs_test_1"})
        self.assertEqual(self.server(f"select founding_hold_of('{ADA}');"), "cs_test_1")
        self.server(f"select drop_founding_hold('{ADA}', null);")
        self.assertEqual(self.hold(BO), "sold-out", "a hold with a page isn't dropped by name")
        self.server("select drop_founding_hold(null, 'cs_test_1');")
        self.assertEqual(self.hold(BO), "held")
        self.assertEqual(self.name(ADA, "cs_test_3"), "f", "no hold to name")

    def test_a_page_past_its_time_keeps_its_place_until_stripe_is_asked(self):
        self.offer(1)
        self.hold(ADA)
        self.name(ADA, "cs_test_1", "now() - interval '1 second'")
        self.assertEqual(self.hold(BO), "sold-out", "it may have been paid in its last second")
        self.assertEqual(json.loads(self.server("select stale_founding_holds(5);")), ["cs_test_1"])
        self.assertEqual(json.loads(self.server("select stale_founding_holds(0);")), [])
        self.pay(ADA, session="'cs_test_1'")
        self.assertEqual(json.loads(self.server("select stale_founding_holds(5);")), [])
        self.assertEqual(self.hold(BO), "sold-out")
        self.assertEqual(self.owner("select count(*) from founding_holds;"), "0")

    def test_a_hold_that_never_got_a_page_is_dropped_after_ten_minutes(self):
        self.offer(1)
        self.hold(ADA)
        self.owner("update founding_holds set made_at = now() - interval '9 minutes' where true;")
        self.assertEqual(self.hold(BO), "sold-out")
        self.owner("update founding_holds set made_at = now() - interval '11 minutes' where true;")
        self.assertEqual(self.hold(BO), "held")
        self.assertEqual(self.owner(f"select user_id = '{BO}' from founding_holds;"), "t")

    def test_a_refund_frees_a_place_a_dispute_and_a_deleted_account_do_not(self):
        self.offer(1)
        self.pay(ADA)
        self.assertEqual(self.hold(BO), "sold-out")
        self.pay(ADA, "disputed")
        self.assertEqual(self.hold(BO), "sold-out")
        self.pay(ADA, "refunded")
        self.assertEqual(self.hold(BO), "held")
        self.server(f"select drop_founding_hold('{BO}', null);")
        self.pay(BO)
        self.owner(f"delete from auth.users where id = '{BO}';")
        self.assertEqual(self.hold(CY), "sold-out")

    def test_who_cannot_buy(self):
        self.offer(5)
        self.pay(ADA)
        self.assertEqual(self.hold(ADA), "already-founder")
        self.owner(f"update plans set plan = 'team' where user_id = '{BO}';")
        self.assertEqual(self.hold(BO), "already-team")
        self.assertEqual(self.hold("99999999-9999-4999-8999-999999999999"), "closed")
        self.subscribe(CY)
        self.assertEqual(self.hold(CY), "held", "someone on Pro may buy it")

    def test_a_seeded_run_never_passes_the_number_for_sale(self):
        # A plain model: who holds, who bought. 150 random moves over 3 people and 2 places.
        rng = random.Random(1226)
        self.offer(2)
        holds, bought, n, full = {}, {}, 0, 0
        for step in range(150):
            uid = rng.choice(list(NAMES))
            move = rng.choice(["hold", "hold", "pay", "expire", "refund"])
            if move == "hold":
                got = self.hold(uid)
                taken = len(holds) + sum(s == "paid" for _, s in bought.values())
                want = "already-founder" if any(u == uid and s == "paid" for u, s in bought.values()) else "mine" if uid in holds else "sold-out" if taken >= 2 else "held"
                self.assertEqual(got, want, f"step {step}")
                full += want == "sold-out"
                if got == "held":
                    n += 1
                    holds[uid] = f"cs_test_{n}"
                    self.name(uid, holds[uid])
            elif move == "pay" and uid in holds:
                s = holds.pop(uid)
                bought[f"pi_{s}"] = (uid, "paid")
                self.pay(uid, payment=f"pi_{s}", session=f"'{s}'")
            elif move == "expire" and uid in holds:
                self.server(f"select drop_founding_hold(null, '{holds.pop(uid)}');")
            elif move == "refund":
                mine = [p for p, (u, s) in bought.items() if u == uid and s == "paid"]
                if mine:
                    bought[mine[0]] = (uid, "refunded")
                    self.pay(uid, "refunded", payment=mine[0])
            self.assertLessEqual(int(self.owner("select founding_taken();")), 2)
            has = any(u == uid and s == "paid" for u, s in bought.values())
            self.assertEqual(self.plan_of(uid), "founding|f|f" if has else "free|f|f", f"step {step}")
        self.assertGreater(full, 5, "the run met a full house")


class Licence(Founding):
    def test_paid_disputed_won_refunded(self):
        self.assertEqual(self.pay(ADA), "t")
        self.assertEqual(self.plan_of(ADA), "founding|f|f")
        self.assertEqual(self.plan_of(BO), "free|f|f")
        for state, plan in [("disputed", "free"), ("paid", "founding"), ("refunded", "free")]:
            self.pay(ADA, state)
            self.assertEqual(self.plan_of(ADA), f"{plan}|f|f", state)
        self.assertEqual(self.owner("select count(*) from founding_licences;"), "1", "one payment, one row")

    def test_two_payments_and_one_refunded_keep_the_licence(self):
        self.pay(ADA)
        self.pay(ADA, payment="pi_second")
        self.pay(ADA, "refunded")
        self.assertEqual(self.plan_of(ADA), "founding|f|f")
        self.pay(ADA, "refunded", payment="pi_second")
        self.assertEqual(self.plan_of(ADA), "free|f|f")

    def test_it_never_lapses(self):
        self.pay(ADA)
        self.server(f"select forget_billing('{ADA}');")
        self.owner(f"update plans set updated_at = now() - interval '30 years' where user_id = '{ADA}';")
        self.assertEqual(json.loads(self.server("select lapsed_customers(20);")), [])
        self.assertEqual(self.plan_of(ADA), "founding|f|f")

    def test_a_pro_subscription_shows_as_pro_until_it_ends_then_the_licence(self):
        self.subscribe(ADA)
        self.pay(ADA)
        self.assertEqual(self.plan_of(ADA), "pro|t|f", "paid up: still Pro")
        self.subscribe(ADA, cancels=True)
        self.assertEqual(self.plan_of(ADA), "pro|t|t")
        self.subscribe(ADA, "canceled")
        self.assertEqual(self.plan_of(ADA), "founding|f|f")
        self.subscribe(ADA, "canceled")
        self.assertEqual(self.plan_of(ADA), "founding|f|f", "the same word again changes nothing")

    def test_a_supporter_becomes_a_founder_and_stays_one(self):
        self.subscribe(ADA, plan="supporter")
        self.pay(ADA)
        self.assertEqual(self.plan_of(ADA), "founding|f|f")
        self.subscribe(ADA, plan="supporter", cancels=True)
        self.assertEqual(self.plan_of(ADA), "founding|f|f")
        self.pay(ADA, "refunded")
        self.subscribe(ADA, plan="supporter")
        self.assertEqual(self.plan_of(ADA), "supporter|t|f", "refunded: back to what is still paid for")

    def test_a_refund_while_on_pro_leaves_pro(self):
        self.subscribe(ADA)
        self.pay(ADA)
        self.pay(ADA, "refunded")
        self.assertEqual(self.plan_of(ADA), "pro|t|f")
        self.subscribe(ADA, "canceled")
        self.assertEqual(self.plan_of(ADA), "free|f|f")

    def test_a_pro_plan_whose_end_was_never_heard_goes_back_to_the_licence(self):
        self.pay(ADA)
        self.subscribe(ADA)
        self.owner(f"update plans set renews_at = now() - interval '15 days' where user_id = '{ADA}'; delete from billing where user_id = '{ADA}';")
        self.server("select lapsed_customers(20);")
        self.assertEqual(self.plan_of(ADA), "founding|f|f")
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada');")
        self.subscribe(ADA)
        self.server(f"select forget_billing('{ADA}');")
        self.assertEqual(self.plan_of(ADA), "founding|f|f")

    def test_team_is_never_changed(self):
        self.owner(f"update plans set plan = 'team' where user_id = '{ADA}';")
        for state in ["paid", "refunded"]:
            self.pay(ADA, state)
            self.assertEqual(self.plan_of(ADA), "team|f|f")

    def test_a_refund_and_a_subscriptions_end_at_the_same_moment_leave_free(self):
        self.subscribe(ADA)
        self.pay(ADA)
        first = self.pg.start_as("service_role", "select set_founding_from_stripe('cus_Ada', null, 'pi_Ada', 100, 'usd', 'refunded', now()); select pg_sleep(1.5);")
        self.pg.wait_for_sleep()
        self.subscribe(ADA, "canceled")
        first.communicate(timeout=30)
        self.assertEqual(self.plan_of(ADA), "free|f|f")

    def test_nobody_with_that_customer(self):
        self.offer(1)
        self.hold(ADA)
        self.name(ADA, "cs_test_1")
        self.assertEqual(self.server("select set_founding_from_stripe('cus_Nobody', 'cs_test_1', 'pi_x', 100, 'usd', 'paid', now());"), "f")
        self.assertEqual(self.owner("select (select count(*) from founding_licences), (select count(*) from founding_holds);"), "0|0")

    def test_a_refund_after_the_account_went(self):
        self.pay(ADA)
        self.owner(f"delete from auth.users where id = '{ADA}';")
        self.assertEqual(self.server("select founding_payment_known('pi_Ada');"), "t")
        self.assertEqual(self.server("select set_founding_from_stripe(null, null, 'pi_Ada', 100, 'usd', 'refunded', now());"), "t")
        self.assertEqual(self.owner("select state, user_id is null from founding_licences;"), "refunded|t")


class Doors(Founding):
    def test_the_browser_can_only_ask_what_is_for_sale(self):
        self.offer(1)
        for sql in [f"select is_founder('{ADA}');", "select founding_taken();", f"select hold_founding_place('{ADA}');", f"select name_founding_hold('{ADA}', 'cs_test_1', now());",
                    f"select drop_founding_hold('{ADA}', null);", f"select founding_hold_of('{ADA}');", "select stale_founding_holds(5);", "select founding_payment_known('pi_Ada');",
                    "select set_founding_from_stripe('cus_Ada', null, 'pi_Ada', 100, 'usd', 'paid', now());", "select my_data_part_founding();", "select admin_stats_core();",
                    "select * from founding_offer;", "select * from founding_licences;", "select * from founding_holds;", "update founding_offer set places = 9 where true;",
                    "update plans set plan = 'founding' where true;"]:
            self.denied(self.as_role("authenticated", sql, ADA))
            self.denied(self.as_role("anon", sql, ADA))
        self.denied(self.as_role("anon", "select founding_offer_now();", ADA))

    def test_the_licence_shows_as_yours_and_only_yours(self):
        self.pay(ADA)
        self.assertTrue(self.shown(ADA)["yours"])
        self.assertFalse(self.shown(BO)["yours"])
        ok, out = self.as_role("postgres", "select my_data()->'founding_licence';", ADA)
        if ok and out == "":
            ok, out = self.as_role("postgres", "select my_data_part_founding()->'founding_licence';", ADA)
        self.assertTrue(ok, out)
        [mine] = json.loads(out)
        self.assertEqual((mine["stripe_payment_id"], mine["amount"], mine["currency"], mine["state"]), ("pi_Ada", 100, "usd", "paid"))

    def test_the_owner_sees_the_count_and_nobody_else_does(self):
        self.pay(BO)
        self.owner(f"insert into app_owners (user_id) values ('{ADA}');")
        ok, out = self.as_user(ADA, "select admin_stats();")
        self.assertTrue(ok, out)
        plans = json.loads(out)["plans"]
        self.assertEqual((plans["founding"], plans["pro"], plans["free"]), (1, 0, 2))
        self.assertFalse(self.as_user(BO, "select admin_stats();")[0])


def changed(cls, find, replace):
    """`cls` on a database whose founding licence migration has its one `find` replaced."""
    sources = []
    for path in [os.path.join(HERE, "auth_stub.sql"), *MIGRATIONS]:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        if path.endswith("_founding_licence.sql"):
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
    """Each rule broken on purpose, and the test that must notice."""

    LOCK = "  perform pg_catalog.pg_advisory_xact_lock(1179602510);\n  select plan into my_plan"
    BREAKS = [
        ("no lock", LOCK, "  select plan into my_plan", Places, "test_two_people_at_the_same_moment_cannot_both_get_the_last_one"),
        ("one too many", "public.founding_taken() >= offer.places", "public.founding_taken() > offer.places", Places, "test_a_seeded_run_never_passes_the_number_for_sale"),
        ("holds not counted", "+ (select count(*) from public.founding_holds)::integer", "", Places, "test_a_hold_and_its_page"),
        ("old pages dropped unasked", "where stripe_session_id is null and made_at", "where until < now() or made_at", Places, "test_a_page_past_its_time_keeps_its_place_until_stripe_is_asked"),
        ("a dispute frees a place", "l.state <> 'refunded'", "l.state = 'paid'", Places, "test_a_refund_frees_a_place_a_dispute_and_a_deleted_account_do_not"),
        ("a dispute keeps the licence", "l.user_id = p_user and l.state = 'paid'", "l.user_id = p_user and l.state <> 'refunded'", Licence, "test_paid_disputed_won_refunded"),
        ("the end date ignored", " or offer.closes_at <= now()", "", Offer, "test_the_end_date_and_the_number_are_settings"),
        ("a founder's Pro ending makes them free", "  if public.is_founder(who) and not (paid and p_plan = 'pro') then", "  if false then", Licence, "test_a_pro_subscription_shows_as_pro_until_it_ends_then_the_licence"),
        ("Pro hidden by the licence", " and not (paid and p_plan = 'pro') then", " then", Licence, "test_a_pro_subscription_shows_as_pro_until_it_ends_then_the_licence"),
        ("read before the lock", "  perform 1 from public.plans where user_id = who for update;\n  if public", "  if public", Licence, "test_a_refund_and_a_subscriptions_end_at_the_same_moment_leave_free"),
        ("forgetting payments ends it", "set plan = case when public.is_founder(p_user) then 'founding' else 'free' end", "set plan = 'free'", Licence, "test_a_pro_plan_whose_end_was_never_heard_goes_back_to_the_licence"),
        ("lapsing ends it", "set plan = case when public.is_founder(p.user_id) then 'founding' else 'free' end", "set plan = 'free'", Licence, "test_a_pro_plan_whose_end_was_never_heard_goes_back_to_the_licence"),
        ("team ended too", "where user_id = p_user and plan in ('pro', 'supporter')", "where user_id = p_user", test_account_limits.Payments, "test_forgetting_payments_ends_the_plan_they_paid_for"),
        ("linked plans ended", "      and not exists (select from public.billing b where b.user_id = p.user_id)", "", test_account_limits.Payments, "test_plans_long_past_their_renewal"),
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
