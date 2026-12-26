// The live panel and people row's fixed parts (live-share.ts, live-people.ts, LV1e), pinned by hand: every id, class,
// aria attribute and word the app's browser checks, styles and screen readers lean on, and the small behaviours the
// main tests pass over (the arrive animation ending, a click outside the panel, stale copy answers, focus on the link).
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { COPIED_LABEL, COPIED_MS, COPY_FAILED_WORDS, COPY_LABEL, LIVE_NOTE, LIVE_PEN_NOTE, LIVE_TITLE, livePanel, removeQuestion, START_LABEL, STOP_QUESTION, type LivePanelView } from "../src/live-share.ts";
import { DOT_WORDS, JOINING_WORDS, LIVE_COLOURS, livePeople, PEOPLE_SHOWN, RELOAD_LABEL, rowLabel, type LivePersonView } from "../src/live-people.ts";

const { Window } = await import("happy-dom");
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, o: Partial<LivePersonView> = {}): LivePersonView => ({ id: id(n), name: `P${n}`, initials: `P${n}`, colour: n, me: false, owner: false, pen: false, ...o });
const LINK = `https://spindlelabs.app/?live#live=${"ab".repeat(32)}`;
const owner = (o: Partial<LivePanelView> = {}): LivePanelView => ({ phase: "on", role: "owner", designName: "Bracket", link: LINK, people: [person(1, { me: true, owner: true, pen: true }), person(2, { name: "Sam" })], words: null, busy: false, ...o });

test("the words, by hand", () => {
  assert.equal(LIVE_TITLE, "Design live with others");
  assert.equal(LIVE_NOTE, "Start a live session and send its link. Everyone who opens it sees each change as you make it, rebuilt on their own computer.");
  assert.equal(LIVE_PEN_NOTE, "One person holds the pen and changes the design; everyone else watches it live. People sign in with Google to join.");
  assert.equal(START_LABEL, "Start live session");
  assert.equal(COPY_LABEL, "Copy link");
  assert.equal(COPIED_LABEL, "Copied");
  assert.equal(COPY_FAILED_WORDS, "Your browser wouldn't copy it. Select the link and copy it yourself.");
  assert.equal(STOP_QUESTION, "Stop the live session for everyone? Nobody can join with its link again.");
  assert.equal(removeQuestion("Sam"), "Remove Sam? They can't join again with this link.");
  assert.equal(COPIED_MS, 1600);
  assert.equal(PEOPLE_SHOWN, 4);
  assert.deepEqual(DOT_WORDS, { connecting: "Connecting…", live: "Live", "catching-up": "Catching up…", "watch-only": "Watching only: this page has an older version of SpindleLabs." });
  assert.equal(JOINING_WORDS, "Joining the live session…");
  assert.equal(RELOAD_LABEL, "Reload to join");
  assert.equal(rowLabel({ phase: "starting", people: [], dot: "connecting" }), JOINING_WORDS);
});

function panelRig(copy: (t: string) => Promise<boolean> = async () => true) {
  const d = new Window().document as unknown as Document;
  const said: string[] = [];
  const timers: (() => void)[] = [];
  const p = livePanel(d, { start: () => said.push("start"), stop: () => said.push("stop"), leave: () => said.push("leave"), remove: (m) => said.push(`remove ${m}`), copy, closed: () => said.push("closed"), later: (_ms, run) => void timers.push(run) });
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => d.querySelector(sel) as T;
  return { d, p, said, timers, $ };
}

