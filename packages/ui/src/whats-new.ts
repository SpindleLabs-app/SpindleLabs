// What's new (Settings > About): the public list of what changed for the
// person using SpindleLabs, from WHATS_NEW.md at the repository root (the
// app's build passes its text in, with every public line not folded in yet
// numbered by .github/scripts/changelog.py public). Pure: parse the text,
// then build the list's HTML; `whatsNewDialog` is the pop-up that shows it.
// Styles: src/styles/whats-new.css.
import { dialogShell } from "./dialog-shell.ts";

export interface WhatsNewVersion {
  /** "0.35.41". */
  version: string;
  /** "2026-11-07", the UTC day it reached main. */
  date: string;
  /** "2026-11-07T23:57:21Z", the moment it reached main, when the build knew it. */
  time?: string;
  /** One plain-words line per change. */
  entries: string[];
}

const HEADING = /^## (\d+\.\d+\.\d+) \((\d{4})-(\d{2})-(\d{2})\)$/;

/**
 * The versions in WHATS_NEW.md's text, newest first, as written. Anything
 * before the first version heading (the title and its note) is left out, a
 * "- " line is one entry, an indented line carries on the entry above it,
 * and a version with no entries is dropped, so a bad hand edit can never
 * show an empty heading. `times` gives versions the moment they reached main.
 */
export function parseWhatsNew(text: string, times: Readonly<Record<string, string>> = {}): WhatsNewVersion[] {
  const out: WhatsNewVersion[] = [];
  let current: WhatsNewVersion | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const m = HEADING.exec(line);
    if (m) {
      current = { version: m[1]!, date: `${m[2]}-${m[3]}-${m[4]}`, entries: [], ...(times[m[1]!] === undefined ? {} : { time: times[m[1]!]! }) };
      out.push(current);
    } else if (line.startsWith("## ")) {
      current = null; // a heading that isn't a version: its lines aren't shown
    } else if (current && line.startsWith("- ")) {
      current.entries.push(line.slice(2).trim());
    } else if (current && current.entries.length && /^\s+\S/.test(line)) {
      current.entries[current.entries.length - 1] += ` ${line.trim()}`;
    }
  }
  return out.filter((v) => v.entries.length > 0);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-07" as "7 Nov 2026" (the date is a calendar day, so no time zone moves it). */
export function whatsNewDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month} ${m[1]}` : iso;
}

/** The calendar day a version came out where the reader is: the file's dates are UTC, so a morning in Perth is still the day before there. */
function readersDay(v: WhatsNewVersion): string {
  const t = new Date(v.time ?? NaN);
  if (Number.isNaN(t.getTime())) return v.date;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * HTML for the list: one section per version, headed by its day with its number small beside it, then its changes. A
 * version of the same day as the one above it is marked `data-same-day`, so the day is seen once. Every word is escaped.
 */
export function whatsNewList(versions: readonly WhatsNewVersion[]): string {
  if (!versions.length) return `<p class="whats-new-empty">Nothing to show yet.</p>`;
  let above = "";
  return versions
    .map((v) => {
      const day = whatsNewDate(readersDay(v));
      const same = day === above;
      above = day;
      return (
        `<section data-version="${escape(v.version)}"${same ? ' data-same-day=""' : ""}><h3><time datetime="${escape(v.time ?? v.date)}">${escape(day)}</time> <span class="whats-new-version">${escape(v.version)}</span></h3><ul>` +
        v.entries.map((e) => `<li>${escape(e)}</li>`).join("") +
        `</ul></section>`
      );
    })
    .join("");
}

/** The line over the list: "" but when the build's own version isn't in it (a version with nothing to notice is left out), so the top bar's number is never unexplained. */
export function whatsNewNote(version: string | null, versions: readonly WhatsNewVersion[]): string {
  return version === null || versions.some((v) => v.version === version) ? "" : `You have ${version}, which changed nothing you would notice.`;
}

export interface WhatsNewDialog {
  /** Opens it at the newest; `back`, when given, runs once it closes (opened from Settings, it goes back there). */
  show(back?: () => void): void;
}

/** The pop-up, appended to `doc`'s body (id `whats-new`), filled the first time it opens. */
export function whatsNewDialog(doc: Document, version: string | null, read: () => WhatsNewVersion[]): WhatsNewDialog {
  const shell = dialogShell(doc, { id: "whats-new", title: "What's new", className: "whats-new" });
  shell.close.classList.add("close");
  shell.body.classList.add("whats-new-body");
  let filled = false;
  return {
    show(back) {
      if (!filled) {
        const versions = read();
        const note = doc.createElement("p");
        note.className = "whats-new-note dialog-shell-note";
        note.textContent = whatsNewNote(version, versions);
        shell.body.innerHTML = whatsNewList(versions);
        if (note.textContent) shell.body.prepend(note);
        filled = true;
      }
      if (back) shell.dialog.addEventListener("close", back, { once: true });
      shell.show();
    },
  };
}
