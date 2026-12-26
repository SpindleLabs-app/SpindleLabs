// The live panel (LV1e): File > "Design live with others…" and a press on the people row open it. Before a session it
// says in two sentences what live design is and has one button, Start live session; during one it shows the join link
// with Copy link (the starter only: only they are given the link), who is here (the starter may remove someone), and
// Stop session (starter) or Leave (anyone else). Stop and Remove ask once, in place (Remove in the person's own row),
// never in a pop-up. Every refusal is said in plain words on the panel's status line. The requests are apps/fission
// live-session.ts's; this draws its view, on the shared frame (dialog-shell.ts). Styles: apps/fission styles/live.css.

import { dialogButton, dialogShell } from "./dialog-shell.ts";
import { colourOf, personLabel, type LivePersonView } from "./live-people.ts";

export const LIVE_TITLE = "Design live with others";
export const LIVE_NOTE = "Start a live session and send its link. Everyone who opens it sees each change as you make it, rebuilt on their own computer.";
export const LIVE_PEN_NOTE = "One person holds the pen and changes the design; everyone else watches it live. People sign in with Google to join.";
export const START_LABEL = "Start live session";
export const COPY_LABEL = "Copy link";
export const COPIED_LABEL = "Copied";
export const COPY_FAILED_WORDS = "Your browser wouldn't copy it. Select the link and copy it yourself.";
export const STOP_QUESTION = "Stop the live session for everyone? Nobody can join with its link again.";
/** Under "Here now (1)" when nobody else is in the session (LV2d): what to do next, in plain words. */
export const ALONE_OWNER = "Just you so far. Copy the link and send it to someone to design together.";
export const ALONE_MEMBER = "Nobody else is here right now.";
export const removeQuestion = (name: string) => `Remove ${name}? They can't join again with this link.`;
/** How long "Copied" shows before the button says Copy link again. */
export const COPIED_MS = 1600;

export interface LivePanelView {
  phase: "off" | "starting" | "joining" | "on";
  role: "owner" | "member" | null;
  designName: string;
  link: string | null;
  people: readonly LivePersonView[];
  words: string | null;
  busy: boolean;
}

export interface LivePanelParts {
  start(): void;
  stop(): void;
  leave(): void;
  remove(member: string): void;
  /** Copies text to the clipboard; false when the browser refuses. */
  copy(text: string): Promise<boolean>;
  /** The panel closed (its words can be forgotten). */
  closed(): void;
  /** A timer (tests give their own). */
  later?: (ms: number, run: () => void) => void;
}

