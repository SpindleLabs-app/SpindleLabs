// The evidence the public pages give for the kernel's quality (Ben, 2026-12-11: "AI can't confirm if the kernel is
// any good quality ... back it up with data"; and AIs reading only the mesh exports took SpindleLabs for a
// printing-only tool). The README's Measured reliability and Check it yourself, its What it's for, and llms.txt's
// Kernel facts are public claims, so they are held here:
// - the measured numbers add up (outcomes to 30,000, the pairs to the outcomes, every share to its counts) and the
//   README and llms.txt give the same ones;
// - "accuracy" means the wrong-solid count, never a build rate;
// - every Check it yourself figure is the formula worked out here, and is the figure the app's own browser check
//   (e2e/presets.mjs) waits for in the real app, so a reader repeating it sees exactly that;
// - the reference engine is described, never named (no other brands: Ben, 2026-12-11);
// - the scope is said plainly: mechanical parts, STEP written by the kernel and coming to the app;
// - every link inside the README lands on one of its headings.
// Each rule returns its problems, run on the real files (none) and on broken copies (the one it is for).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anchorOf } from "./landing-kernel.test.mjs";

const README = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
const LLMS = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");
const PRESETS = readFileSync(new URL("./presets.mjs", import.meta.url), "utf8");

const num = (s) => Number(s.replace(/,/g, ""));
/** The text from a heading to the next heading of the same or a higher level. */
const part = (text, heading) => {
  const at = text.indexOf(heading);
  if (at < 0) return "";
  const level = /^#+/.exec(heading)[0].length;
  const next = text.slice(at + heading.length).search(new RegExp(`\\n#{1,${level}} `));
  return next < 0 ? text.slice(at) : text.slice(at, at + heading.length + next);
};
/** A Markdown table's body rows as arrays of trimmed cells (bold marks dropped). */
const rows = (section) =>
  section
    .split("\n")
    .filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l))
    .slice(1)
    .map((l) => l.slice(1, -1).split("|").map((c) => c.replace(/\*\*/g, "").trim()));
/** A share as the README writes it: one decimal, or two where one would round a near-whole share to 100. */
const pct = (n, of) => (100 * n) / of;

/**
 * The pairs the README leaves out of its pair table (Ben, 2026-12-12: "leave out the poor rates for stuff that isn't
 * finished yet and just say curved booleans under development"): rod and L-plate (2,079 built, 384 refused), ball and
 * L-plate (779, 382), rod and rod (1,226, 991), ball and rod (813, 1,557), from kernel PR #474's run of 11 Dec 2026.
 * Held here so the table and these still add up to the outcome rows.
 */
export const UNLISTED = { built: 2079 + 779 + 1226 + 813, refused: 384 + 382 + 991 + 1557 };

/** The lowest built share a pair row may show: a pairing below it is still being written and is named as under development instead. */
export const LISTED_FROM = 99;

