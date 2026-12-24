// The one line every press stands in (lost-work hunt 2026-12-22, private bug-reports #62, #76). A press can come while
// the one before it is still being worked out on the kernel: an OK being checked, a sketch click being snapped, a step
// being settled, an Undo waiting for one of those. The rule here: presses made fast end as the same presses made slowly.
//
//  1. A press waits for everything pressed before it, and for the work that began.
//  2. A click on a body is a press too, so what is typed after it is for that body.
//  3. Work of our own (a step settling) ends before the next press looks at the design, so no press ever finds the
//     design "changed" by ourselves.
//  4. A press that can't be carried out any more is said (`lost`), never dropped without a word.
//  5. Undo, New, Open, Restore, Save and Export stand in the same line as everything else.
//
// With nothing before it a press is carried out at once, inside the event that made it, so on a quiet app nothing
// changes: no wait, no extra redraw, and a file picker still has the press it needs.

export interface PressOptions {
  /** What it is, for `lost` and `failed` ("Rename"). */
  what?: string;
  /**
   * Presses with one key are one thing being typed (a size box's 1 then 10): one never waits for the settling of the one
   * before it, so a digit is in the project the moment it is typed; and of several still in line only the last is
   * carried out, since each brings the box's whole text.
   */
  key?: string;
  /** An OK that Cancel or Escape pressed straight after it takes back (`callOff`). */
  cancellable?: boolean;
  /** It opens a tool, whose panel starts afresh (`opening`). */
  opens?: boolean;
}

export interface PressesOptions {
  /** Told of the wait whenever presses stand in line, as a promise that settles when none does (the shell holds it in the undo history, so leaving the page then asks first). */
  hold?(work: Promise<void>): void;
  /** A press threw, or the work it returned failed with nobody listening. */
  failed?(error: unknown, what: string | undefined): void;
  /** A press's turn came and nothing on the page takes it any more (its workspace is gone): said to the person. */
  lost?(what: string | undefined): void;
}

/** What a door gives back: each handler as a press. */
export type Door<H> = { [K in keyof H]: H[K] extends (...args: infer A) => unknown ? (...args: A) => boolean : never };
/** How each of a door's handlers is pressed; from its arguments where they decide (a size box's key). */
export type DoorOptions<H> = { [K in keyof H]?: H[K] extends (...args: infer A) => unknown ? PressOptions | ((...args: A) => PressOptions) : never };

export interface Presses {
  /**
   * `run` when everything pressed before it is done: at once when nothing is. A promise it returns is work the next
   * press waits for. Pressed from inside another press's `run` it is part of that press, and runs at once. Returns
   * whether it was carried out at once.
   */
  press(run: () => unknown, options?: PressOptions): boolean;
  /** `run` in its turn, and what it gives back (a Save reading the project): the next press waits until that has settled. */
  ask<T>(run: () => T | Promise<T>, options?: Pick<PressOptions, "what">): Promise<T>;
  /** Work the next press must wait for, begun outside a press or not returned by it (a step settling). Returns it. */
  work<T>(work: Promise<T>): Promise<T>;
  /**
   * `run` as a part of the press being carried out now, for when that press goes on later (once the bodies are drawn): a
   * press made from inside it is part of that press still, not a new one at the end of the line, behind what was pressed
   * after it. The press must be waiting for it (what it returned, or `work`). Outside a press it is `run` itself.
   */
  within<A extends unknown[], T>(run: (...args: A) => T): (...args: A) => T;
  /**
   * Cancel or Escape: takes back the OK pressed last, when nothing was pressed after it: one still in line never runs,
   * and one being checked is waited for no longer (its panel shut, it records nothing). False when the last press was
   * no such OK: Cancel is then a press like any other.
   */
  callOff(): boolean;
  /** Whether `work` was waited for and then called off. */
  calledOff(work: Promise<unknown>): boolean;
  /**
   * The presses of the workspace now shown as `name`: each handler as a function that presses it. The line keeps the
   * handler's name and arguments, not the function, so a press made before a waiting Undo or New mounted the workspace
   * afresh reaches the one on screen when its turn comes. A door opened again under the same name replaces the last.
   */
  door<H extends object>(name: string, handlers: H, options?: DoorOptions<H>): Door<H>;
  /** Takes `handlers`' door away (its workspace put away), unless another has replaced it. */
  shut(name: string, handlers: object): void;
  /** How many presses stand in line. */
  waiting(): number;
  /** Whether a press that opens a tool stands in line or is still opening it. */
  opening(): boolean;
  /** Whether a press made now would run at once. */
  clear(): boolean;
  /** Called when `waiting` or `clear` may have changed; returns an unsubscribe. */
  onChange(listener: () => void): () => void;
}

