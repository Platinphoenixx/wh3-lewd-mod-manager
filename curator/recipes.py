"""Community fixes as recipes (the app's Modding → Recipes; relay/recipes.js).

A recipe that was accepted (its issue has the label "accepted": set by the relay when it changes only tables and texts or comes with a mod
author's key, else by a maintainer) is read from the relay and kept as recipes/<id>.json, with what the catalog says about it in
recipes/index.json. The apps read the index from the catalog (Catalog.recipes) and fetch only the recipes for packs their player has.
Its issue stays open as long as the fix is offered; closing it takes the fix out (apply_contribution.py --rejected).
"""

import base64
import hashlib
import json
import os
import re
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "recipes"
INDEX = ROOT / "index.json"
ID = re.compile(r"^[a-f0-9]{12}$")
INFLATED = 24 * 1024 * 1024
KEEP = ("id", "at", "by", "author", "what", "mod", "modName", "stops")


def file_kind(path: str) -> str:
    """As fileKind in app/src/shared/recipes.ts and relay/recipes.js."""
    p = path.lower()
    if p.endswith(".lua"):
        return "scripts"
    if re.fullmatch(r"db/[a-z0-9_]+_tables/[^/]+", p):
        return "tables"
    if re.fullmatch(r"text/.+\.loc", p):
        return "texts"
    return "ui" if p.startswith("ui/") and re.search(r"\.(xml|layout)$", p) else "other"


def check(r: dict) -> dict:
    """The recipe's kinds of files; raises when it is no recipe the apps could use."""
    paths = [f[0] for f in r["files"]]
    if not paths or len(paths) > 1500 or any(re.search(r"[\\\x00-\x1f]|(^|/)\.\.?(/|$)|^/", p) for p in paths):
        raise ValueError("its files are not readable")
    if not r["packs"] or any(not str(p["file"]).lower().endswith(".pack") or int(p["size"]) < 1 for p in r["packs"]):
        raise ValueError("its packs are missing")
    d = zlib.decompressobj(-15)
    data = d.decompress(base64.b64decode(r["data"], validate=True), INFLATED + 1)
    if len(data) > INFLATED or not d.eof or int.from_bytes(data[:4], "little") > len(data) - 4:
        raise ValueError("its data is damaged or too large")
    kinds: dict[str, int] = {}
    for p in paths:
        kinds[file_kind(p)] = kinds.get(file_kind(p), 0) + 1
    return kinds


def load_index() -> list[dict]:
    return json.loads(INDEX.read_text("utf-8")) if INDEX.exists() else []


def save_index(rows: list[dict]) -> None:
    ROOT.mkdir(exist_ok=True)
    INDEX.write_text(json.dumps(sorted(rows, key=lambda r: r["at"]), ensure_ascii=False, indent=1) + "\n", "utf-8", newline="\n")


def fetch(rid: str) -> dict:
    base = os.environ.get("RELAY_URL")
    if not base:
        raise RuntimeError("RELAY_URL is not set")
    req = urllib.request.Request(f"{base.rstrip('/')}/recipe?id={rid}", headers={"user-agent": "wh3lmm-catalog-update"})
    return json.load(urllib.request.urlopen(req, timeout=60))


def record(rid: str, issue=None, get=fetch) -> bool:
    """Takes an accepted recipe in; False when it is there already."""
    if not ID.match(rid or ""):
        raise ValueError("unknown recipe id")
    rows = load_index()
    if any(r["id"] == rid for r in rows):
        return False
    sent = get(rid)
    if issue and sent.get("issue") not in (None, issue):
        raise ValueError("another issue than the recipe's own names it")  # only its own issue's label counts
    recipe = {k: sent["recipe"][k] for k in ("id", "game", "packs", "files", "data")}
    if recipe["id"] != rid:
        raise ValueError("another recipe than the issue names")
    kinds = check(recipe)
    text = json.dumps(recipe, ensure_ascii=False, separators=(",", ":"))
    ROOT.mkdir(exist_ok=True)
    (ROOT / f"{rid}.json").write_text(text, "utf-8", newline="\n")
    row = {k: sent[k] for k in KEEP if sent.get(k) not in (None, "", False)}
    row |= {"game": recipe["game"], "packs": recipe["packs"], "kinds": kinds, "size": len(text.encode("utf-8")),
            "sha": hashlib.sha256(text.encode("utf-8")).hexdigest()[:32]}
    if set(kinds) - {"tables", "texts"}:
        row["checked"] = True  # it got its label from a maintainer or came with a mod author's key
    if issue:
        row["issue"] = issue
    save_index([*rows, row])
    return True


def remove(rid: str) -> bool:
    rows = load_index()
    if not any(r["id"] == rid for r in rows):
        return False
    (ROOT / f"{rid}.json").unlink(missing_ok=True)
    save_index([r for r in rows if r["id"] != rid])
    return True


def for_catalog(mods: dict, votes: dict, uses: dict, merged: dict | None = None) -> list[dict]:
    """Catalog.recipes: the index with how players rate each, how many use it, and whether the mod was updated since."""
    out = []
    by_pack: dict[str, str] = {}
    for m in mods.values():
        for p in m.get("packs") or []:
            by_pack.setdefault(p["file"].lower(), m["id"])
    for r in load_index():
        mod = (merged or {}).get(r.get("mod"), r.get("mod"))
        mod = mod if mod in mods else next((by_pack[p["file"].lower()] for p in r["packs"] if p["file"].lower() in by_pack), None)
        row = {k: v for k, v in r.items() if k != "mod"}
        if mod:
            row["mod"] = mod
            row["modName"] = mods[mod]["name"]
            if (mods[mod].get("updated") or "") > r["at"][:10]:
                row["ended"] = True
        v = votes.get(f"recipe-{r['id']}") or {}
        if v.get("up", 0) + v.get("down", 0):
            row["votes"] = {"up": v["up"], "down": v["down"]}
        if uses.get(f"recipe-{r['id']}"):
            row["uses"] = uses[f"recipe-{r['id']}"]
        out.append(row)
    return out
