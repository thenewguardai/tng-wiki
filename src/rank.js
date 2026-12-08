// Ranked word search: what `search` falls back to when the exact phrase is
// nowhere. A question typed whole ("why do long jobs die on this box") never
// matches one line, so exact-phrase search answers it with nothing; scoring
// pages by the words they share with the query (BM25) finds the page.
// Measured 2026-12-08 on 18 recall questions over four hubs (800 files),
// each typed whole: exact phrase put the right file in the top five 0 times,
// this 16 times (17 in the top ten); a vector index with reranking, 17 to 18.
// No index file and no models: the pages are read and scored on each call.

const K1 = 1.2;
const B = 0.75;
const FILLER_MIN_DOCS = 20;

// Light suffix stripping so "renamed" and "renaming" find "rename", and
// "captures" finds "capture". Query and pages go through the same function,
// so a stem that is wrong for a word is wrong the same way on both sides; it
// only has to be consistent, not correct English.
const undouble = (w) => (/([^aeiouylsz])\1$/.test(w) ? w.slice(0, -1) : w);

export function stem(word) {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(ss|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = undouble(w.slice(0, -3));
  else if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) w = undouble(w.slice(0, -2));
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

export function tokenize(text) {
  const tokens = [];
  for (const match of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) tokens.push(stem(match[0]));
  return tokens;
}

// docs: [{ lines: string[], ... }]. Returns the best `limit` docs that share
// at least one word with the query, best first, as { doc, score, lines },
// where lines are the doc's `linesPerDoc` lines carrying the most distinct
// query words, in page order: [{ line (1-based), text }].
export function rankDocs(docs, query, { limit = 10, linesPerDoc = 3 } = {}) {
  const terms = new Set(tokenize(query));
  if (terms.size === 0 || docs.length === 0) return [];

  const stats = docs.map((doc) => {
    const frequency = new Map();
    const lineMatches = [];
    let length = 0;
    doc.lines.forEach((text, index) => {
      const seen = new Set();
      for (const token of tokenize(text)) {
        length += 1;
        if (!terms.has(token)) continue;
        frequency.set(token, (frequency.get(token) || 0) + 1);
        seen.add(token);
      }
      if (seen.size > 0) lineMatches.push({ line: index + 1, text: text.trim(), distinct: seen.size });
    });
    return { doc, frequency, lineMatches, length };
  });

  const averageLength = stats.reduce((sum, s) => sum + s.length, 0) / stats.length || 1;
  const containing = new Map();
  for (const s of stats) for (const term of s.frequency.keys()) containing.set(term, (containing.get(term) || 0) + 1);

  const scored = [];
  for (const s of stats) {
    let score = 0;
    for (const [term, tf] of s.frequency) {
      const n = containing.get(term);
      // A word found in more than half the pages ("the", "how", "many") says
      // nothing about which page is meant, so it gets no weight: the ranking
      // ignores filler without a stopword list. Only once there are enough
      // pages to tell filler from topic; in a two-page wiki every word is in
      // "half the pages".
      const filler = stats.length >= FILLER_MIN_DOCS && n > stats.length / 2;
      const idf = filler ? 0 : Math.log(1 + (stats.length - n + 0.5) / (n + 0.5));
      score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * s.length) / averageLength));
    }
    if (score > 0) scored.push({ ...s, score });
  }
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((s) => ({
    doc: s.doc,
    score: s.score,
    lines: s.lineMatches
      .sort((a, b) => b.distinct - a.distinct || a.line - b.line)
      .slice(0, linesPerDoc)
      .sort((a, b) => a.line - b.line)
      .map(({ line, text }) => ({ line, text })),
  }));
}
