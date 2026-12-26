// Sharing links (share.ts): the words, and both dialogs in a real DOM (happy-dom). The shared view: Open my own copy
// opens and closes, a refusal says why and stays, Report sends the chosen reason and says each answer, and the view
// tells the shell when it closes. The Share dialog: Make a link copies the new link and puts it at the top, the address is
// written out only when it couldn't be copied, a refusal is said, Turn off asks first in the row's place. A link that
// can't be opened says why and offers what helps. The real app in Chromium: apps/fission/e2e/share.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COPY_REFUSED, LINK_COPIED, NO_LINKS, REPORT_ANSWERS, REPORT_KIND_WORDS, SHARE_REFUSALS, SHARE_TERMS_PLACEHOLDER, SHARED_TROUBLE_WORDS, shareDialog, sharedProblem, type SharedTrouble, sharedView, turnOffQuestion, type ShareLinkRow } from "../src/share.ts";

const { Window } = await import("happy-dom");
const NOW = new Date(Date.UTC(2026, 11, 1, 12, 0, 0));
const doc = () => new Window().document as unknown as Document;
const tick = () => new Promise((r) => setTimeout(r, 0));
const click = async (d: Document, sel: string) => {
  (d.querySelector(sel) as HTMLElement).click();
  await tick();
  await tick();
};

test("hand-worked: the report reasons are the database's eight, each with words, and each answer has words", () => {
  // supabase/migrations/20261111120000_shares.sql: copied, weapon, sexual, hateful, illegal, not-a-design, personal-info, other.
  assert.deepEqual(REPORT_KIND_WORDS.map(([k]) => k), ["copied", "weapon", "sexual", "hateful", "illegal", "not-a-design", "personal-info", "other"]);
  assert.ok(REPORT_KIND_WORDS.every(([, w]) => w.length > 5));
  assert.deepEqual(Object.keys(REPORT_ANSWERS).sort(), ["bad", "enough", "gone", "held", "kept", "off", "own"]);
  assert.deepEqual(Object.keys(SHARE_REFUSALS).sort(), ["daily", "full", "held", "off", "too-big"]);
  assert.match(SHARE_REFUSALS["daily"] ?? "", /20 links/);
  assert.match(SHARE_TERMS_PLACEHOLDER, /not yet checked by a lawyer/, "the terms say they are a placeholder");
  assert.equal(turnOffQuestion("Box"), "Turn off the link to “Box”? Nobody can open it again, and its copy is deleted. This can't be undone.");
});

function sharedParts(over: Partial<Parameters<typeof sharedView>[2]> = {}) {
  const log: string[] = [];
  const parts = {
    openCopy: async () => void log.push("open"),
    report: async (kind: string, reason: string) => (log.push(`report ${kind} ${reason}`), "kept"),
    closed: () => void log.push("closed"),
    now: () => NOW,
    ...over,
  };
  return { parts, log };
}

test("the shared view: Open my own copy opens it and closes; the shell is told once", async () => {
  const d = doc();
  const { parts, log } = sharedParts();
  const v = sharedView(d, { name: "Bracket", picture: null, createdAt: new Date(NOW.getTime() - 5 * 60_000) }, parts);
  await v.show();
  assert.equal(d.getElementById("shared-name")?.textContent, "Bracket");
  await click(d, "#shared-open");
  assert.deepEqual(log, ["open", "closed"]);
  assert.equal(v.open, false);
});

test("a refused copy says why, stays open and does not tell the shell it closed", async () => {
  const d = doc();
  const { parts, log } = sharedParts({ openCopy: async () => { throw new Error("it is damaged"); } });
  const v = sharedView(d, { name: "", picture: null, createdAt: NOW }, parts);
  await v.show();
  assert.equal(d.getElementById("shared-name")?.textContent, "Untitled");
  await click(d, "#shared-open");
  assert.equal(d.getElementById("shared-status")?.textContent, "It is damaged");
  assert.ok(d.getElementById("shared-status")?.classList.contains("bad"));
  assert.equal(v.open, true);
  assert.deepEqual(log, []);
});

