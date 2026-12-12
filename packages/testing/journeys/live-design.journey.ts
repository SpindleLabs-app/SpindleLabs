// Live design on the real Design and the real kernel (LV1d): two browsers in node, the pen holder's history sent as
// steps through real links on the fake live server (packages/live test/fake-live.ts, which answers as the SQL does),
// the viewer taking each in place. Hand-worked cases first (each expected value worked out beside it), then seeded
// sessions of random edits over a lossy network: the viewer must end with the holder's exact text and the same solid
// fingerprint, with nothing reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addSketch, changePreset, drawCircle, extrudeSketch, partDocument, pinNewPoints, SHAPES, type DesignDocument } from "@fission/design";
import { emptyProject, projectToJson } from "@fission/core";
import { designApp, designLive, FakeNetwork, LiveLink, NO_FINGERPRINT, type DesignFollowStatus, type FingerprintReport } from "@fission/live";
import { FakeLive, SESSION } from "../../live/test/fake-live.ts";
import { liveApp, type LiveApp } from "./live-app.ts";
import { FINGERPRINT_TRIES, FINGERPRINT_WAIT_MS } from "../../../workspaces/design/src/live-fingerprint.ts";
import { meshVolume } from "./design-app.ts";
import { seeded } from "../src/index.ts";

const HOLDER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const VIEWER = "bbbbbbbb-0000-4000-8000-000000000001";

interface Session {
  net: FakeNetwork;
  live: FakeLive;
  holder: LiveApp;
  viewer: LiveApp;
  statuses: DesignFollowStatus[];
  reports: FingerprintReport[];
  /** Each report with the two pages' texts as it was made (to say, on a failure, which drawing was off). */
  seen: { report: FingerprintReport; viewer: string; holder: string }[];
  takenBack: () => number;
  /** Runs the network and both pages until `done` holds (or fails after `ms` of network time). */
  until(done: () => boolean, what: string, ms?: number): Promise<void>;
  /** Until the viewer holds the holder's last text, live, with nothing waiting to be sent or still being worked out. */
  caughtUp(): Promise<void>;
  close(): void;
}

