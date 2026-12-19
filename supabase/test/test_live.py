"""Live design's server (supabase/migrations/20261210150000_live.sql), checked on a real PostgreSQL.

One pen per design: only the holder's steps are taken, numbered 1, 2, 3... with no gaps; the pen's rules are the table
packages/live/src/rules.ts shares with the browser (copied here as live_pen_cases.json; a test keeps the copy equal to
packages/live/rules-cases.json whenever that file is in the tree). Every case in it runs against live_pen and live_step,
seeded pen fights run against a Python model of the same rules, and the Realtime policies are checked the way Realtime
asks them (as the person joining, with realtime.topic() set). auth_stub.sql stands in for the realtime schema:
realtime.send() only stores the message, so the tests read what was sent.

Time: now() is fixed for a whole transaction, so each case sets the session's times as "now minus so many ms" and calls
the function in that same transaction: a boundary like exactly 15,000 ms is exactly that, never a few ms more.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import os
import random
import re
import unittest

from test_database import HERE, MIGRATIONS, Cluster

ANN = "a1111111-1111-4111-8111-111111111111"
BOB = "b2222222-2222-4222-8222-222222222222"
CAT = "c3333333-3333-4333-8333-333333333333"
DAN = "d4444444-4444-4444-8444-444444444444"  # a tester, not in the session
EVE = "e5555555-5555-4555-8555-555555555555"  # signed in, not a tester
USERS = {"ann": ANN, "bob": BOB, "cat": CAT, "dan": DAN, "eve": EVE}
NAMES = {v: k for k, v in USERS.items()}
CASES_FILE = os.path.join(HERE, "live_pen_cases.json")
SHARED_CASES = os.path.join(HERE, "..", "..", "packages", "live", "rules-cases.json")
LIVE_SQL = [p for p in MIGRATIONS if p.endswith("_live.sql")][0]
# The first migration and its follow-ups (20261211010000_live_big_change.sql replaces live_step): a break is made in
# whichever of them holds the code, so it is the version that runs.
LIVE_FILES = [p for p in MIGRATIONS if re.search(r"_live(_[a-z_]+)?\.sql$", os.path.basename(p))]


def q(text):
    return "'" + text.replace("'", "''") + "'"


# A step every page reads (packages/live messages.ts): since 20261216200000_live_guards.sql the server takes only those.
# `pad` puts a text of that many characters as the last thing in the message (its last op's value), so a test can grow
# the message by editing just before its last 4 characters ('"}]}').
STEP_FIELDS = {"author": "00000000-0000-4000-8000-000000000000", "turn": 1, "label": "Extrude 1", "base": "0a" * 32, "result": "0b" * 32,
               "fp": "0c" * 32, "kernel": "0.33.102", "at": 0}


def step_text(session, seq, pad=None, **extra):
    diff = [] if pad is None else [{"path": ["pad"], "set": pad}]
    return json.dumps({"type": "step", "session": session, "seq": seq, **STEP_FIELDS, **extra, "diff": diff})


def tab(uid):
    """Each person's page's tab id in these tests (a page always sends one since 20261212180000_live_one_tab.sql)."""
    return "7ab00000-0000-4000-8000-" + uid[-12:]


# The functions a page calls with its tab, and how many arguments they take without it (those are closed to pages
# since 20261216200000_live_guards.sql).
TABBED = {"live_start": 1, "live_join": 1, "live_state": 1, "live_pen": 3, "live_step": 3, "live_leave": 1}


def chunk_text(session, seq, part, of, text="x", hash_="ab" * 32):
    return json.dumps({"type": "chunk", "session": session, "seq": seq, "part": part, "of": of, "hash": hash_, "text": text})


class Model:
    """The pen rules written again from rules.ts's words, independently of the SQL: the seeded fights' referee."""

    def __init__(self, members, owner):
        self.members, self.owner = members, owner
        self.holder, self.since, self.seen, self.step_at, self.asks, self.last = owner, 0, 0, 0, [], 0

    def state(self):
        return (self.holder, self.since, self.seen, self.step_at, tuple(self.asks), self.last)

    def act(self, now, kind, who, to=None, seq=None):
        if self.holder is not None and now - self.seen > 15000:
            self.holder, self.since = None, now
        if who not in self.members:
            return "not-member"

        def hand(to_):
            self.holder, self.since, self.seen = to_, now, now
            if to_ in self.asks:
                self.asks.remove(to_)

        if kind == "step":
            if self.holder != who:
                return "not-holder"
            if seq != self.last + 1:
                return "bad-seq"
            self.last, self.seen, self.step_at = seq, now, now
        elif kind == "touch":
            if self.holder == who:
                self.seen = now
        elif kind == "ask":
            if self.holder == who:
                return "already-holder"
            if self.holder is None:
                hand(who)
            elif who not in self.asks:
                self.asks.append(who)
        elif kind == "cancel":
            if who in self.asks:
                self.asks.remove(who)
        elif kind == "give":
            if self.holder != who:
                return "not-holder"
            if to == who or to not in self.members:
                return "bad-receiver"
            hand(to)
        elif kind == "take":
            if self.holder == who:
                return "already-holder"
            if self.holder is None or who == self.owner or (who in self.asks and now - max(self.since, self.step_at) >= 60000):
                hand(who)
            else:
                return "holder-busy"
        elif kind == "release":
            if self.holder != who:
                return "not-holder"
            self.holder, self.since = None, now
        return "ok"


class LiveBase(unittest.TestCase):
    live_sql = None  # a test class may load broken copies of the live migrations, {path: text} (deliberate breaks)

    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()

    @classmethod
    def tearDownClass(cls):
        cls.pg.stop()

    def setUp(self):
        sources = []
        for path in [os.path.join(HERE, "auth_stub.sql"), *MIGRATIONS]:
            with open(path, encoding="utf-8") as f:
                text = f.read()
            if self.live_sql is not None and path in self.live_sql:
                text = self.live_sql[path]
            sources.append((os.path.basename(path), text))
        ok, out = self.pg.fresh(sources)
        self.assertTrue(ok, out)
        for name, uid in USERS.items():
            self.owner(f"insert into auth.users (id, email) values ('{uid}', '{name}@example.com');")
            if name != "eve":
                self.owner(f"insert into community_testers (user_id) values ('{uid}');")

    def owner(self, sql):
        ok, out = self.pg.psql(sql)
        self.assertTrue(ok, out)
        return out

    def as_user(self, uid, sql, before=""):
        """`sql` as the browser would send it, signed in as `uid`; `before` runs first as the owner in the same transaction."""
        claim = f"select set_config('request.jwt.claim.sub', '{uid}', true);" if uid else ""
        return self.pg.psql(f"begin;\n\\o /dev/null\n{before}\nset local role authenticated;\nselect 1; {claim}\n\\o\n{sql}\ncommit;")

    def call(self, uid, fn, *args, before=""):
        if uid and TABBED.get(fn) == len(args):
            args = (*args, f"'{tab(uid)}'::uuid")
        ok, out = self.as_user(uid, f"select public.{fn}({', '.join(args)});", before)
        self.assertTrue(ok, out)
        return json.loads(out)

    def status(self, uid, fn, *args, before=""):
        return self.call(uid, fn, *args, before=before)["status"]

    # A session: ann starts it, bob and cat join, and ann's first full copy (step 0) is in.
    def session(self, members=("bob", "cat"), copy=True):
        r = self.call(ANN, "live_start", q("Bracket"))
        self.assertEqual(r["status"], "started")
        self.sid, self.token, self.topic = r["session"], r["token"], r["topic"]
        self.mids = {"ann": r["me"]}
        for name in members:
            j = self.call(USERS[name], "live_join", q(self.token))
            self.assertEqual(j["status"], "joined")
            self.mids[name] = j["me"]
        if copy:
            self.assertEqual(self.step(ANN, 0, chunk_text(self.sid, 0, 0, 1, "{}"))["status"], "sent")
        return self.sid

    def step(self, uid, seq, text, before=""):
        return self.call(uid, "live_step", q(self.sid) + "::uuid", str(seq), q(text), before=before)

    def pen(self, uid, action, to=None, before=""):
        return self.call(uid, "live_pen", q(self.sid) + "::uuid", q(action), (q(to) + "::uuid") if to else "null", before=before)

    def sent(self, event=None):
        where = f"where event = {q(event)}" if event else ""
        out = self.owner(f"select coalesce(json_agg(json_build_object('topic', topic, 'event', event, 'payload', payload) order by id), '[]') from realtime.messages {where};")
        return json.loads(out)


class SharedPenCases(LiveBase):
    """Every worked case of packages/live/src/rules.ts, run against the SQL."""

    def test_the_copy_of_the_cases_is_the_shared_table(self):
        with open(CASES_FILE, encoding="utf-8") as f:
            mine = json.load(f)
        self.assertEqual(len(mine["cases"]), 44)
        if os.path.exists(SHARED_CASES):
            with open(SHARED_CASES, encoding="utf-8") as f:
                self.assertEqual(json.load(f), mine, "live_pen_cases.json must be a copy of packages/live/rules-cases.json")

    def test_the_limits_match_the_shared_ones(self):
        with open(CASES_FILE, encoding="utf-8") as f:
            shared = json.load(f)["limits"]
        mine = json.loads(self.owner("select live_limits();"))
        for key in ["releaseMs", "idleOfferMs", "stepBytes", "chunksMax", "membersMax", "stepsPerSecond", "stepsPerHour"]:
            self.assertEqual(mine[key], shared[key], key)

    def run_case(self, case):
        """Sets the case's state with times as now minus (case.now - t), acts in the same transaction, reads it back."""
        b, now = case["before"], case["now"]
        self.assertEqual(b["owner"], "ann")
        self.assertEqual(b["members"], ["ann", "bob", "cat"])
        ago = lambda t: f"now() - interval '{now - t} milliseconds'"
        mid = lambda name: q(self.mids[name]) + "::uuid" if name else "null"
        asks = "; ".join(f"update live_members set asked_no = {i + 1} where id = {mid(n)}" for i, n in enumerate(b["asks"]))
        setup = (f"delete from live_steps where session_id = '{self.sid}'; update live_members set asked_no = null where session_id = '{self.sid}'; {asks + ';' if asks else ''}"
                 f"update live_members set pen_n = 0 where true; update live_sessions set pen_holder = {mid(b['holder'])}, pen_since = {ago(b['since'])}, holder_seen_at = {ago(b['seenAt'])}, "
                 f"last_step_at = {'null' if b['stepAt'] == 0 else ago(b['stepAt'])}, last_seq = {b['lastSeq']}, ask_counter = 100 where id = '{self.sid}';")
        a = case["action"]
        who = USERS[a["who"]]
        if a["kind"] == "step":
            call = f"select public.live_step('{self.sid}', {a['seq']}, {q(step_text(self.sid, a['seq']))}, '{tab(who)}')"
        else:
            to = f"{mid(a['to'])}" if a.get("to") in self.mids else (f"'{USERS[a['to']]}'::uuid" if a.get("to") else "null")
            call = f"select public.live_pen('{self.sid}', {q(a['kind'])}, {to}, '{tab(who)}')"
        read = (f"reset role; select json_build_object('holder', (select m.user_id from live_members m where m.id = s.pen_holder), "
                f"'since', {now} - (live_ms(now()) - live_ms(s.pen_since)), 'seenAt', {now} - (live_ms(now()) - live_ms(s.holder_seen_at)), "
                f"'stepAt', case when s.last_step_at is null then 0 else {now} - (live_ms(now()) - live_ms(s.last_step_at)) end, "
                f"'lastSeq', s.last_seq, 'asks', (select coalesce(json_agg(m.user_id order by m.asked_no), '[]') from live_members m "
                f"where m.session_id = s.id and m.asked_no is not null)) from live_sessions s where s.id = '{self.sid}';")
        ok, out = self.as_user(who, f"{call};\n{read}", before=setup)
        self.assertTrue(ok, out)
        answer, state = out.splitlines()
        answer, state = json.loads(answer), json.loads(state)
        state["holder"] = NAMES.get(state["holder"])
        state["asks"] = [NAMES[u] for u in state["asks"]]
        return answer["status"], state

    def test_every_shared_case(self):
        with open(CASES_FILE, encoding="utf-8") as f:
            cases = json.load(f)["cases"]
        self.session()
        for case in cases:
            with self.subTest(case["name"]):
                status, state = self.run_case(case)
                want = case["after"]
                ok_word = "sent" if case["action"]["kind"] == "step" else "ok"
                self.assertEqual(status, ok_word if want["ok"] else want["why"])
                expected = {k: want["state"][k] for k in ["holder", "since", "seenAt", "stepAt", "lastSeq", "asks"]}
                self.assertEqual(state, expected)


