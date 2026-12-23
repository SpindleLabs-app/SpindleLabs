"""Two live sessions at once, and a pen holder who isn't the starter (test audit, 22 Dec 2026), on a real PostgreSQL.

The other live tests have one session at a time, so a statement that forgot `session_id = ...` passed them all: one
session's fresh copy could have deleted every other session's steps. Here Ann's session and Dan's run side by side; what
happens in one never changes the other. Each test fails on such a wrong change to the live migrations.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import unittest

from test_live import ANN, BOB, CAT, DAN, USERS, LiveBase, chunk_text, q, step_text

MIB = 1024 * 1024
HASHES = {"ann": "a1" * 32, "dan": "d1" * 32}


class Room:
    """One session: its id, link token and member ids by name."""

    def __init__(self, sid, token, mids):
        self.sid, self.token, self.mids = sid, token, mids


class Base(LiveBase):
    def start(self, owner, *members):
        """`owner`'s session with `members` joined and its first full copy in (step 0, its text naming the owner)."""
        r = self.call(USERS[owner], "live_start", q(f"{owner}'s"))
        self.assertEqual(r["status"], "started")
        room = Room(r["session"], r["token"], {owner: r["me"]})
        for name in members:
            j = self.call(USERS[name], "live_join", q(room.token))
            self.assertEqual(j["status"], "joined")
            room.mids[name] = j["me"]
        self.assertEqual(self.put(room, owner, 0, self.copy(room, 0, owner)), "sent")
        return room

    def copy(self, room, seq, text, part=0, of=1, hash_=None):
        return chunk_text(room.sid, seq, part, of, text, hash_ or HASHES.get(text, "c1" * 32))

    def put(self, room, name, seq, text, before=""):
        return self.call(USERS[name], "live_step", f"'{room.sid}'::uuid", str(seq), q(text), before=before)["status"]

    def put_steps(self, room, name, seqs):
        for n in seqs:
            self.assertEqual(self.put(room, name, n, step_text(room.sid, n)), "sent")

    def act(self, room, name, action, to=None, before=""):
        return self.call(USERS[name], "live_pen", f"'{room.sid}'::uuid", q(action), f"'{to}'::uuid" if to else "null", before=before)

    def since(self, room, name, seq=1, part=0):
        r = self.call(USERS[name], "live_since", f"'{room.sid}'::uuid", str(seq), str(part))
        return [(s["seq"], s["part"]) for s in r["steps"]] if r["status"] == "ok" else r["status"]

    def rows(self, table, room):
        return int(self.owner(f"select count(*) from {table} where session_id = '{room.sid}';"))


