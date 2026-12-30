// The home screen (U6b): what the app can open on, over the project it has open. A "Carry on with …" card for the
// project last worked on, New and Open file (no Upload STL until STL files can really be opened), a search by name, the projects kept in this browser with a
// workspace filter (a press on one opens it; Rename and Delete are in its "…" menu and ask in the row's place), and the guide. It is behind the shell's HOME_SCREEN switch (apps/fission/home.config.mjs), off
// until released. The shell (apps/fission main.ts) does the opening, renaming, deleting and starting; this file is
// the screen, its words, and the pure rules for search, filter and the card (tested by hand in test/home-screen.test.ts).
// Styles: src/styles/home-screen.css.
import { savedWhen } from "./project-list.ts";
import { homeBackdrop, motionChoiceOf, type MotionChoice, type Surface } from "./home-backdrop.ts";
import { brandMark } from "./brand-mark.ts";
import { iconSvg, type IconName } from "./icons.ts";
import { labMark } from "./lab-mark.ts";
import { focusQuietly } from "./key-focus.ts";
import { menuButton } from "./menu-button.ts";

/** What the screen needs of a kept project (@fission/storage ProjectSummary). */
export interface HomeProject {
  id: string;
  name: string;
  modified: Date;
  /** When it was last opened or saved. */
  touched?: Date;
  /** The workspaces with work in them. */
  works?: readonly string[];
  /** Set when its summary can't be read (the project may still open). */
  problem?: string;
}

export interface HomeRow {
  id: string;
  name: string;
  when: string;
  works: readonly string[];
  open: boolean;
  problem: boolean;
}

/** The last time a project was used: opened or saved, else its save time. */
export const usedAt = (p: HomeProject): Date => p.touched ?? p.modified;

/** The rows, most recently used first (ties keep the store's order). Pure. */
export function homeRows(kept: readonly HomeProject[], openId: string | null, now: Date): HomeRow[] {
  const at = (p: HomeProject) => (Number.isNaN(usedAt(p).getTime()) ? 0 : usedAt(p).getTime());
  return kept
    .map((p, i) => ({ p, i }))
    .sort((a, b) => at(b.p) - at(a.p) || a.i - b.i)
    .map(({ p }) => {
      const problem = p.problem !== undefined;
      const when = problem ? "Its details can't be read; it may still open" : savedWhen(usedAt(p), now).replace(/^Saved/, "Last used");
      return { id: p.id, name: problem ? "A project whose name can't be read" : p.name || "Untitled", when, works: problem ? [] : [...(p.works ?? [])], open: p.id === openId, problem };
    });
}

/**
 * The rows whose name holds `query` (case-insensitive, trimmed; empty means all) and, when `workspace` is set, that
 * have work in it. A project whose details can't be read matches no search (its name is unknown) but shows in the filter-free list.
 */
export function filterRows(rows: readonly HomeRow[], query: string, workspace: string | null): HomeRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (q === "" || (!r.problem && r.name.toLowerCase().includes(q))) && (workspace === null || r.works.includes(workspace)));
}

/** The workspaces any row has work in, in first-seen order: the filter's choices. */
export const workspacesIn = (rows: readonly HomeRow[]): string[] => [...new Set(rows.flatMap((r) => r.works))];

/** The project the card offers: the most recently used one that can be read (rows come most recent first). */
export const carryOnRow = (rows: readonly HomeRow[]): HomeRow | null => rows.find((r) => !r.problem) ?? null;

/**
 * The list's rows: `filterRows`, less the open project while the card shows it and nothing is searched or filtered, so it
 * is listed once (clutter audit 2026-12-11: the card and a row both said "Carry on"). Its row adds nothing then (the open
 * project gets no Rename or Delete); a card project that isn't open keeps its row for those, and a search finds the open one.
 */
export function listedRows(rows: readonly HomeRow[], query: string, workspace: string | null): HomeRow[] {
  const shown = filterRows(rows, query, workspace);
  const carry = carryOnRow(rows);
  if (query.trim() !== "" || workspace !== null || carry === null || !carry.open) return shown;
  return shown.filter((r) => r !== carry);
}

