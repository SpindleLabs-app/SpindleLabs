// SpindleLabs' bug-report function (a Supabase Edge Function, Deno): lets people
// report a bug from the app without a GitHub account. One file with no imports, so
// it can be pasted into the Supabase dashboard's editor as it is. Deploy it with
// "Verify JWT" OFF: anyone using the app may report, signed in or not.
//
//   POST /bug-report   { title, body, design: { name, text } | null, picture?: { name, base64 } | null, kind?: "feedback" }
//                      ->  { issue: n, picture?: true }
//
// Feedback (2026-12-10) uses the same route: `kind: "feedback"` and an optional PNG picture of the 3D view (at most
// MAX_PICTURE_BYTES), stored beside designs and linked from the issue; `picture: true` in the answer says it was kept.
// Since the security hunt of 2026-12-11 a picture comes only with feedback, must be a whole plain PNG (pngOk), and the
// database caps one sender's designs and pictures at 20 MiB a day (bug_report_allowed).
//
// Each report becomes an issue in a PRIVATE GitHub repository (BUG_REPORT_REPO), and
// its design, when the person left "Include my design" ticked, a file in that
// repository the issue links to. Private, because designs are people's own work.
// Spam and runaway loops stay cheap: only the app's pages may send, sizes are capped
// (the request is never read past its limit), and the database allows 5 reports an
// hour and 15 a day per sender, 200 a day in all and 100 MiB of designs a day
// (bug_report_allowed, supabase/migrations/20261111010000_bug_report_limits.sql). A
// sender is a salted hash of the caller's address (`senderAddress`: never a value the
// caller can choose; IPv6 by its /64); the address itself is never stored.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets; never in the code or the chat):
//   GITHUB_BUG_TOKEN  a fine-grained token for BUG_REPORT_REPO only: Issues and Contents, read and write
//   BUG_REPORT_REPO   "owner/name" of the private repository
//   BUG_REPORT_SALT   any long random text, so a sender's hash can't be turned back into an address
// Supabase itself provides SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. EXTRA_ORIGINS
// (comma-separated) adds pages allowed to send, as for billing.
// Tested in node by packages/account/test/bug-report-function.test.ts against a fake GitHub and database.

export type Env = Record<string, string | undefined>;
export type Deps = { env: Env; fetch: typeof fetch; now: () => number; id?: () => string; log?: (line: string) => void };

/**
 * Which address headers a request carried and how many x-forwarded-for entries, never their values: logged for each
 * report (Supabase's function logs, seen only by the owner) to confirm which header the platform sets, since
 * `senderAddress` trusts cf-connecting-ip only if Cloudflare really overwrites it in front of the function.
 */
export function addressHeaders(headers: Headers): string {
  const xff = (headers.get("x-forwarded-for") ?? "").split(",").filter((s) => s.trim()).length;
  const present = ["cf-connecting-ip", "x-real-ip", "true-client-ip", "cf-ray"].filter((h) => headers.has(h));
  return `address headers: ${present.join(" ") || "none"}; x-forwarded-for entries: ${xff}`;
}

/** The addresses the app is served from; only these may send a report. */
export const APP_ORIGINS = ["https://spindlelabs.app", "https://www.spindlelabs.app", "https://spindlelabs-app.github.io"];
/** The largest design, in bytes (UTF-8): 5 MiB, as the app's own limit. */
export const MAX_DESIGN_BYTES = 5 * 1024 * 1024;
/** The longest issue body, in characters (GitHub takes 65,536; room is kept for the design's line). */
export const MAX_BODY_CHARS = 60_000;
/** The longest title, in characters. */
export const MAX_TITLE_CHARS = 200;
/** The largest picture (feedback's view of the 3D view), in bytes of PNG: 1.5 MiB, as the app's own limit. */
export const MAX_PICTURE_BYTES = 1536 * 1024;
/** The largest request read at all, in bytes: a design at its limit with every character escaped in JSON, a picture in base64, and the rest. */
export const MAX_REQUEST_BYTES = 2 * MAX_DESIGN_BYTES + Math.ceil(MAX_PICTURE_BYTES / 3) * 4 + 4 * MAX_BODY_CHARS + 4096;

