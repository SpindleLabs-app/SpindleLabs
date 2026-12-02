// The preview password (Ben, 2026-12-02): friends who know it get what the owner's testers get with ?all. The database
// (supabase/migrations/20261202120000_preview_password.sql) decides everything: who the owner is, the password's hash,
// the limits on guessing and who is let in. This only asks, checks every answer is one the database promises, and says
// each in plain words. The password typed goes to the database once over HTTPS and is never kept in the browser.

import type { AuthClient } from "./auth.ts";
import type { DataResult } from "./data.ts";

/** The limits, as preview_password_limits() gives them. Checked against the migration by test/preview.test.ts. */
export const PREVIEW_PASSWORD_LIMITS = { minLength: 10, maxLength: 64, maxBytes: 72, wrongPerAccount: 5, wrongEveryone: 30, windowMinutes: 60 } as const;

/** preview_access()'s answers. */
export const ACCESS_ANSWERS = ["signed-out", "set-password", "owner", "in", "password", "not-open"] as const;
export type AccessAnswer = (typeof ACCESS_ANSWERS)[number];
/** set_preview_password's answers. */
export const SET_ANSWERS = ["saved", "off", "short", "long", "not-owner"] as const;
export type SetAnswer = (typeof SET_ANSWERS)[number];
/** enter_preview_password's answers. */
export const ENTER_ANSWERS = ["in", "already", "wrong", "wait", "busy", "not-open", "held"] as const;
export type EnterAnswer = (typeof ENTER_ANSWERS)[number];

const isOneOf =
  <T extends string>(list: readonly T[]) =>
  (v: unknown): v is T =>
    typeof v === "string" && (list as readonly string[]).includes(v);
const isAccess = isOneOf(ACCESS_ANSWERS);
const isSet = isOneOf(SET_ANSWERS);
const isEnter = isOneOf(ENTER_ANSWERS);

/** Each answer that isn't plain success, in words. */
export const PREVIEW_WORDS = {
  short: `Use at least ${PREVIEW_PASSWORD_LIMITS.minLength} characters.`,
  long: `Use at most ${PREVIEW_PASSWORD_LIMITS.maxLength} characters (fewer if it has letters outside A to Z).`,
  "not-owner": "Only the owner of SpindleLabs can set the preview password.",
  wrong: "That isn't the password.",
  wait: `Too many wrong tries from this account. Try again in an hour.`,
  busy: "Too many wrong tries from everyone in the last hour, so the password is resting. Try again later.",
  "not-open": "The preview isn't open to anyone yet.",
  held: "Your account is on hold while the people who run SpindleLabs look at a report.",
} as const;

/** Whether a password could be one the database would keep (the same rule, to say it before sending). */
export function passwordProblem(p: string): "short" | "long" | null {
  if ([...p].length < PREVIEW_PASSWORD_LIMITS.minLength) return "short";
  if ([...p].length > PREVIEW_PASSWORD_LIMITS.maxLength || new TextEncoder().encode(p).length > PREVIEW_PASSWORD_LIMITS.maxBytes) return "long";
  return null;
}

const malformed = { kind: "failed", reason: "malformed" } as const;

export function previewApi(client: Pick<AuthClient, "asPerson" | "asAnyone">) {
  return {
    /** What the person should see with ?all: signed out, asked to set one, the owner, in, asked for it, or not open. */
    async access(): Promise<DataResult<AccessAnswer>> {
      const r = await client.asAnyone("POST", "rpc/preview_access", {});
      if (r.kind !== "ok") return r;
      return isAccess(r.body) ? { kind: "ok", value: r.body } : malformed;
    },

    /** The owner sets or changes the password (null turns it off). */
    async set(password: string | null): Promise<DataResult<SetAnswer>> {
      const r = await client.asPerson("POST", "rpc/set_preview_password", { p_password: password });
      if (r.kind !== "ok") return r;
      return isSet(r.body) ? { kind: "ok", value: r.body } : malformed;
    },

    /** The signed-in person types the password. */
    async enter(password: string): Promise<DataResult<EnterAnswer>> {
      const r = await client.asPerson("POST", "rpc/enter_preview_password", { p_password: password });
      if (r.kind !== "ok") return r;
      return isEnter(r.body) ? { kind: "ok", value: r.body } : malformed;
    },

    /** The owner takes everyone the password let in back off; how many (null: not the owner). */
    async removeGuests(): Promise<DataResult<number | null>> {
      const r = await client.asPerson("POST", "rpc/remove_preview_guests", {});
      if (r.kind !== "ok") return r;
      return r.body === null || (typeof r.body === "number" && Number.isSafeInteger(r.body) && r.body >= 0) ? { kind: "ok", value: r.body } : malformed;
    },
  };
}
export type PreviewApi = ReturnType<typeof previewApi>;
