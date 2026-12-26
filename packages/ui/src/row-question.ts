// A question asked in a list row (Turn off this link? Take it down? Delete it?): it takes the place of everything in the
// row, the words on their own line and the two answers under them at the right, so nothing is squeezed. The focus goes
// to the safe answer; Keep puts the row back as it was, with the focus where it was. For rows in a pop-up on the shared
// frame (dialog-shell.ts). Styles: styles/row-question.css.
import { dialogButton } from "./dialog-shell.ts";

export interface RowQuestionParts {
  words: string;
  /** The safe answer's words. */
  no: string;
  /** The words for doing it. */
  yes: string;
  sure(): void;
  /** Classes of the feature's own: the question, its words, and the two answers. */
  className?: string;
  wordsClass?: string;
  noClass?: string;
  yesClass?: string;
  /** Whether doing it can't be undone (it looks so); true when not given. */
  danger?: boolean;
}

/** Asks in `row`, in place of what is in it; `from` is the button pressed, which has the focus again on Keep. */
export function askInRow(row: HTMLElement, from: HTMLElement, parts: RowQuestionParts): void {
  const doc = row.ownerDocument;
  const was = [...row.childNodes];
  const box = doc.createElement("div");
  box.className = `row-question${parts.className ? ` ${parts.className}` : ""}`;
  box.setAttribute("role", "group");
  const words = doc.createElement("p");
  words.className = `row-question-words${parts.wordsClass ? ` ${parts.wordsClass}` : ""}`;
  words.textContent = parts.words;
  box.setAttribute("aria-label", parts.words);
  const answers = doc.createElement("div");
  answers.className = "row-question-answers";
  const no = dialogButton(doc, parts.no);
  const yes = dialogButton(doc, parts.yes, parts.danger === false ? "plain" : "danger");
  if (parts.noClass) no.classList.add(...parts.noClass.split(" "));
  if (parts.yesClass) yes.classList.add(...parts.yesClass.split(" "));
  const back = () => {
    row.replaceChildren(...was);
    from.focus();
  };
  no.addEventListener("click", back);
  yes.addEventListener("click", () => parts.sure());
  // Escape answers the question, not the whole pop-up.
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    back();
  });
  answers.append(no, yes);
  box.append(words, answers);
  row.replaceChildren(box);
  no.focus();
}
