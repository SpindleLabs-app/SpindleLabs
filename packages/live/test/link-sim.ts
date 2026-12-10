// A whole live session through the real links and followers (LV1c) on the fake server (fake-live.ts): a holder
// posting seeded random edits (a full copy first, a fresh copy whenever the server asks), one to three viewers (some
// joining late) following with the real viewer machine, over a network that loses and repeats calls and broadcasts,
// drops connections, throws channels off (a token running out), says "busy", sends big envelopes as "fetch" and
// pages catch-ups. The model is the holder's own texts: every viewer must end byte-identical, every piece sent once,
// nothing refused.
import { createHash } from "node:crypto";
import { projectToJson, type Project } from "@fission/core";
import { applyOps, diffProject, ApplyError, type Json } from "../src/diff.ts";
import { encodeMessage, type ChunkMessage, type StepMessage } from "../src/messages.ts";
import { toChunks } from "../src/chunks.ts";
import { FakeNetwork } from "../src/transport.ts";
import { LiveLink, type LinkNotice } from "../src/link.ts";
import { Follower } from "../src/follow.ts";
import { FakeLive, SESSION, type FakeLiveOptions } from "./fake-live.ts";
import { clone, randomEdit, randomProject, type Rand } from "./random-project.ts";

export const HOLDER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
export const viewerId = (i: number) => `bbbbbbbb-0000-4000-8000-00000000000${i}`;
const text = (x: Json) => projectToJson(x as unknown as Project);
export const hashOf = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
/** Lets every promise the network just settled run its course. */
export const flush = () => new Promise<void>((r) => setImmediate(r));

export interface LinkSimOptions {
  seed: number;
  steps: number;
  viewers: number;
  loss: number;
  duplicate: number;
  maxDelayMs: number;
  big: number;
  dropChance: number;
  kickChance: number;
  server: FakeLiveOptions;
}

export interface LinkSimReport {
  converged: boolean;
  why: string;
  endMs: number;
  counts: Record<string, number>;
}

interface Viewer {
  i: number;
  link: LiveLink | null;
  follow: Follower | null;
  doc: Json;
  docText: string;
  joinAtStep: number;
}

