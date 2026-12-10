// How live messages travel, as an interface the rest of packages/live is
// written against, and an in-memory fake for tests. The real one (LV1c) is
// Supabase Realtime: steps and pen changes arrive from the server's private
// topic, pointers and presence on a second one. The fake is a seeded network
// with a clock of its own that loses, repeats, delays (and so reorders)
// messages and drops whole connections for a while, the same way every time
// for the same seed.

import { encodeMessage, parseMessage, type LiveMessage } from "./messages.ts";

export type TransportStatus = "connecting" | "open" | "closed";

export interface Transport {
  /** Sends to everyone else in the session. Never throws for a network fault; a message may simply not arrive. */
  send(message: LiveMessage): void;
  /** Calls `listener` with each message that arrives and passes parseMessage's checks. Gives a function that stops it. */
  on(listener: (message: LiveMessage) => void): () => void;
  /** Calls `listener` when status() changes. Gives a function that stops it. */
  onStatus(listener: (status: TransportStatus) => void): () => void;
  status(): TransportStatus;
  /** Leaves the session for good. */
  close(): void;
}

/** A small seeded random number generator (mulberry32): the same seed always gives the same numbers. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FakeNetworkOptions {
  /** Chance each delivery is lost (0..1). */
  loss?: number;
  /** Chance each delivery arrives twice. */
  duplicate?: number;
  /** Each delivery takes between these many milliseconds (uniform), so later sends can overtake earlier ones. */
  minDelayMs?: number;
  maxDelayMs?: number;
}

interface Pending {
  at: number;
  run: () => void;
}

/** A fake network: endpoints joined to one session, and a clock that only moves when advance() is called. */
export class FakeNetwork {
  readonly random: () => number;
  loss: number;
  duplicate: number;
  minDelayMs: number;
  maxDelayMs: number;
  private clock = 0;
  private queue: Pending[] = [];
  private endpoints = new Map<string, FakeTransport>();
  /** Messages a receiver's checks refused (should stay 0 unless a test sends bad text). */
  refused = 0;

  constructor(seed: number, options: FakeNetworkOptions = {}) {
    this.random = seededRandom(seed);
    this.loss = options.loss ?? 0;
    this.duplicate = options.duplicate ?? 0;
    this.minDelayMs = options.minDelayMs ?? 1;
    this.maxDelayMs = options.maxDelayMs ?? 1;
  }

  now(): number {
    return this.clock;
  }

  /** A new endpoint named `name`, open at once. */
  connect(name: string): FakeTransport {
    if (this.endpoints.has(name)) throw new Error(`${name} is already connected`);
    const t = new FakeTransport(this, name);
    this.endpoints.set(name, t);
    return t;
  }

  /** Runs `run` at `at` (clock milliseconds). Ties run in the order scheduled. */
  schedule(at: number, run: () => void) {
    this.queue.push({ at: Math.max(at, this.clock), run });
  }

  /** A delivery time for one message, or null when it is lost. */
  private delay(): number | null {
    if (this.random() < this.loss) return null;
    return this.minDelayMs + Math.floor(this.random() * (this.maxDelayMs - this.minDelayMs + 1));
  }

  /**
   * Delivers `run` as one message would be: maybe lost, maybe twice, after a random delay; never to or from an
   * endpoint that is down when it is sent or when it arrives.
   */
  carry(from: string, to: string, run: () => void) {
    if (!this.up(from) || !this.up(to)) return;
    const copies = this.random() < this.duplicate ? 2 : 1;
    for (let i = 0; i < copies; i++) {
      const d = this.delay();
      if (d === null) continue;
      this.schedule(this.clock + d, () => {
        if (this.up(to)) run();
      });
    }
  }

  /** Sends text from `from` to every other open endpoint. */
  broadcast(from: string, text: string) {
    for (const [name, t] of this.endpoints) if (name !== from) this.carry(from, name, () => t.receive(text));
  }

  private up(name: string): boolean {
    return this.endpoints.get(name)?.status() === "open";
  }

  /** Takes `name` off the network for `ms` milliseconds (status "connecting"), then back. */
  drop(name: string, ms: number) {
    const t = this.endpoints.get(name);
    if (!t || t.status() !== "open") return;
    t.setStatus("connecting");
    this.schedule(this.clock + ms, () => t.setStatus("open")); // (a closed endpoint stays closed: setStatus)
  }

  /** Moves the clock on by `ms`, running everything due on the way, in time order. */
  advance(ms: number) {
    const end = this.clock + ms;
    for (;;) {
      let best = -1;
      for (let i = 0; i < this.queue.length; i++) {
        const q = this.queue[i];
        if (q.at > end) continue;
        // The queue is in the order things were scheduled, so the first of equal times is the earliest scheduled.
        if (best < 0 || q.at < this.queue[best].at) best = i;
      }
      if (best < 0) break;
      const [q] = this.queue.splice(best, 1);
      this.clock = q.at;
      q.run();
    }
    this.clock = end;
  }

  /** Nothing waiting to be delivered. */
  idle(): boolean {
    return this.queue.length === 0;
  }

  /** From now on nothing is lost or repeated. */
  heal() {
    this.loss = 0;
    this.duplicate = 0;
  }
}

/** One endpoint of a FakeNetwork. Messages are sent as text and checked by parseMessage on arrival, as the real one will. */
export class FakeTransport implements Transport {
  private listeners = new Set<(m: LiveMessage) => void>();
  private statusListeners = new Set<(s: TransportStatus) => void>();
  private state: TransportStatus = "open";
  readonly network: FakeNetwork;
  readonly name: string;

  constructor(network: FakeNetwork, name: string) {
    this.network = network;
    this.name = name;
  }

  send(message: LiveMessage) {
    // (The network carries nothing from an endpoint that isn't open.)
    this.network.broadcast(this.name, encodeMessage(message));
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

  close() {
    this.setStatus("closed");
    this.listeners.clear();
  }

  /** Used by FakeNetwork: text arriving. */
  receive(text: string) {
    // (Only called by the network, which delivers only to an open endpoint.)
    const parsed = parseMessage(text);
    if (!parsed.ok) {
      this.network.refused++;
      return;
    }
    for (const l of [...this.listeners]) l(parsed.message);
  }

  /** Used by FakeNetwork. */
  setStatus(status: TransportStatus) {
    if (this.state === status || this.state === "closed") return;
    this.state = status;
    for (const l of [...this.statusListeners]) l(status);
  }
}
