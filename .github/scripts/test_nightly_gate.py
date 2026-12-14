"""Tests for nightly_gate.py: python3 -m unittest discover -s .github/scripts"""

import datetime
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import nightly_gate as ng  # noqa: E402
import monkey_night  # noqa: E402

UTC = datetime.timezone.utc


def at(h, m, s=0, day=8):
    return datetime.datetime(2026, 11, day, h, m, s, tzinfo=UTC)


class Decide(unittest.TestCase):
    def test_the_window_by_hand(self):
        # The night starts at 15:00 UTC (11pm Perth); the cut-off is 22:35
        # UTC and a night needs 30 minutes, so the last start is 22:05.
        self.assertEqual(ng.window(at(18, 0)), (at(15, 0), at(22, 5)))

    def test_a_run_before_the_window_waits_for_a_later_one(self):
        go, why = ng.decide(at(14, 59, 59), 1, [])
        self.assertFalse(go)
        self.assertIn("too early", why)
        self.assertTrue(ng.decide(at(15, 0), 1, [])[0])

    def test_a_run_after_the_last_start_skips(self):
        self.assertTrue(ng.decide(at(22, 5), 1, [])[0])
        go, why = ng.decide(at(22, 5, 1), 1, [])
        self.assertFalse(go)
        self.assertIn("too late", why)

    def test_a_night_already_planned_today_is_not_started_twice(self):
        go, why = ng.decide(at(16, 17), 2, [1])
        self.assertFalse(go)
        self.assertIn("run 1", why)

    def test_the_run_itself_does_not_count(self):
        self.assertTrue(ng.decide(at(16, 17), 2, [2])[0])


class Clock(unittest.TestCase):
    def test_owed_only_inside_the_window_and_only_once(self):
        self.assertFalse(ng.owed(at(14, 59, 59), []))
        self.assertTrue(ng.owed(at(15, 0), []))
        self.assertTrue(ng.owed(at(22, 5), []))
        self.assertFalse(ng.owed(at(22, 5, 1), []))
        self.assertFalse(ng.owed(at(16, 0), [7]))

    def test_sleeps_by_hand(self):
        # 10:00 UTC: 5 h to 15:00, under the 5.5 h hop, so it wakes at 15:00.
        self.assertEqual(ng.sleep_for(at(10, 0), False), 5 * 3600)
        # 02:00 UTC: 13 h to 15:00, so one full hop of 5.5 h (19,800 s).
        self.assertEqual(ng.sleep_for(at(2, 0), False), 19800)
        # 15:00 UTC, tonight's run just started: the next night is tomorrow's.
        self.assertEqual(ng.sleep_for(at(15, 0), False), 19800)
        # 23:00 UTC: 16 h to tomorrow's 15:00, one hop.
        self.assertEqual(ng.sleep_for(at(23, 0), False), 19800)
        # 14:59 UTC: one minute.
        self.assertEqual(ng.sleep_for(at(14, 59), False), 60)
        # Tonight's run could not be started: try again in ten minutes.
        self.assertEqual(ng.sleep_for(at(16, 0), True), 600)

    def test_a_clock_chain_never_skips_a_night(self):
        # Hop by hop through two days from any start: each night's start is
        # reached exactly (a clock run wakes at 15:00, not after it).
        for start in (at(0, 0), at(9, 13), at(15, 0), at(22, 40), at(23, 59)):
            now, woke = start, []
            while now < at(15, 1, day=10):
                if ng.owed(now, [] if now.day not in woke else [1]):
                    woke.append(now.day)
                    self.assertEqual((now.hour, now.minute), (15, 0), start)
                now += datetime.timedelta(seconds=ng.sleep_for(now, False))
            self.assertIn(10, woke, start)
            self.assertIn(9, woke, start)


class TookNight(unittest.TestCase):
    def test_by_hand(self):
        # The kernel's night: its plan job succeeded (it fails when started too late).
        self.assertTrue(ng.took_night("kernel-nightly.yml", [{"name": "plan", "conclusion": "success"}]))
        self.assertFalse(ng.took_night("kernel-nightly.yml", [{"name": "plan", "conclusion": "failure"}]))
        # The app's: its journeys job exists and wasn't skipped (running, or finished either way).
        self.assertTrue(ng.took_night("nightly.yml", [{"name": "journeys", "conclusion": None}]))
        self.assertTrue(ng.took_night("nightly.yml", [{"name": "journeys", "conclusion": "failure"}]))
        self.assertFalse(ng.took_night("nightly.yml", [{"name": "journeys", "conclusion": "skipped"}]))
        self.assertFalse(ng.took_night("nightly.yml", [{"name": "gate", "conclusion": "success"}]))
        # Each workflow's rule only: a kernel-style plan job means nothing to the app's.
        self.assertFalse(ng.took_night("nightly.yml", [{"name": "plan", "conclusion": "success"}]))


