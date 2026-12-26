// The command search box (Fusion's S shortcut box, Ben's keys of 10-29): a
// box over the view listing every command the workspace has, by name, with
// its picture and key. Typing narrows the list, by the name or by other
// words for the same job ("bigger" finds Scale), then saying what to do
// with it; ArrowUp and ArrowDown move through it, Enter runs the one marked
// (the first, unless moved), a click runs the one clicked, and Escape or a
// press outside closes it. A command that is off stays in the list, after
// those that can be run, dimmed, saying why under its name, and can't be
// run, so the box never does anything the toolbar could not. A tool not made
// yet is listed only once typed for, last, saying when it comes. The workspace gives the commands as they are now (read each
// time the box opens, and again when one is run, SL #891), then the shell's
// own (Undo, Save, Settings…: shellCommands, issue #523). Styles:
// src/styles/command-search.css.
import { closeOnBackdrop } from "./backdrop.ts";
import { iconSvg, type IconName } from "./icons.ts";

export interface Command {
  id: string;
  label: string;
  /** The shortcut key shown at the right, e.g. "E". */
  key?: string;
  /** Why the command is off; an off command can't be run. */
  off?: string;
  /** When a tool not made yet comes, e.g. "Late 2027", shown at its right. */
  note?: string;
  icon?: IconName;
  /** Other words people type for it, and what to do with it for those words, shown under its name when they found it. */
  also?: readonly { words: string; says?: string }[];
  /** Listed only once typed for: an answer, not a command. */
  onlySearched?: boolean;
  run(): void;
}

/** What `c` says when `words` are found among its other words (each word's start, from two letters on); null when one is in neither those nor its name. */
function foundBy(c: Command, words: readonly string[]): { says: string } | null {
  const label = c.label.toLowerCase();
  let says = "";
  for (const w of words) {
    if (label.includes(w)) continue;
    const by = w.length < 2 ? undefined : c.also?.find((a) => a.words.split(" ").some((x) => x.startsWith(w)));
    if (by === undefined) return null;
    says ||= by.says ?? "";
  }
  return { says };
}

/** Words that say nothing of what is wanted: "make a hole" is "hole". Kept when nothing else is typed. */
const FILLER = new Set(["a", "an", "the", "to", "in", "on", "it", "my", "i", "of", "how", "do", "make", "put", "want", "something"]);

/**
 * The commands whose names hold every word of `query` (any case, each word
 * anywhere in the name), those whose name starts with the query first; then
 * those found by their other words (`also`), the ones that can be run
 * first; tools not made yet (`note`) last; in the order given otherwise. An
 * empty query keeps every command there is, the ones that can be run first.
 */
export function matchCommands(commands: readonly Command[], query: string): Command[] {
  const typed = query.toLowerCase().split(/\s+/).filter((w) => w !== "");
  const q = typed.join(" ");
  if (q === "") {
    const made = commands.filter((c) => !c.onlySearched && !c.note);
    return [...made.filter((c) => !c.off), ...made.filter((c) => c.off)];
  }
  const kept = typed.filter((w) => !FILLER.has(w));
  const words = (label: string) => [typed, kept].some((ws) => ws.length > 0 && ws.every((w) => label.includes(w)));
  const rank = (c: Command): number => {
    const label = c.label.toLowerCase();
    if (c.note && (words(label) || (kept.length > 0 && foundBy(c, kept) !== null))) return 4;
    if (label.startsWith(q) || (kept.length > 0 && label.startsWith(kept.join(" ")))) return 0;
    if (words(label)) return 1;
    if (kept.length === 0 || foundBy(c, kept) === null) return -1;
    return c.off ? 3 : 2;
  };
  return commands.map((c, i) => ({ c, i, rank: rank(c) })).filter((x) => x.rank >= 0).sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.c);
}

/** What `c` says under its name for `query`: what to do with it, when the words typed aren't its name's; else "". */
export function commandSays(c: Command, query: string): string {
  return foundBy(c, query.toLowerCase().split(/\s+/).filter((w) => w !== "" && !FILLER.has(w)))?.says ?? "";
}

/** The shell's commands for each page (issue #523): listed after the workspace's in every box opened there. */
const shellLists = new WeakMap<Document, () => readonly Command[]>();

/** Lists `commands()` (the shell's own: Undo, Redo, File ▾'s entries, Settings), read at each open, in every command search box in `doc`. */
export function shellCommands(doc: Document, commands: () => readonly Command[]): void {
  shellLists.set(doc, commands);
}

export interface CommandSearch {
  readonly isOpen: boolean;
  /** Opens the box over `doc`'s page with the commands as they are now; the focus goes to the box. */
  open(): void;
  close(): void;
}

