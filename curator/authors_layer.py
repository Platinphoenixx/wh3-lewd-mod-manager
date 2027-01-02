"""Mod authors as admins of their own mods (build part).

curator/authors.json is written by apply_contribution.py from GitHub issues the relay opened for an author:
  authors   who has a key (type "author-key"; a closed key issue marks them revoked)
  profiles  their page in the app (type "author-profile")
  edits     their changes to their mods (type "author"), applied without review, undone when a maintainer closes the
            issue as not planned

The build applies the edits as its last step, so an author's word wins over everything curated or derived, except the
fields a maintainer locked (manual.json "authorLocks": [{"mod": id, "field": "packs" | "relations" | "loadOrder" | …}]).
It also asks the authors small questions about their mods (Mod.questions), answered with yes, no or "I don't know".
"""

import hashlib
import re
import unicodedata
from datetime import date

FIELDS = {"summary", "description", "status", "knownIssues", "installNotes", "gameSettings", "support", "credits", "packs", "images", "headline", "onlyFor"}
MAX_QUESTIONS = 5          # per mod at a time
MAX_COMPAT = 2             # compatibility questions per mod: only where something points at it
COUSE_LISTS = 3            # shared setups that use two "incompatible" mods together before the author is asked
# Sources the catalog is unsure about. Not: the Workshop's required items (the author lists them), facts read from the packs.
WEAK = {"discord", "community", "wiki"}
WHY = {"discord": "Players said so on Discord.", "community": "A player reported it.", "wiki": "It comes from the wiki."}
BASES = {"campaign", "framework", "progression"}  # what a submod, patch or translation obviously builds on
# Banner colours of the Exalted look when an author chose none (picked by their id): crimson, teal, royal blue, olive,
# bronze, iron, ochre, wine.
COLORS = ["#8e1f3a", "#1f4f52", "#2c3e66", "#4a5a24", "#6b3a1f", "#3d3d44", "#7a5a12", "#5c1f2e"]


def norm(s) -> str:
    """A name without case, spaces and punctuation; letters of every script count (like normName in the app)."""
    return "".join(ch for ch in unicodedata.normalize("NFKC", str(s or "")).lower() if ch.isalnum())


def active(data: dict) -> list:
    return [a for a in data.get("authors", []) if not a.get("revoked")]


def platform_of(url: str) -> str:
    host = re.sub(r"^https?://(?:www\.)?", "", url.lower())
    known = (("patreon.com", "Patreon"), ("ko-fi.com", "Ko-fi"), ("buymeacoffee.com", "Buy Me a Coffee"), ("paypal.", "PayPal"), ("boosty.to", "Boosty"),
             ("afdian.", "Afdian"), ("fanbox.cc", "pixivFANBOX"), ("subscribestar.", "SubscribeStar"))
    return next((n for k, n in known if k in host), host.split("/")[0])


def mark_makers(mods: dict, presets: list, data: dict) -> list:
    """Mod.makers, Preset.managedBy and the catalog's list of authors with a page of their own."""
    who = active(data)
    by_name = {norm(n): a["id"] for a in who for n in a["names"]}
    by_id = {a["id"]: a for a in who}
    count = {}
    for m in mods.values():
        makers = sorted({by_name[norm(n)] for n in m.get("authors", []) if norm(n) in by_name})
        if makers:
            m["makers"] = makers
            for a in makers:
                count[a] = count.get(a, 0) + 1
    for p in presets:
        names = re.split(r"\s*(?:/|&|,| and )\s*", (p.get("source") or {}).get("author") or "")
        managed = {by_name[norm(n)] for n in names if norm(n) in by_name}
        # A template the build derived from one mod belongs to that mod's makers.
        core = mods.get(p["id"][len("derived-"):]) if p["id"].startswith("derived-") else None
        managed |= set((core or {}).get("makers", []))
        if managed and p.get("origin") != "community":
            p["managedBy"] = sorted(managed)
        # A setup a mod author shared with their key is theirs (featured in Play, edited like their other playsets) as
        # long as the key stands; shown under their catalog name, not the name they typed.
        mine = (p.get("community") or {}).get("author") if p.get("origin") == "community" else None
        if mine in by_id:
            p["managedBy"] = [mine]
            p.setdefault("source", {})["author"] = by_id[mine]["names"][0]
    profiles = data.get("profiles", {})
    pictures = data.get("_pictures", {})
    out = []
    for a in who:
        prof = profiles.get(a["id"], {})
        own = [m for m in mods.values() if a["id"] in m.get("makers", [])]
        # Their works for the banner and the gallery: their own choice, else the first picture of each of their mods.
        works = prof.get("images") or [i["url"] for m in sorted(own, key=lambda m: -len(m.get("images", []))) for i in (m.get("images") or [])[:1]
                                         if i.get("kind") in ("cover", "screenshot")][:8]
        picture = prof.get("picture") or pictures.get(a["id"])
        out.append({"id": a["id"], "name": a["names"][0], "names": a["names"], "since": a.get("since"), "mods": count.get(a["id"], 0),
                    "color": prof.get("color") or COLORS[int(hashlib.sha1(a["id"].encode()).hexdigest(), 16) % len(COLORS)],
                    **({"picture": picture} if picture else {}), **({"images": works} if works else {}),
                    **({"bio": prof["bio"]} if prof.get("bio") else {}), **({"links": prof["links"]} if prof.get("links") else {}),
                    **({"support": prof["support"]} if "support" in prof else {})})
    return sorted(out, key=lambda a: a["name"].lower())


