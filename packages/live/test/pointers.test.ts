// Live pointers (LV1f, src/pointers.ts): hand-worked cases, then seeded sessions against a plain model.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AIR_COORD_MAX,
  PointerTracks,
  POINTER_APPEAR_MS,
  POINTER_EASE_MS,
  POINTER_FADE_MS,
  POINTER_STILL_MS,
  easeShare,
  encodeMessage,
  inMm,
  parseMessage,
  pointerAt,
  pointerOpacity,
  seededRandom,
  toTenths,
} from "../src/index.ts";

const S = "00000000-0000-4000-8000-000000000001";
const U = "00000000-0000-4000-8000-0000000000aa";
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("the constants: eased in about a tenth of a second (pointers come 4 a second), still 3 s then fading", () => {
  assert.equal(POINTER_EASE_MS, 100);
  assert.equal(POINTER_STILL_MS, 3000);
  assert.equal(POINTER_FADE_MS, 600);
  assert.equal(POINTER_APPEAR_MS, 150);
});

test("toTenths: whole tenths of a millimetre, rounded, up to AIR_COORD_MAX and no further", () => {
  assert.equal(toTenths(1.23), 12);
  assert.equal(toTenths(1.25), 13); // 12.5 exactly rounds up
  assert.equal(toTenths(-1.25), -12); // Math.round rounds halves toward +infinity
  assert.equal(toTenths(0), 0);
  assert.ok(Object.is(toTenths(-0.04), 0), "-0.04 mm is a plain 0, not -0");
  assert.equal(toTenths(AIR_COORD_MAX / 10), AIR_COORD_MAX);
  assert.equal(toTenths(-AIR_COORD_MAX / 10), -AIR_COORD_MAX);
  assert.equal(toTenths(AIR_COORD_MAX / 10 + 0.04), AIR_COORD_MAX); // rounds back onto the limit
  assert.equal(toTenths(AIR_COORD_MAX / 10 + 0.06), null);
  assert.equal(toTenths(-AIR_COORD_MAX / 10 - 0.06), null);
  for (const bad of [NaN, Infinity, -Infinity]) assert.equal(toTenths(bad), null);
});

test("pointerAt makes a message parseMessage takes, and inMm reads it back", () => {
  const m = pointerAt(S, U, [12.34, -5, 0.06]);
  assert.deepEqual(m, { type: "pointer", session: S, user: U, x: 123, y: -50, z: 1 });
  const p = parseMessage(encodeMessage(m!));
  assert.ok(p.ok);
  assert.deepEqual(inMm(m!), [12.3, -5, 0.1]);
  assert.equal(pointerAt(S, U, [1, 2]), null);
  assert.equal(pointerAt(S, U, [1, 2, 3, 4]), null);
  assert.equal(pointerAt(S, U, [NaN, 2, 3]), null);
  assert.equal(pointerAt(S, U, [1, NaN, 3]), null);
  assert.equal(pointerAt(S, U, [1e9, 2, 3]), null);
  assert.equal(pointerAt(S, U, [1, 2, 1e9]), null);
});

test("pointerOpacity: fades in over 150 ms, full until 3 s still, then out over 600 ms", () => {
  assert.equal(pointerOpacity(0, 0), 0);
  close(pointerOpacity(0, 75), 0.5);
  assert.equal(pointerOpacity(0, 150), 1);
  assert.equal(pointerOpacity(0, 1e6), 1);
  assert.equal(pointerOpacity(3000, 1e6), 1);
  close(pointerOpacity(3300, 1e6), 0.5);
  close(pointerOpacity(3000 + 600 * 0.9, 1e6), 0.1);
  assert.equal(pointerOpacity(3600, 1e6), 0);
  assert.equal(pointerOpacity(9000, 1e6), 0);
  // Both at once: the weaker wins.
  close(pointerOpacity(3300, 30), 0.2);
  // A clock going back never gives more than 1 or less than 0.
  assert.equal(pointerOpacity(-50, -50), 0);
  assert.equal(pointerOpacity(-50, 1e6), 1);
});

