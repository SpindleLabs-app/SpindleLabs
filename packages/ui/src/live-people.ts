// The people row of a live design session (LV1e, docs/progress/live.md): a small pill floating at the top of the 3D
// view, there only while a session is on (or joining), never for someone working alone. Each person here is a circle
// in their session colour with their initials; the one holding the pen wears a pen badge; a dot says whether we are
// live (green), connecting or catching up (amber), or watching only because another kernel release is open (with a
// Reload button). A press opens the live panel (live-share.ts). Elements are kept by person, so only someone who has
// just arrived animates in, and nobody jumps about when the pen moves. Styles: apps/fission styles/live.css.

/**
 * The 32 session colours (colour 0-31 from the server), one per person in a session. Each carries white initials at
 * 4.8 : 1 or better (packages/ui test/live-people.test.ts works every pair out), the same in both themes, and
 * neighbours differ in hue by the golden angle (137.5 degrees) so the first few people are far apart.
 */
export const LIVE_COLOURS: readonly string[] = [
  "#d72f2f", "#198338", "#9d45dc", "#7e7218", "#1b7c90", "#d02883", "#328118", "#5a54de",
  "#b85523", "#18815a", "#be27cb", "#657a17", "#2574c3", "#d72b4e", "#198322", "#8854de",
  "#926b1c", "#187e7a", "#cb27a2", "#477e18", "#4f67de", "#ce3c27", "#198345", "#ab3ad9",
  "#767616", "#1f7aa1", "#d4286f", "#268319", "#6b54de", "#a75e20", "#188167", "#c325bc",
];

/** How long the pen takes to fly from one person's circle to the next when it changes hands (LV2a), ms. */
export const PEN_FLIGHT_MS = 200;

/** Most circles shown; the rest are a "+N". */
export const PEOPLE_SHOWN = 4;

export interface LivePersonView {
  id: string;
  name: string;
  initials: string;
  colour: number;
  me: boolean;
  owner: boolean;
  pen: boolean;
}

export interface LivePeopleView {
  phase: "off" | "starting" | "joining" | "on";
  people: readonly LivePersonView[];
  dot: "connecting" | "live" | "catching-up" | "watch-only";
}

export interface LivePeopleParts {
  /** The pill was pressed: open the live panel. */
  open(): void;
  /** Reload to join (another kernel release is open). */
  reload(): void;
  /** A timer (tests give their own); the returned function cancels it. */
  later?: (ms: number, run: () => void) => () => void;
}

/**
 * How long catching up must last before the dot turns amber, ms (LV2d). Each step someone makes is caught up in a
 * moment, so a shorter catch-up keeps the dot green: it never flickers amber on every change, only when the page is
 * really behind.
 */
export const CATCH_UP_SHOWN_MS = 600;

/** The few words beside an amber dot, short enough for a phone (the full sentence is the pill's label and tooltip). */
export const DOT_SHORT: Readonly<Partial<Record<LivePeopleView["dot"], string>>> = {
  connecting: "Connecting…",
  "catching-up": "Catching up…",
};

export const DOT_WORDS: Readonly<Record<LivePeopleView["dot"], string>> = {
  connecting: "Connecting…",
  live: "Live",
  "catching-up": "Catching up…",
  "watch-only": "Watching only: this page has an older version of SpindleLabs.",
};
export const JOINING_WORDS = "Joining the live session…";
export const RELOAD_LABEL = "Reload to join";

/** A person's colour (the first one for anything out of range). */
export const colourOf = (i: number) => LIVE_COLOURS[Number.isInteger(i) && i >= 0 && i < LIVE_COLOURS.length ? i : 0];

/** What a person's circle says to a screen reader and as a tooltip. */
export function personLabel(p: LivePersonView): string {
  const tags = [p.me ? "you" : "", p.owner ? "started it" : "", p.pen ? "has the pen" : ""].filter((t) => t);
  return tags.length ? `${p.name} (${tags.join(", ")})` : p.name;
}

