import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { fillSettings, PRIVACY_POINTS, SETTINGS_KEY, SETTINGS_SECTIONS, sectionAt, SettingsStore, type SettingsParts, type SettingsStorage } from "../src/settings.ts";

const memory = (initial?: string): SettingsStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

test("hand-worked: a value set is read back, and a new store over the same storage sees it", () => {
  const storage = memory();
  const a = new SettingsStore(storage);
  assert.equal(a.get("snap", false), false); // nothing set: the fallback
  a.set("snap", true);
  a.set("units", "mm");
  assert.equal(storage.data.get(SETTINGS_KEY), '{"snap":true,"units":"mm"}'); // two keys, in the order set
  const b = new SettingsStore(storage);
  assert.equal(b.get("snap", false), true);
  assert.equal(b.get("units", "in"), "mm");
});

test("a value of the wrong kind falls back instead of being trusted", () => {
  const s = new SettingsStore(memory('{"snap":"yes","n":3}'));
  assert.equal(s.get("snap", false), false);
  assert.equal(s.get("n", 0), 3);
  assert.equal(s.get("n", "x"), "x");
});

test("damaged, non-object or array storage starts empty; nested values are dropped", () => {
  for (const raw of ["{not json", "42", "[1,2]", "null", ""]) assert.equal(new SettingsStore(memory(raw)).get("a", 7), 7, raw);
  assert.equal(new SettingsStore(memory('{"a":{"b":1}}')).get("a", 7), 7);
});

test("storage that is off or throws never throws; the choice holds for this page", () => {
  assert.equal(new SettingsStore(null).get("a", 1), 1);
  const off = new SettingsStore(null);
  off.set("a", 5);
  assert.equal(off.get("a", 1), 5);
  const throwing: SettingsStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
  const s = new SettingsStore(throwing);
  s.set("a", 2);
  assert.equal(s.get("a", 1), 2);
});

test("a test can fail: a stored value is not what a fallback of another kind returns", () => {
  const storage = memory();
  new SettingsStore(storage).set("a", true);
  assert.notEqual(new SettingsStore(storage).get("a", 0), true);
});

/** The dialog filled with everything the shell can give it; `did` hears each choice. */
function filled(over: Partial<SettingsParts> = {}) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const dialog = doc.createElement("dialog");
  doc.body.append(dialog);
  const did: unknown[] = [];
  const say = (what: string) => (v?: unknown) => (did.push(v === undefined ? what : [what, v]), null);
  fillSettings(dialog, {
    version: "0.41.82", kernel: "0.34.27", onShortcuts: say("shortcuts"), theme: "dark", onTheme: say("theme"), motion: "system", onMotion: say("motion"), unit: "mm", onUnit: say("unit"), temperature: "C", onTemperature: say("temperature"),
    mouse: "spindle", onMouse: say("mouse"), grid: 10, onGrid: () => null, snap: false, onSnap: say("snap"), buildTimes: true, onBuildTimes: say("times"), onAiSettings: say("ai"), counts: true, onCounts: say("counts"),
    onWhatsNew: say("new"), onFeedback: say("feedback"), onReportBug: say("bug"), ...over,
  });
  return { dialog, did };
}
/** Each section's name and the words of its rows. */
const outline = (dialog: Element) => [...dialog.querySelectorAll(".settings-section")].map((s) => [s.querySelector("h3")!.textContent, ...[...s.querySelectorAll(".settings-label")].map((l) => l.textContent)]);

test("hand-listed: the sections and their rows, by what people look for", () => {
  assert.deepEqual(SETTINGS_SECTIONS.map((s) => s.id), ["appearance", "units", "mouse", "design", "privacy", "about"]);
  assert.deepEqual(outline(filled().dialog), [
    ["Appearance", "Theme", "Home screen background"],
    ["Units", "Lengths", "Temperatures"],
    ["Mouse and keys", "Mouse", "Keyboard shortcuts"],
    ["DesignLab", "Grid size for new sketches", "Snap to grid in new sketches", "Show build times", "AI assistant provider"],
    ["Privacy", "Count my visits anonymously", "Privacy page"],
    ["About", "SpindleLabs", "Kernel", "What's new"],
  ]);
});

