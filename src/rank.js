// Ranked word search: what `search` falls back to when the exact phrase is
// nowhere. A question typed whole ("why do long jobs die on this box") never
// matches one line, so exact-phrase search answers it with nothing; scoring
// pages by the words they share with the query (BM25) finds the page.
// No index file and no models: the pages are read and scored on each call.

const K1 = 1.2;
const B = 0.75;
const FILLER_MIN_DOCS = 20;
const STEM_MAX_LENGTH = 40;

// The Porter stemmer (M.F. Porter, 1980): folds "renamed", "renaming" and
// "renames" onto one stem so a question matches a page that words it
// differently. Query and pages go through the same function, so the stem
// only has to be consistent; it is often not an English word.
const CONSONANT = '[^aeiou]';
const VOWEL = '[aeiouy]';
const CONSONANTS = `${CONSONANT}[^aeiouy]*`;
const VOWELS = `${VOWEL}[aeiou]*`;
const MEASURE_GT_0 = new RegExp(`^(${CONSONANTS})?${VOWELS}${CONSONANTS}`);
const MEASURE_EQ_1 = new RegExp(`^(${CONSONANTS})?${VOWELS}${CONSONANTS}(${VOWELS})?$`);
const MEASURE_GT_1 = new RegExp(`^(${CONSONANTS})?${VOWELS}${CONSONANTS}${VOWELS}${CONSONANTS}`);
const HAS_VOWEL = new RegExp(`^(${CONSONANTS})?${VOWEL}`);
const ENDS_CVC = new RegExp(`^${CONSONANTS}${VOWEL}[^aeiouwxy]$`);
const ENDS_DOUBLE = /([^aeiouylsz])\1$/;

const STEP_2 = {
  ational: 'ate', tional: 'tion', enci: 'ence', anci: 'ance', izer: 'ize', bli: 'ble', alli: 'al',
  entli: 'ent', eli: 'e', ousli: 'ous', ization: 'ize', ation: 'ate', ator: 'ate', alism: 'al',
  iveness: 'ive', fulness: 'ful', ousness: 'ous', aliti: 'al', iviti: 'ive', biliti: 'ble', logi: 'log',
};
const STEP_3 = { icate: 'ic', ative: '', alize: 'al', iciti: 'ic', ical: 'ic', ful: '', ness: '' };
const STEP_2_SUFFIX = /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/;
const STEP_3_SUFFIX = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/;
const STEP_4_SUFFIX = /^(.+?)(al|ance|ence|er|ic|able|ible|ant|ement|ment|ent|ou|ism|ate|iti|ous|ive|ize)$/;
const STEP_4_ION = /^(.+?)(s|t)(ion)$/;

export function stem(word) {
  // Numbers, identifiers with digits, other alphabets and absurdly long
  // tokens are matched as written.
  if (word.length < 3 || word.length > STEM_MAX_LENGTH || !/^[a-z]+$/.test(word)) return word;
  let w = word;
  const startsWithY = w[0] === 'y';
  if (startsWithY) w = `Y${w.slice(1)}`;
  let found;

  // 1a: plurals.
  if (/^(.+?)(ss|i)es$/.test(w)) w = w.slice(0, -2);
  else if (/^(.+?)([^s])s$/.test(w)) w = w.slice(0, -1);

  // 1b: -eed, -ed, -ing.
  if ((found = /^(.+?)eed$/.exec(w))) {
    if (MEASURE_GT_0.test(found[1])) w = w.slice(0, -1);
  } else if ((found = /^(.+?)(ed|ing)$/.exec(w)) && HAS_VOWEL.test(found[1])) {
    w = found[1];
    if (/(at|bl|iz)$/.test(w)) w += 'e';
    else if (ENDS_DOUBLE.test(w)) w = w.slice(0, -1);
    else if (ENDS_CVC.test(w)) w += 'e';
  }

  // 1c: -y to -i.
  if ((found = /^(.+?)y$/.exec(w)) && HAS_VOWEL.test(found[1])) w = `${found[1]}i`;

  if ((found = STEP_2_SUFFIX.exec(w)) && MEASURE_GT_0.test(found[1])) w = found[1] + STEP_2[found[2]];
  if ((found = STEP_3_SUFFIX.exec(w)) && MEASURE_GT_0.test(found[1])) w = found[1] + STEP_3[found[2]];

  if ((found = STEP_4_SUFFIX.exec(w))) {
    if (MEASURE_GT_1.test(found[1])) w = found[1];
  } else if ((found = STEP_4_ION.exec(w)) && MEASURE_GT_1.test(found[1] + found[2])) {
    w = found[1] + found[2];
  }

  // 5: a final -e, and -ll to -l.
  if ((found = /^(.+?)e$/.exec(w))) {
    const base = found[1];
    if (MEASURE_GT_1.test(base) || (MEASURE_EQ_1.test(base) && !ENDS_CVC.test(base))) w = base;
  }
  if (/ll$/.test(w) && MEASURE_GT_1.test(w)) w = w.slice(0, -1);

  return startsWithY ? `y${w.slice(1)}` : w;
}

