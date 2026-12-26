// Quiet frames while Design rebuilds for TestLab (2026-12-12, after the restart-rebuild fix): TestLab borrows the body
// from Design built now (facesOf, withBody), a rebuild of every item up to it on a body store of its own; each of its
// kernel calls waited behind a frame of the shown design (drone demo step 12: ~8 s of ~200 calls in software drawing).
// The view is quiet (viewport quiet-frames.ts: frames only when something moves, or 4 a second) while the owner
// rebuilds, and loud again before the body is handed to `use` (the test itself), however it ends.
import type { RepresentationRegistry } from "@fission/core";

/**
 * `registry` with facesOf and withBody telling `quiet` (the view's setQuiet) when a rebuild starts and when none is
 * left: true when the first starts, false when the last is answered or handed over. Everything else is the registry's.
 */
export function quietLends(registry: RepresentationRegistry, quiet: (on: boolean) => void): RepresentationRegistry {
  let rebuilding = 0;
  const start = () => {
    if (rebuilding++ === 0) quiet(true);
  };
  const end = () => {
    if (--rebuilding === 0) quiet(false);
  };
  const lends = Object.create(registry) as RepresentationRegistry;
  lends.facesOf = async (...a: Parameters<RepresentationRegistry["facesOf"]>) => {
    start();
    try {
      return await registry.facesOf(...a);
    } finally {
      end();
    }
  };
  lends.bodiesDrawn = async (...a: Parameters<RepresentationRegistry["bodiesDrawn"]>) => {
    start();
    try {
      return await registry.bodiesDrawn(...a);
    } finally {
      end();
    }
  };
  lends.withBody = async <T>(...[workspace, project, body, refs, use]: Parameters<RepresentationRegistry["withBody"]>) => {
    let ended = false;
    const once = () => {
      if (!ended) (ended = true), end();
    };
    start();
    try {
      return (await registry.withBody(workspace, project, body, refs, (lent) => (once(), use(lent)))) as T;
    } finally {
      once();
    }
  };
  return lends;
}
