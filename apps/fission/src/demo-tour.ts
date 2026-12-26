// The ?demo tour (Ben, 2026-12-10): a showpiece design (a racing drone frame, packages/testing demo-drone.ts, shipped
// as src/demo/drone.spindle) opened and walked through one timeline step at a time, with a plain-words caption for each,
// so someone who has never used CAD can watch how a real part is built.
//
// Nothing is faked: the tour presses the app's own controls as a person would (the timeline's playback buttons, an
// item's Edit feature with a number typed and OK, Undo, TestLab's Run, File ▾'s Export STL), and the design, the
// rebuilds, the bend test and the file are the real kernel's. Every press is an ordinary undo step.
//
// The camera glides between views (about 0.8 s, eased, at once under reduced motion: the viewport's `glideToView`);
// the card sits over the top of the 3D view, never over its bottom bars or the timeline; Escape or × ends the tour.

import { KernelClient, type KernelCalls, type Project, type RepresentationRegistry, type SharedViewport } from "@fission/core";
import { STAGE_WORDS } from "@fission/simulate";
import { startDemoTestAside, startDemoTestEarly } from "./demo-early-test.ts";
import { buttonToward, countWords, DEMO_STEPS, helperFits, patternCountOf, placeOf, testDone, TEST_OPENING, testWaitWords, timelineOf, type DemoStep } from "./demo-steps.ts";
import { BOTTOM_BAR, noticeBottom } from "./notice-place.ts";
import "./styles/demo-tour.css";

/** The file name the demo's project opens under. */
export const DEMO_FILE = "Racing drone frame.spindle";
/** How long the camera takes between views, in ms. */
export const GLIDE_MS = 800;
/** How long Play rests on a step once its work is done, in ms. */
export const PLAY_REST_MS = 5500;
/** The longest one rebuild may take before the tour gives up on a step and says so, in ms. */
export const REBUILD_WAIT_MS = 30_000;
/** Step 12 gives up after this many quarter seconds with no stage from TestLab and no result: 15 s. */
const QUIET_LIMIT = 60;

/** What the tour needs from the shell. */
export interface TourHost {
  /** The project open now. */
  project(): Project;
  /** The main pane's viewport. */
  viewport: SharedViewport;
  /** Frames the main pane's view in the strip above `top` (client y), or the whole of it again with null. */
  cover(top: number | null): void;
  /** Opens the demo's project in place of the one open (as File ▾ Open does). */
  openDemo(): void;
  /** Shows a workspace by its link (#design, #simulate). */
  showPage(page: "design" | "simulate"): void;
  /** The app's kernel and representations: step 12's test is started early on them, as TestLab's Run would (demo-early-test.ts). */
  kernel: KernelCalls;
  representations: RepresentationRegistry;
  /**
   * A helper kernel for step 12's test, worked out as the demo opens (demo-early-test.ts startDemoTestAside); null where
   * this computer can't spare one, and the test then starts at step 11 on the app's kernel. Default: a fresh
   * KernelClient where `helperFits`.
   */
  helper?: () => KernelClient | null;
  /**
   * Design's lender (its `registerRepresentations`), which builds the frame on the helper as TestLab's Run builds it on
   * the app's kernel. Passed in by the app, so this lazily loaded tour doesn't import Design itself (that split Design
   * out of the app's own script). Without it there is no helper.
   */
  lendDesign?: (registry: RepresentationRegistry, kernel: KernelCalls) => void;
  /** Seconds before step 12 offers to skip its test (SKIP_AFTER_S; its browser check makes it short). */
  skipAfterS?: number;
}

/** How long step 12 waits before it offers to skip the test, in seconds: an old computer can take a minute and more. */
export const SKIP_AFTER_S = 20;

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Waits until `ready()` holds, checking each frame; refuses after `ms` with `what`. While `excused()` holds the time
 * doesn't run: the kernel is busy with step 12's test, started early, which a rebuild then waits behind.
 */
async function until(ready: () => boolean, what: string, ms = REBUILD_WAIT_MS, excused = () => false): Promise<void> {
  let end = performance.now() + ms;
  while (!ready()) {
    if (excused()) end = performance.now() + ms;
    if (performance.now() > end) throw new Error(`${what} took too long`);
    await frame();
  }
}