export function livePanel(doc: Document, parts: LivePanelParts) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] => Object.assign(doc.createElement(tag), props);
  const later = parts.later ?? ((ms, run) => void setTimeout(run, ms));
  const shell = dialogShell(doc, {
    id: "live",
    title: LIVE_TITLE,
    className: "live-panel",
    size: "question",
    leave: () => (asking ? answerNo() : finish()), // Escape backs out of a question first
  });
  const { dialog, title, body, foot } = shell;

  // Before a session.
  const intro = el("div", { className: "live-intro" });
  intro.append(el("p", { className: "live-lead", textContent: LIVE_NOTE }), el("p", { className: "live-note", textContent: LIVE_PEN_NOTE }));
  const startButton = dialogButton(doc, START_LABEL, "main", "live-start");

  // During one.
  const during = el("div", { className: "live-during" });
  const linkRow = el("div", { className: "live-link-row" });
  const linkField = el("input", { id: "live-link", className: "live-link", readOnly: true, type: "text" });
  linkField.setAttribute("aria-label", "Join link");
  const copyButton = dialogButton(doc, COPY_LABEL, "main", "live-copy");
  linkRow.append(linkField, copyButton);
  const linkNote = el("p", { className: "live-note", textContent: "Anyone with this link can join and watch. Send it only to people you design with." });
  const hereHeading = el("h3", { id: "live-here", className: "live-heading" });
  const list = el("ul", { id: "live-list", className: "live-list" });
  list.setAttribute("aria-labelledby", "live-here");
  const alone = el("p", { id: "live-alone", className: "live-note live-alone" });
  const endButton = dialogButton(doc, "", "plain", "live-end");
  const ask = el("div", { id: "live-ask", className: "live-ask", hidden: true });
  ask.setAttribute("role", "group");
  const askWords = el("p", { id: "live-ask-words", className: "live-ask-words" });
  ask.setAttribute("aria-labelledby", askWords.id);
  const askYes = dialogButton(doc, "", "danger", "live-ask-yes");
  const askNo = dialogButton(doc, "Keep going", "plain", "live-ask-no");
  const answers = el("div", { className: "live-ask-answers" });
  answers.append(askNo, askYes);
  ask.append(askWords, answers);
  during.append(linkRow, linkNote, hereHeading, list, alone);

  const status = el("p", { id: "live-status", className: "live-status" });
  status.setAttribute("role", "status");
  body.append(intro, during, ask, status);
  foot.append(endButton, startButton);

  let view: LivePanelView = { phase: "off", role: null, designName: "", link: null, people: [], words: null, busy: false };
  /** The question asked in place: stop, or remove someone (by id). */
  let asking: { kind: "stop" } | { kind: "remove"; id: string; name: string } | null = null;
  let copyNote: string | null = null;
  let copied = 0;

  function finish() {
    shell.finish();
  }
  // Close closes, whatever is being asked (`leave` above would only answer it).
  shell.head.addEventListener("click", (e) => e.target === shell.close && (asking = null), true);
  dialog.addEventListener("close", () => {
    asking = null;
    copyNote = null;
    parts.closed();
  });
  startButton.addEventListener("click", () => parts.start());
  copyButton.addEventListener("click", async () => {
    if (!view.link) return;
    const mine = ++copied;
    const ok = await parts.copy(view.link);
    if (mine !== copied) return;
    if (!ok) {
      copyNote = COPY_FAILED_WORDS;
      linkField.focus();
      linkField.select();
      return render(view);
    }
    copyNote = null;
    copyButton.textContent = COPIED_LABEL;
    copyButton.classList.add("live-done");
    later(COPIED_MS, () => {
      if (mine !== copied) return;
      copyButton.textContent = COPY_LABEL;
      copyButton.classList.remove("live-done");
    });
    render(view);
  });
  linkField.addEventListener("focus", () => linkField.select());
  endButton.addEventListener("click", () => {
    if (view.role === "owner") {
      asking = { kind: "stop" };
      render(view);
      askNo.focus();
    } else parts.leave();
  });
  askYes.addEventListener("click", () => {
    const a = asking;
    asking = null;
    if (a?.kind === "stop") parts.stop();
    else if (a?.kind === "remove") parts.remove(a.id);
    render(view);
  });
  askNo.addEventListener("click", answerNo);
  /** Keep going, or Keep them: the question goes, and what asked it has the focus again. */
  function answerNo() {
    const was = asking;
    asking = null;
    render(view);
    const from = was?.kind === "remove" ? [...list.children].find((li) => (li as HTMLElement).dataset.person === was.id)?.querySelector<HTMLElement>(".live-remove") : endButton;
    (from ?? endButton).focus();
  }

  /** One row per person; the starter sees Remove beside everyone else. */
  function row(p: LivePersonView): HTMLLIElement {
    const li = el("li", { className: "live-person" });
    li.dataset.person = p.id;
    if (asking?.kind === "remove" && asking.id === p.id) {
      li.append(ask); // in place of the row's contents
      return li;
    }
    const face = el("span", { className: "live-avatar" });
    face.style.setProperty("--live-colour", colourOf(p.colour));
    face.setAttribute("aria-hidden", "true");
    face.append(el("span", { className: "live-initials", textContent: p.initials }), el("span", { className: "live-pen-badge" }));
    face.classList.toggle("live-has-pen", p.pen);
    const who = el("span", { className: "live-who", textContent: personLabel(p) });
    li.append(face, who);
    if (view.role === "owner" && !p.me) {
      const remove = dialogButton(doc, "Remove");
      remove.classList.add("live-remove");
      remove.setAttribute("aria-label", `Remove ${p.name}`);
      remove.disabled = view.busy;
      remove.addEventListener("click", () => {
        asking = { kind: "remove", id: p.id, name: p.name };
        render(view);
        askNo.focus();
      });
      li.append(remove);
    }
    return li;
  }

  function render(v: LivePanelView) {
    view = v;
    const on = v.phase === "on";
    if (!on) asking = null;
    if (asking?.kind === "remove" && !v.people.some((p) => p.id === (asking as { id: string }).id)) asking = null;
    title.textContent = on ? `Live: ${v.designName}` : LIVE_TITLE;
    intro.hidden = on;
    during.hidden = !on;
    startButton.hidden = on;
    startButton.disabled = v.phase !== "off";
    startButton.textContent = v.phase === "starting" ? "Starting…" : v.phase === "joining" ? "Joining…" : START_LABEL;
    startButton.setAttribute("aria-busy", String(v.phase === "starting"));
    linkRow.hidden = linkNote.hidden = !v.link;
    // Emptied when there is no link (the session ended, or we only joined), so a new session never shows the old one.
    // The same text again leaves a selection made for copying by hand alone (the HTML rule for setting a value).
    linkField.value = v.link ?? "";
    hereHeading.textContent = `Here now (${v.people.length})`;
    const answering = ask.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    if (asking?.kind !== "remove") status.before(ask);
    list.replaceChildren(...v.people.map(row));
    alone.hidden = !(on && v.people.length === 1 && v.people[0].me);
    // "Copy the link" only beside a link to copy (the starter's).
    alone.textContent = v.link ? ALONE_OWNER : ALONE_MEMBER;
    endButton.textContent = v.role === "owner" ? "Stop session" : "Leave session";
    endButton.disabled = v.busy;
    endButton.hidden = !on || asking !== null;
    ask.hidden = asking === null;
    if (asking) {
      askWords.textContent = asking.kind === "stop" ? STOP_QUESTION : removeQuestion(asking.name);
      askYes.textContent = asking.kind === "stop" ? "Stop for everyone" : "Remove";
      askNo.textContent = asking.kind === "stop" ? "Keep going" : "Keep them";
    }
    askYes.disabled = v.busy;
    if (asking) answering?.focus(); // the row it is in was drawn again under it
    const words = copyNote ?? v.words;
    status.textContent = words ?? "";
    status.hidden = !words;
  }

  return {
    element: dialog,
    render,
    show() {
      // A fresh open never shows an earlier question or copy note.
      asking = null;
      copyNote = null;
      render(view);
      shell.show(view.phase === "off" ? startButton : view.link ? copyButton : null);
    },
    close: finish,
    get open() {
      return dialog.open;
    },
  };
}

export type LivePanel = ReturnType<typeof livePanel>;
