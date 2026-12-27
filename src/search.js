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
  }

  /** `plain`: your own note, split into paragraphs with notePars (publications have ^pN). */
  addDoc(key, body, { plain = false } = {}) {
    const d = this.docs.length;
    let added = 0;
    for (const p of plain ? notePars(body) : paragraphsOf(body)) {
      const ts = terms(mdText(p.md), this.lang);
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
    return { meta, pars: new Uint32Array(this.pars).buffer, shards };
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
  constructor(meta, parsBuf, loadShard) {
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

  /** Search words → lists to sum (a word with * can count for several lists). */
  async lists(query) {
    const out = [];
    for (const raw of String(query).split(/\s+/)) {
      const prefix = raw.endsWith('*');
      for (const t of terms(raw.replace(/\*$/, ''), this.meta.lang || 'it')) {
        const sh = await this.shard(shardKey(t));
        if (!prefix) {
          if (sh.has(t)) out.push(sh.get(t));
          continue;
        }
        const p = String(raw).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
        const base = p.length >= 3 ? p : t;
        for (const [w, l] of sh) if (w.startsWith(base) || w === t) out.push(l);
      }
    }
    return out;
  }

  async search(query, { limit = 8, perDoc = 2, docFilter } = {}) {
    const N = this.meta.count;
    const lists = await this.lists(query);
    if (!lists.length || !N) return [];
    const k1 = 1.2;
    const b = 0.75;
    const avg = this.meta.avgLen || 1;
    const scores = new Map();
    for (const l of lists) {
      const idf = Math.log(1 + (N - l.length + 0.5) / (l.length + 0.5));
      for (let i = 0; i < l.length; i++) {
        const p = Math.floor(l[i] / 16);
        const tf = l[i] % 16;
        const len = this.pars[p * 3 + 2];
        const s = (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / avg));
        scores.set(p, (scores.get(p) || 0) + s);
      }
    }
    const ranked = [...scores].sort((x, y) => y[1] - x[1]);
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
    return out;
  }
}

export { IndexBuilder, IndexReader, decodeShard, encodeShard, mdText, notePars, paragraphsOf, stem, terms };
