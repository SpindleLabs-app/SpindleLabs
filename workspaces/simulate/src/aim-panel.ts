// A load's direction in the stress set-up (H5c): the choice of the seven named directions or an aim (aim.ts), the edge
// or face tapped for one, Flip, and the two angles typed for an angle aim; and a load's "how big is that?" line.
// page.ts owns the study and the picking; this file only builds the boxes and turns a tap into an aim.
// Styles: src/styles/testlab-aim.css.

import type { ViewportPick } from "@fission/core";
import { liveTyping } from "@fission/ui";
import { AIM_STEP, aimWords, edgeFacesAt, isAim, NAMED_ANGLES, vectorAngles, type Aim } from "./aim.ts";
import type { StudyNow } from "./faces.ts";
import { howBigSources, howBigWords } from "./how-big.ts";
import { directionOf, faceFacts, MEET_AT_ANGLE } from "./run.ts";
import { DIRECTION_WORDS, DIRECTIONS, isPressure, type Direction, type HeldFace, type Load } from "./study.ts";

/** How a direction is picked by a tap: an edge's or a face's. */
export type AimBy = "edge" | "face";

/** The direction choice's own entries beyond the named ones, as the select shows them. */
export const AIM_CHOICES: readonly { value: Aim["kind"]; words: string }[] = [
  { value: "edge", words: "along an edge…" },
  { value: "face", words: "square to a face…" },
  { value: "angle", words: "at an angle…" },
];

/** The choice's value for a load's direction: a named one's name, or its aim's kind. */
export const directionChoice = (d: Direction | Aim): string => (typeof d === "string" ? d : d.kind);

/** The hint over the view while a load's direction is picked. */
export function aimPickHint(by: AimBy, i: number): string {
  return by === "edge" ? `Tap a straight edge for Load ${i + 1} to push along.` : `Tap a flat face for Load ${i + 1} to push square into.`;
}

/** A face of the body shown by index, as a study keeps it, or why it can't be followed. */
function faceAt(now: StudyNow, index: number): HeldFace | { refused: string } {
  const ref = now.faces.faces[index];
  if (ref === undefined) return { refused: "That is not a face of this body." };
  if (ref === null) return { refused: `${now.faces.labels[index]} has no name of its own after the last edit, so a direction on it could not follow the design. Pick another.` };
  return { ref, label: now.faces.labels[index] };
}

/**
 * A tap as a load's direction: the edge tapped (its two faces, both flat, meeting at an angle: aim.ts `edgeFacesAt`,
 * run.ts `directionOf`), or the flat face tapped, pushed square into. Refused in words for anything else. `name` is
 * the load's ("Load 1").
 */
export function aimFromPick(pick: ViewportPick, by: AimBy, now: StudyNow, name: string): Aim | { refused: string } {
  let aim: Aim;
  const found = new Map(now.found);
  if (by === "edge") {
    if (pick.edge === null || pick.edge === undefined) return { refused: "Tap an edge of the part: the load will push along it." };
    const at = edgeFacesAt(now.faces.mesh, pick.edge);
    if ("refused" in at) return at;
    const a = faceAt(now, at[0]);
    if ("refused" in a) return a;
    const b = faceAt(now, at[1]);
    if ("refused" in b) return b;
    found.set(a.ref.id, { status: "found", face: at[0] });
    found.set(b.ref.id, { status: "found", face: at[1] });
    aim = { kind: "edge", faces: [a, b], reversed: false };
  } else {
    if (pick.face === null) return { refused: "Tap a flat face of the part: the load will push square into it." };
    const f = faceAt(now, pick.face);
    if ("refused" in f) return f;
    found.set(f.ref.id, { status: "found", face: pick.face });
    aim = { kind: "face", face: f, reversed: false };
  }
  const d = directionOf(aim, { mesh: now.faces.mesh, found }, name);
  if ("refused" in d) return { refused: d.refused.replace(/: choose its direction again\.$/, ": tap another."), };
  return aim;
}

/**
 * The one way "square into the face" pushes on the part now: against the outward normal its faces share, when every
 * face is found and flat and all of them face the same way (normals within MEET_AT_ANGLE, as an edge's faces must turn
 * to meet); null when there is no one way (no faces yet, one lost or curved, or faces turned apart).
 */
export function intoVector(faces: readonly HeldFace[], now: StudyNow | null): [number, number, number] | null {
  if (now === null || faces.length === 0) return null;
  let first: [number, number, number] | null = null;
  for (const f of faces) {
    const at = now.found.get(f.ref.id);
    if (at?.status !== "found") return null;
    const facts = faceFacts(now.faces.mesh, at.face);
    if (!facts.flat) return null;
    const n = facts.normal;
    if (first === null) first = n;
    else {
      const cross = Math.hypot(first[1] * n[2] - first[2] * n[1], first[2] * n[0] - first[0] * n[2], first[0] * n[1] - first[1] * n[0]);
      if (cross > MEET_AT_ANGLE || first[0] * n[0] + first[1] * n[1] + first[2] * n[2] <= 0) return null;
    }
  }
  return first && [-first[0] + 0, -first[1] + 0, -first[2] + 0];
}

/** Whole thousandths of a degree: what a person can read and type back. */
const roundAngles = (a: { around: number; up: number }) => ({ around: Math.round(a.around * 1000) / 1000 + 0, up: Math.round(a.up * 1000) / 1000 + 0 });

/**
 * Where an angle aim starts when chosen: the direction the load pushes now as angles (level towards +X when it has no
 * one direction). "Square into the face", every new load's way since 11 Dec, starts from its faces' one inward way.
 */
