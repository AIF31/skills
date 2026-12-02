# /// script
# requires-python = ">=3.10"
# dependencies = ["markdown>=3.7,<4", "pyyaml>=6"]
# ///
"""Write the Quick Q&A file from the cards: the Guide's "Likely questions" plus extra cards.

  uv run build_qa.py --guide guide.md [--extra qa-extra.md] --syntax github|obsidian --title "..." --out "Quick QA.md"

Cards are written once, as `- *Question?* Answer <!-- id=... priority=... kind=... -->` list items;
this file is generated, never edited by hand. GitHub hides answers in <details>; Obsidian in
folded callouts. Must-answer cards get a star.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import studylib as sl

INTRO = "Try each question before you open its answer. A star marks the ones you must be able to answer."


def render(cards: list[dict], syntax: str, title: str) -> str:
    out = [f"# {title}", "", INTRO, ""]
    group = None
    for c in cards:
        if c["group"] != group:
            group = c["group"]
            out += [f"## {group}", ""]
        star = "★ " if c["priority"] == "must" else ""
        meta = sl.card_meta_comment(c)
        if syntax == "github":
            out += [f"<details><summary>{star}{c['q']}</summary> {meta}", "", c["a"], "", "</details>", ""]
        else:
            out.append(f"> [!question]- {star}{c['q']}")
            out += [f"> {ln}" if ln else ">" for ln in c["a"].splitlines()]
            out += [f"> {meta}", ""]
    return "\n".join(out).rstrip() + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--guide", type=Path, required=True)
    ap.add_argument("--extra", type=Path)
    ap.add_argument("--syntax", choices=["github", "obsidian"], required=True)
    ap.add_argument("--title", default="Quick Q&A")
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    cards = sl.parse_list_cards(a.guide.read_text(encoding="utf-8"))
    if a.extra:
        cards += sl.parse_list_cards(a.extra.read_text(encoding="utf-8"))
    ids = [c["id"] for c in cards]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        raise SystemExit(f"duplicate card ids: {sorted(dup)}")
    a.out.write_text(render(cards, a.syntax, a.title), encoding="utf-8")
    back = sl.parse_qa_file(a.out.read_text(encoding="utf-8"))
    if [c["id"] for c in back] != ids:
        raise SystemExit(f"round trip lost cards: wrote {len(ids)}, read back {len(back)}")
    must = sum(c["priority"] == "must" for c in cards)
    print(f"wrote {a.out}: {len(cards)} cards ({must} must) in {len({c['group'] for c in cards})} groups")


if __name__ == "__main__":
    main()
