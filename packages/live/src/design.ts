// Live design on a page (LV1d): the pen holder's history becomes live steps, and a viewer's page takes each step in
// place. No network and no page of its own: the page is a `DesignApp` (apps/fission/src/live-design.ts makes it from
// the shell), the network a `DesignLink` (LiveLink has it all).
//
// Holding the pen (`hold`):
// - The first copy of the design goes first when the session has none (steps are refused until one exists); taking
//   the pen in a session we followed, we carry on from the text we followed; otherwise our design goes as a big change.
// - Every change to the history is sent as one step: the ops from the text sent last to the text now (diff.ts), with
//   both hashes, the solid fingerprint of the design as drawn, and words from the change ("Extrude 1", "Undo
//   Extrude 1"). A step waits until the design has been rebuilt (its fingerprint is of what is drawn); changes made
//   meanwhile go with it as one step, named after the newest.
// - A step too big for one message goes as a big change (the whole text in chunks, numbered as the next step).
// - "sync-needed": a fresh copy of the text after the step before goes first. A refusal: the server's words are
//   given to `onRefused`, and we start again from a fresh copy at the server's last step.
//
// Following (`follow`, a Follower from follow.ts on our page):
// - A step's ops are applied to the text we followed last (never to the project as it stands: a default a workspace
//   filled in is not the session's), and the hash of the result is what the machine checks. The project is then put
//   in place (warm workspaces kept), and recorded in the history as "Name: label".
// - Once the design is drawn, its fingerprint is compared with the holder's. A difference loads the whole design
//   again, building every body afresh, and is reported; a second difference on the same step is reported and left.
// - A step from another kernel release can't be checked or trusted to build the same: we watch only
//   ("Reload to join"). The release is read from the holder's steps, never from presence (anyone could claim it there).
// - The history is fenced at each step taken in, so Undo can't take back the session's steps; a change made here
//   anyway (only the pen holder changes the design) is taken back at once and `onTakenBack` is called.

import { applyOps, diffProject, type Json } from "./diff.ts";
import { Follower, type FollowLink } from "./follow.ts";
import { sha256 } from "./hash.ts";
import { toChunks } from "./chunks.ts";
import { encodeMessage, type ChunkMessage, type HelloMessage, type PenMessage, type StepMessage } from "./messages.ts";
import { realClock, refusalWords, type Clock, type LinkNotice } from "./link.ts";
import type { ViewerStatus } from "./viewer.ts";

/** The fingerprint a step carries when the holder had no design drawn (Design not open): viewers don't compare it. */
export const NO_FINGERPRINT = "0".repeat(64);

/** How long the holder waits to read the session again when it couldn't (ms). */
export const READ_AGAIN_MS = 1_000;

/** A change to the history as the page's history tells it (core's HistoryChange). */
export type DesignChange =
  | { kind: "start" }
  | { kind: "record"; label: string; merged: boolean }
  | { kind: "amend" }
  | { kind: "undo"; label: string }
  | { kind: "redo"; label: string }
  | { kind: "jump"; label: string; back: boolean }
  | { kind: "fence" };

/** The page, as live design needs it. */
export interface DesignApp {
  /** The kernel release this page builds with. */
  readonly kernel: string;
  /** The project as text now (projectToJson): the same text for the same project. */
  text(): string;
  /** The text of a parsed project (projectToJson's sorting and spacing), for a step's ops applied to it. */
  textOf(json: Json): string;
  /** Called after each change to the history, with what it was; returns an unsubscribe. */
  onChange(listener: (change: DesignChange) => void): () => void;
  /**
   * Once what is drawn is the project as it is now (its rebuild done): the text and the fingerprint of the solids
   * drawn (SHA-256 of the display meshes in timeline order), or null for it when no design is drawn.
   */
  drawn(): Promise<{ text: string; fp: string | null }>;
  /**
   * Puts `text` in place of the project without recording it: warm workspaces update in place, keeping camera,
   * selection and panels where they still hold (`fresh`: the bodies are built again from nothing). Settles once the
   * design is drawn: its fingerprint, or null when a newer put overtook it or no design is drawn.
   */
  put(text: string, fresh: boolean): Promise<string | null>;
  /** Records the project as it is now as one history step named `label`. */
  record(label: string): void;
  /** Puts `text` in place of the project as a design opened afresh (nothing to undo): the first whole design a viewer gets. */
  open(text: string): Promise<void>;
  /** Fences the history at the present (History.fence): returns the release. */
  fence(): () => void;
  /** Takes the project as it is now into the present step, unrecorded (History.amend). */
  amend(): void;
}

