# Lampada guide

**English** · [Italiano](guida.md)

[← Back to Lampada](../README.md)

- [How to install it](#how-to-install-it)
- [If something goes wrong](#if-something-goes-wrong)
- [Sync phone and computer](#sync-phone-and-computer)
- [Where the data is](#where-the-data-is)
- [What you can do](#what-you-can-do)
- [How to fill in a SCRABB card](#how-to-fill-in-a-card)

## How to install it

It takes about ten minutes. The steps are the same on a computer (Windows, Mac, Linux), phone, and tablet (Android, iPhone, iPad).

### 1. Install Obsidian

1. Download Obsidian, free:
   - **computer**: from [obsidian.md/download](https://obsidian.md/download);
   - **Android**: from the Google Play Store;
   - **iPhone and iPad**: from the App Store.
2. Open it and choose **Create new vault**. A vault is just a folder where Obsidian keeps your notes: give it a name, for example `Study`, and choose where to save it.
   - If you want to use the same vault on phone and computer, read [Sync phone and computer](#sync-phone-and-computer) first: with some methods the vault has to be created in a specific place.
3. If you already have a vault with your notes, you can use that one: Lampada does not touch the notes that are there.

### 2. Turn on community plugins

When it is first installed, Obsidian blocks plugins made by others.

1. Open **Settings**: the gear at the bottom left on a computer; on a phone tap ☰ (or swipe from the left), then the gear.
2. Go to **Community plugins**.
3. Tap **Turn on community plugins**. This turns off restricted mode.

### 3. Install BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) is a community plugin that installs plugins directly from GitHub and keeps them up to date. Lampada is installed with BRAT.

1. Still in **Settings → Community plugins**, tap **Browse**.
2. Search for `BRAT`, open **BRAT** (by TfTHacker), and tap **Install**.
3. When it is done, tap **Enable**.

### 4. Add Lampada with BRAT

1. Go back to **Settings**: at the bottom of the left column there is now **BRAT**. Open it.
2. Tap **Add beta plugin**.
3. In the repository field paste:
   ```
   https://github.com/rubengrep/lampada
   ```
   (`rubengrep/lampada` works too).
4. Leave the version on **Latest version** and leave **Enable after installing the plugin** checked.
5. Tap **Add plugin**. After a few seconds a notice appears: Lampada is installed.
6. Check in **Settings → Community plugins**: in the list of installed plugins, **Lampada** must be on. If it is not, turn it on.

**Updates.** BRAT checks for new versions of Lampada every time Obsidian starts, if *Auto-update plugins at startup* is on in its settings. You can also update by hand: in the BRAT settings, *Check for updates to all beta plugins and update* (or the command *BRAT: Check for updates…*).

<details>
<summary><b>Without BRAT: manual installation</b></summary>

1. Open the latest [release](https://github.com/rubengrep/lampada/releases) and download the three files `main.js`, `manifest.json`, and `styles.css`.
2. In the vault folder create the folder `.obsidian/plugins/lampada/` and copy the three files into it. The `.obsidian` folder is hidden: on a Mac show it with ⌘ Shift . in Finder, on Windows with *View → Hidden items*.
3. Close and reopen Obsidian, then turn on **Lampada** in **Settings → Community plugins**.

With this method updates do not arrive by themselves: repeat steps 1 and 2 for every new version.
</details>

### 5. First start: download the Bible

1. Open Lampada from the **lamp** icon in the left bar. On a phone the bar opens with ☰; or open the command palette and search for *Lampada*.
2. The **Today** page opens. At the top is the panel for downloading the Bible: choose the language and tap the button with the size of the file (about 15 MB).
3. A window shows the name and the exact address of the file on jw.org and a link to the terms of use: confirm and wait for the progress bar. Lampada converts the EPUB to its own format and opens Genesis 1.

If the Bible is missing later on, download it again with the command *Download the Bible*.

### 6. Download the publications

1. Open the **Library**, then the **Download publications…** window (there is also a command with the same name).
2. There are three ways:
   - **the symbol**, as in citations: for example `w26.01` (The Watchtower, January 2026), `mwb26.01` (meeting workbook), `g25.3` (Awake!), `lff`. Lampada shows the file and asks for confirmation, as for the Bible;
   - **New issues**: the issues that have come out of the periodicals you already have. Lampada looks for them once a day;
   - **an EPUB file** that you already have on the device.

A publication downloaded again is updated, without duplicates.

### 7. Adjust the settings (optional)

In **Settings → Lampada**:

- **Folder for your notes and data** (by default `Note Bibbia`, Italian for “Bible notes”): it holds the notes on verses and, in the subfolder `JW Library/`, highlights, bookmarks, answers, and reading position.
- **Single view** and **App mode**: Lampada behaves like an app of its own, with tabs at the bottom, and hides the Obsidian bars while you use it.
- **Import JW Library® backup**: to bring your notes, highlights, and bookmarks from JW Library® into Obsidian, first create a backup in the settings of JW Library®, then choose the `.jwlibrary` file here.
- **OpenRouter key**: only if you want the AI assistant in *Ask*. Without a key everything else works just the same.

Font, size, theme, and reading by pages are set from the **Aa** panel of the reader, and stay different on each device.

Lampada does not depend on other plugins: BRAT is only needed to install and update it.

### If something goes wrong

- **Lampada is not in the list of plugins**: close Obsidian completely and reopen it, then check again in *Community plugins*.
- **BRAT says it cannot find the repository**: check that you pasted the exact address, with no spaces at the end.
- **The download of the Bible or of a publication does not start**: an internet connection is needed only at that moment; try again with *Download the Bible* or *Download publications…*.
- **I added or removed files in `.lampada/` by hand**: use the command *Reload publications*.
- For anything else open an [issue](https://github.com/rubengrep/lampada/issues).

### Sync phone and computer

**Use whatever method you prefer.** Lampada has no sync of its own and does not require a particular one: it saves everything in the vault, as ordinary files. Anything that keeps the vault folder the same on your devices will do: a cloud folder, a program that copies folders between devices, Obsidian's own service, a sync plugin, Git. Use only one for the same vault, not two together.

What reaches the other devices depends on one thing: whether your method also copies **hidden folders**, those whose names start with a dot.

| | Copies the whole vault, hidden folders too | Skips hidden folders |
|---|---|---|
| Notes | yes | yes |
| Highlights, bookmarks, and answers (`.json` files) | yes | yes, if it copies every type of file |
| Lampada and its settings (`.obsidian`) | yes | only if it handles that folder; otherwise install Lampada on each device |
| Bible and publications (`.lampada`) | yes | no: download them on each device |

If your method has an option for hidden files, or for “all file types”, turn it on.

**On every new device**

1. Wait until the copy is finished before opening Obsidian. If you open it earlier, it creates empty settings that conflict with yours.
2. **Open the vault that is already there**: do not create a new one with the same name, it would be empty.
3. In *Settings → Community plugins* turn on plugins and check that Lampada is on. Obsidian asks for this on each device.
4. Close Obsidian completely and reopen it.

**The JW Library® backup is imported only once, on one device.** Notes, highlights, bookmarks, and answers reach the others through sync. If two devices change something before syncing, Lampada merges highlights, bookmarks, answers, and reading position by itself: the most recent change counts. If instead you change the same note in two places at the same moment, your sync method decides. Careful: a newly imported backup replaces the highlights of the previous one, so do not alternate backups from different devices.

<details>
<summary><b>Notes on some methods</b></summary>

These are only examples, not a list of the supported ones.

- **iCloud Drive** (iPhone, iPad, Mac): the vault must be in *iCloud Drive → Obsidian*, the folder with the app icon. On iPhone and iPad turn on *Store in iCloud* when you create it. Obsidian does not read files that are still only online: on macOS 15 or later right-click the Obsidian folder and choose *Keep Downloaded*. On Windows, iCloud Drive can duplicate or damage files: another method is better.
- **Syncthing** and similar programs: they copy the whole folder, hidden folders included.
- **Obsidian Sync**: on each device turn on *Sync all other types*, *Active community plugin list*, and *Installed community plugin list*. It does not copy `.lampada`: download the Bible and the publications on each device.
- **Sync plugins and Git**: check in their settings whether they include hidden folders and `.json` files.
</details>

**Can't find the settings of Lampada?** Almost always community plugins are not turned on yet on that device, or a different vault is open. Font, margins, reading theme, and pages are instead different on each device on purpose.

### On a computer without Obsidian

Where you cannot install Obsidian (for example an office PC), Lampada also opens in the browser. Turn on *Settings → Lampada web*: Lampada puts `Lampada.html` in the vault and updates it with every version. When the vault reaches that computer, open `Lampada.html` with a double click in Edge or Chrome and choose the vault folder. It is the same Lampada, with the same data. In the browser you cannot download publications, and notes are read-only. The code is in [lampada-web](https://github.com/rubengrep/lampada-web).

### Where the data is

| What | Where |
|---|---|
| Imported publications | `.lampada/markdown/`, a hidden folder that Obsidian does not index |
| Derived data (search, answer fields, covers) | `.lampada/data/` |
| Your data: highlights, bookmarks, answers, reading position | in the notes folder you choose, visible and yours |
| Your notes and the SCRABB cards | wherever you prefer in the vault |

If you add files to `.lampada/` by hand or with an importer, use the command *Reload publications*. The format of the publications is documented and open: anyone can write an importer for their own files.

---

## What you can do

### Bible

- Books, chapters, and text with poetry laid out as in the original, footnotes, and cross-references.
- **Word-by-word highlights** in six colors: select the text and choose the color.
- **Notes linked to the highlight.** Each note is tied to the words it refers to, and a thin line joins the highlighted word to its note in the panel. You see at once what each thought refers to.
- **Verse study panel**: your notes, the footnotes, where you wrote about it in your other notes, and the linked SCRABB cards. Each section turns on or off with a tap.
- Several Bible windows open together, bookmarks, and history.

### Library

- All the imported publications, divided by category, with word-by-word highlights in the articles too.
- **“Your answer” fields** under the study questions, to fill in as in the app.
- Clickable Bible references: the verse opens in a preview without losing your place.
- Any paragraph can be linked to a SCRABB card, copied, or opened in JW Library®.
- **More languages**: the same document in the other language, side by side or sentence by sentence (see [More languages](#more-languages)).

### More languages

For those who serve in a group or congregation of another language, or attend meetings in a language that is not their own. The interface is in English, Italian, Spanish, French, Portuguese (Brazil), and German. The publications can be in any of the 218 languages with the Bible in EPUB on jw.org.

- **One library per language**: the small language button at the top of Today, the Bible, and the Library switches to another language and opens the same page; from there you can also download a publication or the Bible in that language. “Other languages and favorites…” opens the full list, with search: tap the star next to a language and it stays at the top of every menu.
- **Languages side by side**: if a publication is there in at least two languages, the two-column button at the top of the document shows the same text in the other language too, in three ways:
  - **in columns**: each paragraph next to its own; on a phone and by pages the translation goes below;
  - **below each paragraph**;
  - **interlinear, sentence by sentence**: under each sentence, its translation. Sentences are matched by length, even when one language uses two where the other uses one. If the match is not certain, that paragraph is shown whole under the original.

  The choice applies to all documents, until you choose “This language only.”
- **Bible in two languages**: from the ⋯ menu of the reader, “Alongside” shows each verse in the other language too, in the same three ways. The verse numbers are the same, so the alignment is exact.
- **Notes in every language**: the notes on a verse or paragraph, and the answers in the “Your answer” fields, are seen in all languages.
- **Copy highlights to another language**: from the ⋯ menu of the Bible (for the chapter) or from the language menu of a document. Verses and paragraphs are the same in both languages; the words change, and you choose how to find them:
  - **fast**: statistical alignment sentence by sentence (the Gale and Church method) with anchors common to both languages (names, numbers, citations), on the device and offline. Whole sentences come out right; short pieces inside a long sentence are approximate;
  - **precise, with AI**: semantic alignment with a language model, which matches words by meaning even when the translation changes order and structure. Every result is checked against the text of the other language; if it does not match, the fast method is used. A single request for the whole chapter or article (needs the OpenRouter key).

  The copies have the same color, can be changed like the others, and parts already highlighted there are skipped. In the JW Library® backup each highlight goes out with its own language.
- **Translate your answer**: write the comment in the language that comes easiest to you, then use “Translate into…” from the light bulb of the field. The AI also receives the question and the paragraphs in the target language, so names, terms, and quotations are those of the publication. You can replace the text or keep the two versions one below the other.

### Today and the week

The home page brings together what you need today: the Bible reading of the week, the midweek meeting with the answers already prepared, the study article, “Resume” to go back to where you were, the bookmarks, and search.

### Comfortable reading

- **Aa** panel: font (Atkinson Hyperlegible, Merriweather, Literata, and others), size, line spacing, margins, alignment.
- Reading themes **Paper**, **Sepia**, and **Night**, independent of the Obsidian theme.
- Reading by **scrolling** or by **pages**, as on an e-reader: footer with the position, reading time left, “resume from here.”
- Long press on a word for its definition.

### Phone, tablet, and foldables

Lampada is designed for the phone first.

- **Tabs at the bottom** (Today, Bible, Library, SCRABB, Ask) and **App mode**, which hides Obsidian around Lampada.
- **Several panes**: with App mode off, drag a tab to an edge of the window to keep the Bible, a publication, a note, or a PDF next to each other. On a computer, *Move to new window* in the menu of the tab puts it on another screen.
- The study panel rises from the bottom like a **sheet you can drag**.
- The bars hide while you scroll. A tap on the text switches to full screen.
- 16 px text fields, so iOS does not zoom in while you write.
- Light loading: the publications are in a folder that Obsidian does not index, so even a vault with thousands of documents stays fast.
- **Foldables and iPhone Duo**: with the screen open like a book, Lampada recognizes the fold and puts **two pages side by side**, with the fold in the space between them. Where the fold is not detected, “Two pages” can be turned on by hand from the Aa panel or with a command to put in the phone toolbar.

### SCRABB: your study cards

The name is an Italian acronym: ***S**istema di **C**orrelazione, **R**icerche e **A**ppunti **B**asati sulla **B**ibbia*, a system for connecting research and notes based on the Bible.

A place to build, over time, your knowledge of the Bible: **principles, qualities, topics, Bible examples, illustrations, experiences, people, events, places, and books**. Each card is an ordinary Obsidian note. Lampada links them to each other and to the verses.

- **Cards**: for each principle, the linked verses, Bible examples, and illustrations, and where you spoke of it in your notes.
- **Timeline**: events and people on lanes, from creation to the last days, with zoom.
- **Map**: the web of connections between the cards, to explore starting from any card.
- **Maps**: the maps of the publications you have in the library (*Insight on the Scriptures*, *See the Good Land*, appendixes of the study Bible), with search by map or place, and the interactive map with places and routes: distances, days of travel, and, with *Show elevation*, the profile of the climbs and descents. On a Mac, *Read the names on the maps* finds the spot of each place.
- From the reader you can link a verse or a paragraph to a card with a tap.

#### How to fill in a card

Everything can be done in two ways: from the SCRABB view, without seeing any code, or by writing in the `.md` file of the card. The fields are the same: what you write by hand appears in SCRABB, and what you change in SCRABB ends up in the file.

**From SCRABB**

- **New card**: the **+** button in SCRABB. Choose name, type, verses, and linked cards. A card can also start:
  - from the command *SCRABB: link to a card…*, by typing a name that does not exist yet;
  - from text selected in a note, with *SCRABB: create an example from the selection…* or *SCRABB: save the selection as an illustration…*;
  - from the Bible or the Library, with “Link to SCRABB.”
- **Edit** (in the card's panel): changes all the fields.
  - Name (the note is renamed and the links are updated) and other names (`aliases`), by which you find it and link it.
  - Type and verses, one per line.
  - Links: “+ link” adds a card, × removes it.
  - Sources, that is, paragraphs of the publications: × removes them.
  - *Insight* article: “Choose…” looks for it in the library.
  - Category, question, and order in the list.
  - **Date for the Timeline**: year with B.C.E. / C.E. and an end year, each with its own “c.” if it is approximate; then the lane and free text (for example “11 years of reign”).
  - **Other fields**: your own, such as `outcome` or `speaker`. “+ field” adds one.
  - **Delete**, with two taps: the note goes to the trash chosen in Obsidian, from which it can be recovered.
- **Link**: quickly links the card to another one.
- **Verses and paragraphs**: in the Bible tap a verse, in the Library a paragraph, then “Link to SCRABB.” The verse goes in `versetti`, the paragraph in `fonti`.
- **The text of the card** is written in the note: “Open note.”

**In the `.md` file**

A card is a note with the `tipo` field in its properties. Lampada recognizes it in any folder of the vault. New cards go in the *Cards folder* (Settings → SCRABB), in one subfolder per type. The names of the fields and of the types are in Italian in every language, so the same vault works whatever language you use: the table explains them.

```yaml
---
tipo: persona
anno: -1767
anno_fine: -1657
corsia: Patriarchi
versetti:
  - "Genesis 39:2, 9"
  - "Genesis 45:4-8"
persone:
  - "[[Jacob]]"
luoghi:
  - "[[Egypt]]"
eventi:
  - "[[Israel enters Egypt]]"
tags: [scrabb/persona]
---
## Who he was
…
```

| Field | What goes in it |
|---|---|
| `tipo` | the type: `principio` (principle), `qualità` (quality), `tema` (topic), `modello` (Bible example), `illustrazione` (illustration), `esperienza` (experience), `situazione` (situation), `persona` (person), `evento` (event), `periodo` (period), `luogo` (place), or `libro` (book) |
| `versetti` | verses: a list of references, for example `"Romans 12:19"` |
| `principi`, `modelli`, `illustrazioni`, `esperienze`, `situazioni`, `persone`, `luoghi`, `eventi`, `temi` | links to other cards, in quotation marks: `"[[Moses]]"`. The field depends on the type of the linked card: qualities, topics, and books go in `temi`, events and periods in `eventi` |
| `fonti` | sources, paragraphs of the publications: `"[[w202512_…#^p12\|Title ¶12]]"` |
| `perspicacia` | link to the *Insight* article |
| `categoria` | group in the list, if the card is not linked to a topic |
| `domanda` | question shown under the title |
| `ordine` | number: position in the list, lowest first |
| `anno`, `anno_fine` | start and end year for the Timeline; before our era with a minus: `anno: -1513` |
| `approssimata` | approximate date, “c.”: `true` for both dates, `inizio` only for `anno`, `fine` only for `anno_fine` |
| `corsia` | lane of the Timeline: `Eventi` (events), `Patriarchi` (patriarchs), `Re (regno unito)` (kings, united kingdom), `Re di Giuda` (kings of Judah), `Re d’Israele` (kings of Israel), `Profeti` (prophets), `Gesù e la congregazione` (Jesus and the congregation), `Personaggi` (people), `Altro` (other). Without it, events and periods go in Eventi and people in Personaggi |
| `data` | text next to the date; `futuro` puts the card at the end of the Timeline |
| `aliases` | other names of the card |
| `tags` | `scrabb/<tipo>`: Lampada adds it when it creates the card; it is not needed to recognize it |

Every other field remains yours: Lampada does not use it and shows it in “Edit → Other fields.” Links written in the text of the card count too, as weaker connections. And a link to the card from any other note makes that note appear under “In my notes.” For illustrations and experiences, you also see where you used them.

### Your notes in Obsidian

- The Bible references in your notes (“Joh 3:16”, links, and wikilinks) become **clickable**, with a preview. Each verse knows in which of your notes it appears (“In my notes”).
- Type `@joh 3:16` to insert the verse, or turn references typed by hand into links.
- **`.jwlibrary` backup**: import notes, highlights, bookmarks, tags, and answers from a backup, and export a backup with the changes made in Obsidian. Import a newer backup whenever you like: notes changed in JW Library® are updated here too, those changed only here stay as they are, and if you changed the same text in both places Lampada keeps both.

### Ask: search and answers with sources

- **Search in the library**: look for a topic in all the imported publications and in the note folders you choose. The index recognizes the forms of words (forgive, forgives, forgiving…) in the main languages, and is built and searched on the device, offline. The first time, tap **Create the index** in *Ask*.
- **AI assistant (optional), RAG style**: first it looks in the local index for the relevant paragraphs, then it answers using **only** those, with a reference to each source that opens with a tap. If the sources are not enough, it says so.
- **Ideas for comments**: from the light bulb in the “Your answer” field, short suggestions based on the paragraph, the cited scriptures, and your notes. You can use the quick prompts or write your own request. If the prompt contains `{risposta}` (Italian for “answer”), it works on what you wrote in the field, for example “Shorten {risposta}”, instead of on the article.
- The assistant is **off by default** and works only with a key of your own.
