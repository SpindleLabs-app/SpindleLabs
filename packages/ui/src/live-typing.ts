// Live while typing (Ben's live-preview rule, 16 Dec 2026): a typed box shows what its value does as it is typed, not
// only once Enter is pressed or the box is left, so nobody has to guess the outcome. Each pause in typing (TYPING_PAUSE_MS
// with no new keystroke) hands the box's text to `typed`; Enter or leaving the box (change, blur) drops a pause still
// waiting, so the page's own change handler has the last word, then calls `left`. A page decides what `typed` does: a
// preview drawn but not stored (TestLab), or a step stored under one undo merge key per box (LaserLab), or a document
// changed in memory (ImageLab). Text that doesn't read as a value is the page's to say so, leaving the view as it was.

/** How long typing must pause before the view follows it, in ms: short enough to feel live, long enough to skip each digit of a quick "250". */
export const TYPING_PAUSE_MS = 120;

/** The clock a box's pauses are timed by (the window's, or a test's own). */
export interface TypingTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface LiveTypingOptions {
  /** The box's text after a pause in typing. */
  typed(text: string): void;
  /** The box was entered (Enter) or left, after any pause still waiting was dropped. */
  left?(): void;
  /** ms; TYPING_PAUSE_MS when not said. */
  pauseMs?: number;
  timers?: TypingTimers;
}

/** The outermost node `n` hangs from: the document when it is on the page, else the root of the piece it was taken out in. */
function topOf(n: Node): Node {
  let at = n;
  while (at.parentNode !== null) at = at.parentNode;
  return at;
}

const WINDOW_TIMERS: TypingTimers = { set: (run, ms) => setTimeout(run, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** Makes `box` live while typing (see the top of this file); the function returned stops it (a waiting pause is dropped). */
export function liveTyping(box: HTMLInputElement, o: LiveTypingOptions): () => void {
  const timers = o.timers ?? WINDOW_TIMERS;
  const pause = o.pauseMs ?? TYPING_PAUSE_MS;
  if (!(pause >= 0)) throw new Error(`a typing pause must be 0 ms or more (got ${pause})`);
  let waiting: unknown = null;
  const drop = () => {
    if (waiting !== null) timers.clear(waiting);
    waiting = null;
  };
  const onInput = () => {
    drop();
    const top = topOf(box);
    waiting = timers.set(() => {
      waiting = null;
      if (topOf(box) === top) o.typed(box.value); // a box taken out meanwhile (its panel drawn anew) types for nothing now
    }, pause);
  };
  const onLeft = () => {
    drop();
    o.left?.();
  };
  box.addEventListener("input", onInput);
  box.addEventListener("change", onLeft);
  box.addEventListener("blur", onLeft);
  return () => {
    drop();
    box.removeEventListener("input", onInput);
    box.removeEventListener("change", onLeft);
    box.removeEventListener("blur", onLeft);
  };
}
