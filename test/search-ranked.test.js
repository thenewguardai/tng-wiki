// search falls back to ranking pages by shared words when the exact phrase is
// nowhere, and can cover _inbox/ captures. Exact-phrase hits are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { tmpdir } from 'os';
import { fileURLToPath } from 'url';
import { spawnSync } from 'node:child_process';
import { searchWiki, searchWikiDetailed, searchAllWikis } from '../src/verbs.js';
import { stem, tokenize, rankDocs } from '../src/rank.js';
import { scaffoldWiki } from '../src/init.js';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'cli.js');

const PAGES = {
  'wiki/patterns/job-kills.md': [
    '# Long jobs die two ways', '',
    'The harness stops a tracked background task with a signal.',
    'Under memory pressure the whole terminal scope is killed.',
    'Run a long unattended job in its own unit so it survives both.',
  ],
  'wiki/patterns/clipboard.md': [
    '# Staging text for paste', '',
    'A payload of about 6 KB pasted fine.',
    'A payload of about 31 KB wedged the paste buffer.',
  ],
  'wiki/patterns/gardening.md': ['# Gardening', '', 'Turnips keep well in a cold cellar.'],
  'raw/captures/2026-10-01-export.md': ['# Export notes', '', 'The export job retries five times after a 503.'],
  '_inbox/2026-11-30-disk.md': ['# Disk after a power cut', '', 'The portable disk was short of power behind three chained hubs.'],
};

function makeWiki(parent, slug = 'alpha', pages = PAGES) {
  const root = join(parent, 'wikis', slug);
  mkdirSync(root, { recursive: true });
  scaffoldWiki(root, { domain: 'blank', agent: 'claude-code', wikiName: slug });
  for (const [rel, lines] of Object.entries(pages)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), `${lines.join('\n')}\n`);
  }
  return root;
}

function withWiki(fn) {
  const parent = mkdtempSync(join(tmpdir(), 'tng-wiki-ranked-'));
  try {
    return fn(makeWiki(parent), parent);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

function registerWikis(home, wikis) {
  const entries = {};
  for (const [slug, path] of Object.entries(wikis)) {
    entries[slug] = { name: slug, path, domain: 'blank', registered: new Date().toISOString() };
  }
  mkdirSync(join(home, '.tng-wiki'), { recursive: true });
  writeFileSync(join(home, '.tng-wiki', 'registry.json'), JSON.stringify({ version: 1, default: Object.keys(wikis)[0], wikis: entries }));
}

test('stem and tokenize fold plurals and verb endings, on both sides the same way', () => {
  assert.equal(stem('captures'), stem('capture'));
  assert.equal(stem('files'), stem('file'));
  assert.equal(stem('renamed'), stem('rename'));
  assert.equal(stem('renaming'), stem('rename'));
  assert.equal(stem('killing'), stem('killed'));
  assert.equal(stem('killed'), 'kill');
  assert.equal(stem('running'), 'run');
  assert.equal(stem('boxes'), 'box');
  assert.equal(stem('entries'), 'entry');
  for (const kept of ['glass', 'bus', 'status', 'need', 'the', 'ssh']) assert.equal(stem(kept), kept);
  assert.deepEqual(tokenize('Long-running JOBS, killed!'), ['long', 'run', 'job', 'kill']);
  assert.deepEqual(tokenize('?!'), []);
});

test('rankDocs puts the page sharing the most telling words first and picks its best lines', () => {
  const docs = Object.entries(PAGES).map(([path, lines]) => ({ path, lines }));
  const ranked = rankDocs(docs, 'why do long jobs get killed and what survives', { limit: 2 });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].doc.path, 'wiki/patterns/job-kills.md');
  assert.ok(ranked[0].score > ranked[1].score);
  assert.ok(ranked[0].lines.length <= 3);
  assert.deepEqual(ranked[0].lines.map((l) => l.line), [...ranked[0].lines.map((l) => l.line)].sort((a, b) => a - b));
  assert.deepEqual(rankDocs(docs, 'zeppelin quasar'), []);
  assert.deepEqual(rankDocs(docs, '?!'), []);
  assert.deepEqual(rankDocs([], 'anything at all'), []);
});

