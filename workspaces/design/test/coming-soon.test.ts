// The greyed "Coming soon" tools (Ben, 2026-10-26): the menu items are off,
// say what each tool will do and do nothing; every one is listed on the public
// "what's coming" page (docs/roadmap.md), so a placeholder never outlives its tool. The toolbar itself
// (Modify ▾ and Construct ▾ greyed, the items in each menu, nothing
// happening on a click or tap) is checked in apps/fission/e2e/toolbar.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMING_SOON, comingNote, comingItems, type ComingTool } from "../src/coming-soon.ts";

const repo = new URL("../../../", import.meta.url);
// The public "what's coming" page. The full plan (step numbers, ticks) is private
// since 16 Dec 2026, so this list stands in for it here: the pull request that switches
// a tool on takes its line out of COMING_SOON and out of this list together. That each
// tool's `step` is still to do (none outlives its tool) is checked where the plan is,
// on every pull request of the private kernel repo, against this file on main.
const roadmap = readFileSync(new URL("docs/roadmap.md", repo), "utf8");

/** The lines `docs/roadmap.md` should list under "Greyed out in the app", one per coming tool, in order. */
const lineOf = (t: ComingTool) => `- **${t.label}** (${comingNote(t)}): it will ${t.does}.`;

/** The `- ` lines of the page's "## Greyed out in the app" section, in order. */
function greyedListed(page: string): string[] {
  const at = page.indexOf("\n## Greyed out in the app\n");
  if (at < 0) return [];
  const rest = page.slice(at + 1).split("\n").slice(1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l.startsWith("- "));
}

/** What differs between `tools` and the page's list; empty when they match line for line. */
function listDiff(tools: readonly ComingTool[], page: string): string[] {
  const want = tools.map(lineOf), got = greyedListed(page);
  const out: string[] = [];
  for (const w of want) if (!got.includes(w)) out.push(`missing from docs/roadmap.md: ${w}`);
  for (const g of got) if (!want.includes(g)) out.push(`listed in docs/roadmap.md but not coming (switched on, or reworded?): ${g}`);
  if (out.length === 0 && want.join("\n") !== got.join("\n")) out.push("docs/roadmap.md lists the coming tools in another order than COMING_SOON");
  return out;
}

test("hand-checked: Modify ▾ lists Combine, Chamfer, Fillet, Shell and Draft, each off, saying what it will do (Mirror body is real since step 35e2)", () => {
  const items = comingItems("Modify");
  assert.deepEqual(items.map((i) => i.label), ["Combine", "Chamfer", "Fillet", "Shell", "Draft"]);
  const fillet = items.find((i) => i.id === "coming-fillet")!;
  assert.equal(fillet.off, "Fillet is expected mid 2027: it will round the edges you pick.");
  assert.equal(fillet.note, "Mid 2027");
  assert.deepEqual(fillet.data, { step: "45" });
  assert.deepEqual(comingItems("Construct").map((i) => i.label), ["Construction plane", "Construction axis", "Construction point"]);
  assert.deepEqual(comingItems("Inspect").map((i) => i.label), ["Section view"]);
  assert.deepEqual(comingItems("Create").map((i) => i.label), ["Revolve", "Hole", "Pattern", "Sweep", "Loft"]);
});

test("every coming tool is off with the note, its tooltip a sentence naming it, and choosing it does nothing", () => {
  for (const group of ["Create", "Modify", "Construct", "Inspect"] as const)
    for (const item of comingItems(group)) {
      assert.equal(item.note, comingNote(COMING_SOON.find((t) => `coming-${t.id}` === item.id)!), item.id);
      assert.match(item.note ?? "", /^(Early |Mid |Late )?20\d\d$/, `${item.id}: a rough window, not "Coming soon"`);
      assert.match(item.off ?? "", new RegExp(`^${item.label.replace(/[/]/g, "\\/")} is expected (early |mid |late )?20\\d\\d: it will [a-z][^.]*\\.$`), item.id);
      assert.equal(item.run(), undefined, item.id);
      assert.equal(item.key, undefined, `${item.id}: no key for a tool that isn't there`);
    }
  const ids = COMING_SOON.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  const labels = COMING_SOON.map((t) => t.label);
  assert.equal(new Set(labels).size, labels.length, "labels are unique");
  for (const real of ["Create sketch", "Extrude", "Body facts", "Move", "Move/Rotate"]) assert.ok(!labels.includes(real), `${real} works today: never a placeholder`);
});

test("the public roadmap lists every greyed tool, line for line, and nothing else (none outlives its tool)", () => {
  assert.deepEqual(listDiff(COMING_SOON, roadmap), []);
  assert.equal(greyedListed(roadmap).length, COMING_SOON.length);
});

test("the list check can fail: a tool switched on, a tool left off the page, a changed window, a swapped order", () => {
  const box: ComingTool = { id: "x", label: "Box", group: "Create", step: "7", does: "make a box", eta: "mid 2027" };
  const page = `# What's coming\n\n## Greyed out in the app\n\nIntro.\n\n${COMING_SOON.map(lineOf).join("\n")}\n\n## After\n\n- not a tool\n`;
  assert.deepEqual(listDiff(COMING_SOON, page), [], "a page built from the list matches");
  // A tool switched on (gone from COMING_SOON) while the page still lists it.
  assert.deepEqual(listDiff(COMING_SOON.slice(1), page), [`listed in docs/roadmap.md but not coming (switched on, or reworded?): ${lineOf(COMING_SOON[0]!)}`]);
  // A new coming tool the page doesn't list.
  assert.deepEqual(listDiff([...COMING_SOON, box], page), ["missing from docs/roadmap.md: - **Box** (Mid 2027): it will make a box."]);
  // A window changed in code only.
  const later = COMING_SOON.map((t, i) => (i === 0 ? { ...t, eta: "2029" } : t));
  assert.equal(listDiff(later, page).length, 2);
  // Same lines, another order.
  const swapped = [COMING_SOON[1]!, COMING_SOON[0]!, ...COMING_SOON.slice(2)];
  assert.deepEqual(listDiff(swapped, page), ["docs/roadmap.md lists the coming tools in another order than COMING_SOON"]);
  // No such section at all: every tool is missing; lines under the next heading never count.
  assert.equal(listDiff(COMING_SOON, "# What's coming\n").length, COMING_SOON.length);
  assert.deepEqual(greyedListed(page).includes("- not a tool"), false);
});
