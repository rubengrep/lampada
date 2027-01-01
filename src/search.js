/* ------------------------------------------------------------------ */
/* Word search in the paragraphs of publications (for the chat)        */
/* No Obsidian here: it is tested in Node (test/search.test.js).       */
/* ------------------------------------------------------------------ */

const STOP = new Set(
  `abbia abbiamo abbiano adesso agli alcuni alcune all alla alle allo allora altra altre altri altro anche ancora avere aveva avevano avete avuto
  che chi cio come con contro cosa cosi cui dal dall dalla dalle dagli dallo degli dei del dell della delle dello dentro deve devono dopo dove
  ecc era erano essa esse essere essi esso fra gli hanno in invece lei loro lui mai molto nei nel nell nella nelle nello negli noi non nostra
  nostre nostri nostro occorre ogni oppure per perche pero piu poi possono puo qual quale quali quando quanto quella quelle quelli quello questa
  queste questi questo sara sarebbe sei sia siamo siano sono sta stato stessa stesso suo sua sue suoi sul sull sulla sulle sullo sugli tale
  tali tra tua tuo tue tuoi tutta tutte tutti tutto una uno vengono viene voi vostra vostro gia ciascuno qualcosa qualche nessuno quindi mentre
  pure tanto tanti tanta tante cioe pag par vedi nota`.split(/\s+/)
);

// Endings removed to find the same word in different forms (perdono, perdonare, perdonati → "perdon").
// ponytail: short fixed list; the forms that slip through are tried by the AI with other searches.
const SUFFIXES = ['amente', 'imente', 'mente', 'azioni', 'azione', 'izioni', 'izione', 'zioni', 'zione', 'menti', 'mento', 'avano', 'evano', 'ivano',
  'iamo', 'ando', 'endo', 'are', 'ere', 'ire', 'ato', 'ata', 'ati', 'ate', 'ito', 'ita', 'iti', 'ite', 'uto', 'uta', 'uti', 'ute', 'ava', 'eva', 'iva', 'oso', 'osa', 'osi', 'ose'];

// English (content in English): stop words and simple endings.
// ponytail: short fixed list, as for Italian; a real stemmer (Porter) if English searches fail too often.
const STOP_EN = new Set(
  `the and for are but not you all any can had her was one our out has him his how its may new now old see two who did get let say she too
  use about above after again against also been before being below between both could does doing down during each from further have having
  here hers herself himself into itself just more most myself nor off once only other ours ourselves over own same should some such than that
  their theirs them themselves then there these they this those through under until very were what when where which while whom why will with
  would yet your yours yourself yourselves upon shall etc page par note`.split(/\s+/)
);
const SUFFIXES_EN = ['ations', 'ation', 'iness', 'ness', 'ments', 'ment', 'ingly', 'ings', 'ing', 'edly', 'ies', 'ied', 'ers', 'er', 'ed', 'es', 'y', 's'];

function stemEn(w) {
  for (const s of SUFFIXES_EN) if (w.length - s.length >= 3 && w.endsWith(s) && !(s === 'y' && /[aeiou]y$/.test(w))) {
    w = w.slice(0, -s.length);
    break;
  }
  if (w.length >= 4 && w.endsWith('e')) w = w.slice(0, -1); // love, loved, loving → "lov"
  if (/([bdgmnpt])\1$/.test(w)) w = w.slice(0, -1); // running → "run"
  return w;
}

