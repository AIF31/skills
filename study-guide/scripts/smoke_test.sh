#!/usr/bin/env bash
# Build and check the whole sample pack with every script; run after changing the skill.
# Usage: smoke_test.sh [work-dir]   (default: a new folder under ${TMPDIR:-/tmp})
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
PACK="$HERE/../assets/sample-pack"
W="${1:-$(mktemp -d "${TMPDIR:-/tmp}/study-guide-smoke.XXXXXX")}"
mkdir -p "$W"
cd "$HERE" || exit 1
CHROME="$(command -v google-chrome || command -v chromium || command -v chromium-browser)"
fails=0
step() { printf '\n== %s\n' "$1"; }
ok() { printf 'PASS  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; fails=$((fails + 1)); }
run() { local name="$1"; shift; if "$@" >"$W/log.txt" 2>&1; then ok "$name"; else bad "$name"; tail -20 "$W/log.txt"; fi; }

# probe <page.html>: writes probe.html beside it (left in the work folder), runs it offline in
# headless Chrome, prints the result: mark,math,tabs,leitner when everything works.
probe() {
  python3 "$HERE/../assets/sample-pack/regression/make_probe.py" "$1"
  timeout 60 "$CHROME" --headless=new --disable-gpu --no-sandbox --host-resolver-rules="MAP * ~NOTFOUND" \
    --virtual-time-budget=8000 --dump-dom "file://$(dirname "$1")/probe.html" 2>/dev/null | grep -o 'data-test="[^"]*"'
}

step "Q&A in both syntaxes (round trip)"
run "github syntax" uv run build_qa.py --guide "$PACK/guide.md" --extra "$PACK/qa-extra.md" --syntax github --title "Sample quick Q&A" --out "$W/Quick QA github.md"
run "obsidian syntax" uv run build_qa.py --guide "$PACK/guide.md" --extra "$PACK/qa-extra.md" --syntax obsidian --title "Sample quick Q&A" --out "$W/Quick QA obsidian.md"

step "Consistency"
run "pack agrees with facts.yaml" uv run check_consistency.py --facts "$PACK/facts.yaml" "$PACK/guide.md" "$PACK/qa-extra.md" "$PACK/sheet.yaml" "$W/Quick QA github.md"
out="$(uv run check_consistency.py --facts "$PACK/facts.yaml" "$PACK/regression/bad-qa.md" 2>&1)"
if grep -q "missing \['ALL_RED_2'\]" <<<"$out" && grep -q "10.5 ns" <<<"$out"; then ok "regression: count and unknown number caught"; else bad "regression not caught"; echo "$out"; fi

step "Prose guard"
run "snapshot" uv run prose_guard.py snapshot "$PACK/guide.md" "$PACK/qa-extra.md" --out "$W/guard.json"
run "unchanged text compares clean" uv run prose_guard.py compare "$W/guard.json"

step "Cheat Sheet, both engines"
run "latex build" uv run build_sheet.py "$PACK/sheet.yaml" --facts "$PACK/facts.yaml" --out "$W/sheet_latex.pdf" --work "$W/latex" --md "$W/sheet.md"
if grep -q '^### ' "$W/sheet.md" && ! grep -q 'fclk' "$W/sheet.md"; then ok "sheet as a Markdown note (macros expanded)"; else bad "sheet Markdown note"; fi
run "latex checks" uv run check_sheet.py "$W/sheet_latex.pdf" --sheet "$PACK/sheet.yaml" --facts "$PACK/facts.yaml" --log "$W/latex/sheet_latex.log"
run "html build (offline assets)" uv run build_sheet.py "$PACK/sheet.yaml" --facts "$PACK/facts.yaml" --out "$W/sheet_html.pdf" --engine html --work "$W/html"
run "html checks" uv run check_sheet.py "$W/sheet_html.pdf" --sheet "$PACK/sheet.yaml" --facts "$PACK/facts.yaml"

step "Guide and Q&A PDFs"
run "guide pdf" uv run build_pdf.py guide "$PACK/guide.md" --out "$W/Guide.pdf"
run "qa pdf" uv run build_pdf.py qa "$W/Quick QA obsidian.md" --out "$W/Quick QA.pdf"
if pdffonts "$W/Guide.pdf" | grep -q "SourceSerif4" && pdftotext "$W/Guide.pdf" - | grep -q "27"; then ok "guide pdf has local fonts and text"; else bad "guide pdf fonts or text"; fi

step "Study page"
run "local page" uv run build_page.py --pack "$PACK/pack.yaml" --guide "$PACK/guide.md" --qa "$W/Quick QA github.md" --facts "$PACK/facts.yaml" --sheet "$PACK/sheet.yaml" --sheet-pdf "$W/sheet_latex.pdf" --mode local --out "$W/page-local"
run "hosted page" uv run build_page.py --pack "$PACK/pack.yaml" --guide "$PACK/guide.md" --qa "$W/Quick QA obsidian.md" --facts "$PACK/facts.yaml" --sheet "$PACK/sheet.yaml" --mode hosted --out "$W/page-hosted"
if grep -q "cdnjs.cloudflare.com/ajax/libs/KaTeX/" "$W/page-hosted/index.html" && ! grep -q 'vendor/' "$W/page-hosted/index.html"; then ok "hosted page uses the allowed CDNs"; else bad "hosted page assets"; fi
res="$(probe "$W/page-local/index.html")"
if [ "$res" = 'data-test="mark,math,tabs,leitner"' ]; then ok "local page works offline: marks, math, tabs, Leitner queue"; else bad "local page interaction: $res"; fi
mkdir -p "$W/single" && cp "$W/page-local/sample-traffic-light.html" "$W/single/"
res="$(probe "$W/single/sample-traffic-light.html")"
if [ "$res" = 'data-test="mark,math,tabs,leitner"' ]; then ok "single-file page works alone and offline"; else bad "single-file page: $res"; fi

step "Manim sample scenes (layout lint)"
MANIM_SKILL="${MANIM_SKILL_DIR:-$HOME/.agents/skills/manim-animations}"
if [ -d "$HOME/manimations" ] && [ -f "$MANIM_SKILL/scripts/layout_check.py" ]; then
  for s in SampleFSM SampleBlocks; do
    (cd "$HERE/../assets/manim" && uv run --project "$HOME/manimations" --locked python "$MANIM_SKILL/scripts/layout_check.py" sample_scenes.py "$s") >"$W/log.txt" 2>&1
    if grep -q "0 issue" "$W/log.txt"; then ok "lint $s"; else bad "lint $s"; tail -5 "$W/log.txt"; fi
  done
else
  printf 'SKIP  Manim lint (no ~/manimations project or manim-animations skill)\n'
fi

printf '\n%s failure(s); outputs in %s\n' "$fails" "$W"
exit $((fails > 0))
