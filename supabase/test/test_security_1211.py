"""Fixes from the security hunt of 2026-12-11 (supabase/migrations/20261211120000_security_hunt_fixes.sql), checked on
a real PostgreSQL. The findings are in the private tracking issue (bug-reports#8); each test names the item it closes.

Same throwaway cluster and roles as test_database.py. Every limit is tried at its edge (0.9x / 1.1x, or one byte
either side), and each "after deleting the account" case deletes the account the way Supabase does (the auth.users row
goes, its foreign keys cascade or set null) and signs the same Google address in again as a NEW account id.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import unittest
import uuid

from test_database import ADA, BO, HERE, MIGRATIONS, Cluster
from test_live import ANN, BOB, CAT, DAN, LiveBase, chunk_text, step_text

CY = "33333333-3333-4333-8333-333333333333"
OZ = "44444444-4444-4444-8444-444444444444"
PASSWORD = "printer-goblin-42"
MIB = 1024 * 1024


def q(text):
    return "'" + text.replace("'", "''") + "'"


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()

    @classmethod
    def tearDownClass(cls):
        cls.pg.stop()

    def setUp(self):
        ok, out = self.pg.fresh()
        self.assertTrue(ok, out)
        for uid, email in [(ADA, "ada@example.com"), (BO, "bo@example.com"), (CY, "cy@example.com"), (OZ, "oz@example.com")]:
            self.owner(f"insert into auth.users (id, email) values ('{uid}', '{email}');")
        self.owner("insert into public.app_owners (user_id) values ('%s');" % OZ)

    def owner(self, sql):
        ok, out = self.pg.psql(sql)
        self.assertTrue(ok, out)
        return out

    def as_role(self, role, sql, uid=None, before=""):
        claim = f"select set_config('request.jwt.claim.sub', '{uid}', true);" if uid else ""
        return self.pg.psql(f"begin;\n\\o /dev/null\n{before}\nset local role {role};\nselect 1; {claim}\n\\o\n{sql}\ncommit;")

    def value(self, sql, uid=None, role="authenticated", before=""):
        ok, out = self.as_role(role, sql, uid, before)
        self.assertTrue(ok, out)
        return out

    def new_account(self, email):
        """A first sign-in: a fresh account id for `email`."""
        uid = str(uuid.uuid4())
        self.owner(f"insert into auth.users (id, email) values ('{uid}', {q(email)});")
        return uid

    def delete_account(self, uid):
        self.owner(f"delete from auth.users where id = '{uid}';")


class PreviewPassword(Base):
    """A1/G2 and A2: wrong tries outlive the account, and the everyone-limit counts people, not tries."""

    def setUp(self):
        super().setUp()
        self.assertEqual(self.value(f"select set_preview_password({q(PASSWORD)});", OZ), "saved")

    def enter(self, password, uid):
        return self.value(f"select enter_preview_password({q(password)});", uid)

    def test_deleting_the_account_does_not_give_five_new_tries(self):
        ada = self.new_account("guesser@example.com")
        for i in range(5):
            self.assertEqual(self.enter(f"wrong-{i}", ada), "wrong")
        self.assertEqual(self.enter(PASSWORD, ada), "wait")
        self.delete_account(ada)
        again = self.new_account("guesser@example.com")
        self.assertEqual(self.enter(PASSWORD, again), "wait", "the same Google address, a new account id: still waits")
        # Case and spaces don't make another person (Google addresses are case-insensitive).
        other_case = self.new_account("  GUESSER@Example.com ")
        self.assertEqual(self.enter(PASSWORD, other_case), "wait")
        # Someone else entirely is not held back by it.
        self.assertEqual(self.enter(PASSWORD, ADA), "in")

    def test_the_hour_still_ends_for_a_deleted_account(self):
        ada = self.new_account("guesser@example.com")
        for i in range(5):
            self.enter(f"wrong-{i}", ada)
        self.delete_account(ada)
        again = self.new_account("guesser@example.com")
        self.owner("update preview_password_tries set tried_at = tried_at - interval '54 minutes' where true;")
        self.assertEqual(self.enter(PASSWORD, again), "wait", "54 minutes (0.9x) still counts")
        self.owner("update preview_password_tries set tried_at = tried_at - interval '12 minutes' where true;")
        self.assertEqual(self.enter(PASSWORD, again), "in", "66 minutes (1.1x) has passed")

    def test_tries_are_kept_by_a_salted_hash_never_the_address_or_the_account(self):
        ada = self.new_account("guesser@example.com")
        self.enter("wrong-1", ada)
        self.delete_account(ada)
        row = self.owner("select coalesce(user_id::text, 'none') || '|' || who from preview_password_tries;")
        user_id, who = row.split("|")
        self.assertEqual(user_id, "none", "the deleted account's id is not kept")
        self.assertRegex(who, r"^[0-9a-f]{64}$")
        plain = self.owner("select encode(sha256(convert_to('guesser@example.com', 'UTF8')), 'hex');")
        self.assertNotEqual(who, plain, "an unsalted hash of the address could be looked up")
        self.assertNotIn("guesser", self.owner("select string_agg(t::text, ',') from preview_password_tries t;"))

    def test_six_guessers_no_longer_lock_friends_out(self):
        # A2: 6 accounts x 5 wrong = 30 tries used to answer "busy" to everyone, the right password included.
        for n in range(6):
            uid = self.new_account(f"stranger{n}@example.com")
            for i in range(5):
                self.assertEqual(self.enter(f"wrong-{i}", uid), "wrong")
        self.assertEqual(self.enter(PASSWORD, BO), "in")

    def test_three_hundred_people_guessing_wrong_in_an_hour_closes_it_to_new_people(self):
        # 270 other people already guessed wrong this hour: the 30 here reach the everyone-limit of 300.
        self.owner("insert into preview_password_tries (who) select encode(sha256(g::text::bytea), 'hex') from generate_series(1, 270) g;")
        people = [self.new_account(f"p{n}@example.com") for n in range(30)]
        for uid in people[:29]:
            self.assertEqual(self.enter("wrong", uid), "wrong")
        self.assertEqual(self.enter(PASSWORD, ADA), "in", "299 people: a new person still gets in")
        self.assertEqual(self.enter("wrong", people[29]), "wrong")
        self.assertEqual(self.enter(PASSWORD, BO), "busy", "300 people: a new person waits")
        self.assertEqual(self.enter("wrong-again", people[0]), "wrong", "someone already counted keeps their own five")
        # Deleting the 30 accounts doesn't open it again.
        for uid in people:
            self.delete_account(uid)
        self.assertEqual(self.enter(PASSWORD, BO), "busy")
        self.owner("update preview_password_tries set tried_at = tried_at - interval '61 minutes' where true;")
        self.assertEqual(self.enter(PASSWORD, BO), "in")

    def test_the_limits_say_what_they_count(self):
        lim = json.loads(self.owner("select preview_password_limits();"))
        self.assertEqual((lim["wrong_per_account"], lim["wrong_people_everyone"], lim["window_seconds"]), (5, 300, 3600))

    def test_getting_in_forgets_only_that_persons_tries(self):
        self.enter("wrong", ADA)
        self.enter("wrong", BO)
        self.assertEqual(self.enter(PASSWORD, ADA), "in")
        self.assertEqual(self.owner("select count(*) from preview_password_tries;"), "1")

    def test_download_my_data_still_shows_my_tries(self):
        self.enter("wrong-1", BO)
        mine = json.loads(self.value("select my_data();", BO, "postgres"))["preview"]
        self.assertEqual(len(mine["wrong_tries_kept"]), 1)

    def test_the_browser_reads_nothing_of_it(self):
        for role in ("anon", "authenticated"):
            ok, out = self.as_role(role, "select count(*) from preview_password_tries;", BO)
            self.assertFalse(ok, out)
            ok, out = self.as_role(role, "select count(*) from identity_salt;", BO)
            self.assertFalse(ok, out)
            ok, out = self.as_role(role, f"select identity_key('{BO}');", BO)
            self.assertFalse(ok, out)


class Reports(Base):
    """A3: a deleted reporter's reports still count toward the link's cap, and never use the signed-out quota."""

    def setUp(self):
        super().setUp()
        self.owner("update share_switch set sharing_on = true where true;")
        self.link = json.loads(self.value("select share_design('Box', '{\"name\":\"Box\"}', null);", ADA))["id"]

    def report(self, uid=None):
        return self.value(f"select report_share('{self.link}', 'copied', 'it copies mine');", uid, "authenticated" if uid else "anon")

    def reports_from_a_deleted_account(self, n):
        gone = self.new_account("gone@example.com")
        self.owner(f"insert into share_reports (share_id, reporter, kind, reason) select '{self.link}', '{gone}', 'other', 'x' from generate_series(1, {n});")
        self.delete_account(gone)

    def test_the_link_cap_counts_reports_whose_reporter_deleted_their_account(self):
        self.reports_from_a_deleted_account(199)
        self.assertEqual(self.report(BO), "kept", "199 + 1 = 200")
        self.assertEqual(self.report(CY), "enough", "the 201st")

    def test_deleted_reporters_never_use_the_signed_out_quota(self):
        self.reports_from_a_deleted_account(200)
        for _ in range(19):
            self.assertEqual(self.report(), "kept")
        self.assertEqual(self.report(), "kept", "the 20th signed-out")
        self.assertEqual(self.report(), "enough", "the 21st signed-out")

    def test_each_report_says_whether_it_was_signed_in(self):
        self.report(BO)
        self.report()
        self.assertEqual(self.owner("select string_agg(signed_in::text, ',' order by id) from share_reports;"), "true,false")
        self.delete_account(BO)
        self.assertEqual(self.owner("select string_agg(signed_in::text || ':' || (reporter is null)::text, ',' order by id) from share_reports;"), "true:true,false:true")


class DisplayNameKey(Base):
    """A5: the app never calls display_name_key, so the browser may not (set_display_name still uses it)."""

    def test_closed_to_the_browser(self):
        for role in ("anon", "authenticated"):
            ok, out = self.as_role(role, "select display_name_key('Ada');", ADA)
            self.assertFalse(ok, f"{role}: {out}")
        self.assertEqual(self.value("select set_display_name('Ada Lovelace');", ADA), "saved")


class LibraryFiles(Base):
    """G1: an account with files in the library bucket is deleted only after its files (by the billing function)."""

    def setUp(self):
        super().setUp()
        self.owner("update share_switch set sharing_on = true where true;")

    def entry_with_file(self, uid, size=1000):
        e = json.loads(self.value("select begin_publish('Bracket', 'An L bracket.', 'CC-BY-4.0', array['bracket'], null);", uid))["id"]
        self.value(f"insert into storage.objects (bucket_id, name, owner_id, metadata) values ('library', '{e}.spindle', '{uid}', jsonb_build_object('size', {size}, 'mimetype', 'application/json'));", uid)
        return e

    def test_delete_my_account_refuses_while_files_are_kept(self):
        e = self.entry_with_file(ADA)
        ok, out = self.as_role("authenticated", "select delete_my_account();", ADA)
        self.assertFalse(ok, "deleted with files left in the bucket")
        self.assertIn("library files", out)
        # The billing function lists them (as the server), deletes them through Storage, then deletion goes ahead.
        names = json.loads(self.value(f"select library_files_of('{ADA}');", role="service_role"))
        self.assertEqual(names, [f"{e}.spindle"])
        self.owner(f"delete from storage.objects where name = '{e}.spindle';")
        self.value("select delete_my_account();", ADA)
        self.assertEqual(self.owner(f"select count(*) from auth.users where id = '{ADA}';"), "0")

    def test_an_account_without_files_deletes_at_once(self):
        json.loads(self.value("select begin_publish('Bracket', 'An L bracket.', 'CC-BY-4.0', array['bracket'], null);", ADA))
        self.value("select delete_my_account();", ADA)
        self.assertEqual(self.owner(f"select count(*) from auth.users where id = '{ADA}';"), "0")

    def test_the_file_list_is_only_the_persons_and_only_for_the_server(self):
        mine = self.entry_with_file(ADA)
        self.entry_with_file(BO)
        self.assertEqual(json.loads(self.value(f"select library_files_of('{ADA}');", role="service_role")), [f"{mine}.spindle"])
        self.assertEqual(json.loads(self.value(f"select library_files_of('{CY}');", role="service_role")), [])
        for role in ("anon", "authenticated"):
            ok, out = self.as_role(role, f"select library_files_of('{ADA}');", ADA)
            self.assertFalse(ok, out)

    def test_the_owner_can_list_files_left_by_accounts_deleted_before_this_fix(self):
        kept = self.entry_with_file(ADA)
        orphan = self.entry_with_file(BO, 3000)
        self.delete_account(BO)  # the old way: the rows go, the file stays
        # In the SQL editor, as the database's owner.
        self.assertEqual(json.loads(self.owner("select library_orphan_files();")), [{"name": f"{orphan}.spindle", "bytes": 3000}])
        self.assertIn(kept, self.owner("select string_agg(name, ',') from storage.objects;"))
        for role in ("anon", "authenticated"):
            ok, out = self.as_role(role, "select library_orphan_files();", OZ)
            self.assertFalse(ok, f"{role} may list them: {out}")


class ProjectCeiling(Base):
    """G4: past the project's database ceiling, nothing new is kept (plain answers the app already knows)."""

    def setUp(self):
        super().setUp()
        self.owner("update share_switch set sharing_on = true where true;")
        self.owner(f"insert into community_testers (user_id) values ('{ADA}');")

    def ceiling(self, delta):
        """Moves the ceiling to the database's size now plus `delta` bytes (a test stands in for 400 MB)."""
        size = int(self.owner("select pg_database_size(current_database());"))
        self.owner(f"create or replace function public.project_limits() returns jsonb language sql immutable set search_path = '' as $$ select jsonb_build_object('maxDatabaseBytes', {size + delta}::bigint) $$;")

    def test_the_ceiling_is_400_mb(self):
        self.assertEqual(json.loads(self.owner("select project_limits();")), {"maxDatabaseBytes": 400 * 1000 * 1000})
        self.assertEqual(self.owner("select project_full();"), "f")

    def test_under_the_ceiling_everything_goes(self):
        self.ceiling(50 * MIB)
        self.assertEqual(json.loads(self.value("select save_design(null, null, 'Box', 'design', '{}', null, now());", ADA))["status"], "saved")
        self.assertEqual(json.loads(self.value("select share_design('Box', '{\"name\":\"Box\"}', null);", ADA))["status"], "shared")
        self.assertEqual(json.loads(self.value("select begin_publish('Bracket', 'An L bracket.', 'CC-BY-4.0', array['bracket'], null);", ADA))["status"], "ready")
        self.assertEqual(json.loads(self.value("select live_start('Box', '7ab00000-0000-4000-8000-00000000ada0');", ADA))["status"], "started")

    def test_past_the_ceiling_nothing_new_is_kept(self):
        started = json.loads(self.value("select live_start('Box', '7ab00000-0000-4000-8000-00000000ada0');", ADA))
        self.ceiling(-1)
        self.assertEqual(self.owner("select project_full();"), "t")
        self.assertEqual(json.loads(self.value("select save_design(null, null, 'Box', 'design', '{}', null, now());", ADA)), {"status": "full", "why": "service"})
        self.assertEqual(json.loads(self.value("select share_design('Box', '{\"name\":\"Box\"}', null);", ADA)), {"status": "full"})
        self.assertEqual(json.loads(self.value("select begin_publish('Bracket', 'An L bracket.', 'CC-BY-4.0', array['bracket'], null);", ADA)), {"status": "full"})
        self.assertEqual(json.loads(self.value("select live_start('Box', '7ab00000-0000-4000-8000-00000000ada0');", ADA)), {"status": "full"})
        sid = started["session"]
        chunk = json.dumps({"type": "chunk", "session": sid, "seq": 0, "part": 0, "of": 1, "hash": "ab" * 32, "text": "{}"})
        self.assertEqual(json.loads(self.value(f"select live_step('{sid}', 0, {q(chunk)}, '7ab00000-0000-4000-8000-00000000ada0');", ADA)), {"status": "busy"})
        self.assertEqual(self.owner("select count(*) from designs;"), "0")
        self.assertEqual(self.owner("select count(*) from shares;"), "0")

    def test_the_wrapped_functions_keep_their_rules_and_their_inner_halves_stay_closed(self):
        ok, out = self.as_role("anon", "select save_design(null, null, 'Box', 'design', '{}', null, now());")
        self.assertFalse(ok, out)
        for inner in ("save_design_core", "share_design_core", "begin_publish_core", "live_start_core", "live_step_core", "live_since_core", "live_sync_core"):
            for role in ("anon", "authenticated"):
                n = self.owner(f"select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = '{inner}' and has_function_privilege('{role}', p.oid, 'execute');")
                self.assertEqual(n, "0", f"{role} may run {inner}")


