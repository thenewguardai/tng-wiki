#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import {
  resolveWiki, queryIndex, readPage, resolvePagePath, searchWikiDetailed, searchAllWikis,
  listSources, listStalePages, listOrphanPages,
} from '../src/verbs.js';
import { parseCrossRef, crossRefWiki } from '../src/crosswiki.js';
import {
  checkGrounding, listDriftPages, listUnsourcedPages, listUnverifiedPages,
} from '../src/ground.js';
import { loadRegistry, listWikis } from '../src/registry.js';
import { collectInbox } from '../src/inbox.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));

const server = new McpServer({
  name: 'tng-wiki',
  version: pkg.version,
});

function ok(data) {
  return {
    content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }],
  };
}

function err(message) {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

function withWiki(wiki, fn) {
  try {
    // cwd detection is disabled here on purpose: the server's cwd is wherever
    // the MCP host launched it, which the conversation can't see - tools
    // documented as "omit to use the default wiki" must mean exactly that.
    const resolved = resolveWiki(wiki ?? null, undefined, { cwd: null });
    return fn(resolved);
  } catch (e) {
    return err(e.message);
  }
}

server.registerTool(
  'list_wikis',
  {
    title: 'List registered wikis',
    description: 'Returns every wiki registered in ~/.tng-wiki/registry.json with slug, path, domain, and default flag. Call this first to see what wikis are available before calling other tools with a specific --wiki slug.',
    inputSchema: {},
  },
  async () => ok({ wikis: listWikis(loadRegistry()) }),
);

server.registerTool(
  'query',
  {
    title: 'Read wiki index',
    description: 'Returns the content of wiki/index.md for the target wiki. This is the master table of contents — always call this first when answering any question about a wiki, to see what pages exist.',
    inputSchema: {
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki.'),
    },
  },
  async ({ wiki }) => withWiki(wiki, (w) => ok({
    wiki: w.slug, path: 'wiki/index.md', content: queryIndex(w.path),
  })),
);

server.registerTool(
  'read',
  {
    title: 'Read a wiki page',
    description: 'Returns the full content of a specific wiki page by its path (relative to wiki/). A qualified "slug:page" path resolves through the registry into that wiki, overriding the wiki param. Paths that escape the wiki directory (e.g., "../foo") are rejected.',
    inputSchema: {
      path: z.string().describe('Path relative to wiki/, e.g. "entities/openai.md", or a cross-wiki reference "wiki-slug:page-name".'),
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki. Ignored when path is a qualified "slug:page" reference.'),
    },
  },
  async ({ path, wiki }) => {
    const cross = parseCrossRef(path);
    if (cross) {
      const target = crossRefWiki(cross.slug);
      if (!target) return err(`No wiki registered under slug "${cross.slug}" - cannot resolve "${cross.slug}:${cross.page}".`);
      try {
        const resolved = resolvePagePath(target.path, cross.page);
        return ok({ wiki: cross.slug, path: resolved, cross_wiki: true, content: readPage(target.path, resolved) });
      } catch (e) {
        return err(e.message);
      }
    }
    return withWiki(wiki, (w) => {
      try {
        return ok({ wiki: w.slug, path, content: readPage(w.path, path) });
      } catch (e) {
        return err(e.message);
      }
    });
  },
);

server.registerTool(
  'search',
  {
    title: 'Search wiki pages',
    description: 'Case-insensitive search across wiki pages. An exact phrase is tried first; when it is nowhere and the query has several words, pages are ranked by the words they share with it instead (result field matched:"words", hits carry rank and score, best page first) - so a whole question works as a query. matched is "exact", "words" or "none". Returns grep-style hits tagged source:"wiki" by default. Pass include_raw=true to also search raw/ sources — use this for deep searches, source-verification ("confirm this", "consult the official docs"), or when a compiled answer is missing and you suspect the detail survives in the archival source. Pass include_leads=true to also search registered lead archives (.tng-wiki.json lead_archives) — external untrusted doc trees; hits are tagged source:"lead" with the archive name. Leads are never citable sources.',
    inputSchema: {
      query: z.string().describe('A word, a phrase or a whole question. Exact substring first, then ranked by shared words; pass regex=true for regex patterns.'),
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki. Ignored when all_wikis=true.'),
      all_wikis: z.boolean().optional().describe('Search every registered wiki in one call; each hit carries a wiki:"<slug>" field. The right form for "what do I know about X" at multi-wiki scale. Default: false.'),
      regex: z.boolean().optional().describe('Interpret `query` as a regex pattern. Default: false.'),
      include_raw: z.boolean().optional().describe('Also search raw/ source material, not just compiled wiki/ pages. Each hit is tagged source:"wiki" or source:"raw". Default: false.'),
      exact: z.boolean().optional().describe('Exact phrase only: skip the ranked-words fallback, so zero hits means the phrase is nowhere. Default: false.'),
      limit: z.number().int().min(1).optional().describe('How many pages the ranked-words fallback returns. Default: 10.'),
      include_inbox: z.boolean().optional().describe('Also search pending _inbox/ captures (knowledge not yet filed into pages). Hits are tagged source:"inbox" and are never citable. Default: false.'),
      include_leads: z.boolean().optional().describe('Also search registered lead archives. Lead hits are tagged source:"lead" and archive:"<name>", with paths relative to the archive root. Independent of include_raw. Default: false.'),
    },
  },
  async ({ query, wiki, regex, exact, limit, include_raw, include_inbox, include_leads, all_wikis }) => {
    const opts = {
      regex: !!regex, exact: !!exact, includeRaw: !!include_raw, includeInbox: !!include_inbox, includeLeads: !!include_leads,
      ...(limit ? { limit } : {}),
    };
    if (all_wikis) {
      const { searched, hits, errors, matched } = searchAllWikis(query, opts);
      return ok({ all_wikis: true, wikis: searched, query, matched, hits, errors });
    }
    return withWiki(wiki, (w) => ok({ wiki: w.slug, query, ...searchWikiDetailed(w.path, query, opts) }));
  },
);

server.registerTool(
  'sources',
  {
    title: 'List raw sources',
    description: 'Enumerates files under raw/ with derived compiled status (compiled iff a wiki page cites it, dismissed iff a recorded verdict says nothing was worth compiling, pending otherwise), plus title/type from frontmatter. Use uncompiled_only=true for the ingest queue.',
    inputSchema: {
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki.'),
      uncompiled_only: z.boolean().optional().describe('Only return pending sources (cited by no page, not dismissed). Default: false.'),
    },
  },
  async ({ wiki, uncompiled_only }) => withWiki(wiki, (w) => ok({
    wiki: w.slug, sources: listSources(w.path, { uncompiledOnly: !!uncompiled_only }),
  })),
);

server.registerTool(
  'inbox',
  {
    title: 'List pending _inbox/ captures',
    description: 'Lists captures waiting in _inbox/ across every registered wiki (or one), with title, age in days, origin host (captured_on) and also: hints naming other wikis the librarian should consider. This is the librarian triage queue; captures are leads, never citable until graduated to raw/.',
    inputSchema: {
      wiki: z.string().optional().describe('Registry slug of one wiki. Omit to list every registered wiki.'),
    },
  },
  async ({ wiki }) => {
    try {
      return ok(collectInbox({ only: wiki ?? null }));
    } catch (e) {
      return err(e.message);
    }
  },
);

server.registerTool(
  'stale',
  {
    title: 'List stale pages',
    description: 'Returns wiki pages marked with the ⚠️ STALE? inline marker, plus the count of markers in each. Used for lint workflows.',
    inputSchema: {
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki.'),
    },
  },
  async ({ wiki }) => withWiki(wiki, (w) => ok({
    wiki: w.slug, pages: listStalePages(w.path),
  })),
);

server.registerTool(
  'orphans',
  {
    title: 'List orphan pages',
    description: 'Returns wiki pages that no other page links to via [[wikilinks]], excluding structural pages (index.md, log.md). Used for lint workflows.',
    inputSchema: {
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki.'),
    },
  },
  async ({ wiki }) => withWiki(wiki, (w) => ok({
    wiki: w.slug, pages: listOrphanPages(w.path),
  })),
);

server.registerTool(
  'ground',
  {
    title: 'Structural ground-check (Layer 1)',
    description: 'Pure-structural grounding check: finds pages with empty frontmatter sources, inline citations pointing at non-existent raw files, undeclared citations (inline but not in frontmatter), orphan declarations (in frontmatter but not cited), raw sources whose mtime is newer than the page `updated` date, and code-authority problems (unknown_code_authority, missing_code_file, excluded_code_file, code_line_out_of_range). Returns a structured punch list the agent consumes to drive Layer 2 semantic re-verification. Skips structural pages (index.md, log.md), _-prefixed template files, and wiki/meta/*. Scope with `page` to target a single page. Set `at_ref` to resolve code citations at each authority\'s pinned git `ref` instead of the working tree (adds missing_code_file-at-ref, code_updated_after_page, code_ref_unresolvable).',
    inputSchema: {
      wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki.'),
      page: z.string().optional().describe('Single page to scope the check to (relative to wiki/, e.g. "entities/openai.md").'),
      at_ref: z.boolean().optional().describe('Resolve code-authority citations at each authority\'s configured git `ref` (branch/tag/SHA) instead of the working tree. Off by default — Layer 1 stays working-tree-based.'),
    },
  },
  async ({ wiki, page, at_ref }) => withWiki(wiki, (w) => ok({
    wiki: w.slug, ...checkGrounding(w.path, { ...(page ? { page } : {}), atRef: Boolean(at_ref) }),
  })),
);

function registerMarkerTool(name, title, markerLabel, lister) {
  server.registerTool(
    name,
    {
      title,
      description: `Returns wiki pages carrying the ${markerLabel} marker, with per-page marker count. Consume this output when reconciling markers: fetch each page with \`read\`, present marker evidence and suggested fix to the user, apply their accept/edit/reject/defer choice.`,
      inputSchema: {
        wiki: z.string().optional().describe('Registry slug of the target wiki. Omit to use the default wiki.'),
      },
    },
    async ({ wiki }) => withWiki(wiki, (w) => ok({ wiki: w.slug, pages: lister(w.path) })),
  );
}

registerMarkerTool('drift', 'List drift pages', '⚠️ DRIFT?', listDriftPages);
registerMarkerTool('unsourced', 'List unsourced pages', '⚠️ UNSOURCED?', listUnsourcedPages);
registerMarkerTool('unverified', 'List unverified pages', '⚠️ UNVERIFIED?', listUnverifiedPages);

const transport = new StdioServerTransport();
await server.connect(transport);
