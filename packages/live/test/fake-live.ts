// A seeded stand-in for the live server (LV1b's SQL functions and Supabase Realtime) on a FakeNetwork, so links and
// followers run whole sessions in node. It answers the database calls with the same JSON the SQL answers, through
// packages/account's real liveApi (so its strict checks run too), and broadcasts the same events on the same topics:
// `step` envelopes (with `fetch: true` past a size), `pen`, `synced`, `members`, `moved`, `ended`.
//
// The network may lose, repeat, delay (reorder) and drop: a request can be lost before the server (nothing happens)
// or its answer after (it happened, but the browser hears "unavailable"), which is the case a link must settle by
// reading the step back. A dropped endpoint's channels go to "joining" and rejoin when it is back; its broadcasts
// meanwhile are lost (as Realtime's are). Limits that take megabytes on the real server are small here (options).
import { liveApi, type PersonReply } from "@fission/account";
import { penAction, settle } from "../src/pen.ts";
import { parseMessage } from "../src/messages.ts";
import { withMessageId } from "./fake-phoenix.ts";
import type { PenState } from "../src/rules.ts";
import type { FakeNetwork, FakeTransport } from "../src/transport.ts";
import type { ChannelState, Clock, LiveCalls, LiveChannel, LiveSocket } from "../src/link.ts";

export const SESSION = "0f0e0d0c-0b0a-4908-8706-050403020100";
const TOPIC0 = "0123456789abcdef0123456789abcdef";

export interface FakeLiveOptions {
  /** A step envelope bigger than this (JSON bytes) goes as `fetch: true`. Real: 245,760. */
  envelopeBytes?: number;
  /** Bytes of messages in one catch-up page. Real: 2 MB. */
  answerBytes?: number;
  /** Steps kept since the last copy before a new copy is needed (bytes). Real: 20 MB. */
  bytesBeforeSync?: number;
  /** Steps accepted per second before "busy". Real: 10. */
  perSecond?: number;
  /** An answer not back after this long is "unavailable" (the browser's own timeout). */
  callTimeoutMs?: number;
}

interface Row {
  seq: number;
  part: number;
  of: number;
  author: string;
  at: number;
  message: string;
}

const bytes = (t: string) => new TextEncoder().encode(t).length;

/** A fake Supabase project holding one live session. */
export class FakeLive {
  readonly net: FakeNetwork;
  readonly o: Required<FakeLiveOptions>;
  topic = TOPIC0;
  owner = "";
  pen: PenState = { owner: "", members: [], holder: null, since: 0, seenAt: 0, stepAt: 0, asks: [], lastSeq: 0 };
  rev = 1;
  rows: Row[] = [];
  copy: { seq: number; hash: string; of: number; parts: string[] } | null = null;
  incoming: { seq: number; hash: string; of: number; parts: string[] } | null = null;
  removed = new Set<string>();
  ended = false;
  sendTimes: number[] = [];
  /** Display names live_state gives (the server's, from display_names); unset: P0, P1… by joining order. */
  names = new Map<string, string>();
  /** Who is subscribed to which topic, by endpoint name. */
  private subs = new Map<string, Set<FakeChannel>>();
  /** Database broadcasts sent so far (each gets its own message id, as realtime.send gives). */
  private sentCount = 0;
  readonly log: string[] = [];
  /** Counts for the tests. */
  readonly counts = { busy: 0, syncNeeded: 0, fetchEnvelopes: 0, lostAnswers: 0, calls: 0 };

  constructor(net: FakeNetwork, options: FakeLiveOptions = {}) {
    this.net = net;
    this.o = { envelopeBytes: 245_760, answerBytes: 2_097_152, bytesBeforeSync: 20_971_520, perSecond: 10, callTimeoutMs: 3_000, ...options };
    net.connect("server");
  }

  /** Starts the session with `owner` holding the pen. */
  start(owner: string) {
    this.owner = owner;
    this.pen = { ...this.pen, owner, members: [owner], holder: owner, since: this.net.now(), seenAt: this.net.now() };
  }

  join(member: string) {
    if (!this.pen.members.includes(member)) this.pen = { ...this.pen, members: [...this.pen.members, member] };
    this.broadcast("members", { session: SESSION });
  }

