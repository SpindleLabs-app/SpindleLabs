// The owner's dashboard's sums and words (src/admin-numbers.ts), worked by hand. The page itself against a fake
// service is e2e/admin.mjs; the database's lock is supabase/test/test_admin_dashboard.py.
import assert from "node:assert/strict";
import test from "node:test";
import { appAddress, dayWords, FREE_LIMITS, fullness, money, monthlyAtListPrice, percentOf, perthTime, sizeWords, wantsAdmin } from "../src/admin-numbers.ts";

test("monthly money at list price, worked by hand", () => {
  // 3 Pro (3 × 9 = 27), 2 AI (2 × 2.25 = 4.50), 1 Team seat (40): US$71.50; 2 Supporters: A$10.
  assert.deepEqual(monthlyAtListPrice({ pro: 3, ai: 2, team: 1, supporter: 2 }), { usdCents: 7150, audCents: 1000 });
  assert.deepEqual(monthlyAtListPrice({ pro: 0, ai: 0, team: 0, supporter: 0 }), { usdCents: 0, audCents: 0 });
  // One AI add-on is 225 cents exactly, 1000 of them 2250 dollars (no float drift).
  assert.equal(monthlyAtListPrice({ pro: 0, ai: 1000, team: 0, supporter: 0 }).usdCents, 225000);
  assert.equal(money(7150, "US$"), "US$71.50");
  assert.equal(money(1000, "A$"), "A$10");
  assert.equal(money(123456705, "US$"), "US$1,234,567.05");
  assert.equal(money(0, "A$"), "A$0");
});

test("sizes in 1024s, as Supabase's dashboard counts them", () => {
  assert.equal(sizeWords(0), "0 bytes");
  assert.equal(sizeWords(1023), "1023 bytes");
  assert.equal(sizeWords(1024), "1.00 KB");
  assert.equal(sizeWords(12.3 * 1024 * 1024), "12.3 MB");
  assert.equal(sizeWords(FREE_LIMITS.databaseBytes), "500 MB");
  assert.equal(sizeWords(FREE_LIMITS.storageBytes), "1.00 GB");
});

test("percent of a limit rounds up so anything used shows, and the colour steps at 70% and 90%", () => {
  assert.equal(percentOf(0, 100), 0);
  assert.equal(percentOf(1, 1_000_000), 1);
  assert.equal(percentOf(50, 100), 50);
  assert.equal(percentOf(501, 1000), 51);
  assert.equal(percentOf(150, 100), 150);
  assert.equal(percentOf(5, 0), 0);
  assert.deepEqual([69, 70, 89, 90, 150].map(fullness), ["ok", "warn", "warn", "full", "full"]);
});

test("dates in Perth's words", () => {
  assert.equal(dayWords("2026-12-12"), "Sat 12 Dec");
  // 03:05 UTC is 11:05 am in Perth; 17:30 UTC on the 11th is 1:30 am on the 12th.
  assert.match(perthTime("2026-12-12T03:05:00Z"), /^11:05\sam, 12 Dec$/);
  assert.match(perthTime("2026-12-11T17:30:00Z"), /^1:30\sam, 12 Dec$/);
});

test("?admin is asked for with any value, and anyone else goes to the plain app", () => {
  assert.equal(wantsAdmin("https://spindlelabs.app/?admin"), true);
  assert.equal(wantsAdmin("https://spindlelabs.app/?all&admin=1#design"), true);
  assert.equal(wantsAdmin("https://spindlelabs.app/?administrator"), false);
  assert.equal(wantsAdmin("https://spindlelabs.app/#admin"), false);
  assert.equal(appAddress("https://spindlelabs.app/?admin#design"), "https://spindlelabs.app/");
  assert.equal(appAddress("http://localhost:4999/sub/?all&admin"), "http://localhost:4999/sub/");
});
