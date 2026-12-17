# What's coming to SpindleLabs

A short look at what is on the way. What works today, and how the geometry kernel is tested, is in the [README](../README.md). Nothing below is promised by a date: a feature ships when its testing says it never builds a wrong or broken solid, not before.

## Being built now

- **Curved booleans:** joining, cutting and intersecting round shapes (cylinders, balls, cones and rings) with each other and with flat faces, at any angle. Many of these already work in the kernel; each is switched on in the app once its testing is finished. Until then, a case that isn't finished is refused with a reason, never built wrong.

## Next, in this order

1. **STEP export**, so a part can go to any other CAD program. The kernel already writes STEP files.
2. **Fillets, and chamfers on round edges.** Chamfers on straight edges are already in preview.
3. **More modelling features:** revolve, holes, sweep, loft, draft, a section view and more.
4. **A beginner-friendly rework**, with tutorials built into the app.

## In preview now

Built and being tested, not yet switched on for everyone: Combine, Pattern, Shell, Chamfer on straight edges, construction planes, axes and points, TestLab (strength and heat testing for parts with flat faces), LaserLab (laying out flat parts on a laser's bed, saved as SVG or DXF) and an MCP server for AI clients (beta).

## Later

More workspaces sharing the same project: rendering, CNC machining, sending jobs to a laser straight from the browser, circuit boards, vector drawing, image editing and page layout. NURBS and freeform surfaces are research only for now.

## Greyed out in the app

The app's menus show these tools greyed out, with a rough window, so you can see what is on the way. They do nothing yet. The ones in preview above stay greyed for everyone else until they are switched on.

- **Revolve** (Late 2027): it will spin a closed sketch round an axis to make a solid.
- **Hole** (Late 2027): it will drill a hole of a set size and depth into a face.
- **Pattern** (Late 2027): it will repeat a body or feature in rows or round a circle.
- **Sweep** (2028): it will move a sketch along a path to make a solid.
- **Loft** (2028): it will blend between two or more sketches to make a solid.
- **Combine** (Early 2027): it will join two bodies into one, cut one from another, or keep only where they overlap.
- **Chamfer** (Early 2027): it will cut a sloped face along the edges you pick.
- **Fillet** (Mid 2027): it will round the edges you pick.
- **Shell** (Late 2027): it will hollow a body out, leaving walls of a set thickness.
- **Draft** (2028): it will slope faces slightly so a moulded part comes out of its mould.
- **Construction plane** (Late 2027): it will make a plane to sketch on: offset from a face, at an angle, or midway between two.
- **Construction axis** (Late 2027): it will make an axis to revolve round or mirror across.
- **Construction point** (Late 2027): it will make a point to measure from or build on.
- **Section view** (Late 2027): it will cut the view open to see inside the part.
