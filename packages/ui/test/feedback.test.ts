// Feedback (Ben, 2026-12-10): a message, an optional reply address and an
// optional picture of the view, sent privately to the bug-report service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { base64Of, emailOk, FEEDBACK_BAD_EMAIL, FEEDBACK_EMPTY, FEEDBACK_TOO_LONG, feedbackBody, feedbackDialog, feedbackIssueUrl, feedbackPayload, feedbackTitle, MAX_EMAIL_CHARS, MAX_FEEDBACK_CHARS, MAX_PICTURE_BYTES, sendFeedback, spellEmail, type Feedback } from "../src/feedback.ts";
import { ISSUES_NEW } from "../src/bug-report.ts";

const { Window } = await import("happy-dom");

const fb = (o: Partial<Feedback> = {}): Feedback => ({ kind: "idea", words: "Please add colours", email: "", appVersion: "0.36.1", kernelVersion: "0.33.110", browser: "Firefox 140", screen: "1280 × 800", workspace: "Design", ...o });

test("hand-worked: the title is the kind and the first line, cut at 80 characters", () => {
  assert.equal(feedbackTitle(fb({ words: "Please add colours\nand more" })), "Feedback (Idea): Please add colours");
  assert.equal(feedbackTitle(fb({ kind: "problem", words: "x" })), "Feedback (Problem): x");
  assert.equal(feedbackTitle(fb({ kind: "praise", words: "Love it" })), "Feedback (Praise): Love it");
  assert.equal(feedbackTitle(fb({ words: "y".repeat(100) })), `Feedback (Idea): ${"y".repeat(79)}…`);
});

test("the body has the words, the reply line and the versions; no address means none is written", () => {
  const body = feedbackBody(fb(), "none");
  assert.ok(body.includes("### Feedback\n\nPlease add colours"));
  assert.ok(body.includes("No reply address given."));
  assert.ok(body.includes("- App: 0.36.1\n- Kernel: 0.33.110\n- Browser: Firefox 140\n- Screen: 1280 × 800\n- Workspace: Design"));
  assert.ok(body.includes("Picture of the view: not included"));
  assert.ok(!body.includes("@"), "no @ anywhere without an address");
  const withReply = feedbackBody(fb({ email: " ada@example.com " }), "attached");
  // Worked: "ada@example.com" with its one @ written " [at] ", so neither GitHub nor the service's @-breaking touches it.
  assert.ok(withReply.includes("The person would like a reply: ada [at] example.com"), withReply);
  assert.ok(withReply.includes("Picture of the view: attached"));
  assert.ok(feedbackBody(fb(), "too-big").includes("chosen, but too big to send"));
});

test("an address is checked plainly: empty is fine, one @ and a dot after it, no spaces, at most 254 characters", () => {
  for (const ok of ["", "  ", "a@b.co", "ada.lovelace+cad@example.com.au"]) assert.ok(emailOk(ok), ok);
  for (const bad of ["ada", "ada@", "@b.co", "a@b", "a b@c.de", "a@@b.co", "a@b@c.de"]) assert.ok(!emailOk(bad), bad);
  // 0.9x / 1.1x of the 254-character limit: 228 characters pass, 279 don't.
  const of = (n: number) => `${"a".repeat(n - 6)}@b.com`;
  assert.equal(of(228).length, 228);
  assert.ok(emailOk(of(Math.floor(MAX_EMAIL_CHARS * 0.9))));
  assert.ok(!emailOk(of(Math.ceil(MAX_EMAIL_CHARS * 1.1))));
  assert.equal(spellEmail("a@b.co"), "a [at] b.co");
});

test("empty, too long or a bad address is refused in words before anything is made", () => {
  assert.deepEqual(feedbackPayload(fb({ words: "  \n" }), null), { refused: FEEDBACK_EMPTY });
  assert.deepEqual(feedbackPayload(fb({ email: "nope" }), null), { refused: FEEDBACK_BAD_EMAIL });
  // 0.9x / 1.1x of 4,000 characters.
  assert.ok("payload" in feedbackPayload(fb({ words: "w".repeat(MAX_FEEDBACK_CHARS * 0.9) }), null));
  assert.ok("payload" in feedbackPayload(fb({ words: "w".repeat(MAX_FEEDBACK_CHARS) }), null));
  assert.deepEqual(feedbackPayload(fb({ words: "w".repeat(MAX_FEEDBACK_CHARS * 1.1) }), null), { refused: FEEDBACK_TOO_LONG });
});

