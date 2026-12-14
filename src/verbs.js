import { readFileSync, existsSync, statSync, readdirSync, openSync, readSync, closeSync } from 'fs';
import { basename, dirname, join, relative, resolve, sep } from 'path';
import { loadRegistry, getDefault, getWiki, listWikis } from './registry.js';
import { insideRoot, walkMd } from './paths.js';
import { isGroundable, checkGrounding, WARN_ISSUES, listDriftPages, listUnsourcedPages, listUnverifiedPages, loadLeadArchives, extractCitations } from './ground.js';
import { workingTreeCounts, fileCommitDate } from './git-read.js';
import { splitFrontmatter, parseScalars } from './frontmatter.js';
import { rankDocs, detach } from './rank.js';

// Nearest ancestor of `startDir` (inclusive) that is a tng-wiki wiki root
// (has a .tng-wiki.json manifest), or null. Git-style: standing anywhere
// inside a wiki counts as being "in" it.
export function findWikiRoot(startDir) {
  let dir = resolve(startDir);
  for (;;) {
    if (existsSync(join(dir, '.tng-wiki.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// Wiki resolution, most-specific first: --wiki <slug> > the wiki the cwd is
// inside > the registered default. Running a verb while standing inside a
// wiki must report THAT wiki - resolving the registered default from inside a
// different wiki is a footgun (an external reviewer hit it live). A cwd wiki
// that isn't registered still resolves (slug null, name from the dir); pass
// `cwd: null` to disable cwd detection entirely (the MCP server does - its
// cwd is wherever the host launched it, which the conversation can't see).
// The returned wiki carries `via` ('flag' | 'cwd' | 'default') so callers can
// tell an explicitly targeted wiki from the fallback - mutating runs refuse
// the 'default' fallback rather than write to a wiki nobody named (#47).
export function resolveWiki(slug, home, { cwd = process.cwd() } = {}) {
  const registry = loadRegistry(home);
  if (slug) {
    const wiki = getWiki(registry, slug);
    if (!wiki) throw new Error(`No wiki registered under slug "${slug}". Run \`tng-wiki list\` to see registered wikis.`);
    return { ...wiki, via: 'flag' };
  }
  if (cwd) {
    const root = findWikiRoot(cwd);
    if (root) {
      const entry = Object.entries(registry.wikis)
        .find(([, w]) => resolve(w.path) === root);
      if (entry) return { slug: entry[0], ...entry[1], isDefault: registry.default === entry[0], via: 'cwd' };
      return { slug: null, name: basename(root), path: root, domain: null, isDefault: false, via: 'cwd' };
    }
  }
  const def = getDefault(registry);
  if (!def) throw new Error('No default wiki registered. Pass --wiki <slug> or run `tng-wiki register` / `tng-wiki init` first.');
  return { ...def, via: 'default' };
}

export function queryIndex(wikiPath) {
  const indexPath = join(wikiPath, 'wiki', 'index.md');
  if (!existsSync(indexPath)) throw new Error(`Missing wiki/index.md in ${wikiPath}`);
  return readFileSync(indexPath, 'utf8');
}

// Normalize a page reference to a path relative to wiki/. Accepts, in order:
//   1. the exact path relative to wiki/ (fast path);
//   2. the same with `.md` appended;
//   3. the input minus a leading `wiki/` prefix (then forms 1–2);
//   4. a unique page-stem match (the lowercase stem map listOrphanPages uses),
//      with `[[…]]` wikilink wrapping stripped.
// Zero matches → error listing the forms tried; multiple stem matches → error
// listing the candidates. The `../` escape guard applies after normalization.
// Windows-style `\` separators are folded to `/` up front so prefix-stripping,
// bare-input detection, and the escape guard all see one canonical form.
export function resolvePagePath(wikiPath, input) {
  const wikiDir = resolve(join(wikiPath, 'wiki'));
  let cleaned = String(input).trim();
  const wikilink = cleaned.match(/^\[\[([^\]]+)\]\]$/);
  if (wikilink) cleaned = wikilink[1].split(/[|#]/)[0].trim();
  cleaned = cleaned.replace(/\\/g, '/');

  const forms = [];
  const addForm = (f) => {
    if (!f) return;
    if (!forms.includes(f)) forms.push(f);
    if (!f.endsWith('.md') && !forms.includes(f + '.md')) forms.push(f + '.md');
  };
  addForm(cleaned);
  if (cleaned.startsWith('wiki/')) addForm(cleaned.slice('wiki/'.length));

  // prevent ../ escape — applied to every normalized form
  const guard = (form) => {
    const target = resolve(wikiDir, form);
    if (!insideRoot(wikiDir, target)) {
      throw new Error(`Page path "${input}" escapes the wiki directory`);
    }
    return target;
  };

  for (const form of forms) {
    const target = guard(form);
    if (existsSync(target) && statSync(target).isFile()) return form;
  }

  // Stem lookup only for bare names — a pathed input matching a same-named
  // page in a *different* directory would be a silent misresolution.
  const stem = cleaned.replace(/\.md$/i, '').toLowerCase();
  if (!stem.includes('/')) {
    const matches = pageStemMap(wikiPath).get(stem) ?? [];
    if (matches.length > 1) {
      throw new Error(`Ambiguous page "${input}" — matches: ${matches.join(', ')}. Pass a fuller path.`);
    }
    if (matches.length === 1) {
      // pageStemMap paths come from path.relative, so fold OS separators too
      const form = matches[0].replace(/\\/g, '/').replace(/^wiki\//, '');
      guard(form);
      return form;
    }
    throw new Error(`Page not found: ${input} (tried: ${forms.join(', ')}; no page stem matches "${stem}")`);
  }
  throw new Error(`Page not found: ${input} (tried: ${forms.join(', ')})`);
}

export function readPage(wikiPath, relPath) {
  const form = resolvePagePath(wikiPath, relPath);
  return readFileSync(resolve(join(wikiPath, 'wiki'), form), 'utf8');
}

// Aggregate search across every registered wiki (#46) - "what do I know about
// X" is one invocation at multi-wiki scale, not one per wiki. Each hit carries
// its wiki slug (mirroring how include_raw/include_leads tag layers). A wiki
// whose path is unreadable degrades to an entry in `errors`; the sweep never
// aborts on one broken registration. When no wiki has the exact phrase, the
// pages of every wiki that could be read are ranked against each other, so
// the answer is one best-first list.
export function searchAllWikis(query, opts = {}, home) {
  const wikis = listWikis(loadRegistry(home));
  const searched = [];
  const hits = [];
  const pages = [];
  const errors = [];
  for (const w of wikis) {
    // A dead registration must surface, not silently contribute zero hits -
    // listSearchPages treats a missing tree as empty, so probe the manifest first.
    if (!existsSync(join(w.path, '.tng-wiki.json'))) {
      errors.push({ wiki: w.slug, error: `wiki path missing or not a wiki: ${w.path}` });
      continue;
    }
    try {
      // Compiled per wiki so an invalid --regex is reported per wiki in
      // `errors`, as it always was, instead of aborting the sweep.
      const pattern = searchPattern(query, opts);
      const wikiPages = listSearchPages(w.path, opts).map((page) => ({ wiki: w.slug, ...page }));
      const wikiHits = exactHits(wikiPages, pattern);
      searched.push(w.slug);
      for (const hit of wikiHits) hits.push(hit);
      for (const page of wikiPages) pages.push(page);
    } catch (e) {
      errors.push({ wiki: w.slug, error: e.message });
    }
  }
  if (hits.length > 0) return { searched, hits, errors, matched: 'exact' };
  const ranked = rankedHits(pages, query, opts);
  return { searched, hits: ranked, errors, matched: ranked.length > 0 ? 'words' : 'none' };
}

// Every page a search with these options covers, in output order: wiki/,
// then raw/, then _inbox/, then lead archives. Pages are listed, not read:
// each is { source, archive?, path, file, lenient }, and the text is read
// one page at a time so memory stays at the size of the largest page.
function listSearchPages(wikiPath, { includeRaw = false, includeLeads = false, includeInbox = false } = {}) {
  const pages = [];
  const list = (dir, source, { base = wikiPath, extra = {}, lenient = false } = {}) => {
    for (const file of walkMd(dir)) pages.push({ source, ...extra, path: relative(base, file), file, lenient });
  };

  list(join(wikiPath, 'wiki'), 'wiki');
  if (includeRaw) list(join(wikiPath, 'raw'), 'raw');
  // Pending captures: knowledge a session wrote down that the librarian has
  // not filed yet. Findable on request, tagged, and never citable. Whatever
  // `tng-wiki inbox` counts as pending is searched, not only markdown: a
  // capture can be a .txt or a log. Anything that is not text is skipped.
  if (includeInbox) {
    for (const item of listInboxItems(wikiPath) || []) {
      pages.push({ source: 'inbox', path: item.path, file: join(wikiPath, item.path), lenient: false, anyType: !item.path.endsWith('.md') });
    }
  }
  if (includeLeads) {
    // Registered lead archives (.tng-wiki.json lead_archives) — external,
    // untrusted doc trees. Hit paths are relative to the archive root so they
    // match the `leads:` frontmatter form `<archive>:<relative-path>`.
    // Independent of includeRaw; both may be on at once.
    // Archives are fallible external inputs: a root that exists but is not a
    // directory (ENOTDIR) or is unreadable (EACCES) degrades to "missing" and
    // is skipped, rather than crashing the whole search. The wiki's own tree
    // (listed above) keeps strict behavior.
    for (const a of loadLeadArchives(wikiPath)) {
      const root = resolve(wikiPath, a.path);
      try {
        list(root, 'lead', { base: root, extra: { archive: a.name }, lenient: true });
      } catch (err) {
        if (!err?.code) throw err; // only swallow filesystem-level failures
      }
    }
  }
  return pages;
}

// A page's lines. A lead-archive file that cannot be read is skipped, like
// its archive would be; a file of the wiki's own tree that cannot be read is
// an error, unless `tolerant` (the second read of a page already read once).
function pageLines(page, { tolerant = false } = {}) {
  try {
    if (page.anyType && !looksLikeText(page.file)) return [];
    return readFileSync(page.file, 'utf8').split('\n');
  } catch (err) {
    if (err?.code && (page.lenient || tolerant)) return [];
    throw err;
  }
}

// Text has no NUL byte; images, archives and other binaries have one early.
// Only the start is read, so a large binary in _inbox/ costs nothing.
function looksLikeText(file) {
  const fd = openSync(file, 'r');
  try {
    const start = Buffer.alloc(8192);
    const length = readSync(fd, start, 0, start.length, 0);
    return !start.subarray(0, length).includes(0);
  } finally {
    closeSync(fd);
  }
}

function searchPattern(query, { regex = false } = {}) {
  if (!query) return null;
  return regex
    ? new RegExp(query, 'i')
    : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

function hitFor({ file, lenient, anyType, ...page }, line, text, extra = {}) {
  return { ...page, line, text, ...extra };
}

// Every line containing the phrase (or matching the regex), in page order.
function exactHits(pages, pattern) {
  const hits = [];
  if (!pattern) return hits;
  for (const page of pages) {
    pageLines(page).forEach((line, i) => {
      if (pattern.test(line)) hits.push(hitFor(page, i + 1, detach(line.trim())));
    });
  }
  return hits;
}

// What search falls back to when the exact phrase is nowhere: the pages that
// share the most telling words with the query, best first, a few lines each.
// Only for a query of several words: one word, or one identifier such as
// "CVE-2026-0001", that is nowhere stays "no hits" instead of matching pages
// that merely contain a piece of it. `exact: true` turns the fallback off,
// for callers that need "no hits" to mean the phrase is nowhere.
function rankedHits(pages, query, { regex = false, exact = false, limit = 10 } = {}) {
  if (!query || regex || exact || query.trim().split(/\s+/).length < 2) return [];
  const hits = [];
  rankDocs(pages, query, { limit, linesOf: (page) => pageLines(page, { tolerant: true }) }).forEach((ranked, index) => {
    const score = Math.round(ranked.score * 1000) / 1000;
    for (const { line, text } of ranked.lines) hits.push(hitFor(ranked.doc, line, text, { rank: index + 1, score }));
  });
  return hits;
}

// { matched: 'exact' | 'words' | 'none', hits }. Word-fallback hits carry
// `rank` (1 = best page) and `score`, a few lines per page, best page first.
export function searchWikiDetailed(wikiPath, query, opts = {}) {
  const pattern = searchPattern(query, opts);
  const pages = listSearchPages(wikiPath, opts);
  const hits = exactHits(pages, pattern);
  if (hits.length > 0) return { matched: 'exact', hits };
  const ranked = rankedHits(pages, query, opts);
  return { matched: ranked.length > 0 ? 'words' : 'none', hits: ranked };
}

export function searchWiki(wikiPath, query, opts = {}) {
  return searchWikiDetailed(wikiPath, query, opts).hits;
}

// #55: which raw/ paths the wiki actually rests on. The `compiled:` flag
// records an agent's belief that it processed a source; body citations record
// verifiable use. Returns raw rel path -> Set of citing groundable page rels.
export function rawCiters(wikiPath) {
  const citers = new Map();
  for (const file of walkMd(join(wikiPath, 'wiki'))) {
    const rel = relative(wikiPath, file);
    if (!isGroundable(rel)) continue;
    const { body, bodyStartLine } = splitFrontmatter(readFileSync(file, 'utf8'));
    for (const c of extractCitations(body, bodyStartLine)) {
      if (c.kind !== 'raw') continue;
      if (!citers.has(c.path)) citers.set(c.path, new Set());
      citers.get(c.path).add(rel);
    }
  }
  return citers;
}

// #54 (design decision, 2026-08-20): compiled-state is DERIVED, not stored. A
// source is compiled iff a groundable page cites it - the fact the engine can
// verify - never because a frontmatter flag says so. The one state citations
// cannot express ("reviewed, nothing worth compiling") lives in a small
// explicit sidecar written only by `tng-wiki dismiss`. Legacy in-file
// `compiled:` flags are inert history: surfaced as `legacy_flag` for triage,
// never consulted for status, never cleaned up (that would be raw/ churn).
export const DISMISSALS_RELPATH = '.tng-wiki/dismissals.json';

// The dismissed map (raw rel path -> {reason, date, by?}). Absent file = no
// dismissals; a corrupt file throws with the path rather than silently
// resurrecting every dismissed source into the queue.
export function readDismissals(wikiPath) {
  const p = join(wikiPath, DISMISSALS_RELPATH);
  if (!existsSync(p)) return {};
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(p, 'utf8'));
  } catch (err) {
    throw new Error(`${DISMISSALS_RELPATH} is not valid JSON (${err.message}) - fix or delete it.`);
  }
  return parsed?.dismissed ?? {};
}

export function listSources(wikiPath, { uncompiledOnly = false } = {}) {
  const rawDir = join(wikiPath, 'raw');
  const citers = rawCiters(wikiPath);
  const dismissals = readDismissals(wikiPath);
  const results = [];
  for (const file of walkMd(rawDir)) {
    const content = readFileSync(file, 'utf8');
    const fm = parseScalars(splitFrontmatter(content).frontmatter);
    const rel = relative(wikiPath, file);
    const citedBy = citers.get(rel)?.size ?? 0;
    const dismissed = dismissals[rel] ?? null;
    const status = citedBy > 0 ? 'compiled' : dismissed ? 'dismissed' : 'pending';
    if (uncompiledOnly && status !== 'pending') continue;
    results.push({
      path: rel,
      status,
      compiled: status === 'compiled',
      cited_by: citedBy,
      dismissed,
      legacy_flag: typeof fm.compiled === 'boolean' ? fm.compiled : null,
      title: fm.title ?? null,
      type: fm.type ?? null,
    });
  }
  return results;
}

export function listStalePages(wikiPath) {
  const wikiDir = join(wikiPath, 'wiki');
  const results = [];
  for (const file of walkMd(wikiDir)) {
    const rel = relative(wikiPath, file);
    if (!isGroundable(rel)) continue; // skip templates/meta example markers (cf. scanMarker)
    const matches = readFileSync(file, 'utf8').match(/⚠️ STALE\?/g);
    if (matches) results.push({ path: rel, count: matches.length });
  }
  return results;
}

// Lowercase filename-stem → wiki-relative paths (e.g. "acme" → ["wiki/entities/acme.md"]).
// Shared by listOrphanPages (inbound wikilink resolution) and resolvePagePath
// (bare-stem / [[wikilink]] page lookup).
export function pageStemMap(wikiPath) {
  const map = new Map();
  for (const file of walkMd(join(wikiPath, 'wiki'))) {
    const rel = relative(wikiPath, file);
    const stem = file.split(sep).pop().replace(/\.md$/, '').toLowerCase();
    if (!map.has(stem)) map.set(stem, []);
    map.get(stem).push(rel);
  }
  return map;
}

export function listOrphanPages(wikiPath) {
  const wikiDir = join(wikiPath, 'wiki');
  const files = walkMd(wikiDir);
  const pageByStem = pageStemMap(wikiPath);

  // Count inbound [[wikilinks]] per page; an ambiguous stem credits every candidate
  const inbound = new Map();
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    for (const m of content.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
      const target = m[1].trim().toLowerCase();
      for (const rel of pageByStem.get(target) ?? []) {
        inbound.set(rel, (inbound.get(rel) ?? 0) + 1);
      }
    }
  }

  // Orphans: groundable pages with zero inbound links. Reuse ground's
  // exemptions (index.md, log.md, _-prefixed templates, wiki/meta/*) so a fresh
  // scaffold's own seed/template files aren't reported as orphans.
  return files
    .map(f => relative(wikiPath, f))
    .filter(rel => isGroundable(rel) && !inbound.has(rel))
    .map(path => ({ path }));
}

// _inbox/ is the cheap capture path on librarian-style wikis (code-archaeology,
// or any wiki that adopts the pattern): any session may drop a file there; a
// later librarian session triages it into wiki/ / deliverables/ / raw/. Pending
// items are work exactly like uncompiled raw/ sources, but they are not
// markdown-only and carry no frontmatter, so they get their own counter instead
// of flowing through listSources. Returns null when the wiki has no _inbox/ at
// all — callers distinguish "this wiki doesn't use an inbox" from "inbox empty".
// Dotfiles (.gitkeep) are ignored.
export function listInboxItems(wikiPath) {
  const inboxDir = join(wikiPath, '_inbox');
  if (!existsSync(inboxDir)) return null;
  const items = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) items.push({ path: relative(wikiPath, full) });
    }
  };
  walk(inboxDir);
  return items;
}

// Rejection logs — NOTES deliverables produced by verification-first campaigns
// (every rejected/corrected/downgraded lead claim with its disposition). They
// live under deliverables/ and match `*_NOTES_*.md`. A verification-first wiki
// shows ~zero markers by construction, so these files are its audit surface.
export function listRejectionNotes(wikiPath) {
  return walkMd(join(wikiPath, 'deliverables'))
    .filter(f => /_NOTES_/.test(basename(f)))
    .map(f => ({ path: relative(wikiPath, f) }));
}

// Ritual meta-health - the maintenance loop itself can lapse invisibly: every
// marker reads clean while log.md stalls and edits pile up uncommitted (the
// dogfood wiki went four weeks like this before anything surfaced it). Two
// zero-LLM signals: the date of the last log.md operation, and the wiki repo's
// own working-tree churn. Informational only - never changes exit codes.
export function ritualReport(wikiPath) {
  let lastLogDate = null;
  let lastLogDays = null;
  const logRel = join('wiki', 'log.md');
  const logAbs = join(wikiPath, logRel);
  if (existsSync(logAbs)) {
    // "When was the log last written." Format-agnostic on purpose: scraping the
    // canonical `## [date]` heading silently under-reported when entries drifted
    // to other shapes (bullets), reading the ritual as stale while the log was
    // current. Prefer the git commit date, mtime only as fallback - the same
    // clone-safe idiom every other staleness check uses (ground's
    // source/frontmatter checks), because `git clone`/`checkout` resets file
    // mtimes to now: a plain mtime (or a max against it) would report every
    // freshly-cloned wiki as 0 days old, masking a genuinely stale log for the
    // teammate who just received it. On a non-git wiki, or a log.md with no
    // commit yet, fileCommitDate returns null and mtime is the right answer.
    const t = fileCommitDate(wikiPath, logRel) ?? statSync(logAbs).mtime;
    lastLogDate = t.toISOString().slice(0, 10);
    lastLogDays = Math.max(0, Math.floor((Date.now() - t.getTime()) / 86_400_000));
  }
  return {
    // last_log_date is when log.md was last WRITTEN (commit/mtime), not the
    // stated date of its newest entry - the honest signal for "ritual lapsed?"
    last_log_date: lastLogDate,
    last_log_days: lastLogDays,
    // { changed, untracked } for the wiki's own repo, or null when not git-tracked
    git: workingTreeCounts(wikiPath),
  };
}

// "Rounds" maintenance dashboard — zero-LLM counts the named bundle anchors on:
// pending ingest + structural lint surfaces. Gives `tng-wiki rounds` (and cron/
// scripts) a single number per category and the agent something to drive.
export function roundsReport(wikiPath) {
  const ground = checkGrounding(wikiPath);
  // Warn-level ground findings (frontmatter_updated_stale, prose_internal_ref)
  // are hygiene/convention signals, not attribution breaks — they get their own
  // bucket so `ground` stays the hard-failure count.
  const convention = ground.issues.filter((i) => WARN_ISSUES.has(i.issue) || i.level === 'warn').length;
  const inboxItems = listInboxItems(wikiPath);
  // #54/#55: `uncompiled` counts pending sources under the DERIVED definition
  // (uncited and not dismissed) - the real ingest queue, not the flag's belief.
  const pendingSources = listSources(wikiPath, { uncompiledOnly: true });
  return {
    scanned: ground.scanned,
    uncompiled: pendingSources.length,
    // rollout triage signal: pending sources whose legacy in-file flag claims
    // compiled - someone marked them done, yet no page rests on them.
    pending_flagged: pendingSources.filter((s) => s.legacy_flag === true).length,
    // null = wiki has no _inbox/ capture dir (most domains); a number = pending triage
    inbox: inboxItems === null ? null : inboxItems.length,
    ground: ground.issues.length - convention,
    convention,
    orphans: listOrphanPages(wikiPath).length,
    unsourced: listUnsourcedPages(wikiPath).length,
    unverified: listUnverifiedPages(wikiPath).length,
    stale: listStalePages(wikiPath).length,
    drift: listDriftPages(wikiPath).length,
    // informational, not a to-do count — audit artifact of verification-first flows
    rejection_notes: listRejectionNotes(wikiPath).length,
    // informational meta-health of the maintenance loop itself (log age, git churn)
    ritual: ritualReport(wikiPath),
  };
}
