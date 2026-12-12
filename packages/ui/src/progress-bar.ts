// A progress bar for long work (Ben, 11 Dec: "a loading bar when it solves instead of text with a ...", shared with the
// robot-arm Join thread's bar for long kernel operations, which adds its stall words through `note`). Honest by rule:
// the bar only ever shows what the work has reported. Three ways to say how far it has got:
//
// - `steps(total, at, words)`: step `at` (from 0) of `total` is running now. The steps before it are filled; the one
//   running shimmers in its own place (how far into it is not known, so it never creeps on by itself).
// - `fraction(f, words)`: a known fraction from 0 to 1, filled to there.
// - `busy(words)`: nothing known: the whole track shimmers.
//
// Under the bar, once the work has taken SHOW_TIME_AFTER_MS, how long it has run ("12 s so far"), counted from
// `start`, and any `note` beside it. An optional Cancel button sits beside the bar. The track is role=progressbar
// with aria-valuenow (absent while nothing is known) and aria-valuetext saying the step in words; the words line is a
// polite live region, so a screen reader hears each new step once, not every second's count.
// Styles: src/styles/progress-bar.css.

/** How long the work runs before the time it has taken is shown under the bar (a quick run shows none). */
export const SHOW_TIME_AFTER_MS = 2000;

/** The time a run has taken, in words: "4 s so far", "1 min 05 s so far" (whole seconds, rounded down). */
export function timeSoFar(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s so far`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s so far`;
}

/** How far a bar is filled (0 to 1) and how wide the part running now is (0 when a fraction is known or all is done; null: nothing known). */
export interface BarFill {
  done: number;
  running: number;
}

/** Steps: `at` (from 0) of `total` running, so `at` of them are done and the next is running; out-of-range numbers are held in range. */
export function stepFill(total: number, at: number): BarFill {
  const n = Math.max(1, Math.floor(total));
  const k = Math.min(Math.max(0, Math.floor(at)), n);
  return { done: k / n, running: k < n ? 1 / n : 0 };
}

export interface ProgressBarOptions {
  /** What the bar is for, said to a screen reader ("How far the test has got"). */
  label: string;
  /** A Cancel button beside the bar: what it says (default "Cancel"), what it does, and data-* attributes for it. */
  cancel?: { words?: string; onCancel: () => void; data?: Readonly<Record<string, string>> };
  /** An extra class on the whole bar, for its host's own layout. */
  className?: string;
  /**
   * Called with the time so far (ms) each time the bar counts, just before it shows that same time: a host's rule
   * keyed to the time shown (Combine's Cancel reads Stop once the seconds show) never disagrees with the bar.
   */
  onTick?: (ms: number) => void;
}

/** What a bar says in one line, for a host that repeats it elsewhere (the phone bar over the view): its words, then the time so far once shown. */
export function barSays(element: Element): string {
  const words = element.querySelector(".progress-bar-words")?.textContent?.trim() ?? "";
  const time = element.querySelector(".progress-bar-time")?.textContent?.trim() ?? ""; // empty until SHOW_TIME_AFTER_MS
  return time === "" ? words : words === "" ? time : `${words} ${time}`;
}

export interface ProgressBar {
  /** The bar, to put where the work's status goes (it can be moved and put back: it keeps its state). */
  element: HTMLElement;
  /** Starts a new run: the clock from now, nothing known, no note. */
  start(words: string): void;
  /** Step `at` (from 0) of `total` is running now, said in `words`. */
  steps(total: number, at: number, words: string): void;
  /** A known fraction (0 to 1) done, said in `words`. */
  fraction(f: number, words: string): void;
  /** Nothing known of how far: the whole track shimmers, said in `words`. */
  busy(words: string): void;
  /** A line beside the time under the bar (a slow or stalled warning), or null for none. */
  note(text: string | null): void;
  /** The host put the bar back in the page (it stops counting while out of it): counting goes on, if the run is. */
  resume(): void;
  /** How long since `start`, in ms. */
  elapsed(): number;
  /** The run is over: the clock stops (the bar stays as it is until the host takes it away or starts again). */
  stop(): void;
}

