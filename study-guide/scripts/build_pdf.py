# /// script
# requires-python = ">=3.10"
# dependencies = ["markdown>=3.7,<4", "pyyaml>=6"]
# ///
"""Print the Guide or the Quick Q&A to PDF through HTML and headless Chrome (local fonts and KaTeX).

  uv run build_pdf.py guide guide.md --figures <dir> --out "Guide.pdf"
  uv run build_pdf.py qa "Quick QA.md" --out "Quick QA.pdf"

The Guide prints `_light` figures, callouts expanded, likely-question answers in grey. The Q&A
prints questions on the left and answers in a right-hand column to cover.
"""
from __future__ import annotations

import argparse
import html
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import unquote

import studylib as sl


def page(title: str, body: str, study_only: bool) -> str:
    css = (sl.ASSETS / "print" / "print.css").read_text(encoding="utf-8")
    label = '<p class="study-only">Study only, not for use in the exam</p>' if study_only else ""
    return ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
            f"<title>{html.escape(title)}</title>\n{sl.head_assets('local')}<style>{css}</style>\n"
            "<script>window.STUDY_KATEX_OUTPUT = \"html\";</script></head>\n"
            f"<body>{label}{body}\n{sl.RENDER_MATH_JS}</body></html>\n")


def guide_body(md: str) -> str:
    body = sl.md_to_html(md, print_mode=True)
    body = re.sub(r"<li><em>(.+?)</em>\s*(.*?)</li>",
                  r'<li class="qa"><span class="q">\1</span> <span class="a">\2</span></li>', body, flags=re.S)
    body = body.replace("<p>Likely questions:</p>", '<p class="lq">Likely questions</p>')
    return re.sub(r"<!--.*?-->", "", body, flags=re.S)


def qa_body(md: str, title: str) -> str:
    cards = sl.parse_qa_file(md)
    out = [f"<h1>{html.escape(title)}</h1>",
           '<p class="qa-key">Cover the right-hand column, answer aloud, then check. A star marks a must-answer question.</p>']
    group = None
    for c in cards:
        if c["group"] != group:
            if group is not None:
                out.append("</table>")
            group = c["group"]
            out.append(f"<h2>{html.escape(group)}</h2><table class=\"qa-table\">")
        star = '<span class="star">★</span> ' if c["priority"] == "must" else ""
        q = sl.md_to_html(c["q"]).removeprefix("<p>").removesuffix("</p>")
        out.append(f'<tr><td class="q">{star}{q}</td><td class="a">{sl.md_to_html(c["a"])}</td></tr>')
    if group is not None:
        out.append("</table>")
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("kind", choices=["guide", "qa"])
    ap.add_argument("source", type=Path)
    ap.add_argument("--figures", type=Path, help="folder the Guide's image paths are relative to (default: the source's folder)")
    ap.add_argument("--title")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--study-only", action="store_true")
    ap.add_argument("--work", type=Path, help="folder for the intermediate HTML (default: a temporary folder)")
    a = ap.parse_args()
    md = a.source.read_text(encoding="utf-8")
    title = a.title or (re.search(r"^# (.+)$", md, re.M) or [None, a.source.stem])[1]
    work = a.work or Path(tempfile.mkdtemp(prefix="print-"))
    work.mkdir(parents=True, exist_ok=True)
    sl.local_assets(work)
    if a.kind == "guide":
        root = a.figures or a.source.parent
        body = sl.figure_variants(guide_body(md), root, print_mode=True)
        for src in set(re.findall(r'<img [^>]*src="([^"]+)"', body)):
            rel = unquote(src)
            if not (root / rel).exists():
                raise SystemExit(f"figure not found: {rel} (under {root})")
            dest = work / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(root / rel, dest)
    else:
        body = qa_body(md, title)
    html_path = work / "print.html"
    html_path.write_text(page(title, body, a.study_only), encoding="utf-8")
    a.out.parent.mkdir(parents=True, exist_ok=True)
    sl.chrome_pdf(html_path, a.out)
    print(f"wrote {a.out} (HTML in {html_path})")


if __name__ == "__main__":
    main()
