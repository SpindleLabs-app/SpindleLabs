"""The preview password (supabase/migrations/20261202120000_preview_password.sql), checked on a real PostgreSQL.

Same throwaway cluster and roles as test_database.py. Oz is the owner (put in app_owners as the migration's comment
says, by email in the SQL editor), Ada and Bo are signed-in people on no list, Cy is a tester added by hand, and anon
is anyone signed out. The point: only the owner sets the password; only its bcrypt hash is kept, where the browser
can't read it; typing it puts that one account on the testers list (so sharing_on() opens for it, and only it);
guessing is capped per account and for everyone together.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import unittest

from test_database import ADA, BO, HERE, MIGRATIONS, Cluster

CY = "33333333-3333-4333-8333-333333333333"
OZ = "44444444-4444-4444-8444-444444444444"
PASSWORD = "printer-goblin-42"  # 17 characters


def q(text):
    """A SQL string literal."""
    return "'" + text.replace("'", "''") + "'"


class PreviewPassword(unittest.TestCase):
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
        for uid, email in [(ADA, "ada@example.com"), (BO, "bo@example.com"), (CY, "cy@example.com"), (OZ, "oz@example.com")]:
            self.owner(f"insert into auth.users (id, email) values ('{uid}', '{email}');")
        # The owner's dashboard steps, as the migrations' comments give them.
        self.owner("insert into public.app_owners (user_id) select id from auth.users where email = 'oz@example.com';")
        self.owner("insert into public.community_testers (user_id) select id from auth.users where email = 'cy@example.com';")

    def owner(self, sql):
        ok, out = self.pg.psql(sql)
        self.assertTrue(ok, out)
        return out

    def as_role(self, role, sql, uid=None):
        claim = f"select set_config('request.jwt.claim.sub', '{uid}', true);" if uid else ""
        return self.pg.psql(f"begin;\nset local role {role};\n\\o /dev/null\nselect 1; {claim}\n\\o\n{sql}\ncommit;")

    def value(self, sql, uid=None, role="authenticated"):
        ok, out = self.as_role(role, sql, uid)
        self.assertTrue(ok, out)
        return out

    def denied(self, result):
        ok, out = result
        self.assertFalse(ok, f"expected a refusal, got: {out}")
        self.assertIn("permission denied", out)

    def access(self, uid=None):
        return self.value("select preview_access();", uid, "authenticated" if uid else "anon")

    def set_pw(self, password, uid=OZ):
        return self.value(f"select set_preview_password({'null' if password is None else q(password)});", uid)

    def enter(self, password, uid):
        return self.value(f"select enter_preview_password({q(password)});", uid)

    def sharing_on(self, uid):
        return self.owner(f"select set_config('request.jwt.claim.sub', '{uid}', false); select public.sharing_on();").splitlines()[-1]

    # The owner's first visit

    def test_the_owner_is_asked_to_set_a_password_first_and_everyone_else_waits(self):
        self.assertEqual(self.access(OZ), "set-password")
        self.assertEqual(self.access(ADA), "not-open")
        self.assertEqual(self.access(CY), "in")
        self.assertEqual(self.access(None), "signed-out")
        self.assertEqual(self.enter(PASSWORD, ADA), "not-open")
        self.assertEqual(self.set_pw(PASSWORD), "saved")
        self.assertEqual(self.access(OZ), "owner")
        self.assertEqual(self.access(ADA), "password")
        self.assertEqual(self.access(None), "signed-out")

    def test_setting_it_puts_the_owner_on_the_testers_list(self):
        self.assertEqual(self.sharing_on(OZ), "f")
        self.set_pw(PASSWORD)
        self.assertEqual(self.sharing_on(OZ), "t")

    def test_only_the_owner_sets_changes_or_turns_it_off(self):
        self.assertEqual(self.set_pw(PASSWORD, ADA), "not-owner")
        self.assertEqual(self.set_pw(PASSWORD, CY), "not-owner")
        self.assertEqual(self.owner("select count(*) from preview_password;"), "0")
        self.set_pw(PASSWORD)
        self.assertEqual(self.set_pw("something-else-1", ADA), "not-owner")
        self.assertEqual(self.set_pw(None, ADA), "not-owner")
        self.assertEqual(self.enter(PASSWORD, ADA), "in")  # still the owner's password
        ok, out = self.as_role("anon", f"select set_preview_password({q(PASSWORD)});")
        self.assertFalse(ok)

    def test_the_length_limits_at_their_edges(self):
        # 10 to 64 characters: 9 is short, 10 and 64 are kept, 65 is long.
        self.assertEqual(self.set_pw("a" * 9), "short")
        self.assertEqual(self.set_pw("a" * 10), "saved")
        self.assertEqual(self.set_pw("a" * 64), "saved")
        self.assertEqual(self.set_pw("a" * 65), "long")
        # bcrypt reads 72 bytes: 30 é (2 bytes each, 60) plus 12 a is 42 characters and 72 bytes, kept; one more é is 74.
        self.assertEqual(self.set_pw("é" * 30 + "a" * 12), "saved")
        self.assertEqual(self.set_pw("é" * 31 + "a" * 12), "long")

    # What is kept

    def test_only_a_salted_bcrypt_hash_is_kept_never_the_password(self):
        self.set_pw(PASSWORD)
        stored = self.owner("select hash from preview_password;")
        self.assertTrue(stored.startswith("$2a$12$"), stored)  # bcrypt, cost 12
        self.assertNotIn(PASSWORD, stored)
        self.assertEqual(self.owner(f"select extensions.crypt({q(PASSWORD)}, hash) = hash from preview_password;"), "t")
        # The same password set again gets a fresh salt, so a different hash.
        self.set_pw(PASSWORD)
        self.assertNotEqual(self.owner("select hash from preview_password;"), stored)

    def test_the_browser_can_read_or_change_none_of_it(self):
        self.set_pw(PASSWORD)
        self.enter("wrong-guess-1", ADA)
        for role, uid in [("anon", None), ("authenticated", ADA), ("authenticated", OZ)]:
            for table in ["preview_password", "preview_password_tries", "app_owners"]:
                self.denied(self.as_role(role, f"select count(*) from {table};", uid))
                self.denied(self.as_role(role, f"delete from {table};", uid))
            self.denied(self.as_role(role, f"insert into app_owners (user_id) values ('{ADA}');", uid))
            self.denied(self.as_role(role, "update preview_password set hash = '$2a$04$x';", uid))
            self.denied(self.as_role(role, f"select is_app_owner('{OZ}');", uid))
            self.denied(self.as_role(role, "select my_data_part_preview_password();", uid))
        self.denied(self.as_role("anon", "select remove_preview_guests();"))
        self.denied(self.as_role("anon", f"select enter_preview_password({q(PASSWORD)});"))

    # Friends typing it

    def test_the_right_password_lets_that_account_in_and_no_other(self):
        self.set_pw(PASSWORD)
        self.assertEqual(self.sharing_on(ADA), "f")
        self.assertEqual(self.enter(PASSWORD, ADA), "in")
        self.assertEqual(self.sharing_on(ADA), "t")
        self.assertEqual(self.access(ADA), "in")
        self.assertEqual(self.enter(PASSWORD, ADA), "already")
        self.assertEqual(self.sharing_on(BO), "f")  # Bo typed nothing
        self.assertEqual(self.access(BO), "password")
        self.assertEqual(self.owner(f"select via_password from community_testers where user_id = '{ADA}';"), "t")

    def test_a_wrong_password_and_near_misses_are_wrong(self):
        self.set_pw(PASSWORD)
        for guess in ["printer-goblin-43", "Printer-goblin-42", "printer-goblin-42 ", "printer-goblin-4", "", "x" * 500]:
            self.owner("delete from preview_password_tries;")
            self.assertEqual(self.enter(guess, ADA), "wrong", guess)
        self.assertEqual(self.sharing_on(ADA), "f")

    def test_the_owner_and_hand_added_testers_need_no_password(self):
        self.set_pw(PASSWORD)
        self.assertEqual(self.enter("anything-at-all", OZ), "already")
        self.assertEqual(self.enter("anything-at-all", CY), "already")
        self.assertEqual(self.owner("select count(*) from preview_password_tries;"), "0")

    def test_a_held_account_is_not_let_in(self):
        self.set_pw(PASSWORD)
        self.owner(f"set role service_role; select hold_account('{ADA}', null, 'test', false, 'mod', ''); reset role;")
        self.assertEqual(self.enter(PASSWORD, ADA), "held")
        self.assertEqual(self.sharing_on(ADA), "f")

    # Guessing

    def test_five_wrong_tries_an_hour_then_the_account_waits(self):
        self.set_pw(PASSWORD)
        for i in range(4):
            self.assertEqual(self.enter(f"wrong-guess-{i}", ADA), "wrong")
        self.assertEqual(self.enter(PASSWORD, ADA), "in")  # 4 wrong (0.8x of 5): still allowed
        for i in range(5):
            self.assertEqual(self.enter(f"wrong-guess-{i}", BO), "wrong")
        # 5 wrong: even the right password now waits, and is not tried.
        self.assertEqual(self.enter(PASSWORD, BO), "wait")
        self.assertEqual(self.sharing_on(BO), "f")
        self.assertEqual(self.owner(f"select count(*) from preview_password_tries where user_id = '{BO}';"), "5")

    def test_the_hour_at_its_edges(self):
        # Five wrong tries 54 minutes ago (0.9x of the hour) still count; 66 minutes ago (1.1x) they are forgotten.
        self.set_pw(PASSWORD)
        for i in range(5):
            self.enter(f"wrong-guess-{i}", BO)
        self.owner(f"update preview_password_tries set tried_at = tried_at - interval '54 minutes' - make_interval(secs => 0) where user_id = '{BO}';")
        self.assertEqual(self.enter(PASSWORD, BO), "wait")
        self.owner(f"update preview_password_tries set tried_at = tried_at - interval '12 minutes' where user_id = '{BO}';")
        self.assertEqual(self.enter(PASSWORD, BO), "in")
        self.assertEqual(self.owner(f"select count(*) from preview_password_tries where user_id = '{BO}';"), "0")

    def test_thirty_people_guessing_wrong_an_hour_closes_it_for_new_people_but_those_already_in(self):
        # Since the security hunt of 2026-12-11 the everyone-limit counts people, not tries (six guessers used to lock
        # everyone out); test_security_1211.py has the edges and deleting accounts.
        self.set_pw(PASSWORD)
        people = [f"5{i:07d}-5555-4555-8555-555555555555" for i in range(30)]
        for n, uid in enumerate(people):
            self.owner(f"insert into auth.users (id, email) values ('{uid}', 'p{n}@example.com');")
        for uid in people[:29]:
            self.assertEqual(self.enter("wrong-guess", uid), "wrong")
        # 29 people (0.97x): Ada still gets in.
        self.assertEqual(self.enter(PASSWORD, ADA), "in")
        self.assertEqual(self.enter("wrong-guess-x", people[-1]), "wrong")  # the 30th person
        self.assertEqual(self.enter(PASSWORD, BO), "busy")
        self.assertEqual(self.sharing_on(BO), "f")
        self.assertEqual(self.enter(PASSWORD, ADA), "already")
        self.assertEqual(self.access(OZ), "owner")
        # A new password starts the count afresh.
        self.assertEqual(self.set_pw("a-new-password"), "saved")
        self.assertEqual(self.enter("a-new-password", BO), "in")

    def test_tries_sent_at_the_same_moment_cannot_pass_the_limit(self):
        self.set_pw(PASSWORD)
        for i in range(4):
            self.enter(f"wrong-guess-{i}", BO)
        # Two wrong tries at once with four already made: the lock lets one count and makes the other wait for it.
        first = self.pg.start_as("authenticated", "select enter_preview_password('wrong-guess-a');", BO)
        second = self.pg.start_as("authenticated", "select enter_preview_password('wrong-guess-b');", BO)
        answers = sorted(p.communicate()[0].strip().splitlines()[-1] for p in (first, second))
        self.assertEqual(answers, ["wait", "wrong"])
        self.assertEqual(self.owner(f"select count(*) from preview_password_tries where user_id = '{BO}';"), "5")

    # The owner's controls

    def test_changing_the_password_keeps_people_in_and_the_old_one_stops_working(self):
        self.set_pw(PASSWORD)
        self.enter(PASSWORD, ADA)
        self.assertEqual(self.set_pw("a-new-password"), "saved")
        self.assertEqual(self.enter(PASSWORD, BO), "wrong")
        self.assertEqual(self.enter("a-new-password", BO), "in")
        self.assertEqual(self.sharing_on(ADA), "t")

    def test_turning_it_off_lets_nobody_new_in(self):
        self.set_pw(PASSWORD)
        self.assertEqual(self.set_pw(None), "off")
        self.assertEqual(self.access(OZ), "set-password")
        self.assertEqual(self.access(ADA), "not-open")
        self.assertEqual(self.enter(PASSWORD, ADA), "not-open")

    def test_removing_guests_takes_off_only_those_the_password_let_in(self):
        self.set_pw(PASSWORD)
        self.enter(PASSWORD, ADA)
        self.enter(PASSWORD, BO)
        self.assertEqual(self.value("select remove_preview_guests();", ADA), "")  # not the owner: null, nothing removed
        self.assertEqual(self.owner("select count(*) from community_testers;"), "4")
        self.assertEqual(self.value("select remove_preview_guests();", OZ), "2")
        self.assertEqual(self.sharing_on(ADA), "f")
        self.assertEqual(self.sharing_on(BO), "f")
        self.assertEqual(self.sharing_on(CY), "t")  # added by hand: stays
        self.assertEqual(self.sharing_on(OZ), "t")
        self.assertEqual(self.access(ADA), "password")

    # Accounts

    def test_download_my_data_says_it_and_deleting_the_account_removes_it(self):
        self.set_pw(PASSWORD)
        self.enter("wrong-guess-1", ADA)
        self.enter(PASSWORD, ADA)
        self.enter("wrong-guess-1", BO)
        mine = json.loads(self.as_role("postgres", "select my_data();", BO)[1])["preview"]
        self.assertEqual((mine["owner"], mine["tester"], mine["let_in_by_password"], len(mine["wrong_tries_kept"])), (False, False, False, 1))
        ada = json.loads(self.as_role("postgres", "select my_data();", ADA)[1])["preview"]
        self.assertEqual((ada["tester"], ada["let_in_by_password"], ada["wrong_tries_kept"]), (True, True, []))
        oz = json.loads(self.as_role("postgres", "select my_data();", OZ)[1])["preview"]
        self.assertTrue(oz["owner"])
        self.owner(f"delete from auth.users where id in ('{BO}', '{OZ}');")
        # Since the security hunt of 2026-12-11 a wrong try stays its hour after the account goes, by a salted hash
        # of the address only (so deleting the account gives no fresh tries); the account id goes.
        self.assertEqual(self.owner("select count(*) from preview_password_tries where user_id is null;"), "1")
        self.assertEqual(self.owner("select count(*) from preview_password_tries where user_id is not null;"), "0")
        self.assertEqual(self.owner("select count(*) from app_owners;"), "0")
        self.assertEqual(self.access(ADA), "in")


if __name__ == "__main__":
    unittest.main()
