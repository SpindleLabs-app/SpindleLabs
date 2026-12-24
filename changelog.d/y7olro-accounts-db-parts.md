none

- CI: the accounts database check runs as two parallel jobs, so a slow runner no longer reaches its time limit. Every test still runs exactly once, and the kernel check still fails unless both pass.

public: none
