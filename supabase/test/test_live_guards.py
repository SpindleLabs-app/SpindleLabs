"""The LV7 security hunt's database fixes (supabase/migrations/20261216200000_live_guards.sql), on a real PostgreSQL.

Findings in /mnt/project-files/live-collab/lv7/A-FINDINGS.txt (A1-A9) and B-FINDINGS.txt (B2, B5). In short: all
live sessions together keep at most 256 MiB, Realtime's copies of the broadcasts included (and those copies go after
10 minutes); pen changes, live_state reads and join/leave notices are counted per member a minute; catching up counts
at least 16 KiB an answer and has caps per session as well as per person; past the project's ceiling catching up and
joining stop; held accounts are nobody's member; the cleanup runs at most once a minute; live_step takes only a step
or chunk that every page reads (checked here against a Python model of packages/live/src/messages.ts, and against the
real messages.ts when Node 22.6+ is there); a design name loses invisible and direction-changing characters.
Names and emails: test_live_names.py. Pages without a tab: test_live_one_tab.py.
Run: python3 -m unittest discover -s supabase/test
"""

import json
import math
import os
import random
import re
import shutil
import subprocess
import unittest

from test_database import MIGRATIONS
from test_live import ANN, BOB, CAT, DAN, LIVE_FILES, STEP_FIELDS, LiveBase, chunk_text, q, step_text, tab

MIB = 1024 * 1024
HERE = os.path.dirname(os.path.abspath(__file__))
MESSAGES_TS = os.path.join(HERE, "..", "..", "packages", "live", "src", "messages.ts")
GUARDS_SQL = [p for p in LIVE_FILES if p.endswith("_live_guards.sql")][0]


# ---- A model of messages.ts's problem() for steps and chunks, written again from its words (the seeded referee) ----

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
HASH = re.compile(r"^[0-9a-f]{64}$")
KERNEL = re.compile(r"^[0-9A-Za-z._:+-]{1,128}$")
CONTROL = re.compile("[\u0000-\u001f\u007f-\u009f\u2028\u2029]")
JS_SPACE = "\u0009\u000a\u000b\u000c\u000d \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
SAFE = 2 ** 53 - 1


def js_len(s):
    return len(s.encode("utf-16-le")) // 2


def js_number(x):
    """A JSON number as JavaScript holds it (a double: past the largest, Infinity)."""
    try:
        return float(x)
    except OverflowError:
        return math.inf if x > 0 else -math.inf


def is_num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def whole_in(x, lo, hi):
    if not is_num(x):
        return False
    v = js_number(x)
    return math.isfinite(v) and v == math.floor(v) and lo <= v <= hi


def words(x, most):
    return isinstance(x, str) and 1 <= js_len(x) <= most and not CONTROL.search(x) and x.strip(JS_SPACE) == x


def value_ok(x, depth):
    stack = [(x, 1)]
    while stack:
        v, d = stack.pop()
        if v is None or isinstance(v, (str, bool)):
            continue
        if is_num(v):
            if not math.isfinite(js_number(v)):
                return False
            continue
        if d > depth:
            return False
        for item in (v.values() if isinstance(v, dict) else v):
            stack.append((item, d + 1))
    return True


def model_problem(text):
    """Why `text` isn't a step or chunk a page reads (seq not judged: live_step checks it itself), or None."""
    try:
        v = json.loads(text, parse_constant=lambda c: (_ for _ in ()).throw(ValueError(c)))
    except ValueError:
        return "not JSON"
    if not isinstance(v, dict):
        return "not an object"
    fields = {"step": ["type", "session", "seq", "author", "turn", "label", "base", "result", "diff", "fp", "kernel", "at"],
              "chunk": ["type", "session", "seq", "part", "of", "hash", "text"]}.get(v.get("type") if isinstance(v.get("type"), str) else None)
    if fields is None:
        return "unknown type"
    if set(v) != set(fields):
        return "fields"
    if not (isinstance(v["session"], str) and UUID.match(v["session"])):
        return "bad session"
    if v["type"] == "step":
        if not (isinstance(v["author"], str) and UUID.match(v["author"])):
            return "bad author"
        if not whole_in(v["turn"], 1, SAFE):
            return "bad turn"
        if not words(v["label"], 200):
            return "bad label"
        for k in ("base", "result", "fp"):
            if not (isinstance(v[k], str) and HASH.match(v[k])):
                return f"bad {k}"
        if not (isinstance(v["kernel"], str) and KERNEL.match(v["kernel"])):
            return "bad kernel"
        if not whole_in(v["at"], 0, SAFE):
            return "bad at"
        diff = v["diff"]
        if not isinstance(diff, list):
            return "bad diff"
        for op in diff:
            if not isinstance(op, dict) or len(op) != 2 or "path" not in op:
                return "bad op"
            if "remove" in op:
                if op["remove"] is not True:
                    return "bad op"
            elif "set" not in op:
                return "bad op"
            path = op["path"]
            if not isinstance(path, list) or len(path) > 256:
                return "bad path"
            for p in path:
                if isinstance(p, str):
                    if js_len(p) > 4096:
                        return "bad path"
                elif not whole_in(p, 0, 2 ** 31 - 1):
                    return "bad path"
            if "remove" in op and not (path and isinstance(path[-1], str)):
                return "bad op"
            if "set" in op and not value_ok(op["set"], 256 - len(path)):
                return "bad value"
        return None
    if not whole_in(v["of"], 1, 342):
        return "bad of"
    if not whole_in(v["part"], 0, js_number(v["of"]) - 1):
        return "bad part"
    if not (isinstance(v["hash"], str) and HASH.match(v["hash"])):
        return "bad hash"
    if not isinstance(v["text"], str) or len(v["text"].encode("utf-8")) > 196608:
        return "bad text"
    return None


