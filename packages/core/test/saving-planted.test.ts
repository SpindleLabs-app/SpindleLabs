// Saving, from the test audit of 22 December 2026: mistakes planted in the package writer and the duplicate-key check
// that no test caught. Each test here is red with its plant (named beside it) and was written from the rule, not from
// what the code gave.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readPackage, type MeshBody } from "@fission/open-format";
import { findDuplicateKey } from "../src/model/json-text.ts";
import { readProjectFile, writeProjectFile, type WriteOptions } from "../src/model/package-file.ts";
import { emptyProject, projectToJson } from "../src/model/project.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const at = (now: string): WriteOptions => ({ now, generator: { name: "SpindleLabs", version: "9.8.7" }, newId: () => "fresh-id" });
const [MON, TUE, WED] = ["2026-12-14T09:00:00Z", "2026-12-15T09:00:00Z", "2026-12-16T09:00:00Z"];
/** One triangle, the size of the design it is said to show. */
const triangle = (size: number): MeshBody => ({ id: "body:feature-1", number: 1, faces: [null], positions: [0, 0, 0, size, 0, 0, 0, size, 0], indices: [0, 1, 2], triangleFaces: [0] });

test("saved, changed and saved, undone and saved: each file's revision is its own design's, never the one saved before it", async () => {
  // Plant: the carry handed to the next save kept the history entry (its checksum) of the save before, so a design put
  // back to an earlier one read as unchanged and went out under the other design's revision.
  const [a, b] = [projectToJson(emptyProject("Bracket")), projectToJson(emptyProject("Bracket, wider"))];
  assert.notEqual(a, b);
  const first = await writeProjectFile(a, null, at(MON));
  const second = await writeProjectFile(b, first.carry, at(TUE));
  const third = await writeProjectFile(a, second.carry, at(WED)); // an Undo back to the first design
  const said = async (bytes: Uint8Array) => {
    const { revision, modified, created, id } = (await readPackage(bytes)).manifest.document;
    return { revision, modified, created, id };
  };
  // The rule (spec 6.2): a revision is "sha256:" and the first 16 hex digits of the history's own SHA-256.
  const rev = async (text: string) => `sha256:${(await sha(text)).slice(0, 16)}`;
  assert.deepEqual(await said(first.bytes), { revision: await rev(a), modified: MON, created: MON, id: "fresh-id" });
  assert.deepEqual(await said(second.bytes), { revision: await rev(b), modified: TUE, created: MON, id: "fresh-id" });
  assert.deepEqual(await said(third.bytes), { revision: await rev(a), modified: WED, created: MON, id: "fresh-id" });
});

test("a changed design saved again carries a mesh cache of its own: stamped with the new history, so the file opens with it", async () => {
  // Plant: the cache stamped with the history of the save before. The reader rightly drops such a cache as stale, so
  // every save after the first change lost it without a word.
  const [a, b] = [projectToJson(emptyProject("Bracket")), projectToJson(emptyProject("Bracket, wider"))];
  const first = await writeProjectFile(a, null, { ...at(MON), mesh: { kernel: "0.1.0", bodies: [triangle(40)] } });
  const second = await writeProjectFile(b, first.carry, { ...at(TUE), mesh: { kernel: "0.1.0", bodies: [triangle(50)] } });
  const opened = await readProjectFile(second.bytes);
  assert.deepEqual(opened.dropped, []);
  assert.deepEqual([...opened.history], [...enc(b)]);
  assert.deepEqual(opened.mesh?.source, { historySha256: await sha(b), kernel: "0.1.0" });
  assert.equal(opened.mesh?.bodies[0].positions[3], 50, "the bodies drawn now, not the first save's");
});

test("a key used twice inside a list names the item it is in, counted from 0, however far down the list", () => {
  // Plant: every item after the first said to be item 1. Items 0 to 3 are good here; item 4 holds "y" twice, on line 6.
  const text = '{"features": [\n{"y": 1},\n[7, 8],\n"y",\n{"y": 2},\n{"x": 1, "y": 3, "y": 4}]}';
  assert.deepEqual(findDuplicateKey(text), { key: "y", path: "project.features[4]", line: 6 });
});