const enc = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Base64 of the UTF-8 bytes of `text`, in pieces so a large design doesn't overflow the call stack. */
function base64(text: string): string {
  const bytes = enc.encode(text);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * The body as filed, so a report never pings anyone: every "&" written as "&amp;" (so "&#64;name" and "&commat;name"
 * show as typed rather than becoming an @), then "@name" with a zero-width space (U+200B) after the @.
 */
export const quiet = (text: string) => text.replace(/&/g, "&amp;").replace(/@(?=[A-Za-z0-9_-])/g, "@​");

/**
 * The issue's text: the function's own design line always FIRST (security hunt 2026-11-13, C4: a body could end with a
 * line written exactly like it, its link leaving GitHub), then the person's words in a code block, so nothing in them
 * renders as a link or pings anyone. The fence is longer than any run of backticks in the words, so they can't close it.
 * The words still go through `quiet`, as the 2026-11-11 review's tests ask (an "&" then shows as "&amp;").
 */
export function issueBody(designLine: string, words: string): string {
  const longest = Math.max(0, ...[...words.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(4, longest + 1));
  return `${designLine}\n\n---\nThe report as the person wrote it (shown as text):\n\n${fence}text\n${quiet(words)}\n${fence}`;
}

/** `text` with every character Markdown gives a meaning to escaped, so a design's name is only ever its name. */
const plain = (text: string) => text.replace(/[\\`*_{}[\]()<>#+!|~&-]/g, (c) => `\\${c}`);

/**
 * Who is sending, for the limits: the address Cloudflare (in front of Supabase) puts in cf-connecting-ip, which a
 * caller can't set, else the LAST x-forwarded-for entry (the one the proxy added; the ones before it are the
 * caller's own words). An IPv6 address counts by its /64, since one home or host is given a whole /64.
 */
export function senderAddress(headers: Headers): string {
  const cf = (headers.get("cf-connecting-ip") ?? "").trim();
  const address = cf || (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean).pop() || "unknown";
  return address.includes(":") ? ipv6Prefix(address) : address;
}

/** The first four groups of an IPv6 address (its /64), written out in full: "2001:db8:1:2::1" is "2001:0db8:0001:0002::/64". */
export function ipv6Prefix(address: string): string {
  const bare = address.replace(/^\[|\](:\d+)?$/g, "").split("%")[0].toLowerCase();
  const gap = bare.includes("::");
  const [head, tail = ""] = bare.split("::");
  const left = head ? head.split(":") : [];
  const right = gap && tail ? tail.split(":") : [];
  const groups = gap ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.padStart(4, "0")).join(":")}::/64`;
}

/** The request's text, reading no further than MAX_REQUEST_BYTES (null past it), whatever its length header says. */
async function readCapped(req: Request): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_REQUEST_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return new TextDecoder().decode(all);
}

/** A design's file name as the app makes it: no folders, ends in .spindle.json. */
const NAME = /^[^/\\\u0000-\u001f]{1,120}\.spindle\.json$/;

/** A picture's name as the app makes it: letters, digits and dashes, ending .png. */
const PICTURE_NAME = /^[A-Za-z0-9-]{1,60}\.png$/;
/** The bytes every PNG starts with. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The widest and tallest picture taken, in pixels (a 3D view on the largest screens). */
export const MAX_PICTURE_SIDE = 8192;
/** The most a picture may unpack to, in bytes; the app's own (at most 1600 pixels wide, 8 bits a channel) are well under it. */
export const MAX_PICTURE_UNPACKED = 64 * 1024 * 1024;
/**
 * The chunks a picture may hold: the image's own and the colour and size notes browsers write. Never text chunks
 * (tEXt, zTXt, iTXt) or unknown ones, so nothing but the image rides along (security hunt 2026-12-11).
 */
const PNG_CHUNKS = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "sRGB", "gAMA", "cHRM", "iCCP", "pHYs", "sBIT", "bKGD", "tIME"]);
/** Channels for each PNG colour type, and the bit depths it allows. */
const PNG_COLOUR: Record<number, { channels: number; depths: number[] }> = {
  0: { channels: 1, depths: [1, 2, 4, 8, 16] },
  2: { channels: 3, depths: [8, 16] },
  3: { channels: 1, depths: [1, 2, 4, 8] },
  4: { channels: 2, depths: [8, 16] },
  6: { channels: 4, depths: [8, 16] },
};

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (PNG's) of bytes[start, end). */
export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Whether `bytes` is one whole, plain PNG image (security hunt 2026-12-11: the signature alone let any file through
 * as view.png): the signature; IHDR first (1 to MAX_PICTURE_SIDE pixels each way, a valid colour type and depth, not
 * interlaced); only PNG_CHUNKS, each with its CRC right; a palette image's PLTE; IDAT chunks one after another whose
 * zlib data inflates to exactly the image's rows; IEND last, with nothing after it.
 */
export async function pngOk(bytes: Uint8Array): Promise<boolean> {
  if (bytes.length < 8 || !PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0, height = 0, depth = 0, colour = -1;
  let palette = false, idatDone = false, ended = false;
  const idat: Uint8Array[] = [];
  for (let n = 0; !ended; n++) {
    if (pos + 12 > bytes.length) return false;
    const len = view.getUint32(pos);
    if (len > bytes.length - pos - 12) return false;
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (!PNG_CHUNKS.has(type)) return false;
    if (view.getUint32(pos + 8 + len) !== crc32(bytes, pos + 4, pos + 8 + len)) return false;
    const data = bytes.subarray(pos + 8, pos + 8 + len);
    if ((n === 0) !== (type === "IHDR")) return false;
    if (type === "IHDR") {
      if (len !== 13) return false;
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      depth = data[8];
      colour = data[9];
      const c = PNG_COLOUR[colour];
      if (width < 1 || height < 1 || width > MAX_PICTURE_SIDE || height > MAX_PICTURE_SIDE || !c || !c.depths.includes(depth)) return false;
      if (data[10] !== 0 || data[11] !== 0 || data[12] !== 0) return false;
    } else if (type === "PLTE") {
      if (palette || idat.length > 0 || len === 0 || len % 3 !== 0 || len / 3 > 256) return false;
      palette = true;
    } else if (type === "IDAT") {
      if (idatDone) return false;
      idat.push(data);
    } else if (type === "IEND") {
      if (len !== 0) return false;
      ended = true;
    }
    if (idat.length > 0 && type !== "IDAT") idatDone = true;
    pos += 12 + len;
  }
  if (pos !== bytes.length || idat.length === 0 || (colour === 3 && !palette)) return false;
  const rowBytes = Math.ceil((width * PNG_COLOUR[colour].channels * depth) / 8);
  const expected = height * (1 + rowBytes);
  if (expected > MAX_PICTURE_UNPACKED) return false; // refused on its stated size, before any unpacking
  // Inflate, counting, never keeping the image: stop as soon as it would be longer than the rows.
  try {
    const stream = new Blob(idat).stream().pipeThrough(new DecompressionStream("deflate"));
    const reader = stream.getReader();
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > expected) {
        await reader.cancel().catch(() => {});
        return false;
      }
    }
    return got === expected;
  } catch {
    return false;
  }
}

