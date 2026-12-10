// The live design rules the browser and the server must both keep: the
// limits, and the pen (who may edit) as a table of worked cases. This file is
// the contract between packages/live (pen.ts, the browser's model) and the
// server's live_pen / live_step functions (supabase/migrations/*_live.sql,
// LV1b): both run every case in PEN_CASES and must give the same answer.
// packages/live/rules-cases.json is this table written out for the server's
// Python tests (packages/live/test/rules.test.ts keeps it equal to this file).
//
// One pen per design: at most one person may change the design at a time,
// and the server checks every step against the pen and the step numbers.
// Everyone else sees each step live and rebuilds it with their own kernel.

/** Limits both sides keep. Times in milliseconds, sizes in UTF-8 bytes of the message's JSON text. */
export const LIVE_LIMITS = {
  /** The pen holder's browser says it is still there this often (live_touch). */
  heartbeatMs: 5_000,
  /** A holder not heard from for longer than this loses the pen (no heartbeat and no step): the tab closed or the connection dropped. */
  releaseMs: 15_000,
  /** A holder who has made no step for at least this long may have the pen taken by someone who asked for it. */
  idleOfferMs: 60_000,
  /** Largest step message; a bigger change is sent as the whole project in chunks. */
  stepBytes: 200 * 1024,
  /** Largest piece of project text in one chunk (the chunk message adds at most chunkOverheadBytes around it). */
  chunkTextBytes: 192 * 1024,
  /** What a chunk message may add around its text (names, numbers, hash). */
  chunkOverheadBytes: 8 * 1024,
  /** Most chunks one whole project is sent in: 64 MB (MAX_PROJECT_BYTES) at chunkTextBytes each, rounded up. */
  chunksMax: 342,
  /** Largest pointer, look, hello or bye message. */
  airBytes: 1024,
  /** Largest pen message. */
  penBytes: 8 * 1024,
  /** Most people in one session, the owner included. */
  membersMax: 32,
  /** Steps one session may send per second and per hour (server rate caps). */
  stepsPerSecond: 10,
  stepsPerHour: 2_000,
  /** Pointers one person sends per second at most; a receiver drops a sender going faster than pointersDropAbove. */
  pointersPerSecond: 8,
  pointersDropAbove: 20,
  /** Longest step label ("Extrude 1"), in characters. */
  labelChars: 200,
  /** Longest person's name shown in the people row, in characters. */
  nameChars: 60,
} as const;

/** What the server keeps about a session's pen (live_sessions + live_members). Times are milliseconds. */
export interface PenState {
  /** Who started the session. Always a member; may always take the pen back. */
  owner: string;
  /** Everyone in the session, the owner included, in the order they joined. */
  members: string[];
  /** Who holds the pen, or null when nobody does. */
  holder: string | null;
  /** When the pen last changed hands (or was let go). */
  since: number;
  /** When the holder was last heard from: a heartbeat, a step or getting the pen. */
  seenAt: number;
  /** When the last step was accepted (0 before the first). */
  stepAt: number;
  /** Who is asking for the pen, first asker first. Never holds the holder. */
  asks: string[];
  /** The number of the last step accepted (0 before the first). The next must be lastSeq + 1. */
  lastSeq: number;
}

/** What someone asks of the pen, or a step they send. */
export type PenAction =
  /** Ask for the pen. A free pen is given at once. */
  | { kind: "ask"; who: string }
  /** Stop asking. */
  | { kind: "cancel"; who: string }
  /** The holder hands the pen to another member. */
  | { kind: "give"; who: string; to: string }
  /** Take the pen: the owner always; someone who asked once the holder has made no step for idleOfferMs; anyone when it is free. */
  | { kind: "take"; who: string }
  /** The holder lets go. */
  | { kind: "release"; who: string }
  /** A heartbeat: keeps the holder's pen. */
  | { kind: "touch"; who: string }
  /** A step numbered `seq`. */
  | { kind: "step"; who: string; seq: number };

/** Why the server refuses an action. Nothing changes except a lapsed pen being let go. */
export type PenRefusal =
  /** The caller isn't in this session. */
  | "not-member"
  /** Only the pen holder may do this (give, release, step). */
  | "not-holder"
  /** The caller already holds the pen (ask, take). */
  | "already-holder"
  /** give: the one to get it isn't in this session, or is the giver. */
  | "bad-receiver"
  /** take: someone holds the pen, the caller isn't the owner, and the holder made a step less than idleOfferMs ago (or the caller hasn't asked). */
  | "holder-busy"
  /** step: not the next number. */
  | "bad-seq";

