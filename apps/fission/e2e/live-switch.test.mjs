// The ?live switch and the join link's token (src/live-switch.ts): off unless the address has `?live`, this tab had
// it, or ?all; a link's `#live=<64 hex>` turns it on, is kept for the tab as an invite (the sign-in page comes back
// without a fragment) and is taken out of the address; an invite is only joined on a press (security hunt 2026-12-11
// C1/D5); the tab's own session token is rejoined after a reload; anything else in the fragment is not a token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrival, withEarlyLink, forgetInvite, forgetToken, joinAddress, keepInvite, keepToken, keptInvite, keptToken, keptTokenFor, liveTabId, LIVE_TAB_ID_KEY, LIVE_INVITE_KEY, LIVE_TAB_KEY, LIVE_TOKEN_KEY, LIVE_TOKEN_USER_KEY, liveSwitch, tokenIn, withoutToken } from "../src/live-switch.ts";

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
  assert.deepEqual(liveSwitch("", "", tab()), { on: false, token: null, invite: null, fresh: false });
  assert.deepEqual(liveSwitch("?lives", "", tab()), { on: false, token: null, invite: null, fresh: false });
  assert.deepEqual(liveSwitch("?share", `#share=${T}`, tab()), { on: false, token: null, invite: null, fresh: false });
});

test("?live turns it on and is remembered for the tab; ?all turns it on without remembering", () => {
  const t = tab();
  assert.deepEqual(liveSwitch("?live", "", t), { on: true, token: null, invite: null, fresh: false });
  assert.equal(t.items.get(LIVE_TAB_KEY), "1");
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: null, invite: null, fresh: false }, "a reload without it");
  const a = tab();
  assert.deepEqual(liveSwitch("", "", a, true), { on: true, token: null, invite: null, fresh: false });
  assert.equal(a.items.size, 0);
});

test("a join link turns it on and keeps its token as an invite for the tab (never as the session's token), said fresh", () => {
  const t = tab();
  assert.deepEqual(liveSwitch("?live", `#live=${T}`, t), { on: true, token: null, invite: T, fresh: true });
  assert.equal(t.items.get(LIVE_INVITE_KEY), T);
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false, "the address alone never makes this tab a member");
  assert.deepEqual(liveSwitch("", `#live=${T}`, tab()), { on: true, token: null, invite: T, fresh: true }, "the fragment alone is enough");
  // Back from the sign-in page (no query, no fragment): the invite is still waiting, not fresh.
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: null, invite: T, fresh: false });
  // A new link replaces it.
  assert.deepEqual(liveSwitch("", `#live=${U}`, t), { on: true, token: null, invite: U, fresh: true });
  assert.equal(t.items.get(LIVE_INVITE_KEY), U);
});

test("a session this tab joined (Join pressed, or started here) is its token: a reload rejoins it, no invite", () => {
  const t = tab();
  t.items.set(LIVE_TAB_KEY, "1");
  keepToken(t, T);
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: T, invite: null, fresh: false });
  // The link of the session we're in, opened again: nothing to ask.
  assert.deepEqual(liveSwitch("", `#live=${T}`, t), { on: true, token: T, invite: null, fresh: true });
  assert.equal(t.items.has(LIVE_INVITE_KEY), false);
  // Another session's link while this tab remembers one: asked about, the remembered one kept until Join.
  assert.deepEqual(liveSwitch("", `#live=${U}`, t), { on: true, token: T, invite: U, fresh: true });
});

test("keep and forget the invite; only a real token is an invite", () => {
  const t = tab();
  keepInvite(t, T);
  assert.equal(keptInvite(t), T);
  keepInvite(t, "short");
  assert.equal(keptInvite(t), T);
  forgetInvite(t);
  assert.equal(keptInvite(t), null);
  t.items.set(LIVE_INVITE_KEY, "x");
  assert.equal(keptInvite(t), null);
  t.items.set(LIVE_TAB_KEY, "1");
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: null, invite: null, fresh: false }, "a broken invite is ignored");
  assert.equal(keptInvite(blocked), null);
  forgetInvite(blocked);
  keepInvite(blocked, T);
  forgetInvite(null);
});

