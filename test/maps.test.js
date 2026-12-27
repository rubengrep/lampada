// Maps: names from Insight's Indice delle cartine, maps in the articles, points marked in the cards.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { parseMapIndex, placeEntries, mapImages, parsePositions, parseNameIndex, gridOf, labelTexts, findLabel, groupPlaces, placeList, parseOpenBible, chapterVerses, matchByVerses, georeference, distanceKm, routeStats, routePoints, climb, routeToList, routeFromList, placesInText, parseModern, continentOf, countryFinder, wikidataFacts, modernExtra, perspicaciaFinder } = loadPlugin()._test;

const md = [
  'Afec (Aser): [[it_cartina-dettagliata_1|2:960]] ^p1',
  'Afec (Efraim): [[it_a_2|1:737]], [[it_cartina-dettagliata_1|2:957]] ^p2',
  'Asia (romana): [[it_b_3|2:540]] ^p3',
  'Carmelo, M.: [[it_b_3|1:743]] ^p4',
  'Egitto, V. del t. d’: [[it_b_3|1:531]] ^p5',
  'Casa per legare, dei pastori: [[it_b_3|1:1]] ^p6',
  'Dibon, Dibon-Gad: [[it_b_3|1:2]] ^p7',
  'No, No-Amon, Tebez: [[it_lantico-egitto_4|1:531]] ^p8',
  'Tebe, No, No-Amon: [[it_lantico-egitto_4|1:531]]; [[it_nilo_5|2:392]] ^p9',
  'Tebez: [[it_cartina-dettagliata_1|2:958]] ^p10',
  'Nelle cartine il nord è verso l’alto della pagina. ^p11',
].join('\n');
const rows = parseMapIndex(md);
assert.strictEqual(rows.length, 10);
assert.deepStrictEqual(rows[1].files, ['it_a_2', 'it_cartina-dettagliata_1']);
const got = Object.fromEntries(placeEntries(rows).map((p) => [p.name, p.aliases]));
assert.deepStrictEqual(got, {
  'Afec (Aser)': [], // two Aphek: the area stays in the name
  'Afec (Efraim)': [],
  Asia: ['Asia (romana)'], // only one Asia
  'Monte Carmelo': [],
  'Valle del torrente d’Egitto': [],
  'Casa per legare dei pastori': [],
  Dibon: ['Dibon-Gad'],
  Tebe: ['No', 'No-Amon'], // two lines with a name in common: one place; Thebez is another
  Tebez: [],
});
assert.deepStrictEqual(placeEntries(rows).find((p) => p.name === 'Tebe').files, ['it_lantico-egitto_4', 'it_nilo_5']);

const art = '![[1_I_cnt_1.jpg]]\n\n**CARTINA:** Divisione fra Giuda e Israele ^p28\n\n![[1_univ_cnt_2.jpg]]\n\nRovine del palazzo ^p72\n';
assert.deepStrictEqual(mapImages(art), [{ img: '1_I_cnt_1.jpg', title: 'Divisione fra Giuda e Israele' }]);
assert.deepStrictEqual(parsePositions(['1_I_cnt_1.jpg 51.2 33.4', 'rotto', '2.jpg 7 8']), [{ img: '1_I_cnt_1.jpg', x: 51.2, y: 33.4 }, { img: '2.jpg', x: 7, y: 8 }]);

