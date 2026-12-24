// Each of the timeline model's planted bugs (MODEL_FAULTS, timeline-model.ts)
// written as the same mistake in the real code (step 24e3): Design's
// timeline edits, rebuild, naming and data, and core's history and file
// writer. `run.ts` plants one at a time by editing the source in place,
// runs the check that should catch it (Design's seeded timeline sessions on
// the real kernel, or history-fuzz for the one history), puts the file back
// and records which check failed. `test/planted.test.ts` (in `npm test`)
// keeps this table honest: every fault has a plant, and every text it
// replaces is still in its file exactly once, so a plant can't silently stop
// applying when the code moves on.
//
// `caught` is the check that caught it when planted by hand. Where Design
// guards against the mistake itself, a different check catches it than the
// model's (`CAUGHT_BY` in test/timeline-session.test.ts); `why` says so.

import type { NamingFault } from "../src/naming-model.ts";
import type { ModelFault } from "../src/timeline-model.ts";

export interface Edit {
  /** From the repository root. */
  file: string;
  find: string;
  replace: string;
}

export interface Plant {
  /** The mistake, in Design's terms. */
  what: string;
  edits: Edit[];
  /**
   * The checks to run, in order, until one fails: "timeline", Design's
   * seeded sessions against the model (12 seeds × 150 steps); "split",
   * its sessions of bodies coming apart (`splitSession`); "history",
   * test/history-fuzz.test.ts; "naming", journeys/naming.journey.ts (step
   * 26c: Design against the naming model on the real kernel).
   */
  run: ("timeline" | "split" | "history" | "naming" | "follow")[];
  /** The timeline session's failing check, or text in history-fuzz's or the naming journey's failure. */
  caught: string;
  /** Why the check differs from the model's own, when it does. */
  why?: string;
}

const EDITS = "workspaces/design/src/timeline-edits.ts";
const REBUILD = "workspaces/design/src/rebuild.ts";
const MOVE = "workspaces/design/src/move.ts";
const NAMING = "workspaces/design/src/naming.ts";
const DOCUMENT = "workspaces/design/src/document.ts";
const COMBINE = "workspaces/design/src/combine.ts";
const NAMES = "workspaces/design/src/boolean-names.ts";
const BUILT = "workspaces/design/src/built-body.ts";

