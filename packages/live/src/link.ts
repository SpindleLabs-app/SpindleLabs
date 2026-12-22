// One browser's link to a live session (LV1c): the Transport the rest of live design talks to, built on two private
// Realtime channels and the session's database calls (packages/account's liveApi, LV1b).
//
// - `live:<topic>:steps` (listen only): the server's broadcasts. `step` carries an envelope {session, seq, part, of,
//   author, at, message} whose `message` is the step's (or big change's chunk's) exact text; author and at in the
//   envelope are the truth. An envelope too big for Realtime says `fetch: true` instead and the piece is fetched with
//   live_since. `pen` is the pen as it stands (newer rev wins), `synced` says a full copy reached step seq (a head),
//   `members` that someone joined or left, `moved` that someone was removed (the session moved to a new topic: fetch
//   it with live_state, or learn that it was us), `ended` that the owner stopped it.
// - `live:<topic>:air:<member id>`, one for each member (LV7c): pointers, "look here", and presence (who is here,
//   their name and kernel). We send and track only on our own, which the server lets nobody else send or track on
//   (Realtime checks that when each joins, and carries no sender), and listen to each other member's (listenTo: the
//   members live_state lists). So whatever arrives on a member's topic is that member's: a pointer, look or presence
//   claiming anyone else is dropped. Nothing on it is trusted for the design: it is only drawn.
// - Steps are sent with live_step in order, one at a time. "busy" (the server's rate cap) never loses a step: it waits
//   and tries again, longer each time. An answer lost on the way (we can't know if the step was kept) is settled by
//   reading the step back. "sync-needed" pauses sending until the holder posts a fresh copy (resend).
// - Pointers go at most 4 a second, the latest one winning, and never twice in a row to the same place (the Free plan
//   counts every message once per person hearing it); they are the first thing dropped, never steps.
// - While we hold the pen, a heartbeat (live_pen touch) keeps it every LIVE_LIMITS.heartbeatMs.
//
// No page and no Realtime library here: the socket is an interface (realtime.ts wraps @supabase/realtime-js), so every
// path is tested in node with a seeded fake (test/fake-live.ts).

import type { LiveApi, LivePen, StoredStep } from "@fission/account";
import { encodeMessage, parseMessage, type ChunkMessage, type HelloMessage, type LiveMessage, type PenMessage, type PointerMessage, type StepMessage } from "./messages.ts";
import { LIVE_LIMITS } from "./rules.ts";
import type { Transport, TransportStatus } from "./transport.ts";

/** The database calls a link makes (packages/account's liveApi has exactly these). */
export type LiveCalls = Pick<LiveApi, "since" | "sync" | "sendStep" | "pen" | "state">;

/** A clock and timers, so tests can run hours of a session in milliseconds. */
export interface Clock {
  now(): number;
  /** Runs `run` once after `ms`; gives a function that cancels it. */
  after(ms: number, run: () => void): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, run) => {
    const t = setTimeout(run, ms);
    return () => clearTimeout(t);
  },
};

/** joining: asked to join (or rejoining after a drop); joined: hearing everything; closed: left for good. */
export type ChannelState = "joining" | "joined" | "closed";

/** One private Realtime channel. */
export interface LiveChannel {
  onBroadcast(listener: (event: string, payload: unknown) => void): void;
  /** The whole presence state (key -> what each of that key's connections tracked) each time it changes. */
  onPresence(listener: (state: Record<string, unknown[]>) => void): void;
  onState(listener: (state: ChannelState) => void): void;
  /** Sends a broadcast to the others on the channel. Never throws. */
  send(event: string, payload: Record<string, unknown>): void;
  /** Says who we are on the channel (again after each rejoin). Never throws. */
  track(payload: Record<string, unknown>): void;
  leave(): void;
}

/**
 * Opens private channels: the topic is the whole name (live:<topic>:steps). `presenceKey` only on our own air topic
 * (we track there); `listen` hears a channel's presence without tracking (another member's air topic).
 */
export interface LiveSocket {
  open(topic: string, presenceKey: string | null, listen?: boolean): LiveChannel;
  close(): void;
}

export interface LinkOptions {
  session: string;
  topic: string;
  /** Our member id in this session (live_members.id, never an account id). */
  me: string;
  /** Our name and kernel release, as presence shows them. */
  name: string;
  kernel: string;
  socket: LiveSocket;
  calls: LiveCalls;
  clock?: Clock;
}

