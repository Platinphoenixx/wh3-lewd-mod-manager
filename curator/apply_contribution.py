"""Record an accepted community contribution (a GitHub issue created by the app) in curator/community.json.

The app puts a ```json block into every issue: {"type": "rule"|"feedback"|"correction"|"new-mod"|"fix"|"flag", "modId": ..., ...}.
A translation ({"type": "translation", "translationId": ...}) is merged into translations/<language>.json (translations.py);
a translator's name sent later ("translation-credit") goes there too.
A maintainer reviews the issue and adds the label "accepted"; the GitHub Action then runs:

    python curator/apply_contribution.py --issue-file event_issue.json
or, for local use:
    python curator/apply_contribution.py --body-file body.md --url https://github.com/o/r/issues/12

Without a maintainer:
    --auto-ok        exit 0 when the issue may be accepted without review: a suggested mod whose links all point at
                     Steam, LoversLab or Nexus Mods (the build reads the facts from there, marked as not reviewed), or a
                     player's feedback on a mod (only counted; a warning needs 3 players, see apply_community)
    --rejected       a shared setup or a hint a maintainer rejected (closed as not planned): it is no longer shown; a community fix whose
                     issue was closed: no longer offered (recipes.py)
    --refresh-steam  public Workshop data (title, picture, creator) for the Workshop items of suggested mods

build_catalog.py applies community.json on every build (no AI involved).
"""

import argparse
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

COMMUNITY = Path(__file__).resolve().parent / "community.json"
# Mod authors (issues the relay or the maintainer's app opened): their keys, pages and changes, applied without review.
AUTHORS = Path(__file__).resolve().parent / "authors.json"
AUTHOR_TYPES = {"author", "author-key", "author-profile"}
TYPES = {"rule", "feedback", "correction", "new-mod", "setup", "fix", "flag", "hint", "translation", "translation-credit", "recipe", "mod-rule"} | AUTHOR_TYPES
# Hosts a suggested mod may link to and still be taken without review: the build reads its facts from them.
TRUSTED_HOSTS = ("steamcommunity.com", "loverslab.com", "nexusmods.com")


def auto_ok(data: dict) -> bool:
    """A suggested mod that only links to Steam, LoversLab or Nexus Mods needs no maintainer; neither does a player's
    feedback on a mod: one report changes nothing visible but its count, so nobody has to decide on it."""
    if data.get("type") == "feedback":
        return bool(data.get("modId")) and data.get("verdict") in ("works", "issues", "broken")
    links = [u for u in data.get("links") or [] if isinstance(u, str)]
    host = lambda u: (re.match(r"https?://([^/]+)", u) or [None, ""])[1].lower()
    return data.get("type") == "new-mod" and bool(links) and all(
        any(host(u) == h or host(u).endswith("." + h) for h in TRUSTED_HOSTS) for u in links)
DECISIONS = {"retire", "change", "keep"}


