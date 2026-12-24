// What's new (Settings > About): WHATS_NEW.md's text read into versions and
// shown as a list. The real file is read too, so a hand edit that the app
// would show wrongly fails here as well as in changelog.py's own check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { parseWhatsNew, whatsNewDate, whatsNewList, whatsNewNote } from "../src/whats-new.ts";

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
    '<section data-version="0.35.41"><h3>0.35.41 <time datetime="2026-11-07">7 Nov 2026</time></h3><ul><li>Fixed &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quotes&quot;.</li></ul></section>',
  );
  const window = new Window();
  const box = window.document.createElement("div");
  box.innerHTML = whatsNewList(parseWhatsNew(SAMPLE));
  assert.deepEqual([...box.querySelectorAll("h3")].map((h) => h.textContent), ["0.35.41 7 Nov 2026", "0.35.36 6 Nov 2026"]);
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

test("the note names the version only when the build knew it", () => {
  assert.match(whatsNewNote("0.35.41"), /^You have SpindleLabs 0\.35\.41\. /);
  assert.doesNotMatch(whatsNewNote(null), /You have/);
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
