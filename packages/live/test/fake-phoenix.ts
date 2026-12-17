// A small stand-in for Supabase Realtime's server, speaking its wire protocol (Phoenix channels, vsn 2.0.0: JSON
// array frames, and the binary frame the client uses for a broadcast it sends), in memory: given to the real
// @supabase/realtime-js as its WebSocket class, so realtime.ts is checked against the library it ships with.
//
// It keeps the rules our project relies on: a channel must be private and its token must pass `allow(token, topic)`
// (our live_may_join) to join, and `allowWrite(token, topic)` (its insert policy, asked once at join as Realtime
// does) to send or track there, broadcasts never echo to their sender, presence is per channel by key, a fresh token comes
// as `access_token`, a token can run out (the channel is then closed by the server, as Realtime does), and the whole
// connection can drop.

type Frame = [string | null, string | null, string, string, unknown];

interface Joined {
  sock: FakeSocket;
  joinRef: string;
  topic: string;
  token: string | null;
  key: string | null;
  /** Presence on at join: hears the presence state and its changes. */
  presence: boolean;
  /** The insert policy passed at join: may send and track. */
  write: boolean;
  meta: Record<string, unknown> | null;
}

export class FakeRealtimeServer {
  sockets = new Set<FakeSocket>();
  joined: Joined[] = [];
  /** Every frame the clients sent, decoded (for the tests to inspect). */
  heard: { topic: string; event: string; payload: unknown }[] = [];
  /** May this token join this topic (without the "realtime:" prefix)? */
  allow: (token: string | null, topic: string) => boolean = () => true;
  /** May this token send and track on this topic? (Asked once, at join.) */
  allowWrite: (token: string | null, topic: string) => boolean = () => true;
  private refs = 0;