/** What a page following a session shows (the people row's dot, or "Reload to join"). */
export type DesignFollowStatus = { state: ViewerStatus } | { state: "watch-only"; reason: "kernel" };

/** What a fingerprint check found wrong, kept to look into (no design text in it). */
export interface FingerprintReport {
  session: string;
  seq: number;
  /** The holder's fingerprint and ours. */
  theirs: string;
  ours: string;
  kernel: string;
  /** "resynced": the whole design was loaded again; "after-resync": it still differed after that. */
  outcome: "resynced" | "after-resync";
  at: number;
}

/** The session's state as the server gives it (live_state), as much as live design needs. */
export interface DesignServerState {
  lastSeq: number;
  syncSeq: number | null;
  members: { id: string; name: string | null }[];
}

/** What live design needs from a link (LiveLink has it). */
export interface DesignLink extends FollowLink {
  readonly session: string;
  readonly me: string;
  pen(): PenMessage | null;
  people(): HelloMessage[];
  post(messages: readonly (StepMessage | ChunkMessage)[]): void;
  postCopy(chunks: readonly ChunkMessage[]): void;
  resend(first: readonly ChunkMessage[]): void;
  onNotice(listener: (n: LinkNotice) => void): () => void;
  /** live_state, or null when it can't be read now. */
  serverState(): Promise<DesignServerState | null>;
}

export interface DesignLiveOptions {
  /** A refused step: the server's words, to show. */
  onRefused?(words: string): void;
  /** Our changes have been waiting for the server (words to show), or no longer are (null). */
  onWaiting?(words: string | null): void;
  /** A change made here while following was taken back (only the pen holder changes the design). */
  onTakenBack?(): void;
  /** A fingerprint that differed, to keep. */
  onReport?(report: FingerprintReport): void;
  /** The clock (ms since 1970), for reports. */
  now?(): number;
  /** Timers (the follower's beats, a retry of reading the session): tests pass a manual one. */
  clock?: Clock;
  /** SHA-256 of a text (hash.ts); tests pass one that lets them act while it is worked out. */
  hash?(text: string): Promise<string>;
}

/** The words a step is sent with, from the changes made since the last step (newest last). */
export function stepLabel(changes: readonly DesignChange[], previous: string): string {
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    switch (c.kind) {
      case "record":
        return c.label || "Edit";
      case "undo":
        return `Undo ${c.label || "edit"}`;
      case "redo":
        return `Redo ${c.label || "edit"}`;
      case "jump":
        return c.back ? `Back to ${c.label || "the start"}` : `Forward to ${c.label || "edit"}`;
      case "start":
        return "Another design";
    }
  }
  // Only amends (a follow-up of the step before: a sketch settled, defaults filled in): its words again.
  return previous || "Edit";
}

/**
 * The name to show for member `id`: as the session lists them (the server's live_state), else "Someone". Never the name
 * presence gives: the sending browser chooses its presence key, so any member could pose as another there (security
 * hunt 2026-12-11 D3).
 */
function nameOf(members: Map<string, string | null>, id: string): string {
  return members.get(id) || "Someone";
}

