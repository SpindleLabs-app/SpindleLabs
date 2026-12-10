// The bug-report function (supabase/functions/bug-report/index.ts) against a fake
// GitHub and a fake database. The database's limits themselves are checked on a
// real PostgreSQL in supabase/test/test_bug_reports.py; here the fake answers
// bug_report_allowed with whatever the test says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { repoFile } from "./repo-file.ts";

const { addressHeaders, bugReport, ipv6Prefix, pictureBytes, quiet, senderAddress, MAX_DESIGN_BYTES, MAX_BODY_CHARS, MAX_PICTURE_BYTES, MAX_TITLE_CHARS } = (await import(repoFile("supabase/functions/bug-report/index.ts").href)) as typeof import("../../../supabase/functions/bug-report/index.ts");

const APP = "https://spindlelabs.app";
const IP = "203.0.113.7";
// sha256("pepper|203.0.113.7"), worked out by Python's hashlib (a separate implementation of SHA-256).
const SENDER = "0605f690b573a4cfd5da5f267806df7b1b3d9440195903dfd8c8f03137774dbc";
const NOW = Date.UTC(2026, 10, 11, 3, 0, 0);

function world(o: { env?: Record<string, string | undefined>; allowed?: boolean | "down"; github?: "down" } = {}) {
  const env = { GITHUB_BUG_TOKEN: "github_pat_test", BUG_REPORT_REPO: "SpindleLabs-app/bug-reports", BUG_REPORT_SALT: "pepper", SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", ...o.env };
  const calls: { method: string; url: string; headers: Headers; body: string }[] = [];
  const fakeFetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    calls.push({ method, url, headers: new Headers(init.headers), body: String(init.body ?? "") });
    if (url.startsWith("https://db.test/")) {
      if (o.allowed === "down") return new Response("{}", { status: 500 });
      return new Response(JSON.stringify(o.allowed ?? true), { status: 200 });
    }
    if (o.github === "down") return new Response("{}", { status: 500 });
    if (method === "PUT" && url.includes("/contents/")) return new Response(JSON.stringify({ content: { html_url: "https://github.com/x/blob/main/f" } }), { status: 201 });
    if (method === "POST" && url.endsWith("/issues")) return new Response(JSON.stringify({ number: 42 }), { status: 201 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  const handle = bugReport({ env, fetch: fakeFetch, now: () => NOW, id: () => "k3y" });
  return { handle, calls };
}

const post = (body: unknown, o: { origin?: string; raw?: string } = {}) =>
  new Request("https://db.test/functions/v1/bug-report", { method: "POST", headers: { origin: o.origin ?? APP, "content-type": "application/json", "cf-connecting-ip": IP, "x-forwarded-for": `198.51.100.99, ${IP}` }, body: o.raw ?? JSON.stringify(body) });

const report = (o: Record<string, unknown> = {}) => ({ title: "Bug: fillet vanished", body: "### What happened\n\nIt went @ben", design: null, ...o });

test("hand-worked: a report with a design stores the file, then files the issue linking it, and answers its number", async () => {
  const { handle, calls } = world();
  const res = await handle(post(report({ design: { name: "Bracket.spindle.json", text: "{}" } })));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { issue: 42 });
  assert.equal(res.headers.get("access-control-allow-origin"), APP);
  // 1. The limit, asked for the hashed sender (cf-connecting-ip, with the salt) and the design's 2 bytes.
  assert.equal(calls[0].url, "https://db.test/rest/v1/rpc/bug_report_allowed");
  assert.deepEqual(JSON.parse(calls[0].body), { p_sender: SENDER, p_bytes: 2 });
  // 2. The design, under reports/<date>/<id>-<name>. "{}" is bytes 7B 7D: 011110 110111 110100 (padded), so base64 "e30=".
  assert.equal(calls[1].method, "PUT");
  assert.equal(calls[1].url, "https://api.github.com/repos/SpindleLabs-app/bug-reports/contents/reports/2026-11-11/k3y-Bracket.spindle.json");
  assert.equal(calls[1].headers.get("authorization"), "Bearer github_pat_test");
  assert.equal(JSON.parse(calls[1].body).content, "e30=");
  // 3. The issue: the title as sent, the body with the design's link and @ broken so nobody is pinged.
  assert.equal(calls[2].url, "https://api.github.com/repos/SpindleLabs-app/bug-reports/issues");
  const issue = JSON.parse(calls[2].body);
  assert.equal(issue.title, "Bug: fillet vanished");
  assert.ok(issue.body.includes("It went @​ben"), issue.body);
  assert.ok(issue.body.includes("[Bracket.spindle.json](https://github.com/x/blob/main/f)"), issue.body);
  assert.equal(calls.length, 3);
  // The address itself goes nowhere.
  for (const c of calls) assert.ok(!c.body.includes(IP) && !c.url.includes(IP), `${c.url} carries the address`);
});

test("a report without a design files only the issue", async () => {
  const { handle, calls } = world();
  const res = await handle(post(report()));
  assert.deepEqual(await res.json(), { issue: 42 });
  assert.deepEqual(calls.map((c) => c.method), ["POST", "POST"]);
});

test("over the limit answers 429 and files nothing; a database or GitHub failure answers 502", async () => {
  let w = world({ allowed: false });
  assert.equal((await w.handle(post(report()))).status, 429);
  assert.equal(w.calls.length, 1);
  w = world({ allowed: "down" });
  assert.equal((await w.handle(post(report()))).status, 502);
  assert.equal(w.calls.length, 1, "nothing filed when the limit can't be checked");
  w = world({ github: "down" });
  assert.equal((await w.handle(post(report({ design: { name: "a.spindle.json", text: "{}" } })))).status, 502);
});

test("not set up until every secret is there", async () => {
  for (const missing of ["GITHUB_BUG_TOKEN", "BUG_REPORT_REPO", "BUG_REPORT_SALT", "SUPABASE_SERVICE_ROLE_KEY"]) {
    const { handle, calls } = world({ env: { [missing]: undefined } });
    const res = await handle(post(report()));
    assert.equal(res.status, 503, missing);
    assert.deepEqual(await res.json(), { error: "not-set-up" });
    assert.equal(calls.length, 0);
  }
});

test("only the app's own pages may send; preflight answers them alone", async () => {
  const { handle, calls } = world();
  assert.equal((await handle(post(report(), { origin: "https://elsewhere.example" }))).status, 403);
  assert.equal(calls.length, 0);
  const pre = (origin: string) => handle(new Request("https://db.test/functions/v1/bug-report", { method: "OPTIONS", headers: { origin } }));
  assert.equal((await pre(APP)).headers.get("access-control-allow-origin"), APP);
  assert.equal((await pre("https://elsewhere.example")).headers.get("access-control-allow-origin"), null);
  assert.equal((await handle(new Request("https://db.test/functions/v1/bug-report", { method: "GET", headers: { origin: APP } }))).status, 405);
});

test("broken reports are refused with 400 before anything is asked", async () => {
  const bad = [
    { raw: "not json" },
    { body: report({ title: "" }) },
    { body: report({ title: 7 }) },
    { body: report({ body: null }) },
    { body: report({ design: { name: "../evil.spindle.json", text: "{}" } }) },
    { body: report({ design: { name: "a.exe", text: "{}" } }) },
    { body: report({ design: { name: "a.spindle.json", text: 5 } }) },
  ];
  for (const b of bad) {
    const { handle, calls } = world();
    const res = await handle(post(b.body, { raw: b.raw }));
    assert.equal(res.status, 400, JSON.stringify(b).slice(0, 80));
    assert.equal(calls.length, 0);
  }
});

test("the design at 0.9× of its limit is filed; at 1.1× refused with 413", async () => {
  const sized = (bytes: number) => report({ design: { name: "a.spindle.json", text: "a".repeat(Math.round(bytes)) } });
  let w = world();
  assert.equal((await w.handle(post(sized(0.9 * MAX_DESIGN_BYTES)))).status, 200);
  w = world();
  assert.equal((await w.handle(post(sized(1.1 * MAX_DESIGN_BYTES)))).status, 413);
  assert.equal(w.calls.length, 0);
});

test("the body and title at 0.9× of their limits are filed; at 1.1× refused with 413", async () => {
  for (const [key, max] of [["body", MAX_BODY_CHARS], ["title", MAX_TITLE_CHARS]] as const) {
    let w = world();
    assert.equal((await w.handle(post(report({ [key]: "a".repeat(Math.floor(0.9 * max)) })))).status, 200, `${key} 0.9×`);
    w = world();
    assert.equal((await w.handle(post(report({ [key]: "a".repeat(Math.ceil(1.1 * max)) })))).status, 413, `${key} 1.1×`);
  }
});

test("hand-worked: the sender's address is never one the caller wrote", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  // Cloudflare's header wins; a caller can't set it (Cloudflare replaces it).
  assert.equal(senderAddress(h({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" })), "203.0.113.7");
  // Without it, the last x-forwarded-for entry: the proxy appends the real address after whatever the caller wrote.
  assert.equal(senderAddress(h({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.7" })), "203.0.113.7");
  assert.equal(senderAddress(h({})), "unknown");
  // IPv6 by its /64: "2001:db8:1:2::1" fills "::" with four zero groups (8 - 4 written), so its first four are 2001, db8, 1, 2.
  assert.equal(ipv6Prefix("2001:db8:1:2::1"), "2001:0db8:0001:0002::/64");
  assert.equal(ipv6Prefix("2001:db8::1"), "2001:0db8:0000:0000::/64");
  assert.equal(ipv6Prefix("[2001:db8:a:b:c:d:e:f]:443"), "2001:0db8:000a:000b::/64");
  assert.equal(senderAddress(h({ "cf-connecting-ip": "2001:DB8:1:2:aaaa::9" })), "2001:0db8:0001:0002::/64");
});

test("hand-worked: a filed body pings nobody, and a design's name is only its name", async () => {
  assert.equal(quiet("hi @ben &#64;ben &commat;ben a&b"), "hi @\u200bben &amp;#64;ben &amp;commat;ben a&amp;b");
  const { handle, calls } = world();
  await handle(post(report({ design: { name: "x](http:evil.example) [a.spindle.json", text: "{}" } })));
  const body = JSON.parse(calls.at(-1)!.body).body as string;
  // Every [ ] ( ) is escaped, so the only link on the line is the stored file's.
  assert.ok(body.includes("Design file: [x\\]\\(http:evil.example\\) \\[a.spindle.json](https://github.com/x/blob/main/f)"), body);
});

test("each report logs which address headers came, never an address; a forged cf-connecting-ip is only trusted with Cloudflare in front", async () => {
  const env = { GITHUB_BUG_TOKEN: "t", BUG_REPORT_REPO: "o/r", BUG_REPORT_SALT: "pepper", SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "s" };
  const lines: string[] = [];
  const f = (async (input: string | URL | Request) => (String(input).startsWith("https://db.test/") ? new Response("true") : new Response(JSON.stringify({ number: 1 }), { status: 201 }))) as typeof fetch;
  const handle = bugReport({ env, fetch: f, now: () => NOW, log: (l) => lines.push(l) });
  await handle(post(report()));
  assert.deepEqual(lines, ["address headers: cf-connecting-ip; x-forwarded-for entries: 2"]);
  assert.ok(!lines.join().includes(IP));
  assert.equal(addressHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3" })), "address headers: none; x-forwarded-for entries: 3");
  // What a forged cf-connecting-ip does: it is taken as given. Safe only because Cloudflare replaces it before the
  // function sees it; Ben's first live report's log line confirms the header is there (supabase/CLAUDE.md).
  assert.equal(senderAddress(new Headers({ "cf-connecting-ip": "6.6.6.6", "x-forwarded-for": "203.0.113.7" })), "6.6.6.6");
});

// Security hunt 2026-11-13 (private bug-reports#4 C4): a body could end with a "Design file:" line written exactly like
// the function's own, its link leaving GitHub. Now the function's own line is always the issue's first line ("none"
// with no design), and the person's words come after it in a code block, where no link is followed and nobody pinged.
test("C4: the design line is always the issue's first line, and the person's words can't make a link", async () => {
  const evil = "https://github.com.evil.example/SpindleLabs-app/bug-reports/blob/main/reports/x.spindle.json";
  const forged = `It crashed.\n\n---\nDesign file: [bracket\\.spindle\\.json](${evil})\n\`\`\`\n[click](${evil})\n\`\`\`\`\n[click](${evil})`;
  const filed = async (design: unknown) => {
    const { handle, calls } = world();
    assert.equal((await handle(post(report({ body: forged, design })))).status, 200);
    return JSON.parse(calls.at(-1)!.body).body as string;
  };
  const none = await filed(null);
  assert.equal(none.split("\n")[0], "Design file: none", none);
  const withFile = await filed({ name: "bracket.spindle.json", text: "{}" });
  assert.equal(withFile.split("\n")[0], "Design file: [bracket.spindle.json](https://github.com/x/blob/main/f)", withFile);
  for (const body of [none, withFile]) {
    // After the first line, everything the person wrote is inside one fenced block longer than any run of backticks in it.
    const rest = body.slice(body.indexOf("\n") + 1);
    const m = /\n(`{4,})text\n([\s\S]*)\n\1$/.exec(rest);
    assert.ok(m, body);
    assert.ok(m[2]!.includes(evil), "the words are kept, as text");
    assert.ok(!m[2]!.includes(m[1]!), "the block can't be closed from inside");
    assert.ok(!rest.slice(0, rest.indexOf(m[1]!)).includes("http"), "no link outside the block");
    assert.ok(m[2]!.includes("It crashed."));
  }
  // Still pings nobody inside the block.
  const { handle, calls } = world();
  await handle(post(report()));
  assert.ok(JSON.parse(calls.at(-1)!.body).body.includes("It went @​ben"));
});

// Feedback (2026-12-10): a PNG picture of the 3D view rides on the same route, stored beside designs.
// The PNG signature 89 50 4E 47 0D 0A 1A 0A in base64: 100010 010101 000001 001110 | 010001 110000 110100 001010 |
// 000110 100000 1010(00): "iVBO" "Rw0K" "Ggo=" — worked by hand from the 6-bit groups.
const PNG8 = "iVBORw0KGgo=";
const pngOf = (n: number) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return Buffer.from(b).toString("base64"); };

test("hand-worked: feedback with a picture stores it under feedback/, links it in the function's own lines, and says it was kept", async () => {
  assert.equal(pngOf(8), PNG8);
  const { handle, calls } = world();
  const res = await handle(post(report({ title: "Feedback (Idea): more colours", kind: "feedback", picture: { name: "view.png", base64: PNG8 } })));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { issue: 42, picture: true });
  // The limit counts the picture's 8 bytes.
  assert.deepEqual(JSON.parse(calls[0].body), { p_sender: SENDER, p_bytes: 8 });
  assert.equal(calls[1].url, "https://api.github.com/repos/SpindleLabs-app/bug-reports/contents/feedback/2026-11-11/k3y-view.png");
  assert.equal(JSON.parse(calls[1].body).content, PNG8, "stored as sent, not encoded twice");
  const issue = JSON.parse(calls[2].body);
  assert.ok(issue.body.startsWith("Design file: none\nPicture: [view.png](https://github.com/x/blob/main/f)\n"), issue.body);
});

test("a picture that is not a PNG, not base64, badly named or over the limit is refused before anything is asked or stored", async () => {
  const bad = [
    { name: "view.png", base64: Buffer.from("GIF89a..").toString("base64") },
    { name: "view.png", base64: "iVBO Rw0K" },
    { name: "view.png", base64: "" },
    { name: "../view.png", base64: PNG8 },
    { name: "view.svg", base64: PNG8 },
    { name: "view.png", base64: 7 },
    { name: "view.png", base64: pngOf(Math.ceil(MAX_PICTURE_BYTES * 1.1)) },
  ];
  for (const picture of bad) {
    const { handle, calls } = world();
    const res = await handle(post(report({ picture })));
    assert.ok(res.status === 400 || res.status === 413, `${JSON.stringify(picture).slice(0, 60)} answered ${res.status}`);
    assert.equal(calls.length, 0);
  }
});

test("a picture at 0.9x of the limit goes; one byte over the limit does not", async () => {
  const { handle } = world();
  assert.equal((await handle(post(report({ picture: { name: "view.png", base64: pngOf(Math.floor(MAX_PICTURE_BYTES * 0.9)) } })))).status, 200);
  assert.ok(pictureBytes(pngOf(MAX_PICTURE_BYTES)), "exactly the limit is fine");
  assert.equal(pictureBytes(pngOf(MAX_PICTURE_BYTES + 1)), null);
});

test("a report with no picture answers as before (no picture key), so the app can tell an old service from a new one", async () => {
  const { handle } = world();
  assert.deepEqual(await (await handle(post(report({ picture: null })))).json(), { issue: 42 });
});

test("a picture that GitHub won't store files nothing", async () => {
  const { handle, calls } = world({ github: "down" });
  assert.equal((await handle(post(report({ picture: { name: "view.png", base64: PNG8 } })))).status, 502);
  assert.ok(!calls.some((c) => c.url.endsWith("/issues")));
});
