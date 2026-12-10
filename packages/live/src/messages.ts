// Every message a live session sends, and the strict checks each one passes
// before anything acts on it. A message with a field we don't know, a field
// missing, a wrong type, a number out of range or too many bytes is refused
// whole, with one plain reason. Steps and pen changes come from the server
// (live_step / live_pen, LV1b) on a topic only it can write; pointers, looks,
// hello and bye travel between browsers on a second topic and are only ever
// drawn, never trusted for the design.

import { HASH_PATTERN } from "./hash.ts";
import { LIVE_LIMITS } from "./rules.ts";
import type { Json, Op, Path } from "./diff.ts";

/** One change by the pen holder: project text `base` (SHA-256) became `result` by applying `diff`. */
export interface StepMessage {
  type: "step";
  /** The session (its id). */
  session: string;
  /** 1, 2, 3... with no gaps; the server checks it is exactly one more than the last. */
  seq: number;
  /** Who made it (the server fills it in from the sign-in, never the browser). */
  author: string;
  /** Which turn with the pen it belongs to (1, 2, ...): the steps one person made before handing over. */
  turn: number;
  /** What the history list says ("Extrude 1"). */
  label: string;
  /** SHA-256 of the project text before. */
  base: string;
  /** SHA-256 of the project text after. */
  result: string;
  /** The ops from before to after (diff.ts). */
  diff: Op[];
  /** The solid fingerprint after the holder's rebuild (SHA-256 of the display meshes, LV1d). */
  fp: string;
  /** The kernel release the holder built it with; a different release can only watch. */
  kernel: string;
  /** When the server accepted it, in milliseconds since 1970. */
  at: number;
}

/** One piece of the whole project text as it stood after step `seq` (a full sync, or a change too big for one step). */
export interface ChunkMessage {
  type: "chunk";
  session: string;
  /** The project text is the one after this step (0: before any step). */
  seq: number;
  /** Which piece, from 0. */
  part: number;
  /** How many pieces. */
  of: number;
  /** SHA-256 of the whole text, all pieces joined. */
  hash: string;
  text: string;
}

/** Who holds the pen and who is asking, sent by the server after every change. */
export interface PenMessage {
  type: "pen";
  session: string;
  /** Counts up with every pen change, so an older message arriving late is ignored. */
  rev: number;
  holder: string | null;
  /** When the pen last changed hands, ms since 1970. */
  since: number;
  /** Who is asking, first asker first. */
  asks: string[];
}

/** Someone arrived: their name and their kernel release. */
export interface HelloMessage {
  type: "hello";
  session: string;
  user: string;
  name: string;
  kernel: string;
}

/** Someone left. */
export interface ByeMessage {
  type: "bye";
  session: string;
  user: string;
}

/** Where someone's pointer is on the model, in tenths of a millimetre (whole numbers). */
export interface PointerMessage {
  type: "pointer";
  session: string;
  user: string;
  x: number;
  y: number;
  z: number;
}

/** "Look here": a one-shot ask to glide everyone's camera to a point, framing `size` (tenths of a millimetre). */
export interface LookMessage {
  type: "look";
  session: string;
  user: string;
  x: number;
  y: number;
  z: number;
  size: number;
}

export type LiveMessage = StepMessage | ChunkMessage | PenMessage | HelloMessage | ByeMessage | PointerMessage | LookMessage;

export type Parsed = { ok: true; message: LiveMessage } | { ok: false; why: string };

/** Furthest a pointer or look may be from the origin on each axis, in tenths of a millimetre: 2 km (the kernel's 1 km parts, anywhere near the origin). */
export const AIR_COORD_MAX = 20_000_000;

/** Ids are the database's lowercase UUIDs. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A kernel release fingerprint: letters, digits and . _ : + - only. */
const KERNEL = /^[0-9A-Za-z._:+-]{1,128}$/;
/** Control characters (and the line and paragraph separators) never belong in a name or label. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** Deepest a diff value or path may go (as MAX_NESTING in packages/core's project.ts). */
const NESTING = 256;
/** Longest object key in a diff path, in characters. */
const KEY_CHARS = 4096;