/** The measured numbers add up, and the README and llms.txt agree. */
export function numberProblems(readme, llms) {
  const out = [];
  const whole = part(readme, "### Measured reliability");
  if (!whole) return ["no Measured reliability"];
  // The mixed run of 11 Dec 2026 (the flat run before it is held by flatProblems).
  const m = whole.slice(Math.max(0, whole.indexOf("**30,000 mixed booleans")));
  if (!/\*\*30,000 mixed booleans/.test(whole)) return ["no 30,000 mixed run"];
  const [outcomes, pairs] = m.split("\n\n").filter((b) => b.trim().startsWith("|")).map(rows);
  if (!outcomes || !pairs) return ["the outcome and pair tables are missing"];
  const count = (label) => num(outcomes.find((r) => r[0].startsWith(label))?.[1] ?? "NaN");
  const built = count("Built"), refused = count("Refused"), stopped = count("Stopped"), crashed = count("Crashed"), wrong = count("Wrong");
  if (built + refused + stopped + crashed + wrong !== 30000) out.push(`the outcomes add to ${built + refused + stopped + crashed + wrong}, not 30,000`);
  for (const r of outcomes) {
    const share = Number(r[2].replace("%", ""));
    if (Math.abs(share - pct(num(r[1]), 30000)) > 0.05 + 1e-9) out.push(`${r[0]}: ${r[2]} is not ${num(r[1])} of 30,000`);
  }
  if (wrong !== 0) out.push("a wrong solid in the table");
  // The pair rows: built and refused (the box and rod row also notes its 1 stopped) add up to the outcome rows.
  const pairRows = pairs.filter((r) => !/together/.test(r[0]));
  const sum = (i) => pairRows.reduce((a, r) => a + num(/^[\d,]+/.exec(r[i])[0]), 0);
  if (sum(1) + UNLISTED.built !== built) out.push(`the pairs built add to ${sum(1) + UNLISTED.built}, not ${built}`);
  if (sum(2) + UNLISTED.refused !== refused) out.push(`the pairs refused add to ${sum(2) + UNLISTED.refused}, not ${refused}`);
  for (const r of pairRows) if (Number(r[3].replace("%", "")) < LISTED_FROM) out.push(`${r[0]}: a ${r[3]} rate shown for a pairing still being written`);
  if (!/curved booleans under development/.test(m.slice(m.indexOf("| Pair |")))) out.push("the left-out pairs aren't said to be curved booleans under development");
  for (const r of pairs) {
    const b = num(r[1]), x = num(/^[\d,]+/.exec(r[2])[0]) + (/1 stopped/.test(r[2]) ? 1 : 0);
    const share = Number(r[3].replace("%", ""));
    const places = (r[3].split(".")[1] ?? "").replace("%", "").length;
    if (Math.abs(share - pct(b, b + x)) > 0.5 * 10 ** -places + 1e-9) out.push(`${r[0]}: ${r[3]} is not ${b} of ${b + x}`);
  }
  // The same numbers in llms.txt's facts.
  const facts = part(llms, "### Kernel facts");
  if (!facts) out.push("no Kernel facts in llms.txt");
  const fmt = (n) => n.toLocaleString("en-GB");
  for (const [what, n] of [["built", built], ["refused", refused]]) {
    if (!facts.includes(fmt(n))) out.push(`llms.txt: the ${what} count ${fmt(n)} missing`);
  }
  if (!/30,000 random[^\n]*0 wrong solids/.test(facts)) out.push("llms.txt: 0 wrong solids missing");
  for (const s of ["6.04 million", "3.2 million", "708 planted bugs"]) {
    if (!facts.includes(s)) out.push(`llms.txt: ${s} missing`);
    if (!readme.replace(/ /g, " ").includes(s.replace(" planted bugs", " more planted bugs"))) out.push(`README: ${s} missing`);
  }
  const tests = /\(([\d,]+) on 11 December 2026\)/.exec(readme)?.[1];
  if (!tests || !facts.includes(`${tests} on 2026-12-11`)) out.push("the exact test count differs");
  return out;
}

/**
 * The flat-faced run (the kernel's flat-faced sweep; Ben, 2026-12-16: update the public stats when a
 * strong result lands, with enough detail that it doesn't look made up). Its outcomes add to 400,000 with no wrong
 * solid, no crash and no false refusal; the refusal reasons add to the refusals and each says why refusing is right;
 * the size bands add to both and are 320,000 everyday operations and 20,000 in each other band; the README's opening and
 * llms.txt give the same counts. A second run of 400,000 on new cases (measured again on 19 Dec after the fix of its
 * one false refusal; the kernel keeps both runs' commands and results beside its sweep) adds up too, and its false
 * refusals plus the first run's are the count said up front ("every one of those was checked as right" at none, "all
 * but N in 800,000" otherwise, and then no page may claim no false refusals); the near-flush stress run's too-cautious
 * refusals (28 of 48,000) are said, not hidden.
 */
