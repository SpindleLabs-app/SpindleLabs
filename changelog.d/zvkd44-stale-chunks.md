fix

- A tab left open across an update could fail to open a file with "Failed to fetch dynamically imported module": opening waited on live design, whose code the update had removed. Opening no longer depends on it, and code that can't download now says SpindleLabs was updated (or the connection dropped) and offers Reload, keeping the design; an untouched page reloads into the new version by itself, once.

public:
- Opening a file in a tab left open across an update no longer fails with "Failed to fetch dynamically imported module"; the app now offers Reload, keeping your design.
