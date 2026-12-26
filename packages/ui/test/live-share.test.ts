// The live panel (live-share.ts, LV1e) in a real DOM (happy-dom): before a session, the two sentences and Start
// (Starting… while asked, off meanwhile); during one, the starter's link with Copy link (Copied for 1.6 s, then back;
// a refused copy says so and selects the link), who is here with Remove beside everyone else (starter only), Stop
// session or Leave; Stop and Remove ask once in place (Keep backs out, Escape too) and the question goes if the person
// left meanwhile; busy disables them; words on the status line; closing tells the session.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALONE_MEMBER, ALONE_OWNER, COPIED_LABEL, COPIED_MS, COPY_FAILED_WORDS, COPY_LABEL, LIVE_NOTE, LIVE_TITLE, livePanel, removeQuestion, START_LABEL, STOP_QUESTION, type LivePanelView } from "../src/live-share.ts";
import type { LivePersonView } from "../src/live-people.ts";

const { Window } = await import("happy-dom");
const tick = () => new Promise((r) => setTimeout(r, 0));
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, o: Partial<LivePersonView> = {}): LivePersonView => ({ id: id(n), name: `P${n}`, initials: `P${n}`, colour: n, me: false, owner: false, pen: false, ...o });
const LINK = `https://spindlelabs.app/?live#live=${"ab".repeat(32)}`;
const off: LivePanelView = { phase: "off", role: null, designName: "", link: null, people: [], words: null, busy: false };
const owner = (o: Partial<LivePanelView> = {}): LivePanelView => ({ phase: "on", role: "owner", designName: "Bracket", link: LINK, people: [person(1, { me: true, owner: true, pen: true }), person(2, { name: "Sam" })], words: null, busy: false, ...o });
const member = (o: Partial<LivePanelView> = {}): LivePanelView => ({ ...owner(), role: "member", link: null, people: [person(1, { owner: true, pen: true }), person(2, { me: true })], ...o });

function rig(copyOk = true) {
  const d = new Window().document as unknown as Document;
  const said: string[] = [];
  const timers: (() => void)[] = [];
  const copies: string[] = [];
  const p = livePanel(d, {
    start: () => said.push("start"),
    stop: () => said.push("stop"),
    leave: () => said.push("leave"),
    remove: (m) => said.push(`remove ${m}`),
    copy: async (t) => (copies.push(t), copyOk),
    closed: () => said.push("closed"),
    later: (_ms, run) => void timers.push(run),
  });
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => d.querySelector(sel) as T;
  const shown = (sel: string) => {
    for (let e: HTMLElement | null = $(sel); e && e !== (p.element as HTMLElement); e = e.parentElement) if (e.hidden) return false;
    return true;
  };
  return { d, p, said, timers, copies, $, shown };
}

test("before a session: the title, the note, Start; pressing asks to start; Starting… while asked", () => {
  const r = rig();
  r.p.render(off);
  r.p.show();
  assert.equal(r.p.open, true);
  assert.equal(r.$("#live-title").textContent, LIVE_TITLE);
  assert.ok(r.$(".live-intro").textContent!.includes(LIVE_NOTE));
  assert.equal(r.shown(".live-during"), false);
  const start = r.$<HTMLButtonElement>("#live-start");
  assert.equal(start.textContent, START_LABEL);
  assert.equal(r.d.activeElement, start, "Start has the focus");
  start.click();
  assert.deepEqual(r.said, ["start"]);
  r.p.render({ ...off, phase: "starting" });
  assert.equal(start.textContent, "Starting…");
  assert.equal(start.disabled, true);
  assert.equal(start.getAttribute("aria-busy"), "true");
  r.p.render({ ...off, phase: "joining" });
  assert.equal(start.textContent, "Joining…");
  assert.equal(start.disabled, true);
  r.p.render({ ...off, words: "You already have 3 live sessions open." });
  assert.equal(start.disabled, false);
  assert.equal(r.$("#live-status").textContent, "You already have 3 live sessions open.");
  assert.equal(r.$("#live-status").hidden, false);
});

