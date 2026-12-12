// The pen's offer (LV2a, src/pen-offer.ts): hand-worked cases for every branch and both waits at their edges, then
// seeded sessions where the offer is judged by the server's own rules (pen.ts, the model LV1b's SQL matches): a Take
// offered here is never refused when nothing was missed, and comes no later than the waits plus the slowest news.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVE_LIMITS, PEN_WORDS, penAction, penOffer, seededRandom, type PenSight, type PenState } from "../src/index.ts";

const { idleOfferMs, releaseMs } = LIVE_LIMITS;
const NAMES: Record<string, string> = { ann: "Ann", bob: "Bob", cat: "Cat" };
const sight = (over: Partial<PenSight>): PenSight => ({ me: "bob", owner: "ann", holder: "ann", asks: [], quietSince: 1_000, awaySince: null, now: 2_000, name: (id) => NAMES[id] ?? "Someone", ...over });

test("the holder with nobody asking: nothing to offer, nothing to change", () => {
  assert.deepEqual(penOffer(sight({ me: "ann" })), { button: null, chip: null, changesAt: null });
});

test("the holder asked: hand the pen to the first asker, one tap on the button or the chip; more askers counted", () => {
  const o = penOffer(sight({ me: "ann", asks: ["cat", "bob"] }));
  assert.deepEqual(o.button, { tap: { action: "give", to: "cat" }, label: "Hand the pen to Cat", pressed: false });
  assert.deepEqual(o.chip, { kind: "asked-me", words: "Cat and 1 more ask for the pen", act: { tap: { action: "give", to: "cat" }, label: "Hand over" }, who: { id: "cat", name: "Cat" } });
  // The asker's name opens the words, so the page can show it highlighted, pressed for their email (Ben, 12 Dec).
  assert.ok(o.chip!.words.startsWith(o.chip!.who!.name));
  assert.equal(o.changesAt, null);
  assert.equal(penOffer(sight({ me: "ann", asks: ["bob"] })).chip?.words, "Bob asks for the pen");
  assert.equal(penOffer(sight({ me: "ann", asks: ["bob", "cat"] })).chip?.words, "Bob and 1 more ask for the pen");
});

test("a free pen: Take the pen, on the button and the chip, for anyone (the owner too)", () => {
  for (const me of ["bob", "ann"]) {
    const o = penOffer(sight({ me, holder: null, asks: ["cat"] }));
    assert.deepEqual(o.button, { tap: { action: "take" }, label: "Take the pen", pressed: false });
    assert.deepEqual(o.chip, { kind: "free", words: "Nobody has the pen", act: { tap: { action: "take" }, label: "Take the pen" } });
    assert.equal(o.changesAt, null);
  }
});

test("someone else holds, not asked yet: Ask Ann for the pen, no chip", () => {
  const o = penOffer(sight({}));
  assert.deepEqual(o.button, { tap: { action: "ask" }, label: "Ask Ann for the pen", pressed: false });
  assert.equal(o.chip, null);
  assert.equal(o.changesAt, null);
});

test("the owner while someone else holds: Take the pen back at once, no chip", () => {
  const o = penOffer(sight({ me: "ann", holder: "bob", asks: ["ann"] }));
  assert.deepEqual(o.button, { tap: { action: "take" }, label: "Take the pen back", pressed: false });
  assert.equal(o.chip, null);
  assert.equal(o.changesAt, null);
});

test("asked, the holder busy: the button pressed (tap stops asking), the chip waits, and changes exactly at the idle mark", () => {
  const o = penOffer(sight({ asks: ["cat", "bob"], quietSince: 5_000, now: 5_000 + idleOfferMs - 1 }));
  assert.deepEqual(o.button, { tap: { action: "cancel" }, label: "Stop asking for the pen", pressed: true });
  assert.deepEqual(o.chip, { kind: "waiting", words: "Asked Ann for the pen", act: { tap: { action: "cancel" }, label: "Stop asking" } });
  assert.equal(o.changesAt, 5_000 + idleOfferMs);
});

test("asked and the holder quiet for exactly idleOfferMs: Take the pen (the server's rule is at-or-after)", () => {
  const o = penOffer(sight({ asks: ["bob"], quietSince: 5_000, now: 5_000 + idleOfferMs }));
  assert.deepEqual(o.button, { tap: { action: "take" }, label: "Take the pen", pressed: false });
  assert.deepEqual(o.chip, { kind: "idle", words: "Ann hasn't edited for a minute", act: { tap: { action: "take" }, label: "Take the pen" } });
  assert.equal(o.changesAt, null);
});