// Atlas: index of names with area, other names and cross-references; grid; lettering read on the map.
const idx = parseNameIndex([
  'Afec (Antipatride) \\[Efraim\\] **11** E6; **17** D8 ^p1',
  'Acmeta (Vedi Ecbatana) ^p2',
  'Capernaum **18** F4 ^p3',
  'Nomi delle cartine ^p4',
].join('\n'));
assert.deepStrictEqual(idx, [
  { names: ['Afec (Efraim)', 'Antipatride'], refs: [{ page: 11, cells: [[4, 5]] }, { page: 17, cells: [[3, 7]] }] },
  { names: ['Ecbatana', 'Acmeta'], refs: [] },
  { names: ['Capernaum'], refs: [{ page: 18, cells: [[5, 3]] }] },
]);
// 1000×1500 px, squares of 100: «B» at the top centre of the second column, «3» on the left centred on the third row.
const g = gridOf([['B', 15, 1], ['3', 1, 250 / 15]], [1000, 1500]);
assert.deepStrictEqual([Math.round(g.cw), Math.round(g.ch), g.cols, g.rows], [10, 7, 10, 15]);
const texts = labelTexts([['Capernaum', 55, 22, 8, 1.5], ['Cesarea di', 70, 10, 8, 1.5], ['Filippo', 70, 12, 6, 1.5], ['GIUDEA • Efraim', 40, 60, 16, 1.5]]);
assert.deepStrictEqual(findLabel(texts, ['Capernaun']), { x: 55, y: 22 }); // one letter wrong from the OCR
assert.deepStrictEqual(findLabel(texts, ['Cesarea di Filippo']), { x: 70, y: 11 }); // written on two lines
assert.ok(findLabel(texts, ['Efraim']).x > 40); // piece of a lettering
assert.strictEqual(findLabel(texts, ['Gerusalemme']), null);
const grp = groupPlaces([
  { names: ['Afec (Aser)'], at: [1] }, { names: ['Afec (Efraim)', 'Antipatride'], at: [2] },
  { names: ['Afec'], at: [3] }, { names: ['Antipatride'], at: [4] },
]);
assert.deepStrictEqual(grp.map((x) => [x.name, x.at]), [['Afec (Aser)', [1]], ['Afec (Efraim)', [2, 4]], ['Afec', [3]]]);
assert.deepStrictEqual(placeList('# B10\n\nLuoghi indicati sulla cartina ^p3\n\n- Tadmor (Palmira) ^p4\n- MAR GRANDE ^p5\n- **Nella cronologia** ^p6\n- Ur ^p7'), [['Tadmor', 'Palmira'], ['Mar Grande']]);

// Coordinates from OpenBible.info: chapter verses, matching with the verses, confirmation and position from the map.
assert.deepStrictEqual(chapterVerses('[[x]]\n\n**[4](jwlibrary:///finder?bible=40004013)** Andò a [Capernaum](#x).[+](#r1) **[14](jwlibrary:///finder?bible=40004014)** Poi[^2] partì.'),
  [[40004013, ' Andò a Capernaum. '], [40004014, ' Poi partì.']]);
