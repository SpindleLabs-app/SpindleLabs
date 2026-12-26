// Models that run inside the browser: a small open model on the user's
// graphics card (WebGPU, through WebLLM), or the browser's own built-in
// model where it has one. Nothing leaves the machine; the in-browser model
// is downloaded once (WebLLM caches it), after its size has been shown.

import { CHECK_TIMEOUT_MS, requestJson, type Fetch } from "./http.ts";
import { AIError } from "./trouble.ts";
import type { AIProvider, AIRequest } from "./providers.ts";

/** The default in-browser model until the A10 check picks one. */
export const IN_BROWSER_MODEL = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";

/** Where the pinned runner (WebLLM 0.2.86) downloads the default model's files from; its test fails if a runner update moves them. */
export const IN_BROWSER_FILES = "https://huggingface.co/mlc-ai/Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
/** The version (commit) of those files used, so what is downloaded is what was tried, not whatever the site holds that day. */
export const IN_BROWSER_REVISION = "9bd564b064631febf14deadcac492efb761d60c3";

/** The version (commit) of the runner's own model programs (WebAssembly), for every model. */
export const MODEL_PROGRAMS_COMMIT = "b8abdcc3cf23f1ad9ad72c865377d246961ffdc4";
const PROGRAMS_AT_MAIN = "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/";
const PROGRAMS_PINNED = `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/${MODEL_PROGRAMS_COMMIT}/`;
/** The default model's program and its SHA-256: one that differs is refused, not run. */
export const IN_BROWSER_PROGRAM = `${PROGRAMS_PINNED}web-llm-models/v0_2_86/base/Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm`;
export const IN_BROWSER_PROGRAM_HASH = "sha256-Q2Rira1AfgkU0jUP1FKlo9mD4AMdd8lAxD6jUcjNMAA=";

/** The runner's model list with every address fixed to one version, and the default model's program checked by its hash. */
export function pinnedModels(list: readonly WebLLMModel[]): WebLLMModel[] {
  return list.map((m) => {
    const lib = m.model_lib?.startsWith(PROGRAMS_AT_MAIN) ? PROGRAMS_PINNED + m.model_lib.slice(PROGRAMS_AT_MAIN.length) : m.model_lib;
    const pinned = lib === undefined ? { ...m } : { ...m, model_lib: lib };
    if (m.model_id !== IN_BROWSER_MODEL) return pinned;
    return { ...pinned, model: `${IN_BROWSER_FILES}/resolve/${IN_BROWSER_REVISION}/`, model_lib: IN_BROWSER_PROGRAM, integrity: { model_lib: IN_BROWSER_PROGRAM_HASH, onFailure: "error" } };
  });
}

/** What stands for one download of `model` in the page's record of the ones agreed to: another version asks again. */
export const inBrowserDownloadKey = (model: string) => (model === IN_BROWSER_MODEL ? `${model}@${IN_BROWSER_REVISION}` : model);

/**
 * Download sizes known ahead, in MB rounded to the nearest 100, so the
 * download can be offered without asking huggingface.co anything before
 * the user says yes (audit S13). Only for the files at `IN_BROWSER_FILES`.
 */
const KNOWN_DOWNLOAD_MB: Readonly<Record<string, number>> = { [IN_BROWSER_MODEL]: 900 };

/** The download size of an in-browser model known without asking its site, or undefined when this build doesn't know it. */
export function inBrowserDownloadMB(model: string): number | undefined {
  return Object.hasOwn(KNOWN_DOWNLOAD_MB, model) ? KNOWN_DOWNLOAD_MB[model] : undefined;
}

/** WebGPU's guaranteed minimum storage buffer (128 MiB): WebLLM's small ("low resource") models fit in it. */
export const LOW_RESOURCE_BUFFER = 128 * 1024 * 1024;
/** Larger models need 1 GiB buffers. */
export const FULL_BUFFER = 1024 * 1024 * 1024;

