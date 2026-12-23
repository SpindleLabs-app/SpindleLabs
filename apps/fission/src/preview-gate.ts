// The preview password's dialog (Ben, 2026-12-02; account chunk only, and only with ?all in the address, @fission/core
// preview.ts). With ?all on, the account code asks the service what this person should see (@fission/account
// preview.ts `access`), and:
//   - the owner with no password yet is asked to choose one (twice, so a slip isn't kept);
//   - a signed-in person on no list is asked for it ("Not now" stops asking for this tab);
//   - someone signed out is told to sign in first, with Sign in;
//   - the owner can change it, turn it off or take everyone it let in off again from the account dialog's
//     Preview password button.
// The service decides everything (supabase 20261202120000_preview_password.sql): the hash, the limits on guessing and
// who is in. Nothing typed is kept in the browser. Styles: styles/preview-gate.css (the dialog wears the account
// dialog's look, `.account`, too).

import { closeOnBackdrop } from "@fission/ui";
import { type AccessAnswer, type AuthClient, type DataResult, FAILURE_WORDS, passwordProblem, PREVIEW_WORDS, type PreviewApi, previewApi } from "@fission/account";
import "./styles/preview-gate.css";

/** sessionStorage: "Not now" pressed on the password question in this tab. */
export const PREVIEW_ASKED_KEY = "spindle-preview-password-later";

/** The account dialog's line while signed out with ?all. */
export const PREVIEW_SIGN_IN_WORDS = "Testers: sign in first, then you'll be asked for the preview password.";

export const GATE_WORDS = {
  setTitle: "Choose the preview password",
  setAbout: "Friends who sign in and type this password get the full preview (?all), sharing and Friends included, on their own account only. It is checked on the server and kept only as a scrambled hash; you can change it, turn it off or remove everyone it let in from your account.",
  askTitle: "Preview password",
  askAbout: "This preview is for invited testers. If the owner gave you the password, type it to unlock the preview's sharing features on your account.",
  ownerTitle: "Preview password",
  ownerAbout: "Change the password (people already let in stay in), turn it off so nobody new gets in, or take everyone the password let in off the testers list.",
  mismatch: "The two passwords aren't the same.",
  saved: "Saved. Give it to the friends you want in.",
  off: "The password is off: nobody new can get in with one.",
  in: "You're in. The preview's sharing features are open to your account.",
} as const;

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K];

export interface PreviewGate {
  /** Asks the service and shows what this person should see (nothing for the owner with a password, someone in, or signed out). */
  check(): Promise<AccessAnswer | null>;
  /** The owner's dialog (the account dialog's Preview password button). */
  showOwner(): void;
  /** Whether the last answer said this person is the owner (the account dialog shows its button then). */
  isOwner(): boolean;
  readonly element: HTMLDialogElement;
}

export interface GateHooks {
  /** sessionStorage, or null when blocked. */
  tab: Pick<Storage, "getItem" | "setItem"> | null;
}