export function flatProblems(readme, llms) {
  const out = [];
  const whole = part(readme, "### Measured reliability");
  const at = whole.indexOf("**800,000 flat-faced booleans");
  if (at < 0) return ["no 800,000 flat-faced run"];
  const f = whole.slice(at, whole.indexOf("**30,000 mixed booleans"));
  const [outcomes, reasons, bands] = f.split("\n\n").filter((b) => b.trim().startsWith("|")).map(rows);
  if (!outcomes || !reasons || !bands) return ["the flat run's outcome, reason and size tables are missing"];
  const count = (label) => num(outcomes.find((r) => r[0].startsWith(label))?.[1] ?? "NaN");
  const built = count("Built"), refused = count("Refused with a reason"), falseNo = count("Refused when"), stopped = count("Stopped"), crashed = count("Crashed"), wrong = count("Wrong");
  const total = built + refused + falseNo + stopped + crashed + wrong;
  if (total !== 400000) out.push(`the flat outcomes add to ${total}, not 400,000`);
  for (const r of outcomes) {
    const share = Number(r[2].replace("%", ""));
    if (Math.abs(share - pct(num(r[1]), 400000)) > 0.005 + 1e-9) out.push(`${r[0].slice(0, 30)}: ${r[2]} is not ${num(r[1])} of 400,000`);
  }
  if (wrong !== 0) out.push("a wrong solid in the flat run");
  if (crashed !== 0 || stopped !== 0) out.push("a crash or stop in the flat run");
  const why = reasons.reduce((a, r) => a + num(r[1]), 0);
  if (why !== refused) out.push(`the refusal reasons add to ${why}, not ${refused}`);
  for (const r of reasons) if (!r[2] || r[2].length < 40) out.push(`${r[0].slice(0, 30)}: no reason given why refusing is right`);
  const bandBuilt = bands.reduce((a, r) => a + num(r[1]), 0), bandRefused = bands.reduce((a, r) => a + num(r[2]), 0);
  if (bandBuilt !== built || bandRefused !== refused) out.push(`the size bands add to ${bandBuilt} / ${bandRefused}, not ${built} / ${refused}`);
  for (const r of bands) {
    const n = num(r[1]) + num(r[2]);
    if (n !== (/^Everyday, /.test(r[0]) ? 320000 : 20000)) out.push(`${r[0]}: ${n} operations`);
  }
  if (!/Refusing is deliberate/.test(f)) out.push("the refusals aren't said to be deliberate");
  if (!Number.isFinite(falseNo)) out.push("no false-refusal row");
  // The second run on new cases: built + refused rightly + refused wrongly = 400,000, no wrong solid.
  const second = /\*\*Second run of 400,000, on new cases\*\*[^\n]*?([\d,]+) built and passed every check, ([\d,]+) refused and checked as right, (\d+) refused when a valid answer existed[^\n]*?\*\*0 wrong solids\*\*/.exec(f);
  if (!second) out.push("the second run isn't given");
  else {
    const [b2, r2, x2] = second.slice(1, 4).map(num);
    if (b2 + r2 + x2 !== 400000) out.push(`the second run adds to ${b2 + r2 + x2}, not 400,000`);
    const allFalse = falseNo + x2;
    const top = readme.slice(0, readme.indexOf("## What you can do today"));
    if (!f.includes(`Over both runs that is ${allFalse} false refusal${allFalse === 1 ? "" : "s"} in 800,000`)) out.push(`the ${allFalse} false refusals over both runs aren't said`);
    const opening = allFalse === 0 ? "every one of those was checked as right" : `all but ${allFalse} in 800,000 of those were checked as right`;
    if (!top.includes(opening)) out.push(`README's opening doesn't give the ${allFalse} in 800,000`);
    const facts = part(llms, "### Kernel facts");
    if (!facts.includes(`${allFalse} false refusal${allFalse === 1 ? "" : "s"} in 800,000`)) out.push(`llms.txt: the ${allFalse} in 800,000 missing`);
    for (const n of [b2, r2]) if (!facts.includes(n.toLocaleString("en-GB"))) out.push(`llms.txt: the second run's ${n} missing`);
    if (allFalse > 0) for (const [what, text] of [["README", readme], ["llms.txt", llms]]) {
      if (/\b(0|no|zero) false refusals|every refusal (was |judged |checked )?(right|correct)|nothing was refused that could|never refused a part/i.test(text)) out.push(`${what}: no false refusals claimed though ${allFalse} were found`);
    }
  }
  // The near-flush stress run's too-cautious refusals are said in the README and llms.txt.
  if (!/(\d+) refusals \(([\d.]+)%\) are still too cautious/.test(f)) out.push("the stress run's too-cautious refusals aren't said");
  if (!/stress run[^\n]*too cautious/.test(part(llms, "### Kernel facts"))) out.push("llms.txt: the stress run's too-cautious refusals aren't said");
  if (/100% success/i.test(readme + llms)) out.push("100% success claimed");
  const top = readme.slice(0, readme.indexOf("## What you can do today"));
  if (!/400,000 random joins, cuts and intersections of flat-faced parts gave \*\*no wrong solids and no crashes\*\*/.test(top.replace("800,000 random", "400,000 random"))) out.push("README's opening doesn't give the flat run");
  const facts = part(llms, "### Kernel facts");
  const fmt = (n) => n.toLocaleString("en-GB");
  for (const n of [built, refused, ...reasons.map((r) => num(r[1]))]) if (!facts.includes(fmt(n))) out.push(`llms.txt: the flat count ${fmt(n)} missing`);
  if (!/400,000 random flat-faced/.test(facts) || !/0 of 800,000 flat-faced/.test(facts)) out.push("llms.txt: the flat run or its 0 wrong missing");
  return out;
}

