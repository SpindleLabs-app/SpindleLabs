"""The Supporter plan (supabase/migrations/20261210130000_supporter.sql), on a real PostgreSQL.

Same throwaway cluster, roles and helpers as test_database.py. The points: a supporter subscription makes the
person a supporter and never Pro; every Stripe status maps to the plan worked out by hand; Team is never touched;
the old Pro-only function still works for a billing function deployed before this; the plan column takes only
the four plans; the browser can neither call the new function nor make itself a supporter.
Run: python3 -m unittest discover -s supabase/test
"""

import unittest

import test_database  # its class, imported by name, would be run twice
from test_database import ADA, BO

class SupporterDatabase(unittest.TestCase):
    setUpClass = classmethod(test_database.AccountsDatabase.setUpClass.__func__)
    tearDownClass = classmethod(test_database.AccountsDatabase.tearDownClass.__func__)
    setUp = test_database.AccountsDatabase.setUp
    owner = test_database.AccountsDatabase.owner
    as_role = test_database.AccountsDatabase.as_role
    as_user = test_database.AccountsDatabase.as_user
    denied = test_database.AccountsDatabase.denied
    server = test_database.AccountsDatabase.server
    plan_of = test_database.AccountsDatabase.plan_of

    def paid(self, status, plan, cancels=False, sub="sub_A1"):
        return self.server(f"select set_paid_plan_from_stripe('cus_Ada1', '{sub}', '{status}', '2027-01-10 00:00+00', {str(cancels).lower()}, '{plan}');")

    def test_a_supporter_is_a_supporter_until_the_period_ends_then_free(self):
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        self.assertEqual(self.paid("active", "supporter"), "t")
        self.assertEqual(self.plan_of(ADA), "supporter|t|f")
        self.assertEqual(self.plan_of(BO), "free|f|f", "Bo is untouched")
        # Cancelled in Stripe's page: still a supporter, paid up to the period's end, and says it ends.
        self.paid("active", "supporter", cancels=True)
        self.assertEqual(self.plan_of(ADA), "supporter|t|t")
        self.paid("canceled", "supporter", cancels=True)
        self.assertEqual(self.plan_of(ADA), "free|f|f")

    def test_every_stripe_status_maps_to_the_plan_worked_out_by_hand_for_both_paid_plans(self):
        # Stripe's eight statuses: active, trialing and past_due (the card is still being retried) keep the plan
        # paid for; canceled, unpaid, incomplete, incomplete_expired and paused are the free plan.
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        keeps = {"active", "trialing", "past_due"}
        for plan in ("supporter", "pro"):
            for status in ["active", "trialing", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]:
                self.paid(status, plan)
                self.assertEqual(self.owner(f"select plan from plans where user_id = '{ADA}';"), plan if status in keeps else "free", f"{plan} {status}")

    def test_moving_between_supporter_and_pro_follows_the_newest_word_from_stripe(self):
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        self.paid("active", "supporter")
        self.paid("active", "pro", sub="sub_A2")
        self.assertEqual(self.plan_of(ADA), "pro|t|f")
        self.assertEqual(self.owner(f"select stripe_subscription_id from billing where user_id = '{ADA}';"), "sub_A2")
        self.paid("active", "supporter", sub="sub_A3")
        self.assertEqual(self.plan_of(ADA), "supporter|t|f")

    def test_a_team_plan_is_never_changed_by_a_supporter_subscription(self):
        self.owner(f"update plans set plan = 'team' where user_id = '{ADA}';")
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        self.paid("active", "supporter")
        self.assertEqual(self.owner(f"select plan from plans where user_id = '{ADA}';"), "team")
        self.paid("canceled", "supporter")
        self.assertEqual(self.owner(f"select plan from plans where user_id = '{ADA}';"), "team")

    def test_only_pro_or_supporter_can_be_set_from_stripe(self):
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        for bad in ["team", "free", "Supporter", "", "null"]:
            arg = "null" if bad == "null" else f"'{bad}'"
            ok, out = self.as_role("service_role", f"select set_paid_plan_from_stripe('cus_Ada1', 'sub_A1', 'active', now(), false, {arg});")
            self.assertFalse(ok, f"{bad!r} was accepted")
            self.assertIn("plan must be pro or supporter", out)
        self.assertEqual(self.plan_of(ADA), "free|f|f")
        self.assertEqual(self.owner(f"select status is null from billing where user_id = '{ADA}';"), "t", "nothing half written")

    def test_an_unknown_customer_changes_nobody_and_says_so(self):
        self.assertEqual(self.server("select set_paid_plan_from_stripe('cus_Nobody', 'sub_X', 'active', now(), false, 'supporter');"), "f")
        self.assertEqual(self.owner("select count(*) from plans where plan <> 'free';"), "0")

    def test_the_old_pro_only_function_still_makes_pro(self):
        # A billing function deployed before this migration still calls set_plan_from_stripe: it keeps making Pro.
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        self.server("select set_plan_from_stripe('cus_Ada1', 'sub_A1', 'active', now(), false);")
        self.assertEqual(self.owner(f"select plan from plans where user_id = '{ADA}';"), "pro")

    def test_the_plan_column_takes_only_the_four_plans(self):
        for good in ["free", "supporter", "pro", "team"]:
            self.owner(f"update plans set plan = '{good}' where user_id = '{ADA}';")
        ok, out = self.pg.psql(f"update plans set plan = 'patron' where user_id = '{ADA}';")
        self.assertFalse(ok)
        self.assertIn("plans_plan_check", out)

    def test_the_browser_can_neither_call_it_nor_make_itself_a_supporter(self):
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        for role in ["anon", "authenticated"]:
            self.denied(self.as_role(role, "select set_paid_plan_from_stripe('cus_Ada1', 'sub_A1', 'active', now(), false, 'supporter');", ADA))
            self.denied(self.as_role(role, "update plans set plan = 'supporter';", ADA))
        self.assertEqual(self.plan_of(ADA), "free|f|f")
        # Reading one's own plan still works, and shows a supporter as one.
        self.paid("active", "supporter")
        self.assertEqual(self.as_user(ADA, "select plan from plans;"), (True, "supporter"))
        self.assertEqual(self.as_user(BO, "select plan from plans;"), (True, "free"), "Bo sees only Bo's")

    def test_download_my_data_shows_a_supporter(self):
        self.server(f"select link_stripe_customer('{ADA}', 'cus_Ada1');")
        self.paid("active", "supporter")
        ok, out = self.as_role("postgres", "select my_data()->'payments'->>'status', my_data()->'plan'->>'plan';", ADA)
        self.assertEqual((ok, out), (True, "active|supporter"))


if __name__ == "__main__":
    unittest.main()
