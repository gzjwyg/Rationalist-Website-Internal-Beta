"""Group a public transcript without rewriting its time-coded paragraphs."""
from bs4 import BeautifulSoup


def clock(milliseconds):
    seconds = int(milliseconds) // 1000
    minutes, s = divmod(seconds, 60)
    h, m = divmod(minutes, 60)
    return f"{h}:{m:02}:{s:02}" if h else f"{m}:{s:02}"


def fold_transcript(markup):
    doc = BeautifulSoup(markup, "html.parser")
    if doc.select_one("details[data-transcript-part]"):
        return markup

    def fold(cues, title):
        if not cues:
            return
        details = doc.new_tag("details", attrs={"class":"transcript-part","data-transcript-part":""})
        summary = doc.new_tag("summary")
        start = doc.new_tag("time")
        start.string = clock(cues[0]["data-ms"])
        label = doc.new_tag("span")
        label.string = title
        summary.extend([start, label])
        details.append(summary)
        cues[0].insert_before(details)
        for cue in cues:
            details.append(cue.extract())

    for chapter in doc.select("section.chapter"):
        cues = chapter.select("p.cue[data-ms]")
        if not cues:
            continue
        heading = chapter.find(["h2","h3","h4"], recursive=False)
        fold(cues, heading.get_text(" ",strip=True) if heading else "台词")
        if heading:
            heading.decompose()
    # Older and small episodes can have flat cues without editorial headings.
    loose = [c for c in doc.select("p.cue[data-ms]") if not c.find_parent("details")]
    while loose:
        first = int(loose[0]["data-ms"])
        end = next((i for i,c in enumerate(loose[1:12],1) if int(c["data-ms"])-first >= 300_000), min(12,len(loose)))
        cues, loose = loose[:end], loose[end:]
        span = cues[0].select_one(".cue-text")
        text = span.get_text(" ",strip=True) if span else ""
        fold(cues, text[:30]+("…" if len(text)>30 else "") or "台词")
    for attr in ("src","href"):
        for asset in doc.select(f'[{attr}^="/podcasts/assets/player-v1."]'):
            asset[attr] = asset[attr].split("?",1)[0] + "?v=2"
    return str(doc)