test("the starter: Live: name, the link, Copy link, here now, Remove beside the others, Stop session", () => {
  const r = rig();
  r.p.render(owner());
  r.p.show();
  assert.equal(r.$("#live-title").textContent, "Live: Bracket");
  assert.equal(r.shown(".live-intro"), false);
  assert.equal(r.$<HTMLInputElement>("#live-link").value, LINK);
  assert.equal(r.$<HTMLInputElement>("#live-link").readOnly, true);
  assert.equal(r.d.activeElement, r.$("#live-copy"), "Copy link has the focus");
  assert.equal(r.$("#live-here").textContent, "Here now (2)");
  const rows = [...r.d.querySelectorAll("#live-list .live-person")] as HTMLElement[];
  assert.deepEqual(rows.map((li) => li.querySelector(".live-who")!.textContent), ["P1 (you, started it, has the pen)", "Sam"]);
  assert.equal(rows[0].querySelector(".live-remove"), null, "never beside yourself");
  assert.equal(rows[1].querySelector(".live-remove")!.getAttribute("aria-label"), "Remove Sam");
  assert.ok(rows[0].querySelector(".live-avatar")!.classList.contains("live-has-pen"));
  assert.equal(r.$("#live-end").textContent, "Stop session");
  assert.equal(r.$("#live-status").hidden, true);
});

test("a member: no link, no Remove, Leave session leaves at once (nothing to undo)", () => {
  const r = rig();
  r.p.render(member());
  r.p.show();
  assert.equal(r.shown("#live-link"), false);
  assert.equal(r.d.querySelector(".live-remove"), null);
  assert.equal(r.$("#live-end").textContent, "Leave session");
  assert.equal(r.d.activeElement, r.$("#live-close"));
  r.$("#live-end").click();
  assert.deepEqual(r.said, ["leave"]);
});

test("Copy link copies the link, says Copied, and goes back after 1.6 s; a second press restarts that", async () => {
  const r = rig();
  r.p.render(owner());
  r.$("#live-copy").click();
  await tick();
  assert.deepEqual(r.copies, [LINK]);
  assert.equal(r.$("#live-copy").textContent, COPIED_LABEL);
  assert.ok(r.$("#live-copy").classList.contains("live-done"));
  assert.equal(COPIED_MS, 1600);
  r.$("#live-copy").click();
  await tick();
  r.timers.shift()!(); // the first press's timer: stale
  assert.equal(r.$("#live-copy").textContent, COPIED_LABEL);
  r.timers.shift()!();
  assert.equal(r.$("#live-copy").textContent, COPY_LABEL);
  assert.ok(!r.$("#live-copy").classList.contains("live-done"));
});

test("a refused copy says so and selects the link to copy by hand; the words go once copying works", async () => {
  const r = rig(false);
  r.p.render(owner());
  r.$("#live-copy").click();
  await tick();
  assert.equal(r.$("#live-status").textContent, COPY_FAILED_WORDS);
  assert.equal(r.d.activeElement, r.$("#live-link"));
  assert.equal(r.$("#live-copy").textContent, COPY_LABEL);
});

test("Stop asks once in place; Keep backs out; Stop for everyone stops", () => {
  const r = rig();
  r.p.render(owner());
  r.$("#live-end").click();
  assert.deepEqual(r.said, [], "nothing yet");
  assert.equal(r.$("#live-ask").hidden, false);
  assert.equal(r.$("#live-end").hidden, true);
  assert.equal(r.$(".live-ask-words").textContent, STOP_QUESTION);
  assert.equal(r.$("#live-ask-yes").textContent, "Stop for everyone");
  assert.equal(r.$("#live-ask-no").textContent, "Keep going");
  assert.equal(r.d.activeElement, r.$("#live-ask-no"), "the safe answer has the focus");
  r.$("#live-ask-no").click();
  assert.equal(r.$("#live-ask").hidden, true);
  assert.equal(r.d.activeElement, r.$("#live-end"));
  r.$("#live-end").click();
  r.$("#live-ask-yes").click();
  assert.deepEqual(r.said, ["stop"]);
  assert.equal(r.$("#live-ask").hidden, true);
});

test("Remove asks with the name; yes removes that person; the question goes if they left meanwhile", () => {
  const r = rig();
  r.p.render(owner());
  (r.d.querySelector("#live-list .live-remove") as HTMLElement).click();
  assert.equal(r.$(".live-ask-words").textContent, removeQuestion("Sam"));
  assert.equal(removeQuestion("Sam"), "Remove Sam? They can't join again with this link.");
  assert.equal(r.$("#live-ask-yes").textContent, "Remove");
  assert.equal(r.$("#live-ask-no").textContent, "Keep them");
  r.$("#live-ask-yes").click();
  assert.deepEqual(r.said, [`remove ${id(2)}`]);
  (r.d.querySelector("#live-list .live-remove") as HTMLElement).click();
  r.p.render(owner({ people: [person(1, { me: true, owner: true })] }));
  assert.equal(r.$("#live-ask").hidden, true, "Sam left: nothing to ask");
});

test("busy: Stop, Remove and the answer wait", () => {
  const r = rig();
  r.p.render(owner({ busy: true }));
  assert.equal(r.$<HTMLButtonElement>("#live-end").disabled, true);
  assert.equal((r.d.querySelector(".live-remove") as HTMLButtonElement).disabled, true);
  assert.equal(r.$<HTMLButtonElement>("#live-ask-yes").disabled, true);
});

