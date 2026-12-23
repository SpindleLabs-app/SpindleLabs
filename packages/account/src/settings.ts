// Settings that follow you (account features 3): the settings this browser keeps (the theme, units, slicer presets
// and choices…) kept in the person's account too, so every device they sign in on uses the same ones
// (supabase/migrations/20261106000000_settings.sql). The app says which settings follow (`SettingSpec`): never an AI
// key, a sign-in or a project.
//
// Two devices can each change settings while apart, so a round merges three copies of each setting: what this browser
// and the account last agreed on (the "base", kept here per person), what this browser has now and what the account
// has now. A setting changed on one side only takes that side's value. Changed on both sides:
//   - "map" settings (a JSON object, such as the Settings page's own) are merged entry by entry the same way;
//   - "list-by-id" settings (the slicer presets: {"version", "presets": [{id, updatedAt, …}]}) are merged preset by
//     preset, the one changed later winning, and a preset deleted on one side but changed on the other kept;
//   - anything else, or an entry changed on both sides: this browser's value, except the first time this person syncs
//     in this browser, when the account's wins (that is what "follows you" means on a new device). A value changed on
//     one side and deleted on the other is kept: a change is never lost to a deletion.
// The save names the revision it merged against, so a save that crossed another device's is refused and the round
// starts again from the account's newer copy. Settings this app doesn't know (a newer app's) are kept as they are, and so
// is a preset an older app wrote back without the parts it doesn't know (same id and `updatedAt`: not edited here).
//
// Three more things keep a person's settings theirs (account bug hunt 2026-11-11):
//   - the account's copy carries a history id given when it is made (SETTINGS_HISTORY), so a copy deleted and made again
//     (keeping turned off and on) is never mistaken for the one a device last agreed with, whose settings it lacks, and it goes on with the
//     ids of the saves its settings come from (SETTINGS_SAVES), so a device whose last save is among them knows the new
//     copy's values come after its own, whatever either clock says (bug-reports #81);
//   - this browser remembers a code for the last account that synced here (SETTINGS_LAST_KEY, `personTag`): someone
//     else's first round here takes their account's settings and sends none of what the browser has that their account
//     lacks (a shared computer: it may be the last person's); that stays here, set aside in the base, never sent;
//   - signing out notes, for every setting, the value this browser and the account last agreed on and the value here
//     (SETTINGS_UNSENT_PREFIX), with what is set aside as someone else's: at the same person's next sign-in here, while
//     nobody else synced settings here since, they carry on as if they had never signed out, so a change made here
//     before or after signing out is sent instead of being replaced by the account's older value (issue #628 item 6)
//     and nothing set aside is ever sent; after someone else synced here, what the note holds is theirs, whatever the
//     browser shows now, and the rest is set aside. A round still running when they sign out writes nothing (`current`);
//   - the first round after signing in notes what the browser held then (SETTINGS_FOUND_PREFIX) until a round works, so
//     what this person changes meanwhile counts as theirs, and as newer than the account's.
//
// And two for answers that never come and text that can't be read (lost-work hunt 2026-12-22):
//   - what a save sends is noted before it goes (`sending`), with a random id the account keeps too (SETTINGS_SAVES):
//     when its answer is lost, the next round sees whether it arrived, so a value here still as sent never goes back over
//     another device's newer one, and one that never arrived is sent again;
//   - a value that should be JSON and isn't (damaged) counts as unchanged: it is never sent, never taken, and is
//     replaced by the other side's good one.

import type { SmallStore } from "./auth.ts";
import type { DataResult } from "./data.ts";
import type { AuthClient } from "./auth.ts";

/** The limits, as the database keeps them (settings_limits()). Checked there; here to say them in words and to test against. */
export const SETTINGS_LIMITS = { maxSettings: 64, maxBytes: 256 * 1024, maxName: 100 } as const;

/** Where this browser keeps, per person, the copy it and the account last agreed on (never sent anywhere). */
export const SETTINGS_BASE_PREFIX = "spindle.account.settings/";

/** A name the account takes: "spindlelabs" then letters, digits and . - / _ (the database checks the same). */
export const SETTING_NAME = /^spindlelabs[A-Za-z0-9./_-]*$/;

export type SettingKind = "text" | "map" | "list-by-id";
export interface SettingSpec {
  /** The browser storage key. */
  readonly key: string;
  readonly kind: SettingKind;
}

export type Values = Readonly<Record<string, string>>;

export interface AccountSettings {
  readonly keep: boolean;
  readonly revision: number;
  readonly settings: Values;
}

export type SaveSettingsAnswer = { readonly status: "saved" | "changed"; readonly revision: number } | { readonly status: "too-big" | "invalid" | "off" };

const malformed = { kind: "failed", reason: "malformed" } as const;
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function valuesFrom(v: unknown): Record<string, string> | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) {
    if (typeof x !== "string") return null;
    out[k] = x;
  }
  return out;
}

