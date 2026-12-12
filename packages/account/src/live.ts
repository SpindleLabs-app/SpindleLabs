// Live design's requests (LV1b): starting and joining a session, the pen, sending steps and catching up
// (supabase/migrations/20261210150000_live.sql). The database decides everything (who holds the pen, which step number
// comes next, the caps); this only asks, and checks that every answer has exactly the shape the database promises, so a
// wrong answer becomes "malformed" here instead of a confusing state later. Messages travel as their JSON text, never
// re-encoded, so the project text's hash comes out the same in every browser. Behind the ?live switch; the server also
// refuses ("off") anyone not on the testers list.

import type { AuthClient } from "./auth.ts";
import type { DataResult } from "./data.ts";

/** The limits as the database keeps them (live_limits()); the server checks them, these say them in words and size requests. */
export const LIVE_SERVER_LIMITS = {
  releaseMs: 15_000,
  idleOfferMs: 60_000,
  stepBytes: 204_800,
  chunksMax: 342,
  membersMax: 32,
  stepsPerSecond: 10,
  stepsPerHour: 2_000,
  bytesPerHour: 104_857_600,
  stepBytesBeforeSync: 20_971_520,
  answerBytes: 2_097_152,
  envelopeBytes: 245_760,
  openSessions: 3,
  startsPerDay: 30,
  idleHours: 24,
  nameChars: 100,
} as const;

/** Every status each function can answer. Must match the migration. */
export const START_ANSWERS = ["started", "off", "held", "bad", "full", "daily"] as const;
export const JOIN_ANSWERS = ["joined", "already", "gone", "removed", "full", "off", "held"] as const;
export const PEN_ACTIONS = ["ask", "cancel", "give", "take", "release", "touch"] as const;
// "other-tab" (20261212180000_live_one_tab.sql): this person joined the session from another tab or browser since, and
// that page has it now; answered only to calls that carry this page's tab id.
export const PEN_ANSWERS = ["ok", "not-member", "not-holder", "already-holder", "bad-receiver", "holder-busy", "bad", "gone", "off", "other-tab"] as const;
export const STEP_ANSWERS = ["sent", "not-member", "not-holder", "bad-seq", "bad-part", "too-big", "bad", "busy", "sync-needed", "gone", "off", "other-tab"] as const;
export const LEAVE_ANSWERS = ["left", "owner", "not-member", "gone", "off", "other-tab"] as const;
export const REMOVE_ANSWERS = ["removed", "not-owner", "bad", "gone", "off"] as const;
export const STOP_ANSWERS = ["stopped", "not-owner", "gone"] as const;