test("easeShare: 1 − 1/e after one time constant, none for no time or time going back", () => {
  close(easeShare(100), 1 - 1 / Math.E);
  close(easeShare(300), 1 - Math.exp(-3));
  // A whole pointer gap (250 ms, link.ts) closes 1 - e^-2.5 = 91.8% of it: the next place comes before it settles, so a
  // pointer swept along keeps moving rather than stopping between places.
  close(easeShare(250), 0.917915, 1e-6);
  assert.equal(easeShare(0), 0);
  assert.equal(easeShare(-10), 0);
  close(easeShare(1e7), 1);
});

test("a first pointer appears where it is, fading in, then eases to the next place", () => {
  const t = new PointerTracks();
  assert.equal(t.busy(), false);
  t.heard("a", [10, 0, 0], 1000);
  assert.equal(t.busy(), true);
  let [p] = t.step(1000);
  assert.deepEqual(p, { user: "a", at: [10, 0, 0], opacity: 0 });
  [p] = t.step(1075);
  close(p.opacity, 0.5);
  t.heard("a", [20, -10, 4], 1100);
  [p] = t.step(1075 + 100); // one time constant since the last frame
  const k = 1 - 1 / Math.E;
  close(p.at[0], 10 + 10 * k);
  close(p.at[1], -10 * k);
  close(p.at[2], 4 * k);
  assert.equal(p.opacity, 1); // faded in (175 ms after it appeared)
  assert.equal(t.step(1150)[0].opacity, 1);
});

test("the ease is the same whatever the frame rate, and never overshoots", () => {
  const a = new PointerTracks();
  const b = new PointerTracks();
  for (const t of [a, b]) {
    t.heard("u", [0, 0, 0], 0);
    t.step(0);
    t.heard("u", [100, 50, -20], 0);
  }
  a.step(150);
  b.step(50);
  b.step(75);
  b.step(150);
  const [pa] = a.step(150);
  const [pb] = b.step(150);
  for (let k = 0; k < 3; k++) close(pa.at[k], pb.at[k], 1e-9);
  close(pa.at[0], 100 * (1 - Math.exp(-1.5))); // 150 ms is 1.5 time constants
  // A long gap between frames (a hidden tab) lands on the place, not past it.
  const [late] = a.step(3000); // 28.5 time constants: within 1e-9 of the place
  [100, 50, -20].forEach((c, k) => close(late.at[k], c, 1e-9));
});

test("a still pointer fades out and is let go; heard again, it appears at its new place", () => {
  const t = new PointerTracks();
  t.heard("a", [1, 2, 3], 0);
  t.step(0);
  t.heard("a", [5, 5, 5], 100);
  t.step(200);
  // The same place heard again is not a move: it still fades from 100 ms.
  t.heard("a", [5, 5, 5], 2000);
  let [p] = t.step(100 + POINTER_STILL_MS + POINTER_FADE_MS / 2);
  close(p.opacity, 0.5);
  assert.equal(t.step(100 + POINTER_STILL_MS + POINTER_FADE_MS - 1).length, 1);
  assert.deepEqual(t.step(100 + POINTER_STILL_MS + POINTER_FADE_MS), []);
  assert.equal(t.busy(), false);
  t.heard("a", [50, 0, 0], 9000);
  [p] = t.step(9010);
  assert.deepEqual(p.at, [50, 0, 0]); // no glide from the old place
  close(p.opacity, 10 / POINTER_APPEAR_MS);
});

test("a pointer heard again just before it fades out keeps gliding from where it is drawn", () => {
  const t = new PointerTracks();
  t.heard("a", [0, 0, 0], 0);
  t.step(0);
  const nearlyGone = POINTER_STILL_MS + POINTER_FADE_MS - 1;
  t.step(nearlyGone);
  t.heard("a", [60, 0, 0], nearlyGone);
  const [p] = t.step(nearlyGone + POINTER_EASE_MS);
  close(p.at[0], 60 * (1 - 1 / Math.E));
  assert.equal(p.opacity, 1);
});

test("a move along one axis only is a move: x, y or z alone changing restarts the still time", () => {
  for (const k of [0, 1, 2]) {
    const t = new PointerTracks();
    t.heard("a", [0, 0, 0], 0);
    const to = [0, 0, 0];
    to[k] = 5;
    t.heard("a", to, 2900); // moved just before it would fade
    const [p] = t.step(2900 + POINTER_STILL_MS);
    assert.equal(p.opacity, 1, `axis ${k}: moved at 2,900 ms, still full 3 s later`);
  }
});