  lastSeq(): number {
    return this.pen.lastSeq;
  }

  /** The calls of `member`, whose browser is the network endpoint `name`: packages/account's liveApi over the network. */
  calls(name: string, member: string): LiveCalls {
    return liveApi({ asPerson: (method: string, path: string, body?: unknown) => this.request(name, member, path, body) } as never);
  }

  /** The Realtime socket of the endpoint `name` (member `member`). */
  socket(name: string, member: string): LiveSocket {
    const t = this.endpoint(name);
    const open = new Set<FakeChannel>();
    return {
      open: (topic, presenceKey, _listen) => {
        const ch = new FakeChannel(this, t, member, topic, presenceKey);
        open.add(ch);
        ch.start();
        return ch;
      },
      close: () => {
        for (const ch of open) ch.leave();
        open.clear();
      },
    };
  }

  /** A Clock on the network's time (timers can be cancelled). */
  clock(): Clock {
    return {
      now: () => this.net.now(),
      after: (ms, run) => {
        let live = true;
        this.net.schedule(this.net.now() + ms, () => {
          if (live) run();
        });
        return () => {
          live = false;
        };
      },
    };
  }

  private endpoint(name: string): FakeTransport {
    // FakeNetwork.connect throws for a name already there: each browser connects once.
    return (this.net as unknown as { endpoints: Map<string, FakeTransport> }).endpoints.get(name) ?? this.net.connect(name);
  }

  // ---- Realtime ----

  subscribe(ch: FakeChannel) {
    let set = this.subs.get(ch.topic);
    if (!set) this.subs.set(ch.topic, (set = new Set()));
    set.add(ch);
  }

  unsubscribe(ch: FakeChannel) {
    this.subs.get(ch.topic)?.delete(ch);
  }

  /**
   * The private channel rules (live_may_join, 20261217020000_live_own_air.sql): members may listen to steps and to
   * every member's air topic, and send and track only on their own.
   */
  mayJoin(member: string, topic: string, write = false): boolean {
    if (this.ended || this.removed.has(member) || !this.pen.members.includes(member)) return false;
    if (topic === `live:${this.topic}:air:${member}`) return true;
    if (write) return false;
    return topic === `live:${this.topic}:steps` || this.pen.members.some((m) => !this.removed.has(m) && topic === `live:${this.topic}:air:${m}`);
  }

  /** realtime.send from the database: to everyone joined to the session's steps topic. */
  broadcast(event: string, payload: unknown) {
    // As Supabase's realtime.send: the message's id (a random UUID) is put into an object payload as `id`.
    const text = JSON.stringify(withMessageId(payload, `30000000-0000-4000-8000-${(++this.sentCount).toString(16).padStart(12, "0")}`));
    for (const ch of this.subs.get(`live:${this.topic}:steps`) ?? []) {
      if (ch.state !== "joined") continue;
      this.net.carry("server", ch.t.name, () => ch.hear(event, JSON.parse(text)));
    }
  }

  /** A browser's broadcast on a topic: to everyone else joined to it (Realtime's self: false). */
  relay(from: FakeChannel, event: string, payload: unknown) {
    const text = JSON.stringify(payload);
    for (const ch of this.subs.get(from.topic) ?? []) {
      if (ch === from || ch.state !== "joined") continue;
      this.net.carry(from.t.name, ch.t.name, () => ch.hear(event, JSON.parse(text)));
    }
  }

  presenceChanged(topic: string) {
    const state: Record<string, unknown[]> = {};
    for (const ch of this.subs.get(topic) ?? []) {
      if (ch.state === "joined" && ch.mayWrite && ch.tracked && ch.presenceKey) (state[ch.presenceKey] ??= []).push(ch.tracked);
    }
    const text = JSON.stringify(state);
    for (const ch of this.subs.get(topic) ?? []) {
      if (ch.state === "joined") this.net.carry("server", ch.t.name, () => ch.presence(JSON.parse(text)));
    }
  }

  // ---- the database ----

  /** Carries a call or its answer: maybe lost or late, never twice (an HTTPS request isn't repeated; broadcasts may be). */
  private once(from: string, to: string, run: () => void) {
    const dup = this.net.duplicate;
    this.net.duplicate = 0;
    this.net.carry(from, to, run);
    this.net.duplicate = dup;
  }

