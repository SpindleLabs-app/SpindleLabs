fix

- Edit feature: the live preview's line now sits under OK and Cancel, so it no longer pushes them down just as they are pressed (an OK or Cancel pressed as the line came in missed, so nothing was recorded; main's WebKit check C1 and timeline 25a2).
- SliceLab: what the presets say (saved, a name refused, deleted) has its own line under them, so a live slice result landing no longer writes over a refused name (slice-presets.mjs failed 3 runs in 4).
- Tests: the live-panel Preview check waits for the live result to land instead of a fixed 10 ms, with a 20 ms engine so the wait is always tested.

public:
- Edit feature's OK and Cancel no longer move when the preview line appears.
- SliceLab: a refused preset name stays on screen when a new slice result comes in.