def nested(depth, leaf=1):
    """A value whose innermost list is `depth` levels down (depth 0: the leaf itself)."""
    x = leaf
    for _ in range(depth):
        x = [x]
    return x


SID = "5e551011-0000-4000-8000-000000000001"


def a_step(**over):
    m = {"type": "step", "session": SID, "seq": 1, **STEP_FIELDS, "diff": [{"path": ["features", 0, "size"], "set": 10}]}
    m.update(over)
    return m


def a_chunk(**over):
    m = {"type": "chunk", "session": SID, "seq": 0, "part": 0, "of": 2, "hash": "ab" * 32, "text": "{\"a\":"}
    m.update(over)
    return m


def mutants(rng, n):
    """`n` seeded messages near the edges: one to three changes to a good step or chunk."""
    odd_values = [None, True, False, 0, -1, 1.5, 2 ** 31, 2 ** 53, 2 ** 53 - 1, "", " x", "x ", "x", "AB" * 32, "ab" * 32, [], {}, "\u202e", "a\u2028",
                  "\U0001f600" * 100, "\U0001f600" * 101, "x" * 200, "x" * 201, "\u00a0x", "x\ufeff", "\u200bx", "0.33.102", "0.33 102", "k" * 128, "k" * 129,
                  "00000000-0000-4000-8000-000000000000", "00000000-0000-4000-8000-00000000000G"]
    out = []
    for i in range(n):
        m = a_step() if rng.random() < 0.7 else a_chunk()
        raw = None
        # First a good message of its own: other words, other ops, sizes near (but within) the limits.
        if m["type"] == "step":
            m["label"] = rng.choice(["Extrude 1", "x" * 200, "\U0001f600" * 100, "Fillet \u00e9t\u00e9", "a b", "\u0661"])
            m["kernel"] = rng.choice(["0.33.102", "k" * 128, "a:b+c-d_e.f"])
            m["turn"], m["at"] = rng.choice([1, 7, 2 ** 53 - 1]), rng.choice([0, 1_765_000_000_000, 2 ** 53 - 1])
            ops = []
            for _ in range(rng.randint(0, 3)):
                plen = rng.choice([0, 1, 3, 255, 256])
                path = ["k" * rng.choice([1, 4096])] * plen
                if plen and rng.random() < 0.3:
                    path[-1] = rng.choice([0, 2 ** 31 - 1])
                if plen and isinstance(path[-1], str) and rng.random() < 0.3:
                    ops.append({"path": path, "remove": True})
                else:
                    ops.append({"path": path, "set": rng.choice([nested(max(0, 256 - plen - rng.choice([1, 2]))), None, "t", 1.5, -2, {"a": [1, {}]}, 1e308])})
            m["diff"] = ops
        else:
            m["of"] = rng.choice([1, 2, 342])
            m["part"] = rng.choice([0, m["of"] - 1])
            m["text"] = rng.choice(["", "{}", "x" * 196608, "\u00e9" * 98304])
        for _ in range(rng.choice([0, 0, 1, 1, 1, 2, 3])):
            r = rng.random()
            keys = [k for k in m if k not in ("type", "seq", "session")]
            if r < 0.15 and keys:
                del m[rng.choice(keys)]
            elif r < 0.25:
                m[rng.choice(["extra", "id", "Type", "message"])] = 1
            elif r < 0.55 and keys:
                m[rng.choice(keys)] = rng.choice(odd_values)
            elif r < 0.85 and m["type"] == "step":
                d = rng.randint(0, 6)
                plen = rng.choice([0, 1, 2, 100, 255, 256, 257])
                path = [rng.choice(["k", 3, "x" * 4096, "x" * 4097, 2 ** 31 - 1, 2 ** 31, -1, 1.0, True]) for _ in range(min(plen, 3))] + ["k"] * max(0, plen - 3)
                op = rng.choice([{"path": path, "set": nested(256 - plen + rng.choice([-1, 0, 1]))} if 0 <= 256 - plen + 1 else {"path": path, "set": 1},
                                 {"path": path, "remove": rng.choice([True, False, 1, None])},
                                 {"path": path, "set": rng.choice(odd_values)},
                                 {"path": path},
                                 {"path": path, "set": 1, "remove": True},
                                 {"set": 1}])
                m["diff"] = [op] if d else rng.choice(["x", {}, [op, 5], [op]])
            elif m["type"] == "chunk":
                m[rng.choice(["of", "part"])] = rng.choice([0, 1, 2, 341, 342, 343, 1.0, -1, "1"])
                if rng.random() < 0.3:
                    m["text"] = "x" * rng.choice([196608, 196609])
            else:
                # Numbers JavaScript reads as Infinity, written as text (Python can't write them).
                raw = rng.choice(["1.7976931348623157e308", "1.8e308", "-1e309", "1e308", "1e-400"])
        text = json.dumps(m)
        if raw is not None and m["type"] == "step" and isinstance(m.get("diff"), list):
            text = text.replace('"diff": [', '"diff": [{"path": ["big"], "set": [%s]}, ' % raw, 1) if m["diff"] else text.replace('"diff": []', '"diff": [{"path": ["big"], "set": %s}]' % raw, 1)
        out.append(text)
    return out


