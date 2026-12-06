// The unit temperatures are shown and typed in (TestLab H5c2): °C or °F, a Settings choice kept with the other
// settings, a person's choice and never a project's (as mm or inches, unit-choice.ts). Every temperature is kept in
// °C (@fission/core temperature.ts does every conversion); this only says which unit the screens use. The page wears
// it as `data-temperature` on the root, and a `temperaturechange` event on the document tells the screens that show
// temperatures to redraw.
import { readTemperatureUnit, type TemperatureUnit } from "@fission/core";
import type { SettingsStore } from "./settings.ts";

export const TEMPERATURE_SETTING = "temperature";
export const TEMPERATURE_EVENT = "temperaturechange";
export const TEMPERATURE_CHOICES: readonly { id: TemperatureUnit; label: string }[] = [
  { id: "C", label: "Celsius (°C)" },
  { id: "F", label: "Fahrenheit (°F)" },
];

/** The stored unit: Celsius unless "F" is stored. */
export const readTemperatureChoice = (settings: SettingsStore): TemperatureUnit => readTemperatureUnit(settings.get(TEMPERATURE_SETTING, "C"));

/** The unit the page wears now: Celsius on a page that has not started temperatures. */
export const currentTemperatureUnit = (doc: Document): TemperatureUnit => readTemperatureUnit(doc.documentElement.dataset.temperature);

/** Put `unit` on the page and tell the screens. */
function apply(doc: Document, unit: TemperatureUnit): void {
  doc.documentElement.dataset.temperature = unit;
  const Event = (doc.defaultView as (Window & typeof globalThis) | null)?.CustomEvent ?? CustomEvent;
  doc.dispatchEvent(new Event(TEMPERATURE_EVENT, { detail: unit }));
}

/** Wear the stored unit now; returns `choose` (store and wear a new choice). */
export function startTemperatures(doc: Document, settings: SettingsStore): (unit: TemperatureUnit) => void {
  apply(doc, readTemperatureChoice(settings));
  return (unit) => {
    settings.set(TEMPERATURE_SETTING, unit);
    apply(doc, unit);
  };
}
