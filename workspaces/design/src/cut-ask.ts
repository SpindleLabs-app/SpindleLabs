// The question a Cut or Join that changes nothing asks before OK records
// it (Ben, 11 Nov: "give a popup and they can choose between deleting the
// body or cancelling the operation"; SL #506 item 5, #521). Which tools
// miss is the rebuild's (misses.ts, `FeatureResult.misses`), on the design
// OK would record; the words say what OK would really do:
// - a Combine's Cut with Keep tools off uses its tools up, so a tool that
//   reaches nothing would just be deleted: Delete Body 2, or Cancel;
// - with Keep tools on nothing goes and nothing changes: Record anyway;
// - a Join's tool that changes nothing stays a piece of its own, or is
//   swallowed: Join anyway;
// - an operation extrude that misses leaves no body of its own (Cut), or
//   a separate piece (Join), likely pointing the wrong way: Flip says so;
// - an operation extrude's Cut that misses one body ticked and cuts another
//   says which is which, never that it removes nothing.
// Cancel goes back to the open panel with nothing recorded; it has the
// focus, so Enter alone records nothing. A later edit that makes a
// recorded one miss can't ask: its row says so (workspace.ts warningsOf).

import { closeOnBackdrop } from "@fission/ui";
import { KERNEL_BOOLEAN_STOPPED, KernelError, type KernelCalls } from "@fission/core";
import { bodyNumbers, type DesignDocument } from "./document.ts";
import { BodyCache, rebuildTimeline, takenInDoc } from "./rebuild.ts";
import { idleParts, shapesWords, joinParts, listWords, orWords, type Miss } from "./misses.ts";

/** What OK's check found: the rebuild's refusal, else the tools that change nothing (none: record at once). */
export interface Checked {
  refused: string | null;
  /** Refused: the design's bodies the kernel's refusal names (`refusedBodies`), for the panel to offer leaving a tool out. */
  bodies?: string[];
  misses: Miss[];
  /**
   * The design checked with the pieces its build made numbered (`numberPieces`, with their faces), for OK to record
   * in its own undo step: numbered only when the rebuild after OK landed, an Insert made before that took the next
   * number first, and Undo and Redo then showed one body under two numbers (SL #622 item 7). Left out when refused.
   * A Move takes the pieces its check build moved first (`followedDoc`, as the rebuild after OK does before it numbers):
   * numbered without that, the rebuild found the piece numbered already, the Move never took it, and one end of a body
   * cut through dropped back to where it was before the Move (app-wide hunt 2026-11-14, T-2).
   */
  numbered?: DesignDocument;
  /**
   * SL #676 item 2: each item after the checked one, by name, that fails in the check build or moves fewer bodies
   * than in `before` (the results the design as it is now built), in timeline order: an edit that breaks a later step
   * is asked about first (`breaksWords`). Empty when nothing is given to compare with.
   */
  breaks?: string[];
  /** How many separate bodies a Combine's or an extrude's boolean left (a Join of bodies that don't meet leaves more than one). */
  pieces?: number;
}

/** The results a build gave each item, as `checkedItem` compares them: failed, or how many bodies a Move left out. */
export type ResultsBefore = Readonly<Record<string, { status: string; missing?: { bodies: readonly string[] } } | undefined>>;

/** The items after `id` that `after` breaks that `before` built (failing now, or a Move leaving out more bodies), by name. */
export function brokenLater(doc: DesignDocument, id: string, before: ResultsBefore, after: ResultsBefore): string[] {
  const at = doc.timeline.features.findIndex((f) => f.id === id);
  return doc.timeline.features.slice(at + 1).flatMap((f) => {
    const was = before[f.id];
    const now = after[f.id];
    if (was?.status !== "built" || now === undefined) return [];
    const broke = now.status === "failed" || (now.status === "built" && (now.missing?.bodies.length ?? 0) > (was.missing?.bodies.length ?? 0));
    return broke ? [f.provenance.self.label] : [];
  });
}

/** The question for an edit of item `label` ("Combine 1") that breaks the later steps `names` (never empty). */
export function breaksWords(label: string, names: readonly string[]): AskWords {
  const one = names.length === 1;
  return {
    heading: one ? "A later step would break" : "Later steps would break",
    words: `This change to ${label} would break ${listWords(names)}: ${one ? "it" : "they"} would no longer find a body ${one ? "it works" : "they work"} on and show red. Record it anyway, or cancel and change it?`,
    go: "Record anyway",
  };
}

/**
 * `kernel` for a check the person can stop (Combine's Stop, robot arm join 2026-12-11): once `stopped`, every call it
 * is asked fails at once with KERNEL_BOOLEAN_STOPPED and never reaches the kernel, so a check that was between calls
 * as Stop was pressed starts no boolean of minutes on the fresh kernel.
 */
