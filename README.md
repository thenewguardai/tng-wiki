# tng-wiki

**Keep your LLM wiki honest.** A per-claim citation lockfile, drift detection, and code-grounding for Karpathy-style knowledge bases, so an agent-maintained wiki stays trustworthy as it grows instead of silently rotting.

Built by [The New Guard](https://thenewguard.ai). Inspired by [Karpathy's LLM Wiki pattern](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f).

```
npx @thenewguard/tng-wiki init
```

## The Problem It Solves

An LLM-maintained wiki compounds in value, and in risk. Sources update, the agent under-updates on ingest, confidence inflates, and pages quietly drift from what their sources actually say. A wiki you can't trust is worse than no wiki. tng-wiki is the layer that keeps attribution honest as the wiki grows:

- **A per-claim citation lockfile** (`wiki/.tng-wiki.lock.json`) that answers *"which claims changed since a human last verified them?"* - not "which files were touched." Content-hashed and move-aware: it tells a citation that merely shifted line numbers (a safe auto-fix) apart from one whose cited content actually changed (re-verify).
- **A three-layer grounding pipeline** - structural lint (`ground`, zero-LLM), agent-driven semantic re-verification (`⚠️ DRIFT?`), and opt-in authority validation against web sources *or* a local codebase. That last one is built for reverse-engineering / porting / M&A work, where the code is ground truth and the AI-generated PRDs in `raw/` are just hypotheses.
- **Claim-next-to-evidence review** (`cite show`) - every citation printed beside the exact source lines it points at, so a human can verify without hunting.

It scaffolds a fresh wiki in one command, or adopts an existing repo as one. **The CLI makes zero LLM calls** - it verifies structure and configures tools; your agent is the intelligence.

## What You Get Out of the Box

- **Verification toolchain** - the citation lockfile, `ground` / `cite`, the marker lint verbs (`drift`, `stale`, `unsourced`, `unverified`, `orphans`), and `rounds` to run the whole maintenance bundle at once.
- **8 domain templates** - AI Research, Competitive Intel, Publication, Business Ops, Learning, Software Engineering & Architecture, Code Archaeology, or Blank. Each ships a tailored schema, directory layout, and page types.
- **Agent-agnostic schema** - one canonical `AGENTS.md` (kept lean - ~40 always-on lines plus a hand-authored `## Scope`; procedures, grounding protocol, and marker taxonomy load on demand from `.tng-wiki/doctrine/`) with per-agent aliases (`CLAUDE.md`, `.cursorrules`) for Claude Code, OpenAI Codex, Cursor, opencode, hermes-agent, OpenClaw, Aider, and anything that reads the [agents.md](https://agents.md/) convention.
- **Multi-wiki registry** - one user, many wikis. Reach any registered wiki from any directory by slug.
- **Wiki access verbs** - `query`, `read`, `search` (with `--include-raw` deep search), `sources` - plain text by default, `--json` for scripts and MCP.
- **Claude Code skill** - `tng-wiki install-skill` teaches every session the verbs and when to use them. Zero token cost until invoked.
- **MCP server** - `tng-wiki-mcp` ships alongside the CLI for shell-less agents (Claude Desktop, ChatGPT Desktop, web UIs).
- **QMD hybrid search** - optional BM25 + vector + LLM re-rank integration for wikis past ~100 pages.
- **Git + Obsidian ready** - `git init` with initial commit on scaffold; suggests a default path from common Obsidian vault locations.

## Why This Exists

Karpathy described the pattern; dozens of people built scaffolders and plugins around it. The gap nobody filled is *keeping the wiki trustworthy over time* - the failure mode production users named as the real one: the agent under-updates on ingest, pages silently go stale, and nothing tells you which claims drifted. tng-wiki applies a package-lockfile mindset to knowledge claims, so "verified against this source, at this version" becomes a checkable fact instead of a hope.

Its sharpest fit is high-stakes, source-grounded work with fallible inputs - reverse-engineering a codebase, M&A / IP due diligence, porting - where `raw/` holds AI-generated docs that may hallucinate and a real codebase is the ground truth the wiki validates against. It also scaffolds a clean general-purpose research wiki in one command.

## Quick Start

```bash
npx @thenewguard/tng-wiki init
```

The interactive flow walks you through:

1. **Domain** - AI Research, Competitive Intel, Publication, Business Ops, Learning, Software Engineering & Architecture, Code Archaeology, or Blank
2. **Agent** - Claude Code, OpenAI Codex, Cursor, or all three
3. **Location** - where to create the wiki (suggests a default path from common Obsidian locations)
4. **Wiki name**
5. **Integrations** - Git and/or QMD hybrid search
6. **Code authorities** *(Software Engineering, Code Archaeology, and Blank domains)* - register one or more reference codebases as advisory ground truth for [Layer 3B grounding](#3b--code-authorities-local-filesystem). On Code Archaeology the prompt nudges hard, since the whole point of the domain is verifying against real code. Optional; skip on first scaffold and add later by editing `.tng-wiki.json`.

**Non-interactive / agent setup.** Pass `--yes` with flags to scaffold headless (no prompts):

```bash
tng-wiki init --yes --dir ./my-wiki --domain software-engineering --agent claude-code --name "My Wiki" --no-integrations
```

Add `--into-existing` to adopt tng-wiki into a non-empty directory (existing files are preserved, `.gitignore` is merged). `tng-wiki init --help` lists every flag. Code authorities are configured by editing `.tng-wiki.json` afterward.

Then it scaffolds everything:

```
your-wiki/
├── raw/              ← Drop sources here (immutable)
├── wiki/             ← LLM-compiled, LLM-maintained
│   ├── index.md      ← Master table of contents
│   ├── log.md        ← Append-only operations log
│   └── ...           ← Domain-specific directories
├── output/           ← Query results, drafts, slides
├── AGENTS.md         ← Canonical agent operating instructions
├── CLAUDE.md         ← Symlink → AGENTS.md (for Claude Code)
├── .cursorrules      ← Symlink → AGENTS.md (for Cursor)
└── .gitignore
```

Open in Obsidian. Drop your first sources into `raw/`. Then:

```bash
# Claude Code
cd your-wiki && claude "Read AGENTS.md, then ingest the sources in raw/"

# OpenAI Codex
cd your-wiki && codex "Read AGENTS.md, then ingest the sources in raw/"
```

The agent reads the schema, processes the source, builds wiki pages, updates the index, and logs the operation. The CLI gives you the scaffold; the agent runs the workflow.

## Domain Templates

Each template generates a tailored schema with domain-specific page types, directory structures, and workflows.

| Domain | Page Types | Special Features |
|--------|-----------|-----------------|
| **AI / Tech Research** | Entities, protocols, stack layers, opportunities (scored), narratives, timelines, contradictions | Opportunity scoring framework, source quality tiers |
| **Competitive Intel** | Companies, products, markets, SWOT analyses, signals | Signal type taxonomy, SWOT template |
| **Publication** | Everything in AI Research + issue tracking | Issue prep workflow, post-publish loop, editorial calendar |
| **Business Ops** | Projects, decisions, people, processes, retrospectives | Decision tracking, retrospective templates |
| **Learning** | Concepts, people, connections, open questions | Connection pages for non-obvious links |
| **Software Engineering & Architecture** | ADRs (with status lifecycle + supersedes chain), components, systems, patterns, incidents (P0-P3 severity), runbooks, tech debt (impact × effort scored) | ADR template, incident template, component template, severity taxonomy, ownership register, tech-debt scoring grid |
| **Code Archaeology / Reverse Engineering** | Meta pages (glossary, ecosystem, project status, open threads, patterns), frozen deliverables (DISCOVERY / ANALYSIS / DESIGN / NOTES), inbox | Verification-first flow, rejection log, code authorities as ground truth, leads-never-sources firewall |
| **Blank** | Topics | Minimal - structure emerges from content |

## Agent Support

`AGENTS.md` is the canonical schema file - the [agents.md](https://agents.md/) convention is read natively by Claude Code, OpenAI Codex, Cursor, opencode, hermes-agent, OpenClaw, Aider, and others. `tng-wiki init` always writes `AGENTS.md` and creates per-agent filename aliases (symlinks where the filesystem supports them, file copies otherwise) so each agent finds the file it expects to find.

| Agent | File it reads | How `tng-wiki` provides it |
|-------|--------------|----------------------------|
| Claude Code | `CLAUDE.md` | Symlink → `AGENTS.md` |
| OpenAI Codex | `AGENTS.md` | Direct |
| Cursor | `.cursorrules` | Symlink → `AGENTS.md` |
| opencode / hermes-agent / OpenClaw / Aider / others | `AGENTS.md` | Direct |

One schema, every agent. Edit `AGENTS.md`; every alias sees the change.

## Commands

```bash
# Scaffolding
tng-wiki init                       # Scaffold a new wiki (interactive; --yes for headless)
tng-wiki upgrade    [path] [--wiki <slug> | --all] [--domain <d>] [--dry-run] [--json]
                                    # Regenerate schema + doctrine after a CLI update
                                    #   (hand-authored sections survive; see below)
tng-wiki localize   [path] [--wiki <slug>] [--set <name>=<path>]... [--trust <name>]...
                                    # Reconcile a shared wiki with this machine:
                                    #   remap or trust code authorities (see Sharing)
tng-wiki split      --pages <glob|zone> --into <path> --dry-run [--wiki <slug>] [--json]
                                    # Analyze extracting a subset into its own wiki:
                                    #   what moves, which lock entries transplant,
                                    #   which links go cross-wiki (dry-run only)

# Registry
tng-wiki join <git-url> [--path <dir>]   # Onboard this machine to a shared wiki repo
tng-wiki register [path]            # Register an existing wiki
tng-wiki unregister <slug>          # Remove from the registry (files untouched)
tng-wiki list                       # List registered wikis (★ marks default)
tng-wiki set-default <slug>         # Set the default wiki
tng-wiki librarian  [--wiki <slug>] [--set <host> | --set-here | --clear]
                                    # The one machine that files this wiki; others capture

# Wiki access (the verbs your agent will call)
tng-wiki query      [--wiki <slug>] [--json]
tng-wiki read       <page> [--wiki <slug>] [--json]   # path, [[wikilink]], or unique page stem
tng-wiki search     <query> [--wiki <slug> | --all-wikis] [--regex] [--exact] [--limit <n>] [--include-raw] [--include-inbox] [--include-leads] [--json]
tng-wiki sources    [--wiki <slug>] [--uncompiled] [--json]
tng-wiki inbox      [--wiki <slug>] [--json]           # pending _inbox/ captures, every registered wiki

# Grounding + lint (keeping the wiki honest)
tng-wiki ground     [--wiki <slug>] [--page <path>] [--at-ref] [--json]   # structural ground-check
tng-wiki drift      [--wiki <slug>] [--json]                   # ⚠️ DRIFT?      markers
tng-wiki unsourced  [--wiki <slug>] [--json]                   # ⚠️ UNSOURCED?  markers
tng-wiki unverified [--wiki <slug>] [--json]                   # ⚠️ UNVERIFIED? markers
tng-wiki stale      [--wiki <slug>] [--json]                   # ⚠️ STALE?      markers
tng-wiki orphans    [--wiki <slug>] [--json]                   # pages with no inbound wikilinks

# Agent integration
tng-wiki install-skill              # Install the Claude Code skill (~/.claude/skills/tng-wiki)
                                    #   [--force] overwrite  [--uninstall] remove

# Diagnostics
tng-wiki status     [path] [--wiki <slug>] [--json]   # Basic wiki health snapshot
tng-wiki doctor                     # Environment check: agent CLIs, QMD, git
tng-wiki help
```

## Agent onboarding

tng-wiki is built to be driven *by* an agent, so the command surface is self-describing - a session shouldn't have to probe verb-by-verb to work out how to set up or use a wiki:

- **`tng-wiki help --json`** emits the full machine-readable manifest: every command with its flags, args, and examples, plus a copy-pasteable `onboarding` block (create / adopt / register / connect recipes). One call, the whole surface.
- **Every command supports `--help`** (human) and `--help --json` (structured); `tng-wiki help <command>` works too. It's all generated from one spec, so help and the manifest can't drift from what actually runs.
- **`tng-wiki doctor`** reports the environment, the registry, whether the skill is installed, and - most useful for an agent - the **recommended next command** for the current directory (create a wiki, adopt this dir, register, or query an existing one). `--json` for the structured form.
- **`tng-wiki init --yes --dir <path> --domain <d>`** scaffolds without a TTY; **`--into-existing`** adopts a non-empty repo.
- **`tng-wiki install-skill`** teaches every Claude Code session the verbs *and* the setup recipes, so a fresh session never has to probe.

## The Registry - one user, many wikis

`tng-wiki` keeps a user-level registry at `~/.tng-wiki/registry.json` listing every wiki you've scaffolded or registered. `init` adds new wikis automatically; the first becomes the default. Every registered wiki is reachable from any working directory by its slug.

```bash
tng-wiki list
#   ★ ai-research    ai-research         ~/Documents/Obsidian/ai-research-wiki
#     comp-intel     competitive-intel   ~/work/comp-intel-wiki
```

## Sharing a wiki with your team - `localize`

A wiki is a normal git repo, so handing it to a teammate is `git clone` + `tng-wiki register .`. The content, the schema, the citation lockfile - all portable. The one machine-specific thing is `code_authorities` / `lead_archives`: they point at *your* checkouts (`~/w/vso/foglifter-ng`), which a teammate keeps somewhere else, or doesn't have at all.

`tng-wiki localize` reconciles that per machine, writing a **gitignored `.tng-wiki.local.json`** (the committed `.tng-wiki.json` stays canonical for the team - your teammate's local choices never enter shared history):

```bash
tng-wiki localize            # walks each authority: I have it (enter path) / trust as-is / skip
```

For each authority a teammate doesn't have at your path, they choose:

- **I have it** - point at their local path; full local verification resumes (`ground` re-checks every cite).
- **Trust as-is** - accept your recorded verification as truth. This is the key one: the citation lockfile already records *what* was verified and *at which commit*, so a teammate without the code still consumes the knowledge with provenance. `ground` reports `ℹ authority "foglifter-ng": 34 citations trusted, not verifiable here (verified develop@8d280c2)` instead of erroring - the wiki reads as healthy, because for them it is.
- **Skip** - leave it unresolved for now.

Headless / scripted form:

```bash
tng-wiki localize --set foglifter-ng=~/dev/foglifter-ng --trust kpom-legacy
tng-wiki localize --yes --json     # report per-authority state without prompting
```

`tng-wiki doctor` reflects the result: a trusted authority reads healthy ("verification inherited"), a remapped one shows "(local override)". The upshot: a teammate gets the full *find-answers* value of your wiki immediately - `query` / `read` / `search` never needed the authorities - and re-verification is available for exactly the repos they actually have.

## Wiki Access Verbs

These are the commands an agent invokes (via its Bash tool) to read and navigate a wiki. They're intentionally plain-text and line-oriented by default so agents can parse them fluently and Unix tools can pipe them. Every verb accepts `--wiki <slug>` and `--json` (machine-readable structured output for scripts and MCP wrappers).

**Resolution order, every verb the same:** an explicit path argument (where the verb takes one) > `--wiki <slug>` > **the wiki the current directory is inside** (git-style - ancestor directories count, and an unregistered wiki still resolves) > the registered default. Standing inside a wiki and running a bare verb always targets *that* wiki, never a different registered default. The MCP server is the one exception: it has no meaningful cwd, so omitting the `wiki` parameter there means the registered default, as its tool descriptions say.

### `query` - read the wiki's index

Prints `wiki/index.md` for the chosen wiki. An agent's first call when answering any question about the wiki.

```bash
$ tng-wiki query
# AI Research Wiki - Index

_Last updated: 2026-04-15 | Total pages: 23 | Total sources: 41_
...

$ tng-wiki query --wiki comp-intel
# Competitive Intelligence Wiki - Index
...

$ tng-wiki query --json | jq .wiki
"ai-research"
```

### `read` - fetch a specific page

Prints the content of a wiki page by its path relative to `wiki/`. Refuses paths that escape the wiki directory.

```bash
$ tng-wiki read entities/openai.md
---
title: "OpenAI"
type: entity
...

$ tng-wiki read opportunities/wiki-mcp-server.md --wiki ai-research
...
```

### `search` - case-insensitive search across wiki pages

Prints `[wiki] path:line: matching text` (grep-compatible). Use `--regex` for regex patterns. By default searches only compiled `wiki/` content - that's the canonical distilled knowledge.

The query can be a word, a phrase or a whole question. An exact phrase is tried first. When it is nowhere and the query has several words, `search` ranks pages by the words they share with the query (BM25 with Porter stemming; words found in most pages carry no weight; no index and no models) and prints a few lines from each of the best ten, best page first, with a note on stderr. `--limit <n>` changes how many pages; `--exact` turns the fallback off, so no hits means the phrase is nowhere. A single word or identifier (`CVE-2026-0001`) that is nowhere never falls back. In `--json`, `matched` is `exact`, `words` or `none`, and word-ranked hits carry `rank` and `score`.

Pass `--include-inbox` to also search pending `_inbox/` captures (tagged `[inbox]`): knowledge a session wrote down that the librarian has not filed yet. Captures are findable, never citable.

Pass `--include-raw` to **search deep** into archival `raw/` sources as well. Use this when verifying claims, consulting originals, or when a detail might live in uncompiled source material. Each hit is tagged `[wiki]` or `[raw]` so you always know which layer it came from.

```bash
$ tng-wiki search karpathy
[wiki] wiki/narratives/llm-knowledge-bases.md:12: Karpathy described the pattern
[wiki] wiki/timelines/llm-tooling-2026.md:8: Karpathy post catalyzes wave of clones

$ tng-wiki search karpathy --include-raw
[wiki] wiki/narratives/llm-knowledge-bases.md:12: Karpathy described the pattern
[raw]  raw/announcements/2026-04-04-karpathy-llm-knowledge-bases.md:5: "There is room here for an incredible new product..."

$ tng-wiki search "why did the clone wave start" --include-raw
○ no exact match for "why did the clone wave start" - showing the closest pages by the words they share with it, best first (--exact turns this off)
[wiki] wiki/timelines/llm-tooling-2026.md:8: Karpathy post catalyzes wave of clones
[raw]  raw/announcements/2026-04-12-clone-roundup.md:3: A dozen clones started within a week of the post

$ tng-wiki search "v\d+\.\d+\.\d+" --regex --wiki ai-research
[wiki] wiki/entities/anthropic.md:42: Claude 4.6 (released v4.6.0)

$ tng-wiki search karpathy --include-raw --json | jq '.hits | group_by(.source) | map({source: .[0].source, count: length})'
[{"source": "raw", "count": 3}, {"source": "wiki", "count": 2}]
```

### `sources` - list raw source files

Enumerates everything under `raw/` with `compiled` status from frontmatter. `--uncompiled` filters to sources the wiki hasn't ingested yet - useful for an agent to drive the ingest loop.

```bash
$ tng-wiki sources --uncompiled
[uncompiled] raw/announcements/2026-04-15-openai-new-model.md  - OpenAI announces GPT-6
[uncompiled] raw/papers/2026-karpathy-followup.md              - Karpathy on LLM knowledge compounding

$ tng-wiki sources --json | jq '.sources | map(select(.compiled == false)) | length'
2
```

### `inbox` - pending captures across every wiki

Lists what is waiting in each registered wiki's `_inbox/`: path, title (frontmatter or first heading), age in days, the host it was captured on, and any `also:` hints naming other wikis the librarian should consider. This is the triage queue for "anything waiting anywhere?", in one call.

```bash
$ tng-wiki inbox
projects 2 pending
  ● 2026-09-27-webgl-gpu-timer.md - WebGL GPU timers read busy time on laptop GPUs (0d · from laptop)
  ● 2026-09-27-threejs-compileasync.md - three.js compileAsync must bind the composer target (0d · also: shared)
shared 0 pending
```

### `stale` - list pages with `⚠️ STALE?` markers

```bash
$ tng-wiki stale
wiki/entities/anthropic.md    (3 markers)
wiki/opportunities/ide-for-agents.md  (1 marker)
```

### `orphans` - pages with no inbound wikilinks

Lists pages nothing else in the wiki links to (excluding structural pages `wiki/index.md` and `wiki/log.md`). Helpful for linting coverage - a well-connected wiki has few orphans.

```bash
$ tng-wiki orphans
wiki/entities/some-forgotten-entity.md
wiki/opportunities/_scoring-criteria.md
```

## Grounding - keeping the wiki honest over time

LLM-maintained wikis drift. Claims age, sources update, confidence inflates past the evidence, citations go stale. `tng-wiki` ships a three-layer grounding pipeline to catch and reconcile drift without auto-repairing its way into deeper errors.

**Schema invariant:** every wiki page carries a frontmatter `sources:` list of raw paths, and every factual claim cites one of them inline using footnote syntax:

```markdown
---
sources:
  - raw/announcements/2026-anthropic-series-f.md
  - raw/papers/anthropic-origins.md
---

Anthropic raised $8B in Series F.[^raw/announcements/2026-anthropic-series-f.md]
The company was founded in 2021.[^raw/papers/anthropic-origins.md]
```

The `sources:` list is the trust anchor. Every grounding workflow walks it. The four markers (`⚠️ STALE?`, `⚠️ UNSOURCED?`, `⚠️ UNVERIFIED?`, `⚠️ DRIFT?`) are documented with specific resolution actions inside every generated `AGENTS.md` - agents follow those instructions, not a README.

### Two canonical flows

There are two honest ways to run a wiki, distinguished by *when* verification happens:

**Ingest-first (the default).** Compile raw sources into wiki pages, then verify over time. Grounding runs after the fact; the `⚠️` marker taxonomy is the **health surface** - markers accumulate where claims age, drift, or outrun their evidence, and rounds burns them down. Fits when sources are reasonably trusted and speed of compounding matters: research feeds, competitive intel, learning notes.

**Verification-first (the inverse).** Treat every lead claim as a hypothesis: refute the premise first, validate against authorities (web or [code](#3b--code-authorities-local-filesystem)), and distill **only what survives** - typically `[confirmed]` claims - into the wiki. This flow produces near-zero markers by construction, so the health surface moves: the audit artifact is the **rejection log**, a NOTES deliverable (`deliverables/*_NOTES_*.md`) listing every rejected, corrected, or downgraded lead claim with its disposition. Its core argument: *"we verified it" without a list of what failed verification is evidence nothing was looked for.* Fits when the leads themselves are fallible and rigor beats speed: AI-generated PRDs, reverse-engineering, M&A / IP diligence.

The two flows share everything else - same schema invariant, same citation forms, same grounding layers. `tng-wiki rounds` reads both surfaces: marker counts for ingest-first health, plus an informational rejection-log count whenever `deliverables/*_NOTES_*.md` files exist.

### Layer 1 - `ground` (structural, zero-LLM)

```bash
$ tng-wiki ground
wiki/entities/openai.md
  empty_sources: empty or missing frontmatter `sources:`
wiki/entities/anthropic.md
  missing_raw: cited raw file does not exist → raw/papers/deleted.md (line 12)
  undeclared_cite: cited inline but not in frontmatter `sources:` → raw/social/tweet.md (line 8)
  source_updated_after_page: raw source modified after page `updated` (page 2026-02-01, source 2026-04-15)

3 issue(s) across 2 page(s), 47 scanned

$ tng-wiki ground --page entities/openai.md          # scope to one page
$ tng-wiki ground --at-ref                           # resolve code cites at each authority's pinned ref
$ tng-wiki ground --json | jq '.issues | group_by(.issue)'    # structured for agents + scripts
```

Detects structural issues: empty/missing `sources:`, inline citations pointing at non-existent raw files, undeclared citations (inline but not in frontmatter), orphan declarations (frontmatter-only, never cited), raw sources whose last git commit-date (or mtime) is newer than the page's `updated` date, and code-authority problems (`unknown_code_authority`, `missing_code_file`, `excluded_code_file`, `code_line_out_of_range`). Add `--at-ref` to resolve code citations at each authority's pinned git `ref` instead of the working tree - this adds at-ref `missing_code_file`, `code_updated_after_page` (page `updated` predates the file's last commit at the ref), and `code_ref_unresolvable`; default `ground` stays working-tree-based. Skips `wiki/index.md`, `wiki/log.md`, `_`-prefixed template files, and `wiki/meta/*`.

Three findings cover index and convention drift:

- `index_header_drift` - the `wiki/index.md` scaffold header (`_Last updated: <date> | Total pages: <N> | ..._`) disagrees with reality. Page count = all `wiki/**/*.md` except `index.md`, `log.md`, and `_`-prefixed files (`wiki/meta/*` counts); the date drifts when it falls behind the newest page's git last-commit date (mtime fallback). JSON fields: `expected_pages` (header), `actual_pages`, `header_date`, `newest_page_date`, `formula`. Indexes without the scaffold header line are skipped - the check never imposes the header on customized indexes.
- `frontmatter_updated_stale` *(warn-level)* - the page file changed (git last-commit date, mtime fallback) after its frontmatter `updated`, with a 1-day grace window for same-day/timezone noise. JSON fields: `updated`, `last_commit`.
- `prose_internal_ref` *(warn-level)* - an internal page is referenced in prose (`` `page.md` `` inline-code token, or a markdown link to a relative `.md` path resolving to a wiki page) instead of a `[[wikilink]]`. Fenced code blocks, citation markers, and `raw/` / `deliverables/` file paths are exempt. JSON fields: `line`, `matched`, `suggest` (the `[[wikilink]]` to use).

Warn-level findings are hygiene signals, not attribution breaks: they render in a distinct color (cyan instead of yellow), never change exit codes, and `tng-wiki rounds` counts them under `convention` instead of `ground`.

### Layer 2 - semantic re-verification (agent-driven)

Agents re-read raw sources, compare against wiki claims, and emit `⚠️ DRIFT?` markers where they diverge:

```markdown
Claim that may have drifted.[^raw/papers/source.md] ⚠️ DRIFT?
[source: raw/papers/source.md says "released Q2 2026";
 wiki says "released Q1 2026";
 suggested: "released Q2 2026"]
```

The marker is self-contained evidence. Reconcile interactively:

```bash
$ tng-wiki drift
wiki/entities/anthropic.md  (2 markers)
wiki/entities/openai.md  (1 marker)
```

The agent walks each marker with the user - **accept / edit / reject / defer** - and removes it on resolution. Never auto-apply.

The full Layer 2 workflow (triage order, per-claim outcomes, dependency chains between wiki pages, batching etiquette for large runs) is documented in every scaffolded wiki's `.tng-wiki/doctrine/grounding.md`; the always-on `AGENTS.md` carries a compact `## Grounding` summary that points there. Agents follow that guidance directly.

### Layer 3 - authority validation (opt-in)

Two kinds of authority, same semantics. Disagreement surfaces as `⚠️ DRIFT?` with evidence; human reconciles. Never auto-applied.

#### 3A - Web authorities

Agent uses `WebFetch` / `WebSearch` under strict authority rules - never free-range search, which is where confident-wrong creeps in.

**Authority priority**, highest first:

1. URLs cited within the raw source itself (the primary trust chain).
2. Domains listed in the wiki's `.tng-wiki.json` under `trusted_authorities`:

   ```json
   {
     "version": 1,
     "name": "AI Research Wiki",
     "domain": "ai-research",
     "trusted_authorities": ["docs.anthropic.com", "openai.com", "arxiv.org"]
   }
   ```
3. Explicit sources the user names in the ground-check request.

Empty `trusted_authorities` (the default on `init`) means Layer 3A can only reach URLs cited in raw sources. Opt in per-wiki when you want your agent to consult specific authorities automatically.

#### 3B - Code authorities (local filesystem)

Built for reverse-engineering, porting, and M&A / IP-acquisition workflows where `raw/` holds AI-generated PRDs and overview docs (fallible - they hallucinate APIs, invert precedence, miss edge cases) and the actual implementation is the ground truth. Cheaper and often higher-trust than web authorities - local filesystem, no network, no SEO drift.

Configure during `init` - when you pick the **Software Engineering** or **Blank** domain, `tng-wiki init` asks whether you have a reference codebase and walks you through registering each authority (path, name, language, optional git ref). You can also edit `.tng-wiki.json` directly:

```json
{
  "code_authorities": [
    {
      "name": "legacy-app",
      "path": "../customer-portal-v1",
      "description": "Source implementation being ported.",
      "exclude": ["**/*.md", "docs/**", "**/*.test.*", "**/node_modules/**", "**/dist/**"],
      "language": "typescript",
      "ref": "v2.1.0"
    }
  ]
}
```

The optional `ref` field pins reads to a specific git ref (branch, tag, or commit SHA) - useful when the source repo is actively evolving and you want grounding to be deterministic. The agent reads via `git show <ref>:<file>` rather than the working tree, so a stashed change or branch switch on the source repo can't contaminate the wiki. Leave `ref` unset (or remove the field) to read the working tree directly.

Inline citation form, GitHub-style `#L` anchor (clickable in VS Code, jumps to the line):

```markdown
The login flow uses OAuth2 implicit grant - no PKCE parameters sent.[^raw/prd-auth.md][^code:legacy-app/src/auth/oauth.ts#L42-L58]
```

Frontmatter `sources:` declares the authority alongside raw paths:

```yaml
sources:
  - raw/prd-auth.md
  - code:legacy-app
```

Scope during grounding is implementation-only - the agent disregards comments, docstrings, JSDoc, and any markdown/text files inside the authority tree, even ones the `exclude` globs didn't catch. Comments rot; the AI docs in `raw/` already did; the implementation is what the code *does*.

Extended `⚠️ DRIFT?` marker format when a code authority is involved:

```
⚠️ DRIFT? [source: raw/prd-auth.md says "OAuth2 with PKCE";
           code: legacy-app/src/auth/oauth.ts#L42-L58 shows "implicit flow, no code_challenge parameter sent";
           wiki says "OAuth2 with PKCE";
           suggested: "OAuth2 implicit flow - legacy-app does not implement PKCE"]
```

Code authorities are **advisory**, not absolute - disagreement always surfaces as `⚠️ DRIFT?` for human reconcile, never auto-applied. Structural checks (`tng-wiki ground`) catch code-authority failure classes: `unknown_code_authority` (cited authority not registered), `missing_code_file` (cited file path doesn't exist), `excluded_code_file` (cite targets a path the authority's `exclude` globs skip), and `code_line_out_of_range` (the `#L` anchor exceeds the file). With `tng-wiki ground --at-ref`, citations resolve at each authority's pinned `ref` instead of the working tree, adding `code_updated_after_page` and `code_ref_unresolvable`.

Full workflow lives in `AGENTS.md → ### Grounding → Layer 3`. The Software Engineering & Architecture template ships a scaffolded example ADR (`wiki/decisions/_adr-code-authority-example.md`) showing the full pattern end-to-end.

### Marker lint verbs

```bash
$ tng-wiki stale        # ⚠️ STALE?       (time-based, human/agent-written)
$ tng-wiki unsourced    # ⚠️ UNSOURCED?   (ground Layer 1)
$ tng-wiki unverified   # ⚠️ UNVERIFIED?  (ground Layer 1)
$ tng-wiki drift        # ⚠️ DRIFT?       (Layer 2/3)
```

All accept `--wiki <slug>` and `--json`. Output shape is `path (N markers)` for parity with the existing `stale`/`orphans` verbs.

### Ongoing care - rounds

The wiki is *agent-maintained*, so the unit of interaction is one phrase - **"do your rounds"** - not six verbs you have to remember. Rounds bundles the maintenance loop:

> **Rounds** = ingest anything pending in `raw/` → run `ground` / `orphans` / `unsourced` / `unverified` / `stale` / `drift` → reconcile what's safe and surface the `⚠️` markers that need you → update `index.md` + append a `log.md` entry → report a short summary.

Give your agent the one-liner:

```bash
claude "Read AGENTS.md, then do your wiki rounds"
```

`tng-wiki rounds [--wiki <slug>] [--json]` prints the maintenance dashboard - one count per category, zero-LLM - the anchor cron jobs and agents key off. When [verification-first](#two-canonical-flows) rejection logs exist (`deliverables/*_NOTES_*.md`), it adds an informational count so the audit artifact stays visible. Wikis with an `_inbox/` capture directory get an **inbox items pending triage** row (any file dropped there counts - captures are not markdown-only). The bundle is defined precisely in every scaffolded wiki's `.tng-wiki/doctrine/operations.md` (`## Rounds` - the canonical procedure the schema and the skill both point at) so any session understands the phrase. Wire it to a cadence with the `schedule` skill or cron.

Rounds also reports **ritual meta-health** - the maintenance loop itself can lapse while every marker reads clean. A closing line shows the age of the last `log.md` entry and the wiki repo's own uncommitted churn, and turns yellow only when both signals agree (log stale two weeks or more *and* uncommitted changes present):

```
Ritual: last log entry 27d ago · uncommitted: 5 changed + 8 untracked
```

### Upgrading tng-wiki

```bash
npm i -g @thenewguard/tng-wiki@latest   # every machine that uses the wikis
tng-wiki doctor                          # names what is stale and the next command
tng-wiki upgrade --all                   # one machine per wiki repo (its librarian host); commit + push
tng-wiki install-skill                   # every machine
```

Each release's CHANGELOG entry opens with an "Upgrading" section when there is anything beyond these four commands (for 0.15: adopting the multi-machine flow, and the PATH shim).

### Upgrading a wiki's schema - `upgrade`

A wiki's `AGENTS.md` and `.tng-wiki/doctrine/` are generated, and the generator improves between releases - but wikis accumulate hand-written operating rules that a regen must never destroy. `tng-wiki upgrade` regenerates both without clobbering anything you wrote:

```bash
$ tng-wiki upgrade --dry-run     # report what would change, write nothing
$ tng-wiki upgrade               # the wiki the cwd is inside, else the registered default
$ tng-wiki upgrade --wiki research
$ tng-wiki upgrade --domain code-archaeology   # re-domain while upgrading
$ tng-wiki upgrade --all --dry-run             # every registered wiki on this machine
```

How it preserves your content:

- **Fenced schemas** (any scaffold or upgrade from v0.8.0 on) carry managed markers - `<!-- tng-wiki:schema ... -->` ... `<!-- /tng-wiki:schema -->`. Upgrade replaces only what's between them; anything you added above or below survives byte-for-byte.
- **Pre-fence schemas** get a heading-based merge: any top-level `##` section the generator never owned (your hand-authored contracts, house rules, filing tables) is carried below the new fenced block, in order. Edits made *inside* generated sections are the one thing this can't detect - the previous schema is always backed up to `.tng-wiki/backup/AGENTS.md`, so `git diff` (or the backup) shows exactly what changed before you commit.

Upgrade also refreshes copy-mode alias files (`CLAUDE.md` / `.cursorrules`; symlinks follow automatically, diverged copies are left alone and reported), converts pre-AGENTS.md wikis to the canonical layout, and stamps `schema_version` in `.tng-wiki.json`. `tng-wiki doctor` compares that stamp against the installed CLI and tells you which registered wikis are running an older schema.

## Ambient Cross-Project Access

Once your wiki is registered, it's reachable from any project you're working in. How to plumb it into your agent depends on whether the agent has shell access.

### Terminal agents (Claude Code, Codex, opencode, OpenClaw, hermes-agent)

These can invoke `tng-wiki` directly via their Bash tool. No MCP server, no schema tokens burned per session - the agent pays nothing until it actually uses a verb.

**Claude Code - install the skill (recommended):**

```bash
tng-wiki install-skill
# ✓ Installed tng-wiki skill → ~/.claude/skills/tng-wiki/SKILL.md
```

This writes a Claude Code skill that teaches every future session the verbs and when to use them. Claude Code picks it up within the current session via live change detection (no restart). You can invoke the skill directly with `/tng-wiki` or let Claude load it automatically when your question matches the skill description. Re-run with `--force` to update after an upgrade, or `--uninstall` to remove.

**Other terminal agents** - drop a one-liner in your project's `AGENTS.md`:

```markdown
## Knowledge Base

Your long-term memory is a tng-wiki. Start any research task with
`tng-wiki query` to see the index. Use `tng-wiki search <term>` and
`tng-wiki read <path>` to navigate. Pass `--wiki <slug>` to target
a specific registered wiki (list them with `tng-wiki list`).
```

### Connect another repo to a wiki (automated)

Writing that one-liner by hand into every repo is exactly what `tng-wiki connect` automates:

```bash
tng-wiki connect ~/code/some-app --wiki infra
# ✓ wrote CLAUDE.local.md (added to .git/info/exclude)
```

It writes a managed nudge block into a local agent file (`CLAUDE.local.md` for Claude Code) telling sessions in that repo to **search the wiki before re-deriving** domain knowledge and to **hand keepable output back** to it. The file is added to the repo's `.git/info/exclude` - **not** the tracked `.gitignore` - so it stays per-machine and never enters shared git history (it matters when the repo belongs to a client or team). Re-running updates the block in place; `--remove` deletes it. Set a `description` in the wiki's `.tng-wiki.json` and the nudge will say what the wiki actually covers.

### Shell-less / chat-app agents (Claude Desktop, ChatGPT Desktop, web UIs)

These can only call MCP servers - no Bash. `tng-wiki-mcp` ships alongside `tng-wiki` (same `npm i -g @thenewguard/tng-wiki` installs both) and exposes nine MCP tools: `list_wikis`, `query`, `read`, `search`, `sources`, `inbox`, `stale`, `orphans`, `ground`. Each tool routes through the registry so every wiki you've registered is reachable by slug.

**Claude Desktop** - edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "tng-wiki": {
      "command": "tng-wiki-mcp",
      "args": []
    }
  }
}
```

Restart Claude Desktop. The tools appear under the server name `tng-wiki`.

**Claude Code** (you'd only enable this if you want MCP specifically rather than the direct CLI, which is usually more token-efficient) - `~/.claude/mcp.json`:

```json
{
  "mcpServers": {
    "tng-wiki": { "command": "tng-wiki-mcp" }
  }
}
```

**Codex / opencode / OpenClaw** - each has its own MCP config file (`~/.codex/mcp.json`, `~/.config/opencode/mcp.json`, `~/.openclaw/openclaw.json → mcp.servers`). Same shape.

**Docker MCP Toolkit** - add a custom server pointing at your installed binary. See [Docker's MCP Toolkit CLI docs](https://docs.docker.com/ai/mcp-catalog-and-toolkit/cli/).

> **Why you'd use CLI over MCP when you have the choice:** MCP tool schemas are injected into the agent's context every session. Typical cost is 3-10K tokens for a 7-tool server, paid whether you use it or not. The CLI path pays zero tokens until you invoke a verb. So: use CLI in shell-capable environments, MCP only where CLI isn't reachable.

### Cross-machine (wiki on one box, agent on another)

- **Git sync with roles (recommended)** - see [Multi-machine wikis](#multi-machine-wikis-capture-and-the-librarian-seat) below: one librarian host per wiki, captures from anywhere, `sync` everywhere.
- **SSH + CLI** - `ssh wiki-host "tng-wiki search karpathy --wiki ai-research"` for ad-hoc queries without a full clone.
- **Thin HTTP wrapper** - wrap the CLI in ~50 lines of `http.createServer` if you want multiple remote agents hitting one wiki without SSH.
- **MCP for remote chat-app agents** - same `tng-wiki-mcp` binary; run it on the wiki host and point remote MCP clients at it.

## Multi-machine wikis: capture and the librarian seat

When one wiki repo is cloned on several machines and many agent sessions touch it, give each machine one of two seats ([ADR 0001](docs/adr/0001-capture-to-origin-and-home-librarian.md), [design](docs/design/cross-machine-flow.md)):

- **Librarian seat** - the one host named in the wiki's committed `.tng-wiki.json` (`tng-wiki librarian --set-here`). It triages `_inbox/`, files pages, grounds, locks, and publishes with `tng-wiki sync --push`.
- **Capturer seat** - every other machine. Sessions read and search as usual and add knowledge with `tng-wiki capture`. Compiled-state writes (`ground --update-lock` / `--fix-*`, `graduate`, `dismiss`, `log`, `upgrade`) refuse here unless `--off-host`.

```bash
# any machine, any session: one command, no commit or push decisions
$ tng-wiki capture --wiki research --file /tmp/finding.md
✓ published research/_inbox/2026-09-27-webgl-gpu-timers-lie.md (4f1c2ab)
  the librarian for "research" files it; nothing else to do here

$ tng-wiki capture --file note.md          # no target: prints every wiki's ## Scope and asks

# the librarian host, at the end of rounds
$ tng-wiki sync --push
✓ ~/wikis rebased 3 commits onto 2 commits from upstream, pushed

# every machine, at session start (e.g. a Claude Code SessionStart hook)
$ timeout 20 tng-wiki sync --quiet          # silent unless something arrived or needs attention
```

How `capture` stays conflict-free: it builds the commit on the freshly fetched upstream tip with a private git index and pushes that SHA (retrying if another capture wins the race), so the index and working tree other sessions are using are never touched, and a new uniquely named file cannot conflict. The local clone fast-forwards when it can; if it holds unpublished commits, the capture arrives on the next `sync --push`. A repo with no upstream gets a path-only local commit (`--no-push` forces that). If the remote is unreachable, the capture waits in `~/.tng-wiki/outbox/` and the next `capture` or `sync` publishes it.

Routing: capture to ONE best-fit wiki and name others with `--also`; the librarian fans out. `tng-wiki inbox` shows what is waiting in every wiki.

Adding a machine is one command: `tng-wiki join <git-url>` clones the repo (or adopts an existing clone of the same remote), registers the wikis meant for this host (its sharing stamps decide), installs the Claude Code skill, prints the `localize` command for any code authority this machine lacks, and checks that `tng-wiki` resolves in non-interactive shells (`tng-wiki doctor --install-shim` fixes it when it does not).

## QMD Integration

[QMD](https://github.com/tobi/qmd) is a local search engine by Tobi Lütke (Shopify) that combines BM25 + vector search + LLM re-ranking, all on-device. At wiki scale beyond ~100 pages, you want it.

If you select QMD during `init` and it's installed, `tng-wiki` attempts to:
- Register your `wiki/` directory as a QMD collection
- Add context metadata for better search results

Your agent can then use `qmd query "..."` via CLI or QMD's MCP server for search.

Install QMD: `npm i -g @tobilu/qmd`

## The Pattern

This implements Karpathy's three-layer architecture:

1. **Raw sources** → immutable. Articles, papers, transcripts, images.
2. **The wiki** → LLM-maintained. Summaries, entity pages, cross-references.
3. **The schema** → operating instructions. You and the LLM co-evolve this.

The key operations:

- **Ingest** - process a new source, integrate into existing wiki pages, update index and log
- **Query** - ask questions, get answers with citations, file valuable outputs back into the wiki
- **Lint** - health-check for contradictions, stale claims, orphans, missing pages, coverage gaps

The wiki compounds. Every source and every query makes it richer.

## Guide

Full walkthrough, architecture deep dive, and real-world usage:

**[thenewguard.ai/features/llm-wiki-guide](https://thenewguard.ai/features/llm-wiki-guide)**

## License

MIT

---

*Signal over noise. Built for builders who ship.*
*[The New Guard](https://thenewguard.ai)*
