// A file of the repository outside this workspace (the guide's chapters in
// packages/viewport), found by walking up from here rather than by a fixed
// "../../../": mutation testing (the testlab target) runs these tests from a
// copy of the workspace in workspaces/simulate/.stryker-tmp/sandbox-*/, where
// a fixed path points inside the copy, the file isn't there, and the whole
// run stops before its first mutant (bug-reports#25). Same as
// packages/account/test/repo-file.ts.
import { existsSync } from "node:fs";

export function repoFile(path: string): URL {
  for (let dir = new URL("./", import.meta.url); ; dir = new URL("../", dir)) {
    const url = new URL(path, dir);
    if (existsSync(url)) return url;
    if (dir.pathname === "/") throw new Error(`${path} isn't in any folder above ${import.meta.url}`);
  }
}
