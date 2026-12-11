// A viewer's browser following a live session (LV1c): runs the viewer's state machine (viewer.ts) on what the link
// brings, carries out its actions (asks the link for the steps after n or the whole design; hands steps and whole
// texts to the page to apply), and keeps time (a steady beat for the machine's retries).
//
// When to look for missed steps without being told: each time the link (re)opens (a dropped connection hears nothing
// while it is down, and steps broadcast before we first joined were never heard), and every QUIET_CHECK_MS while
// nothing else happens (a broadcast lost without the connection dropping would otherwise leave the last step unseen).
// A look is a catch-up from the step we have; its last step is given to the machine as a head, so a gap is asked for
// in the usual way. Looks wait while the whole design is loading (the load's own catch-up covers it).
//
// The page's part (LV1d) is two calls: apply a step in place and give the new text's hash, or load a whole text and
// give its hash. Either may fail (null): the machine then asks for the whole design.

import type { LiveMessage, StepMessage } from "./messages.ts";
import { realClock, type CatchUp, type Clock } from "./link.ts";
import type { TransportStatus } from "./transport.ts";
import { viewerFrom, viewerJoin, viewerStatus, viewerStep, type ViewerAction, type ViewerEvent, type ViewerState, type ViewerStatus } from "./viewer.ts";

/** The machine's beat (its retries wait one to two beats). */
export const BEAT_MS = 1_000;
/** A look for missed steps when nothing has happened for this long. */
export const QUIET_CHECK_MS = 30_000;

/** What a follower needs from a link (LiveLink has it; tests may give less). */
export interface FollowLink {
  on(listener: (m: LiveMessage) => void): () => void;
  onStatus(listener: (s: TransportStatus) => void): () => void;
  onHead(listener: (seq: number) => void): () => void;
  status(): TransportStatus;
  catchUp(after: number): Promise<CatchUp | null>;
  fullSync(): Promise<CatchUp | null>;
}

export interface FollowPage {
  /** Applies the step's ops to the design in place; the new text's SHA-256, or null when they don't apply. */
  apply(step: StepMessage): Promise<string | null>;
  /** Replaces the design with `text` (the project after step `seq`); its SHA-256, or null when it doesn't read. */
  load(seq: number, text: string, hash: string): Promise<string | null>;
}

export interface FollowOptions {
  link: FollowLink;
  page: FollowPage;
  clock?: Clock;
  /** The design we already have (after step `seq`, text hash `hash`); without it we start by loading the whole design. */
  from?: { seq: number; hash: string };
}

export class Follower {
  private state: ViewerState;
  private readonly link: FollowLink;
  private readonly page: FollowPage;
  private readonly clock: Clock;
  private inbox: ViewerEvent[] = [];
  private draining = false;
  private wantLook = false;
  private looking = false;
  private closed = false;
  private lastStatus: ViewerStatus;
  private stops: (() => void)[] = [];
  private stopBeat: () => void = () => undefined;
  private stopQuiet: () => void = () => undefined;
  private statusListeners = new Set<(s: ViewerStatus) => void>();
  /** Counts for tests and the people row's report. */
  readonly counts = { applied: 0, loaded: 0, catchUps: 0, fullSyncs: 0, looks: 0 };

  constructor(o: FollowOptions) {
    this.link = o.link;
    this.page = o.page;
    this.clock = o.clock ?? realClock;
    let first: ViewerAction[] = [];
    if (o.from) this.state = viewerFrom(o.from.seq, o.from.hash);
    else {
      const j = viewerJoin();
      this.state = j.state;
      first = j.actions;
    }
    this.lastStatus = viewerStatus(this.state);
    this.stops.push(
      this.link.on((m) => {
        if (m.type === "step") this.push({ kind: "step", step: m });
        else if (m.type === "chunk") this.push({ kind: "chunk", chunk: m });
      }),
      this.link.onHead((seq) => this.push({ kind: "head", seq })),
      this.link.onStatus((s) => {
        if (s === "open") this.look();
      }),
    );
    this.beat();
    this.quiet();
    for (const a of first) this.act(a);
  }

