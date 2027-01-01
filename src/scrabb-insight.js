// What an Insight article says about a SCRABB card: the paragraph to start from and its topics. Text only, no Obsidian:
// the article is read from the library, nothing is copied into the card.
import { INSIGHT_PLACES, INSIGHT_PROPHETS } from './content-languages.js';
import { scrabbFold } from './scrabb-data.js';

/** Paragraphs of the article: { par, md, sense, topic }. sense = "1.", "2."… (people with the same name); topic = subtitle. */
function insightParagraphs(md) {
  const out = [];
  let sense = 0;
  let title = null;
  for (const line of md.replace(/^---\n[\s\S]*?\n---\n?/, '').split('\n')) {
    const h = /^#{2,6} (.+?)(?:\s+\^p\d+)?\s*$/.exec(line);
    if (h) {
      title = h[1].replace(/[*_]/g, '');
      continue;
    }
    const m = /^(.*?)[ \t]+\^p(\d+)[ \t]*$/.exec(line);
    if (!m) continue;
    const n = /^\*\*(\d+)\.\*\*/.exec(m[1]);
    if (n) sense = +n[1];
    const b = /^\*\*([^*\d][^*]{2,90}?)[.:]?\*\*(?=\s)/.exec(m[1]);
    out.push({ par: +m[2], md: m[1], sense, topic: title || (b && b[1].replace(/_/g, '')) || null });
    title = null;
  }
  return out;
}

const plain = (s) => scrabbFold(s.replace(/^\*\*\d+\.\*\*\s*/, '').replace(/\]\([^)]*\)/g, ']')).replace(/\bd['’]\s*/g, 'di ');
const oneOf = (words) => new RegExp(`(?:^|[^\\p{L}])(?:${words.map(scrabbFold).join('|')})(?!\\p{L})`, 'u');
const PLACE_RE = oneOf(INSIGHT_PLACES);
const PROPHET_RE = oneOf(INSIGHT_PROPHETS);

/**
 * { meaning, par, topics: [{ title, par }] } or null. Of several people in one article, the one of the card: called as
 * on the card ("Zaccaria (re d’Israele)"), or of its lane (a king, a prophet; a town for a place), or with its verses,
 * otherwise the first.
 */
function insightFor(md, e) {
  const all = insightParagraphs(md);
  const first = all.find((p) => p.sense);
  const meaning = all.find((p) => (!first || p.par < first.par) && /^\([^)]*\)|\\?\[[^\]]+\\?\]\.?$/.test(p.md) && p.md.length < 160);
  const text = all.filter((p) => p !== meaning && p.md.replace(/\]\([^)]*\)/g, ']').length > 30);
  if (!text.length) return null;
  const senses = [...new Set(text.map((p) => p.sense).filter(Boolean))];
  let sense = 0;
  if (senses.length) {
    const q = plain((e.name.match(/\(([^)]+)\)/) || [])[1] || '');
    const chapters = new Set((e.refs || []).map((r) => r.ref.book * 1000 + r.ref.chapter));
    const lane = plain(e.corsia || '');
    const named = (s) => q && plain(text.find((p) => p.sense === s).md).slice(0, 300).includes(q);
    // "Ofra (Manasse)" and no town of the article is said to be there: better nothing than the wrong town.
    if (q && e.tipo === 'luogo' && senses.length > 1 && !senses.some(named)) return null;
    const score = (s) => {
      const ps = text.filter((p) => p.sense === s);
      const start = plain(ps[0].md);
      const cited = ps.flatMap((p) => [...p.md.matchAll(/bible=(\d{5})\d{3}/g)]).filter((m) => chapters.has(+m[1])).length;
      let n = cited + (cited ? 400 : 0) + (named(s) ? 1000 : 0);
      // The sooner the article says "Re di Giuda", "Profeta", "Città", the surer it is.
      const early = (at) => (at < 0 || at > 90 ? 0 : at < 15 ? 300 : 3);
      if (e.tipo === 'luogo') n += PLACE_RE.test(start.slice(0, 90)) ? 500 - start.search(PLACE_RE) : 0;
      else if (e.corsia === 'Profeti') n += early(start.search(PROPHET_RE));
      else if (lane) n += early(start.indexOf(lane));
      return n;
    };
    sense = senses.map((s) => [s, score(s)]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  }
  const mine = text.filter((p) => p.sense === sense);
  return {
    meaning: meaning ? meaning.md.replace(/\\/g, '').replace(/[*_]/g, '') : null,
    par: mine[0].par,
    topics: mine.filter((p) => p.topic && p !== mine[0]).map((p) => ({ title: p.topic, par: p.par })),
  };
}

export { insightFor };
