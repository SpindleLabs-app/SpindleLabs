// Keeping designs in the account: each project kept in this browser is linked to one design in the account, and
// a project whose file text changed since it was last sent is sent again. Rules that keep anyone's work safe:
//   - A save names the revision this browser last saw, so it never replaces a copy another device changed since:
//     then this browser's version is added as a separate design, "<name> (copy)", and the project follows that one.
//   - A design deleted from the account (here or on another device) is never sent back: the project in this browser
//     stays, and is no longer kept in the account.
//   - A design too big for the account waits until it changes, and so does one the service refuses on its own (the
//     rest still go). A full account doesn't stop the round: edits to designs already there may still fit; it is said
//     at the end.
//   - Only one tab of a browser sends at a time (`lock`), reading the links fresh inside it, so two tabs never send
//     the same project twice.
//   - A round is for one person: it stops, sending and bringing nothing more, as soon as someone else is signed in
//     (another tab signed out and in again), so nothing of one person's ever goes to another's account.
//   - Each link is written as soon as its save is answered, and a new design is noted ("adding") before it is sent: a
//     browser that can't keep the links sends nothing new, and a save whose answer was lost is recognised next round
//     (the account's copy is the very text sent) instead of becoming a duplicate or a "(copy)". An update notes the hash
//     it sends too (`sent`), so its lost answer is recognised even when the person has drawn on since (bug-reports #63).
//   - Signing out notes the projects then in this browser (AWAY_PREFIX + user id): one made while nobody was signed in
//     (on a shared computer, maybe by someone else) is never sent at this person's next sign-in until they say it is
//     theirs, as the first time (issue #628 item 5). Which ones those are is settled once, at the sign-in
//     (ARRIVED_PREFIX): what they make after it is theirs, whether or not they have answered (bug-reports #63).
//   - A design's text goes up with the save time of that very text, read together (`local.read`): under an older time,
//     another device's tab took it for a state it had seen (bug-reports #63).
//   - A big design whose save ran out of time doesn't hold up the rest: the round goes on with the others, and stops at
//     the next request that fails (issue #628 item 7).
// The links live in this browser's storage, per person (LINKS_PREFIX + user id), never sent anywhere.

import type { SmallStore } from "./auth.ts";
import type { DataResult } from "./data.ts";
import type { DesignRow, DesignsApi, SaveAnswer, SaveDesign, Source } from "./designs.ts";

export const LINKS_PREFIX = "spindle.account.designs/";
/** Where signing out notes, per person, the ids of the projects then in this browser (a JSON list); see `away`. */
export const AWAY_PREFIX = "spindle.account.designs-away/";
/** Where the projects made while a person was signed out, still to be asked about, are noted at their next sign-in (a JSON list of ids). */
export const ARRIVED_PREFIX = "spindle.account.designs-arrived/";
/** How many hashes of updates with no answer yet a link keeps (`sent`): each is one save the line dropped. */
const SENT_KEPT = 8;
/**
 * A design's text this long or longer whose save didn't answer in time ("offline") is passed over for this round and the
 * others still go: its own request was given longer (auth.ts `requestMs`), and a slow upload, not a lost connection, is
 * the likely cause. 64 KiB is about a second at 0.5 Mbit/s: a smaller one failing means the connection is the trouble.
 */
export const SLOW_SAVE_BYTES = 64 * 1024;

/** A project kept in this browser, as the project list gives it. */
export interface LocalProject {
  readonly id: string;
  readonly name: string;
  readonly modified: Date;
  /** Set when the project is in this browser but can't be read this round: its link is kept, and it isn't sent. */
  readonly problem?: string;
}

export interface Link {
  /** The account's id for the design. */
  readonly remote: string;
  /** Its revision when this browser last sent or fetched it. */
  readonly revision: number;
  /** SHA-256 of the file text last sent or fetched: the project changed when its text no longer has this hash. */
  readonly hash: string;
  /**
   * SHA-256 of that same text as a newer build writes it, once that build found nothing changed here. `hash` stays as
   * it was: a tab still on the older build shares this link and knows its own writing only (bug-reports #72, C4-4).
   */
  readonly now?: string;
  /**
   * Set when the project must not be sent: its design was deleted from the account; too big (until the text changes);
   * or "left": it was in this browser before this person first signed in here and they chose not to keep it in their
   * account (on a shared computer it may be someone else's), until they choose to; or "refused": the service refused
   * this design alone (until the text changes).
   */
  readonly skip?: "gone" | "too-big" | "left" | "refused";
  /** Set when the design is this browser's copy kept beside another device's change: it keeps the "(copy)" name. */
  readonly copy?: true;
  /** Set with `copy` until the person has been told that it was made (`copiesUntold`). */
  readonly untold?: true;
  /**
   * SHA-256 of each text sent as an update over `revision` whose answer hasn't come, newest last: the account holding
   * one of them at a later revision is this browser's own save landed, not another device's (L5-1).
   */
  readonly sent?: readonly string[];
  /**
   * Set while this browser's text (`hash`) is being added as a new design, to the save time it was sent with (ISO):
   * the answer may have been lost, so the next round first looks for it in the account. `remote` is "" meanwhile.
   */
  readonly adding?: string;
}