class TwoSessions(Base):
    def test_a_fresh_copy_in_one_session_leaves_the_others_steps_and_copy(self):
        dan = self.start("dan", "cat")
        self.put_steps(dan, "dan", [1, 2])
        whole = {"status": "ok", "seq": 0, "hash": HASHES["dan"], "of": 1, "parts": [{"part": 0, "message": self.copy(dan, 0, "dan")}], "next": None}
        theirs = lambda: self.call(CAT, "live_sync", f"'{dan.sid}'::uuid", "0")
        self.assertEqual(theirs(), whole)
        ann = self.start("ann", "bob")
        self.assertEqual(theirs(), whole, "after Ann's first copy")
        self.put_steps(ann, "ann", [1, 2, 3])
        # Ann's new copy at 3, in two parts: the first replaces a half-sent one, the second completes it and drops
        # Ann's steps 1 to 3 and her old copy. Nothing of Dan's goes at either moment.
        for part in [0, 1]:
            self.assertEqual(self.put(ann, "ann", 3, self.copy(ann, 3, "x", part, 2)), "sent")
            self.assertEqual(theirs(), whole, f"after part {part}")
            self.assertEqual(self.since(dan, "cat"), [(1, 0), (2, 0)], f"after part {part}")
        self.assertEqual(self.since(ann, "bob"), "sync", "Ann's own steps went into her copy")
        self.assertEqual(self.rows("live_steps", ann), 0)

    def test_the_pen_moving_in_one_session_leaves_the_others_steps(self):
        # Ann's session is at 0, Dan's at 2: his steps are past her last one, as a half-sent change of hers would be.
        dan = self.start("dan", "cat")
        self.put_steps(dan, "dan", [1, 2])
        ann = self.start("ann", "bob")
        self.assertEqual(self.act(ann, "ann", "give", ann.mids["bob"])["status"], "ok")
        self.assertEqual(self.act(ann, "bob", "release")["status"], "ok")
        self.assertEqual(self.since(dan, "cat"), [(1, 0), (2, 0)])

    def test_the_pen_goes_only_to_someone_in_this_session(self):
        dan = self.start("dan", "cat")
        ann = self.start("ann", "bob")
        r = self.act(ann, "ann", "give", dan.mids["cat"])
        self.assertEqual((r["status"], r["pen"]["holder"]), ("bad-receiver", ann.mids["ann"]))
        self.assertEqual(self.act(ann, "ann", "touch")["pen"]["holder"], ann.mids["ann"])

    def test_a_starter_removes_only_people_in_their_own_session(self):
        dan = self.start("dan", "cat")
        ann = self.start("ann", "bob")
        self.assertEqual(self.status(ANN, "live_remove", f"'{ann.sid}'::uuid", f"'{dan.mids['cat']}'"), "bad")
        self.assertEqual(self.status(CAT, "live_state", f"'{dan.sid}'::uuid"), "ok", "Cat is still in Dan's session")

    def test_a_holder_at_work_keeps_only_their_own_pen(self):
        # Dan went 16 s ago (past 15): his pen is let go although Ann, in her session, is here and says so.
        dan = self.start("dan", "cat")
        ann = self.start("ann", "bob")
        self.owner(f"update live_sessions set holder_seen_at = now() - interval '16 seconds' where id = '{dan.sid}';")
        self.assertEqual(self.act(ann, "ann", "touch")["pen"]["holder"], ann.mids["ann"])
        self.assertIsNone(self.act(dan, "cat", "touch")["pen"]["holder"])

    def test_one_busy_session_doesnt_slow_another(self):
        # Ten messages in this very second (the cap) in Dan's session: he waits, Ann doesn't.
        dan = self.start("dan", "cat")
        ann = self.start("ann", "bob")
        ten = (f"insert into live_usage (session_id, user_id, kind, bytes) select '{dan.sid}', '{DAN}', 'send', 1 from generate_series(1, 10);")
        self.assertEqual(self.put(dan, "dan", 1, step_text(dan.sid, 1), before=ten), "busy")
        self.assertEqual(self.put(ann, "ann", 1, step_text(ann.sid, 1), before=ten), "sent")

    def test_a_half_sent_change_goes_by_its_own_sessions_clock(self):
        # Ann's half-sent change was last added to 71 minutes ago (past 70); Dan's session is at work now.
        dan = self.start("dan", "cat")
        ann = self.start("ann", "bob")
        self.assertEqual(self.put(ann, "ann", 1, self.copy(ann, 1, "x", 0, 2)), "sent")
        self.owner(f"update live_steps set at = now() - interval '71 minutes' where session_id = '{ann.sid}';")
        self.assertEqual(self.put(dan, "dan", 1, self.copy(dan, 1, "x", 0, 2)), "sent")
        self.owner("select live_drop_stale(null);")
        self.assertEqual((self.rows("live_steps", ann), self.rows("live_steps", dan)), (0, 1))


class HolderNotStarter(Base):
    def test_what_the_holder_sends_counts_for_the_starter(self):
        ann = self.start("ann", "bob")
        self.assertEqual(self.act(ann, "ann", "give", ann.mids["bob"])["status"], "ok")
        self.put_steps(ann, "bob", [1])
        self.assertEqual(self.owner(f"select count(*) from live_room_by_starter() where starter = '{BOB}';"), "0")
        # Ann's: her copy, Bob's step, and twice the step plus 512 for Realtime's copy of it (under its limit).
        copy, step = (len(t.encode()) for t in [self.copy(ann, 0, "ann"), step_text(ann.sid, 1)])
        self.assertEqual(int(self.owner(f"select bytes from live_room_by_starter() where starter = '{ANN}';")), copy + 3 * step + 512)

    def test_the_holders_own_full_sessions_dont_stop_the_starters(self):
        # Bob keeps 224 MiB in a session he started (his cap) and Cat 9 MiB (past her 8 MiB floor), so neither may keep
        # more; Ann keeps next to nothing. Bob holding the pen in Ann's session works there: the room is Ann's.
        ann = self.start("ann", "bob")
        self.assertEqual(self.act(ann, "ann", "give", ann.mids["bob"])["status"], "ok")
        for name, size in [("bob", 224 * MIB), ("cat", 9 * MIB)]:
            r = self.start(name)
            self.owner(f"update live_sync_parts set message = repeat('x', {size}) where session_id = '{r.sid}';")
            self.assertEqual(self.put(r, name, 1, step_text(r.sid, 1)), "busy", name)
        self.put_steps(ann, "bob", [1])


