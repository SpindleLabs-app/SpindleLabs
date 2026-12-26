// The plan pass function (supabase/functions/plan-pass/index.ts) against a fake Supabase. The signature is checked
// here with node:crypto, not with the app's own reader, so the two can't share a mistake. The database's rules are
// checked on a real PostgreSQL in supabase/test/test_plan_pass.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { repoFile } from "./repo-file.ts";

const { keyName, passEnds, PASS_PLANS, PASS_SECONDS, planPass } = (await import(repoFile("supabase/functions/plan-pass/index.ts").href)) as typeof import("../../../supabase/functions/plan-pass/index.ts");
const app = await import("../src/pass.ts");

const ADA = "11111111-1111-4111-8111-111111111111";
const NOW = 1_800_000_000_000; // 1,800,000,000 s
const DAY = 86_400;
type Kept = { kid: string; private_key: JsonWebKey; public_key: JsonWebKey };

function world() {
  const s = {
    plan: { plan: "pro", ends_at: null } as { plan: string; ends_at: string | null } | null,
    key: null as Kept | null,
    made: 0,
    down: new Set<string>(),
    auth: "up" as "up" | "down" | 500,
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const h = new Headers(init.headers);
    if (url.pathname === "/auth/v1/user") {
      assert.equal(h.get("apikey"), "anon");
      if (s.auth === "down") throw new TypeError("network");
      if (s.auth === 500) return json(500, {});
      return h.get("authorization") === "Bearer ada" ? json(200, { id: ADA }) : json(401, {});
    }
    assert.equal(h.get("authorization"), "Bearer service", "the database is asked as the server");
    const name = url.pathname.replace("/rest/v1/rpc/", "");
    if (s.down.has(name)) return json(500, {});
    const args = JSON.parse(String(init.body));
    if (name === "plan_for_pass") return json(200, args.p_user === ADA ? s.plan : null);
    if (name === "plan_pass_key") return json(200, s.key);
    if (name === "keep_plan_pass_key") {
      s.made++;
      s.key ??= { kid: args.p_kid, private_key: args.p_private, public_key: args.p_public };
      return json(200, s.key);
    }
    throw new Error(`unexpected ${name}`);
  }) as typeof fetch;
  const fresh = () => planPass({ env: { SUPABASE_URL: "https://db.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service" }, fetch: fetcher, now: () => NOW });
  let handle = fresh();
  const ask = async (token: string | null = "ada", origin = "https://spindlelabs.app") => {
    const res = await handle(new Request("https://db.test/functions/v1/plan-pass", { method: "POST", headers: { origin, ...(token ? { authorization: `Bearer ${token}` } : {}) } }));
    return { status: res.status, body: await res.json(), headers: res.headers };
  };
  const keys = async () => {
    const res = await handle(new Request("https://db.test/functions/v1/plan-pass/keys"));
    return { status: res.status, body: await res.json() };
  };
  return { s, ask, keys, restart: () => (handle = fresh()), handle: (r: Request) => handle(r), fresh };
}