/** "Accuracy" is the wrong-solid count: never a build rate. */
export function accuracyProblems(readme, llms) {
  const out = [];
  for (const [what, text] of [["README", readme], ["llms.txt", llms]]) {
    for (const s of text.split(/(?<=\.)\s|\n/)) {
      if (/accura/i.test(s) && /\d+(\.\d+)?%/.test(s) && !/\b0%|0 of 30,000/.test(s)) out.push(`${what}: accuracy given as a rate: ${s.trim().slice(0, 80)}`);
    }
  }
  if (!/Accuracy is the last row: no answer that came back was wrong/.test(readme)) out.push("the README doesn't say what accuracy is");
  return out;
}

/** Check it yourself: each figure is its formula, and the one the app's browser check waits for. */
export function checkYourselfProblems(readme, presets) {
  const out = [];
  const c = part(readme, "### Check it yourself");
  if (!c) return ["no Check it yourself"];
  // Ten significant figures, as the app's Body facts show them (@fission/ui formatQuantity).
  const ten = (n) => n.toLocaleString("en-GB", { maximumSignificantDigits: 10 });
  const by = {
    sphere: { volume: (4 / 3) * Math.PI * 20 ** 3, topology: "2 faces, 1 edge, 1 corner" }, // r 20: 4/3 π r³
    cylinder: { volume: Math.PI * 20 ** 2 * 20, topology: "3 faces, 2 edges, 2 corners" }, // r 20, h 20: π r² h
  };
  const table = rows(c);
  if (table.length !== 2) out.push(`${table.length} rows, not 2`);
  for (const r of table) {
    const kind = r[0].split(",")[0].toLowerCase();
    const want = by[kind];
    if (!want) {
      out.push(`${r[0]}: no worked answer here`);
      continue;
    }
    const shown = `${ten(want.volume)} mm³`;
    if (r[1] !== shown) out.push(`${kind}: shows ${r[1]}, the formula gives ${shown}`);
    const worked = /= ([\d,]+\.(\d+))…$/.exec(r[2]);
    if (!worked || Math.abs(num(worked[1]) - want.volume) > 10 ** -worked[2].length) out.push(`${kind}: the worked figure ${r[2]} isn't the formula's`);
    if (r[3] !== want.topology) out.push(`${kind}: topology ${r[3]}, not ${want.topology}`);
    // The app's own browser check (presets.mjs) waits for exactly these at the inserted size.
    const block = presets.slice(presets.indexOf(`kind: "${kind}"`));
    const at40 = /at40: \{ volume: "([^"]+)", area: "[^"]+", topology: "([^"]+)" \}/.exec(block);
    if (!at40 || at40[1] !== r[1] || at40[2] !== r[3]) out.push(`${kind}: the browser check waits for ${at40?.[1]} / ${at40?.[2]}, not ${r[1]} / ${r[3]}`);
  }
  if (!/spindlelabs\.app\/#design/.test(c)) out.push("no link to DesignLab");
  return out;
}

/** The reference engine is described, not named; the scope and STEP are said plainly. */
export function scopeProblems(readme, llms) {
  const out = [];
  for (const [what, text] of [["README", readme], ["llms.txt", llms]]) {
    if (/opencascade|open cascade|\bOCC\b|manifold library/i.test(text)) out.push(`${what}: the reference engine named`);
    if (!/independent[^.]*CAD kernel/.test(text)) out.push(`${what}: the independent reference not described`);
  }
  const top = readme.slice(0, readme.indexOf("## What you can do today"));
  if (!/mechanical parts/.test(top)) out.push("README: mechanical parts not up front");
  if (!/^> [^\n]*mechanical parts/m.test(llms)) out.push("llms.txt: mechanical parts not in the summary");
  const forWhat = part(readme, "## What it's for");
  if (!forWhat) out.push("README: no What it's for");
  if (!/kernel already writes STEP/.test(forWhat) || !/STEP export comes to the app after the curved booleans/.test(forWhat)) out.push("README: STEP's state not said");
  if (!/no dates promised/.test(forWhat) || !/no dates promised/.test(llms)) out.push("planned order given with dates");
  if (!/geometry kernel already writes STEP/.test(llms)) out.push("llms.txt: STEP's state not said");
  return out;
}

