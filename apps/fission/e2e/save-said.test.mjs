// What a screen reader hears of the save mark (src/save-said.ts, private bug-reports #52).
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveSaid } from "../src/save-said.ts";

test("work that saves is never spoken of; work that doesn't is, once a reason, and that it is saved again", () => {
  const said = [];
  const heard = saveSaid((w) => void said.push(w));
  const [saving, saved] = [{ state: "saving" }, { state: "saved" }];
  const failed = (message) => ({ state: "error", message });
  for (let i = 0; i < 5; i++) heard(saving), heard(saved);
  assert.deepEqual(said, []);
  for (let i = 0; i < 3; i++) heard(saving), heard(failed("the storage is full"));
  assert.deepEqual(said.splice(0), ["Not saved: the storage is full"]);
  heard(failed("the browser refused"));
  assert.deepEqual(said.splice(0), ["Not saved: the browser refused"]);
  heard(saving), heard(saved), heard(saving), heard(saved);
  assert.deepEqual(said.splice(0), ["Saved"]);
  heard(failed("the storage is full"));
  assert.deepEqual(said, ["Not saved: the storage is full"], "the same reason later is news again");
});
