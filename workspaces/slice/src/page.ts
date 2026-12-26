// The Slice page (Slice as its own page, step 1; behind the app's SLICE_PAGE switch, off until released): the design's
// bodies laid on the plate in the shared view, listed on the left, read through the representation registry (Design's
// lister and mesh producer), never from Design's own code. The properties hold the print choices and a Slice button (print-panel.ts, step 4b1); the download and the preview
// arrive in the next steps (the download is the panel's Slice and download), and until then Design's File ▾ Slice for printing is the way to a file. Styles: src/styles/slice-page.css.

import { saveFile } from "@fission/ui";
import { logPrint, openPrintPreview, P1S_KIND, printFileName, printLead, SliceDropped, testPieceFile } from "@fission/print";
import { printView } from "@fission/viewport";
import { printPanel, type PanelKept, type PrintPanel } from "./print-panel.ts";
import { playback, workLanded, type DisplayMesh, type LeftOut, type ListedObject, type MountedWorkspace, type RepresentationRegistry, type WorkspaceContext, type WorkspacePlugin } from "@fission/core";

/** One body as the page shows it: its name and its triangles (mm). */
export interface PlateBody {
  label: string;
  positions: number[];
  indices: number[];
}

/** Every body in one flat-shaded mesh, for the shared view (one draw): triangles are not shared, so each keeps its own face normal. Pure. */
export function plateMesh(bodies: readonly PlateBody[]): DisplayMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const b of bodies) {
    for (let t = 0; t + 2 < b.indices.length; t += 3) {
      const p = [0, 1, 2].map((k) => b.indices[t + k] * 3).map((i) => [b.positions[i], b.positions[i + 1], b.positions[i + 2]]);
      if (p.some((v) => v.some((x) => !Number.isFinite(x)))) continue; // never a NaN into the view
      const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(n[0], n[1], n[2]);
      const unit = len > 0 ? n.map((x) => x / len) : [0, 0, 1];
      for (const q of p) {
        indices.push(positions.length / 3);
        positions.push(...q);
        normals.push(...unit);
      }
    }
  }
  const triangles = indices.length / 3;
  return { positions, normals, indices, triangle_faces: new Array<number>(triangles).fill(0), edge_lines: [], edge_line_edges: [] };
}

/** The words under the list: how many bodies are on the plate, or why none. */
export function plateWords(count: number, failed: number): string {
  const unread = failed > 0 ? ` ${failed} ${failed === 1 ? "body" : "bodies"} could not be read.` : "";
  if (count === 0) return `Nothing to print yet: the design has no body shown.${unread}`;
  return `${count} ${count === 1 ? "body" : "bodies"} on the plate.${unread}`;
}

/** "Extrude 1", "Extrude 1 and Combine 2", "Extrude 1, Extrude 2 and 2 more". */
const nameList = (names: readonly string[]): string => {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : [...names];
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};

/**
 * What the page says the plate leaves out (SL #761): the Design items that failed to build, so the print is without
 * what they would make, those that still have their old shape, and the bodies Design hides; and that tagged fits are not put in yet (bug-reports #37). Empty when nothing is left out.
 */
export function leftOutWords(left: LeftOut): string {
  const parts: string[] = [];
  if (left.failed.length > 0) {
    const them = left.failed.length === 1 ? "it" : "them";
    parts.push(`${nameList(left.failed)} failed in Design, so the print is without ${left.failed.length === 1 ? "what it makes" : "what they make"}. Fix ${them} in the Design timeline (red, marked failed) to include ${them}.`);
  }
  if (left.old && left.old.length > 0) {
    const one = left.old.length === 1;
    parts.push(`${nameList(left.old)} still ${one ? "has its old shape" : "have their old shapes"} in Design, and so does the print. Fix ${one ? "it" : "them"} in the Design timeline (red, marked failed) to print your latest changes.`);
  }
  if (left.hidden.length > 0) parts.push(`${nameList(left.hidden)} ${left.hidden.length === 1 ? "is" : "are"} hidden in Design, so ${left.hidden.length === 1 ? "it is" : "they are"} not on the plate.`);
  if (left.unfitted && left.unfitted.length > 0) parts.push(`The holes and pegs tagged with + Fit in ${nameList(left.unfitted)} print at the size drawn: fitting them to your printer is coming next, so draw them at the size you want printed.`);
  return parts.join(" ");
}