test("on arrival: an invite is asked about (signed in) or sign-in is offered once (fresh, signed out); only the tab's own session joins by itself", () => {
  // A link just opened, signed in: asked, never joined.
  assert.equal(arrival({ token: null, invite: T, fresh: true }, true), "ask");
  // Signed out: the sign-in dialog once for a fresh link, then nothing until signed in.
  assert.equal(arrival({ token: null, invite: T, fresh: true }, false), "sign-in");
  assert.equal(arrival({ token: null, invite: T, fresh: false }, false), "wait");
  // Back from signing in with the invite waiting: asked.
  assert.equal(arrival({ token: null, invite: T, fresh: false }, true), "ask");
  // A reload in a session this tab joined: rejoined at once.
  assert.equal(arrival({ token: T, invite: null, fresh: false }, true), "join");
  assert.equal(arrival({ token: T, invite: null, fresh: false }, false), "wait");
  // In one session and a link to another: asked first.
  assert.equal(arrival({ token: T, invite: U, fresh: true }, true), "ask");
  assert.equal(arrival({ token: null, invite: null, fresh: false }, true), "wait");
});

test("a remembered token that isn't one is ignored; with the switch off nothing is said about a token", () => {
  const t = tab();
  t.items.set(LIVE_TAB_KEY, "1");
  t.items.set(LIVE_TOKEN_KEY, "nope");
  assert.deepEqual(liveSwitch("", "", t), { on: true, token: null, invite: null, fresh: false });
  const off = tab();
  off.items.set(LIVE_TOKEN_KEY, T);
  assert.deepEqual(liveSwitch("", "", off), { on: false, token: null, invite: null, fresh: false });
});

test("storage blocked: the switch and the token last only as long as the address has them", () => {
  assert.deepEqual(liveSwitch("?live", `#live=${T}`, blocked), { on: true, token: null, invite: T, fresh: true });
  assert.deepEqual(liveSwitch("", "", blocked), { on: false, token: null, invite: null, fresh: false });
  assert.deepEqual(liveSwitch("", "", null, true), { on: true, token: null, invite: null, fresh: false });
  forgetToken(blocked);
  keepToken(blocked, T, "ada");
  assert.equal(keptTokenFor(blocked, "ada"), null);
});

test("keep and forget the token; only a real token is kept", () => {
  const t = tab();
  keepToken(t, T, "ada");
  assert.equal(t.items.get(LIVE_TOKEN_KEY), T);
  keepToken(t, "short", "ada");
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
  keepToken(null, T, "ada");
});

test("LV7 C1: a kept token rejoins by itself only for the account that kept it; another account's is forgotten", () => {
  const t = tab();
  keepToken(t, T, "ada");
  assert.equal(t.items.get(LIVE_TOKEN_USER_KEY), "ada");
  assert.equal(keptTokenFor(t, "ada"), T);
  assert.equal(keptTokenFor(t, null), null, "signed out: nothing to rejoin");
  assert.equal(t.items.get(LIVE_TOKEN_KEY), T, "and still kept for Ada");
  assert.equal(keptTokenFor(t, "sam"), null, "Sam signing in to this tab is never put into Ada's session");
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false, "and the token is forgotten");
  assert.equal(t.items.has(LIVE_TOKEN_USER_KEY), false);
  assert.equal(keptTokenFor(t, "ada"), null);
  // A token kept before this rule (no account written beside it) rejoins nobody.
  t.items.set(LIVE_TOKEN_KEY, T);
  assert.equal(keptTokenFor(t, "ada"), null);
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false);
  keepToken(t, T, "");
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false, "no account, nothing kept");
  assert.equal(keptTokenFor(null, "ada"), null);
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
  assert.deepEqual(liveSwitch("?live", `#live=${T}`, null), { on: true, token: null, invite: T, fresh: true });
  assert.deepEqual(liveSwitch("", "", null), { on: false, token: null, invite: null, fresh: false });
  assert.equal(keptToken(null), null);
  forgetToken(null);
  keepToken(null, T, "ada");
});

