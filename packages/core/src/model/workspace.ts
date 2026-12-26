// The public Workspace API. Every workspace, ours included, is a plugin
// built against this and nothing else: no private shortcuts (a test in
// packages/testing checks workspaces import only package entry points).
// An outside developer could add a workspace that follows the same
// integration rules. Version WORKSPACE_API_VERSION; documented in
// docs/integration.md. Parts marked DRAFT will change as the real
// workspaces are built.
//
// The shell owns the one viewport, the project, the selection, the
// history, the dependency graph and the representation registry; a
// workspace fills the three layout slots around the viewport (toolbar
// above, browser left, properties right), keeps its data in
// project.workspaces[id], and says what it can hand to and take from
// other workspaces.

import type { MeshBody } from "@fission/open-format";
import type { KernelCalls } from "../kernel/kernel-client.ts";
import type { ActionRegistry } from "./actions.ts";
import type { ChangeNotes } from "./change-notes.ts";
import type { Command, CommandSpec } from "./commands.ts";
import type { DownstreamRegistry } from "./downstream.ts";
import type { DependencyGraph } from "./graph.ts";
import type { ShortcutSpec } from "./shortcuts.ts";
import type { RepresentationKind, RepresentationRegistry } from "./representation.ts";
import type { History, Selection } from "./session.ts";
import type { Project, WorkspaceId } from "./project.ts";
import type { SharedViewport } from "./viewport.ts";

export interface ToolbarItem {
  id: string;
  label: string;
  run(): void;
}

/** DRAFT: 3D things a workspace draws in the viewport (load arrows, toolpaths). Colours on faces go through SharedViewport.setOverlay. */
export interface ViewportOverlay {
  id: string;
  draw(): void;
}

export const WORKSPACE_API_VERSION = 1;

/**
 * What the AI assistant is told about a mounted workspace (25c3), and what
 * an accepted command would do there: short words, never raw geometry.
 */
export interface AIView {
  /** The commands that make what is open, as the prompt shows them; empty when none does (a new project, Design's extruded sketch). */
  setup: Command[];
  /** The value each parameter a command leaves out keeps (Design: the panel's sizes), so the prompt and the preview say what Accept makes. */
  keeps: Record<string, unknown>;
  /** Lines the prompt adds after the commands (Design: its timeline in build order, each item's state). */
  notes: string[];
  /** Set when an accepted command adds something rather than changing what `setup` makes: what it adds and where ("a new body as item 4, after 3. Extrude 1"). */
  adds: string | null;
  /**
   * The commands the AI may use now, with their choices filled in from
   * what is open (Design: the flat faces a sketch can go on, AI7a); left
   * out, the assistant offers its own list.
   */
  commands?: CommandSpec[];
  /** Words for the choice values the preview shows, by value (Design: where each place a sketch can go is, "a face of Body 1 (Box 1), facing up"). */
  choiceWords?: Record<string, string>;
}

/** One entry a workspace puts in the top bar's File ▾ (U0f2a). */
export interface FileEntry {
  /** The entry's element id (read by the e2e tests). */
  id: string;
  label: string;
  /** The tooltip: what it does. */
  title: string;
  /** Why it is off now; an off entry can't be chosen, and its tooltip says this instead. */
  off?: string;
  run(): void;
}

/** What a workspace puts in File ▾ (U0f2a): New, clearing its work after asking, and its exports. */
export interface FileEntries {
  new?: FileEntry;
  exports?: FileEntry[];
}