/** A progress bar (see the top of this file). */
export function progressBar(doc: Document, options: ProgressBarOptions): ProgressBar {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    return e;
  };
  const element = el("div", `progress-bar${options.className ? ` ${options.className}` : ""}`);
  const words = el("p", "progress-bar-words");
  words.setAttribute("aria-live", "polite");
  const row = el("div", "progress-bar-row");
  const track = el("div", "progress-bar-track");
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", options.label);
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  const fill = el("span", "progress-bar-fill");
  const now = el("span", "progress-bar-now");
  track.append(fill, now);
  row.append(track);
  if (options.cancel) {
    const c = options.cancel;
    const b = el("button", "progress-bar-cancel");
    b.type = "button";
    b.textContent = c.words ?? "Cancel";
    for (const [k, v] of Object.entries(c.data ?? {})) b.dataset[k] = v;
    b.addEventListener("click", () => c.onCancel());
    row.append(b);
  }
  const under = el("p", "progress-bar-under");
  const time = el("span", "progress-bar-time");
  const noteLine = el("span", "progress-bar-note");
  under.append(time, noteLine);
  under.hidden = true;
  element.append(words, row, under);

  const win = doc.defaultView;
  const clock = () => win?.performance?.now?.() ?? Date.now();
  let startedAt = clock();
  let ticking: ReturnType<typeof setTimeout> | null = null;
  /** Whether a run is under way (between `start` and `stop`). */
  let live = false;

  const showUnder = (ms = clock() - startedAt) => {
    time.textContent = ms >= SHOW_TIME_AFTER_MS ? timeSoFar(ms) : "";
    under.hidden = time.textContent === "" && noteLine.textContent === "";
  };
  /** One count: the host hears the time, then the bar shows that same time. */
  const count = () => {
    const ms = clock() - startedAt;
    options.onTick?.(ms);
    showUnder(ms);
  };
  const stopTicking = () => {
    if (ticking !== null) win?.clearTimeout(ticking);
    ticking = null;
  };
  // Once a second while running, never left behind: a bar taken out of the page stops counting until it is put back
  // (`resume`, or any new step), so a run that never ends leaves no timer running behind a page that is gone.
  const tick = () => {
    ticking = null;
    if (!live || !element.isConnected) return;
    count();
    ticking = win?.setTimeout(tick, 1000) ?? null;
  };
  const keepTicking = () => {
    if (!live || ticking !== null) return;
    count();
    ticking = win?.setTimeout(tick, 1000) ?? null;
  };
  const say = (text: string) => {
    if (words.textContent !== text) words.textContent = text;
  };
  const show = (f: BarFill | null, text: string, valueText: string) => {
    say(text);
    element.dataset.known = f === null ? "false" : "true";
    fill.style.setProperty("--progress-done", String(f?.done ?? 0));
    now.style.setProperty("--progress-done", String(f?.done ?? 0));
    now.style.setProperty("--progress-running", String(f === null ? 1 : f.running));
    now.hidden = f !== null && f.running === 0;
    if (f === null) track.removeAttribute("aria-valuenow");
    else track.setAttribute("aria-valuenow", String(Math.round(f.done * 100)));
    track.setAttribute("aria-valuetext", valueText);
    keepTicking();
  };

  const bar: ProgressBar = {
    element,
    start(text) {
      stopTicking();
      live = true;
      startedAt = clock();
      noteLine.textContent = "";
      bar.busy(text);
    },
    steps(total, at, text) {
      const f = stepFill(total, at);
      const n = Math.max(1, Math.floor(total));
      const k = Math.min(Math.max(0, Math.floor(at)), n);
      show(f, text, k < n ? `Step ${k + 1} of ${n}: ${text}` : `Done: ${text}`);
    },
    fraction(f, text) {
      const d = Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0;
      show({ done: d, running: 0 }, text, `${Math.round(d * 100)}%: ${text}`);
    },
    busy(text) {
      show(null, text, text);
    },
    note(text) {
      noteLine.textContent = text ?? "";
      showUnder();
    },
    resume: keepTicking,
    elapsed: () => clock() - startedAt,
    stop() {
      live = false;
      stopTicking();
    },
  };
  return bar;
}