const ob = parseOpenBible([
  JSON.stringify({ id: 'a1', friendly_id: 'Capernaum', verses: [{ osis: 'Matt.4.13' }, { osis: 'John.2.12' }], identifications: [{ score: { vote_total: 5 }, resolutions: [{ lonlat: '35.575,32.881' }] }] }),
  JSON.stringify({ id: 'a2', friendly_id: 'Nowhere', identifications: [{ resolutions: [{}] }] }),
  JSON.stringify({ id: 'a3', friendly_id: 'Macedonia', types: ['region'], identifications: [{ resolutions: [{ lonlat: '22,41' }] }] }),
].join('\n'));
assert.deepStrictEqual(ob.map((o) => [o.en, [...o.verses], o.lat, o.lon, o.region]), [['Capernaum', [40004013, 43002012], 32.881, 35.575, false], ['Macedonia', [], 41, 22, true]]);
const vv = new Map([[40004013, 'andò ad abitare a Capernaum'], [43002012, 'scese a Capernaum'], [40004014, 'Galilea']]);
assert.strictEqual(matchByVerses([{ name: 'Capernaum', aliases: [] }, { name: 'Galilea', aliases: [] }], vv, ob).get('Capernaum').f, 1);
// Fake map: x = 10·lon − 300, y = 400 − 10·lat. Five places right, one matched wrong, one without a match.
const real = { A: [31, 35], B: [32, 35.5], C: [33, 35.2], D: [31.5, 36], E: [32.5, 34.8], F: [30.5, 35.3], G: [32.2, 35.9] };
const at = (n) => ({ name: n, x: 10 * real[n][1] - 300, y: 400 - 10 * real[n][0] });
const match = new Map(['A', 'B', 'C', 'D', 'E', 'F'].map((n) => [n, { f: 1, o: { lat: real[n][0], lon: real[n][1] } }]));
match.set('F', { f: 1, o: { lat: 36, lon: 30 } }); // matched to a distant place
match.set('B', { f: 1, o: { lat: 32, lon: 35.5, region: true } });
const geo = georeference([{ places: Object.keys(real).map(at) }], match);
assert.deepStrictEqual(geo.A, [31, 35, 'o']);
assert.deepStrictEqual(geo.B, [32, 35.5, 'o', 'r']);
assert.strictEqual(geo.F[2], 'c'); // the wrong match does not pass: position from the map
assert.ok(Math.abs(geo.F[0] - 30.5) < 0.01 && Math.abs(geo.G[1] - 35.9) < 0.01 && geo.G[2] === 'c');
// Distances and times: Jerusalem–Jericho about 22 km as the crow flies; Troas–Neapolis by ship 1–3 days (Atti 16:11; 20:6).
assert.ok(Math.abs(distanceKm({ lat: 31.778, lon: 35.235 }, { lat: 31.871, lon: 35.444 }) - 22) < 1.5);
const rs = routeStats([{ km: 120, sea: false }, { km: 220, sea: true }]);
assert.deepStrictEqual([rs.donkey, rs.camel], [6, 3.75]);
assert.deepStrictEqual([rs.air, rs.land, rs.walk, rs.caravan, Math.round(rs.shipFast * 10) / 10, Math.round(rs.shipSlow * 10) / 10], [340, 150, 5, 7.5, 1.2, 2.4]);
// Namesakes: the name in brackets searched in the candidate's verses.
{
  const anc = [{ en: 'Antioch 1', verses: new Set([44011019, 44011026, 44014026]) }, { en: 'Antioch 2', verses: new Set([44013014]) }];
  const vv3 = new Map([[44011019, 'fino ad Antiochia'], [44011026, 'ad Antiochia furono chiamati cristiani'], [44014024, 'attraversarono la Pisidia'], [44014026, 'salparono per Antiochia'], [44013014, 'giunsero ad Antiochia di Pisidia']]);
  const m = matchByVerses([{ name: 'Antiochia (Pisidia)', aliases: [] }, { name: 'Antiochia (Siria)', aliases: [] }], vv3, anc);
  assert.deepStrictEqual([m.get('Antiochia (Pisidia)').o.en, m.get('Antiochia (Siria)').o.en], ['Antioch 2', 'Antioch 1']);
  assert.strictEqual(m.get('Antiochia (Pisidia)').hint, true);
}
// Tie in the verses: the similar name wins.
const ob2 = [{ en: 'Amphipolis', verses: new Set([44017001]), lat: 40.82, lon: 23.85 }, { en: 'Apollonia', verses: new Set([44017001]), lat: 40.64, lon: 23.48 }];
const vv2 = new Map([[44017001, 'attraversarono Anfipoli e Apollonia e giunsero a Tessalonica']]);
assert.strictEqual(matchByVerses([{ name: 'Apollonia', aliases: [] }], vv2, ob2).get('Apollonia').o.en, 'Apollonia');
assert.strictEqual(matchByVerses([{ name: 'Gerusalemme', aliases: [] }], new Map([[1, 'Gerusalemme']]), [{ en: 'Jerusalem', verses: new Set([1]) }]).get('Gerusalemme').same, true);
// The name counts only with a capital («Malta», not the bricklayers' mortar); a short name not at sentence start («No», Thebes).
assert.strictEqual(matchByVerses([{ name: 'Malta', aliases: [] }], new Map([[1, 'usarono bitume come malta'], [2, 'l’isola si chiamava Malta']]), [{ en: 'Malta', verses: new Set([2]) }]).get('Malta').f, 1);
assert.strictEqual(matchByVerses([{ name: 'Tebe', aliases: ['No'] }], new Map([[1, '“No, signore”, rispose.'], [2, 'Ora rivolgo la mia attenzione ad Àmon di No']]), [{ en: 'Thebes', verses: new Set([2]) }]).get('Tebe').f, 1);
// Namesakes with the name in brackets in both: the one that has it beside it more often wins (the crag of Rimmon in Judges).
{
  const anc = [{ en: 'Rimmon 1', verses: new Set([7020045, 7020047]) }, { en: 'Rimmon 2', verses: new Set([6019007, 13004032, 38014010]) }];
  const vv4 = new Map([[7020044, 'Caddero 18.000 uomini di Beniamino'], [7020045, 'Gli uomini di Beniamino fuggirono verso la rupe di Rimmòn'], [7020047, 'raggiunsero la rupe di Rimmòn'],
    [6019007, 'Àin, Rimmòn, Èter e Asàn'], [13004032, 'Ètam, Àin, Rimmòn'], [38014010, 'da Gheba a Rimmòn, dalla Porta di Beniamino']]);
  assert.strictEqual(matchByVerses([{ name: 'Rimmon (Beniamino)', aliases: [] }], vv4, anc).get('Rimmon (Beniamino)').o.en, 'Rimmon 1');
}
// Map with an enlarged inset (bottom right, 4× scale): the places of the inset follow its transformation.
{
  const inset = { H1: [31.62, 35.12], H2: [31.9, 35.15], H3: [31.7, 35.42], H4: [31.85, 35.38], H5: [31.75, 35.25], H6: [31.93, 35.3], H7: [31.8, 35.2] };
  const atI = (n) => ({ name: n, x: 80 + 40 * (inset[n][1] - 35.1), y: 95 - 40 * (inset[n][0] - 31.6) });
  const big = { ...real, I: [30.8, 34.6], J: [33.2, 35.7] }; // the large map has more matched places than the inset
  const atB = (n) => ({ name: n, x: 10 * big[n][1] - 300, y: 400 - 10 * big[n][0] });
  const m2 = new Map(match);
  for (const n of ['I', 'J']) m2.set(n, { f: 1, o: { lat: big[n][0], lon: big[n][1] } });
  for (const n of ['H1', 'H2', 'H3', 'H4', 'H5', 'H6']) m2.set(n, { f: 1, o: { lat: inset[n][0], lon: inset[n][1] } });
  const g2 = georeference([{ places: [...Object.keys(big).map(atB), ...Object.keys(inset).map(atI)] }], m2);
  assert.ok(g2.H7 && Math.abs(g2.H7[0] - 31.8) < 0.01 && Math.abs(g2.H7[1] - 35.2) < 0.01 && g2.H7[2] === 'c');
  assert.deepStrictEqual(g2.H3, [31.7, 35.42, 'o']);
  assert.ok(Math.abs(g2.G[1] - 35.9) < 0.01); // outside the inset: the large map
}
// Elevation change: points along the legs (by sea 0 between the ports), ascent and descent.
const rp = routePoints([{ lat: 31.87, lon: 35.44 }, { lat: 31.78, lon: 35.24 }, { lat: 31.78, lon: 35.5 }], [false, true], 10);
assert.strictEqual(rp[0].km, 0);
assert.ok(Math.abs(rp[rp.length - 1].km - (distanceKm({ lat: 31.87, lon: 35.44 }, { lat: 31.78, lon: 35.24 }) + distanceKm({ lat: 31.78, lon: 35.24 }, { lat: 31.78, lon: 35.5 }))) < 1e-9);
assert.ok(rp.some((p) => p.sea) && !rp[rp.length - 1].sea && new Set(rp.map((p) => p.km)).size === rp.length);
assert.deepStrictEqual(climb([{ m: -250 }, { m: 300 }, { m: 200 }, { m: 750 }]), { up: 1100, down: 100, min: -250, max: 750, from: -250, to: 750 });
// Route in the card: «(in nave)» on the place reached by sea.
assert.deepStrictEqual(routeToList(['Troas', 'Neapoli', 'Filippi'], [true, false]), ['Troas', 'Neapoli (in nave)', 'Filippi']);
assert.deepStrictEqual(routeFromList(['Troas', 'Neapoli (in nave)', 'Filippi']), { names: ['Troas', 'Neapoli', 'Filippi'], sea: [true, false] });
console.log('OK tutte le verifiche');