test("gone and clear take pointers away at once; places that are not three finite numbers are ignored", () => {
  const t = new PointerTracks();
  t.heard("a", [0, 0, 0], 0);
  t.heard("b", [1, 1, 1], 0);
  t.heard("c", [1, NaN, 1], 0);
  t.heard("d", [1, 1], 0);
  t.heard("e", [1, 1, Infinity], 0);
  assert.deepEqual(t.step(10).map((p) => p.user), ["a", "b"]);
  t.gone("a");
  assert.deepEqual(t.step(20).map((p) => p.user), ["b"]);
  t.clear();
  assert.equal(t.busy(), false);
  assert.deepEqual(t.step(30), []);
  // After clear, the next frame starts afresh (no ease from a stale frame time).
  t.heard("b", [7, 7, 7], 40);
  assert.deepEqual(t.step(50)[0].at, [7, 7, 7]);
});

test("seeded sessions: every pointer drawn matches a plain model of the ease and the fades", () => {
  const seeds = Number(process.env.LIVE_SEEDS ?? 300);
  for (let seed = 1; seed <= seeds; seed++) {
    const rnd = seededRandom(seed);
    const tracks = new PointerTracks();
    // The plain model: per user the newest place, the drawn place, when it last moved and appeared.
    const model = new Map<string, { target: number[]; shown: number[]; moved: number; appeared: number }>();
    let now = 0;
    let lastFrame: number | null = null;
    const users = ["a", "b", "c", "d"];
    for (let i = 0; i < 120; i++) {
      now += Math.floor(rnd() * (rnd() < 0.1 ? 5000 : 90));
      const r = rnd();
      if (r < 0.45) {
        const u = users[Math.floor(rnd() * users.length)];
        const m = model.get(u);
        const same = m && rnd() < 0.2;
        const at = same ? [...m.target] : [Math.round((rnd() - 0.5) * 2000) / 10, Math.round((rnd() - 0.5) * 2000) / 10, Math.round((rnd() - 0.5) * 2000) / 10];
        tracks.heard(u, at, now);
        if (!m || now - m.moved >= 3600) model.set(u, { target: at, shown: [...at], moved: now, appeared: now });
        else if (!same) Object.assign(m, { target: at, moved: now });
      } else if (r < 0.5) {
        const u = users[Math.floor(rnd() * users.length)];
        tracks.gone(u);
        model.delete(u);
      } else {
        const before = new Map([...model].map(([u, m]) => [u, [...m.shown]]));
        const got = tracks.step(now);
        const dt = lastFrame === null ? Infinity : now - lastFrame;
        lastFrame = now;
        const want: { user: string; at: number[]; opacity: number }[] = [];
        for (const [u, m] of model) {
          const still = now - m.moved;
          if (still >= 3600) {
            model.delete(u);
            continue;
          }
          const gap = dt === Infinity ? 0 : Math.exp(-dt / 100);
          m.shown = m.shown.map((s, k) => m.target[k] + (s - m.target[k]) * (dt > 0 ? gap : 1));
          const fadeIn = Math.min(1, Math.max(0, (now - m.appeared) / 150));
          const fadeOut = Math.min(1, Math.max(0, 1 - (still - 3000) / 600));
          want.push({ user: u, at: m.shown, opacity: Math.min(fadeIn, fadeOut) });
        }
        assert.deepEqual(got.map((p) => p.user), want.map((p) => p.user), `seed ${seed} step ${i}: who`);
        got.forEach((p, j) => {
          close(p.opacity, want[j].opacity, 1e-12);
          for (let k = 0; k < 3; k++) {
            close(p.at[k], want[j].at[k], 1e-6);
            // Never past the newest place: between where it was drawn and where it is going.
            const from = before.get(p.user)?.[k] ?? p.at[k];
            const to = model.get(p.user)!.target[k];
            assert.ok(p.at[k] >= Math.min(from, to) - 1e-9 && p.at[k] <= Math.max(from, to) + 1e-9, `seed ${seed}: overshoot`);
          }
        });
        assert.equal(tracks.busy(), model.size > 0, `seed ${seed} step ${i}: busy`);
      }
    }
  }
});