/** The bytes of a picture's base64, or null when it is not base64, empty, over MAX_PICTURE_BYTES or not a PNG. */
export function pictureBytes(base64: string): Uint8Array | null {
  if (base64.length === 0 || base64.length > Math.ceil(MAX_PICTURE_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) return null;
  let raw: string;
  try {
    raw = atob(base64);
  } catch {
    return null;
  }
  if (raw.length > MAX_PICTURE_BYTES) return null;
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b) ? bytes : null;
}

type Report = { title: string; body: string; design: { name: string; text: string } | null; picture: { name: string; base64: string; bytes: number; data: Uint8Array } | null; feedback: boolean };

/** The report in `raw`, or the status and error to answer. */
function readReport(raw: string): Report | { status: number; error: string } {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { status: 400, error: "body" };
  }
  const r = v as Record<string, unknown> | null;
  if (typeof r !== "object" || r === null || typeof r.title !== "string" || typeof r.body !== "string" || r.title.trim() === "") return { status: 400, error: "body" };
  const d = r.design as Record<string, unknown> | null | undefined;
  if (d != null && (typeof d !== "object" || typeof d.name !== "string" || typeof d.text !== "string" || d.name.includes("..") || !NAME.test(d.name))) return { status: 400, error: "design" };
  // The body is measured as it will be filed (after quiet(), which makes it longer), so GitHub never refuses it
  // after the design is stored and a place used.
  if (r.title.length > MAX_TITLE_CHARS || quiet(r.body).length > MAX_BODY_CHARS) return { status: 413, error: "too-long" };
  if (d != null && enc.encode(d.text as string).length > MAX_DESIGN_BYTES) return { status: 413, error: "design-too-big" };
  const p = r.picture as Record<string, unknown> | null | undefined;
  let picture: Report["picture"] = null;
  if (p != null) {
    // Pictures come only with Feedback (its view of the 3D view); a bug report carries its design instead.
    if (r.kind !== "feedback") return { status: 400, error: "picture" };
    if (typeof p !== "object" || typeof p.name !== "string" || typeof p.base64 !== "string" || !PICTURE_NAME.test(p.name)) return { status: 400, error: "picture" };
    const bytes = pictureBytes(p.base64);
    if (!bytes) return { status: 413, error: "picture" };
    picture = { name: p.name, base64: p.base64, bytes: bytes.length, data: bytes };
  }
  return { title: r.title, body: r.body, design: d == null ? null : { name: d.name as string, text: d.text as string }, picture, feedback: r.kind === "feedback" };
}

