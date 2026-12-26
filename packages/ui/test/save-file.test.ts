// Saving a file (save-file.ts): names worked out by hand, the picker and
// handle paths with fakes, the name box in a real DOM (happy-dom).
import { test } from "node:test";
import assert from "node:assert/strict";
import { askName, baseNameOf, fileNameFor, PLAIN_PROJECT_KIND, PROJECT_KIND, saveFile, STL_KIND, type FileHandle } from "../src/save-file.ts";

const { Window } = await import("happy-dom");

test("names are made safe by hand-worked example", () => {
  assert.equal(fileNameFor("Bracket", ".spindle"), "Bracket.spindle");
  // Already has the ending (any case): not doubled.
  assert.equal(fileNameFor("Bracket.SPINDLE", ".spindle"), "Bracket.spindle");
  // Windows' refused characters \ / : * ? " < > | each become one "-": "a/b:c" is three letters and two bad ones, "a-b-c".
  assert.equal(fileNameFor('a/b:c*d?e"f<g>h|i\\j', ".stl"), "a-b-c-d-e-f-g-h-i-j.stl");
  // Dots and spaces at the ends go (a name ending in a dot is refused on Windows); inside they stay.
  assert.equal(fileNameFor("  my.part. ", ".stl"), "my.part.stl");
  // Nothing left: the fallback. Only dots: also nothing.
  assert.equal(fileNameFor("   ", ".spindle"), "Untitled.spindle");
  assert.equal(fileNameFor("...", ".spindle", "Plate"), "Plate.spindle");
  // Device names Windows keeps.
  assert.equal(fileNameFor("con", ".stl"), "con-.stl");
  assert.equal(fileNameFor("COM1", ".stl"), "COM1-.stl");
  assert.equal(fileNameFor("console", ".stl"), "console.stl");
  // Control characters.
  assert.equal(fileNameFor("a\u0000b\nc", ".stl"), "a-b-c.stl");
});

test("a long name is cut at 120 characters with its ending (boundary: 120 stays, 121 is cut)", () => {
  const ext = ".spindle"; // 8 characters, so 112 of the name fit
  assert.equal(fileNameFor("x".repeat(112), ext).length, 120);
  assert.equal(fileNameFor("x".repeat(112), ext), `${"x".repeat(112)}${ext}`);
  assert.equal(fileNameFor("x".repeat(113), ext), `${"x".repeat(112)}${ext}`);
  assert.equal(fileNameFor("x".repeat(500), ext).length, 120);
});

// Regression (files hunt, 2026-11-01): 120 characters of emoji were 480 bytes, over the 255 bytes file systems allow.
const utf8 = (s: string) => new TextEncoder().encode(s).length;

test("a long name is also cut to 200 bytes of UTF-8 with its ending, never inside a character", () => {
  const ext = ".spindle"; // 8 bytes, so 192 bytes of the name fit
  // An emoji is 4 bytes in UTF-8 (and 2 UTF-16 units): 192 / 4 = 48 emoji.
  const emoji = fileNameFor("😀".repeat(200), ext);
  assert.equal(emoji, `${"😀".repeat(48)}${ext}`);
  assert.equal(utf8(emoji), 200);
  // A CJK character is 3 bytes: 192 / 3 = 64 characters.
  const cjk = fileNameFor("設計".repeat(100), ext);
  assert.equal(cjk, `${"設計".repeat(32)}${ext}`);
  assert.equal(utf8(cjk), 200);
  // 95 × "é" (2 bytes each, 190) then an emoji (4) is 194 + 8 = 202 bytes: the emoji goes whole, leaving 190 + 8 = 198.
  const mixed = fileNameFor(`${"é".repeat(95)}😀`, ext);
  assert.equal(mixed, `${"é".repeat(95)}${ext}`);
  assert.ok(mixed.isWellFormed(), "no half of a surrogate pair left");
});