/** The parts of WebGPU the check reads. */
export interface GpuLike {
  requestAdapter(): Promise<{ features: { has(name: string): boolean }; limits: { maxStorageBufferBindingSize: number } } | null>;
}

/** What WebLLM says about a model it can run. */
export interface WebLLMModel {
  model_id: string;
  /** The model's files, e.g. https://huggingface.co/mlc-ai/<id>. */
  model: string;
  /** Its program (WebAssembly). */
  model_lib?: string;
  /** Hashes a downloaded file must have. */
  integrity?: { model_lib?: string; onFailure?: "error" | "warn" };
  vram_required_MB?: number;
  low_resource_required?: boolean;
}

/** A whole WebLLM answer, and one piece of a streamed one (its OpenAI-style chunks). */
export type WebLLMReply = { choices: { message: { content: string | null } }[] };
export type WebLLMChunk = { choices: { delta?: { content?: string | null }; finish_reason?: string | null }[] };

/** The parts of WebLLM used here (the real module is loaded only when the provider is used). */
export interface WebLLMLike {
  prebuiltAppConfig: { model_list: WebLLMModel[] };
  CreateMLCEngine(
    model: string,
    config?: { initProgressCallback?: (report: { progress: number; text: string }) => void; appConfig?: { model_list: WebLLMModel[] } },
  ): Promise<{ chat: { completions: { create(request: object): Promise<WebLLMReply | AsyncIterable<WebLLMChunk>> } }; interruptGenerate?(): void }>;
  /** Whether a model's files are kept in this browser, and deleting them (with the runner's own list: from its addresses). */
  hasModelInCache?(model: string): Promise<boolean>;
  deleteModelAllInfoInCache?(model: string): Promise<void>;
}

/**
 * Whether this graphics card can run `model`: WebGPU present, an adapter,
 * 16-bit float shaders for the q4f16 builds, and big enough buffers (a
 * low-resource model needs 128 MiB, others 1 GiB). A weak card gets a
 * suggestion, never a failure later.
 */
export async function gpuCanRun(gpu: GpuLike | undefined, model: WebLLMModel): Promise<{ ok: true } | { ok: false; reason: string; suggest: "ollama" }> {
  const adapter = await gpuAdapter(gpu);
  if ("ok" in adapter) return adapter;
  if (model.model_id.includes("f16") && !adapter.features.has("shader-f16")) return no(`your graphics card can't run 16-bit models such as ${model.model_id}`);
  const need = model.low_resource_required ? LOW_RESOURCE_BUFFER : FULL_BUFFER;
  if (!(adapter.limits.maxStorageBufferBindingSize >= need))
    return no(`your graphics card's largest buffer is ${mib(adapter.limits.maxStorageBufferBindingSize)} and ${model.model_id} needs ${mib(need)}`);
  return { ok: true };
}

const no = (reason: string) => ({ ok: false as const, reason: `${reason}. Ollama on your computer, or an API key, will work instead.`, suggest: "ollama" as const });

/** The graphics card WebGPU offers, or why there is none: the part of `gpuCanRun` that needs no model, so no runner. */
async function gpuAdapter(gpu: GpuLike | undefined): Promise<NonNullable<Awaited<ReturnType<GpuLike["requestAdapter"]>>> | ReturnType<typeof no>> {
  if (!gpu) return no("this browser has no WebGPU, which in-browser models need");
  let adapter: Awaited<ReturnType<GpuLike["requestAdapter"]>>;
  try {
    adapter = await gpu.requestAdapter();
  } catch {
    adapter = null;
  }
  return adapter ?? no("the browser found no graphics card it can use for WebGPU");
}

/** Said when the runner's on-demand chunk can't be loaded: most often a page older than the build on the server (real-use hunt A4). */
export const RUNNER_NOT_LOADED =
  "the in-browser model's code couldn't be loaded: SpindleLabs may have been updated since this page opened, or the connection dropped. Reload the page to try again";

