// Words for a screen reader about something the page shows only by a colour or away from where the person is (bug-reports
// #52: a step that breaks, Print check's and Measure's answers, a finished test). One status region a page, out of sight,
// made before anything is said: a region that appears already filled is often not read. Each message is an element of its
// own, so two said together are both read, and one said again is read again.

const regions = new WeakMap<Document, HTMLElement>();
/** How many messages stay in the region; the oldest go, which no screen reader reads out. */
export const SAID_KEPT = 4;

/** Makes `doc`'s region if it has none, and returns what says words in it. */
export function announcer(doc: Document): (words: string) => void {
  const region = (): HTMLElement => {
    const had = regions.get(doc);
    if (had?.isConnected) return had;
    const made = doc.createElement("div");
    made.className = "said";
    made.id = "said"; // read by the browser tests
    made.setAttribute("role", "status");
    made.setAttribute("aria-live", "polite");
    made.setAttribute("aria-atomic", "false"); // only what is new is read
    doc.body.append(made);
    regions.set(doc, made);
    return made;
  };
  region();
  return (words) => {
    if (words.trim() === "") return;
    const at = region();
    const line = doc.createElement("p");
    line.textContent = words;
    at.append(line);
    while (at.childElementCount > SAID_KEPT) at.firstElementChild!.remove();
  };
}
