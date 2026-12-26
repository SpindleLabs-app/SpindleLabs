// The print panel's live result (print-panel.ts with live-result.ts; Ben, 16 Dec 2026: every change previews its end
// result): a changed setting slices again by itself, and what it shows must be exactly what pressing Slice shows for the
// same settings. Hand-worked cases, then seeded random sessions against a fresh panel's Slice as the model. The real app
// in Chromium: apps/fission/e2e/slice-live.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RepresentationRegistry } from "@fission/core";
import { DESIGN_CHANGED_WORDS, printPanel } from "../src/print-panel.ts";
import { REFUSED_WORDS, SLICE_WORDS, WORKING_WORDS } from "../src/result-card.ts";
import { cardOf } from "./card.ts";

const { Window } = await import("happy-dom");

/** A binary STL of one triangle 0..20 mm tall, so the bodies read 20 mm high. */
function triangleStl(): Uint8Array {
  const bytes = new Uint8Array(84 + 50);
  const v = new DataView(bytes.buffer);
  v.setUint32(80, 1, true);
  const corners = [0, 0, 0, 10, 0, 0, 0, 0, 20];
  corners.forEach((x, i) => v.setFloat32(84 + 12 + i * 4, x, true));
  return bytes;
}

/** A P1S print file the way the engine stores it: one ZIP entry, Metadata/plate_1.gcode, not compressed. */
function storedZip(gcode: string): Uint8Array {
  const name = new TextEncoder().encode("Metadata/plate_1.gcode");
  const body = new TextEncoder().encode(gcode);
  const out = new Uint8Array(30 + name.length + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(8, 0, true); // stored
  v.setUint32(18, body.length, true);
  v.setUint32(22, body.length, true);
  v.setUint16(26, name.length, true);
  out.set(name, 30);
  out.set(body, 30 + name.length);
  return out;
}

const objects = [{ type: "fake.body", id: "a", label: "Body a" }];
const registry = () => {
  const r = new RepresentationRegistry();
  r.registerProducer("fake.body", "data", () => ({ kind: "data", values: { format: "stl", bytes: triangleStl() } }));
  return r;
};

/**
 * A fake engine whose answer depends on every setting it is sent, so a result for other settings shows other words.
 * Each call waits `latency()` ms of the page's clock; stopSlicing fails every call waiting, as the kernel does.
 */
function fakeEngine(latency: () => number = () => 0) {
  const calls: { name: string; args: unknown[] }[] = [];
  const waiting = new Set<(e: Error) => void>();
  let inside = 0;
  let mostInside = 0;
  const answer = (name: string, args: unknown[]) => {
    const text = JSON.stringify([name, args.slice(1)]);
    let h = 7;
    for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 100003;
    const lh = args[1] as number;
    const refused = (args[3] as number) === 100 && (args[2] as number) === 6; // one combination the "engine" refuses
    if (refused) throw new Error("The part is 300 mm tall, more than the printer's 256 mm.");
    const gcode = `;LAYER_CHANGE\nG1 Z${lh} X${h % 97}\n;===== end\n`;
    return { layers: 1 + (h % 900), filamentMm: 100 + (h % 5000), filamentG: 1 + (h % 300), printTimeS: 60 + h, unprintedVolume: 0, gcode, ...(name === "print_file_stl" ? { package: storedZip(gcode) } : {}) };
  };
  return {
    calls,
    mostInside: () => mostInside,
    kernel(win: { setTimeout: typeof setTimeout }) {
      return {
        call: (name: string, ...args: unknown[]) => {
          calls.push({ name, args });
          inside++;
          mostInside = Math.max(mostInside, inside);
          return new Promise((resolve, reject) => {
            const fail = (e: Error) => (inside--, waiting.delete(fail), reject(e));
            waiting.add(fail);
            win.setTimeout(() => {
              if (!waiting.has(fail)) return;
              waiting.delete(fail);
              inside--;
              try {
                resolve(answer(name, args));
              } catch (e) {
                reject(e);
              }
            }, latency());
          });
        },
        stopSlicing: () => {
          const all = [...waiting];
          all.forEach((f) => f(new Error("Slicing stopped.")));
          return all.length > 0;
        },
      };
    },
  };
}

function panelWith(engine: ReturnType<typeof fakeEngine>, extra: Partial<Parameters<typeof printPanel>[1]> = {}, list = objects) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const win = doc.defaultView as unknown as { setTimeout: typeof setTimeout; Event: typeof Event };
  const panel = printPanel(doc, { kernel: engine.kernel(win) as never, registry: registry(), objects: () => list, storage: null, ...extra });
  doc.body.append(panel.element);
  const card = () => cardOf(doc);
  const set = (id: string, index: number) => {
    const el = doc.getElementById(`slice-page-${id}`) as unknown as HTMLSelectElement;
    el.value = String(index);
    el.dispatchEvent(new win.Event("change"));
  };
  const tick = (id: string) => {
    const el = doc.getElementById(`slice-page-${id}`) as unknown as HTMLInputElement;
    el.checked = !el.checked;
    el.dispatchEvent(new win.Event("change"));
  };
  /** Moves the page's clock on by `ms` and lets every promise settle. */
  const wait = async (ms: number) => {
    await new Promise((r) => win.setTimeout(r, ms));
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  /** Moves the page's clock on, a millisecond at a time, until the live result has landed (the panel no longer busy); fails after 2 s. */
  const landed = async () => {
    for (let ms = 0; doc.querySelector(".slice-page-print")!.getAttribute("aria-busy") === "true"; ms++) {
      assert.ok(ms < 2000, "the live result never landed");
      await wait(1);
    }
  };
  return { doc, panel, card, set, tick, wait, landed };
}

test("hand-worked: Quality to Detailed (0.16 mm) slices by itself 400 ms later with 0.16 mm, never before, and says what Slice says", async () => {
  const engine = fakeEngine();
  const p = panelWith(engine);
  assert.deepEqual([p.card().state, p.card().main], ["none", null], "nothing said before anything changes");
  p.set("quality", 1); // QUALITY_OPTIONS: 0 Standard 0.2, 1 Detailed 0.16
  assert.deepEqual([p.card().state, p.card().main, p.card().offers], ["working", WORKING_WORDS, null], "says it is working the new result out, with no button to press for it");
  assert.equal(p.doc.querySelector(".slice-page-print")!.getAttribute("aria-busy"), "true");
  await p.wait(300);
  assert.equal(engine.calls.length, 0, "300 ms: not yet, in case another change follows");
  await p.wait(150);
  assert.equal(engine.calls.length, 1);
  assert.equal(engine.calls[0].name, "print_file_stl", "the P1S's file is the default, so the file's own slice, as Slice does");
  assert.equal(engine.calls[0].args[1], 0.16);
  const live = p.card();
  assert.equal(live.state, "result");
  assert.match(live.main!, /^\d+ (min|h).* g of PLA$/);
  assert.ok(live.layers! > 0 && live.cost !== null);
  assert.equal(p.doc.querySelector(".slice-page-print")!.getAttribute("aria-busy"), null);
  await p.panel.slice();
  assert.deepEqual(p.card(), live, "pressing Slice says exactly the same");
});

test("hand-worked: stepping Infill through four values quickly slices once, for the last", async () => {
  const engine = fakeEngine();
  const p = panelWith(engine);
  for (const i of [1, 2, 3, 4]) {
    p.set("infill", i);
    await p.wait(50);
  }
  await p.wait(500);
  assert.equal(engine.calls.length, 1);
  assert.deepEqual(p.panel.choices().infill, engine.calls[0].args[3], "the infill on screen is the one sliced");
});

test("hand-worked: a refusal for the new settings shows the same words Slice would", async () => {
  const engine = fakeEngine();
  const p = panelWith(engine, { liveDelayMs: 0 });
  // Walls 6 (index 5) and infill 100 % (the last option): the fake engine refuses that pair.
  const infill = p.doc.getElementById("slice-page-infill") as unknown as HTMLSelectElement;
  p.set("walls", 5);
  p.set("infill", infill.options.length - 1);
  await p.landed();
  const live = p.card();
  assert.match(live.said, /tall/);
  assert.deepEqual([live.state, live.main], ["refused", REFUSED_WORDS]);
  await p.panel.slice();
  assert.deepEqual(p.card(), live);
});

test("Preview opens at once on the live result for the settings on screen (no second slice, the same G-code); for changed settings it slices", async () => {
  for (const format of [0, 1]) {
    // The engine takes 20 ms, so the result lands well after the slice is asked (under load it always could).
    const engine = fakeEngine(() => 20);
    const opened: string[] = [];
    const p = panelWith(engine, { liveDelayMs: 0, openPreview: (g) => void opened.push(g) });
    p.set("format", format); // 0: the P1S's file, 1: plain G-code
    p.set("walls", 3);
    await p.landed(); // not a fixed wait: under load the result can land after any fixed time
    const sliced = engine.calls.length;
    assert.equal(sliced, 1);
    await p.panel.preview();
    assert.equal(engine.calls.length, sliced, `format ${format}: no second slice`);
    // Against a panel that never had a live result: its Preview slices, and must open the same G-code.
    const fresh = fakeEngine();
    const freshOpened: string[] = [];
    const q = panelWith(fresh, { liveDelayMs: 0, openPreview: (g) => void freshOpened.push(g) });
    q.set("format", format);
    q.set("walls", 3);
    q.panel.stop(); // drops the live slice before it starts
    await q.panel.preview();
    assert.ok(fresh.calls.length >= 1);
    assert.deepEqual(opened, freshOpened, `format ${format}: the same preview`);
    p.set("walls", 1);
    await p.panel.preview(); // pressed before the pause is over: the kept result is for other walls
    assert.equal(engine.calls.at(-1)!.args[2], 2, "sliced for 2 walls (index 1)");
  }
});

test("a design change re-slices by itself, saying so meanwhile; a kept result is never reused for the new design", async () => {
  const engine = fakeEngine();
  const opened: string[] = [];
  const p = panelWith(engine, { liveDelayMs: 0, openPreview: (g) => void opened.push(g) });
  await p.panel.slice();
  assert.equal(engine.calls.length, 1);
  p.panel.designChanged();
  assert.deepEqual([p.card().said, p.card().layers], [DESIGN_CHANGED_WORDS, null]);
  await p.wait(20);
  assert.equal(engine.calls.length, 1, "nothing is asked for until the page says that the plate is read and on screen");
  p.panel.opened({ empty: false });
  assert.deepEqual([p.card().said, p.card().state], [DESIGN_CHANGED_WORDS, "working"]);
  await p.landed();
  assert.equal(engine.calls.length, 2, "sliced again for the changed design");
  assert.deepEqual([p.card().state, p.card().said], ["result", ""]);
  p.panel.designChanged();
  p.panel.stop();
  await p.panel.preview();
  assert.equal(engine.calls.length, 3, "Preview slices the new design rather than open the old result");
});

test("a preset name refused while the live slice runs stays on screen when the result lands (main red 16 Dec: the result wrote over it)", async () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  const p = panelWith(fakeEngine(() => 20), { liveDelayMs: 0, storage: storage as never });
  const click = (id: string) => (p.doc.getElementById(id) as unknown as HTMLElement).click();
  const name = (text: string) => {
    click("slice-presets-save-as");
    (p.doc.getElementById("slice-presets-name") as unknown as HTMLInputElement).value = text;
    click("slice-presets-name-ok");
  };
  const said = () => p.doc.getElementById("slice-presets-words")!.textContent;
  p.set("quality", 1);
  await p.landed();
  name("home P1S");
  assert.equal(said(), "Saved the preset home P1S.");
  p.set("walls", 3); // a live slice is asked; it lands while the name below is being refused
  await p.wait(1);
  name("Home p1s");
  const refused = said();
  assert.match(refused, /^There is already a preset called home P1S/);
  await p.landed();
  assert.equal(said(), refused, "the refusal is still what the presets say");
  assert.equal(p.card().state, "result", "and the result is on its own card");
});

