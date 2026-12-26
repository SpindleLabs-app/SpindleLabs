// Feedback (Ben, 2026-12-10, launch): a short message from anyone using the
// app, with an optional picture of the 3D view and the versions, sent to the
// same private service as Report a bug (supabase/functions/bug-report, which
// files it in the private bug-reports repo, where Ben reads it on GitHub's
// website). Nothing about the person goes unless they choose it: the picture
// is unticked by default and shown before it is sent, and a reply address is
// only there when they type one. The service limits how often one sender may
// send (5 an hour, 15 a day, shared with bug reports). The one form
// (`feedbackDialog`) is Report a bug's too: a Problem shows that part
// (bug-report.ts), sent as a bug report. Pure, but for the form and
// `shrinkPicture`. Styles: styles/feedback.css, on top of bug-report.css.

import { type BugPartHooks, bugReportPart, ISSUES_NEW, type MessagePart, messageStatus } from "./bug-report.ts";
import { dialogButton, dialogShell } from "./dialog-shell.ts";

/** What the feedback is about: an idea, something wrong, or something liked. */
export type FeedbackKind = "idea" | "problem" | "praise";
export const FEEDBACK_KINDS: readonly { id: FeedbackKind; label: string; title: string }[] = [
  { id: "idea", label: "Idea", title: "Idea" },
  { id: "problem", label: "Problem", title: "Problem" },
  { id: "praise", label: "Like it", title: "Praise" },
];
/** The longest message, in characters. */
export const MAX_FEEDBACK_CHARS = 4000;
/** The longest reply address (RFC 5321's limit on a whole address). */
export const MAX_EMAIL_CHARS = 254;
/** The largest picture sent, in bytes of PNG; the service takes up to its own MAX_PICTURE_BYTES, the same. */
export const MAX_PICTURE_BYTES = 1536 * 1024;
/** The widest picture sent, in pixels: a phone's or a laptop's view as it is, a large screen's made smaller. */
export const PICTURE_WIDTH = 1600;
export const FEEDBACK_EMPTY = "Write a few words first.";
export const FEEDBACK_TOO_LONG = `That's over ${MAX_FEEDBACK_CHARS.toLocaleString("en")} characters; please make it shorter.`;
export const FEEDBACK_BAD_EMAIL = "That doesn't look like an email address. Leave it empty if you don't want a reply.";

export interface Feedback {
  kind: FeedbackKind;
  words: string;
  /** A reply address, as typed ("" for none). */
  email: string;
  appVersion: string;
  kernelVersion: string;
  browser: string;
  screen: string;
  workspace: string;
}

