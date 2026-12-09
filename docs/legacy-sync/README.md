# Syncing beta updates to the legacy site

This guide is written for an AI coding agent of any strength, and for people. Follow the steps in
order and run the commands as written. Do not improvise: when a step says STOP, stop and report.

- **Beta**: this repository (`gzjwyg/Rationalist-Website-Internal-Beta`). The reading frontend is
  in `site/`, and the beta's own server is in `gateway/`.
- **Legacy**: `gzjwyg/Rat-webs`. Its frontend is also in `site/`, and its backend is in `server/`.

## 1. What you need to know first

The beta's `site/` began as a copy of the legacy `site/` (beta commit `4c65f67`). After that the
beta **removed** many features: Ask, the feed home page, comments, XP and levels, the lab, the
trainer and more. The legacy site **keeps all of them**. So:

- Never copy a beta file over a legacy file. Never apply a beta commit directly.
- Changes go across as **ported units**: one small change at a time, rewritten to fit the legacy
  code and tested with the legacy checks.
- The units ported so far are ready as patch files in [`patches/`](patches/). They were made and
  tested against legacy commit `c44a60d` (2026-12-03). You only need to apply them (sections 3 to
  6). Section 8 explains how to make new ones later.

Legacy rules (from its `AGENTS.md`) that apply to you:

| Path in legacy | You may |
|---|---|
| `site/` | Change it. You are working as the frontend agent. |
| `examples/` and `docs/CONTENT_FORMAT.md` | Change only what a patch changes. |
| `server/`, `api/` | **Never** change them. They belong to the backend agent. |
| `content/`, `glossary/`, `rights/` | **Never** change them. They belong to the translation team. |

The legacy `AGENTS.md` also requires the following:

- Code, comments and commit messages are in English. Text that readers see is in Simplified
  Chinese.
- No backup files (`*.bak`, `*_old.*`, `old/` …).
- Delete code that a change makes unused.
- Each PR does one thing completely.

## 2. Set up the legacy checkout

You need git, Node 22 and network access to the npm registry. Replace the paths if yours differ.

```bash
git clone https://github.com/gzjwyg/Rat-webs.git ~/rat-webs
```

```bash
git -C ~/rat-webs config user.name "Your Name"
```

```bash
git -C ~/rat-webs config user.email "you@example.com"
```

Set `BETA` to the path of this repository's checkout:

```bash
export BETA=~/Rationalist-Website-Internal-Beta
```

Find legacy's default branch, the one PRs merge into. It is not called `main`: on 2026-12-09
it was `claude/loving-ritchie-rqrzcu`. Do not guess it; read it:

```bash
export LEGACY_MAIN=$(git -C ~/rat-webs symbolic-ref --short refs/remotes/origin/HEAD | sed 's#^origin/##') && echo $LEGACY_MAIN
```

Every `$LEGACY_MAIN` below means that branch. Check that its history contains the base the
patches were made on:

```bash
git -C ~/rat-webs merge-base --is-ancestor c44a60d origin/$LEGACY_MAIN && echo base-ok
```

If it does not print `base-ok`, STOP and report: the default branch does not contain the commit
the patches were made on, so they must be made again (section 8).

Check that legacy is healthy **before** you change anything. This also installs its
dependencies:

```bash
git -C ~/rat-webs checkout $LEGACY_MAIN && git -C ~/rat-webs pull --ff-only
```

```bash
$BETA/docs/legacy-sync/sync.sh check ~/rat-webs
```

Every line must end in `ok`. If one fails here, the problem is already in legacy. STOP and report
the output, and do not apply any patch.

## 3. Apply the patches, one pull request at a time

Each group below is one pull request. Open them **in this order**. Start a group only after the
previous group's PR is merged, because later patches build on earlier ones.

| PR | Patches | Title for the PR | What readers get |
|---|---|---|---|
| 1 | 0001 | Long-press paragraph menu on chapters; 待核对 status | The two changes the beta had at its start: chapters open the paragraph menu by long-press, and the new status 待核对 |
| 2 | 0002–0008 | Reading typography and reader polish | Justified Chinese text with autospace; compact forum-post headers; reading times in hours; the title in the reading bar; `#` section links; stacked pager cards on phones; cleaner search excerpts |
| 3 | 0009 | Search palette | Search from any page with `/`, Ctrl+K or the header field |
| 4 | 0010–0012 | Link colours, folded transcripts, rights links | Links coloured by where they lead; podcast transcripts in timed parts; links to rights evidence and licences |
| 5 | 0013–0014 | Shelves and update pages | 文库 split into AI 相关 / 日常; 小说 split into 短篇 / 中篇 / 长篇; the pages 最近更新, 功能更新 and 路线图 |

