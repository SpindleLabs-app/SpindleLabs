// Bug-reports #81 (lost-work hunt 2026-12-22): keeping settings turned off and on again makes the account's copy afresh.
// A device that had not heard of it compared the new copy by save time only, so with one clock ahead its older value
// went back over the newer one. By hand, against the in-memory account; the first three failed before the fix.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { AuthClient } from "../src/auth.ts";
import { SETTINGS_SAVES, SETTINGS_UNSENT_PREFIX, settingsApi, settingsSync, type SettingSpec } from "../src/settings.ts";
import { memoryStore } from "./fake-service.ts";
import { fakeSettingsAccount } from "./fake-settings.ts";

const PRESETS = "spindlelabs.slice.presets";
const UI = "spindlelabs-settings";
const NOZZLE = "spindlelabs.slice.nozzle";
const SPECS: SettingSpec[] = [
  { key: UI, kind: "map" },
  { key: PRESETS, kind: "list-by-id" },
  { key: NOZZLE, kind: "text" },
];
const presets = (...list: [id: string, name: string, updatedAt: number][]) => JSON.stringify({ version: 1, presets: list.map(([id, name, updatedAt]) => ({ id, name, updatedAt })) });
const names = (text: string | null | undefined) => (JSON.parse(text ?? '{"presets":[]}').presets as { id: string; name: string }[]).map((p) => `${p.id}=${p.name}`).sort();

function browser(acc: ReturnType<typeof fakeSettingsAccount>) {
  const store = memoryStore();
  const api = settingsApi(acc.as("ada") as AuthClient);
  const sync = settingsSync({ api, userId: "ada", store, specs: SPECS, lock: (fn) => fn() });
  const offAndOn = async () => {
    await api.setKeeping(false);
    await api.setKeeping(true);
  };
  return { store, sync, offAndOn };
}
/** A laptop (its clock an hour ahead: stamps from 3,600,000) that made the preset, and a phone that has it; both agree. */
async function agreed() {
  const acc = fakeSettingsAccount();
  const [laptop, phone] = [browser(acc), browser(acc)];
  laptop.store.setItem(PRESETS, presets(["p1", "old", 3_600_000], ["p2", "other", 3_600_001]));
  laptop.store.setItem(UI, JSON.stringify({ theme: "dark" }));
  await laptop.sync.round();
  await phone.sync.round();
  assert.deepEqual(names(phone.store.getItem(PRESETS)), ["p1=old", "p2=other"]);
  return { acc, laptop, phone, inAccount: () => names(acc.rows.get("ada")?.settings[PRESETS]) };
}

test("the phone changes a preset and fills the account's new copy; the laptop, its clock ahead, takes it", async () => {
  const { laptop, phone, inAccount } = await agreed();
  await phone.offAndOn();
  phone.store.setItem(PRESETS, presets(["p1", "new", 1000], ["p2", "other", 3_600_001]));
  await phone.sync.round();
  await laptop.sync.round();
  // The laptop's p1 is still what both agreed on; the phone's was made over it. 3,600,000 > 1000 only by a wrong clock.
  assert.deepEqual(names(laptop.store.getItem(PRESETS)), ["p1=new", "p2=other"]);
  assert.deepEqual(inAccount(), ["p1=new", "p2=other"]);
});

test("the same where the laptop had signed out before: its note knows the saves too", async () => {
  const { laptop, phone, inAccount } = await agreed();
  laptop.sync.signOut();
  assert.equal(typeof JSON.parse(laptop.store.getItem(SETTINGS_UNSENT_PREFIX + "ada")!)["+"].saves, "string");
  await phone.offAndOn();
  phone.store.setItem(PRESETS, presets(["p1", "new", 1000], ["p2", "other", 3_600_001]));
  await phone.sync.round();
  await laptop.sync.round();
  assert.deepEqual(inAccount(), ["p1=new", "p2=other"]);
});

test("turned off and on twice: the second new copy still says what it comes from", async () => {
  const { laptop, phone, inAccount } = await agreed();
  await phone.offAndOn();
  phone.store.setItem(PRESETS, presets(["p1", "new", 1000], ["p2", "other", 3_600_001]));
  await phone.sync.round();
  await phone.offAndOn();
  await phone.sync.round();
  await laptop.sync.round();
  assert.deepEqual(inAccount(), ["p1=new", "p2=other"]);
});

test("changed on both since: the later one, and each side's other changes stay", async () => {
  const { laptop, phone, inAccount } = await agreed();
  await phone.offAndOn();
  phone.store.setItem(PRESETS, presets(["p1", "phone's", 1000], ["p2", "other", 3_600_001], ["p3", "phone's own", 1001]));
  await phone.sync.round();
  laptop.store.setItem(PRESETS, presets(["p1", "laptop's", 3_600_500], ["p2", "changed", 3_600_501]));
  laptop.store.setItem(UI, JSON.stringify({ theme: "light" }));
  await laptop.sync.round();
  assert.deepEqual(inAccount(), ["p1=laptop's", "p2=changed", "p3=phone's own"]);
  assert.equal(JSON.parse(laptop.store.getItem(UI)!).theme, "light");
});

test("what the new copy lacks is never taken for deleted; what was deleted here is", async () => {
  const { acc, laptop, phone, inAccount } = await agreed();
  await phone.offAndOn();
  phone.store.setItem(PRESETS, presets(["p2", "other", 3_600_001])); // p1 gone there
  await phone.sync.round();
  assert.deepEqual(inAccount(), ["p2=other"]);
  laptop.store.setItem(PRESETS, presets(["p1", "old", 3_600_000]));
  await laptop.sync.round();
  assert.deepEqual(inAccount(), ["p1=old"]);
  assert.equal(JSON.parse(acc.rows.get("ada")!.settings[UI]!).theme, "dark");
});

test("a new copy by a device that never knew what was agreed (an older app's): compared by save time, as before", async () => {
  const { acc, laptop, phone, inAccount } = await agreed();
  await phone.offAndOn();
  acc.put("ada", { [PRESETS]: presets(["p1", "stale", 500]) });
  assert.equal(acc.rows.get("ada")!.settings[SETTINGS_SAVES], undefined);
  await laptop.sync.round();
  assert.deepEqual(inAccount(), ["p1=old", "p2=other"]);
});
