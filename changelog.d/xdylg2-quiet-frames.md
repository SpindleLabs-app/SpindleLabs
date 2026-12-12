fix

- Rebuild after a kernel restart (Stop, or a trap healed) as fast as a reload: while the design rebuilds, each view draws a frame only when the camera or its canvas moves, within 0.5 s of input on it, or after a pause (at most 4 a second, longer after a slow frame so drawing keeps at most about a quarter of the time), so the kernel's answers no longer each wait behind a frame of the old scene. Robot arm example: 48 s to 2.4 s (reload 3.0 s) in software drawing; results and the picture unchanged (packages/viewport quiet-frames.ts, e2e restart-speed.mjs).
- TestLab is quiet the same way while Design rebuilds the body it tests (simulate quiet-lend.ts): the demo tour's step 12 at 1280 px 4.7 s to 1.9 s (e2e testlab-quiet.mjs).

public:
- A big design now comes back in seconds, not about a minute, after the geometry engine has to start again.
- TestLab starts a test sooner on a big design.