const BYTE_LIMITS: Record<LiveMessage["type"], number> = {
  step: LIVE_LIMITS.stepBytes,
  chunk: LIVE_LIMITS.chunkTextBytes + LIVE_LIMITS.chunkOverheadBytes,
  pen: LIVE_LIMITS.penBytes,
  hello: LIVE_LIMITS.airBytes,
  bye: LIVE_LIMITS.airBytes,
  pointer: LIVE_LIMITS.airBytes,
  look: LIVE_LIMITS.airBytes,
};

/** The byte limit of each kind of message. */
export function byteLimit(type: LiveMessage["type"]): number {
  return BYTE_LIMITS[type];
}

/** UTF-8 bytes of `text`, counted without encoding it. */
export function utf8Bytes(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      // a pair (past the end charCodeAt is NaN, and NaN & 0xfc00 is 0, so a high surrogate last is alone)
      n += 4;
      i++;
    } else n += 3; // a lone surrogate is written as U+FFFD, 3 bytes
  }
  return n;
}

const LARGEST = Math.max(...Object.values(BYTE_LIMITS));

/** Reads one message's JSON text and checks it whole. Never throws. */
export function parseMessage(text: string): Parsed {
  // Every UTF-16 unit is at least one byte, so text this long is too big for any kind: refuse it before parsing.
  if (text.length > LARGEST) return { ok: false, why: "too big" };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, why: "not JSON" };
  }
  const why = problem(value);
  if (why) return { ok: false, why };
  const message = value as LiveMessage;
  if (utf8Bytes(text) > byteLimit(message.type)) return { ok: false, why: "too big" };
  return { ok: true, message };
}

