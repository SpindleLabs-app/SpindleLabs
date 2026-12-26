// TestLab's results card (results.ts): the set-up that was tested and its verdict at a glance, readable in a screenshot
// and copied as text; the full detail stays behind "How it was worked out". Each expected value worked by hand beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { materialLibrary, type StableId, type StressTestResult } from "@fission/core";
import { FROM_CHECK } from "../src/run.ts";
import { BEND_OVERLAY, cardLimitWords, cardLines, fineResultOf, limitWords, LIMITS_WORDS, meansWords, pushedWords, REST_WORDS, RESULT_OVERLAY, resultOf, resultOverlays, resultSection, SCOPE_LINK, shareWords, summaryText, THIN_WORDS, verdictWords, type RunSetUp } from "../src/results.ts";
import { SUGGESTS } from "./shape-words.ts";
import { loadWords, type Load } from "../src/study.ts";
import type { RunRecord } from "../src/test-file.ts";

const { Window } = await import("happy-dom");

const face = (label: string) => ({ ref: { kind: "face" as const, id: label as StableId }, label });
const load = (l: Partial<Load>): Load => ({ id: "load-1", faces: [face("Top face")], amount: 9800, unit: "N", direction: "down", ...l });
const pla = { name: "PLA", mechanical: materialLibrary().get("pla")!.mechanical! };
const steel = { name: "Steel", mechanical: materialLibrary().get("steel-a36")!.mechanical! };

/** An answer with the given safety factor, biggest stress (MPa) and biggest bend (mm). */
function answer(safetyFactor: number | null, maxVonMises: number, maxDisplacement: number): StressTestResult {
  return {
    points: [0, 0, 0, 100, 0, 0, 100, 10, 0],
    triangles: [0, 1, 2],
    triangleFaces: [3],
    displacement: [0, 0, 0, maxDisplacement, 0, 0, maxDisplacement, 0, 0],
    vonMises: [maxVonMises, maxVonMises, 0],
    maxDisplacement,
    maxDisplacementAt: [100, 0, 0],
    maxVonMises,
    maxVonMisesAt: [0, 0, 0],
    // Pulled along one line, the largest tension is the von Mises stress itself.
    maxPrincipal: maxVonMises,
    maxPrincipalAt: [0, 0, 0],
    safetyFactor,
    applied: [0, 0, -9800],
    reaction: [0, 0, 9800],
    size: 5,
    nodes: 3,
    elements: 1,
    worstQuality: 0.5,
    method: "direct",
    iterations: 1,
    relativeResidual: 1e-12,
  };
}

/** Ben's run (19 Nov): Body 1 in PLA, 9,800 N down on its top, held by a face on the same side: SF 0.182, 192 MPa, 8.03 mm. */
const bens: RunSetUp = { body: "Body 1", held: [face("Top face 2")], loads: [load({})] };

