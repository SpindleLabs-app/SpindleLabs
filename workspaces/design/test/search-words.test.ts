// What Search finds by the plain words for a job (search-words.ts), worked by
// hand against the items the menus hold. The ids here are the menus' own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchCommands, type Command } from "@fission/ui";
import { commandSays } from "../../../packages/ui/src/command-search.ts";
import { COMING_SOON, comingItems, type ComingGroup } from "../src/coming-soon.ts";
import { insertSections } from "../src/insert.ts";
import { SEARCH_ANSWERS, searchWords, WORDED_IDS } from "../src/search-words.ts";

const real = (combining: boolean): { id: string; label: string }[] => [
  { id: "create-menu-sketch", label: "Create sketch" },
  { id: "create-menu-extrude", label: "Extrude" },
  ...insertSections(() => {}, () => {}).flatMap((s) => s.items).map(({ id, label }) => ({ id, label })),
  { id: "modify-menu-scale", label: "Scale" },
  { id: "modify-menu-duplicate", label: "Duplicate" },
  { id: "modify-menu-mirror", label: "Mirror" },
  ...(combining ? [{ id: "modify-menu-combine", label: "Combine" }] : []),
];
const list = (combining: boolean): Command[] => [
  ...real(combining).map((i) => ({ ...i, also: searchWords(i.id, combining), run() {} })),
  ...(["Create", "Modify", "Construct", "Inspect"] as ComingGroup[]).flatMap((g) => comingItems(g)).filter((i) => !(combining && i.id === "coming-combine")).map((i) => ({ id: i.id, label: i.label, off: i.off, also: searchWords(i.id, combining), run() {} })),
  ...SEARCH_ANSWERS,
];
const found = (query: string, combining: boolean) => matchCommands(list(combining), query).map((c) => c.id);
const says = (id: string, query: string, combining: boolean) => commandSays(list(combining).find((c) => c.id === id)!, query);

test("hole, text, round, cut and join each lead somewhere, with and without Cut and Join", () => {
  assert.deepEqual(found("hole", true), ["coming-hole", "create-menu-sketch", "create-menu-extrude", "insert-plate", "modify-menu-combine"]);
  assert.deepEqual(found("hole", false), ["coming-hole", "create-menu-sketch", "insert-plate"], "no Cut to offer");
  assert.match(says("create-menu-sketch", "hole", false), /draw a circle inside your outline/);
  assert.deepEqual(found("cut", true), ["create-menu-extrude", "modify-menu-combine"]);
  assert.match(says("create-menu-extrude", "cut", true), /extrude it with Cut/);
  assert.match(says("modify-menu-combine", "cut", true), /choose Cut/);
  assert.deepEqual(found("cut", false), ["coming-combine"], "off, saying when");
  assert.deepEqual(found("join", true), ["create-menu-extrude", "modify-menu-combine"]);
  assert.deepEqual(found("join", false), ["coming-combine"]);
  assert.deepEqual(found("round", false), ["insert-cylinder", "insert-sphere", "coming-revolve", "coming-fillet"]);
  assert.deepEqual(found("text", true), ["answer-text"]);
  assert.match(SEARCH_ANSWERS[0].off!, /no text tool yet/);
  assert.deepEqual(found("bigger", true), ["modify-menu-scale"]);
  assert.deepEqual(found("flip", true), ["modify-menu-mirror"]);
  assert.deepEqual(found("copy", true), ["modify-menu-duplicate"]);
});

test("the answers are never commands, and are only listed when searched for", () => {
  for (const a of SEARCH_ANSWERS) assert.ok(a.off && a.onlySearched, a.id);
  assert.equal(found("", true).some((id) => id.startsWith("answer-")), false);
});

test("every id with words is a real menu item's, so none is lost to a rename", () => {
  const workspace = readFileSync(new URL("../src/workspace.ts", import.meta.url), "utf8");
  const ids = new Set([...real(true).map((i) => i.id), ...COMING_SOON.map((t) => `coming-${t.id}`)]);
  for (const id of WORDED_IDS) assert.ok(ids.has(id) || workspace.includes(`id: "${id}"`), id);
  assert.ok(!workspace.includes('id: "modify-menu-mirrored"'), "a made-up id isn't there");
});