test("a file that fails after its result was shown (the engine gave out) says why, never a silent card with the old numbers", async () => {
  const engine = fakeEngine();
  const p = panelWith(engine, { save: async () => ({ status: "saved", name: "x" }), registry: failing() });
  await p.panel.slice();
  assert.equal(p.card().state, "result");
  broken = true;
  await p.panel.download();
  broken = false;
  assert.equal(p.card().state, "refused");
  assert.match(p.card().said, /could not be turned into a print file/);
  assert.equal(p.card().layers, null);
});

test("a preview that can't be drawn says so and leaves the result on the card: the print is as good as it was", async () => {
  const p = panelWith(fakeEngine(), { openPreview: () => { throw new Error("no 3D here"); } });
  await p.panel.preview();
  assert.deepEqual([p.card().state, p.card().said], ["result", "The preview didn't open: no 3D here"]);
});

/** Bodies whose files can be made until `broken`. */
let broken = false;
const failing = () => {
  const r = new RepresentationRegistry();
  r.registerProducer("fake.body", "data", () => ({ kind: "data", values: broken ? { format: "obj" } : { format: "stl", bytes: triangleStl() } }));
  return r;
};

test("stop() (another workspace shown) during a live slice lets the engine go, and no words or result appear later", async () => {
  const engine = fakeEngine(() => 200);
  const p = panelWith(engine, { liveDelayMs: 0 });
  p.set("walls", 3);
  await p.wait(20);
  assert.equal(engine.calls.length, 1, "with the engine");
  p.panel.stop();
  assert.deepEqual([p.card().state, p.card().main, p.card().said, p.card().offers], ["none", null, "", SLICE_WORDS], "no working line left behind, and the button to work it out after all");
  await p.wait(400);
  assert.deepEqual([p.card().state, p.card().said, p.card().cost], ["none", "", null]);
  assert.equal(engine.calls.length, 1);
});

