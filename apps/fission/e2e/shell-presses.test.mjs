// The shell's own presses in the app's one line (src/shell-presses.ts, private bug-reports #62, #76): Undo, Redo, a jump
// in History, Save and what replaces the project wait for what was pressed before them, and hold what comes after.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, emptyProject } from "@fission/core";
import { pressFailed, shellPresses } from "../src/shell-presses.ts";

const tick = () => new Promise((r) => setImmediate(r));
/** A project whose name is its whole design, with steps "a" (the start), "b" and "c". */
function shell() {
  const at = { project: emptyProject("a"), tool: null, said: [], did: [], changes: 0 };
  const history = createHistory({ capture: () => at.project.name, restore: (name) => void (at.project = emptyProject(name)) });
  const name = (n) => ((at.project = emptyProject(n)), history.record(`Name ${n}`));
  name("b"), name("c");
  const presses = shellPresses({ history, openTool: () => at.tool, project: () => at.project, say: (w) => void at.said.push(w), did: (w) => void at.did.push(w), changed: () => void at.changes++ });
  /** Work the kernel still does; ended by the function given back. */
  const held = (then = () => {}) => {
    let end;
    void history.hold(new Promise((r) => (end = r)).then(then), true);
    return async () => (end(), await tick());
  };
  return { at, history, name, presses, held };
}

test("Undo runs at once on a quiet app, and twice pressed takes back two steps", () => {
  const { at, presses } = shell();
  presses.undoRedo("undo");
  assert.equal(at.project.name, "b");
  presses.undoRedo("undo");
  assert.equal(at.project.name, "a");
  presses.undoRedo("redo");
  assert.equal(at.project.name, "b");
});

test("Undo and Redo say the step they took, or the tool they closed; with nothing to take, nothing (bug-reports #52)", () => {
  const { at, presses } = shell();
  presses.undoRedo("undo");
  presses.undoRedo("redo");
  assert.deepEqual(at.did.splice(0), ["Undid Name c", "Redid Name c"]);
  at.tool = { name: "Extrude", cancel: () => void (at.tool = null) };
  presses.undoRedo("redo");
  assert.deepEqual(at.did, [], "Redo waits until the tool closes");
  presses.undoRedo("undo");
  assert.deepEqual(at.did.splice(0), ["Cancelled Extrude"]);
  for (let i = 0; i < 4; i++) presses.undoRedo("undo");
  assert.deepEqual(at.did, ["Undid Name c", "Undid Name b"]);
});

test("Undo pressed while an OK is checked waits, is counted, and takes back the step the OK recorded", async () => {
  const { at, presses, held, name } = shell();
  const end = held(() => name("d"));
  presses.undoRedo("undo");
  assert.equal(presses.waitingOn("undo"), 1);
  assert.equal(presses.waitingOn("redo"), 0);
  assert.equal(at.project.name, "c");
  await end();
  assert.equal(presses.waitingOn("undo"), 0);
  assert.equal(at.project.name, "c", "d recorded, then taken back");
});

test("Undo pressed for an OK that recorded nothing is dropped; pressed after a later step it is that step's", async () => {
  const refused = shell();
  const end = refused.held(() => refused.history.callOff());
  refused.presses.undoRedo("undo");
  await end();
  assert.equal(refused.at.project.name, "c", "the step before is not taken back (#622)");
  const later = shell();
  const over = later.held(() => (later.history.callOff(), later.name("d")));
  later.presses.undoRedo("undo");
  await over();
  assert.equal(later.at.project.name, "c", "d was recorded since, so Undo is for it");
});

test("with a sketch shape half drawn Undo drops only the shape; Redo and a jump go ahead", () => {
  const { at, presses } = shell();
  let dropped = 0;
  presses.undoRedo("undo"); // at b, with c to redo
  at.tool = { name: "the shape being drawn", cancel: () => void dropped++, drawing: true };
  presses.undoRedo("undo");
  assert.deepEqual([dropped, at.project.name], [1, "b"], "no step taken back");
  presses.undoRedo("redo");
  assert.deepEqual([dropped, at.project.name], [1, "c"]);
  presses.jump(0);
  assert.deepEqual([at.project.name, at.said], ["a", []]);
});

