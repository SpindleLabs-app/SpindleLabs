// The plan pass kept in the browser (src/pass.ts). Passes are signed here with node:crypto, not with the function's code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import type { AccountState, AuthClient, PersonReply } from "../src/index.ts";
import { PASS_KEY, PASS_MAX_SECONDS, PASS_RENEW_MS, planPass, readPass, type PassKey } from "../src/pass.ts";

const ADA = "7f3c2a10-0000-4000-8000-000000000001";
const BO = "7f3c2a10-0000-4000-8000-000000000002";
const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = pair.publicKey.export({ format: "jwk" });
const KEYS: PassKey[] = [{ kid: "aaaaaaaaaaaaaaaa", x: jwk.x!, y: jwk.y! }];

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function make(over: Record<string, unknown> = {}, by = pair.privateKey, head = "SP1"): string {
  const payload = `${head}.${b64(JSON.stringify({ kid: KEYS[0]!.kid, user: ADA, plan: "pro", iat: T0 / 1000, exp: T0 / 1000 + PASS_MAX_SECONDS, ...over }))}`;
  return `${payload}.${b64(sign("sha256", Buffer.from(payload), { key: by, dsaEncoding: "ieee-p1363" }))}`;
}

function world() {
  const store = new Map<string, string>();
  const w = {
    store,
    now: T0,
    user: ADA as string | null,
    answer: { kind: "ok", body: { pass: make(), plan: "pro" } } as unknown,
    asked: 0,
    during: null as (() => void) | null,
  };
  const client = {
    state: (): AccountState => (w.user ? ({ kind: "signed-in", user: { id: w.user, email: "", name: "" } } as AccountState) : ({ kind: "signed-out" } as AccountState)),
    asPersonFunction: async (path: string) => {
      assert.equal(path, "plan-pass");
      w.asked++;
      w.during?.();
      return w.answer as PersonReply;
    },
  } as unknown as AuthClient;
  const pass = planPass({ client, now: () => w.now, keys: KEYS, store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) } });
  return Object.assign(w, { pass });
}

test("a good pass is read, and every way of spoiling one is refused", async () => {
  assert.deepEqual(await readPass(make(), KEYS), { kid: KEYS[0]!.kid, user: ADA, plan: "pro", iat: 1_800_000_000, exp: 1_802_592_000 });
  const [h, p, s] = make().split(".") as [string, string, string];
  const swapped = b64(Buffer.from(p, "base64url").toString().replace('"pro"', '"team"'));
  const bad: Record<string, unknown> = {
    "not text": 5,
    nothing: null,
    empty: "",
    "a changed plan": `${h}.${swapped}.${s}`,
    "signed by someone else": make({}, other.privateKey),
    "an unknown key": make({ kid: "bbbbbbbbbbbbbbbb" }),
    "another heading": make({}, pair.privateKey, "SP2"),
    "a heading changed after": `SP2.${p}.${s}`,
    "a part missing": `${h}.${p}`,
    "a part too many": `${h}.${p}.${s}.x`,
    "a short signature": `${h}.${p}.${s.slice(0, -4)}`,
    "not base64url": `${h}.${p}.${s.slice(0, -1)}=`,
    "a plan that unlocks nothing": make({ plan: "free" }),
    "no user": make({ user: null }),
    "half a second": make({ iat: 1_800_000_000.5 }),
    "over before it began": make({ exp: 1_800_000_000 }),
    "a second over 30 days": make({ exp: 1_800_000_000 + PASS_MAX_SECONDS + 1 }),
    "far too long": make({ note: "x".repeat(3000) }),
  };
  for (const [why, token] of Object.entries(bad)) assert.equal(await readPass(token, KEYS), null, why);
  assert.equal(await readPass(make(), []), null, "no keys known");
  assert.equal(await readPass(make(), [{ ...KEYS[0]!, x: "AAAA" }]), null, "a key that isn't one");
});

test("30 days offline: good at 0.9 and to the last moment, over at 30 days and 1.1", async () => {
  const w = world();
  assert.equal(await w.pass.renew(), true);
  w.answer = { kind: "failed", reason: "offline" };
  for (const [days, good] of [[0, true], [27, true], [30, false], [33, false]] as const) {
    const fresh = world();
    fresh.store.set(PASS_KEY, w.store.get(PASS_KEY)!);
    fresh.now = T0 + days * DAY;
    assert.equal((await fresh.pass.current()) !== null, good, `${days} days`);
  }
  w.now = T0 + 30 * DAY - 1;
  assert.notEqual(await w.pass.current(), null);
  w.now = T0 + 30 * DAY;
  assert.equal(await w.pass.current(), null);
});

