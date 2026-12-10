// The pen: who may change a live design. A pure model of the rules in
// rules.ts (the same rules the server's live_pen and live_step keep, LV1b),
// with no clock and no network: every call takes the time and gives a new
// state. The server is the judge; the browser uses this to say what will
// happen before it asks (the pen chip, "Take the pen"), and the tests use it
// as the model the server must match.
//
// Invariant: at most one holder, ever, because a state has one `holder`
// field and every action is judged one at a time (the server takes a row
// lock). Only the holder's steps are accepted, numbered strictly one more.

import { LIVE_LIMITS, type PenAction, type PenResult, type PenState } from "./rules.ts";

/** `state` as it stands at `now`: a holder not heard from for longer than releaseMs has let go. */
export function settle(state: PenState, now: number): PenState {
  if (state.holder !== null && now - state.seenAt > LIVE_LIMITS.releaseMs) return { ...state, holder: null, since: now };
  return state;
}

/** True when `who`, having asked, may take the pen from its holder now (the holder has made no step for idleOfferMs). */
export function mayTakeIdle(state: PenState, who: string, now: number): boolean {
  const s = settle(state, now);
  return s.holder !== null && s.holder !== who && s.asks.includes(who) && now - Math.max(s.since, s.stepAt) >= LIVE_LIMITS.idleOfferMs;
}

/** `state` with `who` holding the pen from `now`, and no longer asking. */
function hand(state: PenState, who: string, now: number): PenState {
  return { ...state, holder: who, since: now, seenAt: now, asks: state.asks.filter((a) => a !== who) };
}

/**
 * Judges `action` at time `now` (milliseconds, never earlier than the state's own times). A lapsed pen is let go
 * first, whatever the action; a refusal changes nothing else.
 */
export function penAction(state: PenState, action: PenAction, now: number): PenResult {
  const s = settle(state, now);
  const refuse = (why: Extract<PenResult, { ok: false }>["why"]): PenResult => ({ ok: false, why, state: s });
  const { who } = action;
  if (!s.members.includes(who)) return refuse("not-member");
  switch (action.kind) {
    case "step":
      if (s.holder !== who) return refuse("not-holder");
      if (action.seq !== s.lastSeq + 1) return refuse("bad-seq");
      return { ok: true, state: { ...s, lastSeq: action.seq, seenAt: now, stepAt: now } };
    case "touch":
      return { ok: true, state: s.holder === who ? { ...s, seenAt: now } : s };
    case "ask":
      if (s.holder === who) return refuse("already-holder");
      if (s.holder === null) return { ok: true, state: hand(s, who, now) };
      return { ok: true, state: s.asks.includes(who) ? s : { ...s, asks: [...s.asks, who] } };
    case "cancel":
      return { ok: true, state: s.asks.includes(who) ? { ...s, asks: s.asks.filter((a) => a !== who) } : s };
    case "give":
      if (s.holder !== who) return refuse("not-holder");
      if (action.to === who || !s.members.includes(action.to)) return refuse("bad-receiver");
      return { ok: true, state: hand(s, action.to, now) };
    case "release":
      if (s.holder !== who) return refuse("not-holder");
      return { ok: true, state: { ...s, holder: null, since: now } };
    case "take":
      if (s.holder === who) return refuse("already-holder");
      if (s.holder === null || who === s.owner || mayTakeIdle(s, who, now)) return { ok: true, state: hand(s, who, now) };
      return refuse("holder-busy");
  }
}