test("hand-worked: the picture goes as base64 named view.png; over the limit it is left out and the body says so", () => {
  // Bytes 0x89 'P' 'N': 10001001 01010000 01001110 -> 100010 010101 000001 001110 -> i V B O.
  assert.equal(base64Of(new Uint8Array([0x89, 0x50, 0x4e])), "iVBO");
  const made = feedbackPayload(fb(), { bytes: new Uint8Array([0x89, 0x50, 0x4e]) });
  assert.ok("payload" in made);
  assert.deepEqual(made.payload.picture, { name: "view.png", base64: "iVBO" });
  assert.equal(made.payload.kind, "feedback");
  assert.equal(made.payload.design, null, "never a design");
  const fits = feedbackPayload(fb(), { bytes: new Uint8Array(Math.floor(MAX_PICTURE_BYTES * 0.9)) });
  assert.ok("payload" in fits && fits.payload.picture !== null);
  const big = feedbackPayload(fb(), { bytes: new Uint8Array(Math.ceil(MAX_PICTURE_BYTES * 1.1)) });
  assert.ok("payload" in big);
  assert.equal(big.payload.picture, null);
  assert.ok(big.payload.body.includes("chosen, but too big to send"));
  // A large picture is encoded in pieces without overflowing the stack.
  assert.equal(base64Of(new Uint8Array(MAX_PICTURE_BYTES)).length, (MAX_PICTURE_BYTES / 3) * 4);
});

test("the public GitHub fallback never carries the address or the picture", () => {
  const url = feedbackIssueUrl(fb({ email: "ada@example.com" }));
  assert.ok(url.startsWith(`${ISSUES_NEW}?title=Feedback%20(Idea)%3A%20Please%20add%20colours&body=`), url.slice(0, 120));
  const decoded = decodeURIComponent(url);
  assert.ok(!decoded.includes("ada"), "no address");
  assert.ok(decoded.includes("Reply on this issue."));
});

const okFetch = (answer: unknown, status = 200) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
};

test("sendFeedback: a number is sent, picture kept only when the service says so; 429 and failures in words", async () => {
  const p = { title: "t", body: "b", design: null, kind: "feedback" as const, picture: null };
  assert.deepEqual(await sendFeedback("https://x/r", p, okFetch({ issue: 9, picture: true }).f), { sent: 9, pictureKept: true });
  assert.deepEqual(await sendFeedback("https://x/r", p, okFetch({ issue: 9 }).f), { sent: 9, pictureKept: false });
  assert.ok("failed" in (await sendFeedback("https://x/r", p, okFetch({}, 429).f)));
  assert.ok("failed" in (await sendFeedback("https://x/r", p, okFetch({ issue: 0 }).f)));
  assert.ok("failed" in (await sendFeedback("https://x/r", p, okFetch({ issue: 1.5 }).f)));
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  assert.deepEqual(await sendFeedback("https://x/r", p, down), { failed: "Couldn't reach the feedback service." });
});

function dialogIn(o: { endpoint: string; fetch?: typeof fetch; picture?: Blob | null }) {
  const window = new Window({ url: "https://example.org/" });
  const doc = window.document as unknown as Document;
  const opened: string[] = [];
  let sent = 0;
  const d = feedbackDialog(doc, {
    facts: () => ({ appVersion: "0.36.1", kernelVersion: "0.33.110", browser: "Firefox 140", screen: "1280 × 800", workspace: "Design" }),
    picture: async () => (o.picture === undefined ? new Blob([new Uint8Array([0x89, 0x50, 0x4e])], { type: "image/png" }) : o.picture),
    endpoint: o.endpoint,
    open: (url) => opened.push(url),
    onSent: () => sent++,
    bug: {
      facts: () => ({ version: "0.36.1 (kernel v0.33.110)", browser: "Firefox 140", screen: "1280 × 800", workspace: "Design", errors: ["Kernel: refused"] }),
      design: () => ({ name: "Bracket", text: '{"kind":"project"}' }),
      open: (url) => opened.push(url),
      download: () => {},
      endpoint: o.endpoint,
      fetch: o.fetch,
    },
    fetch: o.fetch,
  });
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  return { d, doc, opened, $, sent: () => sent };
}

