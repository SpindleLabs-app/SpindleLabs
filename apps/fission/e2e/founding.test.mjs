// The founding licence's words (src/founding.ts): who is offered it, and what each person is told.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foundingWords, whyNotSold } from "../src/founding.ts";

const offer = { open: true, left: 5, price: "US$1", yours: false };

test("offered to someone free, a supporter or on Pro; never to an owner, a team, or when closed", () => {
  for (const plan of ["free", "supporter", "pro"]) assert.equal(foundingWords(offer, plan, false, false)?.buy, "Buy the founding licence: US$1", plan);
  for (const plan of ["founding", "team"]) assert.equal(foundingWords(offer, plan, false, false), null, plan);
  assert.equal(foundingWords({ ...offer, yours: true }, "pro", true, false), null);
  assert.equal(foundingWords({ ...offer, open: false }, "free", false, false), null);
});

test("only someone whose payments still renew is told they stop, by the plan's own name", () => {
  const said = (plan, cancels) => foundingWords(offer, plan, cancels, false).lines.find((l) => l.includes("payments stop")) ?? null;
  assert.match(said("pro", false), /^Your Pro payments stop/);
  assert.match(said("supporter", false), /^Your Supporter payments stop/);
  assert.equal(said("pro", true), null);
  assert.equal(said("free", false), null);
});

test("none left: no button; test mode says no money is taken only in test mode", () => {
  assert.equal(foundingWords({ ...offer, left: 0 }, "free", false, true).buy, null);
  assert.ok(foundingWords(offer, "free", false, true).lines.some((l) => l.includes("no real money")));
  assert.ok(!foundingWords(offer, "free", false, false).lines.some((l) => /[Tt]est/.test(l)));
});

test("why a page couldn't be opened", () => {
  assert.match(whyNotSold({ ...offer, yours: true }), /already have/);
  assert.match(whyNotSold({ ...offer, open: false }), /isn't for sale/);
  assert.match(whyNotSold({ ...offer, left: 0 }), /last place/);
  assert.equal(whyNotSold(offer), null, "still for sale: something else went wrong");
});
