#!/usr/bin/env bash
# Report the tools a study-guide run needs, and fetch the offline page assets.
# Usage: preflight.sh [--fetch]
# Cache: ${STUDY_GUIDE_CACHE:-$HOME/.cache/study-guide}
set -u
CACHE="${STUDY_GUIDE_CACHE:-$HOME/.cache/study-guide}"
KATEX=0.19.1
SERIF=5.3.1
MONO=5.3.0
ok() { printf '  ok    %-22s %s\n' "$1" "$2"; }
miss() { printf '  MISS  %-22s %s\n' "$1" "$2"; }

fetch() {
  mkdir -p "$CACHE"
  local tmp; tmp="$(mktemp -d)"
  if [ ! -f "$CACHE/katex-$KATEX/katex.min.js" ]; then
    curl -fsSL "https://registry.npmjs.org/katex/-/katex-$KATEX.tgz" | tar -xz -C "$tmp" &&
      mkdir -p "$CACHE/katex-$KATEX" &&
      cp -r "$tmp/package/dist/katex.min.css" "$tmp/package/dist/katex.min.js" "$tmp/package/dist/fonts" "$CACHE/katex-$KATEX/" &&
      mkdir -p "$CACHE/katex-$KATEX/contrib" &&
      cp "$tmp/package/dist/contrib/auto-render.min.js" "$CACHE/katex-$KATEX/contrib/"
  fi
  if [ ! -d "$CACHE/fonts" ] || [ ! -f "$CACHE/fonts/.v-$SERIF-$MONO" ]; then
    mkdir -p "$CACHE/fonts" "$tmp/serif" "$tmp/mono"
    curl -fsSL "https://registry.npmjs.org/@fontsource/source-serif-4/-/source-serif-4-$SERIF.tgz" | tar -xz -C "$tmp/serif" &&
      cp "$tmp"/serif/package/files/source-serif-4-latin-{400,600}-{normal,italic}.woff2 "$CACHE/fonts/" &&
    curl -fsSL "https://registry.npmjs.org/@fontsource/jetbrains-mono/-/jetbrains-mono-$MONO.tgz" | tar -xz -C "$tmp/mono" &&
      cp "$tmp"/mono/package/files/jetbrains-mono-latin-400-normal.woff2 "$CACHE/fonts/" &&
      touch "$CACHE/fonts/.v-$SERIF-$MONO"
  fi
  rm -rf "$tmp"
}

[ "${1:-}" = "--fetch" ] && fetch

echo "study-guide preflight"
for t in latexmk pdflatex pdftotext pdftoppm pdfinfo uv ffmpeg; do
  if command -v "$t" >/dev/null 2>&1; then ok "$t" "$(command -v "$t")"; else miss "$t" "needed"; fi
done
CHROME=""
for c in google-chrome google-chrome-stable chromium chromium-browser; do command -v "$c" >/dev/null 2>&1 && CHROME="$c" && break; done
if [ -n "$CHROME" ]; then ok "chrome" "$CHROME (Guide/Q&A PDFs, HTML sheet fallback)"; else miss "chrome" "no Chrome or Chromium: Guide/Q&A PDFs unavailable"; fi
if command -v uv >/dev/null 2>&1; then
  if [ -d "$HOME/manimations" ]; then
    v="$(uv run --project "$HOME/manimations" --locked manim --version 2>/dev/null | head -1)"
    [ -n "$v" ] && ok "manim" "$v (~/manimations)" || miss "manim" "~/manimations exists but manim did not run"
  elif command -v manim >/dev/null 2>&1; then ok "manim" "$(manim --version | head -1)"
  else miss "manim" "figures and animations unavailable"; fi
fi
if [ -f "$CACHE/katex-$KATEX/katex.min.js" ] && [ -f "$CACHE/fonts/.v-$SERIF-$MONO" ]; then
  ok "offline assets" "$CACHE (KaTeX $KATEX, Source Serif 4 $SERIF, JetBrains Mono $MONO)"
else
  miss "offline assets" "run: $0 --fetch"
fi
if curl -fsS -o /dev/null -m 5 https://cdnjs.cloudflare.com/ajax/libs/KaTeX/$KATEX/katex.min.js 2>/dev/null; then ok "network" "cdnjs reachable"; else miss "network" "offline: use the local page package"; fi
echo "skills it uses (Codex reads ~/.agents/skills, Claude Code ~/.claude/skills):"
for s in grilling humanizer manim-animations mineru; do
  where=""
  [ -f "$HOME/.agents/skills/$s/SKILL.md" ] && where="Codex"
  [ -f "$HOME/.claude/skills/$s/SKILL.md" ] && where="${where:+$where and }Claude Code"
  if [ -n "$where" ]; then ok "$s" "$where"; else miss "$s" "not installed"; fi
done
echo "dispatch routes (see references/dispatch.md):"
command -v codex >/dev/null 2>&1 && ok "codex CLI" "$(command -v codex)" || miss "codex CLI" "not on PATH"
command -v claude >/dev/null 2>&1 && ok "claude CLI" "$(command -v claude)" || miss "claude CLI" "not on PATH"
echo "  (T3 delegate_task, the Artifact tool and its db/user capabilities are host tools: check your tool list)"