def qid(*parts) -> str:
    return "q-" + hashlib.sha1("|".join(parts).encode()).hexdigest()[:10]


def target_key(t: dict) -> str:
    return f"mod:{t['mod']}" if "mod" in t else f"ext:{t['external']}" if "external" in t else f"steam:{t.get('steamId')}"


def steam_ids(data: dict) -> dict:
    """Workshop items authors named by their number, because the catalog did not know them: item -> the first edit that did."""
    out = {}

    def walk(x, e):
        if isinstance(x, dict):
            if isinstance(x.get("target"), dict) and x["target"].get("steamId"):
                out.setdefault(str(x["target"]["steamId"]), e)
            for v in x.values():
                walk(v, e)
        elif isinstance(x, list):
            for v in x:
                walk(v, e)
    for e in data.get("edits", []):
        walk(e.get("ops", []), e)
    return out


def named(edits: list, owner: dict, report: list) -> list:
    """The edits with every Workshop item's number replaced by the mod (or placeholder) it belongs to (`owner`). What names an
    item nothing in the catalog stands for (a Steam collection) is left out and reported."""
    gone = object()

    def walk(x, e):
        if isinstance(x, list):
            return [y for y in (walk(v, e) for v in x) if y is not gone]
        if not isinstance(x, dict):
            return x
        out = {}
        for k, v in x.items():
            if k == "target" and isinstance(v, dict) and v.get("steamId"):
                v = owner.get(str(v["steamId"]))
                if not v:
                    report.append(f"author edit #{e.get('issue')}: Workshop item {x['target']['steamId']} is no mod of the catalog")
                    return gone
            else:
                v = walk(v, e)
                if v is gone:
                    return gone
            out[k] = v
        return out
    return [{**e, "ops": walk(e.get("ops", []), e)} for e in edits]


def same_target(a: dict, b: dict) -> bool:
    return target_key(a or {}) == target_key(b or {})


def entry_key(e: dict) -> str:
    t = e.get("target") or {}
    return f"mod:{t['mod']}" if "mod" in t else f"pack:{e.get('pack', '').lower()}"


def summarize(before: list, after: list, mods: dict) -> list:
    """What changed in a playset, in a few words for its players ("Added …", "Took out …", "New version of …", "Moved …")."""
    name = lambda k: (mods.get(k[4:]) or {}).get("name", k[4:]) if k.startswith("mod:") else k[5:]
    b_keys = list(dict.fromkeys(entry_key(e) for e in before))
    a_keys = list(dict.fromkeys(entry_key(e) for e in after))
    out = []
    added = [k for k in a_keys if k not in b_keys]
    removed = [k for k in b_keys if k not in a_keys]
    if added:
        out.append("Added " + ", ".join(name(k) for k in added[:6]) + (f" and {len(added) - 6} more" if len(added) > 6 else ""))
    if removed:
        out.append("Took out " + ", ".join(name(k) for k in removed[:6]) + (f" and {len(removed) - 6} more" if len(removed) > 6 else ""))
    packs = lambda lst, k: sorted(e["pack"] for e in lst if entry_key(e) == k)
    changed = [k for k in a_keys if k in b_keys and packs(before, k) != packs(after, k)]
    if changed:
        out.append("Other files of " + ", ".join(name(k) for k in changed[:6]))
    common_b = [k for k in b_keys if k in a_keys]
    common_a = [k for k in a_keys if k in b_keys]
    if common_b != common_a:
        out.append("A new load order")
    return out


