// The app's version beside its name in the top bar: the number What's new
// (whats-new.ts) and Settings > About name, from the one build constant, so
// they can't disagree. The kernel's own version is only in Settings > About.

/**
 * Shows `version` on the button and in the name's tooltip (for a bar with no
 * room for it); a press calls `onOpen`. A build that doesn't know its version
 * (made without main's history) keeps the button hidden, never a made-up number.
 */
export function showAppVersion(button: HTMLButtonElement, version: string | null, onOpen: () => void): void {
  button.hidden = version === null;
  if (version === null) return;
  button.textContent = version;
  button.title = "See what's new";
  button.setAttribute("aria-label", `Version ${version}, see what's new`);
  if (button.parentElement) button.parentElement.title = `SpindleLabs ${version}`;
  button.addEventListener("click", onOpen);
}