export type PenAction = (typeof PEN_ACTIONS)[number];
type Of<T extends readonly string[]> = T[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOPIC = /^[0-9a-f]{32}$/;
const TOKEN = /^[0-9a-f]{64}$/;
const HASH = /^[0-9a-f]{64}$/;
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isWhole = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends readonly string[]>(list: T, v: unknown): v is T[number] => typeof v === "string" && (list as readonly string[]).includes(v);
/** Exactly these keys: no more, none missing. */
const keys = (v: Record<string, unknown>, want: readonly string[]) => {
  const have = Object.keys(v);
  return have.length === want.length && want.every((k) => k in v);
};

export interface Pen {
  rev: number;
  holder: string | null;
  since: number;
  asks: string[];
}
export interface Member {
  id: string;
  name: string | null;
  /** The sign-in email, shown when the name is pressed (20261212200000_live_names.sql); null from an older server or none. */
  email: string | null;
  colour: number;
  online: boolean;
  joinedAt: number;
}
export interface LiveState {
  session: string;
  topic: string;
  designName: string;
  me: string;
  owner: string;
  lastSeq: number;
  syncSeq: number | null;
  pen: Pen;
  members: Member[];
}
/** One accepted step or chunk, its text exactly as its sender wrote it. */
export interface StoredStep {
  seq: number;
  part: number;
  of: number;
  author: string;
  at: number;
  message: string;
}

export type StartAnswer = { status: "started"; session: string; topic: string; token: string; me: string } | { status: Exclude<Of<typeof START_ANSWERS>, "started"> };
export type JoinAnswer = { status: "joined" | "already"; session: string; topic: string; me: string } | { status: Exclude<Of<typeof JOIN_ANSWERS>, "joined" | "already"> };
export type StateAnswer = ({ status: "ok" } & LiveState) | { status: "gone" | "not-member" | "off" | "other-tab" };
export type PenAnswer = { status: Of<typeof PEN_ANSWERS>; pen: Pen | null };
export type StepAnswer = { status: "sent"; seq: number; part: number; at: number } | { status: Exclude<Of<typeof STEP_ANSWERS>, "sent"> };
export type SinceAnswer =
  | { status: "ok"; lastSeq: number; steps: StoredStep[]; next: { seq: number; part: number } | null }
  | { status: "sync"; lastSeq: number; syncSeq: number | null }
  | { status: "gone" | "not-member" | "bad" | "off" | "busy" };
export type SyncAnswer =
  | { status: "ok"; seq: number; hash: string; of: number; parts: { part: number; message: string }[]; next: number | null }
  | { status: "none" | "gone" | "not-member" | "bad" | "off" | "busy" };
/** live_remove's answer: "removed" carries the session's new join link's token (the old link lets back only people
 *  already in the session; security hunt 2026-12-11). A server from before that answers without it. */
export type RemoveAnswer = { status: "removed"; token?: string } | { status: Exclude<Of<typeof REMOVE_ANSWERS>, "removed"> };

export function penFrom(v: unknown, session?: string): Pen | null {
  if (!isObj(v) || !keys(v, ["type", "session", "rev", "holder", "since", "asks"]) || v.type !== "pen") return null;
  if (!isUuid(v.session) || (session !== undefined && v.session !== session)) return null;
  if (!isWhole(v.rev, 1) || !isWhole(v.since) || !(v.holder === null || isUuid(v.holder))) return null;
  const asks = v.asks;
  if (!Array.isArray(asks) || asks.length > LIVE_SERVER_LIMITS.membersMax || !asks.every(isUuid)) return null;
  if (new Set(asks).size !== asks.length || (v.holder !== null && asks.includes(v.holder))) return null;
  return { rev: v.rev, holder: v.holder, since: v.since, asks: [...asks] };
}

/** Longest email address (RFC 5321's path limit less its brackets). */
const EMAIL_MAX = 254;
/** Characters that never belong in a shown email: control and direction-changing ones could spoof what is shown. */
const SPOOF = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

function memberFrom(v: unknown, withEmail: boolean): Member | null {
  if (!isObj(v) || !keys(v, withEmail ? ["id", "name", "colour", "online", "joined_at", "email"] : ["id", "name", "colour", "online", "joined_at"])) return null;
  if (!isUuid(v.id) || !(v.name === null || (typeof v.name === "string" && v.name.length <= 60)) || !isWhole(v.colour, 0, 31)) return null;
  if (typeof v.online !== "boolean" || !isWhole(v.joined_at)) return null;
  const email = withEmail ? v.email : null;
  if (!(email === null || (typeof email === "string" && email.length <= EMAIL_MAX && !SPOOF.test(email)))) return null;
  return { id: v.id, name: v.name, colour: v.colour, online: v.online, joinedAt: v.joined_at, email };
}

export function stateFrom(v: unknown): StateAnswer | null {
  if (!isObj(v)) return null;
  if (v.status === "gone" || v.status === "not-member" || v.status === "off" || v.status === "other-tab") return keys(v, ["status"]) ? { status: v.status } : null;
  if (v.status !== "ok" || !keys(v, ["status", "session", "topic", "design_name", "me", "owner", "last_seq", "sync_seq", "pen", "members"])) return null;
  if (!isUuid(v.session) || typeof v.topic !== "string" || !TOPIC.test(v.topic) || typeof v.design_name !== "string") return null;
  if (v.design_name.length < 1 || v.design_name.length > LIVE_SERVER_LIMITS.nameChars || !isUuid(v.me) || !isUuid(v.owner)) return null;
  if (!isWhole(v.last_seq) || !(v.sync_seq === null || isWhole(v.sync_seq)) || (v.sync_seq !== null && v.sync_seq > v.last_seq)) return null;
  const pen = penFrom(v.pen, v.session);
  if (!pen || !Array.isArray(v.members) || v.members.length < 1 || v.members.length > LIVE_SERVER_LIMITS.membersMax) return null;
  // Every member carries an email, or none does (a server before 20261212200000_live_names.sql).
  const withEmail = isObj(v.members[0]) && Object.hasOwn(v.members[0], "email");
  const members = v.members.map((m) => memberFrom(m, withEmail));
  if (members.some((m) => m === null)) return null;
  const ms = members as Member[];
  const ids = new Set(ms.map((m) => m.id));
  if (ids.size !== ms.length || new Set(ms.map((m) => m.colour)).size !== ms.length || !ids.has(v.me)) return null;
  // The pen and the asks are only ever people in the session (the owner may be away: they stay a member).
  if ((pen.holder !== null && !ids.has(pen.holder)) || pen.asks.some((a) => !ids.has(a))) return null;
  return { status: "ok", session: v.session, topic: v.topic, designName: v.design_name, me: v.me, owner: v.owner, lastSeq: v.last_seq, syncSeq: v.sync_seq, pen, members: ms };
}

function storedFrom(v: unknown): StoredStep | null {
  if (!isObj(v) || !keys(v, ["seq", "part", "of", "author", "at", "message"])) return null;
  if (!isWhole(v.seq, 1) || !isWhole(v.of, 1, LIVE_SERVER_LIMITS.chunksMax) || !isWhole(v.part, 0, v.of - 1) || !isUuid(v.author) || !isWhole(v.at)) return null;
  if (typeof v.message !== "string" || new TextEncoder().encode(v.message).length > LIVE_SERVER_LIMITS.stepBytes) return null;
  return { seq: v.seq, part: v.part, of: v.of, author: v.author, at: v.at, message: v.message };
}

export function sinceFrom(v: unknown, fromSeq: number, fromPart: number): SinceAnswer | null {
  if (!isObj(v)) return null;
  // "busy": past the person's read cap for the hour or day; nothing was read, ask again later.
  if (v.status === "gone" || v.status === "not-member" || v.status === "bad" || v.status === "off" || v.status === "busy") return keys(v, ["status"]) ? { status: v.status } : null;
  if (v.status === "sync") {
    if (!keys(v, ["status", "last_seq", "sync_seq"]) || !isWhole(v.last_seq) || !(v.sync_seq === null || isWhole(v.sync_seq))) return null;
    return { status: "sync", lastSeq: v.last_seq, syncSeq: v.sync_seq };
  }
  if (v.status !== "ok" || !keys(v, ["status", "last_seq", "steps", "next"]) || !isWhole(v.last_seq) || !Array.isArray(v.steps)) return null;
  const steps = v.steps.map(storedFrom);
  if (steps.some((s) => s === null)) return null;
  const ss = steps as StoredStep[];
  // In order from where we asked, every piece of a change before the next one, none past the last step.
  let at = { seq: fromSeq, part: fromPart };
  for (const s of ss) {
    if (s.seq !== at.seq || s.part !== at.part || s.seq > v.last_seq) return null;
    at = s.part + 1 < s.of ? { seq: s.seq, part: s.part + 1 } : { seq: s.seq + 1, part: 0 };
  }
  let next: { seq: number; part: number } | null = null;
  if (v.next !== null) {
    if (!isObj(v.next) || !keys(v.next, ["seq", "part"]) || v.next.seq !== at.seq || v.next.part !== at.part || ss.length === 0) return null;
    next = { seq: at.seq, part: at.part };
  }
  return { status: "ok", lastSeq: v.last_seq, steps: ss, next };
}

export function removeFrom(v: unknown): RemoveAnswer | null {
  if (!isObj(v) || !oneOf(REMOVE_ANSWERS, v.status)) return null;
  if (v.status === "removed" && "token" in v) return keys(v, ["status", "token"]) && typeof v.token === "string" && TOKEN.test(v.token) ? { status: "removed", token: v.token } : null;
  return keys(v, ["status"]) ? ({ status: v.status } as RemoveAnswer) : null;
}

export function syncFrom(v: unknown, fromPart: number): SyncAnswer | null {
  if (!isObj(v)) return null;
  if (oneOf(["none", "gone", "not-member", "bad", "off", "busy"] as const, v.status)) return keys(v, ["status"]) ? { status: v.status } : null;
  if (v.status !== "ok" || !keys(v, ["status", "seq", "hash", "of", "parts", "next"])) return null;
  if (!isWhole(v.seq) || typeof v.hash !== "string" || !HASH.test(v.hash) || !isWhole(v.of, 1, LIVE_SERVER_LIMITS.chunksMax) || !Array.isArray(v.parts)) return null;
  const of = v.of;
  const parts: { part: number; message: string }[] = [];
  for (const [i, p] of v.parts.entries()) {
    if (!isObj(p) || !keys(p, ["part", "message"]) || p.part !== fromPart + i || !isWhole(p.part, 0, of - 1) || typeof p.message !== "string") return null;
    parts.push({ part: p.part, message: p.message });
  }
  const end = fromPart + parts.length;
  if (v.next === null) {
    if (end !== of && fromPart < of) return null;
  } else if (v.next !== end || end >= of || parts.length === 0) {
    return null;
  }
  return { status: "ok", seq: v.seq, hash: v.hash, of, parts, next: v.next === null ? null : end };
}

const malformed = { kind: "failed", reason: "malformed" } as const;
const ok = <T>(value: T): DataResult<T> => ({ kind: "ok", value });

/**
 * `tab`: this page's own random id (a UUID, kept for the tab's life), sent with start, join, state, pen, step and
 * leave so the server lets only the newest page of a person into a session (20261212180000_live_one_tab.sql). Without
 * one, the calls are the older ones that carry none.
 */
export function liveApi(client: Pick<AuthClient, "asPerson">, options: { tab?: string } = {}) {
  const tab = options.tab !== undefined && isUuid(options.tab) ? options.tab : null;
  const withTab = (body: Record<string, unknown>) => (tab === null ? body : { ...body, p_tab: tab });
  const ask = async <T>(fn: string, body: Record<string, unknown>, check: (v: unknown) => T | null): Promise<DataResult<T>> => {
    const r = await client.asPerson("POST", `rpc/${fn}`, body);
    if (r.kind !== "ok") return r;
    const v = check(r.body);
    return v === null ? malformed : ok(v);
  };
  const plain = <T extends readonly string[]>(list: T) => (v: unknown): { status: T[number] } | null =>
    isObj(v) && keys(v, ["status"]) && oneOf(list, v.status) ? { status: v.status } : null;

  return {
    /** Starts a session for the open design; the starter holds the pen and must send the whole project next (sendStep with chunks at seq 0). */
    start(designName: string): Promise<DataResult<StartAnswer>> {
      const name = designName.trim().slice(0, LIVE_SERVER_LIMITS.nameChars) || "Untitled";
      return ask("live_start", withTab({ p_design_name: name }), (v): StartAnswer | null => {
        if (!isObj(v)) return null;
        if (v.status === "started") {
          if (!keys(v, ["status", "session", "topic", "token", "me"]) || !isUuid(v.session) || typeof v.topic !== "string" || !TOPIC.test(v.topic)) return null;
          if (typeof v.token !== "string" || !TOKEN.test(v.token) || !isUuid(v.me)) return null;
          return { status: "started", session: v.session, topic: v.topic, token: v.token, me: v.me };
        }
        return plain(START_ANSWERS.filter((s) => s !== "started"))(v) as StartAnswer | null;
      });
    },

    /** Joins by the link's token. A token not of the right form never reaches the server: it is "gone" either way. */
    async join(token: string): Promise<DataResult<JoinAnswer>> {
      if (!TOKEN.test(token)) return ok({ status: "gone" });
      return ask("live_join", withTab({ p_token: token }), (v): JoinAnswer | null => {
        if (!isObj(v)) return null;
        if (v.status === "joined" || v.status === "already") {
          if (!keys(v, ["status", "session", "topic", "me"]) || !isUuid(v.session) || typeof v.topic !== "string" || !TOPIC.test(v.topic) || !isUuid(v.me)) return null;
          return { status: v.status, session: v.session, topic: v.topic, me: v.me };
        }
        return plain(JOIN_ANSWERS.filter((s) => s !== "joined" && s !== "already"))(v) as JoinAnswer | null;
      });
    },

    state(session: string): Promise<DataResult<StateAnswer>> {
      if (!isUuid(session)) return Promise.resolve(ok({ status: "gone" }));
      return ask("live_state", withTab({ p_session: session }), stateFrom);
    },

    /** The pen. `to` (a member id) only for give. The answer carries the pen as it stands after, refused or not. */
    pen(session: string, action: PenAction, to: string | null = null): Promise<DataResult<PenAnswer>> {
      if (!isUuid(session)) return Promise.resolve(ok({ status: "gone", pen: null }));
      if (!oneOf(PEN_ACTIONS, action) || (to !== null && !isUuid(to))) return Promise.resolve(ok({ status: "bad", pen: null }));
      return ask("live_pen", withTab({ p_session: session, p_action: action, p_to: to }), (v): PenAnswer | null => {
        if (!isObj(v) || !oneOf(PEN_ANSWERS, v.status)) return null;
        if (v.status === "bad" || v.status === "gone" || v.status === "off" || v.status === "other-tab") return keys(v, ["status"]) ? { status: v.status, pen: null } : null;
        const pen = keys(v, ["status", "pen"]) ? penFrom(v.pen, session) : null;
        return pen ? { status: v.status, pen } : null;
      });
    },

    /** Sends one step or chunk message (its JSON text, unchanged). Too big never leaves the browser. */
    sendStep(session: string, seq: number, message: string): Promise<DataResult<StepAnswer>> {
      if (!isUuid(session) || !isWhole(seq)) return Promise.resolve(ok({ status: "bad" }));
      if (new TextEncoder().encode(message).length > LIVE_SERVER_LIMITS.stepBytes) return Promise.resolve(ok({ status: "too-big" }));
      return ask("live_step", withTab({ p_session: session, p_seq: seq, p_message: message }), (v): StepAnswer | null => {
        if (!isObj(v)) return null;
        if (v.status === "sent") {
          if (!keys(v, ["status", "seq", "part", "at"]) || v.seq !== seq || !isWhole(v.part, 0, LIVE_SERVER_LIMITS.chunksMax - 1) || !isWhole(v.at)) return null;
          return { status: "sent", seq: v.seq, part: v.part, at: v.at };
        }
        return plain(STEP_ANSWERS.filter((s) => s !== "sent"))(v) as StepAnswer | null;
      });
    },

    /** Steps and chunks from (fromSeq, fromPart) on, a page at a time. */
    since(session: string, fromSeq: number, fromPart = 0): Promise<DataResult<SinceAnswer>> {
      if (!isUuid(session) || !isWhole(fromSeq, 1) || !isWhole(fromPart)) return Promise.resolve(ok({ status: "bad" }));
      return ask("live_since", { p_session: session, p_seq: fromSeq, p_part: fromPart }, (v) => sinceFrom(v, fromSeq, fromPart));
    },

    /** The last complete copy of the project, from piece fromPart on. */
    sync(session: string, fromPart = 0): Promise<DataResult<SyncAnswer>> {
      if (!isUuid(session) || !isWhole(fromPart)) return Promise.resolve(ok({ status: "bad" }));
      return ask("live_sync", { p_session: session, p_part: fromPart }, (v) => syncFrom(v, fromPart));
    },

    leave(session: string): Promise<DataResult<{ status: Of<typeof LEAVE_ANSWERS> }>> {
      if (!isUuid(session)) return Promise.resolve(ok({ status: "gone" }));
      return ask("live_leave", withTab({ p_session: session }), plain(LEAVE_ANSWERS));
    },

    remove(session: string, member: string): Promise<DataResult<RemoveAnswer>> {
      if (!isUuid(session)) return Promise.resolve(ok({ status: "gone" }));
      if (!isUuid(member)) return Promise.resolve(ok({ status: "bad" }));
      return ask("live_remove", { p_session: session, p_member: member }, removeFrom);
    },

    stop(session: string): Promise<DataResult<{ status: Of<typeof STOP_ANSWERS> }>> {
      if (!isUuid(session)) return Promise.resolve(ok({ status: "gone" }));
      return ask("live_stop", { p_session: session }, plain(STOP_ANSWERS));
    },
  };
}

export type LiveApi = ReturnType<typeof liveApi>;

/** The join link's token from a page address (`#live=<token>`), or null. Kept in the fragment so it never reaches a server's logs. */
export function liveTokenFrom(hash: string): string | null {
  const m = /^#live=([0-9a-f]{64})$/.exec(hash);
  return m ? m[1] : null;
}
