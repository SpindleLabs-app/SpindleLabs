// Live design on the page (LV1e; behind ?live, which ?all turns on; the server also keeps it to its testers list).
// Loaded with the account code only when the switch is on, so a person working alone never loads or sees any of it.
// The way in is File > "Design live with others…" (live-share.ts's panel); a join link (`?live#live=<token>`) joins at
// once when signed in, or opens the sign-in dialog first and joins on the way back (the token waits in the tab's
// storage, live-switch.ts). The people row (live-people.ts) floats at the top of the 3D view only during a session.
// The session's requests and rules are live-session.ts's; the design itself (sending and following steps) is the
// Design hook's (LV1d), passed in as `design`.

import { type AuthClient, liveApi } from "@fission/account";
import { LiveLink, realtimeSocket } from "@fission/live";
import { livePanel, livePeople } from "@fission/ui";
import { showNotice, hideNotice } from "./app-notice.ts";
import { type DesignLive, LiveSession } from "./live-session.ts";
import { forgetToken, joinAddress, keepToken, pageLiveSwitch, withoutToken } from "./live-switch.ts";
import "./styles/live.css";

export interface LiveHost {
  /** The open design's name, or null when there is no design yet. */
  designName(): string | null;
  /** The kernel release this page runs (presence shows it; a different one can only watch). */
  kernel(): string;
  /** The Design hook (LV1d live-design.ts); absent until it lands, when a session shows people but no steps. */
  design?: DesignLive<LiveLink>;
}

export const SIGN_IN_TO_START = "Sign in to design live with others. The people you invite sign in too.";
export const SIGN_IN_TO_JOIN = "You were invited to design live. Sign in with Google to join; your own designs stay as they are.";
export const NOTHING_YET = "There's nothing to share yet. Make something first, then start a live session.";

/** Starts live design on this page; gives what File > "Design live with others…" runs. Null when the switch is off. */
export function startLive(client: AuthClient, service: { url: string; anonKey: string }, host: LiveHost, signInWords: (words: string) => void) {
  const switched = pageLiveSwitch();
  if (!switched.on) return null;
  const tab = switched.tab;
  // The token goes from the address into the tab's storage at once, so it isn't left on screen or in the history.
  const clean = withoutToken(location.href);
  if (clean) history.replaceState(history.state, "", clean);
  const calls = liveApi(client);
  const socket = () =>
    realtimeSocket({
      url: service.url,
      anonKey: service.anonKey,
      accessToken: async () => {
        const t = await client.accessToken();
        return t.kind === "ok" ? t.token : null;
      },
    });
  const session = new LiveSession<LiveLink>({
    calls,
    connect: (o) => new LiveLink({ ...o, kernel: host.kernel(), socket: socket(), calls }),
    design: host.design,
    keep: (token) => (token ? keepToken(tab, token) : forgetToken(tab)),
    address: (token) => joinAddress(location.origin + location.pathname, token),
    later: (ms, run) => {
      const t = setTimeout(run, ms);
      return () => clearTimeout(t);
    },
  });
  const panel = livePanel(document, {
    start: () => void begin(),
    stop: () => void session.stop(),
    leave: () => void session.leave(),
    remove: (id) => void session.remove(id),
    copy: async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
    closed: () => session.clearWords(),
  });
  const people = livePeople(document, { open: () => panel.show(), reload: () => location.reload() });
  (document.getElementById("viewport") ?? document.body).append(people.element);

  let wasOn = false;
  session.onChange((v) => {
    panel.render(v);
    people.render(v);
    // Out of a session with something to say (it ended, or a link couldn't be joined) and the panel closed: the
    // page's notice says it, with one button.
    if (v.phase === "off" && v.words && !panel.open) {
      showNotice("live", v.words, { label: "OK", title: "Hide this message", press: () => (hideNotice("live"), session.clearWords()) });
    }
    if (v.phase === "on") hideNotice("live");
    wasOn = v.phase === "on";
  });

  async function begin() {
    if (client.state().kind !== "signed-in") return signInWords(SIGN_IN_TO_START);
    const name = host.designName();
    if (name === null) return panel.render({ ...session.view(), words: NOTHING_YET });
    await session.start(name);
  }

  // A link opened, a reload, or back from signing in: join (the starter's own token rejoins as the starter).
  if (switched.token) {
    if (client.state().kind === "signed-in") void session.join(switched.token);
    else if (switched.fresh) signInWords(SIGN_IN_TO_JOIN);
    // Signed out on a reload with a remembered token: the sign-in dialog isn't pushed again; signing in joins.
  }

  return {
    /** File > "Design live with others…": the panel, or Sign in when signed out. */
    show(): void {
      if (client.state().kind !== "signed-in" && session.view().phase === "off") return signInWords(SIGN_IN_TO_START);
      panel.show();
    },
    /** Signed in meanwhile (another tab, or the dialog): join a link that was waiting. */
    signedIn(): void {
      const t = pageLiveSwitch().token;
      if (t && session.view().phase === "off") void session.join(t);
    },
    get on(): boolean {
      return wasOn;
    },
  };
}

export type Live = NonNullable<ReturnType<typeof startLive>>;