// Spanish: like Italian, short fixed list (words without accents).
const STOP_ES = new Set(
  `las los una uno unos unas del que con por para como mas pero sus les nos sin sobre este esta estos estas ese esa esos esas eso esto aquel aquella aquellos
  aquellas aquello muy tambien entre cuando donde quien quienes cual cuales porque pues aunque hasta desde todo toda todos todas otro otra otros otras
  ser son fue fueron era eran sea sean sido siendo esta estan estaba estaban estar hay han has haya hayan habia habian haber hemos tiene tienen tenia
  tener puede pueden poder debe deben hace hacen hacer asi aun solo cada tan tanto nada algo alguien algun alguna algunos algunas nadie ningun ninguna
  mismo misma mismos mismas nuestro nuestra nuestros nuestras usted ustedes ellos ellas ella nosotros mis tus suyo suya entonces luego mientras durante
  segun ante bajo hacia tras etc pag pags parr parrs vea vease nota`.split(/\s+/)
);
const SUFFIXES_ES = ['amientos', 'amiento', 'imientos', 'imiento', 'aciones', 'acion', 'iciones', 'icion', 'amente', 'mente', 'idades', 'idad', 'aron', 'ieron',
  'iendo', 'ando', 'aban', 'aba', 'amos', 'emos', 'imos', 'ados', 'adas', 'ado', 'ada', 'idos', 'idas', 'ido', 'ida', 'osos', 'osas', 'oso', 'osa', 'ar', 'er', 'ir', 'an'];
const SHORT_ES = new Set(['fe']); // two-letter words to keep

function stemEs(w) {
  for (const s of SUFFIXES_ES) if (w.length - s.length >= 4 && w.endsWith(s)) return w.slice(0, -s.length);
  if (w.length >= 5) w = w.replace(/s$/, '');
  if (w.length >= 4) w = w.replace(/[aeo]$/, '');
  return w.replace(/z$/, 'c'); // voz, voces → "voc"
}

// French, Portuguese, German: like the others, short fixed lists (words without accents).
const words = (s) => new Set(s.split(/\s+/));
const LIGHT = {
  fr: {
    stop: words(`les des une que qui est pas pour dans par sur avec plus son ses sont nous vous ils elle elles leur leurs mais comme tout tous toute toutes cette ces
      cet aux etait etaient etre avoir ete fait faire peut peuvent aussi bien quand meme notre nos votre vos mon mes ton tes lui eux sans sous entre donc car dont ou
      ont avait avaient ainsi alors apres avant chaque quel quelle quels quelles quoi celui celle ceux celles cela ceci tres encore voir note page par paragraphe`),
    ends: ['issements', 'issement', 'ements', 'ement', 'ations', 'ation', 'itions', 'ition', 'issent', 'issait', 'aient', 'erent', 'irent', 'antes', 'ante', 'ants', 'ant', 'ions', 'ion', 'ait', 'ais',
      'ent', 'ons', 'ees', 'ee', 'es', 'er', 'ir', 'ez', 'e', 's'],
  },
  pt: {
    stop: words(`que para com por uma uns umas dos das nos nas nao mais como mas seu sua seus suas ele ela eles elas isso isto esse essa esses essas este esta estes estas
      aquele aquela foi foram era eram ser sao tem tinha ter esta estao estava muito tambem quando onde quem qual quais porque pois ate desde todo toda todos todas outro
      outra outros outras nosso nossa nossos nossas voce voces meu minha meus minhas entao sobre entre sem sob cada pode podem deve devem fazer faz fez veja nota pagina`),
    ends: ['amentos', 'amento', 'imentos', 'imento', 'mente', 'acoes', 'acao', 'icoes', 'icao', 'idades', 'idade', 'aram', 'eram', 'iram', 'ando', 'endo', 'indo', 'avam', 'ava', 'amos', 'emos', 'imos',
      'ados', 'adas', 'ado', 'ada', 'idos', 'idas', 'ido', 'ida', 'oes', 'ao', 'ar', 'er', 'ir', 'ou', 'am', 'em', 'os', 'as', 'es', 'o', 'a', 'e', 's'],
  },
  de: {
    stop: words(`der die das den dem des ein eine einer eines einem einen und oder aber nicht ist sind war waren sein hat haben hatte hatten wird werden wurde wurden kann
      konnen konnte konnten mit von vom zum zur fur auf aus bei nach uber unter vor auch noch nur schon sehr wie was wer wenn weil dass als ich wir ihr sie uns unser
      unsere unseren euch ihm ihn ihnen ihre ihren ihrem sich diese dieser dieses diesen diesem jeder jede jedes durch gegen ohne bis man mehr dann denn doch hier dort
      also siehe seite absatz`),
    ends: ['ungen', 'ung', 'heiten', 'heit', 'keiten', 'keit', 'lichen', 'liche', 'lich', 'igen', 'ige', 'ten', 'tes', 'ter', 'tem', 'te', 'ern', 'em', 'en', 'er', 'es', 'et', 'e', 'n', 's', 't'],
  },
};
// Scripts written without spaces: pairs of characters in place of words. The same on every device (Intl.Segmenter isn't).
const NO_SPACES = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]+/gu;

