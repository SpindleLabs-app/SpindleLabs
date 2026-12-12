fix

- The ?demo tour's step 12 stress test is now worked out on a second, helper kernel from the moment the demo opens, so it is ready (or nearly) by the time step 12 is reached, and the tour's own rebuilds never wait behind it. The answer is handed to step 12's Run only when the body's whole recipe (every kernel call and value, written alike in any client: BodyContents.recipeOf), the test and the kernel version are the very same. Measured on a slow two-core setup: step 12 from 49.5 s to 9.7 s, the whole tour's waiting from 76 s to 41 s. No helper with one core or under 2 GB of memory (the test then starts at step 11, as before). Step 12 says plainly when this computer is taking a while and offers Skip the test after 20 s. KernelClient gains close() and startTestEarly's `aside`.

public:
- The demo tour's stress test is ready much sooner on slower computers, and if it still takes a while you can skip it.
