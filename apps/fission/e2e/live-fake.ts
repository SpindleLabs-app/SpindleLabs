// A stand-in live server for the browser checks of live design (e2e/live.mjs, LV1e): the SQL functions of
// supabase/migrations/20261210150000_live.sql that the page calls (live_start, live_join, live_state, live_leave,
// live_remove, live_stop, live_pen), answered with the same JSON, and Realtime itself through packages/live's
// FakeRealtimeServer (its wire protocol, given to the page's real @supabase/realtime-js over Playwright's WebSocket
// routing). The rules kept: private channels only, a channel joins only for a member of that session's current topic,
// members and ended and moved broadcast from the database on the steps topic, a removed person's topic moves, the
// testers gate ("off"), a session's 32 people, the starter's 3 open sessions. LV1d2 adds the design: live_step (steps and
// chunks: a copy first, the next number only, 10 a second before "busy", envelopes past 240 KB sent as `fetch: true`),
// live_since and live_sync (paged as the SQL pages), `step`, `synced` and `pen` broadcast from the database, and every
// pen action through packages/live's own pen rules (pen.ts, the table the SQL is tested against), a lapsed pen let go.
// Not a check itself (only .mjs files are).
import { FakeRealtimeServer, FakeSocket } from "../../../packages/live/test/fake-phoenix.ts";
import { parseMessage } from "../../../packages/live/src/messages.ts";
import { penAction, settle } from "../../../packages/live/src/pen.ts";
import type { PenState } from "../../../packages/live/src/rules.ts";

interface Row {
  seq: number;
  part: number;
  of: number;
  author: string;
  at: number;
  message: string;
}
interface Copy {
  seq: number;
  hash: string;
  of: number;
  parts: string[];
}
const bytes = (t: string) => new TextEncoder().encode(t).length;
/** The SQL's limits: an envelope past this goes as `fetch: true`; a catch-up page; steps kept before a new copy. */
const ENVELOPE_BYTES = 245_760;
const ANSWER_BYTES = 2_097_152;
const BYTES_BEFORE_SYNC = 20_971_520;
const STEPS_PER_SECOND = 10;

export interface LiveUser {
  id: string;
  name: string | null;
  /** The sign-in email, which live_state gives members since 20261212200000_live_names.sql (null: none). */
  email?: string | null;
}

interface Member {
  id: string;
  user: string;
  name: string | null;
  email: string | null;
  colour: number;
  joinedAt: number;
  /** The page (tab id) this person's session is in, as 20261212180000_live_one_tab.sql keeps it; null for an older page. */
  tab: string | null;
}

interface Session {
  id: string;
  topic: string;
  token: string;
  /** Links before a removal: they let back only people already in the session. */
  oldTokens: string[];
  owner: string;
  ownerUser: string;
  designName: string;
  members: Member[];
  removedUsers: Set<string>;
  penRev: number;
  /** The pen as the SQL keeps it (holder, asks, times, the last step). */
  pen: PenState;
  rows: Row[];
  copy: Copy | null;
  incoming: Copy | null;
  sendTimes: number[];
  ended: boolean;
}

const hex = (n: number, len: number) => n.toString(16).padStart(len, "0").slice(-len);

export class FakeLiveServer {
  readonly realtime = new FakeRealtimeServer();
  readonly sessions: Session[] = [];
  /** Account ids on the testers list (everyone else is "off"). */
  readonly testers = new Set<string>();
  /** The next start answers this instead (then back to normal). */
  startAnswer: string | null = null;
  readonly log: string[] = [];
  /**
   * LV2e: the next step's broadcast is lost on its way to this account (a dropped packet), so its page sees the step
   * after it out of turn and must catch up through live_since. Cleared once used.
   */
  loseNextStepFor: string | null = null;
  /** While true, live_step answers "busy" (no room for anyone's steps right now). */
  full = false;
  /** LV2e: how long live_since takes to answer, ms (a slow line to the server); the check's route waits it out. */
  sinceDelayMs = 0;
  /** Access token -> account id (set by the sign-in fake). */
  readonly tokens = new Map<string, string>();
  private n = 0;

