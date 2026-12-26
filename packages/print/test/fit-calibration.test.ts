// Printer fits' pop-up (fit-calibration.ts) in the shared frame, and its line in SliceLab: what the numbers mean, keeping and
// forgetting them per nozzle, the test piece's download, and where the focus goes. In Chromium: apps/fission/e2e/printer-fits.mjs.

import { test } from "node:test";
import assert from "node:assert/strict";
import { FIT_BOXES, fitCalibration, fitsLine, typedMm } from "@fission/print";
import { fitKey, keptMeasures, profileFor, TYPICAL_PROFILE } from "@fission/print";
import { dialogShell } from "../../ui/src/dialog-shell.ts";

const { Window } = await import("happy-dom");

// The worked printer of fits.test.ts: length 119.76; pegs 5.38, 10.26, 15.18; holes 4.48, 9.56, 14.64.
const WORKED = ["119.76", "5.38", "10.26", "15.18", "4.48", "9.56", "14.64"];

function setup(nozzle: "standard" | "high-flow" = "standard") {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const storage = window.localStorage as unknown as Storage;
  const opener = doc.createElement("button");
  opener.id = "slice-page-fits-open";
  doc.body.append(opener);
  const pieces: boolean[] = [];
  let changes = 0;
  let piece: () => Promise<{ saved: boolean; name: string }> = async () => ({ saved: true, name: "fit-test-piece.gcode.3mf" });
  const state = { nozzle };
  const d = fitCalibration(dialogShell(doc, { id: "fit-cal-dialog", title: "Printer fits", className: "fit-cal" }), storage, {
    nozzle: () => state.nozzle,
    testPiece: (alive) => (pieces.push(alive()), piece()),
    changed: () => changes++,
    now: () => new Date("2026-11-05T04:00:00Z"),
  });
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const type = (values: readonly string[]) =>
    FIT_BOXES.forEach((b, i) => {
      const input = $<HTMLInputElement>(b.id);
      input.value = values[i] ?? "";
      input.dispatchEvent(new window.Event("input") as unknown as Event);
    });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { d, doc, storage, $, type, settle, pieces, state, changes: () => changes, setPiece: (f: typeof piece) => (piece = f) };
}

test("typed numbers: a point or a comma, spaces round it; anything else is not a number", () => {
  assert.equal(typedMm("15.18"), 15.18);
  assert.equal(typedMm(" 15,18 "), 15.18);
  assert.equal(typedMm("15"), 15);
  assert.equal(typedMm(".5"), 0.5);
  for (const bad of ["", "abc", "15.1.8", "-3", "1e2", "15 mm", "Infinity", "0x10"]) assert.ok(Number.isNaN(typedMm(bad)), bad);
});

