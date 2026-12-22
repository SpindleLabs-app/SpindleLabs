// TestLab's number boxes (bug-reports #33, A4-3). A browser's number box (type="number") silently dropped what it
// could not read: "1,5" became 15, "5 kg" 5, "2*3" 23, "36,5" 365, so a different number was tested with nothing
// said. Each box is a text box read by core's `readDecimalText`, as Design's size boxes are (issue #518): a decimal
// comma is a decimal ("1,5" is 1.5), a comma that could separate thousands is refused in words, and anything else
// that isn't a plain number is refused in words, never trimmed into another number. An empty box reads as NaN, as
// before, so the set-up's own refusal ("type an amount") says what is missing.
import { commaWords, readDecimalText } from "@fission/core";

/** What a box says for `text` it can't read as a number; null when it reads (or is empty). */
export function numberBoxRefusal(text: string): string | null {
  if (text.trim() === "") return null;
  const read = readDecimalText(text);
  if (!("why" in read)) return null;
  return read.why === "comma" ? commaWords(text) : `"${text.trim()}" isn't a number: type the number alone (a decimal point or one decimal comma is fine), and choose its unit from the list beside it.`;
}

/** The number in `text` (NaN when empty), or null when it can't be read (`numberBoxRefusal` says why). */
export function numberBoxValue(text: string): number | null {
  if (text.trim() === "") return Number.NaN;
  const read = readDecimalText(text);
  return "why" in read ? null : read.value;
}

/**
 * A number box: a text box that brings up the phone's decimal keypad, showing `value`; on a change, `change` with the
 * number read, or `refuse` with the words why it can't be (the box keeps its text so it can be put right).
 */
export function numberBox(doc: Document, o: { name: string; value: number | string; label: string; change: (x: number) => void; refuse: (words: string) => void }): HTMLInputElement {
  const input = doc.createElement("input");
  input.type = "text";
  input.name = o.name;
  input.inputMode = "decimal";
  input.autocomplete = "off";
  input.value = String(o.value);
  input.setAttribute("aria-label", o.label);
  input.addEventListener("change", () => {
    const x = numberBoxValue(input.value);
    if (x === null) o.refuse(numberBoxRefusal(input.value)!);
    else o.change(x);
  });
  return input;
}