/** Whether a step can go as one message (a bigger one goes as a big change, in chunks). */
function fits(step: StepMessage): boolean {
  try {
    encodeMessage(step);
    return true;
  } catch {
    return false;
  }
}

/** What the holder is told when a change can't be sent: the too-big words when it was too big, else plain words. */
export function unsentWords(e: unknown): string {
  return e instanceof Error && /too big/.test(e.message) ? refusalWords("too-big") : UNSENT_WORDS;
}

/** Said when a change couldn't be sent live for another reason. */
export const UNSENT_WORDS = "That change couldn't be shared live. Your next change will try again.";

/**
 * Live design on one page. `hold` and `follow` each return a stop; the one page swaps between them as the pen moves
 * (never both at once). What was last followed or kept by the server is kept between them, so taking the pen carries
 * on from it. Nothing is sent, put in place or recorded once a stop is called, whatever was under way.
 */
export function designLive(app: DesignApp, options: DesignLiveOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const clock = options.clock ?? realClock;
  const hash = options.hash ?? sha256;
  /** The session text we hold (after step `seq`), as followed or as sent and kept by the server. */
  let live: { session: string; seq: number; text: string } | null = null;
  /** Names as the session lists them (null: none given), for steps by someone who isn't here now. */
  const members = new Map<string, string | null>();
  const learn = (s: DesignServerState | null) => {
    if (s) for (const m of s.members) members.set(m.id, m.name);
  };

  function hold(link: DesignLink): () => void {
    let stopped = false;
    /** The text after each step sent and not yet followed by a later one the server kept. */
    const texts = new Map<number, string>();
    let seq = 0;
    let sent = "";
    let lastLabel = "";
    let changes: DesignChange[] = [];
    let busy = false;
    let again = false;
    /** Counts starts: a step worked out before the last start (a refusal starts again from a copy) is dropped. */
    let epoch = 0;
    let ready = false;
    /** Whether "your changes are waiting" is said now. */
    let waiting = false;

    /** A whole text as chunks numbered `n` (a copy at the server's last step, or a big change at the next). */
    const chunks = async (n: number, text: string) => toChunks(link.session, n, text, await hash(text));

    /** Reads the session and sends where to start from: a copy (always after a refusal: `copy`), the followed text, or our design as a big change. */
    async function start(copy: boolean) {
      const mine = ++epoch;
      try {
        await startNow(copy, mine);
      } catch (e) {
        // Never silent (live, 12 Dec: a big change that couldn't be written as messages stopped all sending, unsaid).
        if (!stopped && mine === epoch) options.onRefused?.(unsentWords(e));
      }
    }

    async function startNow(copy: boolean, mine: number) {
      ready = false;
      const state = await link.serverState();
      if (stopped) return;
      if (state === null) {
        // Can't read the session now: try again shortly (the pen's own heartbeat keeps it ours meanwhile).
        clock.after(READ_AGAIN_MS, () => void start(copy));
        return;
      }
      learn(state);
      const { text } = await app.drawn();
      // We followed up to the last step: carry on from it (any change since goes as a step).
      const carry = !copy && state.syncSeq !== null && live?.session === link.session && live.seq === state.lastSeq ? live.text : null;
      // No copy yet (a new session) or a fresh start: ours is the copy. Otherwise our design goes as a big change.
      const first = state.syncSeq === null || copy ? state.lastSeq : state.lastSeq + 1;
      const pieces = carry === null ? await chunks(first, text) : null;
      if (stopped || mine !== epoch) return;
      if (pieces === null) {
        seq = state.lastSeq;
        sent = carry!;
      } else {
        if (first === state.lastSeq) link.postCopy(pieces);
        else link.post(pieces);
        seq = first;
        sent = text;
      }
      texts.set(seq, sent);
      ready = true;
      void send();
    }

    async function send() {
      if (!ready) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      let mine = epoch;
      try {
        do {
          again = false;
          mine = epoch;
          const { text, fp } = await app.drawn();
          if (text === sent) {
            changes = [];
            continue;
          }
          const used = changes.length;
          const label = stepLabel(changes, lastLabel);
          const [base, result] = await Promise.all([hash(sent), hash(text)]);
          const step: StepMessage = {
            type: "step",
            session: link.session,
            seq: seq + 1,
            author: link.me, // the server puts in who it was from the sign-in
            turn: link.pen()?.rev ?? 1,
            label,
            base,
            result,
            diff: diffProject(JSON.parse(sent) as Json, JSON.parse(text) as Json),
            fp: fp ?? NO_FINGERPRINT,
            kernel: app.kernel,
            at: 0, // the server's time goes in
          };
          const pieces = fits(step) ? [step] : await chunks(seq + 1, text);
          if (stopped || mine !== epoch) return;
          changes = changes.slice(used); // changes made while this was worked out name the next step
          link.post(pieces); // throws (posting nothing) when a piece can't be written: then seq stays, no gap
          seq++;
          texts.set(seq, text);
          sent = text;
          lastLabel = label;
        } while (again);
      } catch (e) {
        // The change couldn't be worked out or written as messages: said, never dropped silently (live, 12 Dec: the
        // robot arm's chunks were over the message limit and nothing said so). Nothing was posted, so the next change
        // goes from the text last sent, as the next number.
        if (!stopped && mine === epoch) options.onRefused?.(unsentWords(e));
      } finally {
        busy = false;
      }
    }

    const stops = [
      app.onChange((c) => {
        changes.push(c); // a fence names nothing and changes nothing: it sends nothing
        void send();
      }),
      link.onNotice((n) => {
        if (n.kind === "sent") {
          const text = texts.get(n.seq);
          if (text !== undefined) live = { session: link.session, seq: n.seq, text };
          for (const k of [...texts.keys()]) if (k < n.seq) texts.delete(k);
        } else if (n.kind === "sync-needed") {
          const before = texts.get(n.seq - 1);
          if (before !== undefined)
            void chunks(n.seq - 1, before).then((c) => {
              if (!stopped) link.resend(c);
            });
        } else if (n.kind === "refused") {
          options.onRefused?.(n.words);
          // Everything queued is dropped (the link cleared it): start again from a fresh copy at the server's last step.
          texts.clear();
          void start(true);
        } else if (n.kind === "waiting") {
          waiting = n.words !== null;
          options.onWaiting?.(n.words);
        } else if (n.kind === "ended") stop();
      }),
    ];

    function stop() {
      stopped = true;
      if (waiting) options.onWaiting?.(null); // no longer ours to say
      waiting = false;
      for (const s of stops) s();
    }
    void start(false);
    return stop;
  }

  function follow(link: DesignLink, onStatus: (s: DesignFollowStatus) => void): () => void {
    let stopped = false;
    let watchOnly = false;
    /** The step whose fingerprint already led to a full load (a second difference is only reported). */
    let resyncedFor = -1;
    /** The step whose fingerprint led to the whole design being loaded again: checked once more after that load. */
    let recheck: StepMessage | null = null;
    let freshNext = false;
    let opened = false;
    let release: () => void = () => undefined;
    let follower: Follower | null = null;
    let reading = false;
    const stops: (() => void)[] = [];
    const fenceHere = () => void (release = app.fence());
    const show = (s: ViewerStatus) => onStatus(watchOnly ? { state: "watch-only", reason: "kernel" } : { state: s });
    const watch = () => {
      if (watchOnly) return;
      watchOnly = true;
      show(follower!.status());
    };

    void link.serverState().then(learn);

    function check(step: StepMessage, fp: string | null) {
      if (stopped || fp === null || watchOnly || step.fp === NO_FINGERPRINT || live!.seq !== step.seq || fp === step.fp) return;
      const again = resyncedFor === step.seq;
      options.onReport?.({ session: link.session, seq: step.seq, theirs: step.fp, ours: fp, kernel: app.kernel, outcome: again ? "after-resync" : "resynced", at: now() });
      if (again) return;
      resyncedFor = step.seq;
      recheck = step;
      freshNext = true;
      follower!.resync();
    }

    const page = {
      apply: async (step: StepMessage) => {
        if (step.kernel !== app.kernel) watch();
        // Ops that don't apply throw: the follower then loads the whole design.
        const text = app.textOf(applyOps(JSON.parse(live!.text) as Json, step.diff) as Json);
        const h = await hash(text);
        if (stopped || h !== step.result) return h; // a wrong result: the machine loads the whole design
        // Put in place first: a text that doesn't read as a project throws here and is never kept as the session's
        // (LV7 B6), so taking back a change made here always puts back a design that reads.
        const drawn = app.put(text, false);
        live = { session: link.session, seq: step.seq, text };
        app.record(`${nameOf(members, step.author)}: ${step.label}`);
        fenceHere();
        void drawn.then((fp) => check(step, fp));
        return h;
      },
      load: async (seq: number, text: string) => {
        const h = await hash(text);
        if (stopped) return null;
        if (!opened) {
          await app.open(text); // a text that doesn't read throws: not kept (B6)
          opened = true;
          live = { session: link.session, seq, text };
          if (!stopped) fenceHere();
          return h;
        }
        const drawn = app.put(text, freshNext);
        live = { session: link.session, seq, text };
        freshNext = false;
        // The whole design loaded for a fingerprint that differed: that step's fingerprint, checked again (if this is it).
        const again = recheck;
        recheck = null;
        if (again) void drawn.then((fp) => check(again, fp));
        const holder = link.pen()?.holder;
        app.record(`${holder ? nameOf(members, holder) : "Someone"}: Whole design`);
        fenceHere();
        return h;
      },
    };

    async function begin() {
      // Following on from a text we hold (we had the pen, or followed before): from its hash, without loading it again.
      const held = live?.session === link.session ? live : null;
      const from = held ? { seq: held.seq, hash: await hash(held.text) } : undefined;
      if (stopped) return;
      if (held) {
        opened = true;
        fenceHere();
      }
      follower = new Follower({ link, from, page, clock });
      // Another release is only taken from the holder's own steps (only the pen holder can send one), never from presence:
      // anyone in the session could claim the holder's id there and drop everyone to watch only (hunt 2026-12-11 D3).
      stops.push(
        follower.onStatus(show),
        // Someone the list doesn't have yet: read it again (one read at a time), so their steps carry the listed name.
        link.on((m) => {
          if (m.type !== "hello" || members.has(m.user) || reading) return;
          reading = true;
          void link.serverState().then((s) => {
            reading = false;
            learn(s);
          });
        }),
      );
      show(follower.status());
    }
    void begin();

    stops.push(
      app.onChange((c) => {
        // A change someone made here (not a default filled in, not ours): only the holder changes the design.
        if (c.kind === "amend") return;
        // Taken back once the workspace that recorded it has finished its own handling: a size typed in Design is
        // recorded first and drawn after, so put back inside the record the typed design was drawn over the session's
        // (LV1d2's browser check). Looked at again then: a step taken in meanwhile may have settled it already.
        queueMicrotask(() => {
          if (stopped || !live || app.text() === live.text) return;
          try {
            void app.put(live.text, false);
          } catch {
            // Never: only a text that read is kept (B6). If it ever were, the next step or whole load puts it right.
            return;
          }
          app.amend(); // the step it made is left the same as the one before: gone
          options.onTakenBack?.();
        });
      }),
    );

    return () => {
      stopped = true;
      follower?.close();
      for (const s of stops) s();
      release();
    };
  }

  return {
    hold,
    follow,
    /** The session text held now (after step `seq`), or null: for tests and the report. */
    held: () => live,
  };
}