// Places of the chapter: order of the account, long names first, «Ai» at sentence start no, same name → more maps.
{
  const P = (name, n = 1, aliases = []) => ({ name, aliases, maps: Array(n).fill({}) });
  const derbe = P('Derbe'), listra = P('Listra'), ai = P('Ai'), mar = P('Mar Rosso'), egitto = P('Egitto', 9), torrente = P('Egitto, V. del t. d’', 2), afec = P('Afec (Aser)'), capernaum = P('Capèrnaum');
  const r = placesInText([
    [1, 'Poi arrivò a Derbe e a Listra.[+](#r1) Là c’era il Mar Rosso.'],
    [2, 'Ai suoi fratelli disse: “Andate ad Ai e a Capernaum”, poi tornò a Listra e a Derbe.'],
    [3, 'Dall’Egitto ad Afec e a Derbe, e il mar rosso.'],
  ], [derbe, listra, ai, mar, egitto, torrente, afec, capernaum]);
  assert.deepStrictEqual(r.seq.map((p) => p.name), ['Derbe', 'Listra', 'Mar Rosso', 'Ai', 'Capèrnaum', 'Listra', 'Derbe', 'Egitto', 'Afec (Aser)', 'Derbe']);
  assert.deepStrictEqual(r.places.find((x) => x.place === derbe).verses, [1, 2, 3]);
  assert.ok(!r.places.some((x) => x.place === torrente));
  assert.deepStrictEqual(r.seqVerses, [1, 1, 1, 2, 2, 2, 2, 3, 3, 3]);
}