For each group, do the following. The example is PR 2, with patches 2 to 8.

**a. Start a branch from the newest default branch:**

```bash
git -C ~/rat-webs checkout $LEGACY_MAIN && git -C ~/rat-webs pull --ff-only
```

```bash
git -C ~/rat-webs checkout -b beta-sync/2-reading
```

**b. Apply the group's patches.** Give the first and last patch number. The script applies them
one by one and runs all legacy checks after each one:

```bash
$BETA/docs/legacy-sync/sync.sh apply ~/rat-webs 2 8
```

- It ends with `Done: … every check passed.` → go on to step c.
- It prints `STOP: …` → go to section 4.

**c. Look at the result in a browser** (section 5).

**d. Push and open the PR:**

```bash
git -C ~/rat-webs push -u origin beta-sync/2-reading
```

Open the PR against `$LEGACY_MAIN` (GitHub proposes it, because it is the default branch). Use the title from the table above. Write the description from
section 6.

## 4. When the script stops

### "A patch does not apply"

This means legacy changed the same lines after `c44a60d`. Git has left the patch half-applied,
with conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) in the files it could not merge. (Git's
own message may say `Patch failed at 0001`: it counts each run from 1. The patch number that
matters is the one in the `STOP` line.)

1. List the files that have conflicts:
   ```bash
   git -C ~/rat-webs diff --name-only --diff-filter=U
   ```
2. Read the patch to see what it intends: `less $BETA/docs/legacy-sync/patches/00NN-*.patch`. Its
   commit message says what the change is for.
3. In each conflicted file, keep **both** sides:
   - **Keep:** legacy's newer code.
   - **Add:** the patch's change, on top of legacy's code.

   Never delete legacy code to make a patch fit.
4. Remove every conflict marker. Then run:
   ```bash
   git -C ~/rat-webs add -A && git -C ~/rat-webs am --continue
   ```
5. Run the checks for this patch yourself:
   ```bash
   $BETA/docs/legacy-sync/sync.sh check ~/rat-webs
   ```
6. Continue with the next patch, using the command the script printed when it stopped (for
   example `sync.sh apply ~/rat-webs 5 8`).

If you cannot tell how to combine the two sides, undo this patch, then STOP and report which patch
and which file. The group's earlier patches stay committed; do not push the branch.

```bash
git -C ~/rat-webs am --abort
```

### "The checks fail"

The patch is committed, but a check fails. The script prints the last 40 lines of the failing
check.

- **`typecheck` or `build:demo` names a file and line:** legacy code that the patch did not expect
  uses something the patch changed. Fix that place in the smallest way that keeps the patch's
  intent. Then run the checks:
  ```bash
  $BETA/docs/legacy-sync/sync.sh check ~/rat-webs
  ```
  Commit the fix as its own commit, with a message that says which patch it adapts. Then continue
  with the next patch number.
- **`test` fails:**
  - If the failing test came with the patch, the patch does not fit the newer legacy code. STOP
    and report.
  - If it is a legacy test, the patch broke legacy behaviour. Undo the patch:
    ```bash
    git -C ~/rat-webs reset --hard HEAD~1
    ```
    Then STOP and report.
- **`check:content`:** the patch changed how content is read. STOP and report. Never edit
  `content/` to make it pass.
- **`check:boundaries`:** an import crosses a module boundary. STOP and report.

Do not try more than two fixes for the same failure. After that, STOP and report what you tried.

## 5. Look at it in a browser

The checks cannot see layout. After each group, build the demo site and serve it:

```bash
cd ~/rat-webs/site && npm run build:demo && python3 -m http.server 4321 --directory dist
```

Open `http://localhost:4321`. Check at a desktop width (about 1280px), a narrow desktop (about
1000px) and a phone (about 390px). The only console error you should see is a 404 for
`/api/companion/…`, because the static server has no backend.

| After PR | Open | You should see |
|---|---|---|
| 1 | `/fiction/lighthouse/001/` | A hint about long-press under the title; right-click a paragraph and the paragraph menu opens |
| 2 | `/library/rich-content-sample/` | Justified text; once the title scrolls away, it appears in the reading bar; hovering a heading shows `#` at its left |
| 2 | `/fiction/` | 已译 N 章 · 约 N 字 on the card |
| 3 | any page, then press `/` | The search dialog opens. Type 贝叶斯: terms first, then articles. ↑ ↓ Enter work, and Esc closes it. At 1000px the header shows only the magnifier, and the navigation is not cut off |
| 4 | `/library/rich-content-sample/`, section 链接 | A blue link (this site), a purple link with ↗ (external) and green dotted terms; Aa shows the legend |
| 4 | `/podcasts/thinking-out-loud/001-calibration/` | The transcript in a part headed `0:00 …`; `#p-3` in the address opens it |
| 5 | `/library/` and `/fiction/` | Tabs 全部 / AI 相关 / 日常 and 全部 / 短篇 / 中篇 / 长篇 with counts; `?section=ai` and `?length=short` open one tab |
| 5 | `/updates/`, `/updates/features/`, `/updates/roadmap/` | A timeline of days, the changelog and the roadmap; links to them in the footer |