class Pieces(LiveBase):
    """A9, B2: only steps and chunks every page reads."""

    def problems(self, texts):
        """live_piece_problem for each text (null: fine), in one query."""
        arr = "array[" + ",".join(q(t) for t in texts) + "]::text[]"
        out = self.owner(f"select coalesce(json_agg(live_piece_problem(t) order by i), '[]') from unnest({arr}) with ordinality u(t, i);")
        return json.loads(out)

    def test_the_model_reads_good_pieces_as_good(self):
        for m in [a_step(), a_chunk(), a_step(diff=[]), a_step(diff=[{"path": ["a"], "remove": True}]), a_chunk(part=1, of=2, text="1}")]:
            self.assertIsNone(model_problem(json.dumps(m)), m)

    def test_worked_by_hand(self):
        good = [a_step(), a_chunk(), a_step(label="\U0001f600" * 100), a_step(label="x" * 200), a_step(kernel="k" * 128),
                a_step(diff=[{"path": ["k"] * 255, "set": nested(0, [])}]), a_step(diff=[{"path": [], "set": nested(256)}]),
                a_step(diff=[{"path": ["k"] * 256, "set": 1}]), a_step(diff=[{"path": [2 ** 31 - 1, "x" * 4096], "set": None}]),
                a_step(turn=2 ** 53 - 1, at=0), a_chunk(of=342, part=341), a_chunk(text="\u00e9" * 98304)]
        bad = {
            "a field more": a_step(extra=1), "a field less": {k: v for k, v in a_step().items() if k != "fp"},
            "label 201": a_step(label="x" * 201), "label 101 emoji (202 UTF-16 units)": a_step(label="\U0001f600" * 101),
            "label empty": a_step(label=""), "label with a tab": a_step(label="a\tb"), "label ends in a no-break space": a_step(label="a\u00a0"),
            "label starts with a BOM": a_step(label="\ufeffa"), "label with a line separator": a_step(label="a\u2028b"),
            "hash in capitals": a_step(base="AB" * 32), "fp short": a_step(fp="ab" * 31), "kernel 129": a_step(kernel="k" * 129),
            "kernel with a space": a_step(kernel="0.33 1"), "author not a uuid": a_step(author="Ann"), "turn 0": a_step(turn=0),
            "turn 1.5": a_step(turn=1.5), "turn past 2^53-1": a_step(turn=2 ** 53), "at negative": a_step(at=-1), "diff not a list": a_step(diff={}),
            "op with three keys": a_step(diff=[{"path": ["a"], "set": 1, "remove": True}]), "op without path": a_step(diff=[{"set": 1, "x": 1}]),
            "remove not true": a_step(diff=[{"path": ["a"], "remove": 1}]), "remove of a list item": a_step(diff=[{"path": ["a", 0], "remove": True}]),
            "remove of nothing": a_step(diff=[{"path": [], "remove": True}]), "path 257": a_step(diff=[{"path": ["k"] * 257, "set": 1}]),
            "path key 4097": a_step(diff=[{"path": ["x" * 4097], "set": 1}]), "path index 2^31": a_step(diff=[{"path": [2 ** 31], "set": 1}]),
            "path index -1": a_step(diff=[{"path": [-1], "set": 1}]), "path true": a_step(diff=[{"path": [True], "set": 1}]),
            "a list too deep": a_step(diff=[{"path": ["k"] * 255, "set": nested(1, [])}]), "too deep at the top": a_step(diff=[{"path": [], "set": nested(257)}]),
            "a list at 256": a_step(diff=[{"path": ["k"] * 256, "set": []}]),
            "chunk of 343": a_chunk(of=343, part=0), "chunk part = of": a_chunk(part=2, of=2), "chunk hash short": a_chunk(hash="ab"),
            "chunk text 196,609 bytes": a_chunk(text="x" * 196609), "chunk with a field more": a_chunk(data=1), "pen": {"type": "pen", "session": SID},
            "type not a string": {**a_step(), "type": ["step"]}, "session in capitals": a_step(session=SID.upper()),
        }
        raw_bad = {"Infinity in a value": json.dumps(a_step())[:-1].replace('"set": 10', '"set": 1.8e308') + "}",
                   "minus Infinity": json.dumps(a_step()).replace('"set": 10', '"set": -1e309')}
        raw_good = {"the largest double": json.dumps(a_step()).replace('"set": 10', '"set": 1.7976931348623157e308'),
                    "1e2 is a whole number": json.dumps(a_step()).replace('"turn": 1', '"turn": 1e2')}
        texts = [json.dumps(m) for m in good] + list(raw_good.values()) + [json.dumps(m) for m in bad.values()] + list(raw_bad.values())
        names = [f"good {i}" for i in range(len(good))] + list(raw_good) + list(bad) + list(raw_bad)
        got = self.problems(texts)
        for name, text, problem in zip(names, texts, got):
            want_ok = name.startswith("good") or name in raw_good
            self.assertEqual(problem is None, want_ok, f"{name}: {problem}")
            self.assertEqual(model_problem(text) is None, want_ok, f"model: {name}")

    def test_seeded_pieces_agree_with_the_model(self):
        rng = random.Random(20261216)
        texts = mutants(rng, 1500)
        got = self.problems(texts)
        kinds = {"ok": 0, "refused": 0}
        for i, (text, problem) in enumerate(zip(texts, got)):
            want = model_problem(text)
            kinds["ok" if want is None else "refused"] += 1
            self.assertEqual(problem is None, want is None, f"seed 20261216 #{i}: server {problem!r}, model {want!r}: {text[:300]}")
        # Both sides of the line are well covered.
        self.assertGreater(min(kinds.values()), 200, kinds)

    @unittest.skipUnless(shutil.which("node"), "Node isn't installed")
    def test_the_model_is_messages_ts(self):
        """The model against the real packages/live/src/messages.ts (needs Node 22.6+ for its TypeScript)."""
        if not os.path.exists(MESSAGES_TS):
            self.skipTest("packages/live isn't in this tree")
        version = subprocess.run(["node", "--version"], capture_output=True, text=True).stdout.strip().lstrip("v").split(".")
        if (int(version[0]), int(version[1])) < (22, 6):
            self.skipTest("Node too old to read TypeScript")
        texts = mutants(random.Random(7), 1500)
        # problem() on JSON.parse's value: the whole check but the size (live_step's too-big, as the model leaves it).
        script = ("import { problem } from %s;\nlet t = '';\nprocess.stdin.on('data', (d) => (t += d));\n"
                  "const ok = (x) => { try { return problem(JSON.parse(x)) === null; } catch { return false; } };\n"
                  "process.stdin.on('end', () => console.log(JSON.stringify(JSON.parse(t).map(ok))));") % json.dumps(MESSAGES_TS)
        p = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
                           input=json.dumps(texts), capture_output=True, text=True, timeout=120)
        self.assertEqual(p.returncode, 0, p.stderr)
        for i, (text, ok) in enumerate(zip(texts, json.loads(p.stdout))):
            self.assertEqual(model_problem(text) is None, ok, f"seed 7 #{i}: {text[:300]}")

    def test_live_step_refuses_what_pages_refuse_and_keeps_nothing(self):
        self.session()
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1, extra="x"))["status"], "bad")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1, label=" x"))["status"], "bad")
        self.assertEqual(self.owner("select count(*) from live_steps;"), "0")
        self.assertEqual(self.sent("step"), [])
        # The answers before the shape stay as they were: not the holder, wrong number, too big.
        self.assertEqual(self.step(BOB, 1, step_text(self.sid, 1, extra="x"))["status"], "not-holder")
        self.assertEqual(self.step(ANN, 2, step_text(self.sid, 2))["status"], "bad-seq")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1, pad="x" * 210_000))["status"], "too-big")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")

    def test_every_piece_of_one_change_carries_one_hash(self):
        self.session()
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 0, 3, "a", "ab" * 32))["status"], "sent")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 1, 3, "b", "cd" * 32))["status"], "bad")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 1, 3, "b", "ab" * 32))["status"], "sent")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 2, 3, "c", "ef" * 32))["status"], "bad")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 2, 3, "c", "ab" * 32))["status"], "sent")
        self.assertEqual(self.call(BOB, "live_state", q(self.sid) + "::uuid")["last_seq"], 1)
        # A copy's pieces (at the current number) go by their hash already: another hash is another copy.
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 0, 2, "{", "12" * 32))["status"], "sent")
        self.assertEqual(self.step(ANN, 1, chunk_text(self.sid, 1, 1, 2, "}", "34" * 32))["status"], "bad-part")

    def test_a_design_name_loses_invisible_and_direction_changing_characters(self):
        r = self.call(ANN, "live_start", q("\u202eBracket\u200b v2\u2066\u0007"))
        self.assertEqual(r["status"], "started")
        self.assertEqual(self.call(ANN, "live_state", q(r["session"]) + "::uuid")["design_name"], "Bracket v2")
        self.assertEqual(self.status(ANN, "live_start", q("\u200b\u202e\ufeff")), "bad")
        # 100 UTF-16 units at most, as the page reads it: 50 emoji are 100, 51 are 102.
        self.assertEqual(self.status(ANN, "live_start", q("\U0001f600" * 50)), "started")
        self.assertEqual(self.status(ANN, "live_start", q("\U0001f600" * 51)), "bad")


