// The ?live switch and the join link's token (src/live-switch.ts): off unless the address has `?live`, this tab had
// it, or ?all; a link's `#live=<64 hex>` turns it on, is kept for the tab (the sign-in page comes back without a
// fragment) and is taken out of the address; a remembered token is used after a reload; anything else in the fragment
// is not a token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetToken, joinAddress, keepToken, LIVE_TAB_KEY, LIVE_TOKEN_KEY, liveSwitch, tokenIn, withoutToken } from "../src/live-switch.ts";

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
  forgetToken(t);
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false);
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
