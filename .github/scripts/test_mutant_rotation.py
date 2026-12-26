"""mutant_rotation.py, the kernel's whole-kernel mutation testing a slice a
run: python3 -m unittest discover -s .github/scripts. File names here are
made up (the kernel's own never appear in this public repo)."""

import json
import os
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mutant_rotation as mr  # noqa: E402
from mutant_rotation import read  # noqa: E402

COUNTS = {"src/z.rs": 81, "src/hot/a.rs": 40, "src/warm/b.rs": 1, "src/a.rs": 5, "src/hot/c.rs": 41}
FIRST = ["src/warm/", "src/hot/"]


class Units(unittest.TestCase):
    def test_hand_worked_order_and_slices(self):
        # Worked by hand, size 40: the "first" prefixes lead in their listed
        # order (warm before hot), each group by path; then the rest by path.
        # A file of c mutants is ceil(c/40) slices: b 1 -> 1, a 40 -> 1,
        # c 41 -> 2 (40 + 1), src/a.rs 5 -> 1, z 81 -> 3 (40 + 40 + 1).
        self.assertEqual([mr.unit_id(u) for u in mr.units_of(COUNTS, FIRST, 40)], [
            "src/warm/b.rs#0/1", "src/hot/a.rs#0/1", "src/hot/c.rs#0/2", "src/hot/c.rs#1/2",
            "src/a.rs#0/1", "src/z.rs#0/3", "src/z.rs#1/3", "src/z.rs#2/3"])

    def test_no_first_list_is_plain_path_order(self):
        self.assertEqual([u[0] for u in mr.units_of({"b.rs": 1, "a.rs": 1}, [], 40)], ["a.rs", "b.rs"])

    def test_the_first_file_lists_prefixes_without_comments(self):
        self.assertEqual(mr.first_prefixes("# newest code first\nsrc/hot/  # booleans\n\nsrc/warm/\n"), ["src/hot/", "src/warm/"])

    def test_counts_from_the_listing(self):
        self.assertEqual(mr.counts_of([{"file": "a"}, {"file": "b"}, {"file": "a"}]), {"a": 2, "b": 1})

    def test_strip_drops_line_and_column_only(self):
        self.assertEqual(mr.strip("src/a.rs:12:5: replace < with <= in f"), "src/a.rs: replace < with <= in f")
        self.assertEqual(mr.strip("src/a.rs: replace x"), "src/a.rs: replace x")


