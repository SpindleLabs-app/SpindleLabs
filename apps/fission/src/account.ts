// Optional accounts in the app: a Sign in button on the top bar and an
// Account dialog. Loaded only when accounts.config.mjs turns accounts on.
// Nothing here is ever needed for CAD, slicing or saving: with no account,
// no network or a broken service, the app works exactly as before.
// The service is contacted only when the person signs in, returns from
// signing in, or uses their session; a visit with no account sends nothing.

import { accountData, type AccountData, authClient, type AuthClient, checkConfig, type DataResult, FAILURE_WORDS, type FoundingOffer, PASS_KEY, PASS_PLANS, type PassKey, type Plan, SESSION_KEY, type SmallStore, type SyncReport } from "@fission/account";
import { type AccountVersions, dialogButton, dialogShell, type IconName, iconSvg, withIcon } from "@fission/ui";
import { displayNameRow } from "./display-name.ts";
import { hideNotice, showNotice } from "./app-notice.ts";
import { type Designs, type DesignsHost, reportWords, SIGNED_OUT_WORDS, startDesigns } from "./my-designs.ts";
import { brokenLink, pageShareSwitch } from "./share-switch.ts";
import { startLibrary } from "./library.ts";
import { pageFriendsSwitch } from "./friends-switch.ts";
import { type FriendsDialog, friendsDialog } from "./friends.ts";
import { offersShown, pagePaymentsSwitch } from "./payments-switch.ts";
import { keepLooking, locksApply, type PlanLocks, planLocks } from "./plan-pass.ts";
import { FOUNDER_AFTER_PRO, FOUNDER_DELETE_WORDS, FOUNDER_WORDS, foundingWords, whyNotSold } from "./founding.ts";
import { type AskSignIn, type ShareHost, startShares } from "./share.ts";
import type { LiveHost } from "./live.ts";
import { liveStarted, pageLiveSwitch } from "./live-switch.ts";
import { type Settings, type SettingsHost, startSettings } from "./settings-sync.ts";
import { startPrintLogSync } from "./print-log-sync.ts";
import { type PreviewGate, previewGate, PREVIEW_SIGN_IN_WORDS } from "./preview-gate.ts";
import { wantsAdmin } from "./admin-numbers.ts";
import { previews } from "@fission/core";
import "./styles/account.css";
import "./styles/founding.css";

/** What signing in gives, in the sign-in box's fold. Each line must be true in the build that ships it. */
export const SIGN_IN_GIVES = [
  "My designs: your designs kept in your account, to open on any device you sign in on. You can turn this off.",
  "Your settings (the theme, units and slicer presets) the same on every device you sign in on. You can turn this off.",
  "News of new features first, if you choose to get emails. You're asked in your account, and the box starts unticked.",
];

/** Under every sign-in box's words, whatever it was opened for. */
export const NO_ACCOUNT_NEEDED = "Everything else works without an account, and your designs stay on this device either way.";
/** The same for Sign in pressed by itself. */
export const ACCOUNT_OPTIONAL = "Optional: SpindleLabs works fully without an account, and your designs stay on this device either way.";
/** The sign-in box My designs opens. */
export const DESIGNS_SIGN_IN = { title: "Sign in to see your designs", words: "Your designs are kept in your account, to open on any device you sign in on." };

/**
 * Payments are in Stripe's TEST MODE: no real money is taken, and the dialog says so. The offers
 * show only with ?payments (payments-switch.ts), so nobody but a tester meets a test payment.
 * Live payments wait for the lawyer's review and the hosting move (the billing function
 * refuses a live key too). What Pro opens is locked only while it can be bought (plan-pass.ts).
 */
export const PAYMENTS_TEST_MODE = true;

/** The plan's line for someone not paying, while there is nothing to pay for. */
const FREE_PLAN_WORDS = "You're on the free plan. There's nothing to pay for.";

/** The words for each Pro price: flat, with no discount for a first year or for staying (the prices are set in Stripe; these must match them). */
export const PRO_PRICES = {
  monthly: "US$9 a month",
  yearly: "US$90 a year",
};

/** What Pro opens today. Each line must be true in the build that ships it. */
export const PRO_GIVES = "Pro opens all of TestLab: several loads and load cases, the Fine mesh, Check the mesh, heat, reading any spot, and every material. Its AI allowance is on its way.";

/** The Supporter price's words (set in Stripe as A$5 a month; this must match it). Supporter unlocks nothing. */
export const SUPPORTER_PRICE = "A$5 a month";

/** Signed out (here, in another tab, or the session lost): out of any live design session. Set once live design loads. */
let liveSignedOut: (() => void) | null = null;

