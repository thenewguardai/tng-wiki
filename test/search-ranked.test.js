// search falls back to ranking pages by shared words when the exact phrase is
// nowhere, and can cover _inbox/ captures. Exact-phrase hits are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from 'fs';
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

test('stem is the Porter stemmer: word forms fold onto one stem, the same way on both sides', () => {
  const expected = {
    caresses: 'caress', ponies: 'poni', relational: 'relat', conditional: 'condit', hopping: 'hop',
    filing: 'file', agreed: 'agre', generalization: 'gener', killed: 'kill', running: 'run', boxes: 'box',
    happy: 'happi', sky: 'sky', yes: 'ye', glass: 'glass',
  };
  for (const [word, stemmed] of Object.entries(expected)) assert.equal(stem(word), stemmed, word);
  for (const family of [['note', 'notes', 'noted'], ['use', 'uses', 'used', 'using'], ['rename', 'renamed', 'renaming'], ['capture', 'captures', 'captured']]) {
    assert.equal(new Set(family.map(stem)).size, 1, family.join(' '));
  }
  assert.notEqual(stem('notes'), stem('not'));
  // Digits, short words, other alphabets and absurdly long tokens are matched as written.
  for (const kept of ['v2', '2026', 'is', 'caf\u00e9s', 'a'.repeat(60) + 'ing']) assert.equal(stem(kept), kept);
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

  // A query made of nothing but words every page has must still rank pages,
  // not come back empty because each word was written off as filler.
  const common = rankDocs(many, 'garden notes', { limit: 30 });
  assert.equal(common.length, 30);
  assert.equal(common[0].doc.path, 'page-0.md');
  assert.equal(rankDocs(many, 'garden the', { limit: 30 }).length, 30);

  // A common word beside a word no page has must come back empty, not as
  // every page that says "the". A whole question in common words with one
  // word the wiki never uses must still rank.
  assert.deepEqual(rankDocs(many, 'the zyzzyva'), []);
  assert.deepEqual(rankDocs(many, 'zyzzyva the quasar garden'), []);
  assert.equal(rankDocs(many, 'whereabouts of the garden notes', { limit: 30 }).length, 30);
});

test('the lines shown for a page carry its rarest query word, not the most filler', () => {
  const filler = Array.from({ length: 25 }, (_, i) => ({ path: `filler-${i}.md`, lines: ['why do you get this and why do I get that'] }));
  const target = {
    path: 'target.md',
    lines: ['Why do you get this?', 'Why do I get that?', 'Why do they get it?', 'Why do we get any?', 'The unit was killed by a signal.'],
  };
  const [best] = rankDocs([...filler, target], 'why do long jobs get killed', { linesPerDoc: 3 });
  assert.equal(best.doc.path, 'target.md');
  assert.deepEqual(best.lines, [{ line: 5, text: 'The unit was killed by a signal.' }]);
});