class Room(LiveBase):
    """A1: everything all live sessions keep, Realtime's copies included, stays within 256 MiB."""

    def all_bytes(self):
        return int(self.owner("select live_all_bytes();"))

    def park(self, owner, nbytes):
        """`nbytes` kept by a session `owner` started (a copy's piece on its way), as the owner of the database."""
        sid = self.call(owner, "live_start", q("Parked"))["session"]
        self.owner(f"insert into live_sync_parts (session_id, seq, hash, part, \"of\", message) values ('{sid}', 0, '{'cd' * 32}', 0, 2, repeat('x', {nbytes}));")
        return sid

    def test_the_limits(self):
        g = json.loads(self.owner("select live_guard_limits();"))
        self.assertEqual({k: g[k] for k in ["liveBytesAll", "echoMinutes", "penChangesPerMinute", "statesPerMinute", "noticesPerMinute", "readFloorBytes",
                                            "readBytesPerHourPerSession", "readBytesPerDayPerSession"]},
                         {"liveBytesAll": 256 * MIB, "echoMinutes": 10, "penChangesPerMinute": 20, "statesPerMinute": 120, "noticesPerMinute": 10,
                          "readFloorBytes": 16384, "readBytesPerHourPerSession": 100 * MIB, "readBytesPerDayPerSession": 250 * MIB})
        # One session at its busiest (a copy, 20 MB of steps, a change as big as a copy and a new copy on its way)
        # fits under the room left, so no session can be stuck by it.
        self.assertGreater(256 * MIB, g["keptBytesPerPerson"])

    def test_the_room_at_its_edge_counts_the_echo_of_a_broadcast(self):
        self.session()
        text = step_text(self.sid, 1)
        b = len(text.encode())
        echo = min(2 * b + 512, 245760 + 512)
        # Bob's session and Cat's keep the rest (each under their own 224 MiB): exactly room for step 1 and its echo.
        room = 256 * MIB - self.all_bytes() - b - echo
        self.park(BOB, 200 * MIB)
        cat = self.park(CAT, room - 200 * MIB + 1)
        self.owner("delete from live_usage where kind = 'send';")
        self.assertEqual(self.step(ANN, 1, text)["status"], "busy", "one byte past 256 MiB")
        self.owner(f"update live_sync_parts set message = repeat('x', {room - 200 * MIB}) where session_id = '{cat}';")
        self.assertEqual(self.step(ANN, 1, text)["status"], "sent", "exactly 256 MiB")
        self.assertEqual(self.owner("select string_agg(bytes::text, ',') from live_usage where kind = 'echo';"), str(echo))
        self.assertEqual(self.all_bytes(), 256 * MIB)

    def test_echo_is_counted_for_broadcasts_only_and_for_twelve_minutes(self):
        self.session()
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 1, "x"))["status"], "sent")  # a one-piece change: broadcast
        self.assertEqual(self.step(ANN, 2, chunk_text(self.sid, 2, 0, 1, "{}", "ef" * 32))["status"], "sent")  # a copy: not broadcast
        self.assertEqual(self.owner("select count(*) from live_usage where kind = 'echo';"), "2")
        # 2 x the message + 512, at most the envelope + 512.
        self.assertEqual(self.owner("select live_echo_bytes(100) || ',' || live_echo_bytes(122879) || ',' || live_echo_bytes(122880) || ',' || live_echo_bytes(122881) || ',' || live_echo_bytes(204800);"),
                         "712,246270,246272,246272,246272")
        before = self.all_bytes()
        self.owner("update live_usage set at = now() - interval '11 minutes 59 seconds' where kind = 'echo';")
        self.assertEqual(self.all_bytes(), before, "within echoMinutes + 2")
        self.owner("update live_usage set at = now() - interval '12 minutes 1 second' where kind = 'echo';")
        self.assertLess(self.all_bytes(), before)

    def test_realtime_copies_older_than_ten_minutes_go(self):
        self.session()
        self.owner("insert into realtime.messages (topic, extension, event, inserted_at) values "
                   "('live:aaaa:steps', 'broadcast', 'old', now() - interval '10 minutes 1 second'), "
                   "('live:aaaa:air', 'broadcast', 'young', now() - interval '9 minutes 59 seconds'), "
                   "('chat:other', 'broadcast', 'not ours', now() - interval '3 days');")
        self.owner("select live_cleanup_now();")
        self.assertEqual(self.owner("select string_agg(event, ',' order by event) from realtime.messages where event in ('old', 'young', 'not ours');"),
                         "not ours,young")

    def test_a_step_runs_the_minutes_cleanup(self):
        self.session()
        self.owner("insert into realtime.messages (topic, extension, event, inserted_at) values ('live:aaaa:steps', 'broadcast', 'old', now() - interval '1 hour');")
        self.owner("update live_tidy set at = now() - interval '1 minute' where true;")
        self.assertEqual(self.step(ANN, 1, step_text(self.sid, 1))["status"], "sent")
        self.assertEqual(self.owner("select count(*) from realtime.messages where event = 'old';"), "0")