class BugReportBytes(Base):
    """B1: one sender may send at most 20 MiB of designs and pictures a day."""

    def allowed(self, sender, size):
        return self.value(f"select bug_report_allowed('{sender}', {size});", role="service_role") == "t"

    def test_twenty_mib_a_day_per_sender(self):
        one, two = "a" * 64, "b" * 64
        self.owner(f"insert into bug_report_log (sender, at, bytes) values ('{one}', now() - interval '20 hours', {18 * MIB});")
        self.assertFalse(self.allowed(one, 2 * MIB + 1), "one byte past 20 MiB")
        self.assertTrue(self.allowed(one, 2 * MIB), "exactly 20 MiB")
        self.assertFalse(self.allowed(one, 1), "nothing more today")
        self.assertTrue(self.allowed(one, 0), "a report without a design or picture still goes")
        self.assertTrue(self.allowed(two, 6 * MIB), "another sender is not held back")

    def test_a_day_old_bytes_are_forgotten(self):
        one = "c" * 64
        self.owner(f"insert into bug_report_log (sender, at, bytes) values ('{one}', now() - interval '25 hours', {20 * MIB});")
        self.assertTrue(self.allowed(one, 6 * MIB))

    def test_the_limits(self):
        self.assertEqual(json.loads(self.owner("select bug_report_limits();")),
                         {"per_sender_hour": 5, "per_sender_day": 15, "all_day": 200, "design_bytes_day": 100 * MIB, "bytes_per_sender_day": 20 * MIB})


