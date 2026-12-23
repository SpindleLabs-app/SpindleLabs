// A browser used by more than one person, clocks that differ, answers that never come and text that is damaged
// (lost-work hunt 2026-12-22, round 2): settings that follow you. Each case was worked by hand and failed before its
// fix; the seeded sessions at the end hold the one rule the whole module is for: nothing one person made is ever in
// another's account, and nothing a person changed goes back to what it was. The account is fake-settings.ts, answering
// as the migration does.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { AuthClient, PersonReply } from "../src/auth.ts";
import { personTag, SAVES_KEPT, SETTINGS_BASE_PREFIX, SETTINGS_FOUND_PREFIX, SETTINGS_LAST_KEY, SETTINGS_SAVES, SETTINGS_UNSENT_PREFIX, settingsApi, settingsSync, type SettingSpec } from "../src/settings.ts";
import { memoryStore } from "./fake-service.ts";
import { fakeSettingsAccount, type FakeSettingsAccount } from "./fake-settings.ts";

const UI = "spindlelabs-settings";
const PRESETS = "spindlelabs.slice.presets";
const FIT = "spindlelabs.fits.standard";
const NOZZLE = "spindlelabs.slice.nozzle";
const SPECS: SettingSpec[] = [
  { key: UI, kind: "map" },
  { key: PRESETS, kind: "list-by-id" },
  { key: FIT, kind: "text" },
  { key: NOZZLE, kind: "text" },
];
const presets = (...list: [id: string, updatedAt: number][]) => JSON.stringify({ version: 1, presets: list.map(([id, updatedAt]) => ({ id, name: id, updatedAt })) });
const idsIn = (text: string | null | undefined) => (JSON.parse(text ?? '{"presets":[]}').presets as { id: string }[]).map((p) => p.id).sort();

type Net = (path: string, go: () => Promise<PersonReply>) => Promise<PersonReply>;
/** One browser, whoever uses it. */
function browser(acc: FakeSettingsAccount) {
  const store = memoryStore();
  const b = {
    store,
    /** What happens to the requests from here (an answer lost, something done meanwhile). */
    net: ((_path, go) => go()) as Net,
    get: (k: string) => store.getItem(k) ?? undefined,
    set: (k: string, v: string) => store.setItem(k, v),
    as: (user: string) => {
      const real = acc.as(user) as AuthClient;
      const client = { ...real, asPerson: (m: "POST", path: string, body?: unknown) => b.net(path, () => real.asPerson(m, path, body)) } as AuthClient;
      return settingsSync({ api: settingsApi(client), userId: user, store, specs: SPECS, lock: (fn) => fn() });
    },
    add: (id: string, at: number) => {
      const had = JSON.parse(b.get(PRESETS) ?? '{"version":1,"presets":[]}');
      b.set(PRESETS, JSON.stringify({ ...had, presets: [...had.presets, { id, name: id, updatedAt: at }] }));
    },
  };
  return b;
}
const kept = (acc: FakeSettingsAccount, user: string) => acc.rows.get(user)?.settings ?? {};
const lost: PersonReply = { kind: "failed", reason: "offline" };
/** The next save reaches the account, its answer doesn't reach the browser. */
const loseNextSave = (b: ReturnType<typeof browser>) => {
  b.net = async (path, go) => {
    const r = await go();
    if (path !== "rpc/save_settings") return r;
    b.net = (_p, g) => g();
    return lost;
  };
};

test("what one person left in the browser never goes to the next one's account, however often they sign in", async () => {
  const acc = fakeSettingsAccount();
  const b = browser(acc);
  b.set(PRESETS, presets(["ada-petg", 1]));
  b.set(FIT, "ada-measured");
  await b.as("ada").round();
  b.as("ada").signOut();
  for (let visit = 1; visit <= 3; visit++) {
    await b.as("bo").round();
    b.add(`bo-${visit}`, 10 + visit);
    await b.as("bo").round();
    b.as("bo").signOut();
    // Bo's account: only what Bo made, visit by visit.
    assert.deepEqual(idsIn(kept(acc, "bo")[PRESETS]), Array.from({ length: visit }, (_, i) => `bo-${i + 1}`), `visit ${visit}`);
    assert.equal(kept(acc, "bo")[FIT], undefined);
  }
  assert.deepEqual(idsIn(b.get(PRESETS)), ["ada-petg", "bo-1", "bo-2", "bo-3"], "all still in the browser");
  await b.as("ada").round();
  assert.deepEqual(idsIn(kept(acc, "ada")[PRESETS]), ["ada-petg"]);
});

