none

- Live design LV1a: a new package, packages/live, with the core of designing together live and no network or page yet: the messages a session sends and strict checks on each, the change between two project texts as a short list of ops and its SHA-256 check, the viewer's state machine (apply each step in order, wait for early ones, catch up after a gap, load the whole design when something doesn't match), the pen rules shared with the server (packages/live/src/rules.ts and rules-cases.json) and a seeded fake network for tests. Nothing in the app uses it yet.

public: none
