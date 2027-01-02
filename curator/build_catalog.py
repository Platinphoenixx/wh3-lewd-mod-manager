"""Merge curated parts into catalog/catalog.json and report what is still unresolved.

Inputs:
    curator/work/part-*.json        {"mods": [...], "external": [...], "notes": [...]} from curation
    curator/manual.json             optional hand-made entries/overrides (same shape), presetReplacements
    curator/raw/steam_items.json    Steam id -> title/public/filename/packs
    curator/raw/discord/twmods.json community mod lists (parse_twmods.py) -> presets
    curator/raw/steam_collection_*.json  Steam collections referenced by mods
Output:
    catalog/catalog.json
    curator/work/report.md          unresolved targets, low-confidence mods, duplicates

Steam items that are referenced but belong to no curated mod become stub mods
("steam-<id>", confidence low), so the app can still subscribe and order them.

Usage:
    curator/.venv/Scripts/python curator/build_catalog.py
"""

import glob
import hashlib
import heapq
import html
import json
import os
import re
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

import authors_layer
import mod_rules
import recipes
import scene

ROOT = Path(__file__).resolve().parent.parent
CURATOR = ROOT / "curator"
OUT = ROOT / "catalog" / "catalog.json"
REPORT = CURATOR / "work" / "report.md"
TODAY = os.environ.get("WH3LMM_BUILD_DATE") or date.today().isoformat()  # the variable: what a later day will bring

TIERS = [
    {"id": "utility", "label": "Tools (console, MCT)", "note": "MCT goes at the very top per the Discord FAQ; others don't matter."},
    {"id": "translation", "label": "Translations", "note": "Above the mod they translate."},
    {"id": "reskin", "label": "Reskins", "note": "The topmost reskin of a character decides its campaign portrait."},
    {"id": "visual-submod", "label": "Visual submods", "note": "Above the reskins they modify (wiki)."},
    {"id": "submod", "label": "Submods / extensions", "note": "Below the progression stages (Discord FAQ)."},
    {"id": "progression", "label": "Progression stages", "note": "Above the reskins (wiki)."},
    {"id": "campaign", "label": "Campaigns"},
    {"id": "patch", "label": "Compatibility patches", "note": "Above every mod they patch."},
    {"id": "framework", "label": "Frameworks", "note": "!!li_progression_framework has the highest priority; only MCT goes above it (Discord FAQ)."},
]

WIKI = "https://lewdhammer.miraheze.org/wiki/"
WIKI_NOTES = [
    {"topic": "Load order", "text": "Higher in the list = loaded later and wins. Order per the wiki: !!li_progression_framework at the top, then the progression stages of individual characters, then the reskins. Visual submods that change reskins go above the reskins.", "source": {"type": "wiki", "url": WIKI + "Mod_Load_Order"}},
    {"topic": "Reskins", "text": "Every reskin stage ships its own campaign portrait; the game shows the one from the topmost reskin mod for that character.", "source": {"type": "wiki", "url": WIKI + "Mod_Load_Order"}},
    {"topic": "Installation", "text": "Subscribe to Steam mods; after updates, re-subscribing is sometimes the only fix because Steam handles frequent updates badly. LL downloads (.pack) go into the game's data folder.", "source": {"type": "wiki", "url": WIKI + "Installing_Mods"}},
    {"topic": "Troubleshooting", "text": "Remove the -dx11 launch option. Disable submods right after a game update. For help in Discord #help, post li_log.txt (mandatory) and script_log_*.txt from the game folder; script_log is only written with the Lua debug mod (Steam 2791799449).", "source": {"type": "wiki", "url": WIKI + "Debugging"}},
    {"topic": "Sources", "text": "Discord: live community, quick updates, niche submods. Steam collection 3472332568: the main downloads including framework, progression and reskins. LoversLab: some downloads, submods, preview images.", "source": {"type": "wiki", "url": WIKI + "Lewdhammer_Wiki"}},
]

DISCORD = "https://discord.com/channels/965342581745668136/"
MODLIST_CHANNEL = DISCORD + "1450264896716673085"
DISCORD_NOTES = [
    {"topic": "Load order", "text": "Steam's own launcher does not order mods. Use a mod manager and put MCT at the very top, then Lazy's progression framework, then the individual progression mods. Reskins may sit above the progression mods; submods go below the progression stages. Do not build a custom load order for ATB/AZR; follow the author's list.", "source": {"type": "discord", "url": DISCORD + "965347160889655327"}},
    {"topic": "Stale packs", "text": "Several mods moved from LoversLab to Steam (ATB, Azazel's Realm, Corrupted Landmarks, Corrupted Valkia, Corrupted Compendium, Corrupted Ascension). An old .pack with the same name left in the data folder takes priority over the Workshop copy and causes crashes or duplicate events. A Steam mod shown with a red name in the launcher is the usual sign.", "source": {"type": "discord", "url": DISCORD + "1239642838778511552"}},
    {"topic": "Updates", "text": "Steam delivers updates of these mods late. If something breaks, re-subscribe or delete the local copy of Corrupted Landmarks, Readman CCC/TTT, Kerberos mod assets and ATB, and keep ATB, AZR, Corrupted Landmarks and the asset pack on matching versions. Turn submods off right after a game patch.", "source": {"type": "discord", "url": DISCORD + "1239642838778511552"}},
    {"topic": "Compatibility", "text": "Incompatible with the progression framework: Zoat Elder - Generic Lord for Wood Elves (Steam 2855365665) and Preytons (Steam 2876531798). Legendary Lore does not work with Corrupted Compendium. Corrupted Ascension is incompatible with campaigns built on Lazy's framework; its Generic Framework, Corrupted Drycha and the Lin AllInOne translation do run alongside it.", "source": {"type": "discord", "url": DISCORD + "965347160889655327"}},
    {"topic": "Campaign phases", "text": "Readman's mod lists come in early-game and late-game versions. Always start a campaign with the early-game list and switch only at the stated corruption stage (Alarielle: stage 5, Miao Ying: stage 4); starting with a late-game list breaks buildings on turn 1. Major updates of ATB/AZR need a new campaign.", "source": {"type": "discord", "url": MODLIST_CHANNEL}},
]

# Readman's lists from #many-modlist-methods: file stem -> (id, name, playAs, phase, note)
PRESETS = {
    "Readman_ATB_Alar_Earlygame_2026Jan2": ("readman-alarielle-early", "Alarielle – early game", ["Alarielle"], "early",
                                            "Start the campaign with this list (corruption stages 1–4)."),
    "Readman_ATB_Alar_Lategame_2026Jan2": ("readman-alarielle-late", "Alarielle – late game", ["Alarielle"], "late",
                                           "Switch only from stage 5 on; starting a campaign with it breaks buildings on turn 1."),
    "Readman_ATB_Miao_Earlygame_2026Jan29": ("readman-miao-early", "Miao Ying – early game", ["Miao Ying"], "early",
                                             "Start the campaign with this list."),
    "Readman_ATB_Miao_Lategame_2026Jan29": ("readman-miao-late", "Miao Ying – late game", ["Miao Ying"], "late",
                                            "Switch from stage 4 on."),
    "Readman_ATB_Katarin_Earlygame_2026Jan2": ("readman-katarin-early", "Katarin – early game", ["Katarin"], "early", None),
    "Readman_ATB_Mora_2026Jan2": ("readman-morathi", "Morathi", ["Morathi"], "any", None),
    "Readman_ATB_Sigv_Earlygame_2026Jan2": ("readman-sigvald-early", "Sigvald – early game", ["Sigvald"], "early", None),
    "Readman_ATB_SlaaneshDe_Earlygame2026Jan3": ("readman-slaanesh-daemons-early", "N'Kari / Dechala / Masque – early game",
                                                 ["N'Kari", "Dechala", "Masque"], "early", None),
    "Readman_ATB_WoC_Earlygame_2026Jan2": ("readman-woc-early", "Azazel / Archaon / Be'lakor / Daemon Prince – early game",
                                           ["Azazel", "Archaon", "Be'lakor", "Daemon Prince"], "early", None),
    "MrDustV_Pulvis_2026Dec19": ("dust-pulvis-corruption", "Pulvis Libinde – corruption campaigns", ["Pulvis Libinde"], "any", None),
}
# Played lists that are not Readman's: where they were posted and by whom.
PRESET_SOURCE = {"dust-pulvis-corruption": {"type": "discord", "url": DISCORD + "1462570555793473631/1583896447986696192", "author": "MrDustV"}}


# Load-order rank per kind when a list has to be ordered without a tested source (higher = loaded later,
# i.e. nearer the top). Mirrors TIERS: framework on top, tools at the bottom.
KIND_RANK = {"framework": 9, "patch": 8, "campaign": 7, "progression": 6, "submod": 5, "units": 4,
             "reskin": 3, "assets": 2, "translation": 8, "utility": 1, "collection": 0}
INACTIVE = ("superseded", "abandoned")


def preset_entry(mods: dict, external: dict, steam: dict, target: dict) -> dict | None:
    """A preset entry (pack + source) for a catalog target, or None if nothing installable is known."""
    (k, v), = target.items()
    if k == "external":
        e = external.get(v, {})
        sid = e.get("steamId")
        pack = (steam.get(sid, {}).get("packs") or [e.get("name", v)])[0] if sid else e.get("name", v)
        return {"pack": pack, "from": "steam" if sid else "download", **({"steamId": sid} if sid else {}), "target": target}
    entries = preset_entries(mods, external, steam, target)
    return entries[0] if entries else None


def preset_entries(mods: dict, external: dict, steam: dict, target: dict) -> list:
    """Preset entries for a catalog target: one per pack the mod needs (the app loads exactly the packs a template
    names, so a mod with a main and an asset pack needs both). Of a pick-one group the first is the default; a mod made
    only of pick-one packs gets one entry without an exact pack, so the player's choice in the app applies."""
    (k, v), = target.items()
    if k == "external":
        return [preset_entry(mods, external, steam, target)]
    if k != "mod" or v not in mods:
        return []
    m = mods[v]
    sids = [s["id"] for s in m.get("sources", {}).get("steam") or [] if not s.get("removed")]
    if m.get("kind") == "collection" or any(s in steam_collections() for s in sids):
        return []  # a Steam collection is no installable item; its members come in through their own relations
    def entry(p):
        return {"pack": p["file"], "from": p.get("from", "download"), **({"steamId": p["steamId"]} if p.get("steamId") else {}), "target": target}
    needed = [p for p in m.get("packs") or [] if not p.get("optional")]
    plain = [p for p in needed if not p.get("exclusiveGroup")]
    if plain:
        groups, out = set(), [entry(p) for p in plain]
        for p in needed:
            if p.get("exclusiveGroup") and p["exclusiveGroup"] not in groups:
                groups.add(p["exclusiveGroup"])
                out.append(entry(p))
        return out
    if needed and not sids:
        return [{"pack": m["name"], "from": needed[0].get("from", "download"), "target": target}]
    for s in sids:
        packs = steam.get(s, {}).get("packs") or [m["name"]]
        return [{"pack": p, "from": "steam", "steamId": s, "target": target} for p in packs]
    return [{"pack": m["name"], "from": "download", "target": target}]


_collections = None


def steam_collections() -> set:
    """Workshop items that are Steam collections (raw/steam_required.json)."""
    global _collections
    if _collections is None:
        p = CURATOR / "raw" / "steam_required.json"
        _collections = set(load(p).get("collections", [])) if p.exists() else set()
    return _collections


def guide_and_derived_presets(mods: dict, external: dict, presets: list, guides: list, steam: dict, retired: dict | None = None) -> list:
    """
    Presets that need no hand-made list: one per KPW guide, and one per campaign/progression mod whose
    characters no tested list covers (the mod plus everything it requires). They follow the catalog
    automatically, so updating the catalog updates them.
    """
    out = []
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())

    def guide_entries(e: dict) -> list:
        """A guide that names a pack of the mod (e.g. Soil's Kislev units) means that pack, not the mod's default."""
        mod = mods.get((e["target"] or {}).get("mod")) or {}
        tok = norm(re.sub(r"\.pack$", "", e.get("pack") or "", flags=re.I))
        packs = (mod.get("packs") or []) if len(tok) >= 5 else []
        stem = lambda p: norm(re.sub(r"\.pack$", "", p["file"], flags=re.I))
        # The exact pack, else the only one it starts, else the only one that contains it ("Non slaanesh").
        hits = [p for p in packs if stem(p) == tok] or [p for p in packs if stem(p).startswith(tok)]
        if len(hits) != 1:
            hits = [p for p in packs if tok in stem(p)]
        if len(hits) == 1:
            p = hits[0]
            return [{"pack": p["file"], "from": p.get("from", "download"), **({"steamId": p["steamId"]} if p.get("steamId") else {}),
                     "target": e["target"]}]
        return preset_entries(mods, external, steam, e["target"])

    def requires_closure(mid: str) -> list:
        seen, order, queue = {f"mod:{mid}"}, [{"mod": mid}], [mid]
        while queue:
            cur = mods.get(queue.pop(0), {})
            for r in cur.get("relations", []):
                if r["kind"] != "requires" or r.get("condition"):
                    continue
                (k, v), = r["target"].items()
                key = f"{k}:{v}"
                if key in seen or (k == "mod" and mods.get(v, {}).get("status") in INACTIVE):
                    continue
                seen.add(key)
                order.append(r["target"])
                if k == "mod":
                    queue.append(v)
        return order

    for g in guides:
        entries = [e for e in g["entries"] if e.get("target") and not e.get("optional")]
        built = [x for e in entries for x in guide_entries(e) if x]
        if not built:
            continue
        # A guide lists what its author downloads; what those mods strictly need (e.g. MCT for Lazy's framework)
        # comes in too, since the app loads exactly the template's packs.
        have = {json.dumps(x["target"], sort_keys=True) for x in built}
        for e in entries:
            if "mod" not in e["target"]:
                continue
            for dep in requires_closure(e["target"]["mod"])[1:]:
                if json.dumps(dep, sort_keys=True) not in have:
                    have.add(json.dumps(dep, sort_keys=True))
                    built += preset_entries(mods, external, steam, dep) if "mod" in dep else [x for x in [preset_entry(mods, external, steam, dep)] if x]
        character = re.sub(r"[“”’‘]", "'", g["character"])  # Google Docs smart quotes
        slug = re.sub(r"[^a-z0-9]+", "-", character.lower()).strip("-")[:40]
        if g.get("id"):
            # A community setup (work/community-setups.json): written from the community's own channel.
            out.append({"id": g["id"], "name": g["name"], "origin": "guide", "playAs": g.get("playAs") or [character],
                        "phase": "any", "phaseNote": "Built from the community's channel; the catalog's load-order rules order it.",
                        "source": g["source"], "description": g.get("description", ""),
                        **({"theme": g["theme"]} if g.get("theme") else {}),
                        **({"highlights": g["highlights"]} if g.get("highlights") else {}),
                        **({"coverMods": g["coverMods"]} if g.get("coverMods") else {}),
                        # What the community recommends with it and what runs against its point, from its channel.
                        **{k: [{"target": {"mod": x["mod"]}, **({"note": x["note"]} if x.get("note") else {})}
                               for x in g.get(k) or [] if x["mod"] in mods] for k in ("recommends", "avoid") if g.get(k)},
                        "entries": built})
            continue
        out.append({"id": f"kpw-{slug}", "name": f"{character} – KPW's quick list", "origin": "guide",
                    "playAs": [c.strip() for c in re.split(r"[/,]", character) if c.strip()], "phase": "any",
                    "phaseNote": "Order as listed in KPW's guide; check the load order before playing.",
                    "source": {"type": "discord", "url": g["source"]["url"], "author": "KPW"},
                    "description": "KPW's per-character download list from the Discord: the mods the guide names as needed. "
                                   "Use it as a starting point and add options in the profile.",
                    "entries": built})

    covered = {c.lower().split()[0] for p in presets for c in p.get("playAs", [])}
    # The main mod of each tested list (first cover); other campaigns get their own derived preset.
    tested_mains = {p["coverMods"][0] for p in presets if p.get("origin") == "tested" and p.get("coverMods")}
    tested_mains |= {"ll-42028", "ll-27930", "ll-23878", "ll-23966", "ll-23925"}  # main mods of Readman's lists


    for m in sorted(mods.values(), key=lambda m: m["name"].lower()):
        gone = f"derived-{m['id']}" in (retired or {})
        if not gone and (m.get("kind") not in ("campaign", "progression") or m.get("status") in INACTIVE or not m.get("playAs")):
            continue
        # A player's suggestion nobody looked at is no campaign to offer on its word (a spell mod became Miao Ying's smallest size).
        if not gone and (m.get("curation") or {}).get("confidence") == "low" and any("Community suggestion" in q for q in (m.get("curation") or {}).get("openQuestions") or []):
            continue
        chars = [] if gone else [p["character"] for p in m["playAs"] if not re.match(r"(any|all|every\w*)\b", p["character"], re.I)]
        if not gone and (not chars or m["id"] in tested_mains):
            continue
        # Progression mods only when their character has no list yet; every other campaign gets its own preset.
        if m["kind"] == "progression" and all(c.lower().split()[0] in covered for c in chars):
            continue
        targets = requires_closure(m["id"])

        def rank(t):
            (k, v), = t.items()
            return KIND_RANK.get(mods.get(v, {}).get("kind"), 1) if k == "mod" else 1

        built = [x for t in sorted(targets, key=rank, reverse=True) for x in preset_entries(mods, external, steam, t) if x]
        out.append({"id": f"derived-{m['id']}", "name": f"{m['name']}", "origin": "derived",
                    "playAs": chars, "phase": "any", **({"retired": True, "depth": "none", **({"retiredAs": was} if (was := (retired[f"derived-{m['id']}"] or {}).get("playAs")) else {})} if gone else {}),
                    "phaseNote": "Built from the mod's own page: the mod and everything it requires, ordered by type. "
                                 "Not a tested list; check the mod page for extra steps.",
                    "source": {"type": "derived", "url": (m.get("sources", {}).get("loverslab") or {}).get("url")},
                    "description": m.get("summary", ""), "coverMods": [m["id"]], "entries": built})
    return out


