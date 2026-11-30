# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Guard the humanizer pass: snapshot the hard content of prose files, then compare after rewriting.

  uv run prose_guard.py snapshot guide.md qa-extra.md sheet.yaml --out guard.json
  (humanizer pass)
  uv run prose_guard.py compare guard.json

Hard content: numbers with units, $math$, `code` identifiers, source locators like (L04 slide 12).
Any difference is printed; exit 1 when something was lost or added. Each one is either intended
(and in the claims ledger) or reverted.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

UNITS = r"ns|µs|us|ms|s|ps|Hz|kHz|MHz|GHz|px|dB|dBm|W|mW|V|mV|A|mA|bits?|B|KB|MB|Kbit|kbit|baud|%|°"
PATTERNS = {
    "number": rf"(?<![\w.])[+−-]?\d[\d,]*(?:\.\d+)?\s?(?:{UNITS})(?![A-Za-z])",
    "math": r"\$\$.+?\$\$|\$[^$\n]+\$",
    "code": r"`[^`\n]+`",
    "locator": r"\((?:[A-Z]{1,4}\d{1,2}|HW\d+|PS\d+|L\d+)[^()]{0,40}\)",
}


def extract(paths: list[Path]) -> dict[str, dict[str, int]]:
    out: dict[str, Counter] = {k: Counter() for k in PATTERNS}
    for p in paths:
        text = re.sub(r"<!--.*?-->", "", p.read_text(encoding="utf-8"), flags=re.S)
        for kind, pat in PATTERNS.items():
            for m in re.finditer(pat, text, re.S):
                out[kind][re.sub(r"\s+", " ", m.group(0))] += 1
    return {k: dict(v) for k, v in out.items()}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("snapshot")
    s.add_argument("files", type=Path, nargs="+")
    s.add_argument("--out", type=Path, required=True)
    c = sub.add_parser("compare")
    c.add_argument("snapshot", type=Path)
    a = ap.parse_args()
    if a.cmd == "snapshot":
        a.out.write_text(json.dumps({"files": [str(f) for f in a.files], "items": extract(a.files)}, ensure_ascii=False, indent=1))
        n = sum(sum(v.values()) for v in extract(a.files).values())
        print(f"snapshot of {n} items from {len(a.files)} files -> {a.out}")
        return
    snap = json.loads(a.snapshot.read_text())
    now = extract([Path(f) for f in snap["files"]])
    diffs = []
    for kind in PATTERNS:
        before, after = Counter(snap["items"].get(kind, {})), Counter(now.get(kind, {}))
        for item, n in (before - after).items():
            diffs.append(f"lost   {kind:7} {item!r} x{n}")
        for item, n in (after - before).items():
            diffs.append(f"added  {kind:7} {item!r} x{n}")
    for d in diffs:
        print(d)
    print(f"{len(diffs)} difference(s)")
    sys.exit(1 if diffs else 0)


if __name__ == "__main__":
    main()