class Pending(unittest.TestCase):
    UNITS = mr.units_of(COUNTS, FIRST, 40)

    def test_a_fresh_state_starts_cycle_one_with_everything(self):
        self.assertEqual(mr.pending(self.UNITS, {}), (1, self.UNITS))

    def test_done_units_of_this_cycle_are_skipped_others_are_not(self):
        state = {"cycle": 2, "units": {"src/warm/b.rs#0/1": {"cycle": 2}, "src/hot/a.rs#0/1": {"cycle": 1}}}
        cycle, left = mr.pending(self.UNITS, state)
        self.assertEqual(cycle, 2)
        self.assertEqual(mr.unit_id(left[0]), "src/hot/a.rs#0/1")  # done last cycle: due again
        self.assertEqual(len(left), len(self.UNITS) - 1)

    def test_a_unit_that_mostly_timed_out_stays_pending(self):
        # Test audit 2026-12-04: 1 caught and 37 timed out of 38 run is not a test of anything. 37 > 38 / 2, so the unit
        # is due again, in a state written before this rule too (units recorded as done since 2026-11-20 come round).
        state = {"cycle": 2, "units": {"src/warm/b.rs#0/1": {"cycle": 2, "caught": 1, "missed": [], "timeout": 37, "unviable": 2},
                                       "src/hot/a.rs#0/1": {"cycle": 2, "caught": 30, "missed": ["m"], "timeout": 3, "unviable": 2}}}
        cycle, left = mr.pending(self.UNITS, state)
        ids = [mr.unit_id(u) for u in left]
        self.assertEqual(cycle, 2)
        self.assertIn("src/warm/b.rs#0/1", ids)
        self.assertNotIn("src/hot/a.rs#0/1", ids)  # 3 of 34 timed out: done
        # The keyless jobs' hand-over agrees.
        self.assertEqual(mr.done_of(state, "s")["done"], [mr.hashed("src/hot/a.rs#0/1", "s")])

    def test_half_timed_out_is_done_more_is_not(self):
        # By hand, unviable mutants left out (they never run the tests): 20 caught + 20 timed out = 40 run, 20 is
        # exactly half: done. 19 caught + 21 timed out: 21 > 20, not done. 10 caught + 1 missed + 12 timed out
        # (+ 30 unviable) = 23 run, 12 > 11.5: not done; with 11 timed out (22 run), 11 is half: done.
        self.assertTrue(mr.done_in({"cycle": 1, "caught": 20, "timeout": 20}, 1))
        self.assertFalse(mr.done_in({"cycle": 1, "caught": 19, "timeout": 21}, 1))
        self.assertFalse(mr.done_in({"cycle": 1, "caught": 10, "missed": ["m"], "timeout": 12, "unviable": 30}, 1))
        self.assertTrue(mr.done_in({"cycle": 1, "caught": 10, "missed": ["m"], "timeout": 11, "unviable": 30}, 1))
        self.assertFalse(mr.done_in({"cycle": 1, "caught": 40, "timeout": 0}, 2), "another cycle's")
        # A unit with nothing run (all unviable) has nothing timed out: done.
        self.assertTrue(mr.done_in({"cycle": 1, "unviable": 5}, 1))

    def test_a_finished_cycle_starts_the_next_with_everything(self):
        state = {"cycle": 4, "units": {mr.unit_id(u): {"cycle": 4} for u in self.UNITS}}
        self.assertEqual(mr.pending(self.UNITS, state), (5, self.UNITS))

    def test_a_file_cut_differently_is_due_again(self):
        # z grew from 81 to 121 mutants: 4 slices now, none of them done.
        state = {"cycle": 1, "units": {"src/z.rs#0/3": {"cycle": 1}}}
        units = mr.units_of(dict(COUNTS, **{"src/z.rs": 121}), FIRST, 40)
        self.assertIn("src/z.rs#0/4", [mr.unit_id(u) for u in mr.pending(units, state)[1]])

    def test_shares_split_the_list_and_cover_it_once(self):
        shares = [mr.share(self.UNITS, j, 3) for j in range(3)]
        self.assertEqual(sorted(u for s in shares for u in s), sorted(self.UNITS))
        self.assertEqual(shares[0][:2], [self.UNITS[0], self.UNITS[3]])


class DoneHandOver(unittest.TestCase):
    """The keyless mutants jobs get the state as done_of()'s hand-over (security hunt H3): the same plan as from
    the whole state, and no kernel file's name in it."""
    UNITS = mr.units_of(COUNTS, FIRST, 40)
    STATE = {"cycle": 2, "units": {"src/warm/b.rs#0/1": {"cycle": 2, "missed": ["src/warm/b.rs:3:1: replace x"]},
                                   "src/hot/a.rs#0/1": {"cycle": 1}}}

    def test_hand_worked_hash(self):
        # sha256("s" + "src/a.rs#0/1"), first 16 hex digits, worked out with
        # `printf %s 'ssrc/a.rs#0/1' | sha256sum` (no use of the code).
        self.assertEqual(mr.hashed("src/a.rs#0/1", "s"), "d66704c90f69dc32")

    def test_only_this_cycles_units_hashed_and_no_file_named(self):
        h = mr.done_of(self.STATE, "salt1")
        self.assertEqual(h, {"cycle": 2, "salt": "salt1", "done": [mr.hashed("src/warm/b.rs#0/1", "salt1")]})
        self.assertNotIn("src/", json.dumps(h))
        self.assertNotIn("replace", json.dumps(h))

    def test_the_plan_matches_the_whole_states(self):
        for state in ({}, self.STATE, {"cycle": 4, "units": {mr.unit_id(u): {"cycle": 4} for u in self.UNITS}}):
            self.assertEqual(mr.pending_hashed(self.UNITS, mr.done_of(state, "r9")), mr.pending(self.UNITS, state))

    def test_a_different_salt_matches_nothing(self):
        # A hand-over read with the wrong salt must not skip anything: every unit is due.
        h = dict(mr.done_of(self.STATE, "a"), salt="b")
        self.assertEqual(mr.pending_hashed(self.UNITS, h), (2, self.UNITS))

    def test_done_prints_one_json_line(self):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "state.json"), "w") as f:
            json.dump(self.STATE, f)
        p = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "done", "--state", os.path.join(d, "state.json"),
                            "--salt", "x"], capture_output=True, text=True)
        self.assertEqual(p.returncode, 0)
        self.assertEqual(p.stdout.count("\n"), 1)
        self.assertEqual(json.loads(p.stdout), mr.done_of(self.STATE, "x"))
        # A missing state (the first night) is cycle 1 with nothing done.
        p = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "done", "--state", os.path.join(d, "none.json"),
                            "--salt", "x"], capture_output=True, text=True)
        self.assertEqual(json.loads(p.stdout), {"cycle": 1, "salt": "x", "done": []})


