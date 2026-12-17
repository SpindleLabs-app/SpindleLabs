// Pointers and "look here" during a live design session (LV1f, docs/progress/live.md), on the page. Nothing of it
// shows or runs for someone working alone: the layer is empty and the Show button hidden until someone else is here.
//
// - Our pointer: where the mouse (or a finger on the model) meets the body, at most once a frame, sent only while
//   someone else is here, and nothing once a mouse leaves the view (a place still waiting for its frame is let go); the
//   link sends at most 4 a second, the newest winning, never the same place twice running, and drops pointers before
//   anything else (packages/live link.ts). Quantised to tenths of a millimetre (packages/live pointers.ts).
// - Everyone else's: heard from the link, eased toward each new place every frame (PointerTracks), faded out after 3 s
//   still, drawn over the 3D view in the person's colour with their name (packages/ui live-look.ts); faint where the
//   model hides it from this camera. Frames are drawn only while a pointer is shown.
// - Show (the eye at the end of the people row): sends what this view looks at (the point it orbits and how much is in
//   view). Each person's camera glides there from their own direction, never jumps, never keeps following; the chip
//   under the row says who showed it and offers Back (the camera glides back). Someone dragging their view as it comes
//   isn't moved: the chip offers Look instead.

import { inMm, type LiveMessage, PointerTracks, pointerAt, toTenths, AIR_COORD_MAX } from "@fission/live";
import { lookControls, pointerLayer, type DrawnPointer } from "@fission/ui";

/** A camera as the viewport gives it and takes it back. */
export interface Pose {
  position: number[];
  target: number[];
  up: number[];
}

/** What the pointers need of the 3D view (packages/viewport Viewer). */
export interface PointerView {
  readonly element: HTMLElement;
  pointOnBody(clientX: number, clientY: number): [number, number, number] | null;
  whereOnScreen(point: readonly number[]): { x: number; y: number; hidden: boolean } | null;
  lookNow(): { point: [number, number, number]; size: number } | null;
  glideToPoint(point: readonly number[], size: number): unknown;
  glideToPose(pose: Pose): void;
  cameraPose(): Pose;
}

/** What the pointers need of a session's link (packages/live LiveLink). */
export interface AirLink {
  send(m: LiveMessage): void;
  on(listener: (m: LiveMessage) => void): () => void;
}

/** The people as the session shows them (live-session.ts LiveView). */
export interface PointerPeopleView {
  phase: string;
  people: readonly { id: string; name: string; colour: number; me: boolean }[];
}

export interface PointerClock {
  now(): number;
  /** The next animation frame; gives back how to cancel it. */
  frame(run: () => void): () => void;
  later(ms: number, run: () => void): () => void;
}

export const browserClock: PointerClock = {
  now: () => performance.now(),
  frame: (run) => {
    const id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
  },
  later: (ms, run) => {
    const t = setTimeout(run, ms);
    return () => clearTimeout(t);
  },
};

/** Two Shows from one person closer than this are one (a double press). */
export const SHOW_GAP_MS = 1000;
/**
 * Looks heard (LV7 B4): one from the same person sooner than this after their last is dropped, and past LOOK_GLIDES
 * glides in LOOK_WINDOW_MS the camera stays put and the chip offers Look instead, so no one can keep everyone's camera
 * moving. A person showing something now and then is never held back.
 */
export const LOOK_GAP_MS = 2000;
export const LOOK_GLIDES = 5;
export const LOOK_WINDOW_MS = 60_000;
/** Said for someone whose name isn't known yet. */
export const SOMEONE = "Someone";