def community_presets(presets: list, mods: dict, external: dict, pack_owner: dict, unresolved: list, steam_owner: dict | None = None,
                      ext_to_mod: dict | None = None) -> list:
    """
    Setups players shared from the app (curator/raw/community_setups.json, from fetch_community.py) as templates with
    origin "community", all of them right away: a list with own or unknown packs (the player's own mods, Workshop items
    the catalog does not know) is marked as not reviewed (`community.reviewed: false`) until a maintainer accepts its
    issue (community.json, type "setup"); one a maintainer rejected (closed as not planned) is left out. Entries are
    matched to the catalog again, so a mod id that changed since still finds its mod; a pack nobody knows keeps no target.
    A small collection (`kind`: a few mods that belong together, for no character) gets no character, theme or base; the
    caller keeps those in `collections`, apart from the templates.
    Free text (name, notes, shown name) loses links and markup and is cut short, since nobody reads it before it is shown.
    """
    path = CURATOR / "raw" / "community_setups.json"
    if not path.exists():
        return []
    cpath = CURATOR / "community.json"
    store = load(cpath) if cpath.exists() else {}
    accepted = {c.get("setupId") for c in store.get("accepted", []) if c.get("type") == "setup"}
    rejected = {c.get("setupId") for c in store.get("rejected", []) if c.get("type") == "setup"}
    # A maintainer's correction of a shared setup (community.json "setupEdits"): its shown name and its character,
    # e.g. a list the app's import matched to the wrong character's template, or the mod author who shared it before
    # the app sent their key along ("author": their id), or its real order, when the list came without the places of the
    # packs the catalog did not know ("entries", "own", "ownAt", as the app sends them).
    edits = {e["setupId"]: e for e in store.get("setupEdits", [])}
    by_id = {p["id"]: p for p in presets}
    out = []
    # The same list sent once more by its author (their key), letter for letter: what was corrected in the first holds for it too.
    sent = {}
    for s in load(path):
        if s["id"] in rejected:
            continue
        if s.get("author"):
            same = sent.setdefault((s["author"], s["name"], json.dumps([s.get(k) for k in ("entries", "own", "ownAt")])), s["id"])
            if same != s["id"] and s["id"] not in edits and same in edits:
                edits[s["id"]] = {k: v for k, v in edits[same].items() if k in ("entries", "own", "ownAt")}
        corrected = s["id"] in edits
        s = s | {k: v for k, v in edits.get(s["id"], {}).items() if k in ("name", "playAs", "author", "own", "ownAt", "entries") and v}
        reviewed = not s.get("review") or s["id"] in accepted
        entries = []
        own, top, since = [], 0, []

        def learned(o, at):
            """A pack the app did not know when the list was shared: its entries at `at`, how many there are; 0 = still unknown."""
            sid = (re.fullmatch(r"Workshop item (\d+)", o) or [None, None])[1]
            name = o if sid or o.lower() in pack_owner else copy_origin(o) or o
            t = (steam_owner or {}).get(sid) if sid else pack_owner.get(name.lower()) if name.lower().endswith(".pack") else None
            m = mods.get(t["mod"]) if t and "mod" in t else None
            if not m:
                own.append(o)
                return 0
            name = next((x["file"] for x in m.get("packs", []) if x["file"].lower() == name.lower()), name)
            n = 0
            for pack in [name] if not sid else [x["file"] for x in m.get("packs", []) if not x.get("optional") and not x.get("exclusiveGroup")] or [m["name"]]:
                if not any(x["pack"].lower() == pack.lower() for x in entries):
                    entries.insert(at + n, {"pack": pack, "target": t, **({"from": "steam", "steamId": sid} if sid else {"from": "download"})})
                    n += 1
            if n:
                since.append(t["mod"])
            return n

        # Where each of them stood in the list (`ownAt`: how many of the shared entries are above it; apps before 1.1.5 did
        # not say, and community.json setupEdits can).
        names, places = s.get("own") or [], s.get("ownAt") or []
        waiting = list(zip(names, places)) if len(names) == len(places) else []
        for i, e in enumerate(s.get("entries", [])):
            while waiting and waiting[0][1] <= i:
                learned(waiting.pop(0)[0], len(entries))
            # A placeholder the app knew that became a catalog mod since counts as that mod (its packs, not its name).
            e = e | ({"mod": (ext_to_mod or {})[e["mod"]]} if e.get("mod") in (ext_to_mod or {}) else {})
            t = {"mod": e["mod"]} if e.get("mod") in mods else {"external": e["mod"]} if e.get("mod") in external \
                else pack_owner.get(e["pack"].lower())
            packs = [e["pack"]]
            m = mods.get(t["mod"]) if t and "mod" in t else None
            if m and e["pack"].lower().endswith(".pack") and not any(x["file"].lower() == e["pack"].lower() for x in m.get("packs", [])):
                # A pack the catalog has given to another mod since: the entry is that mod's now.
                now = mods.get((pack_owner.get(e["pack"].lower()) or {}).get("mod"))
                if now and any(x["file"].lower() == e["pack"].lower() for x in now.get("packs", [])):
                    t, m = {"mod": now["id"]}, now
            if m and not any(x["file"].lower() == e["pack"].lower() for x in m.get("packs", [])):
                # App 0.1.0 sent a mod's name for an entry that named no pack: it loads the mod's own packs, and a
                # pick-one choice stays the player's (the mod's name, as in guide templates).
                packs = [x["file"] for x in m.get("packs", []) if not x.get("optional") and not x.get("exclusiveGroup")] or [m["name"]]
            for pack in packs:
                if any(x["pack"].lower() == pack.lower() for x in entries):
                    continue
                # Where the pack comes from: what the list says, else the catalog mod's own pack (a Workshop mod the
                # app matched by its pack name is no download).
                ref = next((x for x in (m or {}).get("packs", []) if x["file"].lower() == pack.lower()), None)
                sid = e.get("steamId") or (ref or {}).get("steamId")
                if not sid and not ref and m and not m.get("sources", {}).get("loverslab") and not m.get("sources", {}).get("nexus"):
                    sid = next((x["id"] for x in m.get("sources", {}).get("steam") or []), None)  # a Workshop-only mod
                if not sid and ref and ref.get("from") == "steam" and not m.get("sources", {}).get("steam"):
                    # An old page whose pack moved to a Workshop item of its own (Lazy's Katarin): the item's mod is what a player can get.
                    if moved := next(((x["id"], q["steamId"]) for x in mods.values() for q in x.get("packs", [])
                                      if q.get("steamId") and q["file"].lower() == pack.lower()), None):
                        t, sid = {"mod": moved[0]}, moved[1]
                src = "steam" if sid or (t and "steamId" in t) or (ref and ref.get("from") == "steam") else "download"
                entries.append({"pack": pack, "from": src, **({"steamId": sid} if sid else {}), **({"target": t} if t else {})})
        # Workshop items and packs the app did not know when the list was shared, which the catalog knows now, become
        # entries where they stood (a list that does not say where: on top, where the app puts what a player adds); the
        # others stay own mods. A pack named like a copy ("x - Kopie.pack", "x (1).pack") counts as the original's mod and
        # loads under its name.
        for o, _ in waiting:
            learned(o, len(entries))
        if len(names) != len(places):
            for o in names:
                top += learned(o, top)
        base = by_id.get(s.get("base") or "") if s.get("kind") != "collection" else None
        notes = shown_text(s.get("notes") or "", 1500)
        # Whom it plays: what the sharer said, else its template (one that was taken back names its character apart), else
        # whom most of its campaigns and progressions are for. A list for nobody would stand on the start page under its own name.
        plays = s.get("playAs") or (base or {}).get("playAs") or (base or {}).get("retiredAs") or []
        if not plays and s.get("kind") != "collection" and not (s.get("theme") or (base or {}).get("theme")):
            count: dict = {}
            for mid in {(e.get("target") or {}).get("mod") for e in entries}:
                if (m := mods.get(mid) or {}).get("kind") in ("campaign", "progression"):
                    for c in {x["character"] for x in m.get("playAs") or [] if not re.match(r"(any|all|every\w*)\b", x["character"], re.I)}:
                        count[c] = count.get(c, 0) + 1
            if not count:
                unresolved.append(f"shared setup {s['id']}: left out, it says for no character or theme who plays it")
                continue
            plays = [max(sorted(count), key=count.get)]
        out.append({
            "id": f"community-{s['id']}", **({"kind": "collection"} if s.get("kind") == "collection" else {}), "name": shared_name(s, base),
            "playAs": plays,
            **({"theme": s.get("theme") or base.get("theme")} if s.get("theme") or (base or {}).get("theme") else {}),
            "phase": "any", "origin": "community",
            "source": {"type": "community", "author": shown_text(s.get("shownAs") or "", 40) or "anonymous", "date": s["at"][:10]},
            **({"description": notes} if notes else {}),
            "entries": entries,
            **({"_learned": since} if since else {}),
            "community": {k: v for k, v in {"base": s.get("base"), "far": s.get("far"), "game": s.get("game"),
                                            "own": own, "reviewed": None if reviewed or not own else False,
                                            "corrected": True if corrected else None,
                                            # Shared from an app holding a mod author's key (the relay checked it):
                                            # authors_layer makes it theirs while the key stands.
                                            "author": s.get("author") if isinstance(s.get("author"), str) else None}.items()
                          if v is not None and v != [] and v != ""},
        })
        if not reviewed and own:
            unresolved.append(f"shared setup {s['id']}: shown, not reviewed yet (packs the catalog does not know)")
    return out


COPY = re.compile(r"^(.+?)(?:\s*-\s*(?:kopie|copy|copie|copia|kopia|kopio|kópia|kopya|cópia)(?:\s*\(\d+\))?|\s*\(\d{1,2}\))\.pack$", re.I)


def old_tables(mods):
    """Packs with a data table in the format from before game 9.0, each started once (raw/old_tables.json): the game stops
    while loading them. Lifted by itself once the mod is newer than the pack that was tried."""
    path = CURATOR / "raw" / "old_tables.json"
    for r in load(path) if path.exists() else []:
        m = mods.get(r["mod"])
        p = next((p for p in (m or {}).get("packs") or [] if p["file"] == r["pack"]), None)
        if not p or (m.get("updated") or "") > r["read"]:
            continue
        others = [q for q in m["packs"] if p.get("exclusiveGroup") and q.get("exclusiveGroup") == p["exclusiveGroup"] and q is not p]
        part = p.get("optional") or others
        why = f"The game stops while loading {p['file'] if part else 'this mod'}: one of its data tables ({r['table']}) still has the format from before game 9.0 (launch test {r['tested']}, game {r['game']}). It needs an update for 9.0."
        if not any((r["table"] in k or p["file"] in k) and "stop" in k.lower() and "game" in k.lower() for k in m.get("knownIssues") or []):
            m["knownIssues"] = [why] + (m.get("knownIssues") or [])
        if not part:
            m.setdefault("stopsGame", why)
            if r.get("repaired"):  # it started once the app had written the table again (app: main/repair.ts)
                m["repair"] = True
            if r.get("recipe"):  # needs a whole tested repair, which only an app that has this recipe can make (app: main/recipe.ts)
                m["recipe"] = r["recipe"]
        elif others:  # the first of a pick-one group is the one the app takes
            m["packs"].remove(p)
            m["packs"].append({**p, "optional": True, "note": "Stops the game since 9.0. " + (p.get("note") or "")})


def pack_texts(mods: dict, unresolved: list) -> None:
    """work/pack-texts.json: what the app says about a mod's files when a player picks them (short names, known trouble, what goes
    with what). By file name, so a file a mod no longer has is named in the report instead of coming back."""
    for mid, t in load(CURATOR / "work" / "pack-texts.json").items():
        m = mods.get(mid)
        if mid.startswith("_") or not m:
            continue
        packs = {p["file"].lower(): p for p in m.get("packs") or []}
        for file, words in (t.get("packs") or {}).items():
            if file.lower() in packs:
                packs[file.lower()].update(words)
            else:
                unresolved.append(f"pack-texts.json: {mid} has no {file} any more")
        if groups := [g for g in t.get("groups") or [] if any(p.get("exclusiveGroup") == g["group"] for p in packs.values())]:
            m["fileGroups"] = groups


def body_conflicts(mods):
    path = CURATOR / "raw" / "body_conflicts.json"
    pairs = {}
    for r in load(path) if path.exists() else []:
        a, b = mods.get(r["a"]), mods.get(r["b"])
        # `holds`: a newer version of the mod that by its own notes changed other units, so the pair stands although the new packs were not read.
        holds = r.get("holds") or {}
        if a and b and (a.get("updated") or "") <= max(r["readA"], holds.get(r["a"], "")) and (b.get("updated") or "") <= max(r["readB"], holds.get(r["b"], "")):
            pairs.setdefault((r["a"], r["b"]), []).append(r)

    def some_only(m, files):  # the mod can be loaded without any of these packs
        packs = m.get("packs") or []
        hit = [p for p in packs if p["file"] in files]
        groups = {p.get("exclusiveGroup") for p in hit}
        return not hit or all(p.get("optional") or any(q.get("exclusiveGroup") in groups - {None} and q["file"] not in files for q in packs) for p in hit)

    for (ia, ib), rs in pairs.items():
        a, b = mods[ia], mods[ib]
        # what a person wrote about the two stands
        if any(r["kind"] in ("incompatible", "supersedes") and r["target"].get("mod") == y["id"] for x, y in ((a, b), (b, a)) for r in x.get("relations") or []):
            continue
        worst = max(rs, key=lambda r: r["count"])
        names = ", ".join(worst["units"][:4]) + (f" and {worst['count'] - 4} more" if worst["count"] > 4 else "")
        if all(r.get("top") for r in rs) and len({r["top"] for r in rs}) == 1:
            top, low = (a, b) if rs[0]["top"] == ia else (b, a)
            lo, lo2 = top.get("loadOrder") or {}, low.get("loadOrder") or {}
            if some_only(top, {r["packA"] if top is a else r["packB"] for r in rs}) or any(t.get("mod") == low["id"] for t in (lo.get("below") or []) + (lo.get("above") or [])) or any(t.get("mod") == top["id"] for t in (lo2.get("above") or []) + (lo2.get("below") or [])):
                continue
            lo = top.setdefault("loadOrder", {})
            lo.setdefault("above", []).append({"mod": low["id"]})
            lo.setdefault("note", f"Above the mods that change the same units: the other way round their bodies and animations do not fit ({names}).")
            continue
        both = [r for r in rs if not r.get("top")]
        if not both:
            continue
        fa, fb = {r["packA"] for r in both}, {r["packB"] for r in both}
        src, dst, files = (b, a, fb) if some_only(b, fb) and not some_only(a, fa) else (a, b, fa)
        note = f"These units look broken, in any load order: {names}. One mod sets their bodies, the other animations made for other bodies (read from the packs)"
        rel = {"kind": "incompatible", "target": {"mod": dst["id"]}, "note": note, "source": {"type": "inferred"}}
        if some_only(src, files):
            for f in sorted(files):
                src.setdefault("relations", []).append({**rel, "whenPack": f, "condition": f"with {f}"})
        else:
            src.setdefault("relations", []).append(rel)


def copy_origin(file):
    """The original name of a pack named like a copy ("x - Kopie.pack", "x (1).pack" → "x.pack"), as the app's copyOrigin; else None."""
    name = file
    while (m := COPY.match(name)):
        name = m[1] + ".pack"
    return None if name == file else name


def shown_text(text: str, limit: int) -> str:
    """Player text shown without review: no links, no markup, single spaces, cut at a word."""
    text = re.sub(r"(?:https?://|www\.)\S+", "", text or "")
    text = re.sub(r"[<>\[\]`*_#|]", "", text)
    text = "\n".join(" ".join(line.split()) for line in text.splitlines()).strip()
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + " …"


def vanilla_presets(presets: list, mods: dict, major: str = "") -> list:
    """Templates for legendary lords played in the game's own campaign (work/vanilla-lords.json): one for every lord the
    catalog has a look for and no campaign mod already makes playable. No mod is needed; the app suggests what fits the
    lord and the lord's faction. They follow the catalog by themselves: a new look makes a lord appear, a new campaign
    template for the lord makes the vanilla one go."""
    path = CURATOR / "work" / "vanilla-lords.json"
    if not path.exists():
        return []
    doc = load(path)
    letters = lambda s: re.sub(r"[^a-z]", "", s.lower())
    generic = {"count", "mother", "queen", "grand", "high", "lord", "sea"}
    firsts = Counter(re.sub(r"^The ", "", l["name"]).split(" ")[0].lower() for l in doc["lords"])

    def aliases(lord: dict) -> set:
        base = re.split(r",| the ", re.sub(r"^The ", "", lord["name"]))[0].strip()
        names = {lord["name"], lord["title"], base}
        first = base.split(" ")[0]
        if len(first) >= 5 and first.lower() not in generic and firsts[first.lower()] == 1:
            names.add(first)
        return {letters(n) for n in names}

    # Characters that already have a template (a campaign, guide or community list): spellings joined as in the app.
    taken = {letters(c) for p in presets for raw in p.get("playAs") or [] for c in re.split(r"\s*[/,]\s*", re.sub(r"\s*\(.*\)$", "", raw)) if c}
    has_template = lambda al: any(a == t or (min(len(a), len(t)) >= 4 and (a.startswith(t) or t.startswith(a))) for a in al for t in taken)
    held_back = lambda m: bool(major) and m.get("changesData") and (m.get("updated") or "9") < major and not ((m.get("confirmed") or "") >= major)
    live = lambda m: m.get("status") not in ("superseded", "abandoned") and not m.get("stopsGame") and not held_back(m)
    known = lambda t: ("mod" in t and t["mod"] in mods) or "mod" not in t

    def advice(r: dict, lord: str) -> dict:
        # A mod that treats a lady the player plays herself differently says so for her ("played" / "playedNote").
        note = r.get("note") or ""
        if lord in (r.get("played") or []) and r.get("playedNote"):
            note = f"{note}; {r['playedNote']}" if note else r["playedNote"]
        return {"target": r["target"], **({"note": note} if note else {})}

    out = []
    for lord in doc["lords"]:
        al = aliases(lord)
        if has_template(al):
            continue
        looks = [m for m in mods.values() if m.get("kind") == "reskin" and live(m) and any(letters(t) in al for t in m.get("tags") or [])]
        if not looks:
            continue
        looks.sort(key=lambda m: (not m.get("images"), m["name"].lower()))
        name, tag = lord["name"], lord["factionTag"]
        # The spellings the catalog's tags use for the lord ("repanse", "elspeth") come along, so the app knows its looks.
        spellings = sorted({t.title() for m in looks for t in m.get("tags") or [] if letters(t) in al and letters(t) != letters(name)})
        dlc = lord["dlc"]
        needs = "in the base game" if dlc.startswith("Base game") else "a free lord" if dlc.startswith("Free") else f"playable with the DLC {dlc}"
        tips = [{"target": r["target"], "text": r["playedTip"].replace("{lord}", name)} for r in doc.get("recommends") or []
                if name in (r.get("played") or []) and r.get("playedTip") and known(r["target"])]
        out.append({
            "id": "vanilla-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"),
            "name": name, "origin": "vanilla", "playAs": [name] + spellings, "phase": "any", "factions": [tag], "dlc": dlc,
            "description": f"{lord['faction']} ({lord['race']}) in the game's own campaign – {needs}. No mod tells a story here, so "
                           f"nothing has to be installed: the app adds what fits – a new look, the army's look, events when you defeat or "
                           f"subjugate female legendary lords, and Community Beastmen's matched animations.",
            "highlights": [f"The game's own {lord['race']} campaign", f"{len(looks)} look{'s' if len(looks) != 1 else ''} for {name} in the catalog"],
            "coverMods": [m["id"] for m in looks[:3]],
            "source": {"type": "wiki", "url": doc["_source"]},
            "entries": [],
            "recommends": [advice(r, name) for r in (doc.get("recommends") or []) + ((doc.get("factionRecommends") or {}).get(tag) or []) if known(r["target"])],
            "avoid": [r for r in (doc.get("factionAvoid") or {}).get(tag) or [] if known(r["target"])],
            # What a recommended mod does to this lord when you play her yourself ("Good to know" in the app).
            **({"tips": tips} if tips else {}),
        })
    return out


