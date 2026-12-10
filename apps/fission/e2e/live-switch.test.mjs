// The ?live switch and the join link's token (src/live-switch.ts): off unless the address has `?live`, this tab had
// it, or ?all; a link's `#live=<64 hex>` turns it on, is kept for the tab (the sign-in page comes back without a
// fragment) and is taken out of the address; a remembered token is used after a reload; anything else in the fragment
// is not a token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetToken, joinAddress, keepToken, keptToken, LIVE_TAB_KEY, LIVE_TOKEN_KEY, liveSwitch, tokenIn, withoutToken } from "../src/live-switch.ts";

const T = "0123456789abcdef".repeat(4);
const U = "fedcba9876543210".repeat(4);
const tab = () => {
  const items = new Map();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v), removeItem: (k) => void items.delete(k), items };
};
const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };

test("a token is exactly 64 lowercase hex digits after #live=", () => {
  assert.equal(tokenIn(`#live=${T}`), T);
  assert.equal(tokenIn(`#live=${T.toUpperCase()}`), null);
  assert.equal(tokenIn(`#live=${T}0`), null);
  assert.equal(tokenIn(`#live=${T.slice(1)}`), null);
  assert.equal(tokenIn(`#x#live=${T}`), null);
  assert.equal(tokenIn(`#live=${T}&a`), null);
  assert.equal(tokenIn(""), null);
});

test("off with no switch in a tab that never had it; ?livex or a live= value elsewhere is not it", () => {
  assert.deepEqual(liveSwitch("", "", tab()), { on: false, token: null, fresh: false });
  assert.deepEqual(liveSwitch("?lives", "", tab()), { on: false, token: null, fresh: false });
  assert.deepEqual(liveSwitch("?share", `#share=${T}`, tab()), { on: false, token: null, fresh: false });
});

test("?live turns it on and is remembered for the tab; ?all turns it on without remembering", () => {
  const t = tab();
  assert.deepEqual(liveSwitch("?live", "", t), { on: true, token: null, fresh: false });
  assert.equal(t.items.get(LIVE_TAB_KEY), "1");
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: null, fresh: false }, "a reload without it");
  const a = tab();
  assert.deepEqual(liveSwitch("", "", a, true), { on: true, token: null, fresh: false });
  assert.equal(a.items.size, 0);
});

test("a join link turns it on, keeps the token for the tab, and says it is fresh", () => {
  const t = tab();
  assert.deepEqual(liveSwitch("?live", `#live=${T}`, t), { on: true, token: T, fresh: true });
  assert.equal(t.items.get(LIVE_TOKEN_KEY), T);
  assert.deepEqual(liveSwitch("", `#live=${T}`, tab()), { on: true, token: T, fresh: true }, "the fragment alone is enough");
  // Back from the sign-in page (no query, no fragment): the remembered token, not fresh.
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: T, fresh: false });
  // A new link replaces it.
  assert.deepEqual(liveSwitch("", `#live=${U}`, t), { on: true, token: U, fresh: true });
  assert.equal(t.items.get(LIVE_TOKEN_KEY), U);
});

test("a remembered token that isn't one is ignored; with the switch off nothing is said about a token", () => {
  const t = tab();
  t.items.set(LIVE_TAB_KEY, "1");
  t.items.set(LIVE_TOKEN_KEY, "nope");
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: null, fresh: false });
  const off = tab();
  off.items.set(LIVE_TOKEN_KEY, T);
  assert.deepEqual(liveSwitch("", "", off), { on: false, token: null, fresh: false });
});

test("storage blocked: the switch and the token last only as long as the address has them", () => {
  assert.deepEqual(liveSwitch("?live", `#live=${T}`, blocked), { on: true, token: T, fresh: true });
  assert.deepEqual(liveSwitch("", "", blocked), { on: false, token: null, fresh: false });
  assert.deepEqual(liveSwitch("", "", null, true), { on: true, token: null, fresh: false });
  forgetToken(blocked);
  keepToken(blocked, T);
});

test("keep and forget the token; only a real token is kept", () => {
  const t = tab();
  keepToken(t, T);
  assert.equal(t.items.get(LIVE_TOKEN_KEY), T);
  keepToken(t, "short");
  assert.equal(t.items.get(LIVE_TOKEN_KEY), T);
  assert.equal(keptToken(t), T);
  forgetToken(t);
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false);
  assert.equal(keptToken(t), null);
  t.items.set(LIVE_TOKEN_KEY, "x");
  assert.equal(keptToken(t), null, "only a real token");
  assert.equal(keptToken(blocked), null);
  assert.equal(keptToken(null), null);
  forgetToken(null);
  keepToken(null, T);
});