interface Waiting {
  run(): unknown;
  options: PressOptions;
}

export function createPresses(options: PressesOptions = {}): Presses {
  let line: Waiting[] = [];
  /** The work under way, each with the press it came from (null: from no press). */
  const under = new Map<Promise<unknown>, PressOptions | null>();
  const off = new WeakSet<Promise<unknown>>();
  const doors = new Map<string, object>();
  /** The press being carried out now, while its `run` is on the stack. */
  let now: PressOptions | null = null;
  /** Ends the hold told to `options.hold`, while presses wait. */
  let letGo: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const l of [...listeners]) l();
  };

  const add = (work: Promise<unknown>, from: PressOptions | null) => {
    if (under.has(work)) return;
    under.set(work, from);
    const done = () => {
      if (!under.delete(work)) return; // called off
      next();
      changed();
    };
    work.then(done, done);
  };
  const carryOut = (press: Waiting) => {
    now = press.options;
    let result: unknown;
    try {
      result = press.run();
    } catch (error) {
      options.failed?.(error, press.options.what);
    } finally {
      now = null;
    }
    begun(result, press.options);
  };
  /** What a press's `run` gave back: a promise is work the next press waits for. */
  const begun = (result: unknown, from: PressOptions) => {
    if (!(result instanceof Promise)) return;
    result.catch((error: unknown) => options.failed?.(error, from.what));
    add(result, from);
  };
  /** The presses in line, as far as work allows. */
  const next = () => {
    while (now === null && under.size === 0 && line.length > 0) carryOut(line.shift()!);
    if (line.length === 0 && letGo !== null) {
      letGo();
      letGo = null;
    }
  };

  const api: Presses = {
    press(run, how = {}) {
      if (now !== null) {
        begun(run(), now);
        return true;
      }
      // Typing on in one box, with nothing under way but that box's own settling.
      const typingOn = how.key !== undefined && [...under.values()].every((from) => from?.key === how.key);
      if (line.length === 0 && (under.size === 0 || typingOn)) {
        carryOut({ run, options: how });
        next();
        changed();
        return true;
      }
      const last = line.at(-1);
      if (how.key !== undefined && last?.options.key === how.key) line[line.length - 1] = { run, options: how };
      else line.push({ run, options: how });
      if (letGo === null) options.hold?.(new Promise<void>((done) => (letGo = done)));
      changed();
      return false;
    },
    ask(run, how = {}) {
      return new Promise((resolve, reject) => {
        api.press(() => {
          const answer = (async () => run())();
          answer.then(resolve, reject);
          return answer.then(() => {}, () => {}); // whoever asked hears of a failure
        }, how);
      });
    },
    work(work) {
      add(work, now);
      changed();
      return work;
    },
    within(run) {
      const mine = now;
      if (mine === null) return run;
      return (...args) => {
        const before = now;
        now = mine;
        try {
          return run(...args);
        } finally {
          now = before;
        }
      };
    },
    callOff() {
      if (line.length > 0) {
        if (line.at(-1)!.options.cancellable !== true) return false;
        line.pop();
      } else {
        const mine = [...under].filter(([, from]) => from?.cancellable === true);
        if (mine.length === 0) return false;
        for (const [work] of mine) {
          under.delete(work);
          off.add(work);
        }
      }
      next();
      changed();
      return true;
    },
    calledOff: (work) => off.has(work),
    door(name, handlers, how) {
      doors.set(name, handlers);
      const door: Record<string, (...args: unknown[]) => boolean> = {};
      for (const key of Object.keys(handlers)) {
        door[key] = (...args) => {
          const wanted = (how as Record<string, unknown> | undefined)?.[key];
          const settings = ((typeof wanted === "function" ? wanted(...args) : wanted) ?? {}) as PressOptions;
          return api.press(() => {
            const handler = (doors.get(name) as Record<string, unknown> | undefined)?.[key];
            if (typeof handler !== "function") return void options.lost?.(settings.what);
            return handler(...args);
          }, settings);
        };
      }
      return door as Door<typeof handlers>;
    },
    shut(name, handlers) {
      if (doors.get(name) === handlers) doors.delete(name);
    },
    waiting: () => line.length,
    opening: () => line.some((p) => p.options.opens === true) || [...under.values()].some((from) => from?.opens === true),
    clear: () => line.length === 0 && under.size === 0,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return api;
}
