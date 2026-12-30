import { test } from "node:test";
import assert from "node:assert/strict";
import { placeholderArt, slant } from "../src/placeholder-art.ts";
import { showPlaceholder } from "../src/placeholder.ts";

const { Window } = await import("happy-dom");
const doc = () => new Window().document as unknown as Document;

test("hand-worked: the drawings' slant: x runs down to the right, y down to the left, z straight up", () => {
  assert.deepEqual(slant(0, 0), [180, 150]);
  // 10 along x: 10 × 0.866 right, 10 × 0.5 down. Along y the same to the left. 10 up is 10 less on the screen's y.
  assert.deepEqual(slant(10, 0), [188.66, 155]);
  assert.deepEqual(slant(0, 10), [171.34, 155]);
  assert.deepEqual(slant(0, 0, 10), [180, 140]);
});

test("every lab still to come has a drawing of its own, hidden from screen readers; one with none has none", () => {
  const d = doc();
  const labs = ["render", "manufacture", "circuit", "vector", "layout"];
  const drawn = labs.map((l) => placeholderArt(d, l));
  for (const [k, a] of drawn.entries()) {
    assert.ok(a, `${labs[k]} has a drawing`);
    assert.equal(a.querySelector("svg")!.getAttribute("aria-hidden"), "true", labs[k]);
    assert.doesNotMatch(a.innerHTML, /NaN|undefined|#[0-9a-f]{3,6}\b(?!\))/i, `${labs[k]}: whole numbers, the theme's colours`);
  }
  assert.equal(new Set(drawn.map((a) => a!.innerHTML)).size, labs.length);
  assert.equal(placeholderArt(d, "nowhere"), null);
});

test("a Coming-soon page says when and what, and has a way on: DesignLab, where a design starts", () => {
  const d = doc();
  const panel = d.createElement("div");
  showPlaceholder(panel, { title: "Render <b>", lab: "render", eta: "late 2027", summary: "Pictures.", plans: ["One", "Two"], startsAfter: "after step 99" });
  assert.equal(panel.querySelector("h2")!.textContent, "Render <b>");
  assert.match(panel.textContent!, /Expected late 2027/);
  assert.doesNotMatch(panel.textContent!, /step 99/);
  const go = panel.querySelector<HTMLAnchorElement>(".placeholder-go a")!;
  assert.deepEqual([go.textContent, go.getAttribute("href")], ["Open DesignLab", "#design"]);
  assert.ok(panel.querySelector(".placeholder-art") && panel.querySelector(".lab-mark"));
});
