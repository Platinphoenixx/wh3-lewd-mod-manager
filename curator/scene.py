"""The scene: when a mod came into the catalog, when a new version of it came out, who the big names are, what is
featured and how many players recommend a mod. Used by build_catalog.py (apply) and once by hand (backfill).

raw/first_seen.json: mod id → {"added": day it first was in the catalog, "version": the version last seen,
"versionSeen": day that version was first seen (only after a change: a mod's first version is no "new version")}.
The build adds what is new to it on every run; the jobs commit the whole raw folder, so it is kept.

    python scene.py backfill   # fills raw/first_seen.json from the git history of catalog/catalog.json
"""
from __future__ import annotations

import json
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

from authors_layer import norm

CURATOR = Path(__file__).resolve().parent
FIRST_SEEN = CURATOR / "raw" / "first_seen.json"
MOD_VOTES = CURATOR / "raw" / "mod_votes.json"
BIG_NAMES = 12          # the most reached lewd modders count as big names (plus every Exalted author)
NEW_DAYS = 21           # a big name's new mod is featured this long
VERSION_DAYS = 14       # a big name's new version is featured this long
SCENE_LIST = 40         # authors listed in Catalog.scene


def version_of(m: dict) -> str | None:
    """The version a mod's own page states (LoversLab, Nexus) or its author gave in the app. Workshop updates have no
    version and come often for small things, so they do not count."""
    s = m.get("sources") or {}
    parts = [f"ll:{s['loverslab']['version']}" if (s.get("loverslab") or {}).get("version") else "",
             f"nx:{s['nexus']['version']}" if (s.get("nexus") or {}).get("version") else "",
             f"app:{m['authorUpdate']['version']}" if (m.get("authorUpdate") or {}).get("version") else ""]
    v = "|".join(p for p in parts if p)
    return v or None


def shown_version(v: str | None) -> str | None:
    """'ll:3.1|app:3.2' → '3.2' (the author's word last)."""
    return v.split("|")[-1].split(":", 1)[1] if v else None


def is_stub(m: dict) -> bool:
    return any("Known only from references" in q for q in (m.get("curation") or {}).get("openQuestions") or [])


def track(mods: dict, seen: dict, today: str) -> bool:
    """Adds new mods and changed versions to `seen`; True when something changed."""
    changed = False
    for mid, m in mods.items():
        v = version_of(m)
        e = seen.get(mid)
        if e is None:
            seen[mid] = {"added": today, **({"version": v} if v else {})}
            changed = True
        elif v and e.get("version") != v:
            if e.get("version"):
                e["versionSeen"] = today
            e["version"] = v
            changed = True
    return changed


def reach_of(m: dict) -> int:
    s = m.get("sources") or {}
    n = sum(int(x.get("subscribers") or 0) for x in s.get("steam") or [])
    n += int((s.get("loverslab") or {}).get("downloads") or 0)
    n += int((s.get("nexus") or {}).get("downloads") or 0)
    return n


def scene(mods: dict, authors: list) -> list:
    """Authors by reach (Workshop subscribers, LoversLab and Nexus downloads of their catalog mods); lewd modders only
    (a mod tagged general does not count), Exalted authors always. `big` marks the big names."""
    exalted = {norm(n): a for a in authors for n in a.get("names", [a["name"]])}
    by = {}
    for m in mods.values():
        if is_stub(m) or "general" in (m.get("tags") or []) or m.get("status") == "superseded":
            continue
        for name in m.get("authors") or []:
            key = norm(name)
            if not key:
                continue
            a = exalted.get(key)
            k = f"author:{a['id']}" if a else key
            e = by.setdefault(k, {"name": a["name"] if a else name, "reach": 0, "mods": 0, "names": set()})
            e["reach"] += reach_of(m)
            e["mods"] += 1
            e["names"].add(name)
            if a:
                e["id"] = a["id"]
    ranked = sorted(by.values(), key=lambda e: -e["reach"])
    top = {id(e) for e in ranked[:BIG_NAMES]}
    out = []
    for e in ranked:
        big = id(e) in top or bool(e.get("id"))
        if len(out) >= SCENE_LIST and not big:
            continue
        out.append({"name": e["name"], **({"id": e["id"]} if e.get("id") else {}), "names": sorted(e["names"]),
                    "reach": e["reach"], "mods": e["mods"], **({"big": True} if big else {})})
    return out


