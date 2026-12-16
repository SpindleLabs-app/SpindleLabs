none

- Save writes a .spindle package (.spindle plan PR 4): "mimetype" stored first so the first bytes tell it from a plain file, manifest.json, then the history part straight after it, byte for byte what the new File > Save as plain JSON writes (kept for good as a debugging export, a .spindlelabs.json file). An opened package's document id, created time, licence, author, remix sources, view, add-on parts and unknown manifest fields are carried into its save; its caches are left behind and its picture is dropped once the design changes; a new design gets a random document id. Old plain .spindle, .json, .spindlelabs.json, .panosolid.json and .fission.json files still open. The open format's manifest writer now keeps -0. Tests: hand-worked manifests, the Python judge and unzip -t on saved packages, seeded save-open-save round trips of hard numbers, deliberate breaks, and a browser check comparing each engine's save of one fixed package with Node's writer.

public:
- Projects now save as compact .spindle packages. Older project files still open, and File > Save as plain JSON still gives a readable JSON copy.
