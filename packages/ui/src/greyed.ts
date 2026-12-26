// A button that is off but can still be reached with Tab, so a keyboard or a screen reader hears its title say why (bug-reports
// #52: Undo, Redo and Exploded view were plain `disabled`, which Tab passes over). Its press does nothing: the button's own
// click handler asks `isGreyed` first. A finger's tap on one shows its title (tooltip.ts), as on a disabled button.

/** Greys `button` out, or puts it back. */
export function greyOut(button: HTMLButtonElement, off: boolean): void {
  if (off === isGreyed(button)) return;
  if (off) button.setAttribute("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");
  button.toggleAttribute("data-greyed", off);
}

/** Whether `greyOut` has it off now. */
export const isGreyed = (button: HTMLButtonElement): boolean => button.hasAttribute("data-greyed");
