// The pure half of the monkey tester (e2e/monkey.mjs): the seeded generator,
// the choice of the next action from what the page offers, the junk typed
// into boxes, the edits made to a saved file before opening it again, the
// independent model of what a saved document should show, and the shrinker
// (delta debugging) that cuts a failing action list down to a few actions.
// Nothing here touches a browser, so `monkey.test.mjs` (in `npm test`)
// checks it by hand.

/** Mulberry32, as in sketch-session.mjs: the same seed gives the same numbers. */
export function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One of `list`, picked by `random`. */
export const pick = (random, list) => list[Math.floor(random() * list.length)];

/** A key of `weights`, picked in proportion to its weight; keys with weight 0 never. */
export function weighted(random, weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = random() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r < 0) return k;
  }
  return entries.at(-1)[0];
}

/** What a chaotic user types into a size or angle box: sensible numbers, edge cases and junk. */
export const JUNK = ["12", "3.5", "40", "0.5", "", " ", "0", "-0", "-5", "-1e3", "1e308", "1e-9", "0.0000001", "999999999", "NaN", "Infinity", "-Infinity", "abc", "1,5", " 7 ", "1e", "--3", "0x10", "1/2", "２０", "12mm", "3e2"];
/** How a typed value is finished. */
export const FINISH = ["Enter", "Tab", "Escape", "none"];
/** Keys pressed on their own (the sketch tools, Escape, undo and redo, the shortcut list…). */
export const KEYS = ["l", "r", "c", "a", "t", "Escape", "Escape", "Enter", "Delete", "Backspace", "Control+z", "Control+Shift+z", "Control+y", "?", "Control+c", "Tab", "f", "h", "p", "p"];
/** Window sizes: desktop, phone, and one in between. */
export const SIZES = [
  [1280, 800],
  [375, 740],
  [820, 600],
];

/** The phone size of `SIZES`, the only one `focus` "phone" resizes to. */
export const PHONE = SIZES[1];

/** Buttons the monkey never presses: the guide and the assistant are tested on their own and the assistant would call out; full screen leaves the test's window. */
// Sign in with Google leaves the app for Google's own page (accounts, 11-04): the monkey could not come back, and must never press an outside service.
export const SKIP_TARGETS = new Set(["#guide-open", "#assistant-toggle", 'button[data-view="full-screen"]', "#save", "#file-save", "#open", 'button:text-is("Sign in with Google")']);

/**
 * The next action, from a snapshot of the page: `targets` (what can be
 * clicked: buttons, menu rows, folds, each with a descriptor `sel`, and
 * `hot`, `cold` and `local` marks), `inputs` (boxes that take typing, each
 * `sel`, `type` and `local`), `rows` (tree rows a right-click opens a menu
 * on, `sketch` for a sketch's), `prompt` (the plane prompt is up),
 * `sketching` and whether a file was saved yet (`haveSave`). Probes are actions too, so a replay repeats them.
 * Coordinates on the view are fractions of its box, so a replay at another
 * size still lands inside it.
 */
export function nextAction(random, page) {
  const targets = page.targets.filter((t) => !SKIP_TARGETS.has(t.sel));
  // A user mostly carries on with what is in front of them: picks a plane at the plane prompt, draws and types lengths in a sketch.
  const typing = page.inputs.some((i) => i.local);
  const weights = {
    click: targets.length ? (page.prompt ? 60 : 30) : 0,
    type: page.inputs.length ? (typing ? 30 : 14) : 0,
    canvas: page.sketching ? 40 : 12,
    hover: page.sketching ? 15 : 3,
    drag: 4,
    wheel: 2,
    key: 12,
    // `focus` "edit" (MONKEY_FOCUS, 25a5): item menus and double-clicks four times as often, for hunts on editing early items.
    // "timeline" (the plant hunts, issue sweep 11 Dec): item menus (Suppress, Delete and its ask), file edits that add solids
    // and suppress items, and leaving every mode (Escape) three or four times as often, for plants in the bar and the ask.
    menu: page.rows.length ? (page.focus === "edit" || page.focus === "timeline" ? 20 : 5) : 0,
    row: page.rows.length ? 6 : 0,
    // 25a3: a double-click on a bar item or a browser row opens it (Edit Sketch, Edit feature).
    double: page.rows.length ? (page.focus === "edit" ? 16 : 4) : 0,
    // "phone" (the plant hunts): the window goes to phone width more often, and only there, and every mode is left as often
    // as with "timeline", so a sketch open at phone width meets the check that it has a way out.
    resize: page.focus === "phone" ? 10 : 3,
    // "refused": a file edit that gives a solid a size the kernel refuses, as often as one that adds a solid, and opened as often as with "timeline".
    open: page.haveSave ? (page.focus === "timeline" || page.focus === "refused" ? 18 : 6) : 0,
    reload: 1,
    "undo-redo": 7,
    "select-bodies": 4,
    "round-trip": 3,
    unstick: page.focus === "timeline" || page.focus === "phone" ? 12 : 4,
    // 35f1d: the hidden Combine tool, through its panel, when the page offers it (two bodies, `?combine`).
    combine: page.combine ? 6 : 0,
  };
  // "ask" (private bug-reports #112): a file edit that adds a sketch and its extrude, a sketch's menu, its Delete, then Escape
  // on the question. "timeline" left each of those four in a row to chance, and 6 seeds of 120 steps could miss them all.
  if (page.focus === "ask") {
    if (targets.some((t) => t.sel === "#delete-ask-cancel") && random() < 0.7) return { do: "unstick" };
    if (targets.some((t) => t.sel === "#row-menu-delete") && random() < 0.7) return { do: "click", sel: "#row-menu-delete" };
    Object.assign(weights, { menu: page.rows.length ? 40 : 0, open: page.haveSave ? 18 : 0 });
  }
  const kind = weighted(random, weights);
  const frac = () => Math.round((0.05 + 0.9 * random()) * 1000) / 1000;
  switch (kind) {
    case "click": {
      // Most clicks go to the controls of the mode the app is in, then half of the rest to the modelling flow; another workspace's tab is kept to one pick in four.
      const hot = targets.filter((t) => t.hot);
      const local = targets.filter((t) => t.local);
      let t = local.length && random() < 0.6 ? pick(random, local) : hot.length && random() < 0.5 ? pick(random, hot) : pick(random, targets);
      if (t.cold && random() < 0.75) t = pick(random, targets.filter((x) => !x.cold).length ? targets.filter((x) => !x.cold) : targets);
      return { do: "click", sel: t.sel };
    }
    case "type": {
      const local = page.inputs.filter((i) => i.local);
      const box = local.length && random() < 0.7 ? pick(random, local) : pick(random, page.inputs);
      if (box.type === "checkbox") return { do: "click", sel: box.sel };
      return { do: "type", sel: box.sel, text: pick(random, JUNK), finish: pick(random, FINISH) };
    }
    case "canvas":
      return { do: "canvas", x: frac(), y: frac(), double: random() < 0.05 };
    case "drag":
      return { do: "drag", x: frac(), y: frac(), x2: frac(), y2: frac(), button: pick(random, ["left", "middle", "right"]), shift: random() < 0.3 };
    case "hover":
      return { do: "hover", x: frac(), y: frac() };
    case "wheel":
      return { do: "wheel", x: frac(), y: frac(), dy: pick(random, [-400, -100, 100, 400]) };
    case "key":
      return { do: "key", key: pick(random, KEYS) };
    case "menu": {
      // A sketch's row has the menu with Delete (and the delete-ask box behind it), so it is the one most often tried.
      const sketches = page.rows.filter((r) => r.sketch);
      return { do: "menu", sel: (sketches.length && random() < 0.7 ? pick(random, sketches) : pick(random, page.rows)).sel };
    }
    case "row": {
      // A left click on a browser row; a body's row selects that body, so those are picked most.
      const bodies = page.rows.filter((r) => r.body);
      return { do: "click", sel: (bodies.length && random() < 0.7 ? pick(random, bodies) : pick(random, page.rows)).sel };
    }
    case "double": {
      // Mostly a sketch's: Edit Sketch, with drawing and Finish Sketch after it.
      const sketches = page.rows.filter((r) => r.sketch);
      return { do: "double", sel: (sketches.length && random() < 0.7 ? pick(random, sketches) : pick(random, page.rows)).sel };
    }
    case "resize":
      return { do: "resize", size: page.focus === "phone" ? PHONE : pick(random, SIZES) };
    case "open":
      return { do: "open", edit: page.focus === "ask" ? "add-sketch-extrude" : pick(random, page.focus === "timeline" ? TIMELINE_EDITS : page.focus === "refused" ? REFUSED_EDITS : FILE_EDITS), at: Math.floor(random() * 1000) };
    case "combine":
      return { do: "combine", a: random(), b: random(), op: pick(random, ["join", "cut", "intersect"]), keep: random() < 0.25, ok: random() < 0.85 };
    default:
      return { do: kind };
  }
}

