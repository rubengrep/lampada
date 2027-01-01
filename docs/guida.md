# Guida di Lampada

[English](guide.md) · **Italiano**

[← Torna a Lampada](../README.it.md)

- [Come si installa](#come-si-installa)
- [Se qualcosa non va](#se-qualcosa-non-va)
- [Sincronizzare telefono e computer](#sincronizzare-telefono-e-computer)
- [Cosa puoi fare](#cosa-puoi-fare)
- [Come si compila una scheda SCRABB](#come-si-compila-una-scheda)
- [Dove stanno i dati](#dove-stanno-i-dati)

## Come si installa

Servono una decina di minuti. I passaggi sono gli stessi su computer (Windows, Mac, Linux), telefono e tablet (Android, iPhone, iPad). Dove i nomi dei menu cambiano, Obsidian è in italiano. Se il tuo è in inglese, il nome inglese è tra parentesi.

### 1. Installa Obsidian

1. Scarica Obsidian, gratuito:
   - **computer**: da [obsidian.md/download](https://obsidian.md/download);
   - **Android**: dal Google Play Store;
   - **iPhone e iPad**: dall'App Store.
2. Aprilo e scegli **Crea nuovo vault** (*Create new vault*). Un vault è solo una cartella in cui Obsidian tiene le tue note: dagli un nome, per esempio `Studio`, e scegli dove salvarlo.
   - Se vuoi usare lo stesso vault su telefono e computer, leggi prima [Sincronizzare telefono e computer](#sincronizzare-telefono-e-computer): con alcuni metodi il vault va creato in un punto preciso.
3. Se hai già un vault con le tue note, puoi usare quello: Lampada non tocca le note che ci sono.

### 2. Attiva i plugin della community

Obsidian, appena installato, blocca i plugin creati da altri.

1. Apri le **Impostazioni** (*Settings*): l'ingranaggio in basso a sinistra sul computer; sul telefono tocca ☰ (o scorri da sinistra), poi l'ingranaggio.
2. Vai in **Plugin della community** (*Community plugins*).
3. Tocca **Attiva i plugin della community** (*Turn on community plugins*). Così disattivi la modalità con restrizioni.

### 3. Installa BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) è un plugin della community che installa i plugin direttamente da GitHub e li tiene aggiornati. Lampada si installa con BRAT.

1. Sempre in **Impostazioni → Plugin della community**, tocca **Sfoglia** (*Browse*).
2. Cerca `BRAT`, apri **BRAT** (di TfTHacker) e tocca **Installa** (*Install*).
3. Al termine tocca **Attiva** (*Enable*).

### 4. Aggiungi Lampada con BRAT

1. Torna nelle **Impostazioni**: nella colonna di sinistra, in fondo, c'è ora **BRAT**. Aprilo.
2. Tocca **Add beta plugin**.
3. Nel campo del repository incolla:
   ```
   https://github.com/rubengrep/lampada
   ```
   (va bene anche solo `rubengrep/lampada`).
4. Lascia la versione su **Latest version** e lascia spuntato **Enable after installing the plugin**.
5. Tocca **Add plugin**. Dopo qualche secondo compare un avviso: Lampada è installato.
6. Controlla in **Impostazioni → Plugin della community**: nell'elenco dei plugin installati **Lampada** deve essere attivo (interruttore acceso). Se non lo è, accendilo.

**Aggiornamenti.** BRAT controlla le nuove versioni di Lampada a ogni avvio di Obsidian, se nelle sue impostazioni è attivo *Auto-update plugins at startup*. Puoi anche aggiornare a mano: nelle impostazioni di BRAT, *Check for updates to all beta plugins and update* (o il comando *BRAT: Check for updates…*).

<details>
<summary><b>Senza BRAT: installazione a mano</b></summary>

1. Apri l'ultima [release](https://github.com/rubengrep/lampada/releases) e scarica i tre file `main.js`, `manifest.json` e `styles.css`.
2. Nella cartella del vault crea la cartella `.obsidian/plugins/lampada/` e copiaci dentro i tre file. La cartella `.obsidian` è nascosta: sul Mac la mostri con ⌘ Maiusc . nel Finder, su Windows con *Visualizza → Elementi nascosti*.
3. Chiudi e riapri Obsidian, poi attiva **Lampada** in **Impostazioni → Plugin della community**.

Con questo metodo gli aggiornamenti non arrivano da soli: per ogni nuova versione ripeti i passaggi 1 e 2.
</details>

### 5. Primo avvio: scarica la Bibbia

1. Apri Lampada dall'icona della **lampada** nella barra di sinistra. Sul telefono la barra si apre con ☰; in alternativa apri il riquadro dei comandi e cerca *Lampada*.
2. Si apre la pagina **Oggi**. In cima c'è il riquadro per scaricare la Bibbia: scegli la lingua e tocca il pulsante con il peso del file (circa 15 MB).
3. Una finestra mostra il nome e l'indirizzo esatto del file su jw.org e il rimando alle condizioni d'uso: conferma e attendi la barra di avanzamento. Lampada converte l'EPUB nel suo formato e apre Genesi 1.

Se più avanti la Bibbia manca, la riscarichi con il comando *Scarica la Bibbia*.

### 6. Scarica le pubblicazioni

1. Apri la **Biblioteca** e poi la finestra **Scarica pubblicazioni…** (c'è anche il comando con lo stesso nome).
2. Hai tre modi:
   - **il simbolo**, come nelle citazioni: per esempio `w26.01` (La Torre di Guardia di gennaio 2026), `mwb26.01` (Guida per l'adunanza), `g25.3` (Svegliatevi!), `lff`. Lampada mostra il file e chiede conferma, come per la Bibbia;
   - **Nuovi numeri**: i numeri usciti dei periodici che hai già. Lampada li cerca una volta al giorno;
   - **un file EPUB** che hai già sul dispositivo.

Una pubblicazione scaricata di nuovo si aggiorna, senza doppioni.

### 7. Sistema le impostazioni (facoltativo)

In **Impostazioni → Lampada**:

- **Cartella delle tue note e dei tuoi dati** (di base `Note Bibbia`): qui finiscono le note sui versetti e, nella sottocartella `JW Library/`, evidenziazioni, segnalibri, risposte e posizione di lettura.
- **Vista unica** e **Modalità app**: Lampada si comporta come un'app a sé, con le linguette in basso, e nasconde le barre di Obsidian mentre la usi.
- **Importa backup JW Library®**: se vuoi portare in Obsidian le note, le evidenziazioni e i segnalibri di JW Library®, prima crea un backup dalle impostazioni di JW Library®, poi scegli qui il file `.jwlibrary`.
- **Chiave OpenRouter**: solo se vuoi l'assistente AI di *Chiedi*. Senza chiave tutto il resto funziona lo stesso.

Carattere, dimensione, tema e lettura a pagine si regolano dal pannello **Aa** del lettore, e restano diversi su ogni dispositivo.

Lampada non dipende da altri plugin: BRAT serve solo per installarlo e aggiornarlo.

### Se qualcosa non va

- **Lampada non compare nell'elenco dei plugin**: chiudi del tutto Obsidian e riaprilo, poi controlla di nuovo in *Plugin della community*.
- **BRAT dice che non trova il repository**: controlla di aver incollato l'indirizzo esatto, senza spazi in fondo.
- **Il download della Bibbia o di una pubblicazione non parte**: serve la connessione a internet solo per quel momento; riprova con *Scarica la Bibbia* o *Scarica pubblicazioni…*.
- **Ho aggiunto o tolto file in `.lampada/` a mano**: usa il comando *Ricarica le pubblicazioni*.
- Per tutto il resto apri una [segnalazione](https://github.com/rubengrep/lampada/issues).

### Sincronizzare telefono e computer

**Usa il metodo che preferisci.** Lampada non ha una sincronizzazione sua e non ne richiede una in particolare: salva tutto nel vault, in normali file. Va bene qualsiasi cosa tenga uguale la cartella del vault sui tuoi dispositivi: una cartella nel cloud, un programma che copia le cartelle tra dispositivi, il servizio di Obsidian, un plugin di sincronizzazione, Git. Usane uno solo per lo stesso vault, non due insieme.

Quello che arriva agli altri dispositivi dipende da una cosa: se il tuo metodo copia anche le **cartelle nascoste**, quelle con il nome che comincia con un punto.

| | Copia tutto il vault, anche le cartelle nascoste | Salta le cartelle nascoste |
|---|---|---|
| Note | sì | sì |
| Evidenziazioni, segnalibri e risposte (file `.json`) | sì | sì, se copia ogni tipo di file |
| Lampada e le sue impostazioni (`.obsidian`) | sì | solo se gestisce quella cartella; altrimenti installa Lampada su ogni dispositivo |
| Bibbia e pubblicazioni (`.lampada`) | sì | no: vanno scaricate su ogni dispositivo |

Se il tuo metodo ha un'opzione per i file nascosti, o per «tutti i tipi di file», accendila.

**Su ogni dispositivo nuovo**

1. Aspetta che la copia sia finita prima di aprire Obsidian. Se lo apri prima, crea impostazioni vuote che vanno in conflitto con le tue.
2. **Apri il vault che c'è già**: non crearne uno nuovo con lo stesso nome, sarebbe vuoto.
3. In *Impostazioni → Plugin della community* attiva i plugin e controlla che Lampada sia accesa. Obsidian lo chiede su ogni dispositivo.
4. Chiudi del tutto Obsidian e riaprilo.

**Il backup di JW Library® si importa una volta sola, su un dispositivo.** Note, evidenziazioni, segnalibri e risposte arrivano agli altri con la sincronizzazione. Se due dispositivi cambiano qualcosa prima di sincronizzarsi, Lampada unisce da sola evidenziazioni, segnalibri, risposte e punto di lettura: vale la modifica più recente. Se invece cambi la stessa nota in due posti nello stesso momento, decide il tuo metodo di sincronizzazione. Attenzione: un nuovo backup importato sostituisce le evidenziazioni di quello precedente, quindi non alternare i backup di dispositivi diversi.

<details>
<summary><b>Note su alcuni metodi</b></summary>

Sono solo esempi, non l'elenco di quelli supportati.

- **iCloud Drive** (iPhone, iPad, Mac): il vault deve stare in *iCloud Drive → Obsidian*, la cartella con l'icona dell'app. Su iPhone e iPad accendi *Store in iCloud* quando lo crei. Obsidian non legge i file rimasti solo online: con macOS 15 o successivo fai clic destro sulla cartella Obsidian e scegli *Mantieni scaricato* (*Keep Downloaded*). Su Windows iCloud Drive può duplicare o rovinare i file: meglio un altro metodo.
- **Syncthing** e programmi simili: copiano tutta la cartella, comprese quelle nascoste.
- **Obsidian Sync**: su ogni dispositivo accendi *Sync all other types*, *Active community plugin list* e *Installed community plugin list*. Non copia `.lampada`: scarica la Bibbia e le pubblicazioni su ogni dispositivo.
- **Plugin di sincronizzazione e Git**: controlla nelle loro impostazioni se includono le cartelle nascoste e i file `.json`.
</details>

**Non trovi le impostazioni di Lampada?** Quasi sempre i plugin della community non sono ancora attivi su quel dispositivo, oppure è aperto un altro vault. Il carattere, i margini, il tema di lettura e le pagine sono invece diversi apposta su ogni dispositivo.

### Su un computer senza Obsidian

Dove non puoi installare Obsidian (per esempio un PC dell'ufficio), Lampada si apre anche nel browser. Accendi *Impostazioni → Lampada web*: Lampada mette `Lampada.html` nel vault e lo aggiorna a ogni versione. Quando il vault arriva su quel computer, apri `Lampada.html` con un doppio clic in Edge o Chrome e scegli la cartella del vault. È la stessa Lampada, con gli stessi dati. Nel browser non si scaricano pubblicazioni e le note si leggono soltanto. Il codice è in [lampada-web](https://github.com/rubengrep/lampada-web).

### Dove stanno i dati

| Cosa | Dove |
|---|---|
| Pubblicazioni importate | `.lampada/markdown/`, una cartella nascosta che Obsidian non indicizza |
| Dati ricavati (ricerca, campi risposta, copertine) | `.lampada/data/` |
| I tuoi dati: evidenziazioni, segnalibri, risposte, posizione di lettura | nella cartella delle note che scegli, visibili e tuoi |
| Le tue note e le schede SCRABB | dove preferisci nel vault |

Se aggiungi file in `.lampada/` a mano o con un importatore, usa il comando *Ricarica le pubblicazioni*. Il formato delle pubblicazioni è documentato e aperto: chiunque può scrivere un importatore per i propri file.

---

## Cosa puoi fare

### Bibbia

- Libri, capitoli e testo con la poesia impaginata come nell'originale, note in calce e rimandi ai versetti.
- **Evidenziazioni parola per parola** in sei colori: selezioni il testo e scegli il colore.
- **Note collegate all'evidenziazione.** Ogni nota è legata alle parole a cui si riferisce, e una linea leggera unisce la parola evidenziata alla sua nota nel pannello. Così vedi subito a cosa si riferisce ogni pensiero.
- **Pannello di studio del versetto**: le tue note, le note in calce, dove ne hai scritto nelle altre note e le schede SCRABB collegate. Ogni sezione si accende o si spegne con un tocco.
- Più finestre della Bibbia aperte insieme, segnalibri e cronologia.

### Biblioteca

- Tutte le pubblicazioni importate, divise per categoria, con evidenziazioni parola per parola anche negli articoli.
- **Campi "La tua risposta"** sotto le domande di studio, da compilare come nell'app.
- Riferimenti biblici cliccabili: il versetto si apre in un'anteprima senza perdere il punto.
- Per ogni paragrafo puoi collegarlo a una scheda SCRABB, copiarlo o aprirlo in JW Library®.
- **Più lingue**: lo stesso documento nell'altra lingua, affiancato o frase per frase (vedi [Più lingue](#più-lingue)).

### Più lingue

Per chi serve in un gruppo o in una congregazione di un'altra lingua, o va alle adunanze in una lingua che non è la sua. L'interfaccia è in italiano, inglese, spagnolo, francese, portoghese (Brasile) e tedesco. Le pubblicazioni possono essere in una qualsiasi delle 218 lingue con la Bibbia in EPUB su jw.org.

- **Una biblioteca per lingua**: il pulsantino «IT» in cima a Oggi, alla Bibbia e alla Biblioteca passa a un'altra lingua e apre la stessa pagina; da lì scarichi anche una pubblicazione o la Bibbia in quella lingua. «Altre lingue e preferite…» apre l'elenco completo, con la ricerca: tocca la stella accanto a una lingua e resta in cima a tutti i menu.
- **Lingue affiancate**: se una pubblicazione c'è in almeno due lingue, il pulsante a due colonne in cima al documento mostra lo stesso testo anche nell'altra lingua, in tre modi:
  - **in colonne**: ogni paragrafo accanto al suo; sul telefono e a pagine la traduzione va sotto;
  - **sotto ogni paragrafo**;
  - **interlineare, frase per frase**: sotto ogni frase la sua traduzione. Le frasi si abbinano in base alla lunghezza, anche quando una lingua ne usa due dove l'altra ne usa una. Se l'abbinamento non è sicuro, quel paragrafo si mostra intero sotto l'originale.

  La scelta vale per tutti i documenti, finché non scegli «Solo questa lingua».
- **Bibbia in due lingue**: dal menu ⋯ del lettore, «Affianca: English» mostra ogni versetto anche nell'altra lingua, negli stessi tre modi: **a colonne** (la traduzione accanto, dalla riga dove comincia il versetto; con la finestra stretta va sotto), **sotto** ogni paragrafo, o **interlineare**, frase per frase. I numeri dei versetti sono gli stessi, quindi l'allineamento è esatto.
- **Note in tutte le lingue**: le note su un versetto o su un paragrafo, e le risposte nei campi «La tua risposta», si vedono in tutte le lingue.
- **Copia le evidenziazioni in un'altra lingua**: dal menu ⋯ della Bibbia (per il capitolo) o dal menu della lingua di un documento. Versetti e paragrafi sono gli stessi nelle due lingue; cambiano le parole, e per trovarle scegli tu il metodo:
  - **veloce**: allineamento statistico frase per frase (metodo di Gale e Church) con ancore lessicali comuni alle due lingue (nomi, numeri, citazioni), sul dispositivo e senza rete. Le frasi intere vengono giuste; i pezzi corti dentro una frase lunga sono approssimati;
  - **preciso, con l'AI**: allineamento semantico con un modello linguistico, che abbina le parole per significato anche quando la traduzione cambia ordine e struttura. Ogni risultato si verifica sul testo dell'altra lingua; se non combacia, si usa il metodo veloce. Una sola richiesta per tutto il capitolo o l'articolo (serve la chiave di OpenRouter).

  Le copie hanno lo stesso colore, si possono modificare come le altre e le parti già evidenziate di là si saltano. Nel backup per JW Library® ogni evidenziazione esce con la sua lingua.
- **Traduci la tua risposta**: scrivi il commento nella lingua che ti viene più facile, poi dalla lampadina del campo «Traduci in English» (o in italiano). L'AI riceve anche la domanda e i paragrafi nella lingua di arrivo, così nomi, termini e citazioni sono quelli della pubblicazione. Puoi sostituire il testo o tenere le due versioni una sotto l'altra.

### Oggi e la settimana

La pagina iniziale mette insieme quello che serve oggi: la lettura biblica della settimana, l'adunanza infrasettimanale con le risposte già preparate, l'articolo di studio, "Riprendi" per tornare dove eri, i segnalibri e la ricerca.

### Una lettura comoda

- Pannello **Aa**: carattere (Atkinson Hyperlegible, Merriweather, Literata e altri), dimensione, interlinea, margini, allineamento.
- Temi di lettura **Carta**, **Seppia** e **Notte**, indipendenti dal tema di Obsidian.
- Lettura a **scorrimento** o a **pagine**, come su un lettore di libri: piè di pagina con la posizione, tempo di lettura rimasto, "riprendi dal punto".
- Tocco lungo su una parola per la definizione.

### Telefono, tablet e pieghevoli

Lampada è pensato prima di tutto per il telefono.

- **Linguette in basso** (Oggi, Bibbia, Biblioteca, SCRABB, Chiedi) e **modalità app**, che nasconde Obsidian intorno a Lampada.
- **Più riquadri**: con la modalità app spenta, trascina una scheda verso un bordo della finestra per tenere affiancati la Bibbia, una pubblicazione, una nota o un PDF. Sul computer, *Sposta in una nuova finestra* nel menu della scheda la porta su un altro schermo.
- Il pannello di studio sale dal basso come un **foglio da trascinare**.
- Le barre si nascondono mentre scorri. Un tocco sul testo passa a schermo intero.
- Campi di testo a 16 px, così iOS non ingrandisce la pagina mentre scrivi.
- Caricamento leggero: le pubblicazioni stanno in una cartella che Obsidian non indicizza, quindi anche un vault con migliaia di documenti resta veloce.
- **Pieghevoli e iPhone Duo**: con lo schermo aperto a libro Lampada riconosce la piega e mette **due pagine affiancate**, con la piega nello spazio tra le pagine. Dove la piega non si rileva, "Due pagine" si attiva a mano dal pannello Aa o da un comando da mettere nella barra del telefono.

### SCRABB: le tue schede di studio

Il nome è un acronimo: ***S**istema di **C**orrelazione, **R**icerche e **A**ppunti **B**asati sulla **B**ibbia*.

Uno spazio per costruire, nel tempo, la tua conoscenza della Bibbia: **principi, qualità, temi, modelli biblici, illustrazioni, esperienze, personaggi, eventi, luoghi e libri**. Ogni scheda è una normale nota di Obsidian. Lampada le collega tra loro e ai versetti.

- **Schede**: per ogni principio, i versetti, i modelli biblici e le illustrazioni collegate, e dove ne hai parlato nelle tue note.
- **Cronologia**: eventi e personaggi su corsie, dalla creazione agli ultimi giorni, con zoom.
- **Mappa**: la rete dei collegamenti tra le schede, da esplorare partendo da qualsiasi scheda.
- **Cartine**: le cartine delle pubblicazioni che hai in biblioteca (*Perspicacia*, *Vedete il buon paese*, appendici della Bibbia per lo studio), con la ricerca per cartina o per luogo, e la cartina navigabile con i luoghi e i percorsi: distanze, giorni di viaggio e, con *Mostra il dislivello*, il profilo delle salite e delle discese. Sul Mac, *Leggi i nomi sulle cartine* trova il punto di ogni luogo.
- Dal lettore puoi collegare un versetto o un paragrafo a una scheda con un tocco.

#### Come si compila una scheda

Tutto si può fare in due modi: dalla vista SCRABB, senza vedere il codice, oppure scrivendo nel file `.md` della scheda. I campi sono gli stessi: quello che scrivi a mano compare in SCRABB, e quello che cambi in SCRABB finisce nel file.

**Da SCRABB**

- **Nuova scheda**: pulsante **+** in SCRABB. Scegli nome, tipo, versetti e le schede collegate. Una scheda nasce anche:
  - dal comando *SCRABB: collega a una scheda…*, scrivendo un nome che non c'è ancora;
  - da un testo selezionato in una nota, con *SCRABB: crea un modello dalla selezione…* o *SCRABB: salva la selezione come illustrazione…*;
  - dalla Bibbia o dalla Biblioteca, con «Collega a SCRABB».
- **Modifica** (nel riquadro della scheda): cambi tutti i campi.
  - Nome (la nota si rinomina e i link si aggiornano) e altri nomi (`aliases`), con cui la trovi e la colleghi.
  - Tipo e versetti, uno per riga.
  - Collegamenti: «+ collega» aggiunge una scheda, × la toglie.
  - Fonti, cioè i paragrafi delle pubblicazioni: × le toglie.
  - Articolo di Perspicacia: «Scegli…» lo cerca nella biblioteca.
  - Categoria, domanda e ordine nell'elenco.
  - **Data per la Cronologia**: anno con a.E.V. / E.V. e «fino a», ognuno con il suo «ca.» se è approssimativo; poi la corsia e un testo libero (es. «11 anni di regno»).
  - **Altri campi**: quelli tuoi, come `esito` o `oratore`. «+ campo» ne aggiunge uno.
  - **Elimina**, con due tocchi: la nota va nel cestino scelto in Obsidian, da cui si recupera.
- **Collega**: collega in fretta la scheda a un'altra.
- **Versetti e paragrafi**: nella Bibbia tocca un versetto, nella Biblioteca un paragrafo, poi «Collega a SCRABB». Il versetto va in `versetti`, il paragrafo in `fonti`.
- **Il testo della scheda** («Chi era», «Momenti chiave»…) si scrive nella nota: «Apri nota».

**Nel file `.md`**

Una scheda è una nota con il campo `tipo` nelle proprietà. Lampada la riconosce in qualsiasi cartella del vault. Le schede nuove vanno nella *Cartella delle schede* (Impostazioni → SCRABB), in una sottocartella per tipo.

```yaml
---
tipo: persona
anno: -1767
anno_fine: -1657
corsia: Patriarchi
versetti:
  - "Genesi 39:2, 9"
  - "Genesi 45:4-8"
persone:
  - "[[Giacobbe]]"
luoghi:
  - "[[Egitto]]"
eventi:
  - "[[Israele entra in Egitto]]"
perspicacia: "[[it_giuseppe_1200002515|Perspicacia · Giuseppe]]"
tags: [scrabb/persona]
---
## Chi era
…
```

| Campo | Cosa ci va |
|---|---|
| `tipo` | `principio`, `qualità`, `tema`, `modello`, `illustrazione`, `esperienza`, `situazione`, `persona`, `evento`, `periodo`, `luogo` o `libro` |
| `versetti` | elenco di riferimenti, es. `"Romani 12:19"` |
| `principi`, `modelli`, `illustrazioni`, `esperienze`, `situazioni`, `persone`, `luoghi`, `eventi`, `temi` | link ad altre schede, tra virgolette: `"[[Mosè]]"`. Il campo dipende dal tipo della scheda collegata: qualità, temi e libri vanno in `temi`, eventi e periodi in `eventi` |
| `fonti` | paragrafi delle pubblicazioni: `"[[w202512_…#^p12\|Titolo ¶12]]"` |
| `perspicacia` | link all'articolo di Perspicacia |
| `categoria` | gruppo nell'elenco, se la scheda non è collegata a un tema |
| `domanda` | mostrata sotto il titolo |
| `ordine` | numero: posizione nell'elenco, i più bassi prima |
| `anno`, `anno_fine` | anni per la Cronologia; prima della nostra èra con il meno: `anno: -1513` |
| `approssimata` | data approssimativa, «ca.»: `true` per tutte e due le date, `inizio` solo per `anno`, `fine` solo per `anno_fine` |
| `corsia` | riga della Cronologia: `Eventi`, `Patriarchi`, `Re (regno unito)`, `Re di Giuda`, `Re d’Israele`, `Profeti`, `Gesù e la congregazione`, `Personaggi`, `Altro`. Senza, eventi e periodi vanno in Eventi e le persone in Personaggi |
| `data` | testo accanto alla data; `futuro` mette la scheda in fondo alla Cronologia |
| `aliases` | altri nomi della scheda |
| `tags` | `scrabb/<tipo>`: lo mette Lampada quando crea la scheda; non serve per riconoscerla |

Ogni altro campo resta tuo: Lampada non lo usa e lo mostra in «Modifica → Altri campi». Contano anche i link scritti nel testo della scheda, come collegamenti più deboli. E un link alla scheda da qualsiasi altra nota la fa comparire sotto «Nelle mie note». Per illustrazioni ed esperienze, compare anche dove le hai usate.

### Le tue note in Obsidian

- I riferimenti biblici scritti nelle tue note ("Gv 3:16", link e wikilink) diventano **cliccabili**, con anteprima. Ogni versetto sa in quali tue note compare ("Nelle mie note").
- Scrivi `@gv 3:16` per inserire il versetto, oppure converti in link i riferimenti scritti a mano.
- **Backup delle note `.jwlibrary`**: importi note, evidenziazioni, segnalibri, tag e risposte da un backup, ed esporti un backup con le modifiche fatte in Obsidian. Puoi importare un backup più recente quando vuoi: le note cambiate in JW Library® si aggiornano anche qui, quelle cambiate solo qui restano come sono e, se hai cambiato lo stesso testo da tutte e due le parti, Lampada li tiene entrambi.

### Chiedi: ricerca e risposte con le fonti

- **Ricerca nella biblioteca**: cerca un argomento in tutte le pubblicazioni importate e nelle cartelle di note che scegli. L'indice riconosce le forme delle parole (perdono, perdonare, perdonò…) nelle lingue principali, ed è costruito e interrogato sul dispositivo, offline. La prima volta tocca **Crea l'indice** in *Chiedi*.
- **Assistente AI (facoltativo), in stile RAG**: prima cerca nell'indice locale i paragrafi pertinenti, poi risponde usando **solo** quelli, con il rimando a ogni fonte da aprire con un tocco. Se le fonti non bastano, lo dice.
- **Spunti per i commenti**: dalla lampadina nel campo "La tua risposta", proposte brevi basate sul paragrafo, sulle scritture citate e sulle tue note. Puoi usare i prompt rapidi o scrivere la tua richiesta. Se il prompt contiene `{risposta}`, lavora su quello che hai scritto nel campo (per esempio «Accorcia {risposta}») invece che sull'articolo.
- L'assistente è **spento di base** e funziona solo con una tua chiave.
