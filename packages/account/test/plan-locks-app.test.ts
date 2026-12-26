// The app side of the plan pass (apps/fission/src/plan-pass.ts): when paid extras lock, when they open, and when the
// service is asked. Passes are signed here with node:crypto.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { paidOpen, setPlanGate, showPlans } from "@fission/core";
import type { AccountState, AuthClient, PersonReply } from "../src/index.ts";
import { PASS_KEY, PASS_MAX_SECONDS, type PassKey } from "../src/pass.ts";
import { repoFile } from "./repo-file.ts";

const { ACCOUNT_SERVICE } = (await import(repoFile("apps/fission/accounts.config.mjs").href)) as { ACCOUNT_SERVICE: { passKeys: PassKey[] } };
const app = (await import(repoFile("apps/fission/src/plan-pass.ts").href)) as typeof import("../../../apps/fission/src/plan-pass.ts");

const ADA = "7f3c2a10-0000-4000-8000-000000000001";
const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = pair.publicKey.export({ format: "jwk" });
const KEYS: PassKey[] = [{ kid: "aaaaaaaaaaaaaaaa", x: jwk.x!, y: jwk.y! }];
const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function make(at = T0, plan = "pro"): string {
  const payload = `SP1.${b64(JSON.stringify({ kid: KEYS[0]!.kid, user: ADA, plan, iat: at / 1000, exp: at / 1000 + PASS_MAX_SECONDS }))}`;
  return `${payload}.${b64(sign("sha256", Buffer.from(payload), { key: pair.privateKey, dsaEncoding: "ieee-p1363" }))}`;
}
const PRO = (at = T0) => ({ kind: "ok", body: { pass: make(at), plan: "pro" } });
const NONE = { kind: "ok", body: { pass: null, plan: "free" } };
const OFFLINE = { kind: "failed", reason: "offline" };

function world(answer: unknown, locks = true) {
  const store = new Map<string, string>();
  const w = { store, now: T0, user: ADA as string | null, answer, asked: 0, shown: 0, held: Promise.resolve() };
  const client = {
    state: (): AccountState => (w.user ? { kind: "signed-in", user: { id: w.user, email: "", name: "" } } : { kind: "signed-out" }) as AccountState,
    asPersonFunction: async () => {
      w.asked++;
      const a = w.answer;
      await w.held;
      return a as PersonReply;
    },
  } as unknown as AuthClient;
  const l = app.planLocks({ client, locks, keys: KEYS, now: () => w.now, show: () => void w.shown++, store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) } });
  return Object.assign(w, { l });
}
afterEach(() => setPlanGate(null));

test("locks apply only with a plan on offer, keys to check a pass with, and neither ?all nor ?demo", () => {
  const no = { all: false };
  assert.equal(app.locksApply(true, KEYS, no), true);
  assert.equal(app.locksApply(false, KEYS, no), false, "nothing for sale");
  assert.equal(app.locksApply(true, [], no), false, "no keys");
  assert.equal(app.locksApply(true, KEYS, { all: true }), false);
  assert.equal(app.locksApply(true, KEYS, { all: false, demo: true }), false);
});

test("the keys this build ships, if any, are ones a browser can check with", async () => {
  assert.ok(Array.isArray(ACCOUNT_SERVICE.passKeys));
  for (const k of ACCOUNT_SERVICE.passKeys) {
    assert.match(k.kid, /^[0-9a-zA-Z_-]+$/);
    await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: k.x, y: k.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  }
});

test("where locks don't apply nothing locks and nobody is asked, but signing out still takes a kept pass", async () => {
  const w = world(PRO(), false);
  w.store.set(PASS_KEY, "x");
  await w.l.look();
  await w.l.planSeen(true);
  assert.equal(w.asked, 0);
  assert.equal(paidOpen(), true);
  w.l.forget();
  assert.equal(w.store.size, 0);
  assert.equal(paidOpen(), true);
});

test("signed out: locked, the service never asked, and the note's button opens the account window", async () => {
  const w = world(PRO());
  w.user = null;
  await w.l.look();
  assert.equal(paidOpen(), false);
  assert.equal(w.asked, 0);
  showPlans()!();
  assert.equal(w.shown, 1);
});

test("on Pro: open, asked once a day, open offline for 30 days and locked after; free: locked", async () => {
  const w = world(PRO());
  await w.l.look();
  assert.equal(paidOpen(), true);
  await w.l.look();
  assert.equal(w.asked, 1, "not again the same day");
  w.answer = OFFLINE;
  w.now = T0 + 27 * DAY;
  await w.l.look();
  assert.equal(w.asked, 2);
  assert.equal(paidOpen(), true, "0.9 of 30 days with no connection");
  w.now = T0 + 33 * DAY;
  await w.l.look();
  assert.equal(paidOpen(), false, "1.1");
  w.answer = PRO(T0 + 33 * DAY);
  await w.l.look();
  assert.equal(paidOpen(), true, "back online");
  const free = world(NONE);
  await free.l.look();
  assert.equal(paidOpen(), false);
});

test("just paid opens at once and just ended locks at once, without waiting for tomorrow; agreeing asks nobody", async () => {
  const w = world(NONE);
  await w.l.look();
  w.answer = PRO();
  await w.l.planSeen(false);
  assert.equal(w.asked, 1);
  await w.l.planSeen(true);
  assert.equal(w.asked, 2);
  assert.equal(paidOpen(), true);
  w.answer = NONE;
  await w.l.planSeen(false);
  assert.equal(paidOpen(), false);
});

test("signed out while the service was still answering stays locked, with nothing kept", async () => {
  const w = world(PRO());
  let go = () => {};
  w.held = new Promise<void>((r) => (go = r));
  const looking = w.l.look();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(w.asked, 1);
  w.l.forget();
  w.user = null;
  go();
  await looking;
  assert.equal(paidOpen(), false);
  assert.equal(w.store.size, 0);
});

test("500 seeded histories against a plain model: open exactly when signed in with a pass under 30 days old", async () => {
  let seed = 20261226;
  const pick = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), Math.floor((seed / 2147483648) * n));
  for (let k = 0; k < 500; k++) {
    const w = world(OFFLINE);
    let plan = pick(2) === 0;
    let online = true;
    // The model: when the last answer came, and when its pass was made (null: none).
    let asked: number | null = null;
    let made: number | null = null;
    for (let i = 0; i < 8; i++) {
      const what = pick(5);
      if (what === 0) plan = !plan;
      else if (what === 1) online = !online;
      else if (what === 2) w.now += (1 + pick(12)) * DAY;
      else if (what === 3) {
        w.l.forget();
        asked = made = null;
      }
      w.answer = !online ? OFFLINE : plan ? PRO(w.now) : NONE;
      await w.l.look();
      if (online && (asked === null || w.now - asked >= DAY)) [asked, made] = [w.now, plan ? w.now : null];
      assert.equal(paidOpen(), made !== null && w.now - made < 30 * DAY, `history ${k}, step ${i}`);
    }
  }
});