test('rankDocs reads pages through linesOf and keeps none of them', () => {
  const reads = [];
  const docs = [{ id: 'a', body: 'turnips keep well' }, { id: 'b', body: 'parsnips want sand' }];
  const ranked = rankDocs(docs, 'where do turnips keep', { linesOf: (doc) => { reads.push(doc.id); return [doc.body]; } });
  assert.deepEqual(ranked.map((r) => r.doc.id), ['a']);
  assert.deepEqual(reads, ['a', 'b', 'a']);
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

test('one identifier that is nowhere stays no hits, though its pieces are in the wiki', () => {
  withWiki((root) => {
    // "31" and "KB" are both on a page; "KB-31" as one word is not.
    assert.deepEqual(searchWikiDetailed(root, 'KB-31'), { matched: 'none', hits: [] });
    assert.deepEqual(searchWikiDetailed(root, 'payload.v31'), { matched: 'none', hits: [] });
    assert.equal(searchWikiDetailed(root, 'KB-31 payload').matched, 'words');
  });
});

test('exact hits keep the documented shape and key order', () => {
  withWiki((root) => {
    const [hit] = searchWiki(root, 'cold cellar');
    assert.deepEqual(Object.keys(hit), ['source', 'path', 'line', 'text']);
    const [ranked] = searchWiki(root, 'where do turnips keep through winter');
    assert.deepEqual(Object.keys(ranked), ['source', 'path', 'line', 'text', 'rank', 'score']);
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

test('inbox captures that are not markdown are searched too, and binary files are skipped', () => {
  withWiki((root) => {
    writeFileSync(join(root, '_inbox', 'notes.txt'), 'The spare key is under the zyzzyva planter.\nNothing else here.\n');
    writeFileSync(join(root, '_inbox', 'photo.bin'), Buffer.concat([Buffer.from([0x89, 0x50, 0x00, 0x00]), Buffer.from('zyzzyva planter spare key'), Buffer.alloc(64)]));

    const exact = searchWikiDetailed(root, 'zyzzyva planter', { includeInbox: true });
    assert.equal(exact.matched, 'exact');
    assert.deepEqual(exact.hits.map((h) => [h.source, h.path, h.line]), [['inbox', '_inbox/notes.txt', 1]]);

    const ranked = searchWikiDetailed(root, 'where is the spare key kept', { includeInbox: true });
    assert.equal(ranked.matched, 'words');
    assert.deepEqual([ranked.hits[0].source, ranked.hits[0].path, ranked.hits[0].rank], ['inbox', '_inbox/notes.txt', 1]);
    assert.ok(ranked.hits.every((h) => h.path !== '_inbox/photo.bin'));

    assert.equal(searchWikiDetailed(root, 'zyzzyva planter').matched, 'none');
    assert.deepEqual(Object.keys(exact.hits[0]), ['source', 'path', 'line', 'text']);
  });
});

test('hits do not keep the pages they came from in memory', () => {
  const script = `
    import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
    import { join } from 'path';
    import { tmpdir } from 'os';
    import { searchWikiDetailed } from ${JSON.stringify(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'verbs.js'))};
    const root = mkdtempSync(join(tmpdir(), 'tng-wiki-heap-'));
    mkdirSync(join(root, 'wiki'), { recursive: true });
    const padding = ('lorem ipsum dolor sit amet consectetur\\n').repeat(27000);
    for (let i = 0; i < 40; i++) {
      writeFileSync(join(root, 'wiki', 'page-' + i + '.md'), padding + 'the quince harvest ledger for orchard number ' + i + ' is kept here\\n' + padding);
    }
    const measure = (query) => {
      globalThis.gc();
      const before = process.memoryUsage().heapUsed;
      const result = searchWikiDetailed(root, query, { limit: 40 });
      globalThis.gc();
      return { matched: result.matched, hits: result.hits.length, grew: process.memoryUsage().heapUsed - before, keep: result };
    };
    const ranked = measure('where is the quince harvest ledger kept');
    const exact = measure('quince harvest ledger');
    rmSync(root, { recursive: true, force: true });
    console.log(JSON.stringify({ ranked: [ranked.matched, ranked.hits, ranked.grew], exact: [exact.matched, exact.hits, exact.grew] }));
  `;
  const r = spawnSync('node', ['--expose-gc', '--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { ranked, exact } = JSON.parse(r.stdout);
  assert.deepEqual(ranked.slice(0, 2), ['words', 40]);
  assert.deepEqual(exact.slice(0, 2), ['exact', 40]);
  // 40 pages of about 2 MiB each: hits that pinned their pages would hold about 80 MiB.
  assert.ok(ranked[2] < 8 * 1024 * 1024, 'ranked hits retain ' + ranked[2] + ' bytes');
  assert.ok(exact[2] < 8 * 1024 * 1024, 'exact hits retain ' + exact[2] + ' bytes');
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
    assert.deepEqual(Object.keys(exact.hits[0]), ['wiki', 'source', 'path', 'line', 'text']);

    // An invalid regex is reported per wiki, and the sweep does not throw.
    const broken = searchAllWikis('(', { regex: true }, home);
    assert.deepEqual(broken.searched, []);
    assert.deepEqual(broken.hits, []);
    assert.deepEqual(broken.errors.map((e) => e.wiki).sort(), ['alpha', 'beta']);
    assert.match(broken.errors[0].error, /Invalid regular expression/);
    assert.throws(() => searchWiki(alpha, '(', { regex: true }), /Invalid regular expression/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('searchAllWikis: a wiki with an unreadable page lands in errors and the others still answer', { skip: process.getuid?.() === 0 }, () => {
  const home = mkdtempSync(join(tmpdir(), 'tng-wiki-ranked-unreadable-'));
  const locked = join(home, 'wikis', 'alpha', 'wiki', 'locked.md');
  try {
    const alpha = makeWiki(home, 'alpha', { 'wiki/locked.md': ['# Locked', '', 'cold cellar'] });
    const beta = makeWiki(home, 'beta', { 'wiki/job-kills.md': PAGES['wiki/patterns/job-kills.md'] });
    registerWikis(home, { alpha, beta });
    chmodSync(locked, 0o000);
    for (const query of ['terminal scope', 'why do long unattended jobs get killed']) {
      const result = searchAllWikis(query, {}, home);
      assert.deepEqual(result.searched, ['beta'], query);
      assert.deepEqual(result.errors.map((e) => e.wiki), ['alpha'], query);
      assert.equal(result.hits[0].wiki, 'beta', query);
    }
  } finally {
    chmodSync(locked, 0o600);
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

    for (const bad of [
      ['payload', '--wiki', 'alpha', '--limit', 'many'],
      ['payload', '--limit', '--wiki', 'alpha'],
      ['--limit', 'payload wedged'],
      ['payload', '--wiki', 'alpha', '--limit=3'],
      ['payload', '--wiki', 'alpha', '--limit', '0x2'],
      ['payload', '--wiki', 'alpha', '--limit', '0'],
      ['payload', '--wiki', 'alpha', '--limit'],
    ]) {
      const result = run(...bad);
      assert.notEqual(result.status, 0, bad.join(' '));
      assert.match(result.stderr, /--limit takes a whole number/, bad.join(' '));
    }

    const identifier = run('KB-31', '--wiki', 'alpha');
    assert.equal(identifier.status, 0);
    assert.equal(identifier.stdout, '');
    assert.match(identifier.stderr, /no hits/);
  });
});