export const HOME_NO_PROJECTS = "Nothing is kept in this browser yet. Start a new project, or open a file.";
export const HOME_NO_MATCH = "No project matches. Clear the search or the workspace filter.";
export const MAX_NAME = 100;

export interface HomeParts {
  list(): Promise<HomeProject[]>;
  openId(): string | null;
  /**
   * The name of the design open behind the screen when there is something in it to go back to, kept or not; null for an
   * untouched empty one (no "Back to …" then). Left out: the open project's name in the list.
   */
  openName?(): string | null;
  open(id: string, modified: Date | null): Promise<void>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  newProject(): Promise<void> | void;
  /** Clicks the shell's file chooser (the Open button's). */
  chooseFile(): void;
  showGuide(): void;
  workspaceTitle(id: string): string;
  /**
   * The open project's edges as pairs of x y z points, for the turning picture behind the screen. Asked about once a second
   * while the screen is up, only when the "Carry on with" project is the open one (the others are not loaded). Null: a
   * neutral shape.
   */
  outline?(): ArrayLike<number> | null;
  /** The open project's triangles, for painting the picture solid (asked with `outline`). Null or left out: lines only. */
  surface?(): Surface | null;
  /**
   * Settles once the open project is shown (built and drawn, or found to have no body): the picture waits for it, at most
   * SHAPE_WAIT_MS, so it never shows the simple parts and then jumps to the design. Left out: no wait.
   */
  shown?(): Promise<void>;
  /**
   * Where the picture's motion choice is kept (the browser's settings, shared with Settings > Appearance): read each time the
   * screen shows, written on Pause, Play and the suggested gentle motion. Left out: it follows the computer each time.
   */
  motion?: { read(): unknown; keep(choice: MotionChoice): void };
  now?: () => Date;
  /** Finished designs to open and take apart, each a picture with its name. Left out: none. */
  examples?: readonly HomeExample[];
  /** The labs that work today, as tiles; `openLab` goes to one with the project that is open. Left out: none. */
  labs?: readonly { id: string; title: string; detail?: string }[];
  openLab?(id: string): void;
  /** A small picture of a kept project (a data URL), or null for none. Left out: each row has its lab's mark. */
  picture?(id: string): Promise<string | null>;
}

export interface HomeExample {
  id: string;
  name: string;
  note: string;
  picture: string;
  open(): Promise<void> | void;
}

/** The longest the picture waits for the open project before it shows the simple parts (the design follows when it comes). */
export const SHAPE_WAIT_MS = 4000;

/** The fold icon's names (for screen readers and its tooltip): folding the screen away, and bringing it back. */
/** The one word under each of the small icons, where the rail has room for it (home-screen.css). */
const ICON_WORDS: Partial<Record<IconName, string>> = { guide: "Guide", pause: "Pause", play: "Play", fold: "Hide", unfold: "Show" };

export const FOLD_WORDS = { fold: "Fold the screen away to watch the background", unfold: "Bring the screen back" } as const;

