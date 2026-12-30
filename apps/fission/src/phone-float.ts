// The phone's tool bar over the 3D view (Ben's iPhone notes, 10-28): at
// phone width a tool's own buttons live in the Properties sheet or at the far
// end of the toolbar's sideways scroll, out of sight, so a beginner could not
// find how to finish a sketch or an extrude. While a tool is open this bar
// sits along the top of the view with what ends it: a big Finish, the one filled button
// (Finish Sketch, Finish Extrude, Finish Move, Finish Rotate, Finish Scale, Finish Combine, Finish Chamfer, Finish Shell, Finish Edit) and Cancel where the tool has
// one; while a sketch's plane is being picked, the words "Tap a plane or
// face" with the three planes and Cancel, so the plane prompt no longer needs
// the sheet that covered the view. Every button only presses the tool's own
// button (the one the workspace already listens to), so the bar can never do
// anything the tool could not, and it shows a disabled OK as disabled. What
// the tool's panel says is wrong (its error, or why OK is off) is shown on
// the bar in words too, since the sheet holding it is closed and a button's
// title never shows on touch (weak-spot hunt 10-29). When a tool ends, the
// Properties sheet is put away too, leaving the whole view.
// Wider screens never show the bar (styles/phone-float.css).
import "./styles/phone-float.css";
import { barSays, withIcon } from "@fission/ui";

/** A tool the bar can end: its panel (shown while the tool is open), its own OK and Cancel, and the words on the bar's Finish. */
interface Ender {
  kind: string;
  panel: string;
  ok: string;
  cancel: string | null;
  label: string;
  /** The panel's error lines, shown on the bar whenever they are. */
  errors: readonly string[];
  /** The panel's line saying why OK is off, shown on the bar while it is; null when the tool has none. */
  status: string | null;
  /** The tool's usual next step, on the bar beside Finish so it needs no hunt along the toolbar: its button's id, words and the tool's own button it presses. */
  next?: { id: string; label: string; target: string };
}