test("the dialog: Idea chosen, picture unticked; Send sends words, kind and versions only, then thanks", async () => {
  const { f, calls } = okFetch({ issue: 5 });
  const { d, $, sent } = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  d.show();
  assert.equal($("feedback-kind-idea").getAttribute("aria-checked"), "true");
  assert.equal($<HTMLInputElement>("feedback-picture").checked, false, "the picture is off by default");
  assert.equal($("feedback-go").textContent, "Send");
  $<HTMLTextAreaElement>("feedback-words").value = "Please add colours";
  await d.send();
  assert.equal(calls.length, 1);
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.title, "Feedback (Idea): Please add colours");
  assert.equal(body.picture, null);
  assert.equal(body.design, null);
  assert.equal($("feedback-status").textContent, "Thank you! Your message arrived.");
  assert.equal($("feedback-go").textContent, "Done");
  assert.equal(sent(), 1, "counted once");
  assert.equal($<HTMLTextAreaElement>("feedback-words").value, "", "cleared after sending");
});

test("the dialog: nothing typed is refused in words and nothing is sent", async () => {
  const { f, calls } = okFetch({ issue: 5 });
  const { d, $, sent } = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  d.show();
  await d.send();
  assert.equal(calls.length, 0);
  assert.equal($("feedback-status").textContent, FEEDBACK_EMPTY);
  assert.equal(sent(), 0);
});