/** Waits for Design to finish the rebuild a press started (two frames for it to start, then its view's flag). */
async function rebuilt(excused?: () => boolean): Promise<void> {
  await frame();
  await frame();
  await until(() => document.getElementById("viewport")?.dataset.rebuilding !== "true", "The rebuild", REBUILD_WAIT_MS, excused);
}

/** Presses a control as a person's click does; refuses in words when it isn't there. */
function press(selector: string, what: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  if (el === null) throw new Error(`${what} isn't on the page`);
  el.click();
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** The tour's card and its player. `start()` offers it (the Watch the tour card); `play()` starts at step 0. */
export function demoTour(host: TourHost) {
  let card: HTMLElement | null = null;
  let at = 0;
  let playing = false;
  let busy = false;
  /** Step 12's verdict in TestLab's words, once it is in. */
  let result: string | null = null;
  let ended = true;
  let sixArms = false;
  /** The undo step step 11's OK recorded (its button's words then), for sixArmsOff to check it is still the last. */
  let sixArmsStep: string | null = null;
  let ticket = 0;
  /** Step 12's test started early (as step 11 is read): still working, and the watch that drops it if the design is edited. */
  let earlyWorking = false;
  let earlyWatch: ReturnType<typeof setInterval> | null = null;
  /** Step 12's test on a helper kernel, started as the demo opens: working, its answer kept, or none (never, dropped, failed). */
  let aside: "working" | "kept" | null = null;
  let asideTicket = 0;
  const makeHelper = host.helper ?? (() => (helperFits() ? new KernelClient() : null));

  /**
   * The person starting something of their own while the early test works (an edit waits behind the kernel, so the
   * design itself changes only once the test is done): typing in any field, a press of a button, link or menu item, or
   * a key (a shortcut), anywhere but the tour's card and the view's own controls. Only the person's own (trusted)
   * input: the tour's presses are the page's own clicks. Turning the view round (a drag in the 3D view) is not.
   */
  const personActs = (e: Event) => {
    if (!earlyWorking || !e.isTrusted || !(e.target instanceof Element) || e.target.closest("#demo-tour, #demo-tour-offer, #view-controls")) return;
    if (e.type === "keydown") {
      const key = (e as KeyboardEvent).key;
      if (["Shift", "Control", "Alt", "Meta", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) return;
    } else if (e.type === "click" && !e.target.closest("button, a, [role=menuitem], [role=button], input, select, summary")) return;
    dropEarly();
  };
  const ACTS = ["input", "change", "click", "keydown"] as const;

  /**
   * Starts step 12's stress test now, on the four-armed frame `fourArms` (the design as step 11 found it), so step 12's
   * Run finds the answer waiting. The kernel does one call at a time, so it starts only once step 11's six arms are
   * built, and the design's rebuild for step 12 (Undo) waits behind it. Dropped (the kernel let go, if it still works)
   * when the design becomes anything but the four arms or step 11's six, or the tour goes to another step or ends.
   */
  function startEarly(fourArms: Project) {
    dropEarly();
    const words = (p: Project) => JSON.stringify(p.workspaces.design);
    const allowed = new Set([words(fourArms), words(host.project())]);
    let seen = host.project().workspaces.design;
    earlyWatch = setInterval(() => {
      const now = host.project().workspaces.design;
      if (now === seen) return;
      seen = now;
      if (!allowed.has(JSON.stringify(now))) dropEarly();
    }, 250);
    for (const type of ACTS) document.addEventListener(type, personActs, true);
    earlyWorking = true;
    const mine = earlyWatch;
    void startDemoTestEarly(host.kernel, host.representations, fourArms, () => earlyWatch === mine)
      .catch(() => false)
      .finally(() => earlyWatch === mine && (earlyWorking = false));
  }

  /**
   * Starts step 12's stress test now on a helper kernel (the demo just opened: the frame as step 12 tests it), so it
   * works while the steps are read and the app's kernel stays free for their rebuilds. The design may change meanwhile
   * (the steps move the marker, step 11 makes six arms): the answer is used only by a Run on the very same body. Dropped
   * when the tour ends, the person acts for themselves, or step 12's Run has used it.
   */
  function startAside() {
    dropEarly();
    const lend = host.lendDesign;
    if (!lend) return;
    const helper = makeHelper();
    if (helper === null) return;
    const now = host.project();
    const frameNow: Project = { ...now, workspaces: { ...now.workspaces } };
    for (const type of ACTS) document.addEventListener(type, personActs, true);
    earlyWorking = true;
    aside = "working";
    const mine = ++asideTicket;
    void startDemoTestAside(host.kernel, helper, lend, frameNow, () => asideTicket === mine)
      .catch(() => false)
      .then((kept) => {
        if (asideTicket !== mine) return;
        earlyWorking = false;
        aside = kept ? "kept" : null;
        if (!kept) for (const type of ACTS) document.removeEventListener(type, personActs, true);
      });
  }

  /** The early test's stage in TestLab's words ("" before its first). */
  function stageWords(): string {
    const stage = host.kernel.earlyTestStage?.() ?? null;
    return stage === null ? "" : STAGE_WORDS[stage];
  }

  /** Lets step 12's early test go (see startEarly); one step 12's Run already waits on is the Run's own, and goes on. */
  function dropEarly() {
    for (const type of ACTS) document.removeEventListener(type, personActs, true);
    if (earlyWatch !== null) clearInterval(earlyWatch);
    earlyWatch = null;
    earlyWorking = false;
    asideTicket++; // a helper still building the frame stops there (and is closed)
    aside = null;
    host.kernel.dropEarlyTest?.(); // closes a helper at work
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || ended) return;
    // An open menu or box takes its own Escape.
    if (document.querySelector('.menu-button-toggle[aria-expanded="true"], #menu-toggle[aria-expanded="true"], dialog[open]')) return;
    e.preventDefault();
    e.stopPropagation();
    end();
  };

  function end() {
    dropEarly();
    if (sixArms) closePattern();
    ended = true;
    playing = false;
    ticket++;
    card?.remove();
    card = null;
    document.body.classList.remove("demo-tour-on");
    document.removeEventListener("keydown", onKey, true);
    removeEventListener("resize", place);
    sheets?.disconnect();
    sheets = null;
    coverFor(null);
  }

  let covered = false;
  /** Frames the view above step 12's card on a phone; null gives the whole view back, once. */
  function coverFor(top: number | null) {
    if (top === null && !covered) return;
    covered = top !== null;
    host.cover(top);
  }

  /** Watches what moves the card (see place): the phone's sheets and the view's own size. */
  let sheets: { disconnect(): void } | null = null;
  /** The phone layout, where TestLab's panel is a sheet over the view. */
  const phone = () => window.matchMedia("(max-width: 640px)").matches;
  const sheetOpen = () => document.getElementById("workspace")?.dataset.properties === "open";
  /** On a phone, puts TestLab's sheet away, so the frame and its colours show; its pill opens it again. */
  function sheetAway() {
    if (phone() && sheetOpen()) document.getElementById("properties-toggle")?.click();
  }

  /**
   * Keeps the card over the top of the 3D view: never over its foot (the view's bars, the timeline). The last two
   * steps on a phone are the other way up, the card just above those bars and the frame in the room over it.
   */
  function place() {
    const view = document.getElementById("viewport")?.getBoundingClientRect();
    if (!card || !view) return;
    card.style.bottom = "";
    card.dataset.at = "top";
    if (phone() && !ended && ["testlab", "finish"].includes(DEMO_STEPS[at].action) && !sheetOpen()) {
      const foot = noticeBottom(innerHeight, [...document.querySelectorAll(BOTTOM_BAR)].map((b) => b.getBoundingClientRect()));
      if (foot !== null) {
        card.dataset.at = "foot";
        card.style.top = "auto";
        card.style.bottom = `${foot}px`;
        card.style.left = "8px";
        card.style.maxWidth = `${innerWidth - 16}px`;
      }
      // Where that leaves no room for the frame (a small phone), it is at the top as in every other step.
      const from = legendBox()?.bottom ?? document.getElementById("panel-toggles")?.getBoundingClientRect().bottom ?? view.top;
      if (foot !== null && card.getBoundingClientRect().top >= from + 100) {
        // The frame in the middle of the room between the view's key (or its buttons) and the card. A sheet just shut gives the whole view back a frame later (sheet-cover.ts), so this comes after.
        const mine = ticket;
        setTimeout(() => {
          if (!card || mine !== ticket || card.dataset.at !== "foot") return;
          coverFor(from + card.getBoundingClientRect().top - view.top);
        }, 100);
        return;
      }
    }
    card.style.bottom = "";
    card.dataset.at = "top";
    coverFor(null);
    // Over TestLab's open sheet, under the pill that shuts it again.
    const pills = phone() && !ended && DEMO_STEPS[at].action === "testlab" && sheetOpen() ? document.getElementById("panel-toggles")?.getBoundingClientRect().bottom : undefined;
    const top = Math.max(8, pills ?? view.top + 8);
    const left = Math.max(8, view.left + 8);
    const width = Math.max(220, Math.min(380, view.width - 16));
    // Beside the view's key ("Red dot: biggest stress"), or under it where there is no room beside it.
    const key = phone() ? null : legendBox();
    const beside = key === null || key.left >= left + width ? width : key.left - 8 - left;
    card.style.left = `${left}px`;
    card.style.maxWidth = `${beside >= 280 ? beside : width}px`;
    const under = beside >= 280 ? top : key!.bottom + 8;
    // Never onto the view's own bar for it (a phone held sideways).
    const bar = document.getElementById("view-controls")?.getBoundingClientRect();
    card.style.top = `${under + card.offsetHeight + 8 <= (bar && bar.height > 0 ? bar.top : innerHeight) ? under : top}px`;
  }

  /** Where the view's key is, while it shows one. */
  function legendBox(): DOMRect | null {
    const box = document.querySelector("#viewport .overlay-legend:not([hidden])")?.getBoundingClientRect();
    return box && box.height > 0 ? box : null;
  }

  /** Makes the card: heading, caption, the step count and its buttons. */
  function makeCard(): HTMLElement {
    const c = el("section", "demo-tour-card");
    c.id = "demo-tour";
    c.setAttribute("role", "dialog");
    c.setAttribute("aria-label", "Tour of the drone frame");
    c.setAttribute("aria-live", "polite");
    const head = el("div", "demo-tour-head");
    const count = el("span", "demo-tour-count");
    count.id = "demo-tour-count";
    const close = el("button", "demo-tour-close", "×");
    close.type = "button";
    close.id = "demo-tour-close";
    close.title = "End the tour (Esc)";
    close.setAttribute("aria-label", "End the tour");
    close.addEventListener("click", end);
    const title = el("h2", "demo-tour-title");
    title.id = "demo-tour-title";
    head.append(title, close);
    const caption = el("p", "demo-tour-caption");
    caption.id = "demo-tour-caption";
    const status = el("p", "demo-tour-status");
    status.id = "demo-tour-status";
    const extra = el("div", "demo-tour-extra");
    extra.id = "demo-tour-extra";
    const buttons = el("div", "demo-tour-buttons");
    const back = el("button", "demo-tour-back", "Back");
    back.type = "button";
    back.id = "demo-tour-back";
    back.addEventListener("click", () => ((playing = false), go(at - 1)));
    const playButton = el("button", "demo-tour-play", "Play");
    playButton.type = "button";
    playButton.id = "demo-tour-play";
    playButton.addEventListener("click", () => {
      playing = !playing;
      show();
      if (playing && !busy) void rest(ticket);
    });
    const next = el("button", "demo-tour-next", "Next");
    next.type = "button";
    next.id = "demo-tour-next";
    next.addEventListener("click", () => ((playing = false), go(at + 1)));
    // The last step's two, in place of Play and Next.
    const again = el("button", "demo-tour-again", "Watch again");
    again.type = "button";
    again.id = "demo-tour-again";
    again.addEventListener("click", () => go(0));
    const fresh = el("button", "demo-tour-fresh", "Start my own design");
    fresh.type = "button";
    fresh.id = "demo-tour-fresh";
    fresh.addEventListener("click", () => {
      end();
      press("#file-menu", "File ▾");
      press("#start-fresh", "New");
    });
    buttons.append(count, back, playButton, next, again, fresh);
    c.append(head, caption, extra, status, buttons);
    return c;
  }

  /** Draws the card for step `at`. */
  function show(status = "") {
    if (!card) return;
    const step = DEMO_STEPS[at];
    const $ = (id: string) => card!.querySelector<HTMLElement>(`#${id}`)!;
    $("demo-tour-count").textContent = countWords(at);
    if ($("demo-tour-title").textContent !== step.title) {
      // The words fade in afresh for each step (styles: off under reduced motion).
      for (const id of ["demo-tour-title", "demo-tour-caption"]) {
        const e = $(id);
        e.classList.remove("demo-tour-fade");
        void e.offsetWidth;
        e.classList.add("demo-tour-fade");
      }
    }
    $("demo-tour-title").textContent = step.title;
    $("demo-tour-caption").textContent = step.action === "testlab" && result !== null ? testDone(result) : step.caption;
    $("demo-tour-status").textContent = status;
    card.dataset.step = String(at);
    card.dataset.busy = String(busy);
    (card.querySelector("#demo-tour-back") as HTMLButtonElement).disabled = at === 0 || busy;
    const last = step.action === "finish";
    card.dataset.last = String(last);
    const next = card.querySelector("#demo-tour-next") as HTMLButtonElement;
    const hadFocus = document.activeElement !== null && next.parentElement!.contains(document.activeElement);
    next.disabled = busy;
    const playButton = card.querySelector("#demo-tour-play") as HTMLButtonElement;
    playButton.textContent = playing ? "Pause" : "Play";
    for (const b of [playButton, next]) b.hidden = last;
    for (const id of ["demo-tour-again", "demo-tour-fresh"]) (card.querySelector(`#${id}`) as HTMLButtonElement).hidden = !last;
    if (last && !busy && (hadFocus || document.activeElement === document.body)) card.querySelector<HTMLElement>("#demo-tour-fresh")!.focus({ preventScroll: true });
    const extra = $("demo-tour-extra");
    // Step 12's offer to skip stays while the test works (offerSkip); every other step's buttons are drawn afresh.
    if (!(step.action === "testlab" && busy && extra.querySelector("#demo-tour-skip"))) extra.replaceChildren();
    if (step.action === "finish" && !busy) {
      window.dispatchEvent(new CustomEvent("spindle-count", { detail: "tour-finished" })); // counted once a page (usage-counts.ts)
      const exportButton = el("button", "demo-tour-link", "Save this frame for a 3D printer (STL)");
      exportButton.type = "button";
      exportButton.id = "demo-tour-export";
      exportButton.addEventListener("click", () => {
        press("#file-menu", "File ▾");
        press("#file-export-stl", "Export STL");
      });
      extra.append(exportButton);
    }
  }

  /** Moves the marker to step `step`'s place by the playback buttons, one press (and rebuild) at a time. */
  async function markerTo(step: DemoStep) {
    for (let presses = 0; presses < 80; presses++) {
      const { labels, marker } = timelineOf(host.project());
      const target = placeOf(step, labels);
      const button = buttonToward(marker, target, labels.length);
      if (button === null) return;
      press(`#timeline [data-button="${button}"]`, "The timeline's playback button");
      await rebuilt();
    }
    throw new Error("The timeline's marker didn't reach its place");
  }

  /** Opens the pattern's own Edit feature panel from its timeline item, as a right-click and Edit feature do. */
  async function openPattern() {
    const { ids, labels } = timelineOf(host.project());
    const id = ids[labels.indexOf("Four arms")];
    const item = document.querySelector<HTMLElement>(`#timeline [data-item="${id}"]`);
    if (!item) throw new Error("The pattern isn't on the timeline");
    const r = item.getBoundingClientRect();
    item.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }));
    await until(() => (document.getElementById("row-menu") as HTMLDialogElement | null)?.open === true || document.getElementById("row-menu-edit") !== null, "The pattern's menu", 5000);
    press("#row-menu-edit", "Edit sizes");
    await until(() => patternOpen(), "The pattern's panel", 5000);
  }

  /** The pattern's Edit feature panel is on screen. */
  function patternOpen(): boolean {
    return document.getElementById("pattern-count3") !== null && (document.getElementById("pattern-panel")?.hidden ?? true) === false;
  }

  /** Closes the pattern's panel with its Cancel (step 11 leaves it open to show the 6), changing nothing. */
  function closePattern() {
    if (patternOpen()) document.getElementById("pattern-cancel")?.click();
  }

  /** Step 11's edit: the pattern's count typed as 6 in its own Edit feature panel, and OK; then the panel opened again so the 6 stays in view until the step is left. */
  async function sixArmsOn(mine: number) {
    // The tour ended (Escape, its x) or moved on during a wait (app hunt A6-4): it stops there and changes nothing more.
    const gone = () => mine !== ticket;
    await openPattern();
    if (gone()) return closePattern();
    const count = document.getElementById("pattern-count3") as HTMLInputElement;
    await sleep(500); // seen before it changes
    if (gone()) return closePattern();
    count.value = "6";
    count.dispatchEvent(new Event("input", { bubbles: true }));
    count.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(700);
    await until(() => gone() || !(document.getElementById("pattern-ok") as HTMLButtonElement | null)?.disabled, "The pattern's preview", 10_000);
    if (gone()) return closePattern(); // its Cancel: the count typed is never recorded
    press("#pattern-ok", "OK");
    // OK waits for the kernel's check before the edit lands: wait for the edit itself, then its rebuild.
    await until(() => armCount() === 6 && (document.getElementById("pattern-panel")?.hidden ?? true) !== false, "The six arms", REBUILD_WAIT_MS);
    sixArms = true;
    sixArmsStep = undoStep(); // the undo step OK recorded, so sixArmsOff undoes that step and no other
    await rebuilt();
    if (gone()) return;
    // On a phone the panel is a sheet over the arms it made: it stays shut, and the card has said the numbers.
    if (phone()) return sheetAway();
    // OK closes the panel and Properties takes its place; open it again so the 6 stays on screen (Ben, 10 Dec).
    await openPattern();
    if (gone()) closePattern();
  }

  /** What Undo would take back now, as its button says it (main.ts showUndoRedo's data-project-step). */
  function undoStep(): string | null {
    return document.getElementById("undo")?.dataset.projectStep ?? null;
  }

  /** Puts the four arms back with Undo, when step 11 changed them. */
  async function sixArmsOff() {
    if (!sixArms) return;
    sixArms = false;
    host.showPage("design");
    await until(() => document.body.dataset.activeWorkspace === "design", "Design", 5000);
    // With a tool open, Undo only cancels the tool: close the panel first, then Undo takes the 6 back.
    closePattern();
    await until(() => !patternOpen(), "The pattern's panel closed", 5000);
    // A step of the person's own came after the six arms (a box inserted at step 11): Undo would take that back, not
    // the arms (app hunt A6-4), so the arms are left and the card says so.
    const step = sixArmsStep;
    sixArmsStep = null;
    if (step === null || undoStep() !== step) throw new Error("The six arms were left as they are: Undo would take back your own change first");
    press("#undo", "Undo");
    await until(() => armCount() === 4, "The four arms back", REBUILD_WAIT_MS);
    await rebuilt(() => earlyWorking);
  }

  /** How many arms the pattern's item makes now, from its summary's first number (null when it isn't there). */
  function armCount(): number | null {
    return patternCountOf(host.project(), "Four arms");
  }

  /**
   * Step 12: TestLab with the study the design came with, and Run. The card says what is happening the whole time, where
   * the eye already is (Ben, website bug hunt 2026-12-11: "Building…" for 15 s and more, and TestLab's own "Solving…" sat
   * below the fold): TestLab's own stage words and the seconds so far (testWaitWords). It waits as long as TestLab says
   * it is still working; it gives up only when TestLab has stopped with no result, and says why.
   */
  async function runTest(mine: number, since?: number) {
    show(TEST_OPENING);
    host.showPage("simulate");
    await until(() => document.body.dataset.activeWorkspace === "simulate", "TestLab", REBUILD_WAIT_MS);
    // On a phone the set-up is numbered steps: Run lives in its own.
    const runStep = document.querySelector<HTMLElement>('[data-testlab="step-run"]');
    if (runStep && document.querySelector('.testlab-steps > li[data-step="run"]')?.getAttribute("data-open") !== "true") runStep.click();
    await until(() => document.querySelector('button[data-testlab="run"]') !== null, "TestLab's Run", REBUILD_WAIT_MS);
    if (mine !== ticket) return;
    if (document.querySelector(".testlab-results") === null) press('button[data-testlab="run"]', "Run");
    sheetAway();
    // Seconds from Run, or from Next when the test was already under way (started early) and the card counted from there.
    const started = since ?? performance.now();
    const stageNow = () => document.querySelector(".testlab-page-progress")?.textContent?.trim() ?? "";
    let quiet = 0;
    for (;;) {
      if (mine !== ticket) return;
      if (document.querySelector(".testlab-results") !== null) return;
      const stage = stageNow();
      // No stage and no result for 15 s: it stopped (TestLab names no stage for the first few seconds after Run, while it
      // gathers the part; a slow computer takes longer).
      quiet = stage === "" ? quiet + 1 : 0;
      if (quiet > QUIET_LIMIT || /^Not run|^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? "")) {
        const why = document.querySelector(".testlab-page-status")?.textContent?.trim();
        throw new Error(`The stress test didn't give a result${why ? `: ${why}` : ""}`);
      }
      const seconds = (performance.now() - started) / 1000;
      show(testWaitWords(stage, seconds));
      if (seconds >= (host.skipAfterS ?? SKIP_AFTER_S)) offerSkip();
      await sleep(250);
    }
  }

  /**
   * Step 12 taking long (an old computer): says so plainly, and offers to skip to the end. Skip is TestLab's own Cancel
   * (the test stopped, nothing shown as a result), then the last step.
   */
  function offerSkip() {
    const extra = card?.querySelector<HTMLElement>("#demo-tour-extra");
    if (!extra || extra.querySelector("#demo-tour-skip")) return;
    const note = el("p", "demo-tour-slow", "This computer is taking a while: the test is worked out here, on your computer, by the real solver. Wait for it, or skip to the end.");
    note.id = "demo-tour-slow";
    const skip = el("button", "demo-tour-action", "Skip the test");
    skip.type = "button";
    skip.id = "demo-tour-skip";
    skip.addEventListener("click", () => {
      document.querySelector<HTMLElement>('[data-testlab="cancel"]')?.click();
      dropEarly();
      busy = false;
      void go(DEMO_STEPS.length - 1);
    });
    extra.append(note, skip);
  }

  /** Shows step `to`: undoes step 11's edit when leaving it, moves the marker, glides the camera, does its action. */
  async function go(to: number) {
    if (to < 0 || to >= DEMO_STEPS.length || busy) return;
    const mine = ++ticket;
    at = to;
    busy = true;
    result = null;
    place();
    show("Building…");
    // Step 12's test started early is for step 12 alone: one on the helper is kept through the steps before it.
    const testAt = DEMO_STEPS.findIndex((s) => s.action === "testlab");
    if (DEMO_STEPS[to].action !== "testlab" && (aside === null || to > testAt)) dropEarly();
    try {
      const step = DEMO_STEPS[to];
      // Step 12 with its test already under way (started as step 11 was read): the design's Undo waits behind it, and
      // the card says the test's own stage and the seconds meanwhile, as it does once TestLab runs.
      const pressed = performance.now();
      const saying = step.action === "testlab" && earlyWorking ? setInterval(() => mine === ticket && earlyWorking && show(testWaitWords(stageWords(), (performance.now() - pressed) / 1000)), 250) : null;
      try {
        if (step.action !== "six-arms") await sixArmsOff();
      } finally {
        if (saying !== null) clearInterval(saying);
      }
      if (step.action !== "testlab") {
        host.showPage("design");
        await until(() => document.body.dataset.activeWorkspace === "design", "Design", 5000);
      }
      if (step.action !== "testlab") await markerTo(step);
      if (mine !== ticket) return;
      host.viewport.glideToView?.(step.view, GLIDE_MS) ?? host.viewport.setView(step.view);
      if (step.action === "six-arms" && !sixArms) {
        // Design changes the open project in place (its workspaces' data): the four arms are kept as they are now.
        const now = host.project();
        const fourArms: Project = { ...now, workspaces: { ...now.workspaces } };
        await sixArmsOn(mine);
        // Already under way (or done) on the helper since the demo opened; else started now, on the app's kernel.
        if (mine === ticket && aside === null) startEarly(fourArms);
      }
      if (step.action === "testlab") {
        await runTest(mine, saying !== null ? pressed : undefined);
        if (mine === ticket) dropEarly(); // used by the Run, or not this design's: either way not kept
        if (mine !== ticket) return;
        result = document.querySelector(".testlab-results-verdict")?.textContent?.trim() ?? "";
        sheetAway();
        place();
      }
      if (step.action === "six-arms" || step.action === "testlab") host.viewport.glideToView?.(step.view, GLIDE_MS);
      if (mine !== ticket) return;
      busy = false;
      show();
      place(); // with its last words in
      if (playing) void rest(mine);
    } catch (e) {
      if (mine !== ticket) return;
      dropEarly();
      busy = false;
      playing = false;
      show(`${e instanceof Error ? e.message : String(e)}. Press Next or Back to go on.`);
    }
  }

  /** Play: rests on the step, then the next one, until the last or a press. */
  async function rest(mine: number) {
    await sleep(PLAY_REST_MS);
    if (mine !== ticket || !playing || ended || busy) return;
    if (at < DEMO_STEPS.length - 1) void go(at + 1);
    else ((playing = false), show());
  }

  /** Starts the tour at step `from` (the card, keys, its place). */
  function play(from = 0) {
    if (ended) {
      ended = false;
      card = makeCard();
      document.body.append(card);
      document.body.classList.add("demo-tour-on");
      document.addEventListener("keydown", onKey, true);
      addEventListener("resize", place);
      const panes = document.getElementById("workspace");
      if (panes) {
        const drawer = new MutationObserver(place);
        drawer.observe(panes, { attributes: true, attributeFilter: ["data-properties"] });
        const sized = new ResizeObserver(place); // a workspace's toolbar comes or goes over the view
        const view = document.getElementById("viewport");
        if (view) sized.observe(view);
        sheets = { disconnect: () => (drawer.disconnect(), sized.disconnect()) };
      }
    }
    place();
    void go(from);
  }

  /** The offer, once the demo is open: Watch the tour, or look round alone. */
  function offer() {
    host.openDemo();
    const c = el("section", "demo-tour-card demo-tour-offer");
    c.id = "demo-tour-offer";
    c.setAttribute("role", "dialog");
    c.setAttribute("aria-label", "Watch the tour");
    const title = el("h2", "demo-tour-title", "A racing drone frame, built in SpindleLabs");
    const caption = el("p", "demo-tour-caption", "Watch it being built step by step, changed with one number, and stress tested. About two minutes.");
    const buttons = el("div", "demo-tour-buttons");
    const watch = el("button", "demo-tour-next", "Watch the tour");
    watch.type = "button";
    watch.id = "demo-tour-watch";
    const alone = el("button", "demo-tour-back", "Look around myself");
    alone.type = "button";
    alone.id = "demo-tour-alone";
    buttons.append(alone, watch);
    c.append(title, caption, buttons);
    document.body.append(c);
    document.body.classList.add("demo-tour-on");
    card = c;
    place();
    addEventListener("resize", place);
    // Step 12's test starts on a helper kernel as soon as the frame is built, while this card is read.
    void (async () => {
      await frame();
      await frame();
      await until(() => document.getElementById("viewport")?.dataset.rebuilding !== "true", "The frame", REBUILD_WAIT_MS * 4).catch(() => null);
      if (card === c) startAside();
    })();
    const gone = () => {
      c.remove();
      card = null;
      document.body.classList.remove("demo-tour-on");
      removeEventListener("resize", place);
      document.removeEventListener("keydown", escape, true);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), gone(), dropEarly());
    };
    document.addEventListener("keydown", escape, true);
    alone.addEventListener("click", () => (gone(), dropEarly()));
    watch.addEventListener("click", () => (gone(), play(0)));
    watch.focus();
  }

  return { offer, play, end, state: () => ({ at, busy, playing, ended }) };
}
