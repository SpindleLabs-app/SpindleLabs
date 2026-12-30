// How many SHA-256 answers are still on their way. Web Crypto works them out on another thread, so on a busy machine one
// can take longer than any fixed number of turns: a test that lets things land asks here instead of guessing a time.
let out = 0;
let late = 0;
const digest = crypto.subtle.digest.bind(crypto.subtle);
crypto.subtle.digest = async (...args: Parameters<typeof digest>) => {
  out++;
  try {
    const answer = await digest(...args);
    if (late > 0) await new Promise((r) => setTimeout(r, late));
    return answer;
  } finally {
    out--;
  }
};

/** Every SHA-256 from now on answers this many ms late, as on a busy machine (0 stops it). */
export const slowed = (ms: number) => void (late = ms);

/**
 * Takes `turns` turns in a row with no SHA-256 under way, starting over whenever one is: what each answer starts gets its
 * turns too. One that never answers is said by name after 10 s, rather than holding the run up for ever.
 */
export async function quiet(turns: number, turn: () => Promise<void>) {
  const from = performance.now();
  for (let i = 0; i < turns; i = out > 0 ? 0 : i + 1) {
    if (performance.now() - from > 10_000) throw new Error(`SHA-256 still under way after 10 s (${out} of them)`);
    await turn();
  }
}

/** Lets every answer under way land, over real timer turns (design.test.ts). */
export const settleTimers = () => quiet(12, () => new Promise<void>((r) => setTimeout(r, 1)));