/** A plain check that `email` looks like an address (one @, a dot after it, no spaces); "" is fine (no reply wanted). */
export function emailOk(email: string): boolean {
  const e = email.trim();
  return e === "" || (e.length <= MAX_EMAIL_CHARS && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

/**
 * An address written so GitHub never turns it into a mention or a link, and the service's "@" breaking (a hidden
 * space after it) can't spoil it: "ada@example.com" is "ada [at] example.com".
 */
export const spellEmail = (email: string) => email.trim().replace("@", " [at] ");

/** "Feedback (Idea): " and the first line, at most 80 characters of it. */
export function feedbackTitle(f: Pick<Feedback, "kind" | "words">): string {
  const kind = FEEDBACK_KINDS.find((k) => k.id === f.kind)?.title ?? "Idea";
  const first = f.words.trim().split("\n")[0].trim();
  return `Feedback (${kind}): ${first.length > 80 ? `${first.slice(0, 79)}…` : first}`;
}

/** The issue's body: the words, the reply address when given, then the app's facts. */
export function feedbackBody(f: Feedback, picture: "attached" | "none" | "too-big"): string {
  const lines = [
    `### Feedback\n\n${f.words.trim()}`,
    `### Reply\n\n${f.email.trim() ? `The person would like a reply: ${spellEmail(f.email)}` : "No reply address given."}`,
    `### About\n\n- App: ${f.appVersion || "unknown"}\n- Kernel: ${f.kernelVersion || "unknown"}\n- Browser: ${f.browser}\n- Screen: ${f.screen}\n- Workspace: ${f.workspace}\n- Picture of the view: ${picture === "attached" ? "attached" : picture === "too-big" ? "chosen, but too big to send" : "not included"}`,
    "_Sent from SpindleLabs' Feedback._",
  ];
  return lines.join("\n\n");
}

/** The picture as the service takes it. */
export interface FeedbackPicture {
  name: string;
  /** The PNG's bytes in base64. */
  base64: string;
}

/** What the service is sent: as a bug report with no design, and the picture. */
export interface FeedbackPayload {
  title: string;
  body: string;
  design: null;
  kind: "feedback";
  picture: FeedbackPicture | null;
}

/** Why `f` can't be sent, or null when it can. */
export function feedbackRefusal(f: Pick<Feedback, "words" | "email">): string | null {
  if (f.words.trim() === "") return FEEDBACK_EMPTY;
  if (f.words.length > MAX_FEEDBACK_CHARS) return FEEDBACK_TOO_LONG;
  if (!emailOk(f.email)) return FEEDBACK_BAD_EMAIL;
  return null;
}

/** The payload for `f` with `picture` (null for none, or one over MAX_PICTURE_BYTES, which is left out and said). */
export function feedbackPayload(f: Feedback, picture: { bytes: Uint8Array } | null): { payload: FeedbackPayload } | { refused: string } {
  const refused = feedbackRefusal(f);
  if (refused) return { refused };
  const fits = picture !== null && picture.bytes.length > 0 && picture.bytes.length <= MAX_PICTURE_BYTES;
  const state = picture === null ? "none" : fits ? "attached" : "too-big";
  return {
    payload: {
      title: feedbackTitle(f),
      body: feedbackBody(f, state),
      design: null,
      kind: "feedback",
      picture: fits ? { name: "view.png", base64: base64Of(picture!.bytes) } : null,
    },
  };
}

/** Base64 of `bytes`, in pieces so a large picture doesn't overflow the call stack. */
export function base64Of(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The public GitHub issue for `f` when the service can't be reached: the words and facts only, never the address or the picture. */
export function feedbackIssueUrl(f: Feedback): string {
  const body = feedbackBody({ ...f, email: "" }, "none").replace("No reply address given.", "Reply on this issue.");
  return `${ISSUES_NEW}?title=${encodeURIComponent(feedbackTitle(f))}&body=${encodeURIComponent(body.slice(0, 5000))}`;
}

/**
 * Posts `payload` to the service. Its answer is `{ issue, picture? }`: `picture: true` only from a service that stored
 * the picture (one deployed before pictures leaves it out, and says nothing), so the person is told honestly.
 */
export async function sendFeedback(endpoint: string, payload: FeedbackPayload, fetchFn: typeof fetch = fetch): Promise<{ sent: number; pictureKept: boolean } | { failed: string }> {
  let res: Response;
  try {
    res = await fetchFn(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  } catch {
    return { failed: "Couldn't reach the feedback service." };
  }
  if (res.status === 429) return { failed: "That's a lot of messages from here just now; please try again in an hour." };
  if (!res.ok) return { failed: `The feedback service had a problem (${res.status}).` };
  try {
    const answer = (await res.json()) as { issue?: unknown; picture?: unknown } | null;
    const issue = answer?.issue;
    if (typeof issue === "number" && Number.isInteger(issue) && issue > 0) return { sent: issue, pictureKept: answer?.picture === true };
  } catch {
    // falls through
  }
  return { failed: "The feedback service gave an answer we couldn't read." };
}

/** `blob` (a PNG of the view) no wider than `width`: drawn smaller on a canvas, or as it is when it already fits or can't be drawn. */
export async function shrinkPicture(doc: Document, blob: Blob, width = PICTURE_WIDTH): Promise<Blob> {
  const win = doc.defaultView as (Window & { createImageBitmap?: typeof createImageBitmap }) | null;
  if (!win?.createImageBitmap) return blob;
  try {
    const bitmap = await win.createImageBitmap(blob);
    if (bitmap.width <= width) return blob;
    const canvas = doc.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    return small ?? blob;
  } catch {
    return blob;
  }
}

/** What the app fills in itself. */
export type FeedbackFacts = Pick<Feedback, "appVersion" | "kernelVersion" | "browser" | "screen" | "workspace">;

export interface FeedbackHooks {
  facts(): FeedbackFacts;
  /** A PNG of the 3D view as on screen (no panels, no dialogs), or null when there is none. */
  picture(): Promise<Blob | null>;
  /** The service's address ("" off SpindleLabs' own pages: then Send offers GitHub). */
  endpoint: string;
  /** Report a bug's side: what a Problem sends, and how. */
  bug: BugPartHooks;
  open(url: string): void;
  /** Called once a message is sent (counting it, usage-counts.ts). */
  onSent?: () => void;
  fetch?: typeof fetch;
}

const NOTE = "Your message goes privately to the SpindleLabs team, with the app and kernel versions, your browser, screen size and the lab you're in. Your design isn't sent. No account needed.";
const NOTE_GITHUB = "Feedback can't be sent privately from this page. Open on GitHub makes a public issue with your words (it needs a free GitHub account); your reply address and picture are left out.";

/** What each kind asks for in its box. */
const EXAMPLE: Record<FeedbackKind, string> = {
  idea: "What would make SpindleLabs better for you?",
  problem: "",
  praise: "What do you like?",
};

/**
 * The one form for a message to the team, in `doc`: what it is about (Idea, Problem, Like it), then that kind's part.
 * An idea or praise has one box, an optional reply address and the picture tick (off; when ticked, the picture shows
 * before it is sent), and never a design. A Problem has Report a bug's part (bug-report.ts). Words typed follow a
 * change of kind. A failed send keeps everything and offers GitHub. `show("problem")` is Report a bug: its design tick
 * starts on, as it always has; on a Problem chosen in the form it starts off, so a design only goes from there when asked.
 */
export function feedbackDialog(doc: Document, hooks: FeedbackHooks): { show(kind?: FeedbackKind): void; send(): Promise<void>; dialog: HTMLDialogElement } {
  const shell = dialogShell(doc, { id: "feedback", title: "Send feedback", className: "feedback bug-report" });
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const state = (s: "ready" | "busy" | "done") => {
    // What is being sent can't change under it; once sent there is only the answer to read.
    for (const e of [kinds, ...shell.body.querySelectorAll<HTMLElement>(".bug-report-field, .bug-report-tick")]) e.toggleAttribute("inert", s === "busy");
    kinds.hidden = s === "done";
  };

  const kinds = el("div", "feedback-kinds");
  kinds.setAttribute("role", "radiogroup");
  kinds.setAttribute("aria-label", "What is it about?");
  const kindButtons = FEEDBACK_KINDS.map((k) => {
    const b = el("button", "feedback-kind", k.label);
    b.type = "button";
    b.id = `feedback-kind-${k.id}`;
    b.dataset.kind = k.id;
    b.setAttribute("role", "radio");
    kinds.append(b);
    return b;
  });

  const field = el("label", "bug-report-field");
  field.append(el("span", undefined, "Your message"));
  const words = el("textarea");
  words.id = "feedback-words";
  words.rows = 4;
  words.maxLength = MAX_FEEDBACK_CHARS;
  field.append(words);

  const emailField = el("label", "bug-report-field feedback-email");
  emailField.append(el("span", undefined, "Your email, if you'd like a reply (optional)"));
  const email = el("input");
  email.id = "feedback-email";
  email.type = "email";
  email.autocomplete = "email";
  email.maxLength = MAX_EMAIL_CHARS;
  emailField.append(email);

  const tick = el("label", "bug-report-tick");
  const withPicture = el("input");
  withPicture.type = "checkbox";
  withPicture.id = "feedback-picture";
  tick.append(withPicture, el("span", undefined, "Include a picture of the 3D view"));
  const preview = el("img", "feedback-preview");
  preview.id = "feedback-preview";
  preview.alt = "The picture that will be sent";
  preview.hidden = true;

  const note = el("p", "bug-report-note", hooks.endpoint === "" ? NOTE_GITHUB : NOTE);
  note.id = "feedback-note";
  const { status, progress, say } = messageStatus(doc, "feedback", "Sending");
  const fields = el("div", "bug-report-part");
  fields.append(field, emailField, tick, preview, note, progress, status);
  const cancel = dialogButton(doc, "Cancel", "plain", "feedback-cancel");
  const github = dialogButton(doc, "Open on GitHub", "plain", "feedback-github");
  const go = dialogButton(doc, "Send", "main", "feedback-go");

  // The picture as it will be sent, taken when ticked (the view behind the dialog is what the person sees).
  let picture: { bytes: Uint8Array; url: string } | null = null;
  const dropPicture = () => {
    if (picture) doc.defaultView?.URL.revokeObjectURL(picture.url);
    picture = null;
    preview.hidden = true;
    preview.removeAttribute("src");
  };
  withPicture.addEventListener("change", async () => {
    dropPicture();
    if (!withPicture.checked) return;
    const blob = await hooks.picture().catch(() => null);
    if (!withPicture.checked) return;
    if (!blob) {
      withPicture.checked = false;
      say("There's no 3D view to take a picture of here.", "bad");
      return;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    picture = { bytes, url: doc.defaultView!.URL.createObjectURL(blob) };
    preview.src = picture.url;
    preview.hidden = false;
    if (bytes.length > MAX_PICTURE_BYTES) say("This picture is too big to send; your message will go without it.", "bad");
    else say("");
  });

  let mode: "send" | "done" = "send";
  const setMode = (m: typeof mode) => {
    mode = m;
    go.textContent = m === "send" ? (hooks.endpoint === "" ? "Open on GitHub" : "Send") : "Done";
    cancel.hidden = m === "done";
    github.hidden = true;
    fields.toggleAttribute("data-done", m === "done");
  };
  const make = (): Feedback => ({ kind, words: words.value, email: email.value, ...hooks.facts() });

  const openGithub = () => {
    const f = make();
    const refused = feedbackRefusal({ ...f, email: "" });
    if (refused) {
      say(refused, "bad");
      words.focus();
      return;
    }
    hooks.open(feedbackIssueUrl(f));
    shell.finish();
  };

  let busy = false;
  const send = async () => {
    if (busy) return;
    if (mode === "done") return shell.finish();
    if (hooks.endpoint === "") return openGithub();
    const made = feedbackPayload(make(), withPicture.checked ? picture : null);
    if ("refused" in made) {
      say(made.refused, "bad");
      (made.refused === FEEDBACK_BAD_EMAIL ? email : words).focus();
      return;
    }
    busy = true;
    go.disabled = true;
    github.hidden = true;
    say("Sending…");
    progress.hidden = false;
    state("busy");
    const answer = await sendFeedback(hooks.endpoint, made.payload, hooks.fetch);
    busy = false;
    go.disabled = false;
    progress.hidden = true;
    if ("sent" in answer) {
      words.value = "";
      email.value = "";
      withPicture.checked = false;
      dropPicture();
      setMode("done");
      const lostPicture = made.payload.picture !== null && !answer.pictureKept;
      say(`Thank you! Your message arrived${lostPicture ? " (the picture couldn't be kept this time)" : ""}.`);
      state("done");
      hooks.onSent?.();
    } else {
      // Everything typed stays; GitHub is offered beside Send, pressed by the person (a tab opened later is blocked).
      state("ready");
      github.hidden = false;
      say(`${answer.failed} Your message is still here: try again, or open it on GitHub (public).`, "bad");
    }
    go.focus();
  };

  const idea: MessagePart = {
    fields,
    buttons: [cancel, github, go],
    words,
    get busy() {
      return busy;
    },
    send,
    reset() {
      say("");
      setMode("send");
      // A picture taken last time is of the view as it was then: take it again if wanted.
      withPicture.checked = false;
      dropPicture();
    },
  };
  const bug = bugReportPart(doc, hooks.bug, { close: () => shell.finish(), state });
  let designChosen = false; // the person set the design tick themselves: it stays as they left it
  bug.include.addEventListener("change", () => (designChosen = true));
  let asked = false; // opened as Report a bug
  const startDesign = () => {
    if (!designChosen) bug.include.checked = asked;
    bug.showInclude();
  };

  const parts = [idea, bug];
  const partOf = (k: FeedbackKind) => (k === "problem" ? bug : idea);
  // Each part's buttons in a group of their own, so a part shows or hides whole.
  const groups = parts.map((p) => {
    const g = el("div", "feedback-buttons");
    g.append(...p.buttons);
    return g;
  });
  shell.body.append(kinds, ...parts.map((p) => p.fields));
  shell.foot.append(...groups);

  let kind: FeedbackKind = "idea";
  const setKind = (k: FeedbackKind) => {
    const [was, now] = [partOf(kind), partOf(k)];
    if (was !== now) now.words.value = was.words.value;
    kind = k;
    for (const b of kindButtons) {
      const on = b.dataset.kind === k;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    parts.forEach((p, i) => (p.fields.hidden = groups[i].hidden = p !== now));
    words.placeholder = EXAMPLE[k];
  };
  const choose = (k: FeedbackKind) => {
    if (k === "problem" && kind !== "problem") startDesign();
    setKind(k);
  };
  kinds.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".feedback-kind");
    if (b) choose(b.dataset.kind as FeedbackKind);
  });
  kinds.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = FEEDBACK_KINDS.findIndex((k) => k.id === kind);
    const next = FEEDBACK_KINDS[(at + step + FEEDBACK_KINDS.length) % FEEDBACK_KINDS.length].id;
    choose(next);
    kindButtons.find((b) => b.dataset.kind === next)?.focus();
  });

  setKind("idea");
  setMode("send");
  cancel.addEventListener("click", () => shell.finish());
  github.addEventListener("click", openGithub);
  go.addEventListener("click", () => void send());
  return {
    dialog: shell.dialog,
    send: () => partOf(kind).send(),
    show(k?: FeedbackKind) {
      // One still on its way is shown as it is.
      if (!parts.some((p) => p.busy)) {
        const next = k ?? (partOf(kind).words.value.trim() === "" ? "idea" : kind);
        // What is shown again with its words keeps its tick as it was.
        if (k || next !== "problem") {
          asked = k === "problem";
          startDesign();
        }
        setKind(next);
        for (const p of parts) p.reset();
        state("ready");
      }
      shell.show(partOf(kind).words);
    },
  };
}
