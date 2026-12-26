// Friends (account features 6; account chunk only, and only with the ?friends switch, src/friends-switch.ts). The
// account dialog's Friends button opens this dialog: turning Friends on or off, the person's profile ID (Copy, Make a
// new ID), Add a friend by exact ID, requests asking them (Accept, Decline, Block), their friends (Remove, Block),
// requests they sent (Take back) and people they blocked (Unblock). Nobody can be searched for or suggested. The
// account service decides everything (@fission/account friends.ts); this shows what it says. Styles: styles/friends.css
// (on the shared frame; its words wear the account pop-up's looks, `.account`, too).

import { askInRow, dialogButton, dialogButtonLook, dialogShell } from "@fission/ui";
import { askWords, type AuthClient, type DataResult, FAILURE_WORDS, friendCodeKey, friendCodeShown, FRIENDS_LIMITS, friendsApi, type MyFriends, nameDate, turnWords } from "@fission/account";
import "./styles/friends.css";

export const FRIENDS_TITLE = "Friends";
export const FRIENDS_ABOUT = "Add friends by their profile ID. Nobody can search for you or find you any other way: only people you give your ID to can ask. Friends see your display name, never your email or anything else.";
export const FRIENDS_LATER = "Friends is a list for now. Sharing designs with friends comes later.";
export const NO_NAME_WORDS = "No display name";

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K];

export interface FriendsDialog {
  show(): Promise<void>;
  readonly element: HTMLDialogElement;
}

