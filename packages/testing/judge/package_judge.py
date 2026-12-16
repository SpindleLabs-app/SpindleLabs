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
        --thumbnail <file>    a PNG picture
        --licence <id>        the document's licence (default "none")
        --author <name>       the document's author display name
  python3 -I package_judge.py write-zipfile <plain> <out>
      the same package through zipfile (mimetype stored, the rest deflated).
  python3 -I package_judge.py check <package> <plain>
      reads a package SpindleLabs wrote: zipfile.testzip, the first entry
      "mimetype" stored with no extra field and the media type at offset 38,
      "manifest.json" second, every entry's CRC-32 recomputed with zlib, every
      part's size and SHA-256 recomputed with hashlib against the manifest,
      the history part the third entry (straight after the manifest, as
      SpindleLabs saves it) and byte for byte the plain file.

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
        elif flag == "--thumbnail":
            extra.append(("thumbnail.png", "thumbnail", "image/png", open(value, "rb").read(), flag))
        elif flag == "--licence":
            licence = value
        elif flag == "--author":
            author = value
        else:
            fail(f"unknown option {flag}")
    return extra, licence, author


def with_sources(history: bytes, extra):
    """A cache part's manifest "source": this history's SHA-256 (fresh) or another's (stale), and the kernel the cache names."""
    out = []
    for path, role, media, data, flag in extra:
        more = {}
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
    print(f"OK {package}: {len(infos)} entries, CRC-32 and SHA-256 recomputed, history identical")


def main() -> None:
    if len(sys.argv) >= 4 and sys.argv[1] == "write-struct":
        write_struct(sys.argv[2], sys.argv[3], sys.argv[4:])
    elif len(sys.argv) == 4 and sys.argv[1] == "write-zipfile":
        write_zipfile(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 4 and sys.argv[1] == "check":
        check(sys.argv[2], sys.argv[3])
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    main()
