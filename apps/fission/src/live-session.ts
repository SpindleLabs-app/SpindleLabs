// One tab's live design session (LV1e), with no page: starting one, joining by a link, who is here, who holds the pen,
// leaving, stopping, and the plain words for every refusal. live.ts puts it on the page (packages/ui live-share.ts and
// live-people.ts draw `view()`); the design itself (sending steps while we hold the pen, following them otherwise) is the
// Design hook's (apps/fission live-design.ts, LV1d), called here as `hold` and `follow` whenever the pen moves.
//
// Everything the server says is checked by packages/account's liveApi; the link (packages/live LiveLink) brings
// presence, the pen and notices. Requests answered after the person moved on (stopped while starting, left while
// joining) are dropped, and a session started for nobody is stopped again, so nothing lingers on the server.

import type { DataResult, JoinAnswer, LiveState, PenAnswer, RemoveAnswer, StartAnswer, StateAnswer } from "@fission/account";
import { type EndReason, type HelloMessage, type LinkNotice, type LiveMessage, type PenMessage, type PenOffer, type PenTap, type TransportStatus, penOffer } from "@fission/live";

/** A Design hook's report on following (LV1d live-design.ts); a structural copy so neither file imports the other. */
export type DesignFollowStatus = { state: "live" | "catching-up" | "syncing" } | { state: "watch-only"; reason: "kernel" };

/** What the session needs of a LiveLink. */
export interface SessionLink {
  on(listener: (m: LiveMessage) => void): () => void;
  onStatus(listener: (s: TransportStatus) => void): () => void;
  onNotice(listener: (n: LinkNotice) => void): () => void;
  status(): TransportStatus;
  people(): HelloMessage[];
  /** Listens to these members' own air topics (their pointers, looks and presence): the members live_state lists. */
  listenTo(members: readonly string[]): void;
  pen(): PenMessage | null;
  /** Asks the server to change the pen (live_pen); the answer's pen is taken by the link as any newer pen is. */
  penCall(action: PenTap["action"], to?: string | null): Promise<DataResult<PenAnswer>>;
  close(): void;
}

/** The Design hook (LV1d): each call starts sending or following and gives back how to stop. */
export interface DesignLive<L> {
  hold(link: L): () => void;
  follow(link: L, onStatus: (s: DesignFollowStatus) => void): () => void;
}

type Plain<S extends string> = DataResult<{ status: S }>;

/** The requests a session makes (packages/account liveApi). */
export interface SessionCalls {
  start(designName: string): Promise<DataResult<StartAnswer>>;
  join(token: string): Promise<DataResult<JoinAnswer>>;
  state(session: string): Promise<DataResult<StateAnswer>>;
  leave(session: string): Promise<Plain<"left" | "owner" | "not-member" | "gone" | "off" | "other-tab">>;
  /** "removed" may carry the session's new link's token (the old link no longer lets anyone new in). */
  remove(session: string, member: string): Promise<DataResult<RemoveAnswer>>;
  stop(session: string): Promise<Plain<"stopped" | "not-owner" | "gone">>;
}

export interface SessionDeps<L extends SessionLink> {
  calls: SessionCalls;
  /** Opens the link to a session (realtime socket, calls, kernel release). `name` is ours as presence shows it. */
  connect(o: { session: string; topic: string; me: string; name: string }): L;
  design?: DesignLive<L>;
  /** Keeps or forgets the tab's session token, so a reload rejoins (live-switch.ts). */
  keep(token: string | null): void;
  /** The join link's address for a token. */
  address(token: string): string;
  /** A timer; gives back how to cancel it. */
  later(ms: number, run: () => void): () => void;
  /**
   * The pen's clock (LV2a): this browser's own time, for how long the holder has been quiet or away, and a timer for
   * when the pen's offer changes by itself or a pen note goes. Absent (tests of other things): Date.now, and the offer
   * changes only with news.
   */
  clock?: { now(): number; later(ms: number, run: () => void): () => void };
}

