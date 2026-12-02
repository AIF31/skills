"""Shared helpers for the study-guide scripts: pack files, cards, Markdown and sheet text.

Imported by the CLIs in this folder; it has no CLI of its own.
"""
from __future__ import annotations

import html
import re
from pathlib import Path
from urllib.parse import quote, unquote

import markdown
import yaml

SKILL_DIR = Path(__file__).resolve().parent.parent
ASSETS = SKILL_DIR / "assets"
KATEX_VERSION = "0.19.1"
CACHE_HINT = "run scripts/preflight.sh --fetch"

# ---------------------------------------------------------------- pack files


def load_yaml(path: Path | None) -> dict:
    """Load a pack YAML file and refuse control characters: in a double-quoted YAML string `\\a`,
    `\\b`, `\\f`, `\\t` become control codes, so TeX like `$\\alpha$` must go in single quotes."""
    if not path:
        return {}
    try:
        data = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        where = f"{path}:{mark.line + 1}:{mark.column + 1}" if mark else str(path)
        hint = ("; put TeX in single-quoted YAML strings ('$d_{\\min}$')"
                if "escape" in str(getattr(e, "problem", "")) else "")
        raise SystemExit(f"{where}: {getattr(e, 'problem', None) or e}{hint}") from None
    _no_control(data, str(path))
    return data


def _no_control(v, where: str) -> None:
    if isinstance(v, dict):
        for k, x in v.items():
            _no_control(x, f"{where}:{k}")
    elif isinstance(v, list):
        for i, x in enumerate(v):
            _no_control(x, f"{where}[{i}]")
    elif isinstance(v, str) and re.search(r"[\x00-\x08\x0b-\x1f]", v):
        raise SystemExit(f"{where}: control character in {v[:40]!r}; put TeX in single-quoted YAML strings")


def fact_table(facts: dict) -> dict[str, str]:
    """Map fact key -> display value."""
    return {f["key"]: str(f["value"]) for f in facts.get("facts", []) if "key" in f and "value" in f}


FACT_REF = re.compile(r"\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}")


def fill_facts(text: str, table: dict[str, str]) -> str:
    def sub(m: re.Match) -> str:
        key = m.group(1)
        if key not in table:
            raise KeyError(f"unknown fact key {{{{{key}}}}}")
        return table[key]

    return FACT_REF.sub(sub, text)


# ---------------------------------------------------------------- cards

META = re.compile(r"<!--\s*(.*?)\s*-->", re.S)
PRIORITIES = ("must", "likely", "if-asked")
KINDS = ("recall", "why", "compute", "predict", "compare", "explain-aloud", "draw")


def parse_meta(text: str) -> tuple[str, dict]:
    """Split a trailing `<!-- id=... priority=... kind=... -->` from text."""
    meta: dict[str, str] = {}
    for m in META.finditer(text):
        for pair in re.findall(r"([a-z_]+)=([^\s;]+)", m.group(1)):
            meta[pair[0]] = pair[1]
    return META.sub("", text).strip(), meta


def slug(text: str) -> str:
    s = re.sub(r"<[^>]+>|[`*_$\\]", "", text.lower())
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:60] or "card"


def _card(q: str, a: str, meta: dict, group: str, section: str | None) -> dict:
    q = q.strip()
    priority = meta.get("priority", "likely")
    kind = meta.get("kind", "recall")
    if priority not in PRIORITIES:
        raise ValueError(f"card {q!r}: priority must be one of {PRIORITIES}")
    if kind not in KINDS:
        raise ValueError(f"card {q!r}: kind must be one of {KINDS}")
    return {"id": meta.get("id") or slug(q), "q": q.lstrip("★ ").strip(), "a": a.strip(),
            "priority": priority, "kind": kind, "group": group, "section": section}


LIST_CARD = re.compile(r"^- \*(.+?)\*\s*(.*)$")


def parse_list_cards(md: str, group_from_heading: bool = True) -> list[dict]:
    """Cards written as `- *Question?* Answer <!-- meta -->`, with indented continuation lines.

    The group is the nearest `##` heading (its leading number removed); the section is that number.
    """
    cards, group, section = [], "", None
    lines = md.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        h = re.match(r"^##\s+(?:(\d+)\.\s+)?(.+)$", line)
        if h and group_from_heading:
            section, group = h.group(1), h.group(2).strip()
        m = LIST_CARD.match(line)
        if m:
            q, first = m.group(1), [m.group(2)]
            j = i + 1
            while j < len(lines) and (lines[j].startswith("  ") or (lines[j] == "" and j + 1 < len(lines) and lines[j + 1].startswith("  "))):
                first.append(lines[j][2:] if lines[j].startswith("  ") else "")
                j += 1
            body, meta = parse_meta("\n".join(first))
            cards.append(_card(q, body, meta, group, section))
            i = j
            continue
        i += 1
    return cards


