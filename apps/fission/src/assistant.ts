// The AI assistant's panel: one panel for every workspace, aware of the
// active one. Off until the user picks a provider (nothing is sent
// anywhere, and every feature works without it). In Design it turns a
// request into Design's own commands (set_part; create_sketch and drawing in it, AI7a-b), shows the AI's working
// out and then what would change, and an accepted change is one "AI: …"
// undo step; a rejected one changes nothing. A request no command can do
// gets the AI's plain reason and nothing to accept (AI5c). While the AI
// answers, a bar shows the stage it is at and an estimate of how far along
// it is, with its working out as it is written (AI5c2); it never shows
// 100% before the preview is on screen. A remote provider is shown exactly what it will be sent before
// the first request to it. While it is off the panel is one question, how it
// should run: under the choice stands where the user's words would go, and
// Turn on is the only thing that turns it on. Opening the panel looks for an
// AI that runs on this computer and puts it in the list as the choice (AI6),
// still off; choices that can't run here are greyed out, the reasons under More options. Ollama is looked for only when
// the user asks (Look for Ollama), never on its own, and is listed only
// once it has answered. Models are chosen from a list (what Ollama has, what the
// API key's provider offers), with a typed name as the fallback.

import {
  AIError,
  AI_RULES,
  AI_TODAY,
  askForCommands,
  browserKeyStore,
  chooseModel,
  createProvider,
  detectProviders,
  listModels,
  pickLocal,
  vendorFromKey,
  DEFAULT_MODELS,
  IN_BROWSER_MODEL,
  inBrowserDownloadKey,
  inBrowserDownloadMB,
  inBrowserDownloadSize,
  apiOrigin,
  askBeforeSending,
  proposeAction,
  PREVIEWING,
  OLLAMA_ENDPOINT,
  PROVIDERS,
  sendsAway,
  systemPrompt,
  type AIAction,
  type AIProviderKind,
  type ApiKeyStore,
  type ApiVendor,
  type Detected,
  type Fetch,
  type Preview,
  type Progress,
  type ProviderSettings,
} from "@fission/ai";
import { boxShown, projectToJson, type AIView, type Command, type History, type MountedWorkspace, type Project, type Unit, type WorkspaceId } from "@fission/core";
import { DESIGN_COMMANDS, DRAW_OPS, drawWords, EXTRUDE_OP, extrudeWords, partOf, RENAME_OP, renameWords, type DesignDocument } from "@fission/design";
import { currentUnit, skeleton } from "@fission/ui";

export interface AssistantHost {
  history: History;
  project(): Project;
  /** Design as mounted, or null while it isn't. */
  design(): MountedWorkspace | null;
}

/** The chosen provider as JSON; "null" when the user chose Off, absent when nothing was ever chosen. */
const SETTINGS_KEY = "fission.ai.settings";
/** The model list's "type a name" choice. */
const TYPED = "";
const CONSENT_KEY = "fission.ai.consent:";
/** After CONSENT_KEY: a yes only to sending the key to list the models it can use, never to a request with words in it. */
const MODELS_ONLY = "models:";
/** What the AI may use when Design's view names no list of its own: set_part (export_stl downloads, so it stays the user's). From AI7a Design's view lists its commands, create_sketch with the faces on screen. */
const AI_COMMANDS = DESIGN_COMMANDS.filter((c) => c.op === "set_part");
/** What is on, and where the user's words go, for the ones that run on this computer. */
const ON_HERE: Partial<Record<AIProviderKind, string>> = {
  "in-browser": "The AI runs in your browser. Nothing you ask leaves this computer.",
  ollama: "The AI runs in Ollama on this computer. Nothing you ask leaves this computer.",
  "browser-built-in": "The AI that comes with this browser is on. Nothing you ask leaves this computer.",
};
const OFF_TITLE = "Ask an AI to make or change your part. It is off, and sends nothing, until you turn it on";

const CHANGED_WHILE_ASKING = "The project changed while the AI was answering, so its answer was for the project as it was before. Nothing was changed. Ask again.";

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const list = (items: readonly string[]) => `<ul>${items.map((i) => `<li>${escape(i)}</li>`).join("")}</ul>`;

/** Browser storage that may be missing or full: reads give null, writes are best effort. */
const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // private window or full: the setting lasts until the page closes
    }
  },
};

function loadSettings(): ProviderSettings | null {
  try {
    const s = JSON.parse(store.get(SETTINGS_KEY) ?? "null") as ProviderSettings | null;
    return s && PROVIDERS.some((p) => p.kind === s.kind) ? s : null;
  } catch {
    return null;
  }
}

/** The part as the command that makes it, or none for a new project. */
export function partCommand(project: Project): Command[] {
  const doc = project.workspaces.design as DesignDocument | undefined;
  if (!doc) return [];
  try {
    const part = partOf(doc);
    // A design with no body (24f4) has no part to describe.
    if (!part) return [];
    const { shape, sizes } = part;
    // An extrude of a sketch (step 21d) has no set_part that makes it.
    if (shape === "sketch-extrude") return [];
    return [{ op: "set_part", shape, ...sizes }];
  } catch {
    return [];
  }
}

/** What Design tells the assistant (25c3), or, with no aiView, the part as its command and nothing else. */
export function viewOf(host: Pick<AssistantHost, "project" | "design">): AIView {
  return host.design()?.aiView?.() ?? { setup: partCommand(host.project()), keeps: {}, notes: [], adds: null };
}

/** The sizes a shape uses: a sphere's depth and height, and a cylinder's depth, are ignored. */
const USED: Record<string, string[]> = { sphere: ["shape", "width"], cylinder: ["shape", "width", "height"] };
const usedBy = (shape: unknown) => USED[String(shape)] ?? ["shape", "width", "depth", "height"];

/** The preview's rows: each size the shape after uses that differs from before ("—" when there was none), in the panel's order. */
export function previewRows(before: Record<string, unknown>, after: Record<string, unknown>): { parameter: string; before: unknown; after: unknown }[] {
  return usedBy(after.shape).flatMap((parameter) => (before[parameter] === after[parameter] ? [] : [{ parameter, before: before[parameter], after: after[parameter] }]));
}

/** A preview row's value as shown: a size (always millimetres in the commands) in the unit chosen in Settings, anything else as it is. */
export function sizeShownIn(parameter: string, value: unknown, unit: Unit): string {
  return unit === "in" && typeof value === "number" && (SIZES as readonly string[]).includes(parameter) ? boxShown(value, unit) : String(value);
}

/** A row of the preview: a size before and after, or a sketch started ("sketch", nothing before). */
export type PreviewRow = { parameter: string; before: unknown; after: unknown };