class Rates(LiveBase):
    """A2, B5: pen changes, live_state reads and join/leave notices per member a minute."""

    def test_twenty_pen_changes_a_minute(self):
        self.session()
        before = len(self.sent("pen"))
        answers = [self.pen(BOB, "ask" if i % 2 == 0 else "cancel")["status"] for i in range(20)]
        self.assertEqual(answers, ["ok"] * 20)
        self.assertEqual(len(self.sent("pen")), before + 20)
        rev = self.owner(f"select pen_rev from live_sessions where id = '{self.sid}';")
        self.assertEqual(self.pen(BOB, "ask"), {"status": "busy"})
        self.assertEqual(len(self.sent("pen")), before + 20, "nothing sent past the cap")
        self.assertEqual(self.owner(f"select pen_rev || ',' || (select count(*) from live_members where asked_no is not null) from live_sessions where id = '{self.sid}';"),
                         f"{rev},0", "and nothing changed")
        # The heartbeat is free; others have their own count; a minute later Bob may again.
        self.assertEqual(self.pen(BOB, "touch")["status"], "ok")
        self.assertEqual(self.pen(CAT, "ask")["status"], "ok")
        self.owner(f"update live_members set rate_at = now() - interval '59 seconds' where id = '{self.mids['bob']}';")
        self.assertEqual(self.pen(BOB, "ask"), {"status": "busy"}, "59 s: the same minute")
        self.owner(f"update live_members set rate_at = now() - interval '1 minute' where id = '{self.mids['bob']}';")
        self.assertEqual(self.pen(BOB, "ask")["status"], "ok")

    def test_give_take_and_release_count_too(self):
        self.session()
        self.owner(f"update live_members set pen_n = 19 where id = '{self.mids['ann']}';")
        self.assertEqual(self.pen(ANN, "give", self.mids["bob"])["status"], "ok")
        self.assertEqual(self.pen(ANN, "take"), {"status": "busy"})
        self.owner(f"update live_members set pen_n = 20 where id = '{self.mids['bob']}';")
        self.assertEqual(self.pen(BOB, "release"), {"status": "busy"})
        self.assertEqual(self.pen(BOB, "give", self.mids["cat"]), {"status": "busy"})

    def test_a_hundred_and_twenty_state_reads_a_minute(self):
        self.session()
        sql = "\n".join([f"select public.live_state('{self.sid}', '{tab(BOB)}') ->> 'status';"] * 121)
        ok, out = self.as_user(BOB, sql)
        self.assertTrue(ok, out)
        self.assertEqual(out.splitlines(), ["ok"] * 120 + ["busy"])
        self.assertEqual(self.status(CAT, "live_state", q(self.sid) + "::uuid"), "ok", "someone else reads")
        # The counts are on the member's row: no rows are added for them.
        self.assertEqual(self.owner("select count(*) from live_usage where kind not in ('start', 'send', 'echo');"), "0")

    def test_joining_and_leaving_always_work_and_tell_the_others_ten_times_a_minute(self):
        self.session()
        self.owner("update live_members set notice_n = 0 where true;")  # (their first joins counted one each)
        before = len(self.sent("members"))
        pens = len(self.sent("pen"))
        for _ in range(5):
            self.assertEqual(self.status(BOB, "live_leave", q(self.sid) + "::uuid"), "left")
            self.assertEqual(self.status(BOB, "live_join", q(self.token)), "joined")
        self.assertEqual(len(self.sent("members")), before + 10)
        self.assertEqual(len(self.sent("pen")), pens, "leaving without the pen or an ask sends no pen")
        self.assertEqual(self.status(BOB, "live_leave", q(self.sid) + "::uuid"), "left")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "joined")
        self.assertEqual(len(self.sent("members")), before + 10, "past ten a minute nobody is told")
        # Someone asking, leaving: the pen (its asks) changed, so it is sent.
        self.assertEqual(self.pen(CAT, "ask")["status"], "ok")
        pens = len(self.sent("pen"))
        self.assertEqual(self.status(CAT, "live_leave", q(self.sid) + "::uuid"), "left")
        self.assertEqual(len(self.sent("pen")), pens + 1)
        self.assertEqual(self.sent("pen")[-1]["payload"]["asks"], [])

    def test_a_second_tab_taking_over_counts_as_a_notice(self):
        self.session()
        self.owner(f"update live_members set notice_n = 10 where id = '{self.mids['bob']}';")
        before = len(self.sent("members"))
        self.assertEqual(self.call(BOB, "live_join", q(self.token), "'99999999-0000-4000-8000-000000000000'::uuid")["status"], "already")
        self.assertEqual(len(self.sent("members")), before)