test("Ben's run: 'Would break', where it is pushed and held, the material, and where it would start to break, with no numbers past breaking", () => {
  const r = resultOf(answer(0.182, 192, 8.03), pla, bens);
  assert.equal(verdictWords(r), "Would break");
  // The answer is linear: every stress grows in step with the loads. The biggest stress reaches the strength when the
  // loads are SF times what they are: 0.182 × 9,800 N = 1,783.6 N, to three figures 1,780 N.
  assert.equal(limitWords(r), "It would start to break at about 1,780 N.");
  assert.deepEqual(cardLines(r), [
    { label: "Part", words: "Body 1" },
    { label: "Made of", words: "PLA, printed" },
    { label: "Pushed", words: "9,800 N down on Top face" },
    { label: "Held", words: "Top face 2" },
  ]);
  assert.equal(
    summaryText(r),
    ["TestLab result: Would break (safety factor 0.182)", "Part: Body 1", "Made of: PLA, printed", "Pushed: 9,800 N down on Top face", "Held: Top face 2", "It would start to break at about 1,780 N.", "Linear static estimate: no own weight, buckling, fatigue, contact, big bends or impacts.", "An estimate, not a promise."].join("\n"),
  );
  // An out-of-date result's summary says so on its second line (bug-reports #33, A4-6), as the card's heading does.
  assert.deepEqual(summaryText(r, true).split("\n").slice(0, 2), ["TestLab result: Would break (safety factor 0.182)", "Out of date: the design changed since this was run."]);
  assert.equal(summaryText(r, true).split("\n").length, summaryText(r).split("\n").length + 1);
  // Past breaking the linear 192 MPa and 8.03 mm are not real: the card never shows them, the details say why.
  const doc = new Window().document as unknown as Document;
  const box = resultSection(doc, r, "stress", false, () => {});
  const card = box.querySelector(".testlab-results-card")!;
  assert.equal(card.querySelector(".testlab-results-verdict")!.textContent, "Would break");
  assert.equal(card.querySelector(".testlab-results-verdict")!.getAttribute("data-band"), "fails");
  assert.equal(card.querySelector(".testlab-results-factor-value")!.textContent, "0.182");
  assert.doesNotMatch(card.textContent!, /192|8\.03/);
  assert.equal(card.querySelector(".testlab-results-limit")!.textContent, "It would start to break at about 1,780 N, about 18% of this load.");
  const how = box.querySelector("details.testlab-results-how")!;
  assert.match(how.textContent!, /Worked out as if the part stayed in one piece: it would break before these loads are reached, so the bend and stress below are bigger than a real part would show\./);
  assert.match(how.textContent!, /Biggest bend8\.03 mm/);
});

test("the limit by hand in each unit, for metals 'bend for good', and with more than one load as a multiple of them", () => {
  // Steel (yield) 5 kg hanging, SF 23.4: 5 × 23.4 = 117 kg.
  const kg = resultOf(answer(23.4, 10, 0.004), steel, { body: "Bracket", held: [face("Back face")], loads: [load({ amount: 5, unit: "kg" })] });
  assert.equal(verdictWords(kg), "Holds");
  assert.equal(limitWords(kg), "It could take about 117 kg before it starts to bend for good.");
  // 5 kg hanging is 5 × 9.80665 = 49.03 N, said to three figures.
  assert.equal(pushedWords(kg.setUp.loads[0]), "5 kg hanging (49.0 N) down on Top face");
  // A pressure of 20 kPa square into two faces, SF 0.5: 20 × 0.5 = 10 kPa.
  const kpa = resultOf(answer(0.5, 70, 1), pla, { body: "Lid", held: [face("A"), face("B"), face("C")], loads: [load({ amount: 20, unit: "kPa", direction: "into", faces: [face("Top face"), face("Side face")] })] });
  assert.equal(limitWords(kpa), "It would start to break at about 10 kPa.");
  assert.equal(pushedWords(kpa.setUp.loads[0]), "20 kPa pressing square into Top face and Side face");
  assert.equal(cardLines(kpa)[3].words, "A, B and C");
  // A force square into a face: no direction word of its own.
  assert.equal(pushedWords(load({ direction: "into" })), "9,800 N square into Top face");
  // Two loads, SF 1.5: the loads could be 1.5 times what they are.
  const two = resultOf(answer(1.5, 23.3, 0.3), pla, { body: "Body 1", held: [face("Back face")], loads: [load({}), load({ id: "load-2", amount: 3, direction: "+x" })] });
  assert.equal(verdictWords(two), "Holds, just");
  assert.equal(limitWords(two), "It could take about 1.5 times these loads before it starts to break.");
  assert.deepEqual(cardLines(two).filter((l) => l.label === "Pushed").map((l) => l.words), ["9,800 N down on Top face", "3 N along +X on Top face"]);
  // Nothing stressed: no limit to speak of. A factor over 1,000: said as such, not as a huge number.
  assert.equal(limitWords(resultOf(answer(null, 0, 0), pla, bens)), null);
  assert.equal(verdictWords(resultOf(answer(null, 0, 0), pla, bens)), "Holds");
  assert.equal(limitWords(resultOf(answer(5000, 0.007, 0.0001), pla, bens)), "It could take over 1,000 times these loads before it starts to break.");
});