class PenFights(LiveBase):
    """Seeded sessions of three members and an outsider pushing the pen around, against the Model, action by action."""

    KINDS = ["ask", "cancel", "give", "take", "release", "touch", "step", "step"]

    def fight(self, seed, actions=40):
        rng = random.Random(seed)
        self.session()
        # Virtual time 0 is now: the pen's times start there, as the model's do.
        self.owner(f"begin; create table clock (at timestamptz); insert into clock values (now()); "
                   f"update live_sessions set pen_since = now(), holder_seen_at = now() where id = '{self.sid}'; commit;")
        model = Model(["ann", "bob", "cat"], "ann")
        now = 0
        script, plan = [], []
        for _ in range(actions):
            # Time moves by a random amount, sometimes exactly onto the 15 s and 60 s edges.
            if rng.random() < 0.7:
                d = rng.choice([0, 1, 200, 1000, 3000, 4999])
            else:
                d = rng.choice([5000, 14999, 15000, 15001, 59999, 60000, 60001, rng.randrange(0, 70000)])
            now += d
            kind = rng.choice(self.KINDS)
            # Mostly the holder for what only the holder may do, so steps and hand-overs really happen.
            holder_turn = kind in ("step", "give", "release") and model.holder is not None and rng.random() < 0.6
            who = model.holder if holder_turn else rng.choice(["ann", "bob", "cat", "cat", "bob", "dan"])
            to = rng.choice(["ann", "bob", "cat", "dan"])
            seq = model.last + rng.choice([1, 1, 1, 0, 2])
            plan.append((now, kind, who, to, seq, model.act(now, kind, who, to, seq), model.state()))
            # Every stored time moves back by d of virtual time, net of the real time since the last transaction.
            shift = f"(now() - (select at from clock)) - interval '{d} milliseconds'"
            setup = (f"update live_sessions set pen_since = pen_since + {shift}, holder_seen_at = holder_seen_at + {shift}, "
                     f"last_step_at = last_step_at + {shift} where id = '{self.sid}'; update clock set at = now() where true; "
                     f"delete from live_usage where true; update live_members set pen_n = 0 where true;")  # the rate caps are tested on their own; here time is virtual
            mid = lambda n: f"'{self.mids[n]}'::uuid" if n in self.mids else f"'{USERS[n]}'::uuid"
            if kind == "step":
                call = f"select public.live_step('{self.sid}', {seq}, {q(step_text(self.sid, seq))}, '{tab(USERS[who])}') ->> 'status';"
            else:
                call = f"select public.live_pen('{self.sid}', '{kind}', {mid(to)}, '{tab(USERS[who])}') ->> 'status';"
            read = (f"reset role; select coalesce((select m.user_id::text from live_members m where m.id = s.pen_holder), '-') || '|' || "
                    f"(live_ms(now()) - live_ms(s.pen_since)) || '|' || (live_ms(now()) - live_ms(s.holder_seen_at)) || '|' || "
                    f"coalesce((live_ms(now()) - live_ms(s.last_step_at))::text, '-') || '|' || s.last_seq || '|' || "
                    f"(select coalesce(string_agg(m.user_id::text, ',' order by m.asked_no), '') from live_members m where m.session_id = s.id and m.asked_no is not null) "
                    f"from live_sessions s where s.id = '{self.sid}';")
            claim = f"select set_config('request.jwt.claim.sub', '{USERS[who]}', true);"
            script.append(f"begin;\n\\o /dev/null\n{setup}\nset local role authenticated;\n{claim}\n\\o\n{call}\n{read}\ncommit;")
        ok, out = self.pg.psql("\n".join(script))
        self.assertTrue(ok, out)
        lines = out.splitlines()
        self.assertEqual(len(lines), 2 * actions)
        for i, (now, kind, who, to, seq, want, after) in enumerate(plan):
            got = lines[2 * i]
            self.assertEqual(got, "sent" if want == "ok" and kind == "step" else want, f"seed {seed} action {i}: {kind} by {who}")
            holder, since, seen, step_at, last, asks = lines[2 * i + 1].split("|")
            got_state = (NAMES.get(holder), now - int(since), now - int(seen), 0 if step_at == "-" else now - int(step_at),
                         tuple(NAMES[u] for u in asks.split(",") if u), int(last))
            self.assertEqual(got_state, after, f"seed {seed} action {i}: {kind} by {who} (holder, since, seen, stepAt, asks, last)")

    def test_seeded_pen_fights_match_the_model(self):
        for seed in range(1, 41):
            with self.subTest(seed=seed):
                self.setUp()
                self.fight(seed)