class Reads(LiveBase):
    """A1, A5: reading counts at least 16 KiB an answer, has caps per session, and stops past the ceiling."""

    def used(self, sid, nbytes, age="10 minutes", uid=BOB):
        self.owner(f"insert into live_usage (session_id, user_id, kind, bytes, at) values ('{sid}', '{uid}', 'read', {nbytes}, now() - interval '{age}');")

    def since(self, sid, uid=BOB):
        return self.call(uid, "live_since", q(sid) + "::uuid", "1", "0")

    def two_sessions(self):
        self.session(members=("bob",))
        other = self.call(CAT, "live_start", q("Other"))
        self.other = other["session"]
        self.assertEqual(self.call(BOB, "live_join", q(other["token"]))["status"], "joined")
        self.assertEqual(self.call(CAT, "live_step", q(self.other) + "::uuid", "0", q(chunk_text(self.other, 0, 0, 1, "{}")))["status"], "sent")

    def test_an_answer_counts_at_least_sixteen_kib(self):
        self.session()
        self.assertEqual(self.since(self.sid)["status"], "ok")
        self.assertEqual(self.owner(f"select bytes from live_usage where kind = 'read';"), "16384")
        self.step(ANN, 1, step_text(self.sid, 1, pad="x" * 20_000))
        a = self.since(self.sid)
        self.assertEqual(self.owner(f"select max(bytes) from live_usage where kind = 'read';"), str(len(json.dumps(a, separators=(", ", ": ")).encode())))

    def test_one_session_reads_at_most_a_hundred_mib_an_hour_and_the_others_still_read(self):
        self.two_sessions()
        self.used(self.sid, 100 * MIB - 1)
        self.assertEqual(self.since(self.sid)["status"], "ok", "one byte under")
        self.owner("delete from live_usage where kind = 'read';")
        self.used(self.sid, 100 * MIB)
        self.assertEqual(self.since(self.sid), {"status": "busy"})
        self.assertEqual(self.call(BOB, "live_sync", q(self.sid) + "::uuid", "0"), {"status": "busy"})
        self.assertEqual(self.since(self.other)["status"], "ok", "the holder of one session can't stop Bob reading another")
        self.owner("update live_usage set at = now() - interval '61 minutes' where kind = 'read';")
        self.assertEqual(self.since(self.sid)["status"], "ok")

    def test_one_session_reads_at_most_two_hundred_and_fifty_mib_a_day(self):
        self.two_sessions()
        self.used(self.sid, 250 * MIB - 1, "5 hours")
        self.assertEqual(self.since(self.sid)["status"], "ok")
        self.owner("delete from live_usage where kind = 'read';")
        self.used(self.sid, 250 * MIB, "21 hours")
        self.assertEqual(self.since(self.sid), {"status": "busy"})
        self.assertEqual(self.since(self.other)["status"], "ok")
        self.owner("update live_usage set at = now() - interval '27 hours' where kind = 'read';")
        self.assertEqual(self.since(self.sid)["status"], "ok")

    def test_past_the_ceiling_catching_up_and_joining_stop_leaving_still_works(self):
        self.session(members=("bob",))
        size = int(self.owner("select pg_database_size(current_database());"))
        self.owner(f"create or replace function public.project_limits() returns jsonb language sql immutable set search_path = '' as $$ select jsonb_build_object('maxDatabaseBytes', {size - 1}::bigint) $$;")
        rows = self.owner("select count(*) from live_usage;")
        self.assertEqual(self.since(self.sid), {"status": "busy"})
        self.assertEqual(self.call(BOB, "live_sync", q(self.sid) + "::uuid", "0"), {"status": "busy"})
        self.assertEqual(self.status(CAT, "live_join", q(self.token)), "full")
        self.assertEqual(self.owner("select count(*) from live_usage;"), rows, "nothing added")
        self.assertEqual(self.status(BOB, "live_join", q(self.token)), "already", "someone already in is answered as before")
        self.assertEqual(self.status(BOB, "live_leave", q(self.sid) + "::uuid"), "left")
        # An outsider is answered as before (not-member), not told about the ceiling.
        self.assertEqual(self.since(self.sid, CAT)["status"], "not-member")