test("the verdict either side of the bands' edges: 0.9 and 1.1 of 1, 0.9 and 1.1 of 2", () => {
  const v = (sf: number) => verdictWords(resultOf(answer(sf, 35 / sf, 1), pla, bens));
  assert.equal(v(0.9), "Would break");
  assert.equal(v(1.1), "Holds, just");
  assert.equal(v(1.8), "Holds, just");
  assert.equal(v(2.2), "Holds");
});

test("a part that holds shows its biggest bend on the card, and no past-breaking note in the details", () => {
  const r = resultOf(answer(3.5, 10, 0.002), pla, bens);
  const doc = new Window().document as unknown as Document;
  const box = resultSection(doc, r, "stress", false, () => {});
  const card = box.querySelector(".testlab-results-card")!;
  assert.match(card.textContent!, /Bends at most 0\.002 mm\./);
  // 3.5 × 9,800 = 34,300 N.
  assert.equal(card.querySelector(".testlab-results-limit")!.textContent, "It could take about 34,300 N before it starts to break: about 3.5 times this load.");
  assert.doesNotMatch(box.textContent!, /as if the part stayed in one piece/);
});

test("Copy summary puts the card's text on the clipboard and says so; a refused clipboard is said too", async () => {
  const r = resultOf(answer(0.182, 192, 8.03), pla, bens);
  const window = new Window();
  const doc = window.document as unknown as Document;
  let copied = "";
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async (t: string) => void (copied = t) }, configurable: true });
  const box = resultSection(doc, r, "stress", false, () => {});
  (box.querySelector("[data-testlab=copy-summary]") as HTMLButtonElement).click();
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(copied, summaryText(r));
  assert.equal(box.querySelector(".testlab-results-copied")!.textContent, "Copied.");
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async () => Promise.reject(new Error("no")) }, configurable: true });
  (box.querySelector("[data-testlab=copy-summary]") as HTMLButtonElement).click();
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(box.querySelector(".testlab-results-copied")!.textContent, "Couldn't copy: select the card's words and copy them instead.");
});

// Ben (19 Nov): the one red tag "Biggest stress and bend" floated away from the dots, and the violet dot had no words at
// all. Each dot now has its own legend line in its own colour, saying which colour it is and what it marks.
test("the view's dots: one legend line each, in its dot's colour, naming the colour and what it marks", () => {
  const r = resultOf(answer(0.182, 192, 8.03), pla, bens);
  const [stress, bend] = resultOverlays(r);
  assert.equal(stress.id, RESULT_OVERLAY);
  assert.equal(stress.label, "Red dot: biggest stress");
  assert.deepEqual(stress.places!.map((p) => p.severity), ["error"]); // drawn red (core SEVERITY_COLOURS.error), its legend line red too
  assert.equal(bend.id, BEND_OVERLAY);
  assert.equal(bend.label, "Violet dot: biggest bend");
  assert.deepEqual(bend.places!.map((p) => p.severity), ["info"]); // drawn violet (SEVERITY_COLOURS.info)
  // The red dot where the kernel says the stress is biggest, (0, 0, 0): the first point, which does not move.
  assert.deepEqual("point" in stress.places![0] && stress.places![0].point, [0, 0, 0]);
  // The violet dot at (100, 0, 0) drawn moved by the bend times the drawn scale along x: 100 + 8.03 · scale.
  assert.deepEqual("point" in bend.places![0] && bend.places![0].point, [100 + 8.03 * r.scale, 0, 0]);
  assert.equal(stress.marks.length + bend.marks.length, 0, "no faces painted: the colour map is the paint");
});

