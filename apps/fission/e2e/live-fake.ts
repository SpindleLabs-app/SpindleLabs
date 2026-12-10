// A stand-in live server for the browser checks of live design (e2e/live.mjs, LV1e): the SQL functions of
// supabase/migrations/20261210150000_live.sql that the page calls (live_start, live_join, live_state, live_leave,
// live_remove, live_stop, live_pen), answered with the same JSON, and Realtime itself through packages/live's
// FakeRealtimeServer (its wire protocol, given to the page's real @supabase/realtime-js over Playwright's WebSocket
// routing). The rules kept: private channels only, a channel joins only for a member of that session's current topic,
// members and ended and moved broadcast from the database on the steps topic, a removed person's topic moves, the
// testers gate ("off"), a session's 32 people, the starter's 3 open sessions. Steps are LV1d's: not here.
// Not a check itself (only .mjs files are).
import { FakeRealtimeServer, FakeSocket } from "../../../packages/live/test/fake-phoenix.ts";

export interface LiveUser {
  id: string;
  name: string | null;
}

interface Member {
  id: string;
  user: string;
  name: string | null;
  colour: number;
  joinedAt: number;
}

interface Session {
  id: string;
  topic: string;
  token: string;
  owner: string;
  ownerUser: string;
  designName: string;
  members: Member[];
  removedUsers: Set<string>;
  penRev: number;
  penHolder: string | null;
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
  /** Access token -> account id (set by the sign-in fake). */
  readonly tokens = new Map<string, string>();
  private n = 0;

  constructor() {
    this.realtime.allow = (token, topic) => {
      const user = token ? this.tokens.get(token) : undefined;
      const m = /^live:([0-9a-f]{32}):(steps|air)$/.exec(topic);
      if (!user || !m) return false;
      const s = this.sessions.find((x) => x.topic === m[1] && !x.ended);
      return !!s && s.members.some((x) => x.user === user);
    };
  }

  private uuid() {
    return `20000000-0000-4000-8000-${hex(++this.n, 12)}`;
  }

  private fromDatabase(s: Session, event: string) {
    this.realtime.fromDatabase(`live:${s.topic}:steps`, event, { session: s.id });
  }

  private pen(s: Session) {
    return { type: "pen", session: s.id, rev: s.penRev, holder: s.penHolder, since: 0, asks: [] };
  }

  /** Answers rpc/<fn> for account `user` (whose profile name is `name`). */
  rpc(user: LiveUser, fn: string, b: Record<string, unknown>): unknown {
    this.log.push(`${user.name ?? "?"} ${fn}`);
    if (!this.testers.has(user.id)) return fn === "live_pen" ? { status: "off" } : { status: "off" };
    const bySession = () => this.sessions.find((s) => s.id === b.p_session);
    const me = (s: Session) => s.members.find((m) => m.user === user.id);
    switch (fn) {
      case "live_start": {
        if (this.startAnswer) {
          const a = this.startAnswer;
          this.startAnswer = null;
          return { status: a };
        }
        if (this.sessions.filter((s) => s.ownerUser === user.id && !s.ended).length >= 3) return { status: "full" };
        const owner: Member = { id: this.uuid(), user: user.id, name: user.name, colour: 0, joinedAt: Date.now() };
        const s: Session = {
          id: this.uuid(), topic: hex(this.n * 7919, 32), token: hex(this.n * 104729, 64), owner: owner.id, ownerUser: user.id,
          designName: String(b.p_design_name), members: [owner], removedUsers: new Set(), penRev: 1, penHolder: owner.id, ended: false,
        };
        this.sessions.push(s);
        return { status: "started", session: s.id, topic: s.topic, token: s.token, me: owner.id };
      }
      case "live_join": {
        const s = this.sessions.find((x) => x.token === b.p_token);
        if (!s || s.ended) return { status: "gone" };
        if (s.removedUsers.has(user.id)) return { status: "removed" };
        const already = me(s);
        if (already) return { status: "already", session: s.id, topic: s.topic, me: already.id };
        if (s.members.length >= 32) return { status: "full" };
        const used = new Set(s.members.map((m) => m.colour));
        let colour = 0;
        while (used.has(colour)) colour++;
        const m: Member = { id: this.uuid(), user: user.id, name: user.name, colour, joinedAt: Date.now() };
        s.members.push(m);
        this.fromDatabase(s, "members");
        return { status: "joined", session: s.id, topic: s.topic, me: m.id };
      }
      case "live_state": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        const m = me(s);
        if (!m) return { status: "not-member" };
        return {
          status: "ok", session: s.id, topic: s.topic, design_name: s.designName, me: m.id, owner: s.owner, last_seq: 0, sync_seq: null, pen: this.pen(s),
          members: s.members.map((x) => ({ id: x.id, name: x.name, colour: x.colour, online: true, joined_at: x.joinedAt })),
        };
      }
      case "live_pen": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        if (!me(s)) return { status: "not-member", pen: this.pen(s) };
        return { status: "ok", pen: this.pen(s) };
      }
      case "live_leave": {
        const s = bySession();
        if (!s || s.ended) return { status: "gone" };
        const m = me(s);
        if (!m) return { status: "not-member" };
        if (m.id === s.owner) return { status: "owner" };
        s.members = s.members.filter((x) => x !== m);
        if (s.penHolder === m.id) s.penHolder = null;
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
        s.removedUsers.add(gone.user);
        // The old topic hears "moved"; everyone still in follows the new one; the removed person's channels can't rejoin.
        this.fromDatabase(s, "moved");
        s.topic = hex(++this.n * 7919, 32);
        return { status: "removed" };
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