def owner_ok(p: dict, author: str) -> bool:
    return author in (p.get("managedBy") or [])


def apply_playset_op(p: dict, op: dict, mods: dict, author: str, src: dict, report: list, issue) -> bool:
    """One change to a playset. Its makers change everything; another mod's author only the entries of their own mods."""
    own = lambda mid: author in (mods.get(mid) or {}).get("makers", [])
    full = owner_ok(p, author)
    if "setEntries" in op:
        if not full:
            report.append(f"author edit #{issue}: {author} does not manage {p['id']}")
            return False
        p["entries"] = [{k: e[k] for k in ("pack", "target", "from", "steamId") if k in e} for e in op["setEntries"] if e.get("pack")]
        return True
    for field, key in (("setRecommends", "recommends"), ("setAvoid", "avoid"), ("setTips", "tips")):
        if field in op:
            if not full:
                report.append(f"author edit #{issue}: {author} does not manage {p['id']}")
                return False
            if op[field]:
                p[key] = op[field]
            else:
                p.pop(key, None)
            return True
    if "setDescription" in op:
        if not full:
            report.append(f"author edit #{issue}: {author} does not manage {p['id']}")
            return False
        p["description"] = op["setDescription"]
        return True
    if "setLook" in op:
        if not full:
            report.append(f"author edit #{issue}: {author} does not manage {p['id']}")
            return False
        for k, v in op["setLook"].items():
            if k not in ("name", "pitch", "highlights", "picture", "asIs", "recommended") or (k == "name" and not v):
                continue
            if v:
                p[k] = v
            else:
                p.pop(k, None)
        return True
    if "own" in op:
        o = op["own"]
        if not own(o.get("mod")) and not full:
            report.append(f"author edit #{issue}: {o.get('mod')} in {p['id']} is not {author}'s")
            return False
        hit = [i for i, e in enumerate(p["entries"]) if (e.get("target") or {}).get("mod") == o["mod"]]
        if not hit:
            return False
        if o.get("remove"):
            p["entries"] = [e for e in p["entries"] if (e.get("target") or {}).get("mod") != o["mod"]]
        elif o.get("packs"):
            m = mods.get(o["mod"]) or {}
            ref = {x["file"].lower(): x for x in m.get("packs", [])}
            first = p["entries"][hit[0]]
            new = [{"pack": f, "target": {"mod": o["mod"]}, "from": (ref.get(f.lower()) or {}).get("from", first.get("from", "download")),
                    **({"steamId": ref[f.lower()]["steamId"]} if (ref.get(f.lower()) or {}).get("steamId") else {})} for f in o["packs"]]
            rest = [e for e in p["entries"] if (e.get("target") or {}).get("mod") != o["mod"]]
            p["entries"] = rest[:hit[0]] + new + rest[hit[0]:]
        return True
    if "note" in op:
        n = op["note"]
        if not own(n.get("mod")) and not full:
            report.append(f"author edit #{issue}: a note on {n.get('mod')} is not {author}'s to write")
            return False
        tips = [t for t in p.get("tips", []) if not (t.get("target", {}).get("mod") == n["mod"] and t.get("by") == author)]
        if n.get("text"):
            tips.append({"target": {"mod": n["mod"]}, "text": n["text"], "by": author})
        p["tips"] = tips
        if not tips:
            p.pop("tips")
        return True
    return False


def current_packs(m: dict, presets: list) -> list:
    """Every playset that loads a file the mod no longer has gets the mod's current files instead."""
    files = {x["file"].lower() for x in m.get("packs", [])}
    main = [x for x in m.get("packs", []) if not x.get("optional") and not x.get("exclusiveGroup")] or m.get("packs", [])[:1]
    touched = []
    for p in presets:
        hit = [i for i, e in enumerate(p["entries"]) if (e.get("target") or {}).get("mod") == m["id"]]
        if not hit or all(p["entries"][i]["pack"].lower() in files for i in hit):
            continue
        new = [{"pack": x["file"], "target": {"mod": m["id"]}, "from": x.get("from", "download"), **({"steamId": x["steamId"]} if x.get("steamId") else {})} for x in main]
        rest = [e for e in p["entries"] if (e.get("target") or {}).get("mod") != m["id"]]
        p["entries"] = rest[:hit[0]] + new + rest[hit[0]:]
        touched.append(p)
    return touched