test("each face the card names is a button: a tap shows that face in the view; one not found now says why instead", () => {
  // Two loads and two held faces: every face name on the card (3 pushed, 2 held) is its own button, in the card's order.
  const top = face("Top face");
  const side = face("Side of line-20 face");
  const end = face("End face");
  const back = face("Back face");
  const setUp: RunSetUp = { body: "Body 1", held: [end, back], loads: [load({ faces: [top, side] }), load({ id: "load-2", amount: 3, direction: "+x", faces: [top] })] };
  const r = resultOf(answer(1.5, 23.3, 0.3), pla, setUp);
  const doc = new Window().document as unknown as Document;
  const shown: string[] = [];
  const box = resultSection(doc, r, "stress", false, () => {}, {
    whyNot: (f) => (f.ref.id === back.ref.id ? "Back face isn't on the part after the last edit." : null),
    show: (f) => void shown.push(f.label),
  });
  const buttons = [...box.querySelectorAll<HTMLButtonElement>(".testlab-results-card button[data-testlab-face]")];
  assert.deepEqual(buttons.map((b) => b.textContent), ["Top face", "Side of line-20 face", "Top face", "End face", "Back face"]);
  // Each is a real button, named for what it does with its own words in the name (so speech and the eye agree).
  for (const b of buttons) {
    assert.equal(b.type, "button");
    assert.equal(b.getAttribute("aria-label"), `Show ${b.textContent} in the view`);
  }
  // The lines still read as before around the buttons.
  const dd = [...box.querySelectorAll(".testlab-results-setup dd")].map((d) => d.textContent);
  assert.deepEqual(dd, ["Body 1", "PLA, printed", "9,800 N down on Top face and Side of line-20 face", "3 N along +X on Top face", "End face and Back face"]);
  buttons[1].click();
  buttons[3].click();
  assert.deepEqual(shown, ["Side of line-20 face", "End face"]);
  // A face not on the part now: marked, and a tap says why where the card says things, never turns the camera to a guess.
  assert.equal(buttons[4].getAttribute("aria-disabled"), "true");
  buttons[4].click();
  assert.deepEqual(shown, ["Side of line-20 face", "End face"]);
  assert.equal(box.querySelector(".testlab-results-copied")!.textContent, "Back face isn't on the part after the last edit.");
  // Without a way to show faces (a stand-in view) the names stay plain words.
  const plain = resultSection(doc, r, "stress", false, () => {});
  assert.equal(plain.querySelectorAll("button[data-testlab-face]").length, 0);
  assert.match(plain.querySelector(".testlab-results-setup")!.textContent!, /End face and Back face/);
});