/** Reads every body the design shows as a triangle mesh, through the registry; a body that can't be read is counted, not thrown. */
export async function readPlate(registry: RepresentationRegistry, objects: readonly ListedObject[]): Promise<{ bodies: PlateBody[]; failed: number }> {
  const bodies: PlateBody[] = [];
  let failed = 0;
  for (const o of objects) {
    try {
      const { representation } = await registry.deliver(o, ["mesh"]);
      if (representation.kind !== "mesh") throw new Error("not a mesh");
      bodies.push({ label: o.label, positions: representation.positions, indices: representation.indices });
    } catch {
      failed++;
    }
  }
  return { bodies, failed };
}

/** Whether two reads of the plate are the same bodies, names and triangles. Pure. */
export function samePlate(a: readonly PlateBody[], b: readonly PlateBody[]): boolean {
  const same = (x: readonly number[], y: readonly number[]) => x.length === y.length && x.every((v, i) => Object.is(v, y[i]));
  return a.length === b.length && a.every((p, i) => p.label === b[i].label && same(p.positions, b[i].positions) && same(p.indices, b[i].indices));
}

/** Said under the plate while an OK pressed in Design is still being checked by the kernel: the plate is read once it lands. */
export const WAITING_WORDS = "Waiting for the last step in DesignLab to finish…";

/** The pause after a change made beside the page (split view) before the plate is read again, so a dragged number reads it once. */
const CHANGED_PAUSE_MS = 250;

