// Is this error a part of the app's code that couldn't download? (Ben,
// 2026-12-18: opening a .spindle file said "Couldn't open …: Failed to fetch
// dynamically imported module: …/assets/live-BJKi1zXm.js".) The built app
// loads some of its code only when it is first needed (live design, accounts,
// the example models, the demo); every file in assets/ is named by its
// contents, and a deploy removes the last build's, so a page left open across
// a deploy asks for a file the site no longer has (404). Each browser words
// the failure its own way; this module, with no page to need, says which
// errors are that, so chunk-lost.ts can recover and e2e/chunk-lost.test.mjs
// can check the words in plain Node.

/**
 * The browsers' own words for a module script that didn't download or didn't
 * parse as a script, and Vite's for a style sheet loaded with one. Each was
 * read off its browser:
 * - Chromium: "Failed to fetch dynamically imported module: <url>"
 * - Firefox: "error loading dynamically imported module: <url>"
 * - WebKit (Safari): "Importing a module script failed."
 * - WebKit, when a server answers with a page instead: "'text/html' is not a valid JavaScript MIME type."
 * - Vite's preload helper (a chunk's CSS): "Unable to preload CSS for <url>"
 */
export const CHUNK_FAILURES = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /is not a valid javascript mime type/i,
  /unable to preload css/i,
] as const;

/** Whether `e` (anything thrown or rejected, or an event's payload) is a chunk of the app's code that couldn't be loaded. */
export function isChunkLoadError(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : null;
  if (message === null || message === "") return false;
  return CHUNK_FAILURES.some((words) => words.test(message));
}
