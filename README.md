# SpindleLabs

Free CAD for 3D printing that runs in a browser tab: [spindlelabs.app](https://spindlelabs.app).

Sketch with constraints and typed dimensions, extrude the sketch into a solid, and change any number later: every step is kept in a timeline and the model rebuilds to match. Nothing to install and no account needed. Export STL, 3MF or OBJ, or slice for a 3D printer in the same tab.

This repository is the app, written in TypeScript. The geometry underneath it comes from SpindleLabs' own kernel, described below. A personal project.

## About the kernel

SpindleLabs does not wrap an existing CAD kernel. Its geometry comes from its own exact B-rep kernel, written from scratch in Rust and compiled to WebAssembly. All modelling runs in your browser, on your own device; no server touches your geometry.

In plain words: a shape is kept as exact faces and edges, not as a mesh of triangles, so a hole is a true cylinder and a volume is worked out exactly. When the kernel can't build something properly, it refuses and says why in words, rather than handing back a broken or slightly wrong solid.

The technical detail:

- **Exact B-rep.** Every body is a closed, manifold solid of faces, edges and vertices on exact geometry: planes, cylinders and spheres as surfaces; lines, circles and ellipses as edges. Every result is validated before the app sees it.
- **Range and tolerance.** Feature sizes from 1 µm to 1 km, with a linear tolerance of 10 nm. Each vertex and edge carries its own tolerance; an operation may grow one only to what it actually measured, never past 100 nm, and refuses past that. Nothing is snapped or healed quietly.
- **Repeatable.** The same inputs give the same output, bit for bit.
- **Built for this app.** The kernel is made for SpindleLabs alone. It is not offered as a library for other programs.

### What works today

- **Flat-faced solids, done.** Booleans (join, cut, intersect) between solids with flat faces, including the hard cases: faces lying on each other, results that would only touch along an edge or at a corner (refused with the reason), hollow voids inside a solid, and pieces thinner than 1 µm (refused, saying where).
- **Curved booleans, working in the kernel:** flat faces with cylinders (holes drilled straight or at a slant), cylinders on one axis or parallel to each other, and balls against flat faces, other balls and cylinders whose axis runs through their centre. Not all of these are switched on in the app yet; each one is, once its testing is finished.
- **Being built now:** cylinders crossing at an angle (a pipe tee), then cones and tori, then a general crossing finder for surface pairs with no closed-form answer.

### Not yet

- **Fillets and chamfers.** Next after the curved booleans. A first chamfer on straight edges is built and still being tested.
- **NURBS and freeform surfaces.** Research only for now.
- **STEP.** No STEP import yet. The app does not export STEP yet either; that comes after the curved booleans. The kernel already writes STEP files internally, so an independent checker can judge its results.

Export today is STL, 3MF and OBJ, meshed from the exact solid.

### How it's tested

Accuracy comes before speed on this project, so testing is the larger part of the work.

- **Over 5,000 automated tests** across the kernel, the slicer and the analysis solvers, many of them running hundreds or thousands of seeded cases each.
- **Hand-worked answers.** Expected values worked out on paper, with the working written beside the test. For example, a 20 × 20 × 10 mm box with a radius 3 mm hole through it is 4000 − 90π = 3717.25666118 mm³, and the lens where two radius 5 mm balls 8 mm apart overlap is 29.3215314335 mm³.
- **Every tolerance at both sides.** Each limit is tested at 0.9× (must pass) and 1.1× (must be refused).
- **Seeded random tests against simple, separate models.** Booleans of boxes on a grid are checked against a model built from unit cubes, and holes and balls against separate exact models written apart from the kernel: volume, area, counts and where a result is refused.
- **An outside judge.** Results are written as STEP and checked by OpenCascade, run only as a separate program that judges them (validity, volume, face and edge counts). No OpenCascade code is in SpindleLabs.
- **Mutation testing.** On every change, the kernel code that changed is deliberately broken in many small ways, and the tests must catch each break. Over 700 more planted bugs are kept in a list that the checks must keep catching.
- **Fuzzing and nightly random runs.** Six fuzz targets feed the kernel random bytes and must never crash it, and the random testing runs every night.
- **The whole range.** Every length from 1 µm to 1 km is swept, with parts up to 90 km from the origin.
- **Every bug gets a failing test first,** kept forever. No tolerance is loosened to make a test pass.

### Why the kernel is private

SpindleLabs is planned as open core. The kernel's source is kept private for now, so that a young engine is not easy to copy; it ships in this repository only as a compiled WebAssembly file under its own licence (`packages/core/src/kernel/wasm/LICENSE-KERNEL.txt`). This repository has no open-source licence yet, so it is not open source.
