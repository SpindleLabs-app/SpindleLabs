// What the pen offers this person right now (LV2a), pure: from the pen as last heard, who is here and two times this
// browser measured itself, it says which one-tap action the pen button gives, what the pen chip under the people row
// says (and its one button), and when that changes by itself. No clock, no network, no page: LiveSession (apps/fission
// live-session.ts) feeds it and packages/ui live-pen.ts draws it.
//
// Times are this browser's own (performance-style milliseconds, any origin), never the server's, so a clock that is
// wrong by minutes changes nothing. Both waits only ever err late, never early:
// - Idle: the server lets someone who asked take the pen once the holder has made no step for idleOfferMs since the
//   later of getting the pen and their last step. `quietSince` is when this browser last HEARD either (the pen moving,
//   or a step), which is always after the server's own moment, so the offer never comes before the server agrees.
// - Away: the server lets a holder's pen go once nothing (heartbeat or step) was heard from them for releaseMs. Their
//   presence leaving is seen here after their last heartbeat reached the server, so `awaySince` + releaseMs is after
//   the server's lapse. If the server lapsed it sooner, asking gives a free pen at once anyway.
// Should a take still be refused (a step this browser missed, the holder back), LiveSession says so in plain words.

import { LIVE_LIMITS } from "./rules.ts";

/** What this browser knows of the pen at `now`. Ids are the session's member ids. */
export interface PenSight {
  me: string;
  /** Who started the session: may always take the pen back. */
  owner: string;
  holder: string | null;
  /** Who is asking, first asker first. */
  asks: readonly string[];
  /** When this browser last heard the pen move or a step arrive (its own clock). */
  quietSince: number;
  /** When this browser first missed the holder from the people here, or null while they are here (or nobody holds). */
  awaySince: number | null;
  now: number;
  /** A person's short name for the chip ("Ada"). */
  name(id: string): string;
}

/** A one-tap pen request: what LiveSession sends as live_pen. */
export type PenTap = { action: "ask" | "cancel" | "take" | "release" } | { action: "give"; to: string };

/** The pen button in the people row: one tap, its label (also its tooltip) and whether it shows as pressed (asking). */
export interface PenButton {
  tap: PenTap;
  label: string;
  pressed: boolean;
}

/** Why the chip shows; the page keys its look (and tests) on it. */
export type PenChipKind = "asked-me" | "waiting" | "idle" | "away" | "free";

/** The pen chip under the people row: words and at most one button. */
export interface PenChip {
  kind: PenChipKind;
  words: string;
  act: { tap: PenTap; label: string } | null;
  /** The person whose short name opens the words (the first asker, "asked-me" only): shown highlighted, pressed for their email. */
  who?: { id: string; name: string };
}

export interface PenOffer {
  button: PenButton | null;
  chip: PenChip | null;
  /** When (this browser's clock) the offer changes by itself; null when only news can change it. */
  changesAt: number | null;
}

export const PEN_WORDS = {
  ask: (holder: string) => `Ask ${holder} for the pen`,
  stopAsking: "Stop asking for the pen",
  take: "Take the pen",
  takeBack: "Take the pen back",
  give: (to: string) => `Hand the pen to ${to}`,
  handOver: "Hand over",
  stop: "Stop asking",
  askedMe: (who: string, more: number) => (more === 0 ? `${who} asks for the pen` : `${who} and ${more} more ask for the pen`),
  waiting: (holder: string) => `Asked ${holder} for the pen`,
  idle: (holder: string) => `${holder} hasn't edited for a minute`,
  away: (holder: string) => `${holder}'s connection dropped`,
  free: "Nobody has the pen",
} as const;

/** What the pen offers `s.me` at `s.now`. */
export function penOffer(s: PenSight): PenOffer {
  const { me, holder } = s;
  if (holder === me) {
    // The holder is never among the asks (the server's rule; packages/account's penFrom refuses a pen that breaks it).
    const asker = s.asks[0];
    if (asker === undefined) return { button: null, chip: null, changesAt: null };
    const give: PenTap = { action: "give", to: asker };
    const who = s.name(asker);
    return {
      button: { tap: give, label: PEN_WORDS.give(who), pressed: false },
      chip: { kind: "asked-me", words: PEN_WORDS.askedMe(who, s.asks.length - 1), act: { tap: give, label: PEN_WORDS.handOver }, who: { id: asker, name: who } },
      changesAt: null,
    };
  }
  const take: PenTap = { action: "take" };
  if (holder === null) {
    return { button: { tap: take, label: PEN_WORDS.take, pressed: false }, chip: { kind: "free", words: PEN_WORDS.free, act: { tap: take, label: PEN_WORDS.take } }, changesAt: null };
  }
  const them = s.name(holder);
  const lapseAt = s.awaySince === null ? null : s.awaySince + LIVE_LIMITS.releaseMs;
  if (lapseAt !== null && s.now > lapseAt) {
    return { button: { tap: take, label: PEN_WORDS.take, pressed: false }, chip: { kind: "away", words: PEN_WORDS.away(them), act: { tap: take, label: PEN_WORDS.take } }, changesAt: null };
  }
  // Before the lapse the offer is as if they were here, and changes once it passes (1 ms after, as the server's rule).
  const later = (t: number | null) => (lapseAt === null ? t : t === null ? lapseAt + 1 : Math.min(t, lapseAt + 1));
  if (me === s.owner) return { button: { tap: take, label: PEN_WORDS.takeBack, pressed: false }, chip: null, changesAt: later(null) };
  if (!s.asks.includes(me)) return { button: { tap: { action: "ask" }, label: PEN_WORDS.ask(them), pressed: false }, chip: null, changesAt: later(null) };
  const idleAt = s.quietSince + LIVE_LIMITS.idleOfferMs;
  if (s.now >= idleAt) {
    return { button: { tap: take, label: PEN_WORDS.take, pressed: false }, chip: { kind: "idle", words: PEN_WORDS.idle(them), act: { tap: take, label: PEN_WORDS.take } }, changesAt: later(null) };
  }
  const cancel: PenTap = { action: "cancel" };
  return {
    button: { tap: cancel, label: PEN_WORDS.stopAsking, pressed: true },
    chip: { kind: "waiting", words: PEN_WORDS.waiting(them), act: { tap: cancel, label: PEN_WORDS.stop } },
    changesAt: later(idleAt),
  };
}