def parse_qa_file(md: str) -> list[dict]:
    """Cards from a Quick Q&A file in either syntax: GitHub `<details>` or Obsidian `> [!question]-` callouts,
    plus any list-syntax cards. Groups come from `##` headings."""
    cards: list[dict] = []
    group = ""
    blocks = re.split(r"\n(?=## |<details>|> \[!question\])", "\n" + md)
    for block in blocks:
        block = block.strip("\n")
        if block.startswith("## "):
            group = re.sub(r"^\d+\.\s+", "", block[3:].split("\n", 1)[0].strip())
            rest = block.split("\n", 1)[1] if "\n" in block else ""
            cards += parse_list_cards(rest, group_from_heading=False) if rest.lstrip().startswith("- *") else []
            for c in cards:
                c["group"] = c["group"] or group
            continue
        m = re.match(r"<details>\s*<summary>(.+?)</summary>(.*?)</details>", block, re.S)
        if m:
            body, meta = parse_meta(m.group(2))
            q, qmeta = parse_meta(m.group(1))
            cards.append(_card(html.unescape(q), body, {**qmeta, **meta}, group, None))
            continue
        if block.startswith("> [!question]"):
            lines = [ln[1:].lstrip(" ") if ln.startswith(">") else ln for ln in block.splitlines()]
            head = re.sub(r"^\[!question\][-+]?\s*", "", lines[0])
            body, meta = parse_meta("\n".join(ln for ln in lines[1:]))
            q, qmeta = parse_meta(head)
            cards.append(_card(q, body, {**qmeta, **meta}, group, None))
    seen: set[str] = set()
    for c in cards:
        if c["id"] in seen:
            raise ValueError(f"duplicate card id {c['id']!r}: give one of them an explicit id=")
        seen.add(c["id"])
    return cards


def card_meta_comment(c: dict) -> str:
    return f"<!-- id={c['id']} priority={c['priority']} kind={c['kind']} -->"


# ---------------------------------------------------------------- Markdown -> HTML

MATH = re.compile(r"(?<!\\)(\$\$.+?\$\$|\$[^\s$](?:[^$\n]*?[^\s$])?\$)", re.S)
CODE_SPAN = re.compile(r"(`+)(.+?)\1", re.S)
CALLOUT = re.compile(r"^> \[!(\w+)\]([-+]?)\s*(.*)$")
EMBED = re.compile(r"!\[\[([^\]|#]+)(?:\|([^\]]*))?\]\]")
WIKILINK = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]")


def protect_math(text: str) -> tuple[str, list[str]]:
    """Swap math for placeholders, leaving code spans alone, so Markdown never touches `_` or `*` in TeX."""
    store: list[str] = []
    out, pos = [], 0
    for cm in CODE_SPAN.finditer(text):
        out.append(_swap_math(text[pos:cm.start()], store))
        out.append(cm.group(0))
        pos = cm.end()
    out.append(_swap_math(text[pos:], store))
    return "".join(out), store


def _swap_math(chunk: str, store: list[str]) -> str:
    def sub(m: re.Match) -> str:
        store.append(m.group(1))
        return f"MATHPH{len(store) - 1}X"

    return MATH.sub(sub, chunk)


def restore_math(text: str, store: list[str]) -> str:
    return re.sub(r"MATHPH(\d+)X", lambda m: html.escape(store[int(m.group(1))], quote=False), text)


def obsidian_to_markdown(text: str, print_mode: bool) -> str:
    """Embeds, wikilinks and callouts into plain Markdown/HTML that python-markdown understands."""
    text = EMBED.sub(lambda m: f"![{m.group(2) or Path(m.group(1)).stem}]({quote(m.group(1).strip())})", text)
    text = WIKILINK.sub(lambda m: (m.group(2) or m.group(1)).strip(), text)
    out, lines, i = [], text.splitlines(), 0
    while i < len(lines):
        m = CALLOUT.match(lines[i])
        if not m:
            out.append(lines[i])
            i += 1
            continue
        kind, fold, title = m.group(1).lower(), m.group(2), m.group(3) or m.group(1).title()
        body = []
        i += 1
        while i < len(lines) and lines[i].startswith(">"):
            body.append(lines[i][1:].lstrip(" ") if len(lines[i]) > 1 else "")
            i += 1
        inner = "\n".join(body)
        if print_mode or fold == "":
            out.append(f'<div class="callout callout-{kind}" markdown="1">\n<p class="callout-title">{html.escape(title)}</p>\n\n{inner}\n\n</div>')
        else:
            open_attr = " open" if fold == "+" else ""
            out.append(f'<details class="callout callout-{kind}"{open_attr} markdown="1">\n<summary>{html.escape(title)}</summary>\n\n{inner}\n\n</details>')
    return "\n".join(out)


