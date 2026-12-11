#!/usr/bin/env bash
# Takes Microsoft's own apt source (packages.microsoft.com) out of apt's list,
# for the jobs that install Ubuntu packages: install-browser.sh (Playwright's
# system packages) and apt-mirror.sh (kernel-ci.yml's valgrind and
# PrusaSlicer). None of those packages comes from Microsoft, but the
# ubuntu-26.04 runner images list its source, and when it answers 403
# Forbidden (2026-12-12, about 2:19 am and 5:40 am Perth: SL #1000's and
# #985's queue runs) apt-get update fails with "is no longer signed", every
# try fails the same way and the PR drops out of the merge queue.
#
# A sources.list.d file (.list or .sources) that names packages.microsoft.com
# on a line that is not a comment is moved to $APT_DIR/sources-off/, where apt
# never looks; such a line in sources.list itself is commented out. Nothing
# else changes and the script never fails: the caller's apt run decides. The
# source stays off for the rest of the job, so the job's later apt-get calls
# don't trip on it either.
#
# APT_DIR (default /etc/apt) is for test_install_browser.py and
# test_apt_mirror.py.
set -u
apt_dir=${APT_DIR:-/etc/apt}
named='^[^#]*packages\.microsoft\.com'
for f in "$apt_dir"/sources.list.d/*.list "$apt_dir"/sources.list.d/*.sources; do
  [ -f "$f" ] && grep -Eq "$named" "$f" || continue
  if sudo mkdir -p "$apt_dir/sources-off" && sudo mv -f "$f" "$apt_dir/sources-off/"; then
    echo "apt-drop-microsoft: moved ${f##*/} out of apt's sources (packages.microsoft.com is not needed here)" >&2
  fi
done
if [ -f "$apt_dir/sources.list" ] && grep -Eq "$named" "$apt_dir/sources.list"; then
  sudo sed -i "s|\\($named\\)|# \\1|" "$apt_dir/sources.list" \
    && echo "apt-drop-microsoft: commented out packages.microsoft.com in sources.list" >&2
fi
exit 0
