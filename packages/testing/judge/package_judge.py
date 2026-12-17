"""The Python judge for SpindleLabs packages (.spindle plan PR 3).

A second implementation of the package layout (docs/open-format/spec.md),
written apart from packages/open-format: it builds packages for SpindleLabs to
open, and checks the packages SpindleLabs writes, with Python's own zipfile,
zlib.crc32 and hashlib.sha256.

  python3 -I package_judge.py write-struct <plain> <out> [options]
      lays a package out byte by byte with struct, every entry stored (method
      0), as spec section 4 fixes it: "mimetype" first, "manifest.json"
      second, then project.json holding the plain file's exact bytes.
      Options add optional parts SpindleLabs must ignore:
        --brep <file>         a brep cache made from this history (fresh)
        --stale-brep <file>   a brep cache naming another history (stale)
        --mesh <file>         a mesh cache built here (mesh.json + mesh.bin, struct
                              little-endian float32/uint32) from a JSON list of
                              {"kernel", "bodies": [{id, number, faces, positions,
                              indices, triangleFaces}]}, stamped with this history
        --stale-mesh <file>   the same, stamped with another history's SHA-256
        --thumbnail <file>    a PNG picture
        --licence <id>        the document's licence (default "none")
        --author <name>       the document's author display name
  python3 -I package_judge.py write-zipfile <plain> <out>
      the same package through zipfile (mimetype stored, the rest deflated).
  python3 -I package_judge.py mesh-dump <package>
      prints a saved package's mesh cache as JSON, every number unpacked here
      with struct (float32 widened exactly to a Python float), after checking
      (spec section 13) its source, ranges, indices and bounding boxes.
  python3 -I package_judge.py brep-box <plain> <out> [kernel]
      writes, by hand, the solid cache (spec section 12) of a 40 x 30 x 20 mm
      box with a corner at the origin, made from the plain file's history: 8
      vertices, 12 line edges, 6 planes, every loop counter-clockwise seen
      from outside, no p-curves (planes have none), every tolerance 10 nm.
  python3 -I package_judge.py brep-dump <package>
      checks a saved package's solid cache (spec section 12: every field,
      index, name and range, worked here apart from the app's checker), then
      prints each body's id, number, counts, and, for a body of flat faces,
      its volume and area worked from its loops (divergence theorem).
  python3 -I package_judge.py check <package> <plain>
      reads a package SpindleLabs wrote: zipfile.testzip, the first entry
      "mimetype" stored with no extra field and the media type at offset 38,
      "manifest.json" second, every entry's CRC-32 recomputed with zlib, every
      part's size and SHA-256 recomputed with hashlib against the manifest,
      the history part the third entry (straight after the manifest, as
      SpindleLabs saves it) and byte for byte the plain file; a mesh cache, if
      any, made from this history and well formed (as mesh-dump checks it); a
      solid cache, if any, the same (as brep-dump checks it).

Prints one line per check and exits 1 on the first difference.
"""

import hashlib
import io
import json
import struct
import sys
import zipfile
import zlib

MEDIA = b"application/vnd.spindlelabs.project+zip"
PLAIN_MEDIA = "application/vnd.spindlelabs.project+json"
DOS_DATE_1980 = (0 << 9) | (1 << 5) | 1  # 1980-01-01: year 0 from 1980, month 1, day 1


