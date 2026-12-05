// The kernel worker's arrangement of a slice's arguments (src/kernel/slice-args.ts; test audit 2026-12-04, AU-7): the
// progress callback must land right after the slice's own arguments, filament included, however many the app sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paddedArgs, SLICE_ARGS } from "../src/kernel/slice-args.ts";
import { entry } from "../src/kernel/entry-points.ts";

const told = () => undefined; // stands in for the worker's progress callback

test("slice_stl: 7 arguments sent are padded to 8, so the callback is 9th and the filament slot is empty", () => {
  // slice_stl's own arguments: stl, layer height, walls, infill, supports, warm-up, better grip, filament = 8.
  // The app leaving the filament off sends 7; padded with one undefined, the callback is at index 8.
  const sent = ["stl", 0.2, 2, 15, "off", true, false];
  const given = [...paddedArgs("slice_stl", sent), told];
  assert.equal(given.length, 9);
  assert.equal(given[7], undefined, "no filament: the engine's default");
  assert.equal(given[8], told, "the callback after the 8 own arguments");
});

test("slice_stl with the filament: 8 arguments kept as they are, filament 8th, callback 9th", () => {
  const sent = ["stl", 0.2, 2, 15, "off", true, false, "bambu-pla-basic"];
  const given = [...paddedArgs("slice_stl", sent), told];
  assert.deepEqual(given, [...sent, told]);
  assert.equal(given[7], "bambu-pla-basic");
});

test("print_file_stl: 9 arguments padded to 10, 10 kept; the callback is always 11th", () => {
  // print_file_stl's own: stl, layer height, walls, infill, supports, plate, nozzle, warm-up, better grip, filament = 10.
  const nine = ["stl", 0.2, 2, 15, "off", "textured", "standard", true, false];
  const a = [...paddedArgs("print_file_stl", nine), told];
  assert.equal(a.length, 11);
  assert.equal(a[9], undefined);
  assert.equal(a[10], told);
  const ten = [...nine, "generic-petg"];
  assert.deepEqual([...paddedArgs("print_file_stl", ten), told], [...ten, told]);
});

test("any other op's arguments go on unchanged, never padded", () => {
  assert.deepEqual(paddedArgs("make_box", [40, 30, 20]), [40, 30, 20]);
  assert.deepEqual(paddedArgs("body_count", []), []);
  assert.equal(SLICE_ARGS.stress_test, undefined);
});

test("the counts match the shipped kernel build: its slice entry points take the own arguments and the callback", () => {
  // The build's slice_stl takes 9 (8 own + the callback, which it takes before the filament) and print_file_stl 11.
  assert.equal(entry.slice_stl.length, SLICE_ARGS.slice_stl! + 1);
  assert.equal(entry.print_file_stl.length, SLICE_ARGS.print_file_stl! + 1);
  assert.deepEqual(SLICE_ARGS, { slice_stl: 8, print_file_stl: 10 });
});