async function session(start: DesignDocument, o: { seed?: number; loss?: number; viewerKernel?: string; duplicate?: number; maxDelayMs?: number } = {}): Promise<Session> {
  const net = new FakeNetwork(o.seed ?? 1, { loss: o.loss ?? 0, duplicate: o.duplicate ?? 0, minDelayMs: 1, maxDelayMs: o.maxDelayMs ?? 5 });
  const live = new FakeLive(net);
  const clock = live.clock();
  // The names the session lists (live_state): history labels come from these, never from presence (hunt 2026-12-11 D3).
  live.names.set(HOLDER, "Ana").set(VIEWER, "Ben");
  live.start(HOLDER);
  live.join(VIEWER);
  const holder = await liveApp(start);
  const viewer = await liveApp(partDocument("box", 1, 1, 1), o.viewerKernel);
  const holderLink = new LiveLink({ session: SESSION, topic: live.topic, me: HOLDER, name: "Ana", kernel: "test-kernel", socket: live.socket("holder", HOLDER), calls: live.calls("holder", HOLDER), clock });
  const viewerLink = new LiveLink({ session: SESSION, topic: live.topic, me: VIEWER, name: "Ben", kernel: o.viewerKernel ?? "test-kernel", socket: live.socket("viewer", VIEWER), calls: live.calls("viewer", VIEWER), clock });
  const statuses: DesignFollowStatus[] = [];
  const reports: FingerprintReport[] = [];
  const seen: Session["seen"] = [];
  let takenBack = 0;
  // Whether the holder has nothing left to send: no look at its drawing under way, and no change it found still
  // unposted. The link's `waiting` alone misses a step being worked out (its fingerprint, its hashes): an Undo and a
  // Redo meanwhile can make both pages' texts match for a moment, and the check passed with a step still to come
  // (seen under load, 2026-12-11).
  const holderApp = designApp(holder.shell);
  let looking = 0;
  let unposted = false;
  let lastLook: string | null = null;
  let sentText: string | null = null;
  const look = holderApp.drawn;
  holderApp.drawn = async () => {
    looking++;
    try {
      const r = await look();
      lastLook = r.text;
      if (r.text !== sentText) unposted = true;
      return r;
    } finally {
      looking--;
    }
  };
  for (const k of ["post", "postCopy"] as const) {
    const send = holderLink[k].bind(holderLink) as (m: never) => void;
    Object.assign(holderLink, { [k]: (m: never) => ((sentText = lastLook), (unposted = false), send(m)) });
  }
  const holderIdle = () => looking === 0 && !unposted;
  const holding = designLive(holderApp, { clock, onRefused: (w) => assert.fail(`refused: ${w}`) });
  const following = designLive(designApp(viewer.shell), { clock, onReport: (r) => (reports.push(r), seen.push({ report: r, viewer: viewer.text(), holder: holder.text() })), onTakenBack: () => takenBack++ });
  const stopHold = holding.hold(holderLink);
  const stopFollow = following.follow(viewerLink, (s) => statuses.push(s));
  const until = async (done: () => boolean, what: string, ms = 120_000) => {
    const end = net.now() + ms;
    while (!done()) {
      if (net.now() > end) assert.fail(`timed out waiting for ${what}`);
      net.advance(10);
      await holder.settle();
      await viewer.settle();
    }
  };
  const s: Session = {
    net,
    live,
    holder,
    viewer,
    statuses,
    reports,
    seen,
    takenBack: () => takenBack,
    until,
    caughtUp: () => until(() => holderIdle() && holderLink.waiting() === 0 && viewer.text() === holder.text() && statuses.at(-1)?.state !== "syncing" && statuses.at(-1)?.state !== "catching-up", "the viewer to catch up"),
    close() {
      stopHold();
      stopFollow();
      holderLink.close();
      viewerLink.close();
      holder.close();
      viewer.close();
    },
  };
  // The viewer joins: the session's first copy is the holder's design.
  await until(() => viewer.text() === holder.text(), "the viewer to join");
  return s;
}

/** A Design command run as its own buttons would. */
const run = async (a: LiveApp, c: Record<string, unknown>) => {
  await a.view().run!(c as never);
  await a.settle();
};
const labels = (a: LiveApp) => a.shell.history.steps().map((s) => s.label);
const fingerprint = (a: LiveApp) => a.view().fingerprint!();

test("joining: the viewer gets the holder's design as it is, opened afresh, with nothing to undo", async () => {
  const s = await session(partDocument("box", 40, 30, 20));
  try {
    await s.viewer.settle();
    assert.equal(s.viewer.text(), s.holder.text());
    // 40 x 30 x 20 = 24,000 mm3.
    assert.ok(Math.abs(meshVolume(s.viewer.mesh()!) - 24_000) < 1e-6);
    assert.equal(s.viewer.shell.history.canUndo(), false);
    assert.equal(await fingerprint(s.viewer), await fingerprint(s.holder));
    assert.notEqual(await fingerprint(s.viewer), NO_FINGERPRINT);
  } finally {
    s.close();
  }
});