class Sessions(LiveBase):
    def test_start_join_and_state_worked_by_hand(self):
        self.owner(f"insert into display_names (user_id, name, name_key) values ('{BOB}', 'Bob Smith', 'bobsmith');")
        self.session(members=("bob",))
        # Ann started (colour 0), Bob joined second (lowest free colour: 1). Cat isn't in it.
        st = self.call(BOB, "live_state", q(self.sid) + "::uuid")
        self.assertEqual(st["status"], "ok")
        self.assertEqual(st["me"], self.mids["bob"])
        self.assertEqual(st["owner"], self.mids["ann"])
        # A display name, else "Member #" and the colour's number (20261216200000_live_guards.sql).
        self.assertEqual([(m["id"], m["name"], m["colour"]) for m in st["members"]], [(self.mids["ann"], "Member #1", 0), (self.mids["bob"], "Bob Smith", 1)])
        self.assertEqual(st["pen"]["holder"], self.mids["ann"], "the starter holds the pen")
        self.assertEqual((st["last_seq"], st["sync_seq"]), (0, 0))
        text = json.dumps(st) + json.dumps(self.sent())
        for uid in [ANN, BOB]:
            self.assertNotIn(uid, text, "no account id ever reaches a browser")
        # Emails reach only the session's starter, in live_state (20261216200000_live_guards.sql; before, every
        # member); never in a broadcast.
        self.assertTrue(all("email" not in m for m in st["members"]))
        st = self.call(ANN, "live_state", q(self.sid) + "::uuid")
        self.assertEqual([m["email"] for m in st["members"]], ["ann@example.com", "bob@example.com"])
        self.assertNotIn("@example.com", json.dumps(self.sent()))
        self.assertEqual(self.status(CAT, "live_state", q(self.sid) + "::uuid"), "not-member")
        self.assertEqual(self.call(BOB, "live_join", q(self.token))["status"], "already")

    def test_the_token_is_kept_only_as_its_hash_and_a_wrong_one_finds_nothing(self):
        self.session(members=())
        self.assertEqual(self.owner(f"select count(*) from live_sessions where token_hash = sha256(convert_to({q(self.token)}, 'UTF8'));"), "1")
        self.assertNotIn(self.token, self.owner("select row_to_json(s)::text from live_sessions s;"))
        wrong = ("0" if self.token[0] != "0" else "1") + self.token[1:]
        for bad in [wrong, self.token[:-1], self.token.upper(), "", self.token + "0"]:
            self.assertEqual(self.status(BOB, "live_join", q(bad)), "gone", bad)

    def test_nobody_reads_the_tables_directly(self):
        self.session()
        for table in ["live_sessions", "live_members", "live_steps", "live_sync_parts", "live_usage", "live_switch"]:
            ok, out = self.as_user(ANN, f"select * from {table};")
            self.assertFalse(ok, table)
            self.assertIn("permission denied", out)
            ok, out = self.pg.psql(f"begin; set local role anon; select * from {table}; commit;")
            self.assertFalse(ok, table)

    def test_signed_out_can_call_nothing(self):
        for fn, args in [("live_start", "'x'"), ("live_join", "'x'"), ("live_state", "gen_random_uuid()"), ("live_pen", "gen_random_uuid(), 'ask', null"),
                         ("live_step", "gen_random_uuid(), 1, '{}'"), ("live_since", "gen_random_uuid(), 1, 0"), ("live_sync", "gen_random_uuid(), 0"),
                         ("live_leave", "gen_random_uuid()"), ("live_remove", "gen_random_uuid(), gen_random_uuid()"), ("live_stop", "gen_random_uuid()")]:
            ok, out = self.pg.psql(f"begin; set local role anon; select public.{fn}({args}); commit;")
            self.assertFalse(ok, fn)
            self.assertIn("permission denied", out)

    def test_off_for_anyone_not_a_tester_until_the_switch(self):
        self.session()
        for fn, args in [("live_start", "'x'"), ("live_join", q(self.token)), ("live_state", q(self.sid) + "::uuid"), ("live_pen", q(self.sid) + "::uuid, 'ask', null"),
                         ("live_step", q(self.sid) + "::uuid, 1, '{}'"), ("live_since", q(self.sid) + "::uuid, 1, 0"), ("live_sync", q(self.sid) + "::uuid, 0"),
                         ("live_leave", q(self.sid) + "::uuid"), ("live_remove", q(self.sid) + f"::uuid, '{self.mids['bob']}'")]:
            self.assertEqual(self.status(EVE, fn, *args.split(", ")), "off", fn)
        # A tester taken off the list mid-session gets "off" too.
        self.owner(f"delete from community_testers where user_id = '{BOB}';")
        self.assertEqual(self.status(BOB, "live_state", q(self.sid) + "::uuid"), "off")
        # The owner's switch opens it to everyone.
        self.owner("update live_switch set live_on = true where id;")
        self.assertEqual(self.status(EVE, "live_join", q(self.token)), "joined")
        self.assertEqual(self.status(BOB, "live_state", q(self.sid) + "::uuid"), "ok")

    def test_held_accounts_cant_start_or_join(self):
        self.session(members=())
        self.owner(f"insert into account_holds (user_id, until, reason) values ('{BOB}', null, 'test');")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "held")
        self.assertEqual(self.status(BOB, "live_start", q("x")), "held")

    def test_design_name_at_its_edges(self):
        self.assertEqual(self.status(ANN, "live_start", q("n" * 100)), "started")
        self.assertEqual(self.status(ANN, "live_start", q("n" * 101)), "bad")
        self.assertEqual(self.status(ANN, "live_start", q("   ")), "bad")
        self.assertEqual(self.status(ANN, "live_start", "null"), "bad")

    def test_three_sessions_at_once_and_thirty_starts_a_day(self):
        for _ in range(3):
            self.assertEqual(self.status(ANN, "live_start", q("x")), "started")
        self.assertEqual(self.status(ANN, "live_start", q("x")), "full")
        self.owner(f"delete from live_sessions where owner_id = '{ANN}';")
        # 29 starts in the last day (3 real + 26 recorded): one more is allowed, then 30 is the cap.
        self.owner(f"insert into live_usage (user_id, kind, at) select '{ANN}', 'start', now() - interval '23 hours' from generate_series(1, 26);")
        self.assertEqual(self.status(ANN, "live_start", q("x")), "started")
        self.owner(f"delete from live_sessions where owner_id = '{ANN}';")
        self.assertEqual(self.status(ANN, "live_start", q("x")), "daily")
        # Starts a day old are forgotten.
        self.owner(f"update live_usage set at = now() - interval '25 hours' where user_id = '{ANN}';")
        self.assertEqual(self.status(ANN, "live_start", q("x")), "started")

    def test_thirty_two_members_at_once(self):
        self.session(members=())
        for i in range(31):
            uid = f"f{i:07d}-0000-4000-8000-000000000000"
            self.owner(f"insert into auth.users (id) values ('{uid}'); insert into community_testers (user_id) values ('{uid}');")
            self.assertEqual(self.status(uid, "live_join", q(self.token)), "joined")
        # Ann + 31 = 32, the cap; colours 0-31 all used once.
        self.assertEqual(self.owner(f"select count(distinct colour) from live_members where session_id = '{self.sid}';"), "32")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "full")
        self.assertEqual(self.status("f0000005-0000-4000-8000-000000000000", "live_leave", q(self.sid) + "::uuid"), "left")
        # The freed colour (6: Ann 0, then 1, 2, ...) goes to the next to join.
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "joined")
        self.assertEqual(self.owner(f"select colour from live_members where user_id = '{BOB}';"), "6")

    def test_leaving_and_coming_back_keeps_the_member_id_removed_never_come_back(self):
        self.session()
        bob = self.mids["bob"]
        self.assertEqual(self.pen(BOB, "ask")["status"], "ok")
        self.assertEqual(self.status(BOB, "live_leave", q(self.sid) + "::uuid"), "left")
        self.assertEqual(self.sent("pen")[-1]["payload"]["asks"], [], "his ask went with him")
        self.assertEqual(self.status(ANN, "live_leave", q(self.sid) + "::uuid"), "owner")
        j = self.call(BOB, "live_join", q(self.token))
        self.assertEqual((j["status"], j["me"]), ("joined", bob))
        old_topic = self.topic
        self.assertEqual(self.status(BOB, "live_remove", q(self.sid) + f"::uuid, '{self.mids['cat']}'"), "not-owner")
        self.assertEqual(self.status(ANN, "live_remove", q(self.sid) + f"::uuid, '{self.mids['ann']}'"), "bad")
        self.assertEqual(self.status(ANN, "live_remove", q(self.sid) + f"::uuid, '{bob}'"), "removed")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "removed")
        self.assertEqual(self.status(BOB, "live_state", q(self.sid) + "::uuid"), "not-member")
        moved = self.sent("moved")
        self.assertEqual(moved[-1]["topic"], f"live:{old_topic}:steps", "told on the old topic")
        new_topic = self.call(CAT, "live_state", q(self.sid) + "::uuid")["topic"]
        self.assertNotEqual(new_topic, old_topic)
        self.assertNotIn(new_topic, json.dumps(moved), "the new topic is never said on the old one")

    def test_removing_the_holder_lets_the_pen_go(self):
        self.session()
        self.pen(ANN, "give", self.mids["bob"])
        self.assertEqual(self.status(ANN, "live_remove", q(self.sid) + f"::uuid, '{self.mids['bob']}'"), "removed")
        self.assertIsNone(self.pen(CAT, "touch")["pen"]["holder"])

    def test_stop_tells_everyone_and_deletes_everything(self):
        self.session()
        self.step(ANN, 1, step_text(self.sid, 1))
        self.assertEqual(self.status(BOB, "live_stop", q(self.sid) + "::uuid"), "not-owner")
        self.assertEqual(self.status(ANN, "live_stop", q(self.sid) + "::uuid"), "stopped")
        self.assertEqual(self.sent("ended")[-1]["topic"], f"live:{self.topic}:steps")
        for table in ["live_sessions", "live_members", "live_steps", "live_sync_parts"]:
            self.assertEqual(self.owner(f"select count(*) from {table};"), "0", table)
        self.assertEqual(self.status(BOB, "live_state", q(self.sid) + "::uuid"), "gone")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "gone")

    def test_a_session_idle_24_hours_is_deleted_by_the_next_start(self):
        self.session()
        self.owner(f"update live_sessions set last_active_at = now() - interval '23 hours 59 minutes' where id = '{self.sid}';")
        self.status(DAN, "live_start", q("x"))
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{self.sid}';"), "1", "just under 24 h: kept")
        self.owner(f"update live_sessions set last_active_at = now() - interval '24 hours 1 minute' where id = '{self.sid}';")
        # (The cleanup runs at most once a minute: make the last run a minute old.)
        self.owner("update live_tidy set at = now() - interval '1 minute' where true;")
        self.status(DAN, "live_start", q("y"))
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{self.sid}';"), "0")
        self.assertEqual(self.owner("select count(*) from live_steps;"), "0")

    def test_download_my_data_and_deleting_the_account(self):
        self.session()
        self.pen(ANN, "give", self.mids["bob"])
        self.step(BOB, 1, step_text(self.sid, 1))
        part = json.loads(self.owner(f"select set_config('request.jwt.claim.sub', '{BOB}', false); select my_data_part_live();").splitlines()[-1])
        self.assertEqual([(s["design_name"], s["owner"], s["steps_by_me"]) for s in part["live_sessions"]], [("Bracket", False, 1)])
        self.owner(f"delete from auth.users where id = '{BOB}';")
        self.assertEqual(self.owner(f"select count(*) from live_members where user_id = '{BOB}';"), "0")
        self.assertEqual(self.owner(f"select pen_holder is null from live_sessions where id = '{self.sid}';"), "t", "the pen goes with the account")
        self.owner(f"delete from auth.users where id = '{ANN}';")
        self.assertEqual(self.owner("select count(*) from live_sessions;"), "0", "the owner's account takes the session")