test("hand-worked (H4j): the Fine run of Check the mesh as a result: its own numbers, a card that says so, and a test file of the Fine run", () => {
  const sentNormal = { youngsModulus: 3500, strength: 35, held: [0], loads: [] } as unknown as RunRecord["sent"];
  const sentFine = { ...sentNormal, size: 2.5 } as RunRecord["sent"];
  // The Run's record keeps the project as saved, its study on Normal (H4l: the Fine file's study must say Fine).
  const project = { workspaces: { design: {}, simulate: { version: 4, studies: [{ id: "study-0", mesh: "normal" }, { id: "study-1", mesh: "normal" }] } } };
  const record = { sent: sentNormal, studyId: "study-1", project } as unknown as RunRecord;
  const run = resultOf(answer(35 / 10, 10, 1), pla, { ...bens, mesh: "normal" }, record);
  const fine = fineResultOf(run, answer(35 / 13, 13, 1.1), sentFine);
  // PLA's 35 MPa over Fine's 13 MPa: 2.6923…, to the card's two decimals 2.69 (Holds, nowhere near the band's edges).
  assert.equal(fine.answer.maxVonMises, 13);
  assert.equal(verdictWords(fine), "Holds");
  assert.equal(fine.setUp.mesh, "fine");
  assert.equal(fine.fromCheck, true);
  assert.deepEqual(cardLines(fine).at(-1), { label: "Mesh", words: FROM_CHECK });
  assert.match(summaryText(fine), /^Mesh: Fine, from Check the mesh \(not the run you made\)$/m);
  // The run's card has no such line, and the run itself is untouched.
  assert.ok(!cardLines(run).some((l) => l.label === "Mesh"));
  assert.equal(run.setUp.mesh, "normal");
  assert.equal(run.record!.sent, sentNormal);
  // Its test file re-runs the Fine test as sent; everything else from the Run's record.
  assert.equal(fine.record!.sent, sentFine);
  assert.equal(fine.record!.studyId, "study-1");
  // H4l regression: the Fine file's study says Fine (else the re-run's "same test sent" fails on the size); only that
  // study, only in the Fine file's copy: the Run's project is untouched.
  const studies = (r: RunRecord) => (r.project as typeof project).workspaces.simulate.studies.map((x) => x.mesh);
  assert.deepEqual(studies(fine.record!), ["normal", "fine"]);
  assert.deepEqual(studies(run.record!), ["normal", "normal"]);
  // A project with no such study: no file, never one whose study and test disagree.
  assert.equal(fineResultOf({ ...run, record: { ...record, studyId: "study-9" } }, answer(35 / 13, 13, 1.1), sentFine).record, null);
  // No Fine test known, or no record: no test file, never the Run's test beside Fine's answer.
  assert.equal(fineResultOf(run, answer(35 / 13, 13, 1.1), null).record, null);
  assert.equal(fineResultOf({ ...run, record: null }, answer(35 / 13, 13, 1.1), sentFine).record, null);
  // The section says which result it is.
  const doc = new Window().document as unknown as Document;
  const box = resultSection(doc, fine, "stress", false, () => {});
  assert.equal(box.querySelector("h3")!.textContent, "Fine result");
  assert.equal(box.dataset.shown, "fine");
  assert.equal(resultSection(doc, fine, "stress", true, () => {}).querySelector("h3")!.textContent, "Fine result (out of date)");
  assert.equal(resultSection(doc, run, "stress", false, () => {}).querySelector("h3")!.textContent, "Result");
});

test("a load aimed by the face the part is held at reads as the guide asked it: away from it, never as a push into it (bug-reports #67, T1-6)", () => {
  const [foot, bar] = [face("Foot face"), face("Bar face")];
  // The handle: held at its foot, pulled 50 N away from the door the foot is screwed to.
  const aim = { kind: "face" as const, face: foot, reversed: false };
  const pull = load({ faces: [bar], amount: 50, direction: aim });
  assert.equal(pushedWords(pull, [foot]), "50 N straight away from Foot face on Bar face");
  assert.equal(loadWords(pull, [foot]), "50 N straight away from Foot face on 1 face");
  assert.equal(pushedWords({ ...pull, direction: { ...aim, reversed: true } }, [foot]), "50 N straight towards Foot face on Bar face");
  // Aimed by a face that isn't held, it is square into it, as chosen.
  assert.equal(pushedWords(pull, [bar]), "50 N square into Foot face on Bar face");
  assert.equal(pushedWords(pull), "50 N square into Foot face on Bar face");
  // The card itself knows what is held.
  const lines = cardLines(resultOf(answer(2, 17.5, 1), pla, { body: "Body 1", held: [foot], loads: [pull] }));
  assert.equal(lines.find((l) => l.label === "Pushed")!.words, "50 N straight away from Foot face on Bar face");
});