export function accountSettingsFrom(v: unknown): AccountSettings | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  const settings = valuesFrom(r.settings);
  return typeof r.keep === "boolean" && isCount(r.revision) && settings ? { keep: r.keep, revision: r.revision, settings } : null;
}

export function saveSettingsAnswerFrom(v: unknown): SaveSettingsAnswer | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  if (r.status === "saved") return isCount(r.revision) && r.revision >= 1 ? { status: "saved", revision: r.revision } : null;
  if (r.status === "changed") return isCount(r.revision) ? { status: "changed", revision: r.revision } : null;
  if (r.status === "too-big" || r.status === "invalid" || r.status === "off") return { status: r.status };
  return null;
}

export function settingsApi(client: AuthClient) {
  return {
    /** The settings kept in the account, its revision (0 before the first save) and whether keeping them is on. */
    async read(): Promise<DataResult<AccountSettings>> {
      const r = await client.asPerson("POST", "rpc/my_settings");
      if (r.kind !== "ok") return r;
      const s = accountSettingsFrom(r.body);
      return s ? { kind: "ok", value: s } : malformed;
    },
    /** Replaces the account's settings with `settings`, if the account is still at revision `expected`. */
    async save(settings: Values, expected: number): Promise<DataResult<SaveSettingsAnswer>> {
      const r = await client.asPerson("POST", "rpc/save_settings", { p_settings: settings, p_expected: expected });
      if (r.kind !== "ok") return r;
      const a = saveSettingsAnswerFrom(r.body);
      return a ? { kind: "ok", value: a } : malformed;
    },
    /** Turns keeping settings on or off on every device; off deletes the ones kept in the account. */
    async setKeeping(on: boolean): Promise<DataResult<boolean>> {
      const r = await client.asPerson("POST", "rpc/set_keep_settings", { p_on: on === true });
      if (r.kind !== "ok") return r;
      return typeof r.body === "boolean" ? { kind: "ok", value: r.body } : malformed;
    },
  };
}

export type SettingsApi = ReturnType<typeof settingsApi>;

// The merge

type Prefer = "local" | "remote";
type Json = unknown;
const same = (a: Json, b: Json) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));

/**
 * One value merged from base `b`, this browser's `l` and the account's `r` (undefined: not there). `both` settles a
 * value changed on both sides to different values, given both (either may be undefined: deleted on that side).
 */
function three<T>(b: T | undefined, l: T | undefined, r: T | undefined, both: (l: T | undefined, r: T | undefined) => T | undefined): T | undefined {
  if (same(l, r)) return l;
  if (same(l, b)) return r;
  if (same(r, b)) return l;
  // Changed on both sides: a change beats a deletion.
  if (l === undefined) return r;
  if (r === undefined) return l;
  return both(l, r);
}

