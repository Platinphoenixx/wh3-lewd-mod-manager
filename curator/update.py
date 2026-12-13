"""Unattended catalog update: no AI, no logins. Meant for a scheduled GitHub Action (or any PC).

Steps:
  1. crawl_ll.py         – re-read the LoversLab club (only changed pages are rewritten); when LoversLab refuses or is
                           down, its data stay as they were and everything else is refreshed all the same
  2. Steam refresh       – public Workshop details for every known item (titles, dates, previews, packs,
                           subscriber counts)
                           and the dates of major game updates from the game's Steam announcements
  3. auto entries        – every LL file / Steam item without a curated entry gets an automatic one
                           (name, author, images, files, first paragraph of the page) marked unverified
  4. fetch_reports.py   – counts of script errors players sent from the app (needs the relay secrets)
     fetch_community.py – shared setups and their votes (also daily, .github/workflows/community-daily.yml)
     build_catalog.py    – rebuild catalog/catalog.json
  5. CHANGES.md          – what changed, for maintainers and release notes

Usage:
    python curator/update.py            (from the repository root, with the curator venv / requirements)
Exit code 0 also when nothing changed; CHANGES.md then says so. What could not be read goes into the file named in
FETCH_PROBLEMS (like fetch_community.py), so the workflow can commit the rest first and then fail.
"""

import glob
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import time
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CURATOR = ROOT / "curator"
WORK = CURATOR / "work"
STEAM_API = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
TODAY = date.today().isoformat()


def load(path, default=None):
    p = Path(path)
    return json.loads(p.read_text("utf-8")) if p.exists() else default


def save(path, data):
    Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")


def curated_ids() -> set[str]:
    """Ids that have a hand- or AI-curated entry; those are never overwritten by auto entries."""
    ids = set()
    for f in glob.glob(str(WORK / "part-*.json")) + glob.glob(str(WORK / "followup-*.json")) + [str(CURATOR / "manual.json")]:
        ids |= {m["id"] for m in (load(f, {}) or {}).get("mods", [])}
    for f in glob.glob(str(WORK / "desc-*.json")):
        ids |= set((load(f, {}) or {}).keys())
    return ids


def refresh_steam(extra_ids: set[str]) -> dict:
    """Public Workshop details for all known ids (hidden/adult items need a login and keep their data)."""
    steam = load(CURATOR / "raw" / "steam_items.json", {})
    ids = sorted(set(steam) | extra_ids)
    changed = []
    hidden: list[str] = []
    for i in range(0, len(ids), 100):
        chunk = ids[i:i + 100]
        data = {"itemcount": len(chunk), **{f"publishedfileids[{j}]": x for j, x in enumerate(chunk)}}
        req = urllib.request.Request(STEAM_API, data=urllib.parse.urlencode(data).encode())
        for x in json.load(urllib.request.urlopen(req, timeout=60))["response"]["publishedfiledetails"]:
            e = steam.setdefault(x["publishedfileid"], {"public": False})
            if x.get("result") != 1:
                e["public"] = False
                hidden.append(x["publishedfileid"])
                continue
            e.pop("goneSince", None)
            e.pop("goneRuns", None)
            if e.get("updated") and e["updated"] != x.get("time_updated"):
                changed.append(x["publishedfileid"])
            fn = (x.get("filename") or "").rsplit("/", 1)[-1]
            e.update(title=x.get("title"), public=True, updated=x.get("time_updated"), preview_url=x.get("preview_url"),
                     creator=x.get("creator"), subscriptions=x.get("subscriptions"),
                     tags=[t["tag"] for t in x.get("tags", [])], description=(x.get("description") or "")[:6000])
            if fn.endswith(".pack") and fn not in e.setdefault("packs", []):
                e["packs"].append(fn)
    check_gone(steam, hidden)
    save(CURATOR / "raw" / "steam_items.json", steam)
    return {"steam": steam, "changed": changed}


