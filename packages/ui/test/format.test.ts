import { test } from "node:test";
import assert from "node:assert/strict";
import { formatQuantity, shortQuantity } from "../src/format.ts";

test("everyday sizes use grouped digits", () => {
  // 26 × 30 × 20 = 15,600; 40 × 30 × 20 = 24,000.
  assert.equal(formatQuantity(15600), "15,600");
  assert.equal(formatQuantity(24000), "24,000");
  assert.equal(formatQuantity(0.5), "0.5");
  assert.equal(formatQuantity(1234.5678), "1,234.5678");
});

test("rounding noise past 10 figures is hidden", () => {
  // 0.1 + 0.2 = 0.30000000000000004 in doubles.
  assert.equal(formatQuantity(0.1 + 0.2), "0.3");
  assert.equal(formatQuantity(15600.000000001), "15,600");
});

test("tiny and huge values are never rounded away", () => {
  // A 1 µm cube: 0.001³ = 1e-9 mm³, area 6 · 0.001² = 6e-6 mm².
  assert.equal(formatQuantity(1e-9), "1 × 10⁻⁹");
  assert.equal(formatQuantity(6e-6), "6 × 10⁻⁶");
  // A 10 km cube: (1e7)³ = 1e21 mm³.
  assert.equal(formatQuantity(1e21), "1 × 10²¹");
  assert.equal(formatQuantity(-2.5e-4), "-2.5 × 10⁻⁴");
  assert.equal(formatQuantity(0), "0");
});

test("the switch to powers of ten is at 0.001 and 1e12", () => {
  assert.equal(formatQuantity(0.001), "0.001");
  assert.equal(formatQuantity(0.0009), "9 × 10⁻⁴");
  // Just below 1e12 with ≤ 10 significant figures, so no rounding.
  assert.equal(formatQuantity(999_900_000_000), "999,900,000,000");
  assert.equal(formatQuantity(1e12), "1 × 10¹²");
});

test("the short form: two decimals, or four figures where that is finer, and a tiny size is never 0", () => {
  assert.equal(shortQuantity(24000), "24,000");
  assert.equal(shortQuantity(5587.438015), "5,587.44");
  assert.equal(shortQuantity(999.999), "1,000");
  assert.equal(shortQuantity(100.004), "100");
  assert.equal(shortQuantity(62.34567), "62.35");
  assert.equal(shortQuantity(1.464569858), "1.465");
  assert.equal(shortQuantity(0.0123456), "0.01235");
  // A 1 µm cube: 1e-9 mm³ and 6e-6 mm² (two decimals would say 0).
  assert.equal(shortQuantity(1e-9), "1 × 10⁻⁹");
  assert.equal(shortQuantity(6e-6), "6 × 10⁻⁶");
  assert.equal(shortQuantity(-1.23456), "-1.235");
  assert.equal(shortQuantity(0), "0");
  assert.equal(shortQuantity(Infinity), "Infinity");
});
