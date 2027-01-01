// The quick presses that did the wrong thing (lost-work hunt 2026-12-22, private bug-reports #62, #76, #46 B7-4, #72):
// each row pressed fast, with the kernel's answers held back, must end as the same row pressed slowly (press-pairs.ts).
// On the app of 22 Dec 2026 every row below went wrong. All pairs, and longer rows by seed: fuzz/press-pairs.ts, nightly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { B1, build, callsOffAnOk, check, judge, pickedElsewhere, planted, readRow, type Result } from "./press-pairs.ts";

await build();

const ROWS: [why: string, rows: string[]][] = [
  ["what is pressed after an OK still being checked", [
    "model 0 edit-ok delete-box", "model 0 edit-ok shape", "model 0 edit-ok delete-key", "model 0 edit-ok copy-paste", "model 0 edit-ok colour",
    "model 0 extrude-ok extrude-ok", "model 0 extrude-ok eye", "model 0 move-new-ok move-new-ok",
  ]],
  ["a click on a body, and what is typed or chosen for it", [
    "model 0 move-new-ok height", "model 0 move-edit-ok width", "model 1 edit-extrude-ok height", "model 1 width extrude-ok", "model 0 height move-new-ok",
  ]],
  ["a sketch's shapes, typed sizes and Finish", [
    "sketch 0 width rectangle", "sketch 0 rectangle rename", "sketch 0 dimension-enter eye", "sketch 0 dimension-typed rectangle",
    "sketch 0 rectangle finish extrude-ok", "model 0 new-sketch-drawn copy-paste",
    "sketch 0 circle typed-line", "sketch 0 circle dimension-enter", "sketch 0 horizontal drag-point", "sketch 0 drag-point escape",
  ]],
  ["Undo, the files and the project", [
    "model 0 undo duplicate", "model 0 undo delete-key", "model 0 export-stl open", "model 1 move-edit-ok new-project insert-box",
    "sketch 0 edit-extrude-ok save delete", "sketch 0 rename export-stl delete", "model 0 edit-ok undo export-stl", "model 0 eye rename", "model 0 edit-ok new",
  ]],
  // Found by the seeded rows on 24 Dec 2026 (private bug-reports #99 to #102): only rows of three presses and more went wrong.
  ["a size typed while others wait is for its own body, in its own step", [
    "model 1 height undo width", "model 0 height reorder width", "model 0 shape height width", "model 0 width shape height",
    "model 0 undo insert-box height width suppress", "sketch 0 shape circle width height rename", "sketch 1 dimension-enter height away",
    "sketch 1 eye dimension-typed extrude-key extrude-ok",
  ]],
  ["what waits for the bodies to be drawn keeps its place in line", [
    "model 0 restore duplicate colour", "model 0 undo height duplicate colour", "sketch 0 open marker height duplicate marker", "sketch 0 restore save-plain height duplicate", "sketch 0 restore save-plain duplicate escape height",
    "sketch 0 escape colour extrude-ok shape delete-key", "sketch 0 horizontal export-stl undo sketch-delete delete-box", "sketch 1 circle undo sketch-delete save",
    "sketch 3 eye dimension-enter eye move-edit-ok", "model 3 eye eye move-edit-ok", "model 0 colour undo new-sketch-drawn", "model 0 suppress new-sketch-drawn away shape", "sketch 0 dimension-typed eye reorder", "model 0 height restore eye delete-key", "model 3 edit-ok undo export-3mf export-3mf",
  ]],
  // Found by the seeded rows on 24 to 26 Dec 2026 (private bug-reports #105 to #107).
  ["what was opened or pointed at while an Undo waited is there after it", [
    "model 3 redo suppress redo undo insert-box", "model 3 edit-ok undo new restore", "sketch 0 horizontal undo typed-line", "sketch 0 rectangle undo typed-line",
  ]],
  // Found on 27 Dec 2026 (private bug-reports #106 again): the menu or Rename's box opened while New, Open, Restore or an Undo waited went with the design it put away.
  ["a menu or Rename's box opened while another project was on its way is there on it", [
    "model 3 extrude-ok new-project insert-box", "model 3 edit-ok new-project insert-cylinder", "model 3 extrude-ok open insert-box", "model 3 edit-ok restore insert-box",
    "model 3 extrude-ok undo rename", "model 3 extrude-ok restore rename", "model 2 edit-ok open rename",
  ]],
  // Found by the seeded rows on 28 Dec 2026 (private bug-reports #100): whether Separate is on was read as the point was pressed, with the Select press that turns it off (drag-point's own first press) still waiting behind the shape change. Drags with it on: separate-drags.journey.ts.
  ["Separate is off for a drag once Select was pressed before it", [
    "sketch 0 separate shape drag-point", "sketch 0 separate drag-point", "sketch 0 shape separate drag-point",
  ]],
  ["a file asked for just before Design is left", ["model 3 extrude-ok export-3mf away", "model 3 extrude-ok export-obj away"]],
  ["Copy pressed as the sketch is left, and Escape after coming back", [
    "sketch 0 shape extrude-key suppress copy-paste", "sketch 0 typed-line restore copy-paste", "sketch 3 move-edit-ok away escape eye-origin width", "model 3 copy-paste away save copy-paste escape",
  ]],
  // Found by the seeded rows on 31 Dec 2026 (private bug-reports #120): the new body's Move opens once Design is back, and what was pressed before Design was left found no Move to add its body to.
  ["what was pressed before Design was left, while a new body was still being made, finds its Move as if it were open", [
    "model 1 eye-origin copy-paste copy-paste away", "model 1 copy-paste copy-paste copy-paste away", "model 1 copy-paste view-empty duplicate-key away", "model 1 copy-paste colour away",
    // What that Move holds: moved, or the next copy made of it.
    "model 1 copy-paste save click-body away duplicate", "model 1 eye-origin copy-paste click-body click-body click-body away duplicate", "model 1 copy-paste click-body select-all away duplicate",
    "model 1 copy-paste view-empty click-body away open-move-ok", "model 1 copy-paste click-body view-empty away open-move-ok", "model 1 copy-paste save view-click away open-move-ok", "model 1 insert-box save click-body away open-move-ok",
    // Escape cancels it, a copy with it.
    "model 1 copy-paste click-body escape away", "model 1 copy-paste escape click-body away duplicate",
    // Nothing picked while away goes along into another project, whose bodies can have the same ids; an Undo keeps it.
    "model 1 copy-paste click-body leave open back duplicate-key", "model 1 copy-paste click-body leave restore back duplicate-key", "model 1 copy-paste click-body leave undo back duplicate-key",
  ]],
  ["a body brought back by Restore is clicked once its row takes a click", ["model 1 eye delete-box restore delete-key"]],
  // Extrude up to a face (24 Dec 2026): straight after an Undo Edit feature offered no face to pick, and of two extrudes in a row the second had none.
  ["the flat face an extrude stops at, picked while others wait", [
    "model 0 undo edit-to-ok", "model 0 height undo edit-to-ok", "model 0 extrude-to-ok extrude-to-ok", "model 0 extrude-ok extrude-to-ok", "model 0 suppress undo extrude-to-ok",
    "model 0 height extrude-to-ok", "model 1 height edit-to-ok", "model 0 edit-to-ok height", "model 0 edit-to-ok undo",
  ]],
];