def parse_block(body: str) -> dict:
    m = re.search(r"```json\s*(\{.*?\})\s*```", body or "", re.S)
    if not m:
        raise ValueError("no ```json block found in the issue body")
    data = json.loads(m.group(1))
    if data.get("type") not in TYPES:
        raise ValueError(f"unknown contribution type: {data.get('type')!r}")
    if data["type"] == "setup" and not data.get("setupId"):
        raise ValueError("setupId is missing")
    if data["type"] == "recipe" and not data.get("recipeId"):
        raise ValueError("recipeId is missing")
    if data["type"] == "hint" and not data.get("hintId"):
        raise ValueError("hintId is missing")
    if data["type"] == "translation" and (not data.get("translationId") or not data.get("language")):
        raise ValueError("translationId or language is missing")
    if data["type"] == "translation-credit" and (not data.get("translations") or not data.get("language")):
        raise ValueError("translations or language is missing")
    if data["type"] == "flag":
        # A flagged rule: the app wrote the maintainer's decision into the block before labelling the issue.
        if not data.get("rule") or data.get("decision") not in DECISIONS:
            raise ValueError("a flag needs its rule and the maintainer's decision")
        if data["decision"] in ("change", "keep") and not data.get("answer"):
            raise ValueError(f"the decision {data['decision']} needs the maintainer's text")
    elif data["type"] in AUTHOR_TYPES:
        if not data.get("authorId"):
            raise ValueError("authorId is missing")
        if data["type"] == "author" and (not (data.get("mod") or data.get("preset")) or not isinstance(data.get("ops"), list)):
            raise ValueError("an author's change needs its mod or playset and what changes")
        if data["type"] == "author-key" and (not data.get("names") or not data.get("keyHash")):
            raise ValueError("an author key needs the author's names and the key's hash")
    elif data["type"] not in ("new-mod", "setup", "translation", "translation-credit", "recipe", "mod-rule") and not data.get("modId"):
        raise ValueError("modId is missing")
    return data


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--issue-file", help="GitHub event 'issue' object as JSON")
    ap.add_argument("--body-file")
    ap.add_argument("--url", default="")
    ap.add_argument("--auto-ok", action="store_true")
    ap.add_argument("--rejected", action="store_true")
    ap.add_argument("--refresh-steam", action="store_true")
    args = ap.parse_args()

    if args.refresh_steam:
        return refresh_steam()

    if args.issue_file:
        issue = json.loads(Path(args.issue_file).read_text("utf-8"))
        body, url, number = issue.get("body") or "", issue.get("html_url", ""), issue.get("number")
    else:
        body, url, number = Path(args.body_file).read_text("utf-8"), args.url, None

    if args.auto_ok:
        try:
            return 0 if auto_ok(parse_block(body)) else 1
        except ValueError:
            return 1
    if args.rejected:
        return record_rejected(body, url, number)

    data = parse_block(body)
    if data["type"] in AUTHOR_TYPES:
        return record_author(data, url, number, issue_user(args))
    if data["type"] == "recipe":
        import recipes
        print(f"community fix {data['recipeId']}: {'taken in' if recipes.record(data['recipeId'], number) else 'already there'}")
        return 0
    if data["type"] == "mod-rule":
        import mod_rules
        print(f"rule {data.get('ruleId')}: {'taken in' if mod_rules.record(data.get('ruleId'), number) else 'already there'}")
        return 0
    if data["type"] == "translation":
        # The texts are on the relay (an issue would be too small for them); they go into translations/<language>.json.
        import translations
        merged = translations.merge(translations.fetch(data["translationId"]), url, number, credit=data)
        print(f"merged translation {data['translationId']} into {merged['language']} ({len(merged['strings'])} texts)")
        return 0
    if data["type"] == "translation-credit":
        import translations
        translations.set_credit(data, number)
        print(f"credit for {data['language']}: {data.get('credit') or '(taken away)'}")
        return 0
    entry = data | {"url": url, "issue": number, "accepted": date.today().isoformat()}
    entry.pop("setup", None)  # a shared setup's list stays with the relay (fetch_community.py); only its id is recorded
    entry.pop("reports", None)  # what players wrote stays in the issue; the catalog needs the rule and the decision
    store = json.loads(COMMUNITY.read_text("utf-8")) if COMMUNITY.exists() else {"accepted": []}
    if any(e.get("url") == url and url for e in store["accepted"]):
        print("already recorded")
        return 0
    if entry["type"] == "flag":  # a later decision on a rule replaces the earlier one
        store["accepted"] = [e for e in store["accepted"] if not (e.get("type") == "flag" and e.get("rule") == entry["rule"])]
    store["accepted"].append(entry)
    COMMUNITY.write_text(json.dumps(store, ensure_ascii=False, indent=2), "utf-8")
    print(f"recorded {entry['type']} for {entry.get('modId') or entry.get('name') or entry.get('rule')}")
    return 0


def issue_user(args) -> str:
    if not args.issue_file:
        return ""
    return ((json.loads(Path(args.issue_file).read_text("utf-8")).get("user") or {}).get("login") or "")


def load_authors() -> dict:
    data = json.loads(AUTHORS.read_text("utf-8")) if AUTHORS.exists() else {}
    for k, v in (("authors", []), ("profiles", {}), ("edits", [])):
        data.setdefault(k, v)
    return data


def save_authors(data: dict) -> None:
    AUTHORS.write_text(json.dumps(data, ensure_ascii=False, indent=2) + chr(10), "utf-8")


def record_author(data: dict, url: str, number, user: str) -> int:
    """An author's key, page or change (authors.json). Keys count only from issues the repository's owner opened."""
    store = load_authors()
    today = date.today().isoformat()
    if data["type"] == "author-key":
        owner = os.environ.get("GITHUB_REPOSITORY", "").split("/")[0]
        if owner and user.lower() != owner.lower():
            print(f"ignored: an author key from {user}, not from the repository's owner")
            return 1
        old = next((a for a in store["authors"] if a["id"] == data["authorId"]), {})
        if old.get("issue") == number and not old.get("revoked"):
            # The maintainer may add a spelling to the key's issue later ("Kerberos 2" next to "Kerberos"): same key.
            if old.get("names") != data["names"]:
                old["names"] = data["names"]
                save_authors(store)
                print(f"author {data['authorId']}: names now {' / '.join(data['names'])}")
            else:
                print("already recorded")
            return 0
        store["authors"] = [a for a in store["authors"] if a["id"] != data["authorId"]]
        store["authors"].append({"id": data["authorId"], "names": data["names"], "how": data.get("how", "invited"),
                                 "since": old.get("since") or today, "issue": number, "url": url})
        save_authors(store)
        print(f"author {data['authorId']}: key recorded")
        return 0
    if not any(a["id"] == data["authorId"] for a in store["authors"]):
        print(f"ignored: {data['authorId']} has no key")
        return 1
    if data["type"] == "author-profile":
        new = data.get("profile", {})
        if "support" not in new and "support" in (old := store["profiles"].get(data["authorId"]) or {}):
            new = {**new, "support": old["support"]}  # sent by an app that does not know them yet
        store["profiles"][data["authorId"]] = {**new, "date": today, "url": url, "issue": number}
        save_authors(store)
        print(f"author {data['authorId']}: page updated")
        return 0
    if any(e.get("issue") == number and number for e in store["edits"]):
        print("already recorded")
        return 0
    store["edits"].append({"issue": number, "url": url, "date": today, "authorId": data["authorId"],
                           **({"preset": data["preset"]} if data.get("preset") else {"mod": data["mod"]}),
                           "ops": data["ops"], **({"note": data["note"]} if data.get("note") else {})})
    save_authors(store)
    print(f"author {data['authorId']}: change to {data.get('preset') or data['mod']} recorded")
    return 0


