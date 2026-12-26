// SpindleLabs' billing function (a Supabase Edge Function, Deno): the only code
// that talks to Stripe. One file with no imports, so it can be pasted into the
// Supabase dashboard's editor as it is. Deploy it with "Verify JWT" OFF: Stripe's
// webhook carries no Supabase token, so every route checks who is calling itself.
//
//   POST /billing/checkout        signed in: a Stripe Checkout page for Pro (monthly or yearly)
//                                 or Supporter (A$5 a month, unlocks nothing: a badge and thanks),
//                                 or the founding licence (paid once; Pro without the hosted AI, for good)
//   POST /billing/portal          signed in: Stripe's page to change or cancel Pro or Supporter
//   POST /billing/delete-account  signed in: deletes the Stripe customer (ending any
//                                 subscription at once), the person's library files, then the account
//   POST /billing/webhook         Stripe only (signed): keeps public.plans in step with Stripe
//
// TEST MODE ONLY until the lawyer's review and the hosting move: a live secret key
// or a live event is refused unless ALLOW_LIVE is "yes".
//
// Secrets (Supabase dashboard > Edge Functions > Secrets; never in the code or the chat):
//   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTHLY, STRIPE_PRICE_YEARLY,
//   STRIPE_PRICE_SUPPORTER (unset: Supporter answers not-set-up), STRIPE_PRICES_PRO_EXTRA
//   (optional: more Pro price ids, comma separated; a price on no list gives no plan), STRIPE_PRICE_FOUNDING (unset:
//   the founding licence answers not-set-up and nothing here asks about it; a comma list sells the first and still
//   honours the others. Once one is sold, stop the sale in the database's founding_offer, never by unsetting this,
//   or refunds would go unheard; its webhook events are listed at foundingEvent below). Supabase itself provides SUPABASE_URL, SUPABASE_ANON_KEY
//   and SUPABASE_SERVICE_ROLE_KEY.
// Tested in node by packages/account/test/billing.test.ts against a fake Stripe and Supabase.

export type Env = Record<string, string | undefined>;
export type Deps = { env: Env; fetch: typeof fetch; now: () => number; log?: (line: string) => void };

/** The addresses the app is served from; a checkout returns only to one of these. */
export const APP_ORIGINS = ["https://spindlelabs.app", "https://www.spindlelabs.app", "https://spindlelabs-app.github.io"];
/** Stripe's API version these requests are written for (subscriptions carry current_period_end). */
export const STRIPE_VERSION = "2024-06-20";
/** How old a webhook's signed time may be, in seconds (Stripe's own default). */
export const SIGNATURE_TOLERANCE_S = 300;
/** The longest webhook body read (Stripe's events are a few KB). */
export const MAX_EVENT_BYTES = 1024 * 1024;
/** Stripe's subscription statuses that keep a paid plan, Pro or Supporter (the database maps them the same way). */
export const PRO_STATUSES = ["active", "trialing", "past_due"];

/** How long Stripe's page for a founding licence stays open, in seconds. Stripe takes 30 minutes at the least; one more for clocks that disagree. */
export const FOUNDING_PAGE_S = 31 * 60;

/** The paid plans a subscription can be. */
export type PaidPlan = "pro" | "supporter";

/** The price ids that pay for each plan: Pro's monthly and yearly (and STRIPE_PRICES_PRO_EXTRA, a comma list, for
 *  Pro prices someone still pays after a price change), and Supporter's. */
export type Prices = { pro: string[]; supporter: string | undefined };
export function pricesOf(env: Env): Prices {
  const pro = [env.STRIPE_PRICE_MONTHLY, env.STRIPE_PRICE_YEARLY, ...(env.STRIPE_PRICES_PRO_EXTRA ?? "").split(",")].map((p) => (p ?? "").trim()).filter(Boolean);
  return { pro, supporter: env.STRIPE_PRICE_SUPPORTER?.trim() || undefined };
}

