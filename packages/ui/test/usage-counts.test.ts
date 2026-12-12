// Counting visits (Ben, 2026-12-10): anonymous daily totals in SpindleLabs'
// own service. Only listed events go, once a page where marked, never with
// anything about the person, and never when turned off or the browser asks
// sites not to track.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COUNT_EVENT, COUNTED, countingAllowed, countUsage, firstBodyMade, makeCounter, makePresence, PRESENCE_SLOT_MS, savedFileEvent, startCounts, startPresence } from "../src/usage-counts.ts";

const { Window } = await import("happy-dom");
const SERVICE = { url: "https://db.example", anonKey: "sb_publishable_test" };

function recorder() {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response("", { status: 204 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

test("the list is the service's: every event in the migration's usage_events(), and no other", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20261210140000_usage_counts.sql", import.meta.url), "utf8");
  const block = sql.slice(sql.indexOf("jsonb_build_object("), sql.indexOf("$$;", sql.indexOf("jsonb_build_object(")));
  const inSql = [...block.matchAll(/^\s*'([a-z0-9-]+)',/gm)].map((m) => m[1]).sort();
  assert.deepEqual(Object.keys(COUNTED).sort(), inSql);
});

test("hand-worked: one visit sends one POST to count_event with only the event's name, no cookie, no sign-in", () => {
  const { f, calls } = recorder();
  const count = makeCounter(SERVICE, () => true, f);
  assert.equal(count("visit"), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://db.example/rest/v1/rpc/count_event");
  assert.equal(calls[0].init.body, '{"p_event":"visit"}');
  assert.equal(calls[0].init.credentials, "omit");
  assert.equal(calls[0].init.keepalive, true);
  const h = calls[0].init.headers as Record<string, string>;
  assert.deepEqual(Object.keys(h).sort(), ["apikey", "content-type"], "no authorization: never the person's sign-in");
});

test("once-a-page events go once; exports go each time; unknown names never", () => {
  const { f, calls } = recorder();
  const count = makeCounter(SERVICE, () => true, f);
  for (let i = 0; i < 3; i++) {
    count("visit");
    count("first-body");
    count("export-stl");
  }
  for (const bad of ["Visit", "toString", "__proto__", "export-png", 7, null, undefined, { name: "visit" }]) assert.equal(count(bad), false, String(bad));
  const sent = calls.map((c) => JSON.parse(String(c.init.body)).p_event);
  assert.deepEqual(sent, ["visit", "first-body", "export-stl", "export-stl", "export-stl"]);
});

test("nothing is sent while not allowed, and a once-a-page event refused then is still sent once allowed later", () => {
  const { f, calls } = recorder();
  let on = false;
  const count = makeCounter(SERVICE, () => on, f);
  assert.equal(count("visit"), false);
  on = true;
  assert.equal(count("visit"), true);
  assert.equal(calls.length, 1);
});

test("a fetch that throws or fails is swallowed", async () => {
  const boom = (() => {
    throw new Error("no network");
  }) as unknown as typeof fetch;
  assert.equal(makeCounter(SERVICE, () => true, boom)("visit"), true);
  const rejects = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  makeCounter(SERVICE, () => true, rejects)("visit");
  await new Promise((r) => setTimeout(r, 5)); // an unhandled rejection would fail the run
});

test("off in Settings, Global Privacy Control or Do Not Track: not counted; anything else is", () => {
  assert.equal(countingAllowed(undefined, {}), true);
  assert.equal(countingAllowed("on", { doNotTrack: "0" }), true);
  assert.equal(countingAllowed("off", {}), false);
  assert.equal(countingAllowed(undefined, { globalPrivacyControl: true }), false);
  assert.equal(countingAllowed(undefined, { globalPrivacyControl: false }), true);
  assert.equal(countingAllowed(undefined, { doNotTrack: "1" }), false);
  assert.equal(countingAllowed(undefined, { doNotTrack: "yes" }), false);
  assert.equal(countingAllowed(undefined, { doNotTrack: "unspecified" }), true);
  assert.equal(countingAllowed(undefined, {}, { doNotTrack: "1" }), false, "the old window.doNotTrack");
});

test("saved files count by their ending; projects and pictures don't", () => {
  const cases: [string, string | null][] = [
    ["Bracket.stl", "export-stl"], ["BRACKET.STL", "export-stl"], ["Bracket.3mf", "export-3mf"], ["Bracket.obj", "export-obj"],
    ["Bracket.step", "export-step"], ["Bracket.stp", "export-step"], ["Bracket.gcode", "print-file"], ["Bracket.gcode.3mf", "print-file"],
    ["Sheet.svg", "laser-file"], ["Sheet.dxf", "laser-file"], ["Bracket.spindle", null], ["View.png", null], ["notes.txt", null],
  ];
  for (const [name, event] of cases) assert.equal(savedFileEvent(name), event, name);
});

test("first body: only from none to some by the person's own edit", () => {
  assert.equal(firstBodyMade(0, 1, true), true);
  assert.equal(firstBodyMade(0, 3, true), true, "a pattern can make several at once");
  assert.equal(firstBodyMade(0, 1, false), false, "opening a file isn't making a body");
  assert.equal(firstBodyMade(1, 2, true), false);
  assert.equal(firstBodyMade(0, 0, true), false);
});

test("startCounts counts the visit and whatever the page fires, through the window event", () => {
  const window = new Window({ url: "https://spindlelabs.app/" });
  const { f, calls } = recorder();
  (window as unknown as { fetch: typeof fetch }).fetch = f;
  const win = window as unknown as Window;
  startCounts(win, SERVICE, () => undefined);
  countUsage(win, "tour-finished");
  win.dispatchEvent(new (window as unknown as { CustomEvent: typeof CustomEvent }).CustomEvent(COUNT_EVENT, { detail: "export-obj" }));
  countUsage(win, "made-up");
  assert.deepEqual(calls.map((c) => JSON.parse(String(c.init.body)).p_event), ["visit", "tour-finished", "export-obj"]);
});

test("startCounts with counting off sends nothing at all", () => {
  const window = new Window({ url: "https://spindlelabs.app/" });
  const { f, calls } = recorder();
  (window as unknown as { fetch: typeof fetch }).fetch = f;
  const win = window as unknown as Window;
  startCounts(win, SERVICE, () => "off");
  countUsage(win, "export-stl");
  assert.equal(calls.length, 0);
});

test("Settings > Privacy has the counting tick only when the shell gives it; unticking turns it off", async () => {
  const { fillSettings } = await import("../src/settings.ts");
  const window = new Window();
  const dialog = window.document.createElement("dialog") as unknown as HTMLDialogElement;
  window.document.body.append(dialog as unknown as Node);
  const changes: boolean[] = [];
  fillSettings(dialog, { version: "", onShortcuts: () => {}, counts: true, onCounts: (on) => changes.push(on) });
  const box = dialog.querySelector<HTMLInputElement>("[data-section=privacy] #settings-counts");
  assert.ok(box, "the tick is in Privacy");
  assert.equal(box.checked, true);
  box.checked = false;
  box.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event("change"));
  assert.deepEqual(changes, [false]);
  fillSettings(dialog, { version: "", onShortcuts: () => {} });
  assert.equal(dialog.querySelector("#settings-counts"), null);
});

test("Settings > About has Send feedback only when given; it closes Settings and opens Feedback", async () => {
  const { fillSettings } = await import("../src/settings.ts");
  const window = new Window();
  const dialog = window.document.createElement("dialog") as unknown as HTMLDialogElement;
  window.document.body.append(dialog as unknown as Node);
  let opened = 0;
  fillSettings(dialog, { version: "", onShortcuts: () => {}, onFeedback: () => opened++ });
  const send = dialog.querySelector<HTMLButtonElement>("[data-section=about] #settings-feedback");
  assert.ok(send);
  dialog.showModal();
  send.click();
  assert.equal(opened, 1);
  assert.equal(dialog.open, false);
});

test("counts the landing page fired before the listener existed are counted once each, after the visit", () => {
  const window = new Window({ url: "https://spindlelabs.app/" });
  const { f, calls } = recorder();
  (window as unknown as { fetch: typeof fetch }).fetch = f;
  (window as unknown as { spindleLanding: unknown }).spindleLanding = { counted: ["landing-shown", "landing-start", "landing-shown", "nope"] };
  startCounts(window as unknown as Window, SERVICE, () => undefined);
  assert.deepEqual(calls.map((c) => JSON.parse(String(c.init.body)).p_event), ["visit", "landing-shown", "landing-start"]);
  const other = new Window({ url: "https://spindlelabs.app/" });
  (other as unknown as { fetch: typeof fetch }).fetch = f;
  (other as unknown as { spindleLanding: unknown }).spindleLanding = { counted: "landing-shown" };
  startCounts(other as unknown as Window, SERVICE, () => "off");
  assert.equal(calls.length, 3, "nothing while off, and a non-array is ignored");
});

test("presence, hand-worked: one POST to count_presence per five-minute slot, with nothing in it but {}", () => {
  const { f, calls } = recorder();
  let now = 7 * PRESENCE_SLOT_MS + 1000; // a second into slot 7
  let visible = true;
  let allowed = true;
  const tick = makePresence(SERVICE, () => allowed, () => visible, () => now, f);
  assert.equal(tick(), true);
  now += PRESENCE_SLOT_MS - 1001; // the slot's last millisecond: still slot 7
  assert.equal(tick(), false);
  now += 1; // slot 8
  assert.equal(tick(), true);
  assert.equal(calls.length, 2);
  for (const c of calls) {
    assert.equal(c.url, "https://db.example/rest/v1/rpc/count_presence");
    assert.equal(c.init.method, "POST");
    assert.equal(c.init.body, "{}");
    assert.equal(c.init.credentials, "omit");
    assert.deepEqual(c.init.headers, { apikey: SERVICE.anonKey, "content-type": "application/json" });
  }
  // Hidden or not allowed: nothing, and the slot is still sent once it is visible and allowed again.
  now += PRESENCE_SLOT_MS;
  visible = false;
  assert.equal(tick(), false);
  visible = true;
  allowed = false;
  assert.equal(tick(), false);
  allowed = true;
  assert.equal(tick(), true);
  assert.equal(calls.length, 3);
});

test("presence, seeded: over 200 random ticks, exactly one send per slot that had a visible, allowed tick", () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const { f, calls } = recorder();
  let now = 0;
  let visible = true;
  let allowed = true;
  const tick = makePresence(SERVICE, () => allowed, () => visible, () => now, f);
  const model = new Set<number>();
  for (let i = 0; i < 200; i++) {
    now += Math.floor(rnd() * 4 * 60_000);
    visible = rnd() < 0.7;
    allowed = rnd() < 0.85;
    tick();
    if (visible && allowed) model.add(Math.floor(now / PRESENCE_SLOT_MS));
  }
  assert.equal(calls.length, model.size);
});

test("startPresence sends at once when visible and allowed; off in Settings, GPC or hidden, nothing", () => {
  for (const [setting, gpc, hidden, sends] of [[undefined, false, false, 1], ["off", false, false, 0], [undefined, true, false, 0], [undefined, false, true, 0]] as const) {
    const window = new Window({ url: "https://spindlelabs.app/" });
    const { f, calls } = recorder();
    (window as unknown as { fetch: typeof fetch }).fetch = f;
    if (gpc) Object.defineProperty(window.navigator, "globalPrivacyControl", { value: true });
    if (hidden) Object.defineProperty(window.document, "visibilityState", { value: "hidden" });
    startPresence(window as unknown as Window, SERVICE, () => setting);
    assert.equal(calls.filter((c) => c.url.endsWith("count_presence")).length, sends, `${setting} ${gpc} ${hidden}`);
    window.happyDOM.abort();
    window.close();
  }
});
