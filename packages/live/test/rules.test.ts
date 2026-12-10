// The pen rules: every worked case in rules.ts, the JSON copy the server's tests read, and seeded random pen
// fights checked against a second, plainly written model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LIVE_LIMITS, PEN_CASES, type PenAction, type PenResult, type PenState } from "../src/rules.ts";
import { penAction, settle, mayTakeIdle } from "../src/pen.ts";
import { seededRandom } from "../src/transport.ts";

const JSON_FILE = fileURLToPath(new URL("../rules-cases.json", import.meta.url));
const rulesJson = () => JSON.stringify({ limits: LIVE_LIMITS, cases: PEN_CASES }, null, 2) + "\n";

test("every worked case in PEN_CASES", () => {
  for (const c of PEN_CASES) assert.deepEqual(penAction(c.before, c.action, c.now), c.after, c.name);
});

test("the worked cases have unique names and cover every action and every refusal", () => {
  assert.equal(new Set(PEN_CASES.map((c) => c.name)).size, PEN_CASES.length);
  const kinds = new Set(PEN_CASES.map((c) => c.action.kind));
  for (const k of ["ask", "cancel", "give", "take", "release", "touch", "step"]) assert.ok(kinds.has(k as PenAction["kind"]), k);
  const whys = new Set(PEN_CASES.flatMap((c) => (c.after.ok ? [] : [c.after.why])));
  for (const w of ["not-member", "not-holder", "already-holder", "bad-receiver", "holder-busy", "bad-seq"]) assert.ok(whys.has(w as never), w);
});

test("rules-cases.json (read by the server's SQL tests) is this file's table, written out", () => {
  if (process.env.LIVE_WRITE_RULES === "1") writeFileSync(JSON_FILE, rulesJson());
  assert.equal(readFileSync(JSON_FILE, "utf8"), rulesJson(), "run: LIVE_WRITE_RULES=1 npm test -w @fission/live");
});

test("the limits fit together", () => {
  const L = LIVE_LIMITS;
  assert.ok(L.heartbeatMs * 3 === L.releaseMs, "two missed heartbeats are not enough to lose the pen, three are");
  assert.ok(L.idleOfferMs > L.releaseMs);
  assert.ok(L.chunkTextBytes + L.chunkOverheadBytes <= L.stepBytes, "a chunk fits through the same server function as a step");
  assert.ok(L.pointersPerSecond < L.pointersDropAbove);
});

/** A second model, written plainly from the rules in words, to check pen.ts against. */
function plainModel(st: PenState, a: PenAction, now: number): PenResult {
  const s: PenState = { ...st, asks: [...st.asks], members: [...st.members] };
  if (s.holder !== null && s.seenAt + LIVE_LIMITS.releaseMs < now) {
    s.holder = null;
    s.since = now;
  }
  const no = (why: Extract<PenResult, { ok: false }>["why"]): PenResult => ({ ok: false, why, state: s });
  if (s.members.indexOf(a.who) === -1) return no("not-member");
  const give = (to: string): PenResult => ({ ok: true, state: { ...s, holder: to, since: now, seenAt: now, asks: s.asks.filter((x) => x !== to) } });
  if (a.kind === "step") {
    if (a.who !== s.holder) return no("not-holder");
    if (a.seq - 1 !== s.lastSeq) return no("bad-seq");
    return { ok: true, state: { ...s, lastSeq: a.seq, seenAt: now, stepAt: now } };
  }
  if (a.kind === "touch") return { ok: true, state: a.who === s.holder ? { ...s, seenAt: now } : s };
  if (a.kind === "cancel") return { ok: true, state: { ...s, asks: s.asks.filter((x) => x !== a.who) } };
  if (a.kind === "release") return a.who === s.holder ? { ok: true, state: { ...s, holder: null, since: now } } : no("not-holder");
  if (a.kind === "give") {
    if (a.who !== s.holder) return no("not-holder");
    if (a.to === a.who || s.members.indexOf(a.to) === -1) return no("bad-receiver");
    return give(a.to);
  }
  if (a.who === s.holder) return no("already-holder");
  if (s.holder === null) return give(a.who);
  if (a.kind === "ask") return { ok: true, state: s.asks.indexOf(a.who) >= 0 ? s : { ...s, asks: [...s.asks, a.who] } };
  const lastActive = s.stepAt > s.since ? s.stepAt : s.since;
  if (a.who === s.owner) return give(a.who);
  if (s.asks.indexOf(a.who) >= 0 && now - lastActive >= LIVE_LIMITS.idleOfferMs) return give(a.who);
  return no("holder-busy");
}

const PEOPLE = ["ann", "bob", "cat", "dan"]; // dan is never a member

function randomAction(r: () => number, s: PenState): PenAction {
  const who = r() < 0.6 && s.holder ? (r() < 0.5 ? s.holder : PEOPLE[Math.floor(r() * 4)]) : PEOPLE[Math.floor(r() * 4)];
  const k = r();
  if (k < 0.3) return { kind: "step", who, seq: s.lastSeq + (r() < 0.85 ? 1 : Math.floor(r() * 4) - 1) };
  if (k < 0.45) return { kind: "touch", who };
  if (k < 0.6) return { kind: "ask", who };
  if (k < 0.65) return { kind: "cancel", who };
  if (k < 0.78) return { kind: "give", who, to: PEOPLE[Math.floor(r() * 4)] };
  if (k < 0.85) return { kind: "release", who };
  return { kind: "take", who };
}