test("the same after keeping settings is turned off and on again", async () => {
  const acc = fakeSettingsAccount();
  const b = browser(acc);
  b.set(PRESETS, presets(["ada-petg", 1]));
  await b.as("ada").round();
  b.as("ada").signOut();
  await b.as("bo").round();
  await settingsApi(acc.as("bo") as AuthClient).setKeeping(false);
  assert.equal((await b.as("bo").round()).kind, "off");
  b.add("bo-1", 5);
  await settingsApi(acc.as("bo") as AuthClient).setKeeping(true);
  await b.as("bo").round();
  assert.deepEqual(idsIn(kept(acc, "bo")[PRESETS]), ["bo-1"]);
});

test("a note an older build left says nothing of what was set aside, so what the account never had stays here", async () => {
  const acc = fakeSettingsAccount();
  acc.put("bo", { [FIT]: "bo-fit" });
  const b = browser(acc);
  b.set(PRESETS, presets(["ada-petg", 1]));
  b.set(FIT, "bo-fit-new");
  b.set(SETTINGS_LAST_KEY, personTag("bo"));
  b.set(SETTINGS_UNSENT_PREFIX + "bo", JSON.stringify({ [PRESETS]: [null, presets(["ada-petg", 1])], [FIT]: ["bo-fit", "bo-fit-new"] }));
  await b.as("bo").round();
  assert.equal(kept(acc, "bo")[PRESETS], undefined);
  assert.equal(kept(acc, "bo")[FIT], "bo-fit-new", "a change over a value agreed is Bo's own");
  assert.deepEqual(idsIn(b.get(PRESETS)), ["ada-petg"]);
});

test("a change not sent before signing out is sent when that person is back, whoever used the browser between", async () => {
  const acc = fakeSettingsAccount();
  acc.put("bo", { [FIT]: "bo-fit" });
  const b = browser(acc);
  b.set(FIT, "old");
  await b.as("ada").round();
  b.set(FIT, "measured today");
  b.add("today", 5);
  b.as("ada").signOut();
  await b.as("bo").round();
  assert.equal(b.get(FIT), "bo-fit");
  b.as("bo").signOut();
  await b.as("ada").round();
  assert.equal(kept(acc, "ada")[FIT], "measured today");
  assert.equal(b.get(FIT), "measured today");
  assert.deepEqual(idsIn(kept(acc, "ada")[PRESETS]), ["today"]);
  assert.deepEqual(kept(acc, "bo"), { [FIT]: "bo-fit" });
});

test("keeping turned off and on elsewhere never empties a computer that was signed out", async () => {
  const acc = fakeSettingsAccount();
  const laptop = browser(acc);
  laptop.set(PRESETS, presets(["home", 1], ["work", 2]));
  laptop.set(FIT, "0.2");
  await laptop.as("ada").round();
  laptop.as("ada").signOut();
  const api = settingsApi(acc.as("ada") as AuthClient);
  await api.setKeeping(false);
  await api.setKeeping(true);
  const phone = browser(acc);
  phone.set(NOZZLE, "high-flow");
  await phone.as("ada").round(); // the account's copy is a new one, with only the nozzle
  await laptop.as("ada").round();
  assert.deepEqual(idsIn(laptop.get(PRESETS)), ["home", "work"]);
  assert.equal(laptop.get(FIT), "0.2");
  assert.equal(laptop.get(NOZZLE), "high-flow");
  assert.deepEqual(idsIn(kept(acc, "ada")[PRESETS]), ["home", "work"]);
});