test("the panel's structure: ids, classes and aria, by hand", () => {
  const { p, $ } = panelRig();
  const dialog = p.element as HTMLElement;
  assert.equal(dialog.tagName, "DIALOG");
  assert.equal(dialog.id, "live");
  assert.equal(dialog.className, "dialog-shell live-panel");
  assert.equal(dialog.getAttribute("aria-labelledby"), "live-title");
  assert.equal($("#live-title").tagName, "H2");
  assert.equal($("#live-title").textContent, LIVE_TITLE);
  assert.equal($("#live-close").textContent, "Close");
  assert.equal($("#live-close").className, "dialog-shell-button dialog-shell-close");
  assert.equal($("#live-start").className, "dialog-shell-button dialog-shell-main");
  assert.equal($("#live-start").getAttribute("type"), "button");
  assert.deepEqual([...dialog.querySelectorAll(".live-intro > p")].map((e) => e.textContent), [LIVE_NOTE, LIVE_PEN_NOTE]);
  const link = $<HTMLInputElement>("#live-link");
  assert.equal(link.className, "live-link");
  assert.equal(link.readOnly, true);
  assert.equal(link.type, "text");
  assert.equal(link.getAttribute("aria-label"), "Join link");
  assert.equal($("#live-copy").className, "dialog-shell-button dialog-shell-main");
  assert.equal($("#live-copy").textContent, COPY_LABEL);
  assert.equal(dialog.querySelector(".live-link-row + .live-note")!.textContent, "Anyone with this link can join and watch. Send it only to people you design with.");
  assert.equal($("#live-here").className, "live-heading");
  assert.equal($("#live-list").className, "live-list");
  assert.equal($("#live-list").getAttribute("aria-labelledby"), "live-here");
  assert.equal($("#live-end").className, "dialog-shell-button", "Stop asks first, so only its yes is red");
  assert.equal($("#live-ask").className, "live-ask");
  assert.equal($("#live-ask").hidden, true);
  assert.equal(dialog.querySelector(".live-ask-words")!.tagName, "P");
  assert.equal($("#live-ask-yes").className, "dialog-shell-button dialog-shell-danger");
  assert.equal($("#live-ask-no").className, "dialog-shell-button");
  assert.equal($("#live-ask-no").textContent, "Keep going");
  assert.equal($("#live-status").className, "live-status");
  assert.equal($("#live-status").getAttribute("role"), "status");
  assert.ok(dialog.querySelector(".dialog-shell-head > #live-title + #live-close"));
  assert.ok(dialog.querySelector(".dialog-shell-foot > #live-end"));
  for (const b of ["#live-copy", "#live-end", "#live-ask-yes", "#live-ask-no", "#live-close"]) assert.equal($(b).getAttribute("type"), "button", b);
});

test("a person's row in the panel: avatar, initials, pen badge, words, Remove with its label", () => {
  const { p, $ } = panelRig();
  p.render(owner());
  const rows = [...$("#live-list").children] as HTMLElement[];
  assert.equal(rows[0].className, "live-person");
  assert.equal(rows[0].dataset.person, id(1));
  const face = rows[0].querySelector(".live-avatar") as HTMLElement;
  assert.equal(face.getAttribute("aria-hidden"), "true");
  assert.ok(face.classList.contains("live-has-pen"));
  assert.equal(face.querySelector(".live-initials")!.textContent, "P1");
  assert.ok(face.querySelector(".live-initials + .live-pen-badge"));
  assert.equal(rows[0].querySelector(".live-who")!.textContent, "P1 (you, started it, has the pen)");
  assert.equal(rows[0].querySelector(".live-remove"), null);
  assert.equal((rows[1].querySelector(".live-avatar") as HTMLElement).classList.contains("live-has-pen"), false);
  const remove = rows[1].querySelector(".live-remove") as HTMLButtonElement;
  assert.equal(remove.className, "dialog-shell-button live-remove");
  assert.equal(remove.textContent, "Remove");
  assert.equal(remove.getAttribute("aria-label"), "Remove Sam");
  assert.equal(remove.getAttribute("type"), "button");
  assert.equal(remove.disabled, false);
  assert.equal($("#live-end").hidden, false);
  assert.equal($("#live-start").getAttribute("aria-busy"), "false");
  p.render(owner({ busy: true }));
  assert.equal(($("#live-list").children[1].querySelector(".live-remove") as HTMLButtonElement).disabled, true);
});