test("the byte limit's boundary: 0.9 × 200 bytes stays, 200 stays, 201 and 1.1 × 200 are cut", () => {
  const ext = ".stl"; // 4 bytes
  // "é" is 2 bytes. 0.9 × 200 = 180 bytes: 176 of name = 88 "é" (92 characters, under the 120-character limit too).
  assert.equal(fileNameFor("é".repeat(88), ext), `${"é".repeat(88)}${ext}`);
  // Exactly 200: 196 of name = 98 "é" (102 characters).
  assert.equal(utf8(fileNameFor("é".repeat(98), ext)), 200);
  assert.equal(fileNameFor("é".repeat(98), ext), `${"é".repeat(98)}${ext}`);
  // 201: 98 "é" and one "x" (197 + 4): the "x" goes.
  assert.equal(fileNameFor(`${"é".repeat(98)}x`, ext), `${"é".repeat(98)}${ext}`);
  // 1.1 × 200 = 220 bytes: 216 of name = 108 "é" (112 characters): cut to 98 "é", 200 bytes.
  assert.equal(fileNameFor("é".repeat(108), ext), `${"é".repeat(98)}${ext}`);
});

test("baseNameOf drops only the ending", () => {
  assert.equal(baseNameOf("Plate.spindle", ".spindle"), "Plate");
  assert.equal(baseNameOf("Plate.stl", ".spindle"), "Plate.stl");
});

/** A page with a picker (or none), a download recorder and a handle log. */
function page(options: { picker?: (o: unknown) => Promise<FileHandle>; webdriver?: boolean } = {}) {
  const window = new Window({ url: "https://example.org/" });
  const doc = window.document as unknown as Document;
  const downloads: string[] = [];
  const win = window as unknown as Record<string, unknown>;
  if (options.picker) win.showSaveFilePicker = options.picker;
  Object.defineProperty(window.navigator, "webdriver", { value: options.webdriver ?? false });
  // happy-dom's anchors don't download: record the name the click would have saved.
  const real = doc.createElement.bind(doc);
  (doc as unknown as { createElement: (t: string) => HTMLElement }).createElement = (t: string) => {
    const el = real(t);
    if (t === "a") el.click = () => void downloads.push((el as HTMLAnchorElement).download);
    return el;
  };
  (window as unknown as { URL: unknown }).URL = URL;
  return { doc, downloads, window };
}

function handle(name: string, written: string[], fail = false): FileHandle {
  return {
    name,
    async createWritable() {
      if (fail) throw new Error("gone");
      return { write: async (d) => void written.push(String(d)), close: async () => {} };
    },
  };
}

test("with the picker: the file it returns is written, its name and handle come back, and nothing downloads", async () => {
  const written: string[] = [];
  let asked: any;
  const h = handle("Chosen.spindle", written);
  const { doc, downloads } = page({ picker: async (o) => ((asked = o), h) });
  const r = await saveFile(doc, { suggestedName: "My part", kind: PROJECT_KIND, bytes: "DATA" });
  assert.deepEqual(r, { status: "saved", name: "Chosen.spindle", handle: h });
  assert.deepEqual(written, ["DATA"]);
  assert.deepEqual(downloads, []);
  assert.equal(asked.suggestedName, "My part.spindle");
  assert.deepEqual(asked.types, [{ description: "SpindleLabs project", accept: { "application/vnd.spindlelabs.project+zip": [".spindle"] } }]);
});

test("Save again writes the same handle without asking; if that fails the picker asks", async () => {
  const written: string[] = [];
  let asks = 0;
  const first = handle("A.spindle", written);
  const second = handle("B.spindle", written);
  const { doc } = page({ picker: async () => (asks++, second) });
  const again = await saveFile(doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: "2", handle: first });
  assert.deepEqual(again, { status: "saved", name: "A.spindle", handle: first });
  assert.equal(asks, 0);
  assert.deepEqual(written, ["2"]);
  const gone = handle("Gone.spindle", written, true);
  const r = await saveFile(doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: "3", handle: gone });
  assert.deepEqual(r, { status: "saved", name: "B.spindle", handle: second });
  assert.equal(asks, 1);
});

test("a picked file that can't be written fails with its name and why, and nothing downloads (weak-spot hunt 10-29)", async () => {
  let asks = 0;
  const { doc, downloads } = page({ picker: async () => (asks++, handle("Full.stl", [], true)) });
  const r = await saveFile(doc, { suggestedName: "x", kind: STL_KIND, bytes: "S" });
  assert.deepEqual(r, { status: "failed", message: 'Couldn\'t write "Full.stl": gone. Nothing was saved there; try again, or pick another place.' });
  assert.equal(asks, 1);
  assert.deepEqual(downloads, [], "no quiet download elsewhere");
  assert.equal(doc.querySelector(".save-name"), null, "and no name box");
});

