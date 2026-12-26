// Asking before a file takes you to another workspace (the owner's ask,
// 2026-10-28: File ▾ > Open in Design with an image switched to Image
// without a word). The shell asks when a file opened, dropped or pasted
// belongs to a workspace not on screen: "Open in Image?" with Cancel and
// Open in Image. Cancel, Escape or a click outside keep you where you were
// and open nothing. It is all the shared frame's look (dialog-shell.ts).
import { dialogButton, dialogShell } from "./dialog-shell.ts";

/** The words of the question: the heading and the line under it. */
export function openElsewhereWords(fileName: string, kind: string, workspace: string, from: string | null): { heading: string; words: string; confirm: string } {
  const stays = from ? ` ${from} stays as it is, and the workspace menu at the top takes you back.` : "";
  return {
    heading: `Open in ${workspace}?`,
    words: `“${fileName}” is ${kind}, which opens in the ${workspace} workspace.${stays}`,
    confirm: `Open in ${workspace}`,
  };
}

export interface OpenElsewhere {
  /** Asks; true only on the confirm button. A new question answers the one still open with false. */
  ask(fileName: string, kind: string, workspace: string, from: string | null): Promise<boolean>;
  readonly open: boolean;
}

/** The question's pop-up (dialog-shell.ts), appended to `doc`'s body (id `open-elsewhere`). */
export function openElsewhere(doc: Document): OpenElsewhere {
  const shell = dialogShell(doc, { id: "open-elsewhere", title: "", className: "open-elsewhere", size: "question", leave: () => finish(false) });
  shell.dialog.setAttribute("aria-describedby", "open-elsewhere-words");
  const heading = doc.createElement("span");
  heading.id = "open-elsewhere-heading";
  shell.title.append(heading);
  const words = doc.createElement("p");
  words.id = "open-elsewhere-words";
  shell.body.append(words);
  const cancel = dialogButton(doc, "Cancel", "plain", "open-elsewhere-cancel");
  const go = dialogButton(doc, "", "main", "open-elsewhere-confirm");
  shell.foot.append(cancel, go);

  let answer: ((yes: boolean) => void) | null = null;
  const finish = (yes: boolean) => {
    const a = answer;
    answer = null;
    shell.finish();
    a?.(yes);
  };
  cancel.addEventListener("click", () => finish(false));
  go.addEventListener("click", () => finish(true));

  return {
    ask(fileName, kind, workspace, from) {
      finish(false);
      const w = openElsewhereWords(fileName, kind, workspace, from);
      heading.textContent = w.heading;
      words.textContent = w.words;
      go.textContent = w.confirm;
      shell.show(go);
      return new Promise<boolean>((resolve) => (answer = resolve));
    },
    get open() {
      return shell.open;
    },
  };
}
