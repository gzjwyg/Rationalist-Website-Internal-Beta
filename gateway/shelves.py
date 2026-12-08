"""The library's two halves, AI 相关 and 日常, for archive translations.

An archive item may say `section: ai | daily`; otherwise its topic tags decide. The reading site
applies the same rule to its own articles (site/src/lib/content/shelves.ts AI_TOPIC): keep the two
patterns in step.
"""
import re

SECTIONS = {"ai": "AI 相关", "daily": "日常"}
AI_TOPIC = re.compile(r"(^|[^a-z])(ai|agi|llms?)([^a-z]|$)|人工智能|机器学习|超级智能|对齐|alignment|machine learning"
                      r"|superintelligence|interpretability", re.I)


def section_of(declared, topics):
    if declared in SECTIONS:
        return declared
    return "ai" if any(AI_TOPIC.search(t) for t in topics) else "daily"
