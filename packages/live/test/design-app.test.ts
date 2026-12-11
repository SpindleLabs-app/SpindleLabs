// The page made from the shell's parts (design-app.ts, LV1d), hand-worked with a stand-in shell: what `put` asks of
// each mounted workspace, how `drawn` keeps the text and the fingerprint together, and the history's part.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, emptyProject, projectFromJson, projectToJson, type MountedWorkspace, type Project } from "@fission/core";
import { designApp, DRAWN_TRIES, type LiveShell } from "../src/design-app.ts";
import type { DesignChange } from "../src/design.ts";

/** A shell over a real project and history; workspaces given as stand-ins. */
function shell(o: { mounted?: { workspace: MountedWorkspace; forget(): void }[]; design?: MountedWorkspace | null } = {}) {
  let project: Project = emptyProject("Live");
  const history = createHistory({ capture: () => projectToJson(project), restore: (t) => void (project = projectFromJson(t, [])) });
  const opened: string[] = [];
  const s: LiveShell & { set(p: Project): void } = {
    kernel: "k9",
    history,
    project: () => project,
    setProject: (p) => void (project = p),
    read: (t) => projectFromJson(t, []),
    mounted: () => o.mounted ?? [],
    design: () => o.design ?? null,
    open: async (t) => void opened.push(t),
    set: (p) => void (project = p),
  };
  return { s, opened };
}
const ws = (extra: Partial<MountedWorkspace> = {}): MountedWorkspace => ({ unmount() {}, ...extra });
const named = (name: string) => projectToJson(emptyProject(name));

test("text and textOf: the project as projectToJson writes it, for the project and for a parsed one", () => {
  const { s } = shell();
  const app = designApp(s);
  assert.equal(app.kernel, "k9");
  assert.equal(app.text(), named("Live"));
  assert.equal(app.textOf(JSON.parse(named("Other"))), named("Other"));
});

test("put: the project read and put in place; Design follows and gives the fingerprint; one that can't follow is mounted afresh", async () => {
  const asked: string[] = [];
  const design = ws({ follow: async (fresh) => (asked.push(`design ${fresh}`), "f".repeat(64)) });
  const other = ws({ follow: async (fresh) => (asked.push(`other ${fresh}`), "o".repeat(64)) });
  const plain = ws();
  let forgotten = 0;
  const { s } = shell({ design, mounted: [{ workspace: plain, forget: () => forgotten++ }, { workspace: other, forget: () => assert.fail() }, { workspace: design, forget: () => assert.fail() }] });
  const app = designApp(s);
  const fp = await app.put(named("Next"), true);
  assert.equal(fp, "f".repeat(64), "Design's, not the other workspace's");
  assert.deepEqual(asked, ["other true", "design true"]);
  assert.equal(forgotten, 1);
  assert.equal(projectToJson(s.project()), named("Next"));
  assert.equal(s.history.canUndo(), false, "put records nothing");
});

test("put: no Design mounted gives null; a follow that throws gives null, and another's failure is not Design's", async () => {
  const { s } = shell({ mounted: [{ workspace: ws({ follow: async () => "x".repeat(64) }), forget() {} }] });
  assert.equal(await designApp(s).put(named("A"), false), null);
  const broken = ws({ follow: () => Promise.reject(new Error("no")) });
  const { s: s2 } = shell({ design: broken, mounted: [{ workspace: broken, forget() {} }] });
  assert.equal(await designApp(s2).put(named("B"), false), null);
  const design = ws({ follow: async () => "d".repeat(64) });
  const otherBroken = ws({ follow: () => Promise.reject(new Error("no")) });
  const { s: s3 } = shell({ design, mounted: [{ workspace: otherBroken, forget() {} }, { workspace: design, forget() {} }] });
  assert.equal(await designApp(s3).put(named("C"), false), "d".repeat(64));
  // A text that doesn't read throws (the follower then loads the whole design).
  await assert.rejects(async () => designApp(s3).put("not json", false));
});

test("drawn: the text with Design's fingerprint; read again while the text changes under it; null with no Design", async () => {
  const { s } = shell();
  assert.deepEqual(await designApp(s).drawn(), { text: named("Live"), fp: null });
  // Design's fingerprint takes a moment, and the person types twice meanwhile: the third look finds the text still.
  let n = 0;
  const box: { s?: LiveShell & { set(p: Project): void } } = {};
  const design = ws({
    fingerprint: async () => {
      n++;
      if (n <= 2) box.s!.set(emptyProject(`Typed ${n}`));
      return `${n}`.repeat(64);
    },
  });
  box.s = shell({ design }).s;
  const app3 = designApp(box.s);
  assert.deepEqual(await app3.drawn(), { text: named("Typed 2"), fp: "3".repeat(64) });
  assert.equal(n, 3);
});

test("drawn: a text that never settles gives up after DRAWN_TRIES with no fingerprint", async () => {
  let n = 0;
  const box: { s?: LiveShell & { set(p: Project): void } } = {};
  const design = ws({
    fingerprint: async () => {
      box.s!.set(emptyProject(`Typed ${++n}`));
      return "a".repeat(64);
    },
  });
  box.s = shell({ design }).s;
  const r = await designApp(box.s).drawn();
  assert.equal(n, DRAWN_TRIES);
  assert.deepEqual(r, { text: named(`Typed ${DRAWN_TRIES}`), fp: null });
});

test("the history's part: changes with what they were, record, fence, amend, open", async () => {
  const { s, opened } = shell();
  const app = designApp(s);
  const heard: DesignChange[] = [];
  const stop = app.onChange((c) => heard.push(c));
  s.set(emptyProject("One"));
  app.record("Rename");
  const release = app.fence();
  s.set(emptyProject("Two"));
  app.amend();
  release();
  stop();
  app.record("unheard");
  assert.deepEqual(heard, [{ kind: "record", label: "Rename", merged: false }, { kind: "fence" }, { kind: "amend" }, { kind: "fence" }]);
  await app.open(named("Opened"));
  assert.deepEqual(opened, [named("Opened")]);
});