export interface HomeScreen {
  show(): Promise<void>;
  hide(): void;
  readonly shown: boolean;
  readonly element: HTMLElement;
  /**
   * For browser checks only (the shell's `?test-hooks`): turns these edges behind the screen in place of the open
   * project's, for a design the app can't open yet (an STL); null goes back to the project's.
   */
  showStandIn(lines: ArrayLike<number> | null, surface?: Surface | null): void;
  /** For browser checks only (`?test-hooks`): the background's angle and frames on its canvas, each frame `extraMs` slower (Backdrop `probe`). */
  probeBackdrop(extraMs: number): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The screen, appended to `doc`'s body (id `home`), hidden until `show`. */
export function homeScreen(doc: Document, parts: HomeParts): HomeScreen {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}): HTMLElementTagNameMap[K] => Object.assign(doc.createElement(tag), props);
  const root = el("section", { id: "home", className: "home-screen", hidden: true });
  root.setAttribute("aria-labelledby", "home-title");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  const title = el("h1", { id: "home-title", className: "home-title", textContent: "SpindleLabs" });
  const card = el("div", { id: "home-card", className: "home-card", hidden: true }); // until the list is in
  const actions = el("div", { className: "home-actions" });
  const button = (id: string, text: string, run: () => void, extra = "") => {
    const b = el("button", { type: "button", id, className: `home-button ${extra}`.trim(), textContent: text });
    b.addEventListener("click", run);
    return b;
  };
  const search = el("input", { id: "home-search", className: "home-search", type: "search", placeholder: "Search by name", maxLength: 100 });
  search.setAttribute("aria-label", "Search projects by name");
  const filter = el("select", { id: "home-filter", className: "home-filter" });
  filter.setAttribute("aria-label", "Show projects with work in");
  const status = el("p", { id: "home-status", className: "home-status" });
  status.setAttribute("role", "status"); // read out as it changes
  const items = el("ul", { id: "home-items", className: "home-items" });
  const find = el("div", { className: "home-find" });
  find.append(search, filter);
  const links = el("div", { className: "home-links" });
  /** Shows icon `icon` alone on `b`, `name` its name for screen readers and its tooltip. */
  const setIcon = (b: HTMLButtonElement, icon: IconName, name: string) => {
    b.dataset.word = ICON_WORDS[icon] ?? "";
    if (b.dataset.icon === icon && b.getAttribute("aria-label") === name) return;
    b.replaceChildren(iconSvg(doc, icon, 20));
    b.dataset.icon = icon;
    b.setAttribute("aria-label", name);
    b.title = name;
  };
  const iconButton = (id: string, icon: IconName, name: string, run: () => void) => {
    const b = button(id, "", run, "home-icon");
    setIcon(b, icon, name);
    return b;
  };
  // Small icons under the list (Ben, 2026-11-16: smaller): the guide as a book, and the picture's Pause or Play beside it
  // (WCAG 2.2.2: anything moving for more than 5 seconds can be paused). Full and gentle motion are Settings' choices; gentle
  // motion is suggested here only where drawing the picture has been too slow.
  const guide = iconButton("home-guide", "guide", "How SpindleLabs works (the guide)", () => (hide(), parts.showGuide()));
  const motionButton = iconButton("home-motion", "pause", "Pause the background", () => pressMotion());
  const tip = el("span", { id: "home-motion-tip", className: "home-motion-tip" });
  tip.setAttribute("role", "status");
  tip.append(
    el("span", { textContent: "The background is slowing this computer down." }),
    button("home-gentle", "Use gentle motion", () => useGentle(), "home-link"),
    button("home-gentle-no", "Not now", () => ((tipDismissed = true), paintMotion()), "home-link"),
  );
  // Fold (Ben, 2026-11-16: "a little fold button for the UI next to the pause and book so if you want you can observe the
  // background"): everything but the picture and the icons fades away, the icons staying where they were; the same icon,
  // Escape or a press anywhere else brings it back.
  const foldButton = iconButton("home-fold", "fold", FOLD_WORDS.fold, () => setFolded(!folded));
  motionButton.hidden = foldButton.hidden = tip.hidden = true;
  links.append(guide, motionButton, foldButton, tip);
  const close = button("home-close", "", () => hide(), "home-close");
  close.hidden = true;
  const backdropCanvas = el("canvas", { className: "home-backdrop" });
  backdropCanvas.setAttribute("aria-hidden", "true");
  const scrim = el("div", { className: "home-scrim" });
  scrim.setAttribute("aria-hidden", "true");
  const win = doc.defaultView as Window & typeof globalThis;
  /** The screen folded away, the picture alone with the icons. */
  let folded = false;
  // It waits (draws nothing) until the list is painted and the design is here, then fades in already in place. Folded, the
  // whole window is its room, so the design glides to the middle.
  const backdrop = homeBackdrop(backdropCanvas, { win, doc, room: () => (folded ? 0 : links.getBoundingClientRect().bottom), waits: true, first: 1, changed: () => paintMotion() });
  function setFolded(next: boolean) {
    if (next === folded) return;
    folded = next;
    root.classList.toggle("home-folded", folded);
    setIcon(foldButton, folded ? "unfold" : "fold", folded ? FOLD_WORDS.unfold : FOLD_WORDS.fold);
    backdrop.redraw(); // a still picture is drawn again in its new room (a moving one glides there)
  }
  /** The motion it had before it was paused, so Play brings that back. */
  let beforePause: MotionChoice = "system";
  /** Not now was pressed on the gentle motion suggestion (until the page closes). */
  let tipDismissed = false;
  /** The controls follow the picture: shown once it is (never while it waits or where it can't be drawn), saying what a press does. */
  function paintMotion() {
    const up = backdropCanvas.dataset.ready === "yes" && backdrop.mode !== "off";
    const moving = backdrop.mode === "live";
    motionButton.hidden = foldButton.hidden = !up;
    if (!up) setFolded(false); // nothing to watch
    setIcon(motionButton, moving ? "pause" : "play", moving ? "Pause the background" : "Play the background");
    // Gentle motion is suggested only where drawing the picture has been too slow, and never when it is already what
    // the person wants (chosen, or asked for by the computer) or paused.
    const gentleWanted = backdrop.choice === "gentle" || (backdrop.choice === "system" && backdrop.lessMotion);
    tip.hidden = !(up && backdrop.slowed && !tipDismissed && !gentleWanted && backdrop.choice !== "still");
  }
  const keep = () => {
    try {
      parts.motion?.keep(backdrop.choice);
    } catch {
      // not kept (storage refused): it still holds until the page closes
    }
  };
  function pressMotion() {
    if (backdrop.mode === "live") {
      beforePause = backdrop.choice === "still" ? beforePause : backdrop.choice;
      backdrop.choose("still");
    } else {
      // Moving again as it moved before; following the computer, as it asks (and kept moving, even where it was too slow).
      backdrop.choose(beforePause === "full" || beforePause === "gentle" ? beforePause : backdrop.lessMotion ? "gentle" : "full");
    }
    keep();
  }
  /** The suggestion taken: gentle motion, lighter to draw, kept moving however slow (and kept as the choice). */
  function useGentle() {
    backdrop.choose("gentle");
    keep();
  }
  const head = el("div", { className: "home-head" });
  const brand = el("div", { className: "home-brand" });
  brand.append(brandMark(doc, 52), title);
  head.append(brand, close);
  // On a wide window (home-screen.css): what to do now over the picture's left side, everything to open in rows under both.
  const top = el("div", { className: "home-top" });
  top.append(head, el("p", { className: "home-lede", textContent: "Draw it, test it, cut it, print it." }), card, actions, status);
  const more = el("div", { className: "home-start" });
  if (parts.examples?.length) {
    const row = el("div", { className: "home-examples" });
    for (const x of parts.examples) {
      const b = button(`home-example-${x.id}`, "", () => void act(() => x.open(), true), "home-example");
      const words = el("span", { className: "home-example-words" });
      words.append(el("span", { className: "home-example-name", textContent: x.name }), el("span", { className: "home-example-note", textContent: x.note }));
      b.append(el("img", { src: x.picture, alt: "", loading: "lazy", decoding: "async" }), words);
      row.append(b);
    }
    more.append(el("h2", { className: "home-heading", textContent: "Take one apart" }), row); // to look inside, not a template
  }
  if (parts.labs?.length && parts.openLab) {
    const row = el("div", { className: "home-labs" });
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Labs");
    for (const lab of parts.labs) {
      const b = button(`home-lab-${lab.id}`, "", () => (hide(), parts.openLab!(lab.id)), "home-lab");
      b.title = lab.detail ?? "";
      b.append(labMark(doc, lab.id, 24) ?? "", el("span", { textContent: lab.title }));
      row.append(b);
    }
    more.append(el("h2", { className: "home-heading home-heading-labs", textContent: "Go straight to a lab" }), row);
  }
  root.append(backdropCanvas, scrim, top, find, items, more, links);
  doc.body.append(root);

  let rows: HomeRow[] = [];
  /** Edges (and triangles) a browser check shows in place of the open project's (`showStandIn`), else null. */
  let standIn: ArrayLike<number> | null = null;
  let standInFaces: Surface | null = null;
  /** Whether the card's project is the open one, whose body the picture shows. */
  const carryingOpen = () => {
    const carry = carryOnRow(rows);
    return carry !== null && carry.id === parts.openId();
  };
  /** The turning picture: the open project's body when it is the one to carry on with (asked again as it reopens). */
  const picture = () => standIn ?? (carryingOpen() ? (parts.outline?.() ?? null) : null);
  const pictureFaces = () => (standIn ? standInFaces : carryingOpen() ? (parts.surface?.() ?? null) : null);
  /** Shows the picture once the list is painted and the open project's body is here (or has not come in SHAPE_WAIT_MS). */
  async function reveal(mine: number) {
    if (standIn === null && carryingOpen() && parts.shown) {
      let wait = 0;
      await Promise.race([parts.shown().catch(() => {}), new Promise<void>((done) => (wait = win.setTimeout(done, SHAPE_WAIT_MS)))]);
      win.clearTimeout(wait);
    }
    if (mine !== ticket) return; // hidden, or filled again since
    backdrop.setSource(picture, pictureFaces);
    backdrop.reveal();
  }
  let kept: HomeProject[] = [];
  let ticket = 0;
  let busy = false;
  const say = (words: string, bad = false) => {
    status.textContent = words;
    status.classList.toggle("bad", bad);
  };
  /** When it was used, and the workspaces with work in it, on one line. */
  const about = (r: HomeRow, when: string) => {
    const s = el("span", { className: "home-row-about" });
    s.append(el("span", { className: "home-row-when", textContent: when }), ...r.works.map((w) => {
      const chip = el("span", { className: "home-chip", textContent: parts.workspaceTitle(w) });
      chip.dataset.lab = w; // its colour
      return chip;
    }));
    return s;
  };

  /** Back, by the name of what it goes back to; nothing open, nothing to go back to. */
  function paintBack() {
    const name = parts.openName ? parts.openName() : (rows.find((r) => r.open)?.name ?? null);
    close.hidden = name === null;
    close.textContent = name === null ? "" : `Back to ${name || "Untitled"}`;
  }

  function paintCard() {
    paintBack();
    const r = carryOnRow(rows);
    card.replaceChildren();
    card.hidden = r === null;
    if (r === null) return;
    const go = button("home-carry-on", r.open ? "Carry on" : "Open and carry on", () => void act(() => (r.open ? Promise.resolve() : parts.open(r.id, modifiedOf(r.id))), true), "home-primary");
    const words = el("div", { className: "home-card-words" });
    words.append(el("span", { className: "home-card-label", textContent: "Carry on with" }), el("strong", { className: "home-card-name", textContent: r.name }), about(r, r.when));
    card.append(words, go);
  }
  const modifiedOf = (id: string) => kept.find((p) => p.id === id)?.modified ?? null;

  function paintList() {
    const query = search.value;
    const workspace = filter.value === "" ? null : filter.value;
    const shown = listedRows(rows, query, workspace);
    items.replaceChildren(...shown.map(rowFor));
    // Nothing kept: no search box to search nothing (UI review 2026-12-10, item 14). It comes back with the first project.
    find.hidden = rows.length === 0;
    backdrop.redraw();
    // "No project matches" only for a search or filter that found nothing: an empty list because the one project is on the card says nothing.
    const missed = filterRows(rows, query, workspace).length === 0;
    if (!status.classList.contains("bad")) say(rows.length === 0 ? HOME_NO_PROJECTS : missed ? HOME_NO_MATCH : "");
  }

  function paintFilter() {
    const chosen = filter.value;
    const ids = workspacesIn(rows);
    filter.replaceChildren(el("option", { value: "", textContent: "All workspaces" }), ...ids.map((id) => el("option", { value: id, textContent: parts.workspaceTitle(id) })));
    filter.value = ids.includes(chosen) ? chosen : "";
    filter.hidden = ids.length === 0;
  }

  async function fill(): Promise<void> {
    const mine = ++ticket;
    let list: HomeProject[];
    try {
      list = await parts.list();
    } catch (e) {
      if (mine !== ticket) return;
      rows = [];
      kept = [];
      paintCard();
      paintFilter();
      items.replaceChildren();
      say(`The projects in this browser can't be listed (${message(e)}). Open file still works.`, true);
      void reveal(mine);
      return;
    }
    if (mine !== ticket) return;
    kept = list;
    rows = homeRows(list, parts.openId(), (parts.now ?? (() => new Date()))());
    paintCard();
    paintFilter();
    paintList();
    void reveal(mine); // not waited for: the screen is ready to use at once
  }

  function rowFor(r: HomeRow): HTMLLIElement {
    const li = el("li", { className: "home-row" });
    li.dataset.id = r.id;
    if (r.open) li.dataset.open = "true";
    const small = (text: string, run: () => void, extra: string) => {
      const b = button("", text, run, `home-small ${extra}`);
      b.removeAttribute("id");
      return b;
    };
    // The whole row opens it: its name, when and what is in it are the button.
    const open = small("", () => void act(() => (r.open ? Promise.resolve() : parts.open(r.id, r.problem ? null : modifiedOf(r.id))), true), "home-open");
    open.title = r.open ? `Carry on with “${r.name}”` : r.problem ? "Open this project" : `Open “${r.name}”`;
    const mark = labMark(doc, r.works.find((w) => w !== "design") ?? "design", 22) ?? "";
    const picture = el("span", { className: "home-row-picture" });
    picture.setAttribute("aria-hidden", "true");
    picture.append(mark);
    void parts.picture?.(r.id).then((src) => {
      if (src !== null) picture.replaceChildren(el("img", { src, alt: "", draggable: false }));
    }, () => {}); // no picture: the mark stays
    open.append(picture, el("span", { className: "home-row-name", textContent: r.name }), about(r, r.open ? `${r.when} · open now` : r.when));
    li.append(open);
    if (r.open || r.problem) return li; // the open project is renamed and kept by the app itself; one unreadable can't be renamed
    const more = menuButton(doc, {
      id: `home-more-${r.id}`,
      label: "",
      title: `Rename or delete “${r.name}”`,
      sections: () => [
        {
          items: [
            { id: `home-rename-${r.id}`, label: "Rename", icon: "sketch", data: { act: "rename" }, run: () => renaming() },
            { id: `home-delete-${r.id}`, label: "Delete", icon: "delete", data: { act: "delete" }, title: "Delete it from this browser (asks first)", run: () => asking() },
          ],
        },
      ],
    });
    more.button.classList.add("home-button", "home-icon", "home-more");
    more.button.replaceChildren(iconSvg(doc, "more", 20));
    more.button.setAttribute("aria-label", `Rename or delete “${r.name}”`);
    more.menu.setAttribute("aria-label", r.name);
    li.append(more.element);
    /** The row as it was, the focus on its "…" again. */
    const plain = () => (li.replaceChildren(open, more.element), more.button.focus());
    /** `words` (or a name's box) in the row's place, with its two answers under it at the right. */
    const ask = (what: HTMLElement[], ...answers: HTMLElement[]) => {
      const box = el("div", { className: "home-row-ask" });
      const acts = el("div", { className: "home-row-actions" });
      acts.append(...answers);
      box.append(...what, acts);
      box.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation(); // answers the question, not the screen
        plain();
      });
      li.replaceChildren(box);
    };
    const renaming = () => {
      const label = el("label", { className: "home-rename-label", textContent: "Name" });
      const box = el("input", { className: "home-rename-box", type: "text", value: r.name, maxLength: MAX_NAME });
      box.setAttribute("aria-label", `New name for ${r.name}`);
      label.append(box);
      const ok = small("Save name", () => void act(() => parts.rename(r.id, box.value), false), "home-primary home-rename-ok");
      box.addEventListener("keydown", (e) => {
        if (e.isComposing) return; // Enter that takes a Japanese word, say, is not the name's
        if (e.key === "Enter") ok.click();
      });
      ask([label], small("Cancel", plain, "home-rename-cancel"), ok);
      box.focus();
      box.select();
    };
    const asking = () => {
      const keep = small("Keep it", plain, "home-keep");
      ask([el("p", { className: "home-row-question", textContent: `Delete “${r.name}” from this browser? This can't be undone.` })], keep, small("Delete", () => void act(() => parts.remove(r.id), false), "home-delete-sure"));
      keep.focus();
    };
    return li;
  }

  /** One action at a time; an Open (or carrying on) closes the screen, a rename or delete fills the list again. */
  async function act(run: () => Promise<void> | void, closes: boolean) {
    if (busy) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    say("");
    try {
      await run();
      if (closes) hide();
      else await fill();
    } catch (e) {
      await fill();
      say(message(e).replace(/^./, (c) => c.toUpperCase()), true); // after the list is read again, which would clear it
    } finally {
      busy = false;
      root.removeAttribute("aria-busy");
    }
  }

  actions.append(
    button("home-new", "New project", () => void act(() => parts.newProject(), true), "home-main"),
    button("home-open-file", "Open file…", () => (hide(), parts.chooseFile())),
  );
  root.addEventListener("scroll", () => backdrop.redraw(), { passive: true });
  search.addEventListener("input", () => paintList());
  filter.addEventListener("change", () => paintList());
  // The app's shortcuts listen on the document: keys typed here stay here. Escape goes back to the project.
  const keyHere = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (folded) unfold();
      else hide();
    }
    e.stopPropagation();
  };
  root.addEventListener("keydown", keyHere);
  // A press on the picture or an empty part of the screen leaves the focus on the page's body, so the next key is aimed
  // outside the screen and would reach the design behind it (Ctrl+Z undoing a step unseen, Delete deleting a body). While
  // the screen is up, a key aimed at the body or at the inert page is heard first, on the window, and kept here too.
  const view = doc.defaultView;
  view?.addEventListener(
    "keydown",
    (e) => {
      if (root.hidden) return;
      const t = e.target as Element | null;
      if (t && root.contains(t)) return; // heard by the screen itself
      const behind = !t || t === doc.body || t === doc.documentElement || (t as Node) === doc || !!t.closest?.("[inert]");
      if (behind) keyHere(e);
    },
    { capture: true },
  );
  /** Back from folded, the focus on the icon that folds it again (a press on the picture leaves it nowhere). */
  const unfold = () => (setFolded(false), foldButton.focus());
  // Folded, a press anywhere but on a button brings the screen back (the picture itself takes no press: it lands here).
  // Heard on its way down, before any button acts: a press on an icon's drawing swaps that drawing out of its button.
  root.addEventListener(
    "click",
    (e) => {
      if (folded && !(e.target as Element | null)?.closest?.("button")) unfold();
    },
    { capture: true },
  );

  /** What this screen made inert while it is up (the page behind it: Tab and screen readers stay on the screen). */
  let inerted: Element[] = [];
  const release = () => {
    for (const e of inerted) e.removeAttribute("inert");
    inerted = [];
  };
  function hide() {
    ticket++; // a list still being read is not put in a hidden screen
    setFolded(false); // it opens unfolded next time
    root.hidden = true;
    backdrop.stop();
    release();
  }
  return {
    async show() {
      say("");
      const from = doc.activeElement;
      release(); // shown again while up: take only what is there now
      // Dialogs are left alone: a modal one keeps the page out of reach by itself, and one made inert here takes no focus
      // and no typing when it opens over the screen (Ben, 2026-12-09: the preview password's boxes took no keys).
      inerted = [...doc.body.children].filter((e) => e !== root && e.tagName !== "DIALOG" && !e.hasAttribute("inert"));
      for (const e of inerted) e.setAttribute("inert", "");
      root.hidden = false;
      search.value = "";
      let stored: unknown = null;
      try {
        stored = parts.motion?.read();
      } catch {
        // can't be read: it follows the computer
      }
      backdrop.choose(motionChoiceOf(stored)); // chosen in Settings, or by a press here last time
      beforePause = "system";
      backdrop.start();
      const first = () => root.querySelector<HTMLButtonElement>("#home-carry-on") ?? root.querySelector<HTMLButtonElement>("#home-new")!;
      focusQuietly(root, first(), from);
      await fill();
      first().focus();
    },
    hide,
    probeBackdrop(extraMs) {
      backdrop.probe(extraMs);
    },
    showStandIn(lines, surface = null) {
      standIn = lines;
      standInFaces = lines ? surface : null;
      backdrop.setSource(picture, pictureFaces);
    },
    get shown() {
      return !root.hidden;
    },
    element: root,
  };
}