def reject_author(data: dict, number) -> int:
    """A maintainer undid an author's change (closed as not planned) or revoked a key (closed its issue)."""
    store = load_authors()
    if data["type"] == "author-key":
        # Only the key of this issue, and only once: every run sees every closed key issue again, and an author invited
        # anew after a revoke has a newer issue that stays valid.
        for a in store["authors"]:
            if a["id"] == data["authorId"] and a.get("issue") == number and not a.get("revoked"):
                a["revoked"] = date.today().isoformat()
                print(f"author {data['authorId']}: key revoked")
    elif data["type"] == "author-profile":
        if (store["profiles"].get(data["authorId"]) or {}).get("issue") == number:
            store["profiles"].pop(data["authorId"])
        print(f"author {data['authorId']}: page taken back")
    else:
        store["edits"] = [e for e in store["edits"] if e.get("issue") != number]
        print(f"author change #{number} undone")
    save_authors(store)
    return 0


def record_rejected(body: str, url: str, number) -> int:
    """A shared setup or hint a maintainer closed as not planned: the build leaves it out."""
    data = parse_block(body)
    if data["type"] in AUTHOR_TYPES:
        return reject_author(data, number)
    if data["type"] == "recipe":
        import recipes
        if recipes.remove(data["recipeId"]):
            print(f"community fix {data['recipeId']}: no longer offered")
        return 0
    if data["type"] == "mod-rule":
        import mod_rules
        if mod_rules.remove(data.get("ruleId")):
            print(f"rule {data['ruleId']}: no longer offered")
        return 0
    store = json.loads(COMMUNITY.read_text("utf-8")) if COMMUNITY.exists() else {"accepted": []}
    if data["type"] == "hint":
        rejected = store.setdefault("rejected", [])
        if not any(r.get("hintId") == data["hintId"] for r in rejected):
            rejected.append({"type": "hint", "hintId": data["hintId"], "url": url, "issue": number, "date": date.today().isoformat()})
            store["accepted"] = [e for e in store["accepted"] if not (e.get("type") == "hint" and e.get("hintId") == data["hintId"])]
            COMMUNITY.write_text(json.dumps(store, ensure_ascii=False, indent=2), "utf-8")
        print(f"rejected hint {data['hintId']}")
        return 0
    if data["type"] != "setup":
        print("only a shared setup or a hint is hidden on rejection")
        return 0
    rejected = store.setdefault("rejected", [])
    if any(r.get("setupId") == data["setupId"] for r in rejected):
        print("already rejected")
        return 0
    rejected.append({"type": "setup", "setupId": data["setupId"], "url": url, "issue": number, "date": date.today().isoformat()})
    store["accepted"] = [e for e in store["accepted"] if not (e.get("type") == "setup" and e.get("setupId") == data["setupId"])]
    COMMUNITY.write_text(json.dumps(store, ensure_ascii=False, indent=2), "utf-8")
    print(f"rejected setup {data['setupId']}")
    return 0


def refresh_steam() -> int:
    """Public Workshop data for the Workshop items of accepted mod suggestions (title, picture, creator)."""
    store = json.loads(COMMUNITY.read_text("utf-8")) if COMMUNITY.exists() else {"accepted": []}
    ids = {s for c in store["accepted"] if c.get("type") == "new-mod"
           for u in c.get("links") or [] for s in re.findall(r"filedetails/\?(?:[^ ]*&)?id=(\d+)", u)}
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import authors_layer  # noqa: E402
    import update  # noqa: E402 (only needed here)
    ids |= set(authors_layer.steam_ids(load_authors()))  # mods an author named by their Workshop item
    known = update.load(update.CURATOR / "raw" / "steam_items.json", {})
    new = ids - set(known)
    if not new:
        print("no new Workshop items")
        return 0
    st = update.refresh_steam(new)
    update.refresh_creators(st["steam"])
    print(f"Workshop data for {len(new)} suggested items")
    return 0


if __name__ == "__main__":
    sys.exit(main())
