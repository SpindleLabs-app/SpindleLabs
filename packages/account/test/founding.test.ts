// The founding licence in the billing function (supabase/functions/billing/index.ts), against a fake Stripe and a
// plain model of the database's rules (checked for real on PostgreSQL in supabase/test/test_founding.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { repoFile } from "./repo-file.ts";

const { billing, foundingState, FOUNDING_PAGE_S } = (await import(repoFile("supabase/functions/billing/index.ts").href)) as typeof import("../../../supabase/functions/billing/index.ts");

const ADA = "11111111-1111-4111-8111-111111111111";
const BO = "22222222-2222-4222-8222-222222222222";
const WHSEC = "whsec_test_secret";
const T0 = 1_800_000_000;

type Session = { id: string; customer: string; mode: string; status: string; payment_status: string; payment_intent?: string; expires_at: number; livemode?: boolean; url: string; line_items: { data: { price: { id: string } }[] }; form: Record<string, string> };
type Sub = { id: string; customer: string; status: string; current_period_end: number; cancel_at_period_end: boolean; items: { data: { price: { id: string } }[] } };
type Pay = { id: string; customer: string | null; status: string; livemode?: boolean; amount_received: number; currency: string; created: number; latest_charge: { refunded: boolean; amount_refunded: number; disputed: boolean } };