class Steps(LiveBase):
    def test_steps_wait_for_the_first_full_copy(self):
        self.session(copy=False)
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sync-needed")
        self.assertEqual(self.call(BOB, "live_sync", q(self.sid) + "::uuid", "0")["status"], "none")
        # The copy in two pieces at step 0; the second piece completes it and everyone is told.
        self.assertEqual(self.step(ANN, 0, chunk_text(self.sid, 0, 0, 2, "{\"a\":"))["status"], "sent")
        self.assertEqual(self.sent("synced"), [])
        self.assertEqual(self.step(ANN, 0, chunk_text(self.sid, 0, 1, 2, "1}"))["status"], "sent")
        self.assertEqual(self.sent("synced")[-1]["payload"]["seq"], 0)
        sync = self.call(BOB, "live_sync", q(self.sid) + "::uuid", "0")
        self.assertEqual((sync["status"], sync["seq"], sync["of"], sync["next"]), ("ok", 0, 2, None))
        self.assertEqual("".join(json.loads(p["message"])["text"] for p in sync["parts"]), "{\"a\":1}")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")

    def test_the_message_text_is_kept_and_sent_byte_for_byte(self):
        self.session()
        # Keys out of jsonb's order, spaces, a duplicate-looking unicode escape: all must survive exactly.
        fields = json.dumps(STEP_FIELDS)[1:-1]
        text = ('{"type":"step",  "session":"%s","seq":1, "diff":[{"set":{"b":2,"a":1},"path":["z"]},{"path":["u"],"set":"\\u00e9é"}],%s}'
                % (self.sid, fields))
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent")
        env = self.sent("step")[-1]
        self.assertEqual(env["topic"], f"live:{self.topic}:steps")
        self.assertEqual(env["payload"]["message"], text)
        self.assertEqual((env["payload"]["seq"], env["payload"]["author"], env["payload"]["part"], env["payload"]["of"]), (1, self.mids["ann"], 0, 1))
        since = self.call(BOB, "live_since", q(self.sid) + "::uuid", "1", "0")
        self.assertEqual(since["steps"][0]["message"], text)

    def test_the_server_says_who_sent_it_whatever_the_message_claims(self):
        self.session()
        text = step_text(self.sid, 1, author=self.mids["bob"], at=1)
        self.step(ANN, 1, text)
        env = self.sent("step")[-1]["payload"]
        self.assertEqual(env["author"], self.mids["ann"])
        self.assertGreater(env["at"], 1_700_000_000_000)

    def test_malformed_messages(self):
        self.session()
        other = "00000000-0000-4000-8000-000000000000"
        for text in ["not json", "[1]", "{}", step_text(other, 1), json.dumps({"type": "step", "session": self.sid, "seq": 2}),
                     json.dumps({"type": "step", "session": self.sid, "seq": "1"}), json.dumps({"type": "step", "session": self.sid, "seq": 1.5}),
                     json.dumps({"type": "pen", "session": self.sid, "seq": 1}), json.dumps({"type": "step", "session": self.sid, "seq": -1}),
                     chunk_text(self.sid, 1, 0, 0), chunk_text(self.sid, 1, 2, 2), chunk_text(self.sid, 1, 0, 343), chunk_text(self.sid, 1, 0, 1, hash_="AB" * 32)]:
            self.assertEqual(self.step(ANN, 1, text)["status"], "bad", text)
        self.assertEqual(self.owner("select count(*) from live_steps;"), "0")

    def test_size_at_its_edges(self):
        self.session()
        def sized(seq, n):
            base = step_text(self.sid, seq, pad="")
            return base[:-4] + "x" * (n - len(base)) + '"}]}'
        # 204,800 bytes (200 KB) is the most; 0.9x and exactly 1.0x pass, one byte more and 1.1x don't.
        self.assertEqual(self.step(ANN, 1, sized(1, 184_320))["status"], "sent")
        self.assertEqual(self.step(ANN, 2, sized(2, 204_800))["status"], "sent")
        self.assertEqual(self.step(ANN, 3, sized(3, 204_801))["status"], "too-big")
        self.assertEqual(self.step(ANN, 3, sized(3, 225_280))["status"], "too-big")
        # Bytes, not characters: 102,400 two-byte letters are 204,800 bytes.
        base = step_text(self.sid, 3, pad="")
        n = (204_800 - len(base)) // 2
        self.assertEqual(self.step(ANN, 3, base[:-4] + "é" * n + '"}]}')["status"], "sent")
        self.assertEqual(self.step(ANN, 4, base.replace('"seq": 3', '"seq": 4')[:-4] + "é" * (n + 1) + '"}]}')["status"], "too-big")

    def test_a_message_too_big_to_broadcast_says_fetch_it(self):
        self.session()
        # 150,000 quote marks become 300,000 bytes once escaped inside the broadcast: over the 240 KB envelope.
        base = step_text(self.sid, 1, pad="")
        text = base[:-4] + '\\"' * 75_000 + '"}]}'
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent")
        env = self.sent("step")[-1]["payload"]
        self.assertTrue(env["fetch"])
        self.assertNotIn("message", env)
        self.assertEqual(self.call(BOB, "live_since", q(self.sid) + "::uuid", "1", "0")["steps"][0]["message"], text)
        # A plain 200 KB message fits (no escaping): sent whole.
        self.step(ANN, 2, step_text(self.sid, 2, pad="x" * 200_000))
        self.assertIn("message", self.sent("step")[-1]["payload"])

    def test_a_big_change_in_chunks(self):
        self.session()
        self.step(ANN, 1, step_text(self.sid, 1))
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 1, 3))["status"], "bad-part", "pieces start at 0")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 3))["status"], "sent")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 3))["status"], "bad-part", "no piece twice")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 2, 3))["status"], "bad-part", "no piece skipped")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 1, 4))["status"], "bad-part", "the count can't change")
        self.assertEqual(self.step(ANN, 2, step_text(self.sid, 2))["status"], "bad-seq", "no step while a change is half-sent")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 1, 3))["status"], "sent")
        self.assertEqual(self.call(BOB, "live_state", q(self.sid) + "::uuid")["last_seq"], 1, "not counted until the last piece")
        self.assertEqual(self.call(BOB, "live_since", q(self.sid) + "::uuid", "2", "0")["steps"], [], "half-sent pieces aren't handed out")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 2, 3))["status"], "sent")
        self.assertEqual(self.call(BOB, "live_state", q(self.sid) + "::uuid")["last_seq"], 2)
        rows = self.call(BOB, "live_since", q(self.sid) + "::uuid", "1", "0")["steps"]
        self.assertEqual([(r["seq"], r["part"], r["of"]) for r in rows], [(1, 0, 1), (2, 0, 3), (2, 1, 3), (2, 2, 3)])
        self.assertEqual(self.step(ANN, 3, step_text(self.sid, 3))["status"], "sent")

    def test_a_half_sent_change_goes_when_the_pen_moves(self):
        self.session()
        self.step(ANN, 1, chunk_text(self.sid, 1, 0, 2))
        self.pen(ANN, "give", self.mids["bob"])
        self.assertEqual(self.owner("select count(*) from live_steps;"), "0")
        self.assertEqual(self.step(BOB, 1, step_text(self.sid, 1))["status"], "sent")

    def test_a_new_copy_lets_the_steps_it_covers_go_and_catching_up_points_to_it(self):
        self.session()
        for n in range(1, 6):
            self.step(ANN, n, step_text(self.sid, n))
        # A copy of the project after step 3 can't be sent once step 5 is in: it must be of the current one.
        self.assertEqual(self.step(ANN, 3, chunk_text(self.sid, 3, 0, 1))["status"], "bad-seq")
        self.assertEqual(self.step(ANN, 5, chunk_text(self.sid, 5, 0, 1, "{}", "cd" * 32))["status"], "sent")
        self.assertEqual(self.owner("select string_agg(seq::text, ',' order by seq) from live_steps;"), "", "steps 1-5 are covered by the copy")
        r = self.call(BOB, "live_since", q(self.sid) + "::uuid", "2", "0")
        self.assertEqual((r["status"], r["sync_seq"]), ("sync", 5))
        self.assertEqual(self.call(BOB, "live_sync", q(self.sid) + "::uuid", "0")["hash"], "cd" * 32)
        self.assertEqual(self.owner("select count(*) from live_sync_parts;"), "1", "the step-0 copy went")
        self.step(ANN, 6, step_text(self.sid, 6))
        self.assertEqual([s["seq"] for s in self.call(BOB, "live_since", q(self.sid) + "::uuid", "6", "0")["steps"]], [6])
        self.assertEqual(self.call(BOB, "live_since", q(self.sid) + "::uuid", "7", "0")["steps"], [], "up to date: nothing")

    def test_a_copy_on_its_way_is_replaced_by_a_newer_one_and_keeps_the_complete_one(self):
        self.session()
        self.step(ANN, 1, step_text(self.sid, 1))
        self.step(ANN, 1, chunk_text(self.sid, 1, 0, 2, "a", "11" * 32))
        self.step(ANN, 2, step_text(self.sid, 2))
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 1, 2, "b", "11" * 32))["status"], "bad-seq", "a copy of an older step")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 1, 2, "b", "22" * 32))["status"], "bad-part", "no part 0 of this copy")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 2, "a", "22" * 32))["status"], "sent")
        self.assertEqual(self.owner("select string_agg(seq || ':' || part, ',' order by seq, part) from live_sync_parts;"), "0:0,2:0", "the old half copy went, the complete one stays")
        self.assertEqual(self.call(BOB, "live_sync", q(self.sid) + "::uuid", "0")["seq"], 0)

    def test_catching_up_comes_in_pages_of_two_megabytes(self):
        self.session()
        self.owner(f"update live_usage set at = now() - interval '2 hours' where true;")
        for n in range(1, 13):
            self.step(ANN, n, step_text(self.sid, n, pad="x" * 199_000), before=f"update live_usage set at = now() - interval '2 hours' where true;")
        # Each about 199 KB: 10 fit in 2,097,152 bytes (10 x ~199.1 KB = ~1.99 MB), the 11th doesn't.
        page = self.call(BOB, "live_since", q(self.sid) + "::uuid", "1", "0")
        self.assertEqual(([s["seq"] for s in page["steps"]], page["next"]), (list(range(1, 11)), {"seq": 11, "part": 0}))
        page = self.call(BOB, "live_since", q(self.sid) + "::uuid", "11", "0")
        self.assertEqual(([s["seq"] for s in page["steps"]], page["next"]), ([11, 12], None))

    def test_rate_caps_per_second_hour_and_bytes(self):
        self.session()
        self.owner("delete from live_usage where kind = 'send';")
        # 9 sent in the last second: the 10th goes, the 11th waits.
        fill = lambda n, age, b=10: self.owner(f"insert into live_usage (session_id, user_id, kind, bytes, at) select '{self.sid}', '{ANN}', 'send', {b}, now() - interval '{age}' from generate_series(1, {n});")
        fill(9, "500 milliseconds")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")
        self.assertEqual(self.step(ANN, 2, step_text(self.sid, 2))["status"], "busy")
        self.owner("update live_usage set at = now() - interval '2 seconds' where kind = 'send';")
        self.assertEqual(self.step(ANN, 2, step_text(self.sid, 2))["status"], "sent")
        # 2,000 an hour: the 11 rows above plus 1,988 = 1,999, so one more goes and the next waits.
        self.owner("update live_usage set at = now() - interval '30 minutes' where kind = 'send';")
        fill(1988, "40 minutes")
        self.assertEqual(self.owner("select count(*) from live_usage where kind = 'send';"), "1999")
        self.assertEqual(self.step(ANN, 3, step_text(self.sid, 3))["status"], "sent")
        self.assertEqual(self.step(ANN, 4, step_text(self.sid, 4))["status"], "busy")
        self.owner("update live_usage set at = now() - interval '61 minutes' where kind = 'send';")
        self.assertEqual(self.step(ANN, 4, step_text(self.sid, 4))["status"], "sent")
        # 100 MB an hour: one byte short of room for the next message, then exactly room.
        text = step_text(self.sid, 5)
        self.owner("delete from live_usage where kind = 'send';")
        fill(1, "10 minutes", 104_857_600 - len(text) + 1)
        self.assertEqual(self.step(ANN, 5, text)["status"], "busy")
        self.owner(f"update live_usage set bytes = bytes - 1 where kind = 'send';")
        self.assertEqual(self.step(ANN, 5, text)["status"], "sent")

    def test_twenty_megabytes_of_steps_since_the_copy_needs_a_new_copy(self):
        self.session()
        # Step 1 is already in, as a big change of one piece: exactly 20 MB with step 2's text.
        text = step_text(self.sid, 2)
        self.owner(f"insert into live_steps (session_id, seq, part, \"of\", kind, author, message) values ('{self.sid}', 1, 0, 1, 'chunk', '{self.mids['ann']}', repeat('x', {20_971_520 - len(text)}));")
        self.owner(f"update live_sessions set last_seq = 1 where id = '{self.sid}';")
        self.assertEqual(self.step(ANN, 2, text)["status"], "sent", "exactly 20 MB")
        self.owner("delete from live_usage where true;")
        self.assertEqual(self.step(ANN, 3, step_text(self.sid, 3))["status"], "sync-needed", "one byte over")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 1, "{}", "ef" * 32))["status"], "sent")
        self.assertEqual(self.step(ANN, 3, step_text(self.sid, 3))["status"], "sent")

    def test_a_big_change_over_twenty_megabytes_still_goes(self):
        # Found by LV1c's seeded sessions: the change's own half-sent pieces counted toward the 20 MB, and a fresh copy
        # can't let them go (they belong to the next step), so the holder was told "sync-needed" for ever.
        self.session()
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")
        # 110 pieces of change 2 already in: 110 x 196,608 bytes = 21,626,880, past 20 MB (20,971,520).
        self.owner(f"insert into live_steps (session_id, seq, part, \"of\", kind, author, message) select '{self.sid}', 2, g, 112, 'chunk', '{self.mids['ann']}', repeat('x', 196608) from generate_series(0, 109) g;")
        self.owner("delete from live_usage where true;")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 110, 112))["status"], "sent")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 111, 112))["status"], "sent")
        self.assertEqual(self.call(BOB, "live_state", q(self.sid) + "::uuid")["last_seq"], 2, "the whole change counts")
        # Now it is a whole step: past 20 MB the next step needs a copy, and after the copy it goes.
        self.owner("delete from live_usage where true;")
        self.assertEqual(self.step(ANN, 3, step_text(self.sid, 3))["status"], "sync-needed")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 1, "{}", "ef" * 32))["status"], "sent")
        self.assertEqual(self.step(ANN, 3, step_text(self.sid, 3))["status"], "sent")


