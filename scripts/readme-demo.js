// Example content for the README screenshots (readme-images.js): invented notes and study cards, dates of the usual
// chronology. Only the notes on Genesis 3 are real ones, chosen and copied here with the author's consent.
const L = (it, en) => ({ it, en });
// A real question to Ask with its unedited answer (text of the sources left out): shots taken again don't call the AI.
const chat = require('./readme-chat.json');
const people = [
  [L('Noè', 'Noah'), -2970, -2020, 'Patriarchi', 0, 'Gen 6:9'],
  [L('Abraamo', 'Abraham'), -2018, -1843, 'Patriarchi', 0, 'Gen 12:1'],
  [L('Sara', 'Sarah'), -2008, -1881, 'Patriarchi', 0, 'Gen 21:1'],
  [L('Isacco', 'Isaac'), -1918, -1738, 'Patriarchi', 0, 'Gen 26:24'],
  [L('Giacobbe', 'Jacob'), -1858, -1711, 'Patriarchi', 0, 'Gen 28:12'],
  [L('Giuseppe', 'Joseph'), -1767, -1657, 'Patriarchi', 0, 'Gen 39:2'],
  [L('Mosè', 'Moses'), -1593, -1473, 'Patriarchi', 0, L('Eso 3:10', 'Ex 3:10')],
  [L('Davide', 'David'), -1107, -1037, 'Re (regno unito)', 0, L('1Sa 16:7', '1Sa 16:7')],
  [L('Salomone', 'Solomon'), -1037, -998, 'Re (regno unito)', 0, L('1Re 3:9', '1Ki 3:9')],
  [L('Ezechia', 'Hezekiah'), -746, -717, 'Re di Giuda', 0, L('2Re 18:5', '2Ki 18:5')],
  [L('Giosia', 'Josiah'), -659, -629, 'Re di Giuda', 0, L('2Re 22:2', '2Ki 22:2')],
  [L('Elia', 'Elijah'), -940, -905, 'Profeti', 1, L('1Re 18:21', '1Ki 18:21')],
  [L('Isaia', 'Isaiah'), -778, -732, 'Profeti', 1, L('Isa 6:8', 'Isa 6:8')],
  [L('Geremia', 'Jeremiah'), -647, -580, 'Profeti', 0, L('Ger 1:7', 'Jer 1:7')],
  [L('Daniele', 'Daniel'), -618, -536, 'Profeti', 1, 'Da 6:10'],
  [L('Gesù', 'Jesus'), -2, 33, 'Gesù e la congregazione', 0, L('Gv 14:6', 'Joh 14:6')],
  [L('Pietro', 'Peter'), 1, 64, 'Gesù e la congregazione', 1, L('Mt 16:16', 'Mt 16:16')],
  [L('Paolo', 'Paul'), 5, 65, 'Gesù e la congregazione', 1, L('Atti 9:15', 'Ac 9:15')],
  [L('Timoteo', 'Timothy'), 30, 80, 'Gesù e la congregazione', 1, L('2Tim 1:5', '2Ti 1:5')],
];
const events = [
  [L('Diluvio', 'Flood'), -2370, null, 'Noè'],
  [L('Patto con Abraamo', 'Abrahamic covenant'), -1943, null, 'Abraamo'],
  [L('Israele entra in Egitto', 'Israel enters Egypt'), -1728, null, 'Giacobbe,Giuseppe'],
  [L('Esodo dall’Egitto', 'Exodus from Egypt'), -1513, null, 'Mosè'],
  [L('Ingresso in Canaan', 'Entry into Canaan'), -1473, null, ''],
  [L('Tempio di Salomone', 'Solomon’s temple'), -1034, -1027, 'Salomone'],
  [L('Divisione del regno', 'Kingdom divided'), -997, null, ''],
  [L('Caduta di Samaria', 'Fall of Samaria'), -740, null, ''],
  [L('Distruzione di Gerusalemme', 'Destruction of Jerusalem'), -607, null, 'Geremia'],
  [L('Ritorno da Babilonia', 'Return from Babylon'), -537, null, 'Daniele'],
  [L('Battesimo di Gesù', 'Jesus’ baptism'), 29, null, 'Gesù'],
  [L('Pentecoste', 'Pentecost'), 33, null, 'Pietro'],
];
const places = [
  [L('Gerusalemme', 'Jerusalem'), 31.7767, 35.2345], [L('Gerico', 'Jericho'), 31.8717, 35.4446], [L('Betlemme', 'Bethlehem'), 31.7054, 35.2024], [L('Antiochia', 'Antioch'), 36.2021, 36.1606],
  [L('Troas', 'Troas'), 39.7517, 26.1586], [L('Filippi', 'Philippi'), 41.0131, 24.2865], [L('Tessalonica', 'Thessalonica'), 40.6401, 22.9444],
  [L('Berea', 'Beroea'), 40.5236, 22.2022], [L('Atene', 'Athens'), 37.9715, 23.7257], [L('Corinto', 'Corinth'), 37.906, 22.878],
  [L('Efeso', 'Ephesus'), 37.9411, 27.3419], [L('Cesarea', 'Caesarea'), 32.5, 34.892], [L('Listra', 'Lystra'), 37.578, 32.4537],
  [L('Derbe', 'Derbe'), 37.35, 33.3667], [L('Tarso', 'Tarsus'), 36.9177, 34.8957], [L('Roma', 'Rome'), 41.8919, 12.5113],
];
const principles = [
  [L('Fidarsi di Geova', 'Trust in Jehovah'), L('Fede', 'Faith'), L('Prov 3:5, 6; Sal 37:5', 'Pr 3:5, 6; Ps 37:5'), 'Abraamo,Daniele,Giuseppe'],
  [L('Perdonare di cuore', 'Forgive from the heart'), L('Amore', 'Love'), L('Col 3:13; Mt 18:21, 22', 'Col 3:13; Mt 18:21, 22'), 'Giuseppe,Gesù,Pietro'],
  [L('Mettere il Regno al primo posto', 'Put the Kingdom first'), L('Fede', 'Faith'), L('Mt 6:33', 'Mt 6:33'), 'Gesù,Paolo,Timoteo'],
  [L('Essere umili', 'Be humble'), L('Umiltà', 'Humility'), L('Prov 11:2; Giac 4:6', 'Pr 11:2; Jas 4:6'), 'Mosè,Davide,Gesù'],
  [L('Parlare con coraggio', 'Speak with courage'), L('Coraggio', 'Courage'), L('Atti 4:29; Ger 1:8', 'Ac 4:29; Jer 1:8'), 'Geremia,Paolo,Elia,Pietro'],
  [L('Pregare senza stancarsi', 'Keep on praying'), L('Fede', 'Faith'), L('1Te 5:17; Da 6:10', '1Th 5:17; Da 6:10'), 'Daniele,Ezechia,Gesù'],
  [L('Geova mantiene le promesse', 'Jehovah keeps his promises'), L('Fede', 'Faith'), L('Gen 3:15; Gios 21:45', 'Ge 3:15; Jos 21:45'), 'Abraamo,Gesù'],
  [L('Geova prende l’iniziativa', 'Jehovah takes the initiative'), L('Amore', 'Love'), L('Gen 3:15; 1Gv 4:19', 'Ge 3:15; 1Jo 4:19'), 'Noè,Abraamo'],
  [L('Consolare chi soffre', 'Comfort those who suffer'), L('Amore', 'Love'), L('2Co 1:3, 4', '2Co 1:3, 4'), 'Gesù,Paolo,Isaia'],
];
const studies = [
  ['Modelli', 'Examples', 'modello', L('Giuseppe perdona i fratelli', 'Joseph forgives his brothers'), L('Gen 45:4-8; Gen 50:19-21', 'Ge 45:4-8; Ge 50:19-21'), 'Perdonare di cuore', 'Giuseppe',
    L('Aveva il potere di vendicarsi. Ha scelto di vedere che cosa Geova aveva fatto con quel male.', 'He had the power to take revenge. He chose to see what Jehovah had done with that wrong.')],
  ['Modelli', 'Examples', 'modello', L('Abraamo aspetta la promessa', 'Abraham waits for the promise'), L('Gen 15:5, 6; Eb 11:8-10', 'Ge 15:5, 6; Heb 11:8-10'), 'Geova mantiene le promesse', 'Abraamo,Sara',
    L('Venticinque anni tra la promessa e Isacco.', 'Twenty-five years between the promise and Isaac.')],
  ['Illustrazioni', 'Illustrations', 'illustrazione', L('Il conto strappato', 'The torn-up bill'), L('Mt 18:27', 'Mt 18:27'), 'Perdonare di cuore', '',
    L('Chi strappa un conto non lo tiene in tasca per rileggerlo.', 'When you tear up a bill, you do not keep it in your pocket to read again.')],
  ['Illustrazioni', 'Illustrations', 'illustrazione', L('Il primo raggio prima dell’alba', 'The first ray before dawn'), L('Gen 3:15', 'Ge 3:15'), 'Geova mantiene le promesse', '',
    L('È ancora buio, ma sai già che il giorno arriva.', 'It is still dark, but you already know that the day is coming.')],
  ['Esperienze', 'Experiences', 'esperienza', L('Una telefonata dopo dieci anni', 'A phone call after ten years'), L('Col 3:13', 'Col 3:13'), 'Perdonare di cuore', '',
    L('Esempio inventato: due amici che ricominciano a parlarsi.', 'Made-up example: two friends who start talking again.')],
];
const atlas = [['Derbe', 37.35, 33.3667], ['Lystra', 37.578, 32.4537], ['Iconium', 37.872, 32.484], ['Jerusalem', 31.7767, 35.2345], ['Phrygia', 38.7, 30.5, 1], ['Galatia', 39.3, 32.5, 1], ['Asia', 38.4, 28.2, 1], ['Mysia', 39.6, 27.6, 1], ['Bithynia', 40.4, 30.3, 1], ['Troas', 39.7517, 26.1586], ['Macedonia', 40.9, 22.6, 1], ['Samothrace', 40.47, 25.53], ['Neapolis', 40.937, 24.413], ['Philippi', 41.0131, 24.2865], ['Thyatira', 38.918, 27.84]];
const themes = [L('Fede', 'Faith'), L('Amore', 'Love'), L('Umiltà', 'Humility'), L('Coraggio', 'Courage')];