def candidates(m: dict, mods: dict, presets: list, rule_flags: dict) -> list:
    """Questions about a mod: requirements nobody confirmed, which version of a mod with versions it needs, and – only
    where something points at it – whether it works with another mod."""
    name = lambda t: (mods.get(t.get("mod")) or {}).get("name") or t.get("mod") or t.get("external")
    makers = [a.lower() for a in m.get("authors", []) if len(a) >= 3]

    def weak(r: dict) -> bool:
        """Unsure: from Discord, one player or the wiki – unless the note says the mod's author said it."""
        note = (r.get("note") or "").lower()
        by_author = any(a in note for a in makers) or re.search(r"\b(its|the) author\b", note)
        return (r.get("source") or {}).get("type") in WEAK and not by_author
    out = []
    for r in m.get("relations", []):
        t = r.get("target") or {}
        src = (r.get("source") or {}).get("type")
        base = m.get("kind") in ("submod", "patch", "translation") and (mods.get(t.get("mod")) or {}).get("kind") in BASES
        if r["kind"] == "requires" and weak(r) and not base and "mod" in t and t["mod"] in mods:
            out.append({"id": qid("requires", m["id"], target_key(t)), "kind": "requires", "target": t,
                        "text": f"Does {m['name']} need {name(t)}?", "why": WHY.get(src, "Someone added it to the catalog.")})
        if r["kind"] == "requires" and "mod" in t and not r.get("pack"):
            versions = [p for p in (mods.get(t["mod"]) or {}).get("packs", []) if p.get("exclusiveGroup")]
            if len(versions) >= 2:
                every = qid("version-any", m["id"], target_key(t))
                out.append({"id": every, "kind": "version", "target": t,
                            "text": f"Does {m['name']} work with every version of {name(t)} ({', '.join(p['file'] for p in versions[:4])})?",
                            "why": f"{name(t)} comes in versions; the app needs to know which one to load."})
                for p in versions:
                    out.append({"id": qid("version", m["id"], target_key(t), p["file"]), "kind": "version", "target": t, "pack": p["file"],
                                "after": every, "text": f"Does {m['name']} need {p['file']} of {name(t)}?",
                                "why": "You said it does not work with every version."})
    compat = []
    for r in m.get("relations", []):
        t = r.get("target") or {}
        if r["kind"] == "incompatible" and "mod" in t and t["mod"] in mods:
            unsure = weak(r)
            disputed = any(k.startswith("conflict|") and f"mod:{m['id']}" in k and f"mod:{t['mod']}" in k and not v.get("decision")
                           for k, v in rule_flags.items())
            together = sum(1 for p in presets if p.get("origin") == "community"
                           and {e.get("target", {}).get("mod") for e in p.get("entries", [])} >= {m["id"], t["mod"]})
            if unsure or disputed or together >= COUSE_LISTS:
                why = ("Players flagged this conflict as wrong." if disputed else
                       f"{together} shared setups use both." if together >= COUSE_LISTS
                       else WHY.get((r.get("source") or {}).get("type"), "Someone added it to the catalog."))
                compat.append({"id": qid("compatible", m["id"], target_key(t)), "kind": "compatible", "target": t,
                               "text": f"Do {m['name']} and {name(t)} work together?", "why": why,
                               "weight": (2 if disputed else 0) + (1 if together >= COUSE_LISTS else 0)})
    compat.sort(key=lambda q: -q["weight"])
    out += [{k: v for k, v in q.items() if k != "weight"} for q in compat[:MAX_COMPAT]]
    return out


