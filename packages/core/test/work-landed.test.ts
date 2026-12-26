// workLanded (history.ts, bug-reports #46): what a workspace that reads another's data waits on, so a step just OK'd and
// still with the kernel is in the data it reads. A question put to the person is never waited on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, workLanded } from "../src/index.ts";

const history = () => createHistory({ capture: () => "", restore: () => {} });
const tick = () => new Promise((r) => setTimeout(r, 0));

test("nothing held: null, so a reader goes on at once", () => {
  assert.equal(workLanded(history()), null);
});

for (const how of ["lands", "is refused"] as const)
  test(`held work: waited on until it ${how}, once`, async () => {
    const h = history();
    let end!: () => void;
    h.hold(new Promise<void>((ok, no) => (end = how === "lands" ? ok : () => no(new Error("no"))))).catch(() => {});
    let done = false;
    const wait = workLanded(h)!.then(() => (done = true));
    await tick();
    assert.equal(done, false);
    end();
    await wait;
    assert.equal(h.working(), false);
    assert.equal(workLanded(h), null);
  });

test("two held: the first to end is not enough", async () => {
  const h = history();
  const ends: (() => void)[] = [];
  for (let i = 0; i < 2; i++) void h.hold(new Promise<void>((r) => ends.push(r)));
  let done = false;
  void workLanded(h)!.then(() => (done = true));
  ends[0]();
  await tick();
  assert.equal(done, false);
  ends[1]();
  await tick();
  assert.equal(done, true);
});

test("work that turns to ask the person is let go of at once: the question may be off screen, where nobody can answer it", async () => {
  const h = history();
  let ask!: () => void;
  let answer!: () => void;
  void h.hold(
    (async () => {
      await new Promise<void>((r) => (ask = r));
      await h.asking(new Promise<void>((r) => (answer = r)));
    })(),
  );
  let done = false;
  void workLanded(h)!.then(() => (done = true));
  await tick();
  assert.equal(done, false);
  let told = 0;
  h.onBusy(() => told++);
  ask();
  await tick();
  assert.equal(done, true);
  assert.equal(told, 1, "onBusy hears the question put");
  assert.equal(h.busy(), true);
  answer();
  await tick();
  assert.equal(h.busy(), false);
});
