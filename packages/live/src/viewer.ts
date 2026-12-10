// What a viewer's browser does with the steps and chunks that reach it: a
// pure state machine with no clock, no network and no project. Each event
// gives a new state and a list of actions for the caller to carry out
// (apply these ops, ask for the steps after n, ask for the whole project,
// load this text), and the caller reports back what came of them (the hash
// of the text it now has). So every path, lost and repeated and late
// messages included, is tested in node against a plain model.
//
// Rules:
// - Step n+1 whose base is the hash we have: apply it, then check that the
//   text we get hashes to its result. Steps already had are ignored.
// - A step further ahead waits in the buffer, and we ask for the steps after
//   the last one we have (a catch-up). A catch-up that brings nothing while a
//   gap remains, or a gap that outlasts CATCH_UP_TRIES timeouts, asks for the
//   whole project instead.
// - A base or result that doesn't match, or ops that don't apply, ask for
//   the whole project (a full sync): its chunks, joined, must hash to the
//   hash they carry; then the buffered steps after it carry on.
// - Chunks also carry a change too big for one step: they are joined and
//   loaded like a full sync, without stopping the steps around them.

import type { ChunkMessage, LiveMessage, StepMessage } from "./messages.ts";

/** Timeouts (each `gap-timeout` event) a gap may last before the viewer asks for the whole project. */
export const CATCH_UP_TRIES = 3;
/** Most steps kept waiting; further ones are dropped and fetched again by a catch-up. */
export const BUFFER_MAX = 2_000;

/** Pieces of a whole project text arriving as chunks. */
export interface Assembly {
  seq: number;
  hash: string;
  of: number;
  /** The pieces so far, by part number. */
  parts: Record<number, string>;
  /** All pieces are here; waiting to be loaded. */
  ready: boolean;
  /** Handed to the caller to load; waiting for its hash. */
  loading: boolean;
}

export interface ViewerState {
  /** The last step whose result we have (0: before any step). */
  haveSeq: number;
  /** SHA-256 of the project text we have, or null before the first full sync. */
  haveHash: string | null;
  /** Steps after haveSeq that arrived early, by seq, lowest first, no two the same. */
  buffer: StepMessage[];
  /** The step handed to the caller to apply, waiting for its hash. */
  applying: StepMessage | null;
  /** The catch-up asked for (steps after `after`) and how many timeouts it has lasted, or null. */
  asked: { after: number; tries: number } | null;
  /** True when what we have can't be trusted: no step is applied until a whole project is loaded. */
  wantSync: boolean;
  /** Whole-project chunks being collected, or null. */
  assembly: Assembly | null;
}

export type ViewerEvent =
  | { kind: "step"; step: StepMessage }
  | { kind: "chunk"; chunk: ChunkMessage }
  /** The caller applied `seq`'s ops: the new text's hash, or null when they didn't apply. */
  | { kind: "applied"; seq: number; hash: string | null }
  /** The caller loaded the whole text for `seq`: its hash, or null when it didn't read. */
  | { kind: "loaded"; seq: number; hash: string | null }
  /** The answer to "steps after `after`": steps and chunks, any order. */
  | { kind: "catch-up-reply"; after: number; messages: LiveMessage[] }
  /** Word that the session has reached step `seq` (a heartbeat, the pen); asks for the steps if we're behind. */
  | { kind: "head"; seq: number }
  /** A while passed with no progress. */
  | { kind: "gap-timeout" };

export type ViewerAction =
  | { kind: "apply"; step: StepMessage }
  | { kind: "ask-since"; after: number }
  | { kind: "ask-full-sync" }
  | { kind: "load"; seq: number; text: string; hash: string };

export interface ViewerResult {
  state: ViewerState;
  actions: ViewerAction[];
}

/** What the people row's dot shows: live, catching up (amber), or loading the whole design. */
export type ViewerStatus = "live" | "catching-up" | "syncing";

/** A viewer that has nothing yet: asks for the whole project. */
export function viewerJoin(): ViewerResult {
  const state: ViewerState = { haveSeq: 0, haveHash: null, buffer: [], applying: null, asked: null, wantSync: true, assembly: null };
  return { state, actions: [{ kind: "ask-full-sync" }] };
}

/** A viewer that already has the project as it stood after step `seq` (text hash `hash`). */
export function viewerFrom(seq: number, hash: string): ViewerState {
  return { haveSeq: seq, haveHash: hash, buffer: [], applying: null, asked: null, wantSync: false, assembly: null };
}

export function viewerStatus(state: ViewerState): ViewerStatus {
  if (state.wantSync) return "syncing";
  if (state.asked || state.buffer.length > 0) return "catching-up";
  return "live";
}

/** The step we need next. */
const nextSeq = (s: ViewerState): number => (s.applying ? s.applying.seq : s.haveSeq) + 1;