export type LivePhase = "off" | "starting" | "joining" | "on";
export type LiveRole = "owner" | "member";
/** The people row's dot: connecting (grey), live (green), catching-up (amber), watch-only (a different kernel: Reload). */
export type LiveDot = "connecting" | "live" | "catching-up" | "watch-only";

export interface LivePerson {
  id: string;
  name: string;
  /** Their sign-in email, shown when their name is pressed in the pen chip; null when the server didn't say. */
  email: string | null;
  initials: string;
  /** 0-31, the session's colour for this person (packages/ui live-people.ts LIVE_COLOURS). */
  colour: number;
  me: boolean;
  owner: boolean;
  pen: boolean;
}

export interface LiveView {
  phase: LivePhase;
  role: LiveRole | null;
  designName: string;
  /** The join link (the session's starter only: the token is only ever given to them). */
  link: string | null;
  /** Here now, in the order they joined (stable: nobody jumps about as the pen moves). */
  people: LivePerson[];
  dot: LiveDot;
  /** The last thing to say: why something was refused, or why the session ended. Null when there is nothing. */
  words: string | null;
  /** A request is on its way (Stop, Leave, Remove): their buttons wait. */
  busy: boolean;
  /** What the pen offers us now (packages/live pen-offer.ts): the people row's pen button and the pen chip. Null when not in a session. */
  pen: PenOffer | null;
  /** A short word about the pen (it came to us, someone took it, a request refused), shown for PEN_NOTE_MS. */
  penNote: { id: number; words: string } | null;
  /** A pen request is on its way: the pen button and chip wait. */
  penBusy: boolean;
}

/** How long after a "members" notice the people are read again (several joining at once make one read). */
export const MEMBERS_READ_MS = 250;
/** Most a name shows (the server keeps up to 60 characters). */
const NAME_SHOWN = 40;

export const START_WORDS: Readonly<Record<Exclude<StartAnswer["status"], "started">, string>> = {
  off: "Live design isn't switched on for your account yet.",
  held: "Your account can't start live sessions right now.",
  bad: "This design couldn't be shared live. Give it a name and try again.",
  full: "You already have 3 live sessions open, the most at once. Stop one to start another.",
  daily: "You've started 30 live sessions today, the most a day allows. Try again tomorrow.",
};
export const JOIN_WORDS: Readonly<Record<Exclude<JoinAnswer["status"], "joined" | "already">, string>> = {
  gone: "This live session has ended, or the link isn't complete.",
  removed: "You were removed from this session.",
  full: "This live session is full (32 people). Ask its owner to make room.",
  off: "Live design isn't switched on for your account yet.",
  held: "Your account can't join live sessions right now.",
};
/** The same account joined from another tab or browser: that page has the session now, this one leaves it. */
export const OTHER_TAB_WORDS = "You opened this live session in another tab or browser, so it closed here. Carry on there.";
export const ENDED_WORDS: Readonly<Record<EndReason, string | null>> & Readonly<Record<Exclude<EndReason, "left">, string>> = {
  left: null,
  ended: "This live session has ended.",
  gone: "This live session has ended.",
  removed: "You were removed from this session.",
  off: "Live design was switched off for your account.",
  "other-tab": OTHER_TAB_WORDS,
};
export const NETWORK_WORDS: Readonly<Record<"offline" | "unavailable" | "rejected" | "malformed" | "storage", string>> = {
  offline: "Couldn't reach SpindleLabs. Check your internet connection and try again.",
  unavailable: "The live service is having trouble right now. Please try again in a moment.",
  rejected: "The live service didn't accept that. Please sign in again and retry.",
  malformed: "The live service gave an answer SpindleLabs didn't understand. Please try again later.",
  storage: "This browser wouldn't keep your sign-in (private browsing, or site storage turned off).",
};
export const SIGNED_OUT_WORDS = "You're signed out. Sign in again to design live with others.";
export const SIGNED_OUT_LEFT_WORDS = "You signed out, so you left the live session.";
export const STOP_FIRST_WORDS = "You started this session, so it ends when you leave. Stop it for everyone instead.";
export const NOT_OWNER_WORDS = "Only the person who started this session can do that.";
export const REMOVE_REFUSED_WORDS = "That person couldn't be removed. They may have left already.";