# Mod kinds (catalog/schema.ts ModKind): a suggestion with any other kind becomes "units".
KINDS = {"assets", "campaign", "collection", "framework", "patch", "progression", "reskin", "submod", "translation", "units", "utility"}


def community_externals(external: dict, mods: dict) -> dict:
    """Placeholder (external) -> mod id for accepted mod suggestions of a Workshop item an external names."""
    path = CURATOR / "community.json"
    by_steam = {e["steamId"]: e["id"] for e in external.values() if e.get("steamId")}
    out = {}
    for c in (load(path).get("accepted", []) if path.exists() else []):
        if c.get("type") != "new-mod":
            continue
        ids = [s for u in c.get("links") or [] for s in re.findall(r"filedetails/\?(?:[^ ]*&)?id=(\d+)", u)]
        if ids and ids[0] in by_steam and not any(ids[0] == str(x.get("id")) for m in mods.values()
                                                   for x in (m.get("sources") or {}).get("steam") or [] if isinstance(x, dict)):
            out[by_steam[ids[0]]] = f"steam-{ids[0]}"
    return out


PROBLEM_REPORTS = 3  # players' feedback "issues"/"broken" on a mod before it becomes a known issue


def suggestion(c: dict) -> dict:
    """What a player said about a mod they suggested; empty where they said nothing."""
    return {
        "kind": c.get("kind") if c.get("kind") in KINDS else None,
        "summary": shown_text(c.get("description") or "", 1500),
        "playAs": [{"character": x.strip()} for x in shown_text(c.get("characters") or "", 200).split(",") if x.strip()],
        "installNotes": [t] if (t := shown_text(c.get("requirements") or "", 500)) else [],
        # The pack the player's app read from the installed item ("Pack: x.pack"), exact as written.
        "_namedPacks": re.findall(r"^Pack: (.+?\.pack)\s*$", c.get("requirements") or "", re.M),
    }


def link_key(url: str) -> str:
    """The same for every spelling of a mod's address: its Workshop, LoversLab or Nexus number, else the address."""
    for site, number in (("steam", r"filedetails/\?(?:[^ ]*&)?id=(\d+)"), ("ll", r"loverslab\.com/files/file/(\d+)"), ("nx", r"nexusmods\.com/totalwarwarhammer3/mods/(\d+)")):
        if m := re.search(number, url):
            return f"{site}-{m.group(1)}"
    return url.strip().rstrip("/").lower()


def apply_community(mods: dict, steam: dict | None = None) -> None:
    """
    Apply accepted community contributions (curator/community.json, written by apply_contribution.py).
    Rules append relations/load-order constraints, feedback is counted, corrections become visible notes,
    new mods become unverified entries. Nothing here needs a human beyond the maintainer who accepted the issue.
    """
    path = CURATOR / "community.json"
    if not path.exists():
        return
    suggested: dict[str, dict] = {}  # mods this makes from players' suggestions, by their link
    made: list[dict] = []
    problems: dict[str, list] = {}  # players' problem reports per mod, turned into a warning below from 3 on
    authors_path = CURATOR / "authors.json"
    # A Workshop mod an author named in a change of theirs (a conflict, a requirement) that the catalog did not know counts as suggested.
    by_authors = [{"type": "new-mod", "links": [f"https://steamcommunity.com/sharedfiles/filedetails/?id={i}"], "name": f"Workshop item {i}",
                   "url": e.get("url"), "accepted": e.get("date"), "named": True}
                  for i, e in authors_layer.steam_ids(load(authors_path) if authors_path.exists() else {}).items()
                  if str(i) not in steam_collections()]
    for c in load(path).get("accepted", []) + by_authors:
        src = {"type": "community", "url": c.get("url")}
        m = mods.get(c.get("modId") or "")
        if c["type"] == "rule" and m:
            (k, v) = c["other"].split(":", 1)
            target = {k: v}
            if c["kind"] in ("loadAbove", "loadBelow"):
                side = "above" if c["kind"] == "loadAbove" else "below"
                m.setdefault("loadOrder", {}).setdefault(side, []).append(target)
            else:
                m.setdefault("relations", []).append({"kind": c["kind"], "target": target, "note": c.get("note") or None, "source": src})
        elif c["type"] == "feedback" and m:
            rep = m.setdefault("communityReports", {"works": 0, "issues": 0, "broken": 0})
            rep[c.get("verdict", "works")] = rep.get(c.get("verdict", "works"), 0) + 1
            rep["lastReport"] = c.get("accepted")
            if c.get("verdict") in ("issues", "broken"):
                problems.setdefault(c["modId"], []).append(c)
        elif c["type"] == "fix" and m:
            # A fix a player shared for a mod that does not work as published: links (web pages only) and what to do.
            links = [u for u in c.get("links") or [] if re.match(r"https?://", u)]
            if links:
                m.setdefault("fixes", []).append({k: v for k, v in {
                    "id": f"fix-{c.get('issue') or len(m.get('fixes', [])) + 1}", "links": links, "steps": c.get("steps") or "",
                    "far": c.get("far"), "game": c.get("gameVersion"), "date": c.get("accepted")}.items() if v})
        elif c["type"] == "correction" and m:
            m.setdefault("communityNotes", []).append(
                {"text": f"{c.get('field', 'note')}: {c.get('suggestion', '')}", "url": c.get("url"), "date": c.get("accepted")})
        elif c["type"] == "new-mod":
            slug = re.sub(r"[^a-z0-9]+", "-", (c.get("name") or "mod").lower()).strip("-")[:50]
            links = c.get("links") or []
            # Suggested before: this one only fills in what that player left out (its kind, its characters, a description).
            first = suggested.get(link_key(links[0])) if links else None
            if first:
                for k, v in suggestion(c).items():
                    if v and not first.get(k):
                        first[k] = v
                continue
            ll = next((re.search(r"loverslab\.com/files/file/(\d+)", u) for u in links if "loverslab.com/files/file/" in u), None)
            if ll and f"ll-{ll.group(1)}" in mods:
                continue  # already in the catalog (the next crawl fills it in)
            nx = {n for u in links for n in re.findall(r"nexusmods\.com/totalwarwarhammer3/mods/(\d+)", u)}
            if nx and any(f"nx-{n}" in mods for n in nx) or any(str(((m.get("sources") or {}).get("nexus") or {}).get("modId")) in nx for m in mods.values()):
                continue  # its Nexus page belongs to a catalog entry (a Nexus mod, or the Nexus copy of a Workshop mod)
            steam_ids = [s for u in links for s in re.findall(r"filedetails/\?(?:[^ ]*&)?id=(\d+)", u)]
            known_steam = {str(x.get("id")) for m in mods.values() for x in (m.get("sources") or {}).get("steam") or [] if isinstance(x, dict)}
            if any(f"steam-{s}" in mods or s in known_steam for s in steam_ids):
                continue  # a curated entry for the same Workshop item exists
            # A Workshop item gets its usual id, so its title, picture and creator come from the public Workshop data
            # (apply_contribution.py --refresh-steam) and a later curated entry replaces it field by field.
            info = (steam or {}).get(steam_ids[0], {}) if steam_ids else {}
            mid = f"steam-{steam_ids[0]}" if steam_ids else f"community-{slug}"
            if mid in mods:
                continue
            mods[mid] = {
                "id": mid, "name": info.get("title") or shown_text(c.get("name") or "", 120) or slug, "authors": [],
                "tags": [], "packs": [], "relations": [],
                "sources": {"steam": [{"id": s, **({"title": info["title"]} if info.get("title") else {})} for s in steam_ids],
                            "downloads": [{"name": u, "url": u} for u in links if "steamcommunity.com" not in u]},
                "curation": {"lastChecked": c.get("accepted"), "confidence": "low",
                             "openQuestions": [f"Community suggestion, not reviewed in detail: {c.get('url')}"]},
                **suggestion(c),
                **({"_named": True} if c.get("named") else {}),
            }
            if links:
                suggested[link_key(links[0])] = mods[mid]
            made.append(mods[mid])
    for m in made:
        said, named = m["summary"], m.pop("_named", False)
        m.update(kind=m["kind"] or "units", summary=said or ("Named by the author of another mod." if named else "Suggested by the community."),
                 description=(said + "\n\n" if said else "") + ("*Named by the author of another mod; not reviewed yet.*" if named else "*Suggested by a player; not reviewed yet.*"))
    # One player's report is no warning (it may be their setup); from 3 players who report problems since the mod's last
    # update, the mod gets a known issue with what they wrote. An update of the mod starts the count again.
    for mid, reps in problems.items():
        m = mods.get(mid)
        since = (m.get("updated") or "")[:10] if m else ""
        recent = [c for c in reps if not since or (c.get("accepted") or "")[:10] >= since]
        if not m or len(recent) < PROBLEM_REPORTS:
            continue
        games = sorted({c["gameVersion"] for c in recent if c.get("gameVersion")})
        said = [t for t in (shown_text(c.get("comment") or "", 160) for c in recent[-3:]) if t]
        m.setdefault("knownIssues", []).append(
            f"Players report problems ({len(recent)} reports since its last update" + (f", game {', '.join(games)}" if games else "") + ")"
            + (": " + " / ".join(f"\u201c{t}\u201d" for t in said) if said else "."))


# A rule players flagged falls by itself when this many players flagged it and the lists that go against it played well:
# at least AUTO_VOTES "Did it work?" votes on them, AUTO_SHARE of them "it worked". Only rules where it is clear which
# lists go against them (two mods in one list, a mod without what it "needs", a mod that "does not start").
AUTO_FLAGS, AUTO_VOTES, AUTO_SHARE = 5, 5, 0.8
# Players' hints (raw/hints.json): one 5 players reported is hidden until a maintainer accepts it; a game setting hint becomes a
# check before Play when a maintainer accepted it or 5+ players found it helpful (80 %+ of their votes) and nobody reported it.
HINT_HIDE_REPORTS, HINT_AUTO_UP, HINT_AUTO_SHARE = 5, 5, 0.8
# The game settings a hint may name, with their highest level (the app's shared/gamesettings.ts; the relay checks the same).
HINT_SETTINGS = {"gfx_unit_quality": 3, "gfx_unit_size": 3, "gfx_texture_quality": 3}


def shared_name(s: dict, base: dict | None) -> str:
    """A shared setup's shown name. One still called after the file it was imported from ("Imported: default.twmods") is named after its character."""
    name = undouble(shown_text(s["name"], 80))
    who = (s.get("playAs") or (base or {}).get("playAs") or [None])[0]
    return f"{who} (imported list)" if who and name.lower().startswith("imported: ") else name or "Shared setup"


def known_harmless(m: dict, message: str) -> bool:
    """A script error the mod's `harmlessScriptErrors` names (as the app's harmlessNote in shared/health.ts)."""
    script = next(iter(re.findall(r"script[\\/][^\]:]+?\.lua", message, re.I)), "").replace("\\", "/").lower()
    return bool(script) and any(
        x["match"].lower() in message.lower() and (script.startswith(x["script"].lower()[:-1]) if x["script"].endswith("*") else script == x["script"].lower())
        for x in m.get("harmlessScriptErrors") or [])


def undouble(name: str) -> str:
    """A setup made from a community setup in app 0.3.0 and earlier was named "Alarielle – Alarielle – Everything": Play put the
    character before a name that already started with it. The repeated first part goes."""
    parts = name.split(" – ")
    while len(parts) > 2 and parts[0].strip().lower() == parts[1].strip().lower():
        parts.pop(0)
    return " – ".join(parts)


def apply_hints(mods: dict) -> None:
    """Hints players left on catalog mods: shown as not checked until a maintainer accepts (community.json) or rejects them."""
    path = CURATOR / "raw" / "hints.json"
    if not path.exists():
        return
    store = load(CURATOR / "community.json") if (CURATOR / "community.json").exists() else {}
    accepted = {c["hintId"]: c for c in store.get("accepted", []) if c.get("type") == "hint" and c.get("hintId")}
    rejected = {c.get("hintId") for c in store.get("rejected", []) if c.get("type") == "hint"}
    for t in load(path):
        m = mods.get(t.get("mod") or "")
        if not m or t.get("id") in rejected or t.get("kind") not in ("general", "load", "setting", "with"):
            continue
        acc = accepted.get(t["id"])
        # A hint changed after it was accepted counts as not checked again.
        checked = bool(acc) and (not t.get("edited") or t["edited"][:10] <= (acc.get("accepted") or ""))
        up, down, reports = int(t.get("up") or 0), int(t.get("down") or 0), int(t.get("reports") or 0)
        if reports >= HINT_HIDE_REPORTS and not checked:
            continue
        text = shown_text(t.get("text") or "", 1000)
        if not text:
            continue
        s = t.get("setting") if t["kind"] == "setting" else None
        if s and not (s.get("key") in HINT_SETTINGS and isinstance(s.get("min"), int) and 0 <= s["min"] <= HINT_SETTINGS[s["key"]]):
            s = None
        other = t.get("other") if t["kind"] == "with" and t.get("other") in mods else None
        m.setdefault("hints", []).append({k: v for k, v in {
            "id": t["id"], "kind": t["kind"], "text": text, "date": (t.get("at") or "")[:10], "checked": checked or None,
            "up": up, "down": down, "setting": {"key": s["key"], "min": s["min"]} if s else None, "other": other}.items() if v is not None})
        helpful = up >= HINT_AUTO_UP and up >= HINT_AUTO_SHARE * (up + down) and not reports
        if s and (checked or helpful):
            needs = m.setdefault("gameSettings", [])
            if not any(n["key"] == s["key"] and n["min"] >= s["min"] for n in needs):
                needs[:] = [n for n in needs if n["key"] != s["key"]]
                needs.append({k: v for k, v in {"key": s["key"], "min": s["min"], "reason": text, "from": "players", "hint": t["id"],
                                                "url": acc.get("url") if acc else None}.items() if v is not None})
    for m in mods.values():
        if m.get("hints"):
            m["hints"].sort(key=lambda x: (not x.get("checked"), -(x["up"] - x["down"]), x["date"]))


def character_avoid(man: dict, mods: dict, presets: list) -> None:
    """manual.json `characterAvoid`: mods that run against playing a character (the Slaanesh Legion packs make Azazel a
    woman with Dechala's voice) are avoided by every list that plays that character – templates, guides and the setups
    players shared – so no size and no suggestion brings them in; a player can still add one by hand."""
    for character, items in (man.get("characterAvoid") or {}).items():
        if character.startswith("_"):
            continue
        rules = [x for x in items if x["target"].get("mod") in mods]
        # A shorter name counts, as in characterTips ("Miao" for "Miao Ying").
        same = lambda c: c.lower() == character.lower() or character.lower().startswith(c.lower() + " ") or c.lower().startswith(character.lower() + " ")
        for p in presets:
            if not any(same(c) for c in p.get("playAs") or []):
                continue
            have = {(x["target"].get("mod")) for x in p.get("avoid") or []}
            p["avoid"] = (p.get("avoid") or []) + [x for x in rules if x["target"]["mod"] not in have]


def mod_avoid(man: dict, mods: dict, presets: list) -> None:
    """manual.json `modAvoid`: a mod that runs against others (Total Warmaidens III overwrites textures corruption mods
    use). Every list that loads one of `with` avoids it; the app leaves out what needs it too, so no size and no suggestion
    brings it in. A list that has both already – players share what runs for them – keeps it and says so ("Good to know")."""
    for rule in (man.get("modAvoid") or {}).get("rules", []):
        if rule["target"] not in mods:
            continue
        for p in presets:
            has = {(e.get("target") or {}).get("mod") for e in p.get("entries") or []}
            if not has & set(rule["with"]):
                continue
            if rule["target"] in has:
                p["tips"] = (p.get("tips") or []) + [{"target": {"mod": rule["target"]}, "text": rule["tip"]}]
            elif not any(x["target"].get("mod") == rule["target"] for x in p.get("avoid") or []):
                p["avoid"] = (p.get("avoid") or []) + [{"target": {"mod": rule["target"]}, "note": rule["note"]}]


def only_for(mods: dict, presets: list, only: set | None = None) -> None:
    """`Mod.onlyFor`: a play-as overwrite or compat pack (MrDustV's Miao Ying and Pulvis packs) belongs only in a campaign as
    those characters. A list for anyone else that has what it builds on avoids it, so no size and no suggestion of an older
    app brings it in; a list that has it already – players share what runs for them – says so ("Good to know")."""
    def same(a: str, b: str) -> bool:
        a, b = a.lower(), b.lower()
        return a == b or a.startswith(b + " ") or b.startswith(a + " ")
    # `only`: run again for the mods whose mark an author changed (set, changed or taken away): what the first run put on the
    # lists for them is taken off, then made anew. Every other entry stays, so a retired avoid and an author's edit of a list hold.
    if only is not None and not only:
        return
    if only is not None:
        for p in presets:
            tmod = lambda x: (x.get("target") or {}).get("mod")
            avoid = [x for x in p.get("avoid") or [] if not (tmod(x) in only and x.get("note", "").startswith("Only for a campaign as"))]
            tips = [x for x in p.get("tips") or [] if not (tmod(x) in only and " is only for a campaign as " in x.get("text", ""))]
            for k, v in (("avoid", avoid), ("tips", tips)):
                if v:
                    p[k] = v
                else:
                    p.pop(k, None)
    for mid, m in mods.items():
        chars = m.get("onlyFor") or []
        if not chars or (only is not None and mid not in only):
            continue
        needs = {r["target"]["mod"] for r in m.get("relations") or [] if r.get("kind") == "requires" and "mod" in (r.get("target") or {})
                 and not r.get("condition") and not r.get("whenPack")}
        for p in presets:
            played = p.get("playAs") or []
            if not played or any(same(c, x) for c in chars for x in played):
                continue
            has = {(e.get("target") or {}).get("mod") for e in p.get("entries") or []}
            who = " / ".join(chars)
            if mid in has:
                text = f"{m['name']} is only for a campaign as {who}; this list plays {played[0]}. Switch it off unless you start as {who}."
                if not any(x["target"].get("mod") == mid for x in p.get("tips") or []):
                    p["tips"] = (p.get("tips") or []) + [{"target": {"mod": mid}, "text": text}]
            elif has & needs and not any(x["target"].get("mod") == mid for x in p.get("avoid") or []):
                p["avoid"] = (p.get("avoid") or []) + [{"target": {"mod": mid}, "note": f"Only for a campaign as {who}."}]