function filesOf(l) {
  const out = {};
  const x = (v) => (typeof v === 'string' ? v : v[l]);
  const byIt = new Map([...people, ...events, ...places, ...principles].map((a) => [a[0].it, a[0][l]]));
  const links = (names) => (names ? names.split(',').map((n) => `"[[${byIt.get(n)}]]"`).join(', ') : '');
  const refs = (s) => x(s).split('; ').map((r) => `"${r}"`).join(', ');
  const card = (folder, name, fm, body = '') => (out[`SCRABB/${folder}/${name}`] = `---\n${fm.filter(Boolean).join('\n')}\n---\n${body}\n`);
  for (const [n, a, b, lane, ca, v] of people) card(L('Persone', 'People')[l], n[l], ['tipo: persona', `anno: ${a}`, `anno_fine: ${b}`, ca && 'approssimata: true', `corsia: "${lane}"`, `versetti: [${refs(v)}]`]);
  for (const [n, a, b, who] of events) card(L('Eventi', 'Events')[l], n[l], [b ? 'tipo: periodo' : 'tipo: evento', `anno: ${a}`, b && `anno_fine: ${b}`, who && `persone: [${links(who)}]`]);
  const trip = 'Antiochia,Derbe,Listra,Troas,Filippi,Tessalonica,Berea,Atene,Corinto,Efeso,Cesarea,Gerusalemme';
  card(L('Eventi', 'Events')[l], L('Secondo viaggio di Paolo', 'Paul’s second journey')[l], ['tipo: periodo', 'anno: 49', 'anno_fine: 52', `persone: [${links('Paolo,Timoteo')}]`, `luoghi: [${links(trip)}]`, `percorso: [${trip.split(',').map((n) => `"${byIt.get(n)}${/Filippi|Efeso|Cesarea/.test(n) ? ' (nave)' : ''}"`).join(', ')}]`]);
  for (const [n, lat, lon] of places) card(L('Luoghi', 'Places')[l], n[l], ['tipo: luogo', `coordinate: ${lat}, ${lon}`]);
  for (const t of themes) card(L('Temi', 'Topics')[l], t[l], ['tipo: qualità']);
  for (const [n, t, v, who] of principles)
    card(L('Principi', 'Principles')[l], n[l], ['tipo: principio', `temi: ["[[${t[l]}]]"]`, `versetti: [${refs(v)}]`, `persone: [${links(who)}]`],
      n.it === 'Perdonare di cuore'
        ? L('## Il principio\n\nPerdonare non è dire che il torto non conta. È lasciar andare il risentimento, perché anche Geova lo fa con noi.\n\n## Come applicarlo oggi\n\n- Pregare per la persona, non solo del problema.\n- Ricordare Giuseppe: ha pianto con i fratelli, non ha presentato il conto.\n',
            '## The principle\n\nForgiving is not saying that the wrong does not matter. It is letting go of resentment, because Jehovah does the same with us.\n\n## How to apply it today\n\n- Pray for the person, not only about the problem.\n- Remember Joseph: he wept with his brothers, he did not settle the score.\n')[l]
        : '');
  out[L('Appunti/Meno ansia, più fiducia', 'Notes/Less anxiety, more trust')[l]] = L(
    'Gesù non dice «non pensarci». Dice **dove guardare**: gli uccelli, i fiori, il Padre.\n\n- Mt 6:26: valiamo più di loro.\n- Mt 6:33: prima il Regno, poi il resto.\n- 1Pt 5:7: gettare *tutta* l’ansia, non solo quella grande.\n\n> [!tip] Da provare\n> La sera, scrivere una cosa che Geova ha fatto per me oggi.\n\nCollegato a [[Fidarsi di Geova]] e [[Pregare senza stancarsi]].\n',
    'Jesus does not say “don’t think about it.” He says **where to look**: the birds, the flowers, the Father.\n\n- Mt 6:26: we are worth more than they are.\n- Mt 6:33: first the Kingdom, then the rest.\n- 1Pe 5:7: throw *all* your anxiety, not just the big one.\n\n> [!tip] To try\n> In the evening, write down one thing Jehovah did for me today.\n\nLinked to [[Trust in Jehovah]] and [[Keep on praying]].\n')[l];
  for (const [itDir, enDir, type, n, v, principle, who, text] of studies)
    card(L(itDir, enDir)[l], n[l], [`tipo: ${type}`, `principi: [${links(principle)}]`, who && `persone: [${links(who)}]`, `versetti: [${refs(v)}]`], text[l]);
  out[L('Discorsi/Una promessa che non delude', 'Talks/A promise that never fails')[l]] = L(
    '## Introduzione\n\nQual è la prima profezia della Bibbia? Leggere Gen 3:15 e chiedere: a chi parla Geova?\n\n## Sviluppo\n\n- La discendenza: Gen 22:18; Gal 3:16.\n- La vittoria è sicura: Rom 16:20; Riv 20:10.\n\n## Conclusione\n\nGeova non ha aspettato che chiedessero aiuto.\n',
    '## Introduction\n\nWhat is the first prophecy in the Bible? Read Ge 3:15 and ask: to whom is Jehovah speaking?\n\n## Main points\n\n- The offspring: Ge 22:18; Ga 3:16.\n- Victory is certain: Ro 16:20; Re 20:10.\n\n## Conclusion\n\nJehovah did not wait for them to ask for help.\n')[l];
  out[L('Adorazione in famiglia/Chi è la discendenza', 'Family worship/Who is the offspring')[l]] = L(
    'Domanda per i bambini: in Gen 3:15 chi schiaccia la testa a chi?\n\nDisegnare la linea da Abraamo a Gesù.\n',
    'Question for the children: in Ge 3:15, who crushes whose head?\n\nDraw the line from Abraham to Jesus.\n')[l];
  out[L('Appunti/Perdonare quando è difficile', 'Notes/How to forgive when it is hard')[l]] = L(
    'Mt 18:21, 22: non è un numero, è un modo di vivere.\n\nVedi [[Perdonare di cuore]].\n',
    'Mt 18:21, 22: it is not a number, it is a way of life.\n\nSee [[Forgive from the heart]].\n')[l];
  out[L('Appunti/La prima promessa', 'Notes/The first promise')[l]] = L(
    'Prima di parlare delle conseguenze ad Adamo ed Eva, Geova dà una speranza: Gen 3:15. Tutta la Bibbia racconta come la mantiene.\n',
    'Before he speaks of the consequences to Adam and Eve, Jehovah gives a hope: Ge 3:15. The whole Bible tells how he keeps it.\n')[l];
  return out;
}