/**
 * While we ask for the pen, how often the pen is read again (live_state), ms. A hand-over's broadcast can be lost (a
 * dropped connection, or, as on 12 Dec 2026, a broadcast the link couldn't read): without this an asker who was given
 * the pen would wait for ever, and the server would let it go once our missing heartbeat ran past 15 s. 3 s keeps a
 * lost hand-over well inside that, at one small read every 3 s only while asking.
 */
export const PEN_ASK_CHECK_MS = 3000;

/** How long a pen note shows, ms. */
export const PEN_NOTE_MS = 4000;
export const PEN_NOTES = {
  yours: "You have the pen",
  tookBack: (owner: string) => `${owner} took the pen back`,
  took: (who: string) => `${who} took the pen`,
  lapsed: "You were away, so the pen was let go",
  busy: (holder: string) => `${holder} just changed something, so they keep the pen for now`,
  left: (who: string) => `${who} has left, so you still have the pen`,
} as const;

/** The first word of a shown name ("Ada Lovelace": "Ada"), for the pen's short sentences. */
export const firstName = (name: string) => name.split(" ")[0];

/** Initials for a name: the first letters of its first and last words ("Ada Lovelace": "AL"), one for one word, "?" for none. */
export function initials(name: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return "?";
  const first = (w: string) => Array.from(w)[0].toUpperCase();
  return words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
}

/** A name as shown: trimmed, at most NAME_SHOWN characters, "Someone" for none. */
export function shownName(name: string | null): string {
  const t = (name ?? "").trim().replace(/\s+/g, " ");
  if (!t) return "Someone";
  const chars = Array.from(t);
  return chars.length > NAME_SHOWN ? chars.slice(0, NAME_SHOWN - 1).join("") + "…" : t;
}

const failureWords = (r: { kind: "signed-out" } | { kind: "failed"; reason: keyof typeof NETWORK_WORDS }) => (r.kind === "signed-out" ? SIGNED_OUT_WORDS : NETWORK_WORDS[r.reason]);

interface Joined<L> {
  session: string;
  me: string;
  token: string | null;
  link: L;
  state: LiveState;
  /** The pen as best known: the newest rev of live_state's and the link's. */
  penRev: number;
  penHolder: string | null;
  penAsks: readonly string[];
  /** Our clock when we last heard the pen change hands or a step arrive. */
  quietSince: number;
  /** Our clock when we first missed the holder from the people here (null while here, or nobody else holds). */
  awaySince: number | null;
  /** We gave or let go of the pen ourselves (no note when it leaves us). */
  myMove: boolean;
  penBusy: boolean;
  penNote: { id: number; words: string } | null;
  cancelNote: (() => void) | null;
  holding: boolean | null;
  stopDesign: (() => void) | null;
  follow: DesignFollowStatus | null;
  unhook: (() => void)[];
  cancelRead: (() => void) | null;
  reading: boolean;
  /** The next pen read while we ask (PEN_ASK_CHECK_MS), or null. */
  cancelAskCheck: (() => void) | null;
  /** The link has been open at least once (a later reopen reads the pen and people again). */
  wasOpen: boolean;
}

export class LiveSession<L extends SessionLink> {
  private readonly deps: SessionDeps<L>;
  private phase: LivePhase = "off";
  private role: LiveRole | null = null;
  private now: Joined<L> | null = null;
  private words: string | null = null;
  private busy = false;
  /** Counts pen notes over every session, so each note has its own id. */
  private noteId = 0;
  private cancelOffer: (() => void) | null = null;
  /** Counts up whenever the person moves on: an answer for an older count is stale. */
  private gen = 0;
  private readonly listeners = new Set<(v: LiveView) => void>();

  constructor(deps: SessionDeps<L>) {
    this.deps = deps;
  }