/** The page's mounting. */
export function mountSlicePage(ctx: WorkspaceContext): MountedWorkspace {
  const doc = ctx.toolbar.ownerDocument;
  let live = true;
  let awake = true;
  /** Counts reads: a later one replaces an earlier one still running. */
  let reading = 0;
  const list = doc.createElement("section");
  list.className = "slice-page";
  list.setAttribute("aria-label", "The plate");
  const heading = doc.createElement("h2");
  heading.textContent = "The plate";
  const items = doc.createElement("ul");
  items.className = "slice-page-bodies";
  const words = doc.createElement("p");
  words.className = "slice-page-words";
  words.setAttribute("role", "status");
  list.append(heading, items, words);
  ctx.browser.append(list);

  const objectsNow = () => ctx.representations.objectsOf("design", ctx.project);
  let storage: Storage | null = null;
  try {
    storage = doc.defaultView?.localStorage ?? null;
  } catch {
    storage = null; // storage off: the choices start from their defaults
  }
  /** The newest read of the plate still running, for the panel to wait on; null when none is. */
  let underWay: Promise<void> | null = null;
  /** The design (the project's own data object, replaced by every change) the newest read is of; undefined before the first. */
  let readOf: unknown;
  /** The read that is waiting for an OK to land (its number), which reads the design it leaves; 0 when none is. */
  let landingRead = 0;
  /** Whether the plate as read may not be the design as it is, or as an OK still being checked will leave it (bug-reports #39, #46). */
  const behind = () => ctx.history.working() || ctx.project.workspaces.design !== readOf;
  const panel: PrintPanel = printPanel(doc, { kernel: ctx.kernel, registry: ctx.representations, objects: objectsNow,
    storage,
    kept: ctx.kept?.get("slice") as PanelKept | undefined,
    keep: (state) => void ctx.kept?.set("slice", state),
    // A press waits for the newest read, also one that began while it waited, and for an OK Design still has with the
    // kernel: sliced at once, the file was the design without that step, and nothing ever said so.
    reading: () =>
      underWay === null && !behind()
        ? null
        : (async () => {
            while (live && (underWay !== null || behind())) await (underWay ?? show(false));
          })(),
    save: (request) => saveFile(doc, request),
    openPreview: (gcode, words, warning) => void openPrintPreview(ctx.toolbar, playback(gcode), words, (host, p) => printView(host, p), warning, () => doc.getElementById("slice-page-preview")),
    // Printer fits (P13): the fit test piece's P1S print file, saved like a slice's.
    testPiece: async (choices, file, alive) => {
      const print = await testPieceFile(ctx.kernel, choices, file.plate, file.nozzle);
      if (!alive()) throw new SliceDropped();
      const suggestedName = printFileName({ ...choices, supports: "off" }, file.plate, file.nozzle, "fit-test-piece");
      const r = await saveFile(doc, { suggestedName, kind: P1S_KIND, bytes: print.package });
      if (r.status === "failed") throw new Error(r.message);
      return { saved: r.status === "saved", name: r.status === "saved" ? r.name : suggestedName };
    },
    onProgress: (listener) => ctx.kernel.onProgress?.(listener) ?? (() => {}),
    log: (made) => logPrint(doc, made),
    projectName: () => printLead(ctx.project.name, ctx.fileName?.()),
  });
  ctx.properties.append(panel.element);

  /** The plate read last, to tell on waking whether the design changed under the panel's result. */
  let lastPlate: PlateBody[] | null = null;
  const read = async (frame: boolean, pause: number) => {
    const mine = ++reading;
    if (pause > 0) await new Promise((r) => setTimeout(r, pause));
    if (!live || mine !== reading) return;
    // An OK pressed in Design and still being checked is part of the design asked for: it lands first.
    for (let landing = workLanded(ctx.history); landing !== null; landing = workLanded(ctx.history)) {
      words.textContent = WAITING_WORDS;
      landingRead = mine;
      await landing;
      if (!live || mine !== reading) return;
    }
    landingRead = 0;
    readOf = ctx.project.workspaces.design;
    // Design's list is the truth only once that very design has been rebuilt: after a reload, an Open or an Undo here,
    // Design is not on screen (app bug hunt 2026-11-18, C-1), so the registry is asked to bring it up to date first.
    await ctx.representations.settled("design", ctx.project);
    if (!live || mine !== reading) return;
    const { bodies, failed } = await readPlate(ctx.representations, ctx.representations.objectsOf("design", ctx.project));
    if (!live || mine !== reading) return;
    if (lastPlate !== null && !samePlate(lastPlate, bodies)) panel.designChanged(); // bug sweep 2026-11-28, A2-1
    lastPlate = bodies;
    items.replaceChildren(
      ...bodies.map((b) => {
        const li = doc.createElement("li");
        li.textContent = b.label;
        return li;
      }),
    );
    words.textContent = [plateWords(bodies.length, failed), leftOutWords(ctx.representations.leftOutOf("design", ctx.project))].filter(Boolean).join(" ");
    if (awake) {
      ctx.viewport.showBody(plateMesh(bodies));
      if (frame) ctx.viewport.fit();
    }
  };
  /** Reads the plate and shows it; `frame` puts it all in view (not for a change made beside the page: the view stays). */
  const show = (frame: boolean, pause = 0): Promise<void> => {
    const mine = read(frame, pause).finally(() => {
      if (underWay === mine) underWay = null;
    });
    underWay = mine;
    return mine;
  };
  const ready = show(true);
  // The design changed while the page is on screen: an OK landed after the switch here, or an edit beside it in split view.
  const stopFollowing = ctx.history.onChange(() => {
    if (live && awake && landingRead !== reading && ctx.project.workspaces.design !== readOf) show(false, CHANGED_PAUSE_MS).catch(() => {});
  });
  return {
    ready,
    sleep() {
      awake = false;
      panel.stop(); // a slice under way is dropped, as the dialog's Close did: no name box or download appears over another workspace
    },
    wake() {
      awake = true;
      void show(true); // the design may have changed while another workspace was on screen
    },
    unmount() {
      live = false;
      stopFollowing();
      list.remove();
      panel.destroy();
    },
  };
}

export const slicePageWorkspace: WorkspacePlugin = {
  id: "slice",
  title: "SliceLab",
  summary: "A 3D printing slicer for any printer, fed directly by the design.",
  status: "working",
  representations: { produces: [], accepts: ["mesh", "data"] },
  commands: [],
  mount: mountSlicePage,
};