export function stoppable(kernel: KernelCalls, stopped: () => boolean): KernelCalls {
  return {
    call: ((op, ...args) => (stopped() ? Promise.reject(new KernelError({ kind: "internal", inputs: [], message: KERNEL_BOOLEAN_STOPPED })) : kernel.call(op, ...args))) as KernelCalls["call"],
  };
}

/** Item `id` built in design `next` on a body store of its own: refused in the rebuild's words, or what it misses and which later steps it breaks against `before`. */
export async function checkedItem(kernel: KernelCalls, next: DesignDocument, id: string, before: ResultsBefore = {}): Promise<Checked> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    const build = await rebuildTimeline(next, cache, kernel);
    const r = build.results[id];
    if (r?.status === "failed") return { refused: r.message, misses: [], ...(r.bodies !== undefined ? { bodies: r.bodies } : {}) };
    const breaks = brokenLater(next, id, before, build.results);
    return { refused: null, misses: r?.status === "built" ? (r.misses?.list ?? []) : [], numbered: takenInDoc(next, build), breaks, ...(r?.status === "built" && r.bodies !== undefined && { pieces: r.bodies.length }) };
  } finally {
    await cache.close();
  }
}

/** The question's heading, words and the button that records. */
export interface AskWords {
  heading: string;
  words: string;
  go: string;
}

/** What is asked about: a Combine (its Keep tools), or an operation extrude (its own body's id, and the bodies its Cut does take something from, misses.ts `cutBodies`). */
export type Asking = { kind: "combine"; keepTools: boolean } | { kind: "extrude"; label: string; own: string; cuts?: readonly string[] };

/** Body ids in words, as the browser shows them ("Body 2"), else `fallback`'s. */
export function bodyNamer(doc: DesignDocument, fallback: (body: string) => string): (body: string) => string {
  const numbers = bodyNumbers(doc);
  return (b) => (numbers.has(b) ? `Body ${numbers.get(b)}` : fallback(b));
}

/** The question for these misses of a Cut or Join (never empty: OK records at once without misses). */
export function askWords(op: "cut" | "join", misses: readonly Miss[], name: (body: string) => string, asking: Asking): AskWords {
  const { idle, rest } = idleParts(misses);
  if (asking.kind === "extrude" && idle > 0) {
    // Some of its shapes do their part: said beside whatever else it misses.
    const one = idle === 1;
    const some = shapesWords(idle, `${asking.label}'s`);
    const said = `${some[0].toUpperCase()}${some.slice(1)} ${one ? "doesn't" : "don't"} reach a body, so ${one ? "it" : "they"} ${op === "cut" ? `${one ? "cuts" : "cut"} nothing` : one ? "stays a separate piece" : "stay separate pieces"}.`;
    if (rest.length > 0) {
      const other = askWords(op, rest, name, asking);
      return { ...other, words: `${said} ${other.words}` };
    }
    const verb = op === "cut" ? "Cut" : "Join";
    return { heading: `${one ? "One shape" : `${idle} shapes`} ${op === "cut" ? (one ? "cuts nothing" : "cut nothing") : one ? "isn't joined" : "aren't joined"}`, words: `${said} ${verb} the rest anyway, or cancel and change it?`, go: `${verb} the rest` };
  }
  const targets = [...new Set(misses.map((m) => m.target))].map(name);
  const or = orWords(targets);
  const join = asking.kind === "extrude" && op === "join" ? joinParts(misses, asking.own) : null;
  if (asking.kind === "extrude" && join !== null) {
    const turn = "It may point the wrong way: Flip turns it round.";
    if (join.inside) return { heading: "The join adds nothing", words: `${asking.label} lies wholly inside ${orWords(join.inside.map(name))}, so joining it adds nothing. ${turn} Join anyway, or cancel and change it?`, go: "Join anyway" };
    const missed = orWords(join.apart.map(name));
    if (join.joined.length === 0) return { heading: "The join adds nothing", words: `${asking.label} doesn't reach ${missed}, so it stays a separate piece. ${turn} Join anyway, or cancel and change it?`, go: "Join anyway" };
    const joined = listWords(join.joined.map(name));
    return { heading: `This joins ${joined}, not ${missed}`, words: `${asking.label} doesn't reach ${missed}, so it is joined to ${joined} only. Join ${joined} anyway, or cancel and change it?`, go: `Join ${joined}` };
  }
  if (asking.kind === "extrude" && misses.every((m) => m.tools.length === 1 && m.tools[0] === asking.own)) {
    const turn = "It may point the wrong way: Flip turns it round.";
    // SL #583 item 3: none of its faces left, it lies wholly inside, so it neither reaches nothing nor stays apart.
    if (op === "join" && misses.every((m) => m.inside?.includes(asking.own))) {
      return { heading: "The join adds nothing", words: `${asking.label} lies wholly inside ${or}, so joining it adds nothing. ${turn} Join anyway, or cancel and change it?`, go: "Join anyway" };
    }
    if (op === "cut" && asking.cuts !== undefined && asking.cuts.length > 0) {
      const cuts = listWords(asking.cuts.map(name));
      return {
        heading: `This cuts ${cuts}, not ${or}`,
        words: `${asking.label} doesn't reach ${or}, so only ${cuts} ${asking.cuts.length === 1 ? "is" : "are"} cut. Cut ${cuts} anyway, or cancel and change it: Flip turns it round.`,
        go: `Cut ${cuts}`,
      };
    }
    return op === "cut"
      ? { heading: "The cut removes nothing", words: `${asking.label} doesn't reach ${or}, so it cuts nothing and leaves no body of its own. ${turn} Cut anyway, or cancel and change it?`, go: "Cut anyway" }
      : { heading: "The join adds nothing", words: `${asking.label} doesn't reach ${or}, so it stays a separate piece. ${turn} Join anyway, or cancel and change it?`, go: "Join anyway" };
  }
  const tools = [...new Set(misses.flatMap((m) => m.tools))].map((b) => (asking.kind === "extrude" && b === asking.own ? asking.label : name(b)));
  const one = tools.length === 1;
  const list = listWords(tools);
  if (op === "join") {
    return {
      heading: "The join adds nothing",
      words: `${list} ${one ? "doesn't" : "don't"} change ${or}: ${one ? "it doesn't reach it or lies" : "they don't reach it or lie"} wholly inside it, so joining adds nothing. Join anyway, or cancel and change the picks?`,
      go: "Join anyway",
    };
  }
  const reach = `${list} ${one ? "doesn't" : "don't"} reach ${or}, so cutting ${one ? "it" : "them"} removes nothing.`;
  if (asking.kind === "combine" && !asking.keepTools) {
    return { heading: "The cut removes nothing", words: `${reach} The Combine uses its tools up, so ${list} would only be deleted. Delete ${list} anyway, or cancel and change the picks?`, go: `Delete ${list}` };
  }
  return { heading: "The cut removes nothing", words: `${reach} Record it anyway, or cancel and change it?`, go: "Record anyway" };
}