class FuzzNight(unittest.TestCase):
    """The nightly fuzzers (fuzz.yml, kernel-fuzz.yml): cron alone started them
    12 to 13 hours late (10 and 11 Dec 2026) or not at all (12 Dec), so the
    clock starts them at 23:10 UTC (7:10am Perth), once a fuzzing night."""

    def test_the_fuzzing_window_by_hand(self):
        # A fuzzing night starts at 23:10 UTC and must start within 12 hours:
        # by 11:10 UTC the next day (7:10pm Perth). From 11:10:01 to 23:09:59
        # it is too early for the next one.
        for wf in ng.FUZZ:
            self.assertEqual(ng.window(at(23, 10), wf), (at(23, 10), at(11, 10, day=9)))
            self.assertEqual(ng.window(at(3, 0, day=9), wf), (at(23, 10), at(11, 10, day=9)))
            self.assertEqual(ng.window(at(11, 10, day=9), wf), (at(23, 10), at(11, 10, day=9)))
            self.assertEqual(ng.window(at(11, 10, 1, day=9), wf), (at(23, 10, day=9), at(11, 10, day=10)))
            self.assertEqual(ng.window(at(23, 9, 59), wf), (at(23, 10), at(11, 10, day=9)))
        # The random-testing nights keep theirs.
        self.assertEqual(ng.window(at(16, 0), "nightly.yml"), ng.window(at(16, 0)))

    def test_owed_only_inside_the_fuzzing_window_and_only_once(self):
        self.assertFalse(ng.owed(at(23, 9, 59), [], "fuzz.yml"))
        self.assertTrue(ng.owed(at(23, 10), [], "fuzz.yml"))
        self.assertTrue(ng.owed(at(11, 10, day=9), [], "kernel-fuzz.yml"))
        self.assertFalse(ng.owed(at(11, 10, 1, day=9), [], "kernel-fuzz.yml"))
        self.assertFalse(ng.owed(at(2, 0, day=9), [20], "fuzz.yml"))
        # 15:00 UTC is the random-testing night's, not the fuzzers'.
        self.assertFalse(ng.owed(at(15, 0), [], "fuzz.yml"))

    def test_decide_a_late_cron_run_after_the_clocks(self):
        # The cron run GitHub starts 12 h late finds the clock's run took the night.
        self.assertEqual(ng.decide(at(11, 0, day=9), 30, [20], "fuzz.yml"),
                         (False, "tonight's testing already started (run 20)"))
        self.assertTrue(ng.decide(at(11, 0, day=9), 30, [], "fuzz.yml")[0])
        self.assertFalse(ng.decide(at(12, 0, day=9), 30, [], "fuzz.yml")[0])
        self.assertFalse(ng.decide(at(16, 0), 30, [], "kernel-fuzz.yml")[0])

    def test_sleeps_by_hand_with_the_fuzzers(self):
        # 20:30 UTC: 2 h 40 min to 23:10 (the night's next start is 18.5 h away).
        self.assertEqual(ng.sleep_for(at(20, 30), False, fuzz=True), 2 * 3600 + 40 * 60)
        # 23:10 UTC, fuzzing just started: a full hop (tomorrow's 15:00 is 15 h 50 min away).
        self.assertEqual(ng.sleep_for(at(23, 10), False, fuzz=True), 19800)
        # 10:00 UTC: 15:00 comes first.
        self.assertEqual(ng.sleep_for(at(10, 0), False, fuzz=True), 5 * 3600)
        # Without the fuzzers, 20:30 sleeps a full hop past 23:10 (as before).
        self.assertEqual(ng.sleep_for(at(20, 30), False), 19800)
        # Round the clock on: hourly, so 22:40 wakes at 23:10.
        self.assertEqual(ng.sleep_for(at(22, 40), False, True, fuzz=True), 1800)

    def test_a_clock_chain_never_skips_a_night_or_a_fuzzing_night(self):
        # From any start, with the switch off and on: each night is reached at
        # 15:00 exactly and each fuzzing night at 23:10 exactly (a clock
        # started inside a window starts that one at once).
        for on in (False, True):
            for start in (at(0, 0), at(9, 13), at(15, 0), at(20, 30), at(22, 40), at(23, 10), at(23, 59)):
                now, nights, fuzz = start, [], []
                while now < at(23, 11, day=10):
                    if ng.owed(now, [1] if (now - datetime.timedelta(hours=15)).day in nights else []):
                        nights.append((now - datetime.timedelta(hours=15)).day)
                        if now != start:
                            self.assertEqual((now.hour, now.minute), (15, 0), (on, start))
                    key = (now - datetime.timedelta(hours=23, minutes=10)).day
                    if ng.owed(now, [1] if key in fuzz else [], "fuzz.yml"):
                        fuzz.append(key)
                        if now != start:
                            self.assertEqual((now.hour, now.minute), (23, 10), (on, start))
                    now += datetime.timedelta(seconds=ng.sleep_for(now, False, on, fuzz=True))
                self.assertIn(9, nights, (on, start))
                self.assertIn(10, nights, (on, start))
                self.assertIn(9, fuzz, (on, start))
                self.assertIn(10, fuzz, (on, start))

    def test_took_night_by_hand(self):
        # fuzz.yml: its project job exists and wasn't skipped (the gate let it through).
        self.assertTrue(ng.took_night("fuzz.yml", [{"name": "idle", "conclusion": "success"}, {"name": "project", "conclusion": None}]))
        self.assertTrue(ng.took_night("fuzz.yml", [{"name": "project", "conclusion": "failure"}]))
        self.assertFalse(ng.took_night("fuzz.yml", [{"name": "project", "conclusion": "skipped"}]))
        self.assertFalse(ng.took_night("fuzz.yml", [{"name": "idle", "conclusion": "success"}]))
        # kernel-fuzz.yml: its plan job exists and wasn't skipped (it ran, whatever its result).
        self.assertTrue(ng.took_night("kernel-fuzz.yml", [{"name": "plan", "conclusion": "failure"}]))
        self.assertFalse(ng.took_night("kernel-fuzz.yml", [{"name": "plan", "conclusion": "skipped"}]))
        self.assertFalse(ng.took_night("kernel-fuzz.yml", [{"name": "project", "conclusion": "success"}]))


