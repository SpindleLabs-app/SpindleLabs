fix

- Live design: the panel empties its join link when a session ends, so the next session never shows the old one; e2e/live.mjs waits for the new session's own link before Kim rejoins (the "Kim in again" timeout on CI was Kim sent to the stopped session's link).

public: none
