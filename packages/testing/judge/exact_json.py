"""The Python judge for SpindleLabs's JSON writer (.spindle format plan, PR 1).

A second implementation, written apart from packages/core/src/model/json-text.ts,
that the TypeScript writer is checked against. It reads with Python's own json
module (numbers through float(), which rounds correctly, and the digits for
writing from repr(), Python's shortest round-trip text) and writes with its
own copy of the rules: ECMAScript's Number::toString layout, -0 as "-0",
JSON.stringify's string escapes, two-space indents, index keys first in
numeric order and the rest sorted by UTF-16 code units.

  python3 -I exact_json.py golden <dir>    the hand-written golden files: each
      is read, written again and must be the same bytes; the judge also builds
      each golden project from Python values of its own and writes it, which
      must give the same bytes again.
  python3 -I exact_json.py corpus <file>   lines "<64 bits as 16 hex digits> <text>"
      that SpindleLabs's writer wrote: the text must read back to exactly those
      bits, and the judge's own text for those bits must be the same text.
  python3 -I exact_json.py project <file>  a project's text as SpindleLabs saved it:
      no key twice in one object, and written again it is the same bytes.

Prints one line per check and exits 1 on the first difference.
"""

import json
import math
import struct
import sys
from decimal import Decimal


def number_text(x: float) -> str:
    """A double as ECMAScript's Number::toString writes it, but -0 as "-0"."""
    if not math.isfinite(x):
        raise ValueError(f"{x} is not a number a file can hold")
    if x == 0:
        return "-0" if math.copysign(1.0, x) < 0 else "0"
    if x < 0:
        return "-" + number_text(-x)
    # repr gives the shortest digits that read back to x (nearest x when two do).
    sign, digits, exponent = Decimal(repr(x)).normalize().as_tuple()
    s = "".join(map(str, digits))
    k = len(s)
    n = exponent + k  # x = 0.s × 10^n
    if k <= n <= 21:
        return s + "0" * (n - k)
    if 0 < n <= 21:
        return s[:n] + "." + s[n:]
    if -6 < n <= 0:
        return "0." + "0" * (-n) + s
    e = n - 1
    tail = ("+" if e >= 0 else "-") + str(abs(e))
    return (s if k == 1 else s[0] + "." + s[1:]) + "e" + tail


