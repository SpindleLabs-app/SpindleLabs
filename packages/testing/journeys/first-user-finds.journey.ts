// Small things first-time users and an expert met (beginner runs, 22 Dec 2026), in the Design app as the shell runs it
// (design-app.ts), on the real kernel. D in a sketch chose nothing: it is the Dimension tool, as other CAD users expect.
import { test } from "node:test";
import assert from "node:assert/strict";
import { partDocument } from "@fission/design";
import { app } from "./design-app.ts";

test("D in a sketch chooses the Dimension tool, and does nothing outside one", async () => {
  const a = await app(partDocument("box", 40, 30, 20));
  const pressed = () => a.$("#sketch-tool-dimension")?.getAttribute("aria-pressed") ?? null;
  assert.equal(await a.key("sketch-dimension"), false, "outside a sketch the key is left to the browser");
  a.$("#create-sketch")!.click();
  await a.settle();
  await a.pick({ plane: "XY" });
  assert.equal(pressed(), "false");
  await a.key("sketch-dimension");
  assert.equal(pressed(), "true");
  assert.ok(await a.close());
});
