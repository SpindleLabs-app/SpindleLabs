// Extrude choosing New body or Cut by itself (extrude-auto.ts): the rule on answers given by hand, the memory a drag
// leans on, which body a sketch is drawn on, and what the real kernel says against a model counting half-millimetre
// cubes. The panel and OK: packages/testing/journeys/extrude-chooses.journey.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelError, type BodyHandle, type BodySpec, type KernelCalls } from "@fission/core";
import { alsoWords, chooseFrom, chooseOperation, commonHosts, hostsOf, reachInto, ReachMemory, sketchOnFace, type Neighbour, type Reach } from "../src/extrude-auto.ts";
import { partDocument, type DesignDocument } from "../src/document.ts";
import { addFaceSketch, addSketch, drawCircle, drawRectangle, insertPreset } from "../src/index.ts";
import { extrudeSketch, featureSpec } from "../src/extrude.ts";
import { drawnFrame, facePlane } from "../src/face-sketch.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { joinBodies, shownBodies, type Scene } from "../src/scene.ts";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";

const kernel = nodeKernel();
const at = (body: string, reach: Reach) => ({ body, reach });

test("hand-worked: into the host is a Cut of the host alone, touching it is a new body, a refusal stays a Cut", () => {
  assert.deepEqual(chooseFrom([at("A", "into")], [at("B", "beside")]), { operation: "cut", host: "A", also: [] });
  assert.deepEqual(chooseFrom([at("A", "beside")], [at("B", "into")]), { operation: "new", host: null, also: [] }); // a bar from A into B
  assert.deepEqual(chooseFrom([at("A", "refused")], []), { operation: "cut", host: "A", also: [] });
  // The others it goes into are named, never those it touches or the kernel can't tell about.
  assert.deepEqual(chooseFrom([at("A", "into")], [at("B", "into"), at("C", "refused"), at("D", "beside")]), { operation: "cut", host: "A", also: ["B"] });
  // A face cut in two: the half it goes into is the host, not the half the kernel refuses; both gone into, the first, the other named.
  assert.deepEqual(chooseFrom([at("A", "refused"), at("B", "into")], []), { operation: "cut", host: "B", also: [] });
  assert.deepEqual(chooseFrom([at("A", "into"), at("B", "into")], []), { operation: "cut", host: "A", also: ["B"] });
  assert.deepEqual(chooseFrom([], [at("B", "into")]), { operation: "new", host: null, also: [] });
});

test("hand-worked: longer than one that went in goes in, shorter than one that only touched only touches, between is asked", () => {
  const m = new ReachMemory();
  assert.equal(m.get("+", 5), undefined);
  m.set("+", 5, "beside");
  m.set("+", 20, "into");
  assert.deepEqual([1, 5, 6, 19, 20, 900].map((d) => m.get("+", d)), ["beside", "beside", undefined, undefined, "into", "into"]);
  assert.equal(m.get("-", 20), undefined, "the other way knows nothing");
  // Learning less changes nothing.
  m.set("+", 3, "beside");
  m.set("+", 30, "into");
  assert.deepEqual([5, 20].map((d) => m.get("+", d)), ["beside", "into"]);
  // A refusal is for its own length.
  m.set("+", 10, "refused");
  assert.deepEqual([9, 10, 11].map((d) => m.get("+", d)), [undefined, "refused", undefined]);
});

test("the words name the others and the one press that adds them", () => {
  assert.equal(alsoWords([]), "");
  assert.equal(alsoWords(["Body 2"]), " It also goes into Body 2: tick it to cut it too.");
  assert.equal(alsoWords(["Body 2", "Body 3"]), " It also goes into Body 2 and Body 3: tick them to cut them too.");
});

/** A kernel whose Cut gives each answer of `says` in turn; every body it makes must be freed. */
function fake(says: ("into" | "beside" | Error)[]) {
  const live = new Set<number>();
  let next = 100;
  let cuts = 0;
  const make = () => (live.add(++next), next as BodyHandle);
  const calls = {
    call: async (op: string, ...args: unknown[]) => {
      if (op === "body_build") return make();
      assert.equal(op, "body_boolean");
      const say = says[cuts++];
      if (say instanceof Error) throw say;
      const [target, [tool]] = args as [BodyHandle, BodyHandle[]];
      return { bodies: [make()], history: [{ faces: [{ body: say === "into" ? tool : target, face: 0, whole: true }] }] };
    },
  } as unknown as KernelCalls;
  return { calls, live, release: async (b: BodyHandle) => void live.delete(b as number), cuts: () => cuts };
}
const refusal = (kind: string) => new KernelError({ kind, inputs: [], message: kind } as never);