// Highlights and notes on Genesis 3 and Matthew 6; `par` instead of `b, c` = paragraph of the study article (DOC).
const DOC = '2026601';
const mt = (v, color, text, title, note) => ({ b: 40, c: 6, v, color, text, title, note });
const ge = (v, color, text, note, title) => ({ b: 1, c: 3, v, color, text, title: title || text, note });
const par = (v, color, text) => ({ doc: DOC, v, color, text });
const marks = {
  it: [
    ge(1, 'purple', 'più cauto', 'Generalmente si nasconde, ma in quell’occasione parla ed Eva si avvicina.'),
    ge(1, 'yellow', 'Dio ha detto davvero', 'Non lo chiama Geova: sapeva bene la potenza del suo nome.\n\nGeova non l’aveva «detto», l’aveva **comandato**. Ha sminuito.'),
    ge(1, 'orange', 'ogni albero', 'Estremizza ogni cosa.'),
    ge(2, 'purple', 'rispose', 'Avrebbe dovuto arrabbiarsi, come quando dicono menzogne su una persona che conosciamo bene.'),
    ge(3, 'purple', 'no, non dovete toccarlo', 'Aggiunge una regola. Nel dire questo evidenzia la privazione che c’è dietro (Ge 2:17).'),
    ge(4, 'yellow', 'Sicuramente non morirete', 'Voleva stabilire una sovranità rivale.'),
    ge(6, 'pink', 'la donna vide che il frutto dell’albero era buono da mangiare', 'Era davvero così speciale quel frutto? Chissà quante volte ci sarà passata vicino.'),
    ge(6, 'orange', 'ne diede anche a lui', 'Le compagnie influenzano.'),
    ge(8, 'blue', 'verso l’ora del giorno in cui soffia la brezza', ''),
    ge(10, 'pink', 'ho avuto paura perché ero nudo', ''),
    ge(12, 'yellow', 'è stata lei', 'Non era «muoio con te» per amore.'),
    ge(15, 'yellow', 'Io susciterò ostilità', 'In quel momento, la scena più buia della storia umana, Geova pronuncia una promessa, non una condanna.\n\nÈ come se dicesse: «Sì, avete fallito. Ma non finirà così».', 'Io'),
    ge(15, 'blue', 'Lui ti schiaccerà la testa', ''),
    ge(21, 'blue', 'fece per Adamo e sua moglie lunghe vesti di pelle', 'Premura, nonostante tutto.'),
    mt(25, 'pink', 'smettete di essere ansiosi per la vostra vita', '', ''),
    mt(26, 'green', 'Osservate attentamente gli uccelli del cielo', 'Osservare, non solo guardare', 'Gli uccelli lavorano tutto il giorno, ma non accumulano per paura del domani.'),
    mt(26, 'blue', 'Voi non valete forse più di loro', 'Quanto valgo per Geova', 'Da rileggere quando mi sento di poco valore. Vedi anche Lu 12:7.'),
    mt(28, 'green', 'Imparate dai gigli dei campi', '', ''),
    mt(33, 'yellow', 'Continuate dunque a cercare prima il Regno', 'Prima, non «anche»', 'Il verbo indica un’azione che continua.\n\nQuesta settimana: studio personale **prima** di aprire il telefono.'),
    mt(33, 'purple', 'vi saranno date in aggiunta', 'Una promessa', 'Geova non dice «forse». Esempio: la vedova di Zarefat, 1Re 17:14.'),
    mt(34, 'orange', 'A ciascun giorno bastano i suoi problemi', '', ''),
    par(11, 'yellow', 'possiamo controllare il modo in cui reagiamo'),
    par(12, 'green', 'si concentra sulle cose positive'),
    par(13, 'blue', 'spostiamo la nostra mente da quello che potremmo avere o non avere in futuro a quello che abbiamo già oggi'),
    par(13, 'pink', 'allevia l’ansia'),
  ],
  en: [
    ge(1, 'purple', 'most cautious', 'It usually hides, but on that occasion it speaks, and Eve comes closer.'),
    ge(1, 'yellow', 'Did God really say', 'He does not call him Jehovah: he knew well the power of his name.\n\nJehovah had not just “said” it, he had **commanded** it. He made it sound smaller.'),
    ge(1, 'orange', 'every tree', 'He takes everything to the extreme.'),
    ge(2, 'purple', 'said', 'She should have been angry, as when someone tells lies about a person we know well.'),
    ge(3, 'purple', 'no, you must not touch it', 'She adds a rule. By saying this she stresses what she is missing (Ge 2:17).'),
    ge(4, 'yellow', 'You certainly will not die', 'He wanted to set up a rival sovereignty.'),
    ge(6, 'pink', 'the woman saw that the tree was good for food', 'Was that fruit really so special? Who knows how many times she had walked past it.'),
    ge(6, 'orange', 'she also gave some to her husband', 'Our associates influence us.'),
    ge(8, 'blue', 'about the breezy part of the day', ''),
    ge(10, 'pink', 'I was afraid because I was naked', ''),
    ge(12, 'yellow', 'she gave me fruit', 'It was not “I will die with you” out of love.'),
    ge(15, 'yellow', 'I will put enmity', 'At that moment, the darkest scene in human history, Jehovah pronounces a promise, not a sentence.\n\nIt is as if he said: “Yes, you have failed. But it will not end like this.”', 'I'),
    ge(15, 'blue', 'He will crush your head', ''),
    ge(21, 'blue', 'made long garments from skins for Adam and for his wife', 'Tender care, in spite of everything.'),
    mt(25, 'pink', 'Stop being anxious about your lives', '', ''),
    mt(26, 'green', 'Observe intently the birds of heaven', 'Observe, not just look', 'Birds work all day long, but they do not hoard out of fear of tomorrow.'),
    mt(26, 'blue', 'Are you not worth more than they are', 'What I am worth to Jehovah', 'Read again when I feel worthless. See also Lu 12:7.'),
    mt(28, 'green', 'Take a lesson from the lilies of the field', '', ''),
    mt(33, 'yellow', 'seeking first the Kingdom', 'First, not “also”', 'The verb means an action that goes on.\n\nThis week: personal study **before** I pick up my phone.'),
    mt(33, 'purple', 'will be added to you', 'A promise', 'Jehovah does not say “maybe.” Example: the widow of Zarephath, 1Ki 17:14.'),
    mt(34, 'orange', 'Each day has enough of its own troubles', '', ''),
    par(11, 'yellow', 'we can control how we respond to them'),
    par(12, 'green', 'tends to focus on the positive'),
    par(13, 'blue', 'we shift our focus away from what we may or may not have tomorrow to what Jehovah has already given us'),
    par(13, 'pink', 'eases anxiety'),
  ],
};
// Answers of the study article: paragraph of the field → text.
const answers = {
  it: { 47: 'Perché vediamo solo quello che manca, e la gioia se ne va (Prov. 15:15).', 49: 'Chi ha «un cuore allegro» guarda quello che ha già: è sempre festa.', 51: 'Ringraziando spostiamo la mente da quello che temiamo a quello che Geova ha già fatto.' },
  en: { 47: 'We see only what is missing, and joy slips away (Prov. 15:15).', 49: 'One with “a cheerful heart” looks at what he already has: it is a continual feast.', 51: 'When we give thanks, our mind moves from what we fear to what Jehovah has already done.' },
};
const trip = 'Antiochia,Derbe,Listra,Troas,Filippi,Tessalonica,Berea,Atene,Corinto,Efeso,Cesarea,Gerusalemme';
const route = (l) => trip.split(',').map((n) => `${places.find((x) => x[0].it === n)[0][l]}${/Filippi|Efeso|Cesarea/.test(n) ? ' (nave)' : ''}`);
// An invented worksheet, printed to PDF by readme-images.js: the panes of Obsidian next to Lampada.
const sheet = {
  it: ['Ansia e fiducia', 'Foglio di studio', '<h2>Da dove parto</h2><p>Gesù parla a persone che hanno pensieri veri: il cibo, i vestiti, il domani. Non li rimprovera: insegna dove guardare.</p><h2>Tre domande</h2><ol><li>Che cosa fanno gli uccelli, e che cosa non fanno?</li><li>Che cosa vuol dire cercare <b>prima</b> il Regno, in una giornata normale?</li><li>Perché basta il problema di oggi?</li></ol><h2>Da collegare</h2><table><tr><th>Versetto</th><th>Idea</th></tr><tr><td>Matteo 6:26</td><td>Quanto valiamo per il Padre</td></tr><tr><td>Matteo 6:33</td><td>Le priorità, poi la promessa</td></tr><tr><td>Filippesi 4:6, 7</td><td>Pregare, e ringraziare</td></tr><tr><td>1 Pietro 5:7</td><td>Gettare <i>tutta</i> l’ansia</td></tr></table><h2>Da fare questa settimana</h2><p>Ogni sera, scrivere una cosa bella della giornata.</p>'],
  en: ['Anxiety and trust', 'Study worksheet', '<h2>Where I start</h2><p>Jesus speaks to people with real worries: food, clothing, tomorrow. He does not scold them: he teaches them where to look.</p><h2>Three questions</h2><ol><li>What do the birds do, and what do they not do?</li><li>What does it mean to seek the Kingdom <b>first</b>, on an ordinary day?</li><li>Why are today’s troubles enough?</li></ol><h2>To connect</h2><table><tr><th>Verse</th><th>Idea</th></tr><tr><td>Matthew 6:26</td><td>What we are worth to the Father</td></tr><tr><td>Matthew 6:33</td><td>Priorities, then the promise</td></tr><tr><td>Philippians 4:6, 7</td><td>Pray, and give thanks</td></tr><tr><td>1 Peter 5:7</td><td>Throw <i>all</i> your anxiety</td></tr></table><h2>To do this week</h2><p>Every evening, write down one good thing about the day.</p>'],
};
const query = L('perdonare', 'forgive');
const root = "document.querySelector('.workspace-split.mod-root')";
const wide = [1180, 760];
const phone = [390, 800];
const matthew = (v) => `await p.openReader({ book: 40, chapter: 6, verse: ${v} });`;
const genesis = (v) => `await p.openReader({ book: 1, chapter: 3, verse: ${v} });`;
const lines = (v) => `document.querySelector('.lmp-verse[data-v="${v}"]')?.scrollIntoView({ block: 'center' }); await wait(2000); p.views().forEach((v) => v.showSelectedNoteLinks?.());`;
const pane = (...tabs) => `p.ui.paneTabs = ${JSON.stringify(tabs)};`;
const article = `await p.openLibraryDoc(p.library.byDocId.get('${DOC}'));`;
const toPar = (n) => `${root}.querySelector('[data-pid="${n}"]')?.scrollIntoView({ block: 'start' });`;
const scrabb = (state) => `await p.openScrabb({ focus: null, sel: null, study: null, map: null, ...${state} });`;