def workshop_page_status(item: str) -> int | None:
    """HTTP status of an item's public Workshop page: 500 when the item is gone (removed or private), 200 when it is
    there but the API hides it (adult items need a login); None when Steam did not answer (try again next run)."""
    req = urllib.request.Request(f"https://steamcommunity.com/sharedfiles/filedetails/?id={item}", headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as err:
        return err.code if err.code in (404, 500) else None
    except OSError:
        return None


def check_gone(steam: dict, hidden: list[str]) -> None:
    """Items the public API does not show are either hidden (adult content needs a login) or gone. Their public page
    tells: a gone item answers with an error. Seen gone in two runs in a row (a week apart), the build marks it removed,
    and the app then knows that nobody can get it nor what needs it – nobody has to mark it by hand."""
    for i, item in enumerate(sorted(set(hidden))):
        if i:
            time.sleep(3)  # gently: a few dozen pages once a week
        status = workshop_page_status(item)
        e = steam[item]
        if status in (404, 500):
            e.setdefault("goneSince", date.today().isoformat())
            e["goneRuns"] = e.get("goneRuns", 0) + 1
        elif status == 200:
            e.pop("goneSince", None)
            e.pop("goneRuns", None)


def refresh_creators(steam: dict) -> dict:
    """Display names of the Workshop creators (public profile XML), asked once per creator and kept in
    raw/steam_creators.json; the app credits them next to their mods."""
    path = CURATOR / "raw" / "steam_creators.json"
    names = load(path, {})
    for cid in sorted({v.get("creator") for v in steam.values() if v.get("creator")} - set(names)):
        try:
            xml = urllib.request.urlopen(f"https://steamcommunity.com/profiles/{cid}/?xml=1", timeout=30).read().decode("utf-8", "replace")
            m = re.search(r"<steamID><!\[CDATA\[(.*?)\]\]></steamID>", xml, re.S)
            if m and m.group(1).strip():
                names[cid] = m.group(1).strip()
        except OSError:
            continue  # try again next run
        time.sleep(1)
    save(path, names)
    return names


NEWS_API ="https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1142710&count=300&maxlength=1&feeds=steam_community_announcements"


def is_major_update(title: str) -> bool:
    """Release posts of game updates ('Patch 8.1 Now Live', '… is OUT NOW!'); hotfixes and x.y.z patches are not."""
    return bool(re.search(r"out now|live now|now live", title, re.I)) and not re.search(
        r"hotfix|beta|\d+\.\d+\.\d+|livestream|show & tell", title, re.I)


def refresh_game_updates() -> list:
    """Dates of the game's major updates from its public Steam announcements → raw/game_updates.json.
    The app compares mod dates with them (mods older than the last major update are a hint after crashes)."""
    news = json.load(urllib.request.urlopen(NEWS_API, timeout=60))["appnews"]["newsitems"]
    found = [{"date": date.fromtimestamp(n["date"]).isoformat(), "title": n["title"].replace("​", "").strip()}
             for n in news if is_major_update(n["title"])]
    known = load(CURATOR / "raw" / "game_updates.json", [])
    merged = {u["date"] + u["title"]: u for u in known + found}
    out = sorted(merged.values(), key=lambda u: u["date"], reverse=True)
    save(CURATOR / "raw" / "game_updates.json", out)
    return out


def first_paragraph(text: str, limit: int = 420) -> str:
    """Plain first paragraph of a page text, without spoilers, image markers or links."""
    text = re.sub(r"\[\[SPOILER\]\].*?\[\[/SPOILER\]\]", " ", text, flags=re.S)
    text = re.sub(r"\[img [^\]]*\]|<https?://[^>]+>", " ", text)
    for para in re.split(r"\n\s*\n", text):
        para = re.sub(r"\s+", " ", para).strip()
        if len(para) > 40:
            return para if len(para) <= limit else para[:limit].rsplit(" ", 1)[0] + " …"
    return ""


def auto_entries() -> list:
    """Entries for every LL file without a curated entry. Facts only, clearly marked as unverified."""
    curated = curated_ids()
    curated |= set(load(CURATOR / "manual.json", {}).get("notMods", {}))  # pages that are no mods (this app's own page)
    out = []
    for f in sorted(glob.glob(str(CURATOR / "raw" / "ll" / "[0-9]*.json"))):
        d = load(f)
        mid = f"ll-{d['id']}"
        if mid in curated:
            continue
        kind = "translation" if d.get("category") == "translations" else "assets" if d.get("category") == "models" else "units"
        summary = first_paragraph(d.get("description", ""))
        out.append({
            "id": mid, "name": d["title"], "authors": [d["author"]] if d.get("author") else [], "kind": kind,
            "summary": summary or "No description yet.",
            "description": f"{summary}\n\n*Automatic entry from the LoversLab page; not reviewed yet.*" if summary else "",
            "tags": d.get("tags", []),
            "sources": {
                "loverslab": {"fileId": d["id"], "url": d["url"], "version": d.get("version"), "updated": d.get("updated"),
                              "category": d.get("category")},
            },
            "packs": [],
            # Workshop items linked on the page: we cannot tell "required" from "nice to have" without reading it.
            "relations": [{"kind": "recommends", "target": {"steamId": s}, "note": "Linked on the mod page (not reviewed: may be required).",
                           "source": {"type": "loverslab", "url": d["url"]}} for s in d.get("steam_ids", [])],
            "curation": {"lastChecked": TODAY, "confidence": "low",
                         "openQuestions": ["Automatic entry: requirements, kind and description need review."]},
        })
    return out


def crawl_loverslab(py: str) -> tuple[dict, str | None]:
    """The crawl's summary and, when LoversLab could not be read (it refuses automatic visitors at times), a line for the
    maintainer. A failed crawl wrote nothing: its data stay as they were, and nothing counts as removed."""
    nothing = {"changed": [], "removed": []}
    kept = "its mods keep the versions and dates of the last run that worked"
    if subprocess.run([py, str(CURATOR / "crawl_ll.py")]).returncode:
        return nothing, f"LoversLab could not be read; {kept}."
    run = nothing | load(CURATOR / "raw" / "ll" / "_last_run.json", {})
    if run.get("stopped"):
        return run, f"LoversLab stopped answering during the crawl; the mods not read yet: {kept}."
    return run, None


def main() -> int:
    py = sys.executable
    before = load(ROOT / "catalog" / "catalog.json", {"mods": []})
    before_ll = {m["id"]: (m["sources"].get("loverslab") or {}).get("version") for m in before.get("mods", [])}

    run, problem = crawl_loverslab(py)
    # Problem reports players sent from the app (counts only; skipped without the relay secrets).
    subprocess.run([py, str(CURATOR / "fetch_reports.py")], check=False)
    subprocess.run([py, str(CURATOR / "fetch_community.py")], check=False)

    linked = set()
    for f in glob.glob(str(CURATOR / "raw" / "ll" / "[0-9]*.json")):
        linked |= set(load(f).get("steam_ids", []))
    linked |= {e["steamId"] for e in before.get("external", []) if e.get("steamId")}  # credits for MCT & co.
    st = refresh_steam(linked)
    refresh_creators(st["steam"])
    refresh_game_updates()

    auto = auto_entries()
    save(WORK / "auto-new.json", {"mods": auto, "external": [], "notes": []})

    subprocess.run([py, str(CURATOR / "build_catalog.py")], check=True)
    after = load(ROOT / "catalog" / "catalog.json")

    names = {m["id"]: m["name"] for m in after["mods"]}
    new = [m["id"] for m in after["mods"] if m["id"] not in before_ll]
    bumped = [m["id"] for m in after["mods"]
              if m["id"] in before_ll and (m["sources"].get("loverslab") or {}).get("version") != before_ll[m["id"]]]
    lines = [f"# Catalog update {TODAY}", ""]
    if problem:
        lines += [problem, ""]
    if not (new or bumped or run["removed"] or st["changed"]):
        lines.append("No changes.")
    if new:
        lines += ["## New mods (automatic entries, please review)", *[f"- {names[i]} (`{i}`)" for i in new], ""]
    if bumped:
        lines += ["## New versions on LoversLab", *[f"- {names[i]}: {before_ll[i]} → {(next(m for m in after['mods'] if m['id'] == i)['sources']['loverslab'] or {}).get('version')}" for i in bumped], ""]
    if st["changed"]:
        lines += ["## Updated on Steam", *[f"- {names.get('steam-' + s) or s}" for s in st["changed"]], ""]
    if run["removed"]:
        lines += ["## Removed from LoversLab", *[f"- `ll-{i}`" for i in run["removed"]], ""]
    (ROOT / "CHANGES.md").write_text("\n".join(lines) + "\n", "utf-8")
    print("\n".join(lines))
    if problem:
        print(f"::warning::{problem}")
        if out := os.environ.get("FETCH_PROBLEMS"):
            with open(out, "a", encoding="utf-8") as f:  # fetch_community.py may have written its own lines
                f.write(problem + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