  /** The machine's state (read only). */
  viewer(): ViewerState {
    return this.state;
  }

  /** live, catching-up or syncing: the people row's dot. */
  status(): ViewerStatus {
    return this.lastStatus;
  }

  onStatus(listener: (s: ViewerStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /**
   * Loads the whole design again although every hash matched (LV1d: the solid fingerprint after a rebuild differs
   * from the holder's). The page's next `load` is the answer; nothing more is asked while one is on its way.
   */
  resync() {
    this.push({ kind: "distrust" });
  }

  /** Stops following (the link is the caller's to close): its beats stop, and answers still on their way are dropped. */
  close() {
    this.closed = true;
    for (const s of this.stops) s();
    this.stopBeat();
    this.stopQuiet();
    this.statusListeners.clear();
  }

  private push(e: ViewerEvent) {
    if (this.closed) return;
    this.inbox.push(e);
    void this.drain();
  }

  private async drain() {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.inbox.length > 0 && !this.closed) {
        const e = this.inbox.shift()!;
        const r = viewerStep(this.state, e);
        this.state = r.state;
        for (const a of r.actions) await this.act(a);
      }
    } finally {
      this.draining = false;
    }
    this.settled();
  }

  private settled() {
    const s = viewerStatus(this.state);
    if (s !== this.lastStatus) {
      this.lastStatus = s;
      for (const l of [...this.statusListeners]) l(s);
    }
    if (this.wantLook) this.look();
  }

  private async act(a: ViewerAction) {
    switch (a.kind) {
      case "apply": {
        let hash: string | null = null;
        try {
          hash = await this.page.apply(a.step);
        } catch {
          hash = null;
        }
        this.counts.applied++;
        this.inbox.unshift({ kind: "applied", seq: a.step.seq, hash });
        break;
      }
      case "load": {
        let hash: string | null = null;
        try {
          hash = await this.page.load(a.seq, a.text, a.hash);
        } catch {
          hash = null;
        }
        this.counts.loaded++;
        this.inbox.unshift({ kind: "loaded", seq: a.seq, hash });
        break;
      }
      case "ask-since": {
        this.counts.catchUps++;
        const after = a.after;
        void this.link.catchUp(after).then((r) => this.reply(after, r));
        break;
      }
      case "ask-full-sync":
        this.counts.fullSyncs++;
        void this.link.fullSync().then((r) => this.reply(-1, r));
        break;
    }
  }

  /**
   * A catch-up's pieces as the reply to "steps after `after`" (-1: not an answer to a catch-up), then its last step as
   * a head: when a piece at the end was refused (or more steps came than the machine keeps waiting), the machine asks
   * for the rest at once instead of at the next quiet look.
   */
  private reply(after: number, r: CatchUp | null) {
    if (!r || this.closed) return; // no answer: the beat asks again
    this.push({ kind: "catch-up-reply", after, messages: r.messages });
    this.push({ kind: "head", seq: r.lastSeq });
  }

  /** Looks for missed steps (now, or once the whole design has loaded). */
  private look() {
    this.wantLook = true;
    if (this.looking || this.closed || this.draining || viewerStatus(this.state) === "syncing") return;
    this.wantLook = false;
    this.looking = true;
    this.counts.looks++;
    void this.link.catchUp(this.state.haveSeq).then((r) => {
      this.looking = false;
      if (r === null) {
        // No answer (offline?): look again a little later, not on every beat.
        this.clock.after(2 * BEAT_MS, () => this.look());
        return;
      }
      this.reply(-1, r);
    });
  }

  private beat() {
    this.stopBeat = this.clock.after(BEAT_MS, () => {
      this.beat();
      this.push({ kind: "gap-timeout" });
    });
  }

  private quiet() {
    this.stopQuiet = this.clock.after(QUIET_CHECK_MS, () => {
      this.quiet();
      this.look();
    });
  }
}