/**
 * Which plan a Stripe subscription pays for, read from its prices: Supporter when one of its items is the Supporter
 * price, Pro when one is a known Pro price, and null for anything else (security hunt 2026-12-11: every price that
 * wasn't Supporter's used to count as Pro, so a new Supporter price, an unset secret or any other product on the
 * account would have given Pro). A null plan never grants anything.
 */
export function planOf(sub: unknown, prices: Prices): PaidPlan | null {
  const items = (sub as { items?: { data?: unknown } } | null)?.items?.data;
  if (!Array.isArray(items)) return null;
  const ids = items.map((i: { price?: { id?: unknown } } | null) => i?.price?.id).filter((id): id is string => typeof id === "string" && id !== "");
  if (prices.supporter && ids.includes(prices.supporter)) return "supporter";
  if (ids.some((id) => prices.pro.includes(id))) return "pro";
  return null;
}

/** The one-time prices that buy the founding licence: the first is the one sold. */
export function foundingPrices(env: Env): string[] {
  return (env.STRIPE_PRICE_FOUNDING ?? "").split(",").map((p) => p.trim()).filter(Boolean);
}

/** What a founding payment is worth now: paid keeps the licence, disputed and refunded don't. */
export type FoundingState = "paid" | "disputed" | "refunded";

/**
 * The state of a payment from its charge and its disputes, as Stripe has them. Only a full refund ends the licence: part
 * of the money given back is a kindness, not an ending. A charge says "disputed" for ever, so the disputes themselves
 * are read: lost is money gone, won or a bank's mere question (warning_...) is not, anything else is still being decided.
 */
export function foundingState(charge: unknown, disputes: unknown[]): FoundingState {
  if ((charge as { refunded?: unknown } | null)?.refunded === true) return "refunded";
  const words = disputes.map((d) => String((d as { status?: unknown } | null)?.status));
  if (words.includes("lost")) return "refunded";
  return words.some((w) => w !== "won" && w !== "prevented" && !w.startsWith("warning_")) ? "disputed" : "paid";
}

/** The events about a founding payment after it was made: refunded, a refund that failed, disputed, and the dispute's end. */
export function foundingEvent(type: unknown): boolean {
  return type === "charge.refunded" || type === "charge.refund.updated" || type === "charge.dispute.created" || type === "charge.dispute.updated" || type === "charge.dispute.closed";
}

