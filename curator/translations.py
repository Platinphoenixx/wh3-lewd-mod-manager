"""The app's words in other languages: translations/<language>.json, translations/index.json.

A player sends a translation from the app (relay POST /translation → GitHub issue, label "translation"). A maintainer
labels the issue "accepted"; apply_contribution.py then calls merge(), which reads the whole list from the relay and
merges it into the language's file: texts it has replace the ones there, the rest stays. The app downloads index.json
and the file of the language a player picks; texts a file lacks stay English.

translations/template.json lists every English text of the app (written by app/scripts/i18n-template.mjs); the index
says how much of it each language covers.

How the texts were made: "origins" in the language's file, English text → 1 by a person, 2 machine translated and checked by
a person, 3 machine translated only (the sender says it, apps before 1.6 did not); a text without one is "not stated". The index counts them
for the app's texts (Translation Hub, Settings → Language).

Who translated: "credits" in the language's file, a name with the translations it stands for and the issue it came
from; a later issue of the same sender replaces it (an empty name takes it away). The index lists the names.
"""

import json
import os
import re
import urllib.request
from datetime import date
from pathlib import Path

DIR = Path(__file__).resolve().parent.parent / "translations"
LANG = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$")


def placeholders(s: str) -> list[str]:
    return sorted(re.findall(r"\{(\w+)\}", s))


def fetch(translation_id: str) -> dict:
    base, token = os.environ.get("RELAY_URL"), os.environ.get("RELAY_EXPORT_TOKEN")
    if not base or not token:
        raise ValueError("RELAY_URL / RELAY_EXPORT_TOKEN not set: the translation's texts are only on the relay")
    req = urllib.request.Request(f"{base.rstrip('/')}/translation?id={translation_id}",
                                 headers={"authorization": f"Bearer {token}", "user-agent": "wh3lmm-catalog-update"})
    data = json.load(urllib.request.urlopen(req, timeout=60))
    if not data.get("ok"):
        raise ValueError(f"the relay has no translation {translation_id}")
    return data["translation"]


def write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n", "utf-8", newline="\n")


def load(language: str) -> dict:
    path = DIR / f"{language}.json"
    return json.loads(path.read_text("utf-8")) if path.exists() else {"language": language, "strings": {}, "from": []}


def with_credit(current: dict, name: str, translations: list, number=None) -> None:
    """Puts a translator's name (checked by the maintainer who accepted its issue) on their translations."""
    ids = [x for x in translations or [] if isinstance(x, str) and re.fullmatch(r"[a-f0-9]{12}", x)]
    credits = current.get("credits") or []
    mine = [c for c in credits if set(c["translations"]) & set(ids)]
    if not ids or any((c.get("issue") or 0) > (number or 0) for c in mine):
        return  # an older issue accepted after a newer one
    ids = sorted(set(ids).union(*(c["translations"] for c in mine)))
    name = re.sub(r"\s+", " ", name or "").strip()[:40]
    current["credits"] = [c for c in credits if c not in mine] + [{"name": name, "translations": ids, "issue": number or 0}]


def set_credit(data: dict, number=None) -> dict:
    """A translator's name sent after the translation (type translation-credit)."""
    language = data.get("language") or ""
    if not LANG.match(language):
        raise ValueError(f"unknown language code {language!r}")
    current = load(language)
    with_credit(current, data.get("credit") or "", data.get("translations"), number)
    write(DIR / f"{language}.json", current)
    write_index()
    return current


def merge(sent: dict, url: str = "", number=None, today: str | None = None, credit: dict | None = None) -> dict:
    """Merges a sent translation into its language's file and refreshes the index. Returns the language's file.
    credit: the issue's own data, whose credit (if any) the maintainer saw when accepting."""
    language = sent.get("language") or ""
    if not LANG.match(language):
        raise ValueError(f"unknown language code {language!r}")
    path = DIR / f"{language}.json"
    current = load(language)
    strings = dict(current.get("strings") or {})
    origins = dict(current.get("origins") or {})
    origin = sent.get("origin") if sent.get("origin") in (1, 2, 3) else None
    for en, tr in (sent.get("strings") or {}).items():
        if isinstance(en, str) and isinstance(tr, str) and tr.strip() and placeholders(en) == placeholders(tr):
            strings[en] = tr.strip()
            if origin:
                origins[en] = origin
            else:
                origins.pop(en, None)  # replaced by a text nobody said anything about
    current.update({
        "language": language,
        "name": (current.get("name") or sent.get("name") or language)[:40],  # the first send names it; after that only a maintainer does
        "strings": strings,
        "updated": today or date.today().isoformat(),
    })
    origins = {k: v for k, v in sorted(origins.items()) if k in strings}
    if origins:
        current["origins"] = origins
    else:
        current.pop("origins", None)
    if url and url not in (current.get("from") or []):
        current["from"] = [*(current.get("from") or []), url]
    if credit and credit.get("credit"):
        with_credit(current, credit["credit"], credit.get("translations"), number)
    write(path, current)
    write_index(today)
    return current


def write_index(today: str | None = None) -> None:
    template_path = DIR / "template.json"
    template = set(json.loads(template_path.read_text("utf-8")).get("strings", {})) if template_path.exists() else set()
    languages = []
    for p in sorted(DIR.glob("*.json")):
        if p.name in ("index.json", "template.json"):
            continue
        d = json.loads(p.read_text("utf-8"))
        have = set(d.get("strings") or {})
        if not have:
            continue  # only a credit so far: its texts are not accepted yet
        names = list(dict.fromkeys(c["name"] for c in d.get("credits") or [] if c.get("name")))
        known = [v for k, v in (d.get("origins") or {}).items() if k in have and (not template or k in template)]
        origin = {"person": known.count(1), "checked": known.count(2), "machine": known.count(3)}
        languages.append({
            "language": d.get("language") or p.stem,
            "name": d.get("name") or p.stem,
            "count": len(have),
            **({"coverage": round(100 * len(have & template) / len(template))} if template else {}),
            **({"credits": names} if names else {}),
            **({"origin": origin, "texts": len(have & template) if template else len(have)} if any(origin.values()) else {}),
            "updated": d.get("updated") or today or date.today().isoformat(),
        })
    write(DIR / "index.json", {"languages": languages})
