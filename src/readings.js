/* Pronunciation above the characters (furigana). It is drawn by the CSS from an attribute: the text, and so highlights, search and
 * copy, stays the one without readings. */

const SKIP = '.lmp-num, .lmp-fn, .lmp-ref-mark, .lmp-chapter-title, button';

/** list: [characters, reading, …] in the order of the text. What is not found is skipped. */
function placeReadings(text, list) {
  const out = [];
  let pos = 0;
  for (let i = 0; i + 1 < list.length; i += 2) {
    const at = text.indexOf(list[i], pos);
    if (at < 0 || at - pos > 400) continue; // a part that is not in the page: the next ones must not end up far away
    out.push([at, at + list[i].length, list[i + 1]]);
    pos = at + list[i].length;
  }
  return out;
}

function drawReadings(root, list) {
  const walk = document.createTreeWalker(root, 4 /* text */, { acceptNode: (x) => (x.parentElement.closest(SKIP) ? 2 : 1) });
  const nodes = [];
  let text = '';
  for (let x = walk.nextNode(); x; x = walk.nextNode()) {
    nodes.push([x, text.length]);
    text += x.data;
  }
  const spots = placeReadings(text, list);
  // From the end, so the places before stay good
  for (let n = nodes.length - 1, i = spots.length - 1; n >= 0; n--) {
    const [x, from] = nodes[n];
    for (; i >= 0 && spots[i][0] >= from; i--) {
      const [a, b, reading] = spots[i];
      const word = x.splitText(a - from);
      if (b - a < word.length) word.splitText(b - a);
      const s = createSpan({ cls: 'lmp-reading', attr: { 'data-reading': reading } });
      word.replaceWith(s);
      s.append(word);
    }
  }
  root.addClass('has-readings');
}

export { drawReadings, placeReadings };
