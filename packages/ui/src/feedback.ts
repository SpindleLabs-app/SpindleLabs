// Feedback (Ben, 2026-12-10, launch): a short message from anyone using the
// app, with an optional picture of the 3D view and the versions, sent to the
// same private service as Report a bug (supabase/functions/bug-report, which
// files it in the private bug-reports repo, where Ben reads it on GitHub's
// website). Nothing about the person goes unless they choose it: the picture
// is unticked by default and shown before it is sent, and a reply address is
// only there when they type one. The service limits how often one sender may
// send (5 an hour, 15 a day, shared with bug reports). Pure, but for the
// dialog (`feedbackDialog`) and `shrinkPicture`. Styles: styles/feedback.css,
// on top of bug-report.css (the dialog carries both classes).

import { closeOnBackdrop } from "./backdrop.ts";
import { ISSUES_NEW } from "./bug-report.ts";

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
  /** Opens Report a bug (for a problem with a design). */
  onBug?: () => void;
  open(url: string): void;
  /** Called once a message is sent (counting it, usage-counts.ts). */
  onSent?: () => void;
  fetch?: typeof fetch;
}

const NOTE = "Your message goes privately to the SpindleLabs team, with the app and kernel versions, your browser and screen size. Your design is never sent. No account needed.";
const NOTE_GITHUB = "Feedback can't be sent privately from this page. Open on GitHub makes a public issue with your words (it needs a free GitHub account); your reply address and picture are left out.";

/**
 * The Feedback dialog in `doc`: what it is about (Idea, Problem, Like it), one box, an optional reply address, the
 * picture tick (off; when ticked, the picture shows before it is sent), a note saying exactly what goes, and Send.
 * A failed send keeps everything and offers GitHub. Styled as Report a bug, with styles/feedback.css.
 */