/** Why a link closed for good. */
/** "other-tab": the same person joined from another tab or browser since, and that page has the session now. */
export type EndReason = "left" | "ended" | "removed" | "gone" | "off" | "other-tab";

export type LinkNotice =
  /** live_step kept this piece. */
  | { kind: "sent"; seq: number; part: number; at: number; copy: boolean }
  /** live_step refused it: nothing queued after it is sent; `words` say it plainly. */
  | { kind: "refused"; seq: number; status: string; words: string }
  /** The server needs a fresh full copy before step `seq` (resend with the copy's chunks first). */
  | { kind: "sync-needed"; seq: number }
  /** The server has been too busy to keep our changes for WAITING_AFTER_MS (`words` say so), or no longer is (null). */
  | { kind: "waiting"; words: string | null }
  /** Someone joined or left: fetch the people (live_state). */
  | { kind: "members" }
  | { kind: "ended"; reason: EndReason };

/**
 * At least this long between two pointers (4 a second). Supabase's Free plan allows 2 million Realtime messages a month,
 * each one counted once for every person hearing it: two people pointing nonstop at 4 a second is about 58,000 an hour
 * (each of the 2 senders' 14,400 sent plus 14,400 heard), so the month lasts about 35 hours of nonstop pointing.
 */
export const POINTER_GAP_MS = 250;
/** The first wait after "busy" or a lost answer; doubles each time up to RETRY_MAX_MS. */
export const RETRY_FIRST_MS = 250;
export const RETRY_MAX_MS = 4_000;
/** How long one piece is answered "busy" before the holder is told that their changes are waiting (it goes on trying). */
export const WAITING_AFTER_MS = 10_000;
/** Said then: the design is still theirs, and nothing they did is lost. */
export const WAITING_WORDS = "The live service is full right now, so the others can't see your latest changes yet. They'll be sent as soon as there's room. Keep this page open.";
/** Most pages one catch-up reads (20 MB of steps at most are kept since a copy: 10 pages of 2 MB). */
export const MAX_PAGES = 64;
/** Times a copy is started again when a newer one replaces it while being read. */
export const COPY_TRIES = 3;

const REFUSAL_WORDS: Record<string, string> = {
  "not-holder": "Someone else has the pen now, so your last change wasn't shared.",
  "not-member": "You're no longer in this live session.",
  "bad-seq": "Your design got out of step with the session. Loading the shared copy.",
  "bad-part": "A big change didn't arrive whole. Loading the shared copy.",
  "too-big": "That change is too big to share live.",
  bad: "That change couldn't be read by the server.",
  gone: "This live session has ended.",
  off: "Live design isn't switched on for your account.",
  "other-tab": "This live session is open in another tab or browser of yours now.",
};