test('rankDocs works in a wiki of one or two pages, and ignores filler words in a large one', () => {
  const one = [{ path: 'only.md', lines: ['Turnips keep well in a cold cellar.'] }];
  assert.equal(rankDocs(one, 'where do turnips keep')[0].doc.path, 'only.md');
  const two = [...one, { path: 'other.md', lines: ['Parsnips want sandy soil.'] }];
  assert.equal(rankDocs(two, 'what soil do parsnips want')[0].doc.path, 'other.md');

  // 30 pages all say "notes about the garden"; one also names the quince.
  const many = Array.from({ length: 30 }, (_, i) => ({
    path: `page-${i}.md`,
    lines: ['notes about the garden '.repeat(i === 7 ? 1 : 5), i === 7 ? 'the quince tree fruits late' : 'nothing else here'],
  }));
  const ranked = rankDocs(many, 'notes about the garden quince');
  assert.deepEqual(ranked.map((r) => r.doc.path), ['page-7.md']);
});

test('an exact phrase still returns every matching line, in page order, with no rank', () => {
  withWiki((root) => {
    const { matched, hits } = searchWikiDetailed(root, 'payload of about');
    assert.equal(matched, 'exact');
    assert.deepEqual(hits.map((h) => h.line), [3, 4]);
    assert.ok(hits.every((h) => h.rank === undefined && h.score === undefined));
    assert.deepEqual(searchWiki(root, 'payload of about'), hits);
  });
});

test('a question that is no exact phrase falls back to ranked pages', () => {
  withWiki((root) => {
    assert.equal(searchWiki(root, 'how big a block of text can be staged before pasting stops working', { exact: true }).length, 0);
    const { matched, hits } = searchWikiDetailed(root, 'how large a payload wedged the paste buffer');
    assert.equal(matched, 'words');
    assert.equal(hits[0].path, 'wiki/patterns/clipboard.md');
    assert.equal(hits[0].rank, 1);
    assert.equal(hits[0].source, 'wiki');
    assert.equal(typeof hits[0].score, 'number');
    assert.ok(hits.some((h) => /31 KB wedged/.test(h.text)));
  });
});

test('the fallback is off for --exact, for regex, and for a single word', () => {
  withWiki((root) => {
    assert.deepEqual(searchWikiDetailed(root, 'payload wedged buffer', { exact: true }), { matched: 'none', hits: [] });
    assert.deepEqual(searchWikiDetailed(root, 'payload.*zeppelin', { regex: true }), { matched: 'none', hits: [] });
    assert.deepEqual(searchWikiDetailed(root, 'zeppelin'), { matched: 'none', hits: [] });
    assert.deepEqual(searchWikiDetailed(root, 'zeppelin quasar'), { matched: 'none', hits: [] });
  });
});

test('limit caps how many pages the fallback returns', () => {
  withWiki((root) => {
    const pagesOf = (hits) => new Set(hits.map((h) => h.path)).size;
    const many = searchWiki(root, 'a payload job about the cellar', {});
    assert.ok(pagesOf(many) >= 2);
    assert.equal(pagesOf(searchWiki(root, 'a payload job about the cellar', { limit: 1 })), 1);
  });
});

