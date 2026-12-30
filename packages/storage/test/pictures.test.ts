import assert from "node:assert/strict";
import test from "node:test";
import { memoryKeyValue, PICTURE_LIMIT, projectPictures, type KeyValue } from "../src/index.ts";

const url = (body = "QUJD") => `data:image/webp;base64,${body}`;

test("a picture is kept for its own project, and forgotten with it", async () => {
  const p = projectPictures(memoryKeyValue());
  await p.keep("a", url("QQ=="));
  await p.keep("b", url("Qg=="));
  assert.equal(await p.of("a"), url("QQ=="));
  await p.forget("a");
  assert.equal(await p.of("a"), null);
  assert.equal(await p.of("b"), url("Qg=="));
});

test("keepOnly forgets the pictures of projects no longer kept, and touches nothing else", async () => {
  const kv = memoryKeyValue();
  await kv.set("project:a", "{}");
  const p = projectPictures(kv);
  await p.keep("a", url());
  await p.keep("gone", url());
  await p.keepOnly(["a"]);
  assert.deepEqual([...kv.entries.keys()].sort(), ["picture:a", "project:a"]);
});

test("only an image's data URL is kept or given back, and none past the limit", async () => {
  const kv = memoryKeyValue();
  const p = projectPictures(kv);
  // "data:image/webp;base64," is 23 characters, so this one is exactly the limit; one more is past it.
  const full = url("A".repeat(PICTURE_LIMIT - 23));
  assert.equal(full.length, PICTURE_LIMIT);
  await p.keep("full", full);
  await p.keep("over", `${full}A`);
  for (const bad of ["", "https://example.com/a.png", "data:text/html;base64,QUJD", "data:image/svg+xml;base64,QUJD", 'data:image/png;base64,QUJD" onerror="x']) await p.keep("bad", bad);
  assert.deepEqual([...kv.entries.keys()], ["picture:full"]);
  await kv.set("picture:odd", "javascript:alert(1)");
  assert.equal(await p.of("odd"), null);
});

test("storage that fails reads as no picture, never as an error", async () => {
  const no = () => Promise.reject(new Error("storage off"));
  const p = projectPictures({ get: no, set: no, delete: no, keys: no, update: no } as KeyValue);
  await p.keep("a", url());
  await p.forget("a");
  await p.keepOnly([]);
  assert.equal(await p.of("a"), null);
});
