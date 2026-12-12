none

- Design: while the kernel checks a Combine, the panel shows the shared progress bar (packages/ui, as TestLab's Run) with what it checks over it, the time so far under it from 2 s and the slow note beside the time from 15 s; Cancel reads Stop exactly while the time shows. The phone bar over the view says the words and the time.
- packages/ui: progressBar `onTick` (the host hears each count's time just before it is shown) and `barSays` (words and time in one line).

public:
- A long Combine (such as joining many bodies) now shows a progress bar with how long it has taken, like TestLab's.