class FuzzWorkflows(unittest.TestCase):
    """fuzz.yml and kernel-fuzz.yml as the clock and the gate expect them."""

    def blocks(self, name):
        import re
        with open(os.path.join(os.path.dirname(HERE), "workflows", name)) as f:
            text = f.read()
        found = re.split(r"^  ([A-Za-z0-9_-]+):\n", text.split("\njobs:\n", 1)[1], flags=re.M)
        return text, dict(zip(found[1::2], found[2::2]))

    def test_each_fuzzer_takes_a_night_by_its_title_and_gated_job(self):
        for name, (title, first) in ng.FUZZ.items():
            with self.subTest(workflow=name):
                text, jobs = self.blocks(name)
                head = text.split("\njobs:\n")[0]
                # The clock's runs (`night`) and the cron's are titled, grouped and gated as one night.
                self.assertIn(f"run-name: ${{{{ (github.event_name == 'schedule' || inputs.night) && '{title}' ||", head)
                self.assertIn("      night:\n", head)
                self.assertIn("(github.event_name == 'schedule' || inputs.night) && 'nightly'", head)
                idle = jobs["idle"]
                self.assertIn("      go: ${{ steps.gate.outputs.go }}", idle)
                self.assertIn(f"python3 .github/scripts/nightly_gate.py gate {name}\n", idle)
                self.assertIn("NIGHT: ${{ (github.event_name == 'schedule' || inputs.night) && 'true' || 'false' }}", idle)
                # The gate comes before the wait for idle CI, which only a run that goes waits for.
                self.assertLess(idle.index("id: gate"), idle.index("wait-idle"))
                self.assertIn("      - if: steps.gate.outputs.go == 'true'\n", idle)
                # Every job that needs idle directly goes only through the gate; the gated job the clock reads exists.
                direct = [j for j, b in jobs.items() if "    needs: idle\n" in b]
                self.assertIn(first, direct)
                for j in direct:
                    self.assertRegex(jobs[j], r"(?m)^    if: needs\.idle\.outputs\.go == 'true'", j)
        # fuzz.yml's collect (always()) skips a night the gate skipped.
        _, jobs = self.blocks("fuzz.yml")
        self.assertIn("    if: always() && needs.idle.outputs.go != 'false'\n", jobs["collect"])
        self.assertIn("needs: [idle,", jobs["collect"])
        # kernel-fuzz.yml's collect needs plan's success, and a clock night fuzzes main.
        text, jobs = self.blocks("kernel-fuzz.yml")
        self.assertIn("needs.plan.result == 'success'", jobs["collect"])
        self.assertIn("REF: ${{ (github.event_name == 'schedule' || inputs.night) && 'main' || inputs.ref }}", text)


