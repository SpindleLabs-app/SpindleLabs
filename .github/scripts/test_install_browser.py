"""Tests for install-browser.sh:
python3 -m unittest discover -s .github/scripts

The script runs for real against a copy of an Ubuntu 24.04 runner's apt files
(APT_DIR), with fake `sudo` (runs the command as is), `npx` (follows a plan:
one line per call, an exit code or `sleep N`) and `dpkg` first on PATH."""

import os
import subprocess
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "install-browser.sh")

# /etc/apt/apt-mirrors.txt on GitHub's ubuntu-24.04 image: the Azure mirror first.
MIRRORS = "http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\nhttp://archive.ubuntu.com/ubuntu/\tpriority:2\nhttp://security.ubuntu.com/ubuntu/\tpriority:3\n"
# The same file on the image GitHub moved to around 2026-11-18: an EC2 regional mirror first.
EC2_MIRRORS = MIRRORS.replace("azure.archive.ubuntu.com", "us-east-2.ec2.archive.ubuntu.com")
# Its sources point at that list, so a sed over sources.list alone changes nothing.
SOURCES = "Types: deb\nURIs: mirror+file:/etc/apt/apt-mirrors.txt\nSuites: noble noble-updates noble-backports\nComponents: main universe restricted multiverse\n"
# An older image (ubuntu-22.04) named the mirror here instead.
OLD_SOURCES_LIST = "deb http://azure.archive.ubuntu.com/ubuntu/ jammy main restricted\n"
# The ubuntu-26.04 image 20261207.23 (2026-12-10): no ubuntu.sources, no mirror list, an empty sources.list, only
# Microsoft's own source.
MICROSOFT_LIST = "deb [arch=amd64,armhf,arm64] https://packages.microsoft.com/ubuntu/26.04/prod resolute main\n"
OS_RELEASE_2604 = 'PRETTY_NAME="Ubuntu 26.04 LTS"\nNAME="Ubuntu"\nVERSION_ID="26.04"\nVERSION_CODENAME=resolute\nID=ubuntu\nUBUNTU_CODENAME=resolute\n'


def fake(bin_dir, name, body):
    path = os.path.join(bin_dir, name)
    with open(path, "w") as f:
        f.write("#!/usr/bin/env bash\n" + body)
    os.chmod(path, 0o755)