def result(uid, cycle=1, exit=0, caught=3, missed=(), timeout=0, unviable=1):
    return {"id": uid, "cycle": cycle, "exit": exit, "caught": caught, "missed": sorted(missed), "timeout": timeout, "unviable": unviable}


class Merge(unittest.TestCase):
    def test_a_first_run_sets_survivors_without_calling_them_new(self):
        state, new, fig = mr.merge({}, [result("src/a.rs#0/1", missed=["src/a.rs:3:1: replace f -> bool with true"])], {}, "d1", "c1")
        self.assertEqual(new, [])
        self.assertEqual(state["units"]["src/a.rs#0/1"]["missed"], ["src/a.rs:3:1: replace f -> bool with true"])
        # Worked by hand: 3 caught + 1 missed + 0 timed out + 1 unviable = 5 tested.
        self.assertEqual((fig["done"], fig["tested"], fig["missed"]), (1, 5, 1))

    def test_a_survivor_that_only_moved_is_not_new_a_fresh_one_is(self):
        old = "src/a.rs:3:1: replace f -> bool with true"
        state, _, _ = mr.merge({}, [result("src/a.rs#0/1", missed=[old])], {}, "d1", "c1")
        moved = "src/a.rs:9:1: replace f -> bool with true"
        fresh = "src/a.rs:20:4: replace < with <= in g"
        _, new, _ = mr.merge(state, [result("src/a.rs#0/1", cycle=2, missed=[moved, fresh])], {}, "d2", "c2")
        self.assertEqual(new, [fresh])

    def test_a_unit_cut_off_is_not_done(self):
        state, _, fig = mr.merge({}, [result("src/a.rs#0/1", exit=124)], {}, "d1", "c1")
        self.assertNotIn("src/a.rs#0/1", state["units"])
        self.assertEqual((fig["done"], fig["tried"]), (0, 1))

    def test_a_unit_that_mostly_timed_out_is_recorded_but_not_done(self):
        state, _, fig = mr.merge({}, [result("src/a.rs#0/1", caught=1, timeout=37), result("src/b.rs#0/1")], {}, "d1", "c1")
        self.assertEqual(state["units"]["src/a.rs#0/1"]["timeout"], 37)
        self.assertEqual((fig["done"], fig["timed_out_units"], fig["timed_out_timeout"], fig["timed_out_ran"]), (1, 1, 37, 38))
        self.assertEqual([mr.unit_id(u) for u in mr.pending([("src/a.rs", 0, 1), ("src/b.rs", 0, 1)], state)[1]], ["src/a.rs#0/1"])
        self.assertIn("1 of ", mr.cycle_line(dict(state, units_total=2)))

    def test_the_next_cycle_closes_the_last_and_counts_its_runs(self):
        state = {"cycle": 1, "cycle_started": "d1", "runs_this_cycle": 3, "last_done": "d3", "units": {}, "cycles": []}
        state, _, _ = mr.merge(state, [result("src/a.rs#0/1", cycle=2)], {}, "d4", "c4")
        self.assertEqual(state["cycle"], 2)
        self.assertEqual(state["cycles"], [{"cycle": 1, "started": "d1", "finished": "d3", "runs": 3}])
        self.assertEqual((state["cycle_started"], state["runs_this_cycle"]), ("d4", 1))

    def test_units_no_longer_listed_are_dropped_after_their_survivors_count(self):
        old = "src/z.rs:1:1: replace h with ()"
        state, _, _ = mr.merge({}, [result("src/z.rs#0/3", missed=[old])], {}, "d1", "c1")
        # z is cut in 4 now; the old unit's survivor still makes it not new.
        state, new, _ = mr.merge(state, [result("src/z.rs#0/4", missed=["src/z.rs:2:1: replace h with ()"])],
                                 {"all": ["src/z.rs#0/4", "src/z.rs#1/4"]}, "d2", "c2")
        self.assertEqual(new, [])
        self.assertEqual(sorted(state["units"]), ["src/z.rs#0/4"])

    def test_the_cycle_line_gives_the_pace_then_the_length(self):
        state = {"cycle": 1, "cycle_started": "d1", "runs_this_cycle": 2, "units_total": 10,
                 "units": {f"u{k}": {"cycle": 1} for k in range(4)}, "cycles": []}
        # 4 units in 2 runs is 2 a run: 10 units take 5 runs.
        self.assertIn("4 of 10 units", mr.cycle_line(state))
        self.assertIn("about 5 run(s)", mr.cycle_line(state))
        state["cycles"] = [{"cycle": 0, "started": "d0", "finished": "d1", "runs": 6}]
        self.assertIn("cycle 0 took 6 run(s)", mr.cycle_line(state))


