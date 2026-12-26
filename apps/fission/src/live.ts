// Live design on the page (LV1e; behind ?live, which ?all turns on; the server also keeps it to its testers list).
// Loaded with the account code only when the switch is on, so a person working alone never loads or sees any of it.
// The way in is File > "Design live with others…" (live-share.ts's panel); a join link (`?live#live=<token>`) asks
// "Join or Not now" when signed in, or opens the sign-in dialog first and asks on the way back (the invite waits in the
// tab's storage, live-switch.ts). The address alone never joins anyone (security hunt 2026-12-11 C1/D5); only the
// session this tab joined or started rejoins by itself after a reload. The people row (live-people.ts) floats at the top of the 3D view only during a session.
// The session's requests and rules are live-session.ts's; the design itself (sending and following steps) is the
// Design hook's (live-design.ts, LV1d2), made from the shell's parts (`shell`) the first time a session needs it. Another
// design opened during a session asks first (`leaveFirst`): leave (or stop) and open, or stay.

import { type AuthClient, liveApi } from "@fission/account";
import { LiveLink, type LiveShell, realtimeSocket } from "@fission/live";
import type { AskSignIn } from "./share.ts";
import { livePanel, livePenControls, livePeople, type PrivacySignals } from "@fission/ui";
import { showNotice, hideNotice } from "./app-notice.ts";
import { leaveFirst, leaveQuestion, liveDesign, reportsAllowed, reportSender, TAKEN_BACK_MS, TAKEN_BACK_WORDS } from "./live-design.ts";
import { type DesignLive, LiveSession } from "./live-session.ts";
import { livePointers, type PointerView } from "./live-pointers.ts";
import { arrival, forgetInvite, forgetToken, joinAddress, keepInvite, keepToken, keptInvite, keptTokenFor, liveTabId, pageLiveSwitch, takeEarlyLink, tokenIn, withEarlyLink, withoutToken } from "./live-switch.ts";
import "./styles/live.css";

/** When this browser sent its live design reports (LV7 C5: a few a day at most). */
const LIVE_REPORTS_KEY = "spindle.live.reports";

declare const __TEST_HOOKS__: boolean;

export interface LiveHost {
  /** The open design's name, or null when there is no design yet. */
  designName(): string | null;
  /** The kernel release this page runs (presence shows it; a different one can only watch). */
  kernel(): string;
  /** Settles once the kernel has said its release (`kernel()` is right from then on); live starts after it. */
  ready?: Promise<unknown>;
  /** The shell's parts live design works on (main.ts); read the first time a session holds or follows. */
  shell?: () => LiveShell;
  /**
   * Where a fingerprint that differed between two computers goes, quietly (the bug-report service, as Report a bug),
   * at most once per session and outcome, and only while `allowed` (the person's anonymous counts setting is on).
   */
  reports?: { send(payload: { title: string; body: string; design: null }): Promise<unknown>; endpoint(): string; setting(): unknown; facts(): { app: string; browser: string } };
  /** A Design hook of its own in place of the one made from `shell` (tests). Neither: a session shows people but no steps. */
  design?: DesignLive<LiveLink>;
  /** The 3D view, for everyone's pointers and "look here" (LV1f live-pointers.ts); absent, a session has neither. */
  view?: PointerView;
}

export const SIGN_IN_TO_START = ["The people you invite sign in too.", "Sign in to design live"] as const;
export const SIGN_IN_TO_JOIN = ["You were invited to design live. Sign in with Google to join; your own designs stay as they are.", "Sign in to join"] as const;
export const ALREADY_IN = "You're already in a live session. Leave it first, then open the new link again.";
export const INVITED = "You were invited to design live with someone. Join their session? They will see your name and sign-in email. Your own designs stay as they are.";
export const NOTHING_YET = "There's nothing to share yet. Make something first, then start a live session.";