export async function runLinkSession(o: LinkSimOptions, rand: Rand): Promise<LinkSimReport> {
  const net = new FakeNetwork(o.seed, { loss: o.loss, duplicate: o.duplicate, minDelayMs: 1, maxDelayMs: o.maxDelayMs });
  const live = new FakeLive(net, o.server);
  const clock = live.clock();
  live.start(HOLDER);
  const counts: Record<string, number> = { sent: 0, refused: 0, syncNeeded: 0, viewerRefused: 0, fullSyncs: 0, catchUps: 0, looks: 0 };

  const holder = new LiveLink({ session: SESSION, topic: live.topic, me: HOLDER, name: "Holder", kernel: "k1", socket: live.socket("holder", HOLDER), calls: live.calls("holder", HOLDER), clock });
  let proj = randomProject(rand);
  const texts = [text(proj)];
  const hashes = [hashOf(texts[0])];
  /** Pieces kept by the server, by "seq/part": each must be kept exactly once. */
  const kept = new Map<string, number>();
  let refusal: LinkNotice | null = null;
  holder.onNotice((n) => {
    if (n.kind === "sent") {
      counts.sent++;
      const key = `${n.copy ? "copy " : ""}${n.seq}/${n.part}`;
      kept.set(key, (kept.get(key) ?? 0) + 1);
    } else if (n.kind === "sync-needed") {
      // The server needs a fresh copy: of the text after the last step it has (steps are sent in order).
      counts.syncNeeded++;
      const at = n.seq - 1;
      holder.resend(toChunks(SESSION, at, texts[at], hashes[at]));
    } else if (n.kind === "refused") {
      counts.refused++;
      refusal ??= n;
    }
  });
  holder.postCopy(toChunks(SESSION, 0, texts[0], hashes[0]));

  const viewers: Viewer[] = [];
  for (let i = 0; i < o.viewers; i++) viewers.push({ i, link: null, follow: null, doc: null, docText: "", joinAtStep: i === 0 ? 0 : Math.floor(rand() * o.steps * 0.7) });

  const join = (v: Viewer) => {
    const me = viewerId(v.i);
    live.join(me);
    const name = `v${v.i}`;
    v.link = new LiveLink({ session: SESSION, topic: live.topic, me, name, kernel: "k1", socket: live.socket(name, me), calls: live.calls(name, me), clock });
    v.follow = new Follower({
      link: v.link,
      clock,
      page: {
        apply: async (step: StepMessage) => {
          try {
            const next = applyOps(clone(v.doc), step.diff);
            const t = text(next);
            v.doc = JSON.parse(t);
            v.docText = t;
            return hashOf(t);
          } catch (err) {
            if (!(err instanceof ApplyError)) throw err;
            return null;
          }
        },
        load: async (_seq: number, t: string) => {
          v.doc = JSON.parse(t);
          v.docText = t;
          return hashOf(t);
        },
      },
    });
  };

  const makeStep = () => {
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
    const hash = hashOf(t);
    const diff = diffProject(JSON.parse(texts[seq - 1]), JSON.parse(t));
    const step: StepMessage = { type: "step", session: SESSION, seq, author: HOLDER, turn: 1, label: `Edit ${seq}`, base: hashes[seq - 1], result: hash, diff, fp: hash, kernel: "k1", at: 0 };
    let msgs: (StepMessage | ChunkMessage)[];
    try {
      encodeMessage(step);
      msgs = [step];
    } catch {
      msgs = toChunks(SESSION, seq, t, hash); // a big change: chunks numbered as the next step
    }
    proj = next;
    texts.push(t);
    hashes.push(hash);
    holder.post(msgs);
  };

  let nextStepAt = 200;
  const deadline = 900_000;
  const last = () => texts.length - 1;
  let healed = false;
  while (net.now() < deadline) {
    for (const v of viewers) if (!v.link && last() >= v.joinAtStep && live.lastSeq() >= v.joinAtStep && live.copy) join(v);
    if (last() < o.steps && net.now() >= nextStepAt) {
      makeStep();
      nextStepAt = net.now() + 10 + Math.floor(rand() * 290);
    }
    if (last() === o.steps && !healed) {
      net.heal();
      healed = true;
    }
    if (!healed) {
      for (const v of viewers) {
        if (v.link && rand() < o.dropChance) net.drop(`v${v.i}`, 200 + Math.floor(rand() * 3000));
        if (v.link && rand() < o.kickChance) live.kick(`v${v.i}`);
      }
      if (rand() < o.dropChance / 4) net.drop("holder", 100 + Math.floor(rand() * 2000));
    }
    net.advance(10);
    await flush();
    await flush();
    if (refusal) break;
    const done = last() === o.steps && live.lastSeq() === o.steps && holder.waiting() === 0;
    if (done && viewers.every((v) => v.follow && v.follow.viewer().haveSeq === o.steps && v.follow.status() === "live" && !v.follow.viewer().applying)) break;
  }

  const report: LinkSimReport = { converged: true, why: "", endMs: net.now(), counts };
  const fail = (why: string) => {
    report.converged = false;
    report.why ||= why;
  };
  if (refusal) fail(`holder refused: ${JSON.stringify(refusal)}`);
  if (live.lastSeq() !== o.steps) fail(`server reached step ${live.lastSeq()} of ${o.steps}`);
  for (const [key, n] of kept) if (n !== 1 && !key.startsWith("copy")) fail(`piece ${key} reported kept ${n} times`);
  const end = texts[texts.length - 1];
  for (const v of viewers) {
    counts.viewerRefused += v.link?.refused ?? 0;
    counts.fullSyncs += v.follow?.counts.fullSyncs ?? 0;
    counts.catchUps += v.follow?.counts.catchUps ?? 0;
    counts.looks += v.follow?.counts.looks ?? 0;
    if (v.docText !== end) fail(`v${v.i} ended at step ${v.follow?.viewer().haveSeq} (${v.follow?.status()}), text differs`);
    else if (v.follow?.viewer().haveHash !== hashes[hashes.length - 1]) fail(`v${v.i}'s hash differs`);
  }
  Object.assign(counts, live.counts);
  for (const v of viewers) {
    v.follow?.close();
    v.link?.close();
  }
  holder.close();
  return report;
}