const enc = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Equal strings, compared in time that doesn't depend on where they differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Stripe's v1 signature: HMAC-SHA256 of "<t>.<body>" with the endpoint's secret, as hex. */
export async function stripeSignature(secret: string, t: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${body}`)));
}

/** Whether a Stripe-Signature header signs `body` with `secret`, made within the tolerance of `nowS`. */
export async function signatureOk(header: string | null, body: string, secret: string, nowS: number): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k, v]) => k === "v1" && typeof v === "string").map(([, v]) => v as string);
  if (!t || !/^\d{1,12}$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(nowS - Number(t)) > SIGNATURE_TOLERANCE_S) return false;
  const want = await stripeSignature(secret, t, body);
  return sigs.some((s) => sameText(s, want));
}

/** A return address that is one of the app's own pages, or the app's home page. */
export function returnAddress(asked: unknown, allowed: readonly string[]): string {
  if (typeof asked === "string") {
    try {
      const u = new URL(asked);
      if (allowed.includes(u.origin) && !u.username && !u.password) return u.origin + u.pathname;
    } catch {
      // not an address: the home page
    }
  }
  return `${allowed[0]}/`;
}

export function billing(deps: Deps) {
  const { env } = deps;
  const origins = [...APP_ORIGINS, ...(env.EXTRA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
  const liveAllowed = env.ALLOW_LIVE === "yes";
  const prices = pricesOf(env);
  const founding = foundingPrices(env);

  function cors(req: Request): Record<string, string> {
    const o = req.headers.get("origin");
    return o && origins.includes(o)
      ? { "access-control-allow-origin": o, "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS", vary: "origin" }
      : {};
  }
  const reply = (req: Request, status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors(req), "content-type": "application/json" } });

  /** A Stripe API request, form-encoded; null on any failure. */
  async function stripe(method: "GET" | "POST" | "DELETE", path: string, form?: Record<string, string>): Promise<Record<string, unknown> | null> {
    try {
      const res = await deps.fetch(`https://api.stripe.com/v1/${path}`, {
        method,
        headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "stripe-version": STRIPE_VERSION, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
        body: form ? new URLSearchParams(form).toString() : undefined,
      });
      if (!res.ok) return null;
      const body = await res.json();
      return typeof body === "object" && body !== null ? body : null;
    } catch {
      return null;
    }
  }

  /** A database function run as the server (service_role); undefined on failure. */
  async function rpc(name: string, args: Record<string, unknown>, bearer = env.SUPABASE_SERVICE_ROLE_KEY, key = env.SUPABASE_SERVICE_ROLE_KEY): Promise<unknown> {
    try {
      const res = await deps.fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: key ?? "", authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        body: JSON.stringify(args),
      });
      if (!res.ok) return undefined;
      const text = await res.text();
      return text === "" ? null : JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  /** The signed-in person making the request, checked with Supabase's sign-in service. */
  async function person(req: Request): Promise<{ id: string; email: string; token: string } | null> {
    const m = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "");
    if (!m) return null;
    try {
      const res = await deps.fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY ?? "", authorization: `Bearer ${m[1]}` } });
      if (!res.ok) return null;
      const u = await res.json();
      return typeof u?.id === "string" && /^[0-9a-f-]{36}$/.test(u.id) ? { id: u.id, email: typeof u.email === "string" ? u.email : "", token: m[1] } : null;
    } catch {
      return null;
    }
  }

  /** The person's Stripe customer, made and linked the first time. */
  async function customerFor(who: { id: string; email: string }): Promise<string | null> {
    const known = await rpc("billing_customer", { p_user: who.id });
    if (typeof known === "string") return known;
    if (known === undefined) return null;
    const made = await stripe("POST", "customers", { email: who.email, "metadata[user_id]": who.id });
    if (typeof made?.id !== "string") return null;
    const kept = await rpc("link_stripe_customer", { p_user: who.id, p_customer: made.id });
    // Two checkouts at once each made a customer and the other's was linked: this one is deleted at Stripe, so no
    // customer carrying the person's email is left there with no account pointing at it (deleting the account
    // deletes only the linked one).
    if (typeof kept === "string" && kept !== made.id) await stripe("DELETE", `customers/${encodeURIComponent(made.id)}`);
    return typeof kept === "string" ? kept : null;
  }

  /** Closes every payment page this customer still has open, so an old tab can't pay for a second thing. False: ask again later. */
  async function closePages(customer: string): Promise<boolean> {
    const open = await stripe("GET", `checkout/sessions?customer=${encodeURIComponent(customer)}&status=open&limit=100`);
    if (!Array.isArray(open?.data)) return false;
    for (const s of open.data as { id?: unknown }[]) {
      if (typeof s?.id !== "string") return false;
      const path = `checkout/sessions/${encodeURIComponent(s.id)}`;
      if (await stripe("POST", `${path}/expire`)) continue;
      // Not expired: paid or ended in the meantime is as good (its webhook says which); still open is not.
      const now = await stripe("GET", path);
      if (!now || now.status === "open") return false;
    }
    return true;
  }

  /** What a founding payment is worth, read from Stripe; null when it can't be read, "unpaid" when no money arrived. */
  async function readPayment(id: string): Promise<null | "unpaid" | { customer: string | null; amount: number; currency: string; state: FoundingState; at: string }> {
    const pay = await stripe("GET", `payment_intents/${encodeURIComponent(id)}?expand[]=latest_charge`);
    if (!pay) return null;
    if (pay.status !== "succeeded" || (pay.livemode === true && !liveAllowed)) return "unpaid";
    const disputes = await stripe("GET", `disputes?payment_intent=${encodeURIComponent(id)}&limit=100`);
    if (!Array.isArray(disputes?.data) || typeof pay.amount_received !== "number" || typeof pay.currency !== "string" || typeof pay.created !== "number") return null;
    return { customer: typeof pay.customer === "string" ? pay.customer : null, amount: pay.amount_received, currency: pay.currency, state: foundingState(pay.latest_charge, disputes.data), at: new Date(pay.created * 1000).toISOString() };
  }

  /**
   * Writes a founding payment as Stripe has it, reading it again after each write until the two agree (as syncCustomer
   * does: a refund and the payment's own late event can be handled at the same moment). False: ask again later.
   */
  async function recordPayment(id: string, session: string | null): Promise<boolean> {
    let written = "";
    for (let turn = 0; turn < 5; turn++) {
      const pay = await readPayment(id);
      if (pay === null) return false;
      if (pay === "unpaid") return true;
      const args = { p_customer: pay.customer, p_session: session, p_payment: id, p_amount: pay.amount, p_currency: pay.currency, p_state: pay.state, p_paid_at: pay.at };
      const now = JSON.stringify(args);
      if (now === written) {
        // No licence any more: whatever subscription they still pay for is their plan again.
        return pay.state === "paid" || pay.customer === null || (await syncCustomer(pay.customer, null)) !== false;
      }
      const known = await rpc("set_founding_from_stripe", args);
      if (typeof known !== "boolean") return false;
      if (!known) {
        if (pay.state === "paid") deps.log?.(`billing: founding payment ${id} belongs to no account; refund it by hand`);
        return true;
      }
      written = now;
    }
    return false;
  }

  /**
   * How a founding payment page ended, asked of Stripe: "done" (paid and written down, or over and its place given up),
   * "open" (still being paid) or "retry". A subscription they already pay is set to stop at the end of its paid time
   * before the licence is written, so a failure here is tried again and never leaves them paying twice.
   */
  async function settlePage(id: string): Promise<"done" | "open" | "retry"> {
    const s = await stripe("GET", `checkout/sessions/${encodeURIComponent(id)}?expand[]=line_items`);
    if (!s) return "retry";
    if (s.status === "open") return "open";
    const giveUp = async () => ((await rpc("drop_founding_hold", { p_user: null, p_session: id })) === undefined ? "retry" : "done");
    if (s.status !== "complete") return giveUp();
    if (s.livemode === true && !liveAllowed) return "done";
    if (s.payment_status !== "paid") return "open";
    const items = (s.line_items as { data?: { price?: { id?: unknown } }[] } | undefined)?.data ?? [];
    if (s.mode !== "payment" || typeof s.payment_intent !== "string" || !items.some((i) => founding.includes(String(i?.price?.id)))) {
      deps.log?.(`billing: checkout ${id} was paid for something that isn't the founding licence; no plan given`);
      return giveUp();
    }
    const pay = await readPayment(s.payment_intent);
    if (pay === null) return "retry";
    if (pay !== "unpaid" && pay.state === "paid" && pay.customer !== null && !(await stopRenewals(pay.customer))) return "retry";
    return (await recordPayment(s.payment_intent, id)) ? "done" : "retry";
  }

  /** Every subscription this customer pays for runs to the end of its paid time and stops. */
  async function stopRenewals(customer: string): Promise<boolean> {
    const all = await stripe("GET", `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=100`);
    if (!Array.isArray(all?.data)) return false;
    for (const s of all.data as Sub[])
      if (PRO_STATUSES.includes(s?.status) && s.cancel_at_period_end !== true && !(await stripe("POST", `subscriptions/${encodeURIComponent(s.id)}`, { cancel_at_period_end: "true" }))) return false;
    return true;
  }

  /** Pages past their time whose end was never heard, settled. */
  async function settleOldPages(): Promise<void> {
    const old = await rpc("stale_founding_holds", { p_limit: 5 });
    if (Array.isArray(old)) for (const id of old) if (typeof id === "string") await settlePage(id);
  }

  /** Stripe's page to buy the founding licence, with a place held for as long as the page is open. */
  async function foundingCheckout(req: Request, who: { id: string }, customer: string, back: string): Promise<Response> {
    let status = "";
    let settled = false;
    for (let turn = 0; turn < 4; turn++) {
      const got = (await rpc("hold_founding_place", { p_user: who.id })) as { status?: unknown; session?: unknown } | undefined | null;
      if (typeof got?.status !== "string") return reply(req, 502, { error: "unavailable" });
      status = got.status;
      // Their own earlier page was closed above: settle it (it may just have been paid), then ask again.
      if (status === "mine" && typeof got.session === "string" && (await settlePage(got.session)) === "done") continue;
      if (status !== "sold-out" || settled) break;
      // Every place is gone or held: the held ones whose time is up are asked about, once.
      settled = true;
      await settleOldPages();
    }
    if (status === "mine") return reply(req, 502, { error: "unavailable" });
    if (status !== "held") return reply(req, 409, { error: status });
    const until = Math.floor(deps.now() / 1000) + FOUNDING_PAGE_S;
    const session = await stripe("POST", "checkout/sessions", {
      mode: "payment",
      customer,
      client_reference_id: who.id,
      "line_items[0][price]": founding[0],
      "line_items[0][quantity]": "1",
      // Cards only (Apple Pay and Google Pay are cards): a payment that takes days to arrive could outlive its place.
      "payment_method_types[0]": "card",
      "payment_intent_data[metadata][user_id]": who.id,
      expires_at: String(until),
      success_url: `${back}?checkout=founding`,
      cancel_url: `${back}?checkout=cancelled`,
    });
    if (typeof session?.id !== "string" || typeof session.url !== "string" || !session.url.startsWith("https://checkout.stripe.com/")) {
      await rpc("drop_founding_hold", { p_user: who.id, p_session: null });
      return reply(req, 502, { error: "unavailable" });
    }
    // The page is handed over only once its place is written down against it.
    if ((await rpc("name_founding_hold", { p_user: who.id, p_session: session.id, p_until: new Date(until * 1000).toISOString() })) !== true) {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(session.id)}/expire`);
      return reply(req, 502, { error: "unavailable" });
    }
    return reply(req, 200, { url: session.url });
  }

  async function checkout(req: Request): Promise<Response> {
    const who = await person(req);
    if (!who) return reply(req, 401, { error: "signed-out" });
    const body = await req.json().catch(() => ({}));
    if (body?.plan === "founding") {
      if (founding.length === 0) return reply(req, 503, { error: "not-set-up" });
      const customer = await customerFor(who);
      if (!customer || !(await closePages(customer))) return reply(req, 502, { error: "unavailable" });
      return await foundingCheckout(req, who, customer, returnAddress(body.returnTo, origins));
    }
    const yearly = body?.plan === "yearly";
    const supporter = body?.plan === "supporter";
    if (body?.plan !== "monthly" && !yearly && !supporter) return reply(req, 400, { error: "plan" });
    const want: PaidPlan = supporter ? "supporter" : "pro";
    const price = supporter ? env.STRIPE_PRICE_SUPPORTER : yearly ? env.STRIPE_PRICE_YEARLY : env.STRIPE_PRICE_MONTHLY;
    if (!price) return reply(req, 503, { error: "not-set-up" });
    const customer = await customerFor(who);
    if (!customer) return reply(req, 502, { error: "unavailable" });
    // Never a second subscription, Pro or Supporter: someone already paying manages it in the portal instead. (Stripe
    // also refuses two live subscriptions in different currencies for one customer, and Supporter is A$, Pro US$.)
    const current = await stripe("GET", `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=100`);
    if (!Array.isArray(current?.data)) return reply(req, 502, { error: "unavailable" });
    const subs: { status?: unknown }[] = current.data;
    const paying = subs.find((s) => typeof s?.status === "string" && PRO_STATUSES.includes(s.status));
    if (paying) return reply(req, 409, { error: planOf(paying, prices) === "supporter" ? "already-supporter" : "already-pro" });
    if (founding.length > 0) {
      // Someone who owns the founding licence, or is paying for it in another tab, isn't sold a subscription as well.
      if (!(await closePages(customer))) return reply(req, 502, { error: "unavailable" });
      const page = await rpc("founding_hold_of", { p_user: who.id });
      if (page === undefined || (typeof page === "string" && (await settlePage(page)) !== "done")) return reply(req, 502, { error: "unavailable" });
      const owns = await rpc("is_founder", { p_user: who.id });
      if (typeof owns !== "boolean") return reply(req, 502, { error: "unavailable" });
      if (owns) return reply(req, 409, { error: "already-founder" });
    }
    const back = returnAddress(body?.returnTo, origins);
    // The flat price, for everyone: Pro has no discount for a first year or for staying (Ben 2026-12-25).
    const form: Record<string, string> = {
      mode: "subscription",
      customer,
      client_reference_id: who.id,
      "line_items[0][price]": price,
      "line_items[0][quantity]": "1",
      "subscription_data[metadata][user_id]": who.id,
      "subscription_data[metadata][plan]": want,
      success_url: `${back}?checkout=done`,
      cancel_url: `${back}?checkout=cancelled`,
    };
    const session = await stripe("POST", "checkout/sessions", form);
    return typeof session?.url === "string" && session.url.startsWith("https://checkout.stripe.com/")
      ? reply(req, 200, { url: session.url })
      : reply(req, 502, { error: "unavailable" });
  }

  async function portal(req: Request): Promise<Response> {
    const who = await person(req);
    if (!who) return reply(req, 401, { error: "signed-out" });
    const customer = await rpc("billing_customer", { p_user: who.id });
    if (customer === undefined) return reply(req, 502, { error: "unavailable" });
    if (typeof customer !== "string") return reply(req, 404, { error: "no-payments" });
    const body = await req.json().catch(() => ({}));
    const session = await stripe("POST", "billing_portal/sessions", { customer, return_url: returnAddress(body?.returnTo, origins) });
    return typeof session?.url === "string" && session.url.startsWith("https://billing.stripe.com/")
      ? reply(req, 200, { url: session.url })
      : reply(req, 502, { error: "unavailable" });
  }

  async function deleteAccount(req: Request): Promise<Response> {
    const who = await person(req);
    if (!who) return reply(req, 401, { error: "signed-out" });
    const customer = await rpc("billing_customer", { p_user: who.id });
    if (customer === undefined) return reply(req, 502, { error: "unavailable" });
    if (typeof customer === "string") {
      // A payment page left open in another tab is closed first, so nothing is paid for an account that is going.
      if (founding.length > 0 && !(await closePages(customer))) return reply(req, 502, { error: "unavailable" });
      // Deleting the customer at Stripe cancels every subscription at once, so nothing is charged after the account goes.
      // A customer Stripe already deleted answers 404, which is just as good.
      const gone = await deps.fetch(`https://api.stripe.com/v1/customers/${encodeURIComponent(customer)}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "stripe-version": STRIPE_VERSION },
      }).then((r) => r.ok || r.status === 404, () => false);
      if (!gone) return reply(req, 502, { error: "unavailable" });
      if ((await rpc("forget_billing", { p_user: who.id })) === undefined) return reply(req, 502, { error: "unavailable" });
    }
    // The person's files in the library bucket go next, through Storage (security hunt 2026-12-11: files have no
    // foreign key to the account, so they stayed, and the space limits started again for the next account). The
    // database refuses the deletion while any is left.
    const files = await rpc("library_files_of", { p_user: who.id });
    if (!Array.isArray(files) || !files.every((f) => typeof f === "string")) return reply(req, 502, { error: "unavailable" });
    for (let i = 0; i < files.length; i += 1000) {
      const gone = await deps.fetch(`${env.SUPABASE_URL}/storage/v1/object/library`, {
        method: "DELETE",
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY ?? "", authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ prefixes: files.slice(i, i + 1000) }),
      }).then((r) => r.ok, () => false);
      if (!gone) return reply(req, 502, { error: "unavailable" });
    }
    // The database's own deletion, as the person (the same rule as deleting without payments).
    const done = await rpc("delete_my_account", {}, who.token, env.SUPABASE_ANON_KEY);
    return done === undefined ? reply(req, 502, { error: "unavailable" }) : reply(req, 200, { deleted: true });
  }

  type Sub = { id: string; status: string; current_period_end?: unknown; cancel_at_period_end?: unknown; livemode?: unknown };

  /**
   * Sets `customer`'s plan from all of their subscriptions as Stripe has them now, not from one alone: a customer with
   * one that keeps a paid plan keeps it (the one ending last), whatever a dead one's late event says (an abandoned
   * first try expiring a day after a second checkout was paid). Which plan, Pro or Supporter, comes from that
   * subscription's price, never from metadata a dashboard edit could change. `about` is the subscription asked about.
   *
   * After writing, Stripe is read again, until what was written is what Stripe says: two events handled at the same
   * moment can write in either order, and whichever writes last then sees the truth after its own write.
   * "none": no account has this customer. False: ask again later.
   */
  async function syncCustomer(customer: string, about: Sub | null): Promise<boolean | "none"> {
    let written = "";
    for (let turn = 0; turn < 5; turn++) {
      const all = await stripe("GET", `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=100`);
      if (!Array.isArray(all?.data)) return false;
      const subs = (all.data as Sub[]).filter((s) => typeof s?.id === "string" && typeof s.status === "string");
      const paid = subs
        .filter((s) => PRO_STATUSES.includes(s.status) && (s.livemode !== true || liveAllowed) && planOf(s, prices) !== null)
        .sort((a, b) => (typeof b.current_period_end === "number" ? b.current_period_end : 0) - (typeof a.current_period_end === "number" ? a.current_period_end : 0));
      const best: Sub | null = paid[0] ?? subs.find((s) => s.id === about?.id) ?? about ?? subs[0] ?? null;
      const end = typeof best?.current_period_end === "number" ? new Date(best.current_period_end * 1000).toISOString() : null;
      const plan = best && planOf(best, prices);
      if (best && plan === null && PRO_STATUSES.includes(best.status)) {
        // A paid subscription to a price that is neither Pro's nor Supporter's: never a plan. Logged for Ben to look at.
        deps.log?.(`billing: subscription ${best.id} has no known price; no plan given`);
        return true;
      }
      // Not paid: the plan goes to free whatever it was for ("pro" only fills the argument).
      const args = { p_customer: customer, p_subscription: best?.id ?? null, p_status: best?.status ?? "canceled", p_renews_at: end, p_cancels: best?.cancel_at_period_end === true, p_plan: plan ?? "pro" };
      const now = JSON.stringify(args);
      if (now === written) return true;
      const known = await rpc("set_paid_plan_from_stripe", args);
      if (known === undefined) return false;
      if (known === false) return "none";
      written = now;
    }
    return false; // changing under us every time: Stripe sends the event again
  }

  /** Reads the event's subscription back from Stripe (never trusting its copy, which may be stale), then its customer's plan. */
  async function sync(subscriptionId: string): Promise<boolean> {
    const sub = await stripe("GET", `subscriptions/${encodeURIComponent(subscriptionId)}`);
    if (!sub || typeof sub.id !== "string" || typeof sub.customer !== "string" || typeof sub.status !== "string") return false;
    if (sub.livemode === true && !liveAllowed) return true; // never acted on while in test mode
    const done = await syncCustomer(sub.customer, sub as Sub);
    if (done !== "none") return done;
    // A subscription whose person no longer has an account: end it so it is never charged again.
    return PRO_STATUSES.includes(sub.status) ? (await stripe("DELETE", `subscriptions/${encodeURIComponent(sub.id)}`)) !== null : true;
  }

  /** A few paid plans long past their renewal date, whose event never came, looked up again. Never changes an answer. */
  async function lookAgain(): Promise<void> {
    if (founding.length > 0) await settleOldPages();
    const customers = await rpc("lapsed_customers", { p_limit: 3 });
    if (!Array.isArray(customers)) return;
    for (const c of customers) if (typeof c === "string") await syncCustomer(c, null);
  }

  /** The request's text, reading no further than MAX_EVENT_BYTES; null past it. */
  async function eventText(req: Request): Promise<string | null> {
    if (!req.body) return "";
    const reader = req.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_EVENT_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
    const whole = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
      whole.set(p, at);
      at += p.length;
    }
    return new TextDecoder().decode(whole);
  }

  async function webhook(req: Request): Promise<Response> {
    if (!req.headers.get("stripe-signature")) return reply(req, 400, { error: "signature" });
    const raw = await eventText(req);
    if (raw === null) return reply(req, 413, { error: "too-big" });
    if (!(await signatureOk(req.headers.get("stripe-signature"), raw, env.STRIPE_WEBHOOK_SECRET ?? "", Math.floor(deps.now() / 1000)))) return reply(req, 400, { error: "signature" });
    let event: { type?: unknown; livemode?: unknown; data?: { object?: Record<string, unknown> } };
    try {
      event = JSON.parse(raw);
    } catch {
      return reply(req, 400, { error: "body" });
    }
    if (event.livemode === true && !liveAllowed) return reply(req, 200, { ignored: "live" });
    const obj = event.data?.object ?? {};
    if (founding.length > 0) {
      let done: boolean | null = null;
      if (typeof obj.id === "string" && obj.mode === "payment" && (event.type === "checkout.session.completed" || event.type === "checkout.session.expired")) {
        done = (await settlePage(obj.id)) !== "retry";
      } else if (foundingEvent(event.type) && typeof obj.payment_intent === "string") {
        // Only payments already written down as the licence's; one refunded before that is read as refunded when it is.
        const known = await rpc("founding_payment_known", { p_payment: obj.payment_intent });
        done = known === false || (known === true && (await recordPayment(obj.payment_intent, null)));
      }
      if (done !== null) {
        if (!done) return reply(req, 500, { error: "retry" });
        await lookAgain();
        return reply(req, 200, { ok: true });
      }
    }
    let subId: unknown;
    if (event.type === "checkout.session.completed") subId = obj.subscription;
    else if (typeof event.type === "string" && event.type.startsWith("customer.subscription.")) subId = obj.id;
    else return reply(req, 200, { ignored: event.type });
    if (typeof subId !== "string" || !subId.startsWith("sub_")) return reply(req, 200, { ignored: "no subscription" });
    // A failure answers 500 so Stripe tries again later.
    if (!(await sync(subId))) return reply(req, 500, { error: "retry" });
    await lookAgain();
    return reply(req, 200, { ok: true });
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (req.method !== "POST") return reply(req, 405, { error: "method" });
    const key = env.STRIPE_SECRET_KEY ?? "";
    if (!key) return reply(req, 503, { error: "not-set-up" });
    if (!/^(sk|rk)_test_/.test(key) && !liveAllowed) return reply(req, 503, { error: "test-mode-only" });
    const route = new URL(req.url).pathname.split("/").filter(Boolean).pop();
    try {
      if (route === "checkout") return await checkout(req);
      if (route === "portal") return await portal(req);
      if (route === "delete-account") return await deleteAccount(req);
      if (route === "webhook") return await webhook(req);
    } catch {
      return reply(req, 500, { error: "retry" });
    }
    return reply(req, 404, { error: "route" });
  };
}

// In Supabase (Deno) only: serve. Node's tests import billing() without starting anything.
const deno = (globalThis as { Deno?: { serve(h: (r: Request) => Promise<Response>): void; env: { toObject(): Env } } }).Deno;
if (deno) deno.serve(billing({ env: deno.env.toObject(), fetch: (i, o) => fetch(i, o), now: () => Date.now(), log: (line) => console.log(line) }));
