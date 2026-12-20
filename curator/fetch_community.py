"""Shared setups, "it worked / it didn't" votes, flagged rules, players' hints and the public statistics from the relay →
curator/raw/community_setups.json, votes.json, uses.json, mod_votes.json, flags.json, hints.json, stats.json (+ author_pictures.json).
The workflows commit the whole curator/raw folder (app/src/main/workflows.test.ts checks it).

Players share their mod lists from the app and vote on the setups they played (relay/worker.js). This script reads
both with the export token. Into the repository go only the setups (mod list, the template they build on, the
name/notes/how far the sharer wrote – public by design, shown in the app) and per setup the number of up and down
votes. No install ids. build_catalog.py turns the setups into community templates: those made only of catalog mods
right away, the others once a maintainer accepted their issue (community.json, type "setup").

The daily workflow (.github/workflows/community-daily.yml) calls it and rebuilds the catalog; update.py calls it too.
    RELAY_URL=https://… RELAY_EXPORT_TOKEN=… python curator/fetch_community.py
"""

import json
import os
import sys
import urllib.error
import urllib.request
from datetime import date, timedelta
from pathlib import Path

RAW = Path(__file__).resolve().parent / "raw"
HINT_KEEP = ("id", "at", "edited", "mod", "kind", "text", "setting", "other", "game", "up", "down", "reports")
KEEP = ("id", "at", "kind", "name", "shownAs", "far", "notes", "base", "playAs", "theme", "game", "app", "catalog", "entries", "own", "ownAt", "review", "author")


def get(base: str, token: str, path: str) -> dict:
    req = urllib.request.Request(base.rstrip("/") + path, headers={"authorization": f"Bearer {token}", "user-agent": "wh3lmm-catalog-update"})
    return json.load(urllib.request.urlopen(req, timeout=60))


