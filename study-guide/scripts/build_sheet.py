# /// script
# requires-python = ">=3.10"
# dependencies = ["markdown>=3.7,<4", "pyyaml>=6"]
# ///
"""Build the Cheat Sheet PDF from sheet.yaml (and facts.yaml) with LaTeX or, as the fallback, HTML + Chrome.

  uv run build_sheet.py sheet.yaml --facts facts.yaml --out "Cheat Sheet.pdf" [--engine latex|html]

LaTeX keeps the .tex beside the PDF and the build log in --work (default: a temporary folder).
Run check_sheet.py on the result.
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import studylib as sl

PAPERS = {"a4-landscape": ("a4paper,landscape", "A4 landscape"), "a4-portrait": ("a4paper", "A4 portrait"),
          "letter-landscape": ("letterpaper,landscape", "letter landscape"), "letter-portrait": ("letterpaper", "letter portrait")}


def type_size(sheet: dict) -> int:
    """`type_size` in pt: 9 (default, dense) or larger, for a sheet the student copies by hand."""
    size = sheet.get("type_size", 9)
    if size not in (9, 10, 11, 12):
        raise SystemExit(f"sheet.yaml: type_size must be 9, 10, 11 or 12, not {size!r}")
    return size


def to_tex(sheet: dict, facts: dict[str, str], fig_root: Path) -> str:
    f = lambda s: sl.tex_text(sl.fill_facts(str(s), facts))  # noqa: E731
    paper = PAPERS[sheet.get("paper", "a4-landscape")][0]
    size = type_size(sheet)
    pre = (sl.ASSETS / "sheet" / "preamble.tex").read_text(encoding="utf-8")
    for key, v in {"PAPER": paper, "SIZE": size, "LABEL": round(6.7 * size / 9, 1), "LABELSKIP": round(7.7 * size / 9, 1)}.items():
        pre = pre.replace(f"%%{key}%%", str(v))
    t = [pre]
    if sheet.get("macros"):
        t.insert(1, "\n".join(f"\\newcommand{{{k}}}{{{v}}}" for k, v in sheet["macros"].items()) + "\n")
        t[0] = t[0].replace("\\begin{document}\n", "")
        t.append("\\begin{document}\n")
    for i, side in enumerate(sheet.get("sides", [])):
        if i:
            t.append("\\newpage\n")
        t.append(f"\\sheettitle{{{f(sheet.get('title', ''))}}}{{{f(side.get('subtitle', ''))}}}\n")
        if sheet.get("kind") == "study":
            t.append("\\studyonly\n")
        if side.get("banner"):
            t.append(f"\\begin{{banner}}\\centering\\small\\color{{titleblue}}{f(side['banner'])}\\end{{banner}}\n")
        cols = side.get("columns", [])
        width = 0.497 if len(cols) == 2 else round(0.99 / max(len(cols), 1), 3)
        for j, col in enumerate(cols):
            t.append(f"\\begin{{minipage}}[t]{{{width}\\textwidth}}\\vspace{{0pt}}\n")
            for box in col:
                t.append(box_tex(box, facts, f, fig_root))
            t.append("\\end{minipage}" + ("\\hfill\n" if j < len(cols) - 1 else "\n"))
    t.append("\\end{document}\n")
    return "".join(t)


def box_tex(box: dict, facts: dict[str, str], f, fig_root: Path) -> str:
    t = [f"\\begin{{sheetbox}}{{{f(box['box'])}}}{{{f(box.get('tag', ''))}}}\n"]
    if box.get("rows"):
        t.append(f"\\begin{{rows}}[{box.get('label_width', '2.25cm')}]\n")
        for row in box["rows"]:
            label, value, is_math = sl._row(row)
            v = f"$\\displaystyle {sl.fill_facts(value, facts)}$" if is_math else f(value)
            t.append(f"{f(label)} & {v} \\\\\n")
        t.append("\\end{rows}\n")
    if box.get("table"):
        tb = box["table"]
        align = tb.get("align", "l" + "c" * (len(tb["head"]) - 1))
        t.append("{\\centering\\renewcommand{\\arraystretch}{1.1}\\setlength{\\tabcolsep}{3pt}"
                 f"\\begin{{tabular}}{{@{{}}{align}@{{}}}}\n")
        t.append(" & ".join(f"\\hd{{{f(h)}}}" for h in tb["head"]) + " \\\\ \\hline\n")
        for r in tb["rows"]:
            t.append(" & ".join(f(c) for c in r) + " \\\\\n")
        t.append("\\end{tabular}\\par}\\vspace{2pt}\n")
    if box.get("figure"):
        fig = box["figure"]
        src = (fig_root / fig["src"]).resolve()
        t.append(f"{{\\centering\\includegraphics[width={float(fig.get('width', 0.9))}\\linewidth]{{{src.as_posix()}}}\\par}}\n")
        if fig.get("caption"):
            t.append(f"\\sheetnote{{{f(fig['caption'])}}}\n")
    if box.get("note"):
        t.append(f"\\sheetnote{{{f(box['note'])}}}\n")
    t.append("\\end{sheetbox}\n")
    return "".join(t)


def build_latex(sheet: dict, facts: dict[str, str], out: Path, work: Path, fig_root: Path) -> Path:
    tex = out.with_suffix(".tex")
    tex.write_text(to_tex(sheet, facts, fig_root), encoding="utf-8")
    cmd = ["latexmk", "-pdf", "-interaction=nonstopmode", "-halt-on-error", f"-outdir={work}", str(tex)]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    log = work / (tex.stem + ".log")
    if r.returncode != 0:
        sys.stderr.write(r.stdout[-3000:])
        raise SystemExit(f"latexmk failed; log: {log}")
    shutil.copy(work / (tex.stem + ".pdf"), out)
    return log


def build_html(sheet: dict, facts: dict[str, str], out: Path, work: Path, fig_root: Path) -> None:
    sl.local_assets(work)
    for fig in (b.get("figure") for s in sheet.get("sides", []) for c in s.get("columns", []) for b in c):
        if fig:
            dest = work / fig["src"]
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(fig_root / fig["src"], dest)
    paper = PAPERS[sheet.get("paper", "a4-landscape")][1]
    page = ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Cheat Sheet</title>\n"
            + sl.head_assets("local")
            + f"<style>{(sl.ASSETS / 'sheet' / 'sheet.css').read_text(encoding='utf-8')}\n"
            f"@page {{ size: {paper}; }} html,body{{margin:0;background:#fff}}"
            f" .sheet .side {{ zoom: {type_size(sheet) / 9:.3f}; }}</style>\n"
            f"<script>window.STUDY_MACROS = {sheet_macros_js(sheet)}; window.STUDY_KATEX_OUTPUT = \"html\";</script>\n"
            f"</head><body class=\"sheet\">\n{sl.sheet_html(sheet, facts, fig_root)}\n{sl.RENDER_MATH_JS}\n</body></html>\n")
    html_path = work / "sheet.html"
    html_path.write_text(page, encoding="utf-8")
    sl.chrome_pdf(html_path, out)


def sheet_macros_js(sheet: dict) -> str:
    import json
    return json.dumps({k: v for k, v in (sheet.get("macros") or {}).items()})


def to_markdown(sheet: dict, facts: dict[str, str]) -> str:
    """The sheet as a Markdown note (for the vault, which indexes Markdown): one section per side,
    one heading per box, rows as a two-column table. Math stays $...$."""
    f = lambda x: sl.fill_facts(str(x), facts).replace("|", "\\|")  # noqa: E731
    out = [f"# {f(sheet.get('title', 'Cheat Sheet'))}", ""]
    if sheet.get("kind") == "study":
        out += ["Study only, not for use in the exam.", ""]
    for side in sheet.get("sides", []):
        out += [f"## {f(side.get('subtitle', ''))}", ""]
        if side.get("banner"):
            out += [f(side["banner"]), ""]
        for col in side.get("columns", []):
            for box in col:
                out += [f"### {f(box['box'])}" + (f" ({f(box['tag'])})" if box.get("tag") else ""), ""]
                if box.get("rows"):
                    out += ["| | |", "|---|---|"]
                    for row in box["rows"]:
                        label, value, is_math = sl._row(row)
                        out.append(f"| {f(label)} | " + (f"${f(value)}$" if is_math else f(value)) + " |")
                    out.append("")
                if box.get("table"):
                    t = box["table"]
                    out += ["| " + " | ".join(f(h) for h in t["head"]) + " |", "|" + "---|" * len(t["head"])]
                    out += ["| " + " | ".join(f(c) for c in r) + " |" for r in t["rows"]]
                    out.append("")
                if box.get("figure"):
                    out += [f"![{f(box['figure'].get('caption', ''))}]({box['figure']['src']})", ""]
                if box.get("note"):
                    out += [f(box["note"]), ""]
    text = "\n".join(out).rstrip() + "\n"
    for k, v in sorted((sheet.get("macros") or {}).items(), key=lambda kv: -len(kv[0])):
        text = re.sub(re.escape(k) + r"(?![A-Za-z])", lambda m: v, text)
    return text


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("sheet", type=Path)
    ap.add_argument("--facts", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--engine", choices=["latex", "html"], default="latex")
    ap.add_argument("--work", type=Path, help="folder for the build log and intermediates")
    ap.add_argument("--md", type=Path, help="also write the sheet as a Markdown note (vault)")
    a = ap.parse_args()
    sheet = sl.load_yaml(a.sheet)
    facts = sl.fact_table(sl.load_yaml(a.facts))
    work = a.work or Path(tempfile.mkdtemp(prefix="sheet-"))
    work.mkdir(parents=True, exist_ok=True)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    if a.md:
        a.md.write_text(to_markdown(sheet, facts), encoding="utf-8")
        print(f"wrote {a.md}")
    if a.engine == "latex":
        log = build_latex(sheet, facts, a.out, work, a.sheet.parent)
        print(f"wrote {a.out} and {a.out.with_suffix('.tex')}; log {log}")
    else:
        build_html(sheet, facts, a.out, work, a.sheet.parent)
        print(f"wrote {a.out}; HTML in {work / 'sheet.html'}")


if __name__ == "__main__":
    main()
