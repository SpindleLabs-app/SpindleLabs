// SpindleLabs' plan pass function (a Supabase Edge Function, Deno): signs a short note saying which plan the
// signed-in person has, so the app still knows it with no connection. One file with no imports, so it can be pasted
// into the Supabase dashboard's editor as it is. Deploy it with "Verify JWT" OFF: it checks who is calling itself.
//
//   POST /plan-pass        signed in: { pass, plan }. `pass` is null for a plan with nothing to unlock.
//   GET  /plan-pass/keys   anyone: the public key passes are checked with (nothing secret).
//
// It needs no secret of its own: the signing key is made here the first time and kept in the database, where only
// the server reads it (supabase/migrations/20261226100000_plan_pass.sql). Supabase provides SUPABASE_URL,
// SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
//
// A pass is "SP1.<payload>.<signature>": the payload is JSON in base64url ({ kid, user, plan, iat, exp }, times in
// whole seconds), the signature ECDSA P-256 with SHA-256 (r then s, 64 bytes) over "SP1.<payload>", in base64url.
// Tested in node by packages/account/test/plan-pass-function.test.ts against a fake Supabase.

export type Env = Record<string, string | undefined>;
export type Deps = { env: Env; fetch: typeof fetch; now: () => number };

/** The addresses the app is served from. */
export const APP_ORIGINS = ["https://spindlelabs.app", "https://www.spindlelabs.app", "https://spindlelabs-app.github.io"];
/** The plans a pass is made for. The others (free, supporter) unlock nothing. */
export const PASS_PLANS = ["pro", "founding", "team"];
/** How long a pass lasts with no connection, in seconds: 30 days. */
export const PASS_SECONDS = 30 * 24 * 60 * 60;

const P256 = { name: "ECDSA", namedCurve: "P-256" };
const enc = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The name of a public key: the first 16 hex digits of SHA-256 of "<x>.<y>" (both base64url, as a JSON Web Key has them). */
export async function keyName(jwk: { x?: string; y?: string }): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`${jwk.x}.${jwk.y}`)));
  return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** When a pass made at `nowS` ends: 30 days on, or when a cancelled plan's paid time ends if that is sooner. */
export function passEnds(nowS: number, endsAt: unknown): number {
  const end = typeof endsAt === "string" ? Math.floor(Date.parse(endsAt) / 1000) : NaN;
  return Number.isFinite(end) ? Math.min(nowS + PASS_SECONDS, end) : nowS + PASS_SECONDS;
}

type Kept = { kid: string; private_key: JsonWebKey; public_key: JsonWebKey };
const isKept = (k: unknown): k is Kept => {
  const v = k as Partial<Kept> | null | undefined;
  return typeof v?.kid === "string" && typeof v.private_key?.d === "string" && typeof v.public_key?.x === "string" && typeof v.public_key?.y === "string";
};

export function planPass(deps: Deps) {
  const { env } = deps;
  const origins = [...APP_ORIGINS, ...(env.EXTRA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
  let kept: Kept | null = null;

  function reply(req: Request, status: number, body: unknown): Response {
    const o = req.headers.get("origin");
    const cors: Record<string, string> = o && origins.includes(o) ? { "access-control-allow-origin": o, "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "origin" } : {};
    return new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });
  }

  /** A database function run as the server; undefined on failure. */
  async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    try {
      const res = await deps.fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY ?? "", authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" },
        body: JSON.stringify(args),
      });
      return res.ok ? await res.json() : undefined;
    } catch {
      return undefined;
    }
  }

  /** The signed-in person's id, checked with Supabase's sign-in service: null when signed out, undefined when it can't be asked. */
  async function person(req: Request): Promise<string | null | undefined> {
    const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
    if (!token) return null;
    try {
      const res = await deps.fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY ?? "", authorization: `Bearer ${token}` } });
      if (res.status >= 500) return undefined;
      if (!res.ok) return null;
      const u = await res.json();
      return typeof u?.id === "string" && /^[0-9a-f-]{36}$/.test(u.id) ? u.id : null;
    } catch {
      return undefined;
    }
  }

  /** The signing key: the one kept, or one made now if this is the first time ever. */
  async function key(): Promise<Kept | null> {
    if (kept) return kept;
    let k = await rpc("plan_pass_key", {});
    // Null is the database saying there is none yet; undefined is not being able to ask, and never makes a second key.
    if (k === null) {
      const pair = await crypto.subtle.generateKey(P256, true, ["sign", "verify"]);
      const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
      const publicKey = { kty: "EC", crv: "P-256", x: pub.x, y: pub.y };
      const d = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d;
      k = await rpc("keep_plan_pass_key", { p_kid: await keyName(publicKey), p_private: { ...publicKey, d }, p_public: publicKey });
    }
    if (!isKept(k)) return null;
    return (kept = k);
  }

  async function pass(req: Request): Promise<Response> {
    const who = await person(req);
    if (who === undefined) return reply(req, 502, { error: "unavailable" });
    if (who === null) return reply(req, 401, { error: "signed-out" });
    const facts = (await rpc("plan_for_pass", { p_user: who })) as { plan?: unknown; ends_at?: unknown } | null | undefined;
    if (typeof facts?.plan !== "string") return reply(req, 502, { error: "unavailable" });
    const iat = Math.floor(deps.now() / 1000);
    const exp = passEnds(iat, facts.ends_at);
    if (!PASS_PLANS.includes(facts.plan) || exp <= iat) return reply(req, 200, { pass: null, plan: facts.plan });
    const k = await key();
    if (!k) return reply(req, 502, { error: "unavailable" });
    const signer = await crypto.subtle.importKey("jwk", k.private_key, P256, false, ["sign"]);
    const signed = `SP1.${base64url(enc.encode(JSON.stringify({ kid: k.kid, user: who, plan: facts.plan, iat, exp })))}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, enc.encode(signed));
    return reply(req, 200, { pass: `${signed}.${base64url(new Uint8Array(signature))}`, plan: facts.plan });
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return reply(req, 204, null);
    const route = new URL(req.url).pathname.split("/").filter(Boolean).pop();
    try {
      if (route === "plan-pass" && req.method === "POST") return await pass(req);
      if (route === "keys" && req.method === "GET") {
        const k = await key();
        return k ? reply(req, 200, { keys: [{ kid: k.kid, x: k.public_key.x, y: k.public_key.y }] }) : reply(req, 502, { error: "unavailable" });
      }
    } catch {
      return reply(req, 500, { error: "retry" });
    }
    return reply(req, 404, { error: "route" });
  };
}

// In Supabase (Deno) only: serve. Node's tests import planPass() without starting anything.
const deno = (globalThis as { Deno?: { serve(h: (r: Request) => Promise<Response>): void; env: { toObject(): Env } } }).Deno;
if (deno) deno.serve(planPass({ env: deno.env.toObject(), fetch: (i, o) => fetch(i, o), now: () => Date.now() }));