  /** The WebSocket class to give the library. */
  transport() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const server = this;
    return class extends FakeSocket {
      constructor(url: string) {
        super(server, url);
      }
    };
  }

  connected(sock: FakeSocket) {
    this.sockets.add(sock);
  }

  disconnected(sock: FakeSocket) {
    this.sockets.delete(sock);
    const gone = this.joined.filter((j) => j.sock === sock);
    this.joined = this.joined.filter((j) => j.sock !== sock);
    for (const j of gone) if (j.key) this.presenceDiff(j.topic, {}, { [j.key]: j });
  }

  receive(sock: FakeSocket, data: unknown) {
    if (data instanceof ArrayBuffer) return this.binaryPush(sock, data);
    const [joinRef, ref, topic, event, payload] = JSON.parse(String(data)) as Frame;
    this.heard.push({ topic, event, payload });
    const reply = (status: string, response: unknown = {}) => sock.deliver([joinRef, ref, topic, "phx_reply", { status, response }]);
    if (topic === "phoenix" && event === "heartbeat") return reply("ok");
    const p = (payload ?? {}) as Record<string, unknown>;
    if (event === "phx_join") {
      const config = (p.config ?? {}) as Record<string, unknown>;
      const token = typeof p.access_token === "string" ? p.access_token : null;
      const sub = topic.replace(/^realtime:/, "");
      if (config.private !== true) return reply("error", { reason: "public channels are off" });
      if (!this.allow(token, sub)) return reply("error", { reason: "Unauthorized: You do not have permissions to read from this Channel topic" });
      this.joined = this.joined.filter((j) => !(j.sock === sock && j.topic === topic));
      const presence = (config.presence ?? {}) as Record<string, unknown>;
      const on = presence.enabled === true;
      const key = on && typeof presence.key === "string" && presence.key ? presence.key : null;
      this.joined.push({ sock, joinRef: joinRef ?? "", topic, token, key, presence: on, write: this.allowWrite(token, sub), meta: null });
      reply("ok", { postgres_changes: [] });
      if (on) sock.deliver([joinRef, null, topic, "presence_state", this.presenceState(topic)]);
      return;
    }
    const j = this.joined.find((x) => x.sock === sock && x.topic === topic);
    if (event === "access_token") {
      for (const x of this.joined) if (x.sock === sock) x.token = typeof p.access_token === "string" ? p.access_token : x.token;
      return reply("ok");
    }
    if (!j) return reply("error", { reason: "not joined" });
    if (event === "phx_leave") {
      this.joined = this.joined.filter((x) => x !== j);
      if (j.key && j.meta) this.presenceDiff(topic, {}, { [j.key]: j });
      return reply("ok");
    }
    if (event === "presence") {
      if (p.event === "track" && j.key && j.write) {
        j.meta = { ...(p.payload as Record<string, unknown>), phx_ref: `r${++this.refs}` };
        this.presenceDiff(topic, { [j.key]: j }, {});
      }
      return reply("ok");
    }
    if (event === "broadcast") {
      if (!j.write) return reply("error", { reason: "Unauthorized: You do not have permissions to write to this Channel topic" });
      this.relay(j, p.event as string, p.payload);
      return reply("ok");
    }
    reply("ok");
  }

  /** A broadcast the client sent as a binary frame (kind 3: userBroadcastPush). */
  private binaryPush(sock: FakeSocket, buf: ArrayBuffer) {
    const v = new Uint8Array(buf);
    if (v[0] !== 3) throw new Error(`unexpected binary kind ${v[0]}`);
    const [jl, rl, tl, el, ml, enc] = [v[1], v[2], v[3], v[4], v[5], v[6]];
    const dec = new TextDecoder();
    let at = 7;
    const take = (n: number) => dec.decode(v.slice(at, (at += n)));
    const joinRef = take(jl);
    const ref = take(rl);
    const topic = take(tl);
    const event = take(el);
    take(ml);
    if (enc !== 1) throw new Error("expected a JSON broadcast");
    const payload = JSON.parse(take(v.length - at));
    this.heard.push({ topic, event: `broadcast:${event}`, payload });
    const j = this.joined.find((x) => x.sock === sock && x.topic === topic);
    const ok = !!j && j.write;
    if (ok) this.relay(j, event, payload);
    if (ref) sock.deliver([joinRef, ref, topic, "phx_reply", { status: ok ? "ok" : "error", response: {} }]);
  }

  private relay(from: Joined, event: string, payload: unknown) {
    for (const j of this.joined) if (j.topic === from.topic && j !== from) j.sock.deliver([null, null, j.topic, "broadcast", { type: "broadcast", event, payload }]);
  }

  /**
   * realtime.send from the database to everyone joined to `topic` (no "realtime:" prefix). Like the real one (Supabase's
   * realtime.send, seen on the live project 12 Dec 2026), an object payload without an `id` gets the message's own id put
   * in it as `id`, a random UUID: what every browser hears carries that extra field.
   */
  fromDatabase(topic: string, event: string, payload: unknown) {
    const id = `30000000-0000-4000-8000-${(++this.refs).toString(16).padStart(12, "0")}`;
    const sent = withMessageId(payload, id);
    for (const j of this.joined) if (j.topic === `realtime:${topic}`) j.sock.deliver([null, null, j.topic, "broadcast", { type: "broadcast", event, payload: sent, meta: { id } }]);
  }

  private presenceState(topic: string) {
    const state: Record<string, { metas: unknown[] }> = {};
    for (const j of this.joined) if (j.topic === topic && j.key && j.meta) (state[j.key] ??= { metas: [] }).metas.push(j.meta);
    return state;
  }

  private presenceDiff(topic: string, joins: Record<string, Joined>, leaves: Record<string, Joined>) {
    const metas = (x: Record<string, Joined>) => Object.fromEntries(Object.entries(x).filter(([, j]) => j.meta).map(([k, j]) => [k, { metas: [j.meta] }]));
    for (const j of this.joined) if (j.topic === topic && j.presence) j.sock.deliver([null, null, topic, "presence_diff", { joins: metas(joins), leaves: metas(leaves) }]);
  }

  /** The server throws a channel off as Realtime does when its token runs out: a system message, then phx_close. */
  expire(topic: string) {
    for (const j of this.joined.filter((x) => x.topic === `realtime:${topic}`)) {
      j.sock.deliver([j.joinRef, null, j.topic, "system", { status: "error", extension: "system", message: "Token has expired 0 seconds ago", channel: topic }]);
      j.sock.deliver([j.joinRef, null, j.topic, "phx_close", {}]);
      this.joined = this.joined.filter((x) => x !== j);
      if (j.key && j.meta) this.presenceDiff(j.topic, {}, { [j.key]: j });
    }
  }

  /** Every connection drops (as when the network goes). */
  dropAll() {
    for (const s of [...this.sockets]) s.serverClose();
  }

  tokensOn(topic: string): (string | null)[] {
    return this.joined.filter((j) => j.topic === `realtime:${topic}`).map((j) => j.token);
  }
}

export class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = 0;
  readonly url: string;
  readonly protocol = "";
  binaryType = "arraybuffer";
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private readonly server: FakeRealtimeServer;

  constructor(server: FakeRealtimeServer, url: string) {
    this.server = server;
    this.url = url;
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      server.connected(this);
      this.onopen?.({});
    }, 1);
  }

  send(data: unknown) {
    if (this.readyState !== 1) return;
    // A copy, as a socket would: the client may reuse its buffers.
    const d = data instanceof ArrayBuffer ? data.slice(0) : data instanceof Uint8Array ? data.slice().buffer : data;
    setTimeout(() => this.server.receive(this, d), 1);
  }

  deliver(frame: Frame) {
    if (this.readyState !== 1) return;
    const text = JSON.stringify(frame);
    setTimeout(() => {
      if (this.readyState === 1) this.onmessage?.({ data: text });
    }, 1);
  }

  close(code = 1000, reason = "") {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.server.disconnected(this);
    setTimeout(() => this.onclose?.({ code, reason, wasClean: true }), 1);
  }

  /** The server's side drops the connection. */
  serverClose() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.server.disconnected(this);
    setTimeout(() => this.onclose?.({ code: 1006, reason: "gone", wasClean: false }), 1);
  }
}

/** What Supabase's realtime.send does to a payload: an object without an `id` key gets `id` set to the message's id. */
export function withMessageId(payload: unknown, id: string): unknown {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload) || Object.hasOwn(payload, "id")) return payload;
  return { ...(payload as Record<string, unknown>), id };
}