test("a step: taken in place (Design not mounted again, camera kept), named after the holder, the same solid", async () => {
  const s = await session(partDocument("box", 40, 30, 20));
  try {
    const mounted = s.viewer.view();
    const moves = s.viewer.cameraMoves();
    await run(s.holder, { op: "set_part", shape: "box", width: 50 });
    await s.caughtUp();
    // 50 x 30 x 20 = 30,000 mm3.
    assert.ok(Math.abs(meshVolume(s.viewer.mesh()!) - 30_000) < 1e-6, `volume ${meshVolume(s.viewer.mesh()!)}`);
    assert.equal(s.viewer.view(), mounted, "Design kept warm, not mounted afresh");
    assert.equal(s.viewer.cameraMoves(), moves, "the viewer's camera stays");
    // The holder's own history says what they did; the viewer's names them as the session lists them ("Ana").
    assert.equal(s.holder.shell.history.undoLabel(), "Change shape to Box");
    assert.deepEqual(labels(s.viewer).slice(1), ["Ana: Change shape to Box"]);
    assert.equal(await fingerprint(s.viewer), await fingerprint(s.holder));
    // A body ten times the size no longer fits the holder's view, so their camera frames it again (as Fit does); the
    // viewer's camera stays where they left it.
    const holderMoves = s.holder.cameraMoves();
    await run(s.holder, { op: "set_part", shape: "cylinder", width: 400, height: 300 });
    await s.caughtUp();
    assert.equal(s.holder.cameraMoves(), holderMoves + 1, "the holder's own view refits");
    assert.equal(s.viewer.cameraMoves(), moves, "the viewer's camera stays");
    assert.equal(s.viewer.view(), mounted);
    assert.deepEqual(s.reports, []);
  } finally {
    s.close();
  }
});

test("the holder's Undo and Redo go as steps named Undo and Redo; the viewer can't undo the session's steps", async () => {
  const s = await session(partDocument("box", 40, 30, 20));
  try {
    await run(s.holder, { op: "set_part", shape: "cylinder", width: 20, height: 10 });
    await s.caughtUp();
    const made = s.holder.shell.history.undoLabel()!;
    s.holder.shell.history.undo();
    s.holder.shell.history.amend();
    await s.caughtUp();
    s.holder.shell.history.redo();
    s.holder.shell.history.amend();
    await s.caughtUp();
    assert.equal(made, "Change shape to Cylinder");
    assert.deepEqual(labels(s.viewer).slice(1), [`Ana: ${made}`, `Ana: Undo ${made}`, `Ana: Redo ${made}`]);
    // Cylinder 20 across, 10 high: pi * 10^2 * 10 = 3141.59 mm3 exactly in the solid; the mesh is a little under.
    assert.ok(meshVolume(s.viewer.mesh()!) < 3141.6 && meshVolume(s.viewer.mesh()!) > 3100);
    assert.equal(s.viewer.shell.history.canUndo(), false, "the fence: nothing of the session can be undone here");
    assert.equal(s.viewer.shell.history.undo(), null);
  } finally {
    s.close();
  }
});

test("a change made by the viewer is taken back at once, leaving no step behind", async () => {
  const s = await session(partDocument("box", 40, 30, 20));
  try {
    const before = s.viewer.text();
    await run(s.viewer, { op: "set_part", shape: "sphere", width: 30 });
    await s.viewer.settle();
    assert.equal(s.takenBack(), 1);
    assert.equal(s.viewer.text(), before);
    assert.equal(s.viewer.shell.history.canUndo(), false, "the viewer's own step is gone");
    // The holder still carries on, and the viewer follows.
    await run(s.holder, { op: "set_part", shape: "box", width: 60 });
    await s.caughtUp();
    assert.ok(Math.abs(meshVolume(s.viewer.mesh()!) - 36_000) < 1e-6); // 60 x 30 x 20
  } finally {
    s.close();
  }
});

test("a size typed on the viewer's panel is taken back, and the body drawn is the session's, not the typed one (LV1d2 browser check)", async () => {
  // Design records a typed size (projectChanged) and only then draws the design it made: taken back inside that
  // record, the session's design was put in place first and the typed one drawn over it (60 wide: 36,000 mm³ shown on a
  // 40 wide design). Found by apps/fission e2e/live-design.mjs.
  const s = await session(partDocument("box", 40, 30, 20));
  try {
    const before = s.viewer.text();
    const width = s.viewer.$("#width") as HTMLInputElement;
    width.value = "60";
    width.dispatchEvent(new (width.ownerDocument.defaultView as unknown as typeof globalThis).Event("input"));
    await s.viewer.settle();
    await s.viewer.settle();
    assert.equal(s.takenBack(), 1);
    assert.equal(s.viewer.text(), before);
    // The box as the session has it: 40 · 30 · 20 = 24,000 mm³ (the typed 60 would be 36,000).
    assert.ok(Math.abs(meshVolume(s.viewer.mesh()!) - 24_000) < 1e-6, `drawn ${meshVolume(s.viewer.mesh()!)} mm³`);
    assert.equal(width.value, "40", "the size box shows the session's width");
  } finally {
    s.close();
  }
});

