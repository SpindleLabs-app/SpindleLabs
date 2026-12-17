"""Names and emails of the people in a live session (supabase/migrations/20261212200000_live_names.sql, changed by
20261216200000_live_guards.sql), on a real PostgreSQL.

Ben's two-account check (12 Dec 2026) showed a member with no display name as "Someone"; 20261212200000 then showed
the first word of their sign-in name and gave every member everyone's email. The LV7 security hunt (16 Dec) found both
unsafe: the sign-in name is account data its owner can edit (so anyone could appear as "Ann", or "Ann" with an invisible
character), and anyone with the link could collect every member's email. Now a member is shown by their display name
(checked, unique, moderated), else "Member #N" (N: their colour's number); only the session's starter gets the emails.
No broadcast carries an email.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import unittest

from test_live import ANN, BOB, CAT, LiveBase, q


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
        # The display name, else "Member #" and the colour's number (Ann 0, Bob 1, Cat 2); never the sign-in name.
        names = [("Ben B", "ann@example.com"), ("Member #2", "bob@example.com"), ("Member #3", "cat@example.com")]
        # The starter reads everyone's email.
        m = self.state(ANN)
        self.assertEqual([(m[self.mids[n]]["name"], m[self.mids[n]]["email"]) for n in ("ann", "bob", "cat")], names)
        # The others read the same names and no emails at all (not even their own: the key isn't there).
        for uid in (BOB, CAT):
            other = self.state(uid)
            self.assertEqual([other[self.mids[n]]["name"] for n in ("ann", "bob", "cat")], [n for n, _ in names])
            self.assertEqual({k for mm in other.values() for k in mm}, {"id", "name", "colour", "online", "joined_at"})

    def test_a_sign_in_name_cant_pose_as_someone(self):
        # Ann's display name is "Ann"; Bob sets his sign-in name to "Ann", then "Ann" with a zero-width space, then with
        # a right-to-left mark: Bob is "Member #2" every time.
        self.owner(f"insert into display_names (user_id, name, name_key) values ('{ANN}', 'Ann', 'ann');")
        self.session()
        for value in ["Ann", "Ann\u200b", "\u200fAnn", "Ann Example"]:
            self.owner(meta(BOB, {"full_name": value, "name": value}))
            self.assertEqual(self.state(CAT)[self.mids["bob"]]["name"], "Member #2", value)
        # The numbers follow the colours: Bob leaves, Cat keeps hers (#3), Bob comes back to the free colour 1 (#2).
        self.assertEqual(self.status(BOB, "live_leave", q(self.sid) + "::uuid"), "left")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "joined")
        m = self.state(CAT)
        self.assertEqual((m[self.mids["bob"]]["name"], m[self.mids["cat"]]["name"]), ("Member #2", "Member #3"))
        # A display name can't hold "#", so no chosen name can read "Member #2" (the app's own name check refuses it).
        ok, out = self.as_user(BOB, f"select public.set_display_name({q('Member #2')});")
        self.assertEqual((ok, out), (True, "bad"))

    def test_no_email_or_account_id_outside_live_state_for_members(self):
        self.owner(meta(BOB, {"full_name": "Chris Vis"}))
        self.session(members=("bob",))
        self.state()
        self.pen(BOB, "ask")
        sent = json.dumps(self.sent())
        self.assertNotIn("@example.com", sent, "no broadcast carries an email")
        st = self.call(BOB, "live_state", q(self.sid) + "::uuid")
        self.assertNotIn("@example.com", json.dumps(st), "a member who didn't start the session reads no email")
        for uid in [ANN, BOB]:
            self.assertNotIn(uid, json.dumps(st), "no account id ever reaches a browser")
        # Cat isn't in the session: no people at all.
        self.assertEqual(self.call(CAT, "live_state", q(self.sid) + "::uuid"), {"status": "not-member"})
        # The name helper is the server's own: nobody signed in can call it.
        ok, out = self.as_user(BOB, f"select public.live_member_name('{ANN}');")
        self.assertFalse(ok)
        self.assertIn("permission denied", out)


if __name__ == "__main__":
    unittest.main()
