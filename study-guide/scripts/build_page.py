# /// script
# requires-python = ">=3.10"
# dependencies = ["markdown>=3.7,<4", "pyyaml>=6"]
# ///
"""Build the phone study page (Guide, Practice, Sheet) as a folder: index.html plus figures/.

  uv run build_page.py --pack pack.yaml --guide guide.md --qa "Quick QA.md" [--facts facts.yaml]
                       [--sheet sheet.yaml] [--sheet-pdf "Cheat Sheet.pdf"] [--figures <dir>]
                       --mode hosted|local --out <folder>

hosted: for a claude.ai artifact. KaTeX and fonts from the allowed CDNs; publish index.html as the
        page and every other file in the folder as supporting files. Progress syncs through the
        artifact's db capability (declare {db: {}, user: {}}) with browser storage as the cache.
local:  a folder that works offline (KaTeX and fonts in vendor/) plus <pack id>.html, the same page as
        one self-contained file to send to a phone.
Fails when the folder is over 16 MB.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import shutil
from pathlib import Path
from urllib.parse import quote, unquote

import studylib as sl

LIMIT = 16 * 1024 * 1024


def split_sections(md: str) -> list[tuple[str, str, str]]:
    """(number, title, body) for each `## ` section; unnumbered headings get numbers in order."""
    md = re.sub(r"^# .*\n", "", md, count=1)
    parts = re.split(r"^## +(.+)$", md, flags=re.M)
    out = []
    for i in range(1, len(parts), 2):
        head, body = parts[i].strip(), parts[i + 1]
        m = re.match(r"(\d+)\.\s+(.*)", head)
        num, title = (m.group(1), m.group(2)) if m else (str(len(out) + 1), head)
        out.append((num, title, body))
    return out


def run_of_show(sections: list[tuple[str, str, str]]) -> list[dict]:
    """Stops from the first table under a heading containing 'run of show' or 'defense in'."""
    for _, title, body in sections:
        if re.search(r"run of show|defen[cs]e in", title, re.I):
            rows = [r for r in body.splitlines() if r.strip().startswith("|")]
            if len(rows) < 3:
                return []
            head = [c.strip().lower() for c in rows[0].strip("|").split("|")]
            stops = []
            for r in rows[2:]:
                cells = [c.strip() for c in r.strip().strip("|").split("|")]
                stops.append(dict(zip(head, cells)))
            return stops
    return []


def secs(t: str) -> int:
    m = re.match(r"(\d+):(\d{2})", t or "")
    return int(m.group(1)) * 60 + int(m.group(2)) if m else 0


def section_html(num: str, title: str, body: str, cards_by_q: dict[str, dict], fig_root: Path) -> str:
    h = sl.md_to_html(body)
    h = sl.figure_variants(h, fig_root, print_mode=False)

    def qa(m: re.Match) -> str:
        q_html, a_html = m.group(1), m.group(2)
        a_clean = re.sub(r"<!--.*?-->", "", a_html, flags=re.S).strip()
        key = re.sub(r"<[^>]+>|\s+", " ", q_html).strip()
        card = cards_by_q.get(key)
        cid = card["id"] if card else sl.slug(key)
        pri = card["priority"] if card else "likely"
        return (f'<li class="lq-item" data-card="{cid}" data-priority="{pri}"><span class="mark" aria-hidden="true"></span>'
                f'<span class="lq-q">{q_html}</span><button type="button" class="reveal">Answer it, then reveal</button>'
                f'<span class="lq-a" hidden>{a_clean}</span></li>')

    h = re.sub(r"<li><em>(.+?)</em>\s*(.*?)</li>", qa, h, flags=re.S)
    h = h.replace("<p>Likely questions:</p>", '<p class="lq">Likely questions</p>')
    h = re.sub(r"<!--.*?-->", "", h, flags=re.S)
    return f'<section class="sec" id="s{num}"><h2><span class="num">{num}</span>{html.escape(title)}</h2>{h}</section>'


def copy_assets(page: str, fig_root: Path, out: Path) -> None:
    for src in set(re.findall(r'(?:src|href|poster)="([^"#:]+\.(?:png|jpe?g|svg|webp|gif|mp4|webm|pdf))"', page)):
        rel = unquote(src)
        found = sl.resolve_figure(fig_root, rel)
        if found and (fig_root / found).resolve().is_relative_to(out.resolve()):
            found = None  # only a copy inside this output (an earlier build, or cheat-sheet.pdf)
        if not found:
            if (out / rel).exists():
                continue
            raise SystemExit(f"asset not found: {rel} (under {fig_root})")
        # Always copy: a rebuild must replace a figure that changed since the last build.
        dest = out / found
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(fig_root / found, dest)


def single_file(out: Path, page: str, name: str) -> Path:
    """Inline vendor CSS/JS, fonts (woff2 only), figures and the PDF as data URIs: one file a phone opens offline."""
    import base64
    import mimetypes

    def data_uri(path: Path) -> str:
        mime = mimetypes.guess_type(path.name)[0] or ("font/woff2" if path.suffix == ".woff2" else "application/octet-stream")
        return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()

    def inline_css(css_path: Path) -> str:
        css = css_path.read_text(encoding="utf-8")
        css = re.sub(r'(url\([^)]*\.woff2\)\s*format\(["\']woff2["\']\))(?:\s*,\s*url\([^)]*\)\s*format\(["\'][a-z]+["\']\))+', r"\1", css)
        return re.sub(r'url\(["\']?([^)"\']+)["\']?\)',
                      lambda m: f'url("{data_uri(css_path.parent / m.group(1))}")' if (css_path.parent / m.group(1)).exists() else m.group(0), css)

    page = re.sub(r'<link rel="stylesheet" href="(vendor/[^"]+)">',
                  lambda m: f"<style>{inline_css(out / m.group(1))}</style>", page)
    page = re.sub(r'<script defer src="(vendor/[^"]+)"></script>',
                  lambda m: "<script>" + (out / m.group(1)).read_text(encoding="utf-8").replace("</script", "<\\/script") + "</script>", page)
    for rel in sorted({p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file() and not p.relative_to(out).as_posix().startswith("vendor/")
                       and p.suffix.lower() in (".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif", ".mp4", ".webm", ".pdf")}, key=len, reverse=True):
        uri = data_uri(out / rel)
        page = page.replace(f'"{quote(rel)}"', f'"{uri}"').replace(f'"{rel}"', f'"{uri}"')
    dest = out / name
    dest.write_text(page, encoding="utf-8")
    return dest


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--pack", type=Path, required=True)
    ap.add_argument("--guide", type=Path, required=True)
    ap.add_argument("--qa", type=Path, required=True, help="the generated Quick Q&A file (either syntax)")
    ap.add_argument("--facts", type=Path)
    ap.add_argument("--sheet", type=Path)
    ap.add_argument("--sheet-pdf", type=Path)
    ap.add_argument("--figures", type=Path, help="folder image paths are relative to (default: the guide's folder)")
    ap.add_argument("--mode", choices=["hosted", "local"], required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()

    pack = sl.load_yaml(a.pack)
    for k in ("id", "title", "use_case"):
        if k not in pack:
            raise SystemExit(f"pack.yaml needs `{k}`")
    fig_root = a.figures or a.guide.parent
    facts = sl.fact_table(sl.load_yaml(a.facts)) if a.facts else {}
    guide_md = a.guide.read_text(encoding="utf-8")
    sections = split_sections(guide_md)
    intro_md = re.split(r"^## ", re.sub(r"^# .*\n", "", guide_md, count=1), maxsplit=1, flags=re.M)[0].strip()
    cards = sl.parse_qa_file(a.qa.read_text(encoding="utf-8"))
    by_q = {re.sub(r"<[^>]+>|\s+", " ", sl.md_to_html(c["q"]).removeprefix("<p>").removesuffix("</p>")).strip(): c for c in cards}

    guide_html = "\n".join(section_html(n, t, b, by_q, fig_root) for n, t, b in sections)
    if intro_md:  # the text before the first section (exam rules, topic map) leads the Guide tab
        guide_html = f'<section class="sec intro">{sl.md_to_html(intro_md)}</section>\n' + guide_html
    toc = "".join(f'<a href="#s{n}"><span class="n">{n}</span>{html.escape(t)}</a>' for n, t, _ in sections)
    opts = "".join(f'<option value="s{n}">{n}. {html.escape(t)}</option>' for n, t, _ in sections)
    stops = run_of_show(sections)
    for s in stops:
        s["at"] = secs(s.get("time", ""))
        show = s.get("show", "")
        found = sl.resolve_figure(fig_root, show) if re.search(r"\.(png|jpe?g|svg|webp)$", show) else None
        s["figure"] = found or ""
        sm = re.match(r"section\s+(\d+)", show, re.I)
        s["section"] = f"s{sm.group(1)}" if sm else ""
        for k in ("do", "predict", "explain", "stop"):
            s[k] = sl.md_to_html(s.get(k, "")).removeprefix("<p>").removesuffix("</p>")
    for s in stops:
        if s["figure"]:
            f = Path(s["figure"])
            light = f.with_name(f.stem + "_light" + f.suffix).as_posix()
            s["figure_light"] = light if (fig_root / light).exists() else ""
    cards_out = [{"id": c["id"], "q": sl.md_to_html(c["q"]).removeprefix("<p>").removesuffix("</p>"), "a": sl.md_to_html(c["a"]),
                  "priority": c["priority"], "kind": c["kind"], "group": c["group"]} for c in cards]

    sheet_block = ""
    if a.sheet:
        sheet = sl.load_yaml(a.sheet)
        sheet_block = f'<div class="paper sheet">{sl.sheet_html(sheet, facts, a.sheet.parent)}</div>'
        macros = sheet.get("macros") or {}
    else:
        macros = {}
    pdf_link = ""
    a.out.mkdir(parents=True, exist_ok=True)
    if a.sheet_pdf:
        shutil.copy(a.sheet_pdf, a.out / "cheat-sheet.pdf")
        # Artifacts ignore `download`; a single offline file needs it (browsers refuse top-level data: URLs).
        # A filename other than the href, so single_file's path-to-data-URI swap leaves it alone.
        attr = f' download="{pack["id"]}-sheet.pdf"' if a.mode == "local" else ""
        label = "Download the printable PDF" if a.mode == "local" else "Open the printable PDF"
        pdf_link = f'<p class="sheet-pdf"><a href="cheat-sheet.pdf"{attr}>{label}</a></p>'

    data = {"pack": {k: (str(pack[k]) if k == "date" and pack.get(k) else pack.get(k))
                     for k in ("id", "title", "subtitle", "use_case", "date", "minutes")},
            "cards": cards_out, "stops": stops}
    tpl = (sl.ASSETS / "page" / "template.html").read_text(encoding="utf-8")
    if a.mode == "local":
        sl.local_assets(a.out)
    else:
        sl.hosted_assets(a.out)
    page = (tpl.replace("%%TITLE%%", html.escape(pack["title"]))
            .replace("%%SUBTITLE%%", html.escape(str(pack.get("subtitle", ""))))
            .replace("%%HEAD%%", sl.head_assets(a.mode))
            .replace("%%SHEETCSS%%", (sl.ASSETS / "sheet" / "sheet.css").read_text(encoding="utf-8"))
            .replace("%%TOC%%", toc).replace("%%OPTIONS%%", opts)
            .replace("%%GUIDE%%", guide_html)
            .replace("%%SHEET%%", (sheet_block + pdf_link) or '<p class="empty">No sheet in this pack.</p>')
            .replace("%%MACROS%%", json.dumps(macros).replace("<", "\\u003c"))
            .replace("%%DATA%%", json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")))
    copy_assets(page, fig_root, a.out)
    for s in stops:
        for rel in (s["figure"], s.get("figure_light", "")):
            if rel:
                (a.out / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(fig_root / rel, a.out / rel)
    if a.sheet:
        for s in sl.load_yaml(a.sheet).get("sides", []):
            for c in s.get("columns", []):
                for b in c:
                    if b.get("figure"):
                        dest = a.out / b["figure"]["src"]
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy(a.sheet.parent / b["figure"]["src"], dest)
    (a.out / "index.html").write_text(page, encoding="utf-8")
    single = None
    if a.mode == "local":
        single = single_file(a.out, page, f"{pack['id']}.html")
    size = sum(p.stat().st_size for p in a.out.rglob("*") if p.is_file() and p != single)
    if size > LIMIT or (single and single.stat().st_size > LIMIT):
        raise SystemExit(f"{a.out} is over the 16 MB limit ({size / 1e6:.1f} MB): shrink figures or drop clips")
    print(f"wrote {a.out}/index.html: {len(sections)} sections, {len(cards)} cards, {len(stops)} stops, "
          f"{size / 1e6:.1f} MB, mode {a.mode}" + (f"; single file {single.name} ({single.stat().st_size / 1e6:.1f} MB)" if single else ""))


if __name__ == "__main__":
    main()