// The place today: type from OpenBible, facts from Wikidata, continent from the country (Turkey and Egypt by position).
{
  const modern = parseModern([
    JSON.stringify({ id: 'm1', friendly_id: 'Kavala', type: 'settlement', precision: { type: 'settlement' }, coordinates_source: { type: 'wikidata', id: 'Q6984309' } }),
    JSON.stringify({ id: 'm2', friendly_id: 'Tell Hum', type: 'settlement', precision: { type: 'visible' }, coordinates_source: { type: 'osm', id: 'x' } }),
    JSON.stringify({ id: 'm3', friendly_id: 'Mount Hermon', type: 'mountain', precision: { type: 'terrain' } }),
    JSON.stringify({ id: 'm4', friendly_id: 'Babylon', type: 'settlement', precision: { type: 'tel' }, coordinates_source: { type: 'wikidata', id: 'Q7' } }),
  ].join('\n'));
  assert.deepStrictEqual([...modern.values()].map((m) => [m.name, m.q, m.tipo]), [['Kavala', 'Q6984309', 'citta'], ['Tell Hum', null, 'rovine'], ['Mount Hermon', null, ''], ['Babylon', 'Q7', 'rovine']]);
  assert.deepStrictEqual([continentOf('GR'), continentOf('TR', 38.3, 31.2), continentOf('TR', 41.0, 28.9), continentOf('EG', 30.0, 31.2), continentOf('EG', 28.5, 33.9), continentOf('XX')], ['Europa', 'Asia', 'Europa', 'Africa', 'Asia', '']);
  const b = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
  const facts = wikidataFacts([
    b({ item: 'http://www.wikidata.org/entity/Q6984309', itemLabel: 'Kavala', countryLabel: 'Grecia', iso: 'GR', adminLabel: 'Macedonia Orientale e Tracia', elev: '20.4', article: 'https://it.wikipedia.org/wiki/Kavala' }),
    b({ item: 'http://www.wikidata.org/entity/Q7', itemLabel: 'Babilonia', article: 'https://it.wikipedia.org/wiki/Porta_di_I%C5%A1tar' }),
    b({ item: 'http://www.wikidata.org/entity/Q6984309', countryLabel: 'Grecia', iso: 'GR', adminLabel: 'Q123' }),
    b({ item: 'http://www.wikidata.org/entity/Q9', countryLabel: 'Israele' }),
    b({ item: 'http://www.wikidata.org/entity/Q9', countryLabel: 'Siria' }),
  ]);
  assert.deepStrictEqual(facts.get('Q6984309'), { nome: 'Kavala', zona: 'Macedonia Orientale e Tracia', paese: 'Grecia', iso: 'GR', quota: 20, wiki: 'https://it.wikipedia.org/wiki/Kavala' });
  assert.strictEqual(facts.get('Q9').paese, 'Israele / Siria');
  // Fake countries: a square «Grecia» (lon 20–26, lat 36–42) with a hole, and «Turchia» alongside.
  const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  const country = countryFinder({ features: [
    { properties: { ISO_A2: 'GR', NAME_IT: 'Grecia', NAME_EN: 'Greece', CONTINENT: 'Europe' }, geometry: { type: 'Polygon', coordinates: [sq(20, 36, 26, 42), sq(22, 38, 23, 39)] } },
    { properties: { ISO_A2: 'TR', NAME_IT: 'Turchia', CONTINENT: 'Asia' }, geometry: { type: 'MultiPolygon', coordinates: [[sq(26.5, 36, 44, 42)]] } },
  ] }, 'it');
  assert.deepStrictEqual(country(40.93, 24.41), { paese: 'Grecia', iso: 'GR', continente: 'Europa' });
  assert.strictEqual(country(38.5, 22.5), null); // in the hole, far from everything
  assert.strictEqual(country(36.1, 26.1).paese, 'Grecia'); // at sea between the two, closer to Greece
  assert.strictEqual(countryFinder({ features: [{ properties: { ISO_A2: 'GR', NAME_IT: 'Grecia', NAME_EN: 'Greece' }, geometry: { type: 'Polygon', coordinates: [sq(20, 36, 26, 42)] } }] }, 'en')(40, 22).paese, 'Greece');
  const match = new Map([['Neapoli', { o: { modern: 'm1' } }], ['Capernaum', { o: { modern: 'm2' } }], ['Derivato', { o: { modern: 'm1' } }], ['Babilonia', { o: { modern: 'm4' } }]]);
  const x = modernExtra({ Neapoli: [40.93, 24.41, 'o'], Capernaum: [32.88, 35.57, 'v'], Derivato: [40, 30, 'c'], Babilonia: [32.5, 44.4, 'o'] }, match, modern, facts, country);
  assert.deepStrictEqual(x.Babilonia, { oggi: 'Babylon', tipo: 'rovine' }); // Wikidata gives the Ishtar Gate: it is not the place
  assert.deepStrictEqual(x.Derivato, { paese: 'Turchia', continente: 'Asia' }); // position from the maps: only the country
  assert.deepStrictEqual(x.Neapoli, { oggi: 'Kavala', tipo: 'citta', zona: 'Macedonia Orientale e Tracia', paese: 'Grecia', continente: 'Europa', quota: 20, wiki: 'https://it.wikipedia.org/wiki/Kavala' });
  assert.deepStrictEqual(x.Capernaum, { oggi: 'Tell Hum', tipo: 'rovine' });
}

