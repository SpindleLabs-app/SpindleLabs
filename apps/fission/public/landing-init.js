// The landing page's gate and links (Ben, 2026-12-10: "the goal is just to get them to do something"). A classic
// script in <head>, like theme-init.js, so it runs before the first paint and before the app's bundle has loaded:
// index.html holds the page itself (#landing, readable with no script and by search engines), styles/landing.css
// draws it, src/landing.ts (in the app's bundle) finishes the robot arm pick once the app is there.
//
// Gate: the page shows only on a plain first visit: the address has no ?… and no #… (every link and switch, ?demo,
// ?all, #design…, opens the app as before), the app isn't opened from its installed icon or inside a frame (src/frame-guard.ts's refusal shows there), and this browser has never
// picked anything here (LANDED in localStorage; a SpindleLabs key the app wrote counts too). ?welcome shows it on
// purpose. With storage turned off: the app, since a page that can't remember would come back on every visit.
//
// Links: every [data-landing] link is one pick. "start": the page goes and the app is there (it kept loading
// behind). "tour": the link itself (./?demo). "example": the page says the robot arm is opening and stays until
// src/landing.ts has opened and drawn it as its own project, then goes.
// A pick is remembered and counted: window "spindle-count" events (the counting thread's counts.ts) and, for a
// counter that starts later, the same names in `spindleLanding.counted`. While the page shows, no key reaches the
// app's shortcuts behind it (the page's own links still work by keyboard, since their default actions run).
(function () {
  var LANDED = "spindle-landed";
  var PICKS = { start: "landing-start", tour: "landing-tour", example: "landing-example" };
  /** How long the robot arm's opening card waits for the app to take the pick before the page goes anyway. */
  var OPENING_GIVE_UP_MS = 45000;
  var root = document.documentElement;

  function landingWanted(search, hash, keys, standalone) {
    if (search === "?welcome") return true;
    if (search !== "" || hash !== "" || standalone || keys === null) return false;
    for (var i = 0; i < keys.length; i++) if (keys[i] === LANDED || /^spindle/.test(keys[i])) return false;
    return true;
  }

  var store = null;
  var keys = null;
  try {
    store = window.localStorage;
    keys = [];
    for (var i = 0; i < store.length; i++) keys.push(store.key(i));
  } catch (e) {
    store = null;
    keys = null;
  }
  var standalone = false;
  try {
    standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  } catch (e) {
    // No matchMedia: a browser tab.
  }
  var framed = true;
  try {
    framed = window.top !== window.self;
  } catch (e) {
    // Another site's frame: framed (src/frame-guard.ts refuses it).
  }

  var fresh = keys !== null;
  if (keys) for (var k = 0; k < keys.length; k++) if (/^spindle/.test(keys[k])) fresh = false;

  var landing = {
    LANDED: LANDED,
    /** No SpindleLabs key here when the page loaded: a browser that has never been here (the Start here path offers itself, workspaces/design start-path.ts). */
    fresh: fresh,
    PICKS: PICKS,
    wanted: landingWanted,
    /** Every count sent, in order, for a counter that starts after the page did. */
    counted: [],
    /** The pick that still needs the app ("example"), taken by src/landing.ts. */
    pending: null,
    /** Set by src/landing.ts once it has started on the pending pick. */
    taken: false,
    /** The pick made on this page ("start", "tour", "example"), kept after src/landing.ts takes `pending`: Design's Start
     * here path reads it once the page has gone (workspaces/design start-path.ts), when `pending` may be taken already. */
    picked: null,
    on: function () {
      return root.classList.contains("landing");
    },
    close: function () {
      if (!root.classList.contains("landing")) return;
      root.classList.remove("landing");
      root.classList.remove("landing-opening");
      var active = document.activeElement;
      if (active && active.closest && active.closest("#landing")) active.blur();
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new CustomEvent("spindle-landing-closed", { detail: landing.pending }));
    },
    /**
     * The robot arm picked: the page stays up, saying the arm is opening (#landing-opening), with its picks shut off,
     * until src/landing.ts has drawn it and closes the page. If the app never takes the pick (its bundle failed to
     * load), the page goes after OPENING_GIVE_UP_MS so it never ends on a card that waits for nothing.
     */
    opening: function () {
      root.classList.add("landing-opening");
      var page = document.getElementById ? document.getElementById("landing") : null;
      if (page) page.setAttribute("aria-busy", "true");
      var card = document.getElementById ? document.getElementById("landing-opening") : null;
      if (card) {
        card.hidden = false;
        if (card.focus) card.focus();
      }
      window.dispatchEvent(new CustomEvent("spindle-landing-opening", { detail: landing.pending }));
      setTimeout(function () {
        if (!landing.taken) landing.close();
      }, OPENING_GIVE_UP_MS);
    },
  };
  window.spindleLanding = landing;

  function count(what) {
    landing.counted.push(what);
    try {
      window.dispatchEvent(new CustomEvent("spindle-count", { detail: what }));
    } catch (e) {
      // A listener's mistake never stops the pick.
    }
  }

  if (framed || !landingWanted(window.location.search, window.location.hash, keys, standalone)) return;
  root.classList.add("landing");
  count("landing-shown");

  window.addEventListener(
    "keydown",
    function (e) {
      // The guide, opened over the page (a data-guide link, src/guide-button.ts), keeps its own keys.
      var inDialog = e.target && e.target.closest ? e.target.closest("dialog[open]") : null;
      if (landing.on() && !inDialog) e.stopImmediatePropagation();
    },
    true,
  );
  document.addEventListener(
    "click",
    function (e) {
      if (!landing.on() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var link = e.target && e.target.closest ? e.target.closest("#landing a[data-landing]") : null;
      var pick = link ? link.getAttribute("data-landing") : null;
      if (!pick || !Object.prototype.hasOwnProperty.call(PICKS, pick)) return;
      if (root.classList.contains("landing-opening")) {
        e.preventDefault(); // the arm already opening: one pick only
        return;
      }
      try {
        if (store) store.setItem(LANDED, new Date().toISOString().slice(0, 10));
      } catch (err) {
        // Full or refused: the pick still goes ahead.
      }
      count(PICKS[pick]);
      landing.picked = pick;
      if (pick === "tour") return; // the link: ./?demo
      e.preventDefault();
      if (pick === "example") {
        landing.pending = "example";
        landing.opening();
        return;
      }
      landing.close();
    },
    true,
  );
})();