test("a fingerprint that differs: the whole design is loaded again, building every body afresh; still different is reported once and left", async () => {
  const s = await session(partDocument("box", 40, 30, 20));
  try {
    // Plant: the viewer's Design draws a different solid until two reports are in (as a kernel answering differently
    // here would): the step taken in place differs, then the whole design is loaded again and built afresh (the
    // server's copy is the first one, at step 0, so step 1 is applied again after it) and still differs.
    const view = s.viewer.view();
    const real = view.follow!.bind(view);
    const fresh: boolean[] = [];
    view.follow = async (f: boolean) => {
      fresh.push(f);
      const fp = await real(f);
      return fp !== null && s.reports.length < 2 ? "f".repeat(64) : fp;
    };
    await run(s.holder, { op: "set_part", shape: "box", width: 45 });
    await s.until(() => s.reports.length >= 2, "the reports");
    await s.caughtUp();
    for (let i = 0; i < 50; i++) await s.viewer.settle(); // nothing more comes of it
    assert.deepEqual(s.reports.map((r) => [r.seq, r.outcome]), [[1, "resynced"], [1, "after-resync"]]);
    assert.equal(s.reports[0].theirs, await fingerprint(s.holder));
    assert.equal(s.reports[0].ours, "f".repeat(64));
    // Step 1 in place, the copy at step 0 built from nothing, step 1 in place again on the fresh bodies.
    assert.deepEqual(fresh, [false, true, false]);
    assert.equal(s.viewer.text(), s.holder.text());
    // A later step whose solid matches reports nothing.
    await run(s.holder, { op: "set_part", shape: "box", width: 46 });
    await s.caughtUp();
    for (let i = 0; i < 20; i++) await s.viewer.settle();
    assert.equal(s.reports.length, 2);
  } finally {
    s.close();
  }
});

test("a viewer on another kernel release watches only, and still sees each step", async () => {
  const s = await session(partDocument("box", 40, 30, 20), { viewerKernel: "older-kernel" });
  try {
    await run(s.holder, { op: "set_part", shape: "box", width: 70 });
    await s.until(() => s.viewer.text() === s.holder.text(), "the step");
    assert.deepEqual(s.statuses.at(-1), { state: "watch-only", reason: "kernel" });
    assert.deepEqual(s.reports, [], "fingerprints from another kernel are never compared");
  } finally {
    s.close();
  }
});

/** A random edit the holder makes, as a person would through Design's own commands, or an Undo or Redo. */
async function randomEdit(a: LiveApp, r: () => number) {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const size = () => Math.round((5 + r() * 95) * 10) / 10;
  const k = r();
  try {
    if (k < 0.35) await run(a, { op: "set_part", shape: pick(SHAPES), width: size(), depth: size(), height: size() });
    else if (k < 0.55) {
      await run(a, { op: "create_sketch", on: pick(["XY", "XZ", "YZ"]) });
      await run(a, r() < 0.5 ? { op: "draw_rectangle", width: size(), height: size(), x: size() - 50, y: size() - 50 } : { op: "draw_circle", diameter: size(), x: size() - 50, y: size() - 50 });
      await run(a, { op: "extrude_sketch", distance: (r() < 0.5 ? -1 : 1) * size() });
    } else if (k < 0.65) await run(a, { op: "rename_item", name: `Part ${Math.floor(r() * 1000)}` });
    else if (k < 0.85) {
      a.shell.history.undo();
      a.shell.history.amend();
    } else {
      a.shell.history.redo();
      a.shell.history.amend();
    }
  } catch {
    // A command Design refuses here (no sketch open, a name taken) changes nothing: as a person's refused click.
  }
  await a.settle();
}

