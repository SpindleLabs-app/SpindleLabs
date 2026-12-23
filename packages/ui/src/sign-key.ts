// The +/- key beside number boxes that may be negative (touch hunt 22 Dec
// 2026): the iPhone's number keypad has no minus (WebKit bug 193825), so
// "move it 20 mm left" could not be typed. Shown on touch screens only
// (styles/sign-key.css), in the panel's row of buttons. It turns the sign of
// the box being typed in, or typed in last, and leaves the typing there.

/** `text` with its sign turned; an empty box or a 0 becomes "-0", whose 0 the next digit replaces. */
export function turnSign(text: string): string {
  const t = text.trim();
  if (/^[-\u2212]/.test(t)) return t.slice(1).trimStart();
  const bare = t.replace(/^\+\s*/, "");
  return `-${bare === "" ? "0" : bare}`;
}

/** A +/- button for `boxes` (its words name the box it acts on); put it in the panel. */
export function signKey(boxes: readonly HTMLInputElement[]): HTMLButtonElement {
  const document = boxes[0].ownerDocument;
  const key = document.createElement("button");
  key.type = "button";
  key.className = "sign-key";
  key.textContent = "+/\u2212";
  let last: HTMLInputElement | null = null;
  /** The box whose sign was turned and whose "change" the browser won't send as it is left: it counts only what was typed. */
  let owed: HTMLInputElement | null = null;
  const event = (type: string) => new (document.defaultView?.Event ?? Event)(type, { bubbles: true });
  const usable = (b: HTMLInputElement) => b.closest("[hidden]") === null && !b.disabled;
  const target = () => (last !== null && usable(last) ? last : (boxes.find(usable) ?? null));
  const nameOf = (b: HTMLInputElement) => (b.getAttribute("aria-label") ?? b.closest("label")?.textContent ?? "").trim();
  const say = () => {
    const box = target();
    key.title = box === null ? "Turn the number's sign" : `Turn the sign of ${nameOf(box)}`;
    key.setAttribute("aria-label", key.title);
  };
  for (const b of boxes) {
    b.addEventListener("focus", () => {
      last = b;
      say();
    });
    b.addEventListener("change", () => void (owed = null));
    b.addEventListener("blur", () => {
      if (owed === b) b.dispatchEvent(event("change"));
    });
  }
  say();
  // The box keeps the typing, and the phone its keypad.
  for (const type of ["pointerdown", "mousedown"]) key.addEventListener(type, (e) => e.preventDefault());
  key.addEventListener("click", (e) => {
    e.preventDefault();
    const box = target();
    if (!box) return;
    const text = turnSign(box.value);
    box.value = text;
    box.focus();
    say();
    // A number box (type=number) can't be told which of its text to pick out.
    if (text === "-0" && box.type === "text") box.setSelectionRange(1, 2);
    owed = box;
    box.dispatchEvent(event("input"));
  });
  return key;
}
