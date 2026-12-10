# Live design (designing together)

Ben, 2026-12-10: build live design in parallel with the roadmap, research first; the headline rule is a premium feel, "as smooth and intuitive as possible", something people love to use, never a pain. The full plan (v2) with the reasons is /mnt/project-files/live-collab/plan-lv.txt, the research research-lv0.txt beside it. This file is this workstream's own: other workstreams don't edit it.

Rules for every step:
- Premium feel: browser checks at 375 and 1280 px in both themes; from LV1d on, a recorded clip of a two-person session and the timings in the PR (step seen by the viewer, rebuild, join).
- Clutter: a person working alone sees nothing new. The only way in is File > Share ("Design live with others"); the pen chip, the people row and the pointers exist only during a session; no new permanent buttons on the top or bottom bar.
- One pen per design (one person changes it at a time, checked by the server); everyone else sees each step live, rebuilt by their own kernel; who is here is shown per design, never per tab or per feature; designs stay separate files opened separately; "look here" is one camera glide, never following someone continuously. Suggest mode and a team folder of designs wait for the lawyer.
- Everything behind `?live`; `?all` always turns `?live` on. The server gates it by the testers list too.

## Steps
- [x] LV0. Research (2026-12-11 Perth): research-lv0.txt.
- [x] LV1a. Core with no network (packages/live, see its CLAUDE.md): messages and strict checks, project diffs with a SHA-256 check of the result, the viewer's state machine (in order, early steps wait, catch-up after a gap, the whole design when anything doesn't match, big changes as chunks), the pen rules as a table shared with the server (rules.ts, rules-cases.json), the Transport interface and a seeded fake network. Tests: hand-worked cases, 600 seeded diffs, 800 seeded pen sessions against a second model, 500 seeded live sessions over a lossy network that all end byte-identical, deliberate breaks each caught, mutation check.
- [x] LV1b. Server (in parallel with LV1a): one migration with live_sessions, live_members, live_steps and the functions live_start, live_join, live_step, live_since, live_pen, live_touch, live_stop; private channel rules; testers gate; rate and size caps; its SQL tests run rules-cases.json. Ben then pastes the migration and turns off Realtime "Allow public access".
- [x] LV1c. Transport (packages/live link.ts, follow.ts, realtime.ts): Supabase Realtime's own client (MIT) behind the Transport interface; private channels with the sign-in token, presence, steps through live_step/live_since, token refresh, reconnect then catch-up, a look for missed steps every 30 s, busy and lost answers never losing a step, pointers at most 8 a second. Tests: hand-worked cases, the real client library against an in-memory server speaking its protocol, 300 seeded whole sessions over a lossy network all ending byte-identical, deliberate breaks each caught, mutation check. No page yet.
- [ ] LV1d. Design hook: the pen holder's history steps become live steps; viewers apply in place (keeping the warm workspace, its bodies, camera, selection and panels), check the result hash, rebuild, compare the solid fingerprint; a mismatch quietly loads the whole design and saves a report; remote steps in everyone's history as "Name: label"; a different kernel release can only watch ("Reload to join"). Two clients in node on the real kernel; first clip.
- [ ] LV1e. UI (in parallel with LV1d): File > Share > "Design live with others" (start, copy link, stop); join from the link (sign in if needed, one tap); people row only during a session; `?live`, `?all`. 375/1280, both themes, clip.
- [ ] LV1f. Pointers and "look here": a pointer per person on the model (at most 8 a second, eased, fades after 3 s still, name tag); "look here" glides the camera once with a 5 s chip to go back. Pointers are dropped first when sending is short, never steps.
- [ ] LV2a. Pen UI: ask with one tap, hand over from a chip, a 200 ms pen animation, "Take the pen" after 60 s idle, the owner takes back, the pen let go after 15 s unheard. Clip of a whole hand-over. Usable between two Google accounts after this.
- [ ] LV2b. Polish and proof: a real two-account session on the live service, latency from Perth, every rough edge fixed; the amber "catching up" dot; empty states and plain words.
- [ ] LV7. Security hunt (several helpers) on everything above, before any public switch-on.
- [ ] LV3. Turns in history: steps tagged with author and turn (data version bump, old files load); the timeline groups turns ("Sam: 4 steps") and replays them.
- [ ] LV6. Live pins and comments (reusing the community items).
- [ ] LV5. Team folder: designs as separate files, each its own session and pen, a plain "Sam is editing" badge, opened separately; with the Team plan and assemblies. Lawyer before public.
- [ ] LV4. Suggest mode (ghost proposals, accept = one step). Lawyer before public.
- [ ] LV8. Team plan gating (later, Ben).

Order: LV1a and LV1b together, then LV1c, then LV1d and LV1e together, LV1f, LV2a, LV2b, LV7, LV3, LV6, then (after the lawyer) LV5 and LV4.
