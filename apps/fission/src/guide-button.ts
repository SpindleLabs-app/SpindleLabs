// The top bar's Guide button (in Menu at phone width) opens the guide, a
// scrolling, 3D explanation of how SpindleLabs works (@fission/viewport's
// guide/). A ?guide link opens it straight away, for showing someone, and
// ?guide=<chapter id> at that chapter. A link marked data-guide="<chapter id>"
// anywhere (the landing page's "How it works" and "How it's built and
// tested") opens it in place at that chapter, over the page it is on, which
// is still there when it closes; its href (?guide=…) is for a new tab, or
// before this file has loaded.
// Pressed again while open (by keys or a screen reader: the guide covers
// the screen) it closes, like AI and Community.
import "./frame-guard.ts"; // a framed page stops here (audit S10)
import { openGuide } from "@fission/viewport";

const button = document.getElementById("guide-open");
let open: HTMLDialogElement | null = null;
function toggle(chapter?: string, from: HTMLElement | null = button) {
  if (open) return open.close();
  open = openGuide(from, chapter);
  button?.setAttribute("aria-pressed", "true");
  open.addEventListener("close", () => {
    open = null;
    button?.setAttribute("aria-pressed", "false");
  });
}
button?.setAttribute("aria-pressed", "false");
button?.addEventListener("click", () => toggle());
document.addEventListener("click", (e) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab or window follows the href
  const link = (e.target as Element | null)?.closest?.<HTMLElement>("a[data-guide]");
  if (!link || open) return;
  e.preventDefault();
  toggle(link.dataset.guide || undefined, link);
});
const asked = new URLSearchParams(location.search).get("guide");
if (asked !== null) toggle(asked || undefined);
