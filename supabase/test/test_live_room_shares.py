"""The room shared out by starter (supabase/migrations/20261219120000_live_room_shares.sql, merge review C3).

Before, the live room was one pool of 256 MiB and one account could keep 224 MiB in the sessions it started: two
accounts filled it and every live session answered "busy". Now every starter may keep 8 MiB whatever the others keep
(within the pool), and past that only one starter at a time may grow, to at most 256 - 3 x 8 = 232 MiB (its echo
counted), so three floors stay free. Each limit is checked at its edge, by hand, with Realtime's echo of a broadcast counted.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import unittest

from test_live import ANN, BOB, CAT, DAN, LIVE_FILES, LiveBase, chunk_text, q, step_text

MIB = 1024 * 1024
ROOM_SQL = [p for p in LIVE_FILES if p.endswith("_live_room_shares.sql")][0]


def echo(b):
    """The most Realtime keeps of a broadcast of b bytes (live_echo_bytes): 2b + 512, at most the envelope + 512."""
    return min(2 * b + 512, 245760 + 512)


class RoomShares(LiveBase):
    def all_bytes(self):
        return int(self.owner("select live_all_bytes();"))

    def room_of(self, uid):
        return int(self.owner(f"select coalesce((select bytes from live_room_by_starter() where starter = '{uid}'), 0);"))

    def park(self, owner, nbytes, sid=None):
        """`nbytes` more kept by a session `owner` started (a half-sent copy's piece), put in as the database's owner."""
        if sid is None:
            sid = self.call(owner, "live_start", q("Parked"))["session"]
        self.owner(f"insert into live_sync_parts (session_id, seq, hash, part, \"of\", message) values ('{sid}', 0, '{'cd' * 32}', 0, 2, repeat('x', {nbytes}));")
        return sid

    def own(self, nbytes):
        """Ann's own session (self.sid) keeps `nbytes` more, so her room is exactly what a test needs."""
        self.owner(f"delete from live_sync_parts where session_id = '{self.sid}' and hash = '{'cd' * 32}';")
        if nbytes > 0:
            self.park(ANN, nbytes, self.sid)

    def test_the_limits(self):
        g = json.loads(self.owner("select live_guard_limits();"))
        self.assertEqual((g["liveBytesAll"], g["liveFloorBytes"], g["liveFloorsKept"], g["keptBytesPerPerson"]), (256 * MIB, 8 * MIB, 3, 224 * MIB))
        # The one big session may reach 256 - 3 x 8 = 232 MiB, echo included: a starter keeping its whole 224 MiB of
        # steps and copies (the largest project's busiest session is 220.4 MiB) has 8 MiB left for the echo.
        self.assertEqual(g["liveBytesAll"] - g["liveFloorsKept"] * g["liveFloorBytes"], g["keptBytesPerPerson"] + 8 * MIB)

    def test_two_accounts_no_longer_block_everyone_by_hand(self):
        # Bob's session keeps 200 MiB and Cat's 50 MiB (put in directly, as two accounts filling the room might):
        # Ann's session holds its first copy. 250 MiB + a little: under the 256 MiB pool.
        self.session()
        self.park(BOB, 200 * MIB)
        cat = self.park(CAT, 50 * MIB)
        text = step_text(self.sid, 1)
        b = len(text.encode())
        self.assertLessEqual(self.all_bytes() + b + echo(b), 256 * MIB)
        # Ann is under her 8 MiB floor: her step goes, though two others keep far more than her.
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent")
        # Cat (past her floor) can't grow while Bob is past his; Bob can't either, while Cat is past hers. Each is
        # asked as live_step asks: may this starter keep this much more.
        ok = lambda who, n: self.owner(f"select live_room_ok('{who}', {n});")
        self.assertEqual(ok(CAT, 1), "f", "two big sessions at once")
        # And so a step in Cat's own session is refused, though the pool has room for it (it went, before).
        self.assertEqual(self.call(CAT, "live_step", q(cat) + "::uuid", "1", q(step_text(cat, 1)))["status"], "busy")
        self.assertEqual(ok(BOB, 1), "f", "two big sessions at once")
        # Cat back under her floor: Bob may grow again (to 232 MiB, the pool allowing).
        self.owner(f"update live_sync_parts set message = repeat('x', {4 * MIB}) where session_id = '{cat}';")
        self.assertEqual(ok(BOB, 1), "t")
        self.assertEqual(ok(CAT, 4 * MIB), "t", "Cat up to her floor exactly")
        self.assertEqual(ok(CAT, 4 * MIB + 1), "f", "one byte past her floor while Bob is big")
        # A copy replacing her 4 MiB half-sent one frees more than it adds: it goes, whatever the shares (A7-7).
        first = chunk_text(cat, 0, 0, 1, "{}")
        self.assertEqual(self.call(CAT, "live_step", q(cat) + "::uuid", "0", q(first))["status"], "sent")

    def test_a_floor_at_its_edge_with_another_big_session(self):
        # Bob keeps 200 MiB (the big one). Ann's room is set so that step 1 and its echo take her to exactly 8 MiB:
        # sent; one byte more: busy, though the pool has 40 MiB free.
        self.session()
        self.park(BOB, 200 * MIB)
        text = step_text(self.sid, 1)
        b = len(text.encode())
        self.own(0)
        start = self.room_of(ANN)
        self.own(8 * MIB - start - b - echo(b) + 1)
        self.assertEqual(self.room_of(ANN) + b + echo(b), 8 * MIB + 1)
        self.assertEqual(self.step(ANN, 1, text)["status"], "busy", "one byte past the floor")
        self.own(8 * MIB - start - b - echo(b))
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent", "the floor exactly")
        self.assertEqual(self.room_of(ANN), 8 * MIB)

    def test_the_big_session_stops_where_three_floors_stay_free(self):
        # Ann alone past her floor: her room (echo counted) may grow to 256 - 3 x 8 = 232 MiB exactly, not a byte more,
        # though the pool would take 24 MiB more. Her steps and copies stay under her own 224 MiB (keptBytesPerPerson):
        # 8 MiB of it is echo, put in as the owner. Dan keeps 1 MiB (under his floor), which doesn't stop her.
        self.session()
        self.park(DAN, MIB)
        text = step_text(self.sid, 1)
        b = len(text.encode())
        self.owner(f"insert into live_usage (session_id, user_id, kind, bytes) values ('{self.sid}', '{ANN}', 'echo', {8 * MIB});")
        self.own(0)
        start = self.room_of(ANN)
        self.own(232 * MIB - start - b - echo(b) + 1)
        self.assertEqual(self.step(ANN, 1, text)["status"], "busy", "one byte past 232 MiB")
        self.own(232 * MIB - start - b - echo(b))
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent", "232 MiB exactly")
        self.assertEqual(self.room_of(ANN), 232 * MIB)
        # Three others still have their whole floor each: 232 + 3 x 8 = 256 MiB, with Dan's 1 MiB inside his.
        self.assertEqual(self.owner(f"select live_room_ok('{DAN}', {7 * MIB});"), "t")

    def test_the_pool_still_bounds_everything(self):
        # Ann under her floor is still refused once the whole pool is full (the database's own ceiling for live).
        self.session()
        text = step_text(self.sid, 1)
        b = len(text.encode())
        room = 256 * MIB - self.all_bytes() - b - echo(b)
        self.park(BOB, 4 * MIB)
        self.park(CAT, 4 * MIB)
        dan = self.park(DAN, room - 8 * MIB + 1)
        self.assertLess(self.room_of(ANN) + b + echo(b), 8 * MIB)
        self.assertEqual(self.step(ANN, 1, text)["status"], "busy", "one byte past 256 MiB")
        self.assertEqual(self.owner(f"select live_room_ok('{ANN}', {b + echo(b)});"), "f", "live_room_ok's own pool check")
        self.owner(f"update live_sync_parts set message = repeat('x', {room - 8 * MIB}) where session_id = '{dan}';")
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent", "256 MiB exactly")
        self.assertEqual(self.all_bytes(), 256 * MIB)

    def test_the_echo_counts_for_its_starter(self):
        self.session()
        before = self.room_of(ANN)
        text = step_text(self.sid, 1)
        b = len(text.encode())
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent")
        self.assertEqual(self.room_of(ANN), before + b + echo(b))
        # A copy is not broadcast: no echo is counted for it.
        echoes = self.owner("select count(*) from live_usage where kind = 'echo';")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 0, 1, "{}", "ef" * 32))["status"], "sent")
        self.assertEqual(self.owner("select count(*) from live_usage where kind = 'echo';"), echoes)
        # Bob's echo is not Ann's: Bob starts his own session; Ann's room doesn't move.
        mine = self.room_of(ANN)
        self.park(BOB, 1000)
        self.assertEqual(self.room_of(ANN), mine)
        self.assertEqual(self.room_of(BOB), 1000)

    def test_a_stopped_sessions_echo_still_counts_for_its_starter(self):
        # App-wide hunt 22 Dec 2026, A7-6: Realtime keeps a broadcast's echo for about 12 minutes after the session is
        # stopped; it stays in the pool, so it must stay in its starter's room too, or one account fills the room by
        # starting and stopping. Three steps of about 100 KB, then live_stop.
        self.session()
        for n in range(1, 4):
            self.assertEqual(self.step(ANN, n, step_text(self.sid, n, pad="x" * 100000))["status"], "sent")
        echoes = int(self.owner("select sum(bytes) from live_usage where kind = 'echo';"))
        self.assertGreater(echoes, 3 * 200000)
        self.assertEqual(self.call(ANN, "live_stop", q(self.sid) + "::uuid")["status"], "stopped")
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{self.sid}';"), "0", "the session's row is gone")
        self.assertEqual(self.all_bytes(), echoes, "the echo is all the pool keeps now")
        self.assertEqual(self.room_of(ANN), echoes, "and it is Ann's")
        self.assertEqual(self.room_of(BOB), 0)
        # An echo row written before this migration (no starter) still counts by its live session, as before.
        self.session()
        self.owner(f"insert into live_usage (session_id, user_id, kind, bytes) values ('{self.sid}', '{BOB}', 'echo', 1000);")
        first = len(chunk_text(self.sid, 0, 0, 1, "{}").encode())
        self.assertEqual(self.room_of(ANN), echoes + first + 1000)

    def test_a_copy_that_frees_room_goes_and_a_stuck_step_asks_for_one(self):
        # A7-7: Bob keeps 9 MiB (past his floor); Ann's session keeps 43 steps of 195,000 bytes (about 8 MiB) over its
        # first copy (a chunk of "{}"). Her next step would take her past her floor while Bob is big: the shares hold it back. A fresh
        # copy frees all 43 steps, so "sync-needed" (not "busy" for ever); the copy itself, 190,000 bytes, frees far more
        # than it adds and goes.
        self.session()
        self.park(BOB, 9 * MIB)
        self.owner(f"""insert into live_steps (session_id, seq, part, "of", kind, author, message)
            select '{self.sid}', g, 0, 1, 'step', '{self.mids["ann"]}', repeat('x', 195000) from generate_series(1, 43) g;
            update live_sessions set last_seq = 43 where id = '{self.sid}';""")
        self.assertEqual(self.room_of(ANN), len(chunk_text(self.sid, 0, 0, 1, "{}").encode()) + 43 * 195000)
        self.assertEqual(self.step(ANN, 44, step_text(self.sid, 44, pad="y" * 80000))["status"], "sync-needed")
        copy = chunk_text(self.sid, 43, 0, 1, "z" * 190000, "ef" * 32)
        self.assertEqual(self.step(ANN, 43, copy)["status"], "sent")
        self.assertEqual(self.room_of(ANN), len(copy.encode()), "only the new copy is kept")

    def test_a_copy_that_adds_more_than_it_frees_is_held_by_the_shares(self):
        # Ann keeps 8 MiB less 100 KB in a second session; her first session's copy is a chunk of "{}" and it has no steps. Bob
        # is big. A new 150 KB copy frees only that: the shares hold it back ("busy", no copy would help). A step there is
        # held back too, and as its session's steps keep nothing a copy could free, "busy", not "sync-needed".
        self.session()
        self.park(BOB, 9 * MIB)
        self.park(ANN, 8 * MIB - 100000)
        copy = chunk_text(self.sid, 0, 0, 1, "z" * 150000, "ef" * 32)
        self.assertEqual(self.step(ANN, 0, copy)["status"], "busy")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1, pad="y" * 80000))["status"], "busy")
        # And a session whose copy keeps more than its steps answers "busy" too: a fresh copy would free nothing.
        self.owner(f"update live_sync_parts set message = repeat('x', 300000) where session_id = '{self.sid}' and hash = '{'ab' * 32}';")
        self.owner(f"""insert into live_steps (session_id, seq, part, "of", kind, author, message) values ('{self.sid}', 1, 0, 1, 'step', '{self.mids["ann"]}', repeat('x', 1000));
            update live_sessions set last_seq = 1 where id = '{self.sid}';""")
        self.assertEqual(self.step(ANN, 2, step_text(self.sid, 2, pad="y" * 80000))["status"], "busy")

    def test_a_freeing_copy_is_still_bounded_by_the_pool(self):
        # Ann's session keeps 43 steps (about 8 MiB); Dan fills the pool to within 100 bytes of 256 MiB. Her fresh copy of
        # 190,000 bytes would free 8 MiB once complete, but until then the pool would hold it on top: "busy".
        self.session()
        self.owner(f"""insert into live_steps (session_id, seq, part, "of", kind, author, message)
            select '{self.sid}', g, 0, 1, 'step', '{self.mids["ann"]}', repeat('x', 195000) from generate_series(1, 43) g;
            update live_sessions set last_seq = 43 where id = '{self.sid}';""")
        copy = chunk_text(self.sid, 43, 0, 1, "z" * 190000, "ef" * 32)
        dan = self.park(DAN, 256 * MIB - self.all_bytes() - len(copy.encode()) + 1)
        self.assertEqual(self.step(ANN, 43, copy)["status"], "busy", "one byte past 256 MiB")
        self.owner(f"update live_sync_parts set message = repeat('x', octet_length(message) - 1) where session_id = '{dan}';")
        self.assertEqual(self.step(ANN, 43, copy)["status"], "sent", "256 MiB exactly")

    def test_the_helpers_are_the_servers_own(self):
        for sql in [f"live_room_ok('{ANN}', 1)", "live_room_by_starter()"]:
            ok, out = self.as_user(ANN, f"select {sql};")
            self.assertFalse(ok, sql)
            self.assertIn("permission denied", out)