test("the sections are listed at the left in their order, each a press away, one lit; a section left out isn't listed", () => {
  const { dialog } = filled();
  const names = (d: Element) => [...d.querySelectorAll(".settings-nav button")].map((b) => b.textContent);
  assert.deepEqual(names(dialog), outline(dialog).map((s) => s[0]));
  assert.equal(dialog.firstElementChild!.getAttribute("aria-label"), "Settings sections");
  const lit = () => [...dialog.querySelectorAll('.settings-nav [aria-current="true"]')].map((b) => b.textContent);
  assert.deepEqual(lit(), ["Appearance"]);
  const went: string[] = [];
  for (const s of dialog.querySelectorAll<HTMLElement>(".settings-section")) s.scrollIntoView = () => void went.push(s.dataset.section!);
  [...dialog.querySelectorAll<HTMLElement>(".settings-nav button")][4].click();
  assert.deepEqual(went, ["privacy"]);
  assert.deepEqual(lit(), ["Privacy"]);
  assert.deepEqual(names(filled({ theme: undefined, motion: undefined }).dialog)[0], "Units");
});

test("hand-worked: which section is being read", () => {
  // Tops 0, 200, 450 on a page that scrolls 500 at most: at 191 the second's top is 9 px below, not reached; at 192 it is
  // 8 away, near enough; at 499 the page has ended, so the last, though its own top could never have been missed at 450.
  assert.deepEqual([0, 191, 192, 441, 442, 499].map((y) => sectionAt([0, 200, 450], y, 500)), [0, 0, 1, 1, 2, 2]);
  // A page that ends at 300, before the third's top comes up: at its end the third is the one read.
  assert.equal(sectionAt([0, 200, 450], 298, 300), 1);
  assert.equal(sectionAt([0, 200, 450], 299, 300), 2);
  // A page with nothing to scroll stays on the first.
  assert.equal(sectionAt([0, 200, 450], 0, 0), 0);
});

test("nothing is promised for later: no section without a row, no 'will be set here'", () => {
  for (const over of [{}, { theme: undefined, motion: undefined, unit: undefined, temperature: undefined, grid: undefined, buildTimes: undefined, onAiSettings: undefined }] as Partial<SettingsParts>[]) {
    const { dialog } = filled(over);
    assert.doesNotMatch(dialog.textContent!, /will be|coming soon/i);
    for (const card of dialog.querySelectorAll(".settings-card")) assert.ok(card.querySelector("button, input, a"), `${card.parentElement!.dataset.section} has something to use`);
  }
  // With nothing given for them, Appearance, Units and DesignLab are left out whole.
  assert.deepEqual(outline(filled({ theme: undefined, motion: undefined, unit: undefined, temperature: undefined, grid: undefined, buildTimes: undefined, onAiSettings: undefined }).dialog).map((s) => s[0]), ["Mouse and keys", "Privacy", "About"]);
});

test("the switches are real tick boxes named by their row; what each button does starts closed", () => {
  const { dialog, did } = filled();
  const boxes = [...dialog.querySelectorAll<HTMLInputElement>(".settings-switch")];
  assert.deepEqual(boxes.map((b) => [b.type, b.getAttribute("role"), b.checked, b.closest("label")!.querySelector(".settings-label")!.textContent]), [
    ["checkbox", "switch", false, "Snap to grid in new sketches"],
    ["checkbox", "switch", true, "Show build times"],
    ["checkbox", "switch", true, "Count my visits anonymously"],
  ]);
  for (const b of boxes) b.click();
  assert.deepEqual(did, [["snap", true], ["times", false], ["counts", false]]);
  const fold = dialog.querySelector<HTMLDetailsElement>("details.settings-mouse")!;
  assert.equal(fold.open, false);
  assert.equal(fold.querySelector("summary")!.textContent, "What each button does");
  assert.equal(fold.querySelectorAll("tr").length, 8);
});