test("Escape backs out of a question first, then closes; closing tells the session and forgets the question", () => {
  const r = rig();
  r.p.render(owner());
  r.p.show();
  r.$("#live-end").click();
  const esc = () => r.p.element.dispatchEvent(new (r.d.defaultView as unknown as { Event: typeof Event }).Event("cancel", { cancelable: true }));
  esc();
  assert.equal(r.$("#live-ask").hidden, true);
  assert.equal(r.p.open, true);
  esc();
  assert.equal(r.p.open, false);
  assert.deepEqual(r.said, ["closed"]);
  r.$("#live-end").click();
  r.$("#live-close").click();
  r.p.show();
  assert.equal(r.$("#live-ask").hidden, true, "a question isn't left waiting for next time");
});

test("the session ending while open goes back to the start with its words", () => {
  const r = rig();
  r.p.render(owner());
  r.p.show();
  r.$("#live-end").click();
  r.p.render({ ...off, words: "This live session has ended." });
  assert.equal(r.$("#live-title").textContent, LIVE_TITLE);
  assert.equal(r.shown(".live-during"), false);
  assert.equal(r.$("#live-status").textContent, "This live session has ended.");
  assert.equal(r.$("#live-ask").hidden, true);
});

test("an ended session's link is cleared, so the next session's field never shows (or hands a test) the old one", () => {
  const r = rig();
  r.p.render(owner());
  assert.equal(r.$<HTMLInputElement>("#live-link").value, LINK);
  r.p.render(off);
  assert.equal(r.$<HTMLInputElement>("#live-link").value, "", "gone with the session");
  r.p.render({ ...off, phase: "starting" });
  assert.equal(r.$<HTMLInputElement>("#live-link").value, "", "still empty while the next one starts");
  const next = `https://spindlelabs.app/?live#live=${"cd".repeat(32)}`;
  r.p.render(owner({ link: next }));
  assert.equal(r.$<HTMLInputElement>("#live-link").value, next);
  r.p.render(member());
  assert.equal(r.$<HTMLInputElement>("#live-link").value, "", "a member is never given a link");
  // The same link again (any re-render) leaves the field alone, so a selection made for copying by hand stays.
  r.p.render(owner({ link: next }));
  const field = r.$<HTMLInputElement>("#live-link");
  field.setSelectionRange(3, 9);
  r.p.render(owner({ link: next, people: [person(1, { me: true, owner: true, pen: true })] }));
  assert.deepEqual([field.selectionStart, field.selectionEnd], [3, 9]);
});

test("keys typed in the panel never reach the design's shortcuts", () => {
  const r = rig();
  r.p.render(owner());
  let heard = 0;
  r.d.addEventListener("keydown", () => heard++);
  r.$("#live-link").dispatchEvent(new (r.d.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: "z", bubbles: true }));
  assert.equal(heard, 0);
});

test("LV2d: alone in the session, the panel says what to do next; with someone else, nothing", () => {
  const r = rig();
  r.p.render(owner({ people: [person(1, { me: true, owner: true, pen: true })] }));
  r.p.show();
  assert.equal(r.$("#live-here").textContent, "Here now (1)");
  assert.equal(r.shown("#live-alone"), true);
  assert.equal(r.$("#live-alone").textContent, ALONE_OWNER);
  assert.equal(ALONE_OWNER, "Just you so far. Copy the link and send it to someone to design together.");
  r.p.render(owner());
  assert.equal(r.shown("#live-alone"), false, "two people: no empty-state words");
  r.p.render(member({ people: [person(2, { me: true })] }));
  assert.equal(r.shown("#live-alone"), true);
  assert.equal(r.$("#live-alone").textContent, ALONE_MEMBER, "a member has no link to send");
  assert.equal(ALONE_MEMBER, "Nobody else is here right now.");
  assert.ok(r.$("#live-alone").classList.contains("live-note") && r.$("#live-alone").classList.contains("live-alone"), "styled as the panel's notes");
  r.p.render(owner({ link: null, people: [person(1, { me: true, owner: true })] }));
  assert.equal(r.$("#live-alone").textContent, ALONE_MEMBER, "no link on screen (yet): nothing about copying it");
  r.p.render(member({ people: [person(1, { owner: true })] }));
  assert.equal(r.shown("#live-alone"), false, "one person who isn't me (a moment mid-join): not 'just you'");
  r.p.render(off);
  assert.equal(r.shown("#live-alone"), false, "before a session the intro shows instead");
});
