// The pen in a live design session (LV2a, docs/progress/live.md), the page's parts only: there only while a session
// is on, never for someone working alone. One pen per design: whoever holds it changes the design, everyone else sees
// each change live. What to offer is worked out elsewhere (packages/live pen-offer.ts, through the app's live session);
// this draws it.
//
// - The pen button, in the people row before the Show eye: one tap does what the pen offers now (Ask Ada for the pen,
//   Stop asking, Take the pen, Take the pen back, Hand the pen to Sam). A pen glyph in the row's ink; pressed while
//   asking. Hidden when there is nothing to offer (holding, nobody asking).
// - The pen chip, under the people row (the look chip moves down below it): what needs a word, with at most one
//   button: "Sam asks for the pen" (Hand over), "Asked Ada for the pen" (Stop asking), "Ada hasn't edited for a minute"
//   (Take the pen), "Ada's connection dropped" (Take the pen). A short note ("You have the pen", "Ada took the pen
//   back") takes its place for a few seconds, with no button. Never a pop-up, never a sound; it waits while a request
//   is on its way. The asker's name is highlighted, and pressing it shows their email beside the words, pressing again
//   hides it (Ben, 12 Dec); with no email known it is highlighted only.
// Styles: apps/fission styles/live.css.

/** A pen request, as the app's live session takes it (packages/live PenTap). */
export type PenTapView = { action: "ask" | "cancel" | "take" | "release" } | { action: "give"; to: string };

/** What the pen offers (packages/live PenOffer), and the note to show for a moment. */
export interface LivePenView {
  phase: "off" | "starting" | "joining" | "on";
  pen: {
    button: { tap: PenTapView; label: string; pressed: boolean } | null;
    chip: { kind: string; words: string; act: { tap: PenTapView; label: string } | null; who?: { id: string; name: string } } | null;
  } | null;
  penNote: { id: number; words: string } | null;
  penBusy: boolean;
  /** The people here, for the named person's email (null: not known). */
  people?: readonly { id: string; email: string | null }[];
}

export interface PenParts {
  /** A tap on the pen button or the chip's button. */
  tap(t: PenTapView): void;
}

/** The pen button and the pen chip. */
export function penControls(doc: Document, parts: PenParts) {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "live-pen";
  button.id = "live-pen";
  button.hidden = true;
  const glyph = doc.createElement("span");
  glyph.className = "live-pen-glyph";
  glyph.setAttribute("aria-hidden", "true");
  button.append(glyph);

  const chip = doc.createElement("div");
  chip.className = "live-pen-chip";
  chip.id = "live-pen-chip";
  chip.setAttribute("role", "status");
  chip.hidden = true;
  const words = doc.createElement("span");
  words.className = "live-pen-words";
  const email = doc.createElement("span");
  email.className = "live-pen-email";
  email.hidden = true;
  const act = doc.createElement("button");
  act.type = "button";
  act.className = "live-pen-act";
  act.id = "live-pen-act";
  chip.append(words, email, act);
  /** Whose email is open (their member id), or null. */
  let emailOf: string | null = null;

  let buttonTap: PenTapView | null = null;
  let chipTap: PenTapView | null = null;
  /** What the chip last dropped in for (null when hidden). */
  let shown: string | number | null = null;
  button.addEventListener("click", () => {
    if (buttonTap && !button.disabled) parts.tap(buttonTap);
  });
  act.addEventListener("click", () => {
    if (chipTap && !act.disabled) parts.tap(chipTap);
  });

  function showEmail(address: string | null) {
    email.hidden = emailOf === null || address === null;
    email.textContent = email.hidden ? "" : (address ?? "");
  }

  function render(v: LivePenView) {
    const offer = v.phase === "on" ? v.pen : null;
    const b = offer?.button ?? null;
    buttonTap = b?.tap ?? null;
    button.hidden = !b;
    button.disabled = v.penBusy;
    if (b) {
      button.setAttribute("aria-label", b.label);
      button.title = b.label;
      button.setAttribute("aria-pressed", String(b.pressed));
      button.dataset.action = b.tap.action;
    }
    const note = v.phase === "on" ? v.penNote : null;
    const say = note ? { kind: "note", words: note.words, act: null, key: note.id } : offer?.chip ? { ...offer.chip, key: `${offer.chip.kind} ${offer.chip.words}` } : null;
    chipTap = say?.act?.tap ?? null;
    chip.hidden = !say;
    act.disabled = v.penBusy;
    if (!say) {
      delete chip.dataset.kind;
      shown = null;
      emailOf = null;
      showEmail(null);
      return;
    }
    act.hidden = !say.act;
    if (say.act) act.textContent = say.act.label;
    chip.dataset.kind = say.kind;
    const who = "who" in say && say.who && say.words.startsWith(say.who.name) ? say.who : null;
    const address = who ? (v.people?.find((p) => p.id === who.id)?.email ?? null) : null;
    if (!who || !address || emailOf !== who.id) emailOf = null;
    if (!who) words.textContent = say.words;
    else {
      // The name first, highlighted: a button showing their email when there is one, else only highlighted.
      const name = doc.createElement(address ? "button" : "span");
      name.className = "live-pen-who";
      name.textContent = who.name;
      if (address) {
        const b = name as HTMLButtonElement;
        b.type = "button";
        b.title = `Show ${who.name}'s email`;
        b.setAttribute("aria-expanded", String(emailOf === who.id));
        b.addEventListener("click", () => {
          emailOf = emailOf === who.id ? null : who.id;
          b.setAttribute("aria-expanded", String(emailOf === who.id));
          showEmail(address);
        });
      }
      words.replaceChildren(name, doc.createTextNode(say.words.slice(who.name.length)));
    }
    showEmail(address);
    // Drops in when it appears or says something new; the same words again (a re-render) don't move it.
    if (say.key !== shown) {
      chip.classList.remove("live-pen-in");
      void chip.offsetWidth; // a fresh start for the animation
      chip.classList.add("live-pen-in");
      shown = say.key;
    }
  }

  return { button, chip, render };
}

export type PenControls = ReturnType<typeof penControls>;
