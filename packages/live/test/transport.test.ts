// The fake network: same seed same run, loss and repeats near their rates, reordering, outages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeNetwork, seededRandom } from "../src/transport.ts";
import type { LiveMessage } from "../src/messages.ts";

const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
const user = (i: number) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`;
const ptr = (i: number): LiveMessage => ({ type: "pointer", session: S, user: user(1), x: i, y: 0, z: 0 });

function runOnce(seed: number, opts: ConstructorParameters<typeof FakeNetwork>[1]) {
  const net = new FakeNetwork(seed, opts);
  const a = net.connect("a");
  const b = net.connect("b");
  const got: number[] = [];
  b.on((m) => got.push((m as { x: number }).x));
  for (let i = 0; i < 2000; i++) {
    a.send(ptr(i));
    net.advance(1);
  }
  net.advance(10_000);
  return { got, net };
}

test("seededRandom: same seed same numbers, in [0, 1)", () => {
  const a = seededRandom(5);
  const b = seededRandom(5);
  const c = seededRandom(6);
  const xs = Array.from({ length: 1000 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 1000 }, () => b()));
  assert.notDeepEqual(xs.slice(0, 10), Array.from({ length: 10 }, () => c()));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(Math.abs(mean - 0.5) < 0.05);
});

test("a clean network delivers everything once, in order, to others only", () => {
  const net = new FakeNetwork(1);
  const a = net.connect("a");
  const b = net.connect("b");
  const c = net.connect("c");
  const seen: Record<string, number[]> = { a: [], b: [], c: [] };
  a.on((m) => seen.a.push((m as { x: number }).x));
  b.on((m) => seen.b.push((m as { x: number }).x));
  c.on((m) => seen.c.push((m as { x: number }).x));
  for (let i = 0; i < 5; i++) a.send(ptr(i));
  assert.deepEqual(seen.b, [], "nothing arrives before the clock moves");
  net.advance(1);
  assert.deepEqual(seen, { a: [], b: [0, 1, 2, 3, 4], c: [0, 1, 2, 3, 4] });
  assert.ok(net.idle());
  assert.throws(() => net.connect("a"), /a is already connected/);
});

test("loss, repeats and reordering happen near their rates, the same way for the same seed", () => {
  const { got } = runOnce(42, { loss: 0.2, duplicate: 0.1, minDelayMs: 1, maxDelayMs: 50 });
  const again = runOnce(42, { loss: 0.2, duplicate: 0.1, minDelayMs: 1, maxDelayMs: 50 }).got;
  assert.deepEqual(got, again);
  const distinct = new Set(got).size;
  // Each send: 10% sent twice; each copy lost 20%. Expected distinct arrivals = 0.9*0.8 + 0.1*(1-0.04) = 0.816.
  assert.ok(Math.abs(distinct / 2000 - 0.816) < 0.04, `distinct ${distinct}`);
  // Expected copies arriving = (0.9*1 + 0.1*2) * 0.8 = 0.88 per send.
  assert.ok(Math.abs(got.length / 2000 - 0.88) < 0.04, `arrived ${got.length}`);
  let inversions = 0;
  for (let i = 1; i < got.length; i++) if (got[i] < got[i - 1]) inversions++;
  assert.ok(inversions > 100, "later sends overtake earlier ones");
  assert.notDeepEqual(got, runOnce(43, { loss: 0.2, duplicate: 0.1, minDelayMs: 1, maxDelayMs: 50 }).got);
});

test("an endpoint that is down sends nothing and gets nothing, then comes back and says so", () => {
  const net = new FakeNetwork(3);
  const a = net.connect("a");
  const b = net.connect("b");
  const got: number[] = [];
  const statuses: string[] = [];
  b.on((m) => got.push((m as { x: number }).x));
  b.onStatus((s) => statuses.push(s));
  a.send(ptr(1)); // in flight when b drops: lost on arrival
  net.drop("b", 100);
  a.send(ptr(2)); // b is down: lost
  b.send(ptr(3)); // b can't send while down
  net.advance(50);
  assert.equal(b.status(), "connecting");
  net.advance(60);
  assert.equal(b.status(), "open");
  a.send(ptr(4));
  net.advance(1);
  assert.deepEqual(got, [4]);
  assert.deepEqual(statuses, ["connecting", "open"]);
  b.close();
  a.send(ptr(5));
  net.advance(1);
  assert.deepEqual(got, [4]);
  assert.equal(b.status(), "closed");
  net.drop("b", 10); // a closed endpoint stays closed
  net.advance(20);
  assert.equal(b.status(), "closed");
});

test("text that fails the message checks is counted and never handed on", () => {
  const net = new FakeNetwork(1);
  net.connect("a");
  const b = net.connect("b");
  let n = 0;
  b.on(() => n++);
  net.broadcast("a", '{"type":"pointer"}');
  net.advance(1);
  assert.equal(n, 0);
  assert.equal(net.refused, 1);
});

test("a listener can be stopped; heal() stops loss and repeats", () => {
  const net = new FakeNetwork(9, { loss: 1 });
  const a = net.connect("a");
  const b = net.connect("b");
  let n = 0;
  const stop = b.on(() => n++);
  a.send(ptr(1));
  net.advance(5);
  assert.equal(n, 0);
  net.heal();
  a.send(ptr(2));
  net.advance(5);
  assert.equal(n, 1);
  stop();
  a.send(ptr(3));
  net.advance(5);
  assert.equal(n, 1);
});

// ---- Edges ----

const FIRST_42 = [0.6011037519201636, 0.44829055899754167, 0.8524657934904099, 0.6697340414393693];

test("seededRandom is mulberry32: its first numbers for seed 42", () => {
  const r = seededRandom(42);
  assert.deepEqual([r(), r(), r(), r()], FIRST_42);
});

test("delays: exactly minDelayMs when min = max; both ends reached when they differ", () => {
  const net = new FakeNetwork(4, { minDelayMs: 5, maxDelayMs: 5 });
  const a = net.connect("a");
  const b = net.connect("b");
  const at: number[] = [];
  b.on(() => at.push(net.now()));
  a.send(ptr(1));
  net.advance(4);
  assert.deepEqual(at, []);
  net.advance(1);
  assert.deepEqual(at, [5]);
  const net2 = new FakeNetwork(4, { minDelayMs: 1, maxDelayMs: 2 });
  const c = net2.connect("c");
  const d = net2.connect("d");
  const seen = new Set<number>();
  d.on(() => seen.add(net2.now() - sentAt));
  let sentAt = 0;
  for (let i = 0; i < 50; i++) {
    sentAt = net2.now();
    c.send(ptr(i));
    net2.advance(3);
  }
  assert.deepEqual([...seen].sort(), [1, 2]);
  // No options: 1 ms, nothing lost or repeated.
  const n3 = new FakeNetwork(1);
  assert.deepEqual([n3.loss, n3.duplicate, n3.minDelayMs, n3.maxDelayMs], [0, 0, 1, 1]);
});

test("messages due at the same moment arrive in the order sent; idle() says when nothing is waiting", () => {
  const net = new FakeNetwork(8, { minDelayMs: 3, maxDelayMs: 3 });
  const a = net.connect("a");
  const b = net.connect("b");
  const got: number[] = [];
  b.on((m) => got.push((m as { x: number }).x));
  for (let i = 0; i < 6; i++) a.send(ptr(i));
  assert.equal(net.idle(), false);
  net.advance(3);
  assert.deepEqual(got, [0, 1, 2, 3, 4, 5]);
  assert.equal(net.idle(), true);
  // schedule: earlier times first whatever the order they were scheduled in, ties in scheduled order.
  const order: string[] = [];
  net.schedule(net.now() + 5, () => order.push("b5"));
  net.schedule(net.now() + 2, () => order.push("a2"));
  net.schedule(net.now() + 5, () => order.push("c5"));
  net.schedule(net.now() - 10, () => order.push("now"));
  net.advance(10);
  assert.deepEqual(order, ["now", "a2", "b5", "c5"]);
});

test("carry: nothing from or to an endpoint that is down or unknown, or that goes down on the way", () => {
  const net = new FakeNetwork(2, { minDelayMs: 10, maxDelayMs: 10 });
  net.connect("a");
  net.connect("b");
  const ran: string[] = [];
  net.drop("a", 100);
  net.carry("a", "b", () => ran.push("from down"));
  net.carry("b", "a", () => ran.push("to down"));
  net.carry("b", "nobody", () => ran.push("to unknown"));
  net.carry("nobody", "b", () => ran.push("from unknown"));
  net.advance(200);
  net.carry("a", "b", () => ran.push("ok"));
  net.carry("b", "a", () => ran.push("lost on arrival"));
  net.drop("a", 50);
  net.advance(20);
  assert.deepEqual(ran, ["ok"]);
  // drop on an endpoint already down changes nothing: it comes back when the first outage ends.
  net.advance(100);
  const b = net.connect("b2");
  net.drop("b2", 100);
  net.advance(50);
  net.drop("b2", 10);
  net.advance(11);
  assert.equal(b.status(), "connecting");
  net.advance(40);
  assert.equal(b.status(), "open");
});

test("a closed endpoint stays closed, sends nothing, and its status listener can be stopped", () => {
  const net = new FakeNetwork(5);
  const a = net.connect("a");
  const b = net.connect("b");
  const got: number[] = [];
  b.on((m) => got.push((m as { x: number }).x));
  const statuses: string[] = [];
  const stop = a.onStatus((s) => statuses.push(s));
  net.drop("a", 10);
  stop();
  net.advance(20);
  assert.deepEqual(statuses, ["connecting"]);
  a.close();
  a.send(ptr(1));
  a.setStatus("open");
  net.advance(5);
  assert.equal(a.status(), "closed");
  assert.deepEqual(got, []);
  // setStatus to the same status tells nobody.
  const seen: string[] = [];
  b.onStatus((s) => seen.push(s));
  b.setStatus("open");
  assert.deepEqual(seen, []);
});
