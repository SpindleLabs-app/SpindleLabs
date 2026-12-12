"""Names and emails of the people in a live session (supabase/migrations/20261212200000_live_names.sql), on a real
PostgreSQL.

Ben's two-account check (12 Dec 2026): the second account, which never chose a display name, showed as "Someone" with a
"?" on the starter's page ("Someone asks for the pen"), though its own page called it Chris (its sign-in name). Now a
member with no display name is shown by the first word of their sign-in name, and live_state carries each member's
email, shown only when a name is pressed. Only members read live_state, and no broadcast carries an email.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import unittest

from test_live import ANN, BOB, CAT, LIVE_FILES, LiveBase, q

NAMES_SQL = [p for p in LIVE_FILES if p.endswith("_live_names.sql")][0]


def meta(uid, value):
    return f"update auth.users set raw_user_meta_data = {q(json.dumps(value))}::jsonb where id = '{uid}';"


class Names(LiveBase):
    def state(self, uid=BOB):
        st = self.call(uid, "live_state", q(self.sid) + "::uuid")
        self.assertEqual(st["status"], "ok")
        return {m["id"]: m for m in st["members"]}

    def test_names_and_emails_worked_by_hand(self):
        # Ann chose "Ben B" as her display name and signed in as "Ann Example"; Bob chose none and signed in with Google
        # as "Chris Vis"; Cat has neither.
        self.owner(f"insert into display_names (user_id, name, name_key) values ('{ANN}', 'Ben B', 'benb');")
        self.owner(meta(ANN, {"full_name": "Ann Example"}))
        self.owner(meta(BOB, {"full_name": "Chris Vis", "name": "Other"}))
        self.session()
        m = self.state()
        # The display name wins; else full_name's first word ("Chris Vis": "Chris"); none: null (shown "Someone").
        self.assertEqual([(m[self.mids[n]]["name"], m[self.mids[n]]["email"]) for n in ("ann", "bob", "cat")],
                         [("Ben B", "ann@example.com"), ("Chris", "bob@example.com"), (None, "cat@example.com")])
        # Everyone in the session reads the same.
        self.assertEqual(self.state(ANN), m)
        self.assertEqual(self.state(CAT), m)

    def test_name_falls_back_to_name_then_drops_spoofing_characters_and_cuts_at_60(self):
        self.owner(meta(BOB, {"name": "  Dana Lee "}))
        self.owner(meta(CAT, {"full_name": "‮Evil‏\u0007" + "x" * 80 + " Second"}))
        self.session()
        m = self.state()
        self.assertEqual(m[self.mids["bob"]]["name"], "Dana", "name when there is no full_name; leading spaces skipped")
        # Control and direction-changing characters dropped, then the first word cut to 60 characters.
        self.assertEqual(m[self.mids["cat"]]["name"], ("Evil" + "x" * 80)[:60])
        # A name that is only spaces or only such characters is no name.
        self.owner(meta(BOB, {"full_name": " ‮ "}))
        self.assertIsNone(self.state()[self.mids["bob"]]["name"])

    def test_no_email_or_account_id_outside_live_state_for_members(self):
        self.owner(meta(BOB, {"full_name": "Chris Vis"}))
        self.session(members=("bob",))
        self.state()
        self.pen(BOB, "ask")
        sent = json.dumps(self.sent())
        self.assertNotIn("@example.com", sent, "no broadcast carries an email")
        st = self.call(BOB, "live_state", q(self.sid) + "::uuid")
        for uid in [ANN, BOB]:
            self.assertNotIn(uid, json.dumps(st), "no account id ever reaches a browser")
        # Cat isn't in the session: no people at all.
        self.assertEqual(self.call(CAT, "live_state", q(self.sid) + "::uuid"), {"status": "not-member"})
        # The name helper is the server's own: nobody signed in can call it.
        ok, out = self.as_user(BOB, f"select public.live_member_name('{ANN}');")
        self.assertFalse(ok)
        self.assertIn("permission denied", out)


class BrokenFallback(Names):
    """A deliberate break: the sign-in name fallback taken out. The hand-worked test must fail."""

    def setUp(self):
        with open(NAMES_SQL, encoding="utf-8") as f:
            text = f.read()
        broken = text.replace("coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')", "''", 1)
        assert broken != text
        self.live_sql = {NAMES_SQL: broken}
        super().setUp()

    @unittest.expectedFailure
    def test_names_and_emails_worked_by_hand(self):
        super().test_names_and_emails_worked_by_hand()

    @unittest.expectedFailure
    def test_name_falls_back_to_name_then_drops_spoofing_characters_and_cuts_at_60(self):
        super().test_name_falls_back_to_name_then_drops_spoofing_characters_and_cuts_at_60()


if __name__ == "__main__":
    unittest.main()