test("opened with nothing kept: the typical sizes, said to be an estimate, with what common fits would print at", () => {
  const t = setup();
  t.d.ask();
  assert.equal(t.d.open, true);
  assert.match(t.$("fit-cal-result").textContent!, /^Typical for a P1S with PLA \(an estimate/);
  // Typical: holes close 0.2 a side under 5 mm, so an M3 bolt's 3.40 clearance is printed at 3.40 + 0.40 = 3.80.
  const items = [...t.$("fit-cal-examples").children].map((li) => li.textContent);
  assert.equal(items[0], "clearance for an M3 bolt: 3.00 mm in the design, should come out 3.40 mm, printed at 3.80 mm");
  assert.equal(items.length, 3);
  assert.equal(t.$<HTMLButtonElement>("fit-cal-save").disabled, true);
  assert.equal(t.$<HTMLButtonElement>("fit-cal-forget").disabled, true);
  // Says plainly how holes are tagged (FK2) and that printing them at the fitted size comes next (FK3).
  assert.match(t.$("fit-cal-soon").textContent!, /^Coming next: holes and pegs you tag with \+ Fit under a circle's Diameter/);
});

test("typing the worked piece shows what it means before saving; Save keeps it for this nozzle only", () => {
  const t = setup();
  t.d.ask();
  t.type(WORKED);
  assert.equal(t.$("fit-cal-result").textContent, "Measured on your printer: shrinks to 99.60 %; outsides grow 0.15 mm on each side, holes close in 0.20 mm on each side (at 10 mm). Not saved yet.");
  // fits.test.ts' hand-worked M3: 3.9 / 0.996 = 3.9157 → 3.92.
  assert.match(t.$("fit-cal-examples").children[0]!.textContent!, /printed at 3\.92 mm$/);
  assert.equal(keptMeasures(t.storage, "standard"), null, "nothing kept before Save");
  t.$("fit-cal-save").click();
  assert.match(t.$("fit-cal-result").textContent!, /^Saved\. Measured on your printer/);
  assert.equal(t.changes(), 1);
  assert.deepEqual(keptMeasures(t.storage, "standard")!.measured, { length: 119.76, pegs: [5.38, 10.26, 15.18], holes: [4.48, 9.56, 14.64] });
  assert.equal(profileFor(t.storage, "high-flow"), TYPICAL_PROFILE);
  // Opened again: the numbers kept are in the boxes.
  t.$("fit-cal-close").click();
  t.d.ask();
  assert.deepEqual(FIT_BOXES.map((b) => t.$<HTMLInputElement>(b.id).value), WORKED);
  // Use typical forgets it.
  assert.equal(t.$<HTMLButtonElement>("fit-cal-forget").disabled, false);
  t.$("fit-cal-forget").click();
  assert.equal(keptMeasures(t.storage, "standard"), null);
  assert.equal(t.changes(), 2);
  assert.deepEqual(FIT_BOXES.map((b) => t.$<HTMLInputElement>(b.id).value), ["", "", "", "", "", "", ""]);
});

test("a half-typed piece asks for the rest; a slip is said in words and can't be saved", () => {
  const t = setup();
  t.d.ask();
  t.type(WORKED.slice(0, 3));
  assert.match(t.$("fit-cal-result").textContent!, /^Type all seven numbers \(3 of 7 so far\)\./);
  assert.equal(t.$("fit-cal-result").classList.contains("fit-cal-bad"), false, "not an error while still typing");
  assert.equal(t.$<HTMLButtonElement>("fit-cal-save").disabled, true);
  // The 10 mm hole typed as 6.56 (a slipped 9): refused by name, amber, Save off.
  t.type([...WORKED.slice(0, 5), "6.56", WORKED[6]!]);
  assert.match(t.$("fit-cal-result").textContent!, /^The 10 mm hole was measured as 6\.56 mm, too far from 10\.00 mm/);
  assert.equal(t.$("fit-cal-result").classList.contains("fit-cal-bad"), true);
  assert.equal(t.$<HTMLButtonElement>("fit-cal-save").disabled, true);
  assert.equal(t.$("fit-cal-examples").children.length, 0);
  // Pegs typed in the holes' boxes: caught.
  t.type([WORKED[0]!, ...WORKED.slice(4), ...WORKED.slice(1, 4)]);
  assert.match(t.$("fit-cal-result").textContent!, /look swapped/);
});

test("each nozzle has its own fits", () => {
  const t = setup("high-flow");
  t.d.ask();
  t.type(WORKED);
  t.$("fit-cal-save").click();
  assert.notEqual(t.storage.getItem(fitKey("high-flow")), null);
  assert.equal(t.storage.getItem(fitKey("standard")), null);
  assert.equal(fitsLine(t.storage, "high-flow"), "Fits: measured on your printer on 5 Nov 2026 (High Flow nozzle).");
  assert.equal(fitsLine(t.storage, "standard"), "Fits: typical sizes for the Standard nozzle (not measured yet).");
});

test("Download test piece: one at a time, says where it was saved, and a refusal in words", async () => {
  const t = setup();
  t.d.ask();
  let release!: () => void;
  t.setPiece(() => new Promise((r) => (release = () => r({ saved: true, name: "fit-test-piece-0.2mm.gcode.3mf" }))));
  t.$("fit-cal-download").click();
  t.$("fit-cal-download").click();
  assert.equal(t.pieces.length, 1, "a second press while it slices is the same piece");
  assert.equal(t.$<HTMLButtonElement>("fit-cal-download").disabled, true);
  assert.equal(t.$("fit-cal-piece").textContent, "Slicing the test piece…");
  release();
  await t.settle();
  assert.equal(t.$("fit-cal-piece").textContent, "Saved fit-test-piece-0.2mm.gcode.3mf. Print it, then type what you measure below.");
  t.setPiece(async () => {
    throw new Error("The engine refused it.");
  });
  t.$("fit-cal-download").click();
  await t.settle();
  assert.equal(t.$("fit-cal-piece").textContent, "The engine refused it.");
  assert.equal(t.$("fit-cal-piece").classList.contains("fit-cal-bad"), true);
  assert.match(t.$("fit-cal-result").textContent!, /^Typical for a P1S/, "what the numbers mean is left as it was");
});

test("closed while the piece slices: nothing said after", async () => {
  const t = setup();
  t.d.ask();
  let release!: () => void;
  t.setPiece(() => new Promise((r) => (release = () => r({ saved: true, name: "x" }))));
  t.$("fit-cal-download").click();
  t.$("fit-cal-close").click();
  release();
  await t.settle();
  assert.equal(t.$("fit-cal-piece").textContent, "Slicing the test piece…");
  assert.equal(t.d.open, false);
});

test("keys typed in the dialog never reach the app's shortcuts", () => {
  const t = setup();
  const keys: string[] = [];
  t.doc.addEventListener("keydown", (e) => keys.push((e as KeyboardEvent).key));
  t.d.ask();
  t.$("fit-cal-length").dispatchEvent(new (t.doc.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: "e", bubbles: true }));
  assert.deepEqual(keys, []);
});

test("the shared frame, with the ids and the name it had; every box says its unit; closed, the focus is back on the button that opened it", () => {
  const t = setup();
  const dialog = t.$("fit-cal-dialog");
  assert.equal(dialog.classList.contains("dialog-shell"), true);
  assert.equal(t.doc.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent, "Printer fits");
  for (const box of t.doc.querySelectorAll(".fit-cal-box")) assert.deepEqual([...box.children].map((c) => c.tagName), ["SPAN", "INPUT", "SPAN"]);
  assert.deepEqual([...new Set([...t.doc.querySelectorAll(".fit-cal-box > span:last-child")].map((s) => s.textContent))], ["mm"]);
  // One main button, the one that keeps the numbers.
  assert.deepEqual([...dialog.querySelectorAll(".dialog-shell-main")].map((b) => b.id), ["fit-cal-save"]);
  assert.match(t.$("fit-cal-step1-words").textContent!, /with the quality and walls chosen in SliceLab\.$/);
  t.d.ask();
  assert.equal(t.doc.activeElement?.id, "fit-cal-download", "the first step");
  t.$("fit-cal-close").click();
  assert.equal(t.doc.activeElement?.id, "slice-page-fits-open");
});