test("closing the picker cancels: nothing written, nothing downloaded, no error", async () => {
  const { doc, downloads } = page({
    picker: async () => {
      throw Object.assign(new Error("closed"), { name: "AbortError" });
    },
  });
  assert.deepEqual(await saveFile(doc, { suggestedName: "x", kind: STL_KIND, bytes: "S" }), { status: "cancelled" });
  assert.deepEqual(downloads, []);
});

test("a page driven by a test downloads under the suggested name, ignoring the picker and asking nothing", async () => {
  let asks = 0;
  const { doc, downloads } = page({ picker: async () => (asks++, handle("n", [])), webdriver: true });
  const r = await saveFile(doc, { suggestedName: "Box", kind: STL_KIND, bytes: "S" });
  assert.deepEqual(r, { status: "saved", name: "Box.stl", handle: null });
  assert.deepEqual(downloads, ["Box.stl"]);
  assert.equal(asks, 0);
});

test("without a picker the name box asks: the name typed is downloaded; Cancel, Escape and a tap outside cancel", async (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const { doc, downloads } = page();
  const pending = saveFile(doc, { suggestedName: "Plate", kind: PROJECT_KIND, bytes: "D" });
  const input = doc.querySelector<HTMLInputElement>(".save-name input")!;
  assert.equal(input.value, "Plate"); // the ending is shown beside it, not in it
  assert.equal(doc.querySelector(".save-name .ext")!.textContent, ".spindle");
  assert.equal(doc.activeElement, input);
  input.value = "Bracket v2";
  doc.querySelector<HTMLFormElement>(".save-name form")!.dispatchEvent(new (doc.defaultView as any).Event("submit", { cancelable: true }));
  assert.deepEqual(await pending, { status: "saved", name: "Bracket v2.spindle", handle: null });
  assert.deepEqual(downloads, ["Bracket v2.spindle"]);
  assert.equal(doc.querySelector(".save-name"), null);

  for (const how of ["cancel", "escape", "outside"] as const) {
    const p = saveFile(doc, { suggestedName: "Plate", kind: PROJECT_KIND, bytes: "D" });
    const root = doc.querySelector<HTMLElement>(".save-name")!;
    const W = doc.defaultView as any;
    if (how === "cancel") doc.querySelector<HTMLButtonElement>(".save-name .cancel")!.click();
    else if (how === "escape") root.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    else {
      clock += 1000; // past the tail of the press that opened it (backdrop.ts)
      const outside = { bubbles: true, clientX: -5, clientY: -5 }; // the box is drawn at 0, 0 here
      root.dispatchEvent(new W.MouseEvent("pointerdown", outside));
      assert.equal(root.isConnected, true, "still there while the finger is down (C5-2)");
      root.dispatchEvent(new W.MouseEvent("click", outside));
    }
    assert.deepEqual(await p, { status: "cancelled" }, how);
    assert.equal(doc.querySelector(".save-name"), null, `${how}: gone from the page`);
  }
  assert.deepEqual(downloads, ["Bracket v2.spindle"]); // the cancelled ones saved nothing
});

test("a name typed with bad characters or left empty is made safe, not refused", async () => {
  const { doc, downloads } = page();
  for (const [typed, expected] of [["a/b", "a-b.spindle"], ["", "Untitled.spindle"]] as const) {
    const p = askName(doc, "Plate", PROJECT_KIND);
    doc.querySelector<HTMLInputElement>(".save-name input")!.value = typed;
    doc.querySelector<HTMLFormElement>(".save-name form")!.dispatchEvent(new (doc.defaultView as any).Event("submit", { cancelable: true }));
    assert.equal(await p, expected);
  }
  assert.deepEqual(downloads, []);
});