test("with a tool open Undo cancels only the tool, Redo does nothing, and a jump says to finish it first", () => {
  const { at, presses } = shell();
  let cancelled = 0;
  at.tool = { name: "Move", cancel: () => void cancelled++ };
  presses.undoRedo("undo");
  assert.deepEqual([cancelled, at.project.name], [1, "c"]);
  presses.undoRedo("redo");
  assert.deepEqual([cancelled, at.project.name], [1, "c"]);
  presses.jump(0);
  assert.equal(at.project.name, "c");
  assert.match(at.said[0], /^Finish or cancel Move first/);
  at.tool = null;
  presses.jump(0);
  assert.equal(at.project.name, "a");
});

test("Save reads the project once the step before it is in, and never what is pressed after it", async () => {
  const { presses, held, name, history } = shell();
  const end = held(() => name("d"));
  const reading = presses.reading();
  history.presses.press(() => name("e"));
  await end();
  const { project, text } = await reading;
  assert.equal(project.name, "d");
  assert.equal(JSON.parse(text).name, "d");
});

test("New, Open and Restore wait for the step before them, and what is pressed meanwhile is for the project they bring", async () => {
  const { at, presses, held, name, history } = shell();
  const log = [];
  const end = held(() => (name("d"), log.push("d in the old project")));
  const opened = presses.replacing(async () => {
    log.push(`leaving ${at.project.name}`);
    await tick(); // the file read
    at.project = emptyProject("other");
    return "opened";
  });
  history.presses.press(() => log.push(`pressed on ${at.project.name}`));
  await end();
  assert.equal(await opened, "opened");
  await tick();
  assert.deepEqual(log, ["d in the old project", "leaving d", "pressed on other"]);
});

test("a replacement that fails tells whoever asked, and the line goes on", async () => {
  const { presses, history } = shell();
  await assert.rejects(presses.replacing(() => { throw new Error("not a project"); }), /not a project/);
  await tick();
  assert.equal(history.presses.clear(), true);
});

test("a project opened while an OK's question is up doesn't wait for the answer, and what is pressed next waits for the project", async () => {
  const { at, history, presses } = shell();
  let answer;
  const question = new Promise((r) => (answer = r));
  void history.hold(history.asking(question), true); // the OK, its question up
  let opened;
  const read = new Promise((r) => (opened = r));
  const open = presses.replacing(async () => (await read, answer(false), (at.project = emptyProject("other"))));
  const next = presses.reading();
  opened();
  await open;
  assert.equal((await next).project.name, "other");
});

test("Save pressed while an OK's question is up gives the project as it stands, though an Undo waits for the answer", async () => {
  const { at, history, presses } = shell();
  let answer;
  const question = new Promise((r) => (answer = r));
  history.presses.press(() => history.hold(history.asking(question), true)); // the OK, its question up
  assert.equal((await Promise.race([presses.reading(), tick()]))?.project.name, "c", "Save alone");
  presses.undoRedo("undo");
  assert.equal(history.working(), false, "nothing changes until the person answers");
  assert.equal((await Promise.race([presses.reading(), tick()]))?.project.name, "c", "the Undo has not run yet");
  history.callOff();
  answer(false);
  await tick();
  await tick();
  assert.deepEqual([at.project.name, history.busy()], ["c", false], "the Undo was for that OK, so it takes nothing back");
});

test("a press that throws, at once or later, is said in the bar and still reported as an error nobody caught (bug-reports #97)", async () => {
  const said = [], reported = [];
  const history = createHistory({ capture: () => "s", restore: () => {}, presses: { failed: pressFailed((w) => void said.push(w), (e) => void reported.push(e)) } });
  const [now, later] = [new Error("broke"), new Error("broke later")];
  history.presses.press(() => { throw now; });
  history.presses.press(async () => { throw later; });
  await tick();
  history.presses.press(() => { throw "words"; });
  assert.deepEqual(said, ["broke", "broke later", "words"]);
  assert.deepEqual(reported, [now, later, "words"]);
});
