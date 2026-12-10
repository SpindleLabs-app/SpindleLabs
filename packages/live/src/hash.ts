// SHA-256 of a text as 64 lowercase hex digits, through Web Crypto (the
// browser's crypto.subtle; Node 20+ has the same global). The text is
// encoded as UTF-8 first, so the hash is of the file's bytes exactly as
// saved. Every live step names the project text's hash before and after it
// (packages/live/src/messages.ts), so two browsers agree byte for byte.

/** 64 lowercase hex digits: the only shape a hash in a live message may have. */
export const HASH_PATTERN = /^[0-9a-f]{64}$/;

/** SHA-256 of `text`'s UTF-8 bytes, as 64 lowercase hex digits. */
export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let hex = "";
  for (const b of digest) hex += b.toString(16).padStart(2, "0");
  return hex;
}