def story_order(mods: dict, presets: list) -> None:
    """A play-as pack that brings another character's story (`Mod.story`) stands above what it has to win over in every list that plays
    its character, the shared ones included: three Miao Ying lists had it below Azazel's Realm, whose N'Kari script then won."""
    for mid, m in mods.items():
        if not m.get("story"):
            continue
        beats = {t["mod"] for t in (m.get("loadOrder") or {}).get("above") or [] if "mod" in t}
        for p in presets:
            if not any(c.lower() == x.lower() or c.lower().startswith(x.lower() + " ") for c in m.get("onlyFor") or [] for x in p.get("playAs") or []):
                continue
            entries = p.get("entries") or []
            of = lambda e: (e.get("target") or {}).get("mod")
            mine = [e for e in entries if of(e) == mid]
            first = next((n for n, e in enumerate(entries) if of(e) in beats), None)
            if mine and first is not None and any(of(e) == mid for e in entries[first:]):
                rest = [e for e in entries if of(e) != mid]
                at = next(n for n, e in enumerate(rest) if of(e) in beats)
                p["entries"] = rest[:at] + mine + rest[at:]


def pack_moves(man: dict, mods: dict, presets: list) -> None:
    """manual.json `packMoves`: mods that were merged into others after the lists were made (Soil's separate packs and
    their asset pack into one Workshop pack that goes with the TDW one). Every list, the shared ones included, that has
    one of `when` and everything in `needs` loads `into` in its place, `with` too, and none of `drop`."""
    for mv in (man.get("packMoves") or {}).get("moves", []):
        into, extra = mv["into"], mv["with"]
        if into not in mods or extra not in mods:
            continue
        def own(mid: str) -> list:
            return [{"pack": p["file"], "from": p["from"], **({"steamId": p["steamId"]} if p.get("steamId") else {}), "target": {"mod": mid}}
                    for p in mods[mid].get("packs") or [] if not p.get("optional")]
        name = lambda e: next(iter((e.get("target") or {"": ""}).values()))
        for p in presets:
            before = p.get("entries") or []
            ids = [name(e) for e in before]
            if not all(n in ids for n in mv["needs"]) or not any(i in mv["when"] for i in ids):
                continue
            out, placed = [], False
            for e in before:
                if name(e) == into or name(e) in mv["drop"] and name(e) in mv["when"]:
                    out += [] if placed else own(into)
                    placed = True
                elif name(e) == extra:
                    out += own(extra)
                elif name(e) not in mv["drop"]:
                    out.append(e)
            if not placed:
                at = next((n for n, e in enumerate(out) if name(e) == extra), len(out))
                out[at:at] = own(into)
            if not any(name(e) == extra for e in out):
                at = next((n for n, e in enumerate(out) if name(e) in mv["above"]), len(out))
                out[at:at] = own(extra)
            packs = lambda es: [e["pack"] for e in es]
            if packs(out) != packs(before):
                new = [x for x in packs(out) if x not in packs(before)]
                gone = [x for x in packs(before) if x not in packs(out)]
                p["entries"] = out
                if p.get("origin") != "community":
                    p["modernized"] = (p.get("modernized") or []) + [{"from": g, "to": mods[into]["packs"][0]["file"], "note": mv["note"]} for g in gone] \
                        + ([{"from": "added", "to": x, "note": mv["note"]} for x in new] if not gone else [])


def character_tips(man: dict, mods: dict, presets: list) -> None:
    """manual.json `characterTips`: a hint for every list that plays a character and has the target mod (ATB in Miao
    Ying's lists can fire dilemmas for the AI Alarielle faction), as `Preset.tips` – "Good to know" on the character's
    page and, while the profile has the mod, in Play's review. Shared setups get it too, so nobody adds it per list."""
    for character, items in (man.get("characterTips") or {}).items():
        if character.startswith("_"):
            continue
        for p in presets:
            # A list may name the character shorter ("Miao" for "Miao Ying").
            same = lambda c: c.lower() == character.lower() or character.lower().startswith(c.lower() + " ") or c.lower().startswith(character.lower() + " ")
            if not any(same(c) for c in p.get("playAs") or []):
                continue
            has = {(e.get("target") or {}).get("mod") for e in p.get("entries") or []}
            tips = p.get("tips") or []
            for x in items:
                t = x["target"].get("mod")
                # `pack`: only where the list loads that pack of it; `without`: not where it has that mod.
                if x.get("pack") and x["pack"] not in {e.get("pack") for e in p.get("entries") or []} or x.get("without") in has:
                    continue
                if t in mods and t in has and not any(y["target"] == x["target"] and y["text"] == x["text"] for y in tips):
                    tips.append({"target": x["target"], "text": x["text"]})
            if tips:
                p["tips"] = tips


def wiki_spellings(mods: dict, presets: list) -> None:
    """Lords' names as the game writes them (work/vanilla-lords.json, from the Total War wiki): the sources spell them
    "Bel'akor", "Belakor" or "N'kari"; a name in a playable character or a template's name that differs from a lord's only
    in spelling (same letters) takes the game's spelling, so the app shows one name per lord."""
    path = CURATOR / "work" / "vanilla-lords.json"
    if not path.exists():
        return
    letters = lambda s: re.sub(r"[^a-z]", "", s.lower())
    wiki = {}
    for lord in load(path)["lords"]:
        for n in (lord["name"], lord["title"]):
            wiki.setdefault(letters(n), n)
    def fix(text: str) -> str:
        for tok in re.split(r"\s*[/,;]\s*|\s+[–-]\s+", re.sub(r"\s*\([^)]*\)", "", text)):
            tok = tok.strip()
            right = wiki.get(letters(tok)) if tok else None
            if right and right != tok:
                text = re.sub(r"(?<![\w'])" + re.escape(tok) + r"(?![\w'])", right, text)
        return text
    for m in mods.values():
        for pa in m.get("playAs") or []:
            pa["character"] = fix(pa["character"])
    for p in presets:
        p["playAs"] = [fix(c) for c in p["playAs"]]
        p["name"] = fix(p["name"])


def unobtainable(m: dict) -> bool:
    """Nobody can get the mod any more: every Workshop item and the LoversLab page are gone, nothing else offers it
    (the app's src/shared/gone.ts reads the same from the catalog)."""
    s = m.get("sources", {})
    gone_steam = [x.get("removed") or "(removed)" in (x.get("title") or "").lower() for x in s.get("steam") or []]
    if not any(gone_steam) and not (s.get("loverslab") or {}).get("removed"):
        return False  # only what is known to be gone
    if not all(gone_steam):
        return False
    if s.get("loverslab") and not s["loverslab"].get("removed"):
        return False
    if s.get("nexus") or s.get("discord") or s.get("downloads") or any(p.get("url") for p in m.get("packs") or []):
        return False
    return True


def gone_needs(mods: dict) -> None:
    """A mod whose strict requirement nobody can get any more (and no other mod replaces) cannot work: it says so in its
    known issues, rebuilt every time from the sources, so a removed Workshop item needs nobody to mark what depends on it."""
    successor = {r["target"]["mod"]: m["id"] for m in mods.values() for r in m.get("relations", [])
                 if r.get("kind") == "supersedes" and "mod" in r.get("target", {}) and not unobtainable(m)}
    gone = {i for i, m in mods.items() if unobtainable(m) and i not in successor}

    def needs(m: dict, seen: set) -> list:
        out = []
        for r in m.get("relations", []):
            t = r.get("target", {}).get("mod")
            if r.get("kind") != "requires" or r.get("condition") or r.get("whenPack") or not t or t in seen or t not in mods:
                continue
            seen.add(t)
            out += [t] if t in gone else [] if unobtainable(mods[t]) else needs(mods[t], seen)
        return out

    for m in mods.values():
        if m["id"] in gone:
            continue
        for t in needs(m, {m["id"]}):
            name = re.sub(r"\s*\(removed\)$", "", mods[t]["name"], flags=re.I)
            why = "removed from the Steam Workshop" if mods[t].get("sources", {}).get("steam") else "its page was removed"
            m.setdefault("knownIssues", []).append(f"Needs {name}, which nobody can get any more ({why}); it cannot work without it.")


def apply_rule_flags(mods: dict, presets: list) -> dict:
    """
    Rules players flagged as wrong (app: "Flag as wrong"): counts from raw/flags.json (fetch_community.py) and the
    maintainers' decisions from community.json. One flag changes nothing: from 3 players on the app shows the rule as
    disputed. A maintainer's decision changes it; without one, a rule falls by itself once AUTO_FLAGS players flagged it
    and the voted lists that go against it mostly worked (`by: "players"`). Retiring takes the rule out of the catalog for
    everyone, as the last step of the build, so no earlier layer brings it back. Rule ids are the app's (shared/check.ts).
    """
    path = CURATOR / "raw" / "flags.json"
    out = {r: {"flags": n} for r, n in (load(path) if path.exists() else {}).items() if n >= 3}
    cpath = CURATOR / "community.json"
    decisions = [c for c in (load(cpath).get("accepted", []) if cpath.exists() else []) if c.get("type") == "flag"]
    mod_of = lambda key: mods.get(key[4:]) if key.startswith("mod:") else None
    key_of = lambda t: next(f"{k}:{v}" for k, v in t.items())

    def relations(kind: str, a: str, b: str, both: bool) -> list:
        return [(mod_of(x), r) for x, y in (((a, b), (b, a)) if both else ((a, b),))
                for r in (mod_of(x) or {}).get("relations") or [] if r["kind"] == kind and key_of(r["target"]) == y]

    def apply(rule: str, decision: str, answer: str | None) -> None:
        kind, *keys = rule.split("|")
        pair = {"conflict": ("incompatible", True), "requires": ("requires", False), "outdated": ("supersedes", False)}.get(kind)
        if pair and len(keys) == 2:
            # outdated|old|new is written on the newer mod.
            a, b = reversed(keys) if kind == "outdated" else keys
            for m, r in relations(pair[0], a, b, pair[1]):
                if decision == "retire":
                    m["relations"].remove(r)
                elif decision == "change":
                    r["note"] = answer
        if decision != "retire":
            return
        if kind == "load" and len(keys) == 2:
            hi, lo = keys
            for key, side, other in ((hi, "above", lo), (lo, "below", hi)):
                if order_rule := (mod_of(key) or {}).get("loadOrder"):
                    order_rule[side] = [t for t in order_rule.get(side) or [] if key_of(t) != other]
        elif kind == "stops" and (m := mod_of(keys[0])):
            m.pop("stopsGame", None)
            m.pop("repair", None)
        elif kind == "onlyfor" and (m := mod_of(keys[0])):
            # The pack is no longer bound to one campaign: what only_for put on the lists because of it goes too.
            m.pop("onlyFor", None)
            for p in presets:
                p["avoid"] = [x for x in p.get("avoid") or [] if not (key_of(x["target"]) == keys[0] and x.get("note", "").startswith("Only for a campaign as"))]
                p["tips"] = [x for x in p.get("tips") or [] if not (key_of(x["target"]) == keys[0] and " is only for a campaign as " in x.get("text", ""))]
                for k in ("avoid", "tips"):
                    if not p[k]:
                        del p[k]
        elif kind == "looks" and len(keys) == 2 and (m := mod_of(keys[0])):
            m["stageLooks"] = [x for x in m.get("stageLooks") or [] if x["character"] != keys[1]]
        elif kind == "avoid" and len(keys) == 2:
            for p in presets:
                if p["id"] == keys[0] and p.get("avoid"):
                    p["avoid"] = [x for x in p["avoid"] if key_of(x["target"]) != keys[1]]

    for c in decisions:
        out[c["rule"]] = {**out.get(c["rule"], {}), "decision": {"retire": "retired", "keep": "kept", "change": "changed"}[c["decision"]],
                          "date": c.get("accepted")}
        if c.get("answer"):
            out[c["rule"]]["answer"] = c["answer"]
        if str(c.get("by", "")).startswith("author:"):  # decided by the mod's author in the app (relay /author/decide)
            out[c["rule"]]["by"] = "author"
        apply(c["rule"], c["decision"], c.get("answer"))

    decided = {c["rule"] for c in decisions}
    for rule, info in out.items():
        if rule in decided or info.get("flags", 0) < AUTO_FLAGS:
            continue
        kind, *keys = rule.split("|")
        against = {
            "conflict": lambda ks: len(keys) == 2 and keys[0] in ks and keys[1] in ks,
            "requires": lambda ks: len(keys) == 2 and keys[0] in ks and keys[1] not in ks,
            "stops": lambda ks: len(keys) == 1 and keys[0] in ks,
        }.get(kind)
        if not against:
            continue
        lists = [p for p in presets if p.get("votes") and against({key_of(e["target"]) for e in p["entries"] if e.get("target")})]
        up, down = sum(p["votes"]["up"] for p in lists), sum(p["votes"]["down"] for p in lists)
        if up + down >= AUTO_VOTES and up >= AUTO_SHARE * (up + down):
            info.update({"decision": "retired", "by": "players", "date": TODAY, "lists": [p["id"] for p in lists]})
            apply(rule, "retire", None)
    return out


# Support links (Patreon, Ko-fi, …) as they appear on a mod's own pages. They are kept per mod, not per
# author: a page may also credit collaborators with their links.
# Also addresses written without https:// ([url=paypal.me/x], "my Ko-Fi page: ko-fi.com/x").
SUPPORT_RE = re.compile(
    r"(?<![\w.@/-])(?:https?:/+)?(?:www\.)?((?:patreon\.com|ko-fi\.com|subscribestar\.(?:com|adult)|buymeacoffee\.com|paypal\.me|boosty\.to"
    r"|afdian\.(?:net|com)|kreosus\.com|streamelements\.com|paypal\.com/(?:paypalme|donate|webapps/billing/plans))[\w\-./@?=&%+]+|[\w\-]+\.fanbox\.cc)", re.I)
SUPPORT_PLATFORM = [("patreon.com", "Patreon"), ("ko-fi.com", "Ko-fi"), ("subscribestar.", "SubscribeStar"),
                    ("buymeacoffee.com", "Buy Me a Coffee"), ("paypal.", "PayPal"), ("boosty.to", "Boosty"),
                    ("afdian.", "Afdian"), ("fanbox.cc", "pixivFANBOX"), ("kreosus.com", "Kreosus"), ("streamelements.com", "Tip jar")]


def unescape(text: str) -> str:
    """HTML entities, also double-escaped ones (LoversLab names like "Calm&amp;amp;NormalTime")."""
    while (plain := html.unescape(text)) != text:
        text = plain
    return text


def support_links(*texts: str) -> list:
    out = []
    for text in texts:
        for raw in SUPPORT_RE.findall(text or ""):
            path, _, query = raw.partition("?")
            u = path.rstrip("/.)]")
            if "/" not in u and "fanbox" not in u.lower():
                continue
            # What the address means nothing without: a PayPal button, a Patreon member by number.
            if keep := re.search(r"(?:^|&)((?:hosted_button_id|business|plan_id)=[\w\-]+)", query if "paypal.com/" in u.lower() else "", re.I):
                u += "?" + keep[1]
            elif re.search(r"patreon\.com/user$", u, re.I) and (keep := re.search(r"(?:^|&)(u=\d+)", query)):
                u += "?" + keep[1]
            elif re.search(r"patreon\.com/user$|paypal\.com/(?:donate|webapps)", u, re.I):
                continue
            if re.search(r"patreon\.com/(?:posts|join|checkout|bePatron)(?:/|$)|boosty\.to/[^/]+/posts/", u, re.I):
                continue  # a single post or checkout page, not the creator's page
            if "streamelements.com" in u.lower() and not u.lower().endswith("/tip"):
                continue
            u = re.sub(r"patreon\.com/cw?/", "patreon.com/", u, flags=re.I)
            u = re.sub(r"paypal\.com/paypalme/", "paypal.me/", u, flags=re.I)
            u = re.sub(r"/posts$", "", u)
            url = "https://" + u
            if not any(x["url"].lower() == url.lower() for x in out):
                platform = next((p for k, p in SUPPORT_PLATFORM if k in u.lower()), "Support")
                out.append({"platform": platform, "url": url})
    return out


def load(path):
    return json.loads(Path(path).read_text("utf-8"))


def target_key(t: dict) -> tuple:
    (k, v), = t.items()
    return k, v


def merge_entry(base: dict, m: dict) -> dict:
    """A layer entry replaces fields whole; "field+" appends to a list field and "field-" drops the items that
    contain one of the given texts (strings) or point at one of the given targets (relations: mod id)."""
    out = base | {k: v for k, v in m.items() if not k.endswith(("+", "-"))}
    for k, v in m.items():
        if k.endswith("-"):
            f = k[:-1]
            def hit(x):
                if isinstance(x, str):
                    return any(s in x for s in v)
                t = x.get("target") or {}
                return any(s in (t.get("mod"), t.get("external"), t.get("pack"), t.get("steamId"), x.get("file")) for s in v)
            out[f] = [x for x in out.get(f) or [] if not hit(x)]
    for k, v in m.items():
        if k.endswith("+"):
            f = k[:-1]
            out[f] = list(out.get(f) or []) + [x for x in v if x not in (out.get(f) or [])]
    return out