def fail(message: str) -> None:
    print(f"DIFFERENT: {message}")
    sys.exit(1)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def manifest_for(history: bytes, extra_parts, licence: str, author) -> bytes:
    """The manifest as spec section 5 lists it, keys sorted, two-space indent, final newline."""
    name = json.loads(history.decode("utf-8")).get("name") or "Untitled"
    document = {
        "id": "judge:" + sha(history)[:32],
        "revision": "judge:" + sha(history)[:16],
        "title": name[:200],
        "created": "2026-12-16T00:00:00Z",
        "modified": "2026-12-16T00:00:00Z",
        "licence": licence,
    }
    if author is not None:
        document["author"] = {"displayName": author}
    parts = [{"path": "project.json", "role": "history", "mediaType": PLAIN_MEDIA, "size": len(history), "sha256": sha(history)}]
    for path, role, media, data, more in extra_parts:
        parts.append({"path": path, "role": role, "mediaType": media, "size": len(data), "sha256": sha(data), **more})
    manifest = {
        "format": "spindlelabs-project",
        "version": "0.1",
        "minReaderVersion": "0.1",
        "generator": {"name": "SpindleLabs package judge (Python)", "version": "1"},
        "units": {"length": "mm", "angle": "deg", "axes": "right-handed, Z up"},
        "document": document,
        "extensionsUsed": [],
        "extensionsRequired": [],
        "parts": parts,
    }
    return (json.dumps(manifest, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8")


def stored_zip(entries) -> bytes:
    """Local headers back to back from offset 0, then the central directory, then the end record (APPNOTE 4.3)."""
    out = io.BytesIO()
    central = io.BytesIO()
    for name, data in entries:
        name_bytes = name.encode("ascii")
        crc = zlib.crc32(data) & 0xFFFFFFFF
        offset = out.tell()
        # local header: signature, version 20, flags 0, method 0, time 0, date, crc, sizes, name length, extra length 0
        out.write(struct.pack("<IHHHHHIIIHH", 0x04034B50, 20, 0, 0, 0, DOS_DATE_1980, crc, len(data), len(data), len(name_bytes), 0))
        out.write(name_bytes)
        out.write(data)
        # central header: signature, made by 20, needed 20, flags, method, time, date, crc, sizes, name/extra/comment
        # lengths, disk 0, internal attributes 0, external attributes 0, local header offset
        central.write(struct.pack("<IHHHHHHIIIHHHHHII", 0x02014B50, 20, 20, 0, 0, 0, DOS_DATE_1980, crc, len(data), len(data), len(name_bytes), 0, 0, 0, 0, 0, offset))
        central.write(name_bytes)
    start = out.tell()
    directory = central.getvalue()
    out.write(directory)
    count = len(entries)
    out.write(struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, count, count, len(directory), start, 0))
    return out.getvalue()


def options(args):
    extra, licence, author = [], "none", None
    i = 0
    while i < len(args):
        flag, value = args[i], args[i + 1]
        i += 2
        if flag in ("--brep", "--stale-brep"):
            extra.append(("cache/brep.json", "brep", "application/json", open(value, "rb").read(), flag))
        elif flag in ("--mesh", "--stale-mesh"):
            extra.append(("mesh.json", "mesh", "application/json", open(value, "rb").read(), flag))
        elif flag == "--thumbnail":
            extra.append(("thumbnail.png", "thumbnail", "image/png", open(value, "rb").read(), flag))
        elif flag == "--licence":
            licence = value
        elif flag == "--author":
            author = value
        else:
            fail(f"unknown option {flag}")
    return extra, licence, author


def mesh_parts(spec: dict, history_sha: str):
    """mesh.json and mesh.bin from a list of bodies, laid out as spec section 13 says: per body its positions, indices and triangle faces."""
    source = {"historySha256": history_sha, "kernel": spec["kernel"]}
    data = bytearray()
    bodies = []
    for b in spec["bodies"]:
        pos = [struct.unpack("<f", struct.pack("<f", x))[0] for x in b["positions"]]
        def span(values, fmt):
            offset = len(data)
            for x in values:
                data.extend(struct.pack(fmt, x))
            return offset
        entry = {"id": b["id"], "number": b["number"], "faces": b["faces"]}
        entry["positions"] = {"offset": span(pos, "<f"), "count": len(pos) // 3}
        entry["indices"] = {"offset": span(b["indices"], "<I"), "count": len(b["indices"])}
        entry["triangleFaces"] = {"offset": span(b["triangleFaces"], "<I"), "count": len(b["triangleFaces"])}
        entry["min"] = [min(pos[k::3], default=0) for k in range(3)]
        entry["max"] = [max(pos[k::3], default=0) for k in range(3)]
        bodies.append(entry)
    mesh = {"version": 1, "source": source, "data": "mesh.bin", "bodies": bodies}
    return json.dumps(mesh, indent=2, sort_keys=True).encode("utf-8") + b"\n", bytes(data), source


def with_sources(history: bytes, extra):
    """A cache part's manifest "source": this history's SHA-256 (fresh) or another's (stale), and the kernel the cache names."""
    out = []
    for path, role, media, data, flag in extra:
        more = {}
        if role == "mesh":
            stamp = sha(history) if flag == "--mesh" else sha(history + b" another")
            mesh_json, mesh_bin, source = mesh_parts(json.loads(data.decode("utf-8")), stamp)
            out.append((path, role, media, mesh_json, {"source": source}))
            out.append(("mesh.bin", "mesh-data", "application/octet-stream", mesh_bin, {}))
            continue
        if role == "brep":
            own = json.loads(data.decode("utf-8"))["source"]
            more["source"] = {"historySha256": own["historySha256"], "kernel": own["kernel"]}
            if flag == "--brep" and own["historySha256"] != sha(history):
                fail("--brep was given a cache made from another history")
            if flag == "--stale-brep" and own["historySha256"] == sha(history):
                fail("--stale-brep was given a cache made from this history")
        out.append((path, role, media, data, more))
    return out


def write_struct(plain: str, target: str, args) -> None:
    history = open(plain, "rb").read()
    extra, licence, author = options(args)
    extra = with_sources(history, extra)
    entries = [("mimetype", MEDIA), ("manifest.json", manifest_for(history, extra, licence, author)), ("project.json", history)]
    entries += [(path, data) for path, _role, _media, data, _more in extra]
    data = stored_zip(entries)
    open(target, "wb").write(data)
    print(f"OK wrote {target}: {len(entries)} stored entries, {len(data)} bytes")


def write_zipfile(plain: str, target: str) -> None:
    history = open(plain, "rb").read()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        def add(name, data, method):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = method
            z.writestr(info, data)
        add("mimetype", MEDIA, zipfile.ZIP_STORED)
        add("manifest.json", manifest_for(history, [], "none", None), zipfile.ZIP_DEFLATED)
        add("project.json", history, zipfile.ZIP_DEFLATED)
    open(target, "wb").write(out.getvalue())
    print(f"OK wrote {target} with zipfile: {len(out.getvalue())} bytes")


def read_mesh(z, manifest, history_sha: str):
    """The package's mesh cache, every number unpacked with struct and checked as spec section 13 says; None when it has none."""
    meshes = [p for p in manifest["parts"] if p["role"] == "mesh"]
    if not meshes:
        return None
    part = meshes[0]
    mesh = json.loads(z.read(part["path"]).decode("utf-8"))
    if part["source"]["historySha256"] != history_sha or mesh["source"] != part["source"]:
        fail("the mesh cache is not stamped with this history's SHA-256 in both places")
    datas = [p for p in manifest["parts"] if p["role"] == "mesh-data"]
    if len(datas) != 1 or datas[0]["path"] != mesh["data"]:
        fail("the mesh cache's data part is not the one mesh.json names")
    data = z.read(mesh["data"])
    out = []
    for b in mesh["bodies"]:
        def unpack(spanned, fmt, width):
            offset, count = spanned["offset"], spanned["count"] * width
            if offset % 4 or offset + 4 * count > len(data):
                fail(f"{b['id']}: a span runs past the mesh data or is not 4-aligned")
            return [struct.unpack_from(fmt, data, offset + 4 * k)[0] for k in range(count)]
        pos = unpack(b["positions"], "<f", 3)
        idx = unpack(b["indices"], "<I", 1)
        tri = unpack(b["triangleFaces"], "<I", 1)
        if len(idx) % 3 or len(tri) != len(idx) // 3:
            fail(f"{b['id']}: not three indices and one face per triangle")
        if any(i >= len(pos) // 3 for i in idx) or any(f >= len(b["faces"]) for f in tri):
            fail(f"{b['id']}: an index out of range")
        if any(x != x or abs(x) > 1_000_000 for x in pos):
            fail(f"{b['id']}: a position not finite or past 1 km")
        box = ([min(pos[k::3], default=0) for k in range(3)], [max(pos[k::3], default=0) for k in range(3)])
        if [b["min"], b["max"]] != list(box):
            fail(f"{b['id']}: min/max is not the stored positions' own box")
        out.append({"id": b["id"], "number": b["number"], "faces": b["faces"], "positions": pos, "indices": idx, "triangleFaces": tri})
    return out


VEC_OK = lambda v: isinstance(v, list) and len(v) == 3 and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in v)
NUM_OK = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool) and x == x and abs(x) != float("inf")
SIZE_OK = lambda x: NUM_OK(x) and x > 0
WHOLE = lambda lo, hi: (lambda x: NUM_OK(x) and float(x).is_integer() and lo <= x <= hi)
BOOL_OK = lambda x: isinstance(x, bool)
CURVES = {
    "line": {"origin": VEC_OK, "direction": VEC_OK},
    "circle": {"centre": VEC_OK, "normal": VEC_OK, "xAxis": VEC_OK, "radius": SIZE_OK},
    "ellipse": {"centre": VEC_OK, "normal": VEC_OK, "majorAxis": VEC_OK, "minorRadius": SIZE_OK, "base": VEC_OK,
                "baseAngle": NUM_OK, "xAxis": VEC_OK, "yAxis": VEC_OK, "majorRadius": SIZE_OK},
}
SURFACES = {
    "plane": {"origin": VEC_OK, "xAxis": VEC_OK, "normal": VEC_OK, "sense": BOOL_OK},
    "cylinder": {"origin": VEC_OK, "axis": VEC_OK, "xAxis": VEC_OK, "radius": SIZE_OK, "sense": BOOL_OK},
    "sphere": {"centre": VEC_OK, "axis": VEC_OK, "xAxis": VEC_OK, "radius": SIZE_OK, "sense": BOOL_OK},
}
TURN = WHOLE(-2 ** 31, 2 ** 31 - 1)
PCURVES = {
    "line": {"u": NUM_OK, "v0": NUM_OK, "dv": NUM_OK, "turn": TURN},
    "circle": {"u0": NUM_OK, "du": NUM_OK, "v": NUM_OK, "turn": TURN},
    "sine": {"u0": NUM_OK, "du": NUM_OK, "v0": NUM_OK, "t0": NUM_OK, "amp": NUM_OK, "turn": TURN},
    "chart": {"u": NUM_OK, "t": NUM_OK, "half": NUM_OK, "turn": TURN, "wind": WHOLE(-1, 1)},
}


def within_km(v) -> bool:
    if isinstance(v, bool) or isinstance(v, str) or v is None:
        return True
    if isinstance(v, (int, float)):
        return abs(v) <= 1_000_000
    if isinstance(v, list):
        return all(within_km(x) for x in v)
    return all(within_km(x) for x in v.values())


def check_shape(v, kinds, where: str, sized: bool) -> None:
    if not isinstance(v, dict) or v.get("type") not in kinds:
        fail(f"{where}.type is not one of {', '.join(kinds)}")
    for field, ok in kinds[v["type"]].items():
        if field not in v or not ok(v[field]):
            fail(f"{where}.{field} is missing or not the right kind")
    if sized and not within_km(v):
        fail(f"{where} has a number beyond 1 km")


def check_brep_body(b: dict, at: str) -> None:
    """Spec section 12, worked here apart from packages/open-format/src/caches.ts."""
    if not isinstance(b.get("id"), str) or not b["id"].startswith("body:"):
        fail(f"{at}.id does not start body:")
    if not WHOLE(1, 2 ** 53 - 1)(b.get("number")):
        fail(f"{at}.number is not a counting number")
    vertices, edges, faces = b.get("vertices"), b.get("edges"), b.get("faces")
    if not all(isinstance(x, list) for x in (vertices, edges, faces)):
        fail(f"{at} needs vertices, edges and faces lists")
    if not all(VEC_OK(v) and within_km(v) for v in vertices):
        fail(f"{at}: a vertex is not [x, y, z] within 1 km")
    tols = b.get("vertexTolerances")
    if not isinstance(tols, list) or len(tols) != len(vertices) or not all(SIZE_OK(t) for t in tols):
        fail(f"{at}.vertexTolerances is not one tolerance above 0 per vertex")
    for i, e in enumerate(edges):
        w = f"{at}.edges[{i}]"
        if not (e.get("name") is None or (isinstance(e["name"], str) and e["name"].startswith("edge:"))):
            fail(f"{w}.name is not null or edge:...")
        check_shape(e.get("curve"), CURVES, f"{w}.curve", True)
        for end in ("start", "end"):
            if not WHOLE(0, len(vertices) - 1)(e.get(end)):
                fail(f"{w}.{end} is not a vertex index")
        if not (isinstance(e.get("t"), list) and len(e["t"]) == 2 and all(NUM_OK(t) for t in e["t"])):
            fail(f"{w}.t is not [t0, t1]")
        if not SIZE_OK(e.get("tolerance")):
            fail(f"{w}.tolerance is not above 0")
    use = WHOLE(-len(edges), len(edges) - 1)
    for i, f in enumerate(faces):
        w = f"{at}.faces[{i}]"
        if not (f.get("name") is None or (isinstance(f["name"], str) and f["name"].startswith("face:"))):
            fail(f"{w}.name is not null or face:...")
        check_shape(f.get("surface"), SURFACES, f"{w}.surface", True)
        loops, pcurves = f.get("loops"), f.get("pcurves")
        if not isinstance(loops, list) or not isinstance(pcurves, list) or len(loops) != len(pcurves):
            fail(f"{w}: not one p-curve list per loop")
        for l, (loop, pcs) in enumerate(zip(loops, pcurves)):
            if not isinstance(loop, list) or not all(use(k) for k in loop):
                fail(f"{w}.loops[{l}] is not edge uses")
            if not isinstance(pcs, list) or len(pcs) != len(loop):
                fail(f"{w}.pcurves[{l}] is not one per edge use")
            for k, p in enumerate(pcs):
                if p is not None:
                    check_shape(p, PCURVES, f"{w}.pcurves[{l}][{k}]", False)
    shells = b.get("shells")
    if not isinstance(shells, list) or not all(isinstance(s, list) and all(WHOLE(0, len(faces) - 1)(x) for x in s) for s in shells):
        fail(f"{at}.shells is not lists of face indices")


def flat_measures(b: dict):
    """Volume and area of a body of flat faces, from its loops (None, None when a face or edge is not flat or straight).

    Each loop runs counter-clockwise seen from outside, so a face's area vector is half the sum of p_i x p_(i+1) round
    its loops (holes run the other way and subtract themselves), and the volume is a third of the sum over faces of
    (a point of the face) . (its area vector): the divergence theorem with the field x / 3.
    """
    if any(f["surface"]["type"] != "plane" for f in b["faces"]) or any(e["curve"]["type"] != "line" for e in b["edges"]):
        return None, None
    # measured from the body's first corner (the divergence theorem's sum is the same from any point): far from the
    # origin, world coordinates would cancel each other's digits away
    o = b["vertices"][0] if b["vertices"] else [0, 0, 0]
    pts = [[p[k] - o[k] for k in range(3)] for p in b["vertices"]]
    volume, area = 0.0, 0.0
    for f in b["faces"]:
        vec = [0.0, 0.0, 0.0]
        anchor = None
        for loop in f["loops"]:
            ring = []
            for k in loop:
                k = int(k)
                e = b["edges"][k if k >= 0 else -k - 1]
                ring.append(pts[int(e["start"] if k >= 0 else e["end"])])
            for i, p in enumerate(ring):
                q = ring[(i + 1) % len(ring)]
                vec[0] += (p[1] * q[2] - p[2] * q[1]) / 2
                vec[1] += (p[2] * q[0] - p[0] * q[2]) / 2
                vec[2] += (p[0] * q[1] - p[1] * q[0]) / 2
            anchor = anchor or ring[0]
        if anchor is None:
            continue
        area += (vec[0] ** 2 + vec[1] ** 2 + vec[2] ** 2) ** 0.5
        volume += sum(anchor[k] * vec[k] for k in range(3)) / 3
    return volume, area


def read_brep(z, manifest, history_sha: str):
    """The package's solid cache, checked as spec section 12 says, each body's counts and flat measures; None when it has none."""
    breps = [p for p in manifest["parts"] if p["role"] == "brep"]
    if not breps:
        return None
    part = breps[0]
    brep = json.loads(z.read(part["path"]).decode("utf-8"))
    if part["source"]["historySha256"] != history_sha or brep.get("source") != part["source"]:
        fail("the solid cache is not stamped with this history's SHA-256 in both places")
    if brep.get("version") != 1 or not isinstance(brep.get("bodies"), list):
        fail("the solid cache is not version 1 with a bodies list")
    out = []
    for i, b in enumerate(brep["bodies"]):
        check_brep_body(b, f"bodies[{i}]")
        volume, area = flat_measures(b)
        out.append({"id": b["id"], "number": b["number"], "vertices": b["vertices"], "edges": len(b["edges"]), "faces": len(b["faces"]),
                    "shells": len(b["shells"]), "volume": volume, "area": area})
    return out


def brep_dump(package: str) -> None:
    with zipfile.ZipFile(open(package, "rb")) as z:
        manifest = json.loads(z.read("manifest.json").decode("utf-8"))
        history = [p for p in manifest["parts"] if p["role"] == "history"][0]
        bodies = read_brep(z, manifest, sha(z.read(history["path"])))
    print(json.dumps({"bodies": bodies}))


def brep_box(plain: str, target: str, kernel: str) -> None:
    """A 40 x 30 x 20 mm box's solid cache, every number put here by hand (spec section 12)."""
    X, Y, Z = 40, 30, 20
    # corners: bottom 0-3 counter-clockwise seen from above, top 4-7 above them
    vertices = [[0, 0, 0], [X, 0, 0], [X, Y, 0], [0, Y, 0], [0, 0, Z], [X, 0, Z], [X, Y, Z], [0, Y, Z]]
    pairs = [(0, 1), (1, 2), (2, 3), (3, 0), (4, 5), (5, 6), (6, 7), (7, 4), (0, 4), (1, 5), (2, 6), (3, 7)]
    edges = []
    for a, b in pairs:
        d = [vertices[b][k] - vertices[a][k] for k in range(3)]
        length = max(abs(x) for x in d)  # each edge runs along one axis
        edges.append({"name": None, "curve": {"type": "line", "origin": vertices[a], "direction": [x / length for x in d]},
                      "start": a, "end": b, "t": [0, length], "tolerance": 0.00001})
    # each face: its outward normal, an x axis in it, and its loop counter-clockwise seen from outside (edge uses)
    faces = [
        ([0, 0, -1], [1, 0, 0], [-4, -3, -2, -1]),   # bottom, seen from below: 0 3 2 1
        ([0, 0, 1], [1, 0, 0], [4, 5, 6, 7]),        # top: 4 5 6 7
        ([0, -1, 0], [1, 0, 0], [0, 9, -5, -9]),     # front y = 0: 0 1 5 4
        ([1, 0, 0], [0, 1, 0], [1, 10, -6, -10]),    # right x = 40: 1 2 6 5
        ([0, 1, 0], [-1, 0, 0], [2, 11, -7, -11]),   # back y = 30: 2 3 7 6
        ([-1, 0, 0], [0, -1, 0], [3, 8, -8, -12]),   # left x = 0: 3 0 4 7
    ]
    out = []
    for normal, x_axis, loop in faces:
        first = loop[0]
        e = edges[first if first >= 0 else -first - 1]
        origin = vertices[e["start"] if first >= 0 else e["end"]]
        out.append({"name": None, "surface": {"type": "plane", "origin": origin, "xAxis": x_axis, "normal": normal, "sense": True},
                    "loops": [loop], "pcurves": [[None] * len(loop)]})
    history = open(plain, "rb").read()
    cache = {"version": 1, "source": {"historySha256": sha(history), "kernel": kernel},
             "bodies": [{"id": "body:feature-1", "number": 1, "vertices": vertices, "vertexTolerances": [0.00001] * 8,
                         "edges": edges, "faces": out, "shells": [list(range(6))]}]}
    open(target, "w").write(json.dumps(cache, indent=2, sort_keys=True) + "\n")
    print(f"OK wrote {target}")


def mesh_dump(package: str) -> None:
    with zipfile.ZipFile(open(package, "rb")) as z:
        manifest = json.loads(z.read("manifest.json").decode("utf-8"))
        history = [p for p in manifest["parts"] if p["role"] == "history"][0]
        bodies = read_mesh(z, manifest, sha(z.read(history["path"])))
    print(json.dumps({"bodies": bodies}))


def check(package: str, plain: str) -> None:
    data = open(package, "rb").read()
    history = open(plain, "rb").read()
    if data[:4] != b"PK\x03\x04":
        fail("does not start PK\\x03\\x04")
    if data[30:38] != b"mimetype" or data[38:38 + len(MEDIA)] != MEDIA:
        fail("mimetype and its media type are not at offsets 30 and 38")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        bad = z.testzip()
        if bad is not None:
            fail(f"testzip: {bad} is damaged")
        infos = z.infolist()
        if [i.filename for i in infos[:2]] != ["mimetype", "manifest.json"]:
            fail(f"first entries are {[i.filename for i in infos[:2]]}")
        first = infos[0]
        if first.compress_type != zipfile.ZIP_STORED or first.extra != b"" or first.flag_bits & 0x08:
            fail("mimetype is not stored plainly")
        for info in infos:
            body = z.read(info.filename)
            if zlib.crc32(body) & 0xFFFFFFFF != info.CRC:
                fail(f"{info.filename}: zlib CRC-32 differs from the header's")
            if len(body) != info.file_size:
                fail(f"{info.filename}: size differs from the header's")
        manifest = json.loads(z.read("manifest.json").decode("utf-8"))
        listed = {p["path"] for p in manifest["parts"]}
        names = {i.filename for i in infos[2:] if not i.filename.endswith("/")}
        if listed != names:
            fail(f"manifest lists {sorted(listed)}, zip holds {sorted(names)}")
        for part in manifest["parts"]:
            body = z.read(part["path"])
            if len(body) != part["size"] or sha(body) != part["sha256"]:
                fail(f"{part['path']}: size or hashlib SHA-256 differs from the manifest")
        histories = [p for p in manifest["parts"] if p["role"] == "history"]
        if len(histories) != 1:
            fail("not exactly one history part")
        if len(infos) < 3 or infos[2].filename != histories[0]["path"]:
            fail("the history part is not the entry straight after the manifest")
        if z.read(histories[0]["path"]) != history:
            fail("the history part is not the plain file byte for byte")
        mesh = read_mesh(z, manifest, sha(history))
        brep = read_brep(z, manifest, sha(history))
    cached = "" if mesh is None else f", mesh cache of {len(mesh)} bodies checked"
    cached += "" if brep is None else f", solid cache of {len(brep)} bodies checked"
    print(f"OK {package}: {len(infos)} entries, CRC-32 and SHA-256 recomputed, history identical{cached}")


def main() -> None:
    if len(sys.argv) >= 4 and sys.argv[1] == "write-struct":
        write_struct(sys.argv[2], sys.argv[3], sys.argv[4:])
    elif len(sys.argv) == 4 and sys.argv[1] == "write-zipfile":
        write_zipfile(sys.argv[2], sys.argv[3])
    elif len(sys.argv) in (4, 5) and sys.argv[1] == "brep-box":
        brep_box(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) == 5 else "python-1")
    elif len(sys.argv) == 3 and sys.argv[1] == "brep-dump":
        brep_dump(sys.argv[2])
    elif len(sys.argv) == 3 and sys.argv[1] == "mesh-dump":
        mesh_dump(sys.argv[2])
    elif len(sys.argv) == 4 and sys.argv[1] == "check":
        check(sys.argv[2], sys.argv[3])
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    main()