export type PenResult = { ok: true; state: PenState } | { ok: false; why: PenRefusal; state: PenState };

/** One worked case: the state before, the time and action, and what must come out. */
export interface PenCase {
  name: string;
  before: PenState;
  now: number;
  action: PenAction;
  /** The state after, or the refusal and the state after (only a lapsed pen let go). */
  after: PenResult;
}

const T0 = 1_000_000;
const base: PenState = { owner: "ann", members: ["ann", "bob", "cat"], holder: "ann", since: T0, seenAt: T0, stepAt: 0, asks: [], lastSeq: 0 };
const s = (over: Partial<PenState>): PenState => ({ ...base, ...over });
const ok = (state: PenState): PenResult => ({ ok: true, state });
const no = (why: PenRefusal, state: PenState): PenResult => ({ ok: false, why, state });
const { releaseMs, idleOfferMs } = LIVE_LIMITS;

/**
 * The worked cases, each reasoned out by hand in its name. Three people: ann (owner), bob, cat; dan is not in the
 * session. Times count from T0 = 1,000,000 ms. LV1b's SQL tests must run every one of these and get the same answer.
 */
export const PEN_CASES: readonly PenCase[] = [
  // Steps: only the holder, numbers strictly one more.
  { name: "holder sends step 1 first: accepted, seen and stepped now", before: base, now: T0 + 500, action: { kind: "step", who: "ann", seq: 1 }, after: ok(s({ lastSeq: 1, seenAt: T0 + 500, stepAt: T0 + 500 })) },
  { name: "holder sends step 4 after 3: accepted", before: s({ lastSeq: 3 }), now: T0 + 10, action: { kind: "step", who: "ann", seq: 4 }, after: ok(s({ lastSeq: 4, seenAt: T0 + 10, stepAt: T0 + 10 })) },
  { name: "holder skips a number (5 after 3): refused", before: s({ lastSeq: 3 }), now: T0 + 10, action: { kind: "step", who: "ann", seq: 5 }, after: no("bad-seq", s({ lastSeq: 3 })) },
  { name: "holder repeats a number (3 after 3): refused", before: s({ lastSeq: 3 }), now: T0 + 10, action: { kind: "step", who: "ann", seq: 3 }, after: no("bad-seq", s({ lastSeq: 3 })) },
  { name: "holder sends step 0 first: refused", before: base, now: T0 + 10, action: { kind: "step", who: "ann", seq: 0 }, after: no("bad-seq", base) },
  { name: "member without the pen sends the next step: refused", before: s({ lastSeq: 3 }), now: T0 + 10, action: { kind: "step", who: "bob", seq: 4 }, after: no("not-holder", s({ lastSeq: 3 })) },
  { name: "outsider sends a step: refused", before: base, now: T0 + 10, action: { kind: "step", who: "dan", seq: 1 }, after: no("not-member", base) },
  { name: "step when nobody holds the pen: refused", before: s({ holder: null }), now: T0 + 10, action: { kind: "step", who: "ann", seq: 1 }, after: no("not-holder", s({ holder: null })) },
  { name: "holder's step at exactly releaseMs since last heard: still holds, accepted", before: base, now: T0 + releaseMs, action: { kind: "step", who: "ann", seq: 1 }, after: ok(s({ lastSeq: 1, seenAt: T0 + releaseMs, stepAt: T0 + releaseMs })) },
  { name: "holder's step 1 ms past releaseMs: the pen lapsed first, refused and let go", before: base, now: T0 + releaseMs + 1, action: { kind: "step", who: "ann", seq: 1 }, after: no("not-holder", s({ holder: null, since: T0 + releaseMs + 1 })) },

  // Heartbeats.
  { name: "holder's heartbeat moves seenAt only", before: s({ stepAt: T0 }), now: T0 + 5_000, action: { kind: "touch", who: "ann" }, after: ok(s({ stepAt: T0, seenAt: T0 + 5_000 })) },
  { name: "heartbeat from someone else changes nothing", before: base, now: T0 + 5_000, action: { kind: "touch", who: "bob" }, after: ok(base) },
  { name: "heartbeat from an outsider: refused", before: base, now: T0 + 5_000, action: { kind: "touch", who: "dan" }, after: no("not-member", base) },
  { name: "holder's heartbeat 1 ms too late: lapsed, the heartbeat is from someone without the pen", before: base, now: T0 + releaseMs + 1, action: { kind: "touch", who: "ann" }, after: ok(s({ holder: null, since: T0 + releaseMs + 1 })) },

  // Asking.
  { name: "bob asks while ann holds: bob joins the asks", before: base, now: T0 + 100, action: { kind: "ask", who: "bob" }, after: ok(s({ asks: ["bob"] })) },
  { name: "cat asks after bob: asks keep their order", before: s({ asks: ["bob"] }), now: T0 + 100, action: { kind: "ask", who: "cat" }, after: ok(s({ asks: ["bob", "cat"] })) },
  { name: "bob asks twice: no second place", before: s({ asks: ["bob", "cat"] }), now: T0 + 100, action: { kind: "ask", who: "bob" }, after: ok(s({ asks: ["bob", "cat"] })) },
  { name: "holder asks: refused", before: base, now: T0 + 100, action: { kind: "ask", who: "ann" }, after: no("already-holder", base) },
  { name: "outsider asks: refused", before: base, now: T0 + 100, action: { kind: "ask", who: "dan" }, after: no("not-member", base) },
  { name: "bob asks for a free pen: gets it at once", before: s({ holder: null, asks: ["cat", "bob"] }), now: T0 + 100, action: { kind: "ask", who: "bob" }, after: ok(s({ holder: "bob", since: T0 + 100, seenAt: T0 + 100, asks: ["cat"] })) },
  { name: "bob asks 1 ms after ann's pen lapsed: lapsed pen is free, bob gets it", before: base, now: T0 + releaseMs + 1, action: { kind: "ask", who: "bob" }, after: ok(s({ holder: "bob", since: T0 + releaseMs + 1, seenAt: T0 + releaseMs + 1 })) },
  { name: "bob cancels his ask", before: s({ asks: ["bob", "cat"] }), now: T0 + 100, action: { kind: "cancel", who: "bob" }, after: ok(s({ asks: ["cat"] })) },
  { name: "cancel with no ask open changes nothing", before: s({ asks: ["cat"] }), now: T0 + 100, action: { kind: "cancel", who: "bob" }, after: ok(s({ asks: ["cat"] })) },
  { name: "outsider cancels: refused", before: base, now: T0 + 100, action: { kind: "cancel", who: "dan" }, after: no("not-member", base) },

  // Giving.
  { name: "ann gives to bob who asked: bob holds, his ask goes, cat's stays", before: s({ asks: ["bob", "cat"], stepAt: T0 + 50, lastSeq: 2 }), now: T0 + 200, action: { kind: "give", who: "ann", to: "bob" }, after: ok(s({ holder: "bob", since: T0 + 200, seenAt: T0 + 200, asks: ["cat"], stepAt: T0 + 50, lastSeq: 2 })) },
  { name: "ann gives to cat who didn't ask: allowed", before: s({ asks: ["bob"] }), now: T0 + 200, action: { kind: "give", who: "ann", to: "cat" }, after: ok(s({ holder: "cat", since: T0 + 200, seenAt: T0 + 200, asks: ["bob"] })) },
  { name: "bob without the pen gives it to cat: refused", before: base, now: T0 + 200, action: { kind: "give", who: "bob", to: "cat" }, after: no("not-holder", base) },
  { name: "ann gives to an outsider: refused", before: base, now: T0 + 200, action: { kind: "give", who: "ann", to: "dan" }, after: no("bad-receiver", base) },
  { name: "ann gives to herself: refused", before: base, now: T0 + 200, action: { kind: "give", who: "ann", to: "ann" }, after: no("bad-receiver", base) },
  { name: "ann gives 1 ms after her pen lapsed: refused, let go", before: base, now: T0 + releaseMs + 1, action: { kind: "give", who: "ann", to: "bob" }, after: no("not-holder", s({ holder: null, since: T0 + releaseMs + 1 })) },

  // Letting go.
  { name: "holder lets go: nobody holds, asks stay", before: s({ asks: ["cat"] }), now: T0 + 300, action: { kind: "release", who: "ann" }, after: ok(s({ holder: null, since: T0 + 300, asks: ["cat"] })) },
  { name: "bob without the pen lets go: refused", before: base, now: T0 + 300, action: { kind: "release", who: "bob" }, after: no("not-holder", base) },

  // Taking.
  { name: "owner takes back from bob at once", before: s({ holder: "bob", stepAt: T0 + 10, asks: ["ann", "cat"] }), now: T0 + 20, action: { kind: "take", who: "ann" }, after: ok(s({ holder: "ann", since: T0 + 20, seenAt: T0 + 20, stepAt: T0 + 10, asks: ["cat"] })) },
  { name: "owner takes while holding: refused", before: base, now: T0 + 20, action: { kind: "take", who: "ann" }, after: no("already-holder", base) },
  { name: "bob asked, ann's last step exactly idleOfferMs ago (seen since): bob takes", before: s({ asks: ["bob"], stepAt: T0 + 1_000, seenAt: T0 + 1_000 + idleOfferMs - 5_000 }), now: T0 + 1_000 + idleOfferMs, action: { kind: "take", who: "bob" }, after: ok(s({ holder: "bob", since: T0 + 1_000 + idleOfferMs, seenAt: T0 + 1_000 + idleOfferMs, stepAt: T0 + 1_000, asks: [] })) },
  { name: "bob asked, ann's last step 1 ms short of idleOfferMs: refused", before: s({ asks: ["bob"], stepAt: T0 + 1_000, seenAt: T0 + 1_000 + idleOfferMs - 5_000 }), now: T0 + 1_000 + idleOfferMs - 1, action: { kind: "take", who: "bob" }, after: no("holder-busy", s({ asks: ["bob"], stepAt: T0 + 1_000, seenAt: T0 + 1_000 + idleOfferMs - 5_000 })) },
  { name: "bob asked, ann got the pen idleOfferMs ago and never stepped: bob takes", before: s({ asks: ["bob"], seenAt: T0 + idleOfferMs - 1_000 }), now: T0 + idleOfferMs, action: { kind: "take", who: "bob" }, after: ok(s({ holder: "bob", since: T0 + idleOfferMs, seenAt: T0 + idleOfferMs, asks: [] })) },
  { name: "ann got the pen after her last step; idle counts from getting it: refused 1 ms short", before: s({ asks: ["bob"], since: T0 + 5_000, stepAt: T0, seenAt: T0 + 5_000 + idleOfferMs - 5_000 }), now: T0 + 5_000 + idleOfferMs - 1, action: { kind: "take", who: "bob" }, after: no("holder-busy", s({ asks: ["bob"], since: T0 + 5_000, stepAt: T0, seenAt: T0 + 5_000 + idleOfferMs - 5_000 })) },
  { name: "cat didn't ask, ann idle for long: refused", before: s({ asks: ["bob"], seenAt: T0 + idleOfferMs + 9_000 }), now: T0 + idleOfferMs + 10_000, action: { kind: "take", who: "cat" }, after: no("holder-busy", s({ asks: ["bob"], seenAt: T0 + idleOfferMs + 9_000 })) },
  { name: "cat takes a free pen without asking: allowed", before: s({ holder: null, asks: ["bob"] }), now: T0 + 50, action: { kind: "take", who: "cat" }, after: ok(s({ holder: "cat", since: T0 + 50, seenAt: T0 + 50, asks: ["bob"] })) },
  { name: "outsider takes a free pen: refused", before: s({ holder: null }), now: T0 + 50, action: { kind: "take", who: "dan" }, after: no("not-member", s({ holder: null })) },
  { name: "cat takes 1 ms after ann's pen lapsed: free, cat gets it", before: base, now: T0 + releaseMs + 1, action: { kind: "take", who: "cat" }, after: ok(s({ holder: "cat", since: T0 + releaseMs + 1, seenAt: T0 + releaseMs + 1 })) },

  // Step numbers carry on across holders.
  { name: "bob, given the pen after step 7, sends 8: accepted", before: s({ holder: "bob", lastSeq: 7, since: T0, seenAt: T0 }), now: T0 + 40, action: { kind: "step", who: "bob", seq: 8 }, after: ok(s({ holder: "bob", lastSeq: 8, seenAt: T0 + 40, stepAt: T0 + 40 })) },
  { name: "ann, who just lost the pen to bob, sends 8: refused", before: s({ holder: "bob", lastSeq: 7 }), now: T0 + 40, action: { kind: "step", who: "ann", seq: 8 }, after: no("not-holder", s({ holder: "bob", lastSeq: 7 })) },
];
