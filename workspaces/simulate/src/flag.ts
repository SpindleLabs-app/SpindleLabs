// Whether the TestLab page shows (step T1): off until Ben says it goes public.
// Opening the app with `?testlab` in its address turns it on for the tab (kept
// in sessionStorage, so it survives reloads); `?testlab=off` turns it off.
// Written after the "#" too (`#simulate?testlab`), it works the same, the part
// before the "#" winning; slashes, spaces and capitals round it are forgiven,
// as Design's `?combine` is. Without it, the workspace is the Simulate placeholder it was.

import { previews } from "@fission/core";

/** sessionStorage's key for the flag. */
export const TESTLAB_KEY = "spindle-testlab";

type FlagStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function switchIn(query: string, want: string): string | null {
  const plain = (s: string) => s.replace(/^[\s/]+|[\s/]+$/g, "").toLowerCase();
  for (const [name, value] of new URLSearchParams(query)) if (plain(name) === want) return plain(value);
  return null;
}

/** A switch `name` from the address and the tab's store under `key`: `?name` (or =on, =1, =true) turns it on and remembers it, `?name=off` (=0, =false) forgets it, anything else is ignored. A store that throws counts as empty. */
function readSwitch(name: string, key: string, search: string, store: FlagStore | null, hash: string): boolean {
  const asked = hash.indexOf("?");
  const value = switchIn(search, name) ?? (asked < 0 ? null : switchIn(hash.slice(asked + 1), name));
  const on = value === null ? null : ["", "on", "1", "true"].includes(value) ? true : ["off", "0", "false"].includes(value) ? false : null;
  try {
    if (on === true) store?.setItem(key, "on");
    if (on === false) store?.removeItem(key);
    if (on !== null) return on;
    return store?.getItem(key) === "on";
  } catch {
    return on ?? false;
  }
}

/** The flag from the address and the tab's store: `?testlab` (or =on, =1, =true) turns it on and remembers it, `?testlab=off` (=0, =false) forgets it, anything else is ignored. A store that throws counts as empty. */
export function readTestLabFlag(search: string, store: FlagStore | null, hash = ""): boolean {
  return readSwitch("testlab", TESTLAB_KEY, search, store, hash);
}

/** sessionStorage's key for the heat switch. */
export const HEAT_KEY = "spindle-testlab-heat";

/** The heat switch (H4c), read as `?testlab` is: `?heat` turns TestLab's heat studies on for the tab, `?heat=off` off. */
export function readHeatFlag(search: string, store: FlagStore | null, hash = ""): boolean {
  return readSwitch("heat", HEAT_KEY, search, store, hash);
}

let flag: boolean | null = null;

/** Whether the TestLab page shows in this tab, read once (off outside a browser unless `setTestLabShown`). */
export function testlabShown(): boolean {
  if (flag === null) {
    let store: FlagStore | null = null;
    try {
      store = globalThis.sessionStorage ?? null;
    } catch {
      store = null;
    }
    // `?all` (@fission/core preview.ts) turns it on too.
    flag = readTestLabFlag(globalThis.location?.search ?? "", store, globalThis.location?.hash ?? "") || previews().all;
  }
  return flag;
}

/** For tests: the flag as if the address had said so (null: read it again next time). */
export function setTestLabShown(on: boolean | null): void {
  flag = on;
}

let heat: boolean | null = null;

/**
 * Whether TestLab offers heat studies in this tab (H4c): with `?heat` or `?all`, off until Ben releases them. Read once (off
 * outside a browser unless `setHeatShown`). Only where the TestLab page shows.
 */
export function heatShown(): boolean {
  if (heat === null) {
    let store: FlagStore | null = null;
    try {
      store = globalThis.sessionStorage ?? null;
    } catch {
      store = null;
    }
    // `?all` (@fission/core preview.ts) turns it on too, as it does the TestLab page.
    heat = readHeatFlag(globalThis.location?.search ?? "", store, globalThis.location?.hash ?? "") || previews().all;
  }
  return heat;
}

/** For tests: the heat switch as if the address had said so (null: read it again next time). */
export function setHeatShown(on: boolean | null): void {
  heat = on;
}