/** A refusal from live_step in plain words. "busy" and "sync-needed" are never shown: they are handled. */
export function refusalWords(status: string): string {
  return REFUSAL_WORDS[status] ?? "Your change couldn't be shared.";
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const exactKeys = (v: Record<string, unknown>, want: readonly string[]) => Object.keys(v).length === want.length && want.every((k) => Object.hasOwn(v, k));
const isWhole = (v: unknown, min = 0): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A step or chunk's text with the server's facts: it must read as a step or chunk of this session numbered `seq`
 * (a chunk also `part` of `of`, a step part 0 of 1), and a step takes the server's author and time.
 */
export function pieceFrom(session: string, seq: number, part: number, of: number, author: string, at: number, text: string): StepMessage | ChunkMessage | null {
  const p = parseMessage(text);
  if (!p.ok) return null;
  const m = p.message;
  if (m.type === "step") {
    if (m.session !== session || m.seq !== seq || part !== 0 || of !== 1) return null;
    return { ...m, author, at };
  }
  if (m.type === "chunk") {
    if (m.session !== session || m.seq !== seq || m.part !== part || m.of !== of) return null;
    return m;
  }
  return null;
}

/** A step broadcast's envelope: the piece, a piece to fetch, or null when it isn't one of ours or doesn't read. */
export function envelopeFrom(session: string, payload: unknown): { piece: StepMessage | ChunkMessage } | { fetch: { seq: number; part: number; of: number } } | null {
  if (!isObj(payload)) return null;
  const fetch = Object.hasOwn(payload, "fetch");
  if (!exactKeys(payload, ["session", "seq", "part", "of", "author", "at", fetch ? "fetch" : "message"])) return null;
  const { seq, part, of, author, at } = payload;
  if (payload.session !== session || !isWhole(seq) || !isWhole(of, 1) || of > LIVE_LIMITS.chunksMax || !isWhole(part) || part >= of) return null;
  if (typeof author !== "string" || !UUID.test(author) || !isWhole(at)) return null;
  if (fetch) return payload.fetch === true ? { fetch: { seq, part, of } } : null;
  if (typeof payload.message !== "string") return null;
  const piece = pieceFrom(session, seq, part, of, author, at, payload.message);
  return piece ? { piece } : null;
}

/**
 * A steps-topic broadcast as the database wrote it. Supabase's realtime.send puts the message's own id into every object
 * payload that has none, as `id` (a random UUID), so everyone hears that one extra field (seen on the live project,
 * 12 Dec 2026: every step, pen and notice was refused for it, and changes came only with the 30 s check). That field is
 * taken off here; anything else about the payload is checked as strictly as before. An `id` that isn't a UUID is not
 * realtime.send's: refused (null).
 */
export function withoutMessageId(payload: unknown): unknown {
  if (!isObj(payload) || !Object.hasOwn(payload, "id")) return payload;
  const { id, ...rest } = payload;
  return typeof id === "string" && UUID.test(id) ? rest : null;
}

/** A pen broadcast (or a pen from a call's answer) as a pen message of this session, or null. */
export function penMessageFrom(session: string, payload: unknown): PenMessage | null {
  let text: string;
  try {
    text = JSON.stringify(payload);
  } catch {
    return null;
  }
  if (typeof text !== "string") return null;
  const p = parseMessage(text);
  return p.ok && p.message.type === "pen" && p.message.session === session ? p.message : null;
}

const penOf = (session: string, pen: LivePen): PenMessage => ({ type: "pen", session, rev: pen.rev, holder: pen.holder, since: pen.since, asks: [...pen.asks] });

/** What a catch-up brought: the pieces in order and the last step the server has. */
export interface CatchUp {
  lastSeq: number;
  messages: LiveMessage[];
}

interface Outgoing {
  seq: number;
  part: number;
  text: string;
  /** A piece of a full copy (numbered with the server's last step), not of a change. */
  copy: boolean;
  /** A chunk (of a copy or a big change), not a step. */
  chunk: boolean;
}

/** Ways a link ended that come from the server's answers. */
const ENDING: Record<string, EndReason> = { gone: "gone", "not-member": "removed", off: "off", "other-tab": "other-tab" };

export class LiveLink implements Transport {
  readonly session: string;
  readonly me: string;
  private topic: string;
  private readonly name: string;
  private readonly kernel: string;
  private readonly socket: LiveSocket;
  private readonly calls: LiveCalls;
  private readonly clock: Clock;

  // (Set by join(), in the constructor and on each move.)
  private steps!: LiveChannel;
  /** Our own air topic: the only one we send and track on. */
  private air!: LiveChannel;
  /** Each other member's air topic, by member id: only listened to. */
  private ears = new Map<string, LiveChannel>();
  /** The members to listen to (listenTo), kept to listen again on a new topic. */
  private listening: string[] = [];
  private joined!: { steps: boolean; air: boolean };
  private state: TransportStatus = "connecting";
  private endReason: EndReason | null = null;

  private listeners = new Set<(m: LiveMessage) => void>();
  private statusListeners = new Set<(s: TransportStatus) => void>();
  private headListeners = new Set<(seq: number) => void>();
  private noticeListeners = new Set<(n: LinkNotice) => void>();

  private penNow: PenMessage | null = null;
  private stopBeat: (() => void) | null = null;
  /** Who is here, by member id, each heard only on that member's own air topic. */
  private here = new Map<string, HelloMessage>();

  private outbox: Outgoing[] = [];
  private sending = false;
  /** When the piece now first in the outbox was first answered "busy", and whether that has been said. */
  private busySince: number | null = null;
  private waitSaid = false;
  private paused = false;
  private retryMs = RETRY_FIRST_MS;
  private stopRetry: (() => void) | null = null;
  /** The piece the server last asked a fresh copy for, and whether a copy was sent since. */
  private syncAsk: { seq: number; part: number; resent: boolean } | null = null;

  /** The newest pointer waiting for its gap (set only alongside a timer that sends it; a drop clears both). */
  private pointer: PointerMessage | null = null;
  private pointerAt = -Infinity;
  /** The place of the last pointer sent on this connection (whole tenths of a mm), so a repeat isn't sent. */
  private pointerSent: string | null = null;
  private stopPointer: (() => void) | null = null;

  /** Pieces from the server that failed their checks (stays 0 unless something is wrong). */
  refused = 0;

  constructor(o: LinkOptions) {
    this.session = o.session;
    this.me = o.me;
    this.topic = o.topic;
    this.name = o.name;
    this.kernel = o.kernel;
    this.socket = o.socket;
    this.calls = o.calls;
    this.clock = o.clock ?? realClock;
    this.join();
  }

  // ---- Transport ----

  /** Sends a pointer, "look here", hello or bye on the air topic (steps go by post, the pen by penCall). */
  send(message: LiveMessage) {
    if (this.isClosed()) return;
    if (message.type === "pointer") {
      this.pointer = message; // the latest wins
      this.flushPointer();
      return;
    }
    if (message.type !== "look" && message.type !== "hello" && message.type !== "bye") return;
    const payload = this.airPayload(message);
    if (payload && this.state === "open") this.air.send("air", payload);
  }

  on(listener: (m: LiveMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onStatus(listener: (s: TransportStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  status(): TransportStatus {
    return this.state;
  }

  /** Leaves for good (the session goes on for the others). */
  close() {
    this.end("left");
  }

  // ---- more than Transport ----

  /** Word that the session has reached a step (a `synced` broadcast, or a catch-up's last step). */
  onHead(listener: (seq: number) => void): () => void {
    this.headListeners.add(listener);
    return () => this.headListeners.delete(listener);
  }

  onNotice(listener: (n: LinkNotice) => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  /** Why the link closed, or null while it is not closed. */
  ended(): EndReason | null {
    return this.endReason;
  }

  /** The pen as we last heard it (the highest rev), or null before any word. */
  pen(): PenMessage | null {
    return this.penNow;
  }

  /** Who is here now (presence), us included, by member id. */
  people(): HelloMessage[] {
    return [...this.here.values()];
  }

  /**
   * The session as the server has it now (live_state): its last step, the step of its copy (null: none yet) and who
   * is in it. Its pen is taken as any newer pen is (so a holder that has heard nothing else starts its heartbeat).
   * Null when it can't be read now; a session that has gone ends the link.
   */
  async serverState(): Promise<{ lastSeq: number; syncSeq: number | null; members: { id: string; name: string | null }[] } | null> {
    const r = await this.calls.state(this.session);
    if (r.kind !== "ok") return null;
    const a = r.value;
    if (a.status !== "ok") {
      const why = ENDING[a.status];
      if (why) this.end(why);
      return null;
    }
    this.takePen(penOf(this.session, a.pen));
    this.listenTo(a.members.map((m) => m.id));
    return { lastSeq: a.lastSeq, syncSeq: a.syncSeq, members: a.members.map((m) => ({ id: m.id, name: m.name })) };
  }

  /**
   * Listens to these members' air topics (the members live_state lists; us and repeats skipped) and stops listening
   * to anyone else's: whoever is no longer listened to is no longer here.
   */
  listenTo(members: readonly string[]) {
    if (this.isClosed()) return;
    const want = [...new Set(members)].filter((id) => id !== this.me && UUID.test(id));
    this.listening = want;
    for (const [id, ear] of [...this.ears]) {
      if (want.includes(id)) continue;
      ear.leave();
      this.ears.delete(id);
      this.heard(id, null);
    }
    for (const id of want) if (!this.ears.has(id)) this.listen(id);
  }

  /** Steps and chunks waiting to be sent (or being sent). */
  waiting(): number {
    return this.outbox.length;
  }

  /** Asks the server to change the pen; the answer's pen is taken if it is newer. Gives the call's answer. */
  async penCall(action: "ask" | "cancel" | "give" | "take" | "release", to: string | null = null) {
    const r = await this.calls.pen(this.session, action, to);
    this.penAnswer(r);
    return r;
  }

  /**
   * Queues a change to send after what is waiting: one step, or a big change's chunks (numbered as the next step).
   * The outcome of each piece comes as a notice.
   */
  post(messages: readonly (StepMessage | ChunkMessage)[]) {
    this.queue(messages, false, false);
  }

  /** Queues a full copy of the design (its chunks, numbered with the server's last step), e.g. the first at seq 0. */
  postCopy(chunks: readonly ChunkMessage[]) {
    this.queue(chunks, true, false);
  }

  /** After "sync-needed": sends a fresh copy's chunks before what was waiting, and carries on. */
  resend(first: readonly ChunkMessage[]) {
    this.queue(first, true, true);
  }

  private queue(messages: readonly (StepMessage | ChunkMessage)[], copy: boolean, front: boolean) {
    if (this.isClosed()) return;
    const pieces = messages.map((m) => ({ seq: m.seq, part: m.type === "chunk" ? m.part : 0, text: encodeMessage(m), copy, chunk: m.type === "chunk" }));
    if (!front) {
      this.outbox.push(...pieces);
      this.pump();
      return;
    }
    // In front of everything waiting; a piece already out stays first, as its answer is still to come.
    this.outbox.splice(this.sending && !this.stopRetry ? 1 : 0, 0, ...pieces);
    if (this.syncAsk) this.syncAsk.resent = true;
    this.paused = false;
    this.pump();
  }

  /** Drops everything waiting to be sent (after a refusal, the holder starts again from a fresh copy). */
  clearOutbox() {
    if (this.stopRetry) {
      // Waiting to try again: nothing is out, so the waiting piece goes too.
      this.stopRetry();
      this.stopRetry = null;
      this.sending = false;
    }
    if (!this.sending) this.outbox = [];
    else this.outbox.splice(1); // its answer is still to come
    this.paused = false;
    this.waitOver();
  }

  /**
   * The steps and chunks after step `after`, read page by page. When they're older than the server's copy, the copy
   * and the steps after it. Null when the server can't be reached or answers oddly (try again later).
   */
  async catchUp(after: number): Promise<CatchUp | null> {
    const r = await this.readSince(after + 1);
    if (r === "sync") return this.fullSync();
    return r;
  }

  /** The server's full copy (as chunks) and every step after it. Null when there's no copy yet or no answer. */
  async fullSync(): Promise<CatchUp | null> {
    for (let attempt = 0; attempt < COPY_TRIES; attempt++) {
      const copy = await this.readCopy();
      if (copy === null) return null;
      if (copy === "again") continue;
      const after = await this.readSince(copy.seq + 1);
      if (after === null) return null;
      if (after === "sync") continue; // a newer copy came while we read: start again
      return { lastSeq: after.lastSeq, messages: [...copy.chunks, ...after.messages] };
    }
    return null;
  }

  // ---- inside ----

  /** (A method, so a check after an await reads the state as it is then.) */
  private isClosed(): boolean {
    return this.state === "closed";
  }

  private join() {
    this.joined = { steps: false, air: false };
    const topic = this.topic;
    const steps = this.socket.open(`live:${topic}:steps`, null);
    const air = this.socket.open(`live:${topic}:air:${this.me}`, this.me);
    this.steps = steps;
    this.air = air;
    steps.onBroadcast((event, payload) => {
      if (this.steps === steps) this.fromSteps(event, payload);
    });
    // Our own topic: only we send on it (and Realtime doesn't echo), so only our own presence is read there.
    air.onPresence((state) => {
      if (this.air === air) this.fromPresence(this.me, state);
    });
    steps.onState((s) => {
      if (this.steps === steps) this.channelState("steps", s);
    });
    air.onState((s) => {
      if (this.air !== air) return;
      if (s === "joined") air.track({ user: this.me, name: this.name, kernel: this.kernel });
      this.channelState("air", s);
    });
    for (const id of this.listening) this.listen(id);
  }

  /** Listens to member `id`'s air topic on the current topic. */
  private listen(id: string) {
    const ear = this.socket.open(`live:${this.topic}:air:${id}`, null, true);
    this.ears.set(id, ear);
    ear.onBroadcast((event, payload) => {
      if (this.ears.get(id) === ear && event === "air") this.fromAir(id, payload);
    });
    ear.onPresence((state) => {
      if (this.ears.get(id) === ear) this.fromPresence(id, state);
    });
  }

  /** Stops listening to everyone (the link ends, or moves to a new topic and listens again there). */
  private deafen() {
    for (const [id, ear] of [...this.ears]) {
      ear.leave();
      this.ears.delete(id);
      this.heard(id, null);
    }
  }

  private channelState(which: "steps" | "air", s: ChannelState) {
    if (this.isClosed()) return;
    this.joined[which] = s === "joined";
    this.setStatus(this.joined.steps && this.joined.air ? "open" : "connecting");
  }

  private setStatus(s: TransportStatus) {
    if (this.state === s || this.state === "closed") return;
    this.state = s;
    if (s !== "open") this.dropPointer();
    for (const l of [...this.statusListeners]) l(s);
  }

  private emit(m: LiveMessage) {
    for (const l of [...this.listeners]) l(m);
  }

  private notice(n: LinkNotice) {
    for (const l of [...this.noticeListeners]) l(n);
  }

  private end(reason: EndReason) {
    if (this.isClosed()) return;
    this.endReason = reason;
    this.stopBeat?.();
    this.stopBeat = null;
    this.stopRetry?.();
    this.stopRetry = null;
    this.dropPointer();
    this.outbox = [];
    this.steps.leave();
    this.air.leave();
    this.deafen();
    this.socket.close();
    this.setStatus("closed");
    this.notice({ kind: "ended", reason });
    this.listeners.clear();
    this.headListeners.clear();
  }

  private fromSteps(event: string, heard: unknown) {
    const payload = withoutMessageId(heard);
    if (event === "step") {
      const e = envelopeFrom(this.session, payload);
      if (e === null) this.refused++;
      else if ("piece" in e) this.emit(e.piece);
      else void this.fetchPiece(e.fetch.seq, e.fetch.part);
    } else if (event === "pen") {
      const p = penMessageFrom(this.session, payload);
      if (p) this.takePen(p);
      else this.refused++;
    } else if (event === "synced") {
      if (isObj(payload) && exactKeys(payload, ["session", "seq"]) && payload.session === this.session && isWhole(payload.seq)) {
        const seq = payload.seq;
        for (const l of [...this.headListeners]) l(seq);
      } else this.refused++;
    } else if (event === "members" || event === "moved" || event === "ended") {
      if (!isObj(payload) || !exactKeys(payload, ["session"]) || payload.session !== this.session) {
        this.refused++;
        return;
      }
      if (event === "members") this.notice({ kind: "members" });
      else if (event === "ended") this.end("ended");
      else void this.moved();
    }
  }

  /** A piece too big to broadcast: read it back with live_since. (If it's gone, the gap brings a catch-up.) */
  private async fetchPiece(seq: number, part: number) {
    if (seq < 1) return;
    const r = await this.calls.since(this.session, seq, part);
    if (r.kind !== "ok" || r.value.status !== "ok") return;
    const row = r.value.steps[0];
    if (!row || row.seq !== seq || row.part !== part) return;
    const piece = this.fromStored(row);
    if (piece && this.state !== "closed") this.emit(piece);
  }

  private fromStored(row: StoredStep): StepMessage | ChunkMessage | null {
    const piece = pieceFrom(this.session, row.seq, row.part, row.of, row.author, row.at, row.message);
    if (!piece) this.refused++;
    return piece;
  }

  /** Someone was removed and the session moved to a new topic: follow it, or learn it was us. */
  private async moved() {
    for (let tries = 0; tries < 5 && !this.isClosed(); tries++) {
      const r = await this.calls.state(this.session);
      if (this.isClosed()) return;
      if (r.kind === "ok") {
        const v = r.value;
        if (v.status !== "ok") {
          this.end(ENDING[v.status] ?? "gone");
          return;
        }
        if (v.topic !== this.topic) {
          this.topic = v.topic;
          this.steps.leave();
          this.air.leave();
          this.deafen();
          this.setStatus("connecting");
          this.join();
        }
        this.notice({ kind: "members" });
        return;
      }
      await new Promise<void>((done) => this.clock.after(RETRY_FIRST_MS * 2 ** tries, done));
    }
  }

  /** A broadcast on member `from`'s own air topic: only theirs counts (LV7 B3: nobody else can send there). */
  private fromAir(from: string, payload: unknown) {
    let text: string;
    try {
      text = JSON.stringify(payload);
    } catch {
      return;
    }
    const p = typeof text === "string" ? parseMessage(text) : null;
    if (!p?.ok) return;
    const m = p.message;
    if (m.type !== "pointer" && m.type !== "look") return; // who is here comes from presence
    if (m.session !== this.session || m.user !== from || from === this.me || !this.here.has(from)) return;
    this.emit(m);
  }

  /** The presence on member `of`'s own air topic: they are here if they track there as themselves. */
  private fromPresence(of: string, state: Record<string, unknown[]>) {
    let hello: HelloMessage | null = null;
    const metas = state[of];
    const meta = Array.isArray(metas) ? metas[0] : undefined;
    if (isObj(meta) && meta.user === of) {
      const p = parseMessage(JSON.stringify({ type: "hello", session: this.session, user: of, name: meta.name, kernel: meta.kernel }));
      if (p.ok && p.message.type === "hello") hello = p.message;
    }
    this.heard(of, hello);
  }

  /** Member `of` is here (as `hello` says) or not (null): a hello for someone new, a bye for someone gone. */
  private heard(of: string, hello: HelloMessage | null) {
    const was = this.here.has(of);
    if (hello) this.here.set(of, hello);
    else this.here.delete(of);
    if (of === this.me) return;
    if (hello && !was) this.emit(hello);
    else if (!hello && was) this.emit({ type: "bye", session: this.session, user: of });
  }

  private airPayload(m: LiveMessage): Record<string, unknown> | null {
    try {
      return JSON.parse(encodeMessage(m)) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  private flushPointer() {
    if (this.stopPointer || !this.pointer) return;
    const wait = Math.max(0, this.pointerAt + POINTER_GAP_MS - this.clock.now());
    this.stopPointer = this.clock.after(wait, () => {
      this.stopPointer = null;
      const m = this.pointer;
      this.pointer = null;
      if (!m || this.state !== "open") return;
      // The same place as the last one sent tells nobody anything: not sent, and the gap isn't restarted.
      const place = `${m.x},${m.y},${m.z}`;
      if (place === this.pointerSent) return;
      const payload = this.airPayload(m);
      if (!payload) return;
      this.pointerAt = this.clock.now();
      this.pointerSent = place;
      this.air.send("air", payload);
    });
  }

  private dropPointer() {
    this.pointer = null;
    this.pointerSent = null; // after a drop, the next one goes even to the same place (it may have faded out meanwhile)
    this.stopPointer?.();
    this.stopPointer = null;
  }

  private takePen(p: PenMessage) {
    if (this.isClosed() || (this.penNow && p.rev <= this.penNow.rev)) return;
    this.penNow = p;
    this.emit(p);
    if (p.holder === this.me) {
      if (!this.stopBeat) this.beat();
    } else if (this.stopBeat) {
      this.stopBeat();
      this.stopBeat = null;
    }
  }

  /** A live_pen answer: its pen (if newer) is taken; an answer that ends the session ends the link. */
  private penAnswer(r: Awaited<ReturnType<LiveCalls["pen"]>>) {
    if (r.kind !== "ok") return;
    if (r.value.pen) this.takePen(penOf(this.session, r.value.pen));
    const why = ENDING[r.value.status];
    if (why) this.end(why);
  }

  /** The holder's heartbeat: a touch every heartbeatMs while the pen is ours (stopped when it moves, or on closing). */
  private beat() {
    this.stopBeat = this.clock.after(LIVE_LIMITS.heartbeatMs, () => {
      this.beat();
      void this.calls.pen(this.session, "touch").then((r) => this.penAnswer(r));
    });
  }

  /** Sends what's first in the outbox, then the next. */
  private pump() {
    if (this.sending || this.paused || this.stopRetry || this.state === "closed") return;
    const first = this.outbox[0];
    if (!first) return;
    this.sending = true;
    void this.sendFirst(first, false);
  }

  private async sendFirst(o: Outgoing, unsure: boolean): Promise<void> {
    const r = await this.calls.sendStep(this.session, o.seq, o.text);
    if (this.isClosed()) return;
    if (r.kind !== "ok") return this.retry(o, true); // the step may or may not have been kept
    const a = r.value;
    if (a.status === "sent") return this.done(o, a.part, a.at);
    if (a.status === "busy") {
      this.busySince ??= this.clock.now();
      if (!this.waitSaid && this.clock.now() - this.busySince >= WAITING_AFTER_MS) {
        this.waitSaid = true;
        this.notice({ kind: "waiting", words: WAITING_WORDS });
        if (this.isClosed()) return;
      }
      return this.retry(o, unsure);
    }
    if (unsure && (a.status === "bad-seq" || a.status === "bad-part")) {
      // An earlier try whose answer was lost may have been kept. Only the holder sends, in order, so "bad-part" for a
      // chunk sent again means the server holds that part already (it refuses a part it has; a half-sent change can't
      // be read back). A step (or a whole change's chunk) is read back and compared.
      const kept = a.status === "bad-part" && o.chunk ? { part: o.part, at: this.clock.now() } : o.copy ? false : await this.wasKept(o);
      if (this.isClosed()) return;
      if (kept === null) return this.retry(o, true);
      if (kept) return this.done(o, kept.part, kept.at);
    }
    this.sending = false;
    this.waitOver();
    if (a.status === "sync-needed") {
      const again = this.syncAsk;
      if (again && again.resent && again.seq === o.seq && again.part === o.part) {
        // Even after a fresh copy the server can't keep it (a big change bigger than what it keeps between copies):
        // asking again would go round for ever.
        this.syncAsk = null;
        this.outbox = [];
        this.notice({ kind: "refused", seq: o.seq, status: "too-big", words: refusalWords("too-big") });
        return;
      }
      this.syncAsk = { seq: o.seq, part: o.part, resent: false };
      this.paused = true;
      this.notice({ kind: "sync-needed", seq: o.seq });
      return;
    }
    this.outbox = [];
    this.notice({ kind: "refused", seq: o.seq, status: a.status, words: refusalWords(a.status) });
    const why = ENDING[a.status];
    if (why) this.end(why);
  }

  /** Whether the server kept exactly this piece of a whole change (null: couldn't tell). */
  private async wasKept(o: Outgoing): Promise<{ part: number; at: number } | false | null> {
    const r = await this.calls.since(this.session, o.seq, o.part);
    if (r.kind !== "ok") return null;
    if (r.value.status !== "ok") return false;
    const row = r.value.steps[0];
    return row && row.seq === o.seq && row.part === o.part && row.message === o.text ? { part: row.part, at: row.at } : false;
  }

  /** What was waiting has been answered, or dropped. */
  private waitOver() {
    this.busySince = null;
    if (!this.waitSaid) return;
    this.waitSaid = false;
    this.notice({ kind: "waiting", words: null });
  }

  private done(o: Outgoing, part: number, at: number) {
    this.sending = false;
    this.waitOver();
    this.retryMs = RETRY_FIRST_MS;
    if (this.outbox[0] === o) this.outbox.shift();
    if (this.syncAsk && this.syncAsk.seq === o.seq && this.syncAsk.part === o.part) this.syncAsk = null;
    this.notice({ kind: "sent", seq: o.seq, part, at, copy: o.copy });
    this.pump();
  }

  private retry(o: Outgoing, unsure: boolean) {
    const wait = this.retryMs;
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
    this.stopRetry = this.clock.after(wait, () => {
      this.stopRetry = null;
      if (this.isClosed()) return;
      if (this.outbox[0] !== o) {
        // Something went in front meanwhile (a copy after resend): send that first.
        this.sending = false;
        this.pump();
        return;
      }
      void this.sendFirst(o, unsure);
    });
  }

  /** live_since from `fromSeq` on, every page: the pieces and the last step, "sync" when older than the copy, or null. */
  private async readSince(fromSeq: number): Promise<CatchUp | "sync" | null> {
    let seq = fromSeq;
    let part = 0;
    const messages: LiveMessage[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await this.calls.since(this.session, seq, part);
      if (r.kind !== "ok") return null;
      const a = r.value;
      if (a.status === "sync") return "sync";
      if (a.status !== "ok") {
        const why = ENDING[a.status];
        if (why) this.end(why);
        return null;
      }
      for (const row of a.steps) {
        const piece = this.fromStored(row);
        if (piece) messages.push(piece);
      }
      if (!a.next) return { lastSeq: a.lastSeq, messages };
      seq = a.next.seq;
      part = a.next.part;
    }
    return null;
  }

  /** live_sync, every page, as chunk messages: the copy, "again" when a newer copy replaced it meanwhile, or null. */
  private async readCopy(): Promise<{ seq: number; chunks: ChunkMessage[] } | "again" | null> {
    let part = 0;
    let first: { seq: number; hash: string; of: number } | null = null;
    const chunks: ChunkMessage[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const r = await this.calls.sync(this.session, part);
      if (r.kind !== "ok") return null;
      const a = r.value;
      if (a.status !== "ok") {
        const why = ENDING[a.status];
        if (why) this.end(why);
        return null;
      }
      if (first && (a.seq !== first.seq || a.hash !== first.hash || a.of !== first.of)) return "again";
      first = { seq: a.seq, hash: a.hash, of: a.of };
      for (const p of a.parts) {
        const parsed = parseMessage(p.message);
        const m = parsed.ok ? parsed.message : null;
        if (!m || m.type !== "chunk" || m.session !== this.session || m.seq !== a.seq || m.hash !== a.hash || m.part !== p.part || m.of !== a.of) {
          this.refused++;
          return null;
        }
        chunks.push(m);
      }
      if (a.next === null) return chunks.length === a.of ? { seq: a.seq, chunks } : null;
      part = a.next;
    }
    return null;
  }
}