test("the holder missed: as if here until releaseMs has passed, then 1 ms later the pen is offered as free", () => {
  const at = { awaySince: 10_000, quietSince: 9_000 };
  const before = penOffer(sight({ ...at, now: 10_000 + releaseMs }));
  assert.equal(before.button?.tap.action, "ask");
  assert.equal(before.chip, null);
  assert.equal(before.changesAt, 10_000 + releaseMs + 1);
  const after = penOffer(sight({ ...at, now: 10_000 + releaseMs + 1 }));
  assert.deepEqual(after.button, { tap: { action: "take" }, label: "Take the pen", pressed: false });
  assert.deepEqual(after.chip, { kind: "away", words: "Ann's connection dropped", act: { tap: { action: "take" }, label: "Take the pen" } });
  assert.equal(after.changesAt, null);
  // The owner sees the same: plain Take the pen, not "back", once it's free.
  assert.equal(penOffer(sight({ ...at, me: "ann", holder: "bob", now: 10_000 + releaseMs + 1 })).chip?.kind, "away");
  assert.equal(penOffer(sight({ ...at, me: "ann", holder: "bob", now: 10_000 + releaseMs })).changesAt, 10_000 + releaseMs + 1);
});

test("asked and the holder missed: the sooner of the two waits is when it changes", () => {
  // Idle comes first.
  assert.equal(penOffer(sight({ asks: ["bob"], quietSince: 0, awaySince: idleOfferMs, now: 1 })).changesAt, idleOfferMs);
  // The lapse comes first.
  assert.equal(penOffer(sight({ asks: ["bob"], quietSince: 0, awaySince: 1_000, now: 2_000 })).changesAt, 1_000 + releaseMs + 1);
  // Already idle, lapse still to come: changes at the lapse (the chip says away instead).
  assert.equal(penOffer(sight({ asks: ["bob"], quietSince: 0, awaySince: idleOfferMs, now: idleOfferMs })).changesAt, idleOfferMs + releaseMs + 1);
});

test("the words", () => {
  assert.equal(PEN_WORDS.ask("Ann"), "Ask Ann for the pen");
  assert.equal(PEN_WORDS.give("Bob"), "Hand the pen to Bob");
  assert.equal(PEN_WORDS.askedMe("Bob", 2), "Bob and 2 more ask for the pen");
  assert.equal(PEN_WORDS.idle("Ann"), "Ann hasn't edited for a minute");
});

// ---- seeded sessions against the server's rules ----
//
// Ann (the owner) holds the pen, Bob watches with a lagging connection. Ann makes steps at random, may hand the pen to
// Bob, may go away (her presence leaves, her heartbeats stop) and come back. Bob asks at a random moment and taps what
// the button offers whenever it offers Take. Every message to Bob arrives after its own random delay (in order, as a
// channel keeps order). The server judges with penAction.

interface News {
  at: number;
  kind: "pen" | "step" | "away" | "back";
  holder?: string | null;
  asks?: string[];
}

