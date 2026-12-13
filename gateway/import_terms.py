"""Reconcile Gemini's translation glossary with Rat-webs' canonical glossary directory."""
import argparse
import hashlib
import json
import re
import unicodedata
from pathlib import Path

import yaml


ADDITIONS = "gemini-additions.yaml"
SENSES = "gemini-senses.json"
EXPLICIT = {"alignment": "ai-alignment", "update": "bayesian-update", "map and territory": "map-and-territory"}
KINDS = {"person": "name", "organization": "name", "work_title": "title"}


def read_canonical(folder):
    details = json.loads((folder / SENSES).read_bytes())["entries"]
    policy = folder / "mentions.json"
    mentions = json.loads(policy.read_bytes()) if policy.exists() else {}
    records = {}
    for path in sorted(folder.glob("*.yaml")):
        data = yaml.safe_load(path.read_bytes())
        for row in data if isinstance(data,list) else data["terms"]:
            term = dict(row)
            tid = term["id"]
            if tid in mentions:
                term["highlight_zh"] = mentions[tid]
            if tid in records:
                raise ValueError("Duplicate term ID: " + tid)
            for name in ("en_variants", "zh_variants", "zh_avoid", "see_also"):
                term.setdefault(name, [])
            for name in ("domain", "note", "source"):
                term.setdefault(name, "")
            if tid in details:
                term["gemini"] = details[tid]
            records[tid] = term
    if set(details) - records.keys():
        raise ValueError("Gemini sense references a missing term")
    return {"terms":list(records.values())}


def key(text):
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def merge(folder, source, target):
    base = {}
    forms = {}
    for path in sorted(folder.glob("*.yaml")):
        if path.name == ADDITIONS:
            continue
        data = yaml.safe_load(path.read_bytes())
        for term in data if isinstance(data, list) else data["terms"]:
            if term["id"] in base:
                raise ValueError(f'Duplicate original ID {term["id"]}')
            base[term["id"]] = dict(term)
            for text in [term["id"], term["en"], *term.get("en_variants", [])]:
                forms.setdefault(key(text), set()).add(term["id"])
    original = set(base)
    additions, details = [], {}
    rows = json.loads(source.read_bytes())["entries"]
    for row in rows:
        en, senses = row["term"], row["senses"]
        matches = set().union(*(forms.get(key(name), set()) for name in [en, *row["aliases"]]))
        if en.casefold() in EXPLICIT:
            matches = {EXPLICIT[en.casefold()]}
        if len(matches) > 1 or matches - original:
            raise ValueError(f"Resolve ambiguity for {en}: {matches}")
        if matches:
            term_id = matches.pop()
        else:
            term_id = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", en).lower().replace("'", "")).strip("-")
            if not term_id or term_id in base:
                raise ValueError(f"Conflicting new ID for {en}")
            kind = KINDS.get(row["category"], "term")
            first = senses[0]
            item = {"id": term_id, "en": en, "zh": first["zh"], "kind": kind, "status": "proposed",
                    "source": "Gemini 本地翻译术语库", "highlight": kind == "term" and len(senses) == 1}
            if row["aliases"]:
                item["en_variants"] = row["aliases"]
            if first["allowed_variants"]:
                item["zh_variants"] = first["allowed_variants"]
            if first["when_to_use"] or row["notes"]:
                item["note"] = first["when_to_use"] or row["notes"]
            if first["domain"]:
                item["domain"] = first["domain"]
            additions.append(item)
            base[term_id] = item
        if term_id in details:
            raise ValueError(f"Two source records for {term_id}")
        details[term_id] = row
    claimed = {}
    for term_id, term in base.items():
        for form in [term["zh"], *term.get("zh_variants", []), *term.get("zh_avoid", [])]:
            claimed.setdefault(key(form), set()).add(term_id)
    for term in additions:
        if "zh_variants" in term:
            variants = [f for f in term["zh_variants"] if claimed[key(f)] == {term["id"]}]
            if variants:
                term["zh_variants"] = variants
            else:
                del term["zh_variants"]
    folder.joinpath(ADDITIONS).write_text("# Gemini 本地术语库新增词条，首选译名待审。\n" +
        yaml.safe_dump(additions, allow_unicode=True, sort_keys=False, width=120), encoding="utf8")
    def write(path, obj):
        path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    write(folder / SENSES, {"source": "Gemini 本地翻译术语库", "entries": details})
    exported = read_canonical(folder)
    write(target, {**exported, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest()})
    return {"original":len(original), "gemini":len(rows), "senses":sum(len(t["senses"]) for t in rows),
            "matched":len(rows)-len(additions), "added":len(additions), "total":len(exported["terms"])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for arg in ("folder","source","target"):
        parser.add_argument(arg, type=Path)
    print(json.dumps(merge(**vars(parser.parse_args()))))
