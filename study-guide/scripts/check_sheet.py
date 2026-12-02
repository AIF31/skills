# /// script
# requires-python = ">=3.10"
# dependencies = ["markdown>=3.7,<4", "pyyaml>=6", "pillow>=10"]
# ///
"""Check a built Cheat Sheet PDF against its sheet.yaml.

  uv run check_sheet.py "Cheat Sheet.pdf" --sheet sheet.yaml [--facts facts.yaml] [--log build.log]

Gates (FAIL, exit 1): page count for the sheet's kind, paper size, overfull boxes (LaTeX log),
each side at least 85 % filled unless `sparse: true` (approved in the plan), smallest type,
a number split from its unit across lines, every box title present, sides in order, the
"Study only" line on every page of a study-only sheet, extractable text.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

import studylib as sl

PAPER_PT = {"a4-landscape": (841.89, 595.28), "a4-portrait": (595.28, 841.89),
            "letter-landscape": (792.0, 612.0), "letter-portrait": (612.0, 792.0)}
MARGIN_CM = {"top": 0.5, "bottom": 0.45, "side": 0.65}
results: list[tuple[str, str, str]] = []


def report(level: str, name: str, detail: str) -> None:
    results.append((level, name, detail))


def plain(s: str) -> str:
    s = re.sub(r"\$[^$]*\$|`|\*\*", lambda m: "" if m.group(0).startswith("$") else "", s)
    return re.sub(r"\s+", " ", s).strip()


def pdf_text(pdf: Path, page: int) -> str:
    return subprocess.run(["pdftotext", "-f", str(page), "-l", str(page), str(pdf), "-"],
                          capture_output=True, text=True).stdout


def fill_fractions(pdf: Path, page: int, columns: int) -> list[float]:
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["pdftoppm", "-r", "50", "-gray", "-f", str(page), "-l", str(page), str(pdf), f"{d}/p"], check=True)
        img = Image.open(next(Path(d).glob("p*.pgm")))
        w, h = img.size
        px = img.load()
        dpi = 50
        top = int(MARGIN_CM["top"] / 2.54 * dpi)
        bottom = h - int(MARGIN_CM["bottom"] / 2.54 * dpi)
        side = int(MARGIN_CM["side"] / 2.54 * dpi)
        span = (w - 2 * side) / columns
        out = []
        for c in range(columns):
            x0, x1 = int(side + c * span + 2), int(side + (c + 1) * span - 2)
            last = top
            for y in range(bottom - 1, top, -1):
                if any(px[x, y] < 200 for x in range(x0, x1, 2)):
                    last = y
                    break
            out.append((last - top) / max(bottom - top, 1))
        return out


def min_word_height(pdf: Path) -> float:
    xml = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"], capture_output=True, text=True).stdout
    hs = [float(m.group(2)) - float(m.group(1))
          for m in re.finditer(r'<word [^>]*yMin="([\d.]+)"[^>]*yMax="([\d.]+)">([^<]*)</word>', xml)
          if m.group(3).strip("\u200b\u200c\u200d\ufeff \t")]
    return min(hs) if hs else 0.0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--sheet", type=Path, required=True)
    ap.add_argument("--facts", type=Path)
    ap.add_argument("--log", type=Path, help="LaTeX log, for overfull boxes")
    ap.add_argument("--fill", type=float, default=0.85)
    ap.add_argument("--min-type", type=float, default=3.5, help="smallest word height in pt at type_size 9 (FAIL below)")
    a = ap.parse_args()
    sheet = sl.load_yaml(a.sheet)
    facts = sl.fact_table(sl.load_yaml(a.facts)) if a.facts else {}
    sides = sheet.get("sides", [])

    info = subprocess.run(["pdfinfo", str(a.pdf)], capture_output=True, text=True).stdout
    pages = int(re.search(r"Pages:\s+(\d+)", info).group(1))
    want = int(sheet.get("pages", len(sides)))
    kind = sheet.get("kind", "exam")
    report("PASS" if pages == want else "FAIL", "page count", f"{pages} pages; {kind} sheet allows {want}")

    m = re.search(r"Page size:\s+([\d.]+) x ([\d.]+)", info)
    size = (float(m.group(1)), float(m.group(2)))
    paper = sheet.get("paper", "a4-landscape")
    exp = PAPER_PT[paper]
    ok = abs(size[0] - exp[0]) < 3 and abs(size[1] - exp[1]) < 3
    report("PASS" if ok else "FAIL", "paper", f"{size[0]:.0f} x {size[1]:.0f} pt, want {paper}")

    if a.log and a.log.exists():
        over = [float(x) for x in re.findall(r"Overfull \\[hv]box \(([\d.]+)pt too", a.log.read_text(errors="replace"))]
        bad = [x for x in over if x > 1.0]
        report("FAIL" if bad else "PASS", "overfull boxes", f"{len(bad)} over 1 pt" + (f" (max {max(bad):.1f} pt)" if bad else ""))
    elif a.log:
        report("FAIL", "overfull boxes", f"log not found: {a.log}")

    sparse = bool(sheet.get("sparse"))
    for i in range(1, min(pages, want) + 1):
        cols = len(sides[i - 1].get("columns", [])) if i <= len(sides) else 2
        fr = fill_fractions(a.pdf, i, max(cols, 1))
        mean = sum(fr) / len(fr)
        detail = f"side {i}: {mean:.0%} (columns " + ", ".join(f"{x:.0%}" for x in fr) + ")"
        if mean >= a.fill:
            report("PASS", "fill", detail)
        else:
            report("WARN" if sparse else "FAIL", "fill", detail + (" (sparse on purpose)" if sparse else f"; needs {a.fill:.0%}"))

    mh = min_word_height(a.pdf)
    floor = a.min_type * sheet.get("type_size", 9) / 9
    report("PASS" if mh >= floor else "FAIL", "smallest type", f"{mh:.1f} pt word height (floor {floor:.1f} pt)")

    split = []
    for i in range(1, pages + 1):
        lines = [ln.strip() for ln in pdf_text(a.pdf, i).splitlines() if ln.strip()]
        for x, y in zip(lines, lines[1:]):
            if re.search(r"[A-Za-z][^$]*\s\d[\d.,]*$", x) and re.match(rf"^({sl.UNIT_RE})(?![A-Za-z])", y):
                split.append(f"p{i}: '…{x[-12:]}' / '{y[:12]}…'")
    report("FAIL" if split else "PASS", "units kept with numbers", "; ".join(split[:5]) or "no split found")

    full = " ".join(re.sub(r"\s+", " ", pdf_text(a.pdf, i)) for i in range(1, pages + 1))
    if not full.strip():
        report("FAIL", "searchable text", "no extractable text")
    titles = [plain(sl.fill_facts(b["box"], facts)) for s in sides for c in s.get("columns", []) for b in c]
    norm = lambda s: re.sub(r"[^a-z0-9]+", "", s.lower())  # noqa: E731
    nfull = norm(full)
    missing = [t for t in titles if norm(t) not in nfull]
    report("FAIL" if missing else "PASS", "boxes present", f"{len(titles) - len(missing)}/{len(titles)}" + (f"; missing {missing}" if missing else ""))

    order_bad = []
    for i, s in enumerate(sides, 1):
        sub = norm(plain(sl.fill_facts(s.get("subtitle", ""), facts)))[:24]
        if sub and i <= pages and sub not in norm(pdf_text(a.pdf, i)):
            order_bad.append(i)
    report("FAIL" if order_bad else "PASS", "side order", f"subtitle not on page {order_bad}" if order_bad else "each side on its page")

    if kind == "study":
        no_label = [i for i in range(1, pages + 1) if "studyonly" not in norm(pdf_text(a.pdf, i))]
        report("FAIL" if no_label else "PASS", "study-only label", f"missing on pages {no_label}" if no_label else "on every page")

    width = max(len(n) for _, n, _ in results)
    for level, name, detail in results:
        print(f"{level:4}  {name:<{width}}  {detail}")
    sys.exit(1 if any(lv == "FAIL" for lv, _, _ in results) else 0)


if __name__ == "__main__":
    main()