class InstallBrowser(unittest.TestCase):
    def run_script(self, plan, env=None, browser="firefox", mirrors=MIRRORS, old_sources=OLD_SOURCES_LIST, sources=SOURCES,
                   extra_lists=None, os_release=OS_RELEASE_2604, keyring=True):
        """Runs the script with `npx` following `plan` (one entry per call: an exit code, or "sleep N" which
        sleeps N seconds then exits 0 if not killed first). `mirrors` or `sources` None leaves that file out;
        `extra_lists` adds files to sources.list.d. Returns (exit code, stderr, apt dir contents, npx calls)."""
        with tempfile.TemporaryDirectory() as d:
            bins, apt = os.path.join(d, "bin"), os.path.join(d, "apt")
            os.makedirs(bins)
            os.makedirs(os.path.join(apt, "apt.conf.d"))
            os.makedirs(os.path.join(apt, "sources.list.d"))
            if mirrors is not None:
                with open(os.path.join(apt, "apt-mirrors.txt"), "w") as f:
                    f.write(mirrors)
            if sources is not None:
                with open(os.path.join(apt, "sources.list.d", "ubuntu.sources"), "w") as f:
                    f.write(sources)
            for name, text in (extra_lists or {}).items():
                with open(os.path.join(apt, "sources.list.d", name), "w") as f:
                    f.write(text)
            self.os_release = os.path.join(d, "os-release")
            with open(self.os_release, "w") as f:
                f.write(os_release)
            self.keyring = os.path.join(d, "ubuntu-archive-keyring.gpg")
            if keyring:
                with open(self.keyring, "wb") as f:
                    f.write(b"key")
            with open(os.path.join(apt, "sources.list"), "w") as f:
                f.write(old_sources)
            plan_file, log = os.path.join(d, "plan"), os.path.join(d, "npx.log")
            with open(plan_file, "w") as f:
                f.write("\n".join(plan) + "\n")
            fake(bins, "sudo", 'exec "$@"\n')
            # A probe that resolves only the host named in PROBE_OK (a stand-in for `getent hosts`).
            fake(bins, "probe", 'test "$1" = "$PROBE_OK"\n')
            fake(bins, "dpkg", f'echo "dpkg $*" >> "{log}"\n')
            fake(
                bins,
                "npx",
                f'echo "npx $*" >> "{log}"\n'
                f'if [ -f "{apt}/apt.conf.d/81-cache" ]; then cat "{apt}/apt.conf.d/81-cache" >> "{log}"; fi\n'
                # Any source still naming packages.microsoft.com when apt runs shows in the calls (see the 403 tests).
                f'grep -lE "^[^#]*packages\\.microsoft\\.com" "{apt}/sources.list" "{apt}"/sources.list.d/*.list "{apt}"/sources.list.d/*.sources 2>/dev/null | sed "s#^#still listed: #" >> "{log}"\n'
                f'step=$(head -n 1 "{plan_file}"); tail -n +2 "{plan_file}" > "{plan_file}.next"; mv "{plan_file}.next" "{plan_file}"\n'
                'case "$step" in sleep\\ *) sleep "${step#sleep }"; exit 0;; "") exit 99;; *) exit "$step";; esac\n',
            )
            self.apt_cache = os.path.join(d, "apt-cache")
            self.cache_listing = None
            run_env = {**os.environ, "PATH": bins + os.pathsep + os.environ["PATH"], "APT_DIR": apt, "RETRY_SLEEP": "0", "MIRROR_PROBE": "true",
                       "OS_RELEASE": self.os_release, "UBUNTU_KEYRING": self.keyring}
            run_env.update({k: v.replace("{cache}", self.apt_cache) for k, v in (env or {}).items()})
            started = time.monotonic()
            p = subprocess.run([SCRIPT, browser], env=run_env, capture_output=True, text=True, timeout=120)
            self.elapsed = time.monotonic() - started
            if os.path.isdir(self.apt_cache):
                self.cache_listing = sorted(os.listdir(self.apt_cache))
            files = {}
            for root, _, names in os.walk(apt):
                for n in names:
                    with open(os.path.join(root, n)) as f:
                        files[os.path.relpath(os.path.join(root, n), apt)] = f.read()
            calls = []
            if os.path.exists(log):
                with open(log) as f:
                    calls = f.read().splitlines()
            return p.returncode, p.stderr, files, calls

    def test_a_healthy_run_installs_the_packages_then_the_browser_in_one_try(self):
        code, err, files, calls = self.run_script(["0", "0"])
        self.assertEqual(code, 0, err)
        self.assertEqual(calls, ["npx playwright install-deps firefox", "npx playwright install firefox"])
        # apt's retry and stall settings are written before anything runs.
        self.assertEqual(files["apt.conf.d/80-retries"], 'Acquire::Retries "3";\nAcquire::http::Timeout "30";\nDPkg::Lock::Timeout "120";\n')
        # The first try keeps the runner's own mirror.
        self.assertEqual(files["apt-mirrors.txt"], MIRRORS)
        self.assertEqual(files["sources.list"], OLD_SOURCES_LIST)
        self.assertEqual(err, "")

    def test_after_a_failed_try_the_mirror_list_leads_with_archive_ubuntu_com(self):
        # Try 1's packages fail; try 2 installs both. The 2026-10-26 run: the old script changed sources.list only, so
        # a 24.04 runner (whose sources point at apt-mirrors.txt) kept downloading from the slow Azure mirror.
        code, err, files, calls = self.run_script(["1", "0", "0"])
        self.assertEqual(code, 0, err)
        self.assertIn("install-browser: try 1 of 3 failed", err)
        self.assertEqual(calls, ["npx playwright install-deps firefox", "dpkg --configure -a", "npx playwright install-deps firefox", "npx playwright install firefox"])
        self.assertNotIn("azure", files["apt-mirrors.txt"])
        self.assertTrue(files["apt-mirrors.txt"].startswith("http://archive.ubuntu.com/ubuntu/\tpriority:1\n"), files["apt-mirrors.txt"])
        self.assertEqual(files["apt-mirrors.txt"].count("\n"), 3, "the list keeps its three lines (archive.ubuntu.com now twice)")
        self.assertEqual(files["sources.list"], "deb http://archive.ubuntu.com/ubuntu/ jammy main restricted\n")
        self.assertEqual(files["sources.list.d/ubuntu.sources"], SOURCES, "the sources file names no mirror, so it is unchanged")

    def test_a_browser_download_that_fails_is_tried_again_after_the_packages(self):
        code, err, files, calls = self.run_script(["0", "1", "0", "0"])
        self.assertEqual(code, 0, err)
        self.assertEqual(calls[:2], ["npx playwright install-deps firefox", "npx playwright install firefox"])
        self.assertEqual(calls[-2:], ["npx playwright install-deps firefox", "npx playwright install firefox"])

    def test_with_no_mirror_resolving_only_the_browser_is_installed(self):
        code, err, files, calls = self.run_script(["0"], env={"MIRROR_PROBE": "false"})
        self.assertEqual(code, 0, err)
        self.assertEqual(calls, ["npx playwright install firefox"])      # no install-deps, no waiting
        self.assertIn("no Ubuntu mirror resolves", err)
        self.assertLess(self.elapsed, 5)

    def test_with_only_the_fallback_mirror_resolving_apt_is_pointed_at_it_and_the_packages_install(self):
        code, err, files, calls = self.run_script(["0", "0"], env={"MIRROR_PROBE": "probe", "PROBE_OK": "mirrors.edge.kernel.org"})
        self.assertEqual(code, 0, err)
        self.assertEqual(calls, ["npx playwright install-deps firefox", "npx playwright install firefox"])
        self.assertEqual(files["apt-mirrors.txt"], "http://mirrors.edge.kernel.org/ubuntu/\tpriority:1\n")
        self.assertIn("using mirrors.edge.kernel.org", err)

    def test_with_the_ubuntu_hosts_resolving_the_mirror_list_is_left_alone(self):
        code, err, files, calls = self.run_script(["0", "0"], env={"MIRROR_PROBE": "probe", "PROBE_OK": "archive.ubuntu.com"})
        self.assertEqual(code, 0, err)
        self.assertEqual(files["apt-mirrors.txt"], MIRRORS)

    def test_with_no_mirror_resolving_a_browser_that_never_downloads_still_fails(self):
        code, err, files, calls = self.run_script(["1", "1", "1"], env={"MIRROR_PROBE": "false"})
        self.assertEqual(code, 1)
        self.assertEqual(calls, ["npx playwright install firefox"] * 3)

    def test_three_failed_tries_fail_the_script(self):
        code, err, files, calls = self.run_script(["1", "1", "1"])
        self.assertEqual(code, 1)
        self.assertIn("try 3 of 3 failed", err)
        self.assertEqual(len([c for c in calls if c.startswith("npx")]), 3)
        self.assertEqual(len([c for c in calls if c.startswith("dpkg")]), 2, "a killed install is repaired before each later try")

    def test_the_package_limit_cuts_a_try_at_1_1x_and_not_at_0_9x(self):
        # PACKAGE_SECONDS = 2: a 1.8 s install (0.9×) finishes; a 2.2 s one (1.1×) is killed and the try fails.
        code, err, _, calls = self.run_script(["sleep 1.8", "0"], env={"PACKAGE_SECONDS": "2"})
        self.assertEqual(code, 0, err)
        self.assertEqual(len(calls), 2)
        code, err, _, calls = self.run_script(["sleep 2.2", "0", "0"], env={"PACKAGE_SECONDS": "2"})
        self.assertEqual(code, 0, err)
        self.assertIn("try 1 of 3 failed", err)
        self.assertEqual(len([c for c in calls if "install-deps" in c]), 2)

    def test_the_total_budget_ends_the_script_whatever_the_try(self):
        # Hand-worked: TOTAL_SECONDS = 3 with installs that would take 10 s each. Try 1 gets min(420, 3) = 3 s and is
        # killed; the time is up, so no second try starts. Done in well under the 30 s three full tries would take.
        code, err, _, calls = self.run_script(["sleep 10", "sleep 10", "sleep 10"], env={"TOTAL_SECONDS": "3"})
        self.assertEqual(code, 1)
        self.assertIn("try 1 of 3 failed", err)
        self.assertIn("out of time", err)
        self.assertEqual(len([c for c in calls if c.startswith("npx")]), 1)
        self.assertLess(self.elapsed, 20)

    def test_after_a_failed_try_an_ec2_mirror_is_switched_to_archive_ubuntu_com(self):
        # 2026-11-18, #823's phone job: the image's list now leads with us-east-2.ec2.archive.ubuntu.com, which took
        # 5 to 60 s a package. The old switch only knew Azure's name, so tries 2 and 3 stayed on the slow mirror.
        old_ec2 = "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu/ noble main\n"
        code, err, files, calls = self.run_script(["1", "0", "0"], mirrors=EC2_MIRRORS, old_sources=old_ec2)
        self.assertEqual(code, 0, err)
        self.assertNotIn("ec2", files["apt-mirrors.txt"])
        self.assertTrue(files["apt-mirrors.txt"].startswith("http://archive.ubuntu.com/ubuntu/\tpriority:1\n"), files["apt-mirrors.txt"])
        self.assertIn("http://security.ubuntu.com/ubuntu/\tpriority:3\n", files["apt-mirrors.txt"], "security.ubuntu.com is not a regional mirror")
        self.assertEqual(files["sources.list"], "deb http://archive.ubuntu.com/ubuntu/ noble main\n")

    def test_try_3_moves_to_the_fallback_mirror_when_it_resolves(self):
        # Tries 1 and 2 fail (the runner's mirror, then archive.ubuntu.com); try 3 runs on mirrors.edge.kernel.org.
        old_ec2 = "deb http://us-east-2.ec2.archive.ubuntu.com/ubuntu/ noble main\n"
        code, err, files, calls = self.run_script(["1", "1", "0", "0"], mirrors=EC2_MIRRORS, old_sources=old_ec2)
        self.assertEqual(code, 0, err)
        self.assertIn("try 3 uses mirrors.edge.kernel.org", err)
        self.assertEqual(files["apt-mirrors.txt"], "http://mirrors.edge.kernel.org/ubuntu/\tpriority:1\n")
        self.assertEqual(files["sources.list"], "deb http://mirrors.edge.kernel.org/ubuntu/ noble main\n")
        self.assertEqual(len([c for c in calls if "install-deps" in c]), 3)

    def test_try_3_stays_on_archive_ubuntu_com_when_the_fallback_does_not_resolve(self):
        code, err, files, calls = self.run_script(["1", "1", "0", "0"], env={"MIRROR_PROBE": "probe", "PROBE_OK": "archive.ubuntu.com"})
        self.assertEqual(code, 0, err)
        self.assertNotIn("try 3 uses", err)
        self.assertTrue(files["apt-mirrors.txt"].startswith("http://archive.ubuntu.com/ubuntu/\tpriority:1\n"), files["apt-mirrors.txt"])

    def test_with_apt_cache_set_apt_keeps_its_packages_there(self):
        code, err, files, calls = self.run_script(["0", "0"], env={"APT_CACHE": "{cache}"})
        self.assertEqual(code, 0, err)
        # apt sees the setting while the packages install (and while the browser downloads, which ignores it) ...
        setting = 'Dir::Cache::Archives "%s/";' % self.apt_cache
        self.assertEqual(calls, ["npx playwright install-deps firefox", setting, "npx playwright install firefox", setting])
        # ... and it is gone afterwards, so a later apt-get in the job doesn't write root-only files into the cache.
        self.assertNotIn("apt.conf.d/81-cache", files)
        self.assertEqual(self.cache_listing, ["partial"], "apt needs partial/ to download into")

    def test_without_apt_cache_apt_keeps_its_own_folder(self):
        code, err, files, calls = self.run_script(["0", "0"])
        self.assertEqual(code, 0, err)
        self.assertNotIn("apt.conf.d/81-cache", files)
        self.assertIsNone(self.cache_listing)


    # 2026-12-10: the ubuntu-26.04 image 20261207.23 had only Microsoft's source, so apt found none of the browser's
    # packages ("Unable to locate package fonts-unifont", "libsecret-1-0 is not available") and all three tries failed.
    def no_ubuntu_source(self, plan, **kw):
        return self.run_script(plan, mirrors=None, sources=None, old_sources="", extra_lists={"microsoft-prod.list": MICROSOFT_LIST}, **kw)

    def test_an_image_with_no_ubuntu_source_gets_archive_ubuntu_com_for_its_own_release(self):
        code, err, files, calls = self.no_ubuntu_source(["0", "0"])
        self.assertEqual(code, 0, err)
        self.assertIn("apt has no Ubuntu source; adding archive.ubuntu.com for resolute", err)
        # Hand-written: the deb822 file apt needs for 26.04, the release's own suites on archive.ubuntu.com and its
        # security suite on security.ubuntu.com, both checked against Ubuntu's archive key.
        key = self.keyring
        self.assertEqual(files["sources.list.d/ubuntu-archive.sources"],
                         "Types: deb\nURIs: http://archive.ubuntu.com/ubuntu/\nSuites: resolute resolute-updates resolute-backports\n"
                         "Components: main universe restricted multiverse\nSigned-By: " + key + "\n\n"
                         "Types: deb\nURIs: http://security.ubuntu.com/ubuntu/\nSuites: resolute-security\n"
                         "Components: main universe restricted multiverse\nSigned-By: " + key + "\n")
        self.assertNotIn("sources.list.d/microsoft-prod.list", files, "Microsoft's source is taken out (see the 403 tests)")
        self.assertEqual(calls, ["npx playwright install-deps firefox", "npx playwright install firefox"])

    def test_without_the_archive_keyring_the_added_source_is_left_to_apts_trusted_keys(self):
        code, err, files, calls = self.no_ubuntu_source(["0", "0"], keyring=False)
        self.assertEqual(code, 0, err)
        self.assertNotIn("Signed-By", files["sources.list.d/ubuntu-archive.sources"])
        self.assertIn("Suites: resolute-security\n", files["sources.list.d/ubuntu-archive.sources"])

    def test_with_no_codename_nothing_is_added(self):
        code, err, files, calls = self.no_ubuntu_source(["0", "0"], os_release='NAME="Ubuntu"\n')
        self.assertEqual(code, 0, err)
        self.assertNotIn("sources.list.d/ubuntu-archive.sources", files)
        self.assertIn("names no codename", err)

    def test_the_added_source_moves_to_the_fallback_mirror_on_try_3(self):
        code, err, files, calls = self.no_ubuntu_source(["1", "1", "0", "0"])
        self.assertEqual(code, 0, err)
        added = files["sources.list.d/ubuntu-archive.sources"]
        self.assertNotIn("ubuntu.com", added)
        self.assertEqual(added.count("URIs: http://mirrors.edge.kernel.org/ubuntu/\n"), 2)

    def test_an_image_with_an_ubuntu_source_gets_nothing_added(self):
        # Each way an image names Ubuntu: the 24.04 mirror list, an old sources.list, a plain deb822 file. Microsoft's
        # source alongside doesn't count as one, and a commented-out Ubuntu line doesn't either.
        cases = [
            dict(old_sources=""),
            dict(sources=None, mirrors=None),
            dict(sources="Types: deb\nURIs: http://archive.ubuntu.com/ubuntu\nSuites: resolute\n", mirrors=None, old_sources=""),
        ]
        for kw in cases:
            with self.subTest(**{k: bool(v) for k, v in kw.items()}):
                code, err, files, calls = self.run_script(["0", "0"], extra_lists={"microsoft-prod.list": MICROSOFT_LIST}, **kw)
                self.assertEqual(code, 0, err)
                self.assertNotIn("sources.list.d/ubuntu-archive.sources", files)
        code, err, files, calls = self.run_script(["0", "0"], sources=None, mirrors=None,
                                                  old_sources="# deb http://archive.ubuntu.com/ubuntu/ resolute main\n")
        self.assertIn("sources.list.d/ubuntu-archive.sources", files, "a commented-out line is no source")

    # 2026-12-12 (about 2:19 am and 5:40 am Perth): packages.microsoft.com answered 403 Forbidden, so apt-get update
    # failed ("is no longer signed") on all three tries of SL #1000's and #985's queue runs. Nothing Playwright needs
    # comes from there, so its source is out of apt's list before the first try.
    def test_microsofts_source_is_out_of_apts_list_before_the_first_try(self):
        code, err, files, calls = self.run_script(["0", "0"], extra_lists={"microsoft-prod.list": MICROSOFT_LIST})
        self.assertEqual(code, 0, err)
        # No "still listed" line: apt never saw the source.
        self.assertEqual(calls, ["npx playwright install-deps firefox", "npx playwright install firefox"])
        self.assertNotIn("sources.list.d/microsoft-prod.list", files)
        self.assertEqual(files["sources-off/microsoft-prod.list"], MICROSOFT_LIST, "moved whole, not edited")
        # The Ubuntu sources are untouched and nothing is added.
        self.assertEqual(files["sources.list.d/ubuntu.sources"], SOURCES)
        self.assertEqual(files["apt-mirrors.txt"], MIRRORS)
        self.assertEqual(files["sources.list"], OLD_SOURCES_LIST)
        self.assertNotIn("sources.list.d/ubuntu-archive.sources", files)
        self.assertIn("moved microsoft-prod.list out of apt's sources", err)

    def test_only_sources_naming_microsoft_on_a_live_line_are_taken_out(self):
        ms_deb822 = "Types: deb\nURIs: https://packages.microsoft.com/ubuntu/26.04/prod\nSuites: resolute\nComponents: main\n"
        other = "deb https://ppa.launchpadcontent.net/git-core/ppa/ubuntu resolute main\n"
        commented = "# deb https://packages.microsoft.com/repos/azure-cli resolute main\n" + other
        old = OLD_SOURCES_LIST + "deb [arch=amd64] https://packages.microsoft.com/repos/edge stable main\n"
        code, err, files, calls = self.run_script(["0", "0"], old_sources=old, extra_lists={
            "microsoft-prod.sources": ms_deb822, "git-core.list": other, "azure-cli.list": commented,
            "microsoft.list.save": MICROSOFT_LIST})
        self.assertEqual(code, 0, err)
        self.assertEqual(files["sources-off/microsoft-prod.sources"], ms_deb822)
        self.assertNotIn("sources.list.d/microsoft-prod.sources", files)
        self.assertEqual(files["sources.list.d/git-core.list"], other, "another outside source is kept")
        self.assertEqual(files["sources.list.d/azure-cli.list"], commented, "a commented-out line is no source")
        self.assertEqual(files["sources.list.d/microsoft.list.save"], MICROSOFT_LIST, "apt doesn't read it, so it stays")
        # In sources.list only Microsoft's line is commented out (hand-written).
        self.assertEqual(files["sources.list"], OLD_SOURCES_LIST + "# deb [arch=amd64] https://packages.microsoft.com/repos/edge stable main\n")
        self.assertIn("commented out packages.microsoft.com in sources.list", err)
        self.assertEqual(calls, ["npx playwright install-deps firefox", "npx playwright install firefox"])

    def test_without_a_microsoft_source_nothing_moves(self):
        code, err, files, calls = self.run_script(["0", "0"])
        self.assertEqual(code, 0, err)
        self.assertFalse([f for f in files if f.startswith("sources-off")])
        self.assertNotIn("apt-drop-microsoft", err)

if __name__ == "__main__":
    unittest.main()