/** Edits a user could make to a saved file before opening it (24f's timeline edits, ahead of their buttons, and plain damage). */
export const FILE_EDITS = ["same", "suppress", "suppress", "suppress", "marker", "marker", "marker-start", "no-marker", "swap", "drop", "bad-number", "truncate", "add-solid", "add-solid", "add-solid"];

/**
 * What the kernel did while a page didn't settle, for the failure's message (private bug-reports #115 couldn't say if the
 * page or the kernel had been slow): `calls` as the page made them, `ms` the worker's own time once answered, `at` when it
 * was sent. Only told, never taken off the limit: a page that calls the kernel for ever is a fault too.
 */
export function kernelShare(calls, now) {
  const s = (ms) => (ms / 1000).toFixed(1);
  const answered = calls.filter((c) => c.ms !== undefined);
  const out = calls.filter((c) => c.ms === undefined);
  const worked = `${answered.length} kernel answer${answered.length === 1 ? "" : "s"}, ${s(answered.reduce((sum, c) => sum + c.ms, 0))} s of its work`;
  return out.length ? `${worked}, ${out.length} still waited for, the oldest ${s(now - Math.min(...out.map((c) => c.at)))} s` : worked;
}

/** The file edits `focus` "timeline" makes: solids (one in four a sketch and its extrude) to have items, then suppressing and moving the marker. */
export const TIMELINE_EDITS = ["add-solid", "add-solid", "suppress", "suppress", "marker"];

/** The file edits `focus` "refused" makes: a solid added, and as often a size no solid can have (private bug-reports #116). */
export const REFUSED_EDITS = ["add-solid", "bad-number"];

/**
 * The solids "add-solid" appends: a body of its own each (24d1), as the app
 * writes them (document.ts's presets), named for the shape (U0e) with the
 * id's number, a name the app keeps as it is when the file opens. (An
 * older file's "Feature n (type)" names are renamed on opening, which
 * short-names.test.ts checks.)
 */
const ADDED = [
  (n) => ({ type: "box", parameters: { width: 10 + n, depth: 20, height: 5 }, summary: `Box: ${10 + n} × 20 × 5 mm`, label: "Box" }),
  (n) => ({ type: "cylinder", parameters: { diameter: 8 + n, height: 30 }, summary: `Cylinder: ⌀${8 + n} × 30 mm`, label: "Cylinder" }),
  (n) => ({ type: "sphere", parameters: { diameter: 12 + n }, summary: `Sphere: ⌀${12 + n} mm`, label: "Sphere" }),
];

/**
 * The sketches "add-sketch-extrude" (and one "add-solid" in four) appends (test audit 4 Dec, AE-3: the
 * monkey seldom draws a closed outline and extrudes it, so the model's
 * judgement of sketch extrudes had almost nothing to judge): a sketch on an
 * origin plane and a new-body extrude of it, as the app writes them
 * (sketch.ts addSketch, drawRectangle, drawCircle; extrude.ts
 * extrudeSketch), sizes from the id's number `n`. Each is a plain outline
 * (`plainOutline`), so `kernelVerdict` says it builds. Returns the points
 * as [x, y] and the curves by point index.
 */
