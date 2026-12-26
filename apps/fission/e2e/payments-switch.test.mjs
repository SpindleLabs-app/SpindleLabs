// The ?payments switch (src/payments-switch.ts): the test payment offers show only to someone who asked for them, for
// the tab, through the trips to the sign-in page and Stripe; never by ?all or the public ?demo tour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { offersShown, PAYMENTS_TAB_KEY, paymentsSwitch } from "../src/payments-switch.ts";

const tab = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), m };
};

test("off unless asked; ?payments turns it on for the tab, kept after the address loses it, ?payments=off forgets it", () => {
  const t = tab();
  assert.equal(paymentsSwitch("", t), false);
  assert.equal(paymentsSwitch("?payments", t), true);
  assert.equal(t.m.get(PAYMENTS_TAB_KEY), "1");
  assert.equal(paymentsSwitch("?code=abc", t), true, "back from the sign-in page");
  assert.equal(paymentsSwitch("?checkout=done", t), true, "back from Stripe");
  assert.equal(paymentsSwitch("?payments=off", t), false);
  assert.equal(paymentsSwitch("", t), false);
});

test("no other switch opens it: the public tour (?demo) turns ?all on, so ?all must not", () => {
  for (const other of ["?all", "?demo", "?community", "?friends", "?share", "?payment", "?checkout=cancelled"]) {
    const t = tab();
    assert.equal(paymentsSwitch(other, t), false, other);
    assert.equal(t.m.size, 0, other);
  }
});

test("storage blocked: on only while the address has it", () => {
  const no = () => { throw new Error("blocked"); };
  const broken = { getItem: no, setItem: no, removeItem: no };
  assert.equal(paymentsSwitch("?payments", broken), true);
  assert.equal(paymentsSwitch("", broken), false);
  assert.equal(paymentsSwitch("?payments=off", broken), false);
  assert.equal(paymentsSwitch("?payments", undefined), true);
});

test("the offers: in test mode only with the switch; once payments are live, to everyone", () => {
  assert.equal(offersShown(true, false), false);
  assert.equal(offersShown(true, true), true);
  assert.equal(offersShown(false, false), true);
  assert.equal(offersShown(false, true), true);
});