test("Report: the form is hidden until asked, sends the reason and details cut to 1,000, and says each answer", async () => {
  const d = doc();
  let answer = "kept";
  const { parts, log } = sharedParts({ report: async (k, r) => (log.push(`${k}:${r.length}`), answer) });
  const v = sharedView(d, { name: "x", picture: null, createdAt: NOW }, parts);
  await v.show();
  assert.equal((d.getElementById("shared-report-form") as HTMLElement).hidden, true);
  await click(d, "#shared-report");
  assert.equal((d.getElementById("shared-report-form") as HTMLElement).hidden, false);
  (d.getElementById("shared-report-kind") as HTMLSelectElement).value = "illegal";
  (d.getElementById("shared-report-reason") as HTMLTextAreaElement).value = "y".repeat(1100); // 1.1 x 1000: cut
  await click(d, "#shared-report-send");
  assert.deepEqual(log, ["illegal:1000"]);
  assert.equal(d.getElementById("shared-status")?.textContent, REPORT_ANSWERS["kept"]);
  assert.equal((d.getElementById("shared-report-form") as HTMLElement).hidden, true, "a kept report puts the form away");
  for (const a of ["gone", "enough", "bad", "own", "held", "off"]) {
    answer = a;
    await click(d, "#shared-report");
    await click(d, "#shared-report-send");
    assert.equal(d.getElementById("shared-status")?.textContent, REPORT_ANSWERS[a], a);
    assert.ok(d.getElementById("shared-status")?.classList.contains("bad"), `${a} is not a success`);
  }
});

function shareParts(rows: ShareLinkRow[], over: Partial<Parameters<typeof shareDialog>[1]> = {}) {
  const log: string[] = [];
  const parts = {
    name: () => "Box",
    make: async () => (rows.unshift({ id: "i1", name: "Box", picture: null, createdAt: NOW, removedAt: null }), "https://x.test/?share=i1"),
    list: async () => [...rows],
    addressOf: (id: string) => `https://x.test/?share=${id}`,
    turnOff: async (id: string) => void (log.push(`off ${id}`), rows.splice(0, rows.length, ...rows.filter((r) => r.id !== id))),
    copy: async (t: string) => (log.push(`copy ${t}`), true),
    now: () => NOW,
    ...over,
  };
  return { parts, log };
}

test("the Share dialog: says there are no links; Make a link copies it at once and lists it first, marked; Copy link copies a row's", async () => {
  const d = doc();
  const old: ShareLinkRow = { id: "i0", name: "Gear", picture: null, createdAt: new Date(NOW.getTime() - 5 * 60_000), removedAt: null };
  const rows: ShareLinkRow[] = [];
  const { parts, log } = shareParts(rows);
  const s = shareDialog(d, parts);
  await s.show();
  await tick();
  assert.equal(d.getElementById("share-status")?.textContent, NO_LINKS);
  assert.equal(d.querySelectorAll("#share .dialog-shell-main").length, 1, "one main button");
  rows.push(old);
  await click(d, "#share-make");
  assert.deepEqual(log, ["copy https://x.test/?share=i1"], "copied without another press");
  assert.equal(d.getElementById("share-status")?.textContent, LINK_COPIED);
  assert.equal(d.getElementById("share-address"), null, "a copied link needs no box");
  const items = [...d.querySelectorAll<HTMLElement>("#share-items .share-item")];
  assert.deepEqual(items.map((i) => [i.dataset.id, i.dataset.fresh]), [["i1", "true"], ["i0", undefined]]);
  assert.deepEqual(items.map((i) => i.querySelector(".share-item-when")?.textContent), ["Made just now", "Made 5 minutes ago"]);
  await click(d, '[data-id="i0"] .share-item-copy');
  assert.deepEqual(log, ["copy https://x.test/?share=i1", "copy https://x.test/?share=i0"]);
});