/** This browser's localStorage, or null where it is blocked. */
function localStorageOrNull(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function browserStore(): SmallStore {
  try {
    return window.localStorage;
  } catch {
    // Storage blocked: every call fails, which the account code treats as "can't keep a sign-in".
    const no = () => {
      throw new Error("storage unavailable");
    };
    return { getItem: no, setItem: no, removeItem: no };
  }
}

/** What the shell can ask of the account code once it has started (main.ts). */
export interface AccountHooks {
  /** A project was just kept in this browser: send it to My designs a few seconds later (a big design less often, unless the person `pressed` Save). */
  saved(pressed?: boolean): void;
  /** File > My designs…: the list, or Sign in when signed out. */
  showDesigns(): void;
  /** File > Earlier versions…: the account's versions of kept project `localId`, or null when it has none to list. */
  versionsOf(localId: string): Promise<AccountVersions | null>;
  /** The file text of the account's version of `localId` saved `at`; throws the words to say when it can't. */
  versionText(localId: string, at: Date): Promise<string>;
  /** File > Share a link… (only with the ?share switch on): the sharing dialog, or Sign in when signed out. */
  share(): void;
  /** File > Publish to the library… (only with the ?share switch on): the Publish dialog, or Sign in when signed out. */
  publish(): void;
  /** File > Design live with others… (only with the ?live switch on): the live panel, or Sign in when signed out. */
  live(): void;
  /** Before another design takes the open one's place: true at once out of a live session; in one, asks to leave first (live.ts `leaveFirst`). */
  leaveLiveFirst(): Promise<boolean>;
}

export async function startAccounts(service: { url: string; anonKey: string; passKeys?: readonly PassKey[] }, host?: DesignsHost, settingsHost?: SettingsHost, shareHost?: ShareHost, liveHost?: LiveHost): Promise<AccountHooks | undefined> {
  const redirectTo = location.origin + location.pathname;
  const checked = checkConfig({ ...service, redirectTo });
  if (!checked.ok) return; // a build with broken settings simply has no sign-in
  /** The session ended under the app; said once the account button exists (a renewal refused while still starting). */
  let lost = false;
  let say: (() => void) | null = null;
  const client = authClient({
    config: checked.config,
    fetch: (input, init) => fetch(input, init),
    store: browserStore(),
    now: () => Date.now(),
    random: (bytes) => void crypto.getRandomValues(bytes as Uint8Array<ArrayBuffer>),
    // Whichever request found it (designs, settings, sharing): the button stops showing the name, and the page says so.
    sessionLost: (user) => {
      lost = true;
      signedOutHere(user, false);
      say?.();
    },
  });
  const store = browserStore();
  // The paid extras: open for someone whose plan has them, locked for others while there is a plan to buy (plan-pass.ts).
  const keys = service.passKeys ?? [];
  const applies = locksApply(offersShown(PAYMENTS_TEST_MODE, pagePaymentsSwitch()), keys, previews());
  const showPlan = () => ui.open(client.state().kind === "signed-in" ? "" : "Pro comes with an account. Sign in to see what it costs.");
  const plan = planLocks({ client, store, keys, now: () => Date.now(), locks: applies, show: showPlan });
  const data = accountData(client, store);
  // Read by sessionLost above, which is only called from a request, and the first one is made after this line.
  const designs: Designs | null = host ? startDesigns(client, host, store, (r) => notKept(r)) : null;
  /** Changes the account couldn't take are said at the foot of the page too, once until a round takes everything. */
  let saidNotKept = false;
  function notKept(r: SyncReport): void {
    if (r.kind === "done" || r.kind === "off") {
      saidNotKept = false;
      hideNotice("not-kept");
    }
    if (r.kind !== "full" || saidNotKept) return;
    saidNotKept = true;
    showNotice("not-kept", reportWords(r), { label: "My designs", title: "Open the designs kept in your account", press: () => (hideNotice("not-kept"), void designs?.show()) }, { label: "OK", title: "Close this message", press: () => hideNotice("not-kept") });
  }
  const settings = settingsHost ? startSettings(client, store, settingsHost) : null;
  // The print log kept in the account (account features 5): the log itself works without an account (src/print-log.ts).
  const printLog = startPrintLogSync(client, store, localStorageOrNull());
  /** Closes the dialogs that show one person's things (My designs, sharing, the library, Friends). */
  const closeTheirs = () => {
    designs?.close();
    links.close?.();
    ui.closeFriends();
  };
  /**
   * `user` is signed out here: by the button, by the service ending the session, or with their account `deleted`. The
   * one place for it, so whoever signs in next in this browser starts with nothing of theirs, however they went.
   */
  function signedOutHere(user: string, deleted: boolean): void {
    data.forgetEmailChoice();
    plan.forget();
    settings?.forget(user, deleted);
    printLog.forget(user, deleted);
    if (deleted) designs?.forget(user);
    else void designs?.away(user); // projects made from now on are asked about at the next sign-in (#628 item 5)
    liveSignedOut?.();
    closeTheirs();
  }
  const links = { show: null as (() => void) | null, library: null as (() => void) | null, close: null as (() => void) | null, preview: null as PreviewGate | null }; // My links and My library, once sharing is on (below)
  const ui = accountUi(client, data, designs, settings, links, signedOutHere, plan);
  say = () => {
    ui.render();
    showNotice("signed-out", SIGNED_OUT_WORDS, { label: "Sign in", title: "Open the sign-in dialog", press: () => (hideNotice("signed-out"), ui.open()) });
  };
  if (lost) say();
  // Sharing links (community C2): only with ?share in the address, until the legal check.
  const switched = pageShareSwitch();
  const shares = shareHost && switched.on ? startShares(client, shareHost, ui.askSignIn) : null;
  if (shares) links.show = () => shares.links();
  // The public library (community C3c): behind the same switch.
  const library = shareHost && switched.on ? startLibrary(client, shareHost, ui.askSignIn) : null;
  if (library) links.library = () => library.mine();
  links.close = () => {
    shares?.close();
    library?.close();
  };
  // Back from the sign-in page: finish, and take the code out of the address straight away.
  const back = await client.finishSignIn(location.href);
  if (back.kind !== "none") history.replaceState(history.state, "", back.cleanUrl);
  ui.render();
  if (applies) {
    void plan.look();
    keepLooking(plan);
  }
  if (back.kind === "failed") ui.open(FAILURE_WORDS[back.reason]);
  // The owner's dashboard (?admin, src/admin.ts): loaded only when asked; anyone but the owner is sent to the app.
  if (wantsAdmin(location.href)) void import("./admin.ts").then((m) => m.startAdmin(client));
  // Back from Stripe's checkout page: take the marker out of the address, then say what happened.
  const paid = new URL(location.href).searchParams.get("checkout");
  if (paid === "done" || paid === "founding" || paid === "cancelled") {
    const clean = new URL(location.href);
    clean.searchParams.delete("checkout");
    history.replaceState(history.state, "", clean.href);
    if (client.state().kind === "signed-in") ui.open(paid === "cancelled" ? "Checkout was cancelled. Nothing was charged." : PAID_WORDS, paid === "cancelled" ? null : paid);
  }
  // Just signed in: projects already in this browser are kept in the account only once the person says they're
  // theirs (My designs opens to ask); signed in from before: anything changed since is sent.
  if (back.kind === "signed-in") void designs?.askIfNeeded();
  else void designs?.sendNow();
  // The preview password (?all only): the owner chooses it on their first visit, anyone else signed in is asked for it.
  if (previews().all) {
    let tab: Storage | null = null;
    try {
      tab = sessionStorage;
    } catch {
      tab = null;
    }
    links.preview = previewGate(client, { tab });
    // Nothing is sent to the service until the person signs in (signed out, the account dialog says what to do).
    if (client.state().kind === "signed-in") void links.preview.check();
  }
  // Settings that follow you: the account's are brought here and this browser's sent, signed in now or from before.
  void settings?.now();
  void printLog.now();
  // Live design (LV1e): only with ?live (or ?all), loaded only then; a join link waiting in the tab joins now.
  // Loaded beside the rest, never holding it up.
  // It waits for the kernel's release (`ready`), which a session needs to build steps and tells the others.
  // If it can't start (its code gone with a deploy, which chunk-lost.ts answers, or anything else) there is no session,
  // so nothing waits on it: opening a file, New, a tab go on as without ?live (Ben, 2026-12-18: Open failed with the
  // live code's download error, `leaveLiveFirst` below).
  const live =
    liveHost && pageLiveSwitch().on
      ? liveStarted(Promise.all([import("./live.ts"), liveHost.ready?.catch(() => {})]).then(([m]) => m.startLive(client, service, liveHost, ui.askSignIn)))
      : Promise.resolve(null);
  void live.then((l) => {
    if (l) liveSignedOut = () => l.signedOut();
  });
  // A sharing link in the address opens as a frozen copy, signed in or not.
  if (shares && switched.id) void shares.openLink(switched.id);
  else if (shares && brokenLink(location.search)) shares.linkTrouble("gone");
  // Another tab signing in or out shows here too, and closes what was open for the person before.
  const personNow = () => {
    const s = client.state();
    return s.kind === "signed-in" ? s.user.id : null;
  };
  let person = personNow();
  addEventListener("storage", (e) => {
    if (e.key === SESSION_KEY || e.key === PASS_KEY || e.key === null) void plan.look();
    if ((e.key === SESSION_KEY || e.key === null) && personNow() !== person) {
      person = personNow();
      closeTheirs();
    }
    if (e.key === SESSION_KEY || e.key === null) ui.render();
    if (e.key === SESSION_KEY || e.key === null) void live.then((l) => (client.state().kind === "signed-in" ? l?.signedIn() : l?.signedOut()));
  });
  return {
    saved: (pressed) => designs?.saved(pressed),
    showDesigns: () => {
      if (client.state().kind === "signed-in" && designs) void designs.show();
      else ui.askSignIn(DESIGNS_SIGN_IN.words, DESIGNS_SIGN_IN.title);
    },
    share: () => shares?.show(),
    publish: () => library?.publish(),
    live: () => void live.then((l) => l?.show()),
    leaveLiveFirst: () => live.then((l) => (l ? l.leaveFirst() : true)),
    versionsOf: async (localId) => (designs ? designs.versionsOf(localId) : null),
    versionText: async (localId, at) => {
      if (!designs) throw new Error("This build keeps no versions in an account.");
      return designs.versionText(localId, at);
    },
  };
}

const PAID_WORDS = `Thanks! Stripe took the ${PAYMENTS_TEST_MODE ? "test " : ""}payment. Your plan shows here as soon as Stripe confirms it, usually within a few seconds.`;

/** The plain words for a data request that didn't work. */
function dataWords(r: Exclude<DataResult<unknown>, { kind: "ok" }>): string {
  return r.kind === "signed-out" ? "You're signed out. Sign in again to do that." : FAILURE_WORDS[r.reason];
}

function accountUi(client: AuthClient, data: AccountData, designs: Designs | null, settings: Settings | null, links: { show: (() => void) | null; library: (() => void) | null; preview: PreviewGate | null }, signedOutHere: (user: string, deleted: boolean) => void, locks: PlanLocks) {
  const doc = document;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = el("button", "account-open");
  button.id = "account-open";
  button.type = "button";
  button.setAttribute("aria-haspopup", "dialog");
  withIcon(button, "account", 16);
  const word = button.querySelector(".tool-word")!;
  doc.getElementById("settings-open")?.before(button);
  doc.body.classList.add("account-on"); // styles/account.css: the bar's narrow widths

  const box = dialogShell(doc, { id: "account", title: "Your account", className: "account" });
  const dialog = box.dialog;
  box.close.classList.add("account-close");
  box.body.classList.add("account-body");
  const friendsOn = pageFriendsSwitch();
  const offers = offersShown(PAYMENTS_TEST_MODE, pagePaymentsSwitch());
  let friends: FriendsDialog | null = null;
  button.addEventListener("click", () => open());

  function render() {
    const state = client.state();
    if (state.kind === "signed-in") {
      const first = state.user.name.split(/\s+/)[0] ?? "";
      word.textContent = first || "Account";
      button.title = `Signed in as ${state.user.email || state.user.name}`;
      button.classList.add("account-signed-in");
    } else {
      word.textContent = "Sign in";
      button.title = "Sign in with Google (optional: everything works without an account)";
      button.classList.remove("account-signed-in");
    }
    if (dialog.open) fill();
  }

  /** What just happened, said at the top (a failure, a payment, "Signed out."). */
  let note = "";
  /** What the sign-in box was opened for (share, publish, …), or null for Sign in by itself. */
  let wanted: { title: string; words: string } | null = null;

  /** The pop-up's contents, whoever is signed in: the title, its size (a list of settings, or a short question), and what is in it. */
  function put(title: string, size: "page" | "question", body: HTMLElement[], foot: HTMLElement[] = []) {
    box.title.textContent = title;
    dialog.dataset.size = size;
    const said = note ? [el("p", "account-note", note)] : [];
    for (const p of said) p.setAttribute("role", "status");
    box.body.replaceChildren(...said, ...body);
    box.foot.replaceChildren(...foot);
    box.foot.classList.remove("account-yours");
    // What was pressed may have gone with what it was in.
    if (dialog.open && !dialog.contains(doc.activeElement)) box.close.focus();
  }

  function fill() {
    const state = client.state();
    if (state.kind === "signed-in") fillAccount(state.user);
    else fillSignIn();
  }

  const privacyLink = () => {
    const privacy = el("a", "account-privacy", "Privacy and terms");
    privacy.href = "privacy.html";
    return privacy;
  };

  /** Signed out: what it is for in the title, one line, and the one button. */
  function fillSignIn() {
    const body = [...(wanted?.words ? [el("p", "account-why", wanted.words)] : []), el("p", wanted ? "account-small" : "account-why", wanted ? NO_ACCOUNT_NEEDED : ACCOUNT_OPTIONAL)];
    // The testers' preview (?all): friends with the preview password sign in first, then are asked for it.
    if (links.preview) body.push(el("p", "account-small account-preview-hint", PREVIEW_SIGN_IN_WORDS));
    const more = el("details", "account-more");
    const what = el("summary", undefined, "What signing in gives you");
    what.append(iconSvg(doc, "chevron", 16));
    const list = el("ul", "account-gives");
    for (const line of SIGN_IN_GIVES) list.append(el("li", undefined, line));
    more.append(what, list);
    const go = dialogButton(doc, "Sign in with Google", "main");
    go.classList.add("account-action", "account-google");
    go.addEventListener("click", async () => {
      go.disabled = true;
      const url = await client.beginSignIn();
      if (url) return location.assign(url);
      note = FAILURE_WORDS.storage;
      fill();
    });
    put(wanted?.title ?? "Sign in", "question", [...body, more], [privacyLink(), go]);
  }

  /** A row that does one thing: its words at the left, an arrow at the right when it opens something else. */
  function row(words: string, className: string, icon: IconName | null, press: (b: HTMLButtonElement) => void) {
    const b = el("button", `account-action account-row ${className}`.trim());
    b.type = "button";
    if (icon) b.append(iconSvg(doc, icon, 18), el("span", "account-row-words", words), iconSvg(doc, "chevron", 16));
    else b.textContent = words;
    b.addEventListener("click", () => press(b));
    return b;
  }

  /** Signed in: who, the plan, the lists that are theirs, the settings kept with the account, and the account itself. */
  function fillAccount(user: { id: string; name: string; email: string }) {
    const who = el("p", "account-who");
    who.append(el("strong", undefined, user.name || user.email), el("span", undefined, user.name ? user.email : ""));
    const emails = emailBox();
    // The choice last seen in this browser shows at once; the service's answer then puts it right if it differs
    // (changed on another device). With none seen, the box waits for the answer.
    const seen = data.lastEmailChoice();
    if (seen === null) emails.input.disabled = true;
    else emails.input.checked = seen;
    let touched = false; // a tick or untick made before the answer came wins over it: that change is being saved
    void data.emailChoice().then((r) => {
      if (touched) return;
      if (r.kind === "ok") {
        emails.input.checked = r.value;
        emails.input.disabled = false;
      } else emails.hint.textContent = `Your email choice couldn't be read${seen === null ? "" : ", so this may be out of date"}. ${dataWords(r)}`;
    });
    emails.input.addEventListener("change", async () => {
      touched = true;
      const want = emails.input.checked;
      emails.input.disabled = true;
      const r = await data.setEmailChoice(want);
      emails.input.disabled = false;
      if (r.kind === "ok") emails.hint.textContent = want ? "Saved: you'll get emails about new features and Pro." : "Saved: no emails.";
      else {
        emails.input.checked = !want;
        emails.hint.textContent = `Not saved. ${dataWords(r)}`;
      }
    });
    const out = row("Sign out", "", null, async (b) => {
      b.disabled = true;
      signedOutHere(user.id, false);
      const result = await client.signOut();
      // Signed out on this device either way: nothing here can use the old session any more.
      const why = { offline: "couldn't be reached", unavailable: "is having trouble right now", rejected: "didn't accept the request" };
      note = result.ended ? "Signed out." : `Signed out on this device. The sign-in service ${why[result.reason]}, so it couldn't end the session there too; nothing on this device can use it any more.`;
      wanted = null;
      render();
    });
    const copy = row("Download my data", "", null, async (b) => {
      b.disabled = true;
      const r = await data.myData();
      b.disabled = false;
      if (r.kind === "wait") return say(`You downloaded your data a moment ago. You can download it again from ${r.retryAt.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`);
      if (r.kind !== "ok") return say(dataWords(r));
      const a = el("a");
      a.href = URL.createObjectURL(new Blob([r.value], { type: "application/json" }));
      a.download = "spindlelabs-account.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const del = row("Delete my account", "account-danger", null, () => confirmDelete());

    /** Leaves this pop-up for another. */
    const to = (words: string, className: string, icon: IconName, show: () => void) =>
      row(words, className, icon, () => {
        box.finish();
        show();
      });
    const lists: HTMLElement[] = [];
    if (designs) lists.push(to("My designs", "account-my-designs", "cloud", () => void designs.show()));
    // My links and My library: the sharing links that are on and the person's published designs, only with the ?share
    // switch (sharing is still being checked). One row each (a merge once built My links twice).
    if (links.show) lists.push(to("My links", "account-my-links", "link", links.show));
    if (links.library) lists.push(to("My library", "account-my-library", "publish", links.library));
    // Friends (account features 6): only with the ?friends switch until the legal check of sharing.
    if (friendsOn)
      lists.push(
        to("Friends", "account-friends", "community", () => {
          friends ??= friendsDialog(client);
          void friends.show();
        }),
      );
    // The preview password's owner controls (?all, the owner only: preview-gate.ts).
    const gate = links.preview;
    if (gate?.isOwner()) lists.push(to("Preview password", "account-preview-password", "eye", () => gate.showOwner()));

    const group = (className: string, ...rows: HTMLElement[]) => {
      const g = el("div", `account-group ${className}`.trim());
      g.append(...rows);
      return g;
    };
    put("Your account", "page", [who, planBox(), ...(lists.length > 0 ? [group("", ...lists)] : []), group("", displayNameRow(client), emails.row, ...(settings ? [settingsBox(settings)] : [])), group("account-yours", copy, out, del), privacyLink()]);
  }

  /** The email choice: a separate box, never ticked for the person. */
  function emailBox() {
    const row = el("label", "account-emails");
    const input = el("input");
    input.type = "checkbox";
    input.checked = false;
    input.id = "account-emails";
    const words = el("span", undefined, "Email me about new features and SpindleLabs Pro. You can stop any time.");
    const hint = el("span", "account-small", "Optional. Leave it unticked and we won't email you.");
    hint.setAttribute("role", "status");
    const text = el("span", "account-emails-text");
    text.append(words, hint);
    row.append(text, input);
    return { row, input, hint };
  }

  /**
   * Settings that follow you: one box, on unless turned off (on any device). It waits for the account's answer; an
   * account service that doesn't keep settings yet shows no box at all.
   */
  function settingsBox(s: Settings) {
    const row = el("label", "account-emails account-settings-keep");
    const input = el("input");
    input.type = "checkbox";
    input.id = "account-settings-keep";
    input.disabled = true;
    const hint = el("span", "account-small", s.words());
    hint.setAttribute("role", "status");
    const text = el("span", "account-emails-text");
    text.append(el("span", undefined, "Keep my settings in my account, so the theme, units and slicer presets are the same on every device."), hint);
    row.append(text, input);
    // Settings left here from before this person signed in: sent only once they say they are theirs.
    const others = el("p", "account-small", "Some settings in this browser, such as slicer presets or printer fits, are from before you signed in, so they are kept only here. On a shared computer they may be someone else's. ");
    others.id = "account-settings-others";
    const theirs = dialogButton(doc, "Keep these in my account");
    theirs.addEventListener("click", async () => {
      theirs.disabled = true;
      const ok = await s.keepOthers();
      others.replaceChildren(ok ? "Saved: these settings are in your account too." : "That couldn't be sent just now. It will be tried again soon.");
    });
    others.append(theirs);
    others.hidden = true;
    const both = el("div", "account-settings-box");
    both.append(row, others);
    both.hidden = true;
    void s.keeping().then((on) => {
      if (on === null) return; // can't say now (offline, or not kept by this account service yet): no box to get wrong
      both.hidden = false;
      input.checked = on;
      input.disabled = false;
      others.hidden = !on || !s.othersHere();
    });
    input.addEventListener("change", async () => {
      const want = input.checked;
      input.disabled = true;
      try {
        await s.setKeeping(want, dataWords);
        hint.textContent = want ? "Saved: your settings follow you to every device you sign in on." : "Saved: your settings stay on each device, and the ones kept in your account were deleted.";
      } catch (e) {
        input.checked = !want;
        hint.textContent = `Not saved. ${(e as Error).message}`;
      }
      input.disabled = false;
      others.hidden = !input.checked || !s.othersHere();
    });
    return both;
  }

  /** Waiting for Stripe's confirmation after a checkout: the plan is read again a few times. */
  let waitForPro = 0;
  /** Whether what was bought was the founding licence, which someone still on Pro sees beside it rather than instead. */
  let waitForFounding = false;
  /** Whether the person was last seen with the founding licence (deleting the account says it goes too). */
  let founder = false;
  /** The plan: Pro with its badge and Manage, or for someone not paying the offers (test mode says so), or one line while they are kept to testers. */
  function planBox() {
    const box = el("section", "account-plan");
    box.setAttribute("aria-label", "Your plan");
    box.append(el("p", "account-small", "Checking your plan…"));
    const show = (r: DataResult<Plan>) => {
      if (!box.isConnected) return;
      if (r.kind !== "ok") return box.replaceChildren(el("p", "account-small", `Your plan couldn't be checked. ${dataWords(r)}`));
      const p = r.value;
      if ((waitForFounding ? p.plan !== "founding" && !founder : p.plan === "free") && waitForPro > 0) {
        waitForPro--;
        setTimeout(() => void data.plan().then(show), 2000);
      } else waitForPro = 0;
      founder = p.plan === "founding";
      void locks.planSeen(PASS_PLANS.some((x) => x === p.plan));
      button.classList.toggle("account-is-pro", p.plan === "pro" || p.plan === "founding");
      button.classList.toggle("account-is-supporter", p.plan === "supporter");
      if (p.plan === "founding") return box.replaceChildren(badgeLine("Founding licence"), ...FOUNDER_WORDS.map((w) => el("p", "account-small", w)));
      if (p.plan === "supporter") box.replaceChildren(...supporterLines(p));
      else if (p.plan === "pro" || p.plan === "team") box.replaceChildren(...paidLines(p));
      else box.replaceChildren(...(offers ? [supportOffer(), ...upgradeLines()] : [el("p", "account-small", FREE_PLAN_WORDS)]));
      if (p.plan === "pro" || (offers && p.plan !== "team")) void data.foundingOffer().then((o) => o.kind === "ok" && box.isConnected && foundingPart(box, p, o.value));
    };
    void data.plan().then(show);
    return box;
  }

  /** Under the plan: the founding licence someone on Pro also has, or the offer to buy it. */
  function foundingPart(box: HTMLElement, p: Plan, o: FoundingOffer) {
    box.querySelector(".account-founding")?.remove();
    founder = o.yours;
    const part = el("div", "account-founding");
    if (o.yours) part.append(el("p", "account-small", FOUNDER_AFTER_PRO));
    const words = offers ? foundingWords(o, p.plan, p.cancels, PAYMENTS_TEST_MODE) : null;
    if (words) {
      part.append(badgeLine("Founding licence", "account-founding-head"), ...words.lines.map((w, i) => el("p", i === 0 ? undefined : "account-small", w)));
      if (words.buy !== null) {
        const go = planButton(words.buy, "account-founding-go");
        go.addEventListener("click", async () => {
          await toStripe(go, () => data.checkout("founding", location.origin + location.pathname), async () => {
            const now = await data.foundingOffer();
            return now.kind === "ok" ? whyNotSold(now.value) : null;
          });
        });
        part.append(go);
      }
    }
    if (part.childElementCount > 0) box.append(part);
  }

  function badgeLine(word: string, badge = "account-pro-badge") {
    const head = el("p", "account-plan-head");
    head.append(el("strong", badge, word));
    if (PAYMENTS_TEST_MODE) head.append(el("span", "account-test-tag", "Test mode"));
    return head;
  }

  function dateWords(iso: string | null) {
    return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";
  }

  function planButton(words: string, className = "") {
    const b = dialogButton(doc, words);
    b.className += ` account-plan-action ${className}`.trimEnd();
    return b;
  }

  function manageButton(words: string) {
    const manage = planButton(words);
    manage.addEventListener("click", () => toStripe(manage, () => data.manage(location.origin + location.pathname)));
    return manage;
  }

  /** A supporter: the badge, the thanks, when it renews or ends, and Stripe's page to change or stop it. */
  function supporterLines(p: Plan) {
    const when = dateWords(p.renewsAt);
    const lines: HTMLElement[] = [badgeLine("Supporter", "account-supporter-badge"), el("p", "account-thanks", "Thank you for supporting SpindleLabs! You help keep it free for everyone.")];
    if (when) lines.push(el("p", "account-small", p.cancels ? `Your support ends on ${when}. It won't renew.` : `${SUPPORTER_PRICE}, renews on ${when}.`));
    lines.push(manageButton("Manage or cancel support"));
    return lines;
  }

  /** Not paying: the offer to support SpindleLabs, which unlocks nothing and says so. */
  function supportOffer() {
    const part = el("div", "account-support");
    const head = el("p", "account-plan-head");
    head.append(el("strong", "account-support-head", "Support SpindleLabs"));
    if (PAYMENTS_TEST_MODE) head.append(el("span", "account-test-tag", "Test mode"));
    part.append(
      head,
      el("p", undefined, `${SUPPORTER_PRICE} helps pay for SpindleLabs. It unlocks nothing: you get a Supporter badge and our thanks. Cancel any time.`),
    );
    if (PAYMENTS_TEST_MODE) part.append(el("p", "account-small", "Test mode: no real money is taken. Pay with Stripe's test card 4242 4242 4242 4242, any future date and any CVC."));
    const go = planButton(`Become a supporter: ${SUPPORTER_PRICE}`, "account-support-go");
    go.dataset.plan = "supporter";
    go.addEventListener("click", () => toStripe(go, () => data.checkout("supporter", location.origin + location.pathname)));
    part.append(go);
    return part;
  }

  function paidLines(p: Plan) {
    const when = dateWords(p.renewsAt);
    const lines: HTMLElement[] = [badgeLine(p.plan === "team" ? "Team" : "Pro")];
    if (when) lines.push(el("p", "account-small", p.cancels ? `Pro ends on ${when}. It won't renew.` : `Renews on ${when}.`));
    lines.push(el("p", "account-small", PRO_GIVES));
    if (p.plan === "pro") lines.push(manageButton("Manage or cancel Pro"));
    return lines;
  }

  function upgradeLines() {
    const lines: HTMLElement[] = [badgeLine("SpindleLabs Pro"), el("p", undefined, `${PRO_PRICES.monthly}, or ${PRO_PRICES.yearly}.`)];
    if (PAYMENTS_TEST_MODE)
      lines.push(el("p", "account-small", "Test mode: no real money is taken. Pay with Stripe's test card 4242 4242 4242 4242, any future date and any CVC."));
    lines.push(el("p", "account-small", PRO_GIVES));
    const row = el("div", "account-upgrades");
    for (const which of ["monthly", "yearly"] as const) {
      const go = planButton(`Upgrade: ${PRO_PRICES[which]}`, "account-upgrade");
      go.dataset.plan = which;
      go.addEventListener("click", () => toStripe(go, () => data.checkout(which, location.origin + location.pathname)));
      row.append(go);
    }
    lines.push(row, el("p", "account-small", "Paid through Stripe, who keep the card details. SpindleLabs never sees them."));
    return lines;
  }

  /** Off to one of Stripe's pages, or a plain sentence when that can't happen. */
  async function toStripe(b: HTMLButtonElement, page: () => Promise<DataResult<string>>, why: () => Promise<string | null> = async () => null) {
    b.disabled = true;
    const r = await page();
    if (r.kind === "ok") return location.assign(r.value);
    b.disabled = false;
    const refused = r.kind === "failed" && r.reason === "rejected";
    say((refused && (await why())) || (refused ? "Payments aren't ready yet. Please try again later." : dataWords(r)));
  }

  function say(message: string) {
    note = message;
    fill();
  }

  /** Deleting asks once more, in the pop-up, naming what goes and what stays. */
  function confirmDelete() {
    const yes = dialogButton(doc, "Delete my account", "danger");
    yes.classList.add("account-action", "account-danger");
    const no = dialogButton(doc, "Keep my account");
    no.classList.add("account-action");
    no.addEventListener("click", () => fill());
    yes.addEventListener("click", async () => {
      yes.disabled = no.disabled = true;
      const before = client.state();
      const r = await data.deleteAccount();
      if (r.kind === "ok") {
        if (before.kind === "signed-in") signedOutHere(before.user.id, true);
        note = "Your account was deleted. Designs on this device are still here.";
        wanted = null;
        render();
        return fill();
      }
      say(`Your account was not deleted. ${dataWords(r)}`);
    });
    note = "";
    put(
      "Delete your account?",
      "question",
      [
        el("p", undefined, "This deletes your sign-in, your plan, your email choice, your settings kept in your account and every design kept in your account (My designs) from SpindleLabs' servers, straight away. If you have Pro or are a supporter, that is cancelled at Stripe first, so nothing more is charged. It can't be undone."),
        ...(founder ? [el("p", undefined, FOUNDER_DELETE_WORDS)] : []),
        el("p", undefined, "Designs and settings on this device are not touched."),
      ],
      [no, yes],
    );
    box.foot.classList.add("account-yours");
    no.focus();
  }

  function open(message = "", bought: "done" | "founding" | null = null, want: { title: string; words: string } | null = null) {
    note = message;
    wanted = want;
    if (bought !== null) waitForPro = 10;
    waitForFounding = bought === "founding";
    fill();
    box.show(dialog.querySelector<HTMLElement>(".account-google"));
  }

  /** The sign-in box for something that needs an account: `title` says what for, `words` what to know about it first. */
  const askSignIn: AskSignIn = (words, title) => (title ? open("", null, { title, words }) : open(words));

  return { render, open, askSignIn, closeFriends: () => friends?.element.close() };
}
