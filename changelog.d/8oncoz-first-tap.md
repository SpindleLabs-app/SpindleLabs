fix

- A press before the next frame is read by the view the camera was just placed at, not by the one drawn last (failed Firefox's sketch check on a slow runner).

public:
- On a slow device, a very quick first tap in a new sketch no longer lands in the wrong place.