/** What the shell hands a workspace when it is shown. */
export interface WorkspaceContext {
  project: Project;
  /**
   * Call after changing `project`: the shell autosaves it and records one
   * undo step named `label` ("Change width"; "Edit" if none is given).
   * Steps with the same `mergeKey` in quick succession are one step (typing
   * in one box). A change made while the workspace is being mounted (a
   * default filled in) is taken into the present instead: not a step.
   */
  projectChanged(label?: string, mergeKey?: string): void;
  kernel: KernelCalls;
  /**
   * A second kernel of the workspace's own, for work done beside the app's kernel that must never hold it up (Combine's
   * exact preview, live previews batch 3b): a fresh worker each call, with the same kernel release, let go by `close`.
   * Null where the computer can't spare one (helperFits: under two cores or 2 GB); left out where there is none (tests).
   */
  helperKernel?: () => (KernelCalls & { close(words?: string): void }) | null;
  selection: Selection;
  history: History;
  /** The project-wide dependency graph: what depends on what, and what is out of date. */
  graph: DependencyGraph;
  /** The strip above the viewport, for the workspace's tools. Empty when shown; leave it empty on hide. */
  toolbar: HTMLElement;
  /** The panel left of the viewport: what the workspace holds (timeline, bodies). Empty when shown; leave it empty on hide. */
  browser: HTMLElement;
  /** The panel right of the viewport: details of what is being edited; placeholders show their page here. Empty when shown; leave it empty on hide. */
  properties: HTMLElement;
  /** The thin row along the bottom, under the view, for a workspace with a timeline (Design's, SF3d); left out or left empty, it takes no room. Empty when shown; leave it empty on hide. */
  timeline?: HTMLElement;
  viewport: SharedViewport;
  /** The one conversion layer between workspaces. */
  representations: RepresentationRegistry;
  /** The one action registry: the verbs every workspace offers for what is selected. */
  actions: ActionRegistry;
  /** The one downstream registry: what other workspaces make from the design, shown as chips in Design's properties panel. */
  downstream: DownstreamRegistry;
  /**
   * The project's change notes (docs/integration.md, principle 9). Whoever
   * calls graph.changed or graph.remove for a user's edit also records it
   * here with the cause's words; the shell shows the notes about the
   * workspaces on screen over their viewports.
   */
  changeNotes: ChangeNotes;
  /** Opens workspace `id`: beside this one when a split is open, else in place of it. */
  openWorkspace(id: WorkspaceId): void;
  /** A workspace's title as the user sees it ("Slice"). */
  workspaceTitle(id: WorkspaceId): string;
  /** Asks the user for a file to open, as the top bar's Open does (Design's empty-design hint, U0c). Left out where the app can't. */
  openFile?(): void;
  /** The design was cleared by Start fresh (File > New): the shell lets go of the file it was saved to or opened from, so Save asks again. */
  startedFresh?(): void;
  /** A tool's panel opened or closed (`MountedWorkspace.openTool`), so the Undo and Redo buttons say what they would do. */
  toolChanged?(): void;
  /** Undo, as its button does: a workspace takes back the step it has just recorded (Cancel straight after a Duplicate). Left out where the app has none. */
  undo?(): void;
  /** The name of the file the project was opened from or last saved to, without its ending; null when it has none. Print files take it when the project has no name of its own. */
  fileName?(): string | null;
  /**
   * What a workspace keeps for the open project while the page is open, by its id: never saved, not part of undo (Slice's
   * print choices, bug-reports #39: Undo mounts every workspace afresh, and they went back to their defaults). The shell
   * empties it when another project is opened. Left out where nothing is kept (tests).
   */
  kept?: Map<WorkspaceId, unknown>;
}

/**
 * A workspace the shell has mounted (X7, docs/integration.md principle 10).
 * The slots stay the workspace's own between sleep and wake; the shell
 * takes them off screen and puts them back, so a sleeping workspace never
 * has to empty or refill them.
 */
