# Public paths contract (G2, version 2)

The master is shared-account: `items.schema.json`, `items.fixture.json`, this file and
`healthz.openapi.yaml`, fingerprinted by `SHARED.json`. Both sites sync and check identical copies.
The account service receives no content, reading history or related-link requests.

`GET /exports/items.json` is public UTF-8 JSON: `{schema_version:2, items:[Item, ...]}`.
Each Item has exactly `id`, `kind` (`library`, `cocoon`, `arena`), `title` (`zh` and `en`,
an unavailable translation is empty), `url` (HTTPS, no credentials), `about`, `uses` and
`updated` (ISO UTC timestamp). IDs are stable within a publisher.

- `about`: 0–3 unique accepted Concept Map IDs: the subjects the item explains or argues.
  The first controls display order only; every subject counts equally for matching.
- `uses`: 0–20 unique accepted IDs: background ideas it relies on without explaining.
- The lists never overlap. Nonempty `uses` requires nonempty `about`. Both empty means
  untagged and produces no links. A passing mention belongs in neither list.
- Only human-confirmed lists are published. Suggestions alone never create links. Library
  confirmation is a reviewed metadata edit; Cocoon confirmation is fingerprinted staff approval;
  Arena confirmation is the explicit operator command. Old `concepts` metadata is refused,
  never silently converted. Stale confirmed IDs are omitted with a warning; if that empties
  `about` while `uses` remains, both lists are published empty with a warning.

`GET /exports/related.json` is
`{schema_version:2, related:{[localItemId]:Item[]}, read_first:{[localItemId]:Item[]}}`.
Item has the exact schema above. Only open Arena issues are indexed; a cached peer reflects
its last successful refresh.

**Related:** candidates from the other site must share at least one `about` ID. Sharing only
`uses` never qualifies. Rank by shared `about` count, shared count across both lists, kind,
then ID; at most three per kind. Untagged items have no links.

**Read first:** Library articles from both the local index and peer index whose `about`
intersects the item's `uses`. Rank by that intersection count, then ID; at most three total.
Exclude the item itself and anything already related. Identical candidates are included once.

Links are built locally at build/publication time. Serving pages never calls the peer.
One bad item (including unknown fields, overlap or uses without about) invalidates an entire
peer index. Peer URLs belong to the configured HTTPS origin. A failed refresh retains the
last good v2 copy; an initially absent copy means no peer links. Reading stays available.
No accounts, authors, readers, counters, comments or history enter these files.

**Clean pre-launch switch:** accept version 2 only, with no v1 compatibility or automatic
field conversion. Discard a cached version-1 peer copy on first use/startup. Links remain empty
until the next successful refresh; local Library background links can still be built. Neither
site is live, so there is no migration of published editor work.

Commons A0 stays opt-in: `COMMONS_EXPORTS=on` **and** an owner-selected `COMMONS_LICENSE`.
When off, `/llms.txt` and `/exports/posts.json` do not exist. The posts envelope is now
`{schema_version:2, license, items:[...]}`; posts carry `about` and `uses`. Nobody exports only
published bilingual post Markdown, public sources and recorded model provenance, never
simulated comments/personas or reader data. Library exports summaries and links, never
translation bodies with separate redistribution rights. No example selects a licence.

The fixture uses Concept Map `examples/` IDs without accepting or modifying concepts.
`source` (Library) is about `bayes-theorem` and uses `conditional-probability`; `discuss`
(Cocoon) is about `bayes-theorem` and is related. `noise` is about `housing-prices`, uses
`conditional-probability` and is not related to source. `primer` (Library) explains
`conditional-probability`, so it is read-first for source and noise. `none` (Arena) is about
`supply-and-demand` and has no links. Both sites run the same fixture.

Server routing stays with Claude in `gzjwyg/deploy`: serve the exact exports paths from the
Library's static output and Nobody's loopback API, never the private cache directory.
Related/read-first page components are Claude's subsequent work, not part of G2 plumbing.