def broken(find, replace):
    with open(ROOM_SQL, encoding="utf-8") as f:
        text = f.read()
    assert text.count(find) == 1, find
    return {ROOM_SQL: text.replace(find, replace)}


class DeliberateBreaks(unittest.TestCase):
    """Each break of a rule must make its test fail."""

    BREAKS = [
        ("two big at once", "if exists (select from public.live_room_by_starter() r where r.starter <> p_starter and r.bytes > floor_bytes) then",
         "if false then", "test_two_accounts_no_longer_block_everyone_by_hand"),
        ("no floor", "if mine + p_add <= floor_bytes then", "if false then", "test_two_accounts_no_longer_block_everyone_by_hand"),
        ("floor 1 byte more", "'liveFloorBytes', 8388608,", "'liveFloorBytes', 8388609,", "test_a_floor_at_its_edge_with_another_big_session"),
        ("no floors kept", "return mine + p_add <= pool - (g->>'liveFloorsKept')::bigint * floor_bytes;", "return true;", "test_the_big_session_stops_where_three_floors_stay_free"),
        ("pool unchecked", "if public.live_all_bytes() + p_add > pool then", "if false then", "test_the_pool_still_bounds_everything"),
        ("echo not the starter's", "where u.kind = 'echo' and u.at > now()", "where false and u.kind = 'echo' and u.at > now()", "test_the_echo_counts_for_its_starter"),
        ("old pool check", "        elsif not public.live_room_ok(s.owner_id, adds) then",
         "        elsif public.live_all_bytes() + bytes > (public.live_guard_limits()->>'liveBytesAll')::bigint then", "test_two_accounts_no_longer_block_everyone_by_hand"),
        ("stopped echo counts for nobody", "select coalesce(u.starter, s.owner_id), u.bytes", "select s.owner_id, u.bytes", "test_a_stopped_sessions_echo_still_counts_for_its_starter"),
        ("echo row without its starter", "values (p_session, me, 'echo', public.live_echo_bytes(bytes), s.owner_id);", "values (p_session, me, 'echo', public.live_echo_bytes(bytes), null);", "test_a_stopped_sessions_echo_still_counts_for_its_starter"),
        ("a freeing copy held by the shares", "if not broadcast and sofar + bytes <= frees then", "if false then", "test_a_copy_that_frees_room_goes_and_a_stuck_step_asks_for_one"),
        ("any copy passes the shares", "if not broadcast and sofar + bytes <= frees then", "if not broadcast then", "test_a_copy_that_adds_more_than_it_frees_is_held_by_the_shares"),
        ("a freeing copy past the pool", "          if public.live_all_bytes() + adds > (public.live_guard_limits()->>'liveBytesAll')::bigint then", "          if false then", "test_a_freeing_copy_is_still_bounded_by_the_pool"),
        ("never sync-needed", "return jsonb_build_object('status', 'sync-needed');", "return jsonb_build_object('status', 'busy');", "test_a_copy_that_frees_room_goes_and_a_stuck_step_asks_for_one"),
        ("sync-needed whatever the copy", "if steps_kept > coalesce(", "if true or steps_kept > coalesce(", "test_a_copy_that_adds_more_than_it_frees_is_held_by_the_shares"),
    ]

    def test_each_break_fails_its_test(self):
        for name, find, replace, test in self.BREAKS:
            with self.subTest(name):
                cls = type("Broken", (RoomShares,), {"live_sql": broken(find, replace)})
                result = unittest.TestResult()
                cls.setUpClass()
                try:
                    cls(test).run(result)
                finally:
                    cls.tearDownClass()
                self.assertGreater(len(result.failures) + len(result.errors), 0, f"breaking '{name}' went unnoticed")


if __name__ == "__main__":
    unittest.main()