export function startAngles(d: Direction | Aim, now: StudyNow | null, name: string, faces: readonly HeldFace[] = []): { around: number; up: number } {
  if (d === "into") {
    const v = intoVector(faces, now);
    const a = v === null ? null : vectorAngles(v);
    return a === null ? { around: 0, up: 0 } : roundAngles(a);
  }
  if (typeof d === "string") return NAMED_ANGLES[d];
  if (d.kind === "angle") return { around: d.around, up: d.up };
  if (now === null) return { around: 0, up: 0 };
  const v = directionOf(d, { mesh: now.faces.mesh, found: now.found }, name);
  const a = "refused" in v ? null : vectorAngles(v);
  if (a === null) return { around: 0, up: 0 };
  return roundAngles(a);
}

/** Under an angle aim's boxes (H5c3): how to aim it by its arrow in the view, or what it needs first. */
export function dragWords(l: Pick<Load, "faces">): string {
  return l.faces.length === 0 ? "Pick its faces, then drag its arrow on the part to aim it." : `Or drag its arrow on the part: it turns in ${AIM_STEP}° steps and snaps to the axes.`;
}

/** What the direction boxes ask of the page. */
export interface AimUi {
  /** Load `i` (from 0) of the study. */
  index: number;
  /** The load's direction changed, as one undo step; a refusal is said in the status. */
  set(direction: Direction | Aim): void;
  /** Starts (an edge or a face) or ends (null) picking this load's direction by a tap. */
  pick(by: AimBy | null): void;
  /** What this load's direction is being picked by now, or null. */
  picking: AimBy | null;
  /** The body now, for an angle's start from an edge or face, or null. */
  now: StudyNow | null;
  /**
   * An angle as it is typed (Ben's live-preview rule): the load drawn so in the view, not stored, and why not when it
   * can't be (null: drawn); null puts the view back to the stored load (the box left). Without it, angles apply on Enter.
   */
  preview?(direction: Direction | Aim | null): string | null;
}

/**
 * The direction select (named directions, then along an edge…, square to a face…, at an angle…), disabled for a
 * pressure; and under the load's amount, its aim's line (words, Flip or the two angles, Cancel while picking) and the
 * "how big is that?" line, opening to where each comparison comes from.
 */
export function aimControls(doc: Document, l: Load, ui: AimUi): { select: HTMLSelectElement; below: HTMLElement[] } {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text: string, data: string, run: () => void) => {
    const b = el("button", undefined, text);
    b.type = "button";
    b.dataset.testlab = data;
    b.addEventListener("click", run);
    return b;
  };
  const name = `Load ${ui.index + 1}`;
  const select = el("select");
  select.name = "direction";
  select.setAttribute("aria-label", `${name} direction`);
  const chosen = directionChoice(l.direction);
  for (const d of DIRECTIONS) select.append(Object.assign(el("option", undefined, DIRECTION_WORDS[d]), { value: d }));
  for (const c of AIM_CHOICES) select.append(Object.assign(el("option", undefined, c.words), { value: c.value }));
  select.value = chosen; // after the options are in (happy-dom keeps a selected flag set before append)
  select.disabled = isPressure(l.unit);
  select.addEventListener("change", () => {
    const v = select.value;
    if ((DIRECTIONS as readonly string[]).includes(v)) return ui.set(v as Direction);
    if (v === "angle") return ui.set({ kind: "angle", ...startAngles(l.direction, ui.now, name, l.faces) });
    if (v === "edge" || v === "face") {
      select.value = chosen; // the load keeps its direction until a tap gives it a new one
      ui.pick(v);
    }
  });

  const below: HTMLElement[] = [];
  const box = el("div", "testlab-aim testlab-aim-box");
  if (ui.picking !== null) {
    box.append(el("p", "testlab-aim-words", aimPickHint(ui.picking, ui.index)), button("Cancel", "aim-cancel", () => ui.pick(null)));
    below.push(box);
  } else if (isAim(l.direction) && !isPressure(l.unit)) {
    const aim = l.direction;
    if (aim.kind === "angle") {
      const angle = (field: "around" | "up", words: string) => {
        const label = el("label", "testlab-aim-angle");
        const input = el("input");
        input.type = "number";
        input.name = field;
        input.step = "any";
        input.inputMode = "decimal";
        input.value = String(aim[field]);
        input.setAttribute("aria-label", `${name}: ${words}`);
        const typed = (): Aim => ({ ...aim, [field]: input.value.trim() === "" ? NaN : Number(input.value) });
        // Live while typing (live-typing.ts): the arrow turns as the angle is typed; Enter stores it, one undo step.
        const preview = ui.preview;
        if (preview)
          liveTyping(input, {
            typed: () => {
              const next = typed();
              const why = preview(next);
              pushes.textContent = why ?? `Pushes ${aimWords(next)}.`;
            },
            left: () => {
              preview(null);
              pushes.textContent = `Pushes ${aimWords(aim)}.`;
            },
          });
        input.addEventListener("change", () => ui.set(typed()));
        label.append(el("span", undefined, words), input);
        return label;
      };
      const pushes = el("p", "testlab-aim-words", `Pushes ${aimWords(aim)}.`);
      box.append(angle("around", "From +X towards +Y (°)"), angle("up", "Up from level (°)"), pushes, el("p", "testlab-aim-drag", dragWords(l)));
    } else {
      box.append(el("p", "testlab-aim-words", `Pushes ${aimWords(aim)}.`), button("Flip", "aim-flip", () => ui.set({ ...aim, reversed: !aim.reversed })));
    }
    below.push(box);
  }
  const size = el("details", "testlab-aim testlab-aim-size");
  size.append(el("summary", undefined, `How big is that? ${howBigWords(l)}`));
  for (const line of howBigSources()) size.append(el("p", undefined, line));
  below.push(size);
  return { select, below };
}
