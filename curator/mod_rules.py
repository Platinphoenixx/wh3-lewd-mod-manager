"""Rules for mods that do not go together as they are (the app's Modding → Recipes → Rules; relay/modrules.js).

An accepted rule is read from the relay and kept in recipes/rules.json; the build puts all of them into the catalog (Catalog.rules) with how
players rate them. A rule holds only names of files and rows, and values its maker typed. Its issue stays open as long as it is offered; closing it takes the rule out.
"""

import json
import os
import re
import urllib.request
from pathlib import Path

FILE = Path(__file__).resolve().parent.parent / "recipes" / "rules.json"
ID = re.compile(r"^[a-f0-9]{12}$")
KEEP = ("id", "at", "by", "author", "what", "game", "when", "take", "solves", "replaced")
PATH = re.compile(r"[\\\x00-\x1f]|(^|/)\.\.?(/|$)|^/")


def check(r: dict) -> None:
    """Raises when it is no rule the apps could use."""
    if not r["when"]["mods"] or not all(isinstance(m.get("key"), str) and isinstance(m.get("name"), str) for m in [*r["when"]["mods"], *r["when"].get("not", [])]):
        raise ValueError("its mods are missing")
    if not r["take"] or len(json.dumps(r)) > 600_000:
        raise ValueError("it takes nothing out, or is too large")
    for t in r["take"]:
        if not re.fullmatch(r"[^\\/\x00-\x1f]{1,150}\.pack", t["pack"], re.I) or not (t.get("files") or t.get("rows") or t.get("set") or t.get("needs")):
            raise ValueError("a pack in it is not readable")
        if any(PATH.search(p) for p in [*t.get("files", []), *(x["file"] for x in [*t.get("rows", []), *t.get("set", [])])]):
            raise ValueError("a path in it is not readable")
        if not all(isinstance(x.get("key"), str) and x.get("values") and all(isinstance(v, str) for v in x["values"].values()) for x in t.get("set", [])):
            raise ValueError("a changed value in it is not readable")


def load() -> list[dict]:
    return json.loads(FILE.read_text("utf-8")) if FILE.exists() else []


def save(rows: list[dict]) -> None:
    FILE.parent.mkdir(exist_ok=True)
    FILE.write_text(json.dumps(sorted(rows, key=lambda r: r["at"]), ensure_ascii=False, indent=1) + "\n", "utf-8", newline="\n")


def fetch(rid: str) -> dict:
    base = os.environ.get("RELAY_URL")
    if not base:
        raise RuntimeError("RELAY_URL is not set")
    req = urllib.request.Request(f"{base.rstrip('/')}/mod-rule?id={rid}", headers={"user-agent": "wh3lmm-catalog-update"})
    return json.load(urllib.request.urlopen(req, timeout=60))["rule"]


def record(rid: str, issue=None, get=fetch) -> bool:
    """Takes an accepted rule in; False when it is there already."""
    if not ID.match(rid or ""):
        raise ValueError("unknown rule id")
    rows = load()
    # A rule another one took the place of stays out, also while its issue is still open.
    if any(r["id"] == rid or rid in r.get("replaced", []) for r in rows):
        return False
    sent = get(rid)
    if sent.get("id") != rid or (issue and sent.get("issue") not in (None, issue)):
        raise ValueError("another rule than the issue names")
    check(sent)
    old = {i for i in sent.get("replaced") or [] if isinstance(i, str)}
    save([*(r for r in rows if r["id"] not in old), {**{k: sent[k] for k in KEEP if sent.get(k)}, **({"issue": issue} if issue else {})}])
    return True


def remove(rid: str) -> bool:
    rows = load()
    if not any(r["id"] == rid for r in rows):
        return False
    save([r for r in rows if r["id"] != rid])
    return True


def for_catalog(mods: dict, votes: dict, uses: dict, merged: dict | None = None, externals: dict | None = None, authors: set | None = None) -> list[dict]:
    """Catalog.rules: with the mods' names as the catalog has them now (merged ones under the entry they went into, ones it has learned since under theirs), votes
    and users. `authors`: who has a key now – a revoked key's rules are kept, but nobody stands for them any more (the apps do not switch them on by themselves)."""
    out = []
    of_steam = {}
    for mid, m in mods.items():
        for s in (m.get("sources") or {}).get("steam") or []:
            of_steam.setdefault(str(s.get("id")), []).append(mid)
    for r in load():
        row = json.loads(json.dumps(r))
        for m in [*row["when"]["mods"], *row["when"].get("not", [])]:
            kind, _, mid = m["key"].partition(":")
            if kind == "steamId" and len(of_steam.get(mid, [])) == 1:
                kind, mid = "mod", of_steam[mid][0]
            elif kind == "external" and (externals or {}).get(mid) in mods:
                kind, mid = "mod", externals[mid]
            if kind == "mod":
                mid = (merged or {}).get(mid, mid)
                m["key"] = f"mod:{mid}"
                m["name"] = mods.get(mid, {}).get("name", m["name"])
        if authors is not None and row.get("author") not in authors:
            row.pop("author", None)
        v = votes.get(f"rule-{r['id']}") or {}
        if v.get("up", 0) + v.get("down", 0):
            # A rule nobody with a key stands for is only offered: apps up to 1.5.12 switch one on from three "works", which a made-up install id
            # can give, so its votes go under another name those apps do not read (1.6 reads both).
            row["votes" if row.get("author") else "offerVotes"] = {"up": v["up"], "down": v["down"]}
        if uses.get(f"rule-{r['id']}"):
            row["uses"] = uses[f"rule-{r['id']}"]
        out.append(row)
    return out
