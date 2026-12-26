// The public library's dialogs (community C3c; behind the ?share switch until the legal check): File ▾ > Publish to the
// library… puts a copy of the open design in the library with a title, description, licence, tags and a picture; My
// library (from the account dialog) lists the person's published designs with Take down, asking first. The requests are
// the account side's (apps/fission src/library.ts, @fission/account library.ts); this file is the two dialogs and their
// words. Built on the sharing dialogs' card and look (share.ts, styles/share.css); its own bits in styles/publish.css.
// Every word about terms here is a PLACEHOLDER until a lawyer has checked it.

import { dialogButton } from "./dialog-shell.ts";
import { savedWhen } from "./project-list.ts";
import { askInRow } from "./row-question.ts";
import { asDialog, type Dialog, shareCard } from "./share.ts";

export const PUBLISH_TITLE = "Publish to the library";
export const PUBLISH_NOTE = "Publishing puts a copy of this design, as it is now, in the public library. Anyone can find it without an account, and anyone signed in can download their own copy. Your display name is shown with it, never your account or email. Later changes you make are not in it. You can take it down at any time.";
/** PLACEHOLDER words until a lawyer has checked the library's terms. */
export const PUBLISH_TERMS_PLACEHOLDER = "Placeholder terms, not yet checked by a lawyer: only publish designs that are yours or that you may share under the licence you pick. Designs can be reported and taken down.";
export const PUBLISHED_WORDS = "Published. It's in the library now.";
export const TAGS_HINT = "Up to 8, separated by commas or spaces: lowercase letters, digits and dashes.";

export const MY_LIBRARY_TITLE = "My library";
export const MY_LIBRARY_NOTE = "The designs you have published. Take one down and nobody can find or download it again.";
export const NO_ENTRIES = "You haven't published any designs yet. File > Publish to the library… puts one in.";
export const takeDownQuestion = (title: string) => `Take “${title}” out of the library? Nobody can find or download it again, and its file is deleted. This can't be undone.`;

/** A licence as the dialog offers it. */
export interface LicenceChoice {
  readonly id: string;
  readonly name: string;
  readonly says: string;
}

/** What the person filled in. */
export interface PublishForm {
  readonly title: string;
  readonly description: string;
  readonly licence: string;
  readonly tags: readonly string[];
  readonly picture: string | null;
}

export interface PublishParts {
  /** The name of the design open now (the title to start from). */
  name(): string;
  /** A small picture of what is on screen as a data: address, or null; taken once when the dialog opens. */
  picture(): string | null;
  /** The licences, the default first. */
  readonly licences: readonly LicenceChoice[];
  /** What the library would refuse in the form, in words, or null when it is fine. Asks nothing. */
  problem(form: PublishForm): string | null;
  /** Publishes the open design with the form; throws the words to say when it can't. */
  publish(form: PublishForm): Promise<void>;
  /** Shows the person's published designs (My library), the new one at the top; no See it without it. */
  see?(): void;
}

