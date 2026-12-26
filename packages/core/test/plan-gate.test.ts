// The gate on a paid plan's extras (plan-gate.ts): open until told otherwise, and heard only when it really changes.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { onPlanGate, paidOpen, setPlanGate, showPlans } from "../src/index.ts";

afterEach(() => setPlanGate(null));

test("everything is open until something locks it", () => {
  assert.equal(paidOpen(), true);
});

test("the four states, worked by hand: only locked and unpaid is closed", () => {
  const cases: [boolean, boolean, boolean][] = [[false, false, true], [false, true, true], [true, false, false], [true, true, true]];
  for (const [locked, paid, open] of cases) {
    setPlanGate({ locked, paid });
    assert.equal(paidOpen(), open, `locked ${locked}, paid ${paid}`);
  }
});

test("a listener hears a change in what may be used, never a change that makes no difference", () => {
  const heard: boolean[] = [];
  const stop = onPlanGate(() => heard.push(paidOpen()));
  setPlanGate({ locked: false, paid: true }); // open to open
  setPlanGate({ locked: true, paid: true }); // open to open
  assert.deepEqual(heard, []);
  setPlanGate({ locked: true, paid: false });
  setPlanGate({ locked: true, paid: false });
  setPlanGate(null);
  assert.deepEqual(heard, [false, true]);
  stop();
  setPlanGate({ locked: true, paid: false });
  assert.equal(heard.length, 2);
});

test("a listener that stops while being told doesn't stop the others being told", () => {
  const heard: string[] = [];
  const stopA = onPlanGate(() => (heard.push("a"), stopA()));
  const stopB = onPlanGate(() => heard.push("b"));
  setPlanGate({ locked: true, paid: false });
  setPlanGate(null);
  stopB();
  assert.deepEqual(heard, ["a", "b", "b"]);
});

test("the way to the plans is the app's, and goes with the gate", () => {
  assert.equal(showPlans(), undefined);
  let shown = 0;
  setPlanGate({ locked: true, paid: false, show: () => void shown++ });
  showPlans()!();
  assert.equal(shown, 1);
  setPlanGate(null);
  assert.equal(showPlans(), undefined);
});