def cut(uid, caught=(), missed=(), timeout=(), unviable=(), kept=(), exit=124, cycle=1):
    """A unit's result with its mutants' names, as results_in gives it."""
    names = {"caught": list(caught), "missed": list(missed), "timeout": list(timeout), "unviable": list(unviable)}
    return {"id": uid, "cycle": cycle, "exit": exit, "caught": len(caught), "missed": sorted(missed), "timeout": len(timeout),
            "unviable": len(unviable), "names": names, "kept": list(kept)}


class Parts(unittest.TestCase):
    """A unit cut off at the deadline keeps what it got through (it was thrown away and begun again every night: the
    rotation stood still, green, 24 to 26 Dec 2026)."""
    A = "src/a.rs#0/1"

    def test_hand_worked_two_nights_make_one_unit(self):
        # Night 1: 5 mutants' unit cut off after 1 caught and 1 missed. Night 2 leaves those out and does the other 3.
        state, _, fig = mr.merge({}, [cut(self.A, ["src/a.rs:1:1: m1"], ["src/a.rs:2:1: m2"])], {}, "d1", "c1")
        self.assertEqual((fig["done"], fig["tested"], fig["parts"], fig["parts_tested"]), (0, 2, 1, 2))
        self.assertEqual(state["units"], {})
        self.assertEqual([mr.unit_id(u) for u in mr.pending([("src/a.rs", 0, 1)], state)[1]], [self.A], "still to finish")
        state, _, fig = mr.merge(state, [cut(self.A, ["src/a.rs:3:1: m3", "src/a.rs:4:1: m4"], unviable=["src/a.rs:5:1: m5"],
                                             kept=["src/a.rs:1:1: m1", "src/a.rs:2:1: m2"], exit=0)], {}, "d2", "c2")
        # The unit: 1 + 2 caught, 1 missed, 1 unviable = 5; this run's own figures: 2 caught, 1 unviable = 3.
        u = state["units"][self.A]
        self.assertEqual((u["caught"], u["missed"], u["timeout"], u["unviable"]), (3, ["src/a.rs:2:1: m2"], 0, 1))
        self.assertEqual((fig["done"], fig["tested"], fig["caught"], fig["missed"]), (1, 3, 2, 0))
        self.assertEqual(state["parts"], {})

    def test_cut_off_twice_adds_up_and_cut_off_at_once_loses_nothing(self):
        state, _, _ = mr.merge({}, [cut(self.A, ["m1"])], {}, "d1", "c1")
        state, _, _ = mr.merge(state, [cut(self.A, ["m2"], kept=["m1"])], {}, "d2", "c2")
        self.assertEqual(state["parts"][self.A]["caught"], ["m1", "m2"])
        state, _, fig = mr.merge(state, [cut(self.A, kept=["m1", "m2"])], {}, "d3", "c3")
        self.assertEqual((state["parts"][self.A]["caught"], fig["tested"]), (["m1", "m2"], 0))

    def test_a_kept_mutant_that_was_tested_again_counts_once(self):
        # Its line moved, so the run didn't leave it out (kept is empty): only this run's verdicts stand.
        state, _, _ = mr.merge({}, [cut(self.A, ["src/a.rs:1:1: m1"])], {}, "d1", "c1")
        state, _, _ = mr.merge(state, [cut(self.A, ["src/a.rs:2:1: m1", "src/a.rs:3:1: m2"], exit=0)], {}, "d2", "c2")
        self.assertEqual(state["units"][self.A]["caught"], 2)

    def test_mostly_timed_out_is_judged_on_the_whole_unit(self):
        state, _, _ = mr.merge({}, [cut(self.A, timeout=["t1", "t2", "t3"])], {}, "d1", "c1")
        state, _, fig = mr.merge(state, [cut(self.A, ["m1"], kept=["t1", "t2", "t3"], exit=0)], {}, "d2", "c2")
        # 3 timed out of 4 run: not done, whatever the last run alone looked like.
        self.assertEqual((fig["done"], fig["timed_out_units"]), (0, 1))
        self.assertFalse(mr.done_in(state["units"][self.A], 1))

    def test_a_crash_keeps_nothing(self):
        state, _, fig = mr.merge({}, [cut(self.A, ["m1"], exit=1)], {}, "d1", "c1")
        self.assertEqual((state["parts"], fig["tested"]), ({}, 0))

    def test_a_new_survivor_in_a_part_is_said_once(self):
        fresh = "src/a.rs:9:1: replace < with <="
        state = {"cycle": 2, "units": {self.A: {"cycle": 1, "missed": []}}}
        state, new, _ = mr.merge(state, [cut(self.A, missed=[fresh], cycle=2)], {}, "d1", "c1")
        self.assertEqual(new, [fresh])
        _, new, _ = mr.merge(state, [cut(self.A, ["m2"], kept=[fresh], exit=2, cycle=2)], {}, "d2", "c2")
        self.assertEqual(new, [])

    def test_parts_go_with_their_cycle_and_their_unit(self):
        state, _, _ = mr.merge({}, [cut(self.A, ["m1"])], {}, "d1", "c1")
        gone, _, _ = mr.merge(state, [], {"all": ["src/a.rs#0/2"]}, "d2", "c2")
        self.assertEqual(gone["parts"], {})
        later, _, _ = mr.merge(state, [cut("src/b.rs#0/1", ["m2"], exit=0, cycle=2)], {}, "d2", "c2")
        self.assertEqual(later["parts"], {})

    def test_the_hand_over_names_no_mutant(self):
        state = {"cycle": 2, "units": {}, "parts": {self.A: {"cycle": 2, "caught": ["src/a.rs:1:1: replace f"], "missed": []},
                                                    "src/b.rs#0/1": {"cycle": 1, "caught": ["src/b.rs:1:1: replace g"]}}}
        h = mr.done_of(state, "s")
        self.assertEqual(h["tested"], [mr.hashed("src/a.rs:1:1: replace f", "s")])
        self.assertNotIn("replace", json.dumps(h))
        self.assertNotIn("src/", json.dumps(h))

    def test_hand_worked_names_of_a_slice(self):
        # 5 mutants of a.rs in 2 slices: ceil(5 / 2) = 3 first, then 2 (cargo mutants' own --sharding slice).
        listing = [{"file": "src/a.rs", "name": f"m{k}"} for k in range(5)] + [{"file": "src/b.rs", "name": "other"}]
        self.assertEqual([mr.names_in(listing, ("src/a.rs", i, 2)) for i in (0, 1)], [["m0", "m1", "m2"], ["m3", "m4"]])