const SKETCHED = [
  (n) => ({ plane: "XY", points: [[0, 0], [10 + n, 0], [10 + n, 20], [0, 20]], curves: [[0, 1], [1, 2], [2, 3], [3, 0]], distance: 5, flip: false }),
  (n) => ({ plane: "XZ", points: [[-3, 2]], circle: 4 + (n % 7), distance: 12, flip: true }),
  (n) => ({ plane: "YZ", points: [[0, 0], [30, 0], [0, 10 + (n % 9)]], curves: [[0, 1], [1, 2], [2, 0]], distance: 8 + (n % 5), flip: false }),
];

/**
 * The saved text with `edit` made to its Design timeline; `at` picks the
 * item. Returns the text to open (it may not be valid JSON: "truncate").
 */
export function editFile(text, edit, at) {
  if (edit === "truncate") return text.slice(0, Math.floor(text.length * ((at % 90) + 5) / 100));
  const file = JSON.parse(text);
  const design = file.workspaces?.design;
  const features = design?.timeline?.features ?? [];
  // One "add-solid" in four adds a sketch and its extrude instead (`at` / 3 a multiple of 4, so `at` % 3 still picks the
  // solid as before): the list of edits and so every seed's draws stay as they were, and the plants' hunts with them.
  if (edit === "add-solid" && design && Math.floor(at / 3) % 4 === 0) return editFile(text, "add-sketch-extrude", Math.floor(at / 12));
  if (edit === "add-solid" && design) {
    const n = design.nextId;
    const { label, ...intent } = ADDED[at % ADDED.length](n);
    const id = `feature-${n}`;
    features.push({ dependsOn: [], id, intent, provenance: { from: [], self: { id, label: `${label} ${n}`, workspace: "design" } }, suppressed: false });
    design.nextId = n + 1;
    return JSON.stringify(file, null, 2);
  }
  if (edit === "add-sketch-extrude" && design) {
    const n = design.nextId;
    const shape = SKETCHED[at % SKETCHED.length](n);
    const sketchId = `sketch-${n}`;
    let next = n + 1;
    const points = shape.points.map(([x, y]) => ({ id: `point-${next++}`, x, y }));
    const curves = shape.circle ? [{ id: `circle-${next++}`, kind: "circle", centre: points[0].id, radius: shape.circle }] : shape.curves.map(([a, b]) => ({ id: `line-${next++}`, kind: "line", start: points[a].id, end: points[b].id }));
    const id = `feature-${next++}`;
    const sketchLabel = `Sketch ${n}`;
    (design.sketches ??= []).push({ id: sketchId, points, curves, constraints: [] });
    features.push({ id: sketchId, intent: { type: "sketch", parameters: { plane: shape.plane }, summary: `${sketchLabel} on the ${shape.plane} plane` }, provenance: { self: { workspace: "design", id: sketchId, label: sketchLabel }, from: [] }, dependsOn: [], suppressed: false });
    const parameters = { sketch: sketchId, distance: shape.distance, ...(shape.flip && { flip: true }) };
    features.push({ id, intent: { type: "extrude", parameters, summary: `Extrude ${sketchLabel} by ${shape.distance} mm${shape.flip ? ", flipped" : ""}` }, provenance: { self: { workspace: "design", id, label: `Extrude ${next - 1}` }, from: [{ workspace: "design", id: sketchId, label: sketchLabel }] }, dependsOn: [sketchId], suppressed: false });
    design.nextId = next;
    return JSON.stringify(file, null, 2);
  }
  if (!features.length || edit === "same") return JSON.stringify(file, null, 2);
  const i = at % features.length;
  const f = features[i];
  if (edit === "suppress") f.suppressed = !f.suppressed;
  else if (edit === "marker") design.timeline.marker = f.id;
  else if (edit === "marker-start") design.timeline.marker = "start";
  else if (edit === "no-marker") delete design.timeline.marker;
  else if (edit === "swap" && features.length > 1) {
    const j = (i + 1) % features.length;
    [features[i], features[j]] = [features[j], features[i]];
  } else if (edit === "drop") features.splice(i, 1);
  else if (edit === "bad-number") {
    const keys = Object.keys(f.intent?.parameters ?? {}).filter((k) => typeof f.intent.parameters[k] === "number");
    if (keys.length) f.intent.parameters[keys[at % keys.length]] = [-1, 0, 1e308, "12"][at % 4];
  }
  return JSON.stringify(file, null, 2);
}

/**
 * What a saved Design document should show, worked out from the file alone
 * (written apart from document.ts's `builds`, from the rules in
 * workspaces/design/CLAUDE.md): the timeline bar's items in order with
 * their suppressed and rolled-back marks, and the Bodies group's rows. A
 * solid builds when it is not suppressed, not after the marker, not greyed
 * (built on a suppressed or greyed item, 26e), and, for a sketch extrude, its sketch builds, or the sketch is gone and its last
 * shape was kept. Each one is "Body n", n its own number (35e): the one the
 * file gives it, else (a body the file has no number for: a version 4
 * file, or one edited here) the next after the file's counter and every
 * number it gives, the bodies that build first and then the rest, each in
 * timeline order; one the kernel refused (`failed`, the ids the timeline bar marks failed, which
 * the per-step check holds to `kernelVerdict` where that can tell) has no
 * row (bug hunt 2026-10-19, finding 5).
 */