// A copy of `text` that shares no memory with the string it was cut from.
// A line taken out of a page with split() or trim() can keep the whole page
// alive for as long as the line is; results must not hold their pages.
export function detach(text) {
  return Buffer.from(text, 'utf8').toString('utf8');
}

export function tokenize(text) {
  const tokens = [];
  for (const match of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) tokens.push(stem(match[0]));
  return tokens;
}

// Ranks `docs` against `query`. Returns the best `limit` docs that share at
// least one word with the query, best first, as { doc, score, lines }, where
// lines are the doc's `linesPerDoc` most telling lines, in page order:
// [{ line (1-based), text }].
//
// `linesOf(doc)` returns a doc's lines. It is called once per doc to score
// it and once more for each doc returned, and nothing is kept in between, so
// a caller that reads from disk holds one page in memory at a time.
export function rankDocs(docs, query, { limit = 10, linesPerDoc = 3, linesOf = (doc) => doc.lines } = {}) {
  const terms = new Set(tokenize(query));
  if (terms.size === 0 || docs.length === 0) return [];

  const stats = docs.map((doc) => {
    const frequency = new Map();
    let length = 0;
    for (const text of linesOf(doc)) {
      for (const token of tokenize(text)) {
        length += 1;
        if (terms.has(token)) frequency.set(token, (frequency.get(token) || 0) + 1);
      }
    }
    return { doc, frequency, length };
  });

  const total = stats.length;
  const averageLength = stats.reduce((sum, s) => sum + s.length, 0) / total || 1;
  const containing = new Map();
  for (const s of stats) for (const term of s.frequency.keys()) containing.set(term, (containing.get(term) || 0) + 1);

  // A word found in more than half the pages ("the", "how", "many") says
  // nothing about which page is meant, so it gets no weight: the ranking
  // ignores filler without a stopword list. Two exceptions: a small wiki,
  // where every word is in "half the pages", and a query whose words, as far
  // as the wiki has them at all, are all such words ("llama server" in a wiki
  // about llama servers), which would otherwise match no page. In that
  // second case a page must hold more than half of the query's words, so
  // "the zyzzyva" finds nothing instead of every page that says "the", while
  // a whole question with one word the wiki never uses still finds its page.
  const isFiller = (n) => total >= FILLER_MIN_DOCS && n > total / 2;
  const onlyFiller = containing.size > 0 && [...containing.values()].every(isFiller);
  const weight = new Map();
  for (const [term, n] of containing) {
    weight.set(term, !onlyFiller && isFiller(n) ? 0 : Math.log(1 + (total - n + 0.5) / (n + 0.5)));
  }

  const scored = [];
  for (const s of stats) {
    if (onlyFiller && s.frequency.size * 2 <= terms.size) continue;
    let score = 0;
    for (const [term, tf] of s.frequency) {
      score += (weight.get(term) * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * s.length) / averageLength));
    }
    if (score > 0) scored.push({ doc: s.doc, score });
  }
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map(({ doc, score }) => {
    // The lines shown are the ones whose query words weigh the most, so the
    // rare word that put the page here is on screen, not three lines of "why
    // do ... get".
    const candidates = [];
    linesOf(doc).forEach((text, index) => {
      let lineWeight = 0;
      for (const term of new Set(tokenize(text))) lineWeight += weight.get(term) || 0;
      if (lineWeight > 0) candidates.push({ line: index + 1, text: text.trim(), lineWeight });
    });
    const lines = candidates
      .sort((a, b) => b.lineWeight - a.lineWeight || a.line - b.line)
      .slice(0, linesPerDoc)
      .sort((a, b) => a.line - b.line)
      .map(({ line, text }) => ({ line, text: detach(text) }));
    return { doc, score, lines };
  });
}
