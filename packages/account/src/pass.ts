// The plan pass kept in this browser: a short note signed by the account service saying which plan the signed-in
// person has (supabase/functions/plan-pass), so a paid plan keeps working with no connection for up to 30 days.
// It is asked for again once a day while online, and the service's "no pass" ends it at once (a plan that ended or
// was refunded). Being offline, or the service failing, never takes a good pass away before its time.

import type { AuthClient, SmallStore } from "./auth.ts";

export const PASS_KEY = "spindle.account.pass";
/** How old the last answer may be before the service is asked again: a day. */
export const PASS_RENEW_MS = 24 * 60 * 60 * 1000;
/** The longest a pass may say it lasts, in seconds: the service's 30 days. */
export const PASS_MAX_SECONDS = 30 * 24 * 60 * 60;
/** The plans a pass may name (the service's PASS_PLANS). */
export const PASS_PLANS = ["pro", "founding", "team"] as const;
export type PassPlan = (typeof PASS_PLANS)[number];

/** A public key passes are checked with, as the service's /plan-pass/keys gives it. */
export type PassKey = { readonly kid: string; readonly x: string; readonly y: string };
/** What a good pass says; times in whole seconds. */
export type Pass = { readonly kid: string; readonly user: string; readonly plan: PassPlan; readonly iat: number; readonly exp: number };

const P256 = { name: "ECDSA", namedCurve: "P-256" };

function bytesOf(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** What `token` says when a key in `keys` signed it and it reads as a pass; null otherwise. Says nothing about time. */
export async function readPass(token: unknown, keys: readonly PassKey[]): Promise<Pass | null> {
  if (typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "SP1") return null;
  const payload = bytesOf(parts[1]!);
  const signature = bytesOf(parts[2]!);
  if (!payload || signature?.length !== 64) return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
  const key = keys.find((k) => k.kid === p?.kid);
  if (!key) return null;
  try {
    const checker = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: key.x, y: key.y }, P256, false, ["verify"]);
    if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, checker, signature, new TextEncoder().encode(`SP1.${parts[1]}`)))) return null;
  } catch {
    return null; // a key that isn't one, or a browser that can't check
  }
  const { kid, user, plan, iat, exp } = p;
  if (typeof user !== "string" || !PASS_PLANS.includes(plan as PassPlan)) return null;
  if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || (exp as number) <= (iat as number) || (exp as number) - (iat as number) > PASS_MAX_SECONDS) return null;
  return { kid: kid as string, user, plan: plan as PassPlan, iat: iat as number, exp: exp as number };
}

/** What is kept: whose answer it is, the pass (null: the service said there is none), when it was asked, and the latest time seen. */
type Kept = { user: string; pass: string | null; asked: number; seen: number };

function keptFrom(text: string | null): Kept | null {
  if (text === null) return null;
  try {
    const k = JSON.parse(text);
    const ok = typeof k?.user === "string" && (k.pass === null || typeof k.pass === "string") && Number.isSafeInteger(k.asked) && Number.isSafeInteger(k.seen);
    return ok ? { user: k.user, pass: k.pass, asked: k.asked, seen: k.seen } : null;
  } catch {
    return null;
  }
}

export type PlanPassDeps = { readonly client: AuthClient; readonly store: SmallStore; readonly now: () => number; readonly keys: readonly PassKey[] };
export type PlanPass = ReturnType<typeof planPass>;

export function planPass(deps: PlanPassDeps) {
  const { client, store, now, keys } = deps;

  const me = (): string | null => {
    const s = client.state();
    return s.kind === "signed-in" ? s.user.id : null;
  };
  /** The answer kept for the person signed in now. */
  function read(): Kept | null {
    try {
      const k = keptFrom(store.getItem(PASS_KEY));
      return k && k.user === me() ? k : null;
    } catch {
      return null;
    }
  }
  function write(k: Kept): void {
    try {
      store.setItem(PASS_KEY, JSON.stringify(k));
    } catch {
      // Storage blocked: the pass isn't kept, so the service is asked at the next start.
    }
  }

  /**
   * The signed-in person's pass, when it is good now. A clock put back doesn't stretch it: time is taken as the
   * latest this browser has seen since the pass was made.
   */
  async function current(): Promise<Pass | null> {
    const k = read();
    if (!k?.pass) return null;
    const pass = await readPass(k.pass, keys);
    // Read again: a renewal or a sign-out may have landed while the signature was checked.
    const still = read();
    if (still?.pass !== k.pass) return current();
    if (!pass || pass.user !== k.user) return null;
    const seen = Math.max(still.seen, now());
    if (seen > still.seen) write({ ...still, seen });
    return seen < pass.exp * 1000 ? pass : null;
  }

  return {
    current,

    /** Whether the service should be asked: never asked for this person, a day ago or more, or the clock went back past it. */
    due(): boolean {
      const k = read();
      return me() !== null && (k === null || now() - k.asked >= PASS_RENEW_MS || now() < k.asked);
    },

    /** Asks the service. False when it couldn't be asked or answered nonsense, and then what is kept stays as it was. */
    async renew(): Promise<boolean> {
      const user = me();
      if (user === null) return false;
      const r = await client.asPersonFunction("plan-pass");
      if (r.kind !== "ok" || me() !== user) return false;
      const token = (r.body as { pass?: unknown } | null | undefined)?.pass;
      if (token === null) {
        write({ user, pass: null, asked: now(), seen: now() });
        return true;
      }
      const pass = await readPass(token, keys);
      if (!pass || pass.user !== user || me() !== user) return false;
      // The service's own clock starts the count again, so a clock once set wrongly far ahead does no lasting harm.
      write({ user, pass: token as string, asked: now(), seen: pass.iat * 1000 });
      return true;
    },

    /** Forgets it (signing out, deleting the account). */
    forget(): void {
      try {
        store.removeItem(PASS_KEY);
      } catch {
        // Storage blocked: nothing was kept.
      }
    },
  };
}
