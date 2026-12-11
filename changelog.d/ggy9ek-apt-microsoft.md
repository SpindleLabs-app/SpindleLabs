none

- CI: browser installs (and the kernel parts' apt step) take Microsoft's apt source out of apt's list first, so its 403 Forbidden no longer fails apt-get update and drops PRs from the merge queue.

public: none