/** The sizes a set_part can name, as the panel's boxes hold them. */
const SIZES = ["width", "depth", "height"] as const;

/**
 * What accepting `commands` does, for the preview and its undo step's name
 * (AI7a), in the order Design's run does them (sweep 2026-10-28: the
 * preview said a set_part after an extrude changed the box in place, and
 * Accept added a body). The part is followed through the answer as the
 * run leaves it: a set_part changes it in place while it is a ready-made
 * shape, else adds a new body (`withPart`), which is the part after it; an
 * extrude makes its new body the part and puts its distance in the height
 * box, so a size a later set_part leaves out keeps that. Each command gets
 * its rows and its name where it comes. `adds` is the view's "a new body as
 * item 4, …" for a set_part that adds before anything else is put in the
 * timeline; after a sketch or an extrude the item number would be a guess,
 * so it is "at the timeline marker". `before` and `after` are the part
 * before the first set_part and after the last.
 */
export function previewOf(view: AIView, commands: readonly Command[], unit: Unit = "mm"): { before: Record<string, unknown>; after: Record<string, unknown>; rows: PreviewRow[]; label: string; adds: string | null } {
  const setup: Record<string, unknown> = { ...(view.setup[0] ?? {}) };
  delete setup.op;
  // The part as the run finds it: a preset's sizes, "other" (an extruded sketch, or no body: a set_part adds one), or none at all (a fresh design).
  let part: Record<string, unknown> | "other" | null = view.setup.length > 0 ? setup : view.adds !== null ? "other" : null;
  const panel: Record<string, unknown> = { ...view.keeps, ...setup };
  let putIn = false;
  let adds: string | null = null;
  let before: Record<string, unknown> | undefined;
  let after: Record<string, unknown> = { ...panel };
  const rows: PreviewRow[] = [];
  const labels: string[] = [];
  for (const c of commands) {
    if (c.op === "set_part") {
      for (const key of SIZES) if (typeof c[key] === "number") panel[key] = c[key];
      const was: Record<string, unknown> = typeof part === "object" && part !== null ? part : {};
      after = { ...panel, shape: c.shape };
      before ??= was;
      const changed = previewRows(was, after);
      rows.push(...changed);
      if (changed.length > 0) labels.push(`${part === "other" ? "new " : ""}${describePart(after, unit)}`);
      if (part === "other") adds ??= putIn || view.adds === null ? "a new body at the timeline marker" : view.adds;
      part = after;
      continue;
    }
    // A drawing (AI7b): its own row, in the order sent, after the sketch it goes in.
    if (DRAW_OPS.includes(c.op)) {
      rows.push({ parameter: c.op.replace("draw_", ""), before: undefined, after: drawWords(c, unit) });
      labels.push(drawWords(c, unit));
      continue;
    }
    // An extrude (AI7c): a row for the body it adds, which is the part after it.
    if (c.op === EXTRUDE_OP) {
      rows.push({ parameter: "extrude", before: undefined, after: extrudeWords(c, unit).replace(/^extrude /, "") });
      labels.push(extrudeWords(c, unit));
      part = "other";
      putIn = true;
      if (typeof c.distance === "number") panel.height = Math.abs(c.distance);
      continue;
    }
    // A rename (AI7d): a row for the name it gives.
    if (c.op === RENAME_OP) {
      rows.push({ parameter: "rename", before: c.item === undefined ? undefined : String(c.item), after: String(c.name) });
      labels.push(renameWords(c));
      continue;
    }
    if (c.op !== "create_sketch") continue;
    const on = String(c.on);
    const where = (view.choiceWords && Object.hasOwn(view.choiceWords, on) ? view.choiceWords[on] : undefined) ?? on;
    rows.push({ parameter: "sketch", before: undefined, after: `new, on ${where}` });
    labels.push(`new sketch on ${where}`);
    putIn = true;
  }
  // With no change at all, the part's own name, as before AI7a ("No change" is shown and Accept is off).
  return { before: before ?? { ...setup }, after, rows, label: labels.length > 0 ? labels.join(", then ") : describePart(after, unit), adds };
}

/** "box 50 × 30 × 20 mm", "cylinder ⌀25 × 60 mm", "sphere ⌀30 mm": the undo step's name. */
export function describePart(c: Record<string, unknown>, unit: Unit = "mm"): string {
  const n = (k: string) => (unit === "mm" || typeof c[k] !== "number" ? String(c[k]) : boxShown(c[k] as number, unit));
  if (c.shape === "sphere") return `sphere ⌀${n("width")} ${unit}`;
  if (c.shape === "cylinder") return `cylinder ⌀${n("width")} × ${n("height")} ${unit}`;
  return `${String(c.shape).replace("-", " ")} ${n("width")} × ${n("depth")} × ${n("height")} ${unit}`;
}

