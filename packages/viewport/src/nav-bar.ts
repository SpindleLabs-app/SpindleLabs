// The navigation bar along the bottom of each view (SF3a): what a left-drag
// does (Orbit, Pan, Zoom), Fit, Look at, Home and the standard views, and
// Full screen (SF3d) where the browser allows it. Small
// icon buttons of our own drawing, each named for screen readers and with a
// tooltip saying how to do the same with the mouse.
import type { ViewName } from "./views.ts";
import type { BarNavMode, NavMode } from "./navigation.ts";

export interface NavBarActions {
  mode(mode: BarNavMode): void;
  fit(): void;
  lookAt(): void;
  view(name: ViewName): void;
}

/** 18 px line icons on a 24-unit grid, in the button's text colour. */
const ICONS: Record<string, string> = {
  orbit: '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M18.5 3v4h-4"/><circle cx="12" cy="12" r="2"/>',
  pan: '<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>',
  zoom: '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21M7 10h6M10 7v6"/>',
  fit: '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><rect x="8" y="8" width="8" height="8"/>',
  "look-at": '<path d="M5 6l7-3 7 3v9l-7 3-7-3z"/><path d="M12 21v-6"/><circle cx="12" cy="10" r="1.5"/>',
  home: '<path d="M3 11l9-7 9 7M6 9v11h12V9"/>',
  "full-screen": '<path d="M4 9V4h5M4 4l5 5M20 9V4h-5M20 4l-5 5M4 15v5h5M4 20l5-5M20 15v5h-5M20 20l-5-5"/>',
  "exit-full-screen": '<path d="M9 4v5H4M9 9L3 3M15 4v5h5M15 9l6-6M9 20v-5H4M9 15l-6 6M15 20v-5h5M15 15l6 6"/>',
};
const svg = (name: string) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const MODES: readonly [BarNavMode, string, string][] = [
  ["orbit", "Orbit", "Orbit: left-drag turns the view (Shift+middle-drag any time)"],
  ["pan", "Pan", "Pan: left-drag slides the view (middle-drag any time)"],
  ["zoom", "Zoom", "Zoom: drag up to zoom in toward where you pressed (scroll wheel any time)"],
];
const VIEWS: readonly [ViewName, string, string][] = [
  ["top", "Top", "Look down on the body"],
  ["front", "Front", "Look at the body from the front"],
  ["right", "Right", "Look at the body from the right"],
];

/** Marks each group that starts a row of its own when the bar wraps, so no line is drawn before it (@fission/ui styles/view-controls-rows.css). */
export function markRowStarts(bar: HTMLElement): void {
  let row: number | undefined;
  for (const g of bar.querySelectorAll<HTMLElement>(".nav-group")) {
    if (!g.offsetWidth) continue; // put away, or laid out by the phone's grid
    g.classList.toggle("nav-group-starts-row", row !== undefined && g.offsetTop > row);
    row = g.offsetTop;
  }
}