class Held(LiveBase):
    """A6: a held account is nobody's member, in every call and on the channels."""

    def test_held_while_in_a_session(self):
        self.session()
        self.pen(ANN, "give", self.mids["bob"])
        self.owner(f"insert into account_holds (user_id, until, reason) values ('{BOB}', null, 'test');")
        sid = q(self.sid) + "::uuid"
        self.assertEqual(self.step(BOB, 1, step_text(self.sid, 1))["status"], "not-member")
        self.assertEqual(self.pen(BOB, "give", self.mids["cat"])["status"], "not-member")
        self.assertEqual(self.status(BOB, "live_state", sid), "not-member")
        self.assertEqual(self.status(BOB, "live_since", sid, "1", "0"), "not-member")
        self.assertEqual(self.status(BOB, "live_sync", sid, "0"), "not-member")
        self.assertEqual(self.status(BOB, "live_leave", sid), "not-member")
        self.assertEqual(self.owner(f"select count(*) from live_steps where session_id = '{self.sid}';"), "0")
        for ext in ("broadcast", "presence"):
            ok, out = self.as_user(BOB, f"select public.live_may_join('live:{self.topic}:air:{self.mids['bob']}', '{ext}', false);")
            self.assertEqual((ok, out), (True, "f"))
        # The others see the session as before; the hold over, Bob is back (the pen lapsed meanwhile is the rules').
        self.assertEqual(self.status(CAT, "live_state", sid), "ok")
        self.owner(f"update account_holds set until = now() - interval '1 second' where user_id = '{BOB}';")
        self.assertEqual(self.status(BOB, "live_state", sid), "ok")
        # (Bob's own air topic since 20261217020000_live_own_air.sql: the only one he may send on.)
        ok, out = self.as_user(BOB, f"select public.live_may_join('live:{self.topic}:air:{self.mids['bob']}', 'broadcast', true);")
        self.assertEqual((ok, out), (True, "t"))

    def test_a_held_starter_can_still_stop_their_session(self):
        self.session()
        self.owner(f"insert into account_holds (user_id, until, reason) values ('{ANN}', null, 'test');")
        self.assertEqual(self.status(ANN, "live_state", q(self.sid) + "::uuid"), "not-member")
        self.assertEqual(self.status(ANN, "live_stop", q(self.sid) + "::uuid"), "stopped")


class Cleanup(LiveBase):
    """A7: the whole-project cleanup runs at most once a minute, whoever calls."""

    def test_once_a_minute(self):
        self.session(members=())
        idle = self.call(DAN, "live_start", q("Idle"))["session"]
        self.owner(f"update live_sessions set last_active_at = now() - interval '25 hours' where id = '{idle}';")
        # A join with a well-formed token that finds nothing: the first runs the cleanup.
        self.owner("update live_tidy set at = now() - interval '1 minute' where true;")
        self.assertEqual(self.status(BOB, "live_join", q("ab" * 32)), "gone")
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{idle}';"), "0")
        # Another idle session; the next tries within the minute don't run it, a minute on one does.
        idle = self.call(DAN, "live_start", q("Idle 2"))["session"]
        self.owner(f"update live_sessions set last_active_at = now() - interval '25 hours' where id = '{idle}';")
        self.owner("update live_tidy set at = now() - interval '59 seconds' where true;")
        for _ in range(3):
            self.assertEqual(self.status(BOB, "live_join", q("cd" * 32)), "gone")
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{idle}';"), "1")
        self.owner("update live_tidy set at = now() - interval '1 minute' where true;")
        self.assertEqual(self.status(BOB, "live_join", q("cd" * 32)), "gone")
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{idle}';"), "0")

    def test_while_one_caller_cleans_the_others_go_on(self):
        self.session(members=())
        self.owner("update live_tidy set at = now() where true;")
        # Bob's join takes the cleanup's lock (not due: nothing to clean) and keeps it until his transaction ends.
        first = self.pg.start_as("authenticated", f"select public.live_join({q('ab' * 32)}, '{tab(BOB)}') ->> 'status'; select pg_sleep(1);", BOB)
        self.pg.wait_for_sleep()
        idle = self.call(DAN, "live_start", q("Idle"))["session"]
        self.owner(f"update live_sessions set last_active_at = now() - interval '25 hours' where id = '{idle}';")
        self.owner("update live_tidy set at = now() - interval '1 minute' where true;")
        # Cat's join meanwhile: the lock is taken, so it goes on at once without cleaning (and without waiting).
        self.assertEqual(self.status(CAT, "live_join", q("cd" * 32)), "gone")
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{idle}';"), "1")
        out = first.communicate(timeout=30)[0]
        self.assertEqual(out.split()[0], "gone")
        # The lock gone, the next caller cleans.
        self.assertEqual(self.status(CAT, "live_join", q("cd" * 32)), "gone")
        self.assertEqual(self.owner(f"select count(*) from live_sessions where id = '{idle}';"), "0")


class Closed(LiveBase):
    def test_the_new_helpers_are_the_servers_own(self):
        for sql in ["live_rate(gen_random_uuid(), 'states')", "live_cleanup_now()", "live_all_bytes()", "live_echo_bytes(1)", "live_js_length('x')",
                    "live_whole('1', 0, 1)", "live_words('\"x\"', 1)", "live_piece_problem('{}')", "live_hash_of('{}')",
                    f"live_step_kept(gen_random_uuid(), 1, '{{}}')", "live_pen_core(gen_random_uuid(), 'ask', null)"]:
            ok, out = self.as_user(BOB, f"select public.{sql};")
            self.assertFalse(ok, sql)
            self.assertIn("permission denied", out, sql)
        with self.assertRaises(AssertionError):
            self.owner("select live_rate(gen_random_uuid(), 'other');")


def broken(find, replace):
    """The guards file with `find` replaced (it must be there once), and the later files that carry the same
    text (20261219120000_live_room_shares.sql replaces live_step, so a break of its body is made in both)."""
    with open(GUARDS_SQL, encoding="utf-8") as f:
        text = f.read()
    out = {}
    if text.count(find) == 1:
        out[GUARDS_SQL] = text.replace(find, replace)
    for path in MIGRATIONS:
        if os.path.basename(path) > os.path.basename(GUARDS_SQL):
            with open(path, encoding="utf-8") as f:
                later = f.read()
            if find in later:
                out[path] = later.replace(find, replace)
    assert out, find
    return out


