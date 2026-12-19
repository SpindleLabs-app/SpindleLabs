// Shared bits for realtime.test.ts.
import { encodeMessage } from "../src/messages.ts";
import { step } from "./link-script.ts";

export { ME, OTHER, THIRD, S, TOPIC, ScriptCalls } from "./link-script.ts";

export const encodeStep = (seq: number) => encodeMessage(step(seq));
