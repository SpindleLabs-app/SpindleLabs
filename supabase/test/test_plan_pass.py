"""The plan pass's key and facts (supabase/migrations/20261226100000_plan_pass.sql), on a real PostgreSQL.

Same throwaway cluster, roles and helpers as test_database.py. The points: the browser can neither read the signing
key nor call any of its functions; the first key kept is the one everybody gets; the private half can't be filed as
the public one; a pass's facts are the person's own plan and, only when cancelled, when it ends.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import unittest

import test_database  # its class, imported by name, would be run twice
from test_database import ADA, BO

PUB = '{"kty":"EC","crv":"P-256","x":"xx","y":"yy"}'
PRIV = '{"kty":"EC","crv":"P-256","x":"xx","y":"yy","d":"dd"}'
KID = "0123456789abcdef"
NOBODY = "99999999-9999-4999-8999-999999999999"


class PlanPassDatabase(unittest.TestCase):
    setUpClass = classmethod(test_database.AccountsDatabase.setUpClass.__func__)
    tearDownClass = classmethod(test_database.AccountsDatabase.tearDownClass.__func__)
    setUp = test_database.AccountsDatabase.setUp
    owner = test_database.AccountsDatabase.owner
    as_role = test_database.AccountsDatabase.as_role
    as_user = test_database.AccountsDatabase.as_user
    server = test_database.AccountsDatabase.server

    def keep(self, kid=KID, private=PRIV, public=PUB):
        return self.as_role("service_role", f"select keep_plan_pass_key('{kid}', '{private}', '{public}');")

    def test_no_key_until_one_is_made_then_the_first_is_everyones(self):
        self.assertEqual(self.server("select plan_pass_key() is null;"), "t")
        ok, out = self.keep()
        self.assertTrue(ok, out)
        first = json.loads(out)
        self.assertEqual(first, {"kid": KID, "private_key": json.loads(PRIV), "public_key": json.loads(PUB)})
        # A second one made in the same moment is dropped, and its maker is given the first.
        ok, out = self.keep(kid="fedcba9876543210", private=PRIV.replace("dd", "ee"))
        self.assertTrue(ok, out)
        self.assertEqual(json.loads(out), first)
        self.assertEqual(json.loads(self.server("select plan_pass_key();")), first)
        self.assertEqual(self.owner("select count(*) from plan_pass_keys;"), "1")

    def test_a_key_filed_wrongly_is_refused(self):
        for why, args in {
            "the private half as the public one": {"public": PRIV},
            "no private half": {"private": PUB},
            "no x": {"public": '{"y":"yy"}'},
            "a name that isn't one": {"kid": "0123"},
        }.items():
            ok, _ = self.keep(**args)
            self.assertFalse(ok, why)
        self.assertEqual(self.owner("select count(*) from plan_pass_keys;"), "0")

    def test_the_browser_can_neither_read_the_key_nor_call_anything(self):
        self.keep()
        for sql in ["select * from plan_pass_keys;", "select plan_pass_key();", f"select plan_for_pass('{ADA}');",
                    f"select keep_plan_pass_key('{KID}', '{PRIV}', '{PUB}');", "delete from plan_pass_keys where true;"]:
            for ok, out in [self.as_user(ADA, sql), self.as_role("anon", sql)]:
                self.assertFalse(ok, sql)
                self.assertIn("permission denied", out)

    def test_a_pass_says_the_persons_own_plan_and_an_end_only_when_cancelled(self):
        facts = lambda who: json.loads(self.server(f"select coalesce(plan_for_pass('{who}'), 'null');"))
        self.assertEqual(facts(ADA), {"plan": "free", "ends_at": None})
        self.owner(f"update plans set plan = 'pro', renews_at = '2027-01-10 00:00+00' where user_id = '{ADA}';")
        self.assertEqual(facts(ADA), {"plan": "pro", "ends_at": None}, "it renews: no end")
        self.owner(f"update plans set cancels_at_period_end = true where user_id = '{ADA}';")
        self.assertEqual(facts(ADA)["ends_at"][:19], "2027-01-10T00:00:00")
        self.assertEqual(facts(BO), {"plan": "free", "ends_at": None})
        self.assertIsNone(facts(NOBODY))


if __name__ == "__main__":
    unittest.main()