export function expectedView(design, failed = new Set()) {
  const features = design.timeline.features;
  const marker = design.timeline.marker;
  const stop = marker === undefined ? features.length : marker === "start" ? 0 : features.findIndex((f) => f.id === marker) + 1;
  const kept = design.kept ?? {};
  const byId = new Map(features.map((f, i) => [f.id, { f, i }]));
  // Greyed (26e, Q3): an item built on a suppressed item, or on a greyed one, is off too and makes nothing. A sketch is
  // built on the feature whose face it is drawn on ("face:<feature>/<face>") and each feature a point is pinned to or an
  // edge is projected from, read from the sketch itself; any other item on what its `dependsOn` names (its sketch, the
  // bodies' makers). What an item is built on is always earlier, so one pass in timeline order settles it (issue #472:
  // an extrude of a sketch on the face of a suppressed box was expected as a row).
  const sketchOf = new Map((design.sketches ?? []).map((s) => [s.id, s]));
  const builtOn = (f) => {
    if (f.intent.type !== "sketch") return f.dependsOn ?? [];
    const face = /^face:(.+)\/[^/]+$/.exec(String(f.intent.parameters?.plane ?? ""))?.[1];
    const content = sketchOf.get(f.id);
    return [...(face === undefined ? [] : [face]), ...(content?.pins ?? []).flatMap((p) => p.feature ?? []), ...(content?.projected ?? []).map((p) => p.feature)];
  };
  const greyed = new Set();
  for (const [i, f] of features.entries())
    if (i < stop && !f.suppressed && builtOn(f).some((d) => byId.has(d) && (byId.get(d).f.suppressed || greyed.has(d)))) greyed.add(f.id);
  const active = (i) => i < stop && !features[i].suppressed && !greyed.has(features[i].id);
  // A Move or a Combine (35f1c) acts on bodies and makes none of its own; so does an extrude with an operation (Join,
  // Cut or Intersect: data version 10), whose own body goes into the bodies it picks (SL #507).
  const operation = (f) => f.intent.type === "extrude" && Object.hasOwn(f.intent.parameters, "operation");
  const acts = (f) => f.intent.type === "move" || f.intent.type === "combine" || operation(f);
  const builds = (f, i) => {
    if (!active(i)) return false;
    // A Duplicate (Duplicate or Mirror body, 35e2m) is built on the item whose body it copies: suppressed or not
    // building, that greys the copy too (Q3), so it makes no body (issues #472, #475, #479: a Mirror of a suppressed
    // sphere was expected as a row). A copy of a copy follows the same rule down the chain; a Combine or a Move it is
    // built on (a piece's copy) builds when it is on and before the marker.
    if (f.intent.type === "duplicate") return (f.dependsOn ?? []).every((d) => byId.has(d) && (acts(byId.get(d).f) ? active(byId.get(d).i) : builds(byId.get(d).f, byId.get(d).i)));
    if (f.intent.type !== "extrude" || !Object.hasOwn(f.intent.parameters, "sketch")) return true;
    return sketchBuilds(f);
  };
  // An extrude of a sketch builds while its sketch does, or from its kept shape when the sketch is gone.
  const sketchBuilds = (f) => {
    const s = byId.get(f.intent.parameters.sketch);
    if (s === undefined || s.f.intent.type !== "sketch") return Object.hasOwn(kept, f.id);
    return active(s.i);
  };
  const solids = features.filter((f, i) => f.intent.type !== "sketch" && !acts(f) && builds(f, i));
  const made = features.filter((f) => f.intent.type !== "sketch" && !acts(f));
  // A Combine's or an operation extrude's pieces ("body:<item>/piece:k") are numbered by the app when they first appear,
  // which only the kernel knows, so the file's numbers for them are taken as given while their item is in the timeline;
  // so is an Extrude Join's own body ("body:<extrude>", version 16: its piece apart from the bodies it joins).
  const pieceOf = (id) => /^body:(.+)\/piece:\d+$/.exec(id)?.[1];
  const combines = new Set(features.filter((f) => f.intent.type === "combine" || operation(f)).map((f) => f.id));
  const joinOwn = new Set(features.filter((f) => operation(f) && f.intent.parameters.operation === "join").map((f) => `body:${f.id}`));
  const given = new Map((design.bodies ?? []).filter((b) => made.some((f) => `body:${f.id}` === b.id) || combines.has(pieceOf(b.id)) || joinOwn.has(b.id)).map((b) => [b.id.slice(5), b.number]));
  let next = Math.max(design.nextBody ?? 1, ...[...given.values()].map((n) => n + 1));
  for (const f of [...solids, ...made.filter((f) => !solids.includes(f))]) if (!given.has(f.id)) given.set(f.id, next++);
  // The numbers as the app keeps them: the file's (gone items' dropped) in its order, then each new one as given.
  // A piece's remembered faces (Design data version 13) stay with its number, as the app keeps them (issue #767).
  const facesOf = new Map((design.bodies ?? []).filter((b) => Array.isArray(b.faces)).map((b) => [b.id, b.faces]));
  const numbered = { bodies: [...given].map(([id, number]) => ({ ...(facesOf.has(`body:${id}`) && { faces: facesOf.get(`body:${id}`) }), id: `body:${id}`, number })), nextBody: next };
  // The bodies in timeline order: each solid that built adds its body; a Combine that built (all its bodies there before
  // it, not failed) takes its tools away unless it keeps them, changes its target in place (so the target's volume is no
  // longer its item's: `combined`), and adds its numbered pieces after the rest, in number order. Whether a piece exists
  // is the kernel's to say, so a piece's row is `piece: true`: the check takes it when the app shows it (monkey.mjs).
  const live = new Map();
  let held = 0;
  const row = (body, id, extra = {}) => ({ row: `body-${given.get(body.slice(5))}`, place: given.get(body.slice(5)), id, body, ...extra });
  for (const [i, f] of features.entries()) {
    if (solids.includes(f)) {
      if (!failed.has(f.id)) live.set(`body:${f.id}`, row(`body:${f.id}`, f.id));
      continue;
    }
    // A built Move keeps each body as it was before it (rebuild.ts moveBodies' `holds`), so an edit rebuilds at once.
    if (f.intent.type === "move" && active(i) && !failed.has(f.id) && f.intent.parameters.bodies.every((b) => live.has(b))) held += f.intent.parameters.bodies.length;
    if (operation(f)) {
      // Built on its sketch (or kept shape) and every body it picks: a Join puts its own body and the rest into the first
      // picked, a Cut or an Intersect changes each picked in place (rebuild.ts operationRun); the rebuild keeps the bodies
      // picked and its own, to build it again at once. Its pieces, and a Join's own body, are added as it builds.
      const picked = f.intent.parameters.bodies;
      if (!active(i) || failed.has(f.id) || !sketchBuilds(f) || !picked.every((b) => live.has(b))) continue;
      held += picked.length + 1;
      if (f.intent.parameters.operation === "join") for (const b of picked.slice(1)) live.delete(b);
      for (const b of f.intent.parameters.operation === "join" ? picked.slice(0, 1) : picked) live.set(b, { ...live.get(b), combined: true });
      if (given.has(f.id)) live.set(`body:${f.id}`, row(`body:${f.id}`, f.id, { piece: true, combined: true }));
      for (const [id] of [...given].filter(([id]) => pieceOf(`body:${id}`) === f.id).sort((a, b) => a[1] - b[1])) live.set(`body:${id}`, row(`body:${id}`, f.id, { piece: true, combined: true }));
      continue;
    }
    if (f.intent.type !== "combine" || !active(i) || failed.has(f.id)) continue;
    const { target, tools, keepTools } = f.intent.parameters;
    if (![target, ...tools].every((b) => live.has(b))) continue;
    held += 1 + tools.length; // the rebuild keeps a built Combine's inputs, to build it again at once (rebuild.ts)
    if (!keepTools) for (const t of tools) live.delete(t);
    live.set(target, { ...live.get(target), combined: true });
    const pieces = [...given].filter(([id]) => pieceOf(`body:${id}`) === f.id).sort((a, b) => a[1] - b[1]);
    for (const [id] of pieces) live.set(`body:${id}`, row(`body:${id}`, f.id, { piece: true, combined: true }));
  }
  const rows = [...live.values()];
  return {
    items: features.map((f, i) => ({ id: f.id, suppressed: f.suppressed === true, rolledBack: i >= stop })),
    solids: solids.map((f) => f.id),
    bodies: rows.length,
    rows,
    numbered,
    held,
  };
}