export interface MountedWorkspace {
  /**
   * Going off screen: stop listening to the viewport (onPick back to null),
   * keys and the selection, and take back what it drew in the viewport.
   * Work finishing while asleep must not draw; it waits for wake.
   * Leave out when the workspace listens to nothing (placeholders).
   */
  sleep?(): void;
  /** Back on screen: listen again and redraw what may have changed meanwhile (the selection, the graph, the viewport). */
  wake?(): void;
  /**
   * Runs the plugin's shortcut `id` (X7b): the shell calls it only while
   * this workspace is on screen, with the key press or clipboard event.
   * Return false to decline (nothing to copy): the browser then does what
   * it would have done. A workspace never listens to the keyboard itself.
   */
  shortcut?(id: string, event: Event): boolean | void;
  /**
   * Does one of the plugin's `commands` exactly as its own buttons would:
   * how the AI assistant applies an accepted change (inside one undo step).
   * The project must have changed by the time it returns; work it starts
   * afterwards (a rebuild) may finish later. Throws for a command it lacks.
   */
  run?(command: Command): void | Promise<void>;
  /**
   * Whether `commands`, run one after another from now, can be done (AI7c):
   * null for yes, else why not in plain words. Asked of what an answer
   * proposes before its preview, for commands whose success only the kernel
   * can tell (an extrude of a sketch that is not one closed outline), which
   * `run` cannot wait for. Changes nothing. Leave out when `run` judges all.
   */
  check?(commands: readonly Command[]): Promise<string | null>;
  /**
   * Draws what `commands` would make, played out as `run` would do them, in place of what is shown, while the AI
   * assistant's change waits for Accept or Reject (live previews batch 4c); null takes it away. Changes nothing, and
   * any change to the project takes it away too. Leave out when the workspace draws no preview.
   */
  previewCommands?(commands: readonly Command[] | null): void | Promise<void>;
  /** What the AI assistant is told before a request, as things stand now (`AIView`). Leave out when the workspace offers the AI no command. */
  aiView?(): AIView;
  /**
   * The tool whose panel is open now (Edit feature, Move, the Extrude panel…), or null when none is (issue #520, as
   * Fusion's): while one is, Undo cancels just it, taking back no older step, and Redo and History's jumps wait until
   * it closes. `name` is the tool's ("Move"), for the button's words; `cancel` closes it as its own Cancel does. Tell the
   * shell when one opens or closes with `WorkspaceContext.toolChanged`. Leave out when the workspace has no such tools.
   * `drawing`: no panel but a shape half drawn: Undo drops just it, and Redo and History go on as if it were not there.
   */
  openTool?(): { name: string; cancel(): void; drawing?: true } | null;
  /** Its entries in the top bar's File ▾ (U0f2a), read each time the menu opens so an entry's off state is current. Leave out when it has none. */
  fileEntries?(): FileEntries;
  /**
   * The project was replaced from outside (live design, LV1d: a step the pen holder made): show it in place, as the
   * person left things (camera, selection, open panels and built bodies where they still hold), recording nothing.
   * `fresh`: build everything again from nothing. Settles once drawn, with the fingerprint of the solids drawn (SHA-256
   * of their display meshes in build order), or null when a newer change overtook it or nothing of it is drawn. Leave
   * out to be mounted afresh instead.
   */
  follow?(fresh: boolean): Promise<string | null>;
  /** Once what is drawn is the project as it is now (its rebuilds done): the fingerprint of the solids drawn, or null. */
  fingerprint?(): Promise<string | null>;
  /**
   * The solids drawn now, as a save's mesh cache holds them (.spindle plan PR 5): each body's id, number, face names and
   * display mesh, with `design`, the workspace's data they were built from (its object, compared by identity). Null
   * when what is drawn is not the project as it is now (a rebuild under way or waiting, put away): never waits, so a
   * save during a rebuild writes no cache rather than a wrong one. Leave out when the workspace draws no solids.
   */
  drawnMeshes?(): { design: unknown; bodies: MeshBody[] } | null;
  /** Gone for good (a project opened, its pane closed): stops listening if awake, and empties every slot it filled. */
  unmount(): void;
  /**
   * Settles once the workspace has shown the project it mounted on (Design:
   * built and drawn it, or said why it can't), never rejecting. The shell
   * waits for it before it keeps an opened project or counts the last one
   * as reopened (security audit S2). Leave out when mounting shows it at once.
   */
  ready?: Promise<void>;
}

export interface WorkspacePlugin {
  id: WorkspaceId;
  title: string;
  /** One line: what this workspace is for. */
  summary: string;
  /** Placeholders say so; the shell marks them in the switcher. */
  status: "working" | "placeholder";
  /**
   * Shows the workspace in ctx's layout slots, the first time it is opened
   * in a pane. The shell keeps it warm after that (X7): switching away puts
   * it to sleep and keeps its slots as they are, off screen; switching back
   * wakes it, so nothing is built twice and nothing typed is lost.
   */
  mount(ctx: WorkspaceContext): MountedWorkspace;
  /** What it can hand to other workspaces, and take from them. Placeholders declare nothing. */
  representations: { produces: RepresentationKind[]; accepts: RepresentationKind[] };
  /** Registers its producers with the shared registry; called once at start-up. */
  registerRepresentations?(registry: RepresentationRegistry, kernel: KernelCalls): void;
  /** Registers the verbs it offers on a selection (actions.ts); called once at start-up. Placeholders register none. */
  registerActions?(registry: ActionRegistry): void;
  /** Registers the summaries it makes from the design (downstream.ts), shown as chips in Design; called once at start-up. Placeholders register none. */
  registerDownstream?(registry: DownstreamRegistry): void;
  /**
   * Brings its own part of a loaded project (project.workspaces[id]) up to
   * the version this build writes; throws a clear error for data it can't read.
   */
  readData?(data: unknown): unknown;
  /** The actions a user can take here, as data: the panel, scripts and the AI assistant all go through these. */
  commands: readonly CommandSpec[];
  /**
   * Its keys (X7b), in the one shortcut table (shortcuts.ts): the keys its
   * own users already know, which may differ from another workspace's. The
   * shell runs them through the mounted workspace's `shortcut`.
   */
  shortcuts?: readonly ShortcutSpec[];
  toolbar?(): ToolbarItem[];
  overlays?(): ViewportOverlay[];
}