Stop the server with Ctrl+C. Before you push, run `git -C ~/rat-webs status`: it must be clean
(`dist/` is ignored).

## 6. The PR description

Use this outline for every PR. Fill in the parts in brackets.

```markdown
Ports beta changes to the legacy frontend: [what readers get, from the table in section 3].

Patches [N–M] from the beta repository, docs/legacy-sync/patches/. Each commit names the beta
commit it comes from on its last line ("Beta: …").

Changed: site/ [and examples/, docs/CONTENT_FORMAT.md if the group touches them]. No change to
server/, api/, content/, glossary/ or rights/.

Checks: check:content (with and without examples), typecheck, check:boundaries, test and
build:demo pass after every commit. Looked at [pages] at 1280, 1000 and 390px.

[Adaptations: any fix you committed in section 4, or "none".]
```

PR 5 must also list these points for the owner:

- **Roadmap:** `site/src/data/roadmap.yaml` is the project plan as the beta shows it. Please
  confirm it, or edit it, for this site.
- **Changelog:** `site/src/data/changelog.yaml` describes these ports for this site's readers.
- **Novel length is optional here:** in the beta, `length` is required in `work.yaml`. Here a
  work without `length` is listed under 全部 (heading 其他), and `check:content` warns. The
  translation team should add `length` to each `content/fiction/*/work.yaml`: `short` (up to
  30,000 Chinese characters), `medium` (30,000–100,000) or `long`.
- **Optional, for the deploy owner:** the beta gateway now compresses pages and caches
  `/_astro/` files for a year. On legacy, the same comes from nginx: `gzip on` for HTML, CSS, JS,
  JSON and SVG, and `Cache-Control: public, max-age=31536000, immutable` on `/_astro/`. This is a
  note only. Do not change server or nginx config yourself.

## 7. What is never ported

| Beta change | Why not |
|---|---|
| Everything in `gateway/` (proofreading, one-click flags, catalogue pages, dashboard, admin, invite sessions, compression) | The beta's own server. Legacy's backend is `server/`, which belongs to the backend agent. |
| `5348e73`: the removal of Ask, the feed, comments, XP, lab, trainer and others; the new home page and header | The owner decides this, not a sync. Legacy keeps these features. |
| `3a18f20`, `5b8fd2e`, `9b9eba7`: the paragraph menu on every kind of page, with 校对 and 报告问题 acts | They need the beta gateway's proofreading and flag endpoints. Legacy has its own report flow through `server/`. |
| Beta `content/` changes (Planecrash, sample text) | Legacy content belongs to the translation team. |
| Beta `site/src/data/changelog.yaml` entries | They describe the beta. Legacy has its own changelog, written for its readers. |
| The beta's 最近更新 link in the header | The legacy header is full. Legacy links the update pages from the footer instead. |

## 8. Making the next patches (when the beta has changed again)

Do this in a separate scratch checkout of legacy, never in one you will push from by accident.

**a. Find the new beta changes.** The last synced beta commit is in section 9. `<BETA_BRANCH>` is
the beta branch that holds the newest reviewed work: `main` once the owner has merged it, or the
working branch the beta site runs from (ask the owner if you are not sure). On 2026-12-09 it was
`claude/confident-allen-7758ue`, ahead of `main`.

```bash
git -C $BETA fetch origin && git -C $BETA log --reverse --format='%h %an %s' <LAST_SYNCED>..origin/<BETA_BRANCH> -- site/ docs/CONTENT_FORMAT.md
```

**b. Sort each commit** with section 7, and with these rules:

| The beta commit … | Then |
|---|---|
| touches only `gateway/`, or only `site/src/data/changelog.yaml` | skip it |
| removes a feature, or changes the home page or header layout | skip it, and list it for the owner |
| needs a `gateway/` endpoint (look for `fetch('/…` to a path the legacy `api/openapi.yaml` lacks) | skip it, and list it for the owner |
| changes reading, typography, search, lists, or the update pages | port it |

**c. Port one unit at a time.** A unit is one reader-visible change.

1. In legacy, start from the last commit of the previous batch (or `$LEGACY_MAIN` after it merged):
   ```bash
   git -C ~/scratch-rat-webs checkout -b next-sync
   ```