for (const [what, first, then, newer] of [
  ["a fit", { [FIT]: "0.20" }, { [FIT]: "0.25" }, { [FIT]: "0.31" }],
  ["a Settings page's choice", { [UI]: '{"theme":"dark","unit":"mm"}' }, { [UI]: '{"theme":"light","unit":"mm"}' }, { [UI]: '{"theme":"sepia","unit":"mm"}' }],
] as const) {
  test(`${what} whose save arrived but whose answer didn't never goes back over a newer one`, async () => {
    const acc = fakeSettingsAccount();
    const [laptop, pc] = [browser(acc), browser(acc)];
    const [key] = Object.keys(first) as [string];
    laptop.set(key, (first as Record<string, string>)[key]!);
    await laptop.as("ada").round();
    await pc.as("ada").round();
    laptop.set(key, (then as Record<string, string>)[key]!);
    loseNextSave(laptop);
    assert.equal((await laptop.as("ada").round()).kind, "failed"); // the lid shuts
    await pc.as("ada").round();
    pc.set(key, (newer as Record<string, string>)[key]!);
    await pc.as("ada").round();
    await laptop.as("ada").round();
    assert.equal(kept(acc, "ada")[key], (newer as Record<string, string>)[key]);
    assert.equal(laptop.get(key), (newer as Record<string, string>)[key]);
  });
}

test("a save that never arrived is sent again, beside what another device changed meanwhile", async () => {
  const acc = fakeSettingsAccount();
  const [laptop, pc] = [browser(acc), browser(acc)];
  laptop.set(FIT, "0.2");
  laptop.set(NOZZLE, "standard");
  await laptop.as("ada").round();
  await pc.as("ada").round();
  laptop.set(FIT, "0.25");
  laptop.net = async (path, go) => (path === "rpc/save_settings" ? lost : go()); // nothing gets through
  await laptop.as("ada").round();
  assert.equal(laptop.as("ada").changedHere(), true, "tried again soon");
  pc.set(NOZZLE, "high-flow");
  await pc.as("ada").round();
  laptop.net = (_p, go) => go();
  await laptop.as("ada").round();
  assert.equal(kept(acc, "ada")[FIT], "0.25");
  assert.equal(kept(acc, "ada")[NOZZLE], "high-flow");
  assert.equal(laptop.get(NOZZLE), "high-flow");
  assert.equal(laptop.as("ada").changedHere(), false);
});

test("a lost answer isn't taken for an arrived one because another device made the same choice", async () => {
  const acc = fakeSettingsAccount();
  const [laptop, pc] = [browser(acc), browser(acc)];
  laptop.set(UI, '{"theme":"light"}');
  laptop.set(FIT, "0.2");
  await laptop.as("ada").round();
  await pc.as("ada").round();
  laptop.set(UI, '{"theme":"dark"}');
  laptop.set(FIT, "0.25");
  laptop.net = async (path, go) => (path === "rpc/save_settings" ? lost : go());
  await laptop.as("ada").round();
  pc.set(UI, '{"theme":"dark"}');
  await pc.as("ada").round();
  laptop.net = (_p, go) => go();
  await laptop.as("ada").round();
  assert.equal(kept(acc, "ada")[FIT], "0.25");
});

test("the account keeps the ids of its last 50 saves and no more", async () => {
  const acc = fakeSettingsAccount();
  const b = browser(acc);
  for (let i = 1; i <= SAVES_KEPT + 5; i++) {
    b.set(FIT, String(i));
    await b.as("ada").round();
    assert.equal(kept(acc, "ada")[SETTINGS_SAVES]!.split(" ").length, Math.min(i, 50));
  }
});