test("the dialog: ticking the picture shows it first, and it goes with the message", async () => {
  const { f, calls } = okFetch({ issue: 5, picture: true });
  const { d, $, doc } = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  d.show();
  const tick = $<HTMLInputElement>("feedback-picture");
  tick.checked = true;
  tick.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  for (let i = 0; i < 20 && $("feedback-preview").hidden; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal($("feedback-preview").hidden, false, "shown before sending");
  $<HTMLTextAreaElement>("feedback-words").value = "Look at this";
  $<HTMLButtonElement>("feedback-kind-praise").click();
  await d.send();
  const body = JSON.parse(String(calls[0].init.body));
  assert.deepEqual(body.picture, { name: "view.png", base64: "iVBO" });
  assert.equal(body.title, "Feedback (Praise): Look at this");
  assert.equal(body.design, null);
});

test("the dialog: an old service that drops the picture is said honestly", async () => {
  const { f } = okFetch({ issue: 5 });
  const { d, $, doc } = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  d.show();
  const tick = $<HTMLInputElement>("feedback-picture");
  tick.checked = true;
  tick.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  for (let i = 0; i < 20 && $("feedback-preview").hidden; i++) await new Promise((r) => setTimeout(r, 5));
  $<HTMLTextAreaElement>("feedback-words").value = "x";
  await d.send();
  assert.equal($("feedback-status").textContent, "Thank you! Your message arrived (the picture couldn't be kept this time).");
});

test("the dialog: no view to picture unticks it and says why", async () => {
  const { d, $, doc } = dialogIn({ endpoint: "https://example.org/report", picture: null });
  d.show();
  const tick = $<HTMLInputElement>("feedback-picture");
  tick.checked = true;
  tick.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  for (let i = 0; i < 20 && tick.checked; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(tick.checked, false);
  assert.equal($("feedback-status").textContent, "There's no 3D view to take a picture of here.");
});

test("the dialog: a failed send keeps the words and offers GitHub beside Send; GitHub leaves the address out", async () => {
  const down = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const { d, $, opened, sent } = dialogIn({ endpoint: "https://example.org/report", fetch: down });
  d.show();
  $<HTMLTextAreaElement>("feedback-words").value = "Keep me";
  $<HTMLInputElement>("feedback-email").value = "ada@example.com";
  await d.send();
  assert.equal($<HTMLTextAreaElement>("feedback-words").value, "Keep me");
  assert.equal($("feedback-github").hidden, false);
  assert.ok($("feedback-status").textContent!.startsWith("Couldn't reach the feedback service."));
  assert.equal(sent(), 0);
  $<HTMLButtonElement>("feedback-github").click();
  assert.equal(opened.length, 1);
  assert.ok(!decodeURIComponent(opened[0]).includes("ada"));
});

test("the dialog: a bad address is refused and focused; off SpindleLabs' pages Send opens GitHub", async () => {
  const { f, calls } = okFetch({ issue: 5 });
  const a = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  a.d.show();
  a.$<HTMLTextAreaElement>("feedback-words").value = "hi";
  a.$<HTMLInputElement>("feedback-email").value = "not an address";
  await a.d.send();
  assert.equal(calls.length, 0);
  assert.equal(a.$("feedback-status").textContent, FEEDBACK_BAD_EMAIL);
  const b = dialogIn({ endpoint: "" });
  b.d.show();
  assert.equal(b.$("feedback-go").textContent, "Open on GitHub");
  b.$<HTMLTextAreaElement>("feedback-words").value = "hi";
  await b.d.send();
  assert.equal(b.opened.length, 1);
});

test("the dialog: a Problem is a bug report: its own box, note and tick, with no address and no picture", async () => {
  const { f, calls } = okFetch({ issue: 6 });
  const { d, $, sent } = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  d.show();
  const shown = (id: string) => !$(id).closest("[hidden]");
  assert.ok(shown("feedback-words") && shown("feedback-go") && !shown("bug-report-what") && !shown("bug-report-go"));
  assert.match($("feedback-note").textContent!, /Your design isn't sent/);
  $<HTMLTextAreaElement>("feedback-words").value = "It broke";
  $<HTMLInputElement>("feedback-email").value = "ada@example.com";
  $<HTMLButtonElement>("feedback-kind-problem").click();
  for (const id of ["feedback-words", "feedback-email", "feedback-picture", "feedback-note", "feedback-go", "feedback-cancel"]) assert.equal(shown(id), false, `${id} is out of sight`);
  assert.ok(shown("bug-report-what") && shown("bug-report-design") && shown("bug-report-go"));
  assert.match($("bug-report-note").textContent!, /your design \(when ticked\).*any recent errors go privately/);
  assert.equal($<HTMLTextAreaElement>("bug-report-what").value, "It broke", "the words come along");
  assert.equal($<HTMLInputElement>("bug-report-design").checked, false, "a design goes from here only when asked");
  await d.send();
  const body = JSON.parse(String(calls[0].init.body));
  assert.deepEqual(Object.keys(body).sort(), ["body", "design", "title"]);
  assert.equal(body.title, "Bug: It broke");
  assert.equal(body.design, null, "not ticked, not sent");
  assert.ok(!body.body.includes("ada"), "the address stays here");
  assert.equal(sent(), 0, "a bug report isn't counted as feedback");
});

test("the dialog: the design goes with a Problem only while its box is ticked, and never with an idea", async () => {
  const { f, calls } = okFetch({ issue: 6 });
  const { d, $, doc } = dialogIn({ endpoint: "https://example.org/report", fetch: f });
  const box = $<HTMLInputElement>("bug-report-design");
  const tick = (on: boolean) => {
    box.checked = on;
    box.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  };
  d.show("problem");
  assert.equal(box.checked, true, "Report a bug starts with it on");
  tick(false);
  d.dialog.close();
  d.show("problem");
  assert.equal(box.checked, false, "a tick the person changed stays as they left it");
  tick(true);
  $<HTMLTextAreaElement>("bug-report-what").value = "It broke";
  $<HTMLButtonElement>("feedback-kind-idea").click();
  assert.equal($<HTMLTextAreaElement>("feedback-words").value, "It broke");
  await d.send();
  assert.equal(JSON.parse(String(calls[0].init.body)).design, null, "ticked for a Problem, but this went as an idea");
  d.show("problem");
  await d.send();
  assert.equal(JSON.parse(String(calls[1].init.body)).design.name, "Bracket.spindle.json");
});

test("the dialog: Feedback opens on Idea after a finished Report a bug, and on what was left half-written", () => {
  const { d, $ } = dialogIn({ endpoint: "https://example.org/report" });
  d.show("problem");
  d.dialog.close();
  d.show();
  assert.equal($("feedback-kind-idea").getAttribute("aria-checked"), "true");
  $<HTMLButtonElement>("feedback-kind-problem").click();
  assert.equal($<HTMLInputElement>("bug-report-design").checked, false, "Report a bug's tick doesn't follow into Feedback");
  $<HTMLTextAreaElement>("bug-report-what").value = "Half";
  d.dialog.close();
  d.show();
  assert.equal($("feedback-kind-problem").getAttribute("aria-checked"), "true");
  assert.equal($<HTMLTextAreaElement>("bug-report-what").value, "Half");
});

test("the dialog: arrow keys move between the kinds", () => {
  const { d, $, doc } = dialogIn({ endpoint: "https://example.org/report" });
  d.show();
  const K = (doc.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent;
  $("feedback-kind-idea").dispatchEvent(new K("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal($("feedback-kind-problem").getAttribute("aria-checked"), "true");
  $("feedback-kind-problem").dispatchEvent(new K("keydown", { key: "ArrowLeft", bubbles: true }));
  $("feedback-kind-idea").dispatchEvent(new K("keydown", { key: "ArrowLeft", bubbles: true }));
  assert.equal($("feedback-kind-praise").getAttribute("aria-checked"), "true", "wraps round");
});
