import { test } from "node:test";
import assert from "node:assert/strict";
import { dataLeavesMachine, PROVIDERS } from "../src/index.ts";

test("four providers; only the API-key one sends anything off the machine", () => {
  assert.deepEqual(PROVIDERS.map((p) => p.kind), ["in-browser", "ollama", "api-key", "browser-built-in"]);
  assert.deepEqual(PROVIDERS.filter((p) => dataLeavesMachine(p.kind)).map((p) => p.kind), ["api-key"]);
});

test("the settings text covers what the spec asks for", () => {
  const notes = (k: string) => PROVIDERS.find((p) => p.kind === k)!.notes.join(" ");
  assert.match(notes("ollama"), /OLLAMA_ORIGINS/);
  assert.match(notes("api-key"), /Consumer chat subscriptions can't be used/);
  assert.match(notes("api-key"), /stored only in this browser/);
  assert.match(notes("api-key"), /shows exactly what will be sent/);
  // Where the words go, said for each choice before it can be turned on.
  const said = (k: string) => PROVIDERS.find((p) => p.kind === k)!.description;
  for (const k of ["in-browser", "ollama", "browser-built-in"]) assert.match(said(k), /Nothing you ask leaves this computer/, k);
  assert.match(said("api-key"), /What you ask, with a short summary of your project.*goes to the company your key is from/);
  assert.match(said("api-key"), /You pay them.*You see the first request in full before it is sent/);
  assert.doesNotMatch(said("api-key"), /leaves this computer/);
  assert.match(notes("in-browser"), /size is shown before the download/);
  assert.match(notes("in-browser"), /too weak, SpindleLabs suggests/);
});

test("specialist models are placeholders, one list covering the spec's tasks", async () => {
  const { loadSpecialist, SPECIALISTS } = await import("../src/index.ts");
  assert.throws(() => loadSpecialist("upscaling"), /not implemented/);
  assert.deepEqual(SPECIALISTS.map((s) => s.task), ["background-removal", "segmentation", "upscaling", "inpainting", "tracing", "print-failure"]);
});