test("a damaged presets text is never sent, and is mended from the account; a damaged one there is mended from here", async () => {
  const acc = fakeSettingsAccount();
  const b = browser(acc);
  b.set(PRESETS, presets(["home", 1]));
  await b.as("ada").round();
  const good = kept(acc, "ada")[PRESETS]!;
  b.set(PRESETS, good.slice(0, -9));
  assert.equal(b.as("ada").changedHere(), false, "not a change of the person's");
  await b.as("ada").round();
  assert.equal(kept(acc, "ada")[PRESETS], good);
  assert.equal(b.get(PRESETS), good);
  acc.put("ada", { ...kept(acc, "ada"), [PRESETS]: "{damaged" });
  await b.as("ada").round();
  assert.equal(b.get(PRESETS), good);
  assert.equal(kept(acc, "ada")[PRESETS], good);
  // With nothing good anywhere it is left as it is, and not sent.
  const other = browser(acc);
  other.set(PRESETS, "{damaged");
  await other.as("cy").round();
  assert.equal(other.get(PRESETS), "{damaged");
  assert.equal(kept(acc, "cy")[PRESETS], undefined);
});

test("one choice changed while the first round runs doesn't bring this computer's other old ones back", async () => {
  const acc = fakeSettingsAccount();
  acc.put("ada", { [UI]: '{"theme":"dark","unit":"mm"}' });
  const b = browser(acc);
  b.set(UI, '{"theme":"light","unit":"mm"}');
  b.net = async (_path, go) => {
    const r = await go();
    b.net = (_p, g) => g();
    b.set(UI, '{"theme":"light","unit":"in"}');
    return r;
  };
  await b.as("ada").round();
  await b.as("ada").round();
  assert.deepEqual(JSON.parse(b.get(UI)!), { theme: "dark", unit: "in" });
  assert.deepEqual(JSON.parse(kept(acc, "ada")[UI]!), { theme: "dark", unit: "in" });
});

test("what a person saves between signing in and the first round that works is theirs; what was there is not", async () => {
  const acc = fakeSettingsAccount();
  const b = browser(acc);
  b.set(PRESETS, presets(["ada-petg", 1]));
  await b.as("ada").round();
  b.as("ada").signOut();
  acc.mode = "down";
  assert.equal((await b.as("bo").round()).kind, "failed");
  b.add("bo-own", 5);
  acc.mode = "up";
  await b.as("bo").round();
  assert.deepEqual(idsIn(kept(acc, "bo")[PRESETS]), ["bo-own"]);
  assert.equal(b.get(SETTINGS_FOUND_PREFIX + "bo"), undefined, "noted only until a round works");
  // Signing out before any round worked keeps it for next time too.
  b.as("bo").signOut();
  acc.mode = "down";
  await b.as("cy").round();
  b.add("cy-own", 6);
  b.as("cy").signOut();
  acc.mode = "up";
  await b.as("cy").round();
  assert.deepEqual(idsIn(kept(acc, "cy")[PRESETS]), ["cy-own"]);
});

test("settings set aside go to the account only once the person says they are theirs", async () => {
  const acc = fakeSettingsAccount();
  const b = browser(acc);
  b.set(PRESETS, presets(["home", 1]));
  await b.as("ada").round();
  assert.equal(b.as("ada").hasAside(), false);
  b.as("ada").forgetAll(); // the account is deleted
  assert.equal(b.get(SETTINGS_BASE_PREFIX + "ada"), undefined);
  await b.as("ada-again").round(); // the same person, or the next one at this computer: it can't be told
  assert.equal(b.as("ada-again").hasAside(), true);
  assert.equal(kept(acc, "ada-again")[PRESETS], undefined);
  assert.equal(await b.as("ada-again").includeAside(), true);
  await b.as("ada-again").round();
  assert.deepEqual(idsIn(kept(acc, "ada-again")[PRESETS]), ["home"]);
  assert.equal(b.as("ada-again").hasAside(), false);
});

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One seeded session: two browsers, two people taking turns, requests and answers lost, work done in the middle of a
 * round. Every preset and every Settings entry carries its maker's name, and every value a number that only goes up.
 * `leak`: the note made at sign out forgets what was set aside (the fault this file was written for), to show the
 * model sees it. Gives what is wrong at the end.
 */
