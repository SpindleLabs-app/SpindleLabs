none

- Round-the-clock random testing is back on until Wed 16 Dec 2026, 3pm Perth (07:00 UTC). The switch file can now carry its own end (`on until <time>`): from then it reads as off, the clock queues no more daytime runs, and every daytime run's deadline (kernel and app monkey) is capped at that end, so nothing runs past it.

public: none