test("the join address and the address without its token", () => {
  assert.equal(joinAddress("https://spindlelabs.app/", T), `https://spindlelabs.app/?live#live=${T}`);
  assert.equal(withoutToken(`https://spindlelabs.app/?live#live=${T}`), "https://spindlelabs.app/?live");
  assert.equal(withoutToken(`https://spindlelabs.app/#live=${T}`), "https://spindlelabs.app/?live", "the switch is kept on");
  assert.equal(withoutToken(`https://spindlelabs.app/?all&live#live=${T}`), "https://spindlelabs.app/?all&live");
  assert.equal(withoutToken(`https://spindlelabs.app/?live&all#live=${T}`), "https://spindlelabs.app/?live&all");
  assert.equal(withoutToken("https://spindlelabs.app/?live"), null, "nothing to take out");
  assert.equal(withoutToken("https://spindlelabs.app/?live#design"), null);
});

test("the storage keys and the link's shape are pinned by hand", () => {
  assert.equal(LIVE_TAB_KEY, "spindle.live.on");
  assert.equal(LIVE_TOKEN_KEY, "spindle.live.token");
  assert.equal(joinAddress("https://spindlelabs.app/", T), `https://spindlelabs.app/?live#live=${T}`);
});

test("a remembered token must be exactly a token: anything around it is thrown away", () => {
  for (const bad of [`x${T}`, `${T}x`, T.toUpperCase(), T.slice(2), ""]) {
    const t = tab();
    t.setItem(LIVE_TAB_KEY, "1");
    t.setItem(LIVE_TOKEN_KEY, bad);
    assert.equal(liveSwitch("", "", t).token, null, bad);
    assert.equal(keptToken(t), null, bad);
  }
  const t = tab();
  keepToken(t, `x${T}`);
  keepToken(t, `${T}x`);
  assert.equal(t.items.size, 0, "keepToken refuses a non-token");
});

test("with no tab storage at all a link still works for this page only", () => {
  assert.deepEqual(liveSwitch("?live", `#live=${T}`, null), { on: true, token: T, fresh: true });
  assert.deepEqual(liveSwitch("", "", null), { on: false, token: null, fresh: false });
  assert.equal(keptToken(null), null);
  forgetToken(null);
  keepToken(null, T);
});

test("taking the token out keeps every other query part and adds the switch only once", () => {
  assert.equal(withoutToken(`https://a.app/?all#live=${T}`), "https://a.app/?all&live");
  assert.equal(withoutToken(`https://a.app/?live&x=1#live=${T}`), "https://a.app/?live&x=1");
  assert.equal(withoutToken(`https://a.app/?x=1&live#live=${T}`), "https://a.app/?x=1&live");
  assert.equal(withoutToken(`https://a.app/?live=on#live=${T}`), "https://a.app/?live=on", "a valued switch kept as is");
  assert.equal(withoutToken("https://a.app/?live#design"), null);
});

test("the page reads the switch once per load, from the address and its tab", async () => {
  const items = new Map();
  const g = globalThis;
  const saved = { window: g.window, location: g.location };
  g.window = { sessionStorage: { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v), removeItem: (k) => void items.delete(k) } };
  g.location = { search: "?live", hash: `#live=${T}` };
  try {
    const { pageLiveSwitch } = await import(`../src/live-switch.ts?page=${Date.now()}`);
    const first = pageLiveSwitch();
    assert.equal(first.on, true);
    assert.equal(first.token, T);
    assert.equal(first.fresh, true);
    assert.equal(first.tab, g.window.sessionStorage);
    assert.equal(items.get(LIVE_TOKEN_KEY), T);
    g.location = { search: "", hash: "#design" };
    assert.equal(pageLiveSwitch(), first, "the shell rewriting the fragment does not change the answer");
  } finally {
    g.window = saved.window;
    g.location = saved.location;
  }
});

test("blocked tab storage on the page: on from the address alone", async () => {
  const g = globalThis;
  const saved = { window: g.window, location: g.location };
  g.window = { get sessionStorage() { throw new Error("blocked"); } };
  g.location = { search: "?live", hash: "" };
  try {
    const { pageLiveSwitch } = await import(`../src/live-switch.ts?blocked=${Date.now()}`);
    const r = pageLiveSwitch();
    assert.equal(r.on, true);
    assert.equal(r.tab, null);
  } finally {
    g.window = saved.window;
    g.location = saved.location;
  }
});
