"""Write probe.html next to a built study page: the page plus a script that reveals and marks a
Likely question, switches tabs, marks a practice card wrong and opens "Missed again". The result
lands in <body data-test="...">; smoke_test.sh reads it with headless Chrome's --dump-dom.

  python3 make_probe.py <page.html>
"""
import sys
from pathlib import Path

PROBE = r"""<script>
window.addEventListener("load", () => setTimeout(() => {
  const r = [], q = s => document.querySelector(s);
  try {
    q(".lq-item .reveal").click(); q(".lq-item .markbtn.tick").click();
    r.push(q(".lq-item .mark svg") ? "mark" : "nomark");
    r.push(document.querySelector(".katex") ? "math" : "nomath");
    location.hash = "#practice";
  } catch (e) { r.push("ERR " + e.message); }
  setTimeout(() => {
    try {
      r.push(getComputedStyle(q("#view-guide")).display === "none" ? "tabs" : "notabs");
      q('.modes button[data-mode="must"]').click(); q("#rev").click(); q(".card .markbtn.cross").click();
      q('.modes button[data-mode="missed"]').click();
      r.push(q(".progress").textContent === "1 of 1" ? "leitner" : "noleitner");
    } catch (e) { r.push("ERR " + e.message); }
    document.body.setAttribute("data-test", r.join(","));
  }, 400);
}, 600));
</script></body>"""

page = Path(sys.argv[1])
(page.parent / "probe.html").write_text(page.read_text(encoding="utf-8").replace("</body>", PROBE, 1), encoding="utf-8")
