// One browser in a live design session, for journeys (LV1d): Design mounted as the shell mounts it, in its own DOM
// (happy-dom), on its own undo history and the real WASM kernel, with the shell's side of live design (`LiveShell`)
// as main.ts gives it: a project put in place follows in the mounted Design, an opened one mounts Design afresh. Two
// of these side by side are two people: each gets its own copy of Design's workspace module (`own`), as two browsers
// have, since the module keeps what was last framed and mounted. The viewport keeps the last mesh and counts the
// times the camera was moved. Not a journey itself.
import { ActionRegistry, ChangeNotes, createHistory, createSelection, DependencyGraph, DownstreamRegistry, emptyProject, projectFromJson, projectToJson, RepresentationRegistry, type DisplayMesh, type MountedWorkspace, type SharedViewport, type WorkspaceContext } from "@fission/core";
import type { DesignDocument } from "@fission/design";
import type { Framing, WorkspacePlugin } from "@fission/core";
import type { LiveShell } from "@fission/live";
import { kernel } from "./design-app.ts";

const { Window } = await import("happy-dom");

export interface LiveApp {
  shell: LiveShell;
  ctx: WorkspaceContext;
  view(): MountedWorkspace;
  doc(): DesignDocument;
  text(): string;
  mesh(): DisplayMesh | null;
  /** Times the camera was framed or set (a viewer's must never move for someone else's step). */
  cameraMoves(): number;
  /** Every reply the kernel owes, and every rebuild, finished. */
  settle(): Promise<void>;
  $(selector: string): HTMLElement | null;
  close(): void;
}

let copies = 0;
/** A copy of Design's workspace module of its own (its module state apart from every other browser's). */
export async function ownDesign(): Promise<WorkspacePlugin> {
  const url = new URL(`../../../workspaces/design/src/workspace.ts?browser=${++copies}`, import.meta.url).href;
  return ((await import(url)) as { designWorkspace: WorkspacePlugin }).designWorkspace;
}

/** One browser with Design open on `start`, building with kernel release `release`. */
export async function liveApp(start: DesignDocument, release = "test-kernel"): Promise<LiveApp> {
  const plugin = await ownDesign();
  const window = new Window({ width: 1280, height: 800 });
  const document = window.document as unknown as Document;
  const slot = () => {
    const el = document.createElement("div") as HTMLElement;
    document.body.append(el);
    return el;
  };
  let mesh: DisplayMesh | null = null;
  let cameraMoves = 0;
  const element = slot();
  const moved = () => (cameraMoves++, null);
  /** The sphere round the body drawn, as the viewer frames it: the middle of its box and half the box's diagonal. */
  const framing = (): Framing => {
    const p = mesh?.positions ?? [];
    if (p.length < 3) return { centre: [0, 0, 0], radius: 0 };
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) (lo[i % 3] = Math.min(lo[i % 3], p[i])), (hi[i % 3] = Math.max(hi[i % 3], p[i]));
    return { centre: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as [number, number, number], radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 };
  };
  const viewport: SharedViewport = {
    element,
    showBody: (m) => void (mesh = m),
    bodyFraming: framing,
    fit: () => (cameraMoves++, framing()),
    fitKeepAngle: () => (cameraMoves++, framing()),
    setView: moved,
    fitSelection: moved,
    lookAt: moved,
    editedScreenPoints: () => [],
    sketchScreenPoint: () => null,
    setOverlay() {},
    clearOverlay() {},
    showSelection() {},
    onPick: null,
    onMenu: null,
    onSketchPointer: null,
    showImage() {},
    clearImage() {},
    showSketches() {},
    showPlanes() {},
    showExtrude() {},
    onExtrudePointer: null,
    showMoveHandles() {},
    showOrigin() {},
    showCorners() {},
    onMovePointer: null,
  };
  let view!: MountedWorkspace;
  let mounting = false;
  const mount = () => {
    mounting = true;
    try {
      view = plugin.mount(ctx);
    } finally {
      mounting = false;
    }
    history.amend(); // defaults filled in while mounting are no one's step (main.ts mountingDone)
  };
  const ctx: WorkspaceContext = {
    project: { ...emptyProject("Live"), workspaces: { design: start } },
    projectChanged(label = "Edit", mergeKey) {
      if (!mounting) history.record(label, mergeKey);
    },
    kernel,
    selection: createSelection(),
    history: undefined as never,
    graph: new DependencyGraph(),
    toolbar: slot(),
    browser: slot(),
    properties: slot(),
    timeline: slot(),
    viewport,
    representations: new RepresentationRegistry(),
    actions: new ActionRegistry(),
    downstream: new DownstreamRegistry(),
    changeNotes: new ChangeNotes(),
    openWorkspace() {},
    workspaceTitle: (id) => id,
  };
  // The shell's restore (main.ts restoreSnapshot): the snapshot read like an opened file, Design mounted afresh on it.
  const history = createHistory({
    capture: () => projectToJson(ctx.project),
    restore(text) {
      ctx.project = projectFromJson(text, [plugin]);
      view.unmount();
      mount();
    },
  });
  ctx.history = history;
  const settle = async () => {
    for (let i = 0; i < 40 || element.dataset.rebuilding === "true"; i++) await new Promise((r) => setImmediate(r));
  };
  mount();
  await settle();
  const shell: LiveShell = {
    kernel: release,
    history,
    project: () => ctx.project,
    setProject: (p) => void (ctx.project = p),
    read: (text) => projectFromJson(text, [plugin]),
    mounted: () => [{ workspace: view, forget: () => (view.unmount(), mount()) }],
    design: () => view,
    async open(text) {
      ctx.project = projectFromJson(text, [plugin]);
      view.unmount();
      mount();
      history.reset();
      await view.ready;
    },
  };
  return {
    shell,
    ctx,
    view: () => view,
    doc: () => ctx.project.workspaces.design as DesignDocument,
    text: () => projectToJson(ctx.project),
    mesh: () => mesh,
    cameraMoves: () => cameraMoves,
    settle,
    $: (sel) => document.querySelector(sel) as HTMLElement | null,
    close() {
      view.unmount();
      void window.happyDOM.close();
    },
  };
}