test("the name box is a modal pop-up of its own, so it opens over a dialog already open, never behind it; it goes from the page once answered", async () => {
  // Slicer hunt 2026-10-31: the Slice dialog (top layer, the rest of the page inert) hid the box for a slice over 5 s.
  const { doc } = page();
  const under = doc.createElement("dialog");
  doc.body.append(under);
  const modal: string[] = [];
  const proto = (doc.defaultView as any).HTMLDialogElement.prototype;
  const real = proto.showModal;
  proto.showModal = function (this: HTMLDialogElement) {
    modal.push(this.id || "under");
    real.call(this);
  };
  under.showModal();
  const answer = askName(doc, "Box", STL_KIND);
  assert.deepEqual(modal, ["under", "save-name"], "shown modal, last: on top of the one open");
  const box = doc.getElementById("save-name") as HTMLDialogElement;
  assert.equal(box.open, true);
  assert.equal(box.dataset.size, "typed-question", "near the top, clear of a phone's keyboard");
  assert.deepEqual([...box.querySelectorAll(".dialog-shell-foot button")].map((b) => b.textContent), ["Cancel", "Save"]);
  box.querySelector<HTMLButtonElement>(".cancel")!.click();
  assert.equal(await answer, null);
  assert.equal(doc.getElementById("save-name"), null);
  assert.equal(under.open, true, "the one under it stays open");
});

// ---- A write that fails part way (export hunt 2026-11-12, SL #644 item 6) ----

/** A handle whose write fails with `why` after the stream opened; closing a stream whose write failed throws the browser's own "Cannot close a ERRORED writable stream", as Chromium does. */
function erroring(name: string, why: string, log: string[]): FileHandle {
  return {
    name,
    async createWritable() {
      let errored = false;
      return {
        write: async () => {
          errored = true;
          throw new Error(why);
        },
        close: async () => {
          log.push("close");
          if (errored) throw new TypeError("Cannot close a ERRORED writable stream");
        },
        abort: async () => void log.push("abort"),
      };
    },
  };
}

test("a write that fails says why it failed, not that the stream can't be closed, and the half-written copy is thrown away", async () => {
  const log: string[] = [];
  const { doc, downloads } = page({ picker: async () => erroring("Full.spindle", "The disk is full", log) });
  const r = await saveFile(doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: "DATA" });
  assert.deepEqual(r, { status: "failed", message: 'Couldn\'t write "Full.spindle": The disk is full. Nothing was saved there; try again, or pick another place.' });
  // Aborted, never closed: closing is what would replace the good file on disk.
  assert.deepEqual(log, ["abort"]);
  assert.deepEqual(downloads, []);
});

test("Save again to a file that can no longer be written, then the picker closed: it says nothing was saved, rather than nothing at all", async () => {
  const log: string[] = [];
  const abort = Object.assign(new Error("The user aborted a request."), { name: "AbortError" });
  const { doc, downloads } = page({ picker: async () => Promise.reject(abort) });
  const r = await saveFile(doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: "DATA", handle: erroring("Kept.spindle", "permission was taken away", log) });
  assert.deepEqual(r, { status: "failed", message: 'Couldn\'t write "Kept.spindle" again: permission was taken away. No other place was chosen, so nothing was saved.' });
  assert.deepEqual(downloads, []);
  // A first save cancelled at the picker is still just cancelled: nothing went wrong.
  assert.deepEqual(await saveFile(doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: "DATA" }), { status: "cancelled" });
});

test("bytes given as a function are made once the file's name is known: the picked file's, the kept file's, or the name typed (SL #644 item 3)", async () => {
  const written: string[] = [];
  const asked: string[] = [];
  const bytes = (name: string) => (asked.push(name), `holds ${name}`);
  const picked = handle("Bracket.spindle", written);
  const withPicker = page({ picker: async () => picked });
  assert.deepEqual(await saveFile(withPicker.doc, { suggestedName: "Untitled", kind: PROJECT_KIND, bytes }), { status: "saved", name: "Bracket.spindle", handle: picked });
  const kept = handle("Kept.spindle", written);
  await saveFile(withPicker.doc, { suggestedName: "Untitled", kind: PROJECT_KIND, bytes, handle: kept });
  assert.deepEqual(written, ["holds Bracket.spindle", "holds Kept.spindle"]);
  // Driven by a test, the suggested name is downloaded without asking: the bytes are made for that name.
  const driven = page({ webdriver: true });
  await saveFile(driven.doc, { suggestedName: "Plate", kind: PROJECT_KIND, bytes });
  assert.deepEqual(driven.downloads, ["Plate.spindle"]);
  assert.deepEqual(asked, ["Bracket.spindle", "Kept.spindle", "Plate.spindle"], "asked once per save, after the name");
});