def main():
    # auto-new.json: entries generated by update.py for mods nobody has curated yet (lowest priority:
    # any curated part/followup/manual entry for the same id replaces it field by field).
    parts = [str(p) for p in [CURATOR / "work" / "auto-new.json"] if p.exists()]
    parts += sorted(glob.glob(str(CURATOR / "work" / "part-*.json")))
    # followup-*.json: field overrides from later curation passes (same shape as a part)
    # Later passes win: LL and Steam follow-ups first, then research, then community contributions.
    order = {"followup-ll.json": 0, "followup-steam.json": 1, "followup-research.json": 2, "followup-review.json": 3, "followup-archives.json": 4, "followup-discord.json": 4.5, "followup-setups.json": 4.7, "followup-community.json": 5}
    parts += sorted(glob.glob(str(CURATOR / "work" / "followup-*.json")), key=lambda p: (order.get(Path(p).name, 2), p))
    manual = CURATOR / "manual.json"
    if manual.exists():
        parts.append(str(manual))
    steam = load(CURATOR / "raw" / "steam_items.json")
    twmods_path = CURATOR / "raw" / "discord" / "twmods.json"
    twmods = load(twmods_path) if twmods_path.exists() else {}

    mods, external, notes, dupes, deferred = {}, {}, list(WIKI_NOTES) + DISCORD_NOTES, [], []
    # Which follow-up layer set a field last: manual.json replacing it (silently, as the last layer) goes into the report,
    # so a correction made in a follow-up file is not lost unnoticed.
    field_src, overrides, pending_ops = {}, [], []
    not_mods = set(load(manual).get("notMods", {})) if manual.exists() else set()  # pages that are no mods
    for p in parts:
        d = load(p)
        name = Path(p).name
        if (d.get("_from") or "") > TODAY:
            continue  # entries written for a later day (the file says why)
        for m in d.get("mods", []):
            if m["id"] in not_mods:
                continue
            for f in m:
                if f.startswith("_") or f == "id":
                    continue
                base_f = f.rstrip("+-")
                if name == "manual.json" and not f.endswith(("+", "-")) and (m["id"], base_f) in field_src:
                    src, old = field_src[(m["id"], base_f)]
                    if old != m[f] and base_f not in m.get("_replaces", []):  # "_replaces": checked on purpose
                        overrides.append(f"{m['id']}.{base_f}: manual.json replaces the value from {src}")
                elif name.startswith("followup-") and not f.endswith(("+", "-")):
                    field_src[(m["id"], base_f)] = (name, m[f])
            if m["id"] in mods and not (p.endswith("manual.json") or Path(p).name.startswith("followup-")
                                        or Path(p).name == "auto-new.json"):
                dupes.append(f"{m['id']} in {Path(p).name}")
            m = {k: v for k, v in m.items() if not k.startswith("_")}  # "_fix" etc. are curator notes
            if m["id"] not in mods and "name" not in m:
                # Override for a Steam stub that only comes into existence later in this build.
                deferred.append(m)
                continue
            # Whole-field replacements now; "+"/"-" changes after every layer's replacements (below), so a later
            # layer that replaces a field (manual.json) never swallows a correction a follow-up file appended.
            mods[m["id"]] = merge_entry(mods.get(m["id"], {}), {k: v for k, v in m.items() if not k.endswith(("+", "-"))})
            ops = {k: v for k, v in m.items() if k.endswith(("+", "-"))}
            if ops:
                pending_ops.append((m["id"], ops))
        for e in d.get("external", []):
            external.setdefault(e["id"], e)
        notes += d.get("notes", [])
    for mid, ops in pending_ops:
        if mid in mods:
            mods[mid] = merge_entry(mods[mid], ops)

    # Nexus Mods finds (read by hand on nexusmods.com, raw/nexus/list-*.txt; curated in work/nexus-curation.json).
    # Mods that are mirrors of catalog entries only get their Nexus page added.
    nexus_cur_path = CURATOR / "work" / "nexus-curation.json"
    nexus_cur = load(nexus_cur_path) if nexus_cur_path.exists() else {"same": {}, "mods": {}}

    def count(v: str) -> int:
        v = v.strip().lower().replace(",", "")
        return int(float(v[:-1]) * 1000) if v.endswith("k") else int(float(v)) if v.replace(".", "").isdigit() else 0

    def nexus_date(v: str):
        try:
            return datetime.strptime(v.replace("Sept", "Sep"), "%d %b %Y").date().isoformat()
        except ValueError:
            return None

    def apply_nexus_details(m: dict, det: dict, source: dict):
        """What the mod page itself says (work/nexus-curation.json "details") replaces the list-page guesses."""
        page = {"type": "nexus", "url": source["url"]}
        target = lambda t: t if isinstance(t, dict) else {"mod": t}
        source.update({k: det[k] for k in ("version", "updated") if det.get(k)})
        if det.get("packs"):
            m["packs"] = [{"file": p["file"], "from": "download", **{k: p[k] for k in ("optional", "exclusiveGroup", "note") if k in p}}
                          for p in det["packs"]]
        if "requires" in det:
            m["relations"] = [r for r in m["relations"] if r["kind"] != "requires"]
            m["relations"] += [{"kind": "requires", "target": target(t), "note": det.get("requiresNote") or "Stated on the Nexus page.", "source": page}
                               for t in det["requires"]]
        m["relations"] += [{"kind": "incompatible", "target": target(c["target"]), "note": c["note"], "source": page}
                           for c in det.get("incompatible", [])]
        m["relations"] += [{"kind": "supersedes", "target": target(t), "note": "The author's newer version.", "source": page}
                           for t in det.get("supersedes", [])]
        m["relations"] += [{"kind": "recommends", "target": target(r["target"]), "note": r["note"], "source": page}
                           for r in det.get("recommends", [])]
        if det.get("requiresDlc"):
            m["requiresDlc"] = det["requiresDlc"]
        if det.get("loadOrder"):
            m["loadOrder"] = {"note": det["loadOrder"]}
        for side in ("above", "below"):  # placement rules the curator derived (work/nexus-curation.json)
            if det.get(side):
                m.setdefault("loadOrder", {})[side] = [{"mod": x} for x in det[side]]
        for k in ("knownIssues", "support", "gameSettings"):
            if det.get(k):
                m[k] = det[k]
        if det.get("notes"):
            m["installNotes"] = det["notes"]
        if det.get("status"):
            m["status"] = det["status"]
        m["curation"] = {"lastChecked": "2026-11-01", "confidence": "medium",
                         "openQuestions": det.get("openQuestions", []) + ["Read on the Nexus mod page; not checked in game."]}

    for f in sorted(glob.glob(str(CURATOR / "raw" / "nexus" / "list-*.txt"))):
        for line in open(f, encoding="utf-8"):
            p = [x.strip() for x in line.split(" | ")]
            if len(p) < 10:
                continue
            nid, title, author, adult, uploaded, _updated, endorse, downloads, image, summary = p[:10]
            source = {"modId": nid, "url": f"https://www.nexusmods.com/totalwarwarhammer3/mods/{nid}",
                      "uploaded": nexus_date(uploaded), "endorsements": count(endorse), "downloads": count(downloads),
                      "adult": adult == "A"}
            source = {k: v for k, v in source.items() if v not in (None, "")}
            if (same := nexus_cur["same"].get(nid)) and same in mods:
                mods[same].setdefault("sources", {})["nexus"] = source
                continue
            cur = nexus_cur["mods"].get(nid)
            if not cur:
                continue  # not part of the lewd scene (game-wide tools, translations, savegames)
            kind, tags, play_as, text, needs = cur[:5]
            extra_tags = cur[5:]
            mid = f"nx-{nid}"
            mods.setdefault(mid, {
                "id": mid, "name": title, "authors": [author], "kind": kind,
                "summary": text,
                "tags": [t for t in tags.split(",") if t] + [t for t in extra_tags if t],
                "playAs": [{"character": c} for c in play_as.split(",") if c] or None,
                "images": [{"url": f"https://staticdelivery.nexusmods.com/mods/4717/images/{nid}/{image}",
                            "thumb": f"https://staticdelivery.nexusmods.com/mods/4717/images/thumbnails/{nid}/{image}",
                            "kind": "cover", "source": "nexus"}] if image else [],
                "sources": {"nexus": source},
                "packs": [{"file": f, "from": "download"} for f in nexus_cur.get("packs", {}).get(nid, [])],
                "relations": [{"kind": "requires", "target": {"mod": n}, "note": "Stated on the Nexus page.",
                               "source": {"type": "nexus", "url": source["url"]}} for n in needs],
                "curation": {"lastChecked": "2026-11-01", "confidence": "low",
                             "openQuestions": ["From the Nexus list page only: requirements, pack names and conflicts not checked on the mod page."]},
            })
            if (det := nexus_cur.get("details", {}).get(nid)):
                apply_nexus_details(mods[mid], det, source)
            if not mods[mid]["playAs"]:
                del mods[mid]["playAs"]
            # Characters reskinned here are not playable characters of a campaign: playAs is for campaigns.
            if kind != "campaign":
                chars = [c["character"] for c in mods[mid].pop("playAs", [])]
                mods[mid]["tags"] += [c.lower() for c in chars]

    # Steam collections become mods whose items are requirements.
    for f in glob.glob(str(CURATOR / "raw" / "steam_collection_*.json")):
        c = load(f)["response"]["collectiondetails"][0]
        cid = c["publishedfileid"]
        mods.setdefault(f"steam-{cid}", {
            "id": f"steam-{cid}", "name": steam.get(cid, {}).get("title") or f"Steam collection {cid}",
            "authors": ["LazyIcarus"], "kind": "collection", "tags": [],
            "summary": "Steam collection with the framework, progressions, reskins and tools. Subscribing gets every part.",
            "sources": {"steam": [{"id": cid, "title": steam.get(cid, {}).get("title")}]},
            "packs": [], "relations": [
                {"kind": "requires", "target": {"steamId": ch["publishedfileid"]},
                 "source": {"type": "steam", "url": f"https://steamcommunity.com/sharedfiles/filedetails/?id={cid}"}}
                for ch in c.get("children", [])],
            "curation": {"lastChecked": TODAY, "confidence": "high"},
        })

    # Discord-only mods found by reading the server (discord_mods.json from the curation step).
    dc_path = CURATOR / "work" / "discord-mods.json"
    dc_mods = load(dc_path).get("mods", []) if dc_path.exists() else []
    ll_by_url = {}
    for m in mods.values():
        ll = m.get("sources", {}).get("loverslab")
        if ll:
            ll_by_url[ll["fileId"]] = m["id"]

    def ll_id(url: str):
        m = re.search(r"loverslab\.com/files/file/(\d+)", url or "")
        return m and ll_by_url.get(m.group(1))

    man = load(manual) if manual.exists() else {}
    merge_mods = man.get("mergeMods", {})          # duplicate dc entry -> canonical mod id
    ext_to_mod = man.get("externalToMod", {})      # external placeholder -> real catalog mod
    # A player's mod suggestion for a Workshop item the catalog only knew as a placeholder (a tool the templates name,
    # like Rotate Lords) becomes that item's entry: templates and relations point at the one entry, so the installed
    # item counts for it and the catalog shows it once – nobody has to map it by hand.
    merged_ext = community_externals(external, mods)
    for ext, mid in merged_ext.items():
        ext_to_mod.setdefault(ext, mid)
    ref_aliases = sorted(man.get("refAliases", {}).items(), key=lambda kv: -len(kv[0]))

    dc_pending = []  # (mod id, kind, raw string) resolved after ownership is known
    # Mods that a Discord post calls active: posts about features merged into them ("deprecated") do not demote them.
    active_on_discord = {i for d in dc_mods if d.get("status") == "active"
                         for i in [next((ll_id(u) for u in d.get("loversLab", []) if ll_id(u)), None)] if i}
    for d in dc_mods:
        # Discord posts about mods that already have an LL page enrich that entry instead.
        existing = next((ll_id(u) for u in d.get("loversLab", []) if ll_id(u)), None)
        mid = existing or "dc-" + re.sub(r"[^a-z0-9]+", "-", d["name"].lower()).strip("-")[:60]
        if mid in merge_mods:
            mid = existing = merge_mods[mid]
        m = mods.setdefault(mid, {
            "id": mid, "name": d["name"], "authors": d.get("authors", []), "kind": d.get("kind", "submod"), "tags": [],
            "summary": d.get("notes") or "", "sources": {}, "packs": [], "relations": [],
            "curation": {"lastChecked": TODAY, "confidence": "medium"},
        })
        src = m.setdefault("sources", {})
        src.setdefault("discord", []).extend(
            {"channel": d.get("channel", ""), "messageUrl": u} for u in (d.get("messageUrls") or [None]))
        if d.get("downloads"):
            src.setdefault("downloads", []).extend(
                {"name": x["name"], "url": x.get("messageUrl") or ""} for x in d["downloads"])
            for x in d["downloads"]:
                if x["name"].lower().endswith(".pack") and not any(p["file"] == x["name"] for p in m["packs"]):
                    m["packs"].append({"file": x["name"], "from": "download"})
        for sid in d.get("steamIds", []):
            # A post that links a tool the mod works with (Variant Selector) does not make that tool part of the mod.
            if any(e.get("steamId") == sid for e in external.values()):
                continue
            if not any(s["id"] == sid for s in src.get("steam", [])) and (not existing or mid in merge_mods.values()):
                src.setdefault("steam", []).append({"id": sid, "title": steam.get(sid, {}).get("title")})
        for kind, key in (("requires", "requires"), ("recommends", "recommends"), ("incompatible", "incompatible")):
            for raw in d.get(key, []):
                dc_pending.append((mid, kind, raw))
        if d.get("playAs") and not m.get("playAs"):
            m["playAs"] = [{"character": c} for c in d["playAs"]]
        # A post about a feature that was merged into a mod links that mod's page; when another post calls the mod
        # active, the feature's "deprecated" is not about the mod it lives in now.
        if d.get("status") in ("abandoned", "deprecated", "superseded", "beta", "wip", "stable") and not (
                mid in active_on_discord and d["status"] in ("abandoned", "deprecated", "superseded")):
            m["status"] = "superseded" if d["status"] == "deprecated" else d["status"]
        if d.get("knownIssues"):
            m["knownIssues"] = list(dict.fromkeys((m.get("knownIssues") or []) + d["knownIssues"]))
        if d.get("loadOrder"):
            lo = m.setdefault("loadOrder", {})
            lo["note"] = "; ".join(x for x in (lo.get("note"), "Discord: " + d["loadOrder"]) if x)

    # Pack analyses (analyze_pack.py → raw/packs/<mod>.json): pack names for mods whose pages do not
    # name them, and the packs each pack header declares as needed (resolved to mods further down).
    header_deps = {}
    for f in sorted(glob.glob(str(CURATOR / "raw" / "packs" / "*.json"))):
        a = load(f)
        m = mods.get(a["mod"])
        if not m:
            continue
        if not m.get("packs"):
            # A pack the mod's Workshop items contain comes from Steam; one from a LoversLab analysis is a download.
            src_ = m.get("sources", {})
            on_steam = {p.lower() for s in src_.get("steam") or [] for p in steam.get(s["id"], {}).get("packs") or []}
            m["packs"] = [{"file": name, "from": "steam" if name.lower() in on_steam or (src_.get("steam") and not src_.get("loverslab"))
                           else "download"} for name in a["packs"]]
        # Which LoversLab download holds each pack: perPack keys are "<download without extension>/<path
        # inside>" for archives, or the pack name itself when the download is the .pack.
        if m.get("sources", {}).get("loverslab"):
            for p in m["packs"]:
                homes = sorted({k.split("/", 1)[0] if "/" in k else k.rsplit(".", 1)[0]
                                for k in (a.get("perPack") or {}) if k.rsplit("/", 1)[-1].lower() == p["file"].lower()})
                if len(homes) == 1:
                    p["archive"] = homes[0]
                elif homes:
                    p["note"] = "; ".join(x for x in (p.get("note"), "In several downloads: " + ", ".join(homes)) if x)
        own = {p.lower() for p in a["packs"]}
        # Per pack: a dependency of an optional or pick-one pack (or of a pack the entry does not list) only
        # holds with that pack, so it becomes a condition instead of a requirement of the whole mod.
        deps = {}
        for key, info in (a.get("perPack") or {}).items():
            name = key.rsplit("/", 1)[-1]
            ref = next((p for p in m["packs"] if p["file"].lower() == name.lower()), None)
            cond = None if ref and not ref.get("optional") and not ref.get("exclusiveGroup") else f"only with {name}"
            for d in info.get("dependencies") or []:
                if d.lower() not in own and (d not in deps or cond is None):
                    deps[d] = cond
        for d in a.get("dependencies", []):
            if d.lower() not in own and d not in deps:
                deps[d] = None
        header_deps[m["id"]] = deps
        # "Pack name not given" is answered now; keep the rest of such questions.
        cur = m.get("curation") or {}
        if cur.get("openQuestions"):
            kept = []
            for q in cur["openQuestions"]:
                parts = [c for c in re.split(r";\s*", q) if not (
                    re.search(r"pack (?:file )?names?|pack file", c, re.I)
                    and not re.search(r"framework|translation|variant|steam|load order|dependenc|version|campaign|original", c, re.I))]
                if parts:
                    s = "; ".join(parts)
                    kept.append(s[0].upper() + s[1:])
            cur["openQuestions"] = kept

    # Steam mods whose pages name no pack: the packs their Workshop items really contain (raw/steam_items.json
    # "packs", read from the downloaded Workshop folders).
    for m in mods.values():
        if m.get("packs") or m.get("kind") == "collection":
            continue
        m["packs"] = [{"file": p, "from": "steam", "steamId": s["id"]}
                      for s in m.get("sources", {}).get("steam") or [] for p in steam.get(s["id"], {}).get("packs") or []]

    # Who owns which Steam id / pack.
    steam_owner, pack_owner = {}, {}
    for e in external.values():
        if e.get("steamId"):
            steam_owner.setdefault(e["steamId"], {"mod": ext_to_mod[e["id"]]} if e["id"] in ext_to_mod else {"external": e["id"]})
    for m in mods.values():
        for s in m.get("sources", {}).get("steam", []) or []:
            if m.get("kind") != "collection":
                steam_owner.setdefault(s["id"], {"mod": m["id"]})
            if not s.get("title") and steam.get(s["id"], {}).get("title"):
                s["title"] = steam[s["id"]]["title"]
        for p in m.get("packs", []) or []:
            pack_owner.setdefault(p["file"].lower(), {"mod": m["id"]})
            if p.get("steamId"):
                steam_owner.setdefault(p["steamId"], {"mod": m["id"]})
    aliases = load(manual).get("packAliases", {}) if manual.exists() else {}
    for pack, a in aliases.items():
        t = a["target"]
        if "external" in t and t["external"] in ext_to_mod:
            t = {"mod": ext_to_mod[t["external"]]}
        pack_owner.setdefault(pack.lower(), steam_owner.get(t["steamId"], t) if "steamId" in t else t)
    pack_to_steam = {}
    for sid, info in steam.items():
        for p in info.get("packs", []) or ([info["filename"].rsplit("/", 1)[-1]] if info.get("filename") else []):
            pack_to_steam.setdefault(p.lower(), sid)

    stubs = {}

    def stub_for(sid: str) -> dict:
        """Create (once) a placeholder mod for a Steam item nobody curated yet."""
        if sid in steam_owner:
            return steam_owner[sid]
        info = steam.get(sid, {})
        mid = f"steam-{sid}"
        stubs[sid] = mods[mid] = {
            "id": mid, "name": info.get("title") or f"Steam mod {sid} (unlisted)", "authors": [],
            "kind": "units", "tags": info.get("tags") or [], "summary": "",
            "sources": {"steam": [{"id": sid, "title": info.get("title"), "unlisted": not info.get("public")}]},
            "packs": [{"file": p, "from": "steam", "steamId": sid} for p in info.get("packs", [])],
            "relations": [],
            "curation": {"lastChecked": TODAY, "confidence": "low",
                         "openQuestions": ["Known only from references; kind, dependencies and purpose unchecked."]},
        }
        steam_owner[sid] = {"mod": mid}
        return steam_owner[sid]

    unresolved, self_refs = [], []
    apply_community(mods, steam)
    for mid, fix in ((load(manual) if manual.exists() else {}).get("suggestionFixes") or {}).items():
        if mid in mods:
            mods[mid].update(fix)
    # A mod players suggested is known from here on too: a shared list that names it by its Workshop item or pack has it.
    for m in mods.values():
        for sid in [s["id"] for s in m.get("sources", {}).get("steam") or [] if m.get("kind") != "collection"]:
            steam_owner.setdefault(sid, {"mod": m["id"]})
        for x in m.get("packs") or []:
            pack_owner.setdefault(x["file"].lower(), {"mod": m["id"]})
    apply_hints(mods)
    for ext, mid in merged_ext.items():
        if mid in mods and ext in external:
            e, m = external[ext], mods[mid]
            m["authors"] = m.get("authors") or e.get("authors") or []
            m["authorPages"] = m.get("authorPages") or e.get("authorPages") or []
            if "general" not in m.get("tags", []):
                m["tags"] = [*m.get("tags", []), "general"]  # templates name it as a tool next to the lewd mods
    # Suggested mods get the packs their Workshop items contain (the step above ran before they existed), else the
    # pack the player's app named ("Pack: x.pack").
    for m in mods.values():
        named = m.pop("_namedPacks", None) or []
        if m.get("packs") or m.get("kind") == "collection" or not str((m.get("curation", {}).get("openQuestions") or [""])[0]).startswith("Community suggestion"):
            continue
        m["packs"] = [{"file": p, "from": "steam", "steamId": s["id"]}
                      for s in m.get("sources", {}).get("steam") or [] for p in steam.get(s["id"], {}).get("packs") or []]
        if not m["packs"] and named and len(m.get("sources", {}).get("steam") or []) == 1:
            m["packs"] = [{"file": named[0], "from": "steam", "steamId": m["sources"]["steam"][0]["id"]}]

    for m in deferred:
        if m["id"] in mods:
            # A Discord-only entry (dc-…) exists only from the Discord step on.
            mods[m["id"]] = merge_entry(mods[m["id"]], m)
        elif m["id"].startswith("steam-"):
            stub_for(m["id"].removeprefix("steam-"))
            mods[m["id"]] = merge_entry(mods[m["id"]], m)
        else:
            unresolved.append(f"override for unknown mod {m['id']} ignored")

    def parse_ref(raw: str):
        """Turn a free-text reference from Discord notes into a ModTarget (or None)."""
        raw = raw.strip()
        if m := re.search(r"filedetails/\?(?:[^ ]*&)?id=(\d+)", raw) or re.search(r"\b(\d{9,11})\b", raw):
            return {"steamId": m.group(1)}
        if lid := ll_id(raw):
            return {"mod": lid}
        if (m := re.search(r"\bLL\s*(\d{4,6})\b", raw)) and m.group(1) in ll_by_url:
            return {"mod": ll_by_url[m.group(1)]}
        low = raw.lower()
        for alias, target in ref_aliases:
            if re.search(r"(?<![a-z])" + re.escape(alias) + r"(?![a-z])", low):
                return dict(target)
        if m := re.search(r"([\w@!.\-]+\.pack)\b", raw):
            return {"pack": m.group(1)}
        hits = [x["id"] for x in mods.values() if len(low) >= 5 and (low in x["name"].lower() or x["name"].lower() in low)]
        hits += [e["id"] for e in external.values() if len(low) >= 5 and low in e["name"].lower()]
        if len(hits) == 1:
            return {"external": hits[0]} if hits[0].startswith("ext-") else {"mod": hits[0]}
        return None

    for mid, kind, raw in dc_pending:
        # {"ref": "...", "condition": "..."}: a requirement that only holds in a case (e.g. one campaign);
        # {"ref": "...", "pack": "x.pack"}: it needs exactly that pack of a mod with versions (Relation.pack).
        cond = raw.get("condition") if isinstance(raw, dict) else None
        need_pack = raw.get("pack") if isinstance(raw, dict) else None
        # {"files": [...], "wholeFor": [...], "wholeWith": [...]}: all it needs of the target is these files (Relation.files).
        only_files = {k: raw[k] for k in ("files", "wholeFor", "wholeWith") if raw.get(k)} if isinstance(raw, dict) else {}
        raw = raw["ref"] if isinstance(raw, dict) else raw
        t = parse_ref(raw)
        if t == {"mod": mid}:  # "Do not combine ATB and X" names the mod itself: it is a rule, not a link
            t = None
        if t is None:
            # Not a mod but a rule ("no custom load order", "delete old LL packs"): keep it visible.
            label = {"requires": "Requires", "recommends": "Recommended", "incompatible": "Avoid"}[kind]
            notes_ = mods[mid].setdefault("installNotes", [])
            if f"{label}: {raw}" not in notes_:
                notes_.append(f"{label}: {raw}")
            unresolved.append(f"{mid} {kind}: Freitext '{raw}' (als installNote übernommen)")
            continue
        mods[mid]["relations"].append({"kind": kind, "target": t, "note": raw, **({"condition": cond} if cond else {}),
                                       **({"pack": need_pack} if need_pack else {}), **only_files, "source": {"type": "discord"}})

    kpw_path = CURATOR / "work" / "kpw.json"
    kpw = load(kpw_path) if kpw_path.exists() else {"docs": [], "steamNames": {}}
    for sid, name in kpw.get("steamNames", {}).items():
        if not steam.get(sid, {}).get("title"):
            steam.setdefault(sid, {"public": False})["title"] = name

    def resolve(owner_id: str, t: dict, where: str) -> dict:
        k, v = target_key(t)
        if k == "pack":
            if v.lower() in pack_owner:
                return pack_owner[v.lower()]
            if v.lower() in pack_to_steam:
                return stub_for(pack_to_steam[v.lower()])
            unresolved.append(f"{owner_id} {where}: nur Pack-Name {v}")
        elif k == "steamId":
            return stub_for(v)
        elif k == "external" and v in ext_to_mod:
            return {"mod": ext_to_mod[v]}
        elif k == "mod" and v not in mods:
            unresolved.append(f"{owner_id} {where}: unbekannter Mod {v}")
        elif k == "external" and v not in external:
            unresolved.append(f"{owner_id} {where}: unbekannter externer Mod {v}")
        return t

    for mid, deps in header_deps.items():
        for dep, cond in deps.items():
            mods[mid]["relations"].append({"kind": "requires", "target": {"pack": dep},
                                           "note": f"Named as a dependency in the mod's pack ({dep})",
                                           **({"condition": cond} if cond else {}),
                                           "source": {"type": "inferred"}, "_header": True})

    # Required items the Workshop pages list (raw/steam_required.json, Steam Web API): the author's own declaration.
    # A collection's children are its members; a translation lists the mods it translates (it extends them).
    req_path = CURATOR / "raw" / "steam_required.json"
    req_data = load(req_path) if req_path.exists() else {}
    steam_req, collections = req_data.get("items", {}), set(req_data.get("collections", []))
    only_recommended = req_data.get("recommendationsOnly", {})

    mod_of_item = {str(src["id"]): x for x in mods.values() for src in x.get("sources", {}).get("steam") or []}

    def add_steam_required(m: dict) -> None:
        if m.get("kind") == "collection":
            return
        own = {s["id"] for s in m.get("sources", {}).get("steam") or []}
        for s in m.get("sources", {}).get("steam") or []:
            if s.get("removed") or s["id"] in collections:
                continue
            for child in (steam_req.get(s["id"]) or {}).get("required", []):
                # A listed item the Steam Web API cannot show (15: private, 9: deleted) cannot be subscribed by anyone:
                # as a requirement it would keep every list waiting; the page's listing becomes a known issue instead.
                if (steam_req.get(child) or {}).get("result") in (9, 15):
                    issue = (f"The Workshop page lists a required item ({child}) that is not public; nobody can subscribe to it, so the app does not wait for it.")
                    if issue not in (m.get("knownIssues") or []):
                        m["knownIssues"] = [*(m.get("knownIssues") or []), issue]
                    continue
                if child not in own:
                    # A mod whose page lists its own translation as required (the author links it there): players of other
                    # languages do not need it, so it is a recommendation, not a requirement.
                    translated_by = mod_of_item.get(child)
                    if m.get("kind") != "translation" and translated_by and translated_by.get("kind") == "translation":
                        m["relations"].append({"kind": "recommends", "target": {"steamId": child},
                                               "note": "Its translation, listed as a required item on the Workshop page; only needed for that language",
                                               "source": {"type": "steam"}, "_steamreq": True})
                        continue
                    if m.get("kind") == "translation":
                        kind, note = "extends", "Translated mod (listed as a required item on the Workshop page)"
                    elif s["id"] in only_recommended:
                        kind, note = "recommends", "Listed on the Workshop page, which says its required items are only recommendations"
                    else:
                        kind, note = "requires", "Listed as a required item on the Workshop page"
                    m["relations"].append({"kind": kind, "target": {"steamId": child}, "note": note,
                                           "source": {"type": "steam"}, "_steamreq": True})

    def finish_relations(m: dict) -> None:
        for r in m.get("relations", []):
            r["target"] = resolve(m["id"], r["target"], r["kind"])
        # Generated relations add nothing when a curated one already names the same mod (the curated one may
        # deliberately say otherwise, e.g. "optional" for a listed item the page says is no longer needed);
        # a pack-header dependency also gives way to a Workshop requirement.
        key = lambda r: json.dumps(r["target"], sort_keys=True)
        curated = {key(r) for r in m.get("relations", []) if not r.get("_header") and not r.get("_steamreq")}
        listed = {key(r) for r in m.get("relations", []) if r.get("_steamreq")}
        kept, seen_gen = [], set()
        for r in m.get("relations", []):
            if r.get("_steamreq") or r.get("_header"):
                k = key(r)
                if k in curated or (r.get("_header") and k in listed) or (k, r.get("condition")) in seen_gen:
                    continue
                seen_gen.add((k, r.get("condition")))
            kept.append(r)
        m["relations"] = kept
        for r in m["relations"]:
            r.pop("_header", None)
            r.pop("_steamreq", None)
            if r["target"] == {"mod": m["id"]} and r.get("source", {}).get("type") != "discord":
                self_refs.append(m["id"])
        # A relation to one of the mod's own packs/items (e.g. ATB "requires" its asset pack) is no relation; the same
        # relation from two sources is listed once (the first, which keeps its note).
        same, unique = set(), []
        for r in m.get("relations", []):
            k = (r["kind"], json.dumps(r["target"], sort_keys=True), r.get("condition"))
            if r["target"] != {"mod": m["id"]} and k not in same:
                same.add(k)
                unique.append(r)
        m["relations"] = unique
        lo = m.get("loadOrder") or {}
        for side in ("above", "below"):
            if lo.get(side):
                lo[side] = [resolve(m["id"], t, "loadOrder." + side) for t in lo[side]]

    # Resolving creates Steam stubs for referenced items; those get their own required items too (which may
    # create further stubs), until no new mod appears.
    finished = set()
    while todo := [m for m in list(mods.values()) if m["id"] not in finished]:
        for m in todo:
            add_steam_required(m)
            finish_relations(m)
            finished.add(m["id"])

    # A requirement of an outdated mod that another mod supersedes (a fixed re-upload, e.g. Nymeria 9.0.3) means the
    # successor: the old one is what breaks. Unless the successor is the requiring mod itself. ("Supersedes" alone is
    # not enough: a mod can include another one's look while that one stays a mod of its own.)
    successor = {r["target"]["mod"]: m["id"] for m in mods.values() for r in m.get("relations", [])
                 if r["kind"] == "supersedes" and "mod" in r["target"] and mods.get(r["target"]["mod"], {}).get("status") in INACTIVE}
    for m in mods.values():
        # A Steam collection only bundles items; pages that link one name its members one by one as well.
        def collection(mid):
            t = mods.get(mid) or {}
            return t.get("kind") == "collection" or any(s["id"] in steam_collections() for s in t.get("sources", {}).get("steam") or [])
        m["relations"] = [r for r in m.get("relations", []) if not collection(r["target"].get("mod"))]
        for r in m["relations"]:
            old = r["target"].get("mod")
            if r["kind"] == "requires" and old in successor and successor[old] != m["id"]:
                r["target"] = {"mod": successor[old]}
                r["note"] = (r.get("note") or "") + f" – now its update {mods[successor[old]]['name']}"

    # manual.json presetReplacements: packs of the tested lists that have a newer version since the list was
    # made (moved to Steam, merged packs, fixes) or must not be used any more ({"remove": true}). Matched by
    # pack name; every change is recorded in the preset's "modernized" list so the app can show it.
    replacements = {k.lower(): v for k, v in man.get("presetReplacements", {}).items() if not k.startswith("_")}

    def replacement_entry(rep: dict) -> dict:
        pe = {"pack": rep["pack"], "from": rep.get("from") or ("steam" if rep.get("steamId") else "download")}
        if rep.get("steamId"):
            pe["steamId"] = rep["steamId"]
        t = rep.get("target") or ({"steamId": rep["steamId"]} if rep.get("steamId") else {"pack": rep["pack"]})
        pe["target"] = resolve("presetReplacements", dict(t), rep["pack"])
        return pe

    def entry_key(pe: dict) -> tuple:
        return pe["pack"].lower(), pe.get("steamId"), pe["from"], json.dumps(pe.get("target"), sort_keys=True)

    presets = []
    for stem, entries in twmods.items():
        pid, name, play_as, phase, note = PRESETS.get(stem, (stem.lower(), stem, [], "any", None))
        out, modernized = [], []
        for e in entries:
            pe = {"pack": e["pack"], "from": "steam" if e["source"] == "steam" else "download"}
            if e.get("steamId"):
                pe["steamId"] = e["steamId"]
            rep = replacements.get(e["pack"].lower())
            if rep and rep.get("remove"):
                modernized.append({"from": e["pack"], "to": "removed", "note": rep.get("note")})
                continue
            if e.get("steamId"):
                pe["target"] = stub_for(e["steamId"])
            elif e["pack"].lower() in pack_owner:
                pe["target"] = pack_owner[e["pack"].lower()]
            elif not rep:
                unresolved.append(f"preset {pid}: lokales Pack {e['pack']} gehört zu keinem Katalog-Mod")
            if rep:
                new = replacement_entry(rep)
                if entry_key(new) != entry_key(pe):  # same file from a new source (Steam, Discord fix) counts as a change
                    modernized.append({"from": e["pack"], "to": new["pack"], "note": rep.get("note")})
                    pe = new
            # Merged packs replace several old ones: keep the first position only.
            if any(x["pack"].lower() == pe["pack"].lower() for x in out):
                continue
            out.append(pe)
        presets.append({"id": pid, "name": name, "origin": "tested", "playAs": play_as, "phase": phase, "phaseNote": note,
                        "source": PRESET_SOURCE.get(pid) or {"type": "discord", "url": MODLIST_CHANNEL, "file": stem + ".twmods",
                                                             "author": "Readman / Kerberos"},
                        "entries": out})
        if modernized:
            presets[-1]["modernized"] = [{k: v for k, v in x.items() if v} for x in modernized]

    guides = []
    for doc in kpw.get("docs", []):
        entries = []
        for e in sorted(doc.get("entries", []), key=lambda e: e.get("order", 0)):
            t = None
            if e.get("steamId"):
                t = stub_for(e["steamId"])
            elif e.get("loversLabId") and e["loversLabId"] in ll_by_url:
                t = {"mod": ll_by_url[e["loversLabId"]]}
            elif e.get("pack") and len(e["pack"]) > 3:
                # Guides name packs by prefix ("Seu_Miaoying" for seu_miaoying_submod_extension.pack).
                # The shortest pack with that prefix is the mod itself, not a translation or patch of it
                # ("seu_miaoying_submod_extension_v0.7.0_cn0930.pack" is a Chinese text pack for it).
                prefix = e["pack"].lower().removesuffix(".pack")
                t = pack_owner.get(prefix + ".pack") or next(
                    (o for p, o in sorted(pack_owner.items(), key=lambda x: len(x[0]))
                     if p.lstrip("!@").startswith(prefix.lstrip("!@"))), None)
            entry = {"name": e["name"], "optional": bool(e.get("optional"))}
            if t:
                entry["target"] = t
            if e.get("pack"):
                entry["pack"] = e["pack"]
            if e.get("otherUrl"):
                entry["url"] = e["otherUrl"]
            if e.get("note"):
                entry["note"] = e["note"]
            entries.append(entry)
        guides.append({"character": doc["character"], "campaigns": doc.get("campaigns") or [],
                       "dlc": doc.get("dlc", []), "notes": doc.get("generalNotes", []), "entries": entries,
                       "source": {"type": "discord", "url": doc.get("url", ""), "author": "KPW"}})

    # Setups the curators wrote from a community's own channel (Beastmen, Greenskins, ...): like a guide, the mods it
    # names plus what they strictly need, ordered by the catalog's rules; "pack" picks one pack of a mod.
    cs_path = CURATOR / "work" / "community-setups.json"
    for s in (load(cs_path).get("setups", []) if cs_path.exists() else []):
        guides.append({"id": s["id"], "name": s["name"], "character": (s.get("playAs") or [s["name"]])[0], "playAs": s.get("playAs"),
                       "theme": s.get("theme"), "description": s.get("description"), "highlights": s.get("highlights"),
                       "coverMods": s.get("coverMods"),
                       "source": {"type": "discord", "url": s["source"], **({"author": s["author"]} if s.get("author") else {})},
                       "recommends": s.get("recommends"), "avoid": s.get("avoid"),
                       "entries": [{"name": e.get("note") or e["mod"], "target": {"mod": e["mod"]}, **({"pack": e["pack"]} if e.get("pack") else {}),
                                    "optional": False} for e in s["entries"] if e["mod"] in mods]})
    presets += guide_and_derived_presets(mods, external, presets, guides, steam, man.get("retiredTemplates"))

    # The same replacements for guide and derived templates. An entry that names its mod instead of a pack (a mod made
    # of pick-one packs) is replaced when the mod's first needed pack has a replacement. manual.json "noTemplate":
    # mods that get no derived template (e.g. they stop the game at launch).
    no_template = {k for k in man.get("noTemplate", {}) if not k.startswith("_")}
    # A mod that stops the game at launch says so, and the app does not suggest it (or what would pull it in).
    for mid, why in man.get("noTemplate", {}).items():
        if mid in mods and "stops the game" in why.lower():
            mods[mid]["stopsGame"] = why
            if why not in (mods[mid].get("knownIssues") or []):
                mods[mid]["knownIssues"] = [why] + (mods[mid].get("knownIssues") or [])
    presets[:] = [p for p in presets if not (p.get("origin") == "derived" and set(p.get("coverMods") or []) & no_template)]
    for p in presets:
        if p.get("origin") not in ("guide", "derived"):
            continue
        out, modernized = [], []
        for pe in p["entries"]:
            key = pe["pack"].lower()
            if key not in replacements:
                mod = mods.get((pe.get("target") or {}).get("mod")) or {}
                needed = [x["file"] for x in mod.get("packs") or [] if not x.get("optional")]
                if not key.endswith(".pack") and needed and needed[0].lower() in replacements:
                    key = needed[0].lower()
            rep = replacements.get(key)
            if rep and rep.get("remove"):
                modernized.append({"from": pe["pack"], "to": "removed", "note": rep.get("note")})
                continue
            if rep:
                new = replacement_entry(rep)
                if entry_key(new) != entry_key(pe):
                    modernized.append({"from": pe["pack"], "to": new["pack"], "note": rep.get("note")})
                    pe = new
            if not any(x["pack"].lower() == pe["pack"].lower() for x in out):
                out.append(pe)
        p["entries"] = out
        if modernized:
            p["modernized"] = (p.get("modernized") or []) + [{k: v for k, v in x.items() if v} for x in modernized]

    # A guide lists mods and a derived template orders them by type; neither is a tested load order, so the
    # catalog's load-order rules apply (first = highest priority). Tested lists keep the order they were played with.
    def rule_order(entries: list) -> list:
        """Stable topological order: every "above"/"below" rule between two entries holds, otherwise the old order."""
        tkey = lambda t: json.dumps(t, sort_keys=True)
        # A guide may list the same pack in several sections; the app keeps only the first, so does the order.
        seen_entries = set()
        entries = [e for e in entries if not ((tkey(e["target"]), e.get("pack")) in seen_entries
                                              or seen_entries.add((tkey(e["target"]), e.get("pack"))))]
        keys = [tkey(e["target"]) for e in entries]
        after = {i: set() for i in range(len(entries))}  # i -> entries that must come after i
        for i, e in enumerate(entries):
            lo = (mods.get(e["target"].get("mod")) or {}).get("loadOrder") or {}
            for t in lo.get("above") or []:
                after[i] |= {j for j, k in enumerate(keys) if k == tkey(t) and j != i}
            for t in lo.get("below") or []:
                for j, k in enumerate(keys):
                    if k == tkey(t) and j != i:
                        after[j].add(i)
        indeg = {i: 0 for i in after}
        for i in after:
            for j in after[i]:
                indeg[j] += 1
        ready = [i for i in after if indeg[i] == 0]
        heapq.heapify(ready)
        out = []
        while ready:
            i = heapq.heappop(ready)
            out.append(i)
            for j in after[i]:
                indeg[j] -= 1
                if indeg[j] == 0:
                    heapq.heappush(ready, j)
        out += [i for i in range(len(entries)) if i not in out]  # rules that contradict each other: keep old order
        return [entries[i] for i in out]

    for p in presets:
        if p.get("origin") in ("guide", "derived"):
            p["entries"] = rule_order(p["entries"])

    # Mechanical facts always come fresh from the latest crawl, never from curation: LL version/date,
    # Steam update time. This keeps the catalog current without any manual or AI step.
    ll_index = load(CURATOR / "raw" / "ll" / "_index.json")
    steam_gone = load(CURATOR / "raw" / "steam_hidden.json") if (CURATOR / "raw" / "steam_hidden.json").exists() else {}
    for m in mods.values():
        ll = m.get("sources", {}).get("loverslab")
        if ll and ll["fileId"] in ll_index:
            ll["version"] = ll_index[ll["fileId"]].get("version") or ll.get("version")
            ll["updated"] = ll_index[ll["fileId"]].get("updated") or ll.get("updated")
            raw_ll = CURATOR / "raw" / "ll" / f"{ll['fileId']}.json"
            downloads = str((load(raw_ll) if raw_ll.exists() else {}).get("downloads") or "").replace(",", "")
            if downloads.isdigit():
                ll["downloads"] = int(downloads)
        elif ll and ll_index and m.get("status") not in ("superseded", "abandoned"):
            m["status"] = "abandoned"  # the LL page is gone
            ll["removed"] = True
            m.setdefault("knownIssues", []).append("The LoversLab page was removed.")
        for s in m.get("sources", {}).get("steam") or []:
            info = steam.get(s["id"], {})
            # Gone from the Workshop (the public API knows nothing and even the logged-in page fails): the app
            # must not try to subscribe, it uses the mod's other source.
            # The weekly refresh also checks the item's page when the API stops showing it: an item seen gone in two runs
            # in a row is removed (or made private), so nobody can subscribe to it any more.
            if not info.get("public") and ("removed" in ((steam_gone.get(s["id"]) or {}).get("error") or "") or info.get("goneRuns", 0) >= 2):
                s["removed"] = True
            if info.get("updated"):
                s["updated"] = datetime.fromtimestamp(info["updated"], timezone.utc).date().isoformat()
            if info.get("subscriptions") is not None:
                s["subscribers"] = info["subscriptions"]

    # LL download lists (read with the user's LL login): every file a mod offers, for the installer.
    ll_files_path = CURATOR / "raw" / "ll_files.json"
    ll_files = load(ll_files_path) if ll_files_path.exists() else {}
    for m in mods.values():
        ll = m.get("sources", {}).get("loverslab")
        info = ll_files.get(ll["fileId"]) if ll else None
        if not info:
            continue
        page = ll["url"].rstrip("/") + "/?do=download"
        dl = m["sources"].setdefault("downloads", [])
        known = {d["name"] for d in dl}
        if info["kind"] == "multi":
            for f in info["files"]:
                if f.get("external"):
                    ll["externalDownload"] = True
                elif not re.search(r"\.(png|jpe?g|gif|webp)$", f["name"], re.I) and f["name"] not in known:
                    dl.append({"name": f["name"], "url": page, "note": f.get("size")})
        elif info["kind"] == "single":
            ll["singleFile"] = info["archive"]
        else:
            ll["externalDownload"] = True
        if not dl:
            m["sources"].pop("downloads")

    # Images: LL cover/screenshots/inline images and Steam previews, then curator captions on top.
    hidden_path = CURATOR / "raw" / "steam_hidden.json"
    steam_hidden = load(hidden_path) if hidden_path.exists() else {}
    extra_images = load(CURATOR / "work" / "images-extra.json") if (CURATOR / "work" / "images-extra.json").exists() else {}
    desc = {}
    for f in sorted(glob.glob(str(CURATOR / "work" / "desc-*.json"))):
        desc |= load(f)
    creator_names = {k: unescape(v) for k, v in (load(CURATOR / "raw" / "steam_creators.json") if (CURATOR / "raw" / "steam_creators.json").exists() else {}).items()}
    # External mods (MCT, Variant Selector, …) get the same credits from their Workshop item.
    for e in external.values():
        if e.get("steamId") and (cid := (steam.get(e["steamId"]) or {}).get("creator")):
            if creator_names.get(cid):
                e.setdefault("authors", [creator_names[cid]])
            e["authorPages"] = [{k: v for k, v in {"site": "steam", "name": creator_names.get(cid),
                                 "url": f"https://steamcommunity.com/profiles/{cid}/myworkshopfiles/?appid=1142710"}.items() if v}]
            if links := support_links((steam.get(e["steamId"]) or {}).get("description", "")):
                e["support"] = links
    for m in mods.values():
        # Support links and author pages from the mod's own LoversLab and Workshop pages.
        ll = m.get("sources", {}).get("loverslab")
        ll_raw = load(CURATOR / "raw" / "ll" / f"{ll['fileId']}.json") if ll and (CURATOR / "raw" / "ll" / f"{ll['fileId']}.json").exists() else {}
        steam_ids = [s["id"] for s in m.get("sources", {}).get("steam", []) or []] if m.get("kind") != "collection" else []
        texts = [ll_raw.get("description", "")] + [(steam.get(i) or {}).get("description", "") for i in steam_ids] \
            + [(steam_hidden.get(i) or {}).get("description", "") for i in steam_ids]
        if links := support_links(*texts):
            m["support"] = links
        pages = []
        if ll_raw.get("author_url"):
            pages.append({"site": "loverslab", "name": unescape(ll_raw.get("author") or "") or None, "url": ll_raw["author_url"]})
        for i in steam_ids[:1]:
            if cid := (steam.get(i) or {}).get("creator"):
                pages.append({"site": "steam", "name": creator_names.get(cid),
                              "url": f"https://steamcommunity.com/profiles/{cid}/myworkshopfiles/?appid=1142710"})
                # Mods without a curated author are credited to their Workshop uploader.
                if not m.get("authors") and creator_names.get(cid):
                    m["authors"] = [creator_names[cid]]
        if pages:
            m["authorPages"] = [{k: v for k, v in p.items() if v} for p in pages]

        imgs = []
        raw_path = CURATOR / "raw" / "ll" / f"{ll['fileId']}.json" if ll else None
        if raw_path and raw_path.exists():
            ri = load(raw_path).get("images") or {}
            if ri.get("thumbnail"):
                imgs.append({"url": ri["thumbnail"], "kind": "cover", "source": "loverslab"})
            imgs += [{"url": s["full"], "thumb": s.get("thumb"), "kind": "screenshot", "source": "loverslab"}
                     for s in ri.get("screenshots", [])]
            imgs += [{"url": u, "kind": "other", "source": "loverslab"} for u in ri.get("inline", [])]
        for s in m.get("sources", {}).get("steam", []) or []:
            if steam.get(s["id"], {}).get("preview_url"):
                imgs.append({"url": steam[s["id"]]["preview_url"], "kind": "cover" if not imgs else "screenshot",
                             "source": "steam"})
            # Hidden/adult Workshop pages read with the user's login: preview + screenshots.
            for u in steam_hidden.get(s["id"], {}).get("images") or []:
                imgs.append({"url": u, "kind": "cover" if not imgs else "screenshot", "source": "steam"})
        # Images found by hand or by research (Nexus pages, Discord previews mirrored, …): {mod id: [ModImage]}.
        imgs += extra_images.get(m["id"], [])
        d = desc.get(m["id"], {})
        captions = d.get("images", {})
        seen, out = set(), []
        for img in imgs:
            # LL pages without a thumbnail report the bare folder ".../screenshots/" as og:image.
            if img["url"] in seen or not re.search(r"/[^/]+\.[a-z0-9]{3,4}(\?.*)?$|steamusercontent\.com/ugc/", img["url"], re.I):
                continue
            seen.add(img["url"])
            c = captions.get(img["url"], {})
            if c.get("drop"):
                continue
            img |= {k: v for k, v in c.items() if k in ("kind", "caption")}
            out.append(img)
        # LL serves "X.png.<hash>.png" and "X.thumb.png.<hash2>.png"; keep one entry per picture.
        def base(u):
            return re.sub(r"(\.thumb)?\.(png|jpe?g|gif|webp)\..*$", "", u, flags=re.I)
        fulls = {base(i["url"]): i for i in out if ".thumb." not in i["url"]}
        merged = []
        for i in out:
            if ".thumb." in i["url"] and base(i["url"]) in fulls:
                fulls[base(i["url"])].setdefault("thumb", i["url"])
                continue
            merged.append(i)
        if merged:
            m["images"] = merged
        for k in ("description", "features", "recommendedFor", "summary"):
            if d.get(k):
                m[k] = d[k]
        if m["id"].startswith("steam-"):  # stubs get their basic facts from the description pass
            for k in ("kind", "authors", "name"):
                if d.get(k):
                    m[k] = d[k]
            # Only raise placeholder confidence; keep curation a part/followup file already set.
            if d.get("description") and m.get("curation", {}).get("confidence", "low") == "low":
                m["curation"] = {"lastChecked": TODAY, "confidence": "medium",
                                 "openQuestions": ["Dependencies taken from the Steam description only."]}

    # Normal gameplay/UI/visual mods that the lewd lists use (manual.json "generalMods").
    for mid in man.get("generalMods", {}).get("ids", []):
        if mid in mods and "general" not in mods[mid]["tags"]:
            mods[mid]["tags"] = mods[mid]["tags"] + ["general"]

    # Script errors players sent from the app (counts only, see fetch_reports.py). One player's report is
    # not enough: an error becomes a known issue once 3 different players reported it, and only until the
    # mod gets an update after the last report.
    reports_path = CURATOR / "raw" / "error_reports.json"
    db_stops = {}
    for e in load(reports_path) if reports_path.exists() else []:
        m = mods.get(e.get("modId") or "")
        if not m or e["players"] < 3:
            continue
        src = m.get("sources", {})
        dates = [s.get("updated") for s in src.get("steam") or [] if s.get("updated")] + [(src.get("loverslab") or {}).get("updated")]
        if any(d and d[:10] > e["last"][:10] for d in dates):
            continue
        message = e["signature"].split(" | ", 1)[-1]
        if known_harmless(m, message):
            continue
        games = f", game {', '.join(e['games'])}" if e.get("games") else ""
        if message.startswith("game stopped at loading: "):  # the game's database report (app/src/shared/dbstop.ts)
            m.setdefault("knownIssues", []).append(
                f"Stopped the game while it loaded its database for {e['players']} players (reported through the app{games}): {message.split(': ', 1)[1]}")
            # Three players whose game stopped on this mod's data since its last update: the game does not start with it,
            # unless a launch test since the last big update reached the main menu with it (then the stop came from a
            # combination, as for a mod that refers to another mod's units) – decided below, once that is known.
            db_stops[m["id"]] = (f"The game stops while loading this mod's data since the last big game update ({e['players']} players reported it through the app{games}).")
        else:
            m.setdefault("knownIssues", []).append(f"Script error reported by {e['players']} players through the app{games}: {message}")

    # Support links often sit on other people's pages (a campaign page links its submodder's Patreon).
    # A link belongs to the author on whose mods it appears most, relative to how many mods they have;
    # on everyone else's mods it is marked with that owner.
    per_author, link_count = Counter(), defaultdict(Counter)
    for m in list(mods.values()) + list(external.values()):
        if m.get("authors"):
            m["authors"] = [unescape(a) for a in m["authors"]]  # LL pages give "Calm&amp;NormalTime"
    for m in list(mods.values()) + list(external.values()):
        if a := (m.get("authors") or [None])[0]:
            per_author[a] += 1
            for s in m.get("support", []):
                link_count[s["url"].lower()][a] += 1
    owner = {u: max(c, key=lambda a: (c[a] / per_author[a], c[a])) for u, c in link_count.items()}
    # manual.json supportOwners: whose page it is, where the mods' own pages say so; supportGone: pages that no longer exist.
    bare = lambda u: re.sub(r"^https?://(?:www\.)?", "", u.lower()).rstrip("/")
    gone = {bare(u) for u in man.get("supportGone", {})}
    for m in list(mods.values()) + list(external.values()):
        if m.get("support"):
            m["support"] = [s for s in m["support"] if bare(s["url"]) not in gone]
            if not m["support"]:
                del m["support"]
    owner |= {u: man["supportOwners"][bare(u)] for u in owner if bare(u) in man.get("supportOwners", {})}
    # Support pages no mod page names, only the author elsewhere (manual.json supportAdd, with where): on all their mods.
    for name, links in man.get("supportAdd", {}).items():
        for m in mods.values():
            if (m.get("authors") or [None])[0] == name:
                there = {bare(s["url"]) for s in m.get("support", [])}
                m["support"] = m.get("support", []) + [{"platform": s["platform"], "url": s["url"]} for s in links if bare(s["url"]) not in there]
    # Who helped with a mod and what they did (manual.json credits; a mod author sets their own, authors_layer.py).
    for mid, people in man.get("credits", {}).items():
        if mid in mods:
            mods[mid]["credits"] = people
    for m in list(mods.values()) + list(external.values()):
        a = (m.get("authors") or [None])[0]
        for s in m.get("support", []):
            if owner.get(s["url"].lower(), a) not in (a, ""):  # "": a page several share
                s["owner"] = owner[s["url"].lower()]

    # The same pack of the same Workshop item from two layers is one pack (the later one adds its note).
    for m in mods.values():
        seen = {}
        for p in m.get("packs", []):
            k = (p["file"].lower(), p.get("steamId"))
            if k in seen:
                seen[k] |= {f: v for f, v in p.items() if f not in seen[k]}
            else:
                seen[k] = p
        m["packs"] = list(seen.values())

    preset_desc = load(CURATOR / "work" / "preset-desc.json") if (CURATOR / "work" / "preset-desc.json").exists() else {}
    for p in presets:
        p |= {k: v for k, v in preset_desc.get(p["id"], {}).items() if k in ("description", "highlights", "pitch", "asIs", "coverMods", "theme", "depth")}
    shared = community_presets(presets, mods, external, pack_owner, unresolved, steam_owner, ext_to_mod)
    presets += [p for p in shared if p.get("kind") != "collection"]
    # Small collections (Community → Collections): no character's playset, so nothing that looks through the templates for
    # one – apps before 0.9 included – meets them.
    collections = [p for p in shared if p.get("kind") == "collection"]

    pack_moves(man, mods, presets + collections)

    # Launch test results (curator/launch_test.py) count while the template still has exactly the tested packs;
    # "it worked / it didn't" votes from players (curator/fetch_community.py) belong to every template.
    launch = load(CURATOR / "raw" / "launch_results.json") if (CURATOR / "raw" / "launch_results.json").exists() else {}
    votes = load(CURATOR / "raw" / "votes.json") if (CURATOR / "raw" / "votes.json").exists() else {}
    # Players who made a profile from a shared setup (one per install), for "N players use it".
    uses = load(CURATOR / "raw" / "uses.json") if (CURATOR / "raw" / "uses.json").exists() else {}
    for p in presets + collections:
        if (v := votes.get(p["id"])) and v["up"] + v["down"]:
            p["votes"] = {"up": v["up"], "down": v["down"], **({"reasons": v["reasons"]} if v.get("reasons") else {})}
        if uses.get(p["id"]):
            p["uses"] = uses[p["id"]]
    # Fixes are voted on like setups (the app sends their id when a profile uses one).
    for m in mods.values():
        for f in m.get("fixes") or []:
            if (v := votes.get(f["id"])) and v["up"] + v["down"]:
                f["votes"] = {"up": v["up"], "down": v["down"]}
    pack_print = lambda p: hashlib.sha1("\n".join(sorted(e["pack"].lower() for e in p["entries"])).encode()).hexdigest()[:12]
    for p in presets:
        if (r := launch.get(p["id"])) and r.get("fingerprint") == pack_print(p):
            p["launchTest"] = {"result": r["result"], "game": r["game"], "date": r["date"]}

    # When each mod last changed (newest date any of its sources gives; a Discord post by its message id) and whether
    # it changes game data (raw/mod_tables.json from the pack analyses, else by kind). The app holds back old
    # data-changing mods from its suggestions after a big game update until something confirms them.
    tables = load(CURATOR / "raw" / "mod_tables.json") if (CURATOR / "raw" / "mod_tables.json").exists() else {}

    def snowflake(url: str) -> str:
        m = re.search(r"discord\.com/channels/\d+/\d+/(\d{17,20})", url or "")
        return datetime.fromtimestamp(((int(m.group(1)) >> 22) + 1420070400000) / 1000, timezone.utc).date().isoformat() if m else ""

    for m in mods.values():
        s = m.get("sources") or {}
        dates = [x.get("updated") or "" for x in s.get("steam") or []] + [(s.get("loverslab") or {}).get("updated") or "",
                 (s.get("nexus") or {}).get("updated") or ""] + [snowflake(d.get("messageUrl")) for d in s.get("discord") or []] \
            + [snowflake(d.get("url")) for d in s.get("downloads") or []]
        dates = [d[:10] for d in dates if d]
        if dates:
            m["updated"] = max(dates)
        t = tables.get(m["id"])
        m["changesData"] = bool(t["tables"] or t["scripts"]) if t else m.get("kind") not in ("reskin", "assets", "translation", "collection")
    # A requirement whose condition names one of the mod's own packs ("only with @Soil_Azazel_Corrupted_Units.pack")
    # holds whenever that pack is loaded: the app reads it as whenPack (the most specific name when several fit).
    norm_pack = lambda s: re.sub(r"[^a-z0-9]", "", re.sub(r"\.pack$", "", s, flags=re.I).lower())
    # manual.json "conditionPacks" names the pack behind a version's wording ("full version" of Community Beastmen).
    phrases = man.get("conditionPacks", {})
    for m in mods.values():
        stems = [(p["file"], norm_pack(p["file"])) for p in m.get("packs") or []]
        for r in m.get("relations") or []:
            if r["kind"] == "incompatible" and r.get("whenPack") and not r.get("condition"):
                r["condition"] = f"with {r['whenPack']}"  # without a condition the app takes a conflict as holding always
            if r["kind"] not in ("requires", "incompatible", "recommends", "optional") or not r.get("condition") or r.get("whenPack"):
                continue
            cond = re.sub(r"[^a-z0-9]", "", r["condition"].lower())
            hits = sorted((st for st in stems if len(st[1]) >= 5 and st[1] in cond), key=lambda st: -len(st[1]))
            named = [pk for ph, pk in phrases.get(m["id"], {}).items() if not ph.startswith("_") and ph.lower() in r["condition"].lower()]
            if hits:
                r["whenPack"] = hits[0][0]
            elif len(set(named)) == 1:
                r["whenPack"] = named[0]

    # Two mods of which one gives a unit its body and the other its animations, made for another body: read from the packs
    # (raw/body_conflicts.json). It holds until one of the two is updated.
    body_conflicts(mods)

    # Load order the tested lists imply for mods that change the same files (raw/tested_order.json, curator/derive_order.py);
    # a curated rule for the same pair wins.
    for r in load(CURATOR / "raw" / "tested_order.json") if (CURATOR / "raw" / "tested_order.json").exists() else []:
        a, b = mods.get(r["above"]), mods.get(r["below"])
        if not a or not b:
            continue
        lo_a, lo_b = a.setdefault("loadOrder", {}), b.setdefault("loadOrder", {})
        names = lambda lo, side: {t.get("mod") for t in lo.get(side) or []}
        if r["above"] in names(lo_b, "above") or r["below"] in names(lo_a, "below"):
            continue  # curated the other way round
        if r["below"] not in names(lo_a, "above"):
            lo_a.setdefault("above", []).append({"mod": r["below"]})
        if r["above"] not in names(lo_b, "below"):
            lo_b.setdefault("below", []).append({"mod": r["above"]})
        lo_a.setdefault("note", "Order as in the tested lists for mods that change the same files.")
        lo_b.setdefault("note", "Order as in the tested lists for mods that change the same files.")

    # Confirmed since the last big game update: in a list that reached the main menu in a launch test after it (a
    # template or any other tested list, raw/launch_mods.json). Lapses by itself with the next big update.
    updates = load(CURATOR / "raw" / "game_updates.json") if (CURATOR / "raw" / "game_updates.json").exists() else []
    major = max((u["date"][:10] for u in updates), default="")
    tested = load(CURATOR / "raw" / "launch_mods.json") if (CURATOR / "raw" / "launch_mods.json").exists() else {}
    for p in presets:
        if (p.get("launchTest") or {}).get("result") == "main menu":
            for e in p["entries"]:
                mid = (e.get("target") or {}).get("mod")
                if mid and p["launchTest"]["date"] > (tested.get(mid) or {}).get("date", ""):
                    tested[mid] = {"date": p["launchTest"]["date"]}
    for mid, r in tested.items():
        if mid in mods and r["date"] >= major:
            mods[mid]["confirmed"] = r["date"]
    # The app no longer offers it (and offers the fixes players shared); an update of the mod lifts it (no reports after
    # it count), and so does a decision on the flag "stops|mod:…" (applied after this).
    for mid, text in db_stops.items():
        if not mods[mid].get("confirmed"):
            mods[mid].setdefault("stopsGame", text)
    old_tables(mods)

    # Lords in the game's own campaign, once every mod's dates and launch-test confirmations are known: a look the app
    # holds back (old and data-changing, not confirmed since the last big update) makes no lord appear.
    for p in (vanilla := vanilla_presets(presets, mods, major)):
        if (v := votes.get(p["id"])) and v["up"] + v["down"]:
            p["votes"] = {"up": v["up"], "down": v["down"], **({"reasons": v["reasons"]} if v.get("reasons") else {})}
        if uses.get(p["id"]):
            p["uses"] = uses[p["id"]]
    presets += vanilla

    wiki_spellings(mods, presets)
    character_avoid(man, mods, presets)
    mod_avoid(man, mods, presets)
    only_for(mods, presets)
    story_order(mods, presets)
    character_tips(man, mods, presets)
    rule_flags = apply_rule_flags(mods, presets)
    gone_needs(mods)
    # Mod authors (authors.json): who made which mod and template, then their own changes as the very last word.
    authors_path = CURATOR / "authors.json"
    author_data = load(authors_path) if authors_path.exists() else {}
    pictures_path = CURATOR / "raw" / "author_pictures.json"  # their public profile pictures (fetch_community.py)
    author_data["_pictures"] = load(pictures_path) if pictures_path.exists() else {}
    # One name per person (manual.json authorAliases: the same Workshop profile, or only case differs).
    aliases = (load(manual) if manual.exists() else {}).get("authorAliases", {})
    for m in mods.values():
        if m.get("authors"):
            m["authors"] = list(dict.fromkeys(aliases.get(a, a) for a in m["authors"]))
        for pg in m.get("authorPages") or []:
            if pg.get("name") in aliases:
                pg["name"] = aliases[pg["name"]]
    author_list = authors_layer.mark_makers(mods, presets + collections, author_data)
    # An author who shares a list again under its name updates it: the list keeps its id (players' playsets build on it) and what
    # the new one leaves out (its description), and has the new one's mods and order. Its players are asked, as for any change.
    setups_path = CURATOR / "raw" / "community_setups.json"
    shared_at = {f"community-{x['id']}": x["at"] for x in (load(setups_path) if setups_path.exists() else [])}
    first, again, folded = {}, {}, {}
    for p in sorted((p for p in presets if p.get("origin") == "community" and p.get("managedBy")), key=lambda p: shared_at.get(p["id"]) or ""):
        key = (tuple(p["managedBy"]), tuple(sorted(c.lower() for c in p.get("playAs") or [])), re.sub(r"\W+", "", p["name"].lower()))
        old = first.setdefault(key, p)
        if old is p:
            continue
        folded[p["id"]] = old["id"]
        versions = again.setdefault(old["id"], {"first": old["entries"], "next": [], "late": list(old.get("_learned", []))})
        if p["entries"] == (versions["next"][-1]["entries"] if versions["next"] else versions["first"]):
            continue  # the same list once more: nothing to ask its players about, and what its author changed since stays
        versions["next"].append({"date": p["source"]["date"], "entries": p["entries"]})
        versions["late"] += p.get("_learned", [])
        community = {k: v for k, v in (old.get("community") or {}).items() if k not in ("own", "reviewed")} | (p.get("community") or {})
        old.update({k: p[k] for k in ("entries", "source", "description", "tips", "avoid") if k in p}, community=community)
    presets[:] = [p for p in presets if p["id"] not in folded]
    for p in presets + collections:  # lists built on one of them
        if (p.get("community") or {}).get("base") in folded:
            p["community"]["base"] = folded[p["community"]["base"]]
    # A list shared with the key of the author who made the character's campaign is the official one: Play offers it as a size of
    # its own, as it is (they can change that), and it is no community list.
    for p in presets:
        if p.get("origin") != "community" or not p.get("managedBy"):
            continue
        for mid in {(e.get("target") or {}).get("mod") for e in p["entries"]} & set(mods):
            m = mods[mid]
            if m.get("kind") in ("campaign", "progression") and set(m.get("makers") or []) & set(p["managedBy"]) \
                    and {x["character"].lower() for x in m.get("playAs") or []} & {c.lower() for c in p.get("playAs") or []}:
                p["official"] = p["asIs"] = True
                break
    author_report = []
    # Mods a shared list had from the start and the catalog learned later: the day each came into the list (raw/learned.json: list ->
    # mod -> day; "" for those that were in when the list first appeared here). From that day on they are in the list, and whoever
    # plays it already is asked first, as for a change by its makers.
    learned_path = CURATOR / "raw" / "learned.json"
    days = load(learned_path) if learned_path.exists() else {}
    came = {}
    for p in presets + collections:
        late = [*again.get(p["id"], {}).get("late", []), *p.pop("_learned", [])]
        if p.get("origin") != "community":
            continue
        new = p["id"] not in days
        for mid in dict.fromkeys(late):
            day = days.setdefault(p["id"], {}).setdefault(mid, "" if new else TODAY)
            if day:
                came.setdefault(p["id"], {}).setdefault(day, []).append(mid)
        days.setdefault(p["id"], {})
    learned_path.write_text(json.dumps(days, ensure_ascii=False, indent=1, sort_keys=True) + chr(10), "utf-8")
    marked = {mid: list(m["onlyFor"]) for mid, m in mods.items() if m.get("onlyFor")}
    authors_layer.apply_author_edits(mods, presets + collections, author_data, (load(manual) if manual.exists() else {}).get("authorLocks", []),
                                     rule_flags, author_report, list(external.values()), came, again)
    unresolved += author_report
    # An author may have marked a pack of theirs for one campaign (Mod.onlyFor) or taken the mark away: the lists follow.
    only_for(mods, presets, {mid for mid, m in mods.items() if (m.get("onlyFor") or []) != marked.get(mid, [])})
    # A launch test is for exactly the packs it started: a list that changed since (by its maker, or mods that came in) has none.
    for p in presets:
        if p.get("launchTest") and launch[p["id"]].get("fingerprint") != pack_print(p):
            del p["launchTest"]
        elif not p.get("launchTest") and p["entries"] and (r := launch.get(p["id"])) and r.get("fingerprint") == pack_print(p):
            p["launchTest"] = {"result": r["result"], "game": r["game"], "date": r["date"]}
    # Every reference to a placeholder that became a mod (manual.json or a player's suggestion), wherever it was made
    # (shared setups name the placeholders the app knew): the catalog drops the placeholder, so nothing may point at it.
    def remap(t):
        return {"mod": ext_to_mod[t["external"]]} if isinstance(t, dict) and t.get("external") in ext_to_mod else t
    for p in presets + collections:
        for e in p.get("entries", []):
            e["target"] = remap(e.get("target"))
        for k in ("recommends", "avoid"):
            for x in p.get(k) or []:
                x["target"] = remap(x.get("target"))
    for m in mods.values():
        for r in m.get("relations", []):
            r["target"] = remap(r.get("target"))

    # The scene (scene.py): when each mod came in and got a new version, the big names, what is featured, hearts.
    scene_list = scene.apply(mods, author_list or [], man, today=TODAY)

    # Community fixes (recipes.py), last: their mods' names and dates are final now.
    fixes = recipes.for_catalog(mods, votes, uses, man.get("mergeMods", {}))
    rules = mod_rules.for_catalog(mods, votes, uses, man.get("mergeMods", {}), ext_to_mod, {a["id"] for a in authors_layer.active(author_data)})

    pack_texts(mods, unresolved)
    catalog = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sources": [
            {"source": "loverslab",
             "fetchedAt": datetime.fromtimestamp((CURATOR / "raw" / "ll" / "_index.json").stat().st_mtime,
                                                 timezone.utc).isoformat(timespec="seconds"),
             "detail": "Club 208 Warhammer 3: Mods, Models, Textures, Translations"},
            {"source": "wiki", "fetchedAt": "2026-10-31", "detail": "Lewdhammer Wiki: Installing Mods, Mod Load Order, Debugging"},
            {"source": "discord", "fetchedAt": "2026-10-31", "detail": "LazyIcarus's Hub: rules-and-links, faq, many-modlist-methods (+ .twmods)"},
        ],
        "mods": sorted(mods.values(), key=lambda m: m["name"].lower()),
        "external": sorted((e for e in external.values() if e["id"] not in ext_to_mod), key=lambda e: e["id"]),
        "tiers": TIERS,
        "notes": notes,
        "presets": presets,
        **({"collections": collections} if collections else {}),
        # Only the KPW guides: community setups ride along in `guides` to become templates, but have no guide fields
        # (dlc, notes) the app reads.
        "campaignGuides": [g for g in guides if "id" not in g],
        # Major game updates (update.py reads them from the game's Steam announcements).
        "gameUpdates": load(CURATOR / "raw" / "game_updates.json") if (CURATOR / "raw" / "game_updates.json").exists() else [],
        **({"ruleFlags": rule_flags} if rule_flags else {}),
        **({"authors": author_list} if author_list else {}),
        **({"scene": scene_list} if scene_list else {}),
        **({"recipes": fixes} if fixes else {}),
        **({"rules": rules} if rules else {}),
        # Anonymous statistics (fetch_community.py, numbers from 5 players on): shown to players who share them.
        **({"stats": load(CURATOR / "raw" / "stats.json")} if (CURATOR / "raw" / "stats.json").exists() else {}),
    }
    # manual.json linkReplacements: links that died where they are quoted (a Discord invite the mod pages still name) point
    # at what works now, everywhere in the catalog.
    swaps = {k: v for k, v in man.get("linkReplacements", {}).items() if not k.startswith("_")}
    if swaps:
        def swap(x):
            if isinstance(x, str):
                for old, new in swaps.items():
                    x = x.replace(old, new)
                return x
            if isinstance(x, list):
                return [swap(v) for v in x]
            if isinstance(x, dict):
                return {k: swap(v) for k, v in x.items()}
            return x
        catalog = swap(catalog)
    # Only a real content change gets a new timestamp: otherwise every scheduled build would commit a
    # "new" catalog and every app would download it again.
    previous = load(OUT) if OUT.exists() else None
    strip = lambda c: {k: v for k, v in c.items() if k not in ("generatedAt", "sources")}
    if previous and strip(previous) == strip(catalog):
        catalog["generatedAt"], catalog["sources"] = previous["generatedAt"], previous["sources"]
    else:
        OUT.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), "utf-8")

    low = [m for m in mods.values() if m.get("curation", {}).get("confidence") == "low" and not m["id"].startswith("steam-")]
    lines = [f"# Katalog-Report ({catalog['generatedAt']})", "",
             f"- Mods: {len(mods)} (davon {len(stubs)} Steam-Platzhalter), externe Mods: {len(external)}, "
             f"Notizen: {len(notes)}, Vorlagen: {len(presets)}",
             f"- Unaufgelöste Verweise: {len(set(unresolved))}", f"- Unsichere kuratierte Einträge: {len(low)}", ""]
    if dupes:
        lines += ["## Doppelte Einträge", *[f"- {d}" for d in dupes], ""]
    if overrides:
        lines += ["## manual.json überschreibt Felder aus Follow-up-Dateien (prüfen, ob die Follow-up-Änderung in manual.json gehört)",
                  *[f"- {o}" for o in overrides], ""]
    if self_refs:
        lines += ["## Verweise auf sich selbst", *[f"- {d}" for d in sorted(set(self_refs))], ""]
    lines += ["## Unaufgelöste Verweise", *[f"- {u}" for u in sorted(set(unresolved))], ""]
    lines += ["## Steam-Platzhalter (noch zu kuratieren)"]
    lines += [f"- steam-{sid}: {m['name']}" for sid, m in sorted(stubs.items())]
    lines += ["", "## Unsichere kuratierte Einträge"]
    for m in low:
        qs = "; ".join(m["curation"].get("openQuestions") or [])
        lines.append(f"- {m['id']} {m['name']}: {qs}")
    REPORT.write_text("\n".join(lines) + "\n", "utf-8")
    print(f"{len(mods)} mods ({len(stubs)} steam stubs), {len(presets)} presets, "
          f"{len(set(unresolved))} unresolved, {len(low)} low confidence -> {OUT}")


if __name__ == "__main__":
    main()