/**
 * A file's text as the app opens it (35e): its Design bodies settled as
 * an edit would settle them (`expectedView`'s `numbered`), everything else
 * as written. The text as it is when it is no project with Design data,
 * or one the model can't read (the app refuses those anyway).
 */
/** JSON with every object's keys sorted, so key order never counts as a change (as monkey.mjs `canonical`). */
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);

/**
 * Whether `after` (the file saved once `valid` was opened) is `valid` with only numbers added for pieces that first
 * appeared (issue #944): a Combine's or an operation extrude's piece ("body:<item>/piece:k", its item in the file) is
 * numbered by the app when the kernel first makes it (section 8, rule 1: given once and stored), which only the kernel
 * can say, as a suppress edit can make a Combine leave a piece it did not before. The file's own numbers stay as they
 * were, in their order; each new piece takes the next number, in turn from the file's `nextBody`, which moves on past
 * them. Anything else that differs is not this.
 */
export function newPiecesOnly(valid, after) {
  let a, b;
  try {
    a = JSON.parse(valid);
    b = JSON.parse(after);
  } catch {
    return false;
  }
  const x = a?.workspaces?.design;
  const y = b?.workspaces?.design;
  if (!x || !y || !Array.isArray(y.bodies)) return false;
  const old = x.bodies ?? [];
  const added = y.bodies.slice(old.length);
  const rest = (file, design, bodies, nextBody) => JSON.stringify(sortKeys({ ...file, workspaces: { ...file.workspaces, design: { ...design, bodies, nextBody } } }));
  if (rest(a, x, null, null) !== rest(b, y, null, null)) return false;
  if (JSON.stringify(sortKeys(y.bodies.slice(0, old.length))) !== JSON.stringify(sortKeys(old))) return false;
  const items = new Set((x.timeline?.features ?? []).filter((f) => f.intent?.type === "combine" || (f.intent?.type === "extrude" && Object.hasOwn(f.intent.parameters ?? {}, "operation"))).map((f) => f.id));
  const ids = new Set(old.map((o) => o.id));
  const start = x.nextBody ?? 1;
  return (
    added.every((p, k) => items.has(/^body:(.+)\/piece:\d+$/.exec(p.id)?.[1]) && !ids.has(p.id) && p.number === start + k) &&
    new Set(added.map((p) => p.id)).size === added.length &&
    (added.length === 0 ? y.nextBody === x.nextBody : y.nextBody === start + added.length)
  );
}

export function settledText(text) {
  try {
    const file = JSON.parse(text);
    const design = file?.workspaces?.design;
    // Design data as the app saves it (version 38 since a sketch on a face turns round with it; 37 since an extrude can go up to a face or through one wall; 36 since an extrude of several profiles can join, cut or intersect; 35 since an item can keep the pieces its body came apart into; 34 since a projected line names the corners its ends are on; 33 since a kept shape can say it lies on an origin plane; 32 since a pin names the item its corner comes from; 31 since a body can have a colour; 30 since a body extruded from a face sketch starts its frame from it; 29 since a Pattern can turn round a construction axis; 28 since a sketch or Mirror can use a construction plane; 27 since an item can be a Shell; 26 since an item can be a construction plane, axis or point; 25 since an item can be a Pattern; 24 since an item can be a Chamfer; 23 since an extrude can go through all; 22 since a face sketch can be marked as drawn before, carried by the merged face's first input; 21 since an extrude can be symmetric; 20 since each profile keeps its own shape; 19 since a face sketch can record that it was drawn on a cut's pocket wall; 18 since an extrude can hold several profiles; 17 since a constraint can name a point that follows a body; 16 since an Extrude Join's own piece is named by the extrude; 15 since a pin or projection can hold a Combine result's edge; 14 since a circle can hold its fit; 13 since pieces remember their faces; 12 since Scale and Mirror body; 11 since Duplicate; 10 since Extrude's operations; 9 since step 48; this read 7 until 48d3, so files of 8 and 9 went unsettled), and the versions before it the app still reads the same way.
    if (!design || ![7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38].includes(design.version) || !Array.isArray(design.timeline?.features)) return text;
    Object.assign(design, expectedView(design).numbered);
    return JSON.stringify(file);
  } catch {
    return text;
  }
}

/**
 * Whether the kernel builds a solid feature, from the file alone where the
 * answer is plain: "fails" or "builds", else null (not judged). The
 * kernel takes lengths from 1 µm to 1 km (its smallest
 * feature and largest size, in mm), so a preset whose sizes are all from
 * 0.01 mm to 100 m builds, and one with a size that is not a number, at
 * most 0.0001 mm (0 and negatives among them) or over 10 km fails; ten
 * times inside and outside the limits, so rounding at a limit never
 * decides. A sketch extrude fails with a distance that is not a number or
 * is 0. Given the design, a plain sketch extrude builds (test audit 4 Dec,
 * AE-3: the model took the app's failed mark as given, so "every sketch
 * extrude fails" passed): a new body of one profile, by 0.01 mm to 100 m,
 * of a sketch on an origin plane with nothing pinned to a body, whose
 * curves are one circle (radius 0.01 mm to 100 m) or one simple loop of
 * lines (`plainOutline`). A distance of 0.0001 mm or less (a negative one
 * too: the app records Flip instead) or over 10 km fails, as a box's sizes.
 * Anything else about a sketch extrude is not judged.
 */