/** Every link inside the README lands on one of its headings. */
export function anchorProblems(readme) {
  const heads = new Set([...readme.matchAll(/^#{1,6} (.+)$/gm)].map((m) => anchorOf(m[1])));
  return [...readme.matchAll(/\]\(#([^)]+)\)/g)].filter((m) => !heads.has(m[1])).map((m) => `#${m[1]} lands nowhere`);
}

test("the real README and llms.txt: no problems", () => {
  assert.deepEqual(numberProblems(README, LLMS), []);
  assert.deepEqual(flatProblems(README, LLMS), []);
  assert.deepEqual(accuracyProblems(README, LLMS), []);
  assert.deepEqual(checkYourselfProblems(README, PRESETS), []);
  assert.deepEqual(scopeProblems(README, LLMS), []);
  assert.deepEqual(anchorProblems(README), []);
});

test("worked by hand: the two Check it yourself volumes", () => {
  // 4/3 · π · 8000 = 33,510.321638291…; π · 400 · 20 = 8000π = 25,132.741228718….
  assert.equal(((4 / 3) * Math.PI * 8000).toLocaleString("en-GB", { maximumSignificantDigits: 10 }), "33,510.32164");
  assert.equal((8000 * Math.PI).toLocaleString("en-GB", { maximumSignificantDigits: 10 }), "25,132.74123");
});

test("deliberate breaks: each rule finds the fault it is for", () => {
  const swap = (text, from, to) => {
    assert.ok(text.includes(from), `the break's text is gone: ${from}`);
    return text.replace(from, to);
  };
  assert.match(numberProblems(swap(README, "| 26,556 | 88.5% |", "| 26,856 | 89.5% |"), LLMS).join(), /add to 30300/);
  assert.match(numberProblems(swap(README, "| 3,443 | 11.5% |", "| 3,443 | 12.5% |"), LLMS).join(), /12.5% is not 3443/);
  assert.match(numberProblems(swap(README, "| Ball and box | 4,169 | 34 | 99.2% |", "| Ball and box | 4,169 | 34 | 99.9% |"), LLMS).join(), /Ball and box: 99.9%/);
  // A pairing still being written put back with its low rate (the remainder taken off so the sums still hold).
  const back = swap(README, "| Ball and ball | 615 | 0 | 100% |\n", "| Ball and ball | 615 | 0 | 100% |\n| Rod and rod | 1,226 | 991 | 55.3% |\n");
  const was = UNLISTED.built;
  UNLISTED.built -= 1226; UNLISTED.refused -= 991;
  try { assert.match(numberProblems(back, LLMS).join(), /Rod and rod: a 55.3% rate shown/); } finally { UNLISTED.built = was; UNLISTED.refused += 991; }
  assert.match(numberProblems(swap(README, "are curved booleans under development", "are still to come"), LLMS).join(), /left-out pairs/);
  assert.match(numberProblems(swap(README, "| Ball and ball | 615 | 0 |", "| Ball and ball | 616 | 0 |"), LLMS).join(), /pairs built add to 26557/);
  assert.match(flatProblems(swap(README, "| 395,930 | 98.98% |", "| 395,940 | 98.98% |"), LLMS).join(), /flat outcomes add to 400010/);
  assert.match(flatProblems(swap(README, "| 4,070 | 1.02% |", "| 4,070 | 1.2% |"), LLMS).join(), /1.2% is not 4070/);
  assert.match(flatProblems(README.replace("| Crashed | 0 | 0% |\n| **Wrong solid handed back** | **0** | **0%** |\n\nRefusing", "| Crashed | 0 | 0% |\n| **Wrong solid handed back** | **1** | **0%** |\n\nRefusing"), LLMS).join(), /wrong solid in the flat run/);
  assert.match(flatProblems(swap(README, "or at a single point | 3,842 |", "or at a single point | 3,841 |"), LLMS).join(), /refusal reasons add to 4069/);
  assert.match(flatProblems(swap(README, "| Everyday parts 1 km from the origin | 19,796 | 204 |", "| Everyday parts 1 km from the origin | 19,797 | 204 |"), LLMS).join(), /size bands add to 395931/);
  assert.match(flatProblems(swap(README, "Refusing is deliberate", "Refusing happens"), LLMS).join(), /deliberate/);
  // The 16 Dec state put back in the first run (3 false refusals taken from the built count): 3 over both runs, not 0.
  assert.match(flatProblems(swap(swap(README, "| 395,930 | 98.98% |", "| 395,927 | 98.98% |"), "(false refusal) | 0 | 0% |", "(false refusal) | 3 | 0.00075% |"), LLMS).join(), /the 3 false refusals over both runs aren't said/);
  assert.match(flatProblems(swap(README, "3,977 refused and checked as right", "3,978 refused and checked as right"), LLMS).join(), /second run adds to 400001/);
  assert.match(flatProblems(swap(README, "every one of those was checked as right", "most of those were checked as right"), LLMS).join(), /opening doesn't give the 0 in 800,000/);
  assert.match(flatProblems(README, swap(LLMS, "0 false refusals in 800,000", "rare false refusals")).join(), /llms.txt: the 0 in 800,000 missing/);
  // The second run's one false refusal of 17 Dec put back: then the README and llms.txt may not claim none.
  const oneFalse = swap(swap(README, "396,023 built and passed every check", "396,022 built and passed every check"), "0 refused when a valid answer existed", "1 refused when a valid answer existed");
  assert.match(flatProblems(oneFalse, LLMS).join(), /llms.txt: no false refusals claimed though 1 were found/);
  assert.match(flatProblems(oneFalse, LLMS).join(), /the 1 false refusals over both runs aren't said|README's opening doesn't give the 1 in 800,000/);
  assert.match(flatProblems(swap(README, "Over both runs that is 0 false refusals", "Over both runs that is 1 false refusal"), LLMS).join(), /false refusals over both runs/);
  assert.match(flatProblems(swap(README, "28 refusals (0.06%) are still too cautious", "a few refusals are cautious"), LLMS).join(), /stress run's too-cautious refusals aren't said/);
  assert.match(flatProblems(README, swap(LLMS, "28 refusals (0.06%) too cautious", "28 refusals (0.06%)")).join(), /llms.txt: the stress run's too-cautious/);
  assert.match(flatProblems(README, swap(LLMS, "228 with a real gap", "226 with a real gap")).join(), /flat count 228 missing/);
  assert.match(flatProblems(swap(README, "gave **no wrong solids and no crashes**", "gave 100% success"), LLMS).join(), /100% success claimed/);
  assert.match(numberProblems(README, swap(LLMS, "26,556 built", "26,566 built")).join(), /built count 26,556 missing/);
  assert.match(numberProblems(README, swap(LLMS, "0 crashes, 0 wrong solids\ncorrectness", "0 crashes, no wrong solids\ncorrectness")).join(), /0 wrong solids missing/);
  assert.match(numberProblems(README, swap(LLMS, "5,354 on 2026-12-11", "5,300 on 2026-12-11")).join(), /exact test count/);
  assert.match(accuracyProblems(swap(README, "Accuracy is the last row", "Accuracy is 98.98% on flat parts. The last row"), LLMS).join(), /accuracy given as a rate/);
  assert.match(accuracyProblems(README, swap(LLMS, "395,930 built correctly (98.98%)", "395,930 built, accuracy 98.98%")).join(), /llms.txt: accuracy given as a rate/);
  assert.match(checkYourselfProblems(swap(README, "| 33,510.32164 mm³ |", "| 33,510.3 mm³ |"), PRESETS).join(), /sphere: shows 33,510.3 mm³/);
  assert.match(checkYourselfProblems(swap(README, "| 3 faces, 2 edges, 2 corners |", "| 3 faces, 3 edges, 2 corners |"), PRESETS).join(), /cylinder: topology/);
  assert.match(checkYourselfProblems(README, swap(PRESETS, 'at40: { volume: "33,510.32164 mm³"', 'at40: { volume: "33,510.32165 mm³"')).join(), /sphere: the browser check waits for 33,510.32165/);
  assert.match(scopeProblems(swap(README, "An independent, widely used CAD kernel checked", "OpenCascade checked"), LLMS).join(), /README: the reference engine named/);
  assert.match(scopeProblems(README, swap(LLMS, "designing precise mechanical parts, with the rest of the workflow built in", "designing parts to 3D print")).join(), /mechanical parts not in the summary/);
  assert.match(scopeProblems(swap(README, "the kernel already writes STEP files", "STEP is planned"), LLMS).join(), /STEP's state not said/);
  assert.match(anchorProblems(swap(README, "### Check it yourself", "### Try it")).join(), /#check-it-yourself lands nowhere/);
});