async function session(seed: number, leak = false): Promise<string[]> {
  const rand = mulberry(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const acc = fakeSettingsAccount();
  let n = 0;
  let calm = false;
  let inWork = false;
  const newest = new Map<string, number>(); // "who/what" -> the newest value given to it
  const browsers = [browser(acc), browser(acc)].map((b) => ({ b, who: null as string | null, on: 0 }));
  const work = () => {
    if (inWork) return;
    inWork = true;
    const at = pick(browsers);
    const what = pick(["x", "y", "z"]);
    if (at.who !== null) {
      const id = `${at.who}/${what}`;
      const v = ++n;
      const list = JSON.parse(at.b.get(PRESETS) ?? '{"version":1,"presets":[]}');
      const preset = rand() < 0.5;
      if (preset) at.b.set(PRESETS, JSON.stringify({ version: 1, presets: [...list.presets.filter((p: { id: string }) => p.id !== id), { id, name: String(v), updatedAt: v }] }));
      else at.b.set(UI, JSON.stringify({ ...JSON.parse(at.b.get(UI) ?? "{}"), [`${id}!`]: v }));
      newest.set(preset ? id : `${id}!`, v);
    }
    inWork = false;
  };
  for (const at of browsers) at.b.net = async (_path, go) => {
    if (calm) return go();
    if (rand() < 0.2) work();
    if (rand() < 0.08) return lost;
    const r = await go();
    if (rand() < 0.2) work();
    return rand() < 0.08 ? lost : r;
  };
  const signOut = (at: (typeof browsers)[number]) => {
    at.b.as(at.who!).signOut();
    if (leak) {
      const key = SETTINGS_UNSENT_PREFIX + at.who!;
      const note = JSON.parse(at.b.get(key)!);
      at.b.set(key, JSON.stringify({ ...note, "+": { ...note["+"], aside: {} } }));
    }
    at.who = null;
  };
  for (let step = 0; step < 40; step++) {
    const at = pick(browsers);
    const what = rand();
    if (at.who === null) {
      at.who = pick(["ada", "bo"]);
      await at.b.as(at.who).round();
    } else if (what < 0.5) work();
    else if (what < 0.85) await at.b.as(at.who).round();
    else signOut(at);
  }
  calm = true;
  for (const who of ["ada", "bo", "ada", "bo"]) for (const at of browsers) {
    if (at.who !== null && at.who !== who) signOut(at);
    at.who = who;
    await at.b.as(who).round();
  }
  const wrong: string[] = [];
  for (const who of ["ada", "bo"]) {
    const has = new Map<string, number>();
    for (const p of JSON.parse(kept(acc, who)[PRESETS] ?? '{"presets":[]}').presets as { id: string; name: string }[]) has.set(p.id, Number(p.name));
    for (const [k, v] of Object.entries(JSON.parse(kept(acc, who)[UI] ?? "{}"))) has.set(k, v as number);
    for (const id of has.keys()) if (!id.startsWith(`${who}/`)) wrong.push(`${id} is in ${who}'s account`);
    for (const [id] of newest) if (id.startsWith(`${who}/`) && !has.has(id)) wrong.push(`${id} is gone`);
    // A preset ends at its newest value: of two devices' changes the later is kept.
    for (const [id, v] of newest) if (id.startsWith(`${who}/`) && !id.endsWith("!") && has.has(id) && has.get(id) !== v) wrong.push(`${id} is ${has.get(id)}, not ${v}`);
  }
  return wrong;
}

test("300 seeded sessions of two people on two browsers: nothing crosses, nothing goes, nothing goes back", async () => {
  for (let seed = 1; seed <= 300; seed++) assert.deepEqual(await session(seed), [], `seed ${seed}`);
});

test("can fail: the same sessions with a sign-out note that forgets what was set aside do cross", async () => {
  let crossed = 0;
  for (let seed = 1; seed <= 30; seed++) if ((await session(seed, true)).some((w) => w.includes("'s account"))) crossed++;
  assert.ok(crossed > 0, "the model sees one person's settings in the other's account");
});