/** Words of a language without its own rules: no stop words (common words count little by themselves), the end of long words cut. */
function* anyTerms(text, lang) {
  const { stop, ends } = LIGHT[lang.split('-')[0]] || {};
  const s = String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u00b7\u02b9\p{Cf}]/gu, '').normalize('NFC');
  for (const [w] of s.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const joined = w.match(NO_SPACES);
    if (joined) for (const x of joined) {
      const c = [...x];
      if (c.length === 1) yield x;
      for (let i = 0; i + 1 < c.length; i++) yield c[i] + c[i + 1];
    }
    for (const x of joined ? w.replace(NO_SPACES, ' ').split(' ') : [w]) {
      const n = [...x].length;
      // Three letters in our alphabet; elsewhere two can already be a word (Korean, Hebrew).
      if (n < (/^[a-z0-9]/.test(x) ? 3 : 2) || (stop && stop.has(x))) continue;
      if (/^\p{N}/u.test(x)) yield x;
      else if (ends) {
        const e = ends.find((y) => n - y.length >= 4 && x.endsWith(y));
        yield e ? x.slice(0, -e.length) : x;
      } else yield [...x].slice(0, n > 6 ? n - 2 : n > 4 ? n - 1 : n).join('');
    }
  }
}

function stem(w, lang = 'it') {
  if (/^\d/.test(w)) return w;
  if (lang === 'en') return stemEn(w);
  if (lang === 'es') return stemEs(w);
  for (const s of SUFFIXES) if (w.length - s.length >= 4 && w.endsWith(s)) return w.slice(0, -s.length);
  if (w.length >= 4 && /[aeiou]$/.test(w)) {
    w = w.slice(0, -1);
    if (/[aeiou]$/.test(w) && w.length >= 4) w = w.slice(0, -1);
    if (/[cg]h$/.test(w)) w = w.slice(0, -1);
  }
  return w;
}

