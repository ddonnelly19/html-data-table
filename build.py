#!/usr/bin/env python3
"""Fill template.html with a spec and data.  python build.py spec.json data.json out.html
spec.json: {title, subtitle, notes (HTML), config: {key, idCols, fileName, presets, tags: {name: {tip, color}}, status: {col, colors: [[regex, color]]}, freeze, compareMax, rowNoun},
            cols: [...], meta: {asOf, sources: {name: date}}}   data.json: list of row objects."""
import json, sys, os, html
def build(spec, rows, tpl=os.path.join(os.path.dirname(os.path.abspath(__file__)), "template.html")):
    s = open(tpl, encoding="utf-8").read()
    ids = spec["config"]["idCols"]
    keys = ["|".join(str(r.get(k)) for k in ids) for r in rows]
    if len(set(keys)) != len(keys): raise SystemExit("idCols do not make rows unique; add a column to config.idCols")
    meta = spec.get("meta") or {"asOf": "", "sources": {}}
    for r in rows:  # per-row Last Checked from source fetch dates, unless the data already has it
        if "chk" not in r:
            ds = [d for x in r.get("src", []) for n, d in meta.get("sources", {}).items() if x["n"].startswith(n)]
            r["chk"] = max(ds) if ds else "—"
    cols = spec["cols"]
    if meta.get("sources") and not any(c["k"] == "chk" for c in cols):
        at = next((i for i, c in enumerate(cols) if c.get("src")), len(cols))
        cols = cols[:at] + [{"k": "chk", "l": "Last Checked", "sel": 1, "dh": 1}] + cols[at:]
    sub = {"__CONFIG__": json.dumps(spec["config"]), "__COLS__": json.dumps(cols, ensure_ascii=False),
           "__META__": json.dumps(meta), "__DATA__": json.dumps(rows, ensure_ascii=False).replace("</", "<\\/"),
           "__TITLE__": html.escape(spec["title"]), "__SUBTITLE__": spec.get("subtitle", "").replace("{count}", str(len(rows))),
           "__NOTES__": spec.get("notes", "")}
    for k, v in sub.items():
        if k not in s: raise SystemExit(f"template is missing {k}")
        s = s.replace(k, v)
    return s
if __name__ == "__main__":
    if len(sys.argv) != 4: raise SystemExit(__doc__)
    spec = json.load(open(sys.argv[1], encoding="utf-8")); rows = json.load(open(sys.argv[2], encoding="utf-8"))
    open(sys.argv[3], "w", encoding="utf-8", newline="\n").write(build(spec, rows)); print(f"wrote {sys.argv[3]} ({len(rows)} rows)")
