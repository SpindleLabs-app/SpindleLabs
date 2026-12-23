// The shell's own presses in the app's one line (core's presses.ts, private bug-reports #62, #76): Undo, Redo, a jump in
// History, Save, New, Open, Restore. Each waits for everything pressed before it, and what is pressed after waits for it.
// Shared by the app (main.ts) and the press-pair journey (packages/testing/journeys/press-pairs.ts), so the table is
// judged on what the app runs.
import { projectToJson, type History, type Project } from "@fission/core";

export interface ShellPressesHost {
  history: History;
  /** The tool whose panel is open in a pane on screen (issue #520): Undo cancels just it, Redo and History's jumps wait until it closes; a sketch shape half drawn (`drawing`) holds up neither. */
  openTool(): { name: string; cancel(): void; drawing?: true } | null;
  project(): Project;
  /** Said in the top bar for a while. */
  say(words: string): void;
  /** The presses waiting, or what Undo and Redo would do, changed. */
  changed(): void;
}

export interface ShellPresses {
  undoRedo(which: "undo" | "redo"): void;
  /** Back or forward to step `step` of History's list. */
  jump(step: number): void;
  /** How many presses of each button wait. */
  waitingOn(which: "undo" | "redo"): number;
  /**
   * The project as it stands once everything pressed so far is in it, for a file made of it: its own copy and its text,
   * so what is pressed next is never in the file.
   */
  reading(): Promise<{ project: Project; text: string }>;
  /** `run`, which puts another project in place of this one (New, Open, Restore), in its turn; what is pressed meanwhile is for the project it brings. */
  replacing<T>(run: () => T | Promise<T>): Promise<T>;
}

export function shellPresses(host: ShellPressesHost): ShellPresses {
  const { history } = host;
  const waiting = { undo: 0, redo: 0 };
  /** `run` in line; `true` in it when it had to wait. */
  const inLine = (run: (waited: boolean) => void) => {
    let waited = false;
    history.presses.press(() => run(waited));
    waited = true;
  };
  const undoRedoNow = (which: "undo" | "redo") => {
    const tool = host.openTool();
    if (tool && !(tool.drawing && which === "redo")) {
      if (which === "undo") tool.cancel();
      return host.changed();
    }
    try {
      history[which]();
    } catch (e) {
      return host.say(`Couldn't ${which}: ${e instanceof Error ? e.message : String(e)}`);
    }
    history.amend(); // defaults the remounted workspaces filled in
  };
  return {
    undoRedo(which) {
      waiting[which]++;
      const calledOff = history.callsOff();
      inLine((waited) => {
        waiting[which]--;
        // What it waited for may have ended with nothing recorded (an OK refused, a question cancelled or still open: the
        // history's `callOff`). The press was for that, so it is dropped: carried out, it took back the step before (#622).
        if (!(waited && history.callsOff() !== calledOff && history.calledOffHere())) undoRedoNow(which);
        host.changed();
      });
      host.changed();
    },
    jump(step) {
      const target = history.steps()[step];
      inLine(() => {
        const tool = host.openTool();
        // Going back would close the tool and lose what is typed in it (issue #520): it waits until the tool closes.
        if (tool && !tool.drawing) return host.say(`Finish or cancel ${tool.name} first (OK or Cancel), then go back in History.`);
        try {
          // Refused while a sketch is open, for a step from before it (its own steps only, issue #520).
          if (history.jumpTo(step) === null && target !== undefined && target.state !== "current") return host.say("While a sketch is open, History goes back only through the sketch's own steps: Finish Sketch first.");
        } catch (e) {
          return host.say(`Couldn't go back: ${e instanceof Error ? e.message : String(e)}`);
        }
        history.amend(); // defaults the remounted workspaces filled in
      });
    },
    waitingOn: (which) => waiting[which],
    reading: () =>
      history.presses.ask(() => {
        const project = host.project();
        return { project: { ...project, workspaces: { ...project.workspaces } }, text: projectToJson(project) };
      }),
    replacing(run) {
      // An OK whose question is up waits for the person, not the kernel: a file dropped on the page then opens at once,
      // and the question goes with the design it was about.
      if (history.busy() && !history.working()) return history.presses.work((async () => run())());
      return history.presses.ask(run);
    },
  };
}
