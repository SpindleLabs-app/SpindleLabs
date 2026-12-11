fix

- TestLab's panel says when a look-up of the design (or a join check) is under way (data-looking-up), since its end draws the panel afresh; the phone browser checks' openStep now waits for it, so a box taken after it stays on the page. Fixes the intermittent "Element is not attached to the DOM" in the 375 px heat check that dropped PRs from the merge queue.

public: none