class DeliberateBreaks(unittest.TestCase):
    """Each break of a guard must make its test fail: the tests above can fail."""

    BREAKS = [
        ("room checked with >=", "if public.live_all_bytes() + p_add > pool then", "if public.live_all_bytes() + p_add >= pool then", Room, "test_the_room_at_its_edge_counts_the_echo_of_a_broadcast"),
        ("echo not counted", "+ (case when broadcast then public.live_echo_bytes(bytes) else 0 end))", ")", Room, "test_the_room_at_its_edge_counts_the_echo_of_a_broadcast"),
        ("echo counted for copies", "broadcast := not (v->>'type' = 'chunk' and p_seq = s.last_seq);", "broadcast := true;", Room, "test_echo_is_counted_for_broadcasts_only_and_for_twelve_minutes"),
        ("realtime not pruned", "delete from realtime.messages where topic like 'live:%'", "delete from realtime.messages where false and topic like 'live:%'", Room, "test_realtime_copies_older_than_ten_minutes_go"),
        ("pen cap 21", "'penChangesPerMinute', 20,", "'penChangesPerMinute', 21,", Rates, "test_twenty_pen_changes_a_minute"),
        ("pen cap not checked", "if mid is not null and not public.live_rate(mid, 'penChanges') then", "if false then", Rates, "test_twenty_pen_changes_a_minute"),
        ("state cap not checked", "if not public.live_rate(mid, 'states') then", "if false then", Rates, "test_a_hundred_and_twenty_state_reads_a_minute"),
        ("leave always sends the pen", "  elsif asked then\n", "  elsif true then\n", Rates, "test_joining_and_leaving_always_work_and_tell_the_others_ten_times_a_minute"),
        ("leave always tells", "  if public.live_rate(mid, 'notices') then\n    perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));\n  end if;\n  return jsonb_build_object('status', 'left');",
         "  perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));\n  return jsonb_build_object('status', 'left');", Rates, "test_joining_and_leaving_always_work_and_tell_the_others_ten_times_a_minute"),
        ("no read floor", "greatest(octet_length(answer::text), (public.live_guard_limits()->>'readFloorBytes')::int));\n  end if;\n  return answer;\nend $$;\n\ncreate or replace function public.live_sync",
         "octet_length(answer::text));\n  end if;\n  return answer;\nend $$;\n\ncreate or replace function public.live_sync", Reads, "test_an_answer_counts_at_least_sixteen_kib"),
        ("no per-session hour cap", "'readBytesPerHourPerSession', 104857600,", "'readBytesPerHourPerSession', 209715200,", Reads, "test_one_session_reads_at_most_a_hundred_mib_an_hour_and_the_others_still_read"),
        ("no ceiling for catching up", "if not public.live_may_read(p_session) or (public.live_me(p_session) is not null and public.project_full()) then\n    return jsonb_build_object('status', 'busy');\n  end if;\n  answer := public.live_since_core",
         "if not public.live_may_read(p_session) then\n    return jsonb_build_object('status', 'busy');\n  end if;\n  answer := public.live_since_core", Reads, "test_past_the_ceiling_catching_up_and_joining_stop_leaving_still_works"),
        ("held still a member", "    and not public.account_held(auth.uid())\n$$;", "\n$$;", Held, "test_held_while_in_a_session"),
        ("cleanup every call", "update public.live_tidy set at = now() where id and at <= now() - interval '1 minute';", "update public.live_tidy set at = now() where id;", Cleanup, "test_once_a_minute"),
        ("label 201", "public.live_words(v->'label', 200)", "public.live_words(v->'label', 201)", Pieces, "test_worked_by_hand"),
        ("depth one deeper", "depth := 256 - jsonb_array_length(path);", "depth := 257 - jsonb_array_length(path);", Pieces, "test_worked_by_hand"),
        ("Infinity let through", "           or jsonb_path_exists(op->'set', 'strict $.** ? (@.type() == \"number\"", "           or false and jsonb_path_exists(op->'set', 'strict $.** ? (@.type() == \"number\"", Pieces, "test_worked_by_hand"),
        ("extra fields let through", "is distinct from array['at', 'author'", "is distinct from array['at', 'author', 'extra'] and false and null is distinct from array['at', 'author'", Pieces, "test_seeded_pieces_agree_with_the_model"),
        ("hashes may differ", "and public.live_hash_of(st.message) <> v->>'hash') then", "and false) then", Pieces, "test_every_piece_of_one_change_carries_one_hash"),
        ("bidi kept in names", "\\u2028-\\u202e", "\\u2028-\\u2029", Pieces, "test_a_design_name_loses_invisible_and_direction_changing_characters"),
    ]

    def test_each_break_fails_its_test(self):
        for name, find, replace, base, test in self.BREAKS:
            with self.subTest(name):
                cls = type("Broken", (base,), {"live_sql": broken(find, replace)})
                result = unittest.TestResult()
                cls.setUpClass()
                try:
                    cls(test).run(result)
                finally:
                    cls.tearDownClass()
                self.assertGreater(len(result.failures) + len(result.errors), 0, f"breaking '{name}' went unnoticed")


class BrokenNames(LiveBase):
    """Names and emails (test_live_names.py) can fail: emails to everyone, or the sign-in name back."""

    def run_names(self, find, replace, test):
        import test_live_names
        cls = type("BrokenNames", (test_live_names.Names,), {"live_sql": broken(find, replace)})
        result = unittest.TestResult()
        cls.setUpClass()
        try:
            cls(test).run(result)
        finally:
            cls.tearDownClass()
        return len(result.failures) + len(result.errors)

    def test_emails_to_everyone_is_caught(self):
        self.assertGreater(self.run_names("|| case when starter then", "|| case when true then", "test_names_and_emails_worked_by_hand"), 0)

    def test_the_sign_in_name_back_is_caught(self):
        find = "  select d.name from public.display_names d where d.user_id = p_user\n"
        replace = ("  select coalesce((select d.name from public.display_names d where d.user_id = p_user),\n"
                   "    (select u.raw_user_meta_data ->> 'full_name' from auth.users u where u.id = p_user))\n")
        self.assertGreater(self.run_names(find, replace, "test_a_sign_in_name_cant_pose_as_someone"), 0)


if __name__ == "__main__":
    unittest.main()