const parse = (text: string | undefined): Json | undefined => {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
const isObject = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A "map" setting changed on both sides: entry by entry; null when one side isn't a JSON object (then it is plain text). */
function mergeMap(b: string | undefined, l: string, r: string, prefer: Prefer): string | null {
  const [pb, pl, pr] = [b === undefined ? {} : parse(b), parse(l), parse(r)];
  if (!isObject(pl) || !isObject(pr)) return null;
  const base = isObject(pb) ? pb : {};
  const out: Record<string, Json> = {};
  for (const k of new Set([...Object.keys(pl), ...Object.keys(pr)])) {
    const v = three(base[k], pl[k], pr[k], (x, y) => (prefer === "local" ? x : y));
    if (v !== undefined) out[k] = v;
  }
  return JSON.stringify(out);
}

interface Listed {
  readonly id: string;
  readonly updatedAt: number;
}
const isListed = (v: Json): v is Listed & Record<string, Json> => isObject(v) && typeof v.id === "string" && v.id !== "";
const stamp = (v: Json) => (isObject(v) && typeof v.updatedAt === "number" && Number.isFinite(v.updatedAt) ? v.updatedAt : 0);

/**
 * A "list-by-id" setting changed on both sides: entry by entry by id, an entry changed on both sides going to the
 * later `updatedAt` (the same time: `prefer`). Entries without an id are kept from both sides, once each. Null when
 * the sides aren't the same shape and version (then it is plain text).
 */
function mergeList(b: string | undefined, l: string, r: string, prefer: Prefer): string | null {
  const [pb, pl, pr] = [parse(b), parse(l), parse(r)];
  if (!isObject(pl) || !isObject(pr) || !Array.isArray(pl.presets) || !Array.isArray(pr.presets) || pl.version !== pr.version) return null;
  const byId = (list: Json[]) => {
    const m = new Map<string, Json>();
    for (const e of list) if (isListed(e) && !m.has(e.id)) m.set(e.id, e);
    return m;
  };
  const base = byId(isObject(pb) && pb.version === pl.version && Array.isArray(pb.presets) ? pb.presets : []);
  const [ml, mr] = [byId(pl.presets), byId(pr.presets)];
  const order = [...ml.keys(), ...[...mr.keys()].filter((id) => !ml.has(id))];
  const merged: Json[] = [];
  for (const id of order) {
    const v = three(base.get(id), ml.get(id), mr.get(id), (x, y) => (stamp(x) > stamp(y) ? x : stamp(y) > stamp(x) ? y : prefer === "local" ? x : y));
    if (v !== undefined) merged.push(v);
  }
  // Entries with no id, or a second with an id already listed: kept, never matched (the presets code keeps them too).
  const firsts = new Set([...ml.values(), ...mr.values()]);
  const loose: Json[] = [];
  for (const e of [...pl.presets, ...pr.presets]) if (!firsts.has(e) && !loose.some((x) => same(x, e))) loose.push(e);
  return JSON.stringify({ ...pr, ...pl, presets: [...merged, ...loose] });
}

/**
 * A "list-by-id" value here with every entry that wasn't edited here put back as the base had it: an entry with the
 * base's id and the same `updatedAt` (the presets code stamps every save, rename and update) was only read and written
 * back, perhaps by an older app that drops what it doesn't know (a newer app's choice in a preset), which must not count
 * as a change here. Anything else is left as it is.
 */
function unedited(b: string | undefined, l: string | undefined): string | undefined {
  if (b === undefined || l === undefined) return l;
  const [pb, pl] = [parse(b), parse(l)];
  if (!isObject(pb) || !isObject(pl) || !Array.isArray(pb.presets) || !Array.isArray(pl.presets) || pb.version !== pl.version) return l;
  const before = new Map<string, Json>();
  for (const e of pb.presets) if (isListed(e) && typeof e.updatedAt === "number" && !before.has(e.id)) before.set(e.id, e);
  let swapped = false;
  const seen = new Set<string>();
  const presets = pl.presets.map((e) => {
    if (!isListed(e) || seen.has(e.id)) return e;
    seen.add(e.id);
    const was = before.get(e.id);
    if (was === undefined || stamp(was) !== e.updatedAt || same(was, e)) return e;
    swapped = true;
    return was;
  });
  if (!swapped) return l;
  const out = JSON.stringify({ ...pl, presets });
  return same(parse(out), pb) ? b : out;
}

/**
 * The three copies merged, setting by setting (see the top of this file). `prefer` settles a value changed on both
 * sides that can't be merged further: "local" normally, "remote" the first time a person syncs in a browser. Settings
 * not in `specs` take the account's value (this app neither shows nor changes them).
 */
export function mergeSettings(specs: readonly SettingSpec[], base: Values, local: Values, remote: Values, prefer: Prefer): Record<string, string> {
  const out: Record<string, string> = {};
  const known = new Map(specs.map((s) => [s.key, s.kind]));
  for (const [k, v] of Object.entries(remote)) if (!known.has(k)) out[k] = v;
  for (const [key, kind] of known) {
    const here = kind === "list-by-id" ? unedited(base[key], local[key]) : local[key];
    const v = three(base[key], here, remote[key], (l, r) => {
      const deeper = kind === "map" ? mergeMap(base[key], l!, r!, prefer) : kind === "list-by-id" ? mergeList(base[key], l!, r!, prefer) : null;
      return deeper ?? (prefer === "local" ? l : r);
    });
    if (v !== undefined) out[key] = v;
  }
  return out;
}


/** A structured setting's text that can't be read at all: damaged, on whichever side it is. */
const damaged = (kind: SettingKind, text: string | undefined) => kind !== "text" && text !== undefined && !isObject(parse(text));

/** `values` with each damaged one replaced by `instead`'s (none there: left out). */
function sound(specs: readonly SettingSpec[], values: Values, instead: Values): Record<string, string> {
  const out: Record<string, string> = { ...values };
  for (const s of specs) {
    if (!damaged(s.kind, out[s.key])) continue;
    const v = instead[s.key];
    if (v === undefined || damaged(s.kind, v)) delete out[s.key];
    else out[s.key] = v;
  }
  return out;
}

/** The changes made between `was` and `now`, put on top of `onto`, setting by setting (a change of the same entry wins). */
function carry(specs: readonly SettingSpec[], was: Values, now: Values, onto: Values): Record<string, string> {
  // Where `onto` has nothing, only what is new or changed since `was` goes there, not the entries left as they were.
  const changed: Record<string, string> = { ...now };
  for (const s of specs) {
    if (onto[s.key] !== undefined) continue;
    const v = strip(s.kind, now[s.key], was[s.key]);
    if (v === undefined) delete changed[s.key];
    else changed[s.key] = v;
  }
  return mergeSettings(specs, was, changed, onto, "local");
}

// The rounds

/** A setting the account keeps for itself: a random id given when its copy is first made, so a device can tell a copy
 * made again (keeping turned off and on, which deletes it and starts the revisions again at 1) from the one it knew.
 * Never in this browser's storage, never shown. */
export const SETTINGS_HISTORY = "spindlelabs.account.history";

/** The other one the account keeps for itself: a random id for each of the last `SAVES_KEPT` saves (joined by spaces),
 * so a device whose save's answer was lost can tell whether it arrived. An older app carries it along untouched. */
export const SETTINGS_SAVES = "spindlelabs.account.saves";
export const SAVES_KEPT = 50;

/** Where this browser keeps a code for the last account it synced settings with (see `personTag`); it stays on sign out. */
export const SETTINGS_LAST_KEY = "spindle.account.settings-last";

/** Where this browser keeps, per person, each setting's agreed value and its value here when they signed out (see the top). */
export const SETTINGS_UNSENT_PREFIX = "spindle.account.settings-unsent/";

/** Where this browser keeps, per person, the settings it held when they signed in, until a round works (see the top). */
export const SETTINGS_FOUND_PREFIX = "spindle.account.settings-found/";

/**
 * A short code for an account id (two 32-bit FNV-1a hashes with different starting values), so this browser can tell
 * whether the account syncing now is the one that synced last without keeping the id itself.
 */
export function personTag(userId: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < userId.length; i++) {
    const c = userId.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193) >>> 0;
  }
  return a.toString(36) + "." + b.toString(36);
}

