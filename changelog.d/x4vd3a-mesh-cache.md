none

- Saved .spindle packages now carry a mesh cache of the bodies drawn (.spindle plan PR 5a1, docs/open-format/spec.md section 13): mesh.json and mesh.bin straight after the history, stamped with the history's SHA-256 and the kernel's version, written only when what is drawn is that very design (a save during a rebuild has none) and never carried from an opened file. Opening a package rebuilds from the history as always, then compares its cache with the rebuild number for number and logs any difference; the rebuild is what shows. Faces with no name are cached as null. The open format gains encodeMeshCache, decodeMeshCache and meshDifference; the writer refuses any mesh the reader would drop. Tests: hand-worked bytes, the Python judge unpacking caches with struct and writing its own, seeded 32-bit round trips, real-kernel cache-loses tests (a cache moved 1 µm with its hashes right is caught), mutation testing, and a browser check.

public:
- Saved project files now include a quick-display copy of the shapes, checked against the design every time the file opens.