export interface SyncDeps {
  readonly api: Pick<DesignsApi, "save" | "get" | "list" | "space">;
  readonly userId: string;
  /** Who is signed in now (another tab may have changed it), or null; read just before every request. */
  who(): string | null;
  readonly store: SmallStore;
  readonly local: {
    list(): Promise<readonly LocalProject[]>;
    /** The project's file text as kept, or null when it is gone. */
    text(id: string): Promise<string | null>;
    /** That text with the name and save time of the very state read (null when gone). Left out, `text` and what `list` said. */
    read?(id: string): Promise<{ readonly text: string; readonly name: string; readonly modified: Date } | null>;
    /**
     * The project's text exactly as this browser stores it, read without bringing it up to date (null when gone).
     * `text` gives it as today's readers write it, which an app update changes with no change made here: the link's
     * hash, made by the build before, then matches only this one (lost-work hunt 2026-11-12, issue #628 item 1).
     */
    stored?(id: string): Promise<string | null>;
    /**
     * Keeps `text` as project `id` (null: a new one), named `name`; gives its id. Over a project only while it was last
     * saved at `was`, the time `list` gave: null, and nothing written, when another tab saved it since (C4-5a).
     */
    put(id: string | null, text: string, name: string, savedAt: Date, was?: Date): Promise<string | null>;
  };
  hash(text: string): Promise<string>;
  /** A design's text as today's readers write it, or null when they can't read it: the account's text may be an older build's (#628 item 1). */
  asRead?(text: string): string | null;
  /** The workspace a project comes from. */
  source(id: string, text: string): Source;
  /** A fresh picture of project `id`, when this tab can take one. */
  picture(id: string): string | null;
  /** What an earlier round was told to keep for later (its report's `later`), while that still stands: such designs aren't sent again before then. */
  readonly later?: Later | null;
  /** Whether changed project `id`, `length` characters long, isn't to be sent this round (a big design sent a moment ago): it stays changed here and goes in a later one. */
  hold?(id: string, length: number): boolean;
  /** Project `id` was just kept by the account, in this many bytes. */
  sent?(id: string, bytes: number): void;
  /** Runs `fn` while no other tab of this browser is syncing. */
  lock<T>(fn: () => Promise<T>): Promise<T>;
}

/** Designs the account can't take just now, though the person's own space has room: they wait in this browser. */
export interface Later {
  /** "rate": a lot was sent in the last hour or day; "service": everyone's room together is nearly used up. */
  readonly why: "service" | "rate";
  /** When to try again, when the account said. */
  readonly at?: Date;
  /** The shortest text refused: one as long or longer isn't tried before then, a shorter one still goes. */
  readonly length: number;
}

export type SyncReport =
  | { readonly kind: "done"; readonly sent: number; readonly copies: readonly string[]; readonly tooBig: readonly string[]; readonly waiting?: true; readonly refused?: readonly string[]; /** Changed here, but deleted from the account: not kept there (#628 item 2). */ readonly gone?: readonly string[] }
  /** Some designs weren't kept: for the person's own space (no `later`, or `own` beside it), or until later. */
  | { readonly kind: "full"; readonly sent: number; readonly later?: Later; readonly own?: true }
  | { readonly kind: "off" }
  | Exclude<DataResult<never>, { kind: "ok" }>;

const COPY = " (copy)";
export const copyName = (name: string) => (name.endsWith(COPY) ? name : name + COPY);

/** What a link says of being a "(copy)", carried to the link that replaces it. */
const asCopied = (l: Link | null | undefined) => ({ ...(l?.copy ? { copy: true as const } : {}), ...(l?.untold ? { untold: true as const } : {}) });

