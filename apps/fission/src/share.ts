// Sharing links in the app (community C2c, C2d). OFF unless the address has `?share` (a link carries it: `?share=<id>`),
// until the lawyer has checked the sharing terms. Loaded with the account code only. Making a link needs a signed-in
// account; opening one needs none, and never changes the link or says who shared it. Nothing here is ever needed for CAD
// or saving.

import { type AuthClient, FAILURE_WORDS, LIKE_WORDS, likesApi, sharesApi } from "@fission/account";
import { type LikeParts, type LikeState, SHARE_REFUSALS, shareDialog, sharedProblem, type SharedTrouble, sharedView, type ShareDialog, type ShareParts } from "@fission/ui";
import { textForShare } from "./share-text.ts";

/** What the shell lends the sharing code (main.ts). */
export interface ShareHost {
  /** The open design's name and file text, or null when there is nothing to share yet. */
  current(): { name: string; text: string } | null;
  /** The same, once everything pressed before is in it (the design may still be working out an OK). */
  landed?(): Promise<{ name: string; text: string } | null>;
  /** A small picture of what is on screen as a data: address, or null. */
  picture(): string | null;
  /** Opens file text as a new project in this browser (replacing the open one, which is kept); throws when it can't be read. */
  openText(text: string, name: string): Promise<void>;
  /** A new, empty design in place of the open one (which is kept), as File > New does. */
  startNew(): Promise<void>;
}

/** Opens the sign-in box: `title` says what for, `words` what the person should know about it first. */
export type AskSignIn = (words: string, title?: string) => void;

export { SHARE_SWITCH } from "./share-switch.ts";
import { SHARE_SWITCH } from "./share-switch.ts";

/** The address of a link on the page `base` (origin and path). */
export const linkAddress = (base: string, id: string) => `${base}?${SHARE_SWITCH}=${id}`;

type Failed = { kind: "failed"; reason: keyof typeof FAILURE_WORDS } | { kind: "signed-out" };
const words = (r: Failed) => (r.kind === "signed-out" ? "You're signed out. Sign in again to share." : FAILURE_WORDS[r.reason]);

/**
 * The like button's requests for link `id` (community C7b): the count for anyone, the person's own like when signed in.
 * A service without the likes functions yet (a 404: the owner applies the migration) or with sharing off leaves the row out.
 */
export function likeParts(client: Pick<AuthClient, "asPerson" | "asAnyone" | "state">, id: string): LikeParts {
  const api = likesApi(client);
  const failed = (r: Failed) => (r.kind === "signed-out" ? "You're signed out. Sign in again to like it." : FAILURE_WORDS[r.reason]);
  async function read(): Promise<LikeState | null> {
    const count = await api.count(id);
    if (count.kind !== "ok" || count.value === null) return null;
    if (client.state().kind !== "signed-in") return { count: count.value, mine: null };
    const mine = await api.mine(id);
    return { count: count.value, mine: mine.kind === "ok" ? mine.value : mine.kind === "signed-out" ? null : false };
  }
  return {
    read,
    async set(like) {
      if (like) {
        const r = await api.like(id);
        if (r.kind !== "ok") throw new Error(failed(r));
        if (r.value !== "liked" && r.value !== "already") throw new Error(LIKE_WORDS[r.value]);
      } else {
        const r = await api.unlike(id);
        if (r.kind !== "ok") throw new Error(failed(r));
        if (r.value === "daily") throw new Error(LIKE_WORDS["daily-unlike"]);
      }
      // The count again from the service, so it is the database's (other people may have liked it meanwhile).
      const now = await read();
      if (!now) throw new Error(LIKE_WORDS.off);
      return now;
    },
  };
}

/** Said when a dialog opened for one person is used after another signed in (in another tab). */
export const PERSON_CHANGED = "someone else is signed in here now. Close this and open it again.";