module.exports = {
  day: '2026, 11, 26, 9',
  pubs: [['w', '202608'], ['w', '202609'], ['w', '202610'], ['w', '202611'], ['mwb', '202611'], ['es26', ''], ['lff', ''], ['cl', ''], ['jy', '']],
  it: { sheet: sheet.it, codes: ['I', 'E'], files: filesOf('it'), marks: marks.it, answers: answers.it, doc: DOC, route: route('it'), jericho: 'Gerico', chat: chat.it, query: query.it, atlas, offRoute: ['Gerusalemme', 'Tiatira', 'Iconio', 'Lidia'], select: 'Dove sei', word: 'riscatto', cards: { forgive: 'Perdonare di cuore', paul: 'Paolo', trip: 'Secondo viaggio di Paolo', joseph: 'Giuseppe', note: 'Appunti/Meno ansia, più fiducia.md' } },
  en: { sheet: sheet.en, codes: ['E', 'S'], files: filesOf('en'), marks: marks.en, answers: answers.en, doc: DOC, route: route('en'), jericho: 'Jericho', chat: chat.en, query: query.en, atlas, offRoute: ['Jerusalem', 'Thyatira', 'Iconium'], select: 'Where are you', word: 'ransom', cards: { forgive: 'Forgive from the heart', paul: 'Paul', trip: 'Paul’s second journey', joseph: 'Joseph', note: 'Notes/Less anxiety, more trust.md' } },
  // size of the window; run = opens the screen; after = last touches.
  shots: {
    bible: { size: wide, run: pane('Note') + genesis(1), after: lines(1), wait: 2500 },
    verse: { size: [1300, 1300], run: "p.settings.paneOrder = ['Note', 'Nelle mie note', 'SCRABB', 'Note in calce', 'Riferimenti'];" + pane('Note', 'Nelle mie note', 'SCRABB', 'Note in calce', 'Riferimenti') + genesis(15), after: "document.querySelectorAll('.lmp-body').forEach((e) => e.style.setProperty('--lmp-pane-w', '510px')); p.settings.paneOrder = []; " + lines(15), wait: 3000 },
    // References, study notes and who quotes the verse; the letters in the text open the same references.
    refs: { size: [1300, 1040], run: pane('Approfondimenti', 'Riferimenti', 'Citato in') + 'await p.openReader({ book: 40, chapter: 24, verse: 14 });', after: "document.querySelectorAll('.lmp-body').forEach((e) => e.style.setProperty('--lmp-pane-w', '560px')); " + lines(14), wait: 3000 },
    // Places known by name and coordinates come with an atlas or an encyclopaedia: without them, the ones listed here. The names
    // off the route are those only mentioned in the chapter (letters from Jerusalem, Lydia's home town).
    journey: { size: [1300, 760], run: "while (!p.noteIndex.ready) await wait(200); const maps = p.library.maps && p.library.maps.list.some((m) => (m.places || []).some((x) => x.name === 'Derbe')) ? null : D.atlas; if (maps) p.library.maps = { pubs: p.library.pubs, list: [{ key: 'atlas', title: '', pub: '', places: maps.map(([name, lat, lon, region]) => ({ name, aliases: [], lat, lon, region })) }] }; p.ui.placesOff = { '44:16': D.offRoute };" + pane('Luoghi') + 'await p.openReader({ book: 44, chapter: 16, verse: 11 });', after: "document.querySelectorAll('.lmp-body').forEach((e) => e.style.setProperty('--lmp-pane-w', '600px')); " + lines(11) + ' await wait(5000);', wait: 3000 },
    parallels: { size: [1300, 860], run: "p.ui.parallels = true; await p.openReader({ book: 40, chapter: 14, verse: 13 }); await wait(2500); p.views().forEach((v) => v.paneVisible && v.togglePane());", after: "document.querySelector('.lmp-verse[data-v=\"13\"]')?.scrollIntoView({ block: 'center' }); await wait(500); [...document.querySelectorAll('.lmp-par-mark')].sort((a, b) => Math.abs(a.getBoundingClientRect().top - 430) - Math.abs(b.getBoundingClientRect().top - 430))[0]?.click(); await wait(1500); p.ui.parallels = false;", wait: 2500 },
    'tool-refs': { size: [620, 400], run: "await p.openReader({ book: 40, chapter: 6, verse: 9 }); p.views().forEach((v) => v.paneVisible && v.togglePane());", after: "const v9 = document.querySelector('.lmp-verse[data-v=\"9\"]'); v9.scrollIntoView({ block: 'start' }); await wait(500); v9.querySelector('.lmp-ref-mark')?.click(); await wait(900);", wait: 2000 },
    'tool-card': { size: [620, 400], run: genesis(15) + 'p.views().forEach((v) => v.paneVisible && v.togglePane());', after: "p.views()[0].linkToScrabb(p.bible.byNum.get(1), 3, 15); await wait(900);", wait: 2000 },
    word: { size: [1300, 1040], run: pane('Note') + 'await p.openReader({ book: 40, chapter: 20, verse: 28 });', after: "getSelection().removeAllRanges(); window.find(D.word); await wait(500); document.dispatchEvent(new Event('selectionchange')); await wait(500); p.views().find((v) => v.selInfo).studyWord(); await wait(6000); document.querySelector('.lmp-verse[data-v=\"28\"]').scrollIntoView({ block: 'center' }); document.querySelectorAll('.lmp-word-book').forEach((e, i) => { e.open = i < 1; }); await wait(800);", wait: 2500 },
    ask: { size: [1180, 820], run: "await p.openLibraryChat(); await wait(1200); const v = p.viewsOf('lampada-chat', 'chat')[0]; const now = Date.now(); const c = { id: 'readme', created: now, updated: now, ...D.chat }; const a = app.vault.adapter; const dir = p.settings.notesFolder + '/JW Library/chat'; if (!(await a.exists(dir))) await a.mkdir(dir); await a.write(dir + '/readme.json', JSON.stringify(c)); await v.openChat(c);", after: `${root}.querySelectorAll('.lmp-chat-main, .lmp-chat-main *').forEach((e) => { e.scrollTop = 0; });`, wait: 1500 },
    // Close-ups of single tools: small windows, so the text is large in the frame.
    'tool-colours': { size: [620, 400], run: "p.ui.paneTabs = ['Note'];" + genesis(9) + 'p.views().forEach((v) => v.paneVisible && v.togglePane());', after: "getSelection().removeAllRanges(); window.find(D.select); document.querySelector('.lmp-verse[data-v=\"9\"]').scrollIntoView({ block: 'center' }); await wait(700); document.dispatchEvent(new Event('selectionchange')); await wait(700);", wait: 2000 },
    'tool-preview': { size: [620, 400], run: article, after: toPar(11) + `await wait(500); ${root}.querySelector('[data-pid="11"] a')?.click(); await wait(1200);`, wait: 2500 },
    'tool-text': { size: [620, 400], run: genesis(1) + 'p.views().forEach((v) => v.paneVisible && v.togglePane());', after: "document.querySelector('svg.lucide-type')?.parentElement.click(); await wait(800);", wait: 2000 },
    'tool-lines': { size: [620, 400], run: `p.ui.libPar2 = D.codes[1]; p.ui.libPar2Mode = 'lines'; ${article}`, after: toPar(11), wait: 3000 },
    today: { size: wide, run: 'await p.openToday();' },
    week: { size: [1180, 620], run: "await p.openLibraryAt({ mode: 'week' });" },
    article: { size: wide, run: article, after: toPar(46), wait: 2500 },
    columns: { size: wide, run: `p.ui.libPar2 = D.codes[1]; p.ui.libPar2Mode = 'cols'; ${article}`, after: toPar(46), wait: 3000 },
    search: { size: [1000, 800], run: "await p.openToday(); await wait(800); p.openSearch(); await wait(500); const i = document.querySelector('.lmp-search-input'); i.value = D.query; i.dispatchEvent(new Event('input'));", wait: 4000 },
    map: { size: [1180, 900], run: scrabb("{ tab: 'cartine', map: '#geo', route: D.route }"), after: `${root}.querySelector('.leaflet-control-zoom-out')?.click(); await wait(5000);`, wait: 3500 },
    // The road of Luke 10:30, with its elevation profile (asks Open-Meteo).
    climb: { size: [1100, 860], run: scrabb("{ tab: 'cartine', map: '#geo', route: [D.route[D.route.length - 1], D.jericho] }"), after: `${root}.querySelector('.leaflet-control-zoom-out')?.click(); ${root}.querySelector('.scrabb-geo-climb button')?.click(); for (let i = 0; i < 40 && !${root}.querySelector('.scrabb-geo-profile'); i++) await wait(500); if (!${root}.querySelector('.scrabb-geo-profile')) return 'no elevation profile'; await wait(3000);`, wait: 3500 },
    timeline: { size: wide, run: scrabb("{ tab: 'cronologia' }"), after: `${root}.querySelector('[aria-label="Mostra tutto"], [aria-label="Show all"]')?.click(); await wait(800);`, wait: 1500 },
    graph: { size: wide, run: scrabb("{ tab: 'mappa', depth: 9, focus: p.scrabb.byName(D.cards.forgive).path }"), wait: 3500 },
    card: { size: wide, run: scrabb("{ tab: 'principi', list: 'principio', study: p.scrabb.byName(D.cards.forgive).path }"), wait: 2000 },
    // On a real phone the lines between words and notes are not drawn.
    'phone-bible': { size: phone, dark: true, run: 'p.ui.autoLinks = false; ' + pane('Note') + matthew(33) + 'p.views().forEach((v) => !v.paneVisible && v.togglePane());', after: "p.ui.autoLinks = true; await wait(500); [...document.querySelectorAll('.lmp-verse[data-v=\"33\"]')].forEach((e) => e.scrollIntoView({ block: 'start' })); await wait(100); p.views().forEach((v) => { v.mainEl.scrollTop -= 60; }); p.ui.autoLinks = false; await wait(700); p.views().forEach((v) => v.clearNoteLinks()); p.ui.autoLinks = true;", wait: 2500 },
    'phone-today': { size: phone, run: 'await p.openToday();' },
    'phone-article': { size: phone, run: article, settings: { readingTheme: 'sepia' }, after: toPar(46), wait: 2500 },
    pages: { size: [1180, 820], run: 'await p.openReader({ book: 23, chapter: 40 });', settings: { pageMode: 'spread', readingTheme: 'paper' }, wait: 2500 },
    // iPhone Duo: size of the window open and closed (without the strip of the system buttons).
    'duo-open': { size: [951, 669], run: genesis(1) + 'p.views().forEach((v) => v.paneVisible && v.togglePane());', settings: { pageMode: 'spread', readingTheme: 'paper', fontSize: 17 }, wait: 2500 },
    'duo-closed': { size: [461, 678], run: 'await p.openToday();' },
    note: { size: [1500, 860], app: false, run: matthew(26) + "p.views().forEach((v) => v.paneVisible && v.togglePane()); const f = app.vault.getAbstractFileByPath(D.cards.note); const leaf = app.workspace.getLeaf('split', 'vertical'); await leaf.openFile(f, { active: true });", wait: 2500 },
    // Obsidian's panes: a PDF, the Bible and below it the study article. Last: it leaves its panes open.
    windows: { size: [1500, 960], app: false, run: `const ws = app.workspace; const [bible, ...others] = ws.getLeavesOfType('lampada-app'); others.forEach((l) => l.detach()); const pdf = ws.createLeafBySplit(bible, 'vertical', true); await pdf.openFile(app.vault.getAbstractFileByPath(D.sheet[0] + '.pdf')); await bible.setViewState({ type: 'lampada-app', state: { area: 'bible', bible: { book: 40, chapter: 6, verse: 26 } } }); const doc = ws.createLeafBySplit(bible, 'horizontal'); await doc.setViewState({ type: 'lampada-app', state: { area: 'lib', lib: { mode: 'doc', sym: 'w', doc: '${DOC}' } } }); await wait(1500); p.views().forEach((v) => v.paneVisible && v.togglePane());`, after: "document.querySelector('.lmp-verse[data-v=\"26\"]')?.scrollIntoView({ block: 'center' }); if (D.codes[0] === 'E') document.querySelectorAll('.pdf-toolbar span').forEach((e) => { if (!e.children.length) e.textContent = e.textContent.replace(/^di /, 'of '); }); " + toPar(11), wait: 3500 },
  },
};