export function bugReport(deps: Deps) {
  const env = deps.env;
  const origins = [...APP_ORIGINS, ...(env.EXTRA_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
  const newId = deps.id ?? (() => crypto.randomUUID().slice(0, 8));

  function cors(req: Request): Record<string, string> {
    const o = req.headers.get("origin");
    return o && origins.includes(o)
      ? { "access-control-allow-origin": o, "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, OPTIONS", vary: "origin" }
      : {};
  }
  const reply = (req: Request, status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors(req), "content-type": "application/json" } });

  /** A GitHub API request on the reports repository; the answer's JSON, or null on any failure. */
  async function github(method: "POST" | "PUT", path: string, body: unknown): Promise<Record<string, unknown> | null> {
    try {
      const res = await deps.fetch(`https://api.github.com/repos/${env.BUG_REPORT_REPO}/${path}`, {
        method,
        headers: { authorization: `Bearer ${env.GITHUB_BUG_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "content-type": "application/json", "user-agent": "spindlelabs-bug-report" },
        body: JSON.stringify(body),
      });
      if (!res.ok) return null;
      const answer = await res.json();
      return typeof answer === "object" && answer !== null ? answer : null;
    } catch {
      return null;
    }
  }

  /** Whether the database allows this sender a report now; undefined when it can't be asked. */
  async function allowed(sender: string, bytes: number): Promise<boolean | undefined> {
    try {
      const res = await deps.fetch(`${env.SUPABASE_URL}/rest/v1/rpc/bug_report_allowed`, {
        method: "POST",
        headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY ?? "", authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ p_sender: sender, p_bytes: bytes }),
      });
      if (!res.ok) return undefined;
      const answer = await res.json();
      return typeof answer === "boolean" ? answer : undefined;
    } catch {
      return undefined;
    }
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (req.method !== "POST") return reply(req, 405, { error: "method" });
    if (!env.GITHUB_BUG_TOKEN || !env.BUG_REPORT_REPO || !env.BUG_REPORT_SALT || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return reply(req, 503, { error: "not-set-up" });
    if (!origins.includes(req.headers.get("origin") ?? "")) return reply(req, 403, { error: "origin" });
    if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) return reply(req, 413, { error: "too-big" });
    const raw = await readCapped(req);
    if (raw === null) return reply(req, 413, { error: "too-big" });
    const r = readReport(raw);
    if ("status" in r) return reply(req, r.status, { error: r.error });
    deps.log?.(addressHeaders(req.headers));
    const sender = hex(await crypto.subtle.digest("SHA-256", enc.encode(`${env.BUG_REPORT_SALT}|${senderAddress(req.headers)}`)));
    const ok = await allowed(sender, (r.design ? enc.encode(r.design.text).length : 0) + (r.picture?.bytes ?? 0));
    if (ok === undefined) return reply(req, 502, { error: "unavailable" });
    if (!ok) return reply(req, 429, { error: "slow-down" });
    // The picture is unpacked only for a sender who may send, and one that isn't a picture counts as a report.
    if (r.picture && !(await pngOk(r.picture.data))) return reply(req, 400, { error: "picture" });
    let designLine = "Design file: none";
    const day = new Date(deps.now()).toISOString().slice(0, 10);
    if (r.design) {
      const path = `reports/${day}/${newId()}-${r.design.name}`;
      const stored = await github("PUT", `contents/${path.split("/").map(encodeURIComponent).join("/")}`, { message: `Design for a bug report (${day})`, content: base64(r.design.text) });
      const link = (stored?.content as { html_url?: unknown } | undefined)?.html_url;
      if (typeof link !== "string") return reply(req, 502, { error: "unavailable" });
      designLine = `Design file: [${plain(r.design.name)}](${link})`;
    }
    // The picture's line is the function's own too, right after the design's, so words can't fake it.
    if (r.picture) {
      const path = `${r.feedback ? "feedback" : "reports"}/${day}/${newId()}-${r.picture.name}`;
      const stored = await github("PUT", `contents/${path.split("/").map(encodeURIComponent).join("/")}`, { message: `Picture for ${r.feedback ? "feedback" : "a bug report"} (${day})`, content: r.picture.base64 });
      const link = (stored?.content as { html_url?: unknown } | undefined)?.html_url;
      if (typeof link !== "string") return reply(req, 502, { error: "unavailable" });
      designLine += `\nPicture: [${plain(r.picture.name)}](${link})`;
    }
    const issue = await github("POST", "issues", { title: r.title.trim(), body: issueBody(designLine, r.body) });
    if (!issue || typeof issue.number !== "number") return reply(req, 502, { error: "unavailable" });
    return reply(req, 200, r.picture ? { issue: issue.number, picture: true } : { issue: issue.number });
  };
}

// In Supabase (Deno) only: serve. Node's tests import bugReport() without starting anything.
const deno = (globalThis as { Deno?: { serve(h: (r: Request) => Promise<Response>): void; env: { toObject(): Env } } }).Deno;
if (deno) deno.serve(bugReport({ env: deno.env.toObject(), fetch: (i, o) => fetch(i, o), now: () => Date.now(), log: (line) => console.log(line) }));