// Insight entry for the place cards created in bulk.
{
  const docs = ['Creta, Cretesi', 'Arnon, Valle del torrente', 'Giuda, II', 'Giuda, I', 'Nerone', 'Ermon', 'Betel'].map((title, i) => ({ title, file: `f${i}` }));
  const places = [{ name: 'Creta', aliases: [] }, { name: 'Valle del torrente Arnon', aliases: [] }, { name: 'Giuda', aliases: [] }, { name: 'Mar Nero', aliases: [] }, { name: 'Monte Ermon', aliases: [] }, { name: 'Betel (Efraim)', aliases: [] }, { name: 'Nero', aliases: [] }];
  const find = perspicaciaFinder(docs, places);
  const title = (n) => (find(places.find((p) => p.name === n)) || {}).title || null;
  assert.strictEqual(title('Creta'), 'Creta, Cretesi');
  assert.strictEqual(title('Valle del torrente Arnon'), 'Arnon, Valle del torrente');
  assert.strictEqual(title('Giuda'), null); // two «Giuda» entries: unknown which one
  assert.strictEqual(title('Mar Nero'), null); // «Nero» is another place in the list, and it is not Nero
  assert.strictEqual(title('Monte Ermon'), 'Ermon');
  assert.strictEqual(title('Betel (Efraim)'), 'Betel');
}