const mib = (bytes: number) => `${Math.round(bytes / 2 ** 20)} MiB`;

/** The download size of a WebLLM model in bytes: the sum over its weight files, from the model's ndarray-cache.json. */
export async function inBrowserDownloadBytes(model: WebLLMModel, fetch: Fetch): Promise<number> {
  // As the runner reads the address (its cleanModelUrl): one with no version after /resolve/ means the newest.
  const files = model.model.replace(/\/+$/, "");
  const reply = await requestJson({ fetch, url: `${/\/resolve\/./.test(files) ? files : `${files}/resolve/main`}/ndarray-cache.json`, timeoutMs: CHECK_TIMEOUT_MS * 5, who: "the model's download site" });
  const records = (reply as { records?: { nbytes?: unknown }[] }).records;
  if (!Array.isArray(records) || records.length === 0) throw new Error("the model's file list is empty");
  let total = 0;
  for (const r of records) {
    if (typeof r.nbytes !== "number" || !Number.isFinite(r.nbytes) || r.nbytes < 0) throw new Error("the model's file list has a file with no size");
    total += r.nbytes;
  }
  return total;
}

/** The request as the OpenAI-style messages WebLLM takes, with the schema as WebLLM's json_object constraint; streamed when the request wants the text as it comes. */
export function webllmRequest(r: AIRequest): object {
  return {
    messages: [{ role: "system", content: r.system }, ...r.messages],
    temperature: 0,
    ...(r.onText ? { stream: true } : {}),
    ...(r.jsonSchema ? { response_format: { type: "json_object", schema: JSON.stringify(r.jsonSchema) } } : {}),
  };
}

/** The default model's files kept from before they were fixed to one version: about 900 MB nothing reads any more. */
async function dropUnpinned(webllm: WebLLMLike): Promise<void> {
  try {
    if (await webllm.hasModelInCache?.(IN_BROWSER_MODEL)) await webllm.deleteModelAllInfoInCache?.(IN_BROWSER_MODEL);
  } catch {
    // Only space: the model loads without it.
  }
}

export function inBrowserProvider(o: {
  model?: string;
  gpu: GpuLike | undefined;
  loadWebLLM: () => Promise<WebLLMLike>;
  onProgress?: (fraction: number, text: string) => void;
}): AIProvider {
  const id = o.model?.trim() || IN_BROWSER_MODEL;
  let engine: ReturnType<WebLLMLike["CreateMLCEngine"]> | undefined;
  const info = async () => {
    let webllm: WebLLMLike;
    try {
      webllm = await o.loadWebLLM();
    } catch {
      throw new Error(RUNNER_NOT_LOADED);
    }
    const model = webllm.prebuiltAppConfig.model_list.find((m) => m.model_id === id);
    if (!model) throw new Error(`${id} isn't a model the in-browser runner knows`);
    return { webllm, model };
  };
  return {
    kind: "in-browser",
    structuredOutput: true,
    async check() {
      // The card first: a browser that can't run the model never loads the runner's 6 MB.
      const adapter = await gpuAdapter(o.gpu);
      if ("ok" in adapter) return adapter;
      try {
        return await gpuCanRun(o.gpu, (await info()).model);
      } catch (e) {
        return { ok: false, reason: (e as Error).message, suggest: "ollama" };
      }
    },
    async complete(request) {
      if (!engine) {
        const { webllm, model } = await info();
        const can = await gpuCanRun(o.gpu, model);
        if (!can.ok) throw new Error(can.reason);
        const appConfig = { ...webllm.prebuiltAppConfig, model_list: pinnedModels(webllm.prebuiltAppConfig.model_list) };
        engine = (id === IN_BROWSER_MODEL ? dropUnpinned(webllm) : Promise.resolve()).then(() => webllm.CreateMLCEngine(id, { initProgressCallback: (p) => o.onProgress?.(p.progress, p.text), appConfig }));
        engine.catch(() => (engine = undefined)); // a failed load is tried again next time
      }
      const running = await engine;
      const reply = await running.chat.completions.create(webllmRequest(request));
      const onText = request.onText;
      if (onText && Symbol.asyncIterator in reply) {
        // The panel stopped waiting (AI8a): the model stops writing, so the graphics card is free again.
        const stop = () => running.interruptGenerate?.();
        request.signal?.addEventListener("abort", stop, { once: true });
        let text = "";
        try {
          for await (const chunk of reply) {
            if (request.signal?.aborted) break;
            if (chunk.choices[0]?.finish_reason === "length") throw new AIError("cut-off", "the in-browser model reached its output limit");
            const more = chunk.choices[0]?.delta?.content;
            if (typeof more === "string" && more !== "") onText((text += more));
          }
        } finally {
          request.signal?.removeEventListener("abort", stop);
        }
        if (text === "") throw new Error("the in-browser model gave no answer");
        return text;
      }
      if (Symbol.asyncIterator in reply) throw new Error("the in-browser model streamed an answer nobody asked to stream");
      const content = reply.choices[0]?.message.content;
      if (typeof content !== "string") throw new Error("the in-browser model gave no answer");
      return content;
    },
  };
}