/** Handles one event. Never throws; `state` is not changed. */
export function viewerStep(state: ViewerState, event: ViewerEvent): ViewerResult {
  const s: ViewerState = { ...state, buffer: [...state.buffer], assembly: state.assembly && { ...state.assembly, parts: { ...state.assembly.parts } } };
  const actions: ViewerAction[] = [];
  switch (event.kind) {
    case "step":
      take(s, event.step);
      break;
    case "chunk":
      piece(s, event.chunk);
      break;
    case "catch-up-reply": {
      const before = s.haveSeq;
      for (const m of event.messages) {
        if (m.type === "step") take(s, m);
        else if (m.type === "chunk") piece(s, m);
      }
      // The server has nothing more after what we have, yet later steps are waiting: the missing ones are gone.
      const answersUs = s.asked !== null && event.after === s.asked.after;
      const brought = s.buffer.some((b) => b.seq === nextSeq(s)) || s.assembly !== null || s.haveSeq > before;
      if (answersUs && !brought && hasGap(s)) startSync(s, actions);
      break;
    }
    case "applied":
      if (!s.applying || s.applying.seq !== event.seq) break; // an old answer
      if (event.hash !== null && event.hash === s.applying.result) {
        s.haveSeq = s.applying.seq;
        s.haveHash = event.hash;
        s.applying = null;
        if (s.asked && s.haveSeq > s.asked.after) s.asked = null;
      } else startSync(s, actions);
      break;
    case "loaded": {
      const a = s.assembly;
      if (!a || !a.loading || a.seq !== event.seq) break;
      s.assembly = null;
      if (event.hash !== null && event.hash === a.hash) {
        if (s.wantSync || a.seq > s.haveSeq) {
          s.haveSeq = a.seq;
          s.haveHash = a.hash;
          s.wantSync = false;
          s.buffer = s.buffer.filter((b) => b.seq > a.seq);
          if (s.asked && s.haveSeq > s.asked.after) s.asked = null;
        }
      } else startSync(s, actions);
      break;
    }
    case "head":
      if (event.seq >= nextSeq(s) && !s.wantSync && !s.asked && !s.buffer.some((b) => b.seq === nextSeq(s)) && !s.applying) {
        s.asked = { after: s.haveSeq, tries: 0 };
        actions.push({ kind: "ask-since", after: s.haveSeq });
      }
      break;
    case "gap-timeout":
      if (s.wantSync) {
        if (!s.assembly?.loading && !s.assembly?.ready) actions.push({ kind: "ask-full-sync" });
      } else if (s.asked) {
        s.asked = { after: s.haveSeq, tries: s.asked.tries + 1 };
        if (s.asked.tries >= CATCH_UP_TRIES) startSync(s, actions);
        else actions.push({ kind: "ask-since", after: s.haveSeq });
      }
      break;
  }
  pump(s, actions);
  return { state: s, actions };
}

/** True when a step after the one we need is waiting and the one we need isn't. */
function hasGap(s: ViewerState): boolean {
  return s.buffer.length > 0 && s.buffer[0].seq > nextSeq(s);
}

/** Keeps a step that arrived (once, in seq order) unless we already have it. */
function take(s: ViewerState, step: StepMessage) {
  if (step.seq < nextSeq(s) && !s.wantSync) return;
  if (s.applying?.seq === step.seq) return;
  const at = s.buffer.findIndex((b) => b.seq >= step.seq);
  if (at >= 0 && s.buffer[at].seq === step.seq) return;
  if (s.buffer.length >= BUFFER_MAX) return; // fetched again by a catch-up
  if (at < 0) s.buffer.push(step);
  else s.buffer.splice(at, 0, step);
}

/** Collects a chunk of a whole project newer than what we have (any, while we want a sync). */
function piece(s: ViewerState, c: ChunkMessage) {
  if (!s.wantSync && c.seq <= s.haveSeq) return;
  let a = s.assembly;
  if (a && (a.loading || a.ready)) return; // finish this one first; a newer one comes again by catch-up
  if (a && c.seq < a.seq) return;
  if (!a || c.seq > a.seq || c.hash !== a.hash || c.of !== a.of) {
    a = { seq: c.seq, hash: c.hash, of: c.of, parts: {}, ready: false, loading: false };
    s.assembly = a;
  }
  if (Object.hasOwn(a.parts, c.part)) return;
  a.parts[c.part] = c.text;
  if (Object.keys(a.parts).length === a.of) a.ready = true;
}

/** What we have can't be trusted: drop what's in hand and ask for the whole project. */
function startSync(s: ViewerState, actions: ViewerAction[]) {
  s.wantSync = true;
  s.applying = null;
  s.asked = null;
  // A whole project already collected stays: loading it is the sync we want.
  if (s.assembly && !s.assembly.ready) s.assembly = null;
  actions.push({ kind: "ask-full-sync" });
}

/** Hands the caller the next thing to do, if nothing is in hand. */
function pump(s: ViewerState, actions: ViewerAction[]) {
  if (s.applying || s.assembly?.loading) return;
  const a = s.assembly;
  if (a?.ready) {
    if (!s.wantSync && a.seq <= s.haveSeq) {
      s.assembly = null; // steps already took us past it
    } else {
      let text = "";
      for (let i = 0; i < a.of; i++) text += a.parts[i];
      s.assembly = { ...a, loading: true };
      actions.push({ kind: "load", seq: a.seq, text, hash: a.hash });
      return;
    }
  }
  if (s.wantSync) return;
  while (s.buffer.length > 0 && s.buffer[0].seq <= s.haveSeq) s.buffer.shift();
  const next = s.buffer[0];
  if (next && next.seq === s.haveSeq + 1) {
    s.buffer.shift();
    if (next.base !== s.haveHash) {
      startSync(s, actions);
      return;
    }
    s.applying = next;
    actions.push({ kind: "apply", step: next });
    return;
  }
  if (next && !s.asked && !(s.assembly && s.assembly.seq >= s.haveSeq + 1)) {
    s.asked = { after: s.haveSeq, tries: 0 };
    actions.push({ kind: "ask-since", after: s.haveSeq });
  }
}
