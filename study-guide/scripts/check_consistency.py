# /// script
# requires-python = ">=3.10"
# dependencies = ["markdown>=3.7,<4", "pyyaml>=6"]
# ///
"""Check that the pack's deliverables agree with facts.yaml.

  uv run check_consistency.py --facts facts.yaml guide.md "Quick QA.md" sheet.yaml ...

1. Every number with a unit (outside math and code) must be a fact's value, one of its `also`
   spellings, or in the whitelist. A slip such as 10.5 ns for 10 ns shows up as unknown, and so
   does a lost or added minus sign (1.59 dB for −1.59 dB). A leading plus is ignored.
2. A passage (paragraph, list item, card, table row) that names a list (its `names`) and claims a
   count right before the list's noun ("six states") must give the right count, and if it names
   two or more items it must name them all.
Exit 1 on any finding.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import studylib as sl

WORDS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen "
                                    "fourteen fifteen sixteen seventeen eighteen nineteen twenty".split())}
# A sign counts only when it does not follow a word or number, so "10-20 ns" stays a range.
NUM = re.compile(rf"(?<![\w.])([+−-]?)(\d[\d,]*(?:\.\d+)?)\s?({sl.UNIT_RE})(?![A-Za-z0-9])")


def norm(v: str) -> str:
    for ch in ("\u00a0", "\u2009", ",", " "):
        v = v.replace(ch, "")
    v = v.replace("−", "-").lstrip("+")
    return re.sub(r"(?<=\d)us$", "µs", v)


def strip_math_code(text: str) -> str:
    text = re.sub(r"\$\$.+?\$\$|\$[^$\n]+\$", " ", text, flags=re.S)
    text = re.sub(r"`[^`]*`", " ", text)
    return re.sub(r"<!--.*?-->", " ", text, flags=re.S)


def passages(path: Path, facts: dict[str, str]) -> list[tuple[int | str, str]]:
    """(line, text) units: <details> blocks, callouts, list items, table rows, paragraphs; YAML strings."""
    if path.suffix in (".yaml", ".yml"):
        out: list[tuple[str, str]] = []
        layout = {"label_width", "src", "width", "paper", "align", "pages", "kind", "sparse", "macros"}

        def walk(v, where: str) -> None:
            if isinstance(v, dict):
                for k, x in v.items():
                    if k not in layout:
                        walk(x, f"{where}.{k}" if where else str(k))
            elif isinstance(v, list):
                if v and all(isinstance(x, str) for x in v):
                    out.append((where, " ".join(sl.fill_facts(x, facts) for x in v)))
                else:
                    for i, x in enumerate(v):
                        walk(x, f"{where}[{i}]")
            elif isinstance(v, str):
                out.append((where, sl.fill_facts(v, facts)))
        walk(sl.load_yaml(path), "")
        return out
    text = path.read_text(encoding="utf-8")
    units: list[tuple[int, str]] = []
    def line_of(pos: int) -> int:
        return text.count("\n", 0, pos) + 1
    for m in re.finditer(r"<details>.*?</details>", text, re.S):
        units.append((line_of(m.start()), m.group(0)))
    rest = re.sub(r"<details>.*?</details>", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.S)
    pos = 0
    for block in re.split(r"(\n\s*\n)", rest):
        start = pos
        pos += len(block)
        if not block.strip():
            continue
        lines = block.split("\n")
        if all(ln.startswith(">") or not ln.strip() for ln in lines):
            units.append((line_of(start), block))
            continue
        cur, cur_line = [], line_of(start)
        for k, ln in enumerate(lines):
            if re.match(r"^(- |\* |\d+\. |\|)", ln) and cur:
                units.append((cur_line, "\n".join(cur)))
                cur, cur_line = [], line_of(start) + k
            cur.append(ln)
        if cur:
            units.append((cur_line, "\n".join(cur)))
    return units


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--facts", type=Path, required=True)
    ap.add_argument("files", type=Path, nargs="+")
    a = ap.parse_args()
    fy = sl.load_yaml(a.facts)
    table = sl.fact_table(fy)
    known = {norm(str(f["value"])) for f in fy.get("facts", [])}
    known |= {norm(str(x)) for f in fy.get("facts", []) for x in f.get("also", [])}
    known |= {norm(str(x)) for x in fy.get("whitelist", [])}
    findings: list[str] = []
    for path in a.files:
        for line, unit in passages(path, table):
            plain = strip_math_code(unit)
            for m in NUM.finditer(plain):
                token = f"{m.group(1)}{m.group(2)} {m.group(3)}"
                if norm(token) not in known:
                    findings.append(f"{path.name}:{line}: unknown number '{token}' (not a fact value, `also` or whitelisted)")
            low = unit.lower()
            for lst in fy.get("lists", []):
                if not any(n.lower() in low for n in lst.get("names", [])):
                    continue
                items = lst["items"]
                noun = re.escape(lst["noun"])
                for m in re.finditer(rf"\b(\d+|{'|'.join(WORDS)})[\s-]+{noun}\b", low):
                    n = int(m.group(1)) if m.group(1).isdigit() else WORDS[m.group(1)]
                    if n != len(items):
                        findings.append(f"{path.name}:{line}: says {m.group(0)!r} but {lst['key']} has {len(items)}")
                        continue
                    named = [it for it in items if any(re.search(rf"(?<![\w]){re.escape(s.lower())}(?![\w])", low)
                                                         for s in [it["id"], *it.get("also", [])])]
                    if 2 <= len(named) < len(items):
                        missing = [it["id"] for it in items if it not in named]
                        findings.append(f"{path.name}:{line}: says {m.group(0)!r} and names {len(named)}; missing {missing}")
    for f in findings:
        print("FAIL", f)
    print(f"{len(findings)} finding(s) in {len(a.files)} file(s)")
    sys.exit(1 if findings else 0)


if __name__ == "__main__":
    main()