class Pen(LiveBase):
    def test_every_pen_change_counts_rev_up_and_is_sent(self):
        self.session()
        rev0 = self.pen(ANN, "touch")["pen"]["rev"]
        self.pen(BOB, "ask")
        self.pen(CAT, "ask")
        self.pen(CAT, "cancel")
        self.pen(ANN, "give", self.mids["bob"])
        self.pen(BOB, "release")
        sent = [m["payload"] for m in self.sent("pen")]
        self.assertEqual([p["rev"] for p in sent], [rev0 + 1, rev0 + 2, rev0 + 3, rev0 + 4, rev0 + 5])
        self.assertEqual([p["holder"] for p in sent], [self.mids["ann"]] * 3 + [self.mids["bob"], None])
        self.assertEqual([p["asks"] for p in sent], [[self.mids["bob"]], [self.mids["bob"], self.mids["cat"]], [self.mids["bob"]], [], []])
        for p in sent:
            self.assertEqual(set(p), {"type", "session", "rev", "holder", "since", "asks"})
        # A touch, a refused release and a cancel with nothing to cancel change nothing, so send nothing.
        self.pen(ANN, "release")
        self.pen(BOB, "touch")
        self.pen(CAT, "cancel")
        self.assertEqual(len(self.sent("pen")), 5)

    def test_bad_actions(self):
        self.session()
        for action in ["grab", "", "ASK"]:
            self.assertEqual(self.pen(BOB, action)["status"], "bad")
        self.assertEqual(self.call(BOB, "live_pen", q(self.sid) + "::uuid", "null", "null")["status"], "bad")
        self.assertEqual(self.call(BOB, "live_pen", "gen_random_uuid()", q("ask"), "null")["status"], "gone")

    def test_two_asking_for_a_free_pen_at_the_same_moment_one_gets_it(self):
        self.session()
        self.pen(ANN, "release")
        sql = f"select public.live_pen('{self.sid}', 'ask', null, '{tab(BOB)}') ->> 'status'; select pg_sleep(0.5);"
        first = self.pg.start_as("authenticated", sql, BOB)
        self.pg.wait_for_sleep()
        second = self.pg.start_as("authenticated", f"select public.live_pen('{self.sid}', 'ask', null, '{tab(CAT)}') ->> 'status';", CAT)
        a, b = first.communicate(timeout=30)[0], second.communicate(timeout=30)[0]
        self.assertEqual((a.strip(), b.strip()), ("ok", "ok"))
        st = self.call(ANN, "live_state", q(self.sid) + "::uuid")["pen"]
        self.assertEqual((st["holder"], st["asks"]), (self.mids["bob"], [self.mids["cat"]]), "Bob first, Cat waits in line: never two holders")


