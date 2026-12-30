// @fission/storage: local-first project storage.
//
// Projects kept in this browser (store.ts, over the KeyValue in
// key-value.ts; IndexedDB in the browser through indexeddb.ts), and
// autosave on top of them (autosave.ts), with the journal that keeps
// changes when the page goes before they are stored (unsaved.ts), and the
// guard that reopens the last project only when it opened fine last time
// (reopen.ts), and the request that the browser keep the store (persist.ts).

import type { DataReader } from "@fission/core";
import { indexedDbKeyValue } from "./indexeddb.ts";
import { projectStore } from "./store.ts";
import { versionedStore, type VersionedStore } from "./versions.ts";

export { indexedDbKeyValue } from "./indexeddb.ts";
export { PICTURE_LIMIT, projectPictures, type ProjectPictures } from "./pictures.ts";
export { memoryKeyValue, type KeyValue } from "./key-value.ts";
export { startAutosave, LONGEST_MS, QUIET_MS, RETRY_MS, STORAGE_ANSWER_MS, STORAGE_NOT_ANSWERING, wontOpenAgain, type Autosave, type AutosaveOptions, type AutosaveStatus, type Timers } from "./autosave.ts";
export { ProjectChangedError, projectStore, storedCopy, storedCopyOf, STORED_COPY_BATCH, type ProjectStore, type ProjectSummary } from "./store.ts";
export { keepStorage, type PersistentStorage } from "./persist.ts";
export { ASIDE_PREFIX, asideKey, keptCopyName, journalEntry, heldProjects, keptEntry, NEWER_PREFIX, UNREADABLE_PREFIX, putAsideOthers, readJournalEntry, recoverUnsaved, unsavedKey, UNSAVED_PREFIX, type JournalStorage } from "./unsaved.ts";
export { ASK_MS, OPENING_KEY, reopenGuard, SETTLED_MS, type MarkStorage, type OpeningChannel, type ReopenGuard } from "./reopen.ts";

/** The store for this browser, kept in IndexedDB. `readers` are the workspace plugins; `lost` hears the browser closing the database under the page (site data cleared). */
export function localStore(readers: readonly DataReader[], lost: () => void = () => {}): VersionedStore {
  const kv = indexedDbKeyValue(undefined, undefined, lost);
  return versionedStore(projectStore(kv, readers), kv, readers);
}
export { bringForward, forget, listWithHeld, MAX_PROJECT_NAME, openAsStored, rename } from "./projects.ts";
export { alignSteps, extendSteps, decodeSteps, encodeSteps, stepsStore, STEPS_CHAR_LIMIT, STEPS_FORMAT, STEPS_PROJECTS, type StepsStore } from "./undo-steps.ts";
export { storageFull, versionedStore, VERSION_GAP_MS, VERSION_LIMIT, type VersionedStore } from "./versions.ts";