class RoundTheClock(unittest.TestCase):
    """The daytime runs between nights (Ben, 2026-11-09)."""

    def test_the_daytime_window_by_hand(self):
        # The night's jobs stop at 22:35 UTC (6:35am Perth): the daytime
        # starts then. Its runs stop at 14:50 UTC, ten minutes before the
        # night's 15:00 start, and a run needs 30 minutes, so the last start
        # is 14:20 UTC.
        self.assertFalse(ng.day_open(at(22, 34, 59))[0])
        self.assertIn("night's hours", ng.day_open(at(22, 34, 59))[1])
        self.assertTrue(ng.day_open(at(22, 35))[0])
        self.assertTrue(ng.day_open(at(3, 0))[0])
        self.assertTrue(ng.day_open(at(14, 20))[0])
        self.assertFalse(ng.day_open(at(14, 20, 1))[0])
        self.assertIn("too late", ng.day_open(at(14, 20, 1))[1])
        for night in (at(14, 50), at(15, 0), at(18, 0), at(22, 5)):
            self.assertFalse(ng.day_open(night)[0], night)

    def test_the_cut_off_by_hand(self):
        # 03:00 UTC: today's 14:50. 23:00 UTC: tomorrow's.
        self.assertEqual(ng.day_end(at(3, 0)), at(14, 50))
        self.assertEqual(ng.day_end(at(23, 0)), at(14, 50, day=9))
        self.assertEqual(ng.day_end(at(14, 50)), at(14, 50, day=9))

    def test_the_last_start_at_0_9_and_1_1_of_the_half_hour(self):
        # 1.1 x 30 min = 33 min left (14:17): starts. 0.9 x 30 = 27 min left (14:23): doesn't.
        self.assertTrue(ng.day_open(at(14, 17))[0])
        self.assertFalse(ng.day_open(at(14, 23))[0])

    def test_daytime_and_night_never_overlap(self):
        # Every minute of two days: a daytime run may start only outside the
        # night's start window and outside its jobs' hours (15:00 to 22:35
        # UTC), and its cut-off is always before the next night starts.
        t = at(0, 0)
        while t < at(0, 0, day=10):
            if ng.day_open(t)[0]:
                self.assertFalse(ng.owed(t, []), t)
                self.assertFalse((15, 0) <= (t.hour, t.minute) < (22, 35), t)
                start, _ = ng.window(t)
                if t >= start:
                    start += datetime.timedelta(days=1)
                self.assertLessEqual(ng.day_end(t), start - datetime.timedelta(minutes=10), t)
                self.assertGreaterEqual((ng.day_end(t) - t).total_seconds(), ng.MIN_LEFT, t)
            t += datetime.timedelta(minutes=1)

    def test_the_switch_by_hand(self):
        self.assertTrue(ng.switch_on("on\n"))
        self.assertTrue(ng.switch_on("ON"))
        self.assertFalse(ng.switch_on("off\n"))
        self.assertFalse(ng.switch_on(""))
        self.assertFalse(ng.switch_on(None))
        self.assertFalse(ng.switch_on("onward"))

    def test_a_switch_with_its_own_end(self):
        # Ben, 14 Dec: on until his usage resets, Wed 16 Dec 3pm Perth = 07:00 UTC.
        end = datetime.datetime(2026, 12, 16, 7, 0, tzinfo=UTC)
        text = "on until 2026-12-16T07:00Z\n"
        self.assertEqual(ng.switch_until(text), (True, end))
        self.assertEqual(ng.switch_until("On UNTIL 2026-12-16T15:00+08:00"), (True, end))
        self.assertTrue(ng.switch_on(text, end - datetime.timedelta(seconds=1)))
        self.assertFalse(ng.switch_on(text, end))
        self.assertFalse(ng.switch_on(text, end + datetime.timedelta(days=3)))
        # Without an end it is as before, at any time.
        self.assertEqual(ng.switch_until("on"), (True, None))
        self.assertTrue(ng.switch_on("on", end + datetime.timedelta(days=999)))
        # Anything it can't read is off: no zone, a bad time, a missing or extra word, an end on `off`.
        for bad in ("on until 2026-12-16T07:00", "on until junk", "on until", "on later",
                    "on until 2026-12-16T07:00Z extra", "off until 2026-12-16T07:00Z", "onward until 2026-12-16T07:00Z"):
            self.assertEqual(ng.switch_until(bad), (False, None), bad)
            self.assertFalse(ng.switch_on(bad, end - datetime.timedelta(days=1)), bad)

    def test_the_switch_end_cuts_the_day_short(self):
        end = at(7, 0, day=16)
        # Before the end, the day ends there and not at 14:50.
        self.assertEqual(ng.day_end(at(3, 0, day=16), end), end)
        self.assertEqual(ng.day_end(at(3, 0, day=15), end), at(14, 50, day=15))
        self.assertEqual(ng.day_end(at(23, 0, day=15), end), end)
        self.assertEqual(ng.day_end(at(3, 0, day=16), None), at(14, 50, day=16))
        # A run needs 30 minutes before the end: 06:30 goes, 06:30:01 doesn't.
        self.assertTrue(ng.day_open(at(6, 30, day=16), end)[0])
        self.assertFalse(ng.day_open(at(6, 30, 1, day=16), end)[0])
        self.assertIn("too late", ng.day_open(at(6, 30, 1, day=16), end)[1])
        # Minute by minute over four days, an open day never lets a run's 30 minutes pass the end.
        t = at(0, 0, day=14)
        while t < at(0, 0, day=18):
            if ng.day_open(t, end)[0]:
                self.assertLessEqual(ng.day_end(t, end), end, t)
                self.assertGreaterEqual((ng.day_end(t, end) - t).total_seconds(), ng.MIN_LEFT, t)
                self.assertLess(t, end, t)
            t += datetime.timedelta(minutes=1)

    def test_sleeps_hourly_while_on(self):
        self.assertEqual(ng.sleep_for(at(2, 0), False, True), 3600)
        self.assertEqual(ng.sleep_for(at(14, 59), False, True), 60)
        self.assertEqual(ng.sleep_for(at(16, 0), True, True), 600)
        # Off: as before.
        self.assertEqual(ng.sleep_for(at(2, 0), False, False), 19800)

    def test_a_clock_chain_with_the_switch_on_still_never_skips_a_night(self):
        for start in (at(0, 0), at(9, 13), at(15, 0), at(22, 40), at(23, 59)):
            now, woke = start, []
            while now < at(15, 1, day=10):
                if ng.owed(now, [] if now.day not in woke else [1]):
                    woke.append(now.day)
                    self.assertEqual((now.hour, now.minute), (15, 0), start)
                step = ng.sleep_for(now, False, True)
                self.assertLessEqual(step, 3600)
                now += datetime.timedelta(seconds=step)
            self.assertIn(9, woke, start)
            self.assertIn(10, woke, start)


