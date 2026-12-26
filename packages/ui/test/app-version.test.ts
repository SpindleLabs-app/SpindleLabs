// The version beside the app's name, What's new and Settings > About: one number, with the kernel's own apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { showAppVersion } from "../src/app-version.ts";
import { fillSettings } from "../src/settings.ts";
import { whatsNewNote } from "../src/whats-new.ts";

function bar() {
  const { document } = new Window();
  document.body.innerHTML = `<h1>SpindleLabs <button id="version" hidden></button></h1>`;
  return { h1: document.querySelector("h1")!, button: document.querySelector("button") as unknown as HTMLButtonElement };
}
function about(version: string | null, kernel: string | null): string[] {
  const { document } = new Window();
  const dialog = document.createElement("dialog") as unknown as HTMLDialogElement;
  fillSettings(dialog, { version, kernel, onShortcuts: () => {} });
  return [...dialog.querySelectorAll("[data-section=about] .settings-row:has(.settings-value)")].map((r) => `${r.querySelector(".settings-label")!.textContent} | ${r.querySelector(".settings-value")!.textContent}`);
}

test("the top bar, What's new and About name the same version; a press opens What's new", () => {
  const { h1, button } = bar();
  let opened = 0;
  showAppVersion(button, "0.41.80", () => opened++);
  assert.equal(button.hidden, false);
  assert.equal(h1.textContent, "SpindleLabs 0.41.80");
  assert.equal(h1.title, "SpindleLabs 0.41.80");
  const day = { date: "2026-12-20", entries: ["One"] };
  assert.equal(whatsNewNote("0.41.80", [{ version: "0.41.79", ...day }]), "You have 0.41.80, which changed nothing you would notice.");
  assert.equal(whatsNewNote("0.41.80", [{ version: "0.41.80", ...day }]), "", "in the list, its heading says it");
  assert.equal(about("0.41.80", "0.34.13")[0], "SpindleLabs | Version 0.41.80");
  button.click();
  assert.equal(opened, 1);
});

test("the kernel's version is on its own line in About, left out while the kernel loads", () => {
  assert.deepEqual(about("0.41.80", "0.34.13"), ["SpindleLabs | Version 0.41.80", "Kernel | Version 0.34.13"]);
  assert.deepEqual(about("0.41.80", null), ["SpindleLabs | Version 0.41.80"]);
});

test("a build that doesn't know its version shows no number and no button", () => {
  const { h1, button } = bar();
  showAppVersion(button, null, () => assert.fail("nothing to press"));
  assert.equal(button.hidden, true);
  assert.equal(h1.textContent, "SpindleLabs ");
  button.click();
  assert.equal(about(null, "0.34.13")[0], "SpindleLabs | Version not known");
});
