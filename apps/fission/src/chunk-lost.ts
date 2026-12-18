// A part of the app's code that couldn't download (Ben, 2026-12-18: a tab
// running a build that a deploy had since replaced asked for its live design
// code, gone from the site, and opening a file failed with "Failed to fetch
// dynamically imported module"). chunk-error.ts says which errors are that.
// Vite reports a failed lazy import as the event `vite:preloadError` before
// the import's own caller hears it (left to the caller: preventing it would
// hand the caller nothing instead of the module); a lazy import outside
// Vite's helper still ends as an unhandled rejection. Either way the answer
// is kernel-lost.ts's for a missing kernel file:
// - the site serves a newer build: before the user has touched the page, it
//   reloads into it by itself, once per build per tab (fresh-open.ts, so a
//   browser that keeps handing over the old page never loops); once they
//   have started, the notice says SpindleLabs was updated and offers Reload,
//   which opens the new build with the design (autosave keeps it);
// - the same build (the network): the notice says part of the app couldn't
//   download and offers Reload, after checking the connection.
// The caller still gets its error, so what it was doing says so too; where
// that work needs no lazy code (opening a file waits on live design only to
// ask whether to leave a session first, account.ts), it goes on without it.
import { showNotice } from "./app-notice.ts";
import { isChunkLoadError } from "./chunk-error.ts";
import { liveBuild, reloadedInto, UPDATED } from "./kernel-lost.ts";

export const PART_MISSING = "Part of SpindleLabs couldn't download. Check the connection, then reload; your design is kept.";

type Listens = Pick<EventTarget, "addEventListener">;

/** Listens on `target` (the window) for code that couldn't download, and recovers as above. */
export function watchChunks(target: Listens = window, live: () => Promise<string | null> = liveBuild) {
  let asking = false;
  const lost = async () => {
    if (asking) return; // several chunks failing together: one question to the site, one answer
    asking = true;
    try {
      const build = await live();
      if (reloadedInto(build)) return;
      if (build !== null) showNotice("updated", UPDATED, { label: "Reload", title: "Reload to use the new version; your design is kept", press: () => location.reload() });
      else showNotice("part-missing", PART_MISSING, { label: "Reload", title: "Reload the page; your design is kept", press: () => location.reload() });
    } finally {
      asking = false;
    }
  };
  target.addEventListener("vite:preloadError", (e) => {
    if (isChunkLoadError((e as Event & { payload?: unknown }).payload)) void lost();
  });
  target.addEventListener("unhandledrejection", (e) => {
    if (isChunkLoadError((e as PromiseRejectionEvent).reason)) void lost();
  });
}
