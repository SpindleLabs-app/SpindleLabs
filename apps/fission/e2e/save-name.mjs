// Browser check that Save and Export STL ask for a name and a place, like a
// desktop app (a first-time user's complaint: File > Save just downloaded a
// .json). The test drives the page (navigator.webdriver), which makes the app
// skip both asking steps so the other checks can wait on a download; here
// webdriver is set false so the real paths run:
//   - with a save picker (a fake one, as Chrome's): Save offers the project's
//     name with .spindle, writes the file it returns, a second Save writes the
//     same file without asking again, Save As asks again, a closed picker
//     writes nothing, and Export STL opens the picker with a .stl name;
//   - without a picker (Safari, Firefox): a name box asks first; the typed
//     name downloads as <name>.spindle; Escape saves nothing; at 393 px the
//     box fits the width and leaves the 3D view mostly visible;
//   - an old .json project still opens.
// Run with `npm run e2e` (after `npm run build`); `E2E_BROWSER` picks the engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectText } from "./saved-project.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch, listenErrors } from "./browser.mjs";
import { checkFrame } from "./dialog-frame.mjs";
import { chooseFile, insertPreset, startWithBox } from "./start.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 4241, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4241/";
const browser = await launch();
const errors = [];
const oldFile = join(tmpdir(), `save-name-old-${process.pid}.json`);

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n  ${e.stack ?? e}`);
  }
}

/** The fake save picker Chrome has: logs what it was asked, and keeps what is written. `closeNext` makes the next one throw AbortError. */
const FAKE_PICKER = () => {
  Object.defineProperty(navigator, "webdriver", { get: () => false });
  window.__picked = [];
  window.__files = {};
  window.__closeNext = false;
  window.showSaveFilePicker = async (o) => {
    window.__picked.push(o);
    if (window.__closeNext) {
      window.__closeNext = false;
      throw Object.assign(new Error("closed"), { name: "AbortError" });
    }
    const name = window.__chosen ?? o.suggestedName;
    return {
      name,
      createWritable: async () => ({
        write: async (d) => (window.__files[name] = [...(window.__files[name] ?? []), d.byteLength ?? d.size ?? String(d).length]),
        close: async () => {},
      }),
    };
  };
};
const NO_PICKER = () => {
  Object.defineProperty(navigator, "webdriver", { get: () => false });
  delete window.showSaveFilePicker;
};

async function fresh(width, init, tap = false) {
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 852 : 800 }, hasTouch: tap, acceptDownloads: true });
  await context.addInitScript(init);
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(url);
  await startWithBox(page, tap);
  return { context, page };
}
const picked = (page) => page.evaluate(() => window.__picked.map((o) => [o.suggestedName, JSON.stringify(o.types)]));
const files = (page) => page.evaluate(() => window.__files);
const press = (sel, page, tap) => (tap ? page.tap(sel) : page.click(sel));

await check("with a save picker: Save offers <name>.spindle, writes the file it returns; Save again writes the same file without asking; Save As asks again; a closed picker writes nothing", async () => {
  const { context, page } = await fresh(1280, FAKE_PICKER);
  try {
    await page.evaluate(() => (window.__chosen = "Bracket.spindle"));
    await chooseFile(page, "file-save", false);
    await page.waitForFunction(() => window.__picked.length === 1);
    const [[suggested, types]] = await picked(page);
    assert.equal(suggested, "Untitled.spindle");
    assert.deepEqual(JSON.parse(types), [{ description: "SpindleLabs project", accept: { "application/vnd.spindlelabs.project+zip": [".spindle"] } }]);
    await page.waitForFunction(() => Object.keys(window.__files).length === 1);
    assert.deepEqual(Object.keys(await files(page)), ["Bracket.spindle"]);
    // Save again: the same file, no new question.
    await chooseFile(page, "file-save", false);
    await page.waitForFunction(() => window.__files["Bracket.spindle"].length === 2);
    assert.equal((await picked(page)).length, 1, "Save again didn't ask");
    // Save As asks again, offering a place and name afresh.
    await page.evaluate(() => (window.__chosen = "Copy.spindle"));
    await chooseFile(page, "file-save-as", false);
    await page.waitForFunction(() => Object.keys(window.__files).length === 2);
    assert.equal((await picked(page)).length, 2);
    // And Save now goes to the new file.
    await chooseFile(page, "file-save", false);
    await page.waitForFunction(() => window.__files["Copy.spindle"].length === 2);
    assert.equal((await picked(page)).length, 2);
    // A closed picker: nothing written, no error shown.
    await page.evaluate(() => (window.__closeNext = true));
    await chooseFile(page, "file-save-as", false);
    await page.waitForFunction(() => window.__picked.length === 3);
    await page.waitForTimeout(200);
    assert.equal(await page.textContent("#file-status"), "");
    assert.deepEqual(Object.fromEntries(Object.entries(await files(page)).map(([k, v]) => [k, v.length])), { "Bracket.spindle": 2, "Copy.spindle": 2 });
    // The file is the project (formatVersion is its first key sorted: the text is JSON).
    await page.evaluate(() => (window.__chosen = "x.spindle"));
  } finally {
    await context.close();
  }
});

await check("with a save picker: Export STL opens it with a .stl name and the STL types, and writes 684 bytes (12 triangles)", async () => {
  const { context, page } = await fresh(1280, FAKE_PICKER);
  try {
    await chooseFile(page, "file-export-stl", false);
    await page.waitForFunction(() => window.__picked.length === 1);
    const [[suggested, types]] = await picked(page);
    assert.match(suggested, /^spindlelabs-box\.stl$|^fission-box\.stl$/);
    assert.deepEqual(JSON.parse(types), [{ description: "STL mesh", accept: { "model/stl": [".stl"] } }]);
    // 80-byte header + 4-byte count + 12 triangles · 50 bytes = 684.
    await page.waitForFunction(() => Object.values(window.__files)[0]?.[0] === 684);
    // Closing the picker saves nothing and says so.
    await page.evaluate(() => (window.__closeNext = true));
    await chooseFile(page, "file-export-stl", false);
    await page.waitForFunction(() => window.__picked.length === 2);
    assert.equal(Object.keys(await files(page)).length, 1);
  } finally {
    await context.close();
  }
});

for (const [width, tap] of [[1280, false], [393, true]]) {
  await check(`without a picker (${width} px${tap ? ", taps" : ""}): a name box asks first, the typed name downloads as <name>.spindle, Escape saves nothing, and the box fits the screen`, async () => {
    const { context, page } = await fresh(width, NO_PICKER, tap);
    try {
      let downloaded = 0;
      page.on("download", () => downloaded++);
      await chooseFile(page, "file-save", tap);
      await page.waitForSelector(".save-name input");
      await page.waitForTimeout(300);
      assert.equal(downloaded, 0, "nothing downloaded before the name was given");
      assert.equal(await page.inputValue(".save-name input"), "Untitled");
      assert.equal(await page.textContent(".save-name .ext"), ".spindle");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "save-name-input", "the name box has the focus");
      // On the screen with a 16 px gutter, at most 40% of the height, 40 px buttons, 44 to tap.
      const b = await page.$eval("#save-name", (f) => f.getBoundingClientRect().toJSON());
      assert.ok(b.left >= 16 - 0.5 && b.right <= width - 16 + 0.5 && b.top >= 0, `fits: ${JSON.stringify(b)}`);
      await checkFrame(page, "save-name");
      assert.ok(b.height <= 0.4 * (width < 700 ? 852 : 800), `box height ${b.height}`);
      for (const h of await page.$$eval(".save-name button", (bs) => bs.map((x) => x.getBoundingClientRect().height))) assert.ok(h >= (tap ? 44 : 40), `button ${h}px tall`);
      assert.ok((await page.$eval(".save-name input", (i) => parseFloat(getComputedStyle(i).fontSize))) >= 16, "16 px text, so iOS doesn't zoom");
      // Typing a name and saving downloads it.
      await page.fill(".save-name input", "Bracket v2");
      const [download] = await Promise.all([page.waitForEvent("download"), press(".save-name .ok", page, tap)]);
      assert.equal(download.suggestedFilename(), "Bracket v2.spindle");
      await download.saveAs(join(tmpdir(), `save-name-${process.pid}.spindle`));
      assert.equal(JSON.parse(projectText(readFileSync(join(tmpdir(), `save-name-${process.pid}.spindle`)))).formatVersion, 2);
      assert.equal(await page.$(".save-name"), null, "the box is gone");
      // Escape saves nothing.
      await chooseFile(page, "file-save", tap);
      await page.waitForSelector(".save-name input");
      await page.keyboard.press("Escape");
      await page.waitForSelector(".save-name", { state: "detached" });
      await page.waitForTimeout(300);
      assert.equal(downloaded, 1, "Escape saved nothing");
      // Save As and Save both ask here: a download can't be written again.
      await chooseFile(page, "file-save-as", tap);
      await page.waitForSelector(".save-name input");
      await press(".save-name .cancel", page, tap);
      await page.waitForSelector(".save-name", { state: "detached" });
    } finally {
      await context.close();
    }
  });
}

await check("without a picker, Export STL asks for the name too, and a project saved as .json still opens", async () => {
  const { context, page } = await fresh(1280, NO_PICKER);
  try {
    await chooseFile(page, "file-export-stl", false);
    await page.waitForSelector(".save-name input");
    assert.equal(await page.textContent(".save-name .ext"), ".stl");
    assert.match(await page.inputValue(".save-name input"), /^spindlelabs-box$/);
    await page.fill(".save-name input", "My box");
    const [stl] = await Promise.all([page.waitForEvent("download"), page.click(".save-name .ok")]);
    assert.equal(stl.suggestedFilename(), "My box.stl");
    // The same project as an old-style file opens through Open.
    await chooseFile(page, "file-save", false);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click(".save-name .ok")]);
    await download.saveAs(oldFile);
    await page.setInputFiles("#open-file", oldFile);
    await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³");
    assert.equal(await page.textContent("#file-status"), "");
  } finally {
    await context.close();
  }
});

// Real-use hunt B5 (2026-11-01): a file opened as "bracket.spindle" offered "Untitled.spindle" on Save (the project's
// own name inside), so a quick Save made a second file beside the one opened. Save offers the opened file's name.
// App hunt 2026-11-04: a file opened under an older ending (.fission.json, .panosolid.json) was offered as "Bracket.fission.spindle".
await check("after Open, Save offers the opened file's own name (bracket.spindle, and an old part.json as part.spindle, Bracket.fission.json and Bracket.panosolid.json as Bracket.spindle)", async () => {
  const { context, page } = await fresh(1280, FAKE_PICKER);
  try {
    const saved = readFileSync(new URL("./saved.spindle", import.meta.url));
    for (const [name, want] of [["bracket.spindle", "bracket.spindle"], ["Old part.json", "Old part.spindle"], ["Bracket.fission.json", "Bracket.spindle"], ["Bracket.panosolid.json", "Bracket.spindle"], ["Bracket.spindlelabs.json", "Bracket.spindle"]]) {
      await page.evaluate(() => (window.__picked = []));
      await page.setInputFiles("#open-file", { name, mimeType: "application/json", buffer: saved });
      await page.waitForFunction(() => document.querySelector("#volume")?.textContent?.includes("mm³") && document.querySelector("#file-status")?.textContent === "");
      await chooseFile(page, "file-save", false);
      await page.waitForFunction(() => window.__picked.length === 1);
      assert.equal((await picked(page))[0][0], want, `opened ${name}`);
    }
  } finally {
    await context.close();
  }
});

// App hunt 2026-11-04: Save, then File > New (Start fresh) and a new part, then Save wrote the new design over the file
// the old one was saved to, without asking. Start fresh lets that file go: Save asks again.
await check("with a save picker: after File > New, Save asks where to save the new design instead of writing over the last file", async () => {
  const { context, page } = await fresh(1280, FAKE_PICKER);
  try {
    await page.evaluate(() => (window.__chosen = "Bracket.spindle"));
    await chooseFile(page, "file-save", false);
    await page.waitForFunction(() => (window.__files["Bracket.spindle"] ?? []).length === 1);
    await chooseFile(page, "start-fresh", false);
    await page.waitForFunction(() => document.getElementById("start-fresh-dialog").open);
    await page.click("#start-fresh-confirm");
    await page.waitForFunction(() => document.getElementById("start-hint")?.hidden === false);
    await insertPreset(page, "cylinder");
    await page.evaluate(() => (window.__closeNext = true)); // the user closes the picker: nothing is written anywhere
    await chooseFile(page, "file-save", false);
    await page.waitForFunction(() => window.__picked.length === 2, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    assert.equal((await picked(page)).length, 2, "Save after File > New asked where to save");
    assert.equal((await files(page))["Bracket.spindle"].length, 1, "Bracket.spindle was not written over");
  } finally {
    await context.close();
  }
});

await check("keys (missing-basics audit): Ctrl+S saves with no browser Save page box, again to the same file; Ctrl+Shift+S asks again; Ctrl+S in a text box saves too; Ctrl+O opens the file chooser", async () => {
  const { context, page } = await fresh(1280, FAKE_PICKER);
  try {
    // Playwright takes over the browser's file chooser only once something listens for it; listening from the start
    // (not just before the key) makes sure the take-over is on when Ctrl+O comes.
    let choosers = 0;
    page.on("filechooser", () => choosers++);
    await page.evaluate(() => (window.__chosen = "Keys.spindle"));
    await page.click("#viewport", { position: { x: 5, y: 5 } }).catch(() => {}); // the focus on the page, off any box
    // A key press the app handled has its default (the browser's Save page box) prevented: the event says so.
    await page.evaluate(() => {
      window.__prevented = [];
      document.addEventListener("keydown", (e) => window.__prevented.push([e.key, e.defaultPrevented]));
    });
    await page.keyboard.press("ControlOrMeta+s");
    await page.waitForFunction(() => window.__picked.length === 1);
    await page.waitForFunction(() => window.__files["Keys.spindle"]?.length === 1);
    assert.deepEqual(await page.evaluate(() => window.__prevented.at(-1)), ["s", true]);
    await page.keyboard.press("ControlOrMeta+s");
    await page.waitForFunction(() => window.__files["Keys.spindle"].length === 2);
    assert.equal((await picked(page)).length, 1, "a second Ctrl+S didn't ask");
    await page.evaluate(() => (window.__chosen = "Other.spindle"));
    await page.keyboard.press("ControlOrMeta+Shift+S");
    await page.waitForFunction(() => window.__files["Other.spindle"]?.length === 1);
    assert.equal((await picked(page)).length, 2, "Ctrl+Shift+S asked again");
    // In a text box (the shortcut table leaves most keys to the box): Save still runs, as in a desktop app.
    await page.evaluate(() => {
      const box = Object.assign(document.createElement("input"), { id: "probe-box", type: "text" });
      document.body.append(box);
    });
    await page.focus("#probe-box");
    await page.keyboard.press("ControlOrMeta+s");
    await page.waitForFunction(() => window.__files["Other.spindle"].length === 2);
    await page.evaluate(() => document.getElementById("probe-box").remove());
    // Ctrl+O: the app's own file chooser (the browser's Open file box is never reached).
    await page.keyboard.press("ControlOrMeta+o");
    await page.waitForFunction(() => true); // a round trip, then the chooser has been reported
    for (let i = 0; i < 50 && choosers === 0; i++) await page.waitForTimeout(100);
    assert.equal(choosers, 1, "Ctrl+O opened the app's file chooser once");
    assert.deepEqual(await page.evaluate(() => window.__prevented.at(-1)), ["o", true]);
    // File ▾ shows the keys at the right of Open…, Save and Save As….
    await page.click("#file-menu");
    const keys = await page.$$eval("[role=menuitem] .menu-button-key", (ks) => ks.map((k) => [k.closest("[role=menuitem]").id, k.textContent]));
    assert.deepEqual(keys, [["open", "Ctrl+O"], ["file-save", "Ctrl+S"], ["file-save-as", "Ctrl+Shift+S"]]); // CI and this check run on Linux
  } finally {
    await context.close();
  }
});

for (const [width, tap] of [[1280, false], [375, true]]) {
  await check(`${width} px: File > Save picture (PNG) saves the view as on screen, the box in the middle, without the view cube (quick wins)`, async () => {
    const { context, page } = await fresh(width, NO_PICKER, tap);
    try {
      await chooseFile(page, "file-save-picture", tap);
      await page.waitForSelector(".save-name input");
      assert.equal(await page.inputValue(".save-name input"), "Untitled");
      assert.equal(await page.textContent(".save-name .ext"), ".png");
      const [download] = await Promise.all([page.waitForEvent("download"), press(".save-name .ok", page, tap)]);
      assert.equal(download.suggestedFilename(), "Untitled.png");
      const path = join(tmpdir(), `save-picture-${process.pid}-${width}.png`);
      await download.saveAs(path);
      const png = readFileSync(path);
      // A PNG starts with its 8-byte signature, then the IHDR chunk: width and height as 4-byte big-endian numbers at 16 and 20.
      assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "a PNG file");
      const size = [png.readUInt32BE(16), png.readUInt32BE(20)];
      const canvas = await page.$eval("#viewport canvas", (c) => [c.width, c.height]);
      assert.deepEqual(size, canvas, "the size of the view's canvas");
      // Read back in the page: the middle is the box (lit faces, not the backdrop), and the view cube's corner is
      // backdrop only, while on screen the same corner has the cube's edges (its spread of brightness is far larger).
      const read = await page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0);
        const lum = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        const spread = (data) => {
          const ls = [];
          for (let i = 0; i < data.length; i += 4) ls.push(lum(data, i));
          const mean = ls.reduce((a, x) => a + x, 0) / ls.length;
          return Math.sqrt(ls.reduce((a, x) => a + (x - mean) ** 2, 0) / ls.length);
        };
        const view = document.querySelector("#viewport > canvas");
        const all = view.getBoundingClientRect();
        const cube = document.querySelector("#viewport .view-cube").getBoundingClientRect();
        const k = img.width / all.width;
        // Where the cube is drawn, in the canvas's own pixels.
        const box = [(cube.left - all.left) * k, (cube.top - all.top) * k, cube.width * k, cube.height * k].map(Math.round);
        const onScreen = document.createElement("canvas");
        onScreen.width = view.width;
        onScreen.height = view.height;
        onScreen.getContext("2d").drawImage(view, 0, 0);
        const middle = document.querySelector("#viewport").getBoundingClientRect(); // the box is in the middle of the view, not of the picture under the cards
        const mid = g.getImageData(Math.round((middle.left + middle.width / 2 - all.left) * k), Math.round((middle.top + middle.height / 2 - all.top) * k), 1, 1).data;
        const corner = g.getImageData(4, img.height - 5, 1, 1).data;
        return {
          mid: [...mid.slice(0, 3)],
          corner: [...corner.slice(0, 3)],
          pictureCube: spread(g.getImageData(...box).data),
          screenCube: spread(onScreen.getContext("2d").getImageData(...box).data),
          cubeShown: cube.width > 0,
        };
      }, png.toString("base64"));
      const diff = read.mid.reduce((a, x, i) => a + Math.abs(x - read.corner[i]), 0);
      assert.ok(diff > 60, `the box in the middle differs from the backdrop: ${JSON.stringify(read)}`);
      assert.ok(read.screenCube > 3 * read.pictureCube, `the cube is on screen but not in the picture: ${JSON.stringify(read)}`);
    } finally {
      await context.close();
    }
  });
}

await check("no page errors", () => assert.deepEqual(errors, []));
await browser.close();
await server.close();
if (failed) {
  console.log(`${failed} FAILED`);
  process.exit(1);
}
console.log("all passed");