function world(places = 100, envOver: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = {
    STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PRICE_MONTHLY: "price_M", STRIPE_PRICE_YEARLY: "price_Y", STRIPE_PRICE_SUPPORTER: "price_S",
    STRIPE_PRICE_FOUNDING: "price_F, price_F_old", SUPABASE_URL: "https://db.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service", ...envOver,
  };
  const s = {
    now: T0, places, open: true,
    sessions: new Map<string, Session>(), subs: new Map<string, Sub>(), pays: new Map<string, Pay>(), disputes: new Map<string, string>(),
    customers: new Map<string, string>([[ADA, "cus_A"], [BO, "cus_B"]]),
    plans: new Map<string, string>([[ADA, "free"], [BO, "free"]]),
    licences: new Map<string, { user: string; state: string; amount: number }>(),
    holds: new Map<string, { session: string | null; until: number }>(),
    /** Requests that fail: "METHOD path" beginnings. */
    down: [] as string[], logs: [] as string[], calls: [] as string[],
    /** Runs just before a founding payment is written. */
    beforeWrite: null as null | (() => void),
  };
  let n = 0;
  const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
  const founder = (u: string) => [...s.licences.values()].some((l) => l.user === u && l.state === "paid");
  const taken = () => [...s.licences.values()].filter((l) => l.state !== "refunded").length + s.holds.size;
  const byCustomer = (c: unknown) => [...s.customers].find(([, v]) => v === c)?.[0];
  const rpcs: Record<string, (a: Record<string, any>) => unknown> = {
    billing_customer: (a) => s.customers.get(a.p_user) ?? null,
    is_founder: (a) => founder(a.p_user),
    lapsed_customers: () => [],
    library_files_of: () => [],
    forget_billing: (a) => void s.customers.delete(a.p_user),
    delete_my_account: () => undefined,
    founding_hold_of: (a) => s.holds.get(a.p_user)?.session ?? null,
    founding_payment_known: (a) => s.licences.has(a.p_payment),
    stale_founding_holds: () => [...s.holds.values()].filter((h) => h.session && h.until < s.now).map((h) => h.session),
    hold_founding_place: (a) => {
      if (founder(a.p_user)) return { status: "already-founder" };
      if (!s.open) return { status: "closed" };
      const mine = s.holds.get(a.p_user);
      if (mine) return mine.session ? { status: "mine", session: mine.session } : { status: "busy" };
      if (taken() >= s.places) return { status: "sold-out" };
      s.holds.set(a.p_user, { session: null, until: 0 });
      return { status: "held" };
    },
    name_founding_hold: (a) => {
      const h = s.holds.get(a.p_user);
      if (!h || h.session) return false;
      s.holds.set(a.p_user, { session: a.p_session, until: Date.parse(a.p_until) / 1000 });
      return true;
    },
    drop_founding_hold: (a) => {
      for (const [u, h] of s.holds) if (a.p_session === null ? u === a.p_user && h.session === null : h.session === a.p_session) s.holds.delete(u);
      return null;
    },
    set_founding_from_stripe: (a) => {
      s.beforeWrite?.();
      const user = s.licences.get(a.p_payment)?.user ?? byCustomer(a.p_customer);
      for (const [u, h] of s.holds) if (h.session === a.p_session) s.holds.delete(u);
      if (!user) return false;
      s.licences.set(a.p_payment, { user, state: a.p_state, amount: a.p_amount });
      const plan = s.plans.get(user);
      if (founder(user)) { if (plan === "free" || plan === "supporter") s.plans.set(user, "founding"); }
      else if (plan === "founding") s.plans.set(user, "free");
      return true;
    },
    set_paid_plan_from_stripe: (a) => {
      const user = byCustomer(a.p_customer);
      if (!user) return false;
      const paid = ["active", "trialing", "past_due"].includes(a.p_status);
      s.plans.set(user, paid && a.p_plan === "pro" ? "pro" : founder(user) ? "founding" : paid ? a.p_plan : "free");
      return true;
    },
  };
  const fakeFetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    const path = url.pathname.replace("/rest/v1/rpc/", "").replace("/v1/", "");
    const call = `${method} ${path}`;
    s.calls.push(call);
    if (s.down.some((d) => call.startsWith(d))) return json(500, {});
    if (url.host === "db.test") {
      if (url.pathname === "/auth/v1/user") {
        const id = { "Bearer ada": ADA, "Bearer bo": BO }[new Headers(init.headers).get("authorization") ?? ""];
        return id ? json(200, { id, email: "x@example.com" }) : json(401, {});
      }
      const f = rpcs[path];
      assert.ok(f, `unknown database function ${path}`);
      return json(200, f(JSON.parse(String(init.body))) ?? null);
    }
    const form = Object.fromEntries(new URLSearchParams(String(init.body ?? "")));
    // Stripe closes a page by itself when its time comes.
    for (const x of s.sessions.values()) if (x.status === "open" && x.expires_at <= s.now) x.status = "expired";
    const [what, id, act] = path.replace("checkout/sessions", "sessions").split("/");
    if (what === "customers" && method === "DELETE") return json(200, { deleted: true });
    if (what === "sessions" && method === "POST" && !id) {
      // As Stripe has it: no sooner than 30 minutes from now.
      if (form.expires_at && Number(form.expires_at) < s.now + 1800) return json(400, {});
      const x: Session = { id: `cs_test_${++n}`, customer: form.customer!, mode: form.mode!, status: "open", payment_status: "unpaid", expires_at: Number(form.expires_at ?? s.now + 86400), url: `https://checkout.stripe.com/c/pay/${n}`, line_items: { data: [{ price: { id: form["line_items[0][price]"]! } }] }, form };
      s.sessions.set(x.id, x);
      return json(200, x);
    }
    if (what === "sessions" && !id) return json(200, { data: [...s.sessions.values()].filter((x) => x.customer === url.searchParams.get("customer") && x.status === url.searchParams.get("status")) });
    if (what === "sessions") {
      const x = s.sessions.get(id!);
      if (!x) return json(404, {});
      if (act === "expire") {
        if (x.status !== "open") return json(400, {});
        x.status = "expired";
      }
      const { line_items, ...rest } = x;
      return json(200, url.searchParams.get("expand[]") === "line_items" ? { ...rest, line_items } : rest);
    }
    if (what === "subscriptions" && !id) return json(200, { data: [...s.subs.values()].filter((x) => x.customer === url.searchParams.get("customer")) });
    if (what === "subscriptions") {
      const x = s.subs.get(id!);
      if (!x) return json(404, {});
      if (method === "POST") x.cancel_at_period_end = form.cancel_at_period_end === "true";
      return json(200, x);
    }
    if (what === "payment_intents") return s.pays.has(id!) ? json(200, s.pays.get(id!)) : json(404, {});
    if (what === "disputes") return json(200, { data: s.disputes.has(url.searchParams.get("payment_intent")!) ? [{ status: s.disputes.get(url.searchParams.get("payment_intent")!) }] : [] });
    return json(404, {});
  };
  const handle = billing({ env, fetch: fakeFetch as typeof fetch, now: () => s.now * 1000, log: (l) => s.logs.push(l) });
  const post = (route: string, raw: string, headers: Record<string, string>) => handle(new Request(`https://db.test/functions/v1/billing/${route}`, { method: "POST", headers, body: raw }));
  const checkout = async (plan: string, who = "ada") => {
    const r = await post("checkout", JSON.stringify({ plan, returnTo: "https://spindlelabs.app/" }), { authorization: `Bearer ${who}` });
    return { status: r.status, body: await r.json() };
  };
  const buy = (who = "ada") => checkout("founding", who);
  const event = async (type: string, object: unknown, livemode = false) => {
    const raw = JSON.stringify({ type, livemode, data: { object } });
    const r = await post("webhook", raw, { "stripe-signature": `t=${s.now},v1=${createHmac("sha256", WHSEC).update(`${s.now}.${raw}`).digest("hex")}` });
    return r.status;
  };
  /** The card is charged on the page (no webhook yet). */
  const pays = (x: Session): Pay => {
    assert.equal(x.status, "open", "only an open page can be paid");
    const p: Pay = { id: `pi_${x.id}`, customer: x.customer, status: "succeeded", amount_received: 100, currency: "usd", created: s.now, latest_charge: { refunded: false, amount_refunded: 0, disputed: false } };
    Object.assign(x, { status: "complete", payment_status: "paid", payment_intent: p.id });
    s.pays.set(p.id, p);
    return p;
  };
  const last = () => [...s.sessions.values()].at(-1)!;
  const bought = async (who = "ada") => {
    assert.equal((await buy(who)).status, 200);
    const x = last();
    const p = pays(x);
    assert.equal(await event("checkout.session.completed", { id: x.id, mode: "payment" }), 200);
    return { x, p };
  };
  const sub = (customer = "cus_A", price = "price_M", over: Partial<Sub> = {}) => {
    const x: Sub = { id: `sub_${++n}`, customer, status: "active", current_period_end: T0 + 86400 * 20, cancel_at_period_end: false, items: { data: [{ price: { id: price } }] }, ...over };
    s.subs.set(x.id, x);
    return x;
  };
  return { s, checkout, buy, event, pays, last, bought, sub, post };
}