/** The panel, built once; `show` points it at the active workspace. */
export function createAssistant(el: HTMLElement, host: AssistantHost, status: HTMLElement) {
  let settings = loadSettings();
  let workspace: WorkspaceId = "design";
  let pending: AIAction | null = null;
  let keys: ApiKeyStore | null = null;
  try {
    keys = browserKeyStore();
  } catch {
    keys = null; // no storage: API keys can't be kept, so that provider can't be used
  }

  el.classList.add("assistant"); // styles/assistant.css
  el.tabIndex = -1; // a press on its words puts the focus in it, so Escape closes it (main.ts)
  el.innerHTML = `
    <header class="ai-head"><h2 id="assistant-title" tabindex="-1">Assistant</h2><button id="assistant-close" type="button">Close</button></header>
    <form id="ai-ask" class="ai-ask">
      <label for="ai-prompt">What should it make or change?</label>
      <textarea id="ai-prompt" rows="3" placeholder="Make it a cylinder 25 mm across and 60 mm tall"></textarea>
      <button id="ai-ask-button" class="ai-main" type="submit">Ask</button>
    </form>
    <p id="ai-ask-note" class="ai-note"></p>
    <div id="ai-result" class="ai-result" aria-live="polite"></div>
    <section class="ai-settings" aria-label="How it runs">
      <div class="ai-lead" data-when="off"><p class="ai-lead-words">Say what you want. See it before it's added.</p>
        <ul><li>A cylinder 40 mm across, 10 mm tall</li><li>Make it 60 mm tall</li></ul></div>
      <p id="ai-status-detail"></p>
      <label data-when="off">Choose how it runs <select id="ai-provider" class="dark-select">
        <option value="">Choose one…</option>
        ${PROVIDERS.map((p) => `<option value="${p.kind}">${escape(p.title)}</option>`).join("")}
      </select></label>
      <p id="ai-found" class="ai-note" data-when="off" role="status"></p>
      <p id="ai-choice" data-when="off"></p>
      <label data-when="off" data-for="api-key">Whose key <select id="ai-vendor" class="dark-select"><option value="anthropic">Anthropic</option><option value="openai">OpenAI</option><option value="other">Another (OpenAI-compatible)</option></select></label>
      <div id="ai-address-other" data-when="off" data-for="other"></div>
      <div data-when="off" data-for="api-key" class="ai-key">
        <label>API key <input id="ai-key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key"></label>
        <p id="ai-key-state" class="ai-note"></p>
      </div>
      <button id="ai-turn-on" class="ai-main" data-when="off" type="button">Turn on</button>
      <p id="ai-turn-on-note" class="ai-note" data-when="off"></p>
      <div id="ai-models-ask" aria-live="polite"></div>
      <button id="ai-turn-off" data-when="on" type="button">Change or turn off</button>
    </section>
    <details id="ai-can" class="ai-fold"><summary>What it can do</summary><p id="ai-can-where" class="ai-note"></p>${list((AI_TODAY.design ?? []).map((t) => t.line))}${AI_RULES.map((r) => `<p class="ai-note">${escape(r)}</p>`).join("")}</details>
    <details id="ai-more" class="ai-fold"><summary>More options</summary>
      <div class="ai-model">
        <label id="ai-model-list">Model <select id="ai-model-pick" class="dark-select"></select></label>
        <label id="ai-model-typed">Model name <input id="ai-model" type="text" spellcheck="false"></label>
        <p id="ai-model-note" class="ai-note"></p>
      </div>
      <div id="ai-address-ollama" data-for="ollama"><label id="ai-address">Address <input id="ai-endpoint" type="url" spellcheck="false"></label></div>
      <div class="ai-row">
        <button id="ai-check" type="button">Check it works</button>
        <button id="ai-detect" type="button">Look for Ollama</button>
        <button id="ai-key-remove" type="button">Remove key</button>
      </div>
      <p id="ai-check-result" class="ai-note" role="status"></p>
      <div id="ai-why-not"></div>
      <div id="ai-notes"></div>
    </details>`;

  const $ = <T extends HTMLElement>(id: string) => el.querySelector(`#${id}`) as T;
  const providerSel = $<HTMLSelectElement>("ai-provider");
  const vendorSel = $<HTMLSelectElement>("ai-vendor");
  const endpoint = $<HTMLInputElement>("ai-endpoint");
  const model = $<HTMLInputElement>("ai-model");
  const modelPick = $<HTMLSelectElement>("ai-model-pick");
  /** The choice in the list while the AI is off: nothing is turned on by choosing. */
  let choice: ProviderSettings | null = null;
  /** What this computer can run (null until looked for). */
  let found: Detected[] | null = null;
  let looking = false;
  /** Goes up with each question, and when the AI is turned off: an answer to an earlier one shows nothing. */
  let asks = 0;
  let answering = false;
  /** Whether the user asked to look for Ollama (its reason is shown only then). */
  let ollamaAsked = false;
  /** The models the current settings can choose from, and the settings (less the model) they were listed for. */
  let models: string[] = [];
  let modelsFor = "";
  let modelNote = "";
  let listing = 0;
  /** True once the user chose "type a name" while a list is shown. */
  let typing = false;
  const keyInput = $<HTMLInputElement>("ai-key");
  /** What was wrong with the key typed, in words. */
  let keyTrouble = "";
  const result = $("ai-result");
  const say = (text: string, bad = false) => {
    result.replaceChildren(Object.assign(document.createElement("p"), { textContent: text, className: bad ? "ai-error" : "ai-note" }));
  };
  /**
   * An answer that didn't come, in plain words, with Try again: the same
   * words asked again (AI8a, AI8c). The provider's own words go to the
   * browser's console only, never the panel.
   */
  const sayTrouble = (words: string, kind: string, detail: string) => {
    if (detail) console.warn(`AI (${kind}): ${detail}`);
    say(words, true);
    if (kind === "declined") return;
    const again = Object.assign(document.createElement("button"), { id: "ai-try-again", type: "button", textContent: "Try again" });
    again.addEventListener("click", () => $<HTMLFormElement>("ai-ask").requestSubmit());
    result.append(again);
  };

  /** The settings as the form shows them. */
  function fromForm(): ProviderSettings | null {
    const kind = providerSel.value as AIProviderKind | "";
    if (!kind) return null;
    const s: ProviderSettings = { kind };
    if (model.value.trim()) s.model = model.value.trim();
    if (kind === "api-key") s.vendor = vendorSel.value as ApiVendor;
    if ((kind === "ollama" || (kind === "api-key" && s.vendor === "other")) && endpoint.value.trim()) s.endpoint = endpoint.value.trim();
    return s;
  }

  /** The origin an Ollama setting reaches ("http://192.168.1.50:11434"), or its address as typed when it doesn't read. */
  function ollamaOrigin(s: ProviderSettings): string {
    const typed = s.endpoint?.trim() || OLLAMA_ENDPOINT;
    try {
      return new URL(typed).origin;
    } catch {
      return typed;
    }
  }

  /** The origin an API key goes to for these settings, or null (not an API key, or a bad address). */
  function keyOrigin(s: ProviderSettings | null): string | null {
    if (s?.kind !== "api-key") return null;
    try {
      return apiOrigin(s.vendor ?? "anthropic", s.endpoint);
    } catch {
      return null;
    }
  }

  /** Why Turn on is off, or "" when it can be pressed. */
  function whyNotOn(): string {
    const s = settings ?? choice;
    if (!s) return "Choose one first.";
    if (s.kind !== "api-key") return "";
    if (!keys) return "This browser can't keep a key, so a key can't be used here.";
    const origin = keyOrigin(fromForm());
    if (!origin) return "Type the provider's https address first.";
    return keyInput.value.trim() || keys.get(origin) ? "" : "Paste your key first.";
  }
  function renderTurnOn() {
    const why = whyNotOn();
    const button = $<HTMLButtonElement>("ai-turn-on");
    button.disabled = why !== "" || looking;
    // With nothing to choose the line above says so; it isn't said twice.
    $("ai-turn-on-note").textContent = looking || (!choice && $("ai-found").textContent !== "") ? "" : why;
  }

  function render() {
    const on = settings !== null;
    const s = settings ?? choice;
    const here = workspace === "design";
    el.dataset.on = String(on);
    providerSel.value = s?.kind ?? "";
    vendorSel.value = s?.vendor ?? "anthropic";
    endpoint.value = s?.endpoint ?? "";
    model.value = s?.model ?? "";
    endpoint.placeholder = s?.kind === "ollama" ? "http://localhost:11434" : "https://…/v1";
    model.placeholder =
      s?.kind === "ollama" ? "qwen2.5:1.5b" : s?.kind === "in-browser" ? IN_BROWSER_MODEL : s?.kind === "api-key" && s.vendor !== "other" ? DEFAULT_MODELS[s.vendor ?? "anthropic"] : "";
    // The one address box: beside the key it goes with, or under More options for Ollama.
    const other = s?.kind === "api-key" && s.vendor === "other";
    const home = $(other ? "ai-address-other" : "ai-address-ollama");
    if (!home.contains(endpoint)) home.append($("ai-address"));
    const tags = [s?.kind ?? "", other ? "other" : ""];
    for (const f of el.querySelectorAll<HTMLElement>("[data-for], [data-when]")) f.hidden = (f.dataset.for !== undefined && !f.dataset.for.split(" ").some((t) => tags.includes(t))) || (f.dataset.when !== undefined && (f.dataset.when === "on") !== on);
    for (const option of providerSel.options) {
      const kind = option.value as AIProviderKind | "";
      const d = found?.find((f) => f.kind === kind);
      const cant = kind !== "" && kind !== s?.kind && (kind === "ollama" ? !d?.ok : d?.ok === false);
      // Ollama is listed only while it answers (or while it is the one chosen); the others are greyed out, the reason under More options.
      option.hidden = kind === "ollama" && cant;
      option.disabled = cant;
      const title = PROVIDERS.find((p) => p.kind === kind)?.title ?? "Choose one…";
      option.textContent = cant && kind !== "ollama" ? `${title} (can't run here)` : title;
    }
    const cannot = (found ?? []).filter((f) => !f.ok && (f.kind !== "ollama" || ollamaAsked));
    const stale = cannot.find((f) => f.reason?.includes("Reload the page"));
    $("ai-found").textContent = looking
      ? "Looking for an AI on this computer…"
      : !found || choice
        ? ollamaAsked && choice?.kind === "ollama" && !sendsAway(choice)
          ? "Found Ollama on this computer."
          : ""
        : stale
          ? "The AI for this browser couldn't be loaded. Reload the page to try again, or pick another choice above."
          : pickLocal(found)
            ? ""
            : "This browser can't run an AI by itself. Pick another choice above.";
    el.dataset.looked = String(found !== null && !looking); // read by the e2e tests
    // Where requests go is the settings' answer, not the kind's: Ollama at another computer's address sends them there (audit S3).
    const info = s && PROVIDERS.find((p) => p.kind === s.kind)!;
    const away = s !== null && sendsAway(s);
    const elsewhere = s?.kind === "ollama" && away ? ollamaOrigin(s) : null;
    const origin = keyOrigin(s);
    $("ai-status-detail").textContent = !on
      ? "The AI is off. Nothing is sent anywhere."
      : elsewhere
        ? `The AI is on, in Ollama at ${elsewhere}, which is not this computer: what you ask goes there, and the first request is shown to you before it is sent.`
        : away
          ? `The AI is on: what you ask goes to ${origin ?? "the provider"}, and the first request is shown to you before it is sent.`
          : (ON_HERE[s!.kind] ?? "");
    $("ai-choice").textContent = !info ? "" : elsewhere ? `Uses Ollama at ${elsewhere}, which is not this computer. What you ask, with a short summary of your project (its steps, names, sizes and recent errors, not the shapes), goes there. You see the first request in full before it is sent.` : info.description;
    $("ai-key-state").textContent = keyTrouble
      ? keyTrouble
      : s?.kind !== "api-key" || !keys || !origin
        ? ""
        : keys.get(origin)
          ? `A key is saved for ${origin}, in this browser only. Paste another to replace it.`
          : `Your key is kept in this browser only, and goes only to ${origin}.`;
    // The model: a list where there is one, else its name typed. A key's list is known only once it is on.
    const listed = models.length > 0;
    const hasModels = s !== null && s.kind !== "browser-built-in" && (on || s.kind !== "api-key");
    const current = s?.model ?? "";
    const pickValue = !typing && models.includes(current) ? current : TYPED;
    modelPick.replaceChildren(
      ...models.map((m) => new Option(m, m)),
      new Option("Another (type its name)", TYPED),
    );
    modelPick.value = pickValue;
    $("ai-model-list").hidden = !hasModels || !listed;
    $("ai-model-typed").hidden = !hasModels || (listed && pickValue !== TYPED);
    $("ai-model-note").textContent = hasModels ? modelNote : "";
    // Checking a provider that isn't on yet is offered only where nothing leaves this computer.
    $("ai-check").hidden = !s || (!on && away);
    $("ai-detect").hidden = on;
    $("ai-key-remove").hidden = !(origin && keys?.get(origin));
    $("ai-why-not").innerHTML = on ? "" : cannot.map((f) => `<p class="ai-note"><strong>${escape(PROVIDERS.find((p) => p.kind === f.kind)!.title)}</strong> can't run here: ${escape((f.reason ?? "").replace(/[^.]$/, "$&."))}</p>`).join("");
    const noted = info ?? (cannot.some((f) => f.kind === "ollama") ? PROVIDERS.find((p) => p.kind === "ollama")! : null);
    $("ai-notes").innerHTML = noted ? noted.notes.map((n) => `<p class="ai-note">${escape(n)}</p>`).join("") : "";
    status.textContent = on ? "on" : "";
    status.closest("button")!.title = !on ? OFF_TITLE : `The assistant is on. ${away ? `What you ask goes to ${elsewhere ?? origin ?? "the provider"}` : "Nothing you ask leaves this computer"}`;
    // Offline (offline mode): a provider that sends requests away can't be reached, so Ask is off and says why.
    const offline = !navigator.onLine;
    const cut = offline && away;
    const pickModel = on && !s!.model && (s!.kind === "ollama" || other);
    $("ai-ask").hidden = !on || !here;
    $("ai-can-where").textContent = here ? "" : "It works in DesignLab for now.";
    $<HTMLButtonElement>("ai-ask-button").disabled = !on || !here || cut || pickModel || answering;
    $<HTMLTextAreaElement>("ai-prompt").disabled = !on || !here || cut;
    $("ai-ask-note").textContent = !on
      ? ""
      : !here
        ? "The assistant works in DesignLab for now. Open DesignLab to ask it something."
        : cut
          ? `You're offline: ${info!.title} needs an internet connection. Everything else in SpindleLabs works offline.`
          : pickModel
            ? modelNote || "Choose a model under More options first."
            : offline && s!.kind === "in-browser"
              ? "You're offline: the in-browser model works only if it was used here before (after an update that changed it, it needs one use online again)."
              : "";
    renderTurnOn();
  }
  addEventListener("online", () => render());
  addEventListener("offline", () => render());

  function save(next: ProviderSettings | null) {
    settings = next;
    store.set(SETTINGS_KEY, JSON.stringify(next)); // "null" records that the user chose Off
    discard();
    render();
  }
  /** Keeps a change to how it runs: to what is on, or only to the choice while it is off. */
  function keep(next: ProviderSettings | null) {
    if (settings) return save(next);
    choice = next;
    render();
  }
  /** The one way the AI is turned on: the choice shown, its key saved with it. */
  function turnOn() {
    const next = fromForm();
    if (!next || whyNotOn() !== "") return;
    const origin = keyOrigin(next);
    if (origin && keyInput.value.trim()) {
      try {
        keys!.set(origin, keyInput.value);
      } catch (e) {
        keyTrouble = (e as Error).message;
        return render();
      }
      keyInput.value = "";
    }
    keyTrouble = "";
    $("ai-check-result").textContent = "";
    $<HTMLDetailsElement>("ai-more").open = false;
    save(next);
    el.scrollTop = 0;
    focusFirst();
    void refreshModels(true);
  }
  /** Off, with what was on left as the choice. */
  function turnOff() {
    choice = settings ?? choice;
    closeModelsAsk?.();
    asks++; // an answer still coming is dropped
    answering = false;
    result.replaceChildren();
    $("ai-check-result").textContent = "";
    save(null);
    el.scrollTop = 0;
  }
  $("ai-turn-on").addEventListener("click", turnOn);
  $("ai-turn-off").addEventListener("click", () => {
    turnOff();
    providerSel.focus();
  });
  /** The focus where the next step is; a touch screen's keyboard is left down. */
  function focusFirst() {
    if (matchMedia("(pointer: coarse)").matches) return;
    (settings && workspace === "design" ? $("ai-prompt") : $("assistant-title")).focus({ preventScroll: true });
  }
  for (const input of [providerSel, vendorSel, endpoint]) {
    input.addEventListener("change", () => {
      typing = false;
      keyTrouble = "";
      model.value = ""; // a model of one provider means nothing to another: the new list chooses
      const next = fromForm();
      // Ollama pointed at another computer: off until its words are read and it is turned on again.
      if (settings && next && sendsAway(next) && (!sendsAway(settings) || next.endpoint !== settings.endpoint)) turnOff();
      keep(next);
      void refreshModels();
    });
  }
  model.addEventListener("change", () => keep(fromForm()));
  modelPick.addEventListener("change", () => {
    typing = modelPick.value === TYPED;
    if (typing) {
      model.value = "";
      keep(fromForm());
      model.focus();
    } else {
      model.value = modelPick.value;
      keep(fromForm());
    }
  });

  /**
   * Fills the model list for the current settings (once per provider,
   * vendor and address, unless `again`), and chooses one when none is
   * chosen yet. A failed list says why and leaves the typed name.
   */
  async function refreshModels(again = false) {
    // While it is off, only what stays on this computer is asked anything.
    const s = settings ?? (choice && !sendsAway(choice) ? choice : null);
    const key = s ? JSON.stringify({ ...s, model: undefined }) : "";
    if (key === modelsFor && !again) return render();
    closeModelsAsk?.(); // asked for the settings before these
    modelsFor = key;
    models = [];
    modelNote = "";
    const ticket = ++listing;
    if (!s || s.kind === "browser-built-in" || (s.kind === "api-key" && !(keyOrigin(s) && keys?.get(keyOrigin(s)!)))) return render();
    if (!(await mayListModels(s))) {
      if (ticket !== listing) return;
      // A no stands for these settings (`modelsFor` is kept), so it isn't asked again at every look.
      modelNote = "You chose not to send your key, so the models weren't listed. Type the model's name instead.";
      return render();
    }
    if (ticket !== listing) return;
    modelNote = "Looking for models…";
    render();
    try {
      const list = await listModels(s, { fetch: guardedFetch, keys: keys ?? undefined });
      if (ticket !== listing) return;
      models = list;
      modelNote = list.length ? "" : s.kind === "ollama" ? "Ollama has no models yet: run `ollama pull qwen2.5:1.5b`, then Look again." : "";
      const suggested = chooseModel(s, list);
      if (!s.model && suggested) return keep({ ...s, model: suggested });
    } catch (e) {
      if (ticket !== listing) return;
      modelsFor = ""; // try again next time
      modelNote = `Couldn't list the models (${(e as Error).message}). Type the model's name instead.`;
    }
    render();
  }

  // A key that says whose it is switches to that provider. It is kept, and sent, only once the AI is turned on.
  keyInput.addEventListener("input", () => {
    keyTrouble = "";
    const vendor = vendorFromKey(keyInput.value);
    if (vendor && vendorSel.value !== vendor) {
      vendorSel.value = vendor;
      model.value = "";
      return keep(fromForm());
    }
    render();
  });
  keyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) turnOn();
  });
  $("ai-key-remove").addEventListener("click", () => {
    const origin = keyOrigin(fromForm());
    if (keys && origin) keys.remove(origin);
    modelsFor = "";
    if (settings) turnOff(); // with no key there is nothing to ask
    else render();
  });

  /**
   * Looks for what can run on this computer (the browser's built-in model,
   * WebGPU for the in-browser one; Ollama at its usual address only when
   * the user asked or already uses it; nothing leaves the machine), and with
   * nothing chosen puts the first local one found in the list, still off.
   */
  async function lookAround() {
    if (looking) return;
    looking = true;
    render();
    const withOllama = ollamaAsked || (settings ?? choice)?.kind === "ollama";
    try {
      const kinds = PROVIDERS.map((p) => p.kind).filter((k) => k !== "ollama" || withOllama);
      const now = await detectProviders({}, kinds);
      // Ollama's last answer is kept when it wasn't asked this time.
      found = [...now, ...(found ?? []).filter((f) => !kinds.includes(f.kind))];
    } catch {
      found = found ?? [];
    }
    looking = false;
    const local = pickLocal(found);
    if (!settings && !choice && local) choice = { kind: local };
    render();
    await refreshModels();
  }
  $("ai-detect").addEventListener("click", async () => {
    ollamaAsked = true;
    modelsFor = "";
    $("ai-check-result").textContent = "Looking for Ollama…";
    await lookAround();
    if (settings) return;
    const there = found?.find((f) => f.kind === "ollama")?.ok === true;
    $("ai-check-result").textContent = there ? "" : "Ollama didn't answer.";
    if (!there) return;
    // Looked for on purpose, and there: it is the choice, still off, back at the top where Turn on is.
    if (choice?.kind !== "ollama") choice = { kind: "ollama" };
    typing = false;
    $<HTMLDetailsElement>("ai-more").open = false;
    render();
    el.scrollTop = 0;
    if (!matchMedia("(pointer: coarse)").matches) $("ai-turn-on").focus();
    await refreshModels();
  });

  /**
   * The fetch providers use from this panel: the first request to a remote
   * provider's origin (a hosted API, or Ollama at another computer's
   * address) waits until the user has seen exactly what it sends (the
   * address and the body; a key's header is named, not shown) and chosen
   * Send. Asking another computer's Ollama which models it has sends
   * nothing of the user's, so only a request with a body asks there
   * (`askBeforeSending`). Asking a hosted API which models a key can use
   * sends only the key: it has a yes of its own, asked beside the key, and
   * that yes never stands in for seeing the first real request.
   */
  const guardedFetch: Fetch = async (url, init) => {
    const s = settings ?? choice;
    const origin = new URL(url).origin;
    if (s && askBeforeSending(s, init) && store.get(CONSENT_KEY + origin) !== "1") {
      const only = init.body == null; // which models, or whether the key works
      const ok = await (only ? mayListModels(s) : confirmSend(url, init));
      if (!ok) throw new AIError("declined", "you chose not to send it, so nothing was sent");
      if (!only) store.set(CONSENT_KEY + origin, "1");
    }
    return fetch(url, init);
  };

  /**
   * Whether the saved key may go to its provider to ask which models it can use; asks the first time. Called before
   * the request itself, whose time limit would otherwise run while the person reads.
   */
  async function mayListModels(s: ProviderSettings): Promise<boolean> {
    const origin = keyOrigin(s);
    if (s.kind !== "api-key" || !origin || !keys?.get(origin)) return true; // no key goes anywhere
    if (store.get(CONSENT_KEY + origin) === "1" || store.get(CONSENT_KEY + MODELS_ONLY + origin) === "1") return true;
    const ok = await confirmModels(origin);
    if (ok) store.set(CONSENT_KEY + MODELS_ONLY + origin, "1");
    return ok;
  }

  /** Takes the question about the list of models away, answering no; null when it isn't up. */
  let closeModelsAsk: (() => void) | null = null;
  /** The question before a key is first sent with nothing else, beside the key. One at a time: a new one answers the last no. */
  function confirmModels(origin: string): Promise<boolean> {
    closeModelsAsk?.();
    return new Promise((resolve) => {
      const box = document.createElement("div");
      box.id = "ai-models-consent";
      box.className = "ai-consent";
      box.innerHTML = `<p>Ask <strong>${escape(origin)}</strong> which models your key can use? Only your key is sent, nothing from your project.</p><div class="ai-row"><button id="ai-models-cancel" type="button">Don't send</button><button id="ai-models-send" class="ai-main" type="button">Send my key</button></div>`;
      const done = (yes: boolean) => {
        closeModelsAsk = null;
        box.remove();
        resolve(yes);
      };
      closeModelsAsk = () => done(false);
      box.querySelector("#ai-models-send")!.addEventListener("click", () => done(true));
      box.querySelector("#ai-models-cancel")!.addEventListener("click", () => done(false));
      $("ai-models-ask").replaceChildren(box);
      // Brought into view for someone busy in the panel, never by opening it.
      if (el.contains(document.activeElement)) box.scrollIntoView({ block: "nearest" });
    });
  }

  function confirmSend(url: string, init: RequestInit): Promise<boolean> {
    return new Promise((resolve) => {
      const box = document.createElement("div");
      box.id = "ai-consent";
      box.className = "ai-consent";
      const headers = Object.keys((init.headers ?? {}) as Record<string, string>).join(", ");
      let body = String(init.body ?? "");
      try {
        body = JSON.stringify(JSON.parse(body), null, 2);
      } catch {
        // shown as it is
      }
      const how = settings?.kind === "api-key" ? `, with your key in a header (headers: ${escape(headers)})` : ` (headers: ${escape(headers)})`;
      box.innerHTML = `<p>This is the first request to <strong>${escape(new URL(url).origin)}</strong>. Exactly this will be sent to <code>${escape(url)}</code>${how}:</p><pre></pre><div class="ai-row"><button id="ai-cancel" type="button">Don't send</button><button id="ai-send" class="ai-main" type="button">Send</button></div>`;
      box.querySelector("pre")!.textContent = body;
      result.replaceChildren(box);
      box.querySelector("#ai-send")!.addEventListener("click", () => resolve(true), { once: true });
      box.querySelector("#ai-cancel")!.addEventListener("click", () => resolve(false), { once: true });
    });
  }

  /**
   * The in-browser model's download, confirmed once with its size, and
   * nothing leaves the browser before a choice (audit S13/L7). The default
   * model's size is known ahead (`inBrowserDownloadMB`), so its site hears
   * nothing until the yes; another model's size comes from the site that
   * keeps its files, and even that request waits for a yes of its own.
   */
  async function confirmDownload(s: ProviderSettings): Promise<boolean> {
    const id = s.model ?? IN_BROWSER_MODEL;
    if (store.get(`fission.ai.downloaded:${inBrowserDownloadKey(id)}`) === "1") return true;
    let mb = inBrowserDownloadMB(id);
    let about = "about ";
    if (mb === undefined) {
      if (!(await askHere(`To show you how big ${id} is before it is downloaded, SpindleLabs asks huggingface.co for the model's file list. Only that address is requested; nothing of yours is sent.`, "Ask for the size", "Not now"))) return false;
      say("Asking for the size…");
      mb = Math.round((await inBrowserDownloadSize(id)) / 1e6);
      about = "";
    }
    const ok = await askHere(`The AI model ${id} is downloaded once from huggingface.co, ${about}${mb} MB, and then runs in your browser. Download it now?`, "Download", "Not now");
    if (ok) store.set(`fission.ai.downloaded:${inBrowserDownloadKey(id)}`, "1");
    return ok;
  }
  /** A question in the answer's place; the promise is the choice. */
  function askHere(words: string, yes: string, no: string): Promise<boolean> {
    return new Promise((resolve) => {
      const box = document.createElement("div");
      box.id = "ai-download";
      box.className = "ai-consent";
      box.innerHTML = `<p></p><div class="ai-row"><button id="ai-download-no" type="button">${escape(no)}</button><button id="ai-download-yes" class="ai-main" type="button">${escape(yes)}</button></div>`;
      box.querySelector("p")!.textContent = words;
      result.replaceChildren(box);
      box.querySelector("#ai-download-yes")!.addEventListener("click", () => resolve(true), { once: true });
      box.querySelector("#ai-download-no")!.addEventListener("click", () => resolve(false), { once: true });
    });
  }

  const provider = (s: ProviderSettings) =>
    createProvider(s, {
      fetch: guardedFetch,
      keys: keys ?? undefined,
      onProgress: (fraction, text) => say(`Loading the model: ${Math.round(fraction * 100)}% (${text})`),
    });

  $("ai-check").addEventListener("click", async () => {
    const s = fromForm();
    const out = $("ai-check-result");
    if (!s) return;
    out.textContent = "";
    if (!(await mayListModels(s))) return void (out.textContent = "Not checked: you chose not to send your key, so nothing was sent.");
    out.textContent = "Checking…";
    try {
      const r = await provider(s).check();
      out.textContent = r.ok ? "Ready." : `Not ready: ${r.reason}`;
      // A list turned down earlier can be had now that the key may go.
      if (r.ok && s.kind === "api-key" && models.length === 0) void refreshModels(true);
    } catch (e) {
      out.textContent = `Not ready: ${(e as Error).message}`;
    }
  });

  /** The Design whose view draws the change waiting for Accept (live previews batch 4c), to take it away again. */
  type Previewer = { previewCommands?(commands: readonly Command[] | null): void | Promise<void> };
  let previewedIn: Previewer | null = null;
  function unpreview() {
    void previewedIn?.previewCommands?.(null);
    previewedIn = null;
    tuckedIn = null;
  }
  /**
   * The change put out of the view while the panel is closed (app hunt A6-5): with Accept and Reject out of sight the view
   * showed the preview as if it were the design. It comes back when the panel opens, if it is still waiting.
   */
  let tuckedIn: { design: Previewer; action: AIAction; at: string } | null = null;
  function discard() {
    if (pending && !pending.decided) pending.reject();
    pending = null;
    unpreview();
  }
  /**
   * Goes up each time another project takes the open one's place (a tab chosen, a file opened, a new design). An answer
   * is checked against it as well as against the project's text: two tabs can hold the very same text (two fresh boxes),
   * and an answer asked in one was previewed and accepted in the other (tabs hunt E1).
   */
  let projectsShown = 0;

  // Enter asks and Shift+Enter starts a new line, as chats do; a touch keyboard's Enter is always a new line.
  $("ai-prompt").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing || matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    if (!$<HTMLButtonElement>("ai-ask-button").disabled) $<HTMLFormElement>("ai-ask").requestSubmit();
  });
  $("ai-ask").addEventListener("submit", async (event) => {
    event.preventDefault();
    const s = settings;
    const words = $<HTMLTextAreaElement>("ai-prompt").value.trim();
    if (!s || workspace !== "design") return;
    if (words === "") return $("ai-prompt").focus();
    discard();
    const mine = ++asks;
    const wanted = () => mine === asks;
    answering = true;
    $<HTMLButtonElement>("ai-ask-button").disabled = true;
    try {
      if (s.kind === "in-browser" && !(await confirmDownload(s))) return say("Nothing was downloaded or sent.");
      showProgress({ stage: "asking", attempt: 1, fraction: 0, working: "", commands: 0 });
      // What Design says about itself (25c3): its timeline, the sizes a set_part keeps, and whether Accept changes the part or adds a body.
      const view = viewOf(host);
      // The project as the AI is told about it: an answer that arrives after the user changed it (opened a file, typed a size) was made for the old one, so it is refused, never previewed or applied.
      const asked = projectToJson(host.project());
      const askedOf = projectsShown;
      const changedWhileAsking = () => projectsShown !== askedOf || projectToJson(host.project()) !== asked;
      const offered = view.commands ?? AI_COMMANDS;
      const answer = await askForCommands(provider(s), { system: systemPrompt(view.setup, offered, view.notes), messages: [{ role: "user", content: words }] }, offered, (p) => wanted() && showProgress(p));
      if (!wanted()) return;
      if (!answer.ok) return sayTrouble(answer.error, answer.kind, answer.detail);
      // No commands: the AI says it can't do this with the commands it has (AI5c). Shown, never stood in for.
      if (answer.commands.length === 0) return showCannot(answer.explanation, answer.attempts);
      if (changedWhileAsking()) return say(CHANGED_WHILE_ASKING, true);
      const design = host.design();
      if (!design?.run) return say("DesignLab isn't open, so nothing was changed.", true);
      // What only the kernel can judge (an extrude's outline) is asked before the preview, so a change that can't be made is never offered (AI7c).
      const problem = await design.check?.(answer.commands);
      if (!wanted()) return;
      if (changedWhileAsking()) return say(CHANGED_WHILE_ASKING, true);
      if (problem) return say(`That can't be done: ${problem} Nothing was changed.`, true);
      const shown = previewOf(view, answer.commands, currentUnit(document));
      const { before } = shown;
      const action = proposeAction(answer.commands, {
        label: shown.label,
        history: host.history,
        run: (c) => void design.run!(c),
        current: () => ({ ...before }),
        // Undo and Redo set Design up afresh, leaving `design` unmounted even when the saved text is the same again: that counts as a change, so Accept is refused rather than run on a Design no longer on screen.
        state: () => (host.design() === design ? projectToJson(host.project()) : "Design was set up again"),
      });
      pending = action;
      showProgress({ stage: "checking", attempt: answer.attempts, fraction: PREVIEWING, working: answer.explanation, commands: answer.commands.length }, "Making the preview…");
      showPreview(action, await action.preview(), shown.rows, shown.adds, answer.attempts, answer.explanation);
      // The change drawn in the view too, as Accept would leave the design (live previews batch 4c, Ben's rule of 16 Dec 2026).
      if (shown.rows.length > 0 && pending === action && !action.decided) {
        previewedIn = design;
        void design.previewCommands?.(answer.commands);
      }
    } catch (e) {
      if (wanted()) say((e as Error).message, true);
    } finally {
      if (wanted()) answering = false;
      render(); // Ask on again, unless something else turned it off
    }
  });

  /**
   * The bar while the AI answers (AI5c2): the stage, an estimate as a bar
   * and a number (never 100%: that is the preview itself), and the working
   * out as it is written. Built once per answer and updated in place, so
   * it doesn't flicker; anything else shown in the result area (the
   * in-browser model's loading) replaces it until the next update.
   */
  function showProgress(p: Progress, label = stageLabel(p)) {
    let box = document.getElementById("ai-progress");
    if (!box || !result.contains(box)) {
      box = document.createElement("div");
      box.id = "ai-progress";
      box.className = "ai-progress";
      box.setAttribute("role", "progressbar");
      box.setAttribute("aria-valuemin", "0");
      box.setAttribute("aria-valuemax", "100");
      box.innerHTML = `<p class="ai-progress-stage"></p><div class="ai-progress-track"><div class="ai-progress-fill"></div></div><p class="ai-progress-note">An estimate: the AI can't know how long its answer will be.</p>`;
      result.replaceChildren(box);
    }
    const percent = Math.min(99, Math.round(p.fraction * 100));
    box.setAttribute("aria-valuenow", String(percent));
    box.setAttribute("aria-valuetext", `${label} About ${percent}%.`);
    box.querySelector(".ai-progress-stage")!.textContent = `${label} ${percent}%`;
    (box.querySelector(".ai-progress-fill") as HTMLElement).style.width = `${percent}%`;
    const shown = box.querySelector(".ai-working");
    if (p.working === "") shown?.remove();
    else if (shown) shown.querySelector(".ai-working-text")!.textContent = p.working;
    else box.append(working(p.working));
    // Until its first words arrive, lines shimmer where they will be (@fission/ui skeleton.ts; unseen if they come within 200 ms).
    const waiting = box.querySelector(":scope > .skeleton");
    if (p.working === "" && p.stage !== "checking") waiting ?? box.append(skeleton(document, "lines", "Waiting for the AI's first words"));
    else waiting?.remove();
  }

  /** What the AI is doing now, in words. */
  function stageLabel(p: Progress): string {
    const again = p.attempt === 2 ? "Second try: " : "";
    if (p.stage === "asking") return p.attempt === 2 ? "The first answer couldn't be used. Asking again…" : "Asking the AI…";
    if (p.stage === "commands") return `${again}Writing the commands${p.commands > 0 ? ` (${p.commands} so far)` : ""}…`;
    if (p.stage === "working") return `${again}Writing its working out…`;
    return `${again}Checking the answer…`;
  }

  /** The AI's working out, as plain text (it is untrusted), or a note that it gave none. */
  function working(explanation: string): HTMLElement {
    const block = document.createElement("div");
    block.className = "ai-working";
    block.innerHTML = `<p class="ai-working-title">Working out</p><p class="ai-working-text"></p>`;
    const text = block.querySelector(".ai-working-text")!;
    text.textContent = explanation || "The AI gave no working out for this answer.";
    text.classList.toggle("ai-working-none", explanation === "");
    return block;
  }

  /** An honest "can't do that yet": the AI sent no commands and says why. Nothing to accept. */
  function showCannot(explanation: string, attempts: 1 | 2) {
    const box = document.createElement("div");
    box.id = "ai-cannot";
    box.className = "ai-preview ai-cannot";
    box.innerHTML = `<p class="ai-label">The AI can't do this yet.</p><p class="ai-note"></p>`;
    box.querySelector(".ai-label")!.after(working(explanation));
    box.querySelector(".ai-note")!.textContent = `Nothing was changed.${attempts === 2 ? " The first answer couldn't be used; this is the second." : ""}`;
    result.replaceChildren(box);
  }

  function showPreview(action: AIAction, preview: Preview, rows: readonly PreviewRow[], adds: string | null, attempts: 1 | 2, explanation: string) {
    const box = document.createElement("div");
    box.id = "ai-preview";
    box.className = "ai-preview";
    const sizeShown = (parameter: string, value: unknown) => sizeShownIn(parameter, value, currentUnit(document));
    box.innerHTML = `<p class="ai-label"></p>
      <table>${rows.map((c) => `<tr data-param="${escape(c.parameter)}"><th>${escape(c.parameter)}</th><td>${escape(sizeShown(c.parameter, c.before ?? "—"))}</td><td>→</td><td>${escape(sizeShown(c.parameter, c.after))}</td></tr>`).join("")}</table>
      <p class="ai-note"></p>
      <details><summary>The exact commands</summary><pre></pre></details>
      <div class="ai-row"><button id="ai-reject" type="button">Reject</button><button id="ai-accept" class="ai-main" type="button">Accept</button></div>`;
    box.querySelector(".ai-label")!.textContent = rows.length ? `${preview.label}` : "No change: the part is already like that.";
    // The working out comes before what would change (docs/ai.md, "Full working out").
    box.querySelector(".ai-label")!.after(working(explanation));
    const added = adds === null ? "" : ` Accept adds ${adds}; nothing already in the timeline changes.`;
    box.querySelector(".ai-note")!.textContent = `Nothing has changed yet.${added}${attempts === 2 ? " The first answer couldn't be used; this is the second." : ""}`;
    box.querySelector("pre")!.textContent = JSON.stringify(action.commands, null, 2);
    (box.querySelector("#ai-accept") as HTMLButtonElement).disabled = rows.length === 0;
    result.replaceChildren(box);
    box.querySelector("#ai-accept")!.addEventListener("click", async () => {
      unpreview(); // Accept's own rebuild draws the change from here
      try {
        await action.accept();
        say(`Done: ${preview.label}. Undo takes it back in one step.`);
      } catch (e) {
        say((e as Error).message, true);
      }
      pending = null;
    });
    box.querySelector("#ai-reject")!.addEventListener("click", () => {
      action.reject();
      pending = null;
      unpreview();
      say("Rejected: nothing was changed.");
    });
  }

  render();
  return {
    /** The panel was opened: look for what can run here (once per page; Look again repeats it). */
    opened() {
      if (!found) void lookAround();
      focusFirst();
      const tucked = tuckedIn;
      tuckedIn = null;
      if (tucked !== null && pending === tucked.action && !tucked.action.decided && host.design() === tucked.design && projectToJson(host.project()) === tucked.at) {
        previewedIn = tucked.design;
        void tucked.design.previewCommands?.(tucked.action.commands);
      }
    },
    /** The panel was closed: a change waiting for Accept is taken off the view (its Accept and Reject are out of sight), kept to come back. */
    closed() {
      if (previewedIn === null || pending === null || pending.decided) return;
      const design = previewedIn;
      void design.previewCommands?.(null);
      previewedIn = null;
      tuckedIn = { design, action: pending, at: projectToJson(host.project()) }; // a design changed meanwhile gets no preview back (Accept would refuse it)
    },
    /**
     * Another project is on screen in place of the one the AI was asked about: an answer still coming is refused when
     * it arrives, and a preview waiting for Accept goes, with words (tabs hunt E1).
     */
    projectReplaced() {
      projectsShown++;
      if (pending === null) return;
      discard();
      say("Another design is on screen now, so the AI's suggestion for the last one was dropped. Nothing was changed.");
    },
    /** Points the panel at the active workspace. */
    show(id: WorkspaceId) {
      if (id !== workspace) discard();
      workspace = id;
      render();
    },
  };
}