def write_job(root, job, units, baseline="0", plan="cycle 1\nunits 8\nmutants 208\nleft 8\n", all_units=()):
    jd = os.path.join(root, f"mutants-{job}")
    os.makedirs(jd)
    with open(os.path.join(jd, "baseline.txt"), "w") as f:
        f.write(baseline + "\n")
    with open(os.path.join(jd, "plan.txt"), "w") as f:
        f.write(plan)
    with open(os.path.join(jd, "units-all.txt"), "w") as f:
        f.writelines(u + "\n" for u in all_units)
    for k, (uid, code, missed) in enumerate(units):
        d = os.path.join(jd, "units", str(k))
        os.makedirs(d)
        for name, text in (("unit", uid), ("exit-code", str(code)), ("cycle", "1"), ("caught", "a\nb\n"),
                           ("missed", "".join(m + "\n" for m in missed)), ("timeout", ""), ("unviable", "u\n")):
            with open(os.path.join(d, name + ".txt"), "w") as f:
                f.write(text + ("\n" if text and not text.endswith("\n") else ""))


class Record(unittest.TestCase):
    def test_two_jobs_fold_into_the_state_log_and_summary(self):
        with tempfile.TemporaryDirectory() as d:
            inc, out = os.path.join(d, "in"), os.path.join(d, "out")
            write_job(inc, 0, [("src/a.rs#0/1", 2, ["src/a.rs:1:1: m1"])], all_units=["src/a.rs#0/1", "src/z.rs#0/3"])
            write_job(inc, 1, [("src/z.rs#0/3", 0, []), ("src/z.rs#1/3", 124, [])])
            got = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "record", "--dir", out, "--in", inc,
                                  "--commit", "abcdef123", "--run-url", "U", "--when", "2026-11-06 06:00"],
                                 capture_output=True, text=True, check=True).stdout
            self.assertEqual(json.loads(got), {"baseline_failed": False, "new": [], "units_done": 2, "units_timed_out": 0})
            state = json.loads(read(os.path.join(out, "mutants", "rotation.json")))
            self.assertEqual(sorted(state["units"]), ["src/a.rs#0/1", "src/z.rs#0/3"])
            self.assertEqual(read(os.path.join(out, "mutants", "missed.txt")), "src/a.rs:1:1: m1\n")
            log = read(os.path.join(out, "mutants", "rotation-log.csv")).splitlines()
            # 2 units done of 3 started, the third cut off with its verdicts kept: each 2 caught + 1 unviable, one 1 missed: 3 x 3 + 1 = 10.
            self.assertEqual(log[1], "2026-11-06 06:00,abcdef1,main,1,2,3,10,6,1,0,3,0,U")
            summary = read(os.path.join(out, "mutants", "summary.txt"))
            self.assertIn("cycle 1: 2 of 8 units", summary)
            self.assertNotIn("failed", summary)

    def test_a_unit_that_mostly_timed_out_is_a_failure_in_the_summary(self):
        with tempfile.TemporaryDirectory() as d:
            inc, out = os.path.join(d, "in"), os.path.join(d, "out")
            write_job(inc, 0, [("src/a.rs#0/1", 3, [])])
            unit = os.path.join(inc, "mutants-0", "units", "0")
            with open(os.path.join(unit, "caught.txt"), "w") as f:
                f.write("c\n")
            with open(os.path.join(unit, "timeout.txt"), "w") as f:
                f.writelines(f"t{k}\n" for k in range(37))
            got = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "record", "--dir", out, "--in", inc,
                                  "--commit", "abcdef123"], capture_output=True, text=True, check=True).stdout
            self.assertEqual((json.loads(got)["units_done"], json.loads(got)["units_timed_out"]), (0, 1))
            summary = read(os.path.join(out, "mutants", "summary.txt"))
            # 1 caught + 37 timed out = 38 run.
            self.assertIn("FAILED: timed out 37 of 38 mutants run in 1 unit(s)", summary)
            self.assertIn("cycle 1: 0 of 8 units", summary)
            state = json.loads(read(os.path.join(out, "mutants", "rotation.json")))
            self.assertFalse(mr.done_in(state["units"]["src/a.rs#0/1"], state["cycle"]))

    def test_a_failed_baseline_is_reported(self):
        with tempfile.TemporaryDirectory() as d:
            inc, out = os.path.join(d, "in"), os.path.join(d, "out")
            write_job(inc, 0, [], baseline="101")
            got = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "record", "--dir", out, "--in", inc,
                                  "--commit", "abcdef123"], capture_output=True, text=True, check=True).stdout
            self.assertTrue(json.loads(got)["baseline_failed"])
            self.assertIn("the unmutated lib tests failed", read(os.path.join(out, "mutants", "summary.txt")))

    def test_a_baseline_cut_off_by_the_deadline_is_not_a_failure(self):
        with tempfile.TemporaryDirectory() as d:
            inc, out = os.path.join(d, "in"), os.path.join(d, "out")
            write_job(inc, 0, [], baseline="124")
            got = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "record", "--dir", out, "--in", inc,
                                  "--commit", "abcdef123"], capture_output=True, text=True, check=True).stdout
            self.assertFalse(json.loads(got)["baseline_failed"])