def write(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n", "utf-8", newline="\n")


def author_pictures() -> None:
    """The public profile picture of every mod author with a key (curator/authors.json) → raw/author_pictures.json: from the
    Steam profile the catalog links for their mods (the profile's public XML), else their LoversLab profile page. An author's
    own choice (their page in the app) wins in the build; this is only the default."""
    import re
    import unicodedata
    authors_path, catalog_path = RAW.parent / "authors.json", RAW.parent.parent / "catalog" / "catalog.json"
    if not authors_path.exists() or not catalog_path.exists():
        return
    authors = [a for a in json.loads(authors_path.read_text("utf-8")).get("authors", []) if not a.get("revoked")]
    if not authors:
        return
    mods = json.loads(catalog_path.read_text("utf-8")).get("mods", [])
    norm = lambda s: "".join(ch for ch in unicodedata.normalize("NFKC", str(s)).lower() if ch.isalnum())  # every script
    out_path = RAW / "author_pictures.json"
    out = json.loads(out_path.read_text("utf-8")) if out_path.exists() else {}
    ua = {"user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"}
    for a in authors:
        names = {norm(n) for n in a["names"]}
        pages = [p for m in mods if names & {norm(x) for x in m.get("authors", [])} for p in m.get("authorPages", [])
                 if not p.get("name") or norm(p["name"]) in names or norm(p["name"]).rstrip("0123456789") in names]
        pages += [p for m in mods if names & {norm(x) for x in m.get("authors", [])} for p in m.get("authorPages", [])]
        picture = None
        for p in pages:
            try:
                sid = re.search(r"steamcommunity\.com/profiles/(\d+)", p["url"])
                if sid:
                    xml = urllib.request.urlopen(urllib.request.Request(f"https://steamcommunity.com/profiles/{sid[1]}/?xml=1", headers=ua), timeout=30).read().decode("utf-8", "replace")
                    m = re.search(r"<avatarFull><!\[CDATA\[(https://[^\]]+)\]\]>", xml)
                elif "loverslab.com/profile/" in p["url"]:
                    page = urllib.request.urlopen(urllib.request.Request(p["url"], headers=ua), timeout=30).read().decode("utf-8", "replace")
                    m = re.search(r'href="(https://[^"]+/uploads/profiles/[^"]+)"[^>]*ipsUserPhoto_xlarge', page) or re.search(r'ipsUserPhoto_xlarge[^>]*src="(https://[^"]+)"', page)
                else:
                    continue
                if m:
                    picture = m[1]
                    break
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                print(f"{a['id']}: no picture from {p['url']} ({e})")
        if picture:
            out[a["id"]] = picture
    write(out_path, out)
    print(f"pictures for {len(out)} authors")


MIN_PLAYERS = 5    # a number about players is published from this many installs on
MIN_BROKEN = 3     # a download counts as broken from this many installs on


def active_factor(day: str) -> int:
    """As activeFactor in relay/stats.js: players before app 0.5.0 are not counted; remove later with it. A change holds
    from its day on, earlier days keep theirs."""
    return 3 if day < "2026-12-14" else 2


def range_factor(daily: list[dict], last: str, days: int) -> float:
    """The factor for the players of the `days` days up to `last`: the days' factors, weighted by their players."""
    first = (date.fromisoformat(last) - timedelta(days=days - 1)).isoformat()
    inside = [d for d in daily if first <= d["day"] <= last]
    total = sum(d["players"] for d in inside)
    return sum(d["players"] * active_factor(d["day"]) for d in inside) / total if total else active_factor(last)


def public_stats(s: dict | None) -> dict | None:
    """What of the relay's counts may be public (raw/stats.json → Catalog.stats): smaller groups go, or into "other"."""
    if not s:
        return None
    def shares(d: dict) -> dict:
        out, other = {}, 0
        for k, n in sorted(d.items(), key=lambda x: -x[1]):
            if n >= MIN_PLAYERS:
                out[k] = n
            else:
                other += n
        if other >= MIN_PLAYERS:
            out["other"] = other
        return out
    def games(d: dict) -> dict:
        return {k: {g: n for g, n in v.items() if n >= MIN_PLAYERS} for k, v in sorted(d.items())
                if any(n >= MIN_PLAYERS for n in v.values())}
    a, daily = s.get("active") or {}, s.get("daily") or []
    last = a.get("day") or date.today().isoformat()
    factor = {"today": active_factor(last), "yesterday": active_factor((date.fromisoformat(last) - timedelta(days=1)).isoformat()),
              "week": range_factor(daily, last, 7), "month": range_factor(daily, last, 30)}
    return {
        "day": a.get("day", ""),
        "active": {k: int(a.get(k, 0) * f + 0.5) for k, f in factor.items()},
        "daily": [{"day": d["day"], "players": d["players"] * active_factor(d["day"])} for d in daily if d.get("players", 0) >= MIN_PLAYERS],
        **{k: shares(s.get(k) or {}) for k in ("app", "os", "lang", "game")},
        "played": {k: games((s.get("played") or {}).get(k) or {}) for k in ("mods", "tiers", "setups")},
        "broken": sorted((b for b in s.get("downloads") or [] if b.get("players", 0) >= MIN_BROKEN), key=lambda b: (-b["players"], b["mod"])),
        "gaps": sorted(({"steamId": k, "players": v["players"], "presets": {p: n for p, n in v.get("presets", {}).items() if n >= 2}}
                        for k, v in (s.get("gaps") or {}).items() if v.get("players", 0) >= MIN_PLAYERS), key=lambda g: -g["players"]),
    }


PROBLEMS: list[str] = []


def problem(text: str) -> None:
    """A part that could not be fetched: a warning in the run, and – where the workflow names a file in FETCH_PROBLEMS – a
    line there, so the run's last step fails after the rest was committed and GitHub tells the maintainer by mail
    (a "no statistics" line nobody reads kept the statistics out of the catalog once)."""
    PROBLEMS.append(text)
    print(f"::warning::{text}")


def main() -> int:
    try:
        main_parts()
    finally:
        out = os.environ.get("FETCH_PROBLEMS")
        if out and PROBLEMS:
            Path(out).write_text("".join(f"{t}\n" for t in PROBLEMS), "utf-8")
    return 0


def main_parts() -> None:
    author_pictures()
    base, token = os.environ.get("RELAY_URL"), os.environ.get("RELAY_EXPORT_TOKEN")
    if not base or not token:
        if os.environ.get("GITHUB_ACTIONS"):
            problem("RELAY_URL / RELAY_EXPORT_TOKEN not set: nothing fetched from the relay")
        else:
            print("RELAY_URL / RELAY_EXPORT_TOKEN not set; nothing fetched")
        return
    setups = [{k: s[k] for k in KEEP if s.get(k) not in (None, "", [])} for s in get(base, token, "/setups").get("setups", [])]
    exported = get(base, token, "/votes")
    votes = {k: {"up": v["up"], "down": v["down"], **({"reasons": v["reasons"]} if v.get("reasons") else {})}
             for k, v in exported.get("votes", {}).items()}
    write(RAW / "community_setups.json", sorted(setups, key=lambda s: s["at"]))
    write(RAW / "votes.json", votes)
    # Installs that made a profile from a setup (counts only).
    write(RAW / "uses.json", exported.get("uses", {}))
    # ♥ Recommend: players per mod (scene.py → Mod.hearts).
    write(RAW / "mod_votes.json", exported.get("hearts", {}))
    # Rules players flagged as wrong, as counts per rule (the texts are in the rule's GitHub issue).
    try:
        write(RAW / "flags.json", get(base, token, "/flags").get("flags", {}))
    except urllib.error.HTTPError as e:
        problem(f"no flags from the relay ({e.code})")
    # Players' hints on catalog mods with their "helpful" counts and reports (no install ids; the relay keeps only a hash).
    try:
        hints = [{k: t[k] for k in HINT_KEEP if t.get(k) not in (None, "", [])} for t in get(base, token, "/hints").get("hints", [])]
        write(RAW / "hints.json", sorted(hints, key=lambda t: t["at"]))
    except urllib.error.HTTPError as e:
        problem(f"no hints from the relay ({e.code})")
    # Anonymous statistics (relay/stats.js): only numbers from MIN_PLAYERS installs on reach the public repository.
    try:
        stats = public_stats(get(base, token, "/stats").get("stats"))
        if stats:
            write(RAW / "stats.json", stats)
        else:
            problem("the relay sent no statistics")
    except urllib.error.HTTPError as e:
        problem(f"no statistics from the relay ({e.code})")
    print(f"{len(setups)} shared setups, votes for {len(votes)} setups")


if __name__ == "__main__":
    sys.exit(main())