def apply_answer(m: dict, q: dict, value: str, src: dict) -> None:
    t = q["target"]
    rels = m.setdefault("relations", [])
    if q["kind"] == "requires":
        hit = [r for r in rels if r["kind"] == "requires" and same_target(r.get("target"), t)]
        if value == "yes":
            for r in hit:
                r["source"] = src
        elif value == "no":
            m["relations"] = [r for r in rels if r not in hit]
    elif q["kind"] == "version" and q.get("pack") and value == "yes":
        for r in rels:
            if r["kind"] == "requires" and same_target(r.get("target"), t):
                r["pack"], r["source"] = q["pack"], src
    elif q["kind"] == "compatible":
        hit = [r for r in rels if r["kind"] == "incompatible" and same_target(r.get("target"), t)]
        if value == "yes":
            m["relations"] = [r for r in rels if r not in hit]
        elif value == "no":
            for r in hit:
                r["source"] = src


def apply_author_edits(mods: dict, presets: list, data: dict, locks: list, rule_flags: dict, report: list, external: list | None = None,
                       came: dict | None = None, again: dict | None = None) -> None:
    """`came`: shared list -> day -> the mods it had from the start that the catalog learned that day. `again`: a list its maker
    shared again -> its first entries and, per later share, the day and the entries: everything happens to it in the order of the days."""
    locked = {(l["mod"], l["field"]) for l in locks}
    asked = {}
    for m in mods.values():
        if m.get("makers"):
            asked[m["id"]] = {q["id"]: q for q in candidates(m, mods, presets, rule_flags)}
    # The support pages an author lists on their page stand for what was found on their own mods' pages; links of people they name stay.
    profiles = data.get("profiles", {})
    for a in active(data):
        theirs = (profiles.get(a["id"]) or {}).get("support")
        if theirs is None:
            continue
        names = {norm(n) for n in a["names"]}
        for m in mods.values():
            if m.get("authors") and norm(m["authors"][0]) in names:
                m["support"] = [dict(s) for s in theirs] + [s for s in m.get("support", []) if s.get("owner") and norm(s["owner"]) not in names]
                if not m["support"]:
                    del m["support"]
    answered = {}
    by_preset = {p["id"]: p for p in presets}
    changes = {}  # preset id -> [{date, by, summary, before}]

    def record(p: dict, before: list, e: dict) -> None:
        summary = summarize(before, p["entries"], mods)
        if summary or before != p["entries"]:
            changes.setdefault(p["id"], []).append({"date": (e.get("date") or "")[:10], "by": e.get("authorId"),
                                                    "summary": summary or ["Changed by its makers"], "before": before})

    owner = {}  # Workshop item -> its mod, else the placeholder that names it
    for x in external or []:
        if x.get("steamId"):
            owner[str(x["steamId"])] = {"external": x["id"]}
    for m in mods.values():
        for s in (m.get("sources") or {}).get("steam") or []:
            if isinstance(s, dict) and m.get("kind") != "collection":
                owner[str(s.get("id"))] = {"mod": m["id"]}
    # Such mods come into their list on that day, after the changes its makers made until then (who could not see them, so a load
    # order they set before does not take them out again), each where it stood: below the mod that was above it.
    whole, events, day_of = {}, [], {}
    for pid in {**(came or {}), **(again or {})}:
        p, versions = by_preset[pid], (again or {}).get(pid)
        days = (came or {}).get(pid, {})
        day_of[pid] = {mid: day for day, ids in days.items() for mid in ids}
        whole[pid] = versions["first"] if versions else p["entries"]
        p["entries"] = [x for x in whole[pid] if (x.get("target") or {}).get("mod") not in day_of[pid]]
        events += [{"preset": pid, "date": day, "learned": set(ids)} for day, ids in days.items()]
        events += [{"preset": pid, "date": v["date"], "again": v["entries"]} for v in (versions or {}).get("next", [])]
    edits = named(data.get("edits", []), owner, report)

    def saw(e: dict, x: dict) -> bool:
        """The maker's new load order has some of those mods: they saw them, so one that is not in it was taken out."""
        return e["preset"] == x.get("preset") and any((y.get("target") or {}).get("mod") in e["learned"] for op in x.get("ops", []) for y in op.get("setEntries") or [])

    def when(e: dict):
        """Learned mods come after the changes of that day – but before the first one that was made with them in sight."""
        day, n = (e.get("date") or "")[:10], e.get("issue") or 0
        if "learned" in e:
            n = min((x.get("issue") or 0 for x in edits if (x.get("date") or "")[:10] == day and saw(e, x)), default=float("inf"))
        if "again" in e:
            n = float("inf")
        return day, n, "learned" not in e

    def learn(e: dict) -> None:
        p = by_preset[e["preset"]]
        before = [dict(x) for x in p["entries"]]
        full, n = whole[e["preset"]], set()
        for i, x in enumerate(full):
            mid = (x.get("target") or {}).get("mod")
            if mid not in e["learned"] or any(y["pack"].lower() == x["pack"].lower() for y in p["entries"]):
                continue
            at = 0
            for up in reversed(full[:i]):
                at = next((j + 1 for j, y in enumerate(p["entries"]) if y["pack"].lower() == up["pack"].lower()), 0)
                if at:
                    break
            p["entries"].insert(at, x)
            n.add(mid)
        if n:
            changes.setdefault(p["id"], []).append({"date": e["date"], "by": next(iter(p.get("managedBy") or []), "the catalog"), "before": before,
                "summary": [f"{len(n)} mod{'s' if len(n) > 1 else ''} of the list the catalog did not know before "
                            f"{'are' if len(n) > 1 else 'is'} in it now: " + ", ".join(sorted(mods[m]['name'] for m in n)[:6]) + (f" and {len(n) - 6} more" if len(n) > 6 else "")]})

    def share_again(e: dict) -> None:
        p = by_preset[e["preset"]]
        before = [dict(x) for x in p["entries"]]
        whole[e["preset"]] = e["again"]
        p["entries"] = [dict(x) for x in e["again"] if day_of[e["preset"]].get((x.get("target") or {}).get("mod"), "") <= e["date"]]
        summary = summarize(before, p["entries"], mods)
        if summary:
            changes.setdefault(p["id"], []).append({"date": e["date"], "by": next(iter(p.get("managedBy") or []), ""), "summary": summary, "before": before})

    for e in sorted(edits + events, key=when):
        if "learned" in e or "again" in e:
            (learn if "learned" in e else share_again)(e)
            continue
        if e.get("preset"):
            p = by_preset.get(e["preset"])
            if not p:
                report.append(f"author edit #{e.get('issue')}: unknown playset {e['preset']}")
                continue
            before = [dict(x) for x in p["entries"]]
            changed = False
            for op in e.get("ops", []):
                changed |= apply_playset_op(p, op, mods, e.get("authorId"), {"type": "author", "url": e.get("url")}, report, e.get("issue"))
            if changed:
                record(p, before, e)
            continue
        m = mods.get(e.get("mod"))
        if not m:
            report.append(f"author edit #{e.get('issue')}: unknown mod {e.get('mod')}")
            continue
        if e.get("authorId") not in m.get("makers", []):
            report.append(f"author edit #{e.get('issue')}: {e.get('authorId')} is not (any more) a maker of {m['id']}")
            continue
        src = {"type": "author", "url": e.get("url"), "date": e.get("date")}
        for op in e.get("ops", []):
            if "set" in op:
                field, value = op["set"]["field"], op["set"]["value"]
                if field not in FIELDS or (m["id"], field) in locked:
                    report.append(f"author edit #{e.get('issue')}: {m['id']}.{field} is locked" if field in FIELDS else f"unknown field {field}")
                    continue
                if field == "headline":
                    # The start page's lead, while it stands (manual.json `featured`): its maker's title and text. What is
                    # featured is known only after this step (scene.py), which takes them from here.
                    m["_headline"] = value
                    continue
                if field == "images":
                    value = [{"url": u, "kind": "screenshot" if i else "cover", "source": "author"} for i, u in enumerate(value)]
                if field == "packs":
                    old = {p["file"].lower(): p for p in m.get("packs", [])}
                    base = next(iter(m.get("packs", [])), {"from": "download"})
                    value = [{**{k: v for k, v in old.get(p["file"].lower(), {"from": base.get("from", "download"),
                              **({"steamId": base["steamId"]} if base.get("steamId") else {})}).items()
                              if k not in ("optional", "exclusiveGroup", "note")}, **p} for p in value]
                if field in ("knownIssues", "installNotes") and "before" in op["set"]:
                    # Warnings the build added since the author looked (players' reports) stay.
                    value = list(value) + [x for x in m.get(field, []) if x not in op["set"]["before"] and x not in value]
                if field == "support":  # their own links only: those of people they name stay
                    value = list(value) + [s for s in m.get("support", []) if s.get("owner")]
                if field == "credits":
                    was = {norm(p["name"]) for p in m.get("credits", [])}
                    there = {}
                    for s in m.get("support", []):
                        there.setdefault(norm(s.get("owner")), []).append(s)
                    links = []
                    for p in value:
                        known = there.get(norm(p["name"]), []) if p.get("url") else []
                        # The same page as before: the person's other pages stay too.
                        links += known if any(s["url"] == p["url"] for s in known) else [{"platform": platform_of(p["url"]), "url": p["url"], "owner": p["name"]}] if p.get("url") else []
                    m["support"] = [s for s in m.get("support", []) if norm(s.get("owner")) not in was | {norm(p["name"]) for p in value}] + links
                    if not m["support"]:
                        del m["support"]
                    value = [{"name": p["name"], "role": p["role"]} for p in value]
                if value in ("", []):
                    m.pop(field, None)
                else:
                    m[field] = value
            elif "addRelation" in op or "removeRelation" in op:
                if (m["id"], "relations") in locked:
                    report.append(f"author edit #{e.get('issue')}: {m['id']}.relations is locked")
                    continue
                r = op.get("addRelation") or op["removeRelation"]
                # The author's form shows a relation's kind, target and note only: what else the same relation says stays (without its
                # condition "playing as Miao Ying", Azazel's Realm and ATB would be a conflict in every list that has both).
                kept = next(({k: x[k] for k in ("pack", "condition", "whenPack", "exclusiveGroup", "files", "wholeFor", "wholeWith") if x.get(k)} for x in m.get("relations", []) if x["kind"] == r["kind"] and same_target(x.get("target"), r["target"])), {})
                m["relations"] = [x for x in m.get("relations", []) if not (x["kind"] == r["kind"] and same_target(x.get("target"), r["target"]))]
                if "addRelation" in op:
                    m["relations"].append({**kept, **r, "source": src})
            elif "loadOrder" in op:
                if (m["id"], "loadOrder") in locked:
                    report.append(f"author edit #{e.get('issue')}: {m['id']}.loadOrder is locked")
                    continue
                lo = op["loadOrder"]
                rule = m.setdefault("loadOrder", {})
                for side in ("above", "below"):
                    rule[side] = [t for t in rule.get(side, []) if not same_target(t, lo["target"])]
                if not lo.get("remove"):
                    rule[lo["side"]].append(lo["target"])
                for side in ("above", "below"):
                    if not rule[side]:
                        rule.pop(side)
                if lo.get("note"):
                    rule["note"] = lo["note"]
                if not rule:
                    m.pop("loadOrder")
            elif "update" in op:
                u = op["update"]
                day = (e.get("date") or date.today().isoformat())[:10]
                m["authorUpdate"] = {"date": day, "link": u["link"], **{k: u[k] for k in ("version", "note", "works") if u.get(k)}}
                if (m.get("updated") or "") < day:
                    m["updated"] = day
                if u.get("works"):
                    # The author says it works with the current game version: like a launch test that reached the main menu.
                    m["confirmed"] = max(m.get("confirmed") or "", day)
                    m.pop("stopsGame", None)
            elif "currentPacks" in op:
                for p in presets:
                    before = [dict(x) for x in p["entries"]]
                    if p in current_packs(m, [p]):
                        record(p, before, e)
            elif "answer" in op:
                a = op["answer"]
                answered[a["question"]] = a["value"]
                q = asked.get(m["id"], {}).get(a["question"])
                if q and a["value"] in ("yes", "no"):
                    apply_answer(m, q, a["value"], src)
    # Players of a changed playset are asked before their profile takes the change over (the list as it was is kept).
    for pid, lst in changes.items():
        by_preset[pid]["authorChanges"] = lst[-5:]
    # What is still worth asking: not answered yet, a follow-up only after its first question was answered "no".
    for mid in asked:
        m = mods[mid]
        left = [q for q in candidates(m, mods, presets, rule_flags) if q["id"] not in answered
                and (not q.get("after") or answered.get(q["after"]) == "no")]
        if left:
            m["questions"] = [{k: v for k, v in q.items() if k != "after"} for q in left[:MAX_QUESTIONS]]
        else:
            m.pop("questions", None)
