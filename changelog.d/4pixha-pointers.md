none

- Live design (LV2b): pointers go at most 4 a second (was 8), never the same place twice running, and not once a mouse leaves the 3D view, so two people pointing nonstop use about 58,000 Realtime messages an hour (the Free plan's 2 million last about 35 hours of it); the drawn pointer eases with a 100 ms time constant (was 60) so it keeps gliding between the slower sends. Tests: hand-worked pacing at 250 ms, repeats, a minute's budget, a mouse leaving, a lifted finger still pointing; browser check of a still mouse and a mouse off the view.

public: none