test("a link the browser won't copy is written out in full to copy by hand, and goes once a copy works", async () => {
  const d = doc();
  let works = false;
  const { parts } = shareParts([], { copy: async () => works });
  await shareDialog(d, parts).show();
  await click(d, "#share-make");
  assert.equal((d.getElementById("share-address") as HTMLInputElement).value, "https://x.test/?share=i1");
  assert.equal(d.getElementById("share-status")?.textContent, COPY_REFUSED);
  assert.ok(d.getElementById("share-status")?.classList.contains("bad"));
  works = true;
  await click(d, ".share-item-copy");
  assert.equal(d.getElementById("share-address"), null);
  assert.equal(d.getElementById("share-status")?.textContent, LINK_COPIED);
});

test("a link made while the list can't be read is still given: written out, with why the list is missing", async () => {
  const d = doc();
  const { parts } = shareParts([], { list: async () => { throw new Error("offline"); } });
  await shareDialog(d, parts).show();
  await click(d, "#share-make");
  assert.equal((d.getElementById("share-address") as HTMLInputElement).value, "https://x.test/?share=i1");
  assert.match(d.getElementById("share-status")?.textContent ?? "", /can't be listed right now/);
});

test("a refused link says why and makes nothing", async () => {
  const d = doc();
  const { parts } = shareParts([], { make: async () => { throw new Error(SHARE_REFUSALS["full"]); } });
  const s = shareDialog(d, parts);
  await s.show();
  await click(d, "#share-make");
  assert.match(d.getElementById("share-status")?.textContent ?? "", /as many links on/);
  assert.equal(d.getElementById("share-address"), null);
});

test("Turn off asks first: Keep it on does nothing, Turn off does it and the row goes; a taken-down link says so and has no Copy", async () => {
  const d = doc();
  const { parts, log } = shareParts([
    { id: "a", name: "One", picture: null, createdAt: NOW, removedAt: null },
    { id: "b", name: "Two", picture: null, createdAt: NOW, removedAt: NOW },
  ]);
  const s = shareDialog(d, parts);
  await s.show();
  await tick();
  assert.match(d.querySelector('[data-id="b"] .share-item-when')?.textContent ?? "", /taken down after a report/);
  assert.equal(d.querySelector('[data-id="b"] .share-item-copy'), null);
  await click(d, '[data-id="a"] .share-item-off');
  assert.equal(d.querySelector(".share-item-question")?.textContent, turnOffQuestion("One"));
  assert.equal(d.querySelector('[data-id="a"] .share-item-name'), null, "the question takes the row's place");
  assert.ok(d.activeElement?.classList.contains("share-item-keep"), "the safe answer has the focus");
  await click(d, ".share-item-keep");
  assert.deepEqual(log, []);
  assert.equal(d.querySelector('[data-id="a"] .share-item-name')?.textContent, "One", "the row is back");
  assert.ok(d.activeElement?.classList.contains("share-item-off"), "with the focus where it was");
  await click(d, '[data-id="a"] .share-item-off');
  await click(d, ".share-item-off-sure");
  assert.deepEqual(log, ["off a"]);
  assert.equal(d.querySelector('[data-id="a"]'), null);
});

test("a list that can't be read says why", async () => {
  const d = doc();
  const { parts } = shareParts([], { list: async () => { throw new Error("offline"); } });
  const s = shareDialog(d, parts);
  await s.show();
  await tick();
  assert.equal(d.getElementById("share-status")?.textContent, "Your links can't be listed right now. offline");
});

test("My links (links only): lists the links, has no Make a link and no terms, its ids never clash with the Share dialog's, and Turn off asks first", async () => {
  const d = doc();
  const row = (id: string, name: string): ShareLinkRow => ({ id, name, picture: null, createdAt: NOW, removedAt: null });
  const { parts, log } = shareParts([row("i1", "Box"), row("i2", "Gear")]);
  shareDialog(d, parts); // the Share dialog beside it in the same page
  const mine = shareDialog(d, parts, { linksOnly: true });
  await mine.show();
  await tick();
  assert.equal(mine.element.id, "my-links");
  assert.equal(d.querySelectorAll("#my-links-items .share-item").length, 2);
  assert.equal(d.querySelector("#my-links-make"), null, "no way to make a link here");
  assert.equal(d.querySelector("#my-links-terms"), null);
  assert.equal(d.querySelector("#my-links #share-make"), null, "nothing of the Share dialog inside it");
  assert.equal(new Set([...d.querySelectorAll("[id]")].map((e) => e.id)).size, d.querySelectorAll("[id]").length, "every id is unique");
  await click(d, "#my-links .share-item-off");
  assert.match(d.querySelector("#my-links .share-item-question")?.textContent ?? "", /Turn off the link to “Box”\?/);
  await click(d, "#my-links .share-item-keep");
  assert.deepEqual(log.filter((l) => l.startsWith("off")), [], "Keep it on turns nothing off");
});

test("regression: the shared view says when the link was made in plain words, never “shared Saved just now”", async () => {
  const parts = { openCopy: async () => {}, report: async () => "kept", closed: () => {} };
  const words = async (createdAt: Date) => {
    const d = new (await import("happy-dom")).Window().document as unknown as Document;
    sharedView(d, { name: "Box", picture: null, createdAt }, { ...parts, now: () => NOW });
    return d.querySelector("#shared .share-note")?.textContent ?? "";
  };
  assert.match(await words(NOW), /^A frozen copy, shared just now\./);
  // NOW is 12:00; 5 minutes before is 11:55.
  assert.match(await words(new Date(NOW.getTime() - 5 * 60_000)), /^A frozen copy, shared 5 minutes ago\./);
  // Two days before: a date, said with "on".
  assert.match(await words(new Date(NOW.getTime() - 2 * 86_400_000)), /^A frozen copy, shared on \S/);
  assert.doesNotMatch(await words(NOW), /Saved/);
});

test("a link that can't be opened: gone offers a new design, trouble offers Try again, and neither asks anyone to sign in", async () => {
  const rig = (why: SharedTrouble, answers: (true | SharedTrouble)[] = []) => {
    const d = doc();
    const log: string[] = [];
    const box = sharedProblem(d, why, { again: async () => (log.push("again"), answers.shift()!), startNew: async () => void log.push("new"), closed: () => void log.push("closed") });
    return { d, log, box, title: () => d.getElementById("shared-problem-title")?.textContent, go: () => d.getElementById("shared-problem-go")! };
  };
  const gone = rig("gone");
  await gone.box.show();
  assert.equal(gone.title(), SHARED_TROUBLE_WORDS.gone.title);
  assert.equal(gone.go().textContent, "Start a new design");
  assert.doesNotMatch(gone.box.element.textContent ?? "", /sign in/i);
  await click(gone.d, "#shared-problem-go");
  assert.deepEqual([gone.log, gone.box.open], [["closed", "new"], false]);

  // Offline, then the link turns out to be gone: the same box says so and offers what helps now.
  const off = rig("offline", ["trouble", "gone"]);
  await off.box.show();
  assert.equal(off.go().textContent, "Try again");
  await click(off.d, "#shared-problem-go");
  assert.equal(off.d.getElementById("shared-problem-status")?.textContent, SHARED_TROUBLE_WORDS.trouble.words);
  assert.equal(off.go().textContent, "Try again");
  await click(off.d, "#shared-problem-go");
  assert.equal(off.title(), SHARED_TROUBLE_WORDS.gone.title);
  assert.equal(off.go().textContent, "Start a new design");
  assert.deepEqual([off.log, off.box.open], [["again", "again"], true]);

  const back = rig("offline", [true]);
  await back.box.show();
  await click(back.d, "#shared-problem-go");
  assert.equal(back.box.open, false, "opened: the box is done");
});