function newHistory(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return typeof c?.randomUUID === "function" ? c.randomUUID() : `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

const newSave = () => Math.floor(Math.random() * 2 ** 40).toString(36);
const savesIn = (v: Values) => (v[SETTINGS_SAVES] ?? "").split(" ").filter(Boolean);
/** Whether the save that sent `sent` is among those `there` was made by; so many later ones that it can't be told count as yes. */
const arrived = (sent: Values, there: Values) => savesIn(there).length >= SAVES_KEPT || savesIn(there).includes(savesIn(sent).at(-1) ?? "");

interface Base {
  readonly revision: number;
  /** What this browser and the account agreed on at `revision` (a setting changed here while that round ran keeps the
   * value agreed before it, so the next round still merges it three ways). */
  readonly settings: Values;
  /** This browser's settings the account refused as too big: not sent again until they change. */
  readonly held?: Values;
  /** Settings, or parts of them, left in this browser by someone else (see `notIn`): kept here, never sent. */
  readonly aside?: Values;
  /** What a save made over the account's copy at `revision` (`settings`) sent, until its answer comes, and this
   * person's own settings here when it went. */
  readonly sending?: { readonly settings: Values; readonly from: Values };
}

function sendingFrom(v: unknown): Base["sending"] {
  const [settings, from] = isObject(v) ? [valuesFrom(v.settings), valuesFrom(v.from)] : [null, null];
  return settings && from ? { settings, from } : undefined;
}

function readBase(store: SmallStore, userId: string): Base | null {
  try {
    const raw = store.getItem(SETTINGS_BASE_PREFIX + userId);
    if (raw === null) return null;
    const v = JSON.parse(raw) as Record<string, unknown>;
    const settings = valuesFrom(v?.settings);
    const held = v?.held === undefined ? undefined : valuesFrom(v.held);
    const aside = v?.aside === undefined ? undefined : valuesFrom(v.aside);
    const sending = sendingFrom(v?.sending);
    return isCount(v?.revision) && settings && held !== null && aside !== null ? { revision: v.revision, settings, ...(held ? { held } : {}), ...(aside ? { aside } : {}), ...(sending ? { sending } : {}) } : null;
  } catch {
    return null; // damaged: start again as if new here, which never loses a setting
  }
}

/** The entry of a sign-out note that isn't a setting: what the base held besides the agreed values. */
const NOTE_REST = "+";

/** What a sign-out note says: the base then (null: this browser and the account had never agreed), the person's own settings here and the ones set aside. */
interface Left {
  readonly base: Base | null;
  readonly own: Values;
  readonly aside: Values;
}

/**
 * A note is JSON: per setting [the value agreed before, the person's own value here] when signing out (null: none), and
 * NOTE_REST: {revision (null: never agreed), history, saves, aside, held, sending}. Null when there is none, or it is damaged.
 */
function readLeft(store: SmallStore, userId: string, specs: readonly SettingSpec[]): Left | null {
  let v: Json;
  try {
    v = JSON.parse(store.getItem(SETTINGS_UNSENT_PREFIX + userId) ?? "null");
  } catch {
    return null;
  }
  if (!isObject(v)) return null;
  const agreed: Record<string, string> = {};
  const own: Record<string, string> = {};
  for (const [k, pair] of Object.entries(v)) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    if (typeof pair[0] === "string") agreed[k] = pair[0];
    if (typeof pair[1] === "string") own[k] = pair[1];
  }
  const rest = v[NOTE_REST];
  if (!isObject(rest)) {
    // An older build's note, which didn't say what was set aside: what the account had never had may be someone else's
    // (a preset of theirs, say), so it stays here. A value changed here is still known by the one agreed before it.
    const aside: Record<string, string> = {};
    for (const s of specs) {
      const v = notIn(s.kind, own[s.key], agreed[s.key]);
      if (v !== undefined) aside[s.key] = v;
      const mine = strip(s.kind, own[s.key], v);
      if (mine === undefined) delete own[s.key];
      else own[s.key] = mine;
    }
    return { base: { revision: 0, settings: agreed, aside }, own, aside };
  }
  const aside = valuesFrom(rest.aside) ?? {};
  if (!isCount(rest.revision)) return { base: null, own, aside };
  if (typeof rest.history === "string") agreed[SETTINGS_HISTORY] = rest.history;
  if (typeof rest.saves === "string") agreed[SETTINGS_SAVES] = rest.saves;
  const [held, sending] = [valuesFrom(rest.held), sendingFrom(rest.sending)];
  return { base: { revision: rest.revision, settings: agreed, aside, ...(held ? { held } : {}), ...(sending ? { sending } : {}) }, own, aside };
}

function readFound(store: SmallStore, userId: string): Values | null {
  try {
    return valuesFrom(JSON.parse(store.getItem(SETTINGS_FOUND_PREFIX + userId) ?? "null"));
  } catch {
    return null;
  }
}

/** Forgets what this browser and `userId`'s account last agreed on (signing out, turning it off, deleting the account). */
export function forgetSettingsBase(store: SmallStore, userId: string): void {
  try {
    store.removeItem(SETTINGS_BASE_PREFIX + userId);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

// Someone else's settings left in this browser. A part of a setting is an entry of a "map" setting (by name) or of a
// "list-by-id" one (by id); a "text" setting is one part.

type Parts = { kind: "map"; obj: Record<string, Json> } | { kind: "list"; obj: Record<string, Json>; list: Json[] };
function partsOf(kind: SettingKind, v: string): Parts | null {
  const p = parse(v);
  if (kind === "map" && isObject(p)) return { kind: "map", obj: p };
  if (kind === "list-by-id" && isObject(p) && Array.isArray(p.presets)) return { kind: "list", obj: p, list: p.presets };
  return null;
}
const ids = (list: Json[]) => new Set(list.filter(isListed).map((e) => e.id));
const listText = (obj: Record<string, Json>, list: Json[]) => JSON.stringify({ ...obj, presets: list });

/** The parts of `x` that `y` doesn't have (an entry of the same name or id), or undefined when there are none. */
function notIn(kind: SettingKind, x: string | undefined, y: string | undefined): string | undefined {
  if (x === undefined || y === undefined) return x;
  const [px, py] = [partsOf(kind, x), partsOf(kind, y)];
  if (px?.kind === "map" && py?.kind === "map") {
    const rest = Object.entries(px.obj).filter(([k]) => !(k in py.obj));
    return rest.length ? JSON.stringify(Object.fromEntries(rest)) : undefined;
  }
  if (px?.kind === "list" && py?.kind === "list") {
    const have = ids(py.list);
    const rest = px.list.filter((e) => (isListed(e) ? !have.has(e.id) : !py.list.some((f) => same(e, f))));
    return rest.length ? listText(px.obj, rest) : undefined;
  }
  return undefined; // text, or not the same shape: the one value is y's
}

/** `l` without the parts of `a` it still has unchanged (undefined when nothing else is left). */
function strip(kind: SettingKind, l: string | undefined, a: string | undefined): string | undefined {
  if (l === undefined || a === undefined) return l;
  if (l === a) return undefined;
  const [pl, pa] = [partsOf(kind, l), partsOf(kind, a)];
  if (pl?.kind === "map" && pa?.kind === "map") {
    const rest = Object.entries(pl.obj).filter(([k, v]) => !(k in pa.obj && same(v, pa.obj[k])));
    if (rest.length === Object.keys(pl.obj).length) return l;
    return rest.length ? JSON.stringify(Object.fromEntries(rest)) : undefined;
  }
  if (pl?.kind === "list" && pa?.kind === "list") {
    const rest = pl.list.filter((e) => !pa.list.some((f) => same(e, f)));
    if (rest.length === pl.list.length) return l;
    return rest.length ? listText(pl.obj, rest) : undefined;
  }
  return l;
}

/** What this browser keeps: `w` (the merged value) with the parts of `a` set aside that `w` doesn't have. */
function withAside(kind: SettingKind, w: string | undefined, a: string | undefined): string | undefined {
  const rest = notIn(kind, a, w);
  if (rest === undefined || w === undefined) return w ?? rest;
  const [pw, pr] = [partsOf(kind, w), partsOf(kind, rest)];
  if (pw?.kind === "map" && pr?.kind === "map") return JSON.stringify({ ...pw.obj, ...pr.obj });
  if (pw?.kind === "list" && pr?.kind === "list") return listText(pw.obj, [...pw.list, ...pr.list]);
  return w;
}

export interface SettingsSyncDeps {
  readonly api: Pick<SettingsApi, "read" | "save">;
  readonly userId: string;
  /** This browser's storage: the settings themselves and the base. */
  readonly store: SmallStore;
  readonly specs: readonly SettingSpec[];
  /** Runs `fn` while no other tab of this browser is syncing settings. */
  lock<T>(fn: () => Promise<T>): Promise<T>;
  /** False once this person signed out here (or the account was deleted): a round still running then writes nothing. */
  current?(): boolean;
}

export type SettingsReport =
  /** `changed`: the settings this browser took from the account (to apply now). `tooBig`: this browser's weren't kept. */
  | { readonly kind: "done"; readonly changed: readonly string[]; readonly sent: boolean; readonly tooBig?: true }
  | { readonly kind: "off" }
  | Exclude<DataResult<never>, { kind: "ok" }>;

/** A save that crossed another device's is tried again this many times in one round (each from the newer copy). */
export const SETTINGS_TRIES = 3;

export function settingsSync(deps: SettingsSyncDeps) {
  const { api, store, userId, specs } = deps;
  const current = () => deps.current?.() ?? true;
  const tag = personTag(userId);

  function localNow(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const s of specs) {
      const v = store.getItem(s.key);
      if (v !== null) out[s.key] = v;
    }
    return out;
  }

  /** This browser's settings without the parts set aside as someone else's. */
  function own(local: Values, aside: Values | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    for (const s of specs) {
      const v = strip(s.kind, local[s.key], aside?.[s.key]);
      if (v !== undefined) out[s.key] = v;
    }
    return out;
  }

  /** Where this person stands in this browser, before the account is asked. */
  interface Standing {
    readonly base: Base | null;
    /** Their own settings when they signed in here (now, when a base says what was agreed): on a first round, only what
     * changed since wins over the account's. */
    readonly start: Values;
    /** Their own settings now. */
    readonly mine: Values;
    /** What this browser holds that isn't theirs: kept here, never sent. */
    readonly aside: Values;
  }

  function standing(local: Values): Standing {
    const here = (aside: Values, base: Base | null) => sound(specs, own(local, aside), base?.sending?.from ?? base?.settings ?? {});
    const base = readBase(store, userId);
    if (base !== null) {
      const mine = here(base.aside ?? {}, base);
      return { base, start: mine, mine, aside: base.aside ?? {} };
    }
    const lastHere = store.getItem(SETTINGS_LAST_KEY);
    const left = readLeft(store, userId, specs);
    const found = readFound(store, userId) ?? local;
    if (left !== null && lastHere === tag) {
      // Signed out here, and nobody else synced settings here since: carry on, so a change made here before or after
      // signing out is theirs (#628 item 6).
      const mine = here(left.aside, left.base);
      return { base: left.base, start: left.base ? mine : sound(specs, own(found, left.aside), {}), mine, aside: left.aside };
    }
    if (left === null && (lastHere === null || lastHere === tag)) return { base: null, start: sound(specs, found, {}), mine: here({}, null), aside: {} };
    // Someone else synced settings here since (or this person never did): theirs are the ones they left, with what
    // they changed here since signing in. The rest may be the last person's (a shared computer).
    const theirs = left?.own ?? {};
    const mine = carry(specs, found, sound(specs, local, found), theirs);
    return { base: left?.base ?? null, start: theirs, mine, aside: own(local, mine) };
  }

  /** Notes what this browser holds as this person signs in, once, until a round works or they sign out. */
  function arrive(): void {
    if (readBase(store, userId) !== null || readFound(store, userId) !== null) return;
    store.setItem(SETTINGS_FOUND_PREFIX + userId, JSON.stringify(localNow()));
  }

  /**
   * Notes where this person stands (see the top) and forgets the base: signing out, or keeping settings turned off.
   * What is set aside stays known, so it is never sent when they are back.
   */
  function leave(): void {
    try {
      const { base, mine, aside } = standing(localNow());
      const note: Record<string, unknown> = {};
      // Every setting, changed or not: one changed after signing out is merged against the value agreed (#628 item 6).
      for (const s of specs) {
        const [agreed, here] = [base?.settings[s.key] ?? null, mine[s.key] ?? null];
        if (agreed !== null || here !== null) note[s.key] = [agreed, here];
      }
      note[NOTE_REST] = { revision: base?.revision ?? null, history: base?.settings[SETTINGS_HISTORY] ?? null, saves: base?.settings[SETTINGS_SAVES], aside, held: base?.held, sending: base?.sending };
      store.setItem(SETTINGS_UNSENT_PREFIX + userId, JSON.stringify(note)); // even empty: it marks this person signed out here (#628 item 6)
      // With no round of theirs that worked since they signed in, nothing else says they used this browser last.
      const worked = readBase(store, userId);
      if (worked === null || worked.sending) store.setItem(SETTINGS_LAST_KEY, tag);
    } catch {
      // Storage blocked: nothing noted.
    }
    forgetSettingsBase(store, userId);
    try {
      store.removeItem(SETTINGS_FOUND_PREFIX + userId);
    } catch {
      // Storage blocked: nothing was kept.
    }
  }

  /** True when a setting here differs from what this browser and the account last agreed on (or they never have). */
  function changedHere(): boolean {
    const base = readBase(store, userId);
    if (!base || base.sending) return true; // (or a save's answer never came)
    try {
      const { mine } = standing(localNow());
      if (base.held && specs.every((s) => mine[s.key] === base.held![s.key])) return false; // refused as too big, unchanged since
      return specs.some((s) => mine[s.key] !== base.settings[s.key]);
    } catch {
      return false; // storage blocked: nothing to send
    }
  }

  /** The base's copy and the account's are not the same history: the account's copy was deleted and made again since. */
  function madeAgain(base: Base, remote: AccountSettings): boolean {
    if (remote.revision < base.revision) return true;
    // A first save whose answer was lost, and the copy there now is another device's.
    if (base.revision === 0 && base.sending && remote.revision > 0) return base.sending.settings[SETTINGS_HISTORY] !== remote.settings[SETTINGS_HISTORY];
    // A copy gets its history id only when it is made, so a different one (or one where there was none) is another copy.
    return base.revision > 0 && remote.revision > 0 && base.settings[SETTINGS_HISTORY] !== remote.settings[SETTINGS_HISTORY];
  }

  /** What was last agreed here, when the account's copy, made again since, was made by a device that had seen it; else null. */
  function knownTo(base: Base, remote: AccountSettings): Values | null {
    const saves = savesIn(remote.settings);
    return [base.sending?.settings, base.settings].find((v) => v !== undefined && saves.includes(savesIn(v).at(-1) ?? "")) ?? null;
  }

  /** `v` without the parts `there` doesn't have: in a copy made again, a missing part isn't one deleted. */
  function partsIn(v: Values, there: Values): Record<string, string> {
    const out: Record<string, string> = {};
    for (const s of specs) {
      const kept = strip(s.kind, v[s.key], notIn(s.kind, v[s.key], there[s.key]));
      if (kept !== undefined) out[s.key] = kept;
    }
    return out;
  }

  /** The person's settings and the account's put together. */
  function mergeWith(st: Standing, remote: AccountSettings): Record<string, string> {
    const { base } = st;
    const there = sound(specs, remote.settings, base?.settings ?? {});
    // The first time here: the account's value wins where both have one, except over what was changed here since
    // signing in.
    if (base === null) return carry(specs, st.start, st.mine, mergeSettings(specs, {}, st.start, there, "remote"));
    // After a save whose answer was lost: this browser's settings as they would be had it come.
    const mine = base.sending ? carry(specs, base.sending.from, st.mine, base.sending.settings) : st.mine;
    // The account's copy was made again since (turned off and on): what it lacks isn't deleted. The same rule, with
    // what was changed here since the copy before.
    if (madeAgain(base, remote)) {
      const known = knownTo(base, remote);
      // Made by a device that had seen what was agreed here: its values come after those, whatever its clock says, so
      // one not changed here takes the account's (bug-reports #81).
      if (known) return mergeSettings(specs, partsIn(known, there), mine, there, "local");
      return carry(specs, base.sending?.settings ?? base.settings, mine, mergeSettings(specs, {}, mine, there, "remote"));
    }
    const agreed = base.sending && arrived(base.sending.settings, remote.settings) ? base.sending.settings : base.settings;
    return mergeSettings(specs, agreed, mine, there, "local");
  }

  /** One round: take the account's changes, send this browser's, and put the merged settings here. */
  function round(): Promise<SettingsReport> {
    try {
      arrive(); // before waiting for anything: what changes from now on is this person's
    } catch {
      // Storage blocked: the round says so.
    }
    return deps.lock(async () => {
      let local: Record<string, string>;
      let st: Standing;
      let hadBase: boolean;
      try {
        local = localNow();
        st = standing(local);
        hadBase = readBase(store, userId) !== null;
      } catch {
        return { kind: "failed", reason: "storage" };
      }
      const stillHere = () => current() && (!hadBase || readBase(store, userId) !== null);
      for (let attempt = 0; attempt < SETTINGS_TRIES; attempt++) {
        const got = await api.read();
        if (got.kind !== "ok") return got;
        const remote = got.value;
        if (!stillHere()) return { kind: "signed-out" }; // signed out (or turned off) while the account answered
        if (!remote.keep) {
          leave();
          return { kind: "off" };
        }
        const { base } = st;
        const merged = mergeWith(st, remote);
        let kept: Base = { revision: remote.revision, settings: remote.settings };
        let sent = false;
        let tooBig = false;
        const heldStill = base !== null && base.held !== undefined && base.revision === remote.revision && !madeAgain(base, remote) && same(sortKeys(base.held), sortKeys(merged));
        if (heldStill) tooBig = true; // refused before and nothing changed on either side: not sent again
        else if (!same(sortKeys(merged), sortKeys(remote.settings))) {
          // A copy made now gets its history id (see SETTINGS_HISTORY),
          // and goes on with the saves its settings come from, so another device that knew one of them can tell.
          const before = remote.revision === 0 && base ? (base.sending ?? base).settings : remote.settings;
          const saves = [...savesIn(before), newSave()].slice(-SAVES_KEPT).join(" ");
          const send = { ...merged, [SETTINGS_SAVES]: saves, ...(remote.revision === 0 ? { [SETTINGS_HISTORY]: newHistory() } : {}) };
          try {
            // Noted before it goes, in case its answer never comes (or the tab closes first).
            const noted: Base = { ...kept, sending: { settings: send, from: st.mine }, ...(Object.keys(st.aside).length ? { aside: st.aside } : {}) };
            store.setItem(SETTINGS_BASE_PREFIX + userId, JSON.stringify(noted));
            hadBase = true;
          } catch {
            return { kind: "failed", reason: "storage" };
          }
          const s = await api.save(send, remote.revision);
          if (s.kind !== "ok") return s;
          const a = s.value;
          if (a.status === "changed") continue; // another device saved meanwhile: merge again from its copy
          if (!stillHere()) return { kind: "signed-out" };
          if (a.status === "off") {
            leave();
            return { kind: "off" };
          }
          if (a.status === "invalid") return malformed;
          if (a.status === "saved") {
            kept = { revision: a.revision, settings: send };
            sent = true;
          } else tooBig = true; // the account keeps what it had; this browser's changes stay here and are tried again when they change
        }
        // Put the merged settings here, with what was changed here while the round ran on top: that goes next round.
        const changed: string[] = [];
        const asideNow: Record<string, string> = {};
        try {
          const now = localNow();
          const theirsIn = (v: Values) => sound(specs, own(v, st.aside), st.mine);
          const want = carry(specs, theirsIn(local), theirsIn(now), merged);
          const notTheirs = own(now, own(now, st.aside));
          for (const s of specs) {
            const left = notIn(s.kind, notTheirs[s.key], want[s.key]);
            if (left !== undefined) asideNow[s.key] = left;
            const v = withAside(s.kind, want[s.key], left);
            if (now[s.key] === v || (v === undefined && damaged(s.kind, now[s.key]))) continue;
            if (v === undefined) store.removeItem(s.key);
            else store.setItem(s.key, v);
            changed.push(s.key);
          }
          const next: Base = { ...kept, ...(tooBig ? { held: merged } : {}), ...(Object.keys(asideNow).length ? { aside: asideNow } : {}) };
          store.setItem(SETTINGS_BASE_PREFIX + userId, JSON.stringify(next));
          store.removeItem(SETTINGS_UNSENT_PREFIX + userId);
          store.removeItem(SETTINGS_FOUND_PREFIX + userId);
          store.setItem(SETTINGS_LAST_KEY, tag);
        } catch {
          return { kind: "failed", reason: "storage" };
        }
        return { kind: "done", changed, sent, ...(tooBig ? { tooBig: true as const } : {}) };
      }
      return { kind: "failed", reason: "unavailable" }; // the account kept changing under every try: next round
    });
  }

  /** Whether this browser holds settings set aside as maybe someone else's, which only `includeAside` sends. */
  function hasAside(): boolean {
    return Object.keys(readBase(store, userId)?.aside ?? {}).length > 0;
  }

  /** The person says they are theirs: the next round sends them. False when that can't be kept. */
  function includeAside(): Promise<boolean> {
    return deps.lock(async () => {
      const base = readBase(store, userId);
      if (base === null || !current()) return false;
      const { aside: _theirs, ...rest } = base;
      try {
        store.setItem(SETTINGS_BASE_PREFIX + userId, JSON.stringify(rest));
        return true;
      } catch {
        return false;
      }
    });
  }

  /** Deleting the account: everything this browser keeps for this person's settings goes, the unsent ones too. */
  function forgetAll(): void {
    forgetSettingsBase(store, userId);
    try {
      store.removeItem(SETTINGS_UNSENT_PREFIX + userId);
      store.removeItem(SETTINGS_FOUND_PREFIX + userId);
    } catch {
      // Storage blocked: nothing was kept.
    }
  }

  return { round, changedHere, arrive, signOut: leave, turnedOff: leave, hasAside, includeAside, forgetAll };
}

const sortKeys = (v: Values) => Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

export type SettingsSync = ReturnType<typeof settingsSync>;