EVE_TESTER = "f6666666-6666-4666-8666-666666666666"


class LiveTesters(LiveBase):
    """LiveBase with one more tester, Eve-the-tester, who is in no session."""

    def setUp(self):
        super().setUp()
        self.owner(f"insert into auth.users (id, email) values ('{EVE_TESTER}', 'evet@example.com'); insert into community_testers (user_id) values ('{EVE_TESTER}');")


class LiveKeep(LiveTesters):
    """D1/G3: what one person's sessions keep is capped, and half-sent copies and changes don't sit for ever."""

    def guard(self):
        return json.loads(self.owner("select live_guard_limits();"))

    def test_the_guard_limits(self):
        # (20261216200000_live_guards.sql added the rest; test_live_guards.py checks them.)
        g = self.guard()
        self.assertEqual({k: g[k] for k in ["keptBytesPerPerson", "staleMinutes", "readBytesPerHour", "readBytesPerDay"]},
                         {"keptBytesPerPerson": 224 * MIB, "staleMinutes": 70, "readBytesPerHour": 200 * MIB, "readBytesPerDay": 500 * MIB})

    def park(self, sid, nbytes, table="live_sync_parts"):
        """Bytes kept for session `sid` as a complete copy's piece (or a step), put in by the owner."""
        if table == "live_sync_parts":
            self.owner(f"insert into live_sync_parts (session_id, seq, hash, part, \"of\", message) values ('{sid}', 0, '{'cd' * 32}', 0, 1, repeat('x', {nbytes}));")
        else:
            self.owner(f"insert into live_steps (session_id, seq, part, \"of\", kind, author, message) values ('{sid}', 900, 0, 2, 'chunk', '{self.mids['ann']}', repeat('x', {nbytes}));")

    def kept(self):
        return int(self.owner(f"select live_kept_bytes('{ANN}');"))

    def test_one_person_keeps_at_most_224_mib_across_their_sessions(self):
        self.session()
        other = self.call(ANN, "live_start", q("Second"))["session"]
        text = step_text(self.sid, 1)
        room = 224 * MIB - self.kept() - len(text.encode())
        self.park(other, room + 1)
        self.owner("delete from live_usage where kind = 'send';")
        self.assertEqual(self.step(ANN, 1, text)["status"], "busy", "one byte past 224 MiB across both sessions")
        self.owner(f"update live_sync_parts set message = repeat('x', {room}) where session_id = '{other}';")
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent", "exactly 224 MiB")

    def test_the_cap_counts_a_half_sent_big_change_and_a_half_sent_copy(self):
        self.session()
        self.park(self.sid, 150 * MIB, "live_steps")  # change 900 never finished
        self.owner(f"insert into live_sync_parts (session_id, seq, hash, part, \"of\", message) values ('{self.sid}', 0, '{'ee' * 32}', 0, 2, repeat('y', {80 * MIB}));")
        self.owner("delete from live_usage where kind = 'send';")
        self.assertGreater(self.kept(), 224 * MIB)
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "busy")

    def test_bytes_kept_by_someone_elses_session_are_not_mine(self):
        self.session()
        theirs = self.call(BOB, "live_start", q("Bob's"))["session"]
        self.park(theirs, 224 * MIB)
        self.owner("delete from live_usage where kind = 'send';")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")

    def test_a_half_sent_copy_or_change_untouched_for_70_minutes_goes(self):
        self.session()
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 3))["status"], "sent")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 0, 2, "{}", "ef" * 32))["status"], "sent")
        # 63 minutes (0.9x): kept.
        self.owner("update live_steps set at = now() - interval '63 minutes' where seq = 2; update live_sync_parts set at = now() - interval '63 minutes' where hash = repeat('ef', 32);")
        self.owner("select live_cleanup_now();")  # (live_cleanup runs it at most once a minute since 20261216200000)
        self.assertEqual(self.owner("select count(*) from live_steps where seq = 2;"), "1")
        self.assertEqual(self.owner("select count(*) from live_sync_parts where hash = repeat('ef', 32);"), "1")
        # 77 minutes (1.1x): gone; the complete copy and the whole step 1 stay.
        self.owner("update live_steps set at = now() - interval '77 minutes' where seq = 2; update live_sync_parts set at = now() - interval '77 minutes' where hash = repeat('ef', 32);")
        self.owner("select live_cleanup_now();")
        self.assertEqual(self.owner("select count(*) from live_steps where seq = 2;"), "0")
        self.assertEqual(self.owner("select count(*) from live_sync_parts where hash = repeat('ef', 32);"), "0")
        self.assertEqual(self.owner("select count(*) from live_steps where seq = 1;"), "1")
        self.assertEqual(self.owner("select count(*) from live_sync_parts where hash = repeat('ab', 32);"), "1")
        # The holder starts the change again from its first piece.
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 3))["status"], "sent")

    def test_old_whole_steps_and_the_complete_copy_never_go_by_age(self):
        self.session()
        self.step(ANN, 1, step_text(self.sid, 1))
        self.owner("update live_steps set at = now() - interval '23 hours' where true; update live_sync_parts set at = now() - interval '23 hours' where true;")
        self.owner("select live_cleanup();")
        self.assertEqual(self.owner("select count(*) from live_steps;"), "1")
        self.assertEqual(self.owner("select count(*) from live_sync_parts;"), "1")

    def test_a_step_runs_the_cleanup_too(self):
        self.session()
        self.step(ANN, 1, step_text(self.sid, 1))
        self.step(ANN, 2, chunk_text(self.sid, 2, 0, 3))
        self.owner("update live_steps set at = now() - interval '77 minutes' where seq = 2;")
        self.owner("delete from live_usage where kind = 'send';")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 3))["status"], "sent", "the stale first piece went, so this is piece 0 again")