export function kernelVerdict(f, design) {
  const p = f.intent.parameters;
  const sizes = { box: ["width", "depth", "height"], cylinder: ["diameter", "height"], sphere: ["diameter"] }[f.intent.type];
  if (sizes) {
    const v = sizes.map((k) => p[k]);
    if (v.some((x) => typeof x !== "number" || !Number.isFinite(x) || x <= 1e-4 || x > 1e7)) return "fails";
    return v.every((x) => x >= 0.01 && x <= 1e5) ? "builds" : null;
  }
  if (f.intent.type !== "extrude" || !Object.hasOwn(p, "sketch")) return null;
  if (typeof p.distance !== "number" || !Number.isFinite(p.distance) || p.distance === 0) return "fails";
  // The file's distance goes to the kernel as it is (rebuild.ts placedSpec), which takes 0.001 mm to 1,000,000 mm: the
  // app records a distance typed negative as a positive one and Flip (extrudeSketch), so a negative one in a file fails,
  // flipped or not (issue bug-reports#12: the model had a file's -1 going "the other way"). Judged ten times past the
  // limits, as a box's sizes; through all makes its own length (throughDistance), so it is not judged here.
  if (!["through", "to", "wall"].some((k) => Object.hasOwn(p, k)) && (p.distance <= 1e-4 || p.distance > 1e7)) return "fails";
  if (design === undefined || Math.abs(p.distance) < 0.01 || Math.abs(p.distance) > 1e5) return null;
  // One profile, a new body, by its distance: no Join, Cut or Intersect, no other profiles, no region of several, not through all.
  if (["operation", "more", "region", "through", "to", "wall"].some((k) => Object.hasOwn(p, k))) return null;
  const sketch = (design.sketches ?? []).find((s) => s.id === p.sketch);
  const item = design.timeline.features.find((x) => x.id === p.sketch);
  // On an origin plane: a face's or a construction plane's frame comes from an item that may itself fail.
  if (!sketch || item?.intent.type !== "sketch" || !["XY", "XZ", "YZ"].includes(item.intent.parameters?.plane)) return null;
  if ((sketch.pins ?? []).some((pin) => pin.feature !== undefined)) return null;
  return plainOutline(sketch) ? "builds" : null;
}

/** The smallest length the monkey's model judges in a sketch (mm): ten times the kernel's 1 µm, so rounding never decides. */
const PLAIN_MIN = 0.01;

/**
 * Whether a sketch's curves are an outline the kernel plainly extrudes:
 * one circle of radius 0.01 mm to 100 m, or one closed loop of lines
 * (`outlineArea`) with every point within 100 m of the origin, every line
 * at least 0.01 mm, no two lines in a row nearer straight than 0.06° of
 * each other, and every corner at least 0.01 mm from each line it is not
 * on, so the loop never crosses or touches itself and has no sliver
 * thinner than that. Construction curves and projections are not judged.
 */
export function plainOutline(content) {
  const curves = content.curves ?? [];
  if (content.projected?.length || curves.some((c) => c.construction === true)) return false;
  const points = new Map((content.points ?? []).map((pt) => [pt.id, pt]));
  const near = (pt) => pt !== undefined && [pt.x, pt.y].every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e5);
  if (curves.length === 1 && curves[0].kind === "circle") {
    const r = curves[0].radius;
    return near(points.get(curves[0].centre)) && typeof r === "number" && r >= PLAIN_MIN && r <= 1e5;
  }
  if (outlineArea(content) === null) return false;
  // The loop's corners in order (outlineArea has walked it once already, so every point has two lines).
  const ends = new Map();
  for (const c of curves) for (const id of [c.start, c.end]) ends.set(id, [...(ends.get(id) ?? []), c]);
  const loop = [];
  let at = curves[0].start;
  let line = curves[0];
  for (let i = 0; i < curves.length; i++) {
    loop.push(points.get(at));
    at = line.start === at ? line.end : line.start;
    line = ends.get(at).find((c) => c !== line);
  }
  if (!loop.every(near)) return false;
  const n = loop.length;
  const seg = (i) => [loop[i], loop[(i + 1) % n]];
  const length = ([a, b]) => Math.hypot(b.x - a.x, b.y - a.y);
  if (Array.from({ length: n }, (_, i) => seg(i)).some((s) => length(s) < PLAIN_MIN)) return false;
  for (let i = 0; i < n; i++) {
    // The turn at corner i+1 between line i and line i+1: |sin| below 1e-3 (0.06°) is nearly straight on or doubled back.
    const [a, b] = seg(i);
    const c = loop[(i + 2) % n];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-3 * length([a, b]) * length([b, c])) return false;
  }
  // Every corner against every line that does not end at it.
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++) if (i !== k && (i + 1) % n !== k && pointToSegment(loop[k], seg(i)) < PLAIN_MIN) return false;
  // Two lines that cross in their middles pass near no corner, so crossings are looked for too.
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && segmentsCross(seg(i), seg(j))) return false;
  return true;
}

