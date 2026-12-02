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

cat >"$W/signed.yaml" <<'EOF'
facts:
  - {key: limit, value: "−1.59 dB", also: ["-1.59 dB"]}
  - {key: gain, value: "+3 dB"}
EOF
printf 'The limit is −1.59 dB (-1.59 dB); the gain is 3 dB.\n' >"$W/signed-ok.md"
printf 'The limit is 1.59 dB.\n\nThe gain is −3 dB.\n' >"$W/signed-bad.md"
run "signed numbers accepted" uv run check_consistency.py --facts "$W/signed.yaml" "$W/signed-ok.md"
out="$(uv run check_consistency.py --facts "$W/signed.yaml" "$W/signed-bad.md" 2>&1)"
if grep -q "'1.59 dB'" <<<"$out" && grep -q "'−3 dB'" <<<"$out"; then ok "regression: lost and added minus signs caught"; else bad "minus signs not caught"; echo "$out"; fi
printf 'facts:\n  - {key: d, value: "$d_{\\min}$"}\n' >"$W/bad.yaml"
out="$(uv run check_consistency.py --facts "$W/bad.yaml" "$W/signed-ok.md" 2>&1)"
if grep -q "bad.yaml:2:.*single-quoted" <<<"$out" && ! grep -q Traceback <<<"$out"; then ok "regression: a bad YAML escape is a readable error"; else bad "YAML error"; echo "$out"; fi

step "Prose guard"
run "snapshot" uv run prose_guard.py snapshot "$PACK/guide.md" "$PACK/qa-extra.md" --out "$W/guard.json"
run "unchanged text compares clean" uv run prose_guard.py compare "$W/guard.json"

step "Cheat Sheet, both engines"
run "latex build" uv run build_sheet.py "$PACK/sheet.yaml" --facts "$PACK/facts.yaml" --out "$W/sheet_latex.pdf" --work "$W/latex" --md "$W/sheet.md"
if grep -q '^### ' "$W/sheet.md" && ! grep -q 'fclk' "$W/sheet.md"; then ok "sheet as a Markdown note (macros expanded)"; else bad "sheet Markdown note"; fi
run "latex checks" uv run check_sheet.py "$W/sheet_latex.pdf" --sheet "$PACK/sheet.yaml" --facts "$PACK/facts.yaml" --log "$W/latex/sheet_latex.log"
run "html build (offline assets)" uv run build_sheet.py "$PACK/sheet.yaml" --facts "$PACK/facts.yaml" --out "$W/sheet_html.pdf" --engine html --work "$W/html"
run "html checks" uv run check_sheet.py "$W/sheet_html.pdf" --sheet "$PACK/sheet.yaml" --facts "$PACK/facts.yaml"

sed 's/^sparse: false.*/sparse: true\ntype_size: 11/' "$PACK/sheet.yaml" >"$W/large.yaml"
cp -r "$PACK/figures" "$W/"
run "large-type build (latex)" uv run build_sheet.py "$W/large.yaml" --facts "$PACK/facts.yaml" --out "$W/large.pdf" --work "$W/latex-large"
run "large-type build (html)" uv run build_sheet.py "$W/large.yaml" --facts "$PACK/facts.yaml" --out "$W/large_html.pdf" --engine html --work "$W/html-large"
# the same word must print about 11/9 taller in both engines
height() { pdftotext -bbox "$1" - | sed -n 's/.*yMin="\([0-9.]*\)".*yMax="\([0-9.]*\)">clock<.*/\1 \2/p' | awk 'NR==1{printf "%.2f", $2-$1}'; }
for e in "sheet_latex large" "sheet_html large_html"; do
  set -- $e
  if awk -v a="$(height "$W/$1.pdf")" -v b="$(height "$W/$2.pdf")" 'BEGIN{exit !(a>0 && b/a>1.15 && b/a<1.3)}'; then ok "type_size 11 scales the type ($2)"; else bad "type_size 11 ($2): $(height "$W/$1.pdf") to $(height "$W/$2.pdf")"; fi
done

step "Guide and Q&A PDFs"
run "guide pdf" uv run build_pdf.py guide "$PACK/guide.md" --out "$W/Guide.pdf"
run "qa pdf" uv run build_pdf.py qa "$W/Quick QA obsidian.md" --out "$W/Quick QA.pdf"
if pdffonts "$W/Guide.pdf" | grep -q "SourceSerif4" && pdftotext "$W/Guide.pdf" - | grep -q "27"; then ok "guide pdf has local fonts and text"; else bad "guide pdf fonts or text"; fi

step "Study page"
run "local page" uv run build_page.py --pack "$PACK/pack.yaml" --guide "$PACK/guide.md" --qa "$W/Quick QA github.md" --facts "$PACK/facts.yaml" --sheet "$PACK/sheet.yaml" --sheet-pdf "$W/sheet_latex.pdf" --mode local --out "$W/page-local"
run "hosted page" uv run build_page.py --pack "$PACK/pack.yaml" --guide "$PACK/guide.md" --qa "$W/Quick QA obsidian.md" --facts "$PACK/facts.yaml" --sheet "$PACK/sheet.yaml" --mode hosted --out "$W/page-hosted"
h="$W/page-hosted/index.html"
if grep -q "cdnjs.cloudflare.com/ajax/libs/KaTeX/.*katex.min.js" "$h" && grep -q 'href="vendor/katex/katex.min.css"' "$h" \
   && ! grep -q 'cdnjs[^"]*katex.min.css' "$h" && [ -f "$W/page-hosted/vendor/katex/fonts/KaTeX_Main-Regular.woff2" ] \
   && ! grep -q 'src="build/' "$h"; then ok "hosted page: scripts on cdnjs, KaTeX CSS and fonts served as its own files"; else bad "hosted page assets"; fi
rm -rf "${W:?}/stale" && mkdir -p "$W/stale" && cp -r "$PACK/." "$W/stale/"
stale() { uv run build_page.py --pack "$W/stale/pack.yaml" --guide "$W/stale/guide.md" --qa "$W/Quick QA github.md" --facts "$W/stale/facts.yaml" --sheet "$W/stale/sheet.yaml" --mode hosted --out "$W/stale/build/page"; }
run "page built inside the pack folder" stale
cp "$W/stale/figures/blocks_light.png" "$W/stale/figures/blocks.png"
run "page rebuilt after a figure changed" stale
if cmp -s "$W/stale/figures/blocks.png" "$W/stale/build/page/figures/blocks.png" && ! grep -q 'src="build/' "$W/stale/build/page/index.html"; then ok "regression: a rebuild replaces the changed figure"; else bad "stale figure after a rebuild"; fi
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