class LiveRead(LiveTesters):
    """D4: what one person reads back (live_since, live_sync) is capped an hour and a day."""

    def used(self, nbytes, age="10 minutes", uid=BOB):
        # Read in other sessions: since 20261216200000_live_guards.sql one session alone has a lower cap of its own
        # (test_live_guards.py); these are the person's caps across all sessions.
        self.owner(f"insert into live_usage (session_id, user_id, kind, bytes, at) values (gen_random_uuid(), '{uid}', 'read', {nbytes}, now() - interval '{age}');")

    def since(self, uid=BOB):
        return self.call(uid, "live_since", q(self.sid) + "::uuid", "1", "0")

    def sync(self, uid=BOB):
        return self.call(uid, "live_sync", q(self.sid) + "::uuid", "0")

    def test_reads_are_counted_by_their_answer_size(self):
        self.session()
        self.step(ANN, 1, step_text(self.sid, 1))
        texts = []
        for sql in (f"select public.live_sync('{self.sid}'::uuid, 0);", f"select public.live_since('{self.sid}'::uuid, 1, 0);"):
            ok, out = self.as_user(BOB, sql)
            self.assertTrue(ok, out)
            self.assertEqual(json.loads(out)["status"], "ok")
            texts.append(out)
        kept = self.owner(f"select string_agg(bytes::text, ',' order by at, bytes) from live_usage where kind = 'read' and user_id = '{BOB}';")
        # Since 20261216200000_live_guards.sql an answer counts at least 16 KiB (these two are smaller).
        self.assertEqual(sorted(int(x) for x in kept.split(",")), sorted(max(len(t.encode()), 16384) for t in texts), "each answer's UTF-8 bytes, as sent")
        self.assertTrue(all(len(t.encode()) < 16384 for t in texts))

    def test_two_hundred_mb_an_hour(self):
        self.session()
        self.used(200 * MIB - 1)
        self.assertEqual(self.sync()["status"], "ok", "one byte under")
        self.owner("delete from live_usage where kind = 'read';")
        self.used(200 * MIB)
        self.assertEqual(self.sync(), {"status": "busy"})
        self.assertEqual(self.since(), {"status": "busy"})
        self.assertEqual(self.sync(CAT)["status"], "ok", "someone else still reads")
        self.owner("update live_usage set at = now() - interval '61 minutes' where kind = 'read';")
        self.assertEqual(self.sync()["status"], "ok", "an hour later")

    def test_five_hundred_mb_a_day(self):
        self.session()
        self.used(500 * MIB - 1, "5 hours")
        self.assertEqual(self.since()["status"], "ok")
        self.owner("delete from live_usage where kind = 'read';")
        self.used(500 * MIB, "21 hours")
        self.assertEqual(self.since(), {"status": "busy"}, "21 hours ago (0.9x of a day) still counts")
        self.owner("update live_usage set at = now() - interval '27 hours' where kind = 'read';")
        self.assertEqual(self.since()["status"], "ok", "27 hours (1.1x) has passed")

    def test_refusals_cost_nothing_and_outsiders_are_answered_as_before(self):
        self.session()
        self.used(200 * MIB)
        self.sync()
        self.assertEqual(self.owner("select count(*) from live_usage where kind = 'read';"), "1")
        self.assertEqual(self.call(EVE_TESTER, "live_since", q(self.sid) + "::uuid", "1", "0")["status"], "not-member")