test('inbox captures and raw sources are searched only when asked for, and tagged', () => {
  withWiki((root) => {
    assert.equal(searchWiki(root, 'chained hubs').length, 0);
    assert.equal(searchWiki(root, 'chained hubs', { includeRaw: true }).length, 0);
    const inbox = searchWiki(root, 'chained hubs', { includeInbox: true });
    assert.deepEqual(inbox.map((h) => [h.source, h.path, h.line]), [['inbox', '_inbox/2026-11-30-disk.md', 3]]);

    const ranked = searchWiki(root, 'what was wrong with the disk after the power cut', { includeRaw: true, includeInbox: true });
    assert.equal(ranked[0].source, 'inbox');
    assert.equal(ranked[0].rank, 1);
    const wikiOnly = searchWiki(root, 'what was wrong with the disk after the power cut');
    assert.ok(wikiOnly.every((h) => h.source === 'wiki'));
  });
});

test('searchAllWikis ranks pages from every wiki against each other and reports how it matched', () => {
  const home = mkdtempSync(join(tmpdir(), 'tng-wiki-ranked-all-'));
  try {
    const alpha = makeWiki(home, 'alpha', { 'wiki/gardening.md': PAGES['wiki/patterns/gardening.md'] });
    const beta = makeWiki(home, 'beta', { 'wiki/job-kills.md': PAGES['wiki/patterns/job-kills.md'] });
    registerWikis(home, { alpha, beta });

    const fallback = searchAllWikis('why do long unattended jobs get killed', {}, home);
    assert.equal(fallback.matched, 'words');
    assert.deepEqual([fallback.hits[0].wiki, fallback.hits[0].path, fallback.hits[0].rank], ['beta', 'wiki/job-kills.md', 1]);
    assert.deepEqual(fallback.searched.sort(), ['alpha', 'beta']);

    const exact = searchAllWikis('cold cellar', {}, home);
    assert.equal(exact.matched, 'exact');
    assert.deepEqual(exact.hits.map((h) => h.wiki), ['alpha']);
    assert.equal(searchAllWikis('zeppelin quasar', {}, home).matched, 'none');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('CLI: the fallback is announced on stderr, stdout stays grep-style, --json carries matched', () => {
  withWiki((root, parent) => {
    registerWikis(parent, { alpha: root });
    const env = { ...process.env, HOME: parent, USERPROFILE: parent, NO_COLOR: '1', FORCE_COLOR: '0' };
    const run = (...args) => spawnSync('node', [CLI, 'search', ...args], { cwd: parent, env, encoding: 'utf8' });

    const ranked = run('how large a payload wedged the paste buffer', '--wiki', 'alpha');
    assert.equal(ranked.status, 0, ranked.stderr);
    assert.match(ranked.stderr, /no exact match/);
    assert.match(ranked.stdout.split('\n')[0], /^\[wiki\] wiki\/patterns\/clipboard\.md:\d+: /);

    const exactOnly = run('how large a payload wedged the paste buffer', '--wiki', 'alpha', '--exact');
    assert.equal(exactOnly.stdout, '');
    assert.match(exactOnly.stderr, /Not searched: raw\/ \(--include-raw\), _inbox\/ \(--include-inbox\)/);

    const everywhere = run('zeppelin', '--wiki', 'alpha', '--include-raw', '--include-inbox');
    assert.equal(everywhere.stdout, '');
    assert.doesNotMatch(everywhere.stderr, /Not searched/);

    const inbox = run('chained hubs', '--wiki', 'alpha', '--include-inbox');
    assert.match(inbox.stdout, /^\[inbox\] _inbox\/2026-11-30-disk\.md:3: /);

    const limited = JSON.parse(run('a payload job about the cellar', '--wiki', 'alpha', '--limit', '1', '--json').stdout);
    assert.equal(limited.matched, 'words');
    assert.equal(new Set(limited.hits.map((h) => h.path)).size, 1);
    assert.equal(JSON.parse(run('payload of about', '--wiki', 'alpha', '--json').stdout).matched, 'exact');

    const badLimit = run('payload', '--wiki', 'alpha', '--limit', 'many');
    assert.notEqual(badLimit.status, 0);
    assert.match(badLimit.stderr, /--limit takes a whole number/);
  });
});
