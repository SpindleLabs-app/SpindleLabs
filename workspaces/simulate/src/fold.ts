// A fold in TestLab's results (packages/ui styles/fold.css draws it): one plain word, shut, over what isn't needed at a
// glance. The panel is made afresh on every redraw (Stress or Bend pressed, a face shown), so whether a fold is open is
// kept here by the answer it belongs to: a new Run starts with its own.

const left = new WeakMap<object, Map<string, boolean>>();

/** The fold named `name` in the result or check `of`, open as the person left it, else as `open` says. */
export function foldFor(doc: Document, of: object, name: string, className = "", open = false): HTMLDetailsElement {
  const box = doc.createElement("details");
  box.className = `fold ${className}`.trim();
  const key = `${className}/${name}`;
  box.open = left.get(of)?.get(key) ?? open;
  const summary = doc.createElement("summary");
  const words = doc.createElement("span");
  words.textContent = name;
  summary.append(words);
  box.append(summary);
  box.addEventListener("toggle", () => {
    const mine = left.get(of) ?? new Map<string, boolean>();
    left.set(of, mine.set(key, box.open));
  });
  return box;
}