/** A message's JSON text, after the same checks parseMessage makes (so we never send what the others would refuse). Throws with the reason. */
export function encodeMessage(message: LiveMessage): string {
  const why = problem(message);
  if (why) throw new Error(`can't send this live message: ${why}`);
  const text = JSON.stringify(message);
  if (utf8Bytes(text) > byteLimit(message.type)) throw new Error("can't send this live message: too big");
  return text;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const wholeIn = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
const uuid = (x: unknown): x is string => typeof x === "string" && UUID.test(x);
const hash = (x: unknown): x is string => typeof x === "string" && HASH_PATTERN.test(x);
const words = (x: unknown, max: number): x is string => typeof x === "string" && x.length >= 1 && x.length <= max && !CONTROL.test(x) && x.trim() === x;

const FIELDS: Record<LiveMessage["type"], readonly string[]> = {
  step: ["type", "session", "seq", "author", "turn", "label", "base", "result", "diff", "fp", "kernel", "at"],
  chunk: ["type", "session", "seq", "part", "of", "hash", "text"],
  pen: ["type", "session", "rev", "holder", "since", "asks"],
  hello: ["type", "session", "user", "name", "kernel"],
  bye: ["type", "session", "user"],
  pointer: ["type", "session", "user", "x", "y", "z"],
  look: ["type", "session", "user", "x", "y", "z", "size"],
};

/** Why `value` is not a live message we accept, or null when it is. */
export function problem(value: unknown): string | null {
  if (!isRecord(value)) return "not an object";
  if (typeof value.type !== "string" || !Object.hasOwn(FIELDS, value.type)) return "unknown type";
  const type = value.type as LiveMessage["type"];
  const fields = FIELDS[type];
  for (const k of Object.keys(value)) if (!fields.includes(k)) return `unknown field ${k}`;
  for (const k of fields) if (!Object.hasOwn(value, k)) return `missing ${k}`;
  if (!uuid(value.session)) return "bad session";
  const v = value;
  switch (type) {
    case "step":
      if (!wholeIn(v.seq, 1, Number.MAX_SAFE_INTEGER)) return "bad seq";
      if (!uuid(v.author)) return "bad author";
      if (!wholeIn(v.turn, 1, Number.MAX_SAFE_INTEGER)) return "bad turn";
      if (!words(v.label, LIVE_LIMITS.labelChars)) return "bad label";
      if (!hash(v.base)) return "bad base";
      if (!hash(v.result)) return "bad result";
      if (!hash(v.fp)) return "bad fp";
      if (typeof v.kernel !== "string" || !KERNEL.test(v.kernel)) return "bad kernel";
      if (!wholeIn(v.at, 0, Number.MAX_SAFE_INTEGER)) return "bad at";
      return diffProblem(v.diff);
    case "chunk":
      if (!wholeIn(v.seq, 0, Number.MAX_SAFE_INTEGER)) return "bad seq";
      if (!wholeIn(v.of, 1, LIVE_LIMITS.chunksMax)) return "bad of";
      if (!wholeIn(v.part, 0, v.of - 1)) return "bad part";
      if (!hash(v.hash)) return "bad hash";
      if (typeof v.text !== "string" || utf8Bytes(v.text) > LIVE_LIMITS.chunkTextBytes) return "bad text";
      return null;
    case "pen": {
      if (!wholeIn(v.rev, 1, Number.MAX_SAFE_INTEGER)) return "bad rev";
      if (v.holder !== null && !uuid(v.holder)) return "bad holder";
      if (!wholeIn(v.since, 0, Number.MAX_SAFE_INTEGER)) return "bad since";
      const asks = v.asks;
      if (!Array.isArray(asks) || asks.length > LIVE_LIMITS.membersMax || !asks.every(uuid)) return "bad asks";
      if (new Set(asks).size !== asks.length || (asks as unknown[]).includes(v.holder)) return "bad asks";
      return null;
    }
    case "hello":
      if (!uuid(v.user)) return "bad user";
      if (!words(v.name, LIVE_LIMITS.nameChars)) return "bad name";
      if (typeof v.kernel !== "string" || !KERNEL.test(v.kernel)) return "bad kernel";
      return null;
    case "bye":
      return uuid(v.user) ? null : "bad user";
    case "pointer":
    case "look":
      if (!uuid(v.user)) return "bad user";
      for (const k of ["x", "y", "z"]) if (!wholeIn(v[k], -AIR_COORD_MAX, AIR_COORD_MAX)) return `bad ${k}`;
      if (type === "look" && !wholeIn(v.size, 1, AIR_COORD_MAX)) return "bad size";
      return null;
  }
}

/** Why `diff` is not a list of ops diffProject could have written, or null. */
function diffProblem(diff: unknown): string | null {
  if (!Array.isArray(diff)) return "bad diff";
  for (const op of diff) {
    if (!isRecord(op)) return "bad op";
    const keys = Object.keys(op);
    if (keys.length !== 2 || !Object.hasOwn(op, "path")) return "bad op";
    if (Object.hasOwn(op, "remove")) {
      if (op.remove !== true) return "bad op";
    } else if (!Object.hasOwn(op, "set")) return "bad op";
    const path = op.path;
    if (!Array.isArray(path) || path.length > NESTING) return "bad path";
    for (const p of path as Path) {
      if (typeof p === "string" ? p.length > KEY_CHARS : !wholeIn(p, 0, 2 ** 31 - 1)) return "bad path";
    }
    // A removal names an object key (an empty path has no last part, so it is refused too).
    if (Object.hasOwn(op, "remove") && typeof path[path.length - 1] !== "string") return "bad op";
    if (Object.hasOwn(op, "set") && !valueOk(op.set as Json, NESTING - path.length)) return "bad value";
  }
  return null;
}

/** True when `x` is JSON a project file can hold: finite numbers, nesting within `depth`. Walks with its own stack. */
function valueOk(x: unknown, depth: number): boolean {
  const stack: [unknown, number][] = [[x, 1]];
  while (stack.length) {
    const [v, d] = stack.pop()!;
    if (v === null || typeof v === "string" || typeof v === "boolean") continue;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) return false;
      continue;
    }
    if (typeof v !== "object") return false;
    if (d > depth) return false;
    for (const item of Object.values(v)) stack.push([item, d + 1]); // a list's items or an object's values
  }
  return true;
}