_ESCAPES = {'"': '\\"', "\\": "\\\\", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t"}


def utf16_units(s: str) -> list:
    """The UTF-16 code units of s. A lone surrogate (which Python's json reads from "\\ud800") is its own unit."""
    out = []
    for ch in s:
        c = ord(ch)
        if c >= 0x10000:
            c -= 0x10000
            out += [0xD800 + (c >> 10), 0xDC00 + (c & 0x3FF)]
        else:
            out.append(c)
    return out


def string_text(s: str) -> str:
    """A string as JSON.stringify writes it (ES2019 well-formed: lone surrogates escaped, lower-case hex)."""
    out = ['"']
    for ch in s:
        c = ord(ch)
        if ch in _ESCAPES:
            out.append(_ESCAPES[ch])
        elif c < 0x20 or 0xD800 <= c <= 0xDFFF:
            out.append("\\u%04x" % c)
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def is_index_key(k: str) -> bool:
    if k == "0":
        return True
    return k.isdigit() and k.isascii() and k[0] != "0" and int(k) < 2**32 - 1


def key_order(keys):
    index = sorted((k for k in keys if is_index_key(k)), key=int)
    rest = sorted((k for k in keys if not is_index_key(k)), key=utf16_units)
    return index + rest


def write(x, indent: str = "") -> str:
    if x is None:
        return "null"
    if x is True:
        return "true"
    if x is False:
        return "false"
    if isinstance(x, float):
        return number_text(x)
    if isinstance(x, int):
        return number_text(float(x))
    if isinstance(x, str):
        return string_text(x)
    inner = indent + "  "
    if isinstance(x, list):
        if not x:
            return "[]"
        return "[\n" + ",\n".join(inner + write(v, inner) for v in x) + "\n" + indent + "]"
    if isinstance(x, dict):
        if not x:
            return "{}"
        return "{\n" + ",\n".join(inner + string_text(k) + ": " + write(x[k], inner) for k in key_order(x.keys())) + "\n" + indent + "}"
    raise TypeError(f"can't write {type(x).__name__}")


class DuplicateKey(Exception):
    pass


def _no_duplicates(pairs):
    seen = {}
    for k, v in pairs:
        if k in seen:
            raise DuplicateKey(k)
        seen[k] = v
    return seen


def _refuse_constant(name):
    raise ValueError(f"{name} is not JSON")


def read(text: str):
    """Text as Python values: every number a float (as JavaScript reads it), a key twice refused, NaN refused."""
    return json.loads(text, object_pairs_hook=_no_duplicates, parse_float=float, parse_int=float, parse_constant=_refuse_constant)


def bits(x: float) -> int:
    return struct.unpack(">Q", struct.pack(">d", x))[0]


def from_bits(b: int) -> float:
    return struct.unpack(">d", struct.pack(">Q", b))[0]


# The golden projects, built from Python's own values (not read from the files).
def _feature(fid, typ, params, summary, label):
    return {"id": fid, "intent": {"type": typ, "parameters": params, "summary": summary}, "provenance": {"self": {"workspace": "design", "id": fid, "label": label}, "from": []}, "dependsOn": [], "suppressed": False}


def _project(name, workspaces):
    return {"formatVersion": 2, "name": name, "units": {"length": "mm"}, "materials": [], "links": [], "workspaces": workspaces}


GOLDEN = {
    "empty": _project("Untitled", {}),
    "box": _project("One box", {"design": {"version": 32, "nextId": 2, "profiles": [], "sketches": [], "timeline": {"features": [_feature("feature-1", "box", {"width": 40, "depth": 30, "height": 20}, "Box: 40 × 30 × 20 mm", "Box 1")]}, "bodies": [{"id": "body:feature-1", "number": 1}], "nextBody": 2}}),
    "numbers": _project("Awkward numbers", {"design": {"version": 32, "nextId": 7, "profiles": [], "sketches": [{"id": "sketch-1", "points": [{"id": "point-2", "x": -0.0, "y": 5e-324}, {"id": "point-3", "x": 1e21, "y": 0.1 + 0.2}, {"id": "point-4", "x": float(9007199254740993), "y": -0.0}], "curves": [], "constraints": []}], "timeline": {"features": [_feature("sketch-1", "sketch", {"plane": "XY"}, "Sketch 1 on the XY plane", "Sketch 1")]}, "bodies": [], "nextBody": 1}}),
}


def fail(message: str):
    print(f"FAIL {message}")
    sys.exit(1)


def main(argv):
    if len(argv) != 3 or argv[1] not in ("golden", "corpus", "project"):
        print(__doc__)
        sys.exit(2)
    mode, path = argv[1], argv[2]
    if mode == "golden":
        import os
        for name, value in GOLDEN.items():
            with open(os.path.join(path, name + ".spindlelabs.json"), "rb") as f:
                raw = f.read()
            text = raw.decode("utf-8")
            if write(read(text)) + "\n" != text:
                fail(f"{name}: read and written again, the bytes differ")
            if write(value) + "\n" != text:
                fail(f"{name}: the judge's own project is not the file's bytes")
            print(f"ok {name} ({len(raw)} bytes)")
    elif mode == "corpus":
        count = 0
        with open(path, encoding="utf-8") as f:
            for line_number, line in enumerate(f, 1):
                hex_bits, text = line.rstrip("\n").split(" ", 1)
                want = int(hex_bits, 16)
                got = read(text)
                if bits(got) != want:
                    fail(f"line {line_number}: {text} reads as {bits(got):016x}, not {want:016x}")
                mine = number_text(from_bits(want))
                if mine != text:
                    fail(f"line {line_number}: the judge writes {hex_bits} as {mine}, SpindleLabs as {text}")
                count += 1
        print(f"ok corpus ({count} numbers)")
    else:
        with open(path, encoding="utf-8") as f:
            text = f.read()
        try:
            value = read(text)
        except DuplicateKey as e:
            fail(f"the key {e} appears twice")
        if write(value) + "\n" != text:
            fail("read and written again, the bytes differ")
        print(f"ok project ({len(text)} characters)")


if __name__ == "__main__":
    main(sys.argv)