test("putting the clock back doesn't bring a finished pass back; a renewal does", async () => {
  const w = world();
  await w.pass.renew();
  w.now = T0 + 31 * DAY;
  assert.equal(await w.pass.current(), null);
  w.now = T0 + DAY;
  assert.equal(await w.pass.current(), null, "the clock was put back");
  // A clock once wrongly set to 2099 does no lasting harm: the service's own time starts the count again.
  w.answer = { kind: "ok", body: { pass: make({ iat: T0 / 1000 + 86_400, exp: T0 / 1000 + 86_400 + PASS_MAX_SECONDS }) } };
  assert.equal(await w.pass.renew(), true);
  assert.notEqual(await w.pass.current(), null);
  // Renewed while the clock itself is wrong, then the clock is put right: still good.
  const x = world();
  x.now = T0 + 100 * DAY;
  await x.pass.renew();
  x.now = T0;
  assert.notEqual(await x.pass.current(), null);
});

test("asked once a day: never asked, a day old, or a clock gone back", async () => {
  const w = world();
  assert.equal(w.pass.due(), true, "never asked");
  await w.pass.renew();
  for (const [ms, due] of [[0, false], [0.9 * PASS_RENEW_MS, false], [PASS_RENEW_MS - 1, false], [PASS_RENEW_MS, true], [1.1 * PASS_RENEW_MS, true], [-1, true]] as const) {
    w.now = T0 + ms;
    assert.equal(w.pass.due(), due, `${ms} ms`);
  }
  w.user = null;
  assert.equal(w.pass.due(), false, "nobody signed in");
});

test("the service saying there is no pass ends it at once and is remembered; any failure leaves it alone", async () => {
  const w = world();
  await w.pass.renew();
  for (const answer of [
    { kind: "failed", reason: "offline" },
    { kind: "failed", reason: "unavailable" },
    { kind: "signed-out" },
    { kind: "ok", body: null },
    { kind: "ok", body: {} },
    { kind: "ok", body: { pass: "nonsense" } },
    { kind: "ok", body: { pass: make({ user: BO }) } },
    { kind: "ok", body: { pass: make({}, other.privateKey) } },
  ]) {
    w.answer = answer;
    assert.equal(await w.pass.renew(), false, JSON.stringify(answer).slice(0, 60));
    assert.notEqual(await w.pass.current(), null);
  }
  w.answer = { kind: "ok", body: { pass: null, plan: "free" } };
  assert.equal(await w.pass.renew(), true);
  assert.equal(await w.pass.current(), null);
  assert.equal(w.pass.due(), false, "not asked again until tomorrow");
});

test("a pass is one person's: signed out, or someone else in this browser, has none", async () => {
  const w = world();
  await w.pass.renew();
  w.user = BO;
  assert.equal(await w.pass.current(), null);
  assert.equal(w.pass.due(), true);
  w.user = null;
  assert.equal(await w.pass.current(), null);
  assert.equal(await w.pass.renew(), false);
  assert.equal(w.asked, 1, "nothing is sent signed out");
  // Bo relabelling Ada's kept pass as his own: the pass itself names Ada.
  w.user = BO;
  w.store.set(PASS_KEY, w.store.get(PASS_KEY)!.replace(`"user":"${ADA}"`, `"user":"${BO}"`));
  assert.equal(await w.pass.current(), null);
  w.user = ADA;
  w.pass.forget();
  assert.equal(w.store.size, 0);
});

test("someone signing out or in while the service answers never gets the answer meant for the other", async () => {
  const w = world();
  w.during = () => (w.user = BO);
  assert.equal(await w.pass.renew(), false);
  assert.equal(w.store.size, 0);
  // Nor "no pass": Ada's answer landing after Bo signed in must not wipe what Bo has kept.
  w.user = ADA;
  w.answer = { kind: "ok", body: { pass: null, plan: "free" } };
  assert.equal(await w.pass.renew(), false);
  assert.equal(w.store.size, 0);
});

test("a renewal landing while a pass is being checked is the one that counts", async () => {
  const w = world();
  await w.pass.renew();
  const checking = w.pass.current();
  w.store.set(PASS_KEY, JSON.stringify({ user: ADA, pass: null, asked: T0, seen: T0 }));
  assert.equal(await checking, null);
});

test("damaged or blocked storage is no pass, never a throw", async () => {
  const w = world();
  for (const text of ["", "null", "{", "5", "[]", '{"user":5}', JSON.stringify({ user: ADA, pass: 5, asked: 1, seen: 1 }), JSON.stringify({ user: ADA, pass: make(), asked: "1", seen: 1 })]) {
    w.store.set(PASS_KEY, text);
    assert.equal(await w.pass.current(), null, text.slice(0, 40));
    assert.equal(w.pass.due(), true);
  }
  const blocked = () => {
    throw new Error("blocked");
  };
  const client = { state: () => ({ kind: "signed-in", user: { id: ADA } }), asPersonFunction: async () => ({ kind: "ok", body: { pass: make() } }) } as unknown as AuthClient;
  const pass = planPass({ client, now: () => T0, keys: KEYS, store: { getItem: blocked, setItem: blocked, removeItem: blocked } });
  assert.equal(await pass.renew(), true);
  assert.equal(await pass.current(), null);
  pass.forget();
});
