// A whole live session in node: one pen holder making seeded random edits, a server keeping every step, and one to
// three viewers on a FakeNetwork that loses, repeats, delays and drops. Each viewer runs the real state machine
// (viewer.ts) and carries out its actions on a real project, so the test checks the end result byte for byte against
// the holder (the model: the holder's text after each step).
import { projectToJson, type Project } from "@fission/core";
import { applyOps, diffProject, ApplyError, type Json } from "../src/diff.ts";
import { sha256 } from "../src/hash.ts";
import { encodeMessage, type LiveMessage } from "../src/messages.ts";
import { toChunks } from "../src/chunks.ts";
import { FakeNetwork, type FakeTransport } from "../src/transport.ts";
import { viewerFrom, viewerJoin, viewerStep, viewerStatus, type ViewerEvent, type ViewerState } from "../src/viewer.ts";
import { clone, randomEdit, randomProject, type Rand } from "./random-project.ts";

const SESSION = "0f0e0d0c-0b0a-4908-8706-050403020100";
const AUTHOR = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const text = (x: Json) => projectToJson(x as unknown as Project);

export interface SimOptions {
  seed: number;
  steps: number;
  viewers: number;
  loss: number;
  duplicate: number;
  maxDelayMs: number;
  /** Chance a viewer's own apply goes wrong (a bug or a damaged tab): must be caught by the result hash. */
  corrupt: number;
  /** Chance a step is too big for one message and goes as chunks. */
  big: number;
  /** Chance per 10 ms that a viewer drops off the network for a while. */
  dropChance: number;
}

export interface SimReport {
  converged: boolean;
  why: string;
  fullSyncs: number;
  catchUps: number;
  bigSteps: number;
  corrupted: number;
  refused: number;
  endMs: number;
}

interface Viewer {
  name: string;
  t: FakeTransport;
  state: ViewerState | null;
  inbox: ViewerEvent[];
  doc: Json;
  docText: string;
  joinAtStep: number;
}