  constructor() {
    // live_may_join (20261217020000_live_own_air.sql): a member listens to steps and to every member's own air topic,
    // and sends and tracks only on their own.
    const rule = (token: string | null, topic: string, write: boolean) => {
      const user = token ? this.tokens.get(token) : undefined;
      const m = /^live:([0-9a-f]{32}):(steps|air:([0-9a-f-]{36}))$/.exec(topic);
      if (!user || !m) return false;
      const s = this.sessions.find((x) => x.topic === m[1] && !x.ended);
      const me = s?.members.find((x) => x.user === user);
      if (!s || !me) return false;
      if (m[2] === "steps") return !write;
      return m[3] === me.id || (!write && s.members.some((x) => x.id === m[3]));
    };
    this.realtime.allow = (token, topic) => rule(token, topic, false);
    this.realtime.allowWrite = (token, topic) => rule(token, topic, true);
  }

  private uuid() {
    return `20000000-0000-4000-8000-${hex(++this.n, 12)}`;
  }

  private fromDatabase(s: Session, event: string) {
    this.realtime.fromDatabase(`live:${s.topic}:steps`, event, { session: s.id });
  }

  private pen(s: Session) {
    return { type: "pen", session: s.id, rev: s.penRev, holder: s.pen.holder, since: s.pen.since, asks: [...s.pen.asks] };
  }

  /** The pen moved: a new rev, said on the steps topic. */
  private penMoved(s: Session) {
    s.penRev++;
    this.realtime.fromDatabase(`live:${s.topic}:steps`, "pen", this.pen(s));
  }

  /**
   * Moves session `i`'s pen times back by `ms`, as if that long had passed since the pen moved and the last step
   * (e2e/live-pen.mjs: a holder quiet for a minute). With `unheard`, the holder's last heartbeat too (gone that long).
   */
  age(i: number, ms: number, { unheard = false } = {}) {
    const s = this.sessions[i];
    s.pen = { ...s.pen, since: s.pen.since - ms, stepAt: s.pen.stepAt > 0 ? s.pen.stepAt - ms : 0, seenAt: unheard ? s.pen.seenAt - ms : s.pen.seenAt };
  }

  /** A lapsed holder let go (live_let_lapsed_go), before any call reads the pen. */
  private settlePen(s: Session) {
    const before = s.pen.holder;
    s.pen = settle(s.pen, Date.now());
    if (s.pen.holder !== before) this.penMoved(s);
  }

  /** The number of the last step kept in session `sessionIndex` (the newest by default): for checks. */
  lastSeq(sessionIndex = this.sessions.length - 1): number {
    return this.sessions[sessionIndex]?.pen.lastSeq ?? 0;
  }