export function previewGate(client: Pick<AuthClient, "asPerson" | "asAnyone">, hooks: GateHooks, doc: Document = document, api: PreviewApi = previewApi(client)): PreviewGate {
  const el: El = (tag, className, text) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text: string, className = "account-action") => {
    const b = el("button", className, text);
    b.type = "button";
    return b;
  };
  const dialog = el("dialog", "account preview-gate");
  dialog.id = "preview-gate";
  dialog.setAttribute("aria-labelledby", "preview-gate-title");
  doc.body.append(dialog);
  closeOnBackdrop(dialog, () => dialog.close());
  let last: AccessAnswer | null = null;

  const failed = (r: Exclude<DataResult<unknown>, { kind: "ok" }>) => (r.kind === "signed-out" ? "You're signed out. Sign in again to do that." : FAILURE_WORDS[r.reason]);

  function frame(title: string, about: string): { body: HTMLElement; say: (words: string, good?: boolean) => void } {
    const header = el("header", "account-head");
    const h2 = el("h2", undefined, title);
    h2.id = "preview-gate-title";
    const close = button("Close", "account-close");
    close.addEventListener("click", () => dialog.close());
    header.append(h2, close);
    const body = el("div", "account-body preview-gate-body");
    const note = el("p", "account-note preview-gate-note");
    note.setAttribute("role", "status");
    note.hidden = true;
    body.append(el("p", "preview-gate-about", about), note);
    dialog.replaceChildren(header, body);
    return {
      body,
      say(words, good = false) {
        note.textContent = words;
        note.hidden = false;
        note.classList.toggle("preview-gate-good", good);
      },
    };
  }

  /** A password box with its label; never remembered by the browser for this site's sign-in. */
  function field(id: string, fresh: boolean): HTMLInputElement {
    const input = el("input", "preview-gate-input");
    input.type = "password";
    input.id = id;
    input.autocomplete = fresh ? "new-password" : "current-password";
    input.spellcheck = false;
    input.maxLength = 200;
    return input;
  }
  function row(input: HTMLInputElement, label: string): HTMLElement {
    const wrap = el("label", "preview-gate-row");
    wrap.htmlFor = input.id;
    wrap.append(el("span", undefined, label), input);
    return wrap;
  }

  /** Runs `run` with the dialog's buttons off, then gives them back. */
  async function busy<T>(run: () => Promise<T>): Promise<T> {
    const buttons = [...dialog.querySelectorAll("button:not(.account-close)")] as HTMLButtonElement[];
    for (const b of buttons) b.disabled = true;
    try {
      return await run();
    } finally {
      for (const b of buttons) b.disabled = false;
    }
  }

  /** The choose-a-password form: the owner's first visit, and Change in the owner's dialog. */
  function setForm(body: HTMLElement, say: (w: string, good?: boolean) => void, onSaved: () => void): void {
    const one = field("preview-gate-new", true);
    const two = field("preview-gate-again", true);
    const save = button("Save password", "account-action preview-gate-save");
    const form = el("form", "preview-gate-form");
    form.append(row(one, "New password"), row(two, "The same again"), save);
    save.type = "submit";
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const problem = passwordProblem(one.value);
      if (problem) return say(PREVIEW_WORDS[problem]);
      if (one.value !== two.value) return say(GATE_WORDS.mismatch);
      void busy(() => api.set(one.value)).then((r) => {
        if (r.kind !== "ok") return say(`That didn't work. ${failed(r)}`);
        if (r.value !== "saved") return say(PREVIEW_WORDS[r.value as keyof typeof PREVIEW_WORDS] ?? "That didn't work.");
        one.value = two.value = "";
        last = "owner";
        say(GATE_WORDS.saved, true);
        onSaved();
      });
    });
    body.append(form);
  }

  function showSet(): void {
    const { body, say } = frame(GATE_WORDS.setTitle, GATE_WORDS.setAbout);
    setForm(body, say, () => {});
    if (!dialog.open) dialog.showModal();
    (dialog.querySelector("#preview-gate-new") as HTMLInputElement | null)?.focus();
  }

  function showAsk(): void {
    const { body, say } = frame(GATE_WORDS.askTitle, GATE_WORDS.askAbout);
    const input = field("preview-gate-password", false);
    const go = button("Unlock", "account-action preview-gate-enter");
    go.type = "submit";
    const later = button("Not now", "account-action preview-gate-later");
    later.addEventListener("click", () => {
      try {
        hooks.tab?.setItem(PREVIEW_ASKED_KEY, "yes");
      } catch {
        // Storage blocked: it asks again next load.
      }
      dialog.close();
    });
    const form = el("form", "preview-gate-form");
    const buttons = el("div", "preview-gate-buttons");
    buttons.append(go, later);
    form.append(row(input, "Password"), buttons);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void busy(() => api.enter(input.value)).then((r) => {
        input.value = "";
        if (r.kind !== "ok") return say(`That didn't work. ${failed(r)}`);
        if (r.value === "in" || r.value === "already") {
          last = "in";
          say(GATE_WORDS.in, true);
          go.hidden = later.hidden = input.disabled = true;
          return;
        }
        say(PREVIEW_WORDS[r.value]);
        input.focus();
      });
    });
    body.append(form);
    if (!dialog.open) dialog.showModal();
    input.focus();
  }

  function showOwner(): void {
    const { body, say } = frame(GATE_WORDS.ownerTitle, GATE_WORDS.ownerAbout);
    setForm(body, say, () => {});
    const off = button("Turn the password off", "account-action preview-gate-off");
    off.addEventListener("click", () => {
      void busy(() => api.set(null)).then((r) => {
        if (r.kind !== "ok") return say(`That didn't work. ${failed(r)}`);
        if (r.value === "off") {
          last = "set-password";
          return say(GATE_WORDS.off, true);
        }
        say(PREVIEW_WORDS[r.value as keyof typeof PREVIEW_WORDS] ?? "That didn't work.");
      });
    });
    const guests = button("Remove everyone it let in", "account-action account-danger preview-gate-remove");
    guests.addEventListener("click", () => {
      void busy(() => api.removeGuests()).then((r) => {
        if (r.kind !== "ok") return say(`That didn't work. ${failed(r)}`);
        if (r.value === null) return say(PREVIEW_WORDS["not-owner"]);
        say(r.value === 1 ? "1 person taken off the testers list." : `${r.value} people taken off the testers list.`, true);
      });
    });
    const more = el("div", "preview-gate-buttons");
    more.append(off, guests);
    body.append(more);
    if (!dialog.open) dialog.showModal();
  }

  return {
    element: dialog,
    isOwner: () => last === "owner" || last === "set-password",
    showOwner,
    async check() {
      const r = await api.access();
      // A service without the functions yet (a 404), or offline: nothing to show, the rest of ?all as before.
      if (r.kind !== "ok") return null;
      last = r.value;
      if (r.value === "set-password") showSet();
      else if (r.value === "password") {
        let later = false;
        try {
          later = hooks.tab?.getItem(PREVIEW_ASKED_KEY) === "yes";
        } catch {
          later = false;
        }
        if (!later) showAsk();
      }
      return r.value;
    },
  };
}
