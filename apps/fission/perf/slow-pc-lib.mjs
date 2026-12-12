// The slow-PC benchmark's pure parts (perf/slow-pc-bench.mjs), kept apart so they are tested by hand-worked cases
// (perf/slow-pc-lib.test.mjs): reading a thread's CPU time from /proc, which part of the browser it counts towards,
// and which moments were spent waiting.

/** The browser parts CPU time is split into (see slow-pc-bench.mjs for what each means). */
export const PARTS = ["kernel", "page", "page helpers", "screen", "browser"];
/** USER_HZ: /proc counts CPU time in hundredths of a second on Linux. */
export const HZ = 100;
/** A 250 ms sample is "waiting" when kernel, page and screen used under this many ticks between them (8% of a core). */
export const WAITING_TICKS = 2;

/**
 * A Chromium process's kind from its /proc/<pid>/cmdline: "renderer", "gpu-process", "utility"… or "browser" for the
 * first process. Chromium rewrites a child's command line with spaces between its words, not NULs, so both split it.
 */
export function processKind(cmdline) {
  const t = cmdline.split(/[\0 ]/).find((a) => a.startsWith("--type="));
  return t ? t.slice("--type=".length) : "browser";
}

/**
 * A thread's name and CPU ticks (user + system) from /proc/<pid>/task/<tid>/stat. The name sits in brackets and may
 * itself hold spaces or brackets, so the fields are read after the LAST ")": state is the first, utime the 12th and
 * stime the 13th after it (fields 14 and 15 of proc(5)).
 */
export function parseStat(stat) {
  const close = stat.lastIndexOf(")");
  const name = stat.slice(stat.indexOf("(") + 1, close);
  const f = stat.slice(close + 2).split(" ");
  return { name, ticks: Number(f[11]) + Number(f[12]) };
}

/** The part a thread's CPU counts towards. */
export function partOf(kind, name, isMainThread) {
  if (kind === "renderer") {
    // Kernel workers (and any helper kernel) are Web Workers: "DedicatedWorker thread", cut to 15 letters by Linux.
    if (name.startsWith("DedicatedWorker")) return "kernel";
    // The renderer's main thread is the process's first thread; Linux names it after the program ("chrome").
    if (isMainThread || name === "CrRendererMain") return "page";
    return "page helpers";
  }
  if (kind === "gpu-process") return "screen";
  return "browser";
}

/** CPU ticks by part used since `start` (both Maps of key -> { part, ticks }); a thread born since counts from 0. */
export function ticksSince(start, now) {
  const by = Object.fromEntries(PARTS.map((p) => [p, 0]));
  for (const [key, th] of now) by[th.part] += Math.max(0, th.ticks - (start.get(key)?.ticks ?? 0));
  return by;
}

/** Seconds spent waiting: 250 ms samples (each a delta of ticks by part) in which the app's threads hardly ran. */
export function waitingSeconds(samples, sampleS = 0.25) {
  const app = (d) => d.kernel + d.page + d["page helpers"] + d.screen;
  return samples.filter((d) => app(d) < WAITING_TICKS).length * sampleS;
}