def md_to_html(text: str, print_mode: bool = False) -> str:
    text = obsidian_to_markdown(text, print_mode)
    text, store = protect_math(text)
    body = markdown.markdown(text, extensions=["tables", "fenced_code", "md_in_html", "sane_lists"])
    return restore_math(body, store)


def resolve_figure(root: Path | None, src: str) -> str | None:
    """Path of an image relative to root: as written, or found by file name anywhere below root
    (Obsidian embeds name only the file)."""
    if root is None or re.match(r"[a-z]+:", src):
        return None
    name = unquote(src)
    if (root / name).exists():
        return name
    # Shallowest match first, so an earlier build's copy (build/page/figures/...) never wins.
    hits = sorted(root.rglob(Path(name).name), key=lambda p: (len(p.relative_to(root).parts), p.as_posix()))
    hit = hits[0] if hits else None
    return hit.relative_to(root).as_posix() if hit else None


def figure_variants(body_html: str, fig_root: Path | None, print_mode: bool) -> str:
    """Resolve each image and give it a dark and a light variant when `<name>_light.<ext>` exists.

    Page: both <img>, shown by theme with the same selectors as the colour tokens.
    Print: the light variant only. src values come out relative to fig_root and URL-quoted.
    """
    def sub(m: re.Match) -> str:
        alt, src = m.group(1), m.group(2)
        found = resolve_figure(fig_root, src)
        dark = found or unquote(src)
        p = Path(dark)
        light_rel = p.with_name(p.stem + "_light" + p.suffix).as_posix()
        has_light = fig_root is not None and (fig_root / light_rel).exists()
        q = lambda x: quote(x)  # noqa: E731
        if print_mode:
            return f'<figure><img alt="{alt}" src="{q(light_rel if has_light else dark)}"></figure>'
        if has_light:
            return (f'<figure class="zoomable"><img class="fig-dark" alt="{alt}" src="{q(dark)}" loading="lazy">'
                    f'<img class="fig-light" alt="{alt}" src="{q(light_rel)}" loading="lazy"></figure>')
        return f'<figure class="zoomable"><img alt="{alt}" src="{q(dark)}" loading="lazy"></figure>'

    body_html = re.sub(r'<p>\s*<img alt="([^"]*)" src="([^"]+)"\s*/?>\s*</p>', sub, body_html)
    return re.sub(r'(?<!<figure class="zoomable">)(?<!<figure>)<img alt="([^"]*)" src="([^"]+)"\s*/?>', sub, body_html)


# ---------------------------------------------------------------- sheet text

UNITS = ["ns", "µs", "us", "ms", "s", "ps", "Hz", "kHz", "MHz", "GHz", "px", "dB", "dBm", "W", "mW", "V", "mV",
         "A", "mA", "bit", "bits", "B", "KB", "MB", "kbit", "Kbit", "baud", "%", "°", "m", "cm", "mm", "kg", "J"]
UNIT_RE = "|".join(sorted((re.escape(u) for u in UNITS), key=len, reverse=True))
NUM_UNIT = re.compile(rf"(\d[\d,.]*)\s(?=({UNIT_RE})(?![A-Za-z]))")
TOKEN = re.compile(r"(\$[^$]+\$|`[^`]+`|\*\*[^*]+\*\*)")
TEX_ESC = {"\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "#": r"\#", "_": r"\_",
           "{": r"\{", "}": r"\}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"}
TEX_TEXT_CHARS = {"µ": r"\textmu{}", "×": r"$\times$", "≈": r"$\approx$", "≤": r"$\le$", "≥": r"$\ge$",
                  "→": r"$\to$", "−": r"$-$", "±": r"$\pm$", "°": r"\textdegree{}", "·": r"$\cdot$",
                  "–": "--", "—": "---", "÷": r"$\div$", "²": r"\textsuperscript{2}", "³": r"\textsuperscript{3}"}


def _tex_plain(s: str) -> str:
    s = NUM_UNIT.sub(lambda m: m.group(1) + " ", s)
    out = []
    for c in s:
        if c == " ":
            out.append("~")
        elif c in TEX_ESC:
            out.append(TEX_ESC[c])
        else:
            out.append(TEX_TEXT_CHARS.get(c, c))
    return "".join(out)


