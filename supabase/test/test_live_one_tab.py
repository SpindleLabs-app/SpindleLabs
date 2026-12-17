"""One tab per person in a live session (supabase/migrations/20261212180000_live_one_tab.sql), on a real PostgreSQL.

Ben's two-account check (12 Dec 2026): the same account joining from a second browser was the same member twice, both
pages holding one pen and sending the same step numbers. Now each page sends its tab id; the newest join takes over,
the pen is let go if that member held it, everyone hears "members", and every call from the old tab answers
"other-tab" and changes nothing. Calls without a tab (an app page loaded before this) answered as they always did, until
20261216200000_live_guards.sql closed them to pages.
Run: python3 -m unittest discover -s supabase/test
"""

import unittest

from test_live import ANN, BOB, LiveBase, chunk_text, q, step_text

TAB1 = "11111111-aaaa-4aaa-8aaa-111111111111"
TAB2 = "22222222-bbbb-4bbb-8bbb-222222222222"
TAB3 = "33333333-cccc-4ccc-8ccc-333333333333"


def u(x):
    return (q(x) + "::uuid") if x else "null::uuid"


class OneTab(LiveBase):
    def start(self, tab=TAB1):
        r = self.call(ANN, "live_start", q("Bracket"), u(tab))
        self.assertEqual(r["status"], "started")
        self.sid, self.token = r["session"], r["token"]
        self.mids = {"ann": r["me"]}
        self.assertEqual(self.call(ANN, "live_step", u(self.sid), "0", q(chunk_text(self.sid, 0, 0, 1, "{}")), u(tab))["status"], "sent")

    def tab_of(self, mid):
        return self.owner(f"select coalesce(tab::text, 'null') from live_members where id = '{mid}';")

    def pen_of(self):
        return self.owner(f"select coalesce(pen_holder::text, 'null') || ' ' || pen_rev from live_sessions where id = '{self.sid}';").split()

    def test_joining_keeps_the_tab_and_the_same_tab_again_changes_nothing(self):
        self.start()
        self.assertEqual(self.tab_of(self.mids["ann"]), TAB1)
        j = self.call(BOB, "live_join", q(self.token), u(TAB2))
        self.assertEqual(j["status"], "joined")
        self.assertEqual(self.tab_of(j["me"]), TAB2)
        sent = len(self.sent("members"))
        rev = self.pen_of()
        # A reload keeps its tab id: "already", nobody told, the pen untouched.
        again = self.call(BOB, "live_join", q(self.token), u(TAB2))
        self.assertEqual((again["status"], again["me"]), ("already", j["me"]))
        self.assertEqual(len(self.sent("members")), sent)
        self.assertEqual(self.pen_of(), rev)

    def test_a_second_tab_takes_over_the_first_answers_other_tab_and_changes_nothing(self):
        self.start()
        bob = self.call(BOB, "live_join", q(self.token), u(TAB2))["me"]
        members = len(self.sent("members"))
        # Bob opens the link in another browser (TAB3): the same member, now that tab's.
        j = self.call(BOB, "live_join", q(self.token), u(TAB3))
        self.assertEqual((j["status"], j["me"]), ("already", bob))
        self.assertEqual(self.tab_of(bob), TAB3)
        self.assertEqual(len(self.sent("members")), members + 1, "everyone (the old tab too) is told to read the people")
        sid = u(self.sid)
        # The old tab: every call answers other-tab.
        self.assertEqual(self.call(BOB, "live_state", sid, u(TAB2)), {"status": "other-tab"})
        self.assertEqual(self.call(BOB, "live_pen", sid, q("ask"), "null::uuid", u(TAB2)), {"status": "other-tab"})
        self.assertEqual(self.call(BOB, "live_leave", sid, u(TAB2)), {"status": "other-tab"})
        self.assertEqual(self.owner(f"select left_at is null from live_members where id = '{bob}';"), "t", "the old tab's leave didn't take the new one out")
        self.assertEqual(self.owner(f"select asked_no is null from live_members where id = '{bob}';"), "t", "its ask changed nothing")
        # The new tab works.
        self.assertEqual(self.call(BOB, "live_state", sid, u(TAB3))["status"], "ok")
        self.assertEqual(self.call(BOB, "live_pen", sid, q("ask"), "null::uuid", u(TAB3))["status"], "ok")

    def test_the_old_tab_holding_the_pen_sends_no_step_and_the_takeover_lets_the_pen_go(self):
        self.start()
        sid = u(self.sid)
        self.assertEqual(self.call(ANN, "live_step", sid, "1", q(step_text(self.sid, 1)), u(TAB1))["status"], "sent")
        holder, rev = self.pen_of()
        self.assertEqual(holder, self.mids["ann"])
        # Ann opens her session in a second browser: the pen is let go (that page hasn't the session's design yet).
        self.assertEqual(self.call(ANN, "live_join", q(self.token), u(TAB2))["status"], "already")
        holder2, rev2 = self.pen_of()
        self.assertEqual((holder2, int(rev2)), ("null", int(rev) + 1))
        self.assertEqual(self.sent("pen")[-1]["payload"]["holder"], None)
        self.assertEqual(self.call(ANN, "live_step", sid, "2", q(step_text(self.sid, 2)), u(TAB1)), {"status": "other-tab"})
        self.assertEqual(self.owner(f"select last_seq from live_sessions where id = '{self.sid}';"), "1")
        # The new tab takes the free pen and goes on from step 2.
        self.assertEqual(self.call(ANN, "live_pen", sid, q("take"), "null::uuid", u(TAB2))["status"], "ok")
        self.assertEqual(self.call(ANN, "live_step", sid, "2", q(step_text(self.sid, 2)), u(TAB2))["status"], "sent")

    def test_a_takeover_by_someone_not_holding_leaves_the_pen_where_it_is(self):
        self.start()
        self.call(BOB, "live_join", q(self.token), u(TAB2))
        before = self.pen_of()
        self.call(BOB, "live_join", q(self.token), u(TAB3))
        self.assertEqual(self.pen_of(), before)

    def test_calls_without_a_tab_are_closed_and_rows_without_one_answer_as_before(self):
        self.start()
        # Since 20261216200000_live_guards.sql a page can't call the versions without a tab (they skipped the check).
        sid = u(self.sid)
        for sql in [f"live_start({q('Other')})", f"live_join({q(self.token)})", f"live_state({sid})", f"live_pen({sid}, 'ask', null)",
                    f"live_step({sid}, 1, {q(step_text(self.sid, 1))})", f"live_leave({sid})"]:
            ok, out = self.as_user(BOB, f"select public.{sql};")
            self.assertFalse(ok, sql)
            self.assertIn("permission denied", out, sql)
        # Bob joined from an older page (no tab kept): any tab is his.
        bob = self.call(BOB, "live_join", q(self.token), u(TAB2))["me"]
        self.owner(f"update live_members set tab = null where id = '{bob}';")
        self.assertEqual(self.call(BOB, "live_state", u(self.sid), u(TAB3))["status"], "ok")

    def test_a_row_with_no_tab_takes_the_first_one_quietly(self):
        # Ann started from an older page (no tab) and holds the pen; her newer page joining just records its tab.
        r = self.call(ANN, "live_start", q("Bracket"), u(TAB3))
        self.sid, self.token = r["session"], r["token"]
        self.owner(f"update live_members set tab = null where id = '{r['me']}';")
        before = self.pen_of()
        members = len(self.sent("members"))
        self.assertEqual(self.call(ANN, "live_join", q(self.token), u(TAB1))["status"], "already")
        self.assertEqual(self.tab_of(r["me"]), TAB1)
        self.assertEqual(self.pen_of(), before, "the pen stays")
        self.assertEqual(len(self.sent("members")), members, "nobody told")

    def test_not_a_member_gone_and_a_missing_tab(self):
        self.start()
        self.assertEqual(self.call(ANN, "live_start", q("Other"), "null::uuid"), {"status": "bad"})
        sid = u(self.sid)
        self.assertEqual(self.call(BOB, "live_state", sid, u(TAB2))["status"], "not-member", "not a member: the old answer")
        self.assertEqual(self.call(BOB, "live_join", q(self.token), "null::uuid"), {"status": "gone"})
        self.assertEqual(self.call(BOB, "live_join", q("ab" * 32), u(TAB2)), {"status": "gone"})
        self.assertEqual(self.call(BOB, "live_state", u("0f0e0d0c-0b0a-4908-8706-050403020100"), u(TAB2))["status"], "gone")
        # Signed out: refused like the others.
        ok, out = self.as_user(None, f"select public.live_state({sid}, {u(TAB1)});")
        self.assertFalse(ok)

    def test_the_tab_check_can_fail(self):
        # Deliberate break: with live_tab_ok always true, the old tab's step goes through, and the test above must catch it.
        self.start()
        self.owner("create or replace function public.live_tab_ok(p_session uuid, p_tab uuid) returns boolean language sql as $$ select true $$;")
        self.call(ANN, "live_join", q(self.token), u(TAB2))
        self.call(ANN, "live_pen", u(self.sid), q("take"), "null::uuid", u(TAB2))
        self.assertEqual(self.call(ANN, "live_pen", u(self.sid), q("take"), "null::uuid", u(TAB1))["status"], "already-holder",
                         "broken: the old tab is answered as if it were the new one")


if __name__ == "__main__":
    unittest.main()