test("an empty plate asks the engine nothing and says no working words", async () => {
  const engine = fakeEngine();
  const p = panelWith(engine, { liveDelayMs: 0 }, []);
  p.set("walls", 3);
  await p.wait(20);
  assert.equal(engine.calls.length, 0);
  assert.equal((p.doc.getElementById("slice-page-empty") as unknown as HTMLElement).hidden, false);
  assert.deepEqual([p.card().main, p.card().said, p.doc.querySelector(".slice-page-print")!.getAttribute("aria-busy")], [null, "", null]);
});

/** mulberry32, so a failure names its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: 40 random sessions of changes with a slow engine always end showing exactly what Slice shows for the settings on screen, one live slice at a time", async () => {
  const menus = ["quality", "walls", "infill", "supports", "filament", "format", "plate", "nozzle"];
  for (let seed = 1; seed <= 40; seed++) {
    const r = rng(seed);
    const engine = fakeEngine(() => Math.floor(r() * 60));
    const p = panelWith(engine, { liveDelayMs: 30 });
    const steps = 3 + Math.floor(r() * 12);
    for (let s = 0; s < steps; s++) {
      const x = r();
      if (x < 0.6) {
        const id = menus[Math.floor(r() * menus.length)];
        const el = p.doc.getElementById(`slice-page-${id}`) as unknown as HTMLSelectElement;
        if (!el.disabled) p.set(id, Math.floor(r() * el.options.length));
      } else if (x < 0.75) p.tick(r() < 0.5 ? "warm-up" : "grip");
      else if (x < 0.8) p.panel.designChanged(), p.panel.opened({ empty: false });
      await p.wait(Math.floor(r() * 80));
      // While a live result is owed, no old result is on screen.
      if (p.doc.querySelector(".slice-page-print")!.getAttribute("aria-busy") === "true") {
        const c = p.card();
        assert.deepEqual([c.main, c.layers, c.cost, c.supports, c.offers], [WORKING_WORDS, null, null, null, null], `seed ${seed}: numbers beside changed settings`);
      }
    }
    await p.wait(400);
    assert.equal(engine.mostInside(), 1, `seed ${seed}: two slices with the engine at once`);
    const live = p.card();
    if (engine.calls.length === 0) continue; // nothing changed that needs a slice
    assert.ok(live.state === "result" || live.state === "refused", `seed ${seed}: ${live.state}`);
    // The model: a fresh press of Slice for the same settings.
    await p.panel.slice();
    assert.deepEqual(p.card(), live, `seed ${seed}: the live result differs from Slice's`);
    if (live.state === "result") assert.ok(live.layers !== null && live.cost !== null, `seed ${seed}: a result with a part missing`);
  }
});
