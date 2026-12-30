// Scripted stand-ins for the link's hand-worked tests: a clock that moves only when told, a socket whose channels the
// test joins and feeds by hand, and calls that answer from a script (and record what was asked).
import type { ChannelState, Clock, LiveCalls, LiveChannel, LiveSocket } from "../src/link.ts";
import { LiveLink } from "../src/link.ts";
import type { StepMessage } from "../src/messages.ts";
import { quiet } from "./digests.ts";

export const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
export const ME = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
export const OTHER = "bbbbbbbb-0000-4000-8000-000000000001";
export const THIRD = "bbbbbbbb-0000-4000-8000-000000000002";
export const TOPIC = "0123456789abcdef0123456789abcdef";
export const H0 = "0".repeat(64);
export const H1 = "1".repeat(64);
export const H2 = "2".repeat(64);

export class ManualClock implements Clock {
  t = 0;
  private timers: { at: number; run: () => void; live: boolean }[] = [];
  now() {
    return this.t;
  }
  after(ms: number, run: () => void) {
    const timer = { at: this.t + ms, run, live: true };
    this.timers.push(timer);
    return () => {
      timer.live = false;
    };
  }
  /** Moves time on, running each timer at its time, in order (ties in the order set). */
  async advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      await settle();
      let best: (typeof this.timers)[number] | null = null;
      for (const tm of this.timers) if (tm.live && tm.at <= end && (!best || tm.at < best.at)) best = tm;
      if (!best) break;
      best.live = false;
      this.t = best.at;
      best.run();
    }
    this.t = end;
    this.timers = this.timers.filter((tm) => tm.live);
    await settle();
  }
}

/** Lets pending promise callbacks run, and a SHA-256 on its way land. */
export const settle = () => quiet(5, () => new Promise<void>((r) => setImmediate(r)));

export class ScriptChannel implements LiveChannel {
  readonly topic: string;
  readonly presenceKey: string | null;
  readonly listen: boolean;
  sent: { event: string; payload: Record<string, unknown> }[] = [];
  tracked: Record<string, unknown>[] = [];
  left = false;
  private bl: ((e: string, p: unknown) => void)[] = [];
  private pl: ((s: Record<string, unknown[]>) => void)[] = [];
  private sl: ((s: ChannelState) => void)[] = [];
  constructor(topic: string, presenceKey: string | null, listen: boolean) {
    this.topic = topic;
    this.presenceKey = presenceKey;
    this.listen = listen;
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
    this.sent.push({ event, payload });
  }
  track(payload: Record<string, unknown>) {
    this.tracked.push(payload);
  }
  leave() {
    this.left = true;
  }
  /** The test: the channel's state changes. */
  state(s: ChannelState) {
    for (const l of this.sl) l(s);
  }
  /** The test: a broadcast arrives. */
  hear(event: string, payload: unknown) {
    for (const l of this.bl) l(event, payload);
  }
  presence(state: Record<string, unknown[]>) {
    for (const l of this.pl) l(state);
  }
}

export class ScriptSocket implements LiveSocket {
  channels: ScriptChannel[] = [];
  closed = false;
  open(topic: string, presenceKey: string | null, listen = false) {
    const c = new ScriptChannel(topic, presenceKey, listen);
    this.channels.push(c);
    return c;
  }
  close() {
    this.closed = true;
  }
  /** The latest channel on a topic ending with `end` (":steps", or ":air" for our own air topic). */
  ch(end: string): ScriptChannel {
    const tail = end === ":air" ? `:air:${ME}` : end;
    const c = [...this.channels].reverse().find((x) => x.topic.endsWith(tail));
    if (!c) throw new Error(`no ${end} channel`);
    return c;
  }
  /** The latest channel listening to member `id`'s air topic. */
  ear(id: string): ScriptChannel {
    return this.ch(`:air:${id}`);
  }
  joinAll() {
    this.ch(":steps").state("joined");
    this.ch(":air").state("joined");
  }
}

type Answer = unknown;
/** Calls that answer from per-function queues (a function answer is called with the arguments); records each call. */
export class ScriptCalls {
  asked: { fn: string; args: unknown[] }[] = [];
  queues: Record<string, Answer[]> = { since: [], sync: [], sendStep: [], pen: [], state: [] };
  /** Holds every answer until release() (to test ordering). */
  hold = false;
  private held: (() => void)[] = [];
  answer(fn: keyof LiveCalls, ...answers: Answer[]) {
    this.queues[fn].push(...answers);
    return this;
  }
  release() {
    const h = this.held;
    this.held = [];
    for (const r of h) r();
  }
  calls(): LiveCalls {
    const one = (fn: string) => (...args: unknown[]) => {
      this.asked.push({ fn, args });
      const q = this.queues[fn];
      if (q.length === 0) throw new Error(`no answer scripted for ${fn}(${JSON.stringify(args)})`);
      let a = q.shift();
      if (typeof a === "function") a = (a as (...x: unknown[]) => unknown)(...args);
      return new Promise((resolve) => {
        if (this.hold) this.held.push(() => resolve(a));
        else resolve(a);
      });
    };
    return { since: one("since"), sync: one("sync"), sendStep: one("sendStep"), pen: one("pen"), state: one("state") } as unknown as LiveCalls;
  }
  of(fn: string) {
    return this.asked.filter((a) => a.fn === fn);
  }
}

export const ok = <T>(value: T) => ({ kind: "ok" as const, value });
export const lost = { kind: "failed" as const, reason: "unavailable" as const };

export function step(seq: number, extra: Partial<StepMessage> = {}): StepMessage {
  return { type: "step", session: S, seq, author: ME, turn: 1, label: `Edit ${seq}`, base: H0, result: H1, diff: [{ path: ["a"], set: seq }], fp: H1, kernel: "k1", at: 0, ...extra };
}

export function makeLink(calls = new ScriptCalls(), socket = new ScriptSocket(), clock = new ManualClock()) {
  const link = new LiveLink({ session: S, topic: TOPIC, me: ME, name: "Ben", kernel: "k1", socket, calls: calls.calls(), clock });
  return { link, calls, socket, clock };
}