test("Privacy says what is kept, that an account is never needed, and what the AI sends; no more than the privacy page does", () => {
  const { dialog } = filled();
  const words = dialog.querySelector(".settings-points")!.textContent!;
  for (const must of [/kept in this browser/, /only if you choose to send them/, /never need an account to design, slice or save/, /Signing in sends only what the privacy page lists/, /AI assistant is optional/, /nothing until you turn it on/, /a short summary of your project/]) assert.match(words, must);
  assert.ok(PRIVACY_POINTS.every((p) => p.length <= 150), "each a line or two");
  // A design can reach us by choice (an account, a bug report), so "never" is not promised of projects.
  assert.doesNotMatch(words, /never sent to us/);
  assert.match(dialog.querySelector("[data-section=privacy]")!.textContent!, /no cookies, nothing about you/);
  assert.equal(dialog.querySelector("[data-section=privacy] a")!.getAttribute("href"), "privacy.html");
});

test("reload reads what was written behind the store, so the next set never puts back an old value", () => {
  // Settings from the account were written straight into storage (theme light, a new unit) while the store held dark.
  const storage = memory('{"theme":"dark","unit":"mm"}');
  const s = new SettingsStore(storage);
  storage.data.set(SETTINGS_KEY, '{"theme":"light","unit":"in"}');
  assert.equal(s.get("theme", ""), "dark", "not read again until told");
  s.reload();
  assert.equal(s.get("theme", ""), "light");
  s.set("snap", true);
  assert.equal(storage.data.get(SETTINGS_KEY), '{"theme":"light","unit":"in","snap":true}');
  // An entry deleted behind it is gone after reload.
  storage.data.set(SETTINGS_KEY, "{}");
  s.reload();
  assert.equal(s.get("unit", "none"), "none");
});

// Account bug hunt 2026-11-11 (issue #547 items 3 and 4): the store wrote back only the entries it reads, from its own
// copy, so an older app dropped a newer app's entries and a tab put back another tab's (or the account's) old values.

test("an entry this app doesn't read (a newer app's) is kept as it is when a choice is written", () => {
  const storage = memory('{"theme":"light","gridByWorkspace":{"design":5,"laser":1}}');
  const s = new SettingsStore(storage);
  assert.equal(s.get("gridByWorkspace", 7), 7, "not one this app reads");
  s.set("theme", "dark");
  // Hand-worked: only theme changes; the object entry is written back exactly, in its place.
  assert.equal(storage.data.get(SETTINGS_KEY), '{"theme":"dark","gridByWorkspace":{"design":5,"laser":1}}');
});

test("a choice written never puts back an older copy of the other entries (another tab or the account changed them)", () => {
  const storage = memory('{"theme":"light","unit":"mm"}');
  const s = new SettingsStore(storage);
  storage.data.set(SETTINGS_KEY, '{"theme":"dark","unit":"mm"}'); // another tab, or settings from the account, with no reload here
  s.set("unit", "in");
  assert.equal(storage.data.get(SETTINGS_KEY), '{"theme":"dark","unit":"in"}');
  assert.equal(s.get("theme", ""), "dark");
});

test("storage that can be read but is full: every choice made still holds for this page", () => {
  const data = new Map<string, string>([[SETTINGS_KEY, '{"a":1}']]);
  const full: SettingsStorage = { getItem: (k) => data.get(k) ?? null, setItem: () => { throw new Error("full"); } };
  const s = new SettingsStore(full);
  s.set("b", 2);
  s.set("c", 3);
  assert.deepEqual([s.get("a", 0), s.get("b", 0), s.get("c", 0)], [1, 2, 3]);
});