export const PLANTS: Record<ModelFault, Plant> = {
  "reorder-past-dependency": {
    what: "reorderItem lets an item move before the item it is built from",
    edits: [{ file: EDITS, find: "  if (from) return { refused:", replace: "  if (from && false) return { refused:" }],
    run: ["timeline"],
    caught: "outcome differs from the model",
  },
  "build-suppressed": {
    what: "rebuildTimeline builds suppressed items",
    edits: [{ file: REBUILD, find: '    else if (f.suppressed) results[f.id] = { status: "suppressed" };', replace: '    else if (f.suppressed && false) results[f.id] = { status: "suppressed" };' }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "ignore-marker": {
    what: "rebuildTimeline ignores the rollback marker",
    edits: [
      { file: REBUILD, find: '  let rolled = marker === "start";', replace: "  let rolled = false;" },
      { file: REBUILD, find: "    if (marker === f.id) rolled = true;", replace: "" },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "reuse-ids": {
    what: "sketch ids are the largest id in use + 1, not the counter, so a deleted curve's id comes back",
    edits: [
      {
        file: "workspaces/design/src/sketch.ts",
        find: "  return [`${prefix}-${doc.nextId}`, { ...doc, nextId: counted(doc.nextId + 1) }];",
        replace:
          '  const used = [...doc.timeline.features.map((f) => f.id), ...doc.sketches.flatMap((s) => [...s.points, ...s.curves].map((x) => x.id))];\n  const n = Math.max(0, ...used.map((u) => Number(u.split("-").pop()))) + 1;\n  return [`${prefix}-${n}`, { ...doc, nextId: counted(Math.max(doc.nextId, n + 1)) }];',
      },
    ],
    run: ["timeline", "history"],
    caught: "a new id is already in use",
    why: "the timeline sessions only see a reused id when the newest id is deleted and then a new one taken; in Design points, extrudes and presets take ids too, so in 12 × 150 steps the newest is rarely a curve that gets deleted. history-fuzz deletes and draws on one sketch for 4,000 steps and catches it. From 26e (face sketches in the sessions' random steps) the timeline sessions reach a reused id first and their fresh-id check catches it",
  },
  "side-names-by-list": {
    what: "outlineCurves names a side by its place in the outline instead of the curve its piece came from",
    edits: [{ file: NAMING, find: "(curves[p.curve][p.index] ?? null)", replace: "(curves[p.curve][piece] ?? null)" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "stale-extrude-cache": {
    what: "BodyCache keys an extrude's body by its distance alone, so an edit to its sketch doesn't reach it",
    edits: [{ file: REBUILD, find: "    const key = JSON.stringify(spec);", replace: '    const key = JSON.stringify("extrude" in spec ? spec.extrude.distance : spec);' }],
    run: ["timeline"],
    caught: "the rebuild differs from a rebuild from scratch",
    why: "the stale body is wrong against both the model and a rebuild from scratch; with 26e's random steps the first session to meet it fails the from-scratch check first (recorded from planted/run.ts, 2026-10-22)",
  },
  "cascade-delete": {
    what: "deleteItem also deletes the items built from it",
    edits: [{ file: EDITS, find: "  const features = all.filter((f) => f !== item);", replace: "  const features = all.filter((f) => f !== item && !f.dependsOn.includes(id));" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "keep-redo": {
    what: "the history keeps the steps that could be redone when a new step is recorded",
    edits: [
      { file: "packages/core/src/model/history.ts", find: "      entries.length = index + 1; // nothing to redo after a new step", replace: "" },
      { file: "packages/core/src/model/history.ts", find: "        entries.push(entry(snapshot, label, mergeKey, t));", replace: "        entries.splice(index + 1, 0, entry(snapshot, label, mergeKey, t));" },
    ],
    run: ["history"],
    caught: "history-fuzz",
    why: "Design's timeline sessions keep their own undo stacks; the one history is core's, which history-fuzz checks",
  },
  "save-drops-suppressed": {
    what: "opening a file forgets which items are suppressed",
    edits: [{ file: DOCUMENT, find: "  const read = withRuledNames(d as DesignDocument);", replace: "  for (const f of d.timeline.features) f.suppressed = false;\n  const read = withRuledNames(d as DesignDocument);" }],
    run: ["timeline"],
    caught: "save and open changed the rebuild",
  },
  "resolve-falls-back": {
    what: "resolveReference falls back to face 0 when a name is gone",
    edits: [{ file: "workspaces/design/src/references.ts", find: "  return i < 0 ? null : i;", replace: "  return i < 0 ? 0 : i;" }],
    run: ["timeline"],
    caught: "a broken reference resolved to another face",
  },
  "edit-leaks": {
    what: "Edit feature (editFeature, step 25a2) also gives the first extrude the distance typed for another",
    edits: [
      {
        file: "workspaces/design/src/feature-edit.ts",
        find: '  if (now.shape === "sketch-extrude") return setExtrudeDistance(doc, sizes.height!, id);',
        replace: '  if (now.shape === "sketch-extrude") return setExtrudeDistance(setExtrudeDistance(doc, sizes.height!, doc.timeline.features.find(isSketchExtrude)!.id), sizes.height!, id);',
      },
    ],
    run: ["timeline"],
    caught: "an edit changed an item that doesn't depend on it",
  },
  "sphere-one-name": {
    what: "nameBody names a sphere's lower half as its upper",
    edits: [{ file: NAMING, find: '    if (r.role !== "side" || r.piece === undefined) return r.role;', replace: '    if (r.role !== "side" || r.piece === undefined) return r.role === "lower" ? "upper" : r.role;' }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
    why: "Design drops a name two faces share (naming.ts onlyOnce), so both halves lose their names instead of sharing one",
  },
  "rebuild-drifts": {
    what: "shownBodies keeps a counter between rebuilds and every other body's volume is a thousandth out",
    edits: [
      {
        file: "workspaces/design/src/scene.ts",
        find: "      view = await cache.view(b.handle);",
        replace: "      const real = await cache.view(b.handle);\n      const g = globalThis as { drift?: number };\n      view = (g.drift = (g.drift ?? 0) + 1) % 2 === 0 ? { ...real, volume: real.volume * 1.001 } : real;",
      },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
    why: "the drifted volume is off against both the model and a rebuild from scratch; with 26e's random steps the first session to meet it fails the from-scratch check first (recorded from planted/run.ts, 2026-10-22); from 35e2m (Duplicate drawn too, 2026-11-07, planted/run.ts) the sessions change and the first to meet it fails the model check first (already so on main before Duplicate)",
  },
  "resolve-last-body-only": {
    what: "a reference is looked for only on the last body shown, as while there was one body",
    edits: [
      {
        file: "workspaces/design/src/scene.ts",
        find: '  const b = r === null || r.kind === "body" ? -1 : scene.bodies.findIndex((x) => x.names.feature === r.featureId && !x.combined);',
        replace: '  const last = scene.bodies.length - 1;\n  const b = r !== null && r.kind !== "body" && scene.bodies[last]?.names.feature === r.featureId && !scene.bodies[last].combined ? last : -1;',
      },
    ],
    run: ["timeline"],
    caught: "a reference was lost",
  },
  // 35f1d2: Combine's. Design's sessions make Combines once "35" is in LANDED (the next kernel, with face merging):
  // recorded on that kernel built locally with the sessions given MODEL_KNOWS, 2026-11-04.
  "combine-tool-kept": {
    what: "a Combine leaves its tools in the design though Keep tools is off",
    edits: [{ file: REBUILD, find: "    for (const tool of [...(step.keepTools ? (step.pieces ?? []) : step.tools), ...(step.uses ?? [])]) delete work[tool];", replace: "    for (const tool of step.keepTools ? (step.pieces ?? []) : step.tools.slice(0, 0)) delete work[tool];" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-not-held": {
    what: "a Combine's target keeps its body as it was",
    edits: [
      { file: REBUILD, find: "    delete work[step.target];\n", replace: "" },
      { file: REBUILD, find: "      work[nb.id] = { feature: nb.id === step.target", replace: "      if (nb.id !== step.target) work[nb.id] = { feature: nb.id === step.target" },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-pieces-dropped": {
    what: "a Combine's pieces apart from its target are left out",
    edits: [{ file: REBUILD, find: "      work[nb.id] = { feature: nb.id === step.target", replace: "      if (nb.id === step.target) work[nb.id] = { feature: nb.id === step.target" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-op-ignored": {
    what: "changing a Combine's operation keeps the old one",
    edits: [{ file: COMBINE, find: "parameters: { ...old.intent.parameters, operation, keepTools }", replace: "parameters: { ...old.intent.parameters, keepTools }" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
    why: "Design's summary words change with the operation, so its data changes and the edit counts as done; the model's planted bug leaves its data as it was (no change). From 35e2m (Duplicate drawn too, 2026-11-07) the first session to meet it failed the edit's outcome check first; by 8 Dec (the nightly's share 6/7, and again by hand on 11 Dec) the first one to meet it rebuilds with the old operation and fails the rebuild check before any outcome check: caught either way, the words recorded are the ones seen",
  },
  "combine-refusal-changes": {
    what: "a Combine the kernel refuses still uses its tools up",
    edits: [
      {
        file: REBUILD,
        find: "        return { status: \"failed\", cause: \"error\", message: `${label} can't be made: ${who === null ? e.message : where + roundWords(who, where !== \"\")}`",
        replace: "        for (const tool of step.keepTools ? [] : step.tools) delete bodies[tool];\n        return { status: \"failed\", cause: \"error\", message: `${label} can't be made: ${who === null ? e.message : where + roundWords(who, where !== \"\")}`",
      },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-tags-dropped": {
    what: "pieces of a split face are never tagged",
    edits: [{ file: NAMES, find: 'return (carrying.get(name)?.length ?? 1) > 1 ? `${name}#${tagOf(k, name).join(",")}` : name;', replace: "return name;" }],
    run: ["timeline"],
    caught: "two faces share a name",
  },
  "combine-first-piece": {
    what: "a name on a split face goes to its first piece, never by tag, origin or size",
    edits: [{ file: NAMES, find: "  if (pieces.length === 1) {\n    const [one] = pieces;", replace: "  if (pieces.length >= 1) {\n    const [one] = pieces;" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
    why: "found at seed 95 only, beyond planted/session.ts's seeds 1 to 30; its 3 steps shrunk from seed 95 are saved in test/regressions/timeline-design/plant-combine-first-piece-95.json, which session.ts replays after the seeds (2026-11-07); from 35e2m (Duplicate drawn too, 2026-11-07, planted/run.ts) a session within seeds 1 to 30 met it first, as a reference lost; by 4 Dec (nightly app-plants, share 2/7, and locally on main 8bef53f) an earlier step of those sessions sees it first, as the rebuild differing from the model (test audit batch 9)",
  },
  // 35f1e2: recorded on the #132 kernel built locally with the sessions given MODEL_KNOWS, 2026-11-05.
  "combine-face-moves-with-target": {
    what: "every face of a Combine's result is carried by the target's Moves, so a sketch on a tool's face slides when the target moves",
    edits: [
      {
        file: REBUILD,
        find: "    const frames = framesOfResult(h, built);",
        replace: "    const frames = framesOfResult(h, new Map([...built.keys()].map((k) => [k, built.get(t.handle)!] as const)));",
      },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
    why: "found at seed 140 only (a sketch on a tool's face of a combined body, then the target's Move changed, is rare in the sessions); its 16 steps shrunk from seed 140 are saved in test/regressions/timeline-design/plant-combine-face-moves-140.json, which planted/session.ts replays after its seeds 1 to 30 (2026-11-07); workspaces/design/test/combine-scene.test.ts catches it by hand",
  },
  "combine-move-refused": {
    what: "a Move of a Combine's result fails, as before the app used the kernel's body_move (35f1f2a)",
    edits: [
      {
        file: REBUILD,
        find: "    const handle = await cache.moved(b.handle, motions);",
        replace: "    if (Number(\"1\")) return { status: \"failed\", cause: \"error\", message: `${f.provenance.self.label} can't move a Combine's result yet` };\n    const handle = await cache.moved(b.handle, motions);",
      },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-move-frames-kept": {
    what: "a moved Combine's result keeps its faces' frames as they were, so a sketch on it stays behind when its Move changes (35f1f2a)",
    edits: [{ file: REBUILD, find: "    moved.push([id, { ...b, handle, frames }]);", replace: "    moved.push([id, { ...b, handle, frames: Number(\"1\") ? b.frames : frames }]);" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-copy-refused": {
    what: "a Duplicate of a Combine's result fails, as before 35f1f2c",
    edits: [{ file: REBUILD, find: "  const motion = plane === undefined ? null : mirrorMotion(plane, answer);\n", replace: "  if (b.spec === null && Number(\"1\")) return { status: \"failed\", cause: \"error\", message: `${label} can't copy a Combine's result yet` };\n  const motion = plane === undefined ? null : mirrorMotion(plane, answer);\n" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "combine-copy-roles-merged": {
    what: "a copy of a Combine's result names each face by its role alone, as a plain copy's, so two inputs' faces of one role read the same (35f1f2c)",
    edits: [{ file: BUILT, find: "  return `face:${dup}/${role}:${curve === undefined ? feature : `${feature}~${curve}`}`;", replace: "  return `face:${dup}/${role}${curve === undefined ? \"\" : `:${curve}`}`;" }],
    run: ["timeline"],
    // In the real code the model (still telling the roles apart) differs first; the model's own copy of this fault is caught by "two faces share a name" (timeline-session.test.ts).
    caught: "the rebuild differs from the model",
  },
  "combine-edge-tags-dropped": {
    what: "a Combine's result names its edges by their faces' names without the tags (rule 5 says with them)",
    edits: [
      {
        file: NAMES,
        find: "      const [fa, fb] = [full[bi][pair[0]] ?? null, full[bi][pair[1]] ?? null];",
        replace: '      const [fa, fb] = [full[bi][pair[0]]?.split("#")[0] ?? null, full[bi][pair[1]]?.split("#")[0] ?? null];',
      },
    ],
    run: ["timeline"],
    caught: "two edges share a name",
    why: "recorded on the #132 kernel built locally with MODEL_KNOWS, 2026-11-05 (seed 3); before 35f1e2 the sessions named a combined body's edges themselves from its faces' full names, so this mistake in the app was never compared: they now read the names the app writes; from 35e2m (Duplicate drawn too, 2026-11-07, planted/run.ts) the sessions change and the first to meet it fails the edge-name check first",
  },
  "save-stamps": {
    what: "each save writes a counter into the file",
    edits: [
      {
        file: "packages/core/src/model/project.ts",
        find: '  return writeJson(project, "project") + "\\n";',
        replace: '  const g = globalThis as { saves?: number };\n  return writeJson({ ...project, saved: (g.saves = (g.saves ?? 0) + 1) }, "project") + "\\n";',
      },
    ],
    run: ["timeline"],
    caught: "outcome differs from the model",
    why: "Design's subject tells an edit that changed nothing by its saved file, so a file that changes on every save turns an unchanged edit into a done one, before any save-and-open step",
  },
  "uprights-as-given": {
    what: "nameBody orders the edge between two sides by name, not by the way round the outline",
    edits: [{ file: NAMING, find: "      if (isSide(pair[0]) && isSide(pair[1])) return `${a}>${b}`;", replace: "      if (isSide(pair[0]) && isSide(pair[1])) return a <= b ? `${a}>${b}` : `${b}>${a}`;" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "cap-edges-swapped": {
    what: "nameBody swaps an extrude's start and end caps",
    edits: [{ file: NAMING, find: '    if (r.role !== "side" || r.piece === undefined) return r.role;', replace: '    if (r.role !== "side" || r.piece === undefined) return r.role === "start" ? "end" : r.role === "end" ? "start" : r.role;' }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "end-edges-named-start": {
    what: "nameBody names an extrude's end cap as its start",
    edits: [{ file: NAMING, find: '    if (r.role !== "side" || r.piece === undefined) return r.role;', replace: '    if (r.role !== "side" || r.piece === undefined) return r.role === "end" ? "start" : r.role;' }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
    why: "Design drops a name two faces share (naming.ts onlyOnce), so both caps and their edges lose their names instead of sharing them",
  },
  "lost-sketch-fails": {
    what: "settleKept never keeps a lost sketch's shape (the rule before 24d2)",
    edits: [{ file: REBUILD, find: "    else if (was !== undefined && (await makesOutline(kernel, before, sketch, regionOf(f), made)))", replace: "    else if (false && was !== undefined && (await makesOutline(kernel, before, sketch, regionOf(f), made)))" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "kept-not-forgotten": {
    what: "settleKept never forgets a kept shape and extrudeSpec builds from it even when the sketch is whole again",
    edits: [
      { file: REBUILD, find: "        if (await makesOutline(kernel, doc, sketch, regionOf(f), made)) {", replace: "        if (keptOf(doc, f) === undefined && (await makesOutline(kernel, doc, sketch, regionOf(f), made))) {" },
      {
        file: REBUILD,
        find: "  const lost = (cause: LostCause, message: string, curves: string[]) => keptSpec(keptOf(doc, f), distance, flip, { cause, sketch: sketchId, message, curves }, kernel, region, both);",
        replace:
          '  const lost = (cause: LostCause, message: string, curves: string[]) => keptSpec(keptOf(doc, f), distance, flip, { cause, sketch: sketchId, message, curves }, kernel, region, both);\n  if (keptOf(doc, f) !== undefined) return await lost("open-outline", "kept", []);',
      },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "save-drops-kept": {
    what: "opening a file forgets the extrudes' kept shapes",
    edits: [{ file: DOCUMENT, find: "  const read = withRuledNames(d as DesignDocument);", replace: "  delete d.kept;\n  const read = withRuledNames(d as DesignDocument);" }],
    run: ["timeline"],
    caught: "save and open changed the rebuild",
  },
  "warning-dropped": {
    what: "an extrude built from its kept shape carries no warning",
    edits: [{ file: REBUILD, find: "curves: idsOf(kept), warning, ...(kept.origin === true", replace: "curves: idsOf(kept), ...(kept.origin === true" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "full-replay": {
    what: "rebuildTimeline empties the body cache first (before its use starts: inside it the cache only frees once the use ends, so a clear there changes nothing), so every body is built again",
    edits: [{ file: REBUILD, find: "    return await cache.using(async () => {\n      const build = await buildTimeline(doc, cache, calls, slow, timing);", replace: "    await cache.clear();\n    return await cache.using(async () => {\n      const build = await buildTimeline(doc, cache, calls, slow, timing);" }],
    run: ["timeline"],
    caught: "an edit rebuilt bodies that didn't change",
  },
  "body-kept-by-item": {
    what: "rebuildTimeline reuses a feature's last body while the feature's own data is unchanged, so an edit to its sketch never reaches it",
    edits: [
      {
        file: REBUILD,
        find: "      const r = await buildFeature(doc, f, results, bodies, cache, kernel, index);",
        replace: [
          "      const g = globalThis as { prev?: WeakMap<object, Map<string, { k: string; r: FeatureResult; made: [string, BuiltBody][] }>> };",
          "      const prev = (g.prev ??= new WeakMap());",
          "      if (!prev.has(cache)) prev.set(cache, new Map());",
          "      const k = JSON.stringify(f);",
          "      const old = prev.get(cache)!.get(f.id);",
          "      const held = old?.r.status === \"built\" && old.made.every(([, b]) => [...(cache as unknown as { bodies: Map<string, { handle: unknown }> }).bodies.values()].some((c) => c.handle === b.handle));",
          "      if (old && old.k === k && held) for (const [id, b] of old.made) bodies[id] = b;",
          "      const r = old && old.k === k && held ? old.r : await buildFeature(doc, f, results, bodies, cache, kernel, index);",
          "      prev.get(cache)!.set(f.id, { k, r, made: (r.status === \"built\" ? (r.bodies ?? []) : []).map((id) => [id, bodies[id]] as [string, BuiltBody]) });",
        ].join("\n"),
      },
    ],
    run: ["timeline"],
    caught: "the rebuild differs from a rebuild from scratch",
    why: "the reused body is wrong; since 35eb the plant also puts the old item's bodies back under their body ids, so the second rebuild of the same document differs from the first before the comparison with a rebuild from scratch is reached; from 35e2m (Duplicate drawn too, 2026-11-07, planted/run.ts) the sessions change and the first to meet it fails the from-scratch check first (already so on main before Duplicate)",
  },
  // 26e: the timeline's rules on a face sketch, and the greying unified.
  "suppress-fails-dependents": {
    what: "an extrude of a suppressed sketch fails, as before 26e, instead of being greyed (Q3)",
    edits: [{ file: REBUILD, find: '    if (item !== undefined && input?.status === "suppressed") return { status: "greyed", by: sketchId };', replace: '    if (item !== undefined && input?.status === "suppressed") return { status: "failed", cause: "failed-input", input: sketchId, message: "suppressed" };' }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "greyed-warns": {
    what: "a sketch on a suppressed feature's face is held with its plane lost instead of greyed",
    edits: [{ file: REBUILD, find: '    if (on?.status === "suppressed") return { status: "greyed", by: id };', replace: "" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "lost-plane-not-held": {
    what: "settleKept never holds a lost face sketch's placement, so it goes back to where it was drawn",
    edits: [{ file: REBUILD, find: "      else if (held === undefined) keep = (await wasAt(content.id))?.plane;", replace: "      else if (held === undefined) keep = undefined;" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "face-sketch-unbound": {
    what: "reorderItem lets a sketch move before the feature whose face it is on (answer 7), and that feature after it",
    edits: [
      { file: EDITS, find: "  const from = features.find((f) => item.dependsOn.includes(f.id) && place(f.id) > to);", replace: "  const from = features.find((f) => !isSketchItem(item) && item.dependsOn.includes(f.id) && place(f.id) > to);" },
      { file: EDITS, find: "  const user = features.find((f, j) => j < to && f.dependsOn.includes(id));", replace: "  const user = features.find((f, j) => j < to && !isSketchItem(f) && f.dependsOn.includes(id));" },
    ],
    run: ["timeline"],
    caught: "outcome differs from the model",
  },
  "move-shift-then-turn": {
    what: "a Move shifts its bodies first and turns them about the pivot after",
    edits: [{ file: "workspaces/design/src/move.ts", find: "  return v.x === 0 && v.y === 0 && v.z === 0 ? sized : [...sized, { move: [v.x, v.y, v.z] }];", replace: "  return v.x === 0 && v.y === 0 && v.z === 0 ? sized : [{ move: [v.x, v.y, v.z] }, ...sized];" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "move-not-held": {
    what: "a Move builds its moved bodies but leaves the timeline's bodies where they were",
    edits: [{ file: REBUILD, find: "  for (const [id, b] of moved) bodies[id] = b;", replace: "" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "move-all-or-none": {
    what: "a Move with one body no longer there fails whole, so the other bodies it moves drop back (SL #506 item 4)",
    edits: [{ file: REBUILD, find: "  if (from.length === 0 && gone.length > 0) return gone[0].failed;", replace: "  if (gone.length > 0) return gone[0].failed;" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "sketch-not-carried": {
    what: "a sketch on a moved face follows its height but not a Move's slide along it or turn about it (35e2h's compromise back)",
    edits: [{ file: REBUILD, find: "const carry = p.body === undefined ? null : carried(", replace: "const carry = Number(\"1\") ? null : carried(" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "extrude-base-dropped": {
    what: "an extrude of a face sketch starts its frame from the world's, not from its sketch's, so a sketch on it stays behind when a Move edit carries the sketch it was made from (SL #759 item 4 undone)",
    edits: [{ file: REBUILD, find: "curves: spec.curves, ...(asked.base && { base: asked.base }) }", replace: "curves: spec.curves, ...(Number(\"0\") && asked.base && { base: asked.base }) }" }],
    // Design's timeline sessions draw only on tops, where the face found by name puts the sketch right anyway: none of
    // seeds 1 to 120 (nor the model's seed 26, shrunk) catches it there (test audit 2026-12-04, AE-4). The journey
    // pulls a part out of a side face, as the bug needs.
    run: ["follow"],
    caught: "merged-top-extrude-join: Join, the block over the pulled-out part: the block follows Box 1's Move",
  },
  "move-bodies-kept": {
    what: "an edited Move keeps its old bodies whatever was picked (35e2i undone)",
    edits: [{ file: MOVE, find: "const kept = sameBodies ? null : items!;", replace: "const kept = Number(\"1\") ? null : items!;" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "reorder-past-shaper": {
    what: "a reorder lets an item pass the Move or Combine that placed or changed a body it works on (SL #506 item 1)",
    edits: [{ file: EDITS, find: "  for (const s of shapings(doc.timeline.features)) {", replace: "  for (const s of shapings([])) {" }],
    run: ["timeline"],
    caught: "outcome differs from the model",
    why: "Design's seeds 1 to 30 stopped reaching it (the nightly's share 6/7 on 8 Dec and by hand on 11 Dec: NOT CAUGHT); seed 62 does at step 83 (a Move, a Copy, then a reorder the model refuses as after-dependent), shrunk to 3 steps in test/regressions/timeline-design/plant-reorder-past-shaper-62.json, which planted/session.ts replays after the seeds (11 Dec)",
  },
  "reorder-past-reader": {
    what: "a reorder lets a Copy or a Combine keeping its tools pass a later item that changes a body it works on (SL #676 item 1)",
    edits: [{ file: EDITS, find: "  for (const r of readings(doc.timeline.features)) {", replace: "  for (const r of readings([])) {" }],
    run: ["timeline"],
    caught: "outcome differs from the model",
    why: "Design's seeds 1 to 30 don't reach it (a Copy or kept tool's Combine dragged past a later change of its body is rare); its 7 steps shrunk from seed 49 are saved in test/regressions/timeline-design/plant-reorder-past-reader-49.json, which planted/session.ts replays after the seeds (2026-11-12); workspaces/design/test/combine-shaping.test.ts catches it by hand",
  },
  "reorder-past-face-body": {
    what: "a reorder lets a sketch on a face pass a Move or Combine changing the body it is drawn on, or that item pass the sketch (SL #676 item 3)",
    edits: [
      { file: EDITS, find: "  const holds = sketchHolds(doc, item);", replace: "  const holds = null as ReturnType<typeof sketchHolds>;" },
      { file: EDITS, find: "    const on = sketchHolds(doc, x);", replace: "    const on = null as ReturnType<typeof sketchHolds>;" },
    ],
    run: ["timeline"],
    caught: "outcome differs from the model",
  },
  "combine-uses-up-later": {
    what: "a Combine put in at a rolled-back marker uses up a tool a later item works on (SL #676 item 2)",
    edits: [{ file: COMBINE, find: "  refuseUsedUpLater(doc, insertAt(doc), keepTools ? [] : tools, label);", replace: "  refuseUsedUpLater(doc, insertAt(doc), [], label);" }],
    run: ["timeline"],
    caught: "outcome differs from the model",
  },
  "split-copied-in-half": {
    what: "a Duplicate of a body that came apart copies only the part keeping the body's id (bug-reports #75 M2-6)",
    edits: [{ file: REBUILD, find: "  for (const s of splits.here) copies.push(", replace: "  for (const s of splits.here.slice(0, 0)) copies.push(" }],
    run: ["split"],
    caught: "the rebuild differs from the model",
  },
  "split-combined-in-half": {
    what: "a Combine of a body that came apart works on only the part keeping the body's id (bug-reports #75 M2-6)",
    edits: [{ file: REBUILD, find: "splitSteps([target], tools, keepTools, operation, splits.here), operation, \"combine\", done, bodies, cache, false, splits.here);", replace: "splitSteps([target], tools, keepTools, operation, []), operation, \"combine\", done, bodies, cache, false, []);" }],
    run: ["split"],
    caught: "the rebuild differs from the model",
  },
  "duplicate-no-body": {
    what: "a Duplicate builds but makes no copy (35e2)",
    edits: [{ file: REBUILD, find: "  for (const [to, copy] of copies) bodies[to] = copy;", replace: "  if (Number(\"1\")) return { status: \"built\" };\n  for (const [to, copy] of copies) bodies[to] = copy;" }],
    run: ["timeline"],
    caught: "the rebuild differs from the model",
  },
  "duplicate-source-names": {
    what: "a copy's faces keep the names of the body it was copied from (35e2)",
    edits: [{ file: REBUILD, find: "      return { feature: f.id, handle: spec === b.spec", replace: "      return { feature: b.feature, handle: spec === b.spec" }],
    run: ["timeline"],
    caught: "two faces share a name",
  },
};

const FACE = "workspaces/design/src/face-sketch.ts";
const SKETCH = "workspaces/design/src/sketch.ts";
const ASK = "workspaces/design/src/delete-ask.ts";
const EDGES = "workspaces/design/src/face-edges.ts";
const PROJECTION = "workspaces/design/src/projection.ts";
const WORKSPACE = "workspaces/design/src/workspace.ts";

/** A plant in Design's sketch on a face (step 26c), and the naming model's bug it is the same mistake as, when it is one. */
export interface NamingPlant extends Plant {
  fault?: NamingFault;
}

/**
 * Bugs planted in Design's sketch on a face (step 26c): the naming model's
 * own bugs (NAMING_FAULTS) where Design can make the same mistake, and
 * mistakes only Design can make. `caught` is text in the naming journey's
 * first failure (the test's title, then its words). The model's bugs left
 * out have no counterpart in Design yet: the cut's (bite-fails,
 * empty-cut-builds, delete-keeps-dependents), side-by-index (Design's
 * lines are ids, never places), suppress-greys-all-after (Design greys by
 * what an item is built from, never by place), frame-follows-face (Design
 * never keeps a face's middle), and ambiguous-picks-first (no Design
 * outline names two faces alike: rebuild's `sharedBy`).
 */
export const NAMING_PLANTS: Record<string, NamingPlant> = {
  "plane-stays-put": {
    fault: "plane-stays-put",
    what: "a face sketch stays on the plane it was drawn on, whatever its face does",
    edits: [{ file: REBUILD, find: "const placement = { plane: frameNow(squared(p.frame)!, outward, view.face_centroids[face], carry), side: p.side };", replace: "const placement = { plane: squared(p.frame)!, side: p.side };" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "normal-follows-face": {
    fault: "normal-follows-face",
    what: "a face sketch's side is worked out again from its face, so it flips with the face",
    edits: [
      {
        file: REBUILD,
        find: "const placement = { plane: frameNow(squared(p.frame)!, outward, view.face_centroids[face], carry), side: p.side };",
        replace: "const placement = { plane: frameNow(squared(p.frame)!, outward, view.face_centroids[face], carry), side: frameNow(squared(p.frame)!, outward, view.face_centroids[face], carry).normal.reduce((a, x, k) => a + x * outward[k], 0) < 0 ? -1 : 1 };",
      },
    ],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "frame-not-turned": {
    fault: "frame-not-turned",
    what: "a face sketch's frame keeps the axes it was drawn with when its face turns (the model's fault: only its origin moves)",
    edits: [{ file: FACE, find: "xAxis: turned(drawn.xAxis, drawn.normal, n), normal: n })!;", replace: "xAxis: drawn.xAxis, normal: drawn.normal })!;" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "origin-at-corner": {
    fault: "origin-at-corner",
    what: "a face sketch's origin is the point of the face it was given, not where the world's origin meets the plane",
    edits: [{ file: FACE, find: "  return squared({ origin: scale(n, dot(point, n)), xAxis: turned(drawn.xAxis, drawn.normal, n), normal: n })!;", replace: "  return squared({ origin: [...point] as Vec3, xAxis: turned(drawn.xAxis, drawn.normal, n), normal: n })!;" }],
    run: ["naming"],
    caught: "hand-worked: a box's top",
    why: "the hand-worked box top (origin (0,0,20), not the face's middle) comes before the Fusion answers",
  },
  "lost-plane-silent": {
    fault: "lost-plane-silent",
    what: "a face sketch held at its last placement says nothing",
    edits: [{ file: REBUILD, find: "side: p.side }, plane: { cause, face: plane, message: planeWords(cause, f.provenance.self.label) }, ...(unsolved", replace: "side: p.side }, ...(unsolved" }],
    run: ["naming"],
    caught: "hand-worked: a sketch on a cylinder's flat top",
    why: "the hand-worked file naming a cylinder's side comes before the Fusion answers",
  },
  "lost-plane-moves": {
    fault: "lost-plane-moves",
    what: "a face sketch whose face is lost goes back to where it was drawn, not where it last was",
    edits: [{ file: REBUILD, find: "placement: { plane: squared(p.held ?? p.frame)!, side: p.side }", replace: "placement: { plane: squared(p.frame)!, side: p.side }" }],
    run: ["naming"],
    caught: "seeded:",
    why: "in each Fusion case the face is lost where it was drawn; the seeded sessions move it first",
  },
  "source-lost-silent": {
    fault: "source-lost-silent",
    what: "an extrude of a held face sketch says nothing",
    edits: [{ file: REBUILD, find: "...(spec.warning ? { warning: spec.warning } : {}), ...(source ? { source } : {}) };", replace: "...(spec.warning ? { warning: spec.warning } : {}) };" }],
    run: ["naming"],
    caught: "hand-worked: a sketch on a cylinder's flat top",
    why: "the hand-worked file naming a cylinder's side comes before the Fusion answers",
  },
  "extrude-ignores-side": {
    fault: "extrude-ignores-side",
    what: "an extrude of a face sketch goes along the frame's normal, whichever way the sketch faces",
    edits: [{ file: REBUILD, find: "  const back = (at.side === -1) !== flip;", replace: "  const back = flip;" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "reorder-ignores-plane": {
    fault: "reorder-ignores-plane",
    what: "a face sketch doesn't depend on its face's feature, so it can be dragged before it",
    edits: [{ file: SKETCH, find: "{ plane: face.plane }, [face.feature], [{", replace: "{ plane: face.plane }, [], [{" }],
    run: ["naming"],
    caught: "but does not depend on it",
    why: "Design's reader now refuses a face sketch that doesn't depend on its face's feature, so the first naming test to save and open one fails there (the 7 Dec nightly, share 5/7, and by hand 11 Dec: 48d3's hand-worked case), before the Fusion answers reach the drag",
  },
  "delete-takes-sketch": {
    fault: "delete-takes-sketch",
    what: "deleting a feature deletes the sketches on its faces too",
    edits: [{ file: EDITS, find: "  const features = all.filter((f) => f !== item);", replace: '  const features = all.filter((f) => f !== item && !(f.intent.type === "sketch" && f.dependsOn.includes(id)));' }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "delete-no-ask": {
    fault: "delete-no-ask",
    what: "deleting a feature a sketch is on doesn't ask first",
    edits: [{ file: ASK, find: "  const users = before.timeline.features.filter((f) => f.dependsOn.includes(id));", replace: '  const users = before.timeline.features.filter((f) => f.dependsOn.includes(id) && f.intent.type !== "sketch");' }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "suppress-keeps-dependents": {
    fault: "suppress-keeps-dependents",
    what: "a sketch on a suppressed feature's face is held with its plane lost, not greyed",
    edits: [{ file: REBUILD, find: '    if (on?.status === "suppressed") return { status: "greyed", by: id };', replace: "" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "greyed-loses-hold": {
    fault: "greyed-loses-hold",
    what: "settling judges held placements with suppression on, so a face redrawn away while greyed is never held",
    edits: [{ file: REBUILD, find: "  const features = suppressed ? doc.timeline.features : doc.timeline.features.map((f) => (f.suppressed ? { ...f, suppressed: false } : f));", replace: "  const features = doc.timeline.features;" }],
    run: ["naming"],
    caught: "seeded:",
    why: "Design falls back to the frame as drawn when nothing is held, which in the Fusion case Q3 is where the hold would be; the seeded sessions move the face before suppressing",
  },
  "greyed-extrude-fails": {
    what: "an extrude of a greyed sketch fails (red) instead of greying with it",
    edits: [{ file: REBUILD, find: '    if (item !== undefined && input?.status === "greyed") return { status: "greyed", by: input.by };', replace: "" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "flip-ignored": {
    what: "Flip does nothing on a sketch on XY",
    edits: [{ file: REBUILD, find: "  if (at === null) return { extrude: flip ? { profile, distance, flip: true } : { profile, distance } };", replace: "  if (at === null) return { extrude: { profile, distance } };" }],
    run: ["naming"],
    caught: "hand-worked: a 40 × 30 rectangle on XZ and on YZ",
    why: "the hand-worked XY flip comes first in the journey",
  },
  "kept-lies-flat": {
    what: "an extrude keeping a deleted sketch that was not on XY keeps its points only, so it is laid on XY",
    edits: [{ file: REBUILD, find: "        next[f.id] = placement ? { ...shape, placement, ...(!isPlacedSketch(item) && { origin: true as const }) } : shape;", replace: "        next[f.id] = shape;" }],
    run: ["naming"],
    caught: "hand-worked: the XZ sketch deleted",
    why: "the hand-worked XZ delete comes first in the journey; the seeded sessions catch it too (a face sketch deleted under its cylinder)",
  },
  "held-never-forgotten": {
    what: "a held placement is kept after the face comes back, so a later loss holds an old place",
    edits: [{ file: REBUILD, find: '        if (r.plane === undefined || r.plane.cause === "plane-split") keep = undefined;', replace: '        if (r.plane === undefined || r.plane.cause === "plane-split") keep = keep;' }],
    run: ["naming"],
    caught: "hand-worked: a box's top sketched on",
    why: "the model's sessions never bring a lost face's name back, except by Undo, which restores the snapshot; the box made a sphere and back does",
  },
  // ---- Step 26f: points pinned to a face's edges (Q4). ----
  "pin-stays-put": {
    fault: "pin-stays-put",
    what: "a pinned point is never moved: the rebuild and the settle leave it where it was drawn",
    edits: [{ file: REBUILD, find: "    if (\"at\" in now) pinned.push({ point: pin.point, at: now.at });", replace: "    if (\"at\" in now) continue;" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "lost-pin-silent": {
    fault: "lost-pin-silent",
    what: "a pinned point whose edge is gone stays put without a word",
    edits: [{ file: REBUILD, find: '  const n = held["point-lost"] + held["point-ambiguous"];', replace: "  const n = 0;" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "lost-pin-moves": {
    fault: "lost-pin-moves",
    what: "a pinned point whose edge is gone is sent to the sketch's origin",
    edits: [{ file: REBUILD, find: "    else held[now.cause]++;", replace: "    else (held[now.cause]++, pinned.push({ point: pin.point, at: [0, 0] }));" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "pin-survives-move": {
    fault: "pin-survives-move",
    what: "a pinned point moved by hand keeps its pin, so the next settle puts it back on the edge",
    edits: [{ file: SKETCH, find: "  return sketch.pins ? withRefs(doc, moved, sketch.pins.filter((p) => p.point !== pointId)) : withSketch(doc, moved);", replace: "  return withSketch(doc, moved);" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "pin-wrong-end": {
    fault: "pin-wrong-end",
    what: "a corner is found at the far end of one of the edges it is named by",
    edits: [{ file: EDGES, find: "    if (v >= 0) return { at: inSketch(view.vertex_points[v], plane) };", replace: "    if (v >= 0) { const e = view.edge_vertices.findIndex(([a, b]) => a === v && b !== v); return { at: inSketch(view.vertex_points[e >= 0 ? view.edge_vertices[e][1] : v], plane) }; }" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "pin-ordered-corner": {
    what: "a corner is named with naming.ts's order of the side edges meeting there (27a's plan for 27b), so a corner moved across the outline (turning it over) loses its pin",
    edits: [{ file: EDGES, find: "  return names.edges[e] === null ? null : (names.ends?.[e] ?? unordered(names.edges[e]));", replace: "  return names.edges[e];" }],
    run: ["naming"],
    caught: "every one of Ben's Fusion answers",
    why: "the naming journey's Fusion-answers check (R12) fires first; its seeded sessions and the half disc's 27b tests still fail on this plant when run alone (checked 2026-10-28)",
  },
  // ---- Step 27b: a half disc's corners named by the ends of the curves meeting there. ----
  "corner-unordered": {
    what: "a corner is named as 26f named it, the sides' order left out, so a half disc's two corners share a name and neither is offered",
    edits: [{ file: EDGES, find: "  return names.edges[e] === null ? null : (names.ends?.[e] ?? unordered(names.edges[e]));", replace: "  return unordered(names.edges[e]);" }],
    run: ["naming"],
    caught: "every one of Ben's Fusion answers",
    why: "the naming journey's Fusion-answers check (R12) fires first; the half disc's 27b regression test and the seeded outlines still fail on this plant when run alone (checked 2026-10-28). The naming model's outlines are polygons, whose corners the unordered names tell apart; only the half disc's journey has two curves meeting at both ends",
  },
  "corner-order-as-given": {
    what: "a corner's ends are read off the kernel's order of its two sides as if it were always the outline's own, so an outline the kernel turned round (drawn clockwise, or flipped) names each corner by the far ends",
    edits: [{ file: NAMING, find: "    const [first, second] = inOrder ? pair : [pair[1], pair[0]];", replace: "    const [first, second] = pair;" }],
    run: ["naming"],
    caught: "seeded",
    why: "a corner moved across the outline turns it clockwise under a corner's pin (seed 2509 here; seed 2550, kept in test/regressions/naming, found it while 27b was written)",
  },
  "two-piece-flip-ignored": {
    what: "a two-piece outline's order is worked out from its area alone, so a flipped half disc names each corner by the other's ends",
    edits: [{ file: NAMING, find: "twoInOrder: twiceArea(outline.outer.path) > 0 !== flip", replace: "twoInOrder: twiceArea(outline.outer.path) > 0" }],
    run: ["naming"],
    caught: "half-disc: 27b, hand-worked: flipping",
    why: "the naming model's outlines are polygons, read off the body itself",
  },
  "piece-way-ignored": {
    what: "a corner's ends ignore which way the outline runs each curve, so a curve run backwards is named by its wrong end",
    edits: [{ file: NAMING, find: "    const [ra, rb] = [ways.reversed(a), ways.reversed(b)];", replace: "    const [ra, rb] = [false as boolean | null, false as boolean | null];" }],
    run: ["naming"],
    caught: "half-disc: 27b, hand-worked: a crescent",
    why: "the naming sessions draw every outline's lines head to tail, so the outline never runs one backwards",
  },
  "old-name-forgotten": {
    what: "a pin saved by 0.26, its corner's sides unordered, is never found again",
    edits: [{ file: EDGES, find: '    if (!pin.name.includes("@")) {', replace: "    if (false) {" }],
    run: ["naming"],
    caught: "half-disc: 27b, hand-worked: a file from 0.26",
    why: "the sessions only pin with names Design gives now",
  },
  "middle-ordered": {
    what: "the middle of an edge between two sides is offered under naming.ts's ordered name, so a flipped half disc sends its pin to the other upright",
    edits: [{ file: EDGES, find: "      const middle = edge === null ? null : (names.ends?.[e] ?? edge);", replace: "      const middle = edge;" }],
    run: ["naming"],
    caught: "every one of Ben's Fusion answers",
    why: "the naming journey's Fusion-answers check (R11) fires first; the half disc's 27b flipping test still fails on this plant when run alone (checked 2026-10-28). The naming model pins only on caps, which have no upright edges",
  },
  "pin-not-settled": {
    what: "neither the settle nor the app writes a pinned point's new place into the sketch, so what is drawn and saved stays behind what is built",
    edits: [{ file: REBUILD, find: "  return movedTo(content, [...(r.pinned ?? []), ...(r.projected ?? []).flatMap((q) => q.points), ...(r.solved ?? [])], ", replace: "  return movedTo(content, [...(r.projected ?? []).flatMap((q) => q.points), ...(r.solved ?? [])], " }],
    run: ["naming"],
    caught: "seeded",
  },
  // Step 27c: pins on any earlier body's edges (rules 11 and 13).
  "pin-own-feature-only": {
    fault: "pin-own-feature-only",
    what: "the rebuild looks for every pin on the body of the sketch's own face, so a pin on another body is lost (or found on the wrong body)",
    edits: [{ file: REBUILD, find: "    const feature = pin.feature ?? face;", replace: "    const feature = face;" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "ref-not-dependency": {
    fault: "ref-not-dependency",
    what: "a pin's (or, from 27d, a projection's) feature is not one the sketch depends on, so a drag across the link is allowed and deleting the body doesn't ask",
    edits: [{ file: SKETCH, find: "  const dependsOn = sketchInputs(item, { pins, projected });", replace: "  const dependsOn = sketchInputs(item, {});" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "pin-never-greys": {
    what: "a sketch is greyed only by its face's feature, so one pinned to a suppressed body is built, its point lost, instead of greyed (rule 13)",
    edits: [{ file: REBUILD, find: "  for (const id of sketchNeeds(f, content)) {", replace: "  for (const id of sketchNeeds(f, { ...content, pins: undefined })) {" }],
    run: ["naming"],
    caught: "seeded",
    why: "no hand-worked case suppresses a pinned body (27a's suppress case is a projection's, 27d's); the seeded sessions' suppress-ref steps do",
  },
  "greys-ignore-pins": {
    what: "the timeline's own reading of what is greyed (document.ts, for the bar, the browser and which bodies are shown) leaves pins out, so it disagrees with the rebuild about a sketch pinned to a suppressed body",
    edits: [
      { file: DOCUMENT, find: "sketchNeeds(f, a.contents.get(f.id))", replace: "sketchNeeds(f, { ...a.contents.get(f.id), pins: undefined })" },
      { file: DOCUMENT, find: "sketchNeeds(f, contents.get(f.id))", replace: "sketchNeeds(f, { ...contents.get(f.id), pins: undefined })" },
    ],
    run: ["naming"],
    caught: "seeded",
  },
  "own-face-targets-only": {
    what: "a sketch is offered only its own face's edges, as in 26f, so a centre can't be snapped onto another body or another face",
    edits: [{ file: EDGES, find: "  const maker = pinMaker(doc);\n  // A Pattern's copies share their names, so no point can follow one of them (bug-reports #60): lined up with, never pinned to.\n  const copied = patternCopyMakers(doc);\n  const all = scene.bodies.filter((b) => before.has(madeBy(b))).flatMap((b) => {\n    const by = madeBy(b);\n    // #43: each names the item its corner or edge comes from, not the last to change the body.\n    return placedTargets(b.view, b.names, plane, undefined, by).map((t) => ({ ...t, feature: maker(by, t.name, t.kind === \"endpoint\"), ...(onCopy(b.body, t.name, copied) && { shared: true as const }) }));\n  });", replace: "  const facePlane = features[at].intent.parameters.plane;\n  const own = isFacePlane(facePlane) ? findInScene(faceReference(facePlane), scene) : null;\n  const all = own?.status === \"found\" ? scene.bodies.flatMap((b, k) => (k === sceneHit(scene, \"face\", own.index)!.body ? placedTargets(b.view, b.names, plane, sceneHit(scene, \"face\", own.index)!.index) : [])) : [];" }, { file: EDGES, find: 'import { findInScene, madeBy, type Scene } from "./scene.ts";', replace: 'import { findInScene, madeBy, sceneHit, type Scene } from "./scene.ts";' }],
    run: ["naming"],
    caught: "Design offers no",
    why: "the naming harness snaps onto the target the model names, and finds none to snap onto before any check runs",
  },
  // Step 27d: edges projected into a sketch (rule 12).
  "projection-stays-put": {
    fault: "projection-stays-put",
    what: "a projection is never followed: its curve stays where it was projected, whatever its edge does",
    edits: [{ file: REBUILD, find: "    projected.push({ id: q.id, ...placesOf(content, q, shape, edgeEnds(body!.view, found.edge, corners)) });", replace: "    projected.push({ id: q.id, points: [] });" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "lost-projection-silent": {
    fault: "lost-projection-silent",
    what: "a projection whose edge is gone stays put without a word",
    edits: [{ file: REBUILD, find: "    ...(lost.length > 0 ? { projections: projectionWords(lost, content, label) } : {}),", replace: "" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "lost-projection-moves": {
    fault: "lost-projection-moves",
    what: "a projection whose edge is gone has its points sent to the sketch's origin",
    // rebuild.ts imports madePoints itself since SL #539 (ownPoints), so the plant needs no import of its own.
    edits: [{ file: REBUILD, find: "      lost.push({ id: q.id, cause: found.cause });", replace: "      lost.push({ id: q.id, cause: found.cause }), projected.push({ id: q.id, points: madePoints(content, q).map((point) => ({ point, at: [0, 0] as SketchXY })) });" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "projection-wrong-line": {
    fault: "projection-wrong-line",
    what: "a projection follows the edge after the one its name finds, so the rebuild moves it onto its neighbour",
    edits: [{ file: PROJECTION, find: "  if (found.length === 1) return { edge: found[0] };", replace: "  if (found.length === 1) return { edge: (found[0] + 1) % count };" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "projection-doubled": {
    fault: "projection-doubled",
    what: "an edge projected twice into the same sketch is added twice",
    edits: [{ file: SKETCH, find: "    if (projected.some((p) => p.feature === e.feature && p.edge === e.edge)) continue;", replace: "" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "projection-not-settled": {
    what: "neither the settle nor the app writes a projection's new place into the sketch, so what is drawn and saved stays behind what is built",
    edits: [{ file: REBUILD, find: "  return movedTo(content, [...(r.pinned ?? []), ...(r.projected ?? []).flatMap((q) => q.points), ...(r.solved ?? [])], ", replace: "  return movedTo(content, [...(r.pinned ?? []), ...(r.solved ?? [])], " }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "projection-world-xy": {
    what: "a straight edge is projected by dropping its world z, which is right only for a sketch on XY",
    edits: [{ file: PROJECTION, find: "    const [a, b] = [inSketch(s3, plane), inSketch(e3, plane)];", replace: "    const [a, b] = [[s3[0], s3[1]] as SketchXY, [e3[0], e3[1]] as SketchXY];" }],
    run: ["naming"],
    caught: "projection: hand-worked",
    why: "the naming sessions project lines only into a sketch on a cap, where the model's (x, y) and the world's agree; the projection journey's XZ sketch tells them apart",
  },
  "projections-in-outline": {
    what: "every projected curve is part of the sketch's outline, so a projected edge snapped to (not closed by the sketch's own lines) breaks the outline",
    edits: [
      { file: PROJECTION, find: "  if (own) return curves.filter((c, k) => !projected.has(c.id) || taken.has(k));", replace: "  if (own) return [...curves];" },
      { file: PROJECTION, find: "  return curves.filter((_, k) => joined.has(k));", replace: "  return [...curves];" },
    ],
    run: ["naming"],
    caught: "Fusion answers",
  },
  "projection-warning-hidden": {
    what: "the rebuild holds a lost projection with its warning, but the app never shows it: no words on the panel, the sketch's row or its bar item",
    edits: [{ file: WORKSPACE, find: "      if (r.projections) out.push({ item: f.id, rows: [f.id], sketch: f.id, words: `${r.projections.message}.` });", replace: "" }],
    run: ["naming"],
    caught: "projection: in the app",
    why: "the naming harness reads the rebuild's own warnings, never the app's; found while 27d was written (the app showed none) and fixed with this check",
  },
  "projection-never-greys": {
    what: "a sketch is greyed by its face's feature and its pins' only, so one projecting a suppressed body's edge is built, its projection lost, instead of greyed (rule 13)",
    edits: [{ file: REBUILD, find: "  for (const id of sketchNeeds(f, content)) {", replace: "  for (const id of sketchNeeds(f, { ...content, projected: undefined })) {" }],
    run: ["naming"],
    caught: "Fusion answers",
  },
  // Step 27e: what the bug hunt found, each planted back.
  "projection-ends-by-kernel": {
    what: "a projected line runs the way the kernel runs its edge, so a flipped extrude swaps its ends and a line drawn from one end swings onto the other",
    edits: [{ file: PROJECTION, find: '  if (view.edge_types[e] !== "line" || !n0 || !n1 || n0 === n1) return null;', replace: "  return null;" }],
    run: ["naming"],
    caught: "projection-hunt: C3:",
    why: "with no names a flip is put right by the least move (C passes); only a corner moved past the other end tells them apart",
  },
  "projection-ends-nearest": {
    what: "a followed line's ends always go to the nearer places, never by its corners' names, so a corner moved past the line's other end swaps them",
    edits: [{ file: PROJECTION, find: "    const straight = as !== turned ? as : (p.corners === undefined && ends?.ordered === true) || moved(shape.a, shape.b) <= moved(shape.b, shape.a);", replace: "    const straight = moved(shape.a, shape.b) <= moved(shape.b, shape.a);" }],
    run: ["naming"],
    caught: "projection-hunt: C3:",
  },
  "projection-ends-swap": {
    what: "a followed line's ends go in the shape's order with no least-move check, so a round edge seen edge on whose axis turns over swaps them",
    edits: [{ file: PROJECTION, find: "    const straight = as !== turned ? as : (p.corners === undefined && ends?.ordered === true) || moved(shape.a, shape.b) <= moved(shape.b, shape.a);", replace: "    const straight = true;" }],
    run: ["naming"],
    caught: "projection-hunt: C2:",
  },
  "projection-traced-twice": {
    what: "a projected curve lying on another is kept in the outline, so tracing a projected face (or projecting the face under it) makes four ends meet at each corner",
    edits: [{ file: PROJECTION, find: "  for (const c of sketch.curves) if (projected.has(c.id) && !kept.some((k) => onCurve(c, k, where))) kept.push(c);", replace: "  for (const c of sketch.curves) if (projected.has(c.id)) kept.push(c);" }],
    run: ["naming"],
    caught: "projection-hunt: A:",
  },
  // Hunt 11-06: a Combine's numbered pieces kept by their faces.
  "pieces-by-rank": {
    what: "a Combine's pieces are numbered by rank order on every rebuild, the faces the data remembers ignored, so an earlier edit that changes their sizes moves a number to another piece silently",
    edits: [{ file: REBUILD, find: "  const settled = pieceIds(f.id, numbered.map((id) => pieceFaces[id]), remembered, own);", replace: "  const settled = pieceIds(f.id, numbered.map((id) => pieceFaces[id]), new Map(), own);" }],
    run: ["naming"],
    caught: "combine-piece-identity: hand-worked: Combine 2 stays on the far piece when a slot moves",
  },
};