/** Builds the bar; `showMode` lights the mode in use, `canLookAt` turns Look at on while there is a sketch plane to look at. */
export function navBar(actions: NavBarActions, signal?: AbortSignal): { element: HTMLElement; showMode(mode: NavMode): void; canLookAt(can: boolean): void } {
  const bar = document.createElement("div");
  bar.className = "view-controls view-controls-fold view-controls-rows"; // view-controls-fold.css: one row on a phone while a sheet is open or a sketch is edited; view-controls-rows.css: tidy on two
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "View");
  const button = (label: string, title: string, icon: string | null) => {
    const b = Object.assign(document.createElement("button"), { type: "button", title });
    b.className = "nav-button";
    b.setAttribute("aria-label", label);
    if (icon) b.innerHTML = svg(icon);
    else b.textContent = label;
    return b;
  };
  const group = () => bar.appendChild(Object.assign(document.createElement("span"), { className: "nav-group" }));

  // What a left-drag does: one highlight behind the three that slides to the
  // chosen one (U9b, styles/nav-slider.css; still under reduced motion).
  const modes = group();
  modes.classList.add("nav-slider");
  const slider = modes.appendChild(Object.assign(document.createElement("span"), { className: "nav-slider-mark" }));
  slider.setAttribute("aria-hidden", "true");
  const modeButtons = new Map<BarNavMode, HTMLButtonElement>();
  let shown: NavMode = "orbit";
  const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Puts the highlight on `shown`'s button: where it sits in the group, as laid out now. */
  const place = () => {
    const b = modeButtons.get(shown as BarNavMode);
    slider.hidden = b === undefined; // no tool lit (the Shift to look preset at rest): no highlight
    if (!b || !b.offsetWidth) return; // not laid out (asleep, hidden): placed when it is
    const x = b.offsetLeft, w = b.offsetWidth;
    // Where it is drawn now (mid-slide included), so a press during a slide carries on from there.
    let fromX = x, fromW = w;
    const moving = slider.dataset.placed !== undefined && !slider.hidden && !slider.classList.contains("nav-slider-still") && typeof slider.animate === "function" && !calm();
    if (moving) {
      const now = getComputedStyle(slider);
      fromX = new DOMMatrix(now.transform).m41;
      fromW = parseFloat(now.width) || w;
    }
    slider.getAnimations?.().forEach((a) => a.cancel());
    slider.style.transform = `translate(${x}px, ${b.offsetTop}px)`;
    slider.style.width = `${w}px`;
    slider.style.height = `${b.offsetHeight}px`;
    slider.dataset.placed = shown;
    // The slide: the highlight stretches out toward the new button and then draws in behind it, like a drop of water
    // running along the bar, instead of a plain shift (U9c). Under reduced motion, or on a new layout, it is simply there.
    if (moving && (Math.abs(fromX - x) > 0.5 || Math.abs(fromW - w) > 0.5)) {
      const left = Math.min(fromX, x), reach = Math.max(fromX + fromW, x + w) - left;
      const at = (px: number, pw: number) => ({ transform: `translate(${px}px, ${b.offsetTop}px)`, width: `${pw}px` });
      slider.animate([at(fromX, fromW), { ...at(left, reach), offset: 0.42, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }, at(x, w)], { duration: 380, easing: "cubic-bezier(0.45, 0, 0.2, 1)" });
    }
  };
  // A new layout (the bar wrapping, the phone's 44 px buttons, a first show) moves the highlight at once, never sliding.
  const settle = () => {
    slider.classList.add("nav-slider-still");
    place();
    requestAnimationFrame(() => slider.classList.remove("nav-slider-still"));
  };
  if (typeof ResizeObserver === "function") {
    const watch = new ResizeObserver(() => {
      settle();
      markRowStarts(bar);
    });
    watch.observe(modes);
    watch.observe(bar);
    signal?.addEventListener("abort", () => watch.disconnect());
  }
  for (const [mode, label, title] of MODES) {
    const b = button(label, title, mode);
    b.dataset.nav = mode;
    b.setAttribute("aria-pressed", String(mode === "orbit"));
    b.addEventListener("click", () => actions.mode(mode));
    modes.append(b);
    modeButtons.set(mode, b);
  }

  const frame = group();
  const fit = button("Fit", "Fit all: keep the viewing angle, zoom to show the selection (or everything)", "fit");
  fit.dataset.view = "fit";
  fit.addEventListener("click", () => actions.fit());
  const look = button("Look at", "Look at: straight onto the sketch's plane (open a sketch first)", "look-at");
  look.dataset.view = "look-at";
  // Off, it can still be reached with Tab, so its title is heard saying why (bug-reports #52); a tap on it shows the title (@fission/ui tooltip.ts).
  const greyLook = (off: boolean) => {
    look.toggleAttribute("data-greyed", off);
    if (off) look.setAttribute("aria-disabled", "true");
    else look.removeAttribute("aria-disabled");
  };
  greyLook(true);
  look.addEventListener("click", () => {
    if (!look.hasAttribute("data-greyed")) actions.lookAt();
  });
  frame.append(fit, look);

  const views = group();
  const home = button("Home", "Home view: turn back to the three-quarter angle and show everything", "home");
  home.dataset.view = "home";
  home.addEventListener("click", () => actions.view("home"));
  views.append(home);
  for (const [name, label, title] of VIEWS) {
    const b = button(label, title, null);
    b.dataset.view = name;
    b.addEventListener("click", () => actions.view(name));
    views.append(b);
  }

  // Full screen: the whole app, as F11 would but with the page's own bars
  // kept; Escape (the browser's) or the button again leaves it. Left out
  // where the page can't go full screen (iPhone Safari), never a dead button.
  if (document.fullscreenEnabled) {
    const screen = group();
    const full = button("Full screen", "", "full-screen");
    full.dataset.view = "full-screen";
    const show = () => {
      const on = document.fullscreenElement !== null;
      full.dataset.on = String(on);
      full.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
      full.title = on ? "Exit full screen (Escape)" : "Full screen: the whole window for SpindleLabs";
      full.innerHTML = svg(on ? "exit-full-screen" : "full-screen");
    };
    // A refusal (no click to allow it, a policy) changes nothing and the button stays as it was.
    full.addEventListener("click", () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => show()));
    document.addEventListener("fullscreenchange", show, { signal }); // ended with its view (signal), or the document would keep the bar and its view alive
    show();
    screen.append(full);
  }

  return {
    element: bar,
    showMode(mode) {
      for (const [m, b] of modeButtons) b.setAttribute("aria-pressed", String(m === mode));
      shown = mode;
      place();
    },
    canLookAt(can) {
      if (look.hasAttribute("data-greyed") === can) greyLook(!can);
    },
  };
}