test("a saved STL fires the export count; a project, a cancel or a failure fires none (usage-counts.ts)", async () => {
  const seen: string[] = [];
  const written: string[] = [];
  let pick: any = async () => handle("Part.stl", written);
  const { doc } = page({ picker: async (o) => pick(o) });
  doc.defaultView!.addEventListener("spindle-count", (e) => seen.push((e as CustomEvent).detail));
  await saveFile(doc, { suggestedName: "Part", kind: STL_KIND, bytes: "S" });
  pick = async () => handle("Part.spindle", written);
  await saveFile(doc, { suggestedName: "Part", kind: PROJECT_KIND, bytes: "P" });
  pick = async () => {
    throw Object.assign(new Error("no"), { name: "AbortError" });
  };
  await saveFile(doc, { suggestedName: "Part", kind: STL_KIND, bytes: "S" });
  pick = async () => handle("Bad.stl", written, true);
  await saveFile(doc, { suggestedName: "Part", kind: STL_KIND, bytes: "S" });
  assert.deepEqual(seen, ["export-stl"]);
});

test("a project is a .spindle package; Save as plain JSON is a .spindlelabs.json file (.spindle plan PR 4)", () => {
  assert.deepEqual(PROJECT_KIND, { description: "SpindleLabs project", mime: "application/vnd.spindlelabs.project+zip", extension: ".spindle" });
  assert.deepEqual(PLAIN_PROJECT_KIND, { description: "SpindleLabs project as plain JSON", mime: "application/json", extension: ".spindlelabs.json" });
  assert.equal(fileNameFor("Bracket", PLAIN_PROJECT_KIND.extension), "Bracket.spindlelabs.json");
  assert.equal(fileNameFor("Bracket.spindlelabs.json", PLAIN_PROJECT_KIND.extension), "Bracket.spindlelabs.json");
});

test("bytes that answer later (a package being packed) are waited for on every path: picker, kept file and download", async () => {
  const written: string[] = [];
  const slow = async (name: string) => (await new Promise((r) => setTimeout(r, 5)), `packed ${name}`);
  const picked = handle("A.spindle", written);
  const withPicker = page({ picker: async () => picked });
  assert.deepEqual(await saveFile(withPicker.doc, { suggestedName: "A", kind: PROJECT_KIND, bytes: slow }), { status: "saved", name: "A.spindle", handle: picked });
  await saveFile(withPicker.doc, { suggestedName: "A", kind: PROJECT_KIND, bytes: slow, handle: handle("K.spindle", written) });
  assert.deepEqual(written, ["packed A.spindle", "packed K.spindle"]);
  const driven = page({ webdriver: true });
  assert.deepEqual(await saveFile(driven.doc, { suggestedName: "P", kind: PROJECT_KIND, bytes: slow }), { status: "saved", name: "P.spindle", handle: null });
  assert.deepEqual(driven.downloads, ["P.spindle"]);
});

test("bytes that fail to be made fail the save and write nothing: the kept file is never opened for writing", async () => {
  const opened: string[] = [];
  const watched = (name: string): FileHandle => ({
    name,
    async createWritable() {
      opened.push(name);
      return { write: async () => {}, close: async () => {} };
    },
  });
  const broken = async () => {
    throw new Error("the package could not be made");
  };
  const withPicker = page({ picker: async () => watched("Picked.spindle") });
  assert.deepEqual(await saveFile(withPicker.doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: broken, handle: watched("Kept.spindle") }), { status: "failed", message: "the package could not be made" });
  assert.deepEqual(await saveFile(withPicker.doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: broken }), { status: "failed", message: "the package could not be made" });
  const driven = page({ webdriver: true });
  assert.deepEqual(await saveFile(driven.doc, { suggestedName: "x", kind: PROJECT_KIND, bytes: broken }), { status: "failed", message: "the package could not be made" });
  assert.deepEqual(opened, [], "no file opened for writing, so none emptied");
  assert.deepEqual(driven.downloads, []);
});
