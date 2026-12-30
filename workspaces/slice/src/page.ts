// SliceLab's page: the design's bodies laid on the plate in the shared view and listed on the left, read through the
// representation registry (Design's lister and mesh producer), never from Design's own code. On the right, what the plate
// comes to, the print choices, Save print file and Preview (print-panel.ts). With several bodies on the plate, a press on
// a row lights its body in the view, and a press on a body lights its row. Bodies too big for the printer show its plate
// under them. Styles: src/styles/slice-page.css, src/styles/slice-empty.css.

import { saveFile } from "@fission/ui";
import { buildArea, logPrint, openPrintPreview, P1S_AREA, P1S_KIND, printFileName, printLead, SliceDropped, testPieceFile } from "@fission/print";
import { printView } from "@fission/viewport";
import { EMPTY_NEXT, EMPTY_WORDS, printPanel, type PanelKept, type PrintPanel } from "./print-panel.ts";
import { NO_HIGHLIGHT, playback, workLanded, type DisplayMesh, type LeftOut, type ListedObject, type OverlayPlace, type MountedWorkspace, type RepresentationRegistry, type WorkspaceContext, type WorkspacePlugin } from "@fission/core";

/** One body as the page shows it: its name and its triangles (mm). */
export interface PlateBody {
  label: string;
  positions: number[];
  indices: number[];
}

/**
 * Every body in one flat-shaded mesh, for the shared view (one draw): triangles are not shared, so each keeps its own face
 * normal. Each body is one face of it, by its place in the list, so the view can light a body and say which was picked. Pure.
 */
export function plateMesh(bodies: readonly PlateBody[]): DisplayMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const faces: number[] = [];
  for (const [i, b] of bodies.entries()) {
    for (let t = 0; t + 2 < b.indices.length; t += 3) {
      const p = [0, 1, 2].map((k) => b.indices[t + k] * 3).map((at) => [b.positions[at], b.positions[at + 1], b.positions[at + 2]]);
      if (p.some((v) => v.some((x) => !Number.isFinite(x)))) continue; // never a NaN into the view
      const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const v = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const len = Math.hypot(n[0], n[1], n[2]);
      const unit = len > 0 ? n.map((x) => x / len) : [0, 0, 1];
      faces.push(i);
      for (const q of p) {
        indices.push(positions.length / 3);
        positions.push(...q);
        normals.push(...unit);
      }
    }
  }
  return { positions, normals, indices, triangle_faces: faces, edge_lines: [], edge_line_edges: [] };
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

/** Written on the plate shown under the print. */
export const PLATE_NAME = `P1S  ${P1S_AREA.width} × ${P1S_AREA.depth} mm`;

/** The overlay that shows the printer's plate under bodies too big for it. */
export const PLATE_OVERLAY = "slice-plate";