class Channels(LiveBase):
    """The policies on realtime.messages, asked as Realtime asks them: as the person joining, realtime.topic() set."""

    def can(self, uid, topic, extension="broadcast", write=False):
        set_topic = f"select set_config('realtime.topic', {q(topic)}, true);"
        if write:
            sql = f"insert into realtime.messages (topic, extension, event) values ({q(topic)}, {q(extension)}, 'x');"
            ok, out = self.as_user(uid, f"\\o /dev/null\n{set_topic}\n\\o\n{sql}")
            if not ok:
                self.assertIn("row-level security", out)
            return ok
        self.owner(f"insert into realtime.messages (topic, extension, event) values ({q(topic)}, {q(extension)}, 'probe');")
        ok, out = self.as_user(uid, f"\\o /dev/null\n{set_topic}\n\\o\nselect count(*) from realtime.messages where event = 'probe' and extension = {q(extension)};")
        self.assertTrue(ok, out)
        return out != "0"

    def air(self, who, topic=None):
        """A member's own air topic: only they send and track on it (LV7c), every member listens."""
        return f"live:{topic or self.topic}:air:{self.mids[who]}"

    def test_members_listen_on_steps_and_every_air_and_send_only_on_their_own(self):
        self.session(members=("bob",))
        steps = f"live:{self.topic}:steps"
        for ext in ["broadcast", "presence"]:
            self.assertTrue(self.can(BOB, steps, ext), ext)
            self.assertTrue(self.can(BOB, self.air("bob"), ext), ext)
            self.assertTrue(self.can(BOB, self.air("ann"), ext), "everyone hears Ann's pointer and presence: " + ext)
            self.assertFalse(self.can(BOB, steps, ext, write=True), "nobody writes the steps topic: " + ext)
            self.assertTrue(self.can(BOB, self.air("bob"), ext, write=True), ext)
            self.assertTrue(self.can(ANN, self.air("ann"), ext, write=True), ext)
        self.assertFalse(self.can(BOB, self.air("bob"), "postgres_changes"))
        self.assertFalse(self.can(BOB, self.air("bob"), "postgres_changes", write=True))

    def test_nobody_sends_or_tracks_on_another_members_air(self):
        # LV7 B3: Realtime checks the policies only at join and carries no sender, so a member who could send on a
        # shared air topic could point, ask everyone to look, or stay "here" under another member's id. Each member's
        # own topic, which only they may send and track on, ties every air message to its sender.
        self.session(members=("bob", "cat"))
        for ext in ["broadcast", "presence"]:
            for uid, other in [(BOB, "ann"), (BOB, "cat"), (ANN, "bob"), (CAT, "bob")]:
                self.assertFalse(self.can(uid, self.air(other), ext, write=True), f"{uid} as {other}: {ext}")

    def test_the_old_shared_air_topic_and_made_up_ones_are_closed(self):
        self.session(members=("bob",))
        shared = f"live:{self.topic}:air"
        made_up = f"live:{self.topic}:air:{'0' * 8}-0000-4000-8000-{'0' * 12}"
        for topic in [shared, made_up, self.air("bob") + "x", self.air("bob").upper(), f"live:{self.topic}:air:", f"live:{self.topic}:air:%"]:
            for ext in ["broadcast", "presence"]:
                self.assertFalse(self.can(BOB, topic, ext), topic)
                self.assertFalse(self.can(BOB, topic, ext, write=True), topic)
        # Someone else's session's air: Bob's member id under another topic opens nothing.
        self.assertFalse(self.can(BOB, f"live:{'f' * 32}:air:{self.mids['bob']}"))

    def test_outsiders_non_testers_and_other_topics_get_nothing(self):
        self.session(members=("bob",))
        steps = f"live:{self.topic}:steps"
        for uid in [CAT, DAN, EVE]:
            self.assertFalse(self.can(uid, steps))
            for who in ["ann", "bob"]:
                self.assertFalse(self.can(uid, self.air(who)))
                self.assertFalse(self.can(uid, self.air(who), write=True))
        for topic in [f"live:{self.topic}", f"live:{self.topic}:other", f"live:{self.topic}:steps:x", self.topic, f"realtime:{self.air('bob')}", f"live:{self.topic.upper()}:air:{self.mids['bob']}"]:
            self.assertFalse(self.can(BOB, topic), topic)
        ok, out = self.pg.psql(f"begin; set local role anon; select set_config('realtime.topic', {q(self.air('bob'))}, true); select count(*) from realtime.messages; commit;")
        self.assertFalse(ok)

    def test_leaving_removing_and_the_tester_list_close_the_channel(self):
        self.session(members=("bob", "cat"))
        bob_air, cat_air = self.air("bob"), self.air("cat")
        self.call(BOB, "live_leave", q(self.sid) + "::uuid")
        self.assertFalse(self.can(BOB, bob_air))
        self.assertFalse(self.can(BOB, bob_air, write=True))
        self.assertFalse(self.can(ANN, bob_air), "a member who left has no air to hear")
        self.call(ANN, "live_remove", q(self.sid) + "::uuid", f"'{self.mids['cat']}'")
        self.assertFalse(self.can(CAT, cat_air))
        self.assertFalse(self.can(ANN, self.air("ann")), "the old topic is dead for everyone")
        new = self.call(ANN, 'live_state', q(self.sid) + '::uuid')['topic']
        self.assertTrue(self.can(ANN, self.air("ann", new)))
        self.assertTrue(self.can(ANN, self.air("ann", new), write=True))
        self.assertFalse(self.can(CAT, self.air("cat", new)))
        self.assertFalse(self.can(ANN, self.air("cat", new)), "a removed member's air is closed")
        self.owner(f"delete from community_testers where user_id = '{ANN}';")
        self.assertFalse(self.can(ANN, self.air("ann", new)))


