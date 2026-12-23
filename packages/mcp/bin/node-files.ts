// The real file system for the tools (Node only; the entry bin/main.ts passes it to the session).
// Writes never go through a link: the name's ending is what the tools check, so the file written
// must be the one with that name. A new file is made only where nothing is (a link that points
// nowhere counts as something), in one step, so nothing can be put there between check and write.

import { randomUUID } from "node:crypto";
import { accessSync, closeSync, constants, fchmodSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
import type { Files } from "../src/session.ts";

function linkOrNothing(path: string): "link" | "other" | "nothing" {
  try {
    return lstatSync(path).isSymbolicLink() ? "link" : "other";
  } catch {
    return "nothing";
  }
}

export const nodeFiles: Files = {
  exists: (p) => linkOrNothing(p) !== "nothing",
  size: (p) => statSync(p).size,
  read: (p) => {
    if (!statSync(p).isFile()) throw new Error("it is not a file");
    return new Uint8Array(readFileSync(p));
  },
  write: (p, bytes, overwrite) => writeWhole(p, bytes, overwrite),
};

/**
 * Writes the whole of `bytes` at `p`, or leaves what was there (lost-work hunt 2026-12-22, M6-3: written in place, a save
 * on a full disk cut the old file short). A file already there is replaced by one written whole beside it, which then
 * takes its name in one step and its permissions with it; a new file that can't be finished is taken away again.
 * `put` writes one piece and says how much of it went (tests pass a full disk).
 */
export function writeWhole(p: string, bytes: Uint8Array, overwrite: boolean, put = (write: (part: Uint8Array) => number, part: Uint8Array) => write(part)): void {
  if (linkOrNothing(p) === "link") throw new Error("it is a link to another file, and links are never written through");
  let mode: number | undefined;
  if (overwrite && linkOrNothing(p) !== "nothing") {
    if (!statSync(p).isFile()) throw new Error("it is not a file");
    accessSync(p, constants.W_OK); // taking a name over needs no leave of the file itself, so it is asked for here
    mode = statSync(p).mode & 0o777;
  }
  const to = mode === undefined ? p : join(dirname(p), `.${basename(p).slice(0, 80)}.${randomUUID()}.tmp`);
  // O_NOFOLLOW refuses a link put there since the look above; O_EXCL makes "not there" and "made" one step.
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
  let fd: number;
  try {
    fd = openSync(to, flags, 0o666);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "EEXIST") throw new Error("it is already there");
    if (code === "ELOOP") throw new Error("it is a link to another file, and links are never written through");
    throw e;
  }
  try {
    try {
      let done = 0;
      while (done < bytes.length) done += put((part) => writeSync(fd, part), bytes.subarray(done));
      if (mode !== undefined) fchmodSync(fd, mode);
      fsyncSync(fd); // on the disk before it takes the old file's name
    } finally {
      closeSync(fd);
    }
    if (to !== p) renameSync(to, p);
  } catch (e) {
    rmSync(to, { force: true });
    throw e;
  }
}

/**
 * Where `path` really is: links followed in every part that exists (the
 * file itself too, so a link leading out of a folder is outside it), the
 * parts not made yet kept as written.
 */
function realPlace(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(realPlace(up), basename(path));
  }
}

/** The real file system, fenced: `allowed` is true only for a path really inside one of `folders`. */
export function nodeFilesIn(folders: string[]): Files {
  const roots = folders.map((f) => realPlace(f));
  return {
    ...nodeFiles,
    allowed: (p) => {
      const real = realPlace(p);
      return roots.some((root) => real.startsWith(root.endsWith(sep) ? root : root + sep));
    },
  };
}

/** The folders named on the command line (`--folder <folder>`, any number), or what is wrong with it. */
export function foldersFrom(args: string[]): { folders: string[]; problem?: undefined } | { problem: string } {
  const folders: string[] = [];
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] !== "--folder") return { problem: `unknown argument ${args[i]}: the only one is --folder <folder>` };
    const folder = args[i + 1];
    if (folder === undefined) return { problem: "--folder needs a folder after it" };
    if (!isAbsolute(folder)) return { problem: `give --folder an absolute path, not ${folder}` };
    let isFolder = false;
    try {
      isFolder = statSync(folder).isDirectory();
    } catch {
      // not there
    }
    if (!isFolder) return { problem: `${folder} is not a folder` };
    folders.push(folder);
  }
  return { folders };
}
