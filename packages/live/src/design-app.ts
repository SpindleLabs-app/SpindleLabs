// The page as live design needs it (`DesignApp`, design.ts), made from the shell's own parts: its project, its one
// undo history and the workspaces it has mounted. The shell (apps/fission main.ts) and the node journeys give the
// same `LiveShell`, so what runs in the tests is what runs on the page.

import { projectToJson, type History, type MountedWorkspace, type Project } from "@fission/core";
import type { Json } from "./diff.ts";
import type { DesignApp } from "./design.ts";

/** How many times `drawn` reads the design again when it changed while its fingerprint was worked out. */
export const DRAWN_TRIES = 20;

/** What the shell hands live design. */
export interface LiveShell {
  /** The kernel release the page builds with. */
  readonly kernel: string;
  readonly history: History;
  project(): Project;
  /** Puts `project` in place of the open one, mounting nothing afresh (the shell's `ctx.project`). */
  setProject(project: Project): void;
  /** Reads a project text as an opened file is read (projectFromJson with the shell's workspaces); throws when it doesn't read. */
  read(text: string): Project;
  /** The workspaces mounted now, on screen or kept warm, each with how to mount it afresh instead (for one that can't follow). */
  mounted(): { workspace: MountedWorkspace; forget(): void }[];
  /** Design as mounted now, or null when it isn't. */
  design(): MountedWorkspace | null;
  /** Opens `text` as a design opened afresh: every workspace mounted on it, nothing to undo. Settles once shown. */
  open(text: string): Promise<void>;
}

export function designApp(shell: LiveShell): DesignApp {
  const text = () => projectToJson(shell.project());
  return {
    kernel: shell.kernel,
    text,
    textOf: (json: Json) => projectToJson(json as unknown as Project),
    onChange: (listener) => shell.history.onChange(() => listener(shell.history.lastChange())),
    async drawn() {
      // The fingerprint is of the design as drawn; a change made while it was worked out (the person typing on) is read
      // again, so the text and the fingerprint always belong together.
      for (let tries = 0; ; tries++) {
        const before = text();
        const design = shell.design();
        const fp = design?.fingerprint ? await design.fingerprint() : null;
        const after = text();
        if (after === before || tries + 1 >= DRAWN_TRIES) return { text: after, fp: after === before ? fp : null };
      }
    },
    put(next, fresh) {
      shell.setProject(shell.read(next));
      const design = shell.design();
      let drawn: Promise<string | null> = Promise.resolve(null);
      for (const { workspace, forget } of shell.mounted()) {
        if (!workspace.follow) {
          forget(); // mounted afresh on the new project when next shown (or now, when on screen)
          continue;
        }
        const shown = workspace.follow(fresh);
        if (workspace === design) drawn = shown;
        else void shown.catch(() => null);
      }
      return drawn.catch(() => null);
    },
    record: (label) => void shell.history.record(label),
    open: (t) => shell.open(t),
    fence: () => shell.history.fence(),
    amend: () => void shell.history.amend(),
  };
}