def tex_text(s: str) -> str:
    """Sheet markup ($math$, `code`, **bold**) to LaTeX; a number keeps its unit on the same line."""
    out = []
    for part in TOKEN.split(s):
        if part.startswith("$"):
            out.append(part)
        elif part.startswith("`"):
            out.append(r"\code{" + "".join(TEX_ESC.get(c, c) for c in part[1:-1]) + "}")
        elif part.startswith("**"):
            out.append(r"\textbf{" + _tex_plain(part[2:-2]) + "}")
        else:
            out.append(_tex_plain(part))
    return "".join(out)


def html_text(s: str) -> str:
    """Sheet markup to HTML; math stays as $...$ for KaTeX; a number keeps its unit on the same line."""
    out = []
    for part in TOKEN.split(s):
        if part.startswith("$"):
            out.append(html.escape(part, quote=False))
        elif part.startswith("`"):
            out.append("<code>" + html.escape(part[1:-1]) + "</code>")
        elif part.startswith("**"):
            out.append("<strong>" + html.escape(part[2:-2]) + "</strong>")
        else:
            out.append(NUM_UNIT.sub(lambda m: m.group(1) + "&nbsp;", html.escape(part, quote=False)))
    return "".join(out)


def sheet_html(sheet: dict, facts: dict[str, str], fig_root: Path | None = None) -> str:
    """The sheet's sides as HTML sections (used by the HTML engine and the page's Sheet tab)."""
    h = []
    for i, side in enumerate(sheet.get("sides", [])):
        h.append('<section class="side">')
        h.append(f'<header class="sheet-title"><h1>{html_text(fill_facts(sheet.get("title", ""), facts))}</h1>'
                 f'<span class="sub">{html_text(fill_facts(side.get("subtitle", ""), facts))}</span></header>')
        if sheet.get("kind") == "study":
            h.append('<p class="study-only">Study only, not for use in the exam</p>')
        if side.get("banner"):
            h.append(f'<div class="banner">{html_text(fill_facts(side["banner"], facts))}</div>')
        h.append('<div class="cols">')
        for col in side.get("columns", []):
            h.append("<div>")
            for box in col:
                h.append(_box_html(box, facts, fig_root))
            h.append("</div>")
        h.append("</div></section>")
    return "\n".join(h)


def _box_html(box: dict, facts: dict[str, str], fig_root: Path | None) -> str:
    f = lambda s: html_text(fill_facts(str(s), facts))  # noqa: E731
    tag = f'<span class="tag">{f(box["tag"])}</span>' if box.get("tag") else ""
    h = [f'<div class="box"><div class="tab">{f(box["box"])}{tag}</div>']
    if box.get("rows"):
        h.append(f'<div class="rows" style="--lw:{box.get("label_width", "2.25cm")}">')
        for row in box["rows"]:
            label, value, is_math = _row(row)
            v = "$\\displaystyle " + fill_facts(value, facts) + "$" if is_math else fill_facts(value, facts)
            h.append(f'<div class="l">{f(label)}</div><div class="v">{html_text(v)}</div>')
        h.append("</div>")
    if box.get("table"):
        t = box["table"]
        h.append('<table class="t"><tr>' + "".join(f"<th>{f(c)}</th>" for c in t["head"]) + "</tr>")
        for r in t["rows"]:
            h.append("<tr>" + "".join(f"<td>{f(c)}</td>" for c in r) + "</tr>")
        h.append("</table>")
    if box.get("figure"):
        fig = box["figure"]
        h.append(f'<figure class="sheet-fig" style="width:{float(fig.get("width", 0.9)) * 100:.0f}%">'
                 f'<img alt="{html.escape(fig.get("caption", ""))}" src="{fig["src"]}">'
                 + (f"<figcaption>{f(fig['caption'])}</figcaption>" if fig.get("caption") else "") + "</figure>")
    if box.get("note"):
        h.append(f'<div class="note">{f(box["note"])}</div>')
    h.append("</div>")
    return "".join(h)


def _row(row) -> tuple[str, str, bool]:
    if isinstance(row, dict):
        if "math" in row:
            return row.get("label", ""), row["math"], True
        return row.get("label", ""), row.get("text", ""), False
    return str(row[0]), str(row[1]), False


# ---------------------------------------------------------------- fonts, KaTeX, Chrome

import os
import shutil
import subprocess

CACHE = Path(os.environ.get("STUDY_GUIDE_CACHE", Path.home() / ".cache" / "study-guide"))
CDN = f"https://cdnjs.cloudflare.com/ajax/libs/KaTeX/{KATEX_VERSION}"
GOOGLE_FONTS = ("https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;"
                "1,8..60,400;1,8..60,600&family=JetBrains+Mono:wght@400&display=swap")