FAKE_CARGO = r"""#!/usr/bin/env bash
# Plays cargo for mutant_rotation.py run: a listing of 3 files, the
# baseline's exit code from $FAKE_BASELINE, and each unit taking
# $FAKE_UNIT_SECONDS and exiting $FAKE_UNIT_EXIT, logged to $FAKE_LOG.
# Like cargo mutants, it refuses an --output whose parent folder is missing.
echo "$*" >>"$FAKE_LOG"
case "$*" in
  "mutants --list --json") echo '[{"file":"src/hot/a.rs","name":"a1"},{"file":"src/b.rs","name":"src/b.rs:1:1: replace || with &&"},{"file":"src/b.rs","name":"b2"},{"file":"src/c.rs","name":"c1"}]';;
  "test --lib --no-run") exit "${FAKE_BUILD:-0}";;
  "test --lib") sleep "${FAKE_BASELINE_SECONDS:-0}"; exit "${FAKE_BASELINE:-0}";;
  mutants*)
    out=$(echo "$*" | sed -E 's/.*--output ([^ ]+).*/\1/')
    [ -d "$(dirname "$out")" ] || { echo "create output parent directory"; exit 1; }
    sleep "${FAKE_UNIT_SECONDS:-0}"
    mkdir -p "$out/mutants.out"; [ -n "${FAKE_NO_VERDICT:-}" ] || echo "src/x.rs:1:1: caught one" >"$out/mutants.out/caught.txt"
    exit "${FAKE_UNIT_EXIT:-0}";;
esac
"""