/** The payload, once node's own crypto says the signature is right (r then s, as IEEE P1363 writes them). */
function opened(token: string, jwk: { x: string; y: string }): Record<string, unknown> {
  const [head, payload, sig] = token.split(".");
  assert.equal(head, "SP1");
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`SP1.${payload}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig!, "base64url")), "signature");
  return JSON.parse(Buffer.from(payload!, "base64url").toString("utf8"));
}

test("a Pro person's pass: signed by the public key given out, naming them and their plan, for 30 days", async () => {
  const w = world();
  const a = await w.ask();
  assert.equal(a.status, 200);
  const { keys } = (await w.keys()).body;
  assert.equal(keys.length, 1);
  // 30 days is 30 x 86,400 = 2,592,000 s, so 1,800,000,000 + 2,592,000 = 1,802,592,000.
  assert.deepEqual(opened(a.body.pass, keys[0]), { kid: keys[0].kid, user: ADA, plan: "pro", iat: 1_800_000_000, exp: 1_802_592_000 });
  assert.equal(keys[0].kid, createHash("sha256").update(`${keys[0].x}.${keys[0].y}`).digest("hex").slice(0, 16));
  assert.equal(await keyName(keys[0]), keys[0].kid);
  // And the app's own reader takes it.
  assert.equal((await app.readPass(a.body.pass, keys))?.exp, 1_802_592_000);
});

test("each plan by hand: Pro, founding and Team get a pass; free and Supporter, which unlock nothing, get none", async () => {
  const w = world();
  for (const [plan, has] of [["free", false], ["supporter", false], ["pro", true], ["founding", true], ["team", true], ["something-new", false]] as const) {
    w.s.plan = { plan, ends_at: null };
    const a = await w.ask();
    assert.equal(a.status, 200);
    assert.equal(a.body.plan, plan);
    assert.equal(typeof a.body.pass === "string", has, plan);
  }
  assert.deepEqual([...app.PASS_PLANS], PASS_PLANS);
  assert.equal(app.PASS_MAX_SECONDS, PASS_SECONDS);
});

test("a cancelled plan's pass never outlasts what was paid for", async () => {
  // Paid to 10 days on: the pass ends then. Paid to 40 days on: 30 days. Over already: no pass.
  const at = (days: number) => new Date(NOW + days * DAY * 1000).toISOString();
  assert.equal(passEnds(1_800_000_000, at(10)), 1_800_000_000 + 10 * DAY);
  assert.equal(passEnds(1_800_000_000, at(40)), 1_800_000_000 + 30 * DAY);
  for (const odd of [null, undefined, "", "soon", 5]) assert.equal(passEnds(1_800_000_000, odd), 1_800_000_000 + 30 * DAY);
  const w = world();
  w.s.plan = { plan: "pro", ends_at: at(10) };
  const { pass } = (await w.ask()).body;
  assert.equal(opened(pass, (await w.keys()).body.keys[0]).exp, 1_800_000_000 + 10 * DAY);
  for (const over of [at(0), at(-1)]) {
    w.s.plan = { plan: "pro", ends_at: over };
    assert.deepEqual((await w.ask()).body, { pass: null, plan: "pro" });
  }
});

test("nobody signed in gets nothing, and a sign-in that can't be checked is not called signed out", async () => {
  const w = world();
  assert.equal((await w.ask(null)).status, 401);
  assert.equal((await w.ask("someone else")).status, 401);
  assert.equal(w.s.made, 0, "no key made for them");
  for (const auth of ["down", 500] as const) {
    w.s.auth = auth;
    assert.equal((await w.ask()).status, 502);
  }
});

test("one key for ever: made once, kept over a restart, and two first requests at once sign with the same one", async () => {
  const w = world();
  const other = w.fresh();
  const post = () => new Request("https://db.test/functions/v1/plan-pass", { method: "POST", headers: { authorization: "Bearer ada" } });
  const [a, b] = await Promise.all([w.handle(post()), other(post())]).then((rs) => Promise.all(rs.map((r) => r.json())));
  assert.equal(w.s.made, 2, "both made one: the race this test is about");
  const { keys } = (await w.keys()).body;
  opened(a.pass, keys[0]);
  opened(b.pass, keys[0]);
  w.restart();
  opened((await w.ask()).body.pass, keys[0]);
  assert.equal(w.s.made, 2);
});

test("a database that can't be reached makes no second key and gives no pass", async () => {
  for (const name of ["plan_pass_key", "keep_plan_pass_key", "plan_for_pass"]) {
    const w = world();
    w.s.down.add(name);
    assert.equal((await w.ask()).status, 502, name);
    assert.equal(w.s.made, 0, name);
  }
  const w = world();
  w.s.plan = null; // an account with no plan row
  assert.equal((await w.ask()).status, 502);
});

test("the private half never leaves: not in a pass, not in the keys", async () => {
  const w = world();
  const pass = (await w.ask()).body.pass as string;
  const d = w.s.key!.private_key.d!;
  assert.ok(d.length > 40);
  assert.ok(!Buffer.from(pass.split(".")[1]!, "base64url").toString().includes(d));
  const said = await w.keys();
  assert.deepEqual(Object.keys(said.body.keys[0]).sort(), ["kid", "x", "y"]);
  assert.ok(!JSON.stringify(said.body).includes(d));
});

test("only the app's own pages may read an answer, and other routes and methods are refused", async () => {
  const w = world();
  assert.equal((await w.ask()).headers.get("access-control-allow-origin"), "https://spindlelabs.app");
  assert.equal((await w.ask("ada", "https://evil.example")).headers.get("access-control-allow-origin"), null);
  assert.equal((await w.handle(new Request("https://db.test/functions/v1/plan-pass", { method: "OPTIONS" }))).status, 204);
  for (const [path, method] of [["plan-pass", "GET"], ["plan-pass/keys", "POST"], ["plan-pass/other", "POST"]]) {
    assert.equal((await w.handle(new Request(`https://db.test/functions/v1/${path}`, { method }))).status, 404, `${method} ${path}`);
  }
});
