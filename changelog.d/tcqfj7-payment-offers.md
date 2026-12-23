fix

- The account window no longer offers test payments, with an old yearly price, to everyone signed in on the free plan: while payments are in Stripe's test mode the Supporter and Pro offers show only with `?payments` (kept for the tab, not turned on by `?all` or the guided tour). Anyone already on a plan keeps its badge and Manage button.
- The README, llms.txt and the home page no longer say every step of the robot arm stays editable: 226 of its 272 steps (sketches, extrudes and moves) can be changed by anyone; the joins and patterns rebuild but their Edit waits for release, and copies follow their body. A test holds the texts to the file's own count.
- The home page, llms.txt and the guide no longer say the rest of a design follows a change, which holds only where parts are linked; they say the later steps are built again.

public:
- Your account no longer shows test payment buttons; SpindleLabs is free, with nothing to pay for.