/** The tags as typed ("Desk, cable  clip") as the library keeps them: lowercase, split on commas and spaces, no blanks. */
export function tagsFrom(typed: string): string[] {
  return typed
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((t) => t !== "");
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The Publish dialog (id `publish`): the form, then only that it is published, with See it. */
export function publishDialog(doc: Document, parts: PublishParts): Dialog {
  const c = shareCard(doc, "publish", PUBLISH_TITLE, { className: "publish" });
  const { el, say } = c;
  const label = (forId: string, words: string) => {
    const l = el("label", { className: "share-label", textContent: words });
    l.htmlFor = forId;
    return l;
  };
  const picture = el("img", { id: "publish-picture", className: "share-picture", alt: "" });
  Object.assign(picture, { width: 192, height: 128 });
  const title = el("input", { type: "text", id: "publish-name", className: "share-field", autocomplete: "off" });
  const description = el("textarea", { id: "publish-description", className: "share-field", rows: 3, placeholder: "What it is, how to print or use it (optional)" });
  const licence = el("select", { id: "publish-licence", className: "share-field dark-select" });
  licence.append(...parts.licences.map((l) => Object.assign(el("option"), { value: l.id, textContent: l.name })));
  const says = el("p", { id: "publish-licence-says", className: "share-note" });
  const tags = el("input", { type: "text", id: "publish-tags", className: "share-field", autocomplete: "off", placeholder: "desk, clip" });
  const form = el("div", { id: "publish-form", className: "publish-form" });
  form.append(
    el("p", { className: "share-note", textContent: PUBLISH_NOTE }),
    picture,
    label("publish-name", "Title"),
    title,
    label("publish-description", "Description"),
    description,
    label("publish-licence", "Licence"),
    licence,
    says,
    label("publish-tags", "Tags"),
    tags,
    el("p", { className: "share-note", textContent: TAGS_HINT }),
    el("p", { className: "share-note share-terms", id: "publish-terms", textContent: PUBLISH_TERMS_PLACEHOLDER }),
  );
  c.body.append(form);
  const problem = el("p", { id: "publish-problem", className: "share-status bad" });
  const cancel = dialogButton(doc, "Cancel", "plain", "publish-cancel");
  const go = dialogButton(doc, "Publish", "main", "publish-go");
  const see = dialogButton(doc, "See it", "main", "publish-see");
  see.title = "Open My library, where you can take it down again";
  c.foot.append(problem, c.status, cancel, go, see);

  let shot: string | null = null;
  let busy = false;
  const read = (): PublishForm => ({ title: title.value, description: description.value, licence: licence.value, tags: tagsFrom(tags.value), picture: shot });
  /** The licence's sentence, and the first thing wrong (Publish is off while there is one, and it says so beside it). */
  const check = () => {
    says.textContent = parts.licences.find((l) => l.id === licence.value)?.says ?? "";
    const wrong = parts.problem(read());
    problem.textContent = wrong ?? "";
    go.disabled = wrong !== null || busy;
  };
  /** The form, or (published) only the words and what to do next. */
  const show = (published: boolean) => {
    form.hidden = published;
    problem.hidden = cancel.hidden = go.hidden = published;
    see.hidden = !published || !parts.see;
    c.status.classList.toggle("publish-said", published);
    if (published) c.body.append(c.status);
    else c.foot.insertBefore(c.status, cancel);
  };
  for (const field of [title, description, tags]) field.addEventListener("input", () => (say(""), check()));
  licence.addEventListener("change", check);
  cancel.addEventListener("click", () => c.finish());
  see.addEventListener("click", () => {
    c.finish();
    parts.see?.();
  });
  go.addEventListener("click", () => {
    if (parts.problem(read()) !== null) return;
    busy = true;
    check();
    void c
      .run(async () => {
        say("Publishing…");
        await parts.publish(read());
        show(true);
        say(PUBLISHED_WORDS);
        (see.hidden ? c.close : see).focus();
      })
      .finally(() => {
        busy = false;
        check();
      });
  });

  return asDialog(c, async () => {
    shot = parts.picture();
    picture.hidden = shot === null;
    if (shot) picture.src = shot;
    else picture.removeAttribute("src");
    title.value = parts.name().trim().slice(0, 100);
    description.value = "";
    tags.value = "";
    licence.value = parts.licences[0]?.id ?? "";
    show(false);
    say("");
    check();
    c.show(title);
  });
}

/** One of the person's published designs, as My library shows it. */
export interface LibraryRow {
  readonly id: string;
  readonly title: string;
  readonly picture: string | null;
  /** live: in the library; removed: taken down after a report; waiting: still being published (or never finished). */
  readonly state: "live" | "removed" | "waiting";
  /** When it was published (or started, while waiting). */
  readonly at: Date;
}

export interface MyLibraryParts {
  /** The person's designs; throws the words to say when it can't. */
  list(): Promise<LibraryRow[]>;
  /** Takes one down and deletes its file; throws the words to say when it can't. */
  takeDown(id: string): Promise<void>;
  now?: () => Date;
}

/** The words under a design's title in My library. */
export function rowWhen(row: LibraryRow, now: Date): string {
  const when = savedWhen(row.at, now).replace(/^Saved /, "");
  if (row.state === "removed") return `Taken down after a report · ${when}`;
  if (row.state === "waiting") return `Not finished publishing · ${when}`;
  return `In the library · published ${when === "just now" || when.endsWith(" ago") ? when : `on ${when}`}`;
}

/** The My library dialog (id `my-library`). */
export function myLibraryDialog(doc: Document, parts: MyLibraryParts): Dialog {
  const c = shareCard(doc, "my-library", MY_LIBRARY_TITLE, { className: "publish" });
  const { el, say } = c;
  const note = el("p", { className: "share-note", textContent: MY_LIBRARY_NOTE });
  const items = el("ul", { id: "my-library-items", className: "share-items" });
  c.body.append(note, items, c.status);
  let filling = 0;

  async function fill(): Promise<void> {
    const ticket = ++filling;
    let rows: LibraryRow[];
    try {
      rows = await parts.list();
    } catch (e) {
      if (ticket === filling) say(`Your designs can't be listed right now. ${message(e)}`, true);
      return;
    }
    if (ticket !== filling) return;
    items.replaceChildren(...rows.map(rowFor));
    note.hidden = rows.length === 0; // then the one sentence says how to get a first one
    if (c.status.textContent === "" && rows.length === 0) say(NO_ENTRIES);
  }

  function rowFor(row: LibraryRow): HTMLLIElement {
    const li = el("li", { className: "share-item" });
    li.dataset.id = row.id;
    if (row.picture) li.append(Object.assign(el("img", { className: "publish-thumb", src: row.picture, alt: "" }), { width: 72, height: 48 }));
    const words = el("div", { className: "share-item-words" });
    words.append(el("span", { className: "share-item-name", textContent: row.title }), el("span", { className: "share-item-when", textContent: rowWhen(row, (parts.now ?? (() => new Date()))()) }));
    const actions = el("div", { className: "share-item-actions" });
    const down = dialogButton(doc, "Take down");
    down.classList.add("publish-take-down");
    down.title = `Take “${row.title}” out of the library (asks first)`;
    down.addEventListener("click", () =>
      askInRow(li, down, {
        words: takeDownQuestion(row.title),
        no: "Keep it",
        yes: "Take down",
        wordsClass: "share-item-question",
        noClass: "publish-keep",
        yesClass: "publish-take-down-sure",
        sure: () =>
          void c.run(async () => {
            try {
              await parts.takeDown(row.id);
            } finally {
              await fill();
            }
          }),
      }),
    );
    actions.append(down);
    li.append(words, actions);
    return li;
  }

  return asDialog(c, async () => {
    say("");
    items.replaceChildren();
    c.show();
    await fill();
  });
}