/** The question box: `ask` resolves true on its record button, false on Cancel, Escape, a click outside or another ask. */
export interface CutAsk {
  ask(words: AskWords): Promise<boolean>;
  /** Closes it as a Cancel (a tool closing, the design changing). */
  close(): void;
  readonly open: boolean;
}

/**
 * The box, a native modal <dialog> in `slot`'s page as Start fresh's
 * (styles/cut-ask.css): keys pressed in it never reach the app's
 * shortcuts; Cancel has the focus.
 */
export function cutAsk(slot: HTMLElement): CutAsk {
  const document = slot.ownerDocument;
  const dialog = document.createElement("dialog");
  dialog.id = "cut-ask";
  dialog.className = "cut-ask";
  dialog.setAttribute("aria-labelledby", "cut-ask-heading");
  dialog.setAttribute("aria-describedby", "cut-ask-words");
  const heading = document.createElement("h2");
  heading.id = "cut-ask-heading";
  const words = document.createElement("p");
  words.id = "cut-ask-words";
  const actions = document.createElement("div");
  actions.className = "cut-ask-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.id = "cut-ask-cancel";
  cancel.textContent = "Cancel";
  const go = document.createElement("button");
  go.type = "button";
  go.id = "cut-ask-go";
  actions.append(cancel, go);
  dialog.append(heading, words, actions);
  slot.append(dialog);

  let answer: ((yes: boolean) => void) | null = null;
  const end = (yes: boolean) => {
    // Taken first: closing fires "close" (at once in some pages), which must not answer it again as a Cancel.
    const a = answer;
    answer = null;
    if (dialog.open) dialog.close();
    a?.(yes);
  };
  cancel.addEventListener("click", () => end(false));
  go.addEventListener("click", () => end(true));
  closeOnBackdrop(dialog, () => end(false));
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      end(false);
    }
    e.stopPropagation();
  });
  // Closed some other way (the browser's own Escape handling): a Cancel.
  dialog.addEventListener("close", () => end(false));

  return {
    ask(w) {
      end(false);
      heading.textContent = w.heading;
      words.textContent = w.words;
      go.textContent = w.go;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
      cancel.focus();
      return new Promise<boolean>((resolve) => (answer = resolve));
    },
    close: () => end(false),
    get open() {
      return dialog.open;
    },
  };
}
