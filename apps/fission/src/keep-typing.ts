// Where the person was typing, kept over an Undo or Redo (B5-7, 22 Dec 2026). Either mounts the workspace again, so the
// size box typed in was gone, the focus fell to the page, and the next Backspace, meant for the box, deleted the picked body.

/** Remembers the text box with the focus now (by its id) and its caret; the function it returns gives both back to the box of that id, if it is on show and nothing else took the focus. */
export function keepTyping(doc: Document): () => void {
  const box = doc.activeElement;
  const id = box?.id;
  if (!box || !id || !isTextBox(box)) return () => {};
  const caret = [box.selectionStart, box.selectionEnd] as const;
  return () => {
    const now = doc.getElementById(id);
    if (!now || !isTextBox(now) || now.disabled || now.checkVisibility?.() === false) return;
    if (doc.activeElement !== null && doc.activeElement !== doc.body && doc.activeElement !== now) return;
    now.focus({ preventScroll: true });
    // Kept inside the value as it is now, which may be shorter.
    if (caret[0] !== null) now.setSelectionRange(Math.min(caret[0], now.value.length), Math.min(caret[1] ?? caret[0], now.value.length));
  };
}

const isTextBox = (e: Element): e is HTMLInputElement | HTMLTextAreaElement => e.localName === "textarea" || (e.localName === "input" && ["text", "search", "tel", "url", "password"].includes((e as HTMLInputElement).type));