/** The command search box in `doc`, listing `commands()` each time it opens. */
export function commandSearch(doc: Document, commands: () => readonly Command[]): CommandSearch {
  let root: HTMLElement | null = null;
  let previous: Element | null = null;
  const close = () => {
    if (!root) return;
    root.remove();
    root = null;
    (previous as HTMLElement | null)?.focus?.();
  };
  const open = () => {
    if (root) return;
    previous = doc.activeElement;
    const now = () => [...commands(), ...(shellLists.get(doc)?.() ?? [])];
    let all = now();
    root = doc.createElement("div");
    root.className = "command-search";
    const box = doc.createElement("div");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Search the commands");
    const input = doc.createElement("input");
    Object.assign(input, { id: "command-search-input", type: "text", placeholder: "What do you want to do?", autocomplete: "off", spellcheck: false });
    input.setAttribute("aria-label", "Command");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-controls", "command-search-list");
    input.setAttribute("aria-expanded", "true");
    const list = doc.createElement("ul");
    list.id = "command-search-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Commands");
    const empty = doc.createElement("p");
    empty.className = "command-search-none";
    empty.setAttribute("role", "status");
    box.append(input, list, empty);
    root.append(box);
    let shown: Command[] = [];
    let active = 0;
    // The command is looked up again as the workspace has it now (SL #891: an Open under the open box remounted Design,
    // and the old mount's closure wrote to elements that were gone); one it no longer has, or now off, runs nothing, and
    // the list is shown as it is now.
    const run = (c: Command | undefined) => {
      if (!c || c.off) return;
      all = now();
      const fresh = all.find((x) => x.id === c.id);
      if (!fresh || fresh.off) {
        show();
        input.focus();
        return;
      }
      close();
      fresh.run();
    };
    const mark = () => {
      list.querySelectorAll("li").forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
      const li = list.children[active] as HTMLElement | undefined;
      if (li) input.setAttribute("aria-activedescendant", li.id);
      else input.removeAttribute("aria-activedescendant");
      li?.scrollIntoView?.({ block: "nearest" });
    };
    const show = () => {
      shown = matchCommands(all, input.value);
      // The first one that can be run is marked, so Enter runs it.
      active = Math.max(0, shown.findIndex((c) => !c.off));
      list.replaceChildren(
        ...shown.map((c) => {
          const li = doc.createElement("li");
          li.id = `command-search-${c.id}`;
          li.setAttribute("role", "option");
          li.dataset.command = c.id;
          const icon = doc.createElement("span");
          icon.className = "command-search-icon";
          if (c.icon) icon.append(iconSvg(doc, c.icon));
          const words = doc.createElement("span");
          words.className = "command-search-words";
          const name = doc.createElement("span");
          name.className = "command-search-label";
          name.textContent = c.label;
          words.append(name);
          li.append(icon, words);
          const under = c.off ?? commandSays(c, input.value);
          if (under) {
            const says = doc.createElement("span");
            says.className = c.off ? "command-search-off" : "command-search-says";
            says.textContent = under;
            words.append(says);
          }
          if (c.key) {
            const key = doc.createElement("kbd");
            key.textContent = c.key;
            li.append(key);
          }
          if (c.off) {
            li.setAttribute("aria-disabled", "true");
            if (c.note) {
              const note = doc.createElement("span");
              note.className = "command-search-note";
              note.textContent = c.note;
              li.append(note);
            }
          }
          // An off one does nothing, and the focus stays in the box, so Escape still closes it (issue #523).
          li.addEventListener("click", () => (c.off ? input.focus() : run(c)));
          return li;
        }),
      );
      empty.textContent = shown.length > 0 ? "" : `Nothing found for “${input.value.trim()}”. Try a simpler word, like move, copy or box.`; // the box stays, so a screen reader hears its words come
      mark();
    };
    input.addEventListener("input", show);
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return e.stopPropagation(); // Enter choosing a Japanese word, say, runs no command
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (shown.length === 0) return;
        active = (active + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length;
        mark();
      } else if (e.key === "Enter") {
        e.preventDefault();
        run(shown[active]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab") {
        e.preventDefault(); // the box is modal (aria-modal): Tab never leaves it for the page behind; Escape or a press outside closes it
      }
      // No key in the box reaches the app's shortcuts (S, M, ? typed as words).
      e.stopPropagation();
    });
    // A press on the list keeps the focus in the box (a row is not a place to type), so its keys stay the box's.
    box.addEventListener("mousedown", (e) => {
      if (e.target !== input) e.preventDefault();
    });
    closeOnBackdrop(root, close);
    doc.body.append(root);
    show();
    input.focus();
  };
  return {
    get isOpen() {
      return root !== null;
    },
    open,
    close,
  };
}
