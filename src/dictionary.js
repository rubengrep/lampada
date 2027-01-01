import { requestUrl } from 'obsidian';

/* General dictionary (Wiktionary, free licence CC BY-SA), for the words that are not in the Glossary or in Insight. */

// Sections that do not say what the word means, in the six languages of the interface.
const NOT_MEANING = /etimolog|[ée]tymolog|etymolog|herkunft|sillab|pronun|prononc|silbentrenn|coniugaz|conjug|sinonim|synonym|antonym|contrari|deriv|traduz|traduc|traduç|[üu]bersetz|translation|note|anagram|related|see also|v[ée]ase|veja|voir aussi|altri progetti|proverbi|references|refer[eê]nc/i;

/** Text of a page (headings as == … ==) → its first meanings. */
function meanings(text, max = 420) {
  const out = [];
  let skip = false;
  let langs = 0;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    const h = /^(=+)\s*(.*?)\s*=+$/.exec(line);
    if (h) {
      if (h[1].length === 2 && ++langs > 1) break; // the same word in another language
      skip = NOT_MEANING.test(h[2]);
      continue;
    }
    if (!line || skip || line.length < 4 || /^(sin[óo]nim|hip[oó]nim|hiper[oó]nim|ant[óo]nim|ejemplo|uso|[áa]mbito)[^:]*:/i.test(line)) continue;
    out.push(line);
  }
  // German: the meanings are numbered after the spelling and the sounds
  const numbered = out.filter((l) => /^\[\d/.test(l));
  let s = '';
  for (const l of numbered.length ? numbered : out) {
    if (s && (s.length + l.length > max || l.startsWith('[1]'))) break; // [1] again: synonyms, opposites…
    s += `${s ? '\n' : ''}${l}`;
  }
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s;
}

async function lookUp(word, lang) {
  const base = `https://${/^[a-z]{2,3}$/.test(lang) ? lang : 'en'}.wiktionary.org`;
  const clean = word.replace(/^.*['’](?=\p{L}{3})/u, ''); // l’amore → amore
  for (const w of new Set([clean.toLowerCase(), clean])) {
    const r = await requestUrl(`${base}/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(w)}`);
    const page = Object.values(r.json?.query?.pages || {})[0];
    const text = page?.extract && meanings(page.extract);
    if (text) return { title: page.title, text, url: `${base}/wiki/${encodeURIComponent(page.title)}` };
  }
  return null;
}

export { lookUp, meanings };
