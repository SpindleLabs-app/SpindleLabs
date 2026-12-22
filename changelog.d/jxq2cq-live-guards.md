fix

- Live design database (20261216200000_live_guards.sql, LV7b): all sessions together keep at most 256 MiB, Realtime's copies of broadcasts included (those now go after 10 minutes); pen changes, live_state reads and join/leave notices are capped per member a minute; catching up counts at least 16 KiB an answer and is capped per session too, and stops past the project's ceiling; only the session's starter gets members' emails; members show as their display name or "Member #N", never their editable sign-in name; held accounts lose live access everywhere; the cleanup runs at most once a minute; live_step takes only steps and chunks every page reads, with one hash per change; design names lose invisible and direction-changing characters; the old no-tab live functions are closed to pages.

public: none
