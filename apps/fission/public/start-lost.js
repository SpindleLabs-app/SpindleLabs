// Runs before the app's own code (a classic script in <head>, like theme-init.js): when that code can't start, the
// loading shapes give way to words and a Reload button instead of shimmering for good. Nothing inside the app can say
// this, since none of it is there. Two causes:
// - one of the app's start files didn't download: its <script type="module"> gets an "error" event (it doesn't
//   bubble, so it is caught on its way down);
// - this browser can't read the app's code (an old Safari): the window hears a SyntaxError.
// Later parts that don't download are chunk-lost.ts's, a kernel file kernel-lost.ts's. Tests: e2e/start-lost.test.mjs
// (the rules), e2e/start-lost.mjs (a browser).
(function () {
  var LOST = ["SpindleLabs couldn't finish loading.", "Check the connection, then reload. Projects kept in this browser are still here."];
  var OLD = ["This browser is too old to open SpindleLabs.", "Update it, or use a current Chrome, Edge, Firefox or Safari. Projects kept in this browser are still here."];
  var said = false;
  function say(words) {
    if (said) return;
    var at = document.getElementById("app-skeleton");
    if (!at) {
      // The file failed before the page was read this far: once it is.
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { say(words); });
      return; // gone: the app has started
    }
    said = true;
    at.textContent = "";
    for (var i = 0; i < words.length; i++) {
      var p = document.createElement("p");
      p.textContent = words[i];
      at.appendChild(p);
    }
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = "Reload";
    button.addEventListener("click", function () { window.location.reload(); });
    at.appendChild(button);
    at.className += " start-lost";
    at.setAttribute("role", "alert");
    at.removeAttribute("aria-label");
  }
  window.addEventListener("error", function (e) {
    var from = e.target;
    if (from && from.tagName === "SCRIPT") {
      if (from.type === "module") say(LOST);
      return;
    }
    // "…doesn't provide an export named…" is a SyntaxError too, but means files of two builds: a reload mends it.
    if (/SyntaxError/.test(e.message || "") && /\/assets\/[^/]+\.js/.test(e.filename || "")) say(/export/i.test(e.message) ? LOST : OLD);
  }, true);
})();