class SafeAndClosed(LiveBase):
    def test_every_live_function_is_closed_to_signed_out_and_only_the_right_ones_open_to_people(self):
        out = self.owner("select p.proname || ':' || has_function_privilege('anon', p.oid, 'execute') || ':' || has_function_privilege('authenticated', p.oid, 'execute') "
                         "from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'live\\_%' or p.proname = 'my_data_part_live') order by 1;")
        rows = dict((r.split(":")[0], r.split(":")[1:]) for r in out.splitlines())
        browser = {"live_limits", "live_may_join", "live_start", "live_join", "live_state", "live_pen", "live_step", "live_since", "live_sync", "live_leave", "live_remove", "live_stop"}
        for name, (anon, auth) in rows.items():
            self.assertEqual(anon, "false", name)
            self.assertEqual(auth, "true" if name in browser else "false", name)
        # 21, and since the security hunt of 2026-12-11 the four wrapped ones' renamed cores and three guard helpers;
        # since 20261212180000_live_one_tab.sql live_tab_ok (its p_tab versions share the browser functions' names);
        # since 20261212200000_live_names.sql live_member_name; since 20261216200000_live_guards.sql two renamed
        # wrapped ones (live_step_kept, live_pen_core) and nine helpers; since 20261219120000_live_room_shares.sql two
        # room helpers (live_room_by_starter, live_room_ok).
        self.assertEqual(len(rows), 21 + 4 + 4 + 1 + 1 + 2 + 9 + 2)

    def test_every_security_definer_function_fixes_its_search_path(self):
        out = self.owner("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef "
                         "and (p.proname like 'live\\_%' or p.proname = 'my_data_part_live') and not coalesce('search_path=\"\"' = any(p.proconfig), false);")
        self.assertEqual(out, "")