  private request(name: string, member: string, path: string, body: unknown): Promise<PersonReply> {
    this.counts.calls++;
    return new Promise((resolve) => {
      let answered = false;
      const answer = (r: PersonReply) => {
        if (answered) return;
        answered = true;
        resolve(r);
      };
      this.endpoint(name);
      this.net.schedule(this.net.now() + this.o.callTimeoutMs, () => answer({ kind: "failed", reason: "unavailable" }));
      this.once(name, "server", () => {
        const reply = this.handle(member, path.replace(/^rpc\//, ""), body as Record<string, unknown>);
        const text = JSON.stringify(reply);
        let heard = false;
        this.once("server", name, () => {
          heard = true;
          answer({ kind: "ok", body: JSON.parse(text) });
        });
        // (Counted when the answer is lost on the way back: the call happened.)
        this.net.schedule(this.net.now() + this.o.callTimeoutMs, () => {
          if (!heard) this.counts.lostAnswers++;
        });
      });
    });
  }

  private penMessage() {
    return { type: "pen", session: SESSION, rev: this.rev, holder: this.pen.holder, since: this.pen.since, asks: [...this.pen.asks] };
  }

  /** The pen as it stands now (a lapsed holder let go, as live_let_lapsed_go). */
  private settle() {
    const before = this.pen.holder;
    this.pen = settle(this.pen, this.net.now());
    if (this.pen.holder !== before) this.penMoved();
  }

  private penMoved() {
    this.rev++;
    this.broadcast("pen", this.penMessage());
  }

  handle(member: string, fn: string, b: Record<string, unknown>): unknown {
    if (this.ended || b.p_session !== SESSION) return fn === "live_pen" ? { status: "gone" } : { status: "gone" };
    if (!this.pen.members.includes(member) || this.removed.has(member)) return fn === "live_pen" ? { status: "not-member", pen: this.penMessage() } : { status: "not-member" };
    this.settle();
    switch (fn) {
      case "live_state":
        return {
          status: "ok", session: SESSION, topic: this.topic, design_name: "Bracket", me: member, owner: this.owner, last_seq: this.pen.lastSeq,
          sync_seq: this.copy?.seq ?? null, pen: this.penMessage(),
          members: this.pen.members.filter((m) => !this.removed.has(m)).map((id, i) => ({ id, name: this.names.get(id) ?? `P${i}`, colour: i, online: true, joined_at: 0 })),
        };
      case "live_pen":
        return this.livePen(member, b.p_action as string, b.p_to as string | null);
      case "live_step":
        return this.liveStep(member, b.p_seq as number, b.p_message as string);
      case "live_since":
        return this.liveSince(b.p_seq as number, b.p_part as number);
      case "live_sync":
        return this.liveSync(b.p_part as number);
    }
    return { status: "bad" };
  }

  private livePen(member: string, action: string, to: string | null) {
    const before = JSON.stringify(this.pen);
    const act = action === "give" ? { kind: "give" as const, who: member, to: to ?? "" } : { kind: action as "ask", who: member };
    const r = penAction(this.pen, act, this.net.now());
    this.pen = r.state;
    const changed = JSON.stringify({ ...this.pen, seenAt: 0 }) !== JSON.stringify({ ...JSON.parse(before), seenAt: 0 });
    if (changed) this.penMoved();
    return { status: r.ok ? "ok" : r.why, pen: this.penMessage() };
  }

  private liveStep(member: string, seq: number, message: string) {
    if (this.pen.holder !== member) return { status: "not-holder" };
    if (bytes(message) > 204_800) return { status: "too-big" };
    const p = parseMessage(message);
    if (!p.ok || (p.message.type !== "step" && p.message.type !== "chunk") || p.message.session !== SESSION || p.message.seq !== seq) return { status: "bad" };
    const m = p.message;
    const last = this.pen.lastSeq;
    const part = m.type === "chunk" ? m.part : 0;
    const of = m.type === "chunk" ? m.of : 1;
    if (m.type === "step" || seq !== last) {
      if (seq !== last + 1) return { status: "bad-seq" };
      const have = this.rows.filter((r) => r.seq === seq);
      if (m.type === "step" && have.length > 0) return { status: "bad-seq" };
      if (m.type === "chunk" && (part !== have.length || have.some((r) => r.of !== of))) return { status: "bad-part" };
      if (this.copy === null) return this.refuseSync();
      if (this.rows.reduce((n, r) => n + bytes(r.message), 0) + bytes(message) > this.o.bytesBeforeSync) return this.refuseSync();
    } else {
      // A copy's chunk (seq = last): part 0 starts a copy, later parts follow the one on its way.
      if (m.type !== "chunk") return { status: "bad" };
      if (part === 0) this.incoming = { seq, hash: m.hash, of, parts: [] };
      else if (!this.incoming || this.incoming.seq !== seq || this.incoming.hash !== m.hash || this.incoming.of !== of || this.incoming.parts.length !== part) return { status: "bad-part" };
    }
    const now = this.net.now();
    this.sendTimes = this.sendTimes.filter((t) => t > now - 1000);
    if (this.sendTimes.length >= this.o.perSecond) {
      this.counts.busy++;
      return { status: "busy" };
    }
    this.sendTimes.push(now);
    this.pen = { ...this.pen, seenAt: now };
    if (m.type === "chunk" && seq === last) {
      this.incoming!.parts.push(message);
      if (part === of - 1) {
        this.copy = this.incoming;
        this.incoming = null;
        this.rows = this.rows.filter((r) => r.seq > seq);
        this.broadcast("synced", { session: SESSION, seq });
      }
      return { status: "sent", seq, part, at: now };
    }
    const row: Row = { seq, part, of, author: member, at: now, message };
    this.rows.push(row);
    if (part === of - 1) this.pen = { ...this.pen, lastSeq: seq, stepAt: now };
    const envelope: Record<string, unknown> = { session: SESSION, seq, part, of, author: member, at: now, message };
    if (bytes(JSON.stringify(envelope)) > this.o.envelopeBytes) {
      delete envelope.message;
      envelope.fetch = true;
      this.counts.fetchEnvelopes++;
    }
    this.broadcast("step", envelope);
    return { status: "sent", seq, part, at: now };
  }

  private refuseSync() {
    this.counts.syncNeeded++;
    return { status: "sync-needed" };
  }

  private liveSince(seq: number, part: number) {
    const last = this.pen.lastSeq;
    if (seq <= last && !this.rows.some((r) => r.seq === seq && r.part === 0)) return { status: "sync", last_seq: last, sync_seq: this.copy?.seq ?? null };
    const out: Row[] = [];
    let total = 0;
    let next: { seq: number; part: number } | null = null;
    for (const r of this.rows) {
      if (r.seq > last || r.seq < seq || (r.seq === seq && r.part < part)) continue;
      if (total > 0 && total + bytes(r.message) > this.o.answerBytes) {
        next = { seq: r.seq, part: r.part };
        break;
      }
      total += bytes(r.message);
      out.push(r);
    }
    return { status: "ok", last_seq: last, steps: out.map((r) => ({ ...r })), next };
  }

  private liveSync(from: number) {
    if (!this.copy) return { status: "none" };
    const parts: { part: number; message: string }[] = [];
    let total = 0;
    let next: number | null = null;
    for (let i = from; i < this.copy.parts.length; i++) {
      const msg = this.copy.parts[i];
      if (total > 0 && total + bytes(msg) > this.o.answerBytes) {
        next = i;
        break;
      }
      total += bytes(msg);
      parts.push({ part: i, message: msg });
    }
    return { status: "ok", seq: this.copy.seq, hash: this.copy.hash, of: this.copy.of, parts, next };
  }

  /** The owner removes `member`: `moved` on the old topic, then a new topic (live_remove). */
  remove(member: string) {
    this.removed.add(member);
    this.broadcast("moved", { session: SESSION });
    this.topic = (BigInt("0x" + this.topic) + 1n).toString(16).padStart(32, "0").slice(-32);
    if (this.pen.holder === member) {
      this.pen = { ...this.pen, holder: null, since: this.net.now() };
      this.penMoved();
    }
    for (const set of this.subs.values()) for (const ch of set) if (ch.member === member) ch.kick();
  }

  /** The owner stops the session (live_stop). */
  stop() {
    this.broadcast("ended", { session: SESSION });
    this.ended = true;
  }

  /** Every channel of `name` is thrown off (a token that ran out): each rejoins after a moment, as Realtime does. */
  kick(name: string) {
    for (const set of this.subs.values()) for (const ch of set) if (ch.t.name === name) ch.kick();
  }
}

/** One channel of a fake browser. */
export class FakeChannel implements LiveChannel {
  state: ChannelState = "joining";
  tracked: Record<string, unknown> | null = null;
  /** Whether the join found it may send and track here (Realtime asks the insert policy once, at join). */
  mayWrite = false;
  readonly t: FakeTransport;
  private readonly live: FakeLive;
  readonly member: string;
  readonly topic: string;
  readonly presenceKey: string | null;
  private bl: ((e: string, p: unknown) => void)[] = [];
  private pl: ((s: Record<string, unknown[]>) => void)[] = [];
  private sl: ((s: ChannelState) => void)[] = [];
  private gone = false;

  constructor(live: FakeLive, t: FakeTransport, member: string, topic: string, presenceKey: string | null) {
    this.live = live;
    this.t = t;
    this.member = member;
    this.topic = topic;
    this.presenceKey = presenceKey;
  }

  start() {
    this.t.onStatus((s) => {
      if (this.gone) return;
      if (s === "connecting" && this.state === "joined") {
        this.set("joining");
        if (this.presenceKey) this.live.presenceChanged(this.topic);
      }
      if (s === "open") this.tryJoin();
    });
    this.tryJoin();
  }

  /** A join request; refused joins try again after a while (as Realtime's rejoin). */
  private tryJoin() {
    if (this.gone || this.state === "joined") return;
    let answered = false;
    this.live.net.carry(this.t.name, "server", () => {
      const ok = this.live.mayJoin(this.member, this.topic);
      const write = this.live.mayJoin(this.member, this.topic, true);
      this.live.net.carry("server", this.t.name, () => {
        answered = true;
        if (this.gone || this.state === "joined" || this.t.status() !== "open") return;
        if (ok) {
          this.mayWrite = write;
          this.live.subscribe(this);
          this.set("joined");
          if (this.presenceKey) this.live.presenceChanged(this.topic);
        } else this.retry();
      });
    });
    this.live.net.schedule(this.live.net.now() + 2_000, () => {
      if (!answered) this.retry();
    });
  }

  private retry() {
    this.live.net.schedule(this.live.net.now() + 1_000, () => this.tryJoin());
  }

  kick() {
    if (this.gone || this.state !== "joined") return;
    this.live.unsubscribe(this);
    this.set("joining");
    if (this.presenceKey) this.live.presenceChanged(this.topic);
    this.retry();
  }

  private set(s: ChannelState) {
    if (this.state === s) return;
    this.state = s;
    if (s !== "joined") this.live.unsubscribe(this);
    for (const l of [...this.sl]) l(s);
  }

  hear(event: string, payload: unknown) {
    if (!this.gone && this.state === "joined") for (const l of [...this.bl]) l(event, payload);
  }

  presence(state: Record<string, unknown[]>) {
    if (!this.gone && this.state === "joined") for (const l of [...this.pl]) l(state);
  }

  onBroadcast(l: (e: string, p: unknown) => void) {
    this.bl.push(l);
  }
  onPresence(l: (s: Record<string, unknown[]>) => void) {
    this.pl.push(l);
  }
  onState(l: (s: ChannelState) => void) {
    this.sl.push(l);
  }
  send(event: string, payload: Record<string, unknown>) {
    // Refused, as Realtime refuses a send the insert policy didn't allow at join.
    if (this.state === "joined" && this.mayWrite) this.live.relay(this, event, payload);
  }
  track(payload: Record<string, unknown>) {
    this.tracked = payload;
    if (this.state === "joined") this.live.presenceChanged(this.topic);
  }
  leave() {
    if (this.gone) return;
    this.gone = true;
    this.live.unsubscribe(this);
    this.state = "closed";
    if (this.presenceKey) this.live.presenceChanged(this.topic);
  }
}