test("LV7 C1: a kept token rejoins by itself only for the account that kept it; another account's is forgotten", () => {
  const t = tab();
  keepToken(t, T, "ada");
  assert.equal(t.items.get(LIVE_TOKEN_USER_KEY), "ada");
  assert.equal(keptTokenFor(t, "ada"), T);
  assert.equal(keptTokenFor(t, null), null, "signed out: nothing to rejoin");
  assert.equal(t.items.get(LIVE_TOKEN_KEY), T, "and still kept for Ada");
  assert.equal(keptTokenFor(t, "sam"), null, "Sam signing in to this tab is never put into Ada's session");
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false, "and the token is forgotten");
  assert.equal(t.items.has(LIVE_TOKEN_USER_KEY), false);
  assert.equal(keptTokenFor(t, "ada"), null);
  // A token kept before this rule (no account written beside it) rejoins nobody.
  t.items.set(LIVE_TOKEN_KEY, T);
  assert.equal(keptTokenFor(t, "ada"), null);
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false);
  keepToken(t, T, "");
  assert.equal(t.items.has(LIVE_TOKEN_KEY), false, "no account, nothing kept");
  assert.equal(keptTokenFor(null, "ada"), null);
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
    assert.equal(first.token, null);
    assert.equal(first.invite, T);
    assert.equal(first.fresh, true);
    assert.equal(first.tab, g.window.sessionStorage);
    assert.equal(items.get(LIVE_INVITE_KEY), T);
    assert.equal(items.has(LIVE_TOKEN_KEY), false);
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

// LV2c: a join link opened in this tab (only the fragment changes, no reload) after the page read the switch but before
// live started (live waits for the kernel's release) used to be missed. It is now seen, kept as an invite, taken out of
// the address, and handed to live's start, which asks about it like any other link: never joined without a press.
const page = (search = "?live", hash = "") => {
  const g = globalThis;
  const saved = { window: g.window, location: g.location, history: g.history, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener };
  const items = new Map();
  const heard = new Set();
  const replaced = [];
  g.window = { sessionStorage: { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v), removeItem: (k) => void items.delete(k) } };
  g.location = { search, hash, href: `https://spindlelabs.app/${search}${hash}` };
  g.history = { state: { s: 1 }, replaceState: (state, _t, href) => replaced.push({ state, href }) };
  g.addEventListener = (type, f) => type === "hashchange" && heard.add(f);
  g.removeEventListener = (type, f) => type === "hashchange" && heard.delete(f);
  /** Opens the fragment `h`; `shown` is what the address says by the time a listener runs (the shell may have rewritten it). */
  const open = (h, shown = h) => {
    const href = `https://spindlelabs.app/${search}${h}`;
    g.location = { search, hash: shown, href: `https://spindlelabs.app/${search}${shown}` };
    for (const f of [...heard]) f({ newURL: href });
  };
  const restore = () => Object.assign(g, saved);
  return { items, heard, replaced, open, restore };
};

test("a link opened in this tab before live starts is kept as an invite, out of the address, and handed to live's start once", async () => {
  const p = page();
  try {
    const m = await import(`../src/live-switch.ts?early=${Date.now()}`);
    const s = m.pageLiveSwitch();
    assert.equal(s.invite, null);
    assert.equal(p.heard.size, 1, "the page listens for a link from the moment it reads the switch");
    p.open("#design");
    assert.equal(p.items.has(LIVE_INVITE_KEY), false, "a fragment that isn't a link is ignored");
    assert.equal(p.replaced.length, 0);
    p.open(`#live=${T}`);
    assert.equal(p.items.get(LIVE_INVITE_KEY), T, "kept for the tab (signing in comes back without a fragment)");
    assert.equal(p.items.has(LIVE_TOKEN_KEY), false, "never made the tab's session: only Join does that");
    assert.deepEqual(p.replaced, [{ state: { s: 1 }, href: "https://spindlelabs.app/?live" }], "the token is taken out of the address, history state kept");
    p.open(`#live=${U}`, "#design");
    assert.equal(p.items.get(LIVE_INVITE_KEY), U, "the last link opened is the one asked about, read from the event");
    assert.equal(p.replaced.length, 1, "the shell had already put its own fragment back: nothing to take out");
    p.open("#design");
    assert.equal(p.items.get(LIVE_INVITE_KEY), U, "the shell's own fragment afterwards doesn't forget the link");
    assert.equal(m.takeEarlyLink(), U);
    assert.equal(p.heard.size, 0, "live's start takes over: the early listener is gone, so a later link is asked about once");
    assert.equal(m.takeEarlyLink(), null, "handed over only once");
    p.open(`#live=${T}`);
    assert.equal(p.items.get(LIVE_INVITE_KEY), U, "after the hand-over only live's own listener reads links");
  } finally {
    p.restore();
  }
});