function session(seed: number) {
  const rnd = seededRandom(seed);
  const maxDelay = 50 + Math.floor(rnd() * 2_000);
  const delay = () => Math.floor(rnd() * maxDelay);
  let state: PenState = { owner: "ann", members: ["ann", "bob"], holder: "ann", since: 0, seenAt: 0, stepAt: 0, asks: [], lastSeq: 0 };
  const inbox: News[] = [];
  let lastArrive = 0;
  const tell = (now: number, n: Omit<News, "at">) => {
    lastArrive = Math.max(lastArrive, now + delay());
    inbox.push({ at: lastArrive, ...n });
  };
  // Bob's own knowledge.
  let holder: string | null = "ann";
  let asks: string[] = [];
  let quietSince = 0;
  let awaySince: number | null = null;
  let annPresent = true; // Bob's presence list
  const heard = (now: number) => {
    while (inbox.length && inbox[0].at <= now) {
      const n = inbox.shift()!;
      if (n.kind === "pen") {
        if (n.holder !== holder) quietSince = n.at;
        holder = n.holder!;
        asks = n.asks!;
        // As LiveSession: the holder missed from the people here counts from when that was first seen.
        if (holder !== "ann") awaySince = null;
        else if (!annPresent && awaySince === null) awaySince = n.at;
      } else if (n.kind === "step") quietSince = n.at;
      else if (n.kind === "away") {
        annPresent = false;
        awaySince = holder === "ann" ? n.at : null;
      } else {
        annPresent = true;
        awaySince = null;
      }
    }
  };
  let annHere = true;
  let leftAt = -1;
  let lastServerChange = 0; // a step or the pen moving, on the server
  let annGotAt = 0; // when Ann last got the pen, on the server
  const act = (now: number, a: Parameters<typeof penAction>[1]) => {
    const before = state;
    const r = penAction(state, a, now);
    state = r.state;
    if (before.holder !== state.holder || before.asks.join() !== state.asks.join()) {
      if (before.holder !== state.holder) lastServerChange = now;
      if (before.holder !== state.holder && state.holder === "ann") annGotAt = now;
      tell(now, { kind: "pen", holder: state.holder, asks: [...state.asks] });
    }
    return r;
  };
  let bobAsked = false;
  let takes = 0;
  for (let now = 1; now < 400_000; now += 1 + Math.floor(rnd() * 900)) {
    // Ann.
    const r = rnd();
    if (annHere && state.holder === "ann") {
      if (r < 0.004) {
        annHere = false;
        leftAt = now;
        tell(now, { kind: "away" });
      } else if (r < 0.02) {
        act(now, { kind: "step", who: "ann", seq: state.lastSeq + 1 });
        lastServerChange = now;
        tell(now, { kind: "step" });
      } else if (r < 0.025 && state.asks.includes("bob")) act(now, { kind: "give", who: "ann", to: "bob" });
      else if (now - state.seenAt >= LIVE_LIMITS.heartbeatMs) act(now, { kind: "touch", who: "ann" });
    } else if (!annHere && r < 0.002) {
      annHere = true;
      tell(now, { kind: "back" });
    } else if (annHere && state.holder !== "ann" && r < 0.01) act(now, { kind: "take", who: "ann" }); // the owner takes back
    // Bob.
    heard(now);
    if (!bobAsked && holder === "ann" && rnd() < 0.01) {
      bobAsked = true;
      act(now, { kind: "ask", who: "bob" });
    }
    const offer = penOffer({ me: "bob", owner: "ann", holder, asks, quietSince, awaySince, now, name: (id) => NAMES[id] });
    if (offer.changesAt !== null) assert.ok(offer.changesAt > now, `seed ${seed}: changesAt ${offer.changesAt} not after ${now}`);
    if (offer.button?.tap.action === "take" && holder === "ann") {
      const arrive = now + delay();
      // Nothing the server did since Bob's news could have reached him: the take must be accepted.
      const missed = lastServerChange > now - maxDelay || (annHere && leftAt >= 0 && state.seenAt > now - maxDelay);
      const t = penAction(state, { kind: "take", who: "bob" }, arrive);
      if (!missed) assert.ok(t.ok, `seed ${seed}: Take offered at ${now} (${offer.chip?.kind}) refused (${t.ok ? "" : t.why}) at ${arrive}`);
      if (t.ok) {
        takes++;
        state = t.state;
        lastServerChange = arrive;
        tell(arrive, { kind: "pen", holder: "bob", asks: [...state.asks] });
        bobAsked = false;
      }
    }
    // Liveness: asked, Ann here and quiet on the server for idleOfferMs plus the slowest news: Take is offered.
    if (holder === "ann" && state.holder === "ann" && annHere && asks.includes("bob") && inbox.length === 0 && now - lastServerChange >= idleOfferMs + maxDelay) {
      assert.equal(offer.chip?.kind, "idle", `seed ${seed}: quiet since ${lastServerChange}, at ${now} still ${offer.chip?.kind}`);
    }
    // Ann gone longer than releaseMs plus the slowest news: Bob sees the pen as free.
    if (holder === "ann" && !annHere && inbox.length === 0 && now - Math.max(leftAt, annGotAt) > releaseMs + maxDelay) {
      assert.equal(offer.chip?.kind, "away", `seed ${seed}: Ann left at ${leftAt}, at ${now} still ${offer.chip?.kind ?? "no chip"} ${JSON.stringify({ awaySince, holder, quietSince, b: offer.button })}`);
    }
    if (holder === "bob" && state.holder === "bob" && rnd() < 0.02) act(now, { kind: "give", who: "bob", to: "ann" });
  }
  return takes;
}

test("seeded sessions: Take is never offered before the server allows it, and never later than the waits plus the news", () => {
  const seeds = Number(process.env.LIVE_SEEDS ?? 400);
  let takes = 0;
  for (let seed = 1; seed <= seeds; seed++) takes += session(seed);
  assert.ok(takes > seeds / 4, `the sessions took the pen ${takes} times`);
});
