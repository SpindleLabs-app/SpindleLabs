// The notice about a file or a save (#file-status, a card above the bottom bars; app-notice.ts places it). Two kinds: a passing one reports something that went wrong right
// then (a file refused, an undo that failed) and goes away by itself at the next change to the project, on a new
// project, or after NOTICE_SECONDS; a sticky one carries a warning the person must read (unsaved work, a project that
// didn't open) and stays until Dismiss. Either may offer Reload, for a project a newer SpindleLabs saved: that one has
// no time limit, as there is something to do. Test: e2e/file-notice.test.mjs.

import { NewerFormatError, PackageRefused } from "@fission/core";

export const NOTICE_SECONDS = 20;

export type NoticeClock = { set: (f: () => void, ms: number) => unknown; clear: (id: unknown) => void };

/** What is said of a project (`what`: its file's name in quotes, or "The last project") that a newer SpindleLabs saved. */
export const newerWords = (what: string) => `${what} was saved by a newer SpindleLabs. Reload this page to update, then open it again.`;

/** Whether `e` says the project came from a newer SpindleLabs, so that updating opens it (a stored one's error holds it as its cause). */
export const isNewer = (e: unknown): boolean =>
  e instanceof NewerFormatError || (e instanceof PackageRefused && (e.code === "unknown-major" || e.code === "reader-too-old")) || (e instanceof Error && e.cause !== undefined && isNewer(e.cause));

export function fileNotice(box: { show: (text: string, reload?: boolean) => void; read: () => string }, clock: NoticeClock) {
  let passingText: string | null = null; // the words shown as a passing notice, while they are still showing
  let timer: unknown = null;
  const stop = () => {
    if (timer !== null) clock.clear(timer);
    timer = null;
    passingText = null;
  };
  /** Takes a passing notice away, only if it is still the one showing. */
  const clearPassing = () => {
    if (passingText !== null && box.read() === passingText) box.show("");
    stop();
  };
  return {
    sticky(text: string, reload = false) {
      stop();
      box.show(text, reload);
    },
    passing(text: string, reload = false) {
      stop();
      box.show(text, reload);
      if (text === "") return;
      passingText = text;
      if (reload) return;
      timer = clock.set(clearPassing, NOTICE_SECONDS * 1000);
    },
    /** The project changed (an edit, a new or opened project). */
    changed: clearPassing,
  };
}