test("a link to the session this tab is already in is no invite, early or not", async () => {
  const p = page();
  p.items.set(LIVE_TAB_KEY, "1");
  p.items.set(LIVE_TOKEN_KEY, T);
  try {
    const m = await import(`../src/live-switch.ts?own=${Date.now()}`);
    assert.equal(m.pageLiveSwitch().token, T);
    p.open(`#live=${T}`);
    assert.equal(p.items.has(LIVE_INVITE_KEY), false);
    assert.equal(p.replaced.length, 1, "still taken out of the address");
    p.open(`#live=${U}`);
    p.open("#design");
    assert.equal(m.takeEarlyLink(), U, "another session's link is an invite; the shell's fragment after it changes nothing");
  } finally {
    p.restore();
  }
});

test("with the switch off the page doesn't listen (a link with ?live loads a new page anyway)", async () => {
  const p = page("", "");
  try {
    const m = await import(`../src/live-switch.ts?off=${Date.now()}`);
    assert.equal(m.pageLiveSwitch().on, false);
    assert.equal(p.heard.size, 0);
    assert.equal(m.takeEarlyLink(), null);
  } finally {
    p.restore();
  }
});

test("blocked storage: an early link is still handed to live's start for this page", async () => {
  const p = page();
  globalThis.window = { get sessionStorage() { throw new Error("blocked"); } };
  try {
    const m = await import(`../src/live-switch.ts?earlyblocked=${Date.now()}`);
    assert.equal(m.pageLiveSwitch().on, true);
    p.open(`#live=${T}`);
    assert.equal(m.takeEarlyLink(), T);
  } finally {
    p.restore();
  }
});

test("live's start asks about an early link exactly as about a link the page opened with", () => {
  const s = { on: true, token: U, invite: null, fresh: false, tab: null };
  assert.equal(withEarlyLink(s, null), s, "no early link: unchanged");
  const w = withEarlyLink(s, T);
  assert.deepEqual(w, { on: true, token: U, invite: T, fresh: true, tab: null });
  assert.equal(arrival(w, true), "ask", "signed in: Join their session?");
  assert.equal(arrival(w, false), "sign-in", "signed out: the sign-in dialog once");
  const opened = { on: true, token: null, invite: U, fresh: true, tab: null };
  assert.deepEqual(withEarlyLink(opened, T), { on: true, token: null, invite: T, fresh: true, tab: null }, "the later link wins");
});

test("the tab's id: made once, kept for the tab (a reload is the same tab), a fresh one for another tab or blocked storage", () => {
  const store = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  const ids = ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"];
  let n = 0;
  const make = () => ids[n++];
  const tab = store();
  assert.equal(liveTabId(tab, make), ids[0]);
  assert.equal(tab.m.get(LIVE_TAB_ID_KEY), ids[0]);
  assert.equal(liveTabId(tab, make), ids[0], "a reload: the same id, none made");
  assert.equal(n, 1);
  assert.equal(liveTabId(store(), make), ids[1], "another tab");
  // Something else in the key (not a random UUID): replaced.
  const odd = store();
  odd.setItem(LIVE_TAB_ID_KEY, "not-an-id");
  assert.equal(liveTabId(odd, make), ids[2]);
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() {} };
  n = 0;
  assert.equal(liveTabId(blocked, make), ids[0], "storage blocked: an id for this page");
  assert.equal(liveTabId(null, make), ids[1]);
});