def broken(find, replace):
    """Every live migration with `find` replaced; at least one must hold it (the last one holding it is what runs)."""
    out, found = {}, 0
    for path in LIVE_FILES:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        found += text.count(find)
        out[path] = text.replace(find, replace)
    assert found >= 1, find
    return out


class DeliberateBreaks(unittest.TestCase):
    """Each break of a rule must make the cases fail: the tests above can fail."""

    BREAKS = {
        "lapse at 16 s": ("holder_seen_at < now() - interval '15 seconds') then", "holder_seen_at < now() - interval '16 seconds') then"),
        "lapse at or after 15 s": ("holder_seen_at < now() - interval '15 seconds') then", "holder_seen_at <= now() - interval '15 seconds') then"),
        "idle take at 59 s": ("<= now() - interval '60 seconds'", "<= now() - interval '59 seconds'"),
        "anyone may take": ("elsif s.pen_holder is null or s.owner_id = me", "elsif true or s.owner_id = me"),
        "steps may skip": ("if p_seq <> s.last_seq + 1 then", "if p_seq <= s.last_seq then"),
        "no holder check": ("  if s.pen_holder is distinct from mid then\n    return jsonb_build_object('status', 'not-holder');", "  if false then\n    return jsonb_build_object('status', 'not-holder');"),
        "give keeps the ask": ("update public.live_members set asked_no = null where id = p_holder;", "perform 1;"),
    }

    def test_each_break_fails_the_shared_cases(self):
        for name, (find, replace) in self.BREAKS.items():
            with self.subTest(name):
                cls = type("Broken", (SharedPenCases,), {"live_sql": broken(find, replace)})
                result = unittest.TestResult()
                cls.setUpClass()
                try:
                    cls("test_every_shared_case").run(result)
                finally:
                    cls.tearDownClass()
                failed = len(result.failures) + len(result.errors)
                self.assertGreater(failed, 0, f"breaking '{name}' went unnoticed")

    def test_counting_half_sent_pieces_again_fails_the_big_change_case(self):
        find = "where session_id = s.id and seq <= s.last_seq) + bytes > 20971520 then"
        cls = type("BrokenSteps", (Steps,), {"live_sql": broken(find, "where session_id = s.id) + bytes > 20971520 then")})
        result = unittest.TestResult()
        cls.setUpClass()
        try:
            cls("test_a_big_change_over_twenty_megabytes_still_goes").run(result)
        finally:
            cls.tearDownClass()
        self.assertGreater(len(result.failures) + len(result.errors), 0, "the old 20 MB rule went unnoticed")


if __name__ == "__main__":
    unittest.main()