test("the link field follows the view, and selects itself when focused", () => {
  const { p, $, d } = panelRig();
  p.render(owner());
  const link = $<HTMLInputElement>("#live-link");
  assert.equal(link.value, LINK);
  p.render(owner({ link: `${LINK.slice(0, -2)}cd` }));
  assert.equal(link.value, `${LINK.slice(0, -2)}cd`);
  let selected = 0;
  link.select = () => void selected++;
  link.dispatchEvent(new (d.defaultView as unknown as typeof globalThis).Event("focus"));
  assert.equal(selected, 1);
});

test("Copy link with no link does nothing; an older copy's answer is ignored", async () => {
  const answers: ((ok: boolean) => void)[] = [];
  const copies: string[] = [];
  const { p, $, timers } = panelRig((t) => (copies.push(t), new Promise((r) => answers.push(r))));
  p.render({ ...owner(), link: null });
  $("#live-copy").click();
  assert.deepEqual(copies, []);
  p.render(owner());
  $("#live-copy").click();
  $("#live-copy").click();
  answers[1](true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal($("#live-copy").textContent, COPIED_LABEL);
  assert.ok($("#live-copy").classList.contains("live-done"));
  answers[0](false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal($("#live-status").hidden, true, "the first press's refusal came too late to matter");
  assert.equal(timers.length, 1);
  timers[0]();
  assert.equal($("#live-copy").textContent, COPY_LABEL);
  assert.equal($("#live-copy").classList.contains("live-done"), false);
});

test("Yes with nothing asked does nothing; a click outside the panel closes it, inside does not", (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => (clock += 1000)); // each press well after it opened (backdrop.ts)
  const { p, $, said, d } = panelRig();
  p.render(owner());
  p.show();
  $("#live-ask-yes").click();
  assert.deepEqual(said, []);
  const dialog = p.element as HTMLDialogElement;
  dialog.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400, x: 100, y: 100, width: 400, height: 300, toJSON() {} }) as DOMRect;
  const click = (x: number, y: number, target: EventTarget = dialog) => {
    for (const type of ["pointerdown", "click"]) target.dispatchEvent(new (d.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
  };
  click(300, 200);
  click(100, 100);
  click(500, 400);
  click(50, 50, $("#live-title"));
  assert.equal(p.open, true, "inside the box, on its edges, or on a part of it");
  click(99, 200);
  assert.equal(p.open, false);
  assert.deepEqual(said, ["closed"]);
  p.show();
  click(300, 401);
  assert.equal(p.open, false);
  p.show();
  click(501, 200);
  assert.equal(p.open, false);
  p.show();
  click(300, 99);
  assert.equal(p.open, false);
});

test("showing twice keeps one open panel", () => {
  const { p } = panelRig();
  p.show();
  p.show();
  assert.equal(p.open, true);
});

function rowRig() {
  const d = new Window().document as unknown as Document;
  const row = livePeople(d, { open() {}, reload() {} });
  d.body.append(row.element);
  return { d, row, $: (s: string) => d.querySelector(s) as HTMLElement };
}

test("the row's structure: ids, classes and aria, by hand", () => {
  const { row, $ } = rowRig();
  assert.equal(row.element.id, "live-people");
  assert.equal(row.element.className, "live-people");
  assert.equal(row.element.hidden, true, "hidden before anything renders");
  assert.equal($("#live-people-open").className, "live-people-open");
  assert.equal($("#live-people-open").getAttribute("type"), "button");
  assert.equal($(".live-dot").getAttribute("aria-hidden"), "true");
  assert.equal($(".live-faces").getAttribute("aria-hidden"), "true");
  assert.equal($(".live-joining").textContent, "Joining…");
  assert.equal($("#live-reload").className, "live-reload");
  assert.equal($("#live-reload").getAttribute("type"), "button");
  assert.equal($("#live-reload").textContent, RELOAD_LABEL);
  assert.equal($("#live-reload").title, "Reload this page to get the version of SpindleLabs the others have, then you can join in");
  assert.equal($("#live-reload").hidden, true, "hidden before anything renders");
  assert.ok($("#live-people > #live-people-open > .live-dot + .live-faces + .live-joining"));
  row.render({ phase: "on", people: [person(1), person(2), person(3), person(4), person(5)], dot: "live" });
  assert.equal($(".live-more").className, "live-avatar live-more");
  assert.equal($(".live-more").textContent, "+1");
  const c = $(".live-faces > .live-avatar");
  assert.equal(c.className, "live-avatar live-arrive");
  assert.ok(c.querySelector(".live-initials + .live-pen-badge"));
  row.render({ phase: "joining", people: [], dot: "live" });
  assert.equal(row.element.dataset.dot, "connecting", "joining always shows connecting");
  assert.equal(row.element.dataset.phase, "joining");
});

test("the arrive animation is taken off once it has played, and only once", () => {
  const { row, $, d } = rowRig();
  row.render({ phase: "on", people: [person(1)], dot: "live" });
  const c = $(".live-faces > .live-avatar");
  c.dispatchEvent(new (d.defaultView as unknown as typeof globalThis).Event("animationend"));
  assert.equal(c.classList.contains("live-arrive"), false);
  c.classList.add("live-arrive");
  c.dispatchEvent(new (d.defaultView as unknown as typeof globalThis).Event("animationend"));
  assert.equal(c.classList.contains("live-arrive"), true, "the listener ran once");
});

test("someone who leaves and comes back arrives again as new", () => {
  const { row, $, d } = rowRig();
  row.render({ phase: "on", people: [person(1), person(2)], dot: "live" });
  const first = $(`[data-person="${id(2)}"]`);
  first.dispatchEvent(new (d.defaultView as unknown as typeof globalThis).Event("animationend"));
  row.render({ phase: "on", people: [person(1)], dot: "live" });
  row.render({ phase: "on", people: [person(1), person(2)], dot: "live" });
  const again = $(`[data-person="${id(2)}"]`);
  assert.notEqual(again, first);
  assert.ok(again.classList.contains("live-arrive"));
});

test("a me ring and a moved pen badge follow the view", () => {
  const { row, $ } = rowRig();
  row.render({ phase: "on", people: [person(1, { me: true, pen: true }), person(2)], dot: "live" });
  const a = $(`[data-person="${id(1)}"]`);
  const b = $(`[data-person="${id(2)}"]`);
  assert.ok(a.classList.contains("live-me") && a.classList.contains("live-has-pen"));
  row.render({ phase: "on", people: [person(1, { me: true }), person(2, { pen: true })], dot: "live" });
  assert.equal(a.classList.contains("live-has-pen"), false);
  assert.ok(b.classList.contains("live-has-pen"));
  assert.equal(b.classList.contains("live-me"), false);
});

test("Close closes once; closing a closed panel tells nobody", () => {
  const { p, $, said } = panelRig();
  p.show();
  $("#live-close").click();
  assert.equal(p.open, false);
  p.close();
  $("#live-close").click();
  assert.deepEqual(said, ["closed"]);
});

test("a row's colour, and an empty status line when there are no words", () => {
  const { p, $ } = panelRig();
  p.render(owner({ people: [person(1, { me: true, owner: true, colour: 3 })] }));
  assert.equal(($("#live-list .live-avatar") as HTMLElement).style.getPropertyValue("--live-colour"), LIVE_COLOURS[3]);
  assert.equal($("#live-status").textContent, "");
  assert.equal($("#live-status").hidden, true);
});

test("without a timer given, Copied goes back after 1.6 s of the page's own clock", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const d = new Window().document as unknown as Document;
    const p = livePanel(d, { start() {}, stop() {}, leave() {}, remove() {}, copy: async () => true, closed() {} });
    p.render(owner());
    (d.querySelector("#live-copy") as HTMLElement).click();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    assert.equal(d.querySelector("#live-copy")!.textContent, COPIED_LABEL);
    mock.timers.tick(COPIED_MS - 1);
    assert.equal(d.querySelector("#live-copy")!.textContent, COPIED_LABEL);
    mock.timers.tick(1);
    assert.equal(d.querySelector("#live-copy")!.textContent, COPY_LABEL);
  } finally {
    mock.timers.reset();
  }
});