/** The edges of the box `lo` to `hi` (mm) to draw: its bottom, the plate; and with `tall` its uprights and top too, for bodies higher than the printer reaches. Pure. */
export function plateEdges(lo: readonly [number, number, number], hi: readonly [number, number, number], tall: boolean): OverlayPlace[] {
  const corner = (k: number, z: number): [number, number, number] => [k === 1 || k === 2 ? hi[0] : lo[0], k >= 2 ? hi[1] : lo[1], z];
  const round = (z: number): OverlayPlace[] => [0, 1, 2, 3].map((k) => ({ severity: "error", from: corner(k, z), to: corner((k + 1) % 4, z) }));
  return [...round(lo[2]), ...(tall ? [...round(hi[2]), ...[0, 1, 2, 3].map((k): OverlayPlace => ({ severity: "error", from: corner(k, lo[2]), to: corner(k, hi[2]) }))] : [])];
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
  list.className = "slice-page slice-page-plate lab-panel";
  list.setAttribute("aria-label", "The plate");
  const heading = doc.createElement("h2");
  heading.textContent = "The plate";
  const items = doc.createElement("ul");
  items.className = "slice-page-bodies lab-panel-list";
  const words = doc.createElement("p");
  words.className = "slice-page-words";
  words.setAttribute("role", "status");
  // How many bodies there are is what the list shows, so those words are for a screen reader; what is left out is for everyone.
  const count = doc.createElement("span");
  count.className = "slice-page-count";
  const left = doc.createElement("span");
  words.append(count, left);
  /** `known`: a count the list itself shows, or a fact the empty plate says. */
  const say = (known: string, more: string) => {
    if (count.textContent !== known) count.textContent = known;
    if (left.textContent !== more) left.textContent = more;
    words.dataset.quiet = String(more === "");
  };
  say("", "");
  list.append(heading, items);
  const toDesign = () => {
    if (doc.defaultView) doc.defaultView.location.hash = "#design";
  };
  // The empty plate on a phone, where the panel is a sheet out of sight: the same words over the view (hidden on wider screens).
  const nothing = doc.createElement("div");
  nothing.className = "slice-empty";
  nothing.hidden = true;
  const nothingWhat = doc.createElement("strong");
  nothingWhat.textContent = EMPTY_WORDS;
  const nothingNext = doc.createElement("p");
  const nothingGo = doc.createElement("button");
  nothingGo.type = "button";
  nothingGo.id = "slice-empty-to-design";
  nothingGo.textContent = "Go to DesignLab";
  nothingGo.addEventListener("click", toDesign);
  nothing.append(nothingWhat, nothingNext, nothingGo);
  ctx.viewport.element?.append(nothing);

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
    keep: (state) => {
      ctx.kept?.set("slice", state);
      showPrinter(); // another printer, or no loop round the part: what fits may have changed
    },
    toDesign,
    // A press waits for the newest read, also one that began while it waited, and for an OK Design still has with the
    // kernel: sliced at once, the file was the design without that step, and nothing ever said so.
    reading: () =>
      underWay === null && !behind()
        ? null
        : (async () => {
            while (live && (underWay !== null || behind())) await (underWay ?? show(false));
          })(),
    save: (request) => saveFile(doc, request),
    openPreview: (gcode, words, warning, short, leftOut) => void openPrintPreview(ctx.toolbar, playback(gcode), words, (host, p) => printView(host, p), warning, () => doc.getElementById("slice-page-preview"), short, leftOut),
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
  /** The list on the left, or with nothing on the plate no list at all: the panel then says so (and the words go there). */
  const showList = (on: boolean) => {
    if (on) list.append(words);
    else panel.element.append(words);
    if (on && !list.isConnected) ctx.browser.append(list);
    else if (!on) list.remove();
  };
  showList(objectsNow().length > 0);
  panel.checking(true); // until the first read: neither "nothing to print" nor a button, before it is known

  /** The plate read last, to tell on waking whether the design changed under the panel's result. */
  let lastPlate: PlateBody[] | null = null;
  /** The body lit, by its place in the list; null when none is. */
  let lit: number | null = null;
  const rows = () => [...items.querySelectorAll("button")];
  const light = (at: number | null) => {
    const was = lit;
    lit = at;
    for (const [i, b] of rows().entries()) b.setAttribute("aria-pressed", String(i === at));
    if (at !== null || was !== null) ctx.viewport.showSelection(at === null ? NO_HIGHLIGHT : { body: false, faces: [at], edges: [] });
  };
  /** One body needs no picking out; several are rows to press. */
  const showRows = (bodies: readonly PlateBody[]) => {
    const several = bodies.length > 1;
    items.replaceChildren(
      ...bodies.map((b, i) => {
        const li = doc.createElement("li");
        if (!several) {
          li.textContent = b.label;
          return li;
        }
        const row = doc.createElement("button");
        row.type = "button";
        row.textContent = b.label;
        row.title = `Lights ${b.label} in the view.`;
        row.addEventListener("click", () => light(lit === i ? null : i));
        li.append(row);
        return li;
      }),
    );
    light(several && lit !== null && lit < bodies.length ? lit : null);
    listen(several);
  };
  let listening = false;
  const listen = (on: boolean) => {
    if (on === listening) return;
    listening = on;
    ctx.viewport.onPick = on ? (pick) => light(pick.face === null || pick.face === lit ? null : pick.face) : null;
  };
  /** Where the printer puts the bodies on its plate, and why they don't fit; null for another printer's G-code. */
  const printer = () => (lastPlate === null || lastPlate.length === 0 || panel.file().format !== "p1s" ? null : buildArea(lastPlate, P1S_AREA, panel.choices()));
  let printerShown = false;
  function showPrinter() {
    const area = awake ? printer() : null;
    ctx.viewport.showPlate?.(area && { lo: area.lo, hi: area.hi, kept: [area.strip, area.corner], name: PLATE_NAME, outside: area.outside !== null });
    if (area === null || area.outside === null) {
      if (printerShown) ctx.viewport.clearOverlay(PLATE_OVERLAY);
      printerShown = false;
      return;
    }
    const tall = lastPlate!.some((b) => b.positions.some((v, i) => i % 3 === 2 && v > area.hi[2] + 1e-6));
    ctx.viewport.setOverlay({ id: PLATE_OVERLAY, label: "What the P1S can print", detail: area.outside, marks: [], places: plateEdges(area.lo, area.hi, tall) });
    printerShown = true;
  }
  const read = async (frame: boolean, pause: number) => {
    const mine = ++reading;
    if (pause > 0) await new Promise((r) => setTimeout(r, pause));
    if (!live || mine !== reading) return;
    // An OK pressed in Design and still being checked is part of the design asked for: it lands first.
    for (let landing = workLanded(ctx.history); landing !== null; landing = workLanded(ctx.history)) {
      say("", WAITING_WORDS);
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
    if (awake) showRows(bodies);
    const why = leftOutWords(ctx.representations.leftOutOf("design", ctx.project));
    const known = plateWords(bodies.length, 0);
    const unread = plateWords(bodies.length, failed).slice(known.length);
    say(known, `${unread}${why === "" ? "" : ` ${why}`}`);
    const empty = bodies.length === 0 && failed === 0;
    if (awake) showList(!empty);
    nothing.hidden = !empty;
    nothingNext.textContent = why || EMPTY_NEXT;
    if (awake) {
      ctx.viewport.showBody(plateMesh(bodies));
      showPrinter(); // the plate first: a fit takes some of it in
      if (frame) ctx.viewport.fit();
      panel.opened({ empty, why, tooBig: (printer()?.outside ?? null) !== null });
    }
  };
  /** Reads the plate and shows it; `frame` puts it all in view (not for a change made beside the page: the view stays). */
  const show = (frame: boolean, pause = 0): Promise<void> => {
    if (behind()) panel.checking(true);
    const mine = read(frame, pause).finally(() => {
      if (underWay !== mine) return;
      underWay = null;
      panel.checking(false); // also when the read failed: the panel is not left waiting for it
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
      light(null);
      listen(false);
      showPrinter();
      panel.stop(); // a slice under way is dropped, as the dialog's Close did: no name box or download appears over another workspace
    },
    wake() {
      awake = true;
      void show(true); // the design may have changed while another workspace was on screen
    },
    unmount() {
      live = false;
      stopFollowing();
      light(null);
      listen(false);
      if (printerShown) ctx.viewport.clearOverlay(PLATE_OVERLAY);
      ctx.viewport.showPlate?.(null);
      list.remove();
      nothing.remove();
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