class Run(unittest.TestCase):
    def run_job(self, job, jobs, seconds_left, state=None, baseline="0", unit_seconds="0", first="src/hot/\n", unit_exit="0", handover=False,
                build="0", baseline_seconds="0", extra=()):
        d = tempfile.mkdtemp()
        os.makedirs(os.path.join(d, "bin"))
        os.makedirs(os.path.join(d, "kernel", ".cargo"))
        with open(os.path.join(d, "kernel", ".cargo", "mutants-first.txt"), "w") as f:
            f.write(first)
        with open(os.path.join(d, "bin", "cargo"), "w") as f:
            f.write(FAKE_CARGO)
        os.chmod(os.path.join(d, "bin", "cargo"), 0o755)
        with open(os.path.join(d, "state.json"), "w") as f:
            json.dump(mr.done_of(state or {}, "salt") if handover else (state or {}), f)
        env = dict(os.environ, PATH=os.path.join(d, "bin") + os.pathsep + os.environ["PATH"], FAKE_LOG=os.path.join(d, "log"),
                   FAKE_BASELINE=baseline, FAKE_UNIT_SECONDS=unit_seconds, FAKE_UNIT_EXIT=unit_exit, FAKE_BUILD=build,
                   FAKE_BASELINE_SECONDS=baseline_seconds)
        p = subprocess.run([sys.executable, os.path.join(HERE, "mutant_rotation.py"), "run", "--job", str(job), "--jobs", str(jobs),
                            "--deadline", str(time.time() + seconds_left), "--done" if handover else "--state", os.path.join(d, "state.json"),
                            "--out", os.path.join(d, "out"), "--scratch", os.path.join(d, "scratch"), *extra],
                           cwd=os.path.join(d, "kernel"), env=env, capture_output=True, text=True)
        units = []
        ud = os.path.join(d, "out", "units")
        for k in sorted(os.listdir(ud), key=int) if os.path.isdir(ud) else []:
            units.append(read(os.path.join(ud, k, "unit.txt")).strip())
        return p.returncode, units, read(os.path.join(d, "log"))

    def test_a_job_tests_its_share_first_files_first(self):
        # Units by hand (size 40): src/hot/a.rs leads (first), then b, c by
        # path. Job 0 of 2 takes units 0 and 2; job 1 takes unit 1.
        self.assertEqual(self.run_job(0, 2, 3600)[:2], (0, ["src/hot/a.rs#0/1", "src/c.rs#0/1"]))
        self.assertEqual(self.run_job(1, 2, 3600)[:2], (0, ["src/b.rs#0/1"]))

    def test_each_unit_is_one_file_slice_with_no_second_baseline(self):
        _, _, log = self.run_job(0, 1, 3600)
        self.assertIn("mutants -f src/b.rs --shard 0/1 --sharding slice --baseline skip", log)
        self.assertEqual(log.splitlines().count("test --lib"), 1)

    def test_the_lib_tests_are_built_then_timed_and_set_each_mutants_limit(self):
        # Built first (not timed), then run once: unmutated tests taking ~0 s give the floor, 300 s, two mutants at once.
        _, _, log = self.run_job(0, 1, 3600)
        lines = log.splitlines()
        self.assertEqual(lines[1:3], ["test --lib --no-run", "test --lib"])
        self.assertIn("--timeout 300 -j 2 ", log)
        self.assertNotIn("--timeout 120", log)
        # Tests taking 1 s with the floor lowered to 1: the limit is 3 x the time measured (a little over 1 s), so 4.
        _, _, log = self.run_job(0, 1, 3600, baseline_seconds="1", extra=("--timeout-floor", "1"))
        limit = int(log.split("--timeout ", 1)[1].split()[0])
        self.assertTrue(3 <= limit <= 6, limit)

    def test_hand_worked_time_limits(self):
        # 3 x the unmutated time, rounded up, never under 300 s: 12 s -> 36 -> 300; 100 s -> 300; 101 s -> 303;
        # 436 s (the audit's measurement under load) -> 1308.
        self.assertEqual([mr.test_timeout(t) for t in (0, 12, 100, 100.2, 101, 436)], [300, 300, 300, 301, 303, 1308])

    def test_a_failing_build_tests_nothing(self):
        code, units, log = self.run_job(0, 1, 3600, build="101")
        self.assertEqual((code, units), (4, []))
        self.assertNotIn("\ntest --lib\n", log)

    def test_done_units_are_not_tested_again(self):
        state = {"cycle": 1, "units": {"src/hot/a.rs#0/1": {"cycle": 1}}}
        self.assertEqual(self.run_job(0, 1, 3600, state)[1], ["src/b.rs#0/1", "src/c.rs#0/1"])
        # The same from the keyless jobs' hand-over.
        self.assertEqual(self.run_job(0, 1, 3600, state, handover=True)[1], ["src/b.rs#0/1", "src/c.rs#0/1"])

    def test_a_failing_baseline_tests_nothing(self):
        code, units, log = self.run_job(0, 1, 3600, baseline="101")
        self.assertEqual((code, units), (4, []))
        self.assertNotIn("--shard", log)

    def test_a_baseline_cut_off_by_the_deadline_tests_nothing_and_passes(self):
        code, units, log = self.run_job(0, 1, 3600, baseline="124")
        self.assertEqual((code, units), (0, []))

    def test_cargo_mutants_failing_stops_the_job_red(self):
        # Exit 1 is cargo mutants itself failing (not a verdict): the job
        # stops at the first such unit instead of failing every unit left.
        code, units, log = self.run_job(0, 1, 3600, unit_exit="1")
        self.assertEqual((code, units), (1, ["src/hot/a.rs#0/1"]))
        self.assertEqual(log.count("--shard "), 1)

    def test_units_with_survivors_or_timeouts_carry_on(self):
        for verdict in ("2", "3"):
            self.assertEqual(self.run_job(0, 1, 3600, unit_exit=verdict)[:2], (0, ["src/hot/a.rs#0/1", "src/b.rs#0/1", "src/c.rs#0/1"]))

    def test_mutants_tested_in_an_earlier_run_are_left_out(self):
        state = {"cycle": 1, "units": {}, "parts": {"src/b.rs#0/1": {"cycle": 1, "caught": ["b2"]}, "src/c.rs#0/1": {"cycle": 1, "missed": ["c1"]}}}
        for handover in (False, True):
            code, units, log = self.run_job(0, 1, 3600, state, handover=handover)
            self.assertEqual((code, units), (0, ["src/hot/a.rs#0/1", "src/b.rs#0/1", "src/c.rs#0/1"]))
            self.assertIn("mutants -f src/hot/a.rs --shard 0/1 --sharding slice --baseline", log)
            self.assertIn(r"mutants -f src/b.rs --re ^(?:src/b\.rs:1:1:\ replace\ \|\|\ with\ \&\&)$ --baseline skip", log)
            self.assertNotIn("mutants -f src/c.rs", log, "its one mutant is tested: the unit ends with no run")

    def test_a_job_with_no_verdict_on_any_mutant_goes_red(self):
        os.environ["FAKE_NO_VERDICT"] = "1"
        try:
            self.assertEqual(self.run_job(0, 1, 3600)[0], mr.STOOD_STILL)
        finally:
            del os.environ["FAKE_NO_VERDICT"]
        self.assertEqual(self.run_job(0, 1, 3600)[0], 0)

    def test_no_unit_starts_inside_the_margin(self):
        # 0.9x the margin left: nothing starts; 1.1x: the first unit starts.
        self.assertEqual(self.run_job(0, 1, mr.MARGIN * 0.9)[1], [])
        self.assertEqual(self.run_job(0, 1, mr.MARGIN * 1.1, unit_seconds="0")[1][:1], ["src/hot/a.rs#0/1"])


if __name__ == "__main__":
    unittest.main()