/** The pointer layer, the Show button and the look chip for one page; `attach` follows a session's link. */
export function livePointers(doc: Document, view: PointerView, clock: PointerClock = browserClock) {
  const layer = pointerLayer(doc);
  const tracks = new PointerTracks();
  let people = new Map<string, { name: string; colour: number }>();
  let others = 0;
  let link: { link: AirLink; session: string; me: string } | null = null;
  let stopFrames: (() => void) | null = null;
  /** Where the camera was before a look, while the chip offers Back. */
  let before: Pose | null = null;
  /** A look that came while the view was being dragged, while the chip offers Look. */
  let pending: { point: [number, number, number]; size: number; name: string } | null = null;
  let pressing = false;
  let shownAt = -Infinity;
  /** When each person's last look was heard (B4). */
  const lookHeard = new Map<string, number>();
  /** When the camera last glided by itself for a look, newest last (B4). */
  let glided: number[] = [];

  const controls = lookControls(doc, {
    show: () => show(),
    back: () => {
      if (before) view.glideToPose(before);
      before = null;
    },
    look: () => {
      const p = pending;
      pending = null;
      if (p) glideTo(p.point, p.size, p.name);
    },
    later: (ms, run) => clock.later(ms, run),
  });

  // The layer sits just after the canvas, so the people row, view cube and bottom bar stay over it.
  const canvas = view.element.querySelector("canvas");
  if (canvas) canvas.after(layer.element);
  else view.element.append(layer.element);

  function frame() {
    stopFrames = null;
    const shown = tracks.step(clock.now());
    const box = layer.element.getBoundingClientRect();
    const drawn: DrawnPointer[] = [];
    for (const p of shown) {
      const who = people.get(p.user);
      const at = who ? view.whereOnScreen(p.at) : null;
      if (!who || !at) continue;
      drawn.push({ id: p.user, name: who.name, colour: who.colour, x: at.x - box.left, y: at.y - box.top, opacity: p.opacity, hidden: at.hidden });
    }
    layer.draw(drawn);
    if (tracks.busy()) stopFrames = clock.frame(frame);
  }
  const wake = () => {
    if (!stopFrames) stopFrames = clock.frame(frame);
  };

  function heard(m: LiveMessage) {
    if (!link) return;
    if (m.type === "pointer") {
      if (!people.has(m.user)) return; // not someone the session shows (yet)
      tracks.heard(m.user, inMm(m), clock.now());
      wake();
    } else if (m.type === "bye") {
      tracks.gone(m.user);
      wake();
    } else if (m.type === "look") {
      const now = clock.now();
      const last = lookHeard.get(m.user);
      if (last !== undefined && now - last < LOOK_GAP_MS) return; // too soon after their last (B4)
      if (lookHeard.size >= 64) for (const [who, t] of lookHeard) if (now - t >= LOOK_GAP_MS) lookHeard.delete(who); // kept small
      lookHeard.set(m.user, now);
      const name = people.get(m.user)?.name ?? SOMEONE;
      const point = inMm(m);
      const size = m.size / 10;
      glided = glided.filter((t) => now - t < LOOK_WINDOW_MS);
      if (pressing || glided.length >= LOOK_GLIDES) {
        pending = { point, size, name };
        controls.asked(name);
      } else {
        glided.push(now);
        glideTo(point, size, name);
      }
    }
  }

  function glideTo(point: [number, number, number], size: number, name: string) {
    // A second look while Back is offered goes back to where the camera was before the first.
    if (controls.kind !== "looked" || !before) before = view.cameraPose();
    pending = null;
    view.glideToPoint(point, size);
    controls.looked(name);
  }

  function show() {
    if (!link || others === 0) return;
    const now = clock.now();
    if (now - shownAt < SHOW_GAP_MS) return;
    const look = view.lookNow();
    if (!look) return;
    const [x, y, z] = look.point.map(toTenths);
    const size = Math.min(AIR_COORD_MAX, Math.max(1, toTenths(look.size) ?? AIR_COORD_MAX));
    if (x === null || y === null || z === null) return;
    shownAt = now;
    link.link.send({ type: "look", session: link.session, user: link.me, x, y, z, size });
  }

  // Our pointer: the newest place under the mouse, worked out at most once a frame.
  let aim: { x: number; y: number } | null = null;
  let stopAim: (() => void) | null = null;
  function sendAim() {
    stopAim = null;
    const a = aim;
    aim = null;
    if (!a || !link || others === 0) return;
    const at = view.pointOnBody(a.x, a.y);
    const m = at ? pointerAt(link.session, link.me, at) : null;
    if (m) link.link.send(m);
  }
  const listen = new AbortController();
  const opts = { passive: true, signal: listen.signal } as const;
  view.element.addEventListener(
    "pointermove",
    (e) => {
      if (!link || others === 0) return;
      // A finger only points while it is on the glass; a mouse or pen whenever it moves.
      if (e.pointerType === "touch" && e.buttons === 0) return;
      aim = { x: e.clientX, y: e.clientY };
      if (!stopAim) stopAim = clock.frame(sendAim);
    },
    opts,
  );
  // The mouse leaving the view: a place still waiting for its frame isn't sent (the pointer fades out for the others).
  // Not a finger: a lifted finger "leaves" at once, and a quick tap must still point.
  view.element.addEventListener(
    "pointerleave",
    (e) => {
      if (e.pointerType === "touch") return;
      aim = null;
      stopAim?.();
      stopAim = null;
    },
    opts,
  );
  view.element.addEventListener("pointerdown", (e) => {
    pressing = true;
    if (link && others > 0 && e.pointerType === "touch") {
      aim = { x: e.clientX, y: e.clientY };
      if (!stopAim) stopAim = clock.frame(sendAim);
    }
  }, { ...opts, capture: true });
  for (const type of ["pointerup", "pointercancel"] as const) doc.defaultView?.addEventListener(type, () => void (pressing = false), opts);

  return {
    /** The eye at the end of the people row. */
    showButton: controls.show,
    /** The look chip, under the people row. */
    chip: controls.chip,
    layer: layer.element,
    /** A session's link opened: hear its pointers and looks, and send ours on it. */
    attach(l: AirLink, ids: { session: string; me: string }): () => void {
      const off = l.on(heard);
      const mine = { link: l, session: ids.session, me: ids.me };
      link = mine;
      return () => {
        off();
        if (link === mine) link = null;
      };
    },
    /** The session as the people row shows it: who is here (names and colours), and whether it is on. */
    render(v: PointerPeopleView): void {
      const on = v.phase === "on";
      const was = people;
      people = new Map(on ? v.people.filter((p) => !p.me).map((p) => [p.id, { name: p.name, colour: p.colour }]) : []);
      for (const id of was.keys()) if (!people.has(id)) tracks.gone(id);
      others = people.size;
      controls.render({ on, others });
      if (!on) {
        link = null;
        before = null;
        pending = null;
        stopAim?.();
        stopAim = null;
        tracks.clear();
        layer.draw([]);
        return;
      }
      wake(); // someone who left is taken away at the next frame
    },
    /** Everything taken off the page (tests). */
    dispose(): void {
      listen.abort();
      stopFrames?.();
      stopAim?.();
      layer.element.remove();
    },
  };
}

export type LivePointers = ReturnType<typeof livePointers>;