class LiveRemoveLink(LiveTesters):
    """D2: removing someone gives the session a new link; the old one lets back only people already in it."""

    def remove(self, name):
        return self.call(ANN, "live_remove", q(self.sid) + "::uuid", q(self.mids[name]) + "::uuid")

    def test_the_removed_persons_second_account_cant_use_the_old_link(self):
        self.session()
        r = self.remove("bob")
        self.assertEqual(r["status"], "removed")
        self.assertRegex(r["token"], r"^[0-9a-f]{64}$")
        self.assertNotEqual(r["token"], self.token)
        self.assertEqual(self.status(DAN, "live_join", q(self.token)), "gone", "a new person with the old link")
        self.assertEqual(self.status(DAN, "live_join", q(r["token"])), "joined", "the new link works")
        self.assertEqual(self.status(BOB, "live_join", q(r["token"])), "removed", "and never for the removed person")

    def test_people_still_in_the_session_come_back_with_the_old_link(self):
        self.session()
        self.assertEqual(self.status(CAT, "live_leave", q(self.sid) + "::uuid"), "left")
        self.remove("bob")
        self.assertEqual(self.status(CAT, "live_join", q(self.token)), "joined", "cat left before, the old link brings her back")
        self.assertEqual(self.status(ANN, "live_join", q(self.token)), "already")

    def test_every_removal_makes_a_new_link_and_the_old_ones_stay_members_only(self):
        self.session(members=("bob", "cat", "dan"))
        first = self.remove("bob")["token"]
        second = self.remove("cat")["token"]
        self.assertNotEqual(first, second)
        self.assertEqual(self.status(CAT, "live_join", q(first)), "removed")
        self.assertEqual(self.status(DAN, "live_join", q(first)), "already")
        self.assertEqual(self.status(EVE_TESTER, "live_join", q(first)), "gone")
        self.assertEqual(self.status(EVE_TESTER, "live_join", q(second)), "joined")

    def test_only_hashes_are_kept_and_they_go_with_the_session(self):
        self.session()
        tok = self.remove("bob")["token"]
        dump = self.owner("select string_agg(t::text, ',') from live_old_tokens t;") + self.owner("select string_agg(s::text, ',') from live_sessions s;")
        self.assertNotIn(tok, dump)
        self.assertNotIn(self.token, dump)
        self.assertEqual(self.status(ANN, "live_stop", q(self.sid) + "::uuid"), "stopped")
        self.assertEqual(self.owner("select count(*) from live_old_tokens;"), "0")


if __name__ == "__main__":
    unittest.main()
