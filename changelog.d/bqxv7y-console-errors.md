none

- Test audit AE-2: the 42 browser checks that only listened for uncaught exceptions now also fail on an error the app catches and logs (console.error), through a new shared helper; a planted console.error in the app now fails them. A unit check keeps every browser check hearing console errors.

public: none
