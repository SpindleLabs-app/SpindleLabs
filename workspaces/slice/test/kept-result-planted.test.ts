// The print panel's kept result, from the test audit of 22 December 2026: Preview opens on the last slice when it is for
// the very settings and design on screen, and must slice again when it is not. Mistakes planted in what "the very
// settings and design" covers (print-panel.ts `resultKey`) that no test caught: Preview would have shown another
// print. The settled route to them: the page put away before the live slice has run, then Preview.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RepresentationRegistry } from "@fission/core";
import { printPanel } from "../src/print-panel.ts";

const { Window } = await import("happy-dom");

/** A binary STL of one triangle, 20 mm tall. */
function triangleStl(): Uint8Array {
  const bytes = new Uint8Array(84 + 50);
  const v = new DataView(bytes.buffer);
  v.setUint32(80, 1, true);
  [0, 0, 0, 10, 0, 0, 0, 0, 20].forEach((x, i) => v.setFloat32(84 + 12 + i * 4, x, true));
  return bytes;
}

/** A P1S print file as the engine stores it: one uncompressed ZIP entry, Metadata/plate_1.gcode. */
function storedZip(gcode: string): Uint8Array {
  const [name, body] = ["Metadata/plate_1.gcode", gcode].map((s) => new TextEncoder().encode(s));
  const out = new Uint8Array(30 + name.length + body.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x04034b50, true);
  v.setUint32(18, body.length, true);
  v.setUint32(22, body.length, true);
  v.setUint16(26, name.length, true);
  out.set(name, 30);
  out.set(body, 30 + name.length);
  return out;
}

/** The panel with an engine whose nth slice is X<n> in its G-code, held at `gate` when there is one; what Preview opened. */
function setup() {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const registry = new RepresentationRegistry();
  registry.registerProducer("fake.body", "data", () => ({ kind: "data", values: { format: "stl", bytes: triangleStl() } }));
  const slices: unknown[][] = [];
  const opened: string[] = [];
  const at = { gate: null as Promise<void> | null };
  const kernel = {
    call: async (name: string, ...args: unknown[]) => {
      const n = slices.push([name, ...args.slice(1)]);
      await at.gate;
      const gcode = `;LAYER_CHANGE\nG1 Z0.2 X${n}\n;===== end\n`;
      return { layers: 100, filamentMm: 100, filamentG: 1, printTimeS: 60, unprintedVolume: 0, gcode, package: storedZip(gcode) };
    },
    stopSlicing: () => false,
  };
  const panel = printPanel(doc, { kernel: kernel as never, registry, objects: () => [{ type: "fake.body", id: "a", label: "Body a" }], storage: null, liveDelayMs: 60_000, openPreview: (g) => void opened.push(g) });
  doc.body.append(panel.element);
  const pick = (id: string, index: number) => {
    const el = doc.getElementById(id) as HTMLSelectElement;
    assert.ok(index < el.options.length && el.selectedIndex !== index, `${id} has another choice`);
    el.value = String(index);
    el.dispatchEvent(new window.Event("change") as unknown as Event);
  };
  /** Which slice the preview last opened on. */
  const shown = () => Number(/X(\d+)/.exec(opened.at(-1) ?? "")?.[1]);
  return { panel, pick, slices, shown, at, close: () => (panel.destroy(), window.happyDOM.close()) };
}

for (const [what, id] of [["nozzle", "slice-page-nozzle"], ["build plate", "slice-page-plate"]] as const) {
  test(`another ${what} picked, the page put away before it was sliced: Preview slices for it, never opens the old one's print`, async () => {
    const p = setup();
    await p.panel.slice();
    await p.panel.preview();
    assert.deepEqual([p.slices.length, p.shown()], [1, 1], "the slice just made is for these settings: opened as it is");
    p.pick(id, 1);
    p.panel.stop(); // another workspace shown: the live slice, a minute off, is dropped
    await p.panel.preview();
    assert.deepEqual([p.slices.length, p.shown()], [2, 2], "a second slice, and that one opened");
    assert.notDeepEqual(p.slices[1], p.slices[0], `the engine was sent the new ${what}`);
    await p.close();
  });
}

test("the design changed while Slice was at work: Preview slices the new design, never opens the old one's print", async () => {
  // The key of a result is what the slice was asked for, so it must be read before the engine starts, not once it ends.
  const p = setup();
  let release = () => {};
  p.at.gate = new Promise((r) => (release = r));
  const slicing = p.panel.slice();
  await new Promise((r) => setImmediate(r));
  assert.equal(p.slices.length, 1, "with the engine");
  p.panel.designChanged();
  p.at.gate = null;
  release();
  await slicing;
  p.panel.stop();
  await p.panel.preview();
  assert.deepEqual([p.slices.length, p.shown()], [2, 2]);
  await p.close();
});