FONT_FACES = [("Source Serif 4", "normal", 400, "source-serif-4-latin-400-normal.woff2"),
              ("Source Serif 4", "italic", 400, "source-serif-4-latin-400-italic.woff2"),
              ("Source Serif 4", "normal", 600, "source-serif-4-latin-600-normal.woff2"),
              ("Source Serif 4", "italic", 600, "source-serif-4-latin-600-italic.woff2"),
              ("JetBrains Mono", "normal", 400, "jetbrains-mono-latin-400-normal.woff2")]


def local_assets(out_dir: Path) -> None:
    """Copy KaTeX and the fonts from the cache into out_dir/vendor, so the output works offline."""
    katex = CACHE / f"katex-{KATEX_VERSION}"
    fonts = CACHE / "fonts"
    if not (katex / "katex.min.js").exists() or not fonts.exists():
        raise SystemExit(f"offline assets missing in {CACHE}: {CACHE_HINT}")
    vendor = out_dir / "vendor"
    shutil.copytree(katex, vendor / "katex", dirs_exist_ok=True)
    shutil.copytree(fonts, vendor / "fonts", dirs_exist_ok=True)
    css = "\n".join(f'@font-face{{font-family:"{fam}";font-style:{st};font-weight:{w};font-display:block;'
                    f'src:url("fonts/{fn}") format("woff2");}}' for fam, st, w, fn in FONT_FACES)
    (vendor / "fonts.css").write_text(css + "\n", encoding="utf-8")


def hosted_assets(out_dir: Path) -> None:
    """KaTeX's stylesheet and woff2 fonts in out_dir/vendor/katex: claude.ai artifacts block stylesheets
    from script CDNs, so a hosted page serves them as its own files (scripts may stay on cdnjs)."""
    katex = CACHE / f"katex-{KATEX_VERSION}"
    if not (katex / "katex.min.css").exists():
        raise SystemExit(f"offline assets missing in {CACHE}: {CACHE_HINT}")
    dest = out_dir / "vendor" / "katex"
    (dest / "fonts").mkdir(parents=True, exist_ok=True)
    shutil.copy(katex / "katex.min.css", dest / "katex.min.css")
    for f in (katex / "fonts").glob("*.woff2"):
        shutil.copy(f, dest / "fonts" / f.name)


def head_assets(mode: str, prefix: str = "") -> str:
    """<link>/<script> tags for KaTeX and the fonts. mode: 'local' (vendor/ next to the page) or 'hosted'
    (Google Fonts, KaTeX scripts from cdnjs, KaTeX CSS from vendor/katex: see hosted_assets)."""
    if mode == "hosted":
        return (f'<link rel="stylesheet" href="{GOOGLE_FONTS}">\n'
                f'<link rel="stylesheet" href="{prefix}vendor/katex/katex.min.css">\n'
                f'<script defer src="{CDN}/katex.min.js"></script>\n'
                f'<script defer src="{CDN}/contrib/auto-render.min.js"></script>\n')
    v = f"{prefix}vendor"
    return (f'<link rel="stylesheet" href="{v}/fonts.css">\n'
            f'<link rel="stylesheet" href="{v}/katex/katex.min.css">\n'
            f'<script defer src="{v}/katex/katex.min.js"></script>\n'
            f'<script defer src="{v}/katex/contrib/auto-render.min.js"></script>\n')


RENDER_MATH_JS = """<script>
document.addEventListener("DOMContentLoaded", function () {
  if (window.renderMathInElement) renderMathInElement(document.body, {delimiters: [
    {left: "$$", right: "$$", display: true}, {left: "$", right: "$", display: false}], throwOnError: false,
    output: window.STUDY_KATEX_OUTPUT || "htmlAndMathml", macros: window.STUDY_MACROS || {}});
  document.documentElement.dataset.mathReady = "1";
});
</script>"""


def find_chrome() -> str:
    for c in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        if shutil.which(c):
            return c
    raise SystemExit("Chrome or Chromium not found: needed for HTML-to-PDF")


def chrome_pdf(html_path: Path, pdf_path: Path, timeout: int = 120) -> None:
    cmd = [find_chrome(), "--headless=new", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer",
           "--allow-file-access-from-files", "--virtual-time-budget=20000",
           "--run-all-compositor-stages-before-draw", f"--print-to-pdf={pdf_path}", html_path.resolve().as_uri()]
    subprocess.run(cmd, check=True, timeout=timeout, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not pdf_path.exists():
        raise SystemExit(f"Chrome wrote no PDF for {html_path}")