for (const [why, rows] of ROWS) {
  test(`pressed fast as slowly: ${why}`, async () => {
    const wrong: string[] = [];
    for (const text of rows) {
      const said = await check(readRow(text), true);
      assert.notEqual(said, null, `${text}: could not be pressed even slowly`);
      if (said) wrong.push(said);
    }
    assert.deepEqual(wrong, []);
  });
}

test("the table can fail: with the line taken out, rows of every kind go wrong again", async () => {
  planted.noLine = true;
  try {
    for (const row of ["model 0 edit-ok delete-box", "model 0 move-new-ok height", "sketch 0 dimension-typed rectangle", "model 0 edit-ok save"])
      assert.match((await check(readRow(row), true)) ?? "", /^(model|sketch) 0 /, row);
  } finally {
    planted.noLine = false;
  }
});

test("what is picked in another workspace stays picked while a copy made just before Design was left is drawn (private bug-reports #120)", async () => {
  const seen = await pickedElsewhere();
  assert.deepEqual(seen.away, [seen.pick], "only the other workspace's pick while away");
  assert.deepEqual(seen.back, [seen.copy, `body:${B1}`].sort(), "the copy and the body clicked before leaving, back in Design");
});

test("the judge says what differs, each kind on its own", () => {
  const r: Result = { doc: "{}", steps: ["Insert Box"], snaps: ["a"], texts: [""], at: 1, out: [["save", "x"], ["Part.stl", "9 f"], ["left behind", "p"]], words: [], seen: [], missed: [], volume: "24000.000", thrown: [], open: "" };
  const what = (change: Partial<Result>) => judge({ ...r, ...change }, r).what;
  assert.equal(what({}), "");
  assert.equal(what({ doc: '{"a":1}' }), "design");
  assert.equal(what({ steps: ["Insert Cylinder"] }), "undo-list");
  assert.equal(what({ at: 0 }), "undo-list");
  assert.equal(what({ snaps: ["b"] }), "a-step's-design");
  assert.equal(what({ out: [["save", "y"], ...r.out.slice(1)] }), "saved-file");
  assert.equal(what({ out: [r.out[0], ["Part.stl", "9 g"], r.out[2]] }), "export");
  assert.equal(what({ out: [...r.out.slice(0, 2), ["left behind", "q"]] }), "project-left");
  assert.equal(what({ volume: "1.000" }), "drawn");
  assert.equal(what({ missed: ["width.1"] }), "never-came:width.1");
  assert.equal(what({ thrown: ["TypeError"] }), "threw");
  assert.deepEqual(judge({ ...r, words: ["Not deleted."] }, r).told, ["Not deleted."]);
});

test("Escape straight after an OK calls it off, and only that pair is let off", () => {
  assert.equal(callsOffAnOk(readRow("model 0 edit-ok escape")), true);
  assert.equal(callsOffAnOk(readRow("model 0 escape edit-ok")), false);
  assert.equal(callsOffAnOk(readRow("model 0 width escape")), false);
  assert.throws(() => readRow("model 0 no-such-press"), /no such presses/);
});