/** In order: Extrude first (it is started from inside a sketch, which it leaves). */
export const ENDERS: readonly Ender[] = [
  // Pick a new face (bug-reports #44): the planes stay offered (`floatState`) until a place is picked, then Finish and Cancel; another face can still be tapped.
  { kind: "new-face", panel: "#new-face-ok:enabled", ok: "#new-face-ok", cancel: "#sketch-cancel", label: "Finish Pick", errors: ["#sketch-pick-error"], status: null },
  { kind: "extrude", panel: "#extrude-panel", ok: "#extrude-ok", cancel: "#extrude-cancel", label: "Finish Extrude", errors: ["#extrude-error"], status: "#extrude-to-face[data-wait]:not([hidden]), #extrude-wait:not([hidden]), #extrude-status:not([hidden])" },
  // Rotate is Move's panel opened as Rotate (Ben, 2026-10-29: two tools), so it is looked for first.
  { kind: "rotate", panel: '#move-panel[data-kind="rotate"]', ok: "#move-ok", cancel: "#move-cancel", label: "Finish Rotate", errors: ["#move-error"], status: "#move-pick:not([hidden])" },
  // Scale (step 35e2) is Move's panel opened as Scale, likewise.
  { kind: "scale", panel: '#move-panel[data-kind="scale"]', ok: "#move-ok", cancel: "#move-cancel", label: "Finish Scale", errors: ["#move-error"], status: "#move-pick:not([hidden])" },
  { kind: "move", panel: "#move-panel", ok: "#move-ok", cancel: "#move-cancel", label: "Finish Move", errors: ["#move-error"], status: "#move-pick:not([hidden])" },
  // Combine (#504): the sheet opens by itself once a tool is picked and shuts again by a tap on the view; the bar keeps Finish and Cancel in reach.
  // While the kernel checks a Combine (robot arm join, 2026-12-11), its progress bar's words and time so far are the bar's words and Cancel reads Stop as the panel's does.
  { kind: "combine", panel: "#combine-panel", ok: "#combine-ok", cancel: "#combine-cancel", label: "Finish Combine", errors: ["#combine-error"], status: "#combine-working" },
  // Chamfer (step 44a-app2): the edges are tapped on the view with the sheet shut, so Finish and Cancel stay in reach here.
  { kind: "chamfer", panel: "#chamfer-panel", ok: "#chamfer-ok", cancel: "#chamfer-cancel", label: "Finish Chamfer", errors: ["#chamfer-error"], status: null },
  // Shell (step 35h2c-app2): the faces are tapped on the view with the sheet shut, so Finish and Cancel stay in reach here.
  { kind: "shell", panel: "#shell-panel", ok: "#shell-ok", cancel: "#shell-cancel", label: "Finish Shell", errors: ["#shell-error"], status: null },
  // Pattern (step 61c): bodies are tapped on the view with the sheet shut, so Finish and Cancel stay in reach here.
  { kind: "pattern", panel: "#pattern-panel", ok: "#pattern-ok", cancel: "#pattern-cancel", label: "Finish Pattern", errors: ["#pattern-error"], status: null },
  // Mirror asks for its bodies on the view and then its plane in the sheet; Duplicate only for a body, so it has nothing to finish.
  { kind: "mirror", panel: '#copy-panel[data-kind="mirror"]', ok: "#copy-ok", cancel: "#copy-cancel", label: "Finish Mirror", errors: ["#copy-error"], status: "#copy-wait" },
  { kind: "duplicate", panel: '#copy-panel[data-kind="duplicate"]', ok: "#copy-ok", cancel: "#copy-cancel", label: "Finish Duplicate", errors: ["#copy-error"], status: null },
  // Construct (step 59a2): faces, edges and corners are tapped on the view with the sheet shut, so Finish and Cancel stay in reach here.
  { kind: "construct", panel: "#construct-panel", ok: "#construct-ok", cancel: "#construct-cancel", label: "Finish Construct", errors: ["#construct-error"], status: null },
  { kind: "edit", panel: "#feature-edit", ok: "#feature-edit-ok", cancel: "#feature-edit-cancel", label: "Finish Edit", errors: ["#feature-edit-error"], status: "#edit-to-face[data-wait]:not([hidden])" },
  // Extrude beside Finish Sketch (UI audit 2026-11-12): the sketch toolbar's Extrude sits past the screen's right edge at
  // phone width, so a box took Finish Sketch then Extrude along the main toolbar. It presses the toolbar's own Extrude,
  // which finishes the sketch and offers it (a shape half drawn waits once, as there).
  { kind: "sketch", panel: ".sketchbar-finish", ok: "#finish-sketch", cancel: null, label: "Finish Sketch", errors: [], status: null, next: { id: "float-extrude", label: "Extrude", target: "#extrude" } },
];

/**
 * Finish's tool name ("Combine" in "Finish Combine") in a span of its own, which the narrowest phones hide but still
 * read out (phone-float.css): at 320 px "Finish Combine" and Cancel needed 233 px against the bar's 208 and wrapped to
 * two rows, the second under the tool's hint (SL #764 item 8). The words stay the same text.
 */
function toolWord(button: HTMLElement): void {
  const word = button.querySelector(".tool-word") ?? button;
  const text = word.textContent ?? "";
  const space = text.indexOf(" ");
  if (space < 0) return;
  const tool = Object.assign(button.ownerDocument.createElement("span"), { className: "phone-float-tool", textContent: text.slice(space) });
  word.replaceChildren(text.slice(0, space), tool);
}

/** The sketch's three planes, by the sketch panel's button ids, in its words. */
const PLANES = [["XY", "Ground"], ["XZ", "Front"], ["YZ", "Side"]] as const;
/** The sketch panel's construction plane buttons (59a3, behind ?construct), proxied after the three. */
const CONSTRUCT_PLANES = "[id^='sketch-plane-construct-']";

/** An element in the page and on show: connected (a sleeping workspace's slots are taken out) with no hidden ancestor. */
function shown(el: Element | null): el is HTMLElement {
  return el !== null && el.isConnected && el.closest("[hidden]") === null;
}