  onChange(listener: (v: LiveView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  view(): LiveView {
    const j = this.now;
    return {
      phase: this.phase,
      role: this.role,
      designName: j?.state.designName ?? "",
      link: j?.token ? this.deps.address(j.token) : null,
      people: j ? this.peopleOf(j) : [],
      dot: j ? this.dotOf(j) : "connecting",
      words: this.words,
      busy: this.busy,
      pen: j ? this.offerOf(j) : null,
      penNote: j?.penNote ?? null,
      penBusy: j?.penBusy ?? false,
    };
  }

  /** Looks at the pen's offer again now (the pen's clock was moved on: browser tests). */
  recheck(): void {
    if (this.phase === "on") this.changed();
  }

  /** Forgets the last words (the panel was closed, or a notice dismissed). */
  clearWords(): void {
    if (this.words === null) return;
    this.words = null;
    this.changed();
  }

  /** Starts a session for the open design; we hold the pen. Ignored unless off. */
  async start(designName: string): Promise<void> {
    if (this.phase !== "off") return;
    const gen = this.begin("starting");
    const r = await this.deps.calls.start(designName);
    if (gen !== this.gen) {
      // Moved on meanwhile: a session started for nobody is stopped again.
      if (r.kind === "ok" && r.value.status === "started") void this.deps.calls.stop(r.value.session);
      return;
    }
    if (r.kind !== "ok") return this.fail(failureWords(r));
    if (r.value.status !== "started") return this.fail(START_WORDS[r.value.status]);
    await this.enter(gen, r.value.session, r.value.me, r.value.token);
  }

  /** Joins by a link's token (also how a reload comes back to its session). Ignored unless off. */
  async join(token: string): Promise<void> {
    if (this.phase !== "off") return;
    const gen = this.begin("joining");
    const r = await this.deps.calls.join(token);
    if (gen !== this.gen) return;
    if (r.kind !== "ok") return this.fail(failureWords(r));
    if (r.value.status !== "joined" && r.value.status !== "already") {
      this.deps.keep(null);
      return this.fail(JOIN_WORDS[r.value.status]);
    }
    await this.enter(gen, r.value.session, r.value.me, token);
  }

  /** Leaves (anyone but the starter, who stops it instead). */
  async leave(): Promise<void> {
    // On means in a session: `now` is set.
    if (this.phase !== "on" || this.busy) return;
    const j = this.now!;
    if (this.role === "owner") return this.say(STOP_FIRST_WORDS);
    this.setBusy(true);
    const r = await this.deps.calls.leave(j.session);
    if (j !== this.now) return;
    this.setBusy(false);
    if (r.kind !== "ok") return this.say(failureWords(r));
    if (r.value.status === "owner") return this.say(STOP_FIRST_WORDS);
    // Another tab of ours has the session: we're out here, and it stays in there.
    if (r.value.status === "other-tab") return this.end(OTHER_TAB_WORDS);
    // left, not-member, gone, off: we're out either way.
    this.end(null);
  }

  /** Stops the session for everyone (its starter only). */
  async stop(): Promise<void> {
    if (this.phase !== "on" || this.busy) return;
    const j = this.now!;
    if (this.role !== "owner") return this.say(NOT_OWNER_WORDS);
    this.setBusy(true);
    const r = await this.deps.calls.stop(j.session);
    if (j !== this.now) return;
    this.setBusy(false);
    if (r.kind !== "ok") return this.say(failureWords(r));
    if (r.value.status === "not-owner") return this.say(NOT_OWNER_WORDS);
    this.end(null);
  }

  /** Takes someone out of the session (its starter only); they can't come back with the same link. */
  async remove(member: string): Promise<void> {
    if (this.phase !== "on" || this.busy) return;
    const j = this.now!;
    if (member === j.me) return;
    if (this.role !== "owner") return this.say(NOT_OWNER_WORDS);
    this.setBusy(true);
    const r = await this.deps.calls.remove(j.session, member);
    if (j !== this.now) return;
    this.setBusy(false);
    if (r.kind !== "ok") return this.say(failureWords(r));
    if (r.value.status === "gone") return this.end(ENDED_WORDS.gone);
    if (r.value.status === "not-owner") return this.say(NOT_OWNER_WORDS);
    if (r.value.status !== "removed") return this.say(REMOVE_REFUSED_WORDS);
    // The session has a new link: show it and keep it for a reload (the old one lets back only people already in).
    if (r.value.token && j.token !== null) {
      j.token = r.value.token;
      this.deps.keep(j.token);
    }
    // Gone from the people at once; live_state confirms.
    j.state = { ...j.state, members: j.state.members.filter((m) => m.id !== member) };
    this.changed();
    this.readMembers(j, 0);
  }

  /** Signed out (here or in another tab): out of any session, and a start or join on its way is dropped. */
  signedOut(): void {
    // The tab's kept token goes too, even when out of a session (a rejoin that failed keeps it): LV7 C1.
    this.deps.keep(null);
    if (this.phase === "off") return;
    if (this.now) return this.end(SIGNED_OUT_LEFT_WORDS);
    this.gen++;
    this.fail(SIGNED_OUT_LEFT_WORDS);
  }

  // ---- inside ----

  private begin(phase: "starting" | "joining"): number {
    this.phase = phase;
    this.words = null;
    this.changed();
    return ++this.gen;
  }

  private fail(words: string) {
    this.phase = "off";
    this.role = null;
    this.words = words;
    this.changed();
  }

  private say(words: string) {
    this.words = words;
    this.changed();
  }

  private setBusy(b: boolean) {
    this.busy = b;
    this.changed();
  }

  /** In: read who is here (for our name and the design's), then open the link. */
  private async enter(gen: number, session: string, me: string, token: string) {
    const s = await this.deps.calls.state(session);
    if (gen !== this.gen) return;
    if (s.kind !== "ok") return this.fail(failureWords(s));
    if (s.value.status !== "ok") {
      this.deps.keep(null);
      return this.fail(s.value.status === "off" ? ENDED_WORDS.off : s.value.status === "other-tab" ? OTHER_TAB_WORDS : ENDED_WORDS.gone);
    }
    const state = s.value;
    const mine = state.members.find((m) => m.id === me);
    const owner = state.owner === me;
    const link = this.deps.connect({ session, topic: state.topic, me, name: shownName(mine?.name ?? null) });
    const j: Joined<L> = {
      session, me, token: owner ? token : null, link, state, penRev: state.pen.rev, penHolder: state.pen.holder,
      penAsks: state.pen.asks, quietSince: this.clockNow(), awaySince: null, myMove: false, penBusy: false, penNote: null, cancelNote: null,
      holding: null, stopDesign: null, follow: null, unhook: [], cancelRead: null, reading: false, cancelAskCheck: null, wasOpen: false,
    };
    this.now = j;
    this.phase = "on";
    this.role = owner ? "owner" : "member";
    this.deps.keep(token);
    j.unhook.push(
      link.on((m) => {
        if (j !== this.now) return;
        if (m.type === "pen") return this.penHeard(j, m);
        // A step (or a piece of a big change) is the holder at work: the idle wait starts again.
        if (m.type === "step" || m.type === "chunk") return void (j.quietSince = this.clockNow());
        if (m.type === "hello" || m.type === "bye") {
          // Someone new to us: their name and colour come from live_state.
          if (m.type === "hello" && !j.state.members.some((x) => x.id === m.user)) this.readMembers(j, MEMBERS_READ_MS);
          this.changed();
        }
      }),
      link.onStatus((st) => {
        if (j !== this.now) return;
        if (st === "open") {
          // Opened again after a drop: broadcasts sent meanwhile (the pen, people) never came, so read them.
          if (j.wasOpen) this.readMembers(j, 0);
          j.wasOpen = true;
        }
        this.changed();
      }),
      link.onNotice((n) => {
        if (j !== this.now) return;
        if (n.kind === "members") this.readMembers(j, MEMBERS_READ_MS);
        else if (n.kind === "ended") this.end(ENDED_WORDS[n.reason], false);
        else if (n.kind === "refused") this.say(n.words);
      }),
    );
    const pen = link.pen();
    if (pen) this.penHeard(j, pen, false, true);
    this.design(j);
    this.changed();
  }

  /** A newer pen: who holds it and who asks. `tell` false while a caller tells once itself; `first` on joining (no note). */
  private penHeard(j: Joined<L>, pen: { rev: number; holder: string | null; asks: readonly string[] }, tell = true, first = false) {
    if (pen.rev <= j.penRev) return; // the same pen or an older one arriving late
    j.penRev = pen.rev;
    j.penAsks = pen.asks;
    const was = j.penHolder;
    j.penHolder = pen.holder;
    if (was !== pen.holder) {
      j.quietSince = this.clockNow();
      j.awaySince = null;
      if (!first) this.penMoved(j, was, pen.holder);
    }
    this.design(j);
    if (tell) this.changed();
  }

  /** The pen changed hands while we watched: a note for us if it came to us, or was taken from us. */
  private penMoved(j: Joined<L>, was: string | null, now: string | null) {
    if (now === j.me) return this.note(j, PEN_NOTES.yours);
    if (was !== j.me) return;
    const mine = j.myMove;
    j.myMove = false;
    if (mine) return; // we handed it over or let go: the pen's flight says it
    if (now === null) return this.note(j, PEN_NOTES.lapsed);
    const who = firstName(this.nameOf(j, now));
    this.note(j, now === j.state.owner ? PEN_NOTES.tookBack(who) : PEN_NOTES.took(who));
  }

  /** One tap on the pen button or chip: asks the server, and says plainly what it refused. */
  async pen(tap: PenTap): Promise<void> {
    if (this.phase !== "on") return;
    const j = this.now!;
    if (j.penBusy) return;
    j.penBusy = true;
    const to = tap.action === "give" ? tap.to : null;
    if (tap.action === "give" || tap.action === "release") j.myMove = true;
    this.changed();
    const r = await j.link.penCall(tap.action, to);
    if (j !== this.now) return;
    j.penBusy = false;
    if (r.kind !== "ok") {
      j.myMove = false;
      this.note(j, failureWords(r));
    } else if (r.value.status === "holder-busy") this.note(j, PEN_NOTES.busy(firstName(this.nameOf(j, j.penHolder))));
    else if (r.value.status === "bad-receiver") {
      j.myMove = false;
      this.note(j, PEN_NOTES.left(firstName(this.nameOf(j, to))));
    } else if (r.value.status === "bad") this.note(j, NETWORK_WORDS.malformed);
    // ok: the pen comes with the answer (or already came); not-holder, already-holder: the pen had moved on and the
    // answer's pen shows where; gone, off: the link ends the session and says why.
    this.changed();
  }

  private nameOf(j: Joined<L>, id: string | null): string {
    return shownName(j.state.members.find((m) => m.id === id)?.name ?? null);
  }

  /** A pen note for PEN_NOTE_MS (a new one replaces it); it belongs to this session and goes with it. */
  private note(j: Joined<L>, words: string) {
    j.cancelNote?.();
    j.penNote = { id: ++this.noteId, words };
    const clock = this.deps.clock;
    j.cancelNote = clock
      ? clock.later(PEN_NOTE_MS, () => {
          j.penNote = null;
          j.cancelNote = null;
          this.changed(); // (a session's note timer is cancelled as it ends)
        })
      : null;
  }

  private clockNow(): number {
    return this.deps.clock ? this.deps.clock.now() : Date.now();
  }

  /** The holder missed from the people here (only while our own link is open: closed, we can't tell). */
  private lookForHolder(j: Joined<L>) {
    // (Kept for anyone, ourselves included; the offer only reads it for someone else holding.)
    const h = j.penHolder;
    const missed = j.link.status() === "open" && !j.link.people().some((p) => p.user === h);
    if (!missed) j.awaySince = null;
    else if (j.awaySince === null) j.awaySince = this.clockNow();
  }

  private offerOf(j: Joined<L>): PenOffer {
    this.lookForHolder(j);
    return penOffer({
      me: j.me, owner: j.state.owner, holder: j.penHolder, asks: j.penAsks, quietSince: j.quietSince, awaySince: j.awaySince, now: this.clockNow(),
      name: (id) => firstName(this.nameOf(j, id)),
    });
  }

  /** Holds while the pen is ours, follows otherwise; swaps only when that changes. */
  private design(j: Joined<L>) {
    const hook = this.deps.design;
    const holding = j.penHolder === j.me;
    if (!hook || j.holding === holding) return;
    j.stopDesign?.();
    j.holding = holding;
    j.follow = null;
    j.stopDesign = holding
      ? hook.hold(j.link)
      : hook.follow(j.link, (s) => {
          if (j !== this.now || j.holding !== false) return;
          j.follow = s;
          this.changed();
        });
  }

  /** Reads the people again after `ms` (one read for several notices; a read on its way is followed by one more). */
  private readMembers(j: Joined<L>, ms: number) {
    if (j.cancelRead) return;
    j.cancelRead = this.deps.later(ms, async () => {
      if (j !== this.now) return;
      if (j.reading) {
        j.cancelRead = null;
        return this.readMembers(j, MEMBERS_READ_MS);
      }
      j.reading = true;
      j.cancelRead = null;
      const s = await this.deps.calls.state(j.session);
      j.reading = false;
      if (j !== this.now) return;
      if (s.kind !== "ok") return; // the people stay as they were; the next notice reads again
      if (s.value.status !== "ok") {
        const why = s.value.status === "off" ? "off" : s.value.status === "not-member" ? "removed" : s.value.status === "other-tab" ? "other-tab" : "gone";
        return this.end(ENDED_WORDS[why]);
      }
      j.state = s.value;
      j.link.listenTo(s.value.members.map((m) => m.id));
      this.penHeard(j, s.value.pen, false);
      this.changed();
    });
  }

  /** Out of the session: the link closed (unless it closed itself), the design let go, the token forgotten. */
  private end(words: string | null, closeLink = true) {
    // Only ever called in a session (every caller checks `now` first).
    const j = this.now!;
    this.now = null;
    this.gen++;
    for (const u of j.unhook) u();
    j.cancelRead?.();
    j.cancelAskCheck?.();
    j.stopDesign?.();
    if (closeLink) j.link.close();
    this.deps.keep(null);
    this.phase = "off";
    this.role = null;
    this.busy = false;
    this.words = words;
    j.cancelNote?.();
    this.changed();
  }

  private peopleOf(j: Joined<L>): LivePerson[] {
    const here = new Set(j.link.people().map((p) => p.user));
    here.add(j.me);
    return [...j.state.members]
      .filter((m) => here.has(m.id))
      .sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1))
      .map((m) => ({ id: m.id, name: shownName(m.name), email: m.email ?? null, initials: initials(m.name), colour: m.colour, me: m.id === j.me, owner: m.id === j.state.owner, pen: m.id === j.penHolder }));
  }