FAKE_GH = r"""#!/usr/bin/env bash
# Plays `gh` (`workflow run` prints the new run's address, not JSON, as the
# real one does: the clock crashed on it on 11-08 and 11-09): today's runs 10 (a night whose plan was skipped: too early),
# 11 (a night whose plan succeeded), 12 (a branch's run on main) and 13 (a
# night still waiting), 14 (a daytime run waiting) and 15 (a daytime run
# running), 17 (the app's night, journeys ran) and 18 (the app's night,
# skipped at the gate), 20 (the app's fuzzing night, project ran), 21 (the
# app's fuzzing night, skipped at the gate), 22 (the kernel's fuzzing night,
# plan ran), 23 (the app's fuzzing night still waiting) and 24 (the kernel's
# fuzzing of a branch by hand); $FAKE_RUNS picks which are listed. The switch file says
# $FAKE_SWITCH; its read fails when $FAKE_SWITCH_FAILS is set.
echo "$*" >>"$FAKE_LOG"
case "$*" in
  *"/contents/.github/scripts/round_the_clock.txt?ref=main"*) [ -n "$FAKE_SWITCH_FAILS" ] && exit 1; echo "$FAKE_SWITCH";;
  "workflow run"*) [ -n "$FAKE_DISPATCH_FAILS" ] && exit 1; echo "https://github.com/o/r/actions/runs/99"; exit 0;;
  *"/workflows/"*)
    runs=""
    for id in $FAKE_RUNS; do
      case $id in
        12) title="Kernel random testing on main"; status=completed;;
        13) title="Kernel random testing, nightly"; status=queued;;
        14) title="Kernel random testing, daytime"; status=queued;;
        16) title="Random testing, daytime"; status=queued;;
        17|18) title="Random testing, nightly"; status=completed;;
        20|21) title="Fuzzing, nightly"; status=completed;;
        22) title="Kernel fuzzing, nightly"; status=completed;;
        23) title="Fuzzing, nightly"; status=queued;;
        24) title="Kernel fuzzing on main"; status=completed;;
        15) title="Kernel random testing, daytime"; status=in_progress;;
        *) title="Kernel random testing, nightly"; status=completed;;
      esac
      runs="$runs${runs:+,}{\"id\":$id,\"display_title\":\"$title\",\"status\":\"$status\"}"
    done
    echo "{\"workflow_runs\":[$runs]}";;
  *"/runs/10/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":"success"},{"name":"plan","conclusion":"skipped"}]}';;
  *"/runs/11/jobs"*|*"/runs/12/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":"success"},{"name":"plan","conclusion":"success"}]}';;
  *"/runs/13/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":null}]}';;
  *"/runs/17/jobs"*) echo '{"jobs":[{"name":"gate","conclusion":"success"},{"name":"journeys","conclusion":"failure"}]}';;
  *"/runs/18/jobs"*) echo '{"jobs":[{"name":"gate","conclusion":"success"},{"name":"journeys","conclusion":"skipped"}]}';;
  *"/runs/20/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":"success"},{"name":"project","conclusion":"failure"}]}';;
  *"/runs/21/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":"success"},{"name":"project","conclusion":"skipped"}]}';;
  *"/runs/22/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":"success"},{"name":"plan","conclusion":"success"}]}';;
  *"/runs/23/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":null}]}';;
  *"/runs/24/jobs"*) echo '{"jobs":[{"name":"idle","conclusion":"success"},{"name":"plan","conclusion":"success"}]}';;
esac
"""