/** The distance from point `p` to the segment from a to b. */
function pointToSegment(p, [a, b]) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Whether two segments cross: each one's ends strictly on opposite sides of the other's line (touching is the corner check's). */
function segmentsCross([a, b], [c, d]) {
  const side = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** The area inside a sketch's curves when they are one circle or one closed loop of lines (shoelace), else null: also with projected edges (27d), which join the outline by Design's rules, not this model's. */
export function outlineArea(content) {
  if (content.projected?.length) return null;
  const points = new Map((content.points ?? []).map((p) => [p.id, p]));
  const curves = content.curves ?? [];
  if (curves.length === 1 && curves[0].kind === "circle") return Math.PI * curves[0].radius ** 2;
  if (curves.length < 3 || curves.some((c) => c.kind !== "line")) return null;
  // Walk the loop: each point must have exactly two lines, and the walk must use every line.
  const ends = new Map();
  for (const c of curves) for (const p of [c.start, c.end]) ends.set(p, [...(ends.get(p) ?? []), c]);
  if ([...ends.values()].some((l) => l.length !== 2)) return null;
  let at = curves[0].start;
  let line = curves[0];
  let twice = 0;
  for (let used = 0; used < curves.length; used++) {
    const next = line.start === at ? line.end : line.start;
    const [a, b] = [points.get(at), points.get(next)];
    if (!a || !b) return null;
    twice += a.x * b.y - b.x * a.y;
    at = next;
    line = ends.get(at).find((c) => c !== line);
    // Back at the start with lines left over: two loops or more, not one outline (27e).
    if (at === curves[0].start && used < curves.length - 1) return null;
  }
  return at === curves[0].start ? Math.abs(twice) / 2 : null;
}

/**
 * A solid's volume worked out from the file alone, or null when this model
 * can't say (a preset profile, an arc): w·d·h for a box, π(d/2)²h for a
 * cylinder, (4/3)π(d/2)³ for a sphere, and for an extrude of a sketch its
 * outline's area (outlineArea) times the distance; a sketch that is gone
 * gives its kept shape.
 */
export function modelVolume(design, f) {
  const p = f.intent.parameters;
  if (f.intent.type === "box") return p.width * p.depth * p.height;
  if (f.intent.type === "cylinder") return Math.PI * (p.diameter / 2) ** 2 * p.height;
  if (f.intent.type === "sphere") return (4 / 3) * Math.PI * (p.diameter / 2) ** 3;
  if (f.intent.type !== "extrude" || !Object.hasOwn(p, "sketch")) return null;
  const content = (design.sketches ?? []).find((s) => s.id === p.sketch) ?? design.kept?.[f.id];
  const area = content ? outlineArea(content) : null;
  return area === null ? null : area * Math.abs(p.distance);
}

/**
 * Rules a saved Design document must keep whatever was done to it: ids
 * unique and below `nextId` (never reused), the marker naming an item,
 * and each item built only from items before it. Returns the broken rules.
 */
export function documentRules(design) {
  const broken = [];
  const features = design.timeline.features;
  const sketches = design.sketches ?? [];
  // A sketch's timeline item shares its sketch's id; everything else has an id of its own.
  const ids = [
    ...features.filter((f) => f.intent.type !== "sketch").map((f) => f.id),
    ...(design.profiles ?? []).map((p) => p.id),
    ...sketches.flatMap((s) => [s.id, ...(s.points ?? []).map((p) => p.id), ...(s.curves ?? []).map((c) => c.id), ...(s.projected ?? []).map((p) => p.id)]),
  ];
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) broken.push(`id ${id} is used twice`);
    seen.add(id);
    const n = Number(/-(\d+)$/.exec(id)?.[1]);
    if (Number.isFinite(n) && n >= design.nextId) broken.push(`id ${id} is not below nextId ${design.nextId}`);
  }
  for (const s of sketches) {
    const items = features.filter((f) => f.intent.type === "sketch" && f.id === s.id).length;
    if (items !== 1) broken.push(`sketch ${s.id} has ${items} timeline items`);
    // 27e: what a projection made (a curve, or a point for an edge seen end on) is in its sketch.
    for (const p of s.projected ?? []) if (![...(s.curves ?? []), ...(s.points ?? [])].some((x) => x.id === p.made)) broken.push(`projection ${p.id} names ${p.made}, which is not in sketch ${s.id}`);
  }
  for (const f of features) if (f.intent.type === "sketch" && !sketches.some((s) => s.id === f.id)) broken.push(`timeline item ${f.id} names no sketch`);
  const marker = design.timeline.marker;
  if (marker !== undefined && marker !== "start" && !features.some((f) => f.id === marker)) broken.push(`the marker names ${marker}, which is not in the timeline`);
  features.forEach((f, i) => {
    for (const d of f.dependsOn ?? []) {
      const at = features.findIndex((x) => x.id === d);
      if (at >= i) broken.push(`${f.id} is built from ${d}, which comes after it`);
    }
  });
  return broken;
}

/** Every id a Design document hands out (features, profiles, sketches and their points, curves and projections; a sketch's timeline item shares its sketch's id). */
function idsOf(design) {
  return new Set([
    ...design.timeline.features.map((f) => f.id),
    ...(design.profiles ?? []).map((p) => p.id),
    ...(design.sketches ?? []).flatMap((s) => [s.id, ...(s.points ?? []).map((p) => p.id), ...(s.curves ?? []).map((c) => c.id), ...(s.projected ?? []).map((p) => p.id)]),
  ]);
}

/**
 * Ids handed out again (25a5): every id that is new in `after` (not in
 * `before`, the document one action earlier) must come from the counter,
 * so its number is at least `before.nextId`; one below it was the
 * counter's before, given to something since deleted, and now names
 * something else. documentRules can't see this in one file: the id is
 * unique and below the counter there. Only judged when `after` is a
 * document not seen before in the run, since Undo and Redo bring back
 * earlier documents, ids and all, on purpose. Returns the ids at fault.
 */
export function reusedIds(before, after) {
  const had = idsOf(before);
  const out = [];
  for (const id of idsOf(after)) {
    if (had.has(id)) continue;
    const n = Number(/-(\d+)$/.exec(id)?.[1]);
    if (Number.isFinite(n) && n < before.nextId) out.push(`${id} is new, but the counter was already at ${before.nextId}: its number was handed out before`);
  }
  return out;
}

/**
 * What an Edit feature step (25a2) changed besides its own item's sizes
 * (25a5; the "edit-leaks" plant): `after` must have the same items in the
 * same order, every one but at most one exactly as in `before`, and that
 * one keeping its id, inputs and suppressed flag, only its intent's sizes
 * and summary changed; the sketches, the marker, the kept shapes and the
 * counter as they were. A preset's own outline (profiles) is its sizes'
 * too, so it isn't compared. Returns what changed that shouldn't have.
 */
/**
 * The sketches with what Design moves by itself left out: a point pinned to a
 * body's edge, and what a projection made (its point, or its curve's points
 * and radius), follow the body when an edit changes it (26f, 27d), recorded
 * into the edit's own undo step (issue #765: a corner pinned to Box 24 went
 * from x 12 to 40 with the box's width). Everything else in them must stay.
 */