/** The parts of the browser's built-in model API used here (a global `LanguageModel` where the browser has one). */
export interface BuiltInModelLike {
  availability(): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  create(options: { initialPrompts: { role: "system" | "user" | "assistant"; content: string }[] }): Promise<{
    prompt(input: string, options?: { responseConstraint?: object; signal?: AbortSignal }): Promise<string>;
    /** The answer piece by piece, each chunk the next piece (where the browser has it). */
    promptStreaming?(input: string, options?: { responseConstraint?: object; signal?: AbortSignal }): AsyncIterable<string>;
    destroy(): void;
  }>;
}

export function builtInProvider(o: { api: BuiltInModelLike | undefined }): AIProvider {
  return {
    kind: "browser-built-in",
    structuredOutput: true,
    async check() {
      if (!o.api) return { ok: false, reason: "this browser has no built-in model", suggest: "in-browser" };
      const a = await o.api.availability().catch(() => "unavailable" as const);
      if (a === "available") return { ok: true };
      if (a === "unavailable") return { ok: false, reason: "this browser's built-in model can't run on this computer", suggest: "in-browser" };
      // The browser has the API but not the model ("downloadable", or
      // "downloading" once something asked for it): a session made now would
      // start or wait on a download of a few gigabytes and answer nothing
      // until it ends. Found by CI's Chrome 156 (#238), which says
      // "downloadable" on a machine with no model: the panel chose it and
      // every question hung. Offering the download with the user's consent is
      // a later item; until then only a model that is there counts.
      return {
        ok: false,
        reason: a === "downloading" ? "this browser is still downloading its built-in model; it can be chosen once that has finished" : "this browser hasn't downloaded its built-in model yet",
        suggest: "in-browser",
      };
    },
    async complete(r) {
      if (!o.api) throw new Error("this browser has no built-in model");
      const last = r.messages.at(-1);
      if (!last || last.role !== "user") throw new Error("a request must end with the user's message");
      const session = await o.api.create({ initialPrompts: [{ role: "system", content: r.system }, ...r.messages.slice(0, -1)] });
      const options = r.jsonSchema || r.signal ? { ...(r.jsonSchema ? { responseConstraint: r.jsonSchema } : {}), ...(r.signal ? { signal: r.signal } : {}) } : undefined;
      try {
        if (!r.onText || !session.promptStreaming) return await session.prompt(last.content, options);
        let text = "";
        for await (const more of session.promptStreaming(last.content, options)) if (more !== "") r.onText((text += more));
        return text;
      } finally {
        session.destroy();
      }
    },
  };
}