/**
 * What a fingerprint report means, for a failure's words: the design the viewer drew, built again on a page of its
 * own from nothing, matches the holder's fingerprint (the viewer's drawing was off), the viewer's (the holder's was),
 * or neither; and whether the two pages held the same design as it was made.
 */
async function explain(seen: Session["seen"]): Promise<string> {
  const lines: string[] = [];
  for (const { report, viewer, holder } of seen) {
    const design = JSON.parse(viewer).workspaces.design as DesignDocument;
    const page = await liveApp(design);
    try {
      await page.settle();
      const fresh = await fingerprint(page);
      const which = fresh === report.theirs ? "the holder's (the viewer drew it otherwise)" : fresh === report.ours ? "the viewer's (the holder drew it otherwise)" : "neither";
      lines.push(`step ${report.seq} ${report.outcome}: built afresh it matches ${which}; same design on both pages then: ${viewer === holder}; design ${JSON.stringify(design.timeline.features.map((f) => f.provenance.self.label))}`);
    } finally {
      page.close();
    }
  }
  return lines.join("\n");
}

const SEEDS = Number(process.env.LIVE_DESIGN_SEEDS ?? 12);

test(`seeded sessions (${SEEDS}): random edits over a lossy network, the viewer always ends exactly where the holder is`, async () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rand = seeded(BigInt(seed) * 7919n);
    const r = () => rand.next();
    const s = await session(partDocument(SHAPES[seed % SHAPES.length], 40, 30, 20), { seed, loss: 0.1, duplicate: 0.05, maxDelayMs: 200 });
    try {
      const edits = 6 + Math.floor(r() * 6);
      for (let i = 0; i < edits; i++) {
        await randomEdit(s.holder, r);
        // Sometimes the next edit comes before the last one reached the viewer.
        if (r() < 0.5) await s.until(() => true, "a moment", 10);
        else for (let t = 0; t < 1 + Math.floor(r() * 30); t++) (s.net.advance(10), await s.viewer.settle());
      }
      // A last edit to a size no random edit makes, so the holder's final text was never held before: an Undo and a
      // Redo can bring back an earlier text, and the viewer, still at that earlier step, looked caught up with the
      // steps between still to come (seen under load, 2026-12-11: it then went back to them after the check).
      await run(s.holder, { op: "set_part", shape: "box", width: 12.345 + seed / 1000 });
      await s.caughtUp();
      assert.equal(s.viewer.text(), s.holder.text(), `seed ${seed}: the texts differ`);
      assert.equal(await fingerprint(s.viewer), await fingerprint(s.holder), `seed ${seed}: the solids differ`);
      if (s.seen.length > 0) assert.fail(`seed ${seed}: fingerprint reports\n${await explain(s.seen)}`);
      assert.equal(s.takenBack(), 0, `seed ${seed}`);
    } finally {
      s.close();
    }
  }
});

test("Design's fingerprint: the same design built twice gives the same one; a different size a different one", async () => {
  const a = await liveApp(partDocument("box", 40, 30, 20));
  const b = await liveApp(partDocument("box", 40, 30, 20));
  const c = await liveApp(partDocument("box", 40, 30, 21));
  try {
    const [fa, fb, fc] = await Promise.all([a, b, c].map((x) => x.view().fingerprint!()));
    assert.match(fa!, /^[0-9a-f]{64}$/);
    assert.equal(fa, fb);
    assert.notEqual(fa, fc);
  } finally {
    for (const x of [a, b, c]) x.close();
  }
});

