// The labs down the left of a wide window: the working ones always in sight, one press each, so moving a design from one
// lab to the next is never a menu away. Under them the button that lists every lab (switcher.ts) and, at the foot, the
// app's own buttons (assistant, guide, feedback, account, settings). Those are the top bar's on a phone and in a small
// window: `startLabRail` moves the same buttons, never copies them, so each has one id, one place and one meaning.
// Styles: src/styles/lab-rail.css.
import { labMark } from "./lab-mark.ts";
import { FOR } from "./switcher.ts";

export interface RailLab {
  id: string;
  title: string;
  placeholder: boolean;
}

/** Where the rail shows: a window with room for it beside the tools, the part and its panel. */
export const RAIL_MEDIA = "(min-width: 1000px) and (min-height: 501px)";

export interface RailParts {
  /** The bar whose buttons move: its children `menu` and `actions` in it while there is no rail. */
  bar: HTMLElement;
  /** The switcher's own place (its button lists every lab). */
  menu: HTMLElement;
  /** The app's own buttons. */
  actions: HTMLElement;
  /** The open designs' tabs, which share the bar's one row while the rail shows. */
  tabs: HTMLElement | null;
  /** What the tabs go after in the bar. */
  tabsAfter: HTMLElement;
}

/** Builds the rail in front of `parts.bar`; returns the way to say which lab is on screen. */
export function startLabRail(labs: readonly RailLab[], choose: (id: string) => void, parts: RailParts): (id: string) => void {
  const doc = parts.bar.ownerDocument;
  const rail = doc.createElement("nav");
  rail.className = "lab-rail";
  rail.setAttribute("aria-label", "Labs");
  const list = rail.appendChild(doc.createElement("div"));
  list.className = "lab-rail-list";
  const buttons = new Map<string, HTMLButtonElement>();
  for (const lab of labs) {
    if (lab.placeholder) continue;
    const b = list.appendChild(doc.createElement("button"));
    b.type = "button";
    b.className = "lab-rail-lab";
    b.dataset.lab = lab.id;
    b.title = FOR[lab.id] ?? lab.title;
    const mark = labMark(doc, lab.id, 22);
    const name = doc.createElement("span");
    name.textContent = lab.title;
    b.setAttribute("aria-label", lab.title);
    b.append(...(mark ? [mark] : []), name);
    b.addEventListener("click", () => choose(lab.id));
    buttons.set(lab.id, b);
  }
  parts.bar.before(rail);

  // The same buttons in the rail or in the bar, by the window's room.
  const menuHome = doc.createComment("the labs' button");
  const actionsHome = doc.createComment("the app's buttons");
  parts.menu.before(menuHome);
  parts.actions.before(actionsHome);
  const media = doc.defaultView!.matchMedia(RAIL_MEDIA);
  const place = () => {
    const held = doc.activeElement; // a moved element loses the keys: they go back to it
    if (media.matches) {
      rail.append(parts.menu, parts.actions);
      if (parts.tabs) parts.tabsAfter.after(parts.tabs);
    } else {
      menuHome.after(parts.menu);
      actionsHome.after(parts.actions);
      if (parts.tabs) parts.bar.after(parts.tabs);
    }
    doc.body.classList.toggle("lab-rail-on", media.matches);
    if (held instanceof (doc.defaultView as Window & typeof globalThis).HTMLElement && held !== doc.body && doc.activeElement !== held) held.focus();
  };
  place();
  media.addEventListener("change", place);

  return (id) => {
    for (const [lab, b] of buttons) {
      if (lab === id) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
    parts.menu.toggleAttribute("data-here", !buttons.has(id)); // a lab with no button of its own: All labs, where it was chosen, is lit
  };
}