/** Starts live design on this page; gives what File > "Design live with others…" runs. Null when the switch is off. */
export function startLive(client: AuthClient, service: { url: string; anonKey: string }, host: LiveHost, signIn: AskSignIn) {
  // A link opened in this tab while live waited for the kernel is asked about now, like one the page opened with (LV2c).
  const switched = withEarlyLink(pageLiveSwitch(), takeEarlyLink());
  if (!switched.on) return null;
  const tab = switched.tab;
  // The token goes from the address into the tab's storage at once, so it isn't left on screen or in the history.
  const clean = withoutToken(location.href);
  if (clean) history.replaceState(history.state, "", clean);
  // One page per person in a session: this tab's id goes with every call that changes something, and the server lets
  // only the newest page of a person in (Ben's two-account check, 12 Dec 2026).
  const calls = liveApi(client, { tab: liveTabId(tab, () => crypto.randomUUID()) });
  const shell = host.shell;
  const reports = host.reports;
  const reportLog = {
    get: () => localStorage.getItem(LIVE_REPORTS_KEY),
    set: (text: string) => localStorage.setItem(LIVE_REPORTS_KEY, text),
  };
  const report = reports ? reportSender((p) => reports.send(p), () => reportsAllowed(reports.endpoint(), reports.setting(), navigator as PrivacySignals, window as unknown as { doNotTrack?: unknown }), () => reports.facts(), reportLog) : null;
  const design: DesignLive<LiveLink> | undefined =
    host.design ??
    (shell
      ? liveDesign(shell, {
          onWaiting: (words) => (words === null ? hideNotice("live-waiting") : showNotice("live-waiting", words, { label: "OK", title: "Hide this message", press: () => hideNotice("live-waiting") })),
          onRefused: (words) => showNotice("live", words, { label: "OK", title: "Hide this message", press: () => hideNotice("live") }),
          // A change made here without the pen was put back at once: said for a moment, then gone by itself.
          onTakenBack: () => {
            showNotice("live-pen", TAKEN_BACK_WORDS, { label: "OK", title: "Hide this message", press: () => hideNotice("live-pen") });
            clearTimeout(penHint);
            penHint = setTimeout(() => hideNotice("live-pen"), TAKEN_BACK_MS);
          },
          onReport: (r) => void report?.(r),
        })
      : undefined);
  let penHint: ReturnType<typeof setTimeout> | undefined;
  const socket = () =>
    realtimeSocket({
      url: service.url,
      anonKey: service.anonKey,
      accessToken: async () => {
        const t = await client.accessToken();
        return t.kind === "ok" ? t.token : null;
      },
    });
  /** The signed-in account's id, or null. */
  const userId = (): string | null => {
    const st = client.state();
    return st.kind === "signed-in" ? st.user.id : null;
  };
  /** Whose session this tab is in (LV7 C1): another account signing in here takes this tab out of it. */
  let sessionUser: string | null = null;
  const pointers = host.view ? livePointers(document, host.view) : null;
  /** How far the pen's clock was moved on (browser tests only, below). */
  let skipped = 0;
  const session = new LiveSession<LiveLink>({
    calls,
    connect: (o) => {
      const link = new LiveLink({ ...o, kernel: host.kernel(), socket: socket(), calls });
      pointers?.attach(link, o);
      return link;
    },
    design,
    keep: (token) => {
      if (token === null) {
        sessionUser = null;
        return forgetToken(tab);
      }
      sessionUser = userId();
      if (sessionUser !== null) keepToken(tab, token, sessionUser);
    },
    address: (token) => joinAddress(location.origin + location.pathname, token),
    later: (ms, run) => {
      const t = setTimeout(run, ms);
      return () => clearTimeout(t);
    },
    // The pen's own clock (LV2a): this browser's time, never the server's, for how long the holder has been quiet.
    clock: {
      now: () => performance.now() + skipped,
      later: (ms, run) => {
        const t = setTimeout(run, ms);
        return () => clearTimeout(t);
      },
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
  if (pointers) (people.element.append(pointers.showButton), people.element.after(pointers.chip));
  // The pen (LV2a): its button in the row before the Show eye, its chip right under the row (the look chip below it).
  const pen = livePenControls(document, { tap: (t) => void session.pen(t) });
  people.element.insertBefore(pen.button, pointers?.showButton ?? null);
  people.element.after(pen.chip);

  // Browser tests only (?test-hooks, never in the live build): move the pen's clock on, as if that long had passed
  // (e2e/live-pen.mjs: a minute of quiet, a holder gone for 15 s).
  if (__TEST_HOOKS__ && new URLSearchParams(location.search).has("test-hooks")) {
    Object.assign(window, {
      fissionLiveTest: {
        skip: (ms: number) => {
          skipped += ms;
          session.recheck();
        },
      },
    });
  }

  let wasOn = false;
  session.onChange((v) => {
    panel.render(v);
    people.render(v);
    pen.render(v);
    pointers?.render(v);
    // Out of a session with something to say (it ended, or a link couldn't be joined) and the panel closed: the
    // page's notice says it, with one button.
    if (v.phase === "off" && v.words && !panel.open) {
      showNotice("live", v.words, { label: "OK", title: "Hide this message", press: () => (hideNotice("live"), session.clearWords()) });
    }
    if (v.phase === "on") hideNotice("live");
    wasOn = v.phase === "on";
  });

  async function begin() {
    if (client.state().kind !== "signed-in") return signIn(...SIGN_IN_TO_START);
    const name = host.designName();
    if (name === null) return panel.render({ ...session.view(), words: NOTHING_YET });
    await session.start(name);
  }

  /**
   * Asks about the invite `token`: Join makes it this tab's session and joins; Not now forgets it (and rejoins the session
   * this tab was in, if any). Taken away by another notice: still waiting, asked again on the next load or sign-in.
   */
  function ask(token: string) {
    showNotice(
      "live-invite",
      INVITED,
      {
        label: "Join",
        title: "Join this live session",
        press: () => {
          hideNotice("live-invite");
          if (keptInvite(tab) === token) forgetInvite(tab);
          if (session.view().phase !== "off") return showNotice("live", ALREADY_IN, { label: "OK", title: "Hide this message", press: () => hideNotice("live") });
          void session.join(token);
        },
      },
      {
        label: "Not now",
        title: "Don't join",
        press: () => {
          hideNotice("live-invite");
          if (keptInvite(tab) === token) forgetInvite(tab);
          const mine = keptTokenFor(tab, userId());
          if (mine && session.view().phase === "off") void session.join(mine);
        },
      },
    );
  }

  // A link opened, a reload, or back from signing in. An invite is asked about; the tab's own session is rejoined (the
  // starter's own token rejoins as the starter).
  // Only this account's own kept token rejoins by itself (LV7 C1).
  const mine = keptTokenFor(tab, userId());
  const first = arrival({ ...switched, token: mine }, client.state().kind === "signed-in");
  if (first === "ask") ask(switched.invite!);
  else if (first === "sign-in") signIn(...SIGN_IN_TO_JOIN);
  else if (first === "join") void session.join(mine!);
  // Signed out on a reload with a remembered token or invite: the sign-in dialog isn't pushed again; signing in decides.

  // A link opened in a tab already on this page only changes the fragment (no reload): asked the same way. Read from
  // the event, since the shell may already have put the workspace's name back in the fragment.
  addEventListener("hashchange", (e) => {
    const token = tokenIn(new URL(e.newURL).hash);
    if (token === null) return;
    const clean = withoutToken(location.href);
    if (clean) history.replaceState(history.state, "", clean);
    if (session.view().phase !== "off") {
      showNotice("live", ALREADY_IN, { label: "OK", title: "Hide this message", press: () => hideNotice("live") });
      return;
    }
    keepInvite(tab, token);
    if (client.state().kind === "signed-in") ask(token);
    else signIn(...SIGN_IN_TO_JOIN);
  });

  return {
    /** File > "Design live with others…": the panel, or Sign in when signed out. */
    show(): void {
      if (client.state().kind !== "signed-in" && session.view().phase === "off") return signIn(...SIGN_IN_TO_START);
      panel.show();
    },
    /** Signed in meanwhile (another tab, or the dialog): ask about a link that was waiting, or rejoin this tab's session. */
    signedIn(): void {
      // Another account signed in under a session (a shared computer, LV7 C1): out of it, as on signing out.
      if (session.view().phase !== "off" && sessionUser !== null && userId() !== sessionUser) return session.signedOut();
      if (session.view().phase !== "off") return;
      const mine = keptTokenFor(tab, userId());
      const next = arrival({ token: mine, invite: keptInvite(tab), fresh: false }, true);
      if (next === "ask") ask(keptInvite(tab)!);
      else if (next === "join") void session.join(mine!);
    },
    /** Signed out (here, in another tab, or the session lost): out of the session, saying so. */
    signedOut(): void {
      session.signedOut();
    },
    get on(): boolean {
      return wasOn;
    },
    /**
     * Before another design takes the shared one's place (File > Open, New, Projects, My designs, a tab, a shared copy):
     * out of a session, true at once; in one, asks in the page's notice to leave (or stop, for the starter) and open, or
     * stay. True once out; false on Stay, a refused leave (said on the panel's words), or the question taken away.
     */
    leaveFirst(): Promise<boolean> {
      return leaveFirst(
        leaveQuestion(session.view()),
        (q) =>
          new Promise<boolean>((answer) =>
            showNotice("live-leave", q.words, { label: q.yes, title: q.yesTitle, press: () => (hideNotice("live-leave"), answer(true)) }, { label: q.no, title: q.noTitle, press: () => (hideNotice("live-leave"), answer(false)) }, () => answer(false)),
          ),
        async () => {
          if (session.view().role === "owner") await session.stop();
          else await session.leave();
          const words = session.view().words;
          if (session.view().phase !== "off" && words) showNotice("live", words, { label: "OK", title: "Hide this message", press: () => hideNotice("live") });
        },
        () => session.view().phase === "off",
      );
    },
  };
}

export type Live = NonNullable<ReturnType<typeof startLive>>;