export function startShares(client: AuthClient, host: ShareHost, signIn: AskSignIn) {
  const api = sharesApi(client);
  const base = () => location.origin + location.pathname;
  const person = () => {
    const s = client.state();
    return s.kind === "signed-in" ? s.user.id : null;
  };
  /** Who the Share dialog was opened for. */
  let openedFor: string | null = null;
  let dialog: ShareDialog | null = null;
  const parts: ShareParts = {
      name: () => host.current()?.name ?? "",
      make: async () => {
        const now = await (host.landed?.() ?? host.current());
        if (!now) throw new Error("there is nothing to share yet. Make something first.");
        // Nothing personal leaves the browser in a shared copy (the open format's share export, see share-text.ts).
        const text = await textForShare(now.text);
        if (person() !== openedFor) throw new Error(PERSON_CHANGED);
        const r = await api.share(now.name, text, host.picture());
        if (r.kind !== "ok") throw new Error(words(r));
        if (r.value.status !== "shared") throw new Error(SHARE_REFUSALS[r.value.status]);
        return linkAddress(base(), r.value.id);
      },
      list: async () => {
        const r = await api.list();
        if (r.kind !== "ok") throw new Error(words(r));
        return r.value.map((x) => ({ id: x.id, name: x.name, picture: x.picture, createdAt: x.createdAt, removedAt: x.removedAt }));
      },
      addressOf: (id) => linkAddress(base(), id),
      turnOff: async (id) => {
        const r = await api.unshare(id);
        if (r.kind !== "ok") throw new Error(words(r));
      },
      copy: async (text) => {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          return false;
        }
      },
  };
  const dialogFor = () => (dialog ??= shareDialog(document, parts));
  let linksDialog: ShareDialog | null = null;
  const linksFor = () => (linksDialog ??= shareDialog(document, parts, { linksOnly: true }));

  /** Takes the link out of the address, keeping the switch on. */
  function cleanAddress() {
    const url = new URL(location.href);
    if (url.searchParams.get(SHARE_SWITCH)) {
      url.searchParams.set(SHARE_SWITCH, "");
      history.replaceState(history.state, "", url.href);
    }
  }

  return {
    /** File > Share a link…: the dialog, or Sign in when signed out. */
    show(): void {
      openedFor = person();
      if (openedFor !== null) void dialogFor().show();
      else signIn("People opening the link don't need an account.", "Sign in to share this design");
    },
    /** Account dialog > My links: just the list of links that are on, or Sign in when signed out. */
    links(): void {
      if (client.state().kind === "signed-in") void linksFor().show();
      else signIn("", "Sign in to see your links");
    },
    /** Another person, or nobody, is signed in here now: what these dialogs show was the last one's. */
    close(): void {
      dialog?.close();
      linksDialog?.close();
    },
    /** A link opened: its frozen copy with Open my own copy and Report, or why there is none and what to do about it. */
    async openLink(id: string): Promise<void> {
      const why = await tryLink(id);
      if (why !== true) this.linkTrouble(why, () => tryLink(id));
    },
    /** Says why a link can't be opened; the address keeps it until the person closes that, so a reload asks again. */
    linkTrouble(why: SharedTrouble, again: () => Promise<true | SharedTrouble> = async () => "gone"): void {
      let shown = false;
      const box = sharedProblem(document, why, {
        again: async () => {
          const r = await again();
          shown = r === true;
          return r;
        },
        startNew: () => host.startNew(),
        closed: () => {
          if (!shown) cleanAddress();
          box.element.remove();
        },
      });
      void box.show();
    },
  };

  /** Shows link `id`'s design: true once it is on screen, else why it can't be. */
  async function tryLink(id: string): Promise<true | SharedTrouble> {
    const r = await api.open(id);
    if (r.kind !== "ok") return r.kind === "failed" && r.reason === "offline" ? "offline" : "trouble";
    if (r.value === null) return "gone";
    const copy = r.value;
    const view = sharedView(
      document,
      { name: copy.name, picture: copy.picture, createdAt: copy.createdAt },
      {
        openCopy: async () => {
          try {
            await host.openText(copy.body, copy.name);
          } catch (e) {
            throw new Error(`this shared file couldn't be opened (${e instanceof Error ? e.message : String(e)}). Nothing was changed.`);
          }
        },
        report: async (kind, reason) => {
          const rr = await api.report(id, kind as never, reason);
          if (rr.kind !== "ok") throw new Error(words(rr));
          return rr.value;
        },
        closed: () => {
          cleanAddress();
          view.element.remove();
        },
        like: likeParts(client, id),
      },
    );
    void view.show();
    return true;
  }
}

export type Shares = ReturnType<typeof startShares>;