/** What the bar says is wrong for `ender`: its first error on show, else (with OK `off`) why OK is off; "" for nothing. */
export function floatWhy(root: ParentNode, ender: Ender, off: boolean): string {
  for (const sel of ender.errors) {
    const text = root.querySelector(sel);
    if (shown(text) && text.textContent?.trim()) return text.textContent.trim();
  }
  const status = off && ender.status ? root.querySelector(ender.status) : null;
  if (!shown(status)) return "";
  // A shared progress bar (packages/ui progress-bar.ts) is said as its words then its time, in one line.
  return status.classList.contains("progress-bar") ? barSays(status) : (status.textContent?.trim() ?? "");
}

/** What the bar shows now: the plane prompt, a tool to end, or nothing. */
export function floatState(root: ParentNode): { kind: "pick" } | { kind: "end"; ender: Ender } | null {
  if (shown(root.querySelector("#sketch-plane-XY")) && !shown(root.querySelector("#new-face-ok:enabled"))) return { kind: "pick" };
  for (const ender of ENDERS) if (shown(root.querySelector(ender.panel)) && root.querySelector(ender.ok)) return { kind: "end", ender };
  return null;
}

/** Puts the bar in `viewport`, kept up to date with what `workspace` shows. */
export function startPhoneFloat(workspace: HTMLElement, viewport: HTMLElement, closeProperties: () => void) {
  const bar = document.createElement("div");
  bar.id = "phone-float";
  bar.className = "phone-float";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Tool");
  bar.hidden = true;
  // A press on the bar is not a press on the view: the view's own listeners on #viewport (the sketch's pointer
  // position for its typed boxes, a sheet put away by a tap on the view) never hear it.
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) bar.addEventListener(type, (e) => e.stopPropagation());
  viewport.append(bar);
  // WebKit (Safari, every iPhone browser) moves a tap's click onto a button near the finger: a sketch corner tapped
  // 15 px under the bar finished the sketch (CI run 40805491664). So a click from a press counts only when the press
  // began on the bar; a keyboard's Enter or Space (a click with no presses, detail 0) still works.
  let pressOnBar = false;
  document.addEventListener("pointerdown", (e) => (pressOnBar = e.target instanceof Node && bar.contains(e.target)), true);
  /** A bar button pressing the tool's own `target` (looked up at the press: a panel's buttons are rebuilt as it changes). */
  const proxy = (id: string, words: string, target: string, className = "") => {
    const b = Object.assign(document.createElement("button"), { type: "button", id, className, textContent: words });
    b.addEventListener("click", (e) => {
      if (e.detail !== 0 && !pressOnBar) return;
      workspace.querySelector<HTMLButtonElement>(target)?.click();
    });
    return b;
  };
  let last = "";
  /** The last key with its words left out, while words were shown: a key the same but for them only changes the words. */
  let lastShape = "";
  let open = false;
  const update = () => {
    const state = floatState(workspace);
    const okButton = state?.kind === "end" ? workspace.querySelector<HTMLButtonElement>(state.ender.ok) : null;
    // The key: what is shown and whether OK is on, so the bar is rebuilt only when that changes.
    const why = state?.kind === "end" ? floatWhy(workspace, state.ender, okButton?.disabled ?? false) : "";
    // 59a3: the construction planes the panel offers too, each pressed by its own panel button (a plane may be off screen).
    const constructs = state?.kind === "pick" ? [...workspace.querySelectorAll<HTMLButtonElement>(CONSTRUCT_PLANES)].filter(shown) : [];
    // Why the face tapped can't be sketched on: the panel is in the sheet, shut while the view is tapped. Said here alone:
    // phone-float.css hides the same words at the finger, where they lay over the plane buttons or the face.
    const refusal = workspace.querySelector("#sketch-pick-error");
    const refused = shown(refusal) ? (refusal.textContent ?? "") : "";
    // The panel's own Cancel words (Combine's reads Stop while the kernel checks).
    const cancelWords = (state?.kind === "end" && state.ender.cancel ? workspace.querySelector(state.ender.cancel)?.textContent?.trim() : "") || "Cancel";
    const key = state === null ? "" : state.kind === "pick" ? `pick:${refused}:${constructs.map((b) => `${b.id}=${b.textContent}`).join(",")}` : `${state.ender.kind}:${okButton?.disabled ? "off" : "on"}:${why}:${cancelWords}`;
    if (key === last) return;
    // Only the words changed (a Combine's working line counting its seconds): said in place, so the buttons stay the
    // same elements and a tap on Stop is never lost to the bar being built again under the finger.
    const shape = (k: string) => (k.startsWith(`${state?.kind === "end" ? state.ender.kind : ""}:`) ? k.replace(`:${why}:`, "::") : k);
    const said = bar.querySelector<HTMLElement>("#float-why");
    if (state?.kind === "end" && why !== "" && said !== null && lastShape !== "" && shape(key) === lastShape) {
      said.textContent = why;
      last = key;
      return;
    }
    last = key;
    lastShape = state?.kind === "end" && why !== "" ? shape(key) : "";
    // A tool ended (Finish, OK, Cancel, Escape, Undo): the Properties sheet goes too, so the whole view is back.
    if (state === null && open) closeProperties();
    open = state !== null;
    bar.hidden = state === null;
    bar.dataset.kind = state === null ? "" : state.kind === "pick" ? "pick" : state.ender.kind;
    if (state === null) return bar.replaceChildren();
    if (state.kind === "pick") {
      const words = Object.assign(document.createElement("span"), { className: `phone-float-words${refused ? " phone-float-refused" : ""}`, textContent: refused || "Tap a plane or face" });
      const planes = PLANES.map(([p, name]) => proxy(`float-plane-${p}`, name, `#sketch-plane-${p}`, "phone-float-plane"));
      for (const b of constructs) planes.push(proxy(`float-${b.id.slice("sketch-".length)}`, b.textContent ?? "", `#${CSS.escape(b.id)}`, "phone-float-plane"));
      return bar.replaceChildren(words, ...planes, proxy("float-cancel", "Cancel", "#sketch-cancel"));
    }
    const finish = withIcon(proxy("float-finish", state.ender.label, state.ender.ok, "phone-float-finish"), "finish");
    if (state.ender.cancel) toolWord(finish); // Finish Sketch alone fits whole
    finish.disabled = okButton?.disabled ?? false;
    if (finish.disabled) finish.title = why || "Not yet: the panel in Properties says why";
    bar.replaceChildren(...(okButton?.hidden ? [] : [finish])); // Duplicate has no OK: a tap on a body does it
    const next = state.ender.next;
    if (next && workspace.querySelector(next.target)) {
      const button = withIcon(proxy(next.id, next.label, next.target, "phone-float-next"), "extrude");
      button.setAttribute("aria-label", next.label); // its name when the narrowest phones show only the icon (phone-float.css)
      bar.append(button);
    }
    if (state.ender.cancel) bar.append(proxy("float-cancel", cancelWords, state.ender.cancel));
    if (why) {
      const words = Object.assign(document.createElement("span"), { id: "float-why", className: `phone-float-words phone-float-why${floatWhy(workspace, { ...state.ender, status: null }, false) ? "" : " phone-float-todo"}`, textContent: why }); // what to do is lit; what went wrong is not
      words.setAttribute("role", "status");
      bar.append(words);
    }
  };
  /**
   * While words are over the view (Print check's), where the bar and the tool's hint under it end, px down the view:
   * the words go below (overlay-legend.css). Measured only then, as both wrap by the screen's width.
   */
  const placeWords = () => {
    const words = viewport.querySelector<HTMLElement>(".overlay-legend:not([hidden])");
    if (!words) return;
    const top = viewport.getBoundingClientRect().top;
    const ends = [bar, ...viewport.querySelectorAll<HTMLElement>(".move-panel-hint")].filter(shown).map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.bottom - top);
    const end = `${Math.ceil(Math.max(0, ...ends))}px`;
    if (words.style.getPropertyValue("--view-tools-end") !== end) words.style.setProperty("--view-tools-end", end);
  };
  globalThis.addEventListener?.("resize", placeWords);
  new MutationObserver(() => (update(), placeWords())).observe(workspace, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "disabled"], characterData: true });
  update();
}