def apply(mods: dict, authors: list, manual: dict, today: str | None = None) -> list:
    """Mod.added, Mod.newVersion, Mod.hearts, Mod.featured; returns Catalog.scene."""
    today = today or date.today().isoformat()
    seen = json.loads(FIRST_SEEN.read_text("utf-8")) if FIRST_SEEN.exists() else {}
    if track(mods, seen, today):
        FIRST_SEEN.write_text(json.dumps(seen, ensure_ascii=False, indent=1, sort_keys=True) + "\n", "utf-8", newline="\n")
    hearts = json.loads(MOD_VOTES.read_text("utf-8")) if MOD_VOTES.exists() else {}
    listed = scene(mods, authors)
    big = {norm(n) for e in listed if e.get("big") for n in e["names"]}
    day = date.fromisoformat(today)
    for mid, m in mods.items():
        e = seen.get(mid) or {}
        if e.get("added"):
            m["added"] = e["added"]
        if e.get("versionSeen"):
            m["newVersion"] = {"date": e["versionSeen"], **({"version": shown_version(e.get("version"))} if e.get("version") else {})}
        if (n := hearts.get(mid)):
            m["hearts"] = n
        if is_stub(m) or "general" in (m.get("tags") or []) or m.get("status") in ("superseded", "abandoned") or not any(norm(a) in big for a in m.get("authors") or []):
            continue
        # A big name's new mod (in the catalog lately and changed lately itself: an old mod the catalog only now
        # learned of is no news) or new version.
        fresh = m.get("updated") and date.fromisoformat(m["updated"][:10]) >= day - timedelta(days=60)
        if e.get("added") and fresh and date.fromisoformat(e["added"]) > day - timedelta(days=NEW_DAYS):
            m["featured"] = {"why": "new", "since": e["added"],
                             "until": (date.fromisoformat(e["added"]) + timedelta(days=NEW_DAYS)).isoformat()}
        elif e.get("versionSeen") and date.fromisoformat(e["versionSeen"]) > day - timedelta(days=VERSION_DAYS):
            m["featured"] = {"why": "version", "since": e["versionSeen"],
                             "until": (date.fromisoformat(e["versionSeen"]) + timedelta(days=VERSION_DAYS)).isoformat()}
    # A maintainer's own picks (manual.json "featured": mod, text, until) come first while they last.
    for f in manual.get("featured", []):
        if isinstance(f, dict) and f.get("mod") in mods and f.get("until", "9999") >= today:
            mods[f["mod"]]["featured"] = {"why": "pick", "since": f.get("since", today), "until": f.get("until", ""),
                                          **({"text": f["text"]} if f.get("text") else {})}
    return listed


def backfill() -> None:
    """raw/first_seen.json from every committed catalog: the day each mod first appeared and each version change."""
    root = CURATOR.parent
    log = subprocess.run(["git", "log", "--reverse", "--format=%H %cs", "--", "catalog/catalog.json"], cwd=root,
                         capture_output=True, text=True, check=True).stdout.split("\n")
    seen: dict = {}
    for i, line in enumerate(x for x in log if x.strip()):
        sha, day = line.split()
        raw = subprocess.run(["git", "show", f"{sha}:catalog/catalog.json"], cwd=root, capture_output=True, check=True).stdout
        try:
            mods = {m["id"]: m for m in json.loads(raw.decode("utf-8"))["mods"]}
        except (ValueError, KeyError):
            continue
        track(mods, seen, day)
        print(i, day, len(seen), file=sys.stderr)
    FIRST_SEEN.write_text(json.dumps(seen, ensure_ascii=False, indent=1, sort_keys=True) + "\n", "utf-8", newline="\n")
    print(f"{len(seen)} mods, {sum(1 for e in seen.values() if e.get('versionSeen'))} with a new version -> {FIRST_SEEN}")


if __name__ == "__main__" and sys.argv[1:] == ["backfill"]:
    backfill()