/** Note markdown → plain text (without links, images, ^pN). */
function mdText(md) {
  return String(md || '')
    .replace(/!\[\[[^\]]*\]\]/g, ' ')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s*\^p\d+[ \t]*$/gm, '')
    .replace(/\\([\\`*_\[\]().!-])/g, '$1')
    .replace(/\*\*|__/g, '');
}

/** Lowercase, without accents. */
const plainWords = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u00b7\u02b9]/g, '');

/** Text → normalized words (lowercase, without accents or stop words, stemmed). `lang`: ISO code. */
function terms(text, lang = 'it') {
  if (!/^(it|en|es)$/.test(lang)) return [...anyTerms(text, lang)];
  const stop = lang === 'en' ? STOP_EN : lang === 'es' ? STOP_ES : STOP;
  const out = [];
  const s = String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u00b7\u02b9]/g, '');
  for (const m of s.matchAll(/[a-z0-9]+/g)) {
    const w = m[0];
    if ((w.length < 3 && !(lang === 'es' && SHORT_ES.has(w))) || stop.has(w)) continue;
    out.push(stem(w, lang));
  }
  return out;
}

/** Body of a note → paragraphs { pid, md } (only the blocks with ^pN; a blank line separates them). */
function paragraphsOf(body) {
  const out = [];
  for (const chunk of String(body).split(/\n[ \t]*\n/)) {
    const m = /\^p(\d+)[ \t]*$/.exec(chunk.trimEnd());
    if (m) out.push({ pid: +m[1], md: chunk.trim() });
  }
  return out;
}

/**
 * Paragraphs of any note (without ^pN): the blocks separated by blank lines. pid = line where it starts (from 0),
 * so the source opens the note right there. The frontmatter is left out.
 */
function notePars(body) {
  const lines = String(body).split('\n');
  let i = 0;
  if (lines[0].trim() === '---') {
    const end = lines.findIndex((l, j) => j > 0 && l.trim() === '---');
    if (end > 0) i = end + 1;
  }
  const out = [];
  let start = -1;
  for (; i <= lines.length; i++) {
    const blank = i === lines.length || !lines[i].trim();
    if (!blank && start < 0) start = i;
    else if (blank && start >= 0) {
      out.push({ pid: start, md: lines.slice(start, i).join('\n') });
      start = -1;
    }
  }
  return out;
}

// Other scripts: by first character, in at most 64 files (Chinese alone would make thousands).
const shardKey = (t) => (/^[a-z0-9]{1,2}/.test(t) ? t.slice(0, 2).replace(/[^a-z0-9]/, '_') : `u${t.codePointAt(0) % 64}`);
const MIN_TERMS = 3; // "La tua risposta", "* * *", one-word captions: not needed

/**
 * Builds the index one document at a time. A paragraph = position in the `pars` table (document, ^pN, words).
 * Each word → list of (paragraph × 16 + repetitions, maximum 15).
 */
class IndexBuilder {
  /** `lang`: language of the texts (stop words and stems); stays in the metadata and the search uses the same. */
  constructor(lang = 'it') {
    this.lang = lang;
    this.docs = [];
    this.pars = [];
    this.post = new Map();
    this.totalLen = 0;
    this.vocab = new Map(); // whole words, to correct typing mistakes (the index keeps only the stems)
  }

  /** `plain`: your own note, split into paragraphs with notePars (publications have ^pN). */
  addDoc(key, body, { plain = false } = {}) {
    const d = this.docs.length;
    let added = 0;
    for (const p of plain ? notePars(body) : paragraphsOf(body)) {
      const text = mdText(p.md);
      const ts = terms(text, this.lang);
      if (ts.length < MIN_TERMS) continue;
      const n = this.pars.length / 3;
      this.pars.push(d, p.pid, Math.min(ts.length, 65535));
      this.totalLen += ts.length;
      const tf = new Map();
      for (const t of ts) tf.set(t, (tf.get(t) || 0) + 1);
      // Lists in typed arrays that double: half the memory of normal arrays (needed on the phone).
      for (const [t, c] of tf) {
        let l = this.post.get(t);
        if (!l) this.post.set(t, (l = { a: new Uint32Array(4), n: 0 }));
        else if (l.n === l.a.length) {
          const a = new Uint32Array(l.n * 2);
          a.set(l.a);
          l.a = a;
        }
        l.a[l.n++] = n * 16 + Math.min(c, 15);
      }
      for (const [w] of plainWords(text).matchAll(/[a-z]{4,}/g)) this.vocab.set(w, (this.vocab.get(w) || 0) + 1);
      added++;
    }
    if (added) this.docs.push(key);
    return added;
  }

  /** → { meta, pars (ArrayBuffer), shards: Map(key → ArrayBuffer) } */
  finish(extra = {}) {
    const count = this.pars.length / 3;
    const groups = new Map();
    for (const t of this.post.keys()) {
      const k = shardKey(t);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    }
    const shards = new Map();
    for (const [k, list] of groups) {
      shards.set(k, encodeShard(list.sort().map((t) => [t, this.post.get(t).a.subarray(0, this.post.get(t).n)])));
      for (const t of list) this.post.delete(t); // frees right away: the memory peak stays low
    }
    // Without `lang` (earlier indexes) = Italian.
    const meta = { v: 1, lang: this.lang, count, avgLen: count ? this.totalLen / count : 0, docs: this.docs, shards: [...shards.keys()].sort(), ...extra };
    // Words seen only once or twice are often mistakes themselves.
    const vocab = Object.fromEntries([...this.vocab].filter(([, n]) => n > 2));
    return { meta, pars: new Uint32Array(this.pars).buffer, shards, vocab };
  }
}

/** Index piece: [header length][JSON header: [word, how many]…][lists, one after the other]. */
function encodeShard(entries) {
  const head = new TextEncoder().encode(JSON.stringify(entries.map(([t, l]) => [t, l.length])));
  const pad = (4 - (head.length % 4)) % 4;
  const total = entries.reduce((s, [, l]) => s + l.length, 0);
  const buf = new ArrayBuffer(4 + head.length + pad + total * 4);
  new DataView(buf).setUint32(0, head.length, true);
  new Uint8Array(buf, 4, head.length).set(head);
  const posts = new Uint32Array(buf, 4 + head.length + pad, total);
  let o = 0;
  for (const [, l] of entries) {
    posts.set(l, o);
    o += l.length;
  }
  return buf;
}

/** → Map(word → Uint32Array) */
function decodeShard(buf) {
  const len = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  const start = 4 + len + ((4 - (len % 4)) % 4);
  const out = new Map();
  let o = 0;
  for (const [t, n] of head) {
    out.set(t, new Uint32Array(buf, start + o * 4, n));
    o += n;
  }
  return out;
}

/**
 * Searches the index. `loadShard(key)` → ArrayBuffer (or null). Words ending with * search all the words
 * that start that way. → [{ doc (document key), pid, score }], at most `perDoc` paragraphs per document.
 */
class IndexReader {
  /** `loadVocab` → { whole word: how many times } or null (indexes made before: the stems are compared). */
  constructor(meta, parsBuf, loadShard, loadVocab = async () => null) {
    this.loadVocab = loadVocab;
    this.meta = meta;
    this.pars = new Uint32Array(parsBuf);
    this.loadShard = loadShard;
    this.cache = new Map();
  }

  async shard(k) {
    if (!this.cache.has(k)) {
      if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(k, this.meta.shards.includes(k) ? this.loadShard(k).then((b) => (b ? decodeShard(b) : new Map())) : Promise.resolve(new Map()));
    }
    return this.cache.get(k);
  }

  /** Lists of one word (with * all those that start that way). */
  async listsOf(t, raw) {
    const sh = await this.shard(shardKey(t));
    if (!raw.endsWith('*')) return sh.has(t) ? [sh.get(t)] : [];
    const p = raw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    const base = p.length >= 3 ? p : t;
    return [...sh].filter(([w]) => w.startsWith(base) || w === t).map(([, l]) => l);
  }

  /**
   * A word that is nowhere (typing mistake) → the closest one as [stem, word], or null.
   * ponytail: only among those with the same first two letters; then the rest of the alphabet with the same initial.
   */
  async near(t, min, raw) {
    if (!/^[a-z]{4}/.test(t)) return null;
    this.vocab ||= this.loadVocab().then((v) => v && Object.entries(v));
    const vocab = await this.vocab;
    if (vocab) {
      const word = plainWords(raw).replace(/^.*['’]/, '').replace(/[^a-z]/g, ''); // "dell'amroe" → "amroe"
      const w = nearest(word, vocab.filter(([x, n]) => x !== word && n >= min && x[0] === word[0]));
      const s = w && terms(w, this.meta.lang || 'it')[0];
      return s && s !== t ? [s, w] : null;
    }
    const pick = (maps) => nearest(t, maps.flatMap((m) => [...m].filter(([w, l]) => w !== t && l.length >= min).map(([w, l]) => [w, l.length])));
    const first = pick([await this.shard(shardKey(t))]);
    if (first) return [first, first];
    const any = pick(await Promise.all(this.meta.shards.filter((k) => k[0] === t[0] && k.length === 2).map((k) => this.shard(k))));
    return any && [any, any];
  }

  /** Search words → [{ t (word of the index), lists }]; `fixed` = [[typed, used instead]]. */
  async words(query) {
    const out = [];
    const fixed = [];
    for (const raw of String(query).split(/\s+/)) {
      for (const t of terms(raw.replace(/\*$/, ''), this.meta.lang || 'it')) {
        if (out.some((x) => x.t === t)) continue;
        let lists = await this.listsOf(t, raw);
        let used = t;
        const count = lists.reduce((n, l) => n + l.length, 0);
        // Nowhere, or in very few paragraphs while a very common word is almost the same ("peronare", "Perón").
        if (count < 10 && !raw.endsWith('*')) {
          const n = await this.near(t, count ? 100 * count : 1, raw);
          if (!n) {
            out.push({ t, lists });
            continue;
          }
          lists = [...lists, ...(await this.listsOf(n[0], ''))];
          used = n[0];
          fixed.push([raw.replace(/[^\p{L}\p{M}\p{N}'’]/gu, ''), n[1]]);
        }
        out.push({ t: used, lists });
      }
    }
    return { words: out, fixed };
  }

  /** Found paragraphs; the array also has `words` (words of the index searched) and `fixed` if there are any. */
  async search(query, { limit = 8, perDoc = 2, docFilter } = {}) {
    const N = this.meta.count;
    const { words, fixed } = await this.words(query);
    if (!N || !words.some((w) => w.lists.length)) return [];
    const k1 = 1.2;
    const b = 0.75;
    const avg = this.meta.avgLen || 1;
    const scores = new Map();
    const seen = new Map(); // how many of the words are in the paragraph
    words.forEach(({ lists }, i) => {
      const here = lists.length > 1 ? new Set() : null;
      for (const l of lists) {
        const idf = Math.log(1 + (N - l.length + 0.5) / (l.length + 0.5));
        for (let j = 0; j < l.length; j++) {
          const p = Math.floor(l[j] / 16);
          const tf = l[j] % 16;
          const len = this.pars[p * 3 + 2];
          scores.set(p, (scores.get(p) || 0) + (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / avg)));
          if (here) {
            if (here.has(p)) continue;
            here.add(p);
          }
          seen.set(p, (seen.get(p) || 0) + 1);
        }
      }
    });
    // A paragraph with all the words comes before one that repeats only some of them.
    const ranked = [...scores].map(([p, s]) => [p, s * (0.4 + (0.6 * seen.get(p)) / words.length)]).sort((x, y) => y[1] - x[1]);
    const out = [];
    const perDocCount = new Map();
    for (const [p, score] of ranked) {
      const doc = this.meta.docs[this.pars[p * 3]];
      if (docFilter && !docFilter(doc)) continue;
      const n = perDocCount.get(doc) || 0;
      if (n >= perDoc) continue;
      perDocCount.set(doc, n + 1);
      out.push({ doc, pid: this.pars[p * 3 + 1], score });
      if (out.length >= limit) break;
    }
    if (fixed.length) out.fixed = fixed;
    out.words = words.map((w) => w.t);
    return out;
  }
}

/** Letters to change, add, remove or swap to go from a to b; more than `max` → max + 1. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** The word of `list` ([word, how many times]) most similar to w: one mistake, two in long words; the most common wins. */
function nearest(w, list) {
  let best = null;
  let bd = w.length >= 8 ? 2 : 1;
  let bn = 0;
  for (const [x, n] of list) {
    const d = distance(w, x, bd);
    if (d > bd || (d === bd && n <= bn)) continue;
    best = x;
    bd = d;
    bn = n;
  }
  return best;
}

/** How close together the searched words are in a text: 1 = one next to the other, 0 = fewer than two are there. */
function closeness(text, words, lang = 'it') {
  const want = new Set(words);
  const at = [];
  terms(text, lang).forEach((t, i) => want.has(t) && at.push([i, t]));
  const kinds = new Set(at.map((x) => x[1])).size;
  if (kinds < 2) return 0;
  const count = new Map();
  let best = Infinity;
  for (let l = 0, r = 0; r < at.length; r++) {
    count.set(at[r][1], (count.get(at[r][1]) || 0) + 1);
    while (count.size === kinds) {
      best = Math.min(best, at[r][0] - at[l][0] + 1);
      const c = count.get(at[l][1]) - 1;
      if (c) count.set(at[l][1], c);
      else count.delete(at[l][1]);
      l++;
    }
  }
  return ((kinds / best) * kinds) / want.size;
}

/** Word at the beginning of a word (`whole`: the whole word), in a normalized text. */
const wordStart = (w, whole) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${whole ? '(?![\\p{L}\\p{N}])' : ''}`, 'gu');

/**
 * Verses with the words of q (normalized, as `n` in the entries). First exactly as written; if there are none, with the
 * mistakes corrected; then other forms of the words, and with three or more words one may be missing.
 * → { hits, words (pieces to highlight, strings or RegExp), fixed: [[typed, used]] }
 */
function findVerses(entries, q, lang = 'it') {
  const quoted = /^".*"$/.test(q);
  let words = quoted ? [q.slice(1, -1)] : q.split(/\s+/).map((w) => w.replace(/\*$/, '')).filter(Boolean);
  // "di" is not in "dimenticare": short words are whole (the last one, still being typed, at the beginning of a word).
  const pieces = (ws) => ws.map((w, i) => (!quoted && /^[a-z]{1,3}$/.test(w) ? wordStart(w, i < ws.length - 1) : w));
  const all = (ws) => {
    const ps = pieces(ws);
    return entries.filter((e) => ps.every((p) => (typeof p === 'string' ? e.n.includes(p) : e.n.search(p) >= 0)));
  };
  let hits = all(words);
  if (hits.length || quoted || !words.length) return { hits, words: pieces(words), fixed: [] };
  if (!entries.vocab) {
    entries.vocab = new Map();
    for (const e of entries) for (const [w] of e.n.matchAll(/[\p{L}\p{N}]+/gu)) entries.vocab.set(w, (entries.vocab.get(w) || 0) + 1);
  }
  const fixed = [];
  words = words.map((w) => {
    if (w.length < 4 || /\d/.test(w) || entries.some((e) => e.n.includes(w))) return w;
    // another form of the word is there ("perdonavano" → "perdona"): not a mistake
    const [root] = terms(w, lang);
    if (root && root.length >= 4 && [...entries.vocab.keys()].some((x) => x.startsWith(root))) return w;
    const x = nearest(w, entries.vocab);
    if (x) fixed.push([w, x]);
    return x || w;
  });
  hits = fixed.length ? all(words) : [];
  if (hits.length) return { hits, words: pieces(words), fixed };
  const roots = [...new Set(words.flatMap((w) => terms(w, lang)))];
  if (!roots.length) return { hits, words, fixed };
  const need = roots.length > 2 ? roots.length - 1 : roots.length;
  const res = roots.map((r) => wordStart(r));
  hits = entries
    .map((e) => [e, res.filter((r) => e.n.search(r) >= 0).length])
    .filter((x) => x[1] >= need)
    .sort((a, b) => b[1] - a[1])
    .map((x) => x[0]);
  return { hits, words: res, fixed };
}

/** Bible codes (BBCCCVVV) cited in a note, each once; of a range at most ten verses. */
function citedCodes(body) {
  const out = new Set();
  for (const [, a, b] of String(body).matchAll(/bible=(\d{7,8})(?:-(\d{7,8}))?/g))
    for (let c = +a, end = Math.min(b ? +b : +a, +a + 9); c <= end; c++) out.add(c);
  return out;
}

export { IndexBuilder, IndexReader, citedCodes, closeness, decodeShard, distance, encodeShard, findVerses, mdText, nearest, notePars, paragraphsOf, stem, terms, wordStart };