  private dotOf(j: Joined<L>): LiveDot {
    if (j.follow?.state === "watch-only") return "watch-only";
    if (j.link.status() !== "open") return "connecting";
    if (j.follow && j.follow.state !== "live") return "catching-up";
    return "live";
  }

  /** While we ask for the pen (and don't hold it), the pen is read again every PEN_ASK_CHECK_MS; otherwise not. */
  private askCheck(j: Joined<L>) {
    const clock = this.deps.clock;
    const asking = j.penHolder !== j.me && j.penAsks.includes(j.me);
    if (!asking || !clock) {
      j.cancelAskCheck?.();
      j.cancelAskCheck = null;
      return;
    }
    if (j.cancelAskCheck) return;
    j.cancelAskCheck = clock.later(PEN_ASK_CHECK_MS, () => {
      j.cancelAskCheck = null;
      if (j === this.now) this.readMembers(j, 0);
    });
  }

  private changed() {
    if (this.now) this.askCheck(this.now);
    const v = this.view();
    // The offer changes by itself (the holder quiet for a minute, or away long enough): looked at again then.
    this.cancelOffer?.();
    this.cancelOffer = null;
    const at = v.pen?.changesAt ?? null;
    const clock = this.deps.clock;
    if (at !== null && clock) this.cancelOffer = clock.later(Math.max(0, at - clock.now()), () => ((this.cancelOffer = null), this.changed()));
    for (const l of this.listeners) l(v);
  }
}
