// A body Design can't give now is said in one sentence with one full stop, whether the reason ends in one or not (private
// bug-reports #73: "...so it was started again..").
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject, KERNEL_RESTARTED, RepresentationRegistry } from "@fission/core";
import { GEOMETRY_OWNER, studyNow } from "../src/faces.ts";
import { joinedNow } from "../src/join.ts";
import type { TestStudy } from "../src/study.ts";

const body = { label: "Body 1", ref: { kind: "body", id: "body-1" } };
const study = { kind: "stress", body, fixtures: [], loads: [] } as unknown as TestStudy;

test("one full stop, alone and joined", async () => {
  for (const why of [KERNEL_RESTARTED, "Body 1 is hidden"]) {
    const registry = new RepresentationRegistry();
    registry.facesOf = async () => Promise.reject(new Error(why));
    const want = { refused: `Body 1 can't be tested now: ${why.replace(/\.$/, "")}.` };
    assert.deepEqual(await studyNow(registry, emptyProject("x"), study), want);
    assert.deepEqual(await joinedNow(registry, emptyProject("x"), study, [body] as never), want);
  }
  assert.equal(GEOMETRY_OWNER, "design");
});