function isLink(v: unknown): v is Link {
  if (typeof v !== "object" || v === null) return false;
  const l = v as Record<string, unknown>;
  return typeof l.remote === "string" && typeof l.revision === "number" && Number.isSafeInteger(l.revision) && l.revision >= 1 && typeof l.hash === "string" && (l.now === undefined || typeof l.now === "string") && (l.skip === undefined || l.skip === "gone" || l.skip === "too-big" || l.skip === "left" || l.skip === "refused") && (l.copy === undefined || l.copy === true) && (l.untold === undefined || l.untold === true) && (l.sent === undefined || (Array.isArray(l.sent) && l.sent.every((h) => typeof h === "string"))) && (l.adding === undefined || (typeof l.adding === "string" && Number.isFinite(Date.parse(l.adding))));
}

/** The links of `userId` in this browser; a damaged entry is dropped (its project is then sent as a new design, never lost). */
export function readLinks(store: SmallStore, userId: string): Map<string, Link> {
  const links = new Map<string, Link>();
  let raw: unknown;
  try {
    raw = JSON.parse(store.getItem(LINKS_PREFIX + userId) ?? "{}");
  } catch {
    return links;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return links;
  for (const [id, l] of Object.entries(raw)) if (isLink(l)) links.set(id, { remote: l.remote, revision: l.revision, hash: l.hash, ...(l.now !== undefined ? { now: l.now } : {}), ...(l.skip ? { skip: l.skip } : {}), ...asCopied(l), ...(l.sent?.length ? { sent: [...l.sent] } : {}), ...(typeof l.adding === "string" ? { adding: l.adding } : {}) });
  return links;
}

/** The ids noted when `userId` last signed out here, or null when there is no note (an empty note stands for a damaged one: everything unlinked is asked about). */
const readAway = (store: SmallStore, userId: string): Set<string> | null => readIds(store, AWAY_PREFIX + userId);

/** The ids noted under `key`, or null when there is no note; a damaged note is an empty one. */
function readIds(store: SmallStore, key: string): Set<string> | null {
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return null; // storage blocked: nothing can be sent anyway (the links can't be kept)
  }
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function writeLinks(store: SmallStore, userId: string, links: Map<string, Link>): boolean {
  try {
    store.setItem(LINKS_PREFIX + userId, JSON.stringify(Object.fromEntries(links)));
    return true;
  } catch {
    return false;
  }
}

/** Forgets every link of `userId` in this browser (deleting the account), and the note made when they signed out. */
export function forgetLinks(store: SmallStore, userId: string): void {
  try {
    store.removeItem(LINKS_PREFIX + userId);
    store.removeItem(AWAY_PREFIX + userId);
    store.removeItem(ARRIVED_PREFIX + userId);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

export function designSync(deps: SyncDeps) {
  const { api, store, userId } = deps;

  /**
   * Whether the person signed in is still the one this round is for. Checked right before every request: the request
   * reads the session in the same turn of the event loop (asPerson reads it before its first wait), so it goes as
   * whoever this saw.
   */
  function stillMine(): boolean {
    try {
      return deps.who() === userId;
    } catch {
      return false;
    }
  }
  const elsewhere = { kind: "signed-out" } as const;
  const storage = { kind: "failed", reason: "storage" } as const;

  /** Sends every project in this browser that changed since it was last sent. */
  /** Whether project `id`'s text, as this browser stores it, is still the one linked, though today's readers may write it another way. */
  async function storedAsLinked(id: string, link: Link): Promise<boolean> {
    const kept = deps.local.stored ? await deps.local.stored(id) : null;
    return kept !== null && (await deps.hash(kept)) === link.hash;
  }

  /**
   * Of the projects listed, the ones made while this person was signed out (`away`: the note made then, null for none),
   * still to be asked about. Settled at the first look after the sign-in and noted, so what they make from then on is
   * not among them; with no room for the note, worked out each time as before (more is asked about, never less).
   */
  function arrivedOf(listed: readonly LocalProject[], links: ReadonlyMap<string, Link>, away: ReadonlySet<string> | null): Set<string> {
    if (away === null) return new Set();
    const noted = readIds(store, ARRIVED_PREFIX + userId);
    const arrived = new Set(listed.filter((p) => !links.has(p.id) && (noted === null ? !away.has(p.id) : noted.has(p.id))).map((p) => p.id));
    if (noted === null && arrived.size > 0 && stillMine()) {
      try {
        store.setItem(ARRIVED_PREFIX + userId, JSON.stringify([...arrived]));
      } catch {
        // No room: as said above.
      }
    }
    return arrived;
  }

  /** The projects made while signed out are answered for, or there are none: both notes go. */
  function dropAway(): boolean {
    try {
      store.removeItem(AWAY_PREFIX + userId);
      store.removeItem(ARRIVED_PREFIX + userId);
      return true;
    } catch {
      return false;
    }
  }

  async function syncAll(): Promise<SyncReport> {
    return deps.lock(async () => {
      if (!stillMine()) return elsewhere;
      if (firstTime()) return { kind: "done", sent: 0, copies: [], tooBig: [], waiting: true };
      const links = readLinks(store, userId);
      const listed = await deps.local.list();
      // Links to projects no longer in this browser go: deleting here never deletes from the account. A project
      // listed but unreadable this round keeps its link (its "left out" or "deleted" mark above all).
      for (const id of [...links.keys()]) if (!listed.some((p) => p.id === id)) links.delete(id);
      const projects = listed.filter((p) => p.problem === undefined);
      // Made while this person was signed out (no link, not here when they signed out): not sent until they say so.
      const away = readAway(store, userId);
      const arrived = arrivedOf(listed, links, away);
      if (away !== null && arrived.size === 0 && !dropAway()) return storage;
      let sent = 0;
      /** A big design's save that ran out of time, passed over so the others still go (said at the end of the round). */
      let slow: DataResult<never> | null = null;
      let full = false;
      let later: Later | null = deps.later ?? null;
      /** Whether any design waits for `later` this round (one from an earlier round may have none left). */
      let waits = false;
      const copies: string[] = [];
      const tooBig: string[] = [];
      const refused: string[] = [];
      const gone: string[] = [];
      const keep = () => writeLinks(store, userId, links);
      const done = (r: SyncReport): SyncReport => (keep() || (r.kind !== "done" && r.kind !== "full") ? r : storage);

      // The account's designs, read once a round, only when an add whose answer was lost has to be looked for.
      let rows: readonly DesignRow[] | null = null;
      /** The design an earlier round added this text as, when it reached the account; null when it didn't. */
      async function findAdded(l: Link): Promise<DataResult<{ remote: string; revision: number } | null>> {
        if (rows === null) {
          if (!stillMine()) return elsewhere;
          const r = await api.list();
          if (r.kind !== "ok") return r;
          rows = r.value;
        }
        const at = Date.parse(l.adding ?? "");
        for (const row of rows) {
          if (row.savedAt.getTime() !== at) continue;
          if (!stillMine()) return elsewhere;
          const got = await api.get(row.id);
          if (got.kind !== "ok") return got;
          if (got.value !== null && (await deps.hash(got.value.body)) === l.hash) return { kind: "ok", value: { remote: row.id, revision: got.value.revision } };
        }
        return { kind: "ok", value: null };
      }

      for (const p of projects) {
        if (arrived.has(p.id)) continue;
        let text = await deps.local.text(p.id);
        if (text === null) continue;
        let hash = await deps.hash(text);
        let { name, modified } = p;
        let link = links.get(p.id);
        if (link?.adding !== undefined) {
          const found = await findAdded(link);
          if (found.kind !== "ok") return done(found);
          if (found.value !== null) {
            link = { remote: found.value.remote, revision: found.value.revision, hash: link.hash, ...asCopied(link) };
            links.set(p.id, link);
            if (!keep()) return storage;
          }
        }
        // What the link goes back to when a save is definitely not made (refused, full, turned off).
        let before = link;
        const restore = () => (before ? links.set(p.id, before) : links.delete(p.id));
        const pendingCopy = link?.adding !== undefined && link.copy === true; // an add of a "(copy)" not found: added again as one
        if (link?.adding !== undefined) link = undefined;
        if (link && (link.hash === hash || link.now === hash)) {
          // Unchanged since sent or fetched. One the account never took is said again each round: once, it was gone before
          // the person looked (L5-4).
          if (link.skip === "too-big") tooBig.push(name);
          if (link.skip === "refused") refused.push(name);
          continue;
        }
        // Unchanged here, though today's readers write it another way than the build that made the link (an app update):
        // the text as stored is still the one linked. Sent as a change, every device's every project went up again after
        // an update, a device merely behind made a "(copy)", and one merely started took the revision from another
        // device's real edit (#628 item 1). The link takes today's hash beside its own; nothing is sent.
        if (link && (await storedAsLinked(p.id, link))) {
          links.set(p.id, { ...link, now: hash });
          if (!keep()) return storage;
          continue;
        }
        if (link?.skip === "gone") gone.push(name); // changed here since: said every round, never sent
        if (link?.skip === "gone" || link?.skip === "left") continue; // deleted from the account, or left out: never sent
        if (later !== null && text.length >= later.length) {
          restore();
          waits = true;
          continue; // still too soon: not sent only to be refused again
        }
        if (deps.hold?.(p.id, text.length)) continue; // its turn comes later
        // To be sent: read again with its own save time, since `list` was asked before the requests of the projects ahead of
        // it, and the person may have drawn on since (L5-2). Gone, or not to be had with its time now: next round.
        const kept = deps.local.read ? await deps.local.read(p.id) : { text, name, modified };
        if (kept === null) continue;
        if (kept.text !== text) hash = await deps.hash(kept.text);
        ({ text, name, modified } = kept);
        const asCopy = link?.copy === true || pendingCopy;
        const base = { name: asCopy ? copyName(name) : name, source: deps.source(p.id, text), body: text, picture: deps.picture(p.id), savedAt: modified };
        // The design to save over: the linked one, also when it was too big or refused before (it goes back over its own design).
        const live = link !== undefined && link.remote !== "" ? link : null; // (gone and left were passed over above)
        const send = (d: SaveDesign): Promise<DataResult<SaveAnswer>> => (stillMine() ? api.save(d) : Promise.resolve(elsewhere));
        /** Adds this text as a new design, noted first so a lost answer is found next round; null when the note can't be kept (nothing sent). */
        const add = (name: string, copy: boolean): Promise<DataResult<SaveAnswer>> | null => {
          links.set(p.id, { remote: "", revision: 1, hash, ...asNow(copy), adding: modified.toISOString() });
          return keep() ? send({ ...base, name, id: null, expected: null }) : null;
        };
        let copy = asCopy;
        let clashed = false;
        /** The marks of a copy: the ones it had, or, made now, one the person hasn't been told of. */
        const asNow = (copied: boolean) => (!copied ? {} : clashed ? { copy: true as const, untold: true as const } : { copy: true as const, ...asCopied(before) });
        /** Sends this text over the design as `at` knows it, its hash noted first: kept when no answer comes. Sent without the note when it can't be kept: a save is worth more than what the note saves. */
        const update = (at: Link): Promise<DataResult<SaveAnswer>> => {
          links.set(p.id, { ...at, sent: [...(at.sent ?? []).filter((h) => h !== hash), hash].slice(-SENT_KEPT) });
          keep();
          return send({ ...base, id: at.remote, expected: at.revision });
        };
        let r: DataResult<SaveAnswer> | null = live ? await update(live) : await add(base.name, asCopy);
        if (r?.kind === "ok" && r.value.status === "changed" && live) {
          // Saved over since this browser last saw it. Its text may be this very text: a save whose answer was lost.
          if (!stillMine()) return done(elsewhere);
          const got = await api.get(live.remote);
          if (got.kind !== "ok") return done(got);
          // (or that text as an older build wrote it: the same design once read)
          const theirs = got.value === null ? null : got.value.body;
          const asRead = theirs === null ? null : (deps.asRead?.(theirs) ?? null);
          const theirHash = theirs === null ? null : await deps.hash(theirs);
          if (theirHash !== null && (theirHash === hash || (asRead !== null && (await deps.hash(asRead)) === hash))) {
            links.set(p.id, { remote: live.remote, revision: got.value!.revision, hash, ...asCopied(live) });
            sent++;
            if (!keep()) return storage;
            continue;
          }
          // Or an earlier text of this browser's own, whose answer was lost before the person drew on (L5-1): this one goes
          // over it. Unless another device saves in between, when it is a clash after all.
          if (theirHash !== null && live.sent?.includes(theirHash)) {
            before = { remote: live.remote, revision: got.value!.revision, hash: theirHash, ...asCopied(live) };
            r = await update(before);
          }
          if (r.kind === "ok" && r.value.status === "changed") {
            // Another device saved over it: keep both, this browser's as a separate design.
            copy = true;
            clashed = true;
            r = await add(copyName(name), true);
            if (r?.kind === "ok" && r.value.status === "saved") copies.push(name);
          }
        }
        if (r === null) {
          restore();
          return storage; // the links can't be kept: nothing more is sent
        }
        if (r.kind !== "ok") {
          if (r.kind === "signed-out" || r.reason === "rejected") restore(); // definitely not saved
          if (r.kind === "failed" && r.reason === "rejected") {
            // Refused: this design alone (its name or text, say), or every request (the service not ready for this)?
            if (!stillMine()) return done(elsewhere);
            const probe = await api.space();
            if (probe.kind !== "ok") return done(r);
            links.set(p.id, { remote: live?.remote ?? "", revision: live?.revision ?? 1, hash, skip: "refused", ...asCopied(live) });
            refused.push(name);
            if (!keep()) return storage;
            continue;
          }
          // A big design that ran out of time: the rest still go, unless one of them fails too (#628 item 7).
          if (r.kind === "failed" && r.reason === "offline" && text.length >= SLOW_SAVE_BYTES && slow === null) {
            slow = r;
            continue;
          }
          return done(r); // offline, the service down, an answer not understood: an add stays noted, the rest go next round
        }
        const a = r.value;
        if (a.status === "saved") {
          links.set(p.id, { remote: a.id, revision: a.revision, hash, ...asNow(copy) });
          deps.sent?.(p.id, new Blob([text, base.picture ?? ""]).size);
          sent++;
          if (!keep()) return storage;
        } else if (a.status === "gone") {
          links.set(p.id, { remote: live?.remote ?? "", revision: live?.revision ?? 1, hash, skip: "gone" });
          gone.push(name);
          if (!keep()) return storage;
        } else if (a.status === "too-big") {
          links.set(p.id, { remote: live?.remote ?? "", revision: live?.revision ?? 1, hash, skip: "too-big", ...asCopied(live) });
          tooBig.push(name);
          if (!keep()) return storage;
        } else if (a.status === "full") {
          restore(); // not added; edits to designs already there may still fit
          if (a.why === undefined) full = true;
          else {
            waits = true;
            later = { why: a.why, length: text.length, ...(a.retryAt ? { at: a.retryAt } : {}) };
          }
        } else if (a.status === "off") {
          restore();
          return done({ kind: "off" });
        } else restore(); // "changed" on a brand new design can't happen; left for the next round
      }
      if (slow !== null) return done(slow); // said and tried again later, as any request that couldn't reach the account
      if (waits && later !== null) return done({ kind: "full", sent, later, ...(full ? { own: true as const } : {}) });
      return done(full ? { kind: "full", sent } : { kind: "done", sent, copies, tooBig, ...(arrived.size ? { waiting: true as const } : {}), ...(refused.length ? { refused } : {}), ...(gone.length ? { gone } : {}) });
    });
  }

  /**
   * Brings design `remote` from the account into this browser and gives the project to open: the linked project when
   * it already holds that revision; the linked project put up to date when it hasn't changed here since; otherwise a
   * new project, so a change made here is never overwritten (the old one is then sent as its own design next round).
   */
  async function bring(remote: string): Promise<DataResult<string | null>> {
    return deps.lock(async () => {
      // Not answered yet whether the projects already here are this person's: they are left out until they say so.
      if (!stillMine()) return elsewhere;
      if (firstTime() && !(await leaveAll())) return storage;
      const got = await api.get(remote);
      if (got.kind !== "ok") return got;
      // Someone else signed in meanwhile: this answer is the other person's design, never put here as theirs.
      if (!stillMine()) return elsewhere;
      const d = got.value;
      if (d === null) return { kind: "ok", value: null }; // deleted from the account meanwhile
      const links = readLinks(store, userId);
      const projects = (await deps.local.list()).filter((p) => p.problem === undefined);
      const linked = [...links.entries()].find(([id, l]) => l.remote === remote && l.skip === undefined && projects.some((p) => p.id === id));
      const hash = await deps.hash(d.body);
      let id: string;
      if (linked && linked[1].revision === d.revision) id = linked[0];
      else {
        const here = linked ? await deps.local.text(linked[0]) : null;
        const hashHere = here === null ? null : await deps.hash(here);
        let unchangedHere = linked !== undefined && hashHere !== null && (hashHere === linked[1].hash || hashHere === linked[1].now || (await storedAsLinked(linked[0], linked[1])));
        // Only over the state just compared: another tab may save the project in this very moment (C4-5a).
        const over = unchangedHere ? await deps.local.put(linked![0], d.body, d.name, d.savedAt, projects.find((p) => p.id === linked![0])!.modified) : null;
        unchangedHere = over !== null;
        if (linked && !unchangedHere) links.delete(linked[0]); // changed here too: it goes up as its own design
        const put = over ?? (await deps.local.put(null, d.body, d.name, d.savedAt));
        if (put === null) return storage; // a new project is never refused
        id = put;
        // The hash of the text as kept here (opening may tidy a file's text), so it isn't taken for a change and sent back.
        const kept = await deps.local.text(id);
        links.set(id, { remote, revision: d.revision, hash: kept === null ? hash : await deps.hash(kept), ...(unchangedHere ? asCopied(linked![1]) : {}) });
      }
      return writeLinks(store, userId, links) ? { kind: "ok", value: id } : storage;
    });
  }

  /**
   * True before this person's first sending round in this browser: nothing is sent until they say whether the
   * projects already here are theirs to keep in their account (`firstChoice`).
   */
  function firstTime(): boolean {
    try {
      return store.getItem(LINKS_PREFIX + userId) === null;
    } catch {
      return false; // storage blocked: nothing can be sent anyway (the links can't be kept)
    }
  }

  /**
   * The answer to the first-time question: `keep` sends every project in this browser from now on; otherwise each one
   * here now is left out (never sent until `includeLeft`), and only projects made or opened from now on are kept.
   */
  async function firstChoice(keep: boolean): Promise<boolean> {
    return deps.lock(() => (keep ? Promise.resolve(writeLinks(store, userId, readLinks(store, userId))) : leaveAll()));
  }

  /**
   * The first-time question is being asked about the projects here now: from here on they wait for the answer as ones
   * made while signed out do (`arrivedCount`, `arrivedChoice`), and what the person makes meanwhile is kept in their
   * account. Closed without an answer, nothing made after it was ever kept, unsaid (L5-5). False when it can't be noted:
   * then it stays the first time, and nothing at all is sent.
   */
  async function firstAsked(): Promise<boolean> {
    return deps.lock(async () => {
      if (!stillMine()) return false;
      if (!firstTime()) return true;
      const ids = (await deps.local.list()).map((p) => p.id);
      try {
        store.setItem(ARRIVED_PREFIX + userId, JSON.stringify(ids));
        store.setItem(AWAY_PREFIX + userId, "[]"); // a tab on an older build asks about everything it finds unlinked
      } catch {
        return false;
      }
      return writeLinks(store, userId, readLinks(store, userId)); // last: only now is it no longer the first time
    });
  }

  /** Marks every project in this browser with no link as left out (inside the lock). */
  async function leaveAll(): Promise<boolean> {
    const links = readLinks(store, userId);
    for (const p of await deps.local.list()) {
      if (links.has(p.id)) continue;
      // One that can't be read now is left out too (no hash matches ""), so it isn't sent once it can be read.
      const text = p.problem === undefined ? await deps.local.text(p.id) : null;
      if (text !== null || p.problem !== undefined) links.set(p.id, { remote: "", revision: 1, hash: text === null ? "" : await deps.hash(text), skip: "left" });
    }
    return writeLinks(store, userId, links);
  }

  /** How many projects in this browser are left out of the account. */
  function leftCount(): number {
    let n = 0;
    for (const l of readLinks(store, userId).values()) if (l.skip === "left") n++;
    return n;
  }

  /** Keeps the projects left out in the account after all: the next round sends them. */
  async function includeLeft(): Promise<boolean> {
    return deps.lock(async () => {
      const links = readLinks(store, userId);
      for (const [id, l] of [...links]) if (l.skip === "left") links.delete(id);
      return writeLinks(store, userId, links);
    });
  }

  /**
   * Signing out (or the session ending under the app): notes the projects in this browser now, so one made before this
   * person signs in here again is asked about first (#628 item 5). Their links stay, so nothing is sent twice.
   */
  async function away(): Promise<boolean> {
    // Not inside the lock: a round still running (a slow upload) would hold it, and a project made meanwhile would be
    // noted as here before. That round stops at its next request (`stillMine`), and never removes a note it didn't read.
    if (firstTime()) return true; // never answered the first-time question: asked anyway
    // Noted already (signed out twice with no round between, say): the projects made since are not theirs to keep yet.
    const asked = readIds(store, ARRIVED_PREFIX + userId);
    if (readAway(store, userId) !== null && asked === null) return true;
    // Those asked about and not answered for stay so at the next sign-in, with what is made until then.
    const ids = (await deps.local.list()).map((p) => p.id).filter((id) => asked?.has(id) !== true);
    try {
      store.removeItem(ARRIVED_PREFIX + userId); // first: with the older note alone more is asked about, never less
      store.setItem(AWAY_PREFIX + userId, JSON.stringify(ids));
      return true;
    } catch {
      return false;
    }
  }

  /** How many projects were made in this browser while this person was signed out, waiting for them to say they are theirs. */
  async function arrivedCount(): Promise<number> {
    const away = readAway(store, userId);
    if (away === null) return 0;
    return arrivedOf(await deps.local.list(), readLinks(store, userId), away).size;
  }

  /** The answer about those projects: `keep` sends them from now on; otherwise they are left out as "left" (`includeLeft` later). */
  async function arrivedChoice(keep: boolean): Promise<boolean> {
    return deps.lock(async () => {
      const away = readAway(store, userId);
      if (away === null) return true;
      if (!keep) {
        // Only those made while signed out: a project of theirs from before signing out that wasn't sent yet still goes.
        const links = readLinks(store, userId);
        const listed = await deps.local.list();
        const arrived = arrivedOf(listed, links, away);
        for (const p of listed) {
          if (!arrived.has(p.id)) continue;
          const text = p.problem === undefined ? await deps.local.text(p.id) : null;
          links.set(p.id, { remote: "", revision: 1, hash: text === null ? "" : await deps.hash(text), skip: "left" });
        }
        if (!writeLinks(store, userId, links)) return false;
      }
      return dropAway();
    });
  }

  /**
   * Projects changed here whose designs were deleted from the account (#628 item 2): how many, read from this browser
   * only. A link is marked "gone" only by a save of a change, so each one is a project changed since; one deleted from
   * the account and never changed here keeps its plain link and is never sent (deleting it there was the person's choice).
   */
  function goneHere(): number {
    let n = 0;
    for (const l of readLinks(store, userId).values()) if (l.skip === "gone") n++;
    return n;
  }

  /** Keeps those projects in the account again: each is sent as a new design next round (#628 item 2). */
  async function keepGone(): Promise<boolean> {
    return deps.lock(async () => {
      const links = readLinks(store, userId);
      const again: string[] = [];
      for (const [id, l] of [...links]) {
        if (l.skip !== "gone") continue;
        links.delete(id);
        again.push(id);
      }
      // With no link they would look made while signed out, when that note is waiting: they were here, and theirs.
      const away = readAway(store, userId);
      if (away !== null && again.length) {
        try {
          const asked = readIds(store, ARRIVED_PREFIX + userId);
          if (asked !== null) store.setItem(ARRIVED_PREFIX + userId, JSON.stringify([...asked].filter((id) => !again.includes(id))));
          store.setItem(AWAY_PREFIX + userId, JSON.stringify([...away, ...again]));
        } catch {
          return false;
        }
      }
      return writeLinks(store, userId, links);
    });
  }

  /** The projects kept beside another device's change as "(copy)" that the person hasn't been told of (L5-4): their names. */
  async function copiesUntold(): Promise<string[]> {
    const links = readLinks(store, userId);
    return (await deps.local.list()).filter((p) => links.get(p.id)?.untold).map((p) => p.name);
  }

  /** The person has been told of them. */
  async function copiesTold(): Promise<void> {
    await deps.lock(async () => {
      const links = readLinks(store, userId);
      for (const [id, { untold, ...rest }] of [...links]) if (untold) links.set(id, rest);
      writeLinks(store, userId, links);
    });
  }

  /** The revision of design `remote` this browser last sent or brought in, or null when it isn't linked here. */
  function revisionOf(remote: string): number | null {
    for (const l of readLinks(store, userId).values()) if (l.remote === remote && l.skip === undefined) return l.revision;
    return null;
  }

  /** The design in the account a project in this browser is kept as, if any. */
  function remoteOf(localId: string): string | null {
    const l = readLinks(store, userId).get(localId);
    return l && l.skip === undefined && l.remote !== "" ? l.remote : null;
  }

  return { syncAll, bring, remoteOf, firstTime, firstAsked, firstChoice, leftCount, includeLeft, away, arrivedCount, arrivedChoice, goneHere, keepGone, copiesUntold, copiesTold, revisionOf };
}

export type DesignSync = ReturnType<typeof designSync>;
