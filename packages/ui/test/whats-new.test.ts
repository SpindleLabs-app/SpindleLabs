// What's new (Settings > About): WHATS_NEW.md's text read into versions and
// shown as a list. The real file is read too, so a hand edit that the app
// would show wrongly fails here as well as in changelog.py's own check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { parseWhatsNew, whatsNewDate, whatsNewDialog, whatsNewList, whatsNewNote } from "../src/whats-new.ts";

const SAMPLE = `# What's new

Intro, with - a dash that isn't an entry.

## 0.35.41 (2026-11-07)

- Extrude any closed region.
- Measure: click a face,
  then a second one.

## Not a version

- Never shown.

## 0.35.38 (2026-11-06)

## 0.35.36 (2026-11-06)

- A rectangle stays a rectangle.
`;

test("hand-worked: versions newest first, entries in order, a carried-on line joined, the rest left out", () => {
  assert.deepEqual(parseWhatsNew(SAMPLE), [
    { version: "0.35.41", date: "2026-11-07", entries: ["Extrude any closed region.", "Measure: click a face, then a second one."] },
    // "## Not a version" and its line are left out; 0.35.38 has no entries, so it is dropped rather than shown empty.
    { version: "0.35.36", date: "2026-11-06", entries: ["A rectangle stays a rectangle."] },
  ]);
  assert.deepEqual(parseWhatsNew(SAMPLE.replace(/\n/g, "\r\n")), parseWhatsNew(SAMPLE)); // a Windows checkout reads the same
  assert.deepEqual(parseWhatsNew(""), []);
  // A heading that only looks like one: a two-digit month, no brackets, a fourth number.
  assert.deepEqual(parseWhatsNew("## 0.1.0 2026-11-07\n- a\n## 0.1.0.1 (2026-11-07)\n- b\n## 0.1.0 (2026-1-07)\n- c\n"), []);
});

test("hand-worked dates: the calendar day, never moved by a time zone", () => {
  assert.equal(whatsNewDate("2026-11-07"), "7 Nov 2026");
  assert.equal(whatsNewDate("2026-01-31"), "31 Jan 2026");
  assert.equal(whatsNewDate("2026-12-01"), "1 Dec 2026");
  // Not a date: shown as written rather than as a wrong one.
  assert.equal(whatsNewDate("2026-13-01"), "2026-13-01");
  assert.equal(whatsNewDate("soon"), "soon");
});

test("the list: one section per version with its date, every word escaped", () => {
  const html = whatsNewList([{ version: "0.35.41", date: "2026-11-07", entries: ["Fixed <b>bold</b> & \"quotes\"."] }]);
  assert.equal(
    html,
    '<section data-version="0.35.41"><h3><time datetime="2026-11-07">7 Nov 2026</time> <span class="whats-new-version">0.35.41</span></h3><ul><li>Fixed &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quotes&quot;.</li></ul></section>',
  );
  const window = new Window();
  const box = window.document.createElement("div");
  box.innerHTML = whatsNewList(parseWhatsNew(SAMPLE));
  assert.deepEqual([...box.querySelectorAll("h3")].map((h) => h.textContent), ["7 Nov 2026 0.35.41", "6 Nov 2026 0.35.36"]);
  assert.equal(box.querySelectorAll("li").length, 3);
  assert.equal(box.querySelector("b"), null);
  assert.match(whatsNewList([]), /Nothing to show yet/);
});