test("each profile is asked until one goes in; a refusal counts only when none does; every body made is freed", async () => {
  const ask = async (says: ("into" | "beside" | Error)[]) => {
    const k = fake(says);
    const reach = await reachInto(k.calls, 1 as BodyHandle, says.map((_, i) => (10 + i) as BodyHandle), k.release);
    assert.equal(k.live.size, 0);
    return [reach, k.cuts()];
  };
  assert.deepEqual(await ask(["beside", "into", "beside"]), ["into", 2]);
  assert.deepEqual(await ask([refusal("invalid-input"), "into"]), ["into", 2]);
  assert.deepEqual(await ask(["beside", refusal("non-manifold-result")]), ["refused", 2]);
  assert.deepEqual(await ask([refusal("thin-result"), "beside"]), ["refused", 2]);
  assert.deepEqual(await ask(["beside", "beside"]), ["beside", 2]);
});

test("a kernel that broke gives no answer, and still leaves no body behind", async () => {
  const k = fake([refusal("internal")]);
  const host: Neighbour = { body: "A", handle: 1 as BodyHandle, near: true };
  const asked = { specs: [{} as BodySpec], way: "+", length: 3, hosts: [host], others: [], memory: new ReachMemory(), release: k.release };
  await assert.rejects(chooseOperation(k.calls, asked), /internal/);
  assert.equal(k.live.size, 0);
  assert.equal(asked.memory.get("+1", 3), undefined, "nothing remembered");
  // A near body with no kernel body (gone since) is no answer either; one far away is never asked about.
  await assert.rejects(chooseOperation(k.calls, { ...asked, hosts: [{ ...host, handle: undefined }] }));
  assert.equal((await chooseOperation(k.calls, { ...asked, hosts: [{ ...host, handle: undefined, near: false }] })).operation, "new");
});

test("no other body is asked about when the host is only touched, and a longer drag asks nothing more", async () => {
  const k = fake(["beside", "into", "into"]);
  const [host, other]: Neighbour[] = [{ body: "A", handle: 1 as BodyHandle, near: true }, { body: "B", handle: 2 as BodyHandle, near: true }];
  const memory = new ReachMemory();
  const go = (length: number) => chooseOperation(k.calls, { specs: [{} as BodySpec], way: "- ", length, hosts: [host], others: [other], memory, release: k.release });
  assert.equal((await go(1)).operation, "new");
  assert.equal(k.cuts(), 1);
  assert.deepEqual(await go(2), { operation: "cut", host: "A", also: ["B"] });
  assert.equal(k.cuts(), 3);
  for (const d of [3, 50, 2, 1]) await go(d);
  assert.equal(k.cuts(), 3);
  assert.equal(k.live.size, 0);
});

const TOP = { plane: facePlane("feature-1", "top"), feature: "feature-1" };
const onTop = (doc: DesignDocument, x = 30) => {
  const s = addFaceSketch(doc, TOP, drawnFrame([0, 0, 1], [30, 20, 30]));
  return { doc: drawCircle(s.doc, s.id, [x, 20], 5).doc, id: s.id };
};
async function sceneOf<T>(doc: DesignDocument, use: (scene: Scene) => T): Promise<T> {
  const cache = new BodyCache(kernel);
  try {
    return use(joinBodies(await shownBodies(doc, await rebuildTimeline(doc, cache, kernel), cache)));
  } finally {
    await cache.close();
  }
}

test("a sketch's host is the body its face is on: none on a plane, none in common on two bodies", async () => {
  const a = onTop(partDocument("box", 60, 40, 30));
  const flat = addSketch(a.doc);
  const second = insertPreset(flat.doc, "box", 10, 10, 10);
  const other = addFaceSketch(second.doc, { plane: facePlane(second.id, "top"), feature: second.id }, drawnFrame([0, 0, 1], [5, 5, 10]));
  await sceneOf(other.doc, (scene) => {
    assert.deepEqual(hostsOf(other.doc, a.id, scene), ["body:feature-1"]);
    assert.deepEqual(hostsOf(other.doc, flat.id, scene), []);
    assert.deepEqual(hostsOf(other.doc, "nothing", scene), []);
    assert.deepEqual(hostsOf(other.doc, a.id, null), []);
    assert.deepEqual(commonHosts(other.doc, [a.id, a.id], scene), ["body:feature-1"]);
    assert.deepEqual(commonHosts(other.doc, [a.id, other.id], scene), []);
    assert.deepEqual(commonHosts(other.doc, [a.id, flat.id], scene), []);
    assert.deepEqual(commonHosts(other.doc, [], scene), []);
  });
});