function unfollowed(sketches) {
  return (sketches ?? []).map((s) => {
    const made = new Set([...(s.pins ?? []).map((p) => p.point), ...(s.projected ?? []).map((p) => p.made)]);
    for (const c of s.curves ?? []) if (made.has(c.id)) for (const k of ["start", "end", "centre", "a", "b"]) if (typeof c[k] === "string") made.add(c[k]);
    return {
      ...s,
      points: (s.points ?? []).map((p) => (made.has(p.id) ? { id: p.id } : p)),
      curves: (s.curves ?? []).map((c) => (made.has(c.id) && "radius" in c ? { ...c, radius: null } : c)),
    };
  });
}

export function editLeaks(before, after) {
  const out = [];
  const a = before.timeline.features;
  const b = after.timeline.features;
  if (a.map((f) => f.id).join() !== b.map((f) => f.id).join()) return [`the items went from ${a.map((f) => f.id).join(", ")} to ${b.map((f) => f.id).join(", ")}`];
  const changed = a.filter((f, i) => JSON.stringify(f) !== JSON.stringify(b[i])).map((f) => f.id);
  if (changed.length > 1) out.push(`${changed.length} items changed (${changed.join(", ")}), not one`);
  for (const id of changed) {
    const [x, y] = [a.find((f) => f.id === id), b.find((f) => f.id === id)];
    if (JSON.stringify(x.dependsOn) !== JSON.stringify(y.dependsOn) || x.suppressed !== y.suppressed || x.intent.type !== y.intent.type) out.push(`${id} changed more than its sizes`);
  }
  if (JSON.stringify(unfollowed(before.sketches)) !== JSON.stringify(unfollowed(after.sketches))) out.push("its sketches changed");
  for (const key of ["kept", "nextId"]) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) out.push(`its ${key} changed`);
  if (before.timeline.marker !== after.timeline.marker) out.push("the marker moved");
  return out;
}

/**
 * Delta debugging (Zeller's ddmin): the shortest sublist of `list` it can
 * find for which `fails` still holds, trying `budget` lists at most. Starts
 * by halves, then quarters…, keeping any part or any complement that fails
 * on its own; the result is 1-minimal when the budget allows (dropping any
 * one action makes it pass).
 */
export async function shrink(list, fails, budget = 200) {
  let current = list;
  let n = 2;
  let tries = 0;
  const attempt = async (candidate) => {
    if (tries >= budget) return false;
    tries++;
    return fails(candidate);
  };
  while (current.length >= 2 && tries < budget) {
    const size = Math.ceil(current.length / n);
    const parts = [];
    for (let i = 0; i < current.length; i += size) parts.push(current.slice(i, i + size));
    let reduced = false;
    for (let k = 0; k < parts.length && !reduced; k++)
      if (await attempt(parts[k])) {
        current = parts[k];
        n = 2;
        reduced = true;
      }
    for (let k = 0; k < parts.length && !reduced && parts.length > 2; k++) {
      const complement = parts.filter((_, j) => j !== k).flat();
      if (await attempt(complement)) {
        current = complement;
        n = Math.max(n - 1, 2);
        reduced = true;
      }
    }
    if (!reduced) {
      if (n >= current.length) break;
      n = Math.min(current.length, n * 2);
    }
  }
  return { list: current, tries };
}

/**
 * A failed session's actions made short, when they can be (issue #248). The
 * whole list is replayed once first: a session that does not fail the same
 * way again (`fails` false) failed on timing (a slow runner, a race), and
 * shrinking it would only spend replays that pass; its whole list is kept
 * (`replayed` false). Shrinking stops at `deadline` (a time from `now`):
 * the list found so far is kept and `outOfTime` says so, so a slow failure
 * can never use up the job's hours before its actions are saved.
 */
export async function shrinkFailure(list, fails, { budget = 200, deadline = Infinity, now = Date.now } = {}) {
  if (!(await fails(list))) return { list, tries: 1, replayed: false, outOfTime: false };
  let tries = 1; // the replays really run: the whole list, then each candidate tried before the deadline
  let outOfTime = false;
  const shrunk = await shrink(list, async (candidate) => {
    if (now() >= deadline) {
      outOfTime = true;
      return false;
    }
    tries++;
    return fails(candidate);
  }, budget);
  return { list: shrunk.list, tries, replayed: true, outOfTime };
}

/** A failure's kind, for the shrinker: the check's name and its message with numbers and ids blurred. */
export const signature = (failure) => `${failure.check}: ${String(failure.message).split("\n")[0].replace(/\d+(\.\d+)?/g, "#")}`;

/**
 * Presses `locator` (Playwright's click, at most `timeout` ms); true once pressed. A press whose wait ran out
 * (TimeoutError) still counts when `landed()` says the page shows it took effect: Playwright waits for its own input
 * acknowledgement after dispatching, which in headless Chromium waits for a frame, and a long software-rendered session
 * can make none for over a second after the press has already landed (issue #398, traced: Finish Sketch handled in
 * 87 ms, the click still waiting 2 s later). Any other failure, or a press that never landed, is thrown.
 */
export async function pressed(locator, landed, timeout = 2000) {
  try {
    await locator.click({ timeout });
    return true;
  } catch (e) {
    if (e?.name === "TimeoutError" && (await landed())) return true;
    throw e;
  }
}

/** Why two reads 150 ms apart are not a settled page: the work it shows still running, and what differed between them. */
export function unsettled(before, view) {
  const busy = ["rebuilding", "checking", "held", "opening"].filter((k) => view?.[k]);
  const flat = (v, at = "", out = {}) => {
    if (v !== null && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) flat(x, at ? `${at}.${k}` : k, out);
    else out[at] = JSON.stringify(v);
    return out;
  };
  const a = flat(before ?? {});
  const b = flat(view ?? {});
  const moved = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `${k} ${a[k] ?? "-"} -> ${b[k] ?? "-"}`.slice(0, 200));
  return [busy.length ? `still ${busy.join(", ")}` : "", moved.length ? `changed: ${moved.join("; ")}` : ""].filter(Boolean).join("; ") || "nothing differed";
}