class OneSession(Base):
    def test_the_queue_is_in_asking_order_not_joining_order(self):
        # Bob joined before Cat; Cat asked first.
        ann = self.start("ann", "bob", "cat")
        self.act(ann, "cat", "ask")
        asks = self.act(ann, "bob", "ask")["pen"]["asks"]
        self.assertEqual(asks, [ann.mids["cat"], ann.mids["bob"]])
        self.assertEqual(self.sent("pen")[-1]["payload"]["asks"], asks, "as everyone hears it")

    def test_the_pen_never_goes_to_someone_who_left_or_was_removed(self):
        # Bob left and Cat was removed: neither can send a step, so with the pen theirs nobody could work.
        ann = self.start("ann", "bob", "cat")
        self.assertEqual(self.status(BOB, "live_leave", f"'{ann.sid}'::uuid"), "left")
        self.assertEqual(self.status(ANN, "live_remove", f"'{ann.sid}'::uuid", f"'{ann.mids['cat']}'"), "removed")
        for name in ["bob", "cat"]:
            r = self.act(ann, "ann", "give", ann.mids[name])
            self.assertEqual((r["status"], r["pen"]["holder"]), ("bad-receiver", ann.mids["ann"]), name)
        self.put_steps(ann, "ann", [1])

    def test_someone_who_left_reads_nothing_more(self):
        # Bob left (his page still knows the session's id); the design goes on without him until he joins again.
        ann = self.start("ann", "bob")
        self.assertEqual(self.status(BOB, "live_leave", f"'{ann.sid}'::uuid"), "left")
        self.put_steps(ann, "ann", [1])
        sid = f"'{ann.sid}'::uuid"
        self.assertEqual(self.status(BOB, "live_state", sid), "not-member")
        self.assertEqual(self.since(ann, "bob"), "not-member")
        self.assertEqual(self.status(BOB, "live_sync", sid, "0"), "not-member")
        self.assertEqual(self.act(ann, "bob", "ask")["status"], "not-member")
        self.assertEqual(self.status(BOB, "live_join", q(ann.token)), "joined")
        self.assertEqual(self.since(ann, "bob"), [(1, 0)])

    def test_a_minute_later_leaving_is_told_again(self):
        # Bob's joins and leaves were told ten times in one minute (the cap); that minute is over.
        ann = self.start("ann", "bob")
        full = "update live_members set notice_n = 10, rate_at = now() - interval '{}' where id = '" + ann.mids["bob"] + "';"
        before = len(self.sent("members"))
        self.owner(full.format("0 seconds"))
        self.assertEqual(self.status(BOB, "live_leave", f"'{ann.sid}'::uuid"), "left")
        self.assertEqual(len(self.sent("members")), before, "in that minute: not told")
        self.assertEqual(self.status(BOB, "live_join", q(ann.token)), "joined")
        self.owner(full.format("1 minute"))
        self.assertEqual(self.status(BOB, "live_leave", f"'{ann.sid}'::uuid"), "left")
        self.assertEqual(len(self.sent("members")), before + 1, "the others' lists must lose him")

    def test_the_owners_dashboard_counts_only_people_still_in(self):
        # Ann, Bob and Cat came in; Bob left and Cat was removed: one person is in a live session now.
        ann = self.start("ann", "bob", "cat")
        self.owner(f"insert into app_owners (user_id) values ('{ANN}');")
        now = lambda: self.call(ANN, "admin_stats")["now"]
        self.assertEqual((now()["live_sessions"], now()["live_people"]), (1, 3))
        self.assertEqual(self.status(BOB, "live_leave", f"'{ann.sid}'::uuid"), "left")
        self.assertEqual(now()["live_people"], 2)
        self.assertEqual(self.status(ANN, "live_remove", f"'{ann.sid}'::uuid", f"'{ann.mids['cat']}'"), "removed")
        self.assertEqual(now()["live_people"], 1)

    def test_the_last_step_stays_when_the_pen_moves(self):
        # Only a half-sent change past the last whole step goes with the pen; step 2 is whole and Cat still needs it.
        ann = self.start("ann", "bob", "cat")
        self.put_steps(ann, "ann", [1, 2])
        self.act(ann, "ann", "give", ann.mids["bob"])
        self.assertEqual(self.since(ann, "cat"), [(1, 0), (2, 0)])
        self.put_steps(ann, "bob", [3])
        self.act(ann, "bob", "release")
        self.assertEqual(self.since(ann, "cat"), [(1, 0), (2, 0), (3, 0)])

    def test_a_colour_comes_back_when_its_person_leaves(self):
        # Colours are 0 to 31: Bob has 1; he leaves; Cat, new, gets 1. Were they used up, a 33rd visitor couldn't join.
        ann = self.start("ann", "bob")
        self.assertEqual(self.status(BOB, "live_leave", f"'{ann.sid}'::uuid"), "left")
        self.assertEqual(self.status(CAT, "live_join", q(ann.token)), "joined")
        people = self.call(ANN, "live_state", f"'{ann.sid}'::uuid")["members"]
        self.assertEqual([m["colour"] for m in people], [0, 1])

    def test_catching_up_from_the_middle_of_a_big_change_misses_nothing_after_it(self):
        # Step 1 is a change in three pieces, 2 and 3 are steps (one piece, number 0).
        ann = self.start("ann", "bob")
        for part in range(3):
            self.assertEqual(self.put(ann, "ann", 1, self.copy(ann, 1, "x", part, 3)), "sent")
        self.put_steps(ann, "ann", [2, 3])
        self.assertEqual(self.since(ann, "bob", 1, 2), [(1, 2), (2, 0), (3, 0)])

    def test_download_my_data_counts_only_my_own_steps(self):
        # Ann sends steps 1 and 2, then Bob 3, 4 and 5.
        ann = self.start("ann", "bob")
        self.put_steps(ann, "ann", [1, 2])
        self.act(ann, "ann", "give", ann.mids["bob"])
        self.put_steps(ann, "bob", [3, 4, 5])
        for uid, mine in [(ANN, 2), (BOB, 3)]:
            part = json.loads(self.owner(f"select set_config('request.jwt.claim.sub', '{uid}', false); select my_data_part_live();").splitlines()[-1])
            self.assertEqual([s["steps_by_me"] for s in part["live_sessions"]], [mine])

    def test_a_slow_copy_still_arriving_keeps_its_first_pieces(self):
        # Ann's new copy of three pieces: the first came 71 minutes ago (past 70), the second just now. All of it stays.
        ann = self.start("ann", "bob")
        for part in [0, 1]:
            self.assertEqual(self.put(ann, "ann", 0, self.copy(ann, 0, "x", part, 3)), "sent")
        self.owner(f"update live_sync_parts set at = now() - interval '71 minutes' where session_id = '{ann.sid}' and \"of\" = 3 and part = 0;")
        self.owner("select live_drop_stale(null);")
        self.assertEqual(self.put(ann, "ann", 0, self.copy(ann, 0, "x", 2, 3)), "sent", "the last piece completes it")

    def test_one_viewers_reading_doesnt_use_up_anothers(self):
        # Cat has read 100 MiB from this session in the last hour (the cap for one person in one session).
        ann = self.start("ann", "bob", "cat")
        self.put_steps(ann, "ann", [1])
        self.owner(f"insert into live_usage (session_id, user_id, kind, bytes) values ('{ann.sid}', '{CAT}', 'read', {100 * MIB});")
        self.assertEqual(self.since(ann, "cat"), "busy")
        self.assertEqual(self.since(ann, "bob"), [(1, 0)])


if __name__ == "__main__":
    unittest.main()
