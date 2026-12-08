"""Server-rendered, shareable pages of catalogue results."""
from html import escape
from urllib.parse import parse_qsl, urlencode

PAGE_SIZE = 25


def option(value, label, current):
    selected = " selected" if value == current else ""
    return f'<option value="{escape(value, quote=True)}"{selected}>{escape(label)}</option>'


def filters(params, allowed):
    result = {}
    for key, values in allowed.items():
        value = params.get(key, "").strip()
        if key == "q":
            value = value[:180].strip()
        if value and (values is None or value in values):
            result[key] = value
    return result


def detail_url(path, context):
    return path + ("?" + urlencode({"list":context}) if context else "")


def return_context(raw, allowed):
    if len(raw) > 4096:
        return ""
    fields = {k:v for k,v in parse_qsl(raw) if k in allowed and 0 < len(v) <= 180}
    return urlencode(fields)


class Listing:
    def __init__(self, path, query, requested, matches):
        self.path, self.query = path, query
        self.count = len(matches)
        self.pages = max(1, (self.count + PAGE_SIZE - 1) // PAGE_SIZE)
        number = int(requested) if requested.isascii() and requested.isdigit() and len(requested) <= 9 else 1
        self.page = max(1, min(number, self.pages))
        self.first = (self.page - 1) * PAGE_SIZE
        self.items = matches[self.first:self.first + PAGE_SIZE]

    def url(self, number):
        query = dict(self.query)
        if number != 1:
            query["page"] = number
        return self.path + ("?" + urlencode(query) if query else "")

    def detail(self, path):
        return detail_url(path, self.url(self.page).partition("?")[2])

    def navigation(self):
        if self.pages == 1:
            return ""
        def link(number, label, rel=""):
            relationship = f' rel="{rel}"' if rel else ""
            return f'<a href="{escape(self.url(number), quote=True)}"{relationship}>{label}</a>'
        links = []
        if self.page > 1:
            links.append(link(self.page - 1, "上一页", "prev"))
        numbers = sorted({1, self.pages, *range(max(1, self.page-1), min(self.pages, self.page+1)+1)})
        prior = 0
        for number in numbers:
            if number > prior+1:
                links.append('<span aria-hidden="true">…</span>')
            links.append(f'<span aria-current="page">{number}</span>' if number == self.page else link(number,str(number)))
            prior = number
        if self.page < self.pages:
            links.append(link(self.page + 1, "下一页", "next"))
        return '<nav class="list-pages" aria-label="结果分页" data-no-prefetch>'+"".join(links)+'</nav>'

    def results(self, rows, *, total, unit, css, count_id, empty, tools="", data=None):
        count = f'{self.count} {unit}' if self.count == total else f'{self.count} / {total} {unit}'
        if self.items and self.pages > 1:
            count += f' · 显示第 {self.first+1}–{self.first+len(self.items)} {unit}'
        content = f'<ul class="{css}">{"".join(rows)}</ul>' if self.items else f'<p>{empty}</p>'
        extra = "".join(f' data-{k}="{escape(v, quote=True)}"' for k, v in (data or {}).items())
        return (f'<div id="list-results" data-url="{escape(self.url(self.page), quote=True)}"{extra}>'
                f'<div class="rw-actions"><output id="{count_id}" aria-live="polite">{count}</output>{tools}</div>'
                f'{content}{self.navigation()}</div>')
