// Plain text of an RTF file (the jw.org reading schedule): paragraphs as lines, accents, no styles.

const SKIP = /^(?:fonttbl|colortbl|stylesheet|info|pict|header[lrf]?|footer[lrf]?|listtable|listoverridetable|rsidtbl|generator|themedata|datastore|xmlnstbl)$/;

function rtfText(buf) {
  const s = new TextDecoder('latin1').decode(buf);
  const page = (/\\ansicpg(\d+)/.exec(s) || [])[1] || '1252';
  let dec;
  try {
    dec = new TextDecoder({ 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 874: 'windows-874' }[page] || `windows-${page}`);
  } catch (e) {
    dec = new TextDecoder('windows-1252');
  }
  let out = '';
  let bytes = [];
  const flush = () => {
    if (bytes.length) out += dec.decode(new Uint8Array(bytes));
    bytes = [];
  };
  const stack = [];
  let g = { skip: false, uc: 1 };
  let eat = 0; // characters that stand in for a \u, not shown
  const re = /\\'([0-9a-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi;
  for (let m; (m = re.exec(s)); ) {
    if (m[1]) {
      if (eat) eat--;
      else if (!g.skip) bytes.push(parseInt(m[1], 16));
      continue;
    }
    flush();
    if (m[5]) {
      eat = 0;
      if (m[5] === '{') {
        stack.push(g);
        g = { ...g };
      } else g = stack.pop() || g;
    } else if (m[2]) {
      const [w, n] = [m[2], m[3]];
      if (SKIP.test(w)) g.skip = true;
      else if (w === 'uc') g.uc = +n;
      else if (g.skip) continue;
      else if (w === 'u') {
        out += String.fromCharCode(+n < 0 ? +n + 65536 : +n);
        eat = g.uc;
      } else if (w === 'par' || w === 'line') out += '\n';
      else if (w === 'tab') out += '\t';
      else if (w === 'emdash') out += '—';
      else if (w === 'endash') out += '–';
      else if (w === 'rquote') out += '’';
      else if (w === 'lquote') out += '‘';
    } else if (m[4]) {
      if (m[4] === '*') g.skip = true;
      else if (g.skip) continue;
      else if (m[4] === '~') out += '\u00a0';
      else if ('\\{}'.includes(m[4])) out += m[4];
      else if (m[4] === '\n' || m[4] === '\r') out += '\n';
    } else if (!g.skip) {
      out += m[6].slice(eat);
      eat = Math.max(0, eat - m[6].length);
    }
  }
  flush();
  return out;
}

export { rtfText };