class WithFakeGh(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        d = self.dir.name
        os.makedirs(os.path.join(d, "bin"))
        with open(os.path.join(d, "bin", "gh"), "w") as f:
            f.write(FAKE_GH)
        os.chmod(os.path.join(d, "bin", "gh"), 0o755)
        self.log = os.path.join(d, "log")
        self.env = dict(os.environ, PATH=os.path.join(d, "bin") + os.pathsep + os.environ["PATH"], FAKE_LOG=self.log,
                        FAKE_RUNS="10 11 12", GITHUB_REPOSITORY="o/r")
        for k in ("FAKE_DISPATCH_FAILS", "FAKE_SWITCH", "FAKE_SWITCH_FAILS"):
            self.env.pop(k, None)
        self.old = os.environ.copy()

    def tearDown(self):
        os.environ.clear()
        os.environ.update(self.old)
        self.dir.cleanup()

    def use(self, **extra):
        os.environ.clear()
        os.environ.update(self.env, **extra)

    def calls(self):
        if not os.path.exists(self.log):
            return []
        with open(self.log) as f:
            return f.read().splitlines()

    def test_only_a_night_whose_plan_succeeded_counts_as_planned(self):
        self.use()
        nights = ng.nights_today("o/r", "kernel-nightly.yml", at(16, 17))
        self.assertEqual(nights, [(10, True, False), (11, True, True)])
        self.assertIn("repos/o/r/actions/workflows/kernel-nightly.yml/runs?created=%3E%3D2026-11-08T14:00:00Z", self.calls()[0])

    def test_a_branch_run_always_goes(self):
        out = os.path.join(self.dir.name, "out")
        env = dict(self.env, NIGHT="false", GITHUB_OUTPUT=out)
        p = subprocess.run([sys.executable, os.path.join(HERE, "nightly_gate.py"), "gate", "kernel-nightly.yml"], env=env,
                           capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        with open(out) as f:
            self.assertEqual(f.read(), "go=true\n")
        self.assertEqual(self.calls(), [])

    def run_clock(self, now, app=None, fuzz=(), **extra):
        self.use(**extra)
        slept = []
        code = ng.clock(["", "clock", "kernel-nightly.yml", "kernel-night-clock.yml"] + ([app] if app else []) + list(fuzz),
                        sleep=slept.append, clock_now=lambda: now)
        dispatched = [c for c in self.calls() if c.startswith("workflow run")]
        return code, slept, dispatched

    def test_the_clock_starts_tonight_then_the_next_clock(self):
        # Runs 10 (plan skipped) and 12 (a branch's) don't take the night.
        code, slept, dispatched = self.run_clock(at(15, 0), FAKE_RUNS="10 12")
        self.assertEqual(code, 0)
        self.assertEqual(dispatched, ["workflow run kernel-nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])
        self.assertEqual(slept, [19800])

    def test_the_clock_never_starts_a_second_night(self):
        for runs in ("11", "13"):  # planned, or still waiting
            os.path.exists(self.log) and os.remove(self.log)
            code, _, dispatched = self.run_clock(at(16, 0), FAKE_RUNS=runs)
            self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"], runs)

    def test_outside_the_window_the_clock_only_sleeps(self):
        code, slept, dispatched = self.run_clock(at(11, 0), FAKE_RUNS="")
        self.assertEqual(slept, [4 * 3600])
        self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"])

    def test_a_failed_start_is_tried_again_soon(self):
        code, slept, dispatched = self.run_clock(at(15, 0), FAKE_RUNS="", FAKE_DISPATCH_FAILS="1")
        # Tonight's start fails: sleep ten minutes (not until tomorrow); the
        # next clock run's start fails three times (30 s apart) and the run fails.
        self.assertEqual(slept, [600, 30, 30])
        self.assertEqual(code, 1)
        self.assertEqual(len(dispatched), 4)

    def test_switched_off_the_clock_queues_no_daytime_run(self):
        for extra in ({"FAKE_SWITCH": "off"}, {"FAKE_SWITCH": "on", "FAKE_SWITCH_FAILS": "1"}, {}):
            os.path.exists(self.log) and os.remove(self.log)
            code, slept, dispatched = self.run_clock(at(3, 0), FAKE_RUNS="", **extra)
            self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"], extra)
            self.assertEqual(slept, [19800], extra)

    def test_switched_on_the_clock_queues_the_next_daytime_run(self):
        # Nothing waiting, or one running (the new one waits behind it): queue one, wake within the hour.
        for runs in ("", "15", "10 11 12"):
            os.path.exists(self.log) and os.remove(self.log)
            code, slept, dispatched = self.run_clock(at(3, 0), FAKE_RUNS=runs, FAKE_SWITCH="on")
            self.assertEqual(code, 0)
            self.assertEqual(dispatched, ["workflow run kernel-nightly.yml --repo o/r --ref main -f day=true",
                                          "workflow run kernel-night-clock.yml --repo o/r --ref main"], runs)
            self.assertEqual(slept, [3600], runs)
        self.assertIn("api -H Accept: application/vnd.github.raw repos/o/r/contents/.github/scripts/round_the_clock.txt?ref=main", self.calls())

    def test_the_apps_daytime_runs_too(self):
        code, slept, dispatched = self.run_clock(at(3, 0), app="nightly.yml", FAKE_RUNS="", FAKE_SWITCH="on")
        self.assertEqual(dispatched, ["workflow run kernel-nightly.yml --repo o/r --ref main -f day=true",
                                      "workflow run nightly.yml --repo o/r --ref main -f day=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])
        # Each keeps its own one waiting: the kernel's waiting run doesn't hold up the app's, nor the other way round.
        for runs, queued in (("14", "nightly.yml"), ("16", "kernel-nightly.yml")):
            os.remove(self.log)
            code, slept, dispatched = self.run_clock(at(3, 0), app="nightly.yml", FAKE_RUNS=runs, FAKE_SWITCH="on")
            self.assertEqual(dispatched, [f"workflow run {queued} --repo o/r --ref main -f day=true",
                                          "workflow run kernel-night-clock.yml --repo o/r --ref main"], runs)
        # Switched off: neither.
        os.remove(self.log)
        code, slept, dispatched = self.run_clock(at(3, 0), app="nightly.yml", FAKE_RUNS="", FAKE_SWITCH="off")
        self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"])

    def test_the_clock_workflow_names_the_apps_testing(self):
        with open(os.path.join(os.path.dirname(HERE), "workflows", "kernel-night-clock.yml")) as f:
            self.assertIn("nightly_gate.py clock kernel-nightly.yml kernel-night-clock.yml nightly.yml", f.read())

    def test_daytime_monkey_seeds_by_hand(self):
        # nightly.yml's daytime seeds: 300,000,000 + 2 x minutes since 1970. At
        # 2026-11-09 03:00 UTC (1,794,193,200 s = 29,903,220 min) the first is
        # 300,000,000 + 59,806,440 = 359,806,440: above every night's seed
        # (2026MMDD0/1, at most 202,912,311) and below 2^31 - 1 = 2,147,483,647.
        t = int(at(3, 0, day=9).timestamp())
        self.assertEqual(t, 1794193200)
        # The formula is monkey_night.day_plan's now (issue #671), which nightly.yml's daytime monkey runs.
        first = monkey_night.day_plan(t)[0]
        self.assertEqual(first, 359806440)
        self.assertGreater(first, 202912311)
        # Still under 2^31 in 2500: about 300,000,000 + 2 x 279,000,000 minutes.
        far = int(datetime.datetime(2500, 1, 1, tzinfo=UTC).timestamp())
        self.assertLess(300000000 + 2 * (far // 60) + 3, 2**31 - 1)
        self.assertLess(monkey_night.day_plan(far)[0] + 3, 2**31 - 1)
        with open(os.path.join(os.path.dirname(HERE), "workflows", "nightly.yml")) as f:
            self.assertIn('plan=$(python3 ../../.github/scripts/monkey_night.py day "$OUT" "$(date -u +%s)" ../../.github/scripts/round_the_clock.txt)', f.read())

    def test_the_clock_queues_no_daytime_run_that_would_pass_the_switch_end(self):
        # End 07:00 on the test day: at 06:00 both daytime runs are queued, at 06:45 (15 minutes left) neither, and
        # past the end neither, with the clock still going.
        day = ["workflow run kernel-nightly.yml --repo o/r --ref main -f day=true",
               "workflow run nightly.yml --repo o/r --ref main -f day=true"]
        nxt = "workflow run kernel-night-clock.yml --repo o/r --ref main"
        for now, want in ((at(6, 0), day + [nxt]), (at(6, 45), [nxt]), (at(9, 0), [nxt])):
            code, slept, dispatched = self.run_clock(now, app="nightly.yml", FAKE_RUNS="",
                                                     FAKE_SWITCH="on until 2026-11-08T07:00Z")
            self.assertEqual((code, dispatched), (0, want), now)
            os.path.exists(self.log) and os.remove(self.log)

    def test_the_apps_night_is_found_by_its_own_title_and_journeys(self):
        self.use(FAKE_RUNS="10 11 17 18")
        self.assertEqual(ng.nights_today("o/r", "nightly.yml", at(16, 17)), [(17, True, True), (18, True, False)])

    def test_the_clock_starts_the_apps_night_too(self):
        code, slept, dispatched = self.run_clock(at(15, 0), app="nightly.yml", FAKE_RUNS="")
        self.assertEqual(dispatched, ["workflow run kernel-nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])
        self.assertEqual(slept, [19800])
        # The kernel's night taken (11) and the app's (17): neither again.
        os.remove(self.log)
        code, slept, dispatched = self.run_clock(at(16, 0), app="nightly.yml", FAKE_RUNS="11 17")
        self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"])
        # The app's only night so far skipped at its gate (18): it is still owed.
        os.remove(self.log)
        code, slept, dispatched = self.run_clock(at(16, 0), app="nightly.yml", FAKE_RUNS="11 18")
        self.assertEqual(dispatched, ["workflow run nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])

    def test_the_fuzzing_nights_are_found_by_their_own_titles(self):
        self.use(FAKE_RUNS="10 11 17 20 21 22 23 24")
        self.assertEqual(ng.nights_today("o/r", "fuzz.yml", at(2, 0, day=9)), [(20, True, True), (21, True, False), (23, False, False)])
        # Listed from an hour before the fuzzing night's start: 22:10 UTC on the 8th.
        self.assertIn("repos/o/r/actions/workflows/fuzz.yml/runs?created=%3E%3D2026-11-08T22:10:00Z", self.calls()[0])
        os.remove(self.log)
        self.assertEqual(ng.nights_today("o/r", "kernel-fuzz.yml", at(23, 30)), [(22, True, True)])
        self.assertIn("repos/o/r/actions/workflows/kernel-fuzz.yml/runs?created=%3E%3D2026-11-08T22:10:00Z", self.calls()[0])

    def test_the_clock_starts_the_fuzzers_at_23_10(self):
        fuzz = ("fuzz.yml", "kernel-fuzz.yml")
        code, slept, dispatched = self.run_clock(at(23, 10), app="nightly.yml", fuzz=fuzz, FAKE_RUNS="")
        self.assertEqual(code, 0)
        self.assertEqual(dispatched, ["workflow run fuzz.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-fuzz.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])
        self.assertEqual(slept, [19800])
        # Taken (20 ran, 22 ran; or 23 still waiting): neither again. 21 skipped
        # at its gate and 24 is a branch's: the night is still owed.
        for runs, owed in (("20 22", []), ("23 22", []), ("21 24", list(fuzz))):
            os.remove(self.log)
            code, slept, dispatched = self.run_clock(at(2, 0, day=9), app="nightly.yml", fuzz=fuzz, FAKE_RUNS=runs)
            self.assertEqual(dispatched, [f"workflow run {w} --repo o/r --ref main -f night=true" for w in owed]
                             + ["workflow run kernel-night-clock.yml --repo o/r --ref main"], runs)
        # At 15:00 the fuzzers are not due; the nights are.
        os.remove(self.log)
        code, slept, dispatched = self.run_clock(at(15, 0), app="nightly.yml", fuzz=fuzz, FAKE_RUNS="")
        self.assertEqual(dispatched, ["workflow run kernel-nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])
        # 15:00 to 23:10 is 8 h 10 min: one full hop.
        self.assertEqual(slept, [19800])

    def test_a_fuzzing_run_by_hand_always_goes_and_a_night_gates(self):
        out = os.path.join(self.dir.name, "out")
        for wf in ng.FUZZ:
            for night, runs, go in (("false", "20 22", "true"), ("true", "20 22", "false"), ("true", "21 24", None)):
                os.path.exists(out) and os.remove(out)
                env = dict(self.env, NIGHT=night, GITHUB_OUTPUT=out, FAKE_RUNS=runs, GITHUB_RUN_ID="30")
                p = subprocess.run([sys.executable, os.path.join(HERE, "nightly_gate.py"), "gate", wf], env=env,
                                   capture_output=True, text=True)
                self.assertEqual(p.returncode, 0, p.stderr)
                with open(out) as f:
                    got = f.read()
                if go is None:  # nothing took it: goes or not by the hour only
                    self.assertIn(got, ("go=true\n", "go=false\n"))
                    self.assertNotIn("already started", p.stdout)
                else:
                    self.assertEqual(got, f"go={go}\n", (wf, night, runs, p.stdout))

    def test_a_fuzzing_night_gates_in_its_own_window(self):
        # 02:00 UTC is outside the random-testing night (15:00 to 22:05) but
        # inside the fuzzing night (23:10 to 11:10): a fuzzer's night goes.
        out = os.path.join(self.dir.name, "out")
        for wf in ng.FUZZ:
            for now, runs, go in ((at(2, 0, day=9), "21 24", "true"), (at(2, 0, day=9), "20 22", "false"),
                                  (at(16, 0), "", "false"), (at(23, 10), "", "true")):
                os.path.exists(out) and os.remove(out)
                self.use(NIGHT="true", GITHUB_OUTPUT=out, FAKE_RUNS=runs, GITHUB_RUN_ID="30")
                self.assertEqual(ng.gate(["", "gate", wf], clock_now=lambda: now), 0)
                with open(out) as f:
                    self.assertEqual(f.read(), f"go={go}\n", (wf, now, runs))

    def test_outside_every_window_the_clock_lists_no_runs(self):
        # 12:00 UTC: neither night nor fuzzing night is open, so no run lists
        # are fetched (each is an API call, and a run's jobs one more each).
        code, slept, dispatched = self.run_clock(at(12, 0), app="nightly.yml", fuzz=("fuzz.yml", "kernel-fuzz.yml"), FAKE_RUNS="10 11 20 22")
        self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"])
        self.assertEqual([c for c in self.calls() if "/runs" in c], [])
        self.assertEqual(slept, [3 * 3600])

    def test_the_clock_workflow_names_the_fuzzers(self):
        with open(os.path.join(os.path.dirname(HERE), "workflows", "kernel-night-clock.yml")) as f:
            self.assertIn("nightly_gate.py clock kernel-nightly.yml kernel-night-clock.yml nightly.yml fuzz.yml kernel-fuzz.yml", f.read())

    def test_one_waiting_daytime_run_is_enough(self):
        code, slept, dispatched = self.run_clock(at(3, 0), FAKE_RUNS="14 15", FAKE_SWITCH="on")
        self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"])

    def test_no_daytime_run_in_the_nights_hours(self):
        # 18:00 UTC with tonight running: switched on, but it is the night's.
        code, slept, dispatched = self.run_clock(at(18, 0), FAKE_RUNS="11", FAKE_SWITCH="on")
        self.assertEqual(dispatched, ["workflow run kernel-night-clock.yml --repo o/r --ref main"])
        self.assertEqual(slept, [3600])
        # 15:00 UTC: the night starts, and no daytime run beside it.
        os.remove(self.log)
        code, slept, dispatched = self.run_clock(at(15, 0), FAKE_RUNS="", FAKE_SWITCH="on")
        self.assertEqual(dispatched, ["workflow run kernel-nightly.yml --repo o/r --ref main -f night=true",
                                      "workflow run kernel-night-clock.yml --repo o/r --ref main"])

    def gate_day(self, **extra):
        out = os.path.join(self.dir.name, "out")
        env = dict(self.env, NIGHT="false", DAY="true", GITHUB_OUTPUT=out, **extra)
        p = subprocess.run([sys.executable, os.path.join(HERE, "nightly_gate.py"), "gate", "kernel-nightly.yml"], env=env,
                           capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        with open(out) as f:
            return f.read(), p.stdout

    def test_a_daytime_run_skips_once_switched_off(self):
        for extra in ({"FAKE_SWITCH": "off"}, {"FAKE_SWITCH": "on", "FAKE_SWITCH_FAILS": "1"}):
            os.path.exists(os.path.join(self.dir.name, "out")) and os.remove(os.path.join(self.dir.name, "out"))
            got, said = self.gate_day(**extra)
            self.assertEqual(got, "go=false\n", extra)
            self.assertIn("switched off", said, extra)

    def test_a_daytime_run_switched_on_follows_the_window(self):
        got, said = self.gate_day(FAKE_SWITCH="on")
        self.assertEqual(got, f"go={'true' if ng.day_open(datetime.datetime.now(UTC))[0] else 'false'}\n", said)


    def test_a_daytime_run_stops_at_the_switch_end(self):
        now = datetime.datetime.now(UTC)
        past = (now - datetime.timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%MZ")
        got, said = self.gate_day(FAKE_SWITCH=f"on until {past}")
        self.assertEqual(got, "go=false\n", said)
        self.assertIn("switched off", said)
        os.remove(os.path.join(self.dir.name, "out"))
        ahead = now + datetime.timedelta(days=2)
        got, said = self.gate_day(FAKE_SWITCH=f"on until {ahead:%Y-%m-%dT%H:%MZ}")
        self.assertEqual(got, f"go={'true' if ng.day_open(datetime.datetime.now(UTC))[0] else 'false'}\n", said)


if __name__ == "__main__":
    unittest.main()
