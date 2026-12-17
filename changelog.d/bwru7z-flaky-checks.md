fix

- Three browser checks that failed now and then in the merge queue wait for the real event instead of a guess: the demo's early test is left only once it was sent (on a slow runner it was left before, so nothing was busy to let go); the contrast of the home screen's icons is read from each pixel's centre at every corner (the right and bottom corners counted the plate's rim); the too-small plate's words are read before a second size clears them.

public: none