/** The dialog, made once and filled from the service each time it opens. `copy` puts text on the clipboard. */
export function friendsDialog(client: Pick<AuthClient, "asPerson">, doc: Document = document, copy: (text: string) => Promise<void> = (t) => navigator.clipboard.writeText(t)): FriendsDialog {
  const api = friendsApi(client);
  const el: El = (tag, className, text) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text: string, className = "", title?: string) => {
    const b = dialogButton(doc, text);
    if (className) b.classList.add(...className.split(" "));
    if (title) b.title = title;
    return b;
  };
  const shell = dialogShell(doc, { id: "friends", title: FRIENDS_TITLE, className: "account friends" });
  const dialog = shell.dialog;
  shell.close.classList.add("account-close");
  shell.body.classList.add("account-body", "friends-body");

  let note = "";
  let typed = "";

  function frame(): HTMLElement {
    const body = shell.body;
    body.replaceChildren();
    if (note) {
      const p = el("p", "account-note friends-note", note);
      p.setAttribute("role", "status");
      body.append(p);
      body.scrollTop = 0; // said at the top, wherever the button was
    }
    return body;
  }

  const failed = (r: Exclude<DataResult<unknown>, { kind: "ok" }>) => (r.kind === "signed-out" ? "You're signed out. Sign in again to do that." : FAILURE_WORDS[r.reason]);

  /** Runs one change, says `done` (or why it failed) at the top, and reads everything again. */
  async function act<T>(run: () => Promise<DataResult<T>>, done: (v: T) => string): Promise<void> {
    for (const b of dialog.querySelectorAll("button:not(.account-close)")) (b as HTMLButtonElement).disabled = true;
    const r = await run();
    note = r.kind === "ok" ? done(r.value) : `That didn't work. ${failed(r)}`;
    await load();
  }

  /** `from` asks first, in place of what is in `row`: the words, then Cancel and Yes (`yes`). */
  function question(row: HTMLElement, from: HTMLButtonElement, words: string, yes: string, run: () => void, danger = true): void {
    from.addEventListener("click", () => askInRow(row, from, { words, no: "Cancel", yes, sure: run, danger, className: "friends-question" }));
  }

  const shownName = (n: string | null) => n ?? NO_NAME_WORDS;

  function section(body: HTMLElement, title: string, empty: string, count: number): HTMLUListElement {
    const h = el("h3", "friends-heading", count ? `${title} (${count})` : title);
    const list = el("ul", "friends-list");
    body.append(h, list);
    if (!count) list.append(el("li", "account-small friends-empty", empty));
    return list;
  }

  function row(list: HTMLElement, name: string, when: string, ...buttons: HTMLButtonElement[]): HTMLLIElement {
    const li = el("li", "friends-row");
    const who = el("div", "friends-who");
    who.append(el("strong", undefined, name), el("span", "account-small", when));
    const acts = el("div", "friends-acts");
    acts.append(...buttons);
    li.append(who, acts);
    list.append(li);
    return li;
  }

  function off(body: HTMLElement): void {
    body.append(el("p", undefined, FRIENDS_ABOUT), el("p", "account-small", FRIENDS_LATER));
    const on = button("Turn on Friends", "friends-turn-on");
    dialogButtonLook(on, "main");
    on.addEventListener("click", () =>
      void act(() => api.turn(true), (v) => (v === "on" ? "Friends is on. Give your profile ID to the people you want to add." : v === "off" ? "" : turnWords(v))),
    );
    shell.foot.append(on);
  }

  function on(body: HTMLElement, f: MyFriends): void {
    // The person's own ID.
    const mine = el("div", "friends-mine");
    const label = el("p", "friends-mine-label", "Your profile ID");
    const code = el("code", "friends-code", friendCodeShown(f.code ?? ""));
    code.id = "friends-code";
    const copyIt = button("Copy", "friends-copy");
    copyIt.addEventListener("click", async () => {
      try {
        await copy(friendCodeShown(f.code ?? ""));
        note = "Copied. Send it only to people you know.";
      } catch {
        note = "It couldn't be copied here. Select it and copy it yourself.";
      }
      await load();
    });
    const fresh = button("Make a new ID", "friends-new-code");
    const codeRow = el("div", "friends-code-row");
    codeRow.append(code, copyIt, fresh);
    mine.append(label, codeRow, el("p", "account-small", "Give it only to people you want as friends. Making a new ID stops the old one working."));
    question(mine, fresh, "Make a new ID? Your old one stops working at once. Friends you have stay.", "Make a new ID", () => void act(() => api.newCode(), () => "Your new profile ID is ready."), false);
    body.append(mine);

    // Add a friend.
    const add = el("form", "friends-add");
    add.noValidate = true;
    const addLabel = el("label", "friends-add-label", "Add a friend by their profile ID");
    const input = el("input", "friends-input");
    input.id = "friends-input";
    addLabel.htmlFor = input.id;
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 20;
    input.placeholder = "7KX2M-QD9TA";
    input.value = typed;
    input.addEventListener("input", () => (typed = input.value));
    const send = button("Send request", "friends-send");
    send.type = "submit";
    const fields = el("div", "friends-fields");
    fields.append(input, send);
    const left = el("p", "account-small friends-left", `${f.triesLeft} of ${FRIENDS_LIMITS.triesADay} tries left today.`);
    add.append(addLabel, fields, left);
    add.addEventListener("submit", (e) => {
      e.preventDefault();
      const value = input.value.trim();
      if (friendCodeKey(value) === null) {
        note = askWords("bad");
        return void load();
      }
      void act(() => api.ask(value), (v) => {
        if (v === "sent" || v === "friends") typed = "";
        return askWords(v);
      });
    });
    body.append(add);

    // Asking you.
    const askingList = section(body, "Asking you", "Nobody is asking right now.", f.askingMe.length);
    for (const r of f.askingMe) {
      const yes = button("Accept", "friends-accept");
      yes.addEventListener("click", () => void act(() => api.accept(r.id), (v) => (v === "friends" ? `You're friends with ${shownName(r.name)} now.` : v === "full" ? `One of you has ${FRIENDS_LIMITS.maxFriends} friends already.` : "That request has gone.")));
      const no = button("Decline", "friends-decline", "They aren't told");
      no.addEventListener("click", () => void act(() => api.decline(r.id), () => "Declined. They aren't told."));
      const block = button("Block", "friends-block");
      const li = row(askingList, shownName(r.name), `Asked ${nameDate(r.sentAt)}`, yes, no, block);
      question(li, block, `Block ${shownName(r.name)}? They can't ask you again and aren't told.`, "Block", () => void act(() => api.block(r.id), () => "Blocked."));
    }

    // Friends.
    const friendList = section(body, "Your friends", "No friends yet.", f.friends.length);
    for (const fr of f.friends) {
      const remove = button("Remove", "friends-remove");
      const block = button("Block", "friends-block");
      const li = row(friendList, shownName(fr.name), `Friends since ${nameDate(fr.since)}`, remove, block);
      question(li, remove, `Remove ${shownName(fr.name)} from your friends? They aren't told.`, "Remove", () => void act(() => api.remove(fr.id), () => "Removed."));
      question(li, block, `Block ${shownName(fr.name)}? You stop being friends, they can't ask you again, and they aren't told.`, "Block", () => void act(() => api.block(fr.id), () => "Blocked."));
    }

    // Requests sent: only the ID typed, until they say yes.
    if (f.iAsked.length) {
      const sentList = section(body, "You asked", "", f.iAsked.length);
      for (const r of f.iAsked) {
        const back = button("Take back", "friends-cancel");
        back.addEventListener("click", () => void act(() => api.cancel(r.id), () => "Request taken back."));
        row(sentList, friendCodeShown(r.code), `Waiting since ${nameDate(r.sentAt)}`, back);
      }
    }

    // Blocked.
    if (f.blocked.length) {
      const blockedList = section(body, "Blocked", "", f.blocked.length);
      for (const k of f.blocked) {
        const unblock = button("Unblock", "friends-unblock");
        unblock.addEventListener("click", () => void act(() => api.unblock(k.id), () => "Unblocked. They can ask you again."));
        row(blockedList, shownName(k.name), `Blocked ${nameDate(k.since)}`, unblock);
      }
    }

    const offRow = el("div", "friends-off");
    const turnOff = button("Turn off Friends", "friends-turn-off");
    offRow.append(el("p", "account-small", FRIENDS_LATER), turnOff);
    question(offRow, turnOff, "Turn off Friends? Your profile ID, your friends and every request are deleted. People you blocked stay blocked.", "Turn off", () => void act(() => api.turn(false), () => "Friends is off. Your ID, friends and requests are deleted."));
    body.append(offRow);
  }

  async function load(): Promise<void> {
    const r = await api.read();
    const body = frame();
    shell.foot.replaceChildren();
    if (r.kind !== "ok") {
      body.append(el("p", undefined, r.kind === "failed" && r.reason === "rejected" ? "Friends isn't ready on the account service yet." : `Friends couldn't be read. ${failed(r)}`));
      return;
    }
    if (r.value.on) on(body, r.value);
    else off(body);
    if (shell.open && !dialog.contains(doc.activeElement)) shell.close.focus();
  }

  return {
    element: dialog,
    async show() {
      note = "";
      shell.foot.replaceChildren();
      frame().append(el("p", "account-small", "Loading…"));
      shell.show();
      await load();
    },
  };
}
