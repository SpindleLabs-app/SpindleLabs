import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { SETTINGS_KEY, SettingsStore, type SettingsStorage } from "../src/settings.ts";
import { currentTemperatureUnit, readTemperatureChoice, startTemperatures, TEMPERATURE_EVENT } from "../src/temperature-choice.ts";

// TestLab H5c2: the Temperatures setting. Stored with the other settings; anything but "F" is Celsius.

const memory = (initial?: string): SettingsStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>(initial === undefined ? [] : [[SETTINGS_KEY, initial]]);
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

test("nothing stored, damaged or unknown storage is Celsius; only \"F\" is Fahrenheit", () => {
  for (const [stored, expected] of [
    [undefined, "C"],
    ['{"temperature":"C"}', "C"],
    ['{"temperature":"F"}', "F"],
    ['{"temperature":"K"}', "C"],
    ['{"temperature":"f"}', "C"],
    ['{"temperature":7}', "C"],
    ["{not json", "C"],
  ] as const) assert.equal(readTemperatureChoice(new SettingsStore(memory(stored))), expected, String(stored));
});

test("starting wears the stored unit; choosing stores it, wears it and says so once; the length unit is left alone", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  assert.equal(currentTemperatureUnit(doc), "C", "a page that never started temperatures is in Celsius");
  const storage = memory('{"temperature":"F","unit":"in"}');
  const heard: string[] = [];
  doc.addEventListener(TEMPERATURE_EVENT, (e) => heard.push((e as CustomEvent).detail));
  const choose = startTemperatures(doc, new SettingsStore(storage));
  assert.equal(currentTemperatureUnit(doc), "F");
  assert.equal(doc.documentElement.dataset.temperature, "F");
  choose("C");
  assert.equal(currentTemperatureUnit(doc), "C");
  assert.deepEqual(heard, ["F", "C"]);
  const kept = JSON.parse(storage.data.get(SETTINGS_KEY)!);
  assert.equal(kept.temperature, "C");
  assert.equal(kept.unit, "in", "choosing a temperature unit never changes the length unit");
  assert.equal(doc.documentElement.dataset.unit, undefined);
});

test("Settings > General shows the Temperatures choice with the stored one checked; picking the other reports it and checks it", async () => {
  const { fillSettings } = await import("../src/settings.ts");
  const window = new Window();
  const doc = window.document as unknown as Document;
  const dialog = doc.createElement("dialog") as HTMLDialogElement;
  doc.body.append(dialog);
  const picked: string[] = [];
  const lengths: string[] = [];
  fillSettings(dialog, { version: "", onShortcuts: () => {}, unit: "mm", onUnit: (u) => lengths.push(u), temperature: "C", onTemperature: (u) => picked.push(u) });
  const radio = (u: string) => dialog.querySelector<HTMLElement>(`[data-section=general] [data-temperature=${u}]`)!;
  assert.equal(radio("C").textContent, "Celsius (°C)");
  assert.equal(radio("F").textContent, "Fahrenheit (°F)");
  assert.equal(radio("C").getAttribute("aria-checked"), "true");
  assert.equal(radio("F").getAttribute("aria-checked"), "false");
  assert.equal(radio("C").parentElement!.getAttribute("aria-label"), "Temperatures");
  radio("F").click();
  assert.deepEqual(picked, ["F"]);
  assert.deepEqual(lengths, [], "the Units row is not touched");
  assert.equal(radio("F").getAttribute("aria-checked"), "true");
  assert.equal(radio("C").getAttribute("aria-checked"), "false");
  // Without the parts (heat studies switched off), no Temperatures row is drawn (nothing pretends).
  fillSettings(dialog, { version: "", onShortcuts: () => {}, unit: "mm", onUnit: () => {} });
  assert.equal(dialog.querySelector("[data-temperature]"), null);
  assert.notEqual(dialog.querySelector("[data-unit]"), null);
});