test("buying: one card payment at the first price, a page of 31 minutes with a place held, then the licence", async () => {
  const w = world();
  assert.deepEqual(await w.buy(), { status: 200, body: { url: "https://checkout.stripe.com/c/pay/1" } });
  const f = w.last().form;
  assert.equal(f.mode, "payment");
  assert.equal(f["line_items[0][price]"], "price_F");
  assert.equal(f["payment_method_types[0]"], "card");
  assert.equal(f.success_url, "https://spindlelabs.app/?checkout=founding");
  assert.equal(Number(f.expires_at), T0 + FOUNDING_PAGE_S);
  assert.ok(FOUNDING_PAGE_S > 1800, "Stripe takes nothing shorter than 30 minutes");
  assert.deepEqual(w.s.holds.get(ADA), { session: "cs_test_1", until: T0 + FOUNDING_PAGE_S });
  assert.equal(w.s.plans.get(ADA), "free", "nothing before the money");
  w.pays(w.last());
  assert.equal(await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" }), 200);
  assert.equal(w.s.plans.get(ADA), "founding");
  assert.equal(w.s.holds.size, 0);
  assert.deepEqual([...w.s.licences], [["pi_cs_test_1", { user: ADA, state: "paid", amount: 100 }]]);
  assert.deepEqual(await w.buy(), { status: 409, body: { error: "already-founder" } });
});

test("with no founding price set nothing is sold and nothing new is asked of Stripe or the database", async () => {
  const w = world(100, { STRIPE_PRICE_FOUNDING: undefined });
  assert.deepEqual(await w.buy(), { status: 503, body: { error: "not-set-up" } });
  assert.equal((await w.checkout("monthly")).status, 200);
  await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" });
  await w.event("charge.refunded", { id: "ch_1", payment_intent: "pi_1" });
  assert.deepEqual(w.s.calls.filter((c) => /found|disputes|payment_intents|GET checkout/.test(c)), []);
});

test("someone paying monthly, yearly or as a supporter: that stops at the end of its paid time, before the licence is written", async () => {
  for (const [price, before, after] of [["price_M", "pro", "pro"], ["price_Y", "pro", "pro"], ["price_S", "supporter", "founding"]] as const) {
    const w = world();
    const x = w.sub("cus_A", price);
    w.s.plans.set(ADA, before);
    await w.bought();
    assert.equal(x.cancel_at_period_end, true, price);
    assert.equal(x.status, "active", "what was paid for is kept to its end");
    assert.equal(w.s.plans.get(ADA), after);
    const stop = w.s.calls.indexOf(`POST subscriptions/${x.id}`);
    assert.ok(stop >= 0 && stop < w.s.calls.indexOf("POST set_founding_from_stripe"));
    x.status = "canceled";
    await w.event("customer.subscription.deleted", { id: x.id });
    assert.equal(w.s.plans.get(ADA), "founding", `${price}: the licence carries on`);
  }
});

test("a subscription that can't be stopped now is tried again, never left renewing", async () => {
  const w = world();
  const x = w.sub();
  await w.buy();
  w.pays(w.last());
  w.s.down = ["POST subscriptions"];
  assert.equal(await w.event("checkout.session.completed", { id: w.last().id, mode: "payment" }), 500);
  assert.equal(w.s.licences.size, 0);
  assert.equal(w.s.holds.size, 1, "the place is still theirs");
  w.s.down = [];
  assert.equal(await w.event("checkout.session.completed", { id: w.last().id, mode: "payment" }), 200);
  assert.equal(x.cancel_at_period_end, true);
  assert.equal(w.s.licences.size, 1);
  assert.ok(![...w.s.subs.values()].some((q) => q.status === "canceled"));
});

test("a full refund ends it, part of one doesn't, and a refund that failed gives it back", async () => {
  const w = world();
  const { p } = await w.bought();
  const say = (type: string) => w.event(type, { id: "ch_1", payment_intent: p.id });
  p.latest_charge.amount_refunded = 99;
  await say("charge.refunded");
  assert.equal(w.s.plans.get(ADA), "founding");
  p.latest_charge = { refunded: true, amount_refunded: 100, disputed: false };
  await say("charge.refunded");
  assert.equal(w.s.plans.get(ADA), "free");
  // The payment's own event, late or sent twice, reads the truth and gives nothing back.
  await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" });
  assert.equal(w.s.plans.get(ADA), "free");
  p.latest_charge.refunded = false;
  await say("charge.refund.updated");
  assert.equal(w.s.plans.get(ADA), "founding");
});

test("refunded while still paying for something else: that is their plan again", async () => {
  const w = world();
  w.sub("cus_A", "price_S");
  const { p } = await w.bought();
  assert.equal(w.s.plans.get(ADA), "founding");
  p.latest_charge.refunded = true;
  await w.event("charge.refunded", { id: "ch_1", payment_intent: p.id });
  assert.equal(w.s.plans.get(ADA), "supporter");
});

test("a dispute takes it away until it is won", async () => {
  const w = world();
  const { p } = await w.bought();
  for (const [status, type, plan] of [["warning_needs_response", "created", "founding"], ["needs_response", "created", "free"], ["under_review", "updated", "free"], ["won", "closed", "founding"], ["lost", "closed", "free"]] as const) {
    w.s.disputes.set(p.id, status);
    p.latest_charge.disputed = true; // Stripe never takes this back
    await w.event(`charge.dispute.${type}`, { id: "dp_1", payment_intent: p.id });
    assert.equal(w.s.plans.get(ADA), plan, status);
  }
});

test("the state of a payment, by hand", () => {
  const d = (...words: string[]) => words.map((status) => ({ status }));
  assert.equal(foundingState({ refunded: false }, []), "paid");
  assert.equal(foundingState({ refunded: true }, d("won")), "refunded");
  assert.equal(foundingState(null, []), "paid");
  assert.equal(foundingState({}, d("won", "needs_response")), "disputed");
  assert.equal(foundingState({}, d("lost", "won")), "refunded");
  assert.equal(foundingState({}, d("warning_closed", "prevented")), "paid");
  assert.equal(foundingState({}, d("a-new-word")), "disputed", "a word not known yet waits for a person");
});

test("a refund landing between reading and writing still wins", async () => {
  const w = world();
  await w.buy();
  const p = w.pays(w.last());
  w.s.beforeWrite = () => (p.latest_charge.refunded = true);
  await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" });
  assert.equal(w.s.licences.get(p.id)?.state, "refunded");
  assert.equal(w.s.plans.get(ADA), "free");
});

test("the last place: two people at once, one page", async () => {
  const w = world(1);
  const got = await Promise.all([w.buy("ada"), w.buy("bo")]);
  assert.deepEqual(got.map((g) => g.status).sort(), [200, 409]);
  assert.deepEqual(got.find((g) => g.status === 409)!.body, { error: "sold-out" });
  assert.equal(w.s.sessions.size, 1);
});

test("a page left to run out gives its place back only once Stripe says so, and one paid in its last second keeps it", async () => {
  const w = world(1);
  await w.buy("ada");
  w.s.now += FOUNDING_PAGE_S - 1;
  assert.equal((await w.buy("bo")).status, 409, "still open");
  w.s.now += 2;
  assert.equal((await w.buy("bo")).status, 200, "expired: Bo gets it, with no word from Stripe needed");
  const v = world(1);
  await v.buy("ada");
  v.s.now += FOUNDING_PAGE_S - 1;
  v.pays(v.last());
  v.s.now += 2; // paid, and its event not yet heard
  assert.deepEqual(await v.buy("bo"), { status: 409, body: { error: "sold-out" } });
  assert.equal(v.s.plans.get(ADA), "founding", "asking found the payment");
  assert.equal((await v.s.licences.size), 1);
});

test("while Stripe can't be asked, an old page keeps its place", async () => {
  const w = world(1);
  await w.buy("ada");
  w.s.now += FOUNDING_PAGE_S + 60;
  w.s.down = ["GET checkout/sessions/cs_test_1"];
  assert.equal((await w.buy("bo")).status, 409);
  assert.equal(w.s.holds.size, 1);
});

test("a page Stripe still has open keeps its place, whatever this server's clock says", async () => {
  const w = world(1);
  await w.buy("ada");
  w.s.holds.get(ADA)!.until = T0 - 60;
  assert.deepEqual(await w.buy("bo"), { status: 409, body: { error: "sold-out" } });
  assert.equal(w.s.holds.size, 1);
});

test("a live payment behind a test page gives nothing in test mode", async () => {
  const w = world();
  await w.buy();
  w.pays(w.last()).livemode = true;
  await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" });
  assert.equal(w.s.licences.size, 0);
});

test("Stripe's own word that a page expired frees its place", async () => {
  const w = world(1);
  await w.buy("ada");
  w.last().status = "expired";
  assert.equal(await w.event("checkout.session.expired", { id: "cs_test_1", mode: "payment" }), 200);
  assert.equal((await w.buy("bo")).status, 200);
});

test("the same person again: the first page is closed, so only the second can be paid", async () => {
  const w = world(1);
  await w.buy();
  assert.equal((await w.buy()).status, 200);
  assert.deepEqual([...w.s.sessions.values()].map((x) => x.status), ["expired", "open"]);
  assert.equal(w.s.holds.get(ADA)?.session, "cs_test_2");
  // Paid on the first page while a second is asked for: they own it, and get no second page.
  w.pays(w.last());
  assert.deepEqual(await w.buy(), { status: 409, body: { error: "already-founder" } });
});

test("never a licence and a new subscription together", async () => {
  const w = world();
  await w.buy();
  assert.equal((await w.checkout("monthly")).status, 200);
  assert.equal(w.s.sessions.get("cs_test_1")!.status, "expired", "the licence's page is closed first");
  assert.equal(w.s.holds.size, 0);
  assert.equal((await w.buy()).status, 200);
  assert.equal(w.s.sessions.get("cs_test_2")!.status, "expired", "and the subscription's");
  w.pays(w.last());
  for (const plan of ["monthly", "yearly", "supporter"]) assert.deepEqual(await w.checkout(plan), { status: 409, body: { error: "already-founder" } }, plan);
});

test("a page that can't be closed means no new one", async () => {
  const w = world();
  await w.buy();
  w.s.down = ["POST checkout/sessions/cs_test_1/expire"];
  for (const plan of ["founding", "monthly"]) assert.equal((await w.checkout(plan)).status, 502, plan);
  assert.equal(w.s.sessions.size, 1);
});

test("no page from Stripe gives the place back; a page whose place can't be written down is closed, never handed over", async () => {
  const w = world(1);
  w.s.down = ["POST checkout/sessions"];
  assert.equal((await w.buy()).status, 502);
  assert.equal(w.s.holds.size, 0);
  w.s.down = ["POST name_founding_hold"];
  assert.equal((await w.buy()).status, 502);
  assert.equal(w.last().status, "expired");
});

test("closed, busy: said plainly, no page", async () => {
  const w = world();
  w.s.open = false;
  assert.deepEqual(await w.buy(), { status: 409, body: { error: "closed" } });
  w.s.open = true;
  w.s.holds.set(ADA, { session: null, until: 0 });
  assert.deepEqual(await w.buy(), { status: 409, body: { error: "busy" } });
  assert.equal(w.s.sessions.size, 0);
});

test("a page at an older founding price still gives the licence; any other price gives nothing and is logged", async () => {
  for (const [price, plan, logs] of [["price_F_old", "founding", 0], ["price_X", "free", 1]] as const) {
    const w = world();
    await w.buy();
    w.last().line_items.data[0]!.price.id = price;
    w.pays(w.last());
    assert.equal(await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" }), 200);
    assert.equal(w.s.plans.get(ADA), plan, price);
    assert.equal(w.s.logs.length, logs);
    assert.equal(w.s.holds.size, 0);
  }
});

test("finished but not paid gives nothing; a live payment gives nothing in test mode", async () => {
  const w = world();
  await w.buy();
  Object.assign(w.last(), { status: "complete", payment_status: "unpaid", payment_intent: "pi_1" });
  assert.equal(await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" }), 200);
  assert.equal(w.s.licences.size, 0);
  assert.equal(w.s.holds.size, 1, "the money may still come: the place is kept");
  w.pays(Object.assign(w.last(), { status: "open", livemode: true }));
  await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" });
  assert.equal(w.s.licences.size, 0);
  assert.equal(w.s.plans.get(ADA), "free");
});

test("other people's payments: a refund of something else changes nothing", async () => {
  const w = world();
  assert.equal(await w.event("charge.refunded", { id: "ch_9", payment_intent: "pi_other" }), 200);
  assert.ok(!w.s.calls.some((c) => c.includes("payment_intents")), "not even looked up");
});

test("Stripe or the database down: the webhook asks to be sent again", async () => {
  for (const down of ["GET checkout/sessions/", "GET payment_intents", "GET disputes", "GET subscriptions", "POST set_founding_from_stripe"]) {
    const w = world();
    await w.buy();
    w.pays(w.last());
    w.s.down = [down];
    assert.equal(await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" }), 500, down);
    w.s.down = [];
    assert.equal(await w.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" }), 200);
    assert.equal(w.s.plans.get(ADA), "founding", down);
  }
  const w = world();
  const { p } = await w.bought();
  p.latest_charge.refunded = true;
  w.s.down = ["POST founding_payment_known"];
  assert.equal(await w.event("charge.refunded", { payment_intent: p.id }), 500);
});

test("paid for an account deleted meanwhile: logged for a refund by hand; deleting closes the open page first", async () => {
  const w = world();
  await w.buy();
  const page = w.last();
  assert.equal((await w.post("delete-account", "{}", { authorization: "Bearer ada" })).status, 200);
  assert.equal(page.status, "expired");
  const v = world();
  await v.buy();
  const p = v.pays(v.last());
  v.s.customers.delete(ADA);
  assert.equal(await v.event("checkout.session.completed", { id: "cs_test_1", mode: "payment" }), 200);
  assert.match(v.s.logs.join(), new RegExp(`${p.id} belongs to no account`));
});

// The app's side: what the browser reads about the offer.

const { accountData } = await import("../src/data.ts");
const reading = (reply: unknown) => {
  const asked: string[] = [];
  const client = { asPerson: async (method: string, path: string) => (asked.push(`${method} ${path}`), reply), state: () => ({ kind: "signed-out" }) };
  return { asked, data: accountData(client as unknown as Parameters<typeof accountData>[0], { getItem: () => null, setItem: () => {}, removeItem: () => {} }) };
};

test("the offer as the app reads it; a service without it sells nothing; anything odd is refused", async () => {
  const good = { open: true, left: 3, price: "US$1 once", yours: false };
  const r = reading({ kind: "ok", body: good });
  assert.deepEqual(await r.data.foundingOffer(), { kind: "ok", value: good });
  assert.deepEqual(r.asked, ["POST rpc/founding_offer_now"]);
  // None left is an answer, not a malformed one: the last of them was just sold.
  const sold = { ...good, open: false, left: 0 };
  assert.deepEqual(await reading({ kind: "ok", body: sold }).data.foundingOffer(), { kind: "ok", value: sold });
  assert.deepEqual(await reading({ kind: "failed", reason: "rejected" }).data.foundingOffer(), { kind: "ok", value: { open: false, left: 0, price: "", yours: false } });
  assert.deepEqual(await reading({ kind: "failed", reason: "offline" }).data.foundingOffer(), { kind: "failed", reason: "offline" });
  for (const bad of [null, undefined, [], { ...good, open: "yes" }, { ...good, left: -1 }, { ...good, left: 1.5 }, { ...good, price: 49 }, { ...good, yours: null }])
    assert.deepEqual(await reading({ kind: "ok", body: bad }).data.foundingOffer(), { kind: "failed", reason: "malformed" }, JSON.stringify(bad));
  assert.deepEqual(await reading({ kind: "ok", body: [{ plan: "founding", renews_at: null, cancels_at_period_end: false }] }).data.plan(), { kind: "ok", value: { plan: "founding", renewsAt: null, cancels: false } });
});