test("walls too thin for the mesh: said right after the safety factor on the card and in the copied text, only then, and never as a change to make", () => {
  // A 300 × 300 × 2 sheet: 180,000 mm³ asks for ∛360 = 7.11 mm, far past 1.3 of its 2 mm; read at 25 mm it is said, at 5 not.
  const [x, y, z] = [300, 300, 2];
  const points = [0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z];
  const triangles = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  const sheet = (size: number) => resultOf({ ...answer(3, 11, 1), points, triangles, displacement: points.map(() => 0), vonMises: points.slice(0, 8).map(() => 11), triangleFaces: triangles.slice(0, 12).map(() => 0), size }, pla, bens);
  const doc = new Window().document as unknown as Document;
  const card = resultSection(doc, sheet(25), "stress", false, () => {}).querySelector(".testlab-results-card")!;
  assert.equal(card.querySelector(".testlab-results-head")!.nextElementSibling!.textContent, THIN_WORDS);
  assert.ok(summaryText(sheet(25)).split("\n").includes(THIN_WORDS));
  assert.equal(resultSection(doc, sheet(5), "stress", false, () => {}).querySelector(".testlab-thin"), null);
  assert.ok(!summaryText(sheet(5)).includes(THIN_WORDS));
  assert.doesNotMatch(THIN_WORDS, SUGGESTS);
});

test("hand-worked: the share of the load it breaks at, in plain words that never promise more than the factor", () => {
  // 0.36 is 1.08 thirds: a third, said low. 0.35 / 0.333 = 1.05. 0.182 is 0.91 of a fifth (a fifth would promise more
  // than it takes) and 1.82 tenths, so it is said as a percentage, rounded down.
  const cases: [number, string][] = [
    [0.36, "about a third of"], [0.5, "about half of"], [0.25, "about a quarter of"], [0.2, "about a fifth of"], [0.1, "about a tenth of"],
    [0.67, "about two thirds of"], [0.75, "about three quarters of"], [0.9, "about nine tenths of"],
    [0.182, "about 18% of"], [0.0579, "about 5% of"], [0.0099, "less than a hundredth of"], [0.95, "just under"], [0.999, "just under"],
  ];
  for (const [f, words] of cases) assert.equal(shareWords(f), words, String(f));
  // Every named share is at most 3% over the factor and at most a tenth under it; every percentage at or under it.
  const named: Record<string, number> = { "a tenth": 0.1, "a fifth": 0.2, "a quarter": 0.25, "a third": 1 / 3, half: 0.5, "two thirds": 2 / 3, "three quarters": 0.75, "nine tenths": 0.9 };
  for (let f = 0.01; f < 0.95; f += 0.0007) {
    const words = /^about (.*) of$/.exec(shareWords(f))![1];
    const said = words.endsWith("%") ? parseFloat(words) / 100 : named[words];
    assert.ok(said !== undefined && said <= f * (words.endsWith("%") ? 1 + 1e-9 : 1.0315), `${f}: ${words}`);
  }
});

