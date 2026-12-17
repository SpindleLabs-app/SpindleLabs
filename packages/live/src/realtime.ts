// The real socket behind a LiveLink (LV1c): Supabase Realtime through its own client library, @supabase/realtime-js
// (MIT), so the socket's heartbeats, rejoins and token refresh are the library's tested code, not ours.
//
// - Every channel is private (config.private): the server checks live_may_join for each join, with "Allow public
//   access" off in the project's Realtime settings (LV1b). Broadcasts never echo to the sender.
// - The access token comes from packages/account (accessToken: refreshed a minute before it runs out). The library
//   asks for it on connect and on every heartbeat and sends it on, so a long session never runs out.
// - A channel the server closes (a token that ran out while a laptop slept, a server restart) is opened again after a
//   short wait, longer each time; the library itself rejoins a channel after an error or a dropped connection.
// - Presence: on air channels only. On our own, keyed by our member id, we track; on another member's we only listen
//   (presence on, no key, never tracked). Listeners get each key's tracked payloads without the library's own fields.
// - Closed means closed: the library reconnects after a drop by first waiting for a token still being fetched, then
//   connecting, and a close inside that wait would be undone. So once closed, a connection that opens anyway is
//   closed again at once (the open state callback below).

import { RealtimeClient, REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/realtime-js";
import type { ChannelState, LiveChannel, LiveSocket } from "./link.ts";

export interface RealtimeSocketOptions {
  /** The Supabase project's address (https://<ref>.supabase.co). */
  url: string;
  /** The project's public (anon) key. */
  anonKey: string;
  /** The signed-in person's access token, fresh; null when signed out. */
  accessToken: () => Promise<string | null>;
  /** Tests only: a WebSocket-like class, faster beats and rejoins. */
  transport?: unknown;
  heartbeatIntervalMs?: number;
  reconnectAfterMs?: (tries: number) => number;
  timeoutMs?: number;
  /** Waits before opening a closed channel again: first, and most. */
  reopenFirstMs?: number;
  reopenMaxMs?: number;
}

/** The Realtime address for a project address: wss://<ref>.supabase.co/realtime/v1 (ws:// for a local http one). */
export function realtimeUrl(projectUrl: string): string {
  const u = new URL("/realtime/v1", projectUrl);
  u.protocol = u.protocol === "http:" ? "ws:" : "wss:";
  return u.href;
}

/** Each key's tracked payloads, without the library's own presence_ref. */
export function presenceOf(state: Record<string, unknown>): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const [key, metas] of Object.entries(state)) {
    if (!Array.isArray(metas)) continue;
    out[key] = metas.map((m) => {
      if (typeof m !== "object" || m === null) return m;
      const { presence_ref: _ref, ...rest } = m as Record<string, unknown>;
      return rest;
    });
  }
  return out;
}

export function realtimeSocket(o: RealtimeSocketOptions): LiveSocket {
  const client = new RealtimeClient(realtimeUrl(o.url), {
    params: { apikey: o.anonKey },
    accessToken: o.accessToken,
    ...(o.transport ? { transport: o.transport as never } : {}),
    ...(o.heartbeatIntervalMs ? { heartbeatIntervalMs: o.heartbeatIntervalMs } : {}),
    ...(o.reconnectAfterMs ? { reconnectAfterMs: o.reconnectAfterMs } : {}),
    ...(o.timeoutMs ? { timeout: o.timeoutMs } : {}),
  });
  // The token must be in hand before the first join: a private channel joined without it is refused.
  const ready = client.setAuth().catch(() => undefined);
  const first = o.reopenFirstMs ?? 1_000;
  const most = o.reopenMaxMs ?? 30_000;
  const open = new Set<ChannelHandle>();
  let closed = false;
  const stayClosed = () => {
    if (closed) void client.disconnect();
  };
  client.stateChangeCallbacks.open.push(["live-closed", stayClosed]);
  return {
    open(topic, presenceKey, listen = false) {
      const h = new ChannelHandle(client, ready, topic, presenceKey, presenceKey !== null || listen, first, most, () => open.delete(h));
      open.add(h);
      return h;
    },
    close() {
      closed = true;
      for (const h of [...open]) h.leave();
      void client.disconnect();
    },
  };
}

class ChannelHandle implements LiveChannel {
  private ch: RealtimeChannel | null = null;
  private state: ChannelState = "joining";
  private left = false;
  private waitMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private bl: ((e: string, p: unknown) => void)[] = [];
  private pl: ((s: Record<string, unknown[]>) => void)[] = [];
  private sl: ((s: ChannelState) => void)[] = [];

  private readonly client: RealtimeClient;
  private readonly topic: string;
  private readonly presenceKey: string | null;
  /** Hears presence: our own air channel (with a key) or another member's (without). */
  private readonly presence: boolean;
  private readonly firstMs: number;
  private readonly mostMs: number;
  private readonly gone: () => void;

  constructor(client: RealtimeClient, ready: Promise<unknown>, topic: string, presenceKey: string | null, presence: boolean, firstMs: number, mostMs: number, gone: () => void) {
    this.client = client;
    this.topic = topic;
    this.presenceKey = presenceKey;
    this.presence = presence;
    this.firstMs = firstMs;
    this.mostMs = mostMs;
    this.gone = gone;
    this.waitMs = firstMs;
    void ready.then(() => {
      if (!this.left) this.make();
    });
  }

  private make() {
    const config = { private: true, broadcast: { self: false, ack: false }, presence: { key: this.presenceKey ?? "", enabled: this.presence } };
    const ch = this.client.channel(this.topic, { config });
    this.ch = ch;
    ch.on("broadcast", { event: "*" }, (m: { event?: unknown; payload?: unknown }) => {
      if (this.ch !== ch || typeof m.event !== "string") return;
      for (const l of [...this.bl]) l(m.event, m.payload);
    });
    if (this.presence) {
      ch.on("presence", { event: "sync" }, () => {
        if (this.ch !== ch) return;
        const state = presenceOf(ch.presenceState() as Record<string, unknown>);
        for (const l of [...this.pl]) l(state);
      });
    }
    ch.subscribe((status) => {
      if (this.ch !== ch || this.left) return;
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        this.waitMs = this.firstMs;
        this.set("joined");
      } else if (status === REALTIME_SUBSCRIBE_STATES.CLOSED) {
        // The server closed it (the library won't rejoin a closed channel): open a new one after a while.
        this.set("joining");
        this.reopen(ch);
      } else {
        this.set("joining"); // an error or a timeout: the library rejoins by itself
      }
    });
  }

  private reopen(old: RealtimeChannel) {
    if (this.timer) return;
    const wait = this.waitMs;
    this.waitMs = Math.min(this.mostMs, this.waitMs * 2);
    this.ch = null;
    void this.client.removeChannel(old).catch(() => undefined);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.left) this.make();
    }, wait);
  }

  private set(s: ChannelState) {
    if (this.state === s) return;
    this.state = s;
    for (const l of [...this.sl]) l(s);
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
    // Only over the joined socket: never the library's HTTP fallback for a channel not joined.
    if (this.state !== "joined" || !this.ch) return;
    void this.ch.send({ type: "broadcast", event, payload }).catch(() => undefined);
  }

  track(payload: Record<string, unknown>) {
    if (this.state !== "joined" || !this.ch || !this.presenceKey) return;
    void this.ch.track(payload).catch(() => undefined);
  }

  leave() {
    if (this.left) return;
    this.left = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ch = this.ch;
    this.ch = null;
    this.state = "closed";
    if (ch) void this.client.removeChannel(ch).catch(() => undefined);
    this.gone();
  }
}