  /** Answers rpc/<fn> for account `user` (whose profile name is `name`). */
  rpc(user: LiveUser, fn: string, b: Record<string, unknown>): unknown {
    this.log.push(`${user.name ?? "?"} ${fn}`);
    if (!this.testers.has(user.id)) return fn === "live_pen" ? { status: "off" } : { status: "off" };
    const bySession = () => this.sessions.find((s) => s.id === b.p_session);
    const me = (s: Session) => s.members.find((m) => m.user === user.id);
    const tab = typeof b.p_tab === "string" ? b.p_tab : null;
    // live_tab_ok: a call carrying a tab from a member whose kept tab is another one answers other-tab, changing nothing.
    const otherTab = (s: Session | undefined) => {
      const m = s && !s.ended ? me(s) : undefined;
      return tab !== null && m !== undefined && m.tab !== null && m.tab !== tab;
    };
    if ((fn === "live_state" || fn === "live_pen" || fn === "live_step" || fn === "live_leave") && otherTab(bySession())) return { status: "other-tab" };
    switch (fn) {
      case "live_start": {
        if (this.startAnswer) {
          const a = this.startAnswer;
          this.startAnswer = null;
          return { status: a };
        }
        if (this.sessions.filter((s) => s.ownerUser === user.id && !s.ended).length >= 3) return { status: "full" };
        const owner: Member = { id: this.uuid(), user: user.id, name: user.name, email: user.email ?? null, colour: 0, joinedAt: Date.now(), tab };
        const s: Session = {
          id: this.uuid(), topic: hex(this.n * 7919, 32), token: hex(this.n * 104729, 64), oldTokens: [], owner: owner.id, ownerUser: user.id,
          designName: String(b.p_design_name), members: [owner], removedUsers: new Set(), penRev: 1, ended: false,
          pen: { owner: owner.id, members: [owner.id], holder: owner.id, since: Date.now(), seenAt: Date.now(), stepAt: 0, asks: [], lastSeq: 0 },
          rows: [], copy: null, incoming: null, sendTimes: [],
        };
        this.sessions.push(s);
        return { status: "started", session: s.id, topic: s.topic, token: s.token, me: owner.id };
      }
      case "live_join": {
        // The link now, or one it had before someone was removed: that one lets back only people already in it.
        const s = this.sessions.find((x) => x.token === b.p_token || (x.oldTokens.includes(b.p_token) && (x.members.some((m) => m.user === user.id) || x.removedUsers.has(user.id))));
        if (!s || s.ended) return { status: "gone" };
        if (s.removedUsers.has(user.id)) return { status: "removed" };
        const already = me(s);
        if (already) {
          // Another page of the same person takes over: the pen let go if they held it, everyone told.
          if (tab !== null && already.tab !== null && already.tab !== tab) {
            if (s.pen.holder === already.id) {
              s.pen = { ...s.pen, holder: null, since: Date.now() };
              this.penMoved(s);
            }
            this.fromDatabase(s, "members");
          }
          if (tab !== null) already.tab = tab;
          return { status: "already", session: s.id, topic: s.topic, me: already.id };
        }
        if (s.members.length >= 32) return { status: "full" };
        const used = new Set(s.members.map((m) => m.colour));
        let colour = 0;
        while (used.has(colour)) colour++;
        const m: Member = { id: this.uuid(), user: user.id, name: user.name, email: user.email ?? null, colour, joinedAt: Date.now(), tab };
        s.members.push(m);
        s.pen = { ...s.pen, members: [...s.pen.members, m.id] };
        this.fromDatabase(s, "members");
        return { status: "joined", session: s.id, topic: s.topic, me: m.id };
      }
      case "live_state": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        const m = me(s);
        if (!m) return { status: "not-member" };
        this.settlePen(s);
        return {
          status: "ok", session: s.id, topic: s.topic, design_name: s.designName, me: m.id, owner: s.owner, last_seq: s.pen.lastSeq, sync_seq: s.copy?.seq ?? null, pen: this.pen(s),
          members: s.members.map((x) => ({ id: x.id, name: x.name, colour: x.colour, online: true, joined_at: x.joinedAt, email: x.email })),
        };
      }
      case "live_pen": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        const m = me(s);
        if (!m) return { status: "not-member", pen: this.pen(s) };
        this.settlePen(s);
        const action = String(b.p_action);
        const act = action === "give" ? { kind: "give" as const, who: m.id, to: String(b.p_to ?? "") } : ({ kind: action, who: m.id } as Parameters<typeof penAction>[1]);
        const before = JSON.stringify({ ...s.pen, seenAt: 0 });
        const r = penAction(s.pen, act, Date.now());
        s.pen = r.state;
        if (JSON.stringify({ ...s.pen, seenAt: 0 }) !== before) this.penMoved(s);
        return { status: r.ok ? "ok" : r.why, pen: this.pen(s) };
      }
      case "live_step": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        const m = me(s);
        if (!m) return { status: "not-member" };
        this.settlePen(s);
        return this.step(s, m.id, Number(b.p_seq), String(b.p_message));
      }
      case "live_since": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        if (!me(s)) return { status: "not-member" };
        return this.since(s, Number(b.p_seq), Number(b.p_part));
      }
      case "live_sync": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        if (!me(s)) return { status: "not-member" };
        return this.sync(s, Number(b.p_part));
      }
      case "live_leave": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        const m = me(s);
        if (!m) return { status: "not-member" };
        if (m.id === s.owner) return { status: "owner" };
        s.members = s.members.filter((x) => x !== m);
        const held = s.pen.holder === m.id;
        s.pen = { ...s.pen, members: s.pen.members.filter((x) => x !== m.id), asks: s.pen.asks.filter((x) => x !== m.id), holder: held ? null : s.pen.holder };
        if (held) this.penMoved(s);
        this.fromDatabase(s, "members");
        return { status: "left" };
      }
      case "live_remove": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        if (me(s)?.id !== s.owner) return { status: "not-owner" };
        const gone = s.members.find((x) => x.id === b.p_member);
        if (!gone || gone.id === s.owner) return { status: "bad" };
        s.members = s.members.filter((x) => x !== gone);
        const held = s.pen.holder === gone.id;
        s.pen = { ...s.pen, members: s.pen.members.filter((x) => x !== gone.id), asks: s.pen.asks.filter((x) => x !== gone.id), holder: held ? null : s.pen.holder };
        if (held) this.penMoved(s);
        s.removedUsers.add(gone.user);
        // The old topic hears "moved"; everyone still in follows the new one; the removed person's channels can't rejoin.
        this.fromDatabase(s, "moved");
        s.topic = hex(++this.n * 7919, 32);
        // A new link, as the SQL makes one (security hunt 2026-12-11): the old one lets in nobody new.
        s.oldTokens.push(s.token);
        s.token = hex(++this.n * 104729, 64);
        return { status: "removed", token: s.token };
      }
      case "live_stop": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        if (me(s)?.id !== s.owner) return { status: "not-owner" };
        this.fromDatabase(s, "ended");
        s.ended = true;
        return { status: "stopped" };
      }
    }
    return { status: "bad" };
  }

  /** live_step: a step or a copy's chunk from the holder, kept and broadcast as the SQL does. */
  private step(s: Session, member: string, seq: number, message: string) {
    if (s.pen.holder !== member) return { status: "not-holder" };
    if (this.full) return { status: "busy" };
    if (bytes(message) > 204_800) return { status: "too-big" };
    const p = parseMessage(message);
    if (!p.ok || (p.message.type !== "step" && p.message.type !== "chunk") || p.message.session !== s.id || p.message.seq !== seq) return { status: "bad" };
    const m = p.message;
    const last = s.pen.lastSeq;
    const part = m.type === "chunk" ? m.part : 0;
    const of = m.type === "chunk" ? m.of : 1;
    if (m.type === "step" || seq !== last) {
      if (seq !== last + 1) return { status: "bad-seq" };
      const have = s.rows.filter((r) => r.seq === seq);
      if (m.type === "step" && have.length > 0) return { status: "bad-seq" };
      if (m.type === "chunk" && (part !== have.length || have.some((r) => r.of !== of))) return { status: "bad-part" };
      if (s.copy === null || s.rows.reduce((n, r) => n + bytes(r.message), 0) + bytes(message) > BYTES_BEFORE_SYNC) return { status: "sync-needed" };
    } else {
      if (m.type !== "chunk") return { status: "bad" };
      if (part === 0) s.incoming = { seq, hash: m.hash, of, parts: [] };
      else if (!s.incoming || s.incoming.seq !== seq || s.incoming.hash !== m.hash || s.incoming.of !== of || s.incoming.parts.length !== part) return { status: "bad-part" };
    }
    const now = Date.now();
    s.sendTimes = s.sendTimes.filter((t) => t > now - 1000);
    if (s.sendTimes.length >= STEPS_PER_SECOND) return { status: "busy" };
    s.sendTimes.push(now);
    s.pen = { ...s.pen, seenAt: now };
    const topic = `live:${s.topic}:steps`;
    if (m.type === "chunk" && seq === last) {
      s.incoming!.parts.push(message);
      if (part === of - 1) {
        s.copy = s.incoming;
        s.incoming = null;
        s.rows = s.rows.filter((r) => r.seq > seq);
        this.realtime.fromDatabase(topic, "synced", { session: s.id, seq });
      }
      return { status: "sent", seq, part, at: now };
    }
    s.rows.push({ seq, part, of, author: member, at: now, message });
    if (part === of - 1) s.pen = { ...s.pen, lastSeq: seq, stepAt: now };
    const envelope: Record<string, unknown> = { session: s.id, seq, part, of, author: member, at: now, message };
    if (bytes(JSON.stringify(envelope)) > ENVELOPE_BYTES) {
      delete envelope.message;
      envelope.fetch = true;
    }
    const lose = this.loseNextStepFor;
    this.loseNextStepFor = null;
    const all = this.realtime.joined;
    if (lose !== null) this.realtime.joined = all.filter((j) => !(j.token !== null && this.tokens.get(j.token) === lose));
    try {
      this.realtime.fromDatabase(topic, "step", envelope);
    } finally {
      this.realtime.joined = all;
    }
    return { status: "sent", seq, part, at: now };
  }

  /** live_since: the steps after a point, a page at a time, or "sync" when they were folded into a copy. */
  private since(s: Session, seq: number, part: number) {
    const last = s.pen.lastSeq;
    if (seq <= last && !s.rows.some((r) => r.seq === seq && r.part === 0)) return { status: "sync", last_seq: last, sync_seq: s.copy?.seq ?? null };
    const out: Row[] = [];
    let total = 0;
    let next: { seq: number; part: number } | null = null;
    for (const r of s.rows) {
      if (r.seq > last || r.seq < seq || (r.seq === seq && r.part < part)) continue;
      if (total > 0 && total + bytes(r.message) > ANSWER_BYTES) {
        next = { seq: r.seq, part: r.part };
        break;
      }
      total += bytes(r.message);
      out.push(r);
    }
    return { status: "ok", last_seq: last, steps: out.map((r) => ({ ...r })), next };
  }

  /** live_sync: the last copy, a page at a time. */
  private sync(s: Session, from: number) {
    if (!s.copy) return { status: "none" };
    const parts: { part: number; message: string }[] = [];
    let total = 0;
    let next: number | null = null;
    for (let i = from; i < s.copy.parts.length; i++) {
      const msg = s.copy.parts[i];
      if (total > 0 && total + bytes(msg) > ANSWER_BYTES) {
        next = i;
        break;
      }
      total += bytes(msg);
      parts.push({ part: i, message: msg });
    }
    return { status: "ok", seq: s.copy.seq, hash: s.copy.hash, of: s.copy.of, parts, next };
  }

  /** Bridges one page WebSocket (Playwright's WebSocketRoute) to the fake Realtime server. */
  bridge(ws: { onMessage(h: (m: string | Buffer) => void): void; onClose(h: () => void): void; send(m: string): void; close(): void; url(): string }) {
    const server = this.realtime;
    const sock = Object.create(FakeSocket.prototype) as FakeSocket & { readyState: number };
    Object.assign(sock, { server, url: ws.url(), readyState: 1, onopen: null, onmessage: null, onclose: null, onerror: null });
    sock.deliver = (frame) => {
      if (sock.readyState === 1) ws.send(JSON.stringify(frame));
    };
    sock.serverClose = () => {
      if (sock.readyState === 3) return;
      sock.readyState = 3;
      server.disconnected(sock);
      ws.close();
    };
    server.connected(sock);
    ws.onMessage((m) => {
      if (sock.readyState !== 1) return;
      const data = typeof m === "string" ? m : m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength);
      server.receive(sock, data);
    });
    ws.onClose(() => {
      if (sock.readyState === 3) return;
      sock.readyState = 3;
      server.disconnected(sock);
    });
  }
}
