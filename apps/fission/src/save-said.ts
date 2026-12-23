// What a screen reader hears of the save mark (bug-reports #52): it said "Saving…" and "Saved" after every single change,
// over whatever else was being read. Now only what matters is said: work that is not saved, once for each reason, and that
// it is saved again after that. The mark itself still shows every state.
import type { AutosaveStatus } from "@fission/storage";

/** Takes each state the mark shows and says what is worth hearing. */
export function saveSaid(say: (words: string) => void): (s: AutosaveStatus) => void {
  /** The reason last said, until the work is saved. */
  let told: string | null = null;
  return (s) => {
    if (s.state === "error" && s.message !== told) {
      told = s.message;
      say(`Not saved: ${s.message}`);
    } else if (s.state === "saved" && told !== null) {
      told = null;
      say("Saved");
    }
  };
}
