# SpindleLabs

Free, exact parametric CAD that runs in a browser tab: [spindlelabs.app](https://spindlelabs.app). It is engineering CAD for precise mechanical parts, with the rest of the workflow built in around the same exact model: slicing for 3D printing, laser cutting and strength and heat testing (laser cutting and testing are in preview), with CNC to come. A part goes from sketch to print file, laser file or test result without exporting, losing accuracy or moving between programs. Nothing to install, no account, and it works on school laptops, Chromebooks and phones.

Underneath is SpindleLabs' own exact B-rep geometry kernel, the same kind of engine professional CAD is built on, written from scratch in Rust and compiled to WebAssembly, with no third-party CAD kernel inside: parts from 1 µm to 1 km, to a 10 nm tolerance, with every result checked before you see it. In its latest measured runs, 800,000 random joins, cuts and intersections of flat-faced parts gave **no wrong solids and no crashes**. About 1% were refused with a reason, and every one of those was checked as right: a result that would touch itself along an edge or at a point, or a sliver thinner than 1 µm, neither of which is a valid solid. A 30,000-operation run that mixes in curved parts gave no wrong solids either (details under [Measured reliability](#measured-reliability), and [checks anyone can repeat](#check-it-yourself)).

This repository is the app, written in TypeScript. A personal project.

## What you can do today

Open to everyone at spindlelabs.app:

- **DesignLab, parametric part design.** Sketches with lines, arcs, circles and rectangles; constraints (horizontal, vertical, coincident, fixed) and typed dimensions, kept by a solver; Extrude a sketch into an exact solid; Move, Rotate, Scale, Duplicate and Mirror; ready-made shapes (box, cylinder, sphere, slot, plate, L-bracket, star); a timeline that keeps every step, so you can go back, change a sketch, an extrude or a move, and everything after it rebuilds; a step that can't be built turns red and says why in plain words; undo and redo of the whole project.
- **A real feature history, at real size.** Insert, then Example models, then Robot arm adds a six-axis robot arm about 1.9 m tall: 91 bodies from 272 timeline steps (77 sketches, each extruded, then moved, patterned and joined). Change any of its 226 sketches, extrudes and moves and every part built from it rebuilds, patterns and joins included.
- **Inspecting.** Measure, exact volume, area and mass with materials, an exploded view, and Print check, which colours where supports are needed, walls too thin to print, bridges that may sag and the weakest spot (an estimate).
- **SliceLab, slicing for 3D printing.** Slice in the browser, preview the print, see its weight, cost and time, and save a ready-to-print file for a supported printer, or plain G-code. You send the file to the printer yourself.
- **Files.** STL, 3MF and OBJ export, meshed from the exact solid and checked to be closed solids; projects saved as .spindle files on your computer, kept in the browser with automatic saves, earlier versions and up to 100 undo steps, and, if you sign in, in your account online so they follow you to another device.
- **An optional AI assistant,** off by default, using the AI provider you choose. It can only run the same commands you can, and shows each change for you to accept.

In preview: built and tested, switched on in the guided tour (the "Watch a drone frame being built" link on the home page) and for testers, and not yet on for everyone:

- **Combine:** join two bodies, cut one from another (a cut that leaves pieces keeps each as its own body), or keep only where they overlap. Extrude can do the same as it makes its solid, with through-all.
- **Pattern** (a body in rows or round a circle), **Shell** (hollow a body to a set wall thickness), **Chamfer** on straight edges, and **construction planes, axes and points.**
- **TestLab, strength and heat testing** on the same exact geometry, meshed with ten-node (quadratic) tetrahedra:
  - **Holds and loads on faces:** forces (N, kN, lbf), hanging weights (kg, lb) or pressures (kPa, MPa, bar, psi), square into a face or along an axis. Several load cases run together and are listed worst first, and several bodies can be joined and tested as one part.
  - **Materials with sources:** 23 materials (PLA, PETG, ABS, ASA, PC, carbon- and glass-filled filaments, aluminium, steel, stainless steel, brass, copper, acrylic), each number with the document it came from. Printed plastics carry separate strength and stiffness along and across their layers, and TestLab uses the weaker, across-layer figures until it knows which way the part is printed.
  - **Results:** stress, bend and a safety factor, or temperatures and heat flow from held temperatures, heaters and cooling (still air, a fan, water, oil and more). Tap the part to read the value at that spot.
  - **A mesh check:** the study runs again on a finer mesh and says whether the answer settled (within 5%). Spots where this kind of model has no true top stress (the edge of a held face, a sharp inside corner) are named, and the biggest stress away from them is given.
  - **Its scope, said plainly:** small bends of a material that springs back (linear static) and steady heat conduction; parts with round faces are refused for now. Every result is labelled an estimate.
- **LaserLab:** the design's flat shapes laid out on the laser's bed, moved and turned by hand, each part set to cut, score or engrave, overlaps found exactly by the kernel, saved as SVG or DXF at true size. Edit a sketch in DesignLab and its part on the bed follows.
- **An MCP server (beta),** run locally from this repository, so an AI client can open, describe, measure, check, build and save SpindleLabs designs and export STL.

Not built yet: fillets, chamfers on round edges, revolve, sweep, loft, holes, assemblies, drawings, STEP import and export, and sending files straight to a printer or laser. The app's menus show the coming tools greyed out with when they're expected.

## What it's for

SpindleLabs is engineering CAD, not a mesh modeller: every part is an exact solid, so a 10 mm hole is a true 10 mm cylinder and volumes, areas and masses are exact (see [Check it yourself](#check-it-yourself)). It is aimed at mechanical parts, such as brackets, plates, enclosures, fixtures, spacers and housings, whether they are 3D printed, laser cut or, later, machined. SliceLab, LaserLab and TestLab (and later CNCLab) work on the same exact model as the design, so nothing is exported between programs and no accuracy is lost on the way.

Export is STL, 3MF and OBJ today because those are what printers and slicers take; they are meshed from the exact solid at export. STEP, the exchange format other engineering CAD reads, is the next export: the kernel already writes STEP files, which an independent CAD kernel reads back in its testing, and STEP export comes to the app after the curved booleans.

It is young, and for heavy mechanical work it does not replace a full commercial package yet: it has no fillets, assemblies or drawings so far. What is planned, in order, with no dates promised:

1. Curved booleans (under development: round shapes joined and cut at any angle).
2. STEP export in the app.
3. Fillets, and chamfers on round edges (chamfers on straight edges are in preview).
4. More features: revolve, sweep, loft, holes, and sketch tools.
5. A beginner-friendly rework of the whole app.

Also planned: STEP import, assemblies, drawings, CNCLab (toolpaths and G-code for CNC machines), sending jobs straight to printers and lasers, and the other workspaces (rendering, circuit boards, vector, image and page layout). TestLab's strength and heat testing, in preview now, grows to round faces.

## About the kernel

The geometry kernel is our own, written from scratch in Rust; it uses no third-party CAD kernel. An independent kernel is used only in testing, to judge our answers. It is an exact B-rep kernel, compiled to WebAssembly. All modelling runs in your browser, on your own device; no server touches your geometry.

In plain words: a shape is kept as exact faces and edges, not as a mesh of triangles, so a hole is a true cylinder and a volume is worked out exactly. When the kernel can't build something properly, it refuses and says why in words, rather than handing back a broken or slightly wrong solid.

The technical detail:

- **Exact B-rep.** Every body is a closed, manifold solid of faces, edges and vertices on exact geometry: planes, cylinders and spheres as surfaces; lines, circles and ellipses as edges. Every result is validated before the app sees it.
- **Range and tolerance.** Feature sizes from 1 µm to 1 km, with a linear tolerance of 10 nm. Each vertex and edge carries its own tolerance; an operation may grow one only to what it actually measured, never past 100 nm, and refuses past that. Nothing is snapped or healed quietly.
- **Repeatable.** The same inputs give the same output, bit for bit.
- **Built for this app.** The kernel is made for SpindleLabs alone. It is not offered as a library for other programs.

### What works today

- **Flat-faced solids, done.** Booleans (join, cut, intersect) between solids with flat faces, including the hard cases: faces lying on each other, results that would only touch along an edge or at a corner (refused with the reason), hollow voids inside a solid, and pieces thinner than 1 µm (refused, saying where). Measured on 800,000 random operations: 0 wrong solids (see [Measured reliability](#measured-reliability)).
- **Curved booleans, working in the kernel:** flat faces with cylinders (holes drilled straight or at a slant), cylinders on one axis or parallel to each other, and balls against flat faces, other balls and cylinders whose axis runs through their centre. Not all of these are switched on in the app yet; each one is, once its testing is finished.
- **Being built now:** cylinders crossing at an angle (a pipe tee), then cones and tori, then a general crossing finder for surface pairs with no closed-form answer.

### Not yet

- **Fillets, and chamfers on round edges.** Next after the curved booleans. Chamfers on straight edges are built and in preview.
- **NURBS and freeform surfaces.** Research only for now.
- **STEP.** No STEP import yet. The app does not export STEP yet either; that comes after the curved booleans. The kernel already writes STEP files internally, so an independent checker can judge its results.

Export today is STL, 3MF and OBJ, meshed from the exact solid.

### Measured reliability

Two seeded runs, each judging every answer without asking the kernel what it should be.

**800,000 flat-faced booleans (17 and 19 December 2026), first run of 400,000:** 100,000 random pairs of flat-faced parts, each joined, cut both ways and intersected. The shapes are boxes, L and U plates, plates with a square window, combs, triangles, wedges and hexagons. The second part is placed the ways people place parts: on a 0.5 mm grid (so faces lie flush, touch and line up), flush on a face of the first, at one of its corners, as an exact copy, as a copy moved along one axis, turned in 15° steps, or tilted any way at all. Sizes: 320,000 operations on everyday parts of 1 to 150 mm, and 20,000 each on parts of 10 µm to 1.5 mm, parts of 1 m to 150 m, and everyday parts placed 100 m and 1 km from the origin.

| Flat-faced outcome | Count | Share |
| --- | ---: | ---: |
| Built and passed every check (58,125 of them correctly empty, such as an intersect of parts that don't overlap) | 395,930 | 98.98% |
| Refused with a reason, and checked as right | 4,070 | 1.02% |
| Refused when a valid answer existed (false refusal) | 0 | 0% |
| Stopped by the kernel's own final check | 0 | 0% |
| Crashed | 0 | 0% |
| **Wrong solid handed back** | **0** | **0%** |

Refusing is deliberate: when the true answer is not a valid solid, the kernel says so in words instead of handing back a broken part. A separate exact checker, working only from the two parts' own corners, edges and faces, found the real reason in every one of the 4,070 refusals:

| Why it was refused | Count | Why that is the right answer |
| --- | ---: | --- |
| The result would touch itself along an edge or at a single point | 3,842 | Two pieces joined only by a line or a point are not a valid solid: they can't be meshed, printed or exported reliably, so the kernel refuses and says where they touch. |
| The result would hold a gap, wall, step or edge thinner than 1 µm | 228 | That is below the smallest feature the kernel models, almost always a near-miss in where the part was placed. |

In the first run, refusals come almost only from placements made to touch on purpose: 12.1% of operations with the second part at a corner of the first, 1.7% with it flush on a face, and about 0.1% for every other placement (0.12% on the grid, 0.11% tilted, 0.09% turned, 0.04% a moved copy, none for an exact copy).

| Size | Built correctly | Refused, every one correctly |
| --- | ---: | ---: |
| Everyday, 1 to 150 mm | 316,943 | 3,057 |
| 10 µm to 1.5 mm | 19,598 | 402 |
| 1 m to 150 m | 19,797 | 203 |
| Everyday parts 100 m from the origin | 19,796 | 204 |
| Everyday parts 1 km from the origin | 19,796 | 204 |

**Second run of 400,000, on new cases** (different seeds, none shared with the first run, and more sizes and distances from the origin): 396,023 built and passed every check, 3,977 refused and checked as right, 0 refused when a valid answer existed, 0 stopped, 0 crashes and **0 wrong solids**. Over both runs that is 0 false refusals in 800,000. A second run measured before a kernel fix found 1 refusal that was too cautious (an intersect); the kernel was fixed and the second run measured again.

An earlier run of the first 400,000 operations found 3 refusals that were too cautious (one case, a corner 8 nm inside the other part); the kernel was fixed and the run repeated. A separate stress run that places parts deliberately 5 to 30 nm off flush, far closer than anyone places parts by hand (48,000 operations), also gave no wrong solids; there 28 refusals (0.06%) are still too cautious, each a corner meeting at a very shallow angle more than 20 nm from where the faces cross, which the kernel deliberately doesn't stretch its tolerance to cover.

Each built answer is judged like the run below: 150 random points inside or outside it exactly as the two inputs' own formulas say (on the exact solid and on its export mesh), closed meshes that are not inside out and don't cross themselves, mesh volume equal to exact volume to one part in a billion (flat faces mesh exactly), and Join + Intersect = A + B, Cut + Intersect = A and the other Cut + Intersect = B to one part in a billion (295,935 volume checks, none off). The checker itself was tested on hand-worked cases just inside and just outside 1 µm and 20 nm, its misses were fixed when an adversarial hunt found them, and each of its rules was broken on purpose to see it fail.

**30,000 mixed booleans, flat and curved (11 December 2026):** 10,000 random pairs of boxes, L-shaped plates with a hole, rods and balls (2 to 150 mm, most placed on a 0.5 mm grid so faces lie flush, touch and line up as in real designs), each joined, cut and intersected.

| Outcome | Count | Share |
| --- | ---: | ---: |
| Built and passed every check | 26,556 | 88.5% |
| Refused with a reason in words | 3,443 | 11.5% |
| Stopped by the kernel's own final check | 1 | 0.003% |
| Crashed | 0 | 0% |
| **Wrong solid handed back** | **0** | **0%** |

Accuracy is the last row: no answer that came back was wrong. The first row is how often a result was built; the refusals are almost all curved booleans, which are under development. By pair, for the pairings already working (for flat parts, the 400,000-operation run above is the larger and newer measure):

| Pair | Built | Refused | Built share |
| --- | ---: | ---: | ---: |
| Box and box | 6,027 | 3 | 99.95% |
| Box and L-plate | 2,462 | 10 | 99.6% |
| Box and rod | 8,386 | 82 (and 1 stopped) | 99.0% |
| Ball and box | 4,169 | 34 | 99.2% |
| Ball and ball | 615 | 0 | 100% |

The other pairs in the run (rods crossing rods or L-plates at an angle, balls against rods and L-plates) are curved booleans under development: what they built passed every check, and the rest were refused with a reason, never handed back wrong.

How each answer is judged, all independently of the kernel:

1. 120 random points per answer are inside or outside it exactly as the two inputs' own formulas say, checked on the exact solid and, separately, on its export mesh.
2. Every piece's export mesh and display mesh are closed, not inside out and not crossing themselves.
3. Every piece's mesh volume is within what the export's 0.01 mm chord allows of its exact volume.
4. Join + Intersect = A + B and Cut + Intersect = A in exact volume, to one part in a million, with A and B from their own formulas (checked on 8,834 pairs, none off).

The cases come from fixed seeds (21 to 24, 2,500 pairs each), so the same kernel gives the same 30,000 cases and the same numbers every time it is re-run; the next measurement will be compared with this one.

What this rests on, and what it doesn't: the judge never asks the kernel what an answer should be (it works from each input's own formula), the nightly comparison below is made by a separate, widely used CAD kernel that shares no code with SpindleLabs, and the figures under [Check it yourself](#check-it-yourself) can be repeated by anyone in the app. No outside lab has audited the kernel yet.

**Nightly random testing, 6 to 11 December:** 3.2 million operations on deliberately extreme inputs (from 1 µm up to parts 100 km from the origin, near touches). An independent, widely used CAD kernel checked 6.04 million result bodies and agreed on 99.99% of them: it disagreed on 453 (0.0075%), and the disagreements examined were its own rounding on parts 50 to 100 km out, or the export refusing an absurd shape, not wrong answers from SpindleLabs' kernel.

### Check it yourself

These need nothing but the app. Open DesignLab at [spindlelabs.app](https://spindlelabs.app/#design), choose Insert, then Sphere or Cylinder, and open Details at the foot of the properties panel (Inspect, then Body facts, if it is closed) and read Full volume and Made of. Full volumes are shown to ten significant figures.

| Insert | Full volume shown | Worked by hand | Made of |
| --- | --- | --- | --- |
| Sphere, ⌀40 mm | 33,510.32164 mm³ | 4/3 × π × 20³ = 33,510.321638… | 2 faces, 1 edge, 1 corner |
| Cylinder, ⌀40 × 20 mm | 25,132.74123 mm³ | π × 20² × 20 = 25,132.741228… | 3 faces, 2 edges, 2 corners |

Every figure matches the formula, and the ball is 2 faces and the cylinder 3 (top, bottom and one round side). A mesh-based modeller would show hundreds of triangle faces and a volume off in the third or fourth figure; the STL you export from the same ball holds slightly less, because its flat triangles cut inside the true sphere. Both rows are checked by the app's own browser tests on every change.

### How it's tested

Accuracy comes before speed on this project, so testing is the larger part of the work.

- **Over 5,000 automated tests** (5,354 on 11 December 2026) across the kernel, the slicer and the analysis solvers, many of them running hundreds or thousands of seeded cases each.
- **Hand-worked answers.** Expected values worked out on paper, with the working written beside the test. For example, a 20 × 20 × 10 mm box with a radius 3 mm hole through it is 4000 − 90π = 3717.25666118 mm³, and the lens where two radius 5 mm balls 8 mm apart overlap is 29.3215314335 mm³.
- **Every tolerance at both sides.** Each limit is tested at 0.9× (must pass) and 1.1× (must be refused).
- **Seeded random tests against simple, separate models.** Booleans of boxes on a grid are checked against a model built from unit cubes, and holes and balls against separate exact models written apart from the kernel: volume, area, counts and where a result is refused.
- **An outside judge.** Results are written as STEP and checked by an independent, widely used CAD kernel, run only as a separate program that judges them (validity, volume, face and edge counts). None of its code is in SpindleLabs.
- **Mutation testing.** On every change, the kernel code that changed is deliberately broken in many small ways, and the tests must catch each break. 708 more planted bugs are kept in a list that the checks must keep catching.
- **Fuzzing and nightly random runs.** Six fuzz targets feed the kernel random bytes and must never crash it, and the random testing runs every night.
- **The whole range.** Every length from 1 µm to 1 km is swept, with parts up to 90 km from the origin.
- **Every bug gets a failing test first,** kept forever. No tolerance is loosened to make a test pass.

### Why the kernel is private

The kernel's source is kept private, so that a young engine is not easy to copy. It ships in this repository only as a compiled WebAssembly file under its own licence (`packages/core/src/kernel/wasm/LICENSE-KERNEL.txt`), and its source is not published.

## Licence

SpindleLabs is free to use at [spindlelabs.app](https://spindlelabs.app), and the app's source code is available here to read under the [PolyForm Strict License 1.0.0](LICENSE). It is source-available, not open source: you may read the code and run it for personal study, hobby projects and other noncommercial use, but you may not change it, build on it, use it in another project or share copies of it. [NOTICE](NOTICE) lists what the licence doesn't cover:

- **The geometry kernel** (`packages/core/src/kernel/wasm/`) is proprietary and covered only by [its own licence](packages/core/src/kernel/wasm/LICENSE-KERNEL.txt), and so is every earlier build of it, or any of its source, in this repository's history.
- **The SpindleLabs name and logo** are not licensed.
- **Third-party code** keeps its own licence. The built app lists it in `third-party-licences.txt`.