2. Read the change:
   ```bash
   git -C $BETA show <sha> -- site/src/path/to/file
   ```
3. Find the same code in legacy. Search for a distinctive line from the diff's context, not
   for a line number:
   ```bash
   grep -rn "a distinctive line" ~/scratch-rat-webs/site/src
   ```
   - If the change is already there, skip it.
   - If legacy's file is otherwise the same as the beta's was, try:
     ```bash
     git -C $BETA show <sha> -- site/src/path/to/file > /tmp/unit.diff
     git -C ~/scratch-rat-webs apply --3way /tmp/unit.diff
     ```
   - If that fails, make the same change by hand, at the place you found.
   - A whole new file (a new script or component) can be copied, then adapted. Check its
     imports exist in legacy.
4. Adapt it to legacy:
   - Legacy pages use `class="wrap"` or `class="narrow"`; the beta's `column` does not exist
     there.
   - Legacy keeps features the beta removed, so keep their code paths (for example the
     listening credit in `scripts/reader/podcast.ts`).
   - A rule that would make the team's existing content fail must become a warning.
5. Run the checks and look at the pages (section 5):
   ```bash
   $BETA/docs/legacy-sync/sync.sh check ~/scratch-rat-webs
   ```
6. Commit with an English message. The subject says what readers get. The body says how it
   differs from the beta, if it does. The last line is `Beta: <sha>`.

**d. Export the batch** over the old patch files, once the previous batch has been applied to
legacy:

```bash
git -C $BETA rm -q docs/legacy-sync/patches/*.patch
```

```bash
git -C ~/scratch-rat-webs format-patch --zero-commit --no-signature <LEGACY_BASE>..next-sync -o $BETA/docs/legacy-sync/patches
```

**e. Test the batch from a fresh clone.** Use a new branch on a fresh clone of legacy at
`<LEGACY_BASE>`, then run `sync.sh apply` on it. Every patch must end in `ok`.

**f. Update this file:**

- The table in section 3.
- The checks in section 5.
- The base commit `c44a60d` everywhere in this file.
- The record in section 9.

## 9. Sync record

| Date | Beta commits covered (`site/`) | Legacy base | Patches | State |
|---|---|---|---|---|
| 2026-12-09 | `4c65f67`..`d0116bb` | `c44a60d` | 0001–0014 | Ready. Applied with `sync.sh apply` to a fresh clone at `c44a60d`: every check passed after every patch. Not yet applied to legacy |

Last synced beta commit: **`d0116bb`**, on the beta branch `claude/confident-allen-7758ue` (not
yet merged into the beta's `main` on 2026-12-09). When a batch is merged into legacy, change its state to
"Merged in legacy PRs #…", using the PR links.

Where each patch comes from:

| Patch | Beta commit | Legacy files |
|---|---|---|
| 0001 | `4c65f67` (start snapshot) | `components/Reader.astro`, `scripts/reader/{chapter-press,menu,selection}.ts`, `scripts/store.ts`, `styles/reader.css`, `lib/content/types.ts`, `lib/ui.ts`, `lab/archive/*`, `scripts/feed/cards/piece.ts`, `docs/CONTENT_FORMAT.md` |
| 0002–0005 | `72f2f64` | `styles/{global,reader}.css`, `lib/content/load/piece.ts`, `lib/ui.ts`, `components/{Reader,PieceCard}.astro`, `scripts/reader/progress.ts`, `scripts/preview.ts`, fiction pages |
| 0006–0009 | `d0116bb` | `components/Reader.astro`, `styles/*.css`, `scripts/reader/share.ts`, `scripts/{search,palette,shortcuts}.ts`, `pages/search.astro`, `layouts/Base.astro` |
| 0010 | `308a208` | `lib/content/rich.ts`, `components/Reader.astro`, `layouts/Base.astro`, `pages/about.astro`, `styles/*.css` |
| 0011 | `043d973` | `components/{Reader,ReadingBlocks}.astro`, `scripts/reader/{context,podcast,progress}.ts` |
| 0012 | `13572aa` | `components/Reader.astro` |
| 0013 | `307680a` | `lib/content/shelves.ts`, loaders, `pages/{library,fiction}/…`, `components/PieceCard.astro`, `styles/global.css`, `examples/`, `docs/CONTENT_FORMAT.md` |
| 0014 | `5348e73`, `308a208`, `043d973`, `3a18f20`, `d0116bb` | `lib/updates.ts`, `data/*`, `components/Update*.astro`, `pages/updates/**`, `lib/ui.ts`, `layouts/Base.astro`, `styles/global.css` |

All paths under `site/src/` unless they start with `docs/` or `examples/`.