test("hand-worked: a version shows the reader's own day where the moment is known", () => {
  const zone = process.env.TZ;
  const shown = (tz: string, time?: string) => {
    process.env.TZ = tz;
    return /<time datetime="([^"]*)">([^<]*)</.exec(whatsNewList([{ version: "0.41.80", date: "2026-12-23", entries: ["x"], ...(time ? { time } : {}) }]))!.slice(1);
  };
  try {
    const t = "2026-12-23T23:57:21Z";
    // Perth is UTC+8: 23:57 on the 23rd is 07:57 on the 24th. New York is UTC-5 in December: 18:57 on the 23rd.
    assert.deepEqual(shown("Australia/Perth", t), [t, "24 Dec 2026"]);
    assert.deepEqual(shown("America/New_York", t), [t, "23 Dec 2026"]);
    // 15:59:59Z is Perth's last second of the 23rd, 16:00Z its first of the 24th; the year turns too.
    assert.equal(shown("Australia/Perth", "2026-12-23T15:59:59Z")[1], "23 Dec 2026");
    assert.equal(shown("Australia/Perth", "2026-12-23T16:00:00Z")[1], "24 Dec 2026");
    assert.equal(shown("Australia/Perth", "2026-12-31T16:00:00Z")[1], "1 Jan 2027");
    // Only the day known, or a time that isn't one: the file's day, wherever the reader is.
    for (const tz of ["Australia/Perth", "America/New_York"]) assert.deepEqual(shown(tz), ["2026-12-23", "23 Dec 2026"]);
    assert.equal(shown("Australia/Perth", "soon")[1], "23 Dec 2026");
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("the build's times go to their own versions, and a version without one has none", () => {
  const [a, b] = parseWhatsNew(SAMPLE, { "0.35.41": "2026-11-07T01:00:00Z" });
  assert.equal(a!.time, "2026-11-07T01:00:00Z");
  assert.equal("time" in b!, false);
});

test("versions of one day: the first heads the day, the ones under it are marked, and each still has its own date", () => {
  const v = (version: string, date: string) => ({ version, date, entries: ["x"] });
  const box = new Window().document.createElement("div");
  // Three on the 7th, then two on the 6th: the 2nd, 3rd and 5th come under a day already said.
  box.innerHTML = whatsNewList([v("0.3.5", "2026-11-07"), v("0.3.4", "2026-11-07"), v("0.3.3", "2026-11-07"), v("0.3.2", "2026-11-06"), v("0.3.1", "2026-11-06")]);
  assert.deepEqual([...box.querySelectorAll("section")].map((s) => s.hasAttribute("data-same-day")), [false, true, true, false, true]);
  assert.deepEqual([...box.querySelectorAll("time")].map((t) => t.textContent), ["7 Nov 2026", "7 Nov 2026", "7 Nov 2026", "6 Nov 2026", "6 Nov 2026"]);
  assert.deepEqual([...box.querySelectorAll(".whats-new-version")].map((t) => t.textContent), ["0.3.5", "0.3.4", "0.3.3", "0.3.2", "0.3.1"]);
});

test("a note only when the build's version isn't in the list, naming it, so the top bar's number is never unexplained", () => {
  const versions = parseWhatsNew(SAMPLE);
  assert.equal(whatsNewNote("0.35.41", versions), "");
  assert.equal(whatsNewNote("0.35.36", versions), "");
  assert.equal(whatsNewNote(null, versions), "", "a build that doesn't know its version makes up none");
  assert.equal(whatsNewNote("0.35.42", versions), "You have 0.35.42, which changed nothing you would notice.");
  const shown = (version: string | null) => {
    const doc = new Window().document as unknown as Document;
    whatsNewDialog(doc, version, () => versions).show();
    return [doc.querySelector(".whats-new-note")?.textContent ?? null, doc.querySelectorAll("#whats-new .whats-new-body section").length];
  };
  assert.deepEqual(shown("0.35.41"), [null, 2]);
  assert.deepEqual(shown("0.35.42"), ["You have 0.35.42, which changed nothing you would notice.", 2]);
});

test("the real WHATS_NEW.md: every version heading shows, each with its lines, newest first", () => {
  const text = readFileSync(new URL("../../../WHATS_NEW.md", import.meta.url), "utf8");
  const versions = parseWhatsNew(text);
  const headings = text.split("\n").filter((l) => l.startsWith("## "));
  assert.equal(versions.length, headings.length, "a heading the app can't read, or one with no lines");
  assert.equal(versions.reduce((n, v) => n + v.entries.length, 0), text.split("\n").filter((l) => l.startsWith("- ")).length);
  const key = (v: string) => v.split(".").map(Number);
  for (let i = 1; i < versions.length; i++) {
    const [a, b] = [key(versions[i - 1]!.version), key(versions[i]!.version)];
    assert.ok(a[0]! > b[0]! || (a[0] === b[0] && (a[1]! > b[1]! || (a[1] === b[1] && a[2]! > b[2]!))), `${versions[i - 1]!.version} before ${versions[i]!.version}`);
  }
  assert.equal(versions.at(-1)!.version, "0.0.0"); // the whole history, back to the first version
});

test("Settings > About has What's new only when the shell gives it, and Show closes Settings and opens it", async () => {
  const { fillSettings } = await import("../src/settings.ts");
  const window = new Window();
  const dialog = window.document.createElement("dialog") as unknown as HTMLDialogElement;
  window.document.body.append(dialog as unknown as Node);
  let opened = 0;
  fillSettings(dialog, { version: "0.41.80", onShortcuts: () => {}, onWhatsNew: () => opened++ });
  const show = dialog.querySelector<HTMLButtonElement>("[data-section=about] #settings-whats-new");
  assert.ok(show, "the row is in About");
  assert.equal(show.textContent, "Show");
  assert.equal(show.closest(".settings-row")!.querySelector("span")!.textContent, "What's new");
  dialog.showModal();
  show.click();
  assert.equal(opened, 1);
  assert.equal(dialog.open, false, "Settings closes first");
  fillSettings(dialog, { version: "", onShortcuts: () => {} });
  assert.equal(dialog.querySelector("#settings-whats-new"), null);
});