/** What the whole pill says: who is here and that it opens the panel. */
export function rowLabel(v: LivePeopleView): string {
  if (v.phase === "joining" || v.phase === "starting") return JOINING_WORDS;
  const n = v.people.length;
  const who = n === 1 ? "Just you" : `${n} people`;
  const pen = v.people.find((p) => p.pen);
  const holder = pen ? (pen.me ? " You have the pen." : ` ${pen.name} has the pen.`) : "";
  return `${who} designing live. ${DOT_WORDS[v.dot]}${holder} Open the live session.`;
}

/** The pill. `render` shows a view; nothing shows while the phase is off. */
export function livePeople(doc: Document, parts: LivePeopleParts) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
    const e = doc.createElement(tag);
    e.className = cls;
    return e;
  };
  const element = make("div", "live-people");
  element.id = "live-people";
  element.hidden = true;
  const open = make("button", "live-people-open");
  open.type = "button";
  open.id = "live-people-open";
  const dot = make("span", "live-dot");
  dot.setAttribute("aria-hidden", "true");
  const faces = make("span", "live-faces");
  faces.setAttribute("aria-hidden", "true");
  const more = make("span", "live-avatar live-more");
  const joining = make("span", "live-joining");
  joining.textContent = "Joining…";
  const state = make("span", "live-dot-words");
  state.id = "live-dot-words";
  open.append(dot, faces, joining, state);
  const reload = make("button", "live-reload");
  reload.type = "button";
  reload.id = "live-reload";
  reload.textContent = RELOAD_LABEL;
  reload.title = "Reload this page to get the version of SpindleLabs the others have, then you can join in";
  reload.hidden = true;
  element.append(open, reload);
  open.addEventListener("click", () => parts.open());
  reload.addEventListener("click", () => parts.reload());

  /** Each person's circle, kept by id so only newcomers animate in. */
  const circles = new Map<string, HTMLSpanElement>();
  /** Who held the pen at the last render (among the circles shown), and how to end a flight still going. */
  let holderWas: string | null = null;
  let landing: (() => void) | null = null;
  const later = parts.later ?? ((ms: number, run: () => void) => {
    const t = setTimeout(run, ms);
    return () => clearTimeout(t);
  });
  /** The dot on screen, the last view rendered, and the wait before a catch-up shows amber. */
  let shownDot: LivePeopleView["dot"] = "connecting";
  let last: LivePeopleView | null = null;
  let amberWait: (() => void) | null = null;

  /**
   * The pen flies from where the last holder's badge was to the new holder's circle in PEN_FLIGHT_MS, so everyone sees
   * who has it now (LV2a). Not with reduced motion, and not when either circle isn't on screen: the badge just shows.
   */
  function fly(from: DOMRect, to: HTMLSpanElement) {
    landing?.(); // a flight still going ends at once (ending one already landed changes nothing)
    const view = doc.defaultView;
    if (view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const box = element.getBoundingClientRect();
    const end = to.getBoundingClientRect();
    if (!(from.width > 0) || !(end.width > 0)) return;
    // The badge's own place: its 14 px circle overhangs the person's circle by 3 px at the lower right.
    const at = (r: DOMRect) => [r.left - box.left + r.width - 11, r.top - box.top + r.height - 11];
    const [x0, y0] = at(from);
    const [x1, y1] = at(end);
    const pen = make("span", "live-pen-fly");
    pen.setAttribute("aria-hidden", "true");
    pen.style.setProperty("--live-colour", to.style.getPropertyValue("--live-colour"));
    pen.style.left = `${x1}px`;
    pen.style.top = `${y1}px`;
    to.classList.add("live-pen-landing");
    element.append(pen);
    const done = () => {
      pen.remove();
      to.classList.remove("live-pen-landing");
    };
    landing = done;
    if (typeof pen.animate !== "function") return done();
    const flight = pen.animate(
      [{ transform: `translate(${x0 - x1}px, ${y0 - y1}px) scale(1)` }, { transform: `translate(${(x0 - x1) / 2}px, ${(y0 - y1) / 2 - 8}px) scale(1.3)`, offset: 0.5 }, { transform: "translate(0, 0) scale(1)" }],
      { duration: PEN_FLIGHT_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
    flight.onfinish = done;
    flight.oncancel = done;
  }

  function circleFor(p: LivePersonView): HTMLSpanElement {
    let c = circles.get(p.id);
    if (!c) {
      c = make("span", "live-avatar live-arrive");
      c.dataset.person = p.id;
      c.addEventListener("animationend", () => c!.classList.remove("live-arrive"), { once: true });
      c.append(make("span", "live-initials"), make("span", "live-pen-badge"));
      circles.set(p.id, c);
    }
    c.style.setProperty("--live-colour", colourOf(p.colour));
    (c.firstChild as HTMLElement).textContent = p.initials;
    c.title = personLabel(p);
    c.classList.toggle("live-has-pen", p.pen);
    c.classList.toggle("live-me", p.me);
    return c;
  }

  /** The dot to show for `v`: a catch-up shows amber only once it has lasted CATCH_UP_SHOWN_MS after green. */
  function dotFor(v: LivePeopleView): LivePeopleView["dot"] {
    if (v.phase !== "on") return "connecting";
    if (v.dot !== "catching-up" || shownDot !== "live") return v.dot;
    amberWait ??= later(CATCH_UP_SHOWN_MS, () => {
      amberWait = null;
      const now = last!; // set by the render that started the wait
      if (now.phase === "on" && now.dot === "catching-up") {
        shownDot = "catching-up";
        paint(now);
      }
    });
    return "live";
  }

  function render(v: LivePeopleView) {
    last = v;
    const dotNow = dotFor(v);
    if (dotNow !== "live" || v.dot !== "catching-up") {
      amberWait?.();
      amberWait = null;
    }
    shownDot = dotNow;
    paint(v);
  }

  function paint(v: LivePeopleView) {
    const on = v.phase === "on";
    // Where the pen was, read before anything moves.
    // (The last holder's circle is still there: circles go only further down, and holderWas is always one shown.)
    const from = holderWas === null ? null : circles.get(holderWas)!.getBoundingClientRect();
    element.hidden = !(on || v.phase === "joining");
    element.dataset.phase = v.phase;
    element.dataset.dot = shownDot;
    const said = { ...v, dot: shownDot };
    open.setAttribute("aria-label", rowLabel(said));
    open.title = rowLabel(said);
    joining.hidden = on;
    state.textContent = (on && DOT_SHORT[shownDot]) || "";
    state.hidden = !state.textContent;
    reload.hidden = !(on && v.dot === "watch-only");
    const people = on ? v.people : [];
    // The pen holder is always among the circles shown, in their own place.
    const shown = people.slice(0, PEOPLE_SHOWN);
    const holder = people.find((p) => p.pen);
    if (holder && !shown.includes(holder)) shown[shown.length - 1] = holder;
    const keep = new Set(shown.map((p) => p.id));
    for (const [id, c] of circles) if (!keep.has(id)) (c.remove(), circles.delete(id));
    const want = shown.map(circleFor);
    if (people.length > shown.length) {
      more.textContent = `+${people.length - shown.length}`;
      want.push(more);
    }
    // In order, moving only what is out of place (a moved element would start its animation again).
    want.forEach((c, i) => {
      if (faces.children[i] !== c) faces.insertBefore(c, faces.children[i] ?? null);
    });
    while (faces.children.length > want.length) faces.lastChild!.remove();
    const now = on ? (shown.find((p) => p.pen)?.id ?? null) : null;
    if (now !== holderWas && now !== null && from) fly(from, circles.get(now)!);
    holderWas = now;
  }

  return { element, render };
}

export type LivePeopleRow = ReturnType<typeof livePeople>;
