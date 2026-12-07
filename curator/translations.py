"""The app's words in other languages: translations/<language>.json, translations/index.json.

A player sends a translation from the app (relay POST /translation → GitHub issue, label "translation"). A maintainer
labels the issue "accepted"; apply_contribution.py then calls merge(), which reads the whole list from the relay and
merges it into the language's file: texts it has replace the ones there, the rest stays. The app downloads index.json
and the file of the language a player picks; texts a file lacks stay English.

translations/template.json lists every English text of the app (written by app/scripts/i18n-template.mjs); the index
says how much of it each language covers.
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


def merge(sent: dict, url: str = "", number=None, today: str | None = None) -> dict:
    """Merges a sent translation into its language's file and refreshes the index. Returns the language's file."""
    language = sent.get("language") or ""
    if not LANG.match(language):
        raise ValueError(f"unknown language code {language!r}")
    path = DIR / f"{language}.json"
    current = json.loads(path.read_text("utf-8")) if path.exists() else {"language": language, "strings": {}, "from": []}
    strings = dict(current.get("strings") or {})
    for en, tr in (sent.get("strings") or {}).items():
        if isinstance(en, str) and isinstance(tr, str) and tr.strip() and placeholders(en) == placeholders(tr):
            strings[en] = tr.strip()
    current.update({
        "language": language,
        "name": (sent.get("name") or current.get("name") or language)[:40],
        "strings": strings,
        "updated": today or date.today().isoformat(),
    })
    if url and url not in (current.get("from") or []):
        current["from"] = [*(current.get("from") or []), url]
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
        languages.append({
            "language": d.get("language") or p.stem,
            "name": d.get("name") or p.stem,
            "count": len(have),
            **({"coverage": round(100 * len(have & template) / len(template))} if template else {}),
            "updated": d.get("updated") or today or date.today().isoformat(),
        })
    write(DIR / "index.json", {"languages": languages})
