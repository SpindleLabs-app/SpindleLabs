none

- CI: the accounts database's checks run in their own job beside the others (the required kernel check waits for it), naming each test as it runs, and twice as fast: the migrated database is built once per test class and copied for each test instead of rebuilt. A statement stuck on a lock now fails within a minute with PostgreSQL's own error instead of holding the job until its time limit.

public: none