// List of a map: abbreviations expanded, legend entries removed.
{
  const md = ['Luoghi indicati sulla cartina ^p1', '-   _M.\u00a0Carmelo_ ^p2', '-   _Mti del Libano_ ^p3', '-   _rame_ ^p4', '-   Tadmor (Palmira) ^p5'].join('\n\n');
  assert.deepStrictEqual(placeList(md), [['Monte Carmelo'], ['Monti del Libano'], ['Tadmor', 'Palmira']]);
}

// Atlas grid without the lettering read: from the last letter and row cited and from the image proportions.
{
  const { guessGrids } = loadPlugin()._test;
  // A map on two pages (same last column) and a small inset: both pages on the large map.
  let g = guessGrids([{ page: 18, c: 8, r: 7 }, { page: 19, c: 8, r: 13 }], [['a.jpg', 1680, 2660], ['b.jpg', 560, 560]]);
  assert.deepStrictEqual([g.get(18).img, g.get(19).img, g.get(19).grid.cols, g.get(19).grid.rows], ['a.jpg', 'a.jpg', 8, 13]);
  // Two different maps: each its own; in the second column E is not cited, but the rows decide (5×4).
  g = guessGrids([{ page: 26, c: 8, r: 5 }, { page: 27, c: 4, r: 4 }], [['a.jpg', 1280, 726], ['b.jpg', 910, 676]]);
  assert.deepStrictEqual([g.get(26).img, g.get(27).img, g.get(27).grid.cols, g.get(27).grid.rows], ['a.jpg', 'b.jpg', 5, 4]);
  // Two pages that prefer the same image: it goes to the one most similar to it, the other takes the second.
  g = guessGrids([{ page: 32, c: 7, r: 4 }, { page: 33, c: 8, r: 5 }], [['a.jpg', 1260, 660], ['b.jpg', 1650, 1002]]);
  assert.deepStrictEqual([g.get(32).img, g.get(33).img], ['a.jpg', 'b.jpg']);
  console.log('✓ griglia stimata senza le scritte');
}

// Stop at any point of the map: saved with the coordinates, read back as a point (not as a place).
{
  const { parsePoint, routeToList, routeFromList } = loadPlugin()._test;
  const p = parsePoint('31.7683, 35.2137');
  assert.deepStrictEqual([p.lat, p.lon, p.free, p.name], [31.7683, 35.2137, true, '31.7683, 35.2137']);
  assert.strictEqual(parsePoint('Gerusalemme'), null);
  assert.strictEqual(parsePoint('95, 10'), null);
  const back = routeFromList(routeToList(['Troas', '-8.5000, 115.2500'], [true]));
  assert.deepStrictEqual([back.names[1], back.sea[0], parsePoint(back.names[1]).lon], ['-8.5000, 115.2500', true, 115.25]);
}
