none

- Landing page for a plain first visit to spindlelabs.app (index.html #landing, public/landing-init.js, src/landing.ts): three picks (a blank design, the ?demo tour, the robot arm), each counted and remembered; every other address and switch opens the app as before; e2e/browser.mjs starts contexts as returning visitors. The robot arm is drawn live behind the picks with WebGL (public/landing-arm.js, mesh public/landing/arm.bin from scripts/landing-arm.mjs): it floats, comes apart into an exploded view and locks back together; gentle under reduced motion, pausable, stopped with the page. A greyed Community models card until sharing opens.

public:
- First-time visitors now see a short welcome page with three ways to start: a blank design, a guided build of a drone frame, or a robot arm to take apart. A 3D robot arm floats behind them, taking itself apart and going back together.
