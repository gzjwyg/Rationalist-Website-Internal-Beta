"""Build the three explicitly public podcast pages using the same player as the beta site."""
from html import escape
from pathlib import Path
import re
import shutil
from urllib.parse import urlsplit

import yaml
from bs4 import BeautifulSoup

from transcript import fold_transcript


def page(title, body, player=False):
    script = '<script src="/podcasts/assets/player-v1.js" defer></script>' if player else ""
    return (f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{title} · 理性文库</title><link rel="stylesheet" href="/podcasts/assets/player-v1.css">'
            f'{script}</head><body><header class="site-head"><div><a class="brand" href="/">理性文库</a>'
            f'<a href="/podcasts/">播客</a></div></header><main>{body}</main></body></html>')


def render(content, web, show, episode, dest):
    if not all(re.fullmatch(r"[a-zA-Z0-9_-]+", slug) for slug in (show, episode)):
        raise ValueError("播客路径需使用栏目和单集的 slug")
    show_data = yaml.safe_load((content / show / "show.yaml").read_bytes())
    ep = yaml.safe_load((content / show / episode / "meta.yaml").read_bytes())
    show_url = f"/podcasts/{show}/"
    url = f"{show_url}{episode}/"
    doc = BeautifulSoup((web / url.strip("/") / "index.html").read_bytes(), "html.parser")
    blocks = doc.select(".blocks > .blk[data-start]")
    starts = [int(float(block["data-start"]) * 1000) for block in blocks]
    seconds = 0
    for part in str(ep["duration"]).split(":"):
        seconds = seconds * 60 + int(part)
    if not starts or starts != sorted(set(starts)) or starts[0] < 0 or starts[-1] >= seconds * 1000:
        raise ValueError("播客台词的时间须递增，且位于单集时长内")
    for name in ("player-v1.css", "player-v1.js"):
        shutil.copyfile(Path(__file__).parent / "player" / name, dest / name)
    audio = ep["audio_url"]
    if audio.startswith("/") and not audio.startswith("//"):
        asset = (web / audio.lstrip("/")).resolve()
        if not asset.is_relative_to(web.resolve()) or asset.suffix.lower() != ".mp3":
            raise ValueError("本地音频需为静态目录内的 MP3 文件")
        shutil.copyfile(asset, dest / "sample.mp3")
        audio = "/podcasts/assets/sample.mp3"
    elif urlsplit(audio).scheme != "https" or not urlsplit(audio).hostname:
        raise ValueError("远程音频需要 HTTPS 地址")
    title, program = escape(ep["title"]), escape(show_data["title"])
    card = (f'<article class="episode-card"><h2><a href="{url}">{title}</a></h2>'
            f'<p>{escape(ep.get("summary", ""))}</p><p class="meta">{program} · {escape(str(ep["duration"]))}</p></article>')
    (dest / "catalog.html").write_text(page("播客", f"<h1>播客</h1>{card}"), encoding="utf8")
    intro = escape(show_data.get("description", ""))
    (dest / "show.html").write_text(page(program, f"<h1>{program}</h1><p>{intro}</p>{card}"), encoding="utf8")
    cues = []
    active_part = None
    for i, (block, start, end) in enumerate(zip(blocks, starts, starts[1:] + [seconds * 1000])):
        part = block.find_parent("details", attrs={"data-transcript-part":True})
        if part is not active_part:
            if active_part is not None:
                cues.append("</section>")
            if part is not None:
                label = part.select_one("summary [data-part-title]")
                cues.append(f'<section class="chapter"><h3>{escape(label.get_text(strip=True) if label else "台词")}</h3>')
            active_part = part
        text = escape(block.select_one(":scope > .zh").get_text().strip())
        m, s = divmod(start // 1000, 60)
        cues.append(f'<p id="cue-{i+1}" class="cue" data-ms="{start}" data-end-ms="{end}">'
                    f'<button type="button" data-jump="{i}" aria-label="从 {m}:{s:02} 收听">{m}:{s:02}</button> '
                    f'<span class="cue-text">{text}</span></p>')
    if active_part is not None:
        cues.append("</section>")
    body = (f'<p class="crumb"><a href="{show_url}">{program}</a></p><h1>{title}</h1><p>{intro}</p>'
            f'<div class="player"><audio id="audio" src="{escape(audio, quote=True)}" controls playsinline preload="metadata"></audio>'
            '<div class="player-options"><label><input id="follow" type="checkbox" checked> 跟随播放滚动</label>'
            '<a href="#transcript">台词</a></div><p id="audio-status" role="status" hidden></p></div>'
            '<h2 id="transcript">同步台词</h2>' + "".join(cues))
    (dest / "episode.html").write_text(fold_transcript(page(title, body, player=True)), encoding="utf8")