test("Design's fingerprint: the design changed while its solids are hashed gives the new design's, never the old one's", async () => {
  // A busy CI runner (seeds 7 and 11 of the seeded sessions): an Undo landed while the hash was worked out, and the
  // holder sent the fingerprint of the design it had just left with the text of the one it now held.
  const a = await liveApp(partDocument("box", 40, 30, 20));
  const wide = await liveApp(partDocument("box", 70, 30, 20));
  const digest = crypto.subtle.digest;
  try {
    const old = await fingerprint(a);
    let edited = false;
    crypto.subtle.digest = async function (this: SubtleCrypto, ...args: Parameters<SubtleCrypto["digest"]>) {
      const r = await digest.apply(this, args);
      if (!edited) {
        edited = true;
        void a.view().run!({ op: "set_part", shape: "box", width: 70 } as never); // the person goes on meanwhile, its rebuild not yet begun
      }
      return r;
    } as SubtleCrypto["digest"];
    const fp = await fingerprint(a);
    crypto.subtle.digest = digest;
    assert.ok(edited, "the change came while the hash was worked out");
    await a.settle();
    assert.notEqual(fp, old, "not the fingerprint of the design it left");
    assert.equal(fp, await fingerprint(wide), "the fingerprint of the design it holds now: 70 wide");
  } finally {
    crypto.subtle.digest = digest;
    a.close();
    wide.close();
  }
});

test("Design's fingerprint: none for a design not drawn as it is (a sketch drawn in, not yet built), after FINGERPRINT_TRIES looks; none at once once put away", async () => {
  const a = await liveApp(partDocument("box", 40, 30, 20));
  const timer = globalThis.setTimeout;
  let looks = 0;
  try {
    await run(a, { op: "create_sketch", on: "XY" });
    await run(a, { op: "draw_rectangle", width: 5, height: 5, x: 0, y: 0 });
    // Each look that finds the drawing behind waits FINGERPRINT_WAIT_MS before the next: counted, not timed.
    globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => (ms === FINGERPRINT_WAIT_MS && looks++, timer(fn, ms, ...rest))) as typeof setTimeout;
    assert.equal(await fingerprint(a), null);
    assert.equal(looks, FINGERPRINT_TRIES);
    looks = 0;
    a.view().unmount();
    assert.equal(await fingerprint(a), null);
    assert.equal(looks, 0, "put away: no look waited for");
  } finally {
    globalThis.setTimeout = timer;
    a.close();
  }
});

test("a design put in place from outside is drawn as it comes: never settled or taken in on the viewer's side", async () => {
  // Box 1 (40 x 30 x 20), Sketch 1 on XY with a circle of radius 2 pinned to the box's bottom back right corner (40, 30),
  // extruded 5 (as body-pins.journey.ts). Then the box made 60 wide with the circle left at (40, 30): a design not
  // settled. Drawn as an edit of one's own, Design takes the circle to (60, 30) into the project; put in place from
  // outside it must change nothing (the holder sends what it settled; a viewer writing its own would part from it).
  const made = addSketch(partDocument("box", 40, 30, 20));
  const corner = { at: [40, 30] as [number, number], kind: "endpoint" as const, name: "back+bottom&back+right&bottom+right", feature: "feature-1" };
  const pinned = extrudeSketch(pinNewPoints(made.doc, drawCircle(made.doc, made.id, [40, 30], 2).doc, made.id, [corner]), made.id, 5).doc;
  const unsettled = changePreset(pinned, "feature-1", "box", 60, 30, 20);
  const centre = (d: DesignDocument) => {
    const sk = d.sketches[0];
    const p = sk.points.find((x) => x.id === (sk.curves[0] as { centre: string }).centre)!;
    return [p.x, p.y];
  };
  const a = await liveApp(pinned);
  try {
    const text = projectToJson({ ...emptyProject("Live"), workspaces: { design: unsettled } });
    const fp = await designApp(a.shell).put(text, false);
    await a.settle();
    assert.match(fp!, /^[0-9a-f]{64}$/);
    assert.deepEqual(centre(a.doc()), [40, 30], "nothing taken in");
    assert.equal(a.text(), text);
    assert.equal(a.shell.history.canUndo(), false, "nothing recorded or amended");
  } finally {
    a.close();
  }
});