test("hand-worked: what the safety factor means, said once and honestly at every band", () => {
  const says = (sf: number | null, material = pla, loads = [load({ amount: 5, unit: "kg" })]) => {
    const r = resultOf(answer(sf, sf === null ? 0 : 35 / sf, 1), material, { ...bens, loads });
    return [meansWords(r), cardLimitWords(r)];
  };
  const two = [load({}), load({ id: "load-2", amount: 3, direction: "+x" as const })];
  // The times said are the badge's own figure (51.87 reads 51.9), the load rounded down: 5 × 51.87 = 259.35, 259 kg.
  assert.equal(says(51.87)[1], "It could take about 259 kg before it starts to break: about 51.9 times this load.");
  // Under 1: 5 × 0.36 = 1.8 kg, a third of it.
  assert.deepEqual(says(0.36), [null, "It would start to break at about 1.8 kg, about a third of this load."]);
  assert.deepEqual(says(0.97, steel), [null, "It would start to bend for good at about 4.85 kg, just under this load."]);
  assert.deepEqual(says(0.36, pla, two), [null, "It would start to break at about a third of these loads."]);
  // Just over 1: little to spare. 5 × 1.02 = 5.1 kg.
  assert.deepEqual(says(1.02), ["It holds, but with little to spare: a weaker print or a bigger load could make it break.", "It could take about 5.1 kg before it starts to break: about 1.02 times this load."]);
  assert.deepEqual(says(1.001, steel), ["It holds, but with little to spare: a weaker piece of the material or a bigger load could make it bend for good.", "It could take about 5 kg before it starts to bend for good: about this load and no more."]);
  assert.equal(says(1, pla, two)[1], "It could take about these loads, and no more, before it starts to break.");
  // With room: 5 × 72 = 360 kg, 72 times it.
  assert.deepEqual(says(72), [null, "It could take about 360 kg before it starts to break: about 72 times this load."]);
  assert.deepEqual(says(3, pla, two), [null, "It could take about 3 times these loads before it starts to break."]);
  assert.deepEqual(says(5000), [null, "It could take over 1,000 times these loads before it starts to break."]);
  assert.deepEqual(says(null), ["Nothing in the part is stressed by these loads, so there is no safety factor to give.", null]);
  // Never a promise, never the estimate as a fact, never a change of shape.
  for (const sf of [0.05, 0.36, 0.97, 1, 1.02, 1.9, 2, 72, 5000, null]) for (const w of says(sf)) if (w !== null) {
    assert.doesNotMatch(w, SUGGESTS);
    assert.doesNotMatch(w, /\bsafe\b|stronger than it needs|strong enough/i);
  }
});

test("the card's order: verdict, thin walls, what it means, the load it takes, the bend, resting, the limits once, then Details and the buttons", () => {
  const doc = new Window().document as unknown as Document;
  // Held by two faces and pushed down, factor 1.5: every line but the thin walls' shows.
  const r = resultOf(answer(1.5, 23.3, 0.3), pla, { body: "Shelf", held: [face("A"), face("B")], loads: [load({})] });
  const card = resultSection(doc, r, "stress", false, () => {}).querySelector(".testlab-results-card")!;
  assert.deepEqual([...card.children].map((e) => e.className), ["testlab-results-head", "testlab-results-means", "testlab-results-limit", "testlab-results-bend", "testlab-rest", "testlab-results-scope", "fold testlab-results-details", "testlab-results-foot"]);
  assert.equal(card.querySelector(".testlab-rest")!.textContent, REST_WORDS);
  assert.equal(card.querySelector(".testlab-results-scope")!.textContent, `${LIMITS_WORDS} ${SCOPE_LINK}`);
  // "An estimate, not a promise" is on the card once, in sight.
  assert.equal(card.textContent!.split("An estimate, not a promise").length - 1, 1);
  // The set-up and the sum wait in the fold; nothing that warns does.
  const fold = card.querySelector<HTMLDetailsElement>("details.testlab-results-details")!;
  assert.equal(fold.open, false);
  assert.equal(fold.querySelector("summary > span")!.textContent, "Details");
  assert.ok(fold.querySelector(".testlab-results-setup") && fold.querySelector(".testlab-results-sum"));
  assert.equal(fold.querySelector(".testlab-rest, .testlab-thin, .testlab-results-scope, .testlab-results-means"), null);
});

test("a fold stays as the person left it when the panel is drawn again, for that result only", () => {
  const doc = new Window().document as unknown as Document;
  const r = resultOf(answer(3.5, 10, 0.002), pla, bens);
  const draw = (x: typeof r) => resultSection(doc, x, "stress", false, () => {}).querySelector<HTMLDetailsElement>("details.testlab-results-details")!;
  const first = draw(r);
  first.open = true;
  first.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("toggle"));
  assert.equal(draw(r).open, true, "still open after Stress or Bend is pressed");
  assert.equal(draw(resultOf(answer(3.5, 10, 0.002), pla, bens)).open, false, "a new run starts shut");
});
