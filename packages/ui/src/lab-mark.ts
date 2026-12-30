// Each lab's own mark and colour: its picture (icons.ts, "lab-…"), drawn in the colour theme.css gives it (--lab-<id>), so a
// person sees at a glance where they are and where a name in a menu goes. The colour says which lab, never what to press:
// the main button and what is chosen stay the accent everywhere. Styles: src/styles/lab-mark.css.
import { ICONS, iconSvg, type IconName } from "./icons.ts";

/** The picture of lab `id`, or null for one with none. */
export function labIcon(id: string): IconName | null {
  const name = `lab-${id}`;
  return Object.hasOwn(ICONS, name) ? (name as IconName) : null;
}

/** Lab `id`'s mark: its picture on a tile of its colour, hidden from screen readers (its name is always beside it). */
export function labMark(doc: Document, id: string, size = 20): HTMLElement | null {
  const icon = labIcon(id);
  if (!icon) return null;
  const mark = doc.createElement("span");
  mark.className = "lab-mark";
  mark.dataset.lab = id;
  mark.setAttribute("aria-hidden", "true");
  mark.append(iconSvg(doc, icon, size));
  return mark;
}
