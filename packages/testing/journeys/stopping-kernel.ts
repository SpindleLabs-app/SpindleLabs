// A kernel client as the app has it, over a stand-in worker on the real kernel that can be told to stop in the middle of a
// call, as a browser's does when the memory runs out: the call's reply says it stopped (`stopped`), or with `crash` the
// worker is gone with an error. Its bodies go with it. Not a journey itself.
import { KernelClient, type KernelError, type KernelRequest } from "@fission/core";
import { nodeKernel } from "../src/node-kernel.ts";

const real = nodeKernel();

export interface Stops {
  /** Whether the kernel stops in this call, the `started`th kernel's. */
  at: (call: KernelRequest, started: number) => boolean;
  crash: boolean;
  /** The kernels started so far. */
  started: number;
  /** The calls sent, by name, to every one of them. */
  calls: string[];
}

export function stoppingKernel(at: Stops["at"], crash = false): { kernel: KernelClient; stops: Stops } {
  const stops: Stops = { at, crash, started: 0, calls: [] };
  class NodeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    live = new Set<number>();
    gone = false;
    constructor() {
      stops.started++;
      this.say({ ready: true, unitMs: 1 });
    }
    say(data: unknown) {
      setImmediate(() => !this.gone && this.onmessage?.({ data }));
    }
    free(bodies: Iterable<number>) {
      for (const b of bodies) real.call("body_free", b).catch(() => {});
    }
    terminate() {
      if (!this.gone) this.free(this.live);
      this.gone = true;
    }
    /** One call after another, as a worker runs them: a call behind the one it stops in is never answered. */
    turn: Promise<void> = Promise.resolve();
    postMessage(r: KernelRequest) {
      this.turn = this.turn.then(() => this.run(r));
    }
    async run(r: KernelRequest) {
      if (this.gone) return;
      stops.calls.push(r.op);
      if (stops.at(r, stops.started)) {
        const [say, gone] = [this.onmessage, this.onerror];
        await new Promise((done) => setImmediate(done));
        if (this.gone) return;
        if (stops.crash) gone?.({ preventDefault() {}, message: "planted" });
        else say?.({ data: { id: r.id, ok: false, stopped: true, error: { kind: "internal", inputs: [], message: "unreachable" } } });
        return void (this.turn = new Promise(() => {}));
      }
      try {
        const value = await (real.call as (op: string, ...args: unknown[]) => Promise<unknown>)(r.op, ...(structuredClone(r.args) as unknown[]));
        const made = r.op === "body_build" || r.op === "body_move" ? [value as number] : r.op === "body_boolean" || r.op === "body_shell" ? (value as { bodies: number[] }).bodies : r.op === "body_chamfer" ? [(value as { body: number }).body] : [];
        if (this.gone) return this.free(made);
        for (const b of made) this.live.add(b);
        if (r.op === "body_free") this.live.delete((r.args as unknown[])[0] as number);
        this.say({ id: r.id, ok: true, value });
      } catch (e) {
        const { kind, inputs, touches, thin, message } = e as KernelError;
        this.say({ id: r.id, ok: false, error: { kind, inputs, touches, thin, message } });
      }
    }
  }
  (globalThis as { Worker?: unknown }).Worker = NodeWorker; // it stays: each restart makes the next one
  return { kernel: new KernelClient(), stops };
}