export function feedbackDialog(doc: Document, hooks: FeedbackHooks): { show(kind?: FeedbackKind): void; send(): Promise<void>; dialog: HTMLDialogElement } {
  const dialog = Object.assign(doc.createElement("dialog"), { id: "feedback", className: "settings bug-report feedback" });
  dialog.setAttribute("aria-labelledby", "feedback-title");
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const header = el("header", "settings-head");
  const h2 = el("h2", undefined, "Send feedback");
  h2.id = "feedback-title";
  header.append(h2);
  const body = el("div", "settings-body bug-report-body feedback-body");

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
  let kind: FeedbackKind = "idea";
  const bugHint = el("p", "feedback-bug-hint");
  bugHint.id = "feedback-bug-hint";
  const setKind = (k: FeedbackKind) => {
    kind = k;
    for (const b of kindButtons) {
      const on = b.dataset.kind === k;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    bugHint.hidden = !(k === "problem" && hooks.onBug);
  };
  kinds.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".feedback-kind");
    if (b) setKind(b.dataset.kind as FeedbackKind);
  });
  kinds.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = FEEDBACK_KINDS.findIndex((k) => k.id === kind);
    const next = FEEDBACK_KINDS[(at + step + FEEDBACK_KINDS.length) % FEEDBACK_KINDS.length].id;
    setKind(next);
    kindButtons.find((b) => b.dataset.kind === next)?.focus();
  });
  if (hooks.onBug) {
    bugHint.append("Is it about one design? ");
    const toBug = el("button", "feedback-link", "Report a bug");
    toBug.type = "button";
    toBug.id = "feedback-to-bug";
    toBug.addEventListener("click", () => {
      dialog.close();
      hooks.onBug?.();
    });
    bugHint.append(toBug, " sends it with your design, so we can see it.");
  }

  const field = el("label", "bug-report-field");
  field.append(el("span", undefined, "Your message"));
  const words = el("textarea");
  words.id = "feedback-words";
  words.rows = 4;
  words.maxLength = MAX_FEEDBACK_CHARS;
  words.placeholder = "What would make SpindleLabs better for you?";
  field.append(words);

  const emailField = el("label", "bug-report-field feedback-email");
  emailField.append(el("span", undefined, "Email, only if you'd like a reply (optional)"));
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

  const note = el("p", "bug-report-note");
  note.id = "feedback-note";
  const status = el("p", "bug-report-status");
  status.id = "feedback-status";
  status.setAttribute("role", "status");
  const progress = el("div", "bug-report-progress");
  progress.setAttribute("role", "progressbar");
  progress.setAttribute("aria-label", "Sending");
  progress.hidden = true;
  progress.append(el("span", "bug-report-progress-run"));
  const actions = el("div", "bug-report-actions");
  const cancel = el("button", "close", "Cancel");
  cancel.type = "button";
  cancel.id = "feedback-cancel";
  const github = el("button", "close feedback-github", "Open on GitHub");
  github.type = "button";
  github.id = "feedback-github";
  github.hidden = true;
  const go = el("button", "settings-action bug-report-go");
  go.type = "button";
  go.id = "feedback-go";
  actions.append(cancel, github, go);
  body.append(kinds, bugHint, field, emailField, tick, preview, note, progress, status);
  dialog.append(header, body, actions);
  doc.body.append(dialog);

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
      status.textContent = "There's no 3D view to take a picture of here.";
      return;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    picture = { bytes, url: doc.defaultView!.URL.createObjectURL(blob) };
    preview.src = picture.url;
    preview.hidden = false;
    status.textContent = bytes.length > MAX_PICTURE_BYTES ? "This picture is too big to send; your message will go without it." : "";
  });

  let mode: "send" | "done" = "send";
  const setMode = (m: typeof mode) => {
    mode = m;
    go.textContent = m === "send" ? (hooks.endpoint === "" ? "Open on GitHub" : "Send") : "Done";
    note.textContent = hooks.endpoint === "" ? NOTE_GITHUB : NOTE;
    status.classList.toggle("bug-report-calm", m === "done");
  };
  const make = (): Feedback => ({ kind, words: words.value, email: email.value, ...hooks.facts() });

  const openGithub = () => {
    const f = make();
    const refused = feedbackRefusal({ ...f, email: "" });
    if (refused) {
      status.textContent = refused;
      words.focus();
      return;
    }
    hooks.open(feedbackIssueUrl(f));
    dialog.close();
  };

  let busy = false;
  const send = async () => {
    if (busy) return;
    if (mode === "done") {
      dialog.close();
      return;
    }
    if (hooks.endpoint === "") return openGithub();
    const made = feedbackPayload(make(), withPicture.checked ? picture : null);
    if ("refused" in made) {
      status.textContent = made.refused;
      (made.refused === FEEDBACK_BAD_EMAIL ? email : words).focus();
      return;
    }
    busy = true;
    go.disabled = true;
    github.hidden = true;
    status.textContent = "Sending…";
    status.classList.add("bug-report-calm");
    progress.hidden = false;
    const answer = await sendFeedback(hooks.endpoint, made.payload, hooks.fetch);
    busy = false;
    go.disabled = false;
    progress.hidden = true;
    status.classList.remove("bug-report-calm");
    if ("sent" in answer) {
      words.value = "";
      email.value = "";
      withPicture.checked = false;
      dropPicture();
      setMode("done");
      const lostPicture = made.payload.picture !== null && !answer.pictureKept;
      status.textContent = `Thank you! Your message arrived${lostPicture ? " (the picture couldn't be kept this time)" : ""}.`;
      hooks.onSent?.();
    } else {
      // Everything typed stays; GitHub is offered beside Send, pressed by the person (a tab opened later is blocked).
      github.hidden = false;
      status.textContent = `${answer.failed} Your message is still here: try again, or open it on GitHub (public).`;
    }
  };

  setKind("idea");
  setMode("send");
  cancel.addEventListener("click", () => dialog.close());
  github.addEventListener("click", openGithub);
  closeOnBackdrop(dialog, () => dialog.close());
  dialog.addEventListener("keydown", (e) => e.stopPropagation());
  dialog.addEventListener("close", () => {
    if (mode === "done") setMode("send");
  });
  go.addEventListener("click", () => void send());
  return {
    dialog,
    send,
    show(k?: FeedbackKind) {
      if (k) setKind(k);
      if (mode === "done") setMode("send");
      status.textContent = "";
      github.hidden = true;
      // A picture taken last time is of the view as it was then: take it again if wanted.
      withPicture.checked = false;
      dropPicture();
      dialog.showModal();
      words.focus();
    },
  };
}