test("a face cut in two leaves both halves as hosts, never a body beside them", async () => {
  // A slot 10 wide right across the 60 × 40 × 30 box at x 25 to 35, all the way down, after the sketch: two halves share the top's name.
  const a = onTop(partDocument("box", 60, 40, 30), 10);
  const slot = addFaceSketch(a.doc, TOP, drawnFrame([0, 0, 1], [30, 20, 30]));
  const cut = extrudeSketch(drawRectangle(slot.doc, slot.id, [25, -5], [35, 45]).doc, slot.id, 30, true, undefined, { operation: "cut", bodies: ["body:feature-1"] });
  const doc = insertPreset(cut.doc, "box", 5, 5, 5).doc;
  await sceneOf(doc, (scene) => {
    assert.equal(scene.bodies.length, 3);
    const hosts = hostsOf(doc, a.id, scene);
    assert.equal(hosts.length, 2, `${hosts}`);
    assert.ok(hosts.includes("body:feature-1") && !hosts.includes(scene.bodies.at(-1)!.body), `${hosts}`);
  });
});

test("the sketch taken for a face selected: the newest closed one on that face with its eye on", async () => {
  const one = onTop(partDocument("box", 60, 40, 30), 15);
  const two = onTop(one.doc, 45);
  await sceneOf(two.doc, (scene) => {
    const all = new Set([one.id, two.id]);
    assert.equal(sketchOnFace(two.doc, TOP.plane, all, scene), two.id);
    assert.equal(sketchOnFace(two.doc, TOP.plane, new Set([one.id]), scene), one.id, "one with no closed outline is passed over");
    assert.equal(sketchOnFace({ ...two.doc, hidden: [two.id] }, TOP.plane, all, scene), one.id);
    assert.equal(sketchOnFace(two.doc, facePlane("feature-1", "bottom"), all, scene), null);
    assert.equal(sketchOnFace(two.doc, "body:feature-1", all, scene), null);
    assert.equal(sketchOnFace(two.doc, TOP.plane, all, null), null);
  });
});

/** mulberry32: a seeded random number in [0, 1). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("120 seeded extrudes from the top of a pocketed box: chosen as a model counting unit cubes says, in any order of lengths", async () => {
  const N = 8;
  const seen = { new: 0, cut: 0 };
  for (let seed = 1; seed <= 30; seed++) {
    const next = random(seed);
    const whole = (n: number) => Math.floor(next() * n);
    const span = (): [number, number] => {
      const lo = whole(N - 1);
      return [lo, lo + 1 + whole(N - lo)];
    };
    // An N-cube, a rectangular pocket `deep` from its top (x px, y py), and a rectangle on the top.
    const [px, py, deep] = [span(), span(), 1 + whole(N - 1)];
    const [rx, ry] = [span(), span()];
    const inPocket = (x: number, y: number, z: number) => x >= px[0] && x < px[1] && y >= py[0] && y < py[1] && z >= N - deep;
    const doc = partDocument("box", N, N, N);
    const p = addFaceSketch(doc, TOP, drawnFrame([0, 0, 1], [N / 2, N / 2, N]));
    const pocketed = extrudeSketch(drawRectangle(p.doc, p.id, [px[0], py[0]], [px[1], py[1]]).doc, p.id, deep, true, undefined, { operation: "cut", bodies: ["body:feature-1"] }).doc;
    const s = addFaceSketch(pocketed, TOP, drawnFrame([0, 0, 1], [N / 2, N / 2, N]));
    const drawn = drawRectangle(s.doc, s.id, [rx[0], ry[0]], [rx[1], ry[1]]).doc;
    const cache = new BodyCache(kernel);
    try {
      const build = await rebuildTimeline(pocketed, cache, kernel);
      const host = Object.entries(build.bodies)[0];
      if (host === undefined || Object.keys(build.bodies).length !== 1) continue; // the pocket took it apart
      const memory = new ReachMemory();
      for (let k = 0; k < 4; k++) {
        const d = (whole(2) === 0 ? 1 : -1) * (1 + whole(N - 1));
        let shared = 0;
        if (d < 0) for (let x = rx[0]; x < rx[1]; x++) for (let y = ry[0]; y < ry[1]; y++) for (let z = N + d; z < N; z++) if (!inPocket(x, y, z)) shared++;
        const made = extrudeSketch(drawn, s.id, Math.abs(d), d < 0);
        const spec = await featureSpec(kernel, made.doc, made.doc.timeline.features.find((f) => f.id === made.id)!);
        const got = await chooseOperation(kernel, { specs: [spec], way: d < 0 ? "-" : "+", length: Math.abs(d), hosts: [{ body: host[0], handle: host[1].handle, near: true }], others: [], memory, release: (b) => cache.release(b) });
        const want = shared > 0 ? "cut" : "new";
        assert.equal(got.operation, want, `seed ${seed}, extrude ${k + 1}: ${d} mm of ${rx}/${ry} over a pocket ${px}/${py} ${deep} deep shares ${shared} cubes`);
        seen[want]++;
      }
    } finally {
      await cache.close();
    }
  }
  assert.ok(seen.new >= 20 && seen.cut >= 20 && seen.new + seen.cut >= 100, JSON.stringify(seen));
});
