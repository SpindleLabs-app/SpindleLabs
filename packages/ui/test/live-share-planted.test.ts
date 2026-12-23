// Remove with several people in the session (test audit, 22 Dec 2026): the person asked about is the one removed, who
// can't come back with the link. The first tests had one other person only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { livePanel, removeQuestion, type LivePanelView } from "../src/live-share.ts";
import type { LivePersonView } from "../src/live-people.ts";

const { Window } = await import("happy-dom");
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, name: string, first = false): LivePersonView => ({ id: id(n), name, initials: name[0], colour: n, me: first, owner: first, pen: first });
const ADA = person(1, "Ada", true);
const SAM = person(2, "Sam");
const KIM = person(3, "Kim");
const LEE = person(4, "Lee");
const view = (people: LivePersonView[]): LivePanelView => ({ phase: "on", role: "owner", designName: "Bracket", link: `https://spindlelabs.app/?live#live=${"ab".repeat(32)}`, people, words: null, busy: false });

function rig() {
  const d = new Window().document as unknown as Document;
  const removed: string[] = [];
  const nothing = () => undefined;
  const p = livePanel(d, { start: nothing, stop: nothing, leave: nothing, remove: (m) => void removed.push(m), copy: async () => true, closed: nothing, later: nothing });
  const button = (label: string) => d.querySelector(`#live-list .live-remove[aria-label="${label}"]`) as HTMLElement;
  return { d, p, removed, button };
}

test("three others here: Remove beside each one asks about and removes that one", () => {
  for (const who of [SAM, KIM, LEE]) {
    const r = rig();
    r.p.render(view([ADA, SAM, KIM, LEE]));
    r.button(`Remove ${who.name}`).click();
    assert.equal(r.d.querySelector(".live-ask-words")!.textContent, removeQuestion(who.name));
    (r.d.querySelector("#live-ask-yes") as HTMLElement).click();
    assert.deepEqual(r.removed, [who.id], who.name);
  }
});

test("someone else leaving or joining while the question stands doesn't change who is removed", () => {
  const r = rig();
  r.p.render(view([ADA, SAM, KIM]));
  r.button("Remove Kim").click();
  r.p.render(view([ADA, KIM, LEE])); // Sam left, Lee came.
  assert.equal((r.d.querySelector("#live-ask") as HTMLElement).hidden, false, "Kim is still here");
  (r.d.querySelector("#live-ask-yes") as HTMLElement).click();
  assert.deepEqual(r.removed, [KIM.id]);
});