test("800 seeded pen sessions of 150 actions: pen.ts and the plain model agree on every action, and the invariants hold", () => {
  const counts = new Map<string, number>();
  for (let seed = 1; seed <= 800; seed++) {
    const r = seededRandom(seed);
    const members = seed % 3 === 0 ? ["ann", "bob"] : ["ann", "bob", "cat"];
    let s: PenState = { owner: "ann", members, holder: "ann", since: 0, seenAt: 0, stepAt: 0, asks: [], lastSeq: 0 };
    let now = 0;
    for (let i = 0; i < 150; i++) {
      const g = r();
      now += g < 0.5 ? Math.floor(r() * 3_000) : g < 0.8 ? Math.floor(r() * 20_000) : g < 0.95 ? LIVE_LIMITS.releaseMs + Math.floor(r() * 3) - 1 : LIVE_LIMITS.idleOfferMs + Math.floor(r() * 3) - 1;
      const a = randomAction(r, s);
      const got = penAction(s, a, now);
      assert.deepEqual(got, plainModel(s, a, now), `seed ${seed} action ${i}: ${JSON.stringify(a)}`);
      const key = got.ok ? `${a.kind} ok` : `${a.kind} ${got.why}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const n = got.state;
      // One holder at most, a member, never also asking; asks are members, each once.
      if (n.holder !== null) assert.ok(n.members.includes(n.holder) && !n.asks.includes(n.holder));
      assert.equal(new Set(n.asks).size, n.asks.length);
      for (const x of n.asks) assert.ok(n.members.includes(x));
      // Step numbers move only by an accepted step from the holder, by exactly one.
      if (got.ok && a.kind === "step") assert.ok(n.lastSeq === s.lastSeq + 1 && settle(s, now).holder === a.who);
      else assert.equal(n.lastSeq, s.lastSeq);
      // A refusal changes nothing but a lapsed pen.
      if (!got.ok) assert.deepEqual(n, settle(s, now));
      s = n;
    }
  }
  // The random sessions reach every outcome many times (so the agreement above means something).
  for (const k of ["step ok", "step bad-seq", "step not-holder", "step not-member", "ask ok", "ask already-holder", "give ok", "give bad-receiver", "give not-holder", "take ok", "take holder-busy", "take already-holder", "release ok", "release not-holder", "touch ok", "cancel ok"])
    assert.ok((counts.get(k) ?? 0) >= 20, `${k}: ${counts.get(k) ?? 0}`);
});

test("three people grabbing a free pen in the same millisecond: exactly one gets it, the others are queued", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = seededRandom(seed);
    let s: PenState = { owner: "ann", members: ["ann", "bob", "cat"], holder: null, since: 0, seenAt: 0, stepAt: 0, asks: [], lastSeq: 4 };
    const order = ["ann", "bob", "cat"].sort(() => r() - 0.5);
    const winners: string[] = [];
    for (const who of order) {
      const kind = r() < 0.5 ? "ask" : "take";
      const before = s.holder;
      const res = penAction(s, { kind, who }, 100);
      s = res.state;
      if (s.holder !== before) winners.push(who);
    }
    // The first to reach the server wins; an owner arriving later takes it back (the owner may always).
    const first = order[0];
    assert.equal(winners[0], first);
    if (first !== "ann") assert.ok(winners.length <= 2 && (winners.length === 1 || winners[1] === "ann"));
    else assert.equal(winners.length, 1);
    assert.ok(s.holder !== null);
    // Each then sends "step 5": exactly one is accepted.
    let accepted = 0;
    for (const who of order) if (penAction(s, { kind: "step", who, seq: 5 }, 101).ok) accepted++;
    assert.equal(accepted, 1);
  }
});

test("mayTakeIdle says yes exactly when take would succeed for an asker who isn't the owner", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = seededRandom(seed);
    const s: PenState = { owner: "ann", members: ["ann", "bob", "cat"], holder: r() < 0.8 ? "ann" : "cat", since: Math.floor(r() * 1000), seenAt: 0, stepAt: 0, asks: r() < 0.7 ? ["bob"] : [], lastSeq: 0 };
    s.stepAt = r() < 0.5 ? 0 : s.since + Math.floor(r() * 1000);
    s.seenAt = Math.max(s.since, s.stepAt) + Math.floor(r() * 70_000);
    const now = s.seenAt + Math.floor(r() * 20_000);
    const lapsed = now - s.seenAt > LIVE_LIMITS.releaseMs;
    const take = penAction(s, { kind: "take", who: "bob" }, now);
    assert.equal(mayTakeIdle(s, "bob", now), take.ok && !lapsed, `seed ${seed}`);
  }
});

test("mayTakeIdle is about taking from someone: never for a free pen, never for the holder", () => {
  const free: PenState = { owner: "ann", members: ["ann", "bob"], holder: null, since: 0, seenAt: 0, stepAt: 0, asks: ["bob"], lastSeq: 0 };
  assert.equal(mayTakeIdle(free, "bob", 100_000), false);
  // A state where the holder is also asking can't come from penAction; mayTakeIdle still says no.
  const odd: PenState = { ...free, holder: "bob", seenAt: 99_000 };
  assert.equal(mayTakeIdle(odd, "bob", 100_000), false);
  assert.equal(mayTakeIdle({ ...odd, holder: "ann" }, "bob", 100_000), true);
});