export async function runSession(o: SimOptions, rand: Rand): Promise<SimReport> {
  const net = new FakeNetwork(o.seed, { loss: o.loss, duplicate: o.duplicate, minDelayMs: 1, maxDelayMs: o.maxDelayMs });
  const holderT = net.connect("holder");
  net.connect("server");
  let proj = randomProject(rand);
  const texts = [text(proj)];
  const hashes = [await sha256(texts[0])];
  const log = new Map<number, LiveMessage[]>();
  const report: SimReport = { converged: false, why: "", fullSyncs: 0, catchUps: 0, bigSteps: 0, corrupted: 0, refused: 0, endMs: 0 };

  const viewers: Viewer[] = [];
  for (let i = 0; i < o.viewers; i++) {
    const name = `v${i}`;
    const v: Viewer = { name, t: net.connect(name), state: null, inbox: [], doc: null, docText: "", joinAtStep: i === 0 ? 0 : Math.floor(rand() * o.steps * 0.7) };
    v.t.on((m) => {
      if (!v.state) return; // not joined yet
      if (m.type === "step") v.inbox.push({ kind: "step", step: m });
      else if (m.type === "chunk") v.inbox.push({ kind: "chunk", chunk: m });
    });
    viewers.push(v);
  }

  const join = (v: Viewer) => {
    if (v.joinAtStep === 0 && texts.length === 1) {
      v.state = viewerFrom(0, hashes[0]);
      v.doc = JSON.parse(texts[0]);
      v.docText = texts[0];
    } else {
      const j = viewerJoin();
      v.state = j.state;
      v.doc = null;
      v.docText = "";
      for (const a of j.actions) if (a.kind === "ask-full-sync") askFull(v);
    }
  };

  const sendWhole = () => {
    const seq = texts.length - 1;
    for (const c of toChunks(SESSION, seq, texts[seq], hashes[seq])) holderT.send(c);
  };
  const askFull = (v: Viewer) => {
    report.fullSyncs++;
    net.carry(v.name, "holder", sendWhole);
  };

  /** Checks the viewer against the model: settled, its text is the holder's text after the step it says it has. */
  const check = (v: Viewer) => {
    const s = v.state!;
    if (s.wantSync || s.applying || s.assembly?.loading) return;
    if (v.docText !== texts[s.haveSeq]) throw new Error(`${v.name} says it has step ${s.haveSeq} but its text differs`);
    if (s.haveHash !== hashes[s.haveSeq]) throw new Error(`${v.name}'s hash for step ${s.haveSeq} is wrong`);
  };

  const drain = async (v: Viewer) => {
    while (v.state && v.inbox.length > 0) {
      const e = v.inbox.shift()!;
      const r = viewerStep(v.state, e);
      v.state = r.state;
      for (const a of r.actions) {
        if (a.kind === "apply") {
          let hash: string | null;
          try {
            const next = applyOps(clone(v.doc), a.step.diff);
            let t = text(next);
            if (rand() < o.corrupt) {
              t = t.replace(/\d/, "7");
              report.corrupted++;
            }
            v.doc = JSON.parse(t);
            v.docText = t;
            hash = await sha256(t);
          } catch (err) {
            if (!(err instanceof ApplyError)) throw err;
            hash = null;
          }
          v.inbox.unshift({ kind: "applied", seq: a.step.seq, hash });
        } else if (a.kind === "load") {
          v.doc = JSON.parse(a.text);
          v.docText = a.text;
          v.inbox.unshift({ kind: "loaded", seq: a.seq, hash: await sha256(a.text) });
        } else if (a.kind === "ask-since") {
          report.catchUps++;
          const after = a.after;
          net.carry(v.name, "server", () => {
            const messages: LiveMessage[] = [];
            for (let n = after + 1; log.has(n); n++) messages.push(...log.get(n)!);
            net.carry("server", v.name, () => v.inbox.push({ kind: "catch-up-reply", after, messages }));
          });
        } else askFull(v);
      }
      check(v);
    }
  };

  const makeStep = async () => {
    const seq = texts.length;
    let next: Json;
    if (rand() < o.big) {
      next = clone(proj);
      (next as { [k: string]: Json }).blob = "x".repeat(210 * 1024);
    } else {
      next = randomEdit(rand, proj, 3);
      if (rand() < 0.5) delete (next as { [k: string]: Json }).blob;
    }
    const t = text(next);
    const hash = await sha256(t);
    const diff = diffProject(JSON.parse(texts[seq - 1]), JSON.parse(t));
    const step: LiveMessage = { type: "step", session: SESSION, seq, author: AUTHOR, turn: 1, label: `Edit ${seq}`, base: hashes[seq - 1], result: hash, diff, fp: hash, kernel: "k1", at: net.now() };
    let msgs: LiveMessage[];
    try {
      encodeMessage(step);
      msgs = [step];
    } catch {
      msgs = toChunks(SESSION, seq, t, hash);
      report.bigSteps++;
    }
    proj = next;
    texts.push(t);
    hashes.push(hash);
    log.set(seq, msgs); // the server keeps it (live_step answered the holder)
    for (const m of msgs) holderT.send(m);
  };

  let nextStepAt = 0;
  let nextTimeout = 700;
  let nextHead = 2000;
  const deadline = 600_000;
  while (net.now() < deadline) {
    const now = net.now();
    for (const v of viewers) if (!v.state && texts.length - 1 >= v.joinAtStep) join(v);
    if (texts.length - 1 < o.steps && now >= nextStepAt) {
      await makeStep();
      nextStepAt = now + 10 + Math.floor(rand() * 290);
      if (texts.length - 1 === o.steps) net.heal();
    }
    if (now >= nextTimeout) {
      for (const v of viewers) if (v.state) v.inbox.push({ kind: "gap-timeout" });
      nextTimeout = now + 700;
    }
    if (now >= nextHead) {
      for (const v of viewers) {
        const seq = texts.length - 1;
        net.carry("holder", v.name, () => v.inbox.push({ kind: "head", seq }));
      }
      nextHead = now + 2000;
    }
    if (texts.length - 1 < o.steps) for (const v of viewers) if (rand() < o.dropChance) net.drop(v.name, 200 + Math.floor(rand() * 3000));
    net.advance(10);
    for (const v of viewers) await drain(v);
    if (texts.length - 1 === o.steps && viewers.every((v) => v.state && v.state.haveSeq === o.steps && viewerStatus(v.state) === "live" && !v.state.applying && v.inbox.length === 0)) {
      report.converged = true;
      break;
    }
  }
  report.endMs = net.now();
  report.refused = net.refused;
  const last = texts[texts.length - 1];
  for (const v of viewers) {
    if (v.docText !== last) {
      report.converged = false;
      report.why = `${v.name} ended at step ${v.state?.haveSeq} (${v.state && viewerStatus(v.state)}), text ${v.docText === last ? "same" : "differs"}`;
    } else if ((await sha256(v.docText)) !== hashes[hashes.length - 1]) {
      report.converged = false;
      report.why = `${v.name}'s hash differs`;
    }
  }
  return report;
}
