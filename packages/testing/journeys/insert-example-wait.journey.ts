// Insert ▾ > Example models while the example's file is still downloading (bug-reports #46, B7-5): the panel says it is
// coming, a second press doesn't put it in twice, and a Design put away meanwhile gets nothing and throws nothing.
// The file here is a stand-in held back by hand: a 1 × 1 × 1 box, so the design goes from 1 item to 2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { partDocument } from "@fission/design";
import { EXAMPLES } from "../../../workspaces/design/src/samples.ts";
import { app, close } from "./design-app.ts";

const robot = EXAMPLES[0] as { label: string; load: () => Promise<string> };
const real = robot.load;
const file = JSON.stringify({ format: "spindle", workspaces: { design: partDocument("box", 1, 1, 1) } });

/** The example's file held until `arrive`, with how often it was asked for. */
function held() {
  let arrive!: (ok: boolean) => void;
  const asked = { times: 0 };
  robot.load = () => {
    asked.times++;
    return new Promise((yes, no) => (arrive = (ok) => (ok ? yes(file) : no(new Error("the network dropped")))));
  };
  return { asked, arrive: (ok = true) => arrive(ok) };
}
type App = Awaited<ReturnType<typeof app>>;
const press = async (a: App) => {
  a.$("#insert")!.click();
  await a.settle();
  a.$("#insert-example-robot-arm")!.click();
  await a.settle();
};
const note = (a: App) => a.$("#action-note")!.textContent;

test("says it is loading, takes a second press as the same one, and puts it in once", async () => {
  const a = await app(partDocument("box", 2, 2, 2));
  const h = held();
  try {
    await press(a);
    assert.equal(note(a), "Loading Robot arm…");
    await press(a);
    assert.equal(h.asked.times, 1);
    h.arrive();
    await a.settle();
    assert.equal(a.doc().timeline.features.length, 2);
    assert.ok(close(a.volume(), 8 + 1), `${a.volume()}`);
    assert.equal(note(a), "");
    assert.equal(a.history.undoLabel(), "Insert Robot arm");
    // Asked again after it landed, it goes in again.
    await press(a);
    h.arrive();
    await a.settle();
    assert.equal(a.doc().timeline.features.length, 3);
  } finally {
    robot.load = real;
    await a.close();
  }
});

test("a file that never comes is said in words, and the example can be asked for again", async () => {
  const a = await app(partDocument("box", 2, 2, 2));
  const h = held();
  try {
    await press(a);
    h.arrive(false);
    await a.settle();
    assert.equal(note(a), "");
    assert.match(a.error()!, /Robot arm couldn't be added: it didn't download\. Check the connection, then reload\./);
    await press(a);
    assert.equal(h.asked.times, 2);
    h.arrive();
    await a.settle();
    assert.equal(a.doc().timeline.features.length, 2);
  } finally {
    robot.load = real;
    await a.close();
  }
});
