import { routeMacLinks } from './mac-links.js';
import { ItemView, Plugin, MarkdownView, Notice, TFile, setIcon, debounce, Platform, normalizePath } from 'obsidian';
import { fillVerses } from './quotes.js';
import { BibleData } from './bible-data.js';
import { BibleDownloadModal, epubInfo } from './bible-epub.js';
import { EpubImportModal, findNewIssues, importInfo, runNewIssues } from './library-epub.js';
import { findInPage } from './find-bar.js';
import { GotoModal, NoteRefsModal, RefSuggest, SearchModal } from './bible-modals.js';
import { BibleView } from './bible-view.js';
import { LIB_VIEW_TYPE, LibraryData, hasOwnDocs } from './library-data.js';
import { LibraryView } from './library-view.js';
import { CHAT_VIEW_TYPE, LibraryChatView, LibrarySearch } from './library-chat.js';
import { APP_VIEW_TYPE, LampadaView } from './shell.js';
import { TODAY_VIEW_TYPE, TodayView } from './today.js';
import { DATA_DIR, DEFAULT_SETTINGS, INDEX_MIRROR, VIEW_TYPE, baseLang, dataDir, pubLang } from './constants.js';
import { fileSrc, linkDest, writeBinary } from './file.js';
import { MAIN_LANGS, contentLang, isRtl, pubLangs, setLang, t } from './i18n.js';

// Settings saved per device (computer and phone usually want them different): they live in Obsidian's
// localStorage and not in data.json, which syncs. If they were there, data.json would always differ between devices.
const DEVICE_KEY = 'lampada-lettura';
const DEVICE_SETTINGS = ['fontFamily', 'fontSize', 'lineHeight', 'margins', 'justify', 'pageMode', 'readingTheme', 'paneWidth', 'readerLocation', 'seenVersion'];
const DEVICE_UI_KEY = 'lampada-ui-dispositivo';
const DEVICE_UI = ['appMode', 'recent', 'searches'];
const without = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));

/**
 * data.json changed by another device: three-way merge (base = the file as we last read or wrote it).
 * For each entry of settings and ui, whoever changed it wins: if here it equals the base, the other one's; for `last`
 * (where you are reading in the Bible) the most recent one.
 */
function mergeData(base, mine, theirs) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const merge3 = (b = {}, m = {}, o = {}) => {
    const out = { ...o };
    for (const k of new Set([...Object.keys(m), ...Object.keys(b)])) {
      if (same(m[k], b[k])) continue;
      if (k in m) out[k] = m[k];
      else delete out[k];
    }
    return out;
  };
  const last = [mine.last, theirs.last].filter(Boolean).sort((a, b) => (b.t || 0) - (a.t || 0))[0] || null;
  return { settings: merge3(base.settings, mine.settings, theirs.settings), last, ui: merge3(base.ui, mine.ui, theirs.ui) };
}
import { BibleSettingTab } from './settings.js';
import { NoteIndex } from './note-index.js';
import { MEASURES, READING_THEMES } from './reading.js';
import { JwlExportModal } from './jwl-export.js';
import { formatIssue, jwlTag, langOfMeps, safeFileName, unzipEntries } from './jwl-formats.js';
import { ReadingPlans } from './reading-plans.js';
import { JwlImportModal, JwlImporter } from './jwl-import.js';
import { SCRABB_ALL_LISTS, SCRABB_TEACHINGS, SCRABB_TYPES, SCRABB_VIEW_TYPE, ScrabbIndex, scrabbBody, scrabbFold, scrabbListOf } from './scrabb-data.js';
import { ScrabbNewModal, ScrabbPickModal, ScrabbSuggest } from './scrabb-modals.js';
import { ScrabbView } from './scrabb-view.js';
import { categoryOf, cleanSnippet, codesFromJwUrl, formatNoteBlock, jwLibraryUrl, newGuid, parseCode, parseNoteFile, refFromCodes, sleep, stripFrontmatter, verseCode } from './text.js';
import { PlacesModal, bookmarkKey, imageTexts, nativeChrome, openImageViewer, pubLangItems, zoomableImage } from './ui.js';
import { NewsModal, newsAfterUpdate, newsBetween } from './whats-new.js';
import { autoUpdateWebViewer, updateWebViewerNow } from './web.js';
import CHANGELOG from '../CHANGELOG.md';

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

class LampadaPlugin extends Plugin {
  async onload() {
    // Extensions: data and action providers (see "API per estensioni" in CLAUDE.md).
    this.providers = [];
    if (Platform.isMacOS && Platform.isDesktopApp) {
      const route = (win) => this.register(routeMacLinks(win, window.require('child_process').execFile));
      route(window);
      this.registerEvent(this.app.workspace.on('window-open', (_, win) => route(win)));
    }
    await this.loadAll();
    await this.detectBaseLang();
    await this.moveDerivedData();
    this.bible = new BibleData(this);
    this.lastMarkdownView = null;
    const save = debounce(() => this.saveAll(false), 800, true);
    // userData = true when highlights, bookmarks or answers change: the shared file (3+ MB)
    // is rewritten only then, not at every chapter opened or section closed.
    this.requestSave = (userData) => {
      if (userData) this.userDataDirty = true;
      save();
    };

    this.noteIndex = new NoteIndex(this);
    // Highlights and bookmarks: loaded right away, not at the end of startup, so they appear together with the text.
    this.userDataReady = this.loadUserData().catch((e) => console.warn('[lampada] evidenziazioni non caricate', e));
    this.registerView(VIEW_TYPE, (leaf) => new BibleView(leaf, this));
    this.library = new LibraryData(this);
    this.readingPlans = new ReadingPlans(this);
    this.registerView(LIB_VIEW_TYPE, (leaf) => new LibraryView(leaf, this));
    // Single view: Bible, Library, SCRABB and Ask inside one shell, with a single history.
    this.registerView(APP_VIEW_TYPE, (leaf) => new LampadaView(leaf, this));
    this.registerView(TODAY_VIEW_TYPE, (leaf) => new TodayView(leaf, this));
    this.addCommand({ id: 'open-today', name: t('Today (week, resume, bookmarks)'), callback: () => this.openToday() });
    const ribbon = (icon, title, fn) => !this.settings.appShell && this.addRibbonIcon(icon, title, fn);
    if (this.settings.appShell) this.addRibbonIcon('lamp', t('Open Lampada'), () => this.openApp());
    this.addCommand({
      id: 'refresh',
      name: t('Reload publications'),
      callback: () => this.refresh().then(() => new Notice(t('Publications reloaded')), (e) => new Notice(t('Reload failed: {err}', { err: e.message }))),
    });
    this.addCommand({ id: 'download-bible', name: t('Download the Bible'), callback: () => new BibleDownloadModal(this).open() });
    this.addCommand({ id: 'news', name: t('What\'s new in Lampada'), callback: () => this.showNews() });
    // ponytail: temporary, to adapt the layout to Obsidian 1.16 on the phone; remove when done
    if (!Platform.isWeb) this.addCommand({ id: 'web-update', name: t('Lampada web: update Lampada.html in the vault'), callback: () => updateWebViewerNow(this) });
    this.addCommand({ id: 'import-epub', name: t('Download publications…'), callback: () => new EpubImportModal(this).open() });
    this.addCommand({ id: 'new-issues', name: t('Check for new issues'), callback: () => runNewIssues(this) });
    this.addCommand({ id: 'open-app', name: t('Open Lampada (Bible, Library, SCRABB, Ask)'), callback: () => this.openApp() });
    this.addCommand({ id: 'app-mode', name: t('App mode: hide Obsidian around Lampada (on/off)'), icon: 'maximize-2', callback: () => this.toggleAppMode() });
    ribbon('library-big', t('Open the library'), () => this.openLibrary());
    // To put in the phone toolbar: when folding the iPhone Duo you switch to two pages with one tap.
    this.addCommand({
      id: 'two-pages',
      name: t('Reading: two pages side by side (on/off)'),
      icon: 'book-open',
      callback: async () => {
        const s = this.settings;
        if (s.pageMode === 'spread') s.pageMode = this.ui.pageModeBefore || 'scroll';
        else {
          this.ui.pageModeBefore = s.pageMode;
          s.pageMode = 'spread';
        }
        await this.settingsChanged();
      },
    });
    this.addCommand({ id: 'open-library', name: t('Open the library (publications)'), callback: () => this.openLibrary() });
    this.addCommand({ id: 'open-week', name: t('This week’s meetings'), callback: () => this.openLibraryAt({ mode: 'week' }) });
    // Ask the library: the AI searches the paragraphs of the publications (index in .lampada/data/search) and answers with sources.
    this.librarySearch = new LibrarySearch(this);
    this.registerView(CHAT_VIEW_TYPE, (leaf) => new LibraryChatView(leaf, this));
    ribbon('messages-square', t('Ask the library'), () => this.openLibraryChat());
    this.addCommand({ id: 'library-chat', name: t('Ask the library (AI)'), callback: () => this.openLibraryChat() });
    this.addCommand({
      id: 'library-covers',
      name: t('Download missing publication covers'),
      checkCallback: (checking) => {
        if (!this.has('downloadCovers')) return false;
        if (!checking)
          this.ask('downloadCovers').then(
            (got) => new Notice(got ? t('{n} covers added', { n: got }) : t('No new covers found')),
            (e) => new Notice(t('Covers not downloaded: {err}', { err: e.message }))
          );
        return true;
      },
    });
    this.scrabb = new ScrabbIndex(this);
    this.registerView(SCRABB_VIEW_TYPE, (leaf) => new ScrabbView(leaf, this));
    ribbon('waypoints', t('Open SCRABB'), () => this.openScrabb());
    this.addCommand({ id: 'scrabb-open', name: t('SCRABB: open'), callback: () => this.openScrabb() });
    this.addCommand({
      id: 'scrabb-open-card',
      name: t('SCRABB: open the card for this note'),
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        const ok = !!(f && this.scrabb && this.scrabb.get(f.path));
        if (ok && !checking) this.showInScrabb(f.path);
        return ok;
      },
    });
    this.registerEvent(this.app.workspace.on('file-open', () => this.updateScrabbAction(this.app.workspace.getMostRecentLeaf())));
    this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => this.updateScrabbAction(leaf)));
    this.registerEvent(this.app.workspace.on('lampada:scrabb-changed', () => this.app.workspace.iterateAllLeaves((l) => this.updateScrabbAction(l))));
    this.addCommand({ id: 'scrabb-link', name: t('SCRABB: link to a card…'), editorCallback: (editor) => this.scrabbLink(editor) });
    for (const [id, tipo, name] of [
      ['scrabb-example', 'modello', t('SCRABB: create an example from the selection…')],
      ['scrabb-illustration', 'illustrazione', t('SCRABB: save the selection as an illustration…')],
    ]) {
      this.addCommand({
        id,
        name,
        editorCheckCallback: (checking, editor, ctx) => {
          if (!editor.somethingSelected() || !ctx.file) return false;
          if (!checking) this.scrabbFromSelection(editor, ctx.file, tipo);
          return true;
        },
      });
    }
    this.addCommand({ id: 'scrabb-insert-illustration', name: t('SCRABB: insert an illustration…'), editorCallback: (editor) => this.scrabbInsertIllustration(editor) });
    this.addCommand({
      id: 'scrabb-show',
      name: t('SCRABB: show the current note'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const fm = file && this.app.metadataCache.getFileCache(file)?.frontmatter;
        if (!fm || !SCRABB_TYPES[String(fm.tipo || '').toLowerCase()]) return false;
        if (!checking) this.showInScrabb(file.path);
        return true;
      },
    });
    this.registerEditorSuggest(new ScrabbSuggest(this));
    // Right click in the editor: link the text to a card without looking for the commands.
    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, editor, info) => {
        const sel = editor.somethingSelected();
        menu.addItem((i) => i.setTitle(sel ? t('SCRABB: link the selection to a card…') : t('SCRABB: link to a card…')).setIcon('waypoints').onClick(() => this.scrabbLink(editor)));
        if (sel && info.file) {
          menu.addItem((i) => i.setTitle(t('SCRABB: create an example from the selection…')).setIcon(SCRABB_TYPES.modello.icon).onClick(() => this.scrabbFromSelection(editor, info.file, 'modello')));
          menu.addItem((i) => i.setTitle(t('SCRABB: save as illustration…')).setIcon(SCRABB_TYPES.illustrazione.icon).onClick(() => this.scrabbFromSelection(editor, info.file, 'illustrazione')));
        } else menu.addItem((i) => i.setTitle(t('SCRABB: insert an illustration…')).setIcon(SCRABB_TYPES.illustrazione.icon).onClick(() => this.scrabbInsertIllustration(editor)));
      })
    );
    this.registerEditorSuggest(new RefSuggest(this));
    this.registerHoverLinkSource(VIEW_TYPE, { display: 'Lampada', defaultMod: true });
    ribbon('book-open', t('Open the Bible'), () => this.openReader());
    this.addSettingTab(new BibleSettingTab(this.app, this));
    // Language changed in settings: open views are recreated with the new texts (commands change at the next startup).
    this.registerEvent(this.app.workspace.on('lampada:language', () => this.reopenViews()));

    this.addCommand({ id: 'open', name: t('Open the Bible'), callback: () => this.openReader() });
    this.addCommand({ id: 'open-tab', name: t('Open the Bible in a tab'), callback: () => this.openReader(null, 'tab') });
    this.addCommand({ id: 'open-sidebar', name: t('Open the Bible in the right sidebar'), callback: () => this.openReader(null, 'right') });
    this.addCommand({ id: 'open-left', name: t('Open the Bible in the left sidebar'), callback: () => this.openReader(null, 'left') });
    this.addCommand({
      id: 'goto',
      name: t('Go to reference…'),
      callback: () => new GotoModal(this, (ref) => this.openReader(ref)).open(),
    });
    this.addCommand({
      id: 'find-in-page',
      name: t('Find in this page'),
      checkCallback: (checking) => {
        const v = this.pageView();
        if (v && !checking) findInPage(v);
        return !!v;
      },
    });
    this.addCommand({ id: 'search', name: t('Search or ask (Bible, publications, paragraphs, SCRABB, notes, AI)…'), callback: () => this.openSearch() });
    const viewCmd = (id, name, fn) =>
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const view = this.activeBible();
          if (!view) return false;
          if (!checking) fn(view);
          return true;
        },
      });
    viewCmd('next-chapter', t('Next chapter'), (v) => v.stepChapter(1));
    viewCmd('prev-chapter', t('Previous chapter'), (v) => v.stepChapter(-1));
    this.addCommand({
      id: 'back',
      name: t('Back'),
      checkCallback: (checking) => {
        const shell = this.app.workspace.getActiveViewOfType(LampadaView);
        const view = shell || this.activeBible();
        if (!view) return false;
        if (!checking) view.goBack();
        return true;
      },
    });
    this.addCommand({
      id: 'open-current-file',
      name: t('Open the current file in the reader'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const ref = file && this.bible.loadPromise ? this.bible.refFromFile(file) : null;
        if (!file || !file.path.startsWith(this.bible.bibleFolder + '/')) return false;
        if (!checking) this.bible.ensureLoaded().then(() => this.openReader(this.bible.refFromFile(file) || ref));
        return true;
      },
    });

    this.addCommand({
      id: 'convert-refs',
      name: t('Convert Bible references to links (line or selection)'),
      editorCallback: (editor) => this.convertRefs(editor, false),
    });
    this.addCommand({
      id: 'convert-refs-note',
      name: t('Convert all Bible references in the note to links'),
      editorCallback: (editor) => this.convertRefs(editor, true),
    });
    this.addCommand({
      id: 'insert-verse',
      name: t('Insert verse…'),
      editorCallback: (editor) =>
        new GotoModal(this, async (ref) => {
          if (!ref.chapter) return;
          const data = await this.bible.getChapter(ref.book, ref.chapter);
          const verses = this.bible.versesOf(ref);
          const text = verses.map((v) => (verses.length > 1 ? `${v} ` : '') + this.bible.verseText(data, v)).join(' ');
          const link = this.bible.formatLink(ref);
          editor.replaceSelection(verses.length ? this.fillTemplate({ link, label: this.bible.refLabel(ref), text }) : link);
          this.openAfterCite(ref, editor);
        }).open(),
    });
    this.addCommand({
      id: 'open-ref-at-cursor',
      name: t('Open the reference under the cursor in the reader'),
      editorCallback: async (editor) => {
        await this.bible.ensureLoaded();
        const cur = editor.getCursor();
        const hits = this.bible.scanLine(editor.getLine(cur.line), true);
        const hit = hits.find((h) => cur.ch >= h.start && cur.ch <= h.end) || hits[0];
        if (hit) this.openReader(hit.ref);
        else new Notice(t('No Bible reference on this line.'));
      },
    });
    this.addCommand({ id: 'import-jwlibrary', name: t('Import JW Library® backup…'), callback: () => new JwlImportModal(this).open() });
    this.addCommand({ id: 'export-jwlibrary', name: t('Export JW Library® backup…'), callback: () => new JwlExportModal(this).open() });
    this.addCommand({
      id: 'note-refs',
      name: t('Show the verses cited in this note'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== 'md') return false;
        if (!checking) this.showNoteRefs(file);
        return true;
      },
    });

    this.setupLinkHandling();
    // SCRABB cards are indexed after the Bible (the verses are needed), even if the view is not open.
    this.app.workspace.onLayoutReady(() => window.setTimeout(() => this.scrabb.ensure(), Platform.isMobile ? 9000 : 3500));
    // Obsidian's empty tab: "Open Lampada" next to New note, New Base…
    const emptyTabs = () => {
      for (const leaf of this.app.workspace.getLeavesOfType('empty')) {
        const list = leaf.view.containerEl.querySelector('.empty-state-action-list');
        if (!list || list.querySelector('.lmp-empty-open')) continue;
        const b = createDiv({ cls: 'text-icon-button tappable mod-pill empty-state-action lmp-empty-open', attr: { role: 'button', tabindex: '0', 'aria-label': t('Open Lampada') } });
        setIcon(b.createSpan('text-button-icon'), 'lamp');
        b.createSpan({ cls: 'text-button-label', text: t('Open Lampada') });
        const open = async () => {
          await this.openApp();
          if (leaf.view.getViewType() === 'empty') leaf.detach(); // Lampada opened elsewhere (single view off)
        };
        b.addEventListener('click', open);
        b.addEventListener('keydown', (e) => e.key === 'Enter' && open());
        list.insertBefore(b, list.querySelector('.mod-close'));
      }
    };
    this.app.workspace.onLayoutReady(emptyTabs);
    this.app.workspace.onLayoutReady(() => this.redirectRightSidebar());
    // new issues: once a day, a little after startup (only the list, few requests)
    this.app.workspace.onLayoutReady(() => window.setTimeout(() => this.checkNewIssues().catch(() => null), Platform.isMobile ? 15000 : 8000));
    // After an update: what's new (CHANGELOG.md), once per version.
    this.app.workspace.onLayoutReady(() =>
      window.setTimeout(() => newsAfterUpdate(this, CHANGELOG, t('What\'s new in Lampada'), this.settings, () => this.saveAll(false), this.firstRun).catch(() => null), 1500)
    );
    autoUpdateWebViewer(this);
    this.registerEvent(this.app.workspace.on('layout-change', emptyTabs));
    // when turning the phone the system strip changes side
    this.registerEvent(this.app.workspace.on('resize', () => this.applyAppMode()));
    this.register(() => document.querySelectorAll('.lmp-empty-open').forEach((e) => e.remove()));
    this.app.workspace.onLayoutReady(async () => {
      await this.migrateToShell().catch((e) => console.warn('[lampada] passaggio alla vista unica', e));
      this.applyAppMode();
      await this.ensureLeftTab();
      await this.userDataReady;
      this.registerEvent(
        this.app.vault.on('modify', (f) => {
          if (f.path === this.userDataPath) this.onUserDataChanged();
        })
      );
      this.registerEvent(
        this.app.vault.on('create', (f) => {
          if (f.path === this.userDataPath) this.onUserDataChanged();
        })
      );
      // Let Obsidian (and the other plugins) finish starting up before indexing.
      await sleep(Platform.isMobile ? 8000 : 3000);
      try {
        await this.bible.ensureLoaded();
      } catch (e) {
        console.warn('[lampada]', e.message);
        return;
      }
      await this.noteIndex.build();
      this.registerEvent(this.app.vault.on('modify', (f) => this.noteIndex.schedule(f)));
      for (const ev of ['modify', 'create', 'delete', 'rename']) this.registerEvent(this.app.vault.on(ev, (f) => this.onPubNoteFileChange(f)));
      for (const ev of ['delete', 'rename']) this.registerEvent(this.app.vault.on(ev, () => (this.verseNoteIdx = null)));
      this.registerEvent(this.app.metadataCache.on('changed', () => (this.verseNoteIdx = null)));
      this.registerEvent(this.app.vault.on('create', (f) => this.noteIndex.schedule(f)));
      this.registerEvent(this.app.vault.on('delete', (f) => this.noteIndex.removeFile(f.path)));
      this.registerEvent(
        this.app.vault.on('rename', (f, oldPath) => {
          this.noteIndex.removeFile(oldPath);
          this.noteIndex.schedule(f);
        })
      );
    });

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        if (leaf && leaf.view instanceof MarkdownView) this.lastMarkdownView = leaf.view;
        if (leaf && leaf.view instanceof LampadaView) this.lastShellLeaf = leaf;
      })
    );
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (!(file instanceof TFile) || !file.path.startsWith(this.bible.bibleFolder + '/')) return;
        menu.addItem((item) =>
          item
            .setTitle(t('Open in the Bible reader'))
            .setIcon('book-open')
            .onClick(async () => {
              await this.bible.ensureLoaded();
              const ref = this.bible.refFromFile(file);
              if (ref) this.openReader(ref);
            })
        );
      })
    );
    this.app.workspace.trigger('lampada:ready', this);
  }

  /* ---------------- extensions ---------------- */

  /** Adds a provider; the returned function removes it. */
  registerProvider(p) {
    this.providers.push(p);
    return () => this.providers.remove(p);
  }

  has(name) {
    return this.providers.some((p) => typeof p[name] === 'function');
  }

  /** First non-null result of the providers that have the hook; errors go up to the caller. */
  async ask(name, ...args) {
    for (const p of this.providers)
      if (typeof p[name] === 'function') {
        const r = await p[name](...args);
        if (r != null) return r;
      }
    return null;
  }

  /** Writes a binary file even in hidden folders, so Lampada sees it right away (for providers). */
  writeBinary(path, data) {
    return writeBinary(this.app, path, data);
  }

  /** For extensions that change the settings. */
  saveSettings() {
    return this.saveAll(false);
  }

  /* ---------------- single view and app mode ---------------- */

  /** Recreates the open Lampada views in the same state (with the same type setViewState would not redraw them). */
  async reopenViews() {
    for (const type of [APP_VIEW_TYPE, VIEW_TYPE, LIB_VIEW_TYPE, TODAY_VIEW_TYPE, CHAT_VIEW_TYPE, SCRABB_VIEW_TYPE]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const st = leaf.getViewState();
        await leaf.setViewState({ type: 'empty' });
        await leaf.setViewState(st);
      }
    }
  }

  /** The open shell (the one in the main area, if there is more than one). */
  shellLeaf() {
    const leaves = this.app.workspace.getLeavesOfType(APP_VIEW_TYPE);
    // With several Lampada tabs: the one used last.
    if (this.lastShellLeaf && leaves.includes(this.lastShellLeaf)) return this.lastShellLeaf;
    return leaves.find((l) => this.leafLocation(l) === 'tab') || leaves[0] || null;
  }

  /** Open sections of a type, both as tabs and inside the shell. */
  viewsOf(type, area) {
    const ws = this.app.workspace;
    const out = ws.getLeavesOfType(type).map((l) => l.view);
    for (const l of ws.getLeavesOfType(APP_VIEW_TYPE)) {
      const v = l.view && l.view.sections && l.view.sections.get(area);
      if (v) out.push(v);
    }
    return out;
  }

  /** The chapter or document in front, or null. */
  pageView() {
    const v = this.app.workspace.getActiveViewOfType(ItemView);
    const s = v && v.sections && v.current ? v.current() : v;
    return s && s.pager && s.pager.o.content() ? s : null;
  }

  /** The active Bible: a Bible tab, or the shell when it is showing the Bible. */
  activeBible() {
    const ws = this.app.workspace;
    const v = ws.getActiveViewOfType(BibleView);
    if (v) return v;
    const shell = ws.getActiveViewOfType(LampadaView);
    return shell && shell.area === 'bible' ? shell.current() : null;
  }

  /**
   * With the single view (appShell setting) every opening goes through the shell: `fn(section)` does something with it
   * (navigate…). Creates it if missing. → the section, or null if the single view is off.
   */
  async shellGo(area, fn) {
    if (!this.settings.appShell) return null;
    const ws = this.app.workspace;
    let leaf = this.shellLeaf();
    // On an empty tab Lampada opens there, even if it is already open in another tab (several Lampadas together).
    const recent = ws.getMostRecentLeaf(ws.rootSplit);
    const empty = recent && recent.view && recent.view.getViewType() === 'empty';
    if (!leaf || empty) {
      leaf = empty ? recent : ws.getLeaf('tab');
      await leaf.setViewState({ type: APP_VIEW_TYPE, active: true, state: { area } });
    }
    await ws.revealLeaf(leaf);
    if (leaf.loadIfDeferred) await leaf.loadIfDeferred();
    if (!(leaf.view instanceof LampadaView)) return null;
    ws.setActiveLeaf(leaf, { focus: true });
    return leaf.view.go(area, fn);
  }

  /**
   * Only once, when turning on the single view: the separate Bible, Library, SCRABB and Ask tabs become a
   * single shell (with their state). The Bible pinned in the left sidebar stays.
   */
  async migrateToShell() {
    // The mark stays on this device (each one has its own tab layout; data.json syncs).
    const KEY = 'lampada-vista-unica';
    // ponytail: old name ("jw-…") read until publication, then remove this line and the appearance one.
    if (!this.settings.appShell || this.app.loadLocalStorage(KEY) || this.app.loadLocalStorage('jw-' + KEY)) return;
    this.app.saveLocalStorage(KEY, '1');
    const ws = this.app.workspace;
    if (this.shellLeaf()) return;
    const areaOf = { [VIEW_TYPE]: 'bible', [LIB_VIEW_TYPE]: 'lib', [SCRABB_VIEW_TYPE]: 'scrabb', [CHAT_VIEW_TYPE]: 'chat' };
    const old = [];
    ws.iterateAllLeaves((l) => {
      const type = l.getViewState().type;
      if (areaOf[type] && !(type === VIEW_TYPE && this.leafLocation(l) === 'left')) old.push(l);
    });
    if (!old.length) return;
    const recent = ws.getMostRecentLeaf(ws.rootSplit);
    const state = { area: (recent && areaOf[recent.getViewState().type]) || 'bible' };
    for (const l of old) {
      const st = l.getViewState();
      const area = areaOf[st.type];
      if (st.state && Object.keys(st.state).length && !state[area]) state[area] = st.state;
    }
    const leaf = ws.getLeaf('tab');
    await leaf.setViewState({ type: APP_VIEW_TYPE, active: true, state });
    for (const l of old) l.detach();
  }

  /** Today: in the shell, or on its own in a tab if the single view is off. */
  async openToday() {
    if (await this.shellGo('home')) return;
    const ws = this.app.workspace;
    const leaf = ws.getLeavesOfType(TODAY_VIEW_TYPE)[0] || ws.getLeaf('tab');
    await leaf.setViewState({ type: TODAY_VIEW_TYPE, active: true });
    await ws.revealLeaf(leaf);
  }

  /** A question to Ask the library (from "Search or ask"). */
  async askLibrary(q) {
    const v = (await this.shellGo('chat')) || (await this.openLibraryChat(), this.app.workspace.getLeavesOfType(CHAT_VIEW_TYPE)[0]?.view);
    if (v && v.askNow) await v.askNow(q);
  }

  async openApp() {
    if (!(await this.shellGo(this.ui.shellArea || 'home'))) await this.openReader();
  }

  async toggleAppMode(on) {
    this.ui.appMode = on ?? !this.ui.appMode;
    this.requestSave();
    if (this.ui.appMode && !this.shellLeaf()) await this.openApp();
    this.applyAppMode();
  }

  /**
   * App mode: ribbon, tab headers, sidebars and status bar hidden, but only while you are in the
   * shell. Opening a note (or another tab) Obsidian goes back to how it was; returning to the shell it hides again.
   */
  /**
   * Phone with Obsidian 1.16: the right sidebar button (drawn by iOS, cannot be removed) opens and closes
   * the study panel when Lampada is in front, in the Bible or in a document; elsewhere it does its normal job.
   */
  redirectRightSidebar() {
    const right = this.app.workspace.rightSplit;
    if (!nativeChrome() || !right || typeof right.toggle !== 'function') return;
    const own = Object.prototype.hasOwnProperty.call(right, 'toggle');
    const orig = right.toggle;
    right.toggle = (...args) => {
      const shell = this.app.workspace.getActiveViewOfType(LampadaView);
      const v = shell && shell.current();
      if (v && v.toggleStudyPane && v.toggleStudyPane()) return;
      return orig.apply(right, args);
    };
    this.register(() => (own ? (right.toggle = orig) : delete right.toggle));
  }

  applyAppMode() {
    const ws = this.app.workspace;
    const leaf = ws.getMostRecentLeaf(ws.rootSplit);
    // with the native interface (Obsidian 1.16 on the phone) there is nothing to hide: header and bar are native
    const on = !!this.ui.appMode && !!this.settings.appShell && !!leaf && leaf.view instanceof LampadaView && !nativeChrome();
    document.body.toggleClass('lmp-app', on);
    // System strip (time, Wi-Fi, camera) on the left: the control column goes on that side, as in iOS apps.
    const probe = document.body.createDiv({ attr: { style: 'position:fixed;visibility:hidden;padding-left:var(--safe-area-inset-left);padding-right:var(--safe-area-inset-right)' } });
    const cs = getComputedStyle(probe);
    document.body.toggleClass('lmp-rail-left', on && parseFloat(cs.paddingLeft) > parseFloat(cs.paddingRight));
    probe.remove();
    document.querySelectorAll('.lmp-app-toggle').forEach((b) => {
      b.toggleClass('is-active', !!this.ui.appMode);
      const icon = b.querySelector('.lmp-tab-icon') || b;
      setIcon(icon, this.ui.appMode ? 'minimize-2' : 'maximize-2');
    });
  }

  onunload() {
    // (in Node, in tests, there is no document)
    if (typeof document !== 'undefined') document.body.removeClass('lmp-app', 'lmp-rail-left', 'lmp-rtl');
    // A change made less than a second before closing must not be lost.
    if (this.userDataDirty) this.saveUserData();
  }

  async loadAll() {
    const d = (await this.loadData()) || {};
    this.firstRun = !d.settings; // first installation: no what's new window
    this.settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
    // Reading appearance: each device has its own (data.json syncs, this does not).
    Object.assign(this.settings, this.app.loadLocalStorage?.(DEVICE_KEY) || this.app.loadLocalStorage?.('jw-' + DEVICE_KEY) || {});
    setLang(this.settings.uiLang);
    this.last = d.last || null;
    this.ui = { ...(d.ui || {}), ...(this.app.loadLocalStorage?.(DEVICE_UI_KEY) || {}) };
    this.dataBase = JSON.parse(JSON.stringify(this.fileData()));
    this.dataSig = await this.dataFileSig();
    // Highlights, bookmarks and JW Library state: shared file in the vault (see loadUserData).
    this.marks = [];
    this.bookmarks = [];
    this.deletedJwl = [];
    this.jwlBase = null;
    this.markTomb = {};
    this.bmTomb = {};
    this.answers = {};
    this.rebuildMarkIndex();
  }

  /* ---------------- user data shared between devices ---------------- */

  /**
   * Once: English names, and derived data moves from <note>/JW Library and Indici/ to .lampada/data. The user's
   * data (highlights.json, position.json, backup) stays in the notes folder, which always syncs.
   */
  /**
   * Once: language of the main folder. Before per-language libraries the Bible of another language (e.g. English)
   * was downloaded there: in that case that folder stays in that language (its highlights have no `lang`) and Italian goes
   * to .lampada/I/. Otherwise it is Italian.
   */
  async detectBaseLang() {
    const s = this.settings;
    if (s.baseLang) return;
    let base = 'I';
    const l = pubLang(s);
    if (l !== 'I') {
      const a = this.app.vault.adapter;
      const root = s.rootFolder && s.rootFolder !== '/' ? `${normalizePath(s.rootFolder)}/` : '';
      for (const p of [INDEX_MIRROR, 'Indici'].flatMap((d) => ['nwtsty', 'nwt'].map((sym) => `${root}${d}/${sym}.json`))) {
        const idx = (await a.exists(p)) && (await this.readJson(p));
        if (!idx) continue;
        if (idx.lang && idx.lang !== 'I') base = idx.lang;
        break;
      }
    }
    s.baseLang = base;
    await this.saveAll(false);
  }

  /** Data folder of the chosen language (.lampada/<lingua>/data): whoever writes there (extensions too) finds it ready. */
  async ensureDataDir() {
    const a = this.app.vault.adapter;
    const d = dataDir(this.settings);
    if (!(await a.exists(d))) await a.mkdir(d);
  }

  async moveDerivedData() {
    const a = this.app.vault.adapter;
    if (!(await a.exists(DATA_DIR))) await a.mkdir(DATA_DIR);
    await this.ensureDataDir();
    const notes = normalizePath(`${this.settings.notesFolder}/JW Library`);
    const idx = normalizePath(`${this.settings.rootFolder}/Indici`);
    // The old files were all in Italian: they go in the Italian folder even if the language is now another one.
    const moves = [
      [`${notes}/campi-risposta.json`, `${DATA_DIR}/answer-fields.json`],
      [`${notes}/immagini.json`, `${DATA_DIR}/image-alts.json`],
      [`${notes}/adunanze.json`, `${DATA_DIR}/meetings.json`],
      [`${notes}/Bibbia con riferimenti`, `${DATA_DIR}/reference-bible`],
      [`${idx}/copertine`, `${DATA_DIR}/covers`],
      [`${idx}/ricerca`, `${DATA_DIR}/search`],
      [idx, normalizePath(`${this.settings.rootFolder}/${INDEX_MIRROR}`)],
      // If a device that is not updated rewrites the old name, mergeConflictCopies merges it.
      [`${notes}/evidenziazioni.json`, this.userDataPath],
      [`${notes}/posizione.json`, this.positionPath],
    ];
    for (const [from, to] of moves) {
      if (!(await a.exists(from)) || (await a.exists(to))) continue;
      await a.rename(from, to).catch((e) => console.warn('[lampada] spostamento non riuscito', from, e));
    }
  }

  get userDataPath() {
    return normalizePath(`${this.settings.notesFolder}/JW Library/highlights.json`);
  }

  get localUserDataPath() {
    return `${this.manifest.dir}/stato-${Platform.isMobile ? 'mobile' : 'desktop'}.json`;
  }

  async readJson(path) {
    try {
      if (await this.app.vault.adapter.exists(path)) return JSON.parse(await this.app.vault.adapter.read(path));
    } catch (e) {
      console.warn('[lampada] file illeggibile', path, e);
    }
    return null;
  }

  /**
   * Merges several copies of the data (shared file, device copy, old data.json):
   * for each highlight/bookmark the most recent change wins, deletions are remembered.
   */
  mergeUserData(parts) {
    const marks = new Map();
    const markTomb = {};
    const bms = new Map();
    const bmTomb = {};
    const deleted = new Set();
    const answers = {};
    let base = null;
    for (const p of parts) {
      if (!p) continue;
      for (let m of p.marks || []) {
        // Languages imported before Lampada knew their code ("meps7" → "J").
        if (/^meps\d+$/.test(m.lang)) m = { ...m, lang: langOfMeps(+m.lang.slice(4), baseLang(this.settings)) };
        const cur = marks.get(m.id);
        if (!cur || (m.t || 0) > (cur.t || 0)) marks.set(m.id, m);
      }
      for (const [id, t] of Object.entries(p.markTomb || {})) markTomb[id] = Math.max(markTomb[id] || 0, t);
      for (const b of p.bookmarks || []) {
        const k = bookmarkKey(b);
        const cur = bms.get(k);
        if (!cur || (b.t || b.created || 0) > (cur.t || cur.created || 0)) bms.set(k, b);
      }
      for (const [k, t] of Object.entries(p.bmTomb || {})) bmTomb[k] = Math.max(bmTomb[k] || 0, t);
      for (const id of p.deletedJwl || []) deleted.add(id);
      for (const [k, a] of Object.entries(p.answers || {})) if (!answers[k] || (a.t || 0) > (answers[k].t || 0)) answers[k] = a;
      if (p.jwlBase && (!base || (p.jwlBase.importedAt || '') > (base.importedAt || ''))) base = p.jwlBase;
      // Old format: one color per whole verse.
      for (const [code, color] of Object.entries(p.highlights || {})) {
        const r = parseCode(code);
        const id = `hl-${code}`;
        if (!marks.has(id)) marks.set(id, { id, b: r.book, c: r.chapter, color, ranges: [{ v: r.verse, s: 0, e: -1 }], src: 'local', mod: true, t: 0 });
      }
    }
    return {
      marks: [...marks.values()].filter((m) => !markTomb[m.id] || (m.t || 0) > markTomb[m.id]),
      markTomb,
      bookmarks: [...bms.entries()].filter(([k, b]) => (b.t || b.created || 0) > (bmTomb[k] || 0)).map(([, b]) => b),
      bmTomb,
      deletedJwl: [...deleted],
      jwlBase: base,
      answers,
    };
  }

  userDataSnapshot() {
    return {
      version: 1,
      marks: this.marks,
      markTomb: this.markTomb,
      bookmarks: this.bookmarks,
      bmTomb: this.bmTomb,
      deletedJwl: this.deletedJwl,
      jwlBase: this.jwlBase,
      answers: this.answers,
    };
  }

  /* ---------------- answer fields of the publications ---------------- */

  /** Answers from the imported backup (read only): "document|tt12" → text. */
  async baseAnswers() {
    const base = this.jwlBase;
    if (!base) return new Map();
    if (this.baseAnswersCache && this.baseAnswersCache.key === base.importedAt) return this.baseAnswersCache.map;
    const map = new Map();
    try {
      const a = this.app.vault.adapter;
      if (await a.exists(this.jwlBasePath)) {
        const entries = await unzipEntries(await a.readBinary(this.jwlBasePath), (n) => n.endsWith('.db'));
        const SQL = await new JwlImporter(this).loadSqlJs(() => {});
        const db = new SQL.Database(Object.values(entries)[0]);
        try {
          const res = db.exec('SELECT l.DocumentId, i.TextTag, i.Value FROM InputField i JOIN Location l ON l.LocationId = i.LocationId WHERE l.DocumentId IS NOT NULL');
          for (const [d, tag, v] of res.length ? res[0].values : []) map.set(`${d}|${tag}`, v);
        } finally {
          db.close();
        }
      }
    } catch (e) {
      console.warn('[lampada] risposte del backup illeggibili', e);
    }
    this.baseAnswersCache = { key: base.importedAt, map };
    return map;
  }

  get answerFieldsPath() {
    return `${dataDir(this.settings)}/answer-fields.json`;
  }

  get imageAltsPath() {
    return `${dataDir(this.settings)}/image-alts.json`;
  }

  /** Answer fields of a library document: { paragraph: [tt12, …] }, or null if unknown. */
  async docAnswerFields(d) {
    const known = await this.readJson(this.answerFieldsPath);
    if (known && known.docs && known.docs[d.id]) return known.docs[d.id];
    if (d.pub?.temp) return null; // opened without saving it: the providers would write into the vault
    return this.ask('answerFields', d);
  }

  /** Alternative texts of the document's images: { file: text }. If some are missing, asks the providers for them. */
  async imageAlts(d, files, url) {
    const data = await this.readJson(this.imageAltsPath);
    const alts = (data && data.alts) || {};
    if (!files || d.pub?.temp || files.every((f) => alts[f])) return alts;
    try {
      return (await this.ask('imageAlts', d, files, url)) || alts;
    } catch (e) {
      console.warn('[lampada] testi delle immagini non disponibili', e);
      return alts;
    }
  }

  get rbi8Dir() {
    return `${dataDir(this.settings)}/reference-bible`;
  }

  /** Bible verse with references: data, null if missing in that edition, undefined if not downloaded yet. */
  async rbi8Verse(book, c, v) {
    const a = this.app.vault.adapter;
    this.rbi8Cache = this.rbi8Cache || new Map();
    let data = this.rbi8Cache.get(book);
    if (!data) {
      const path = `${this.rbi8Dir}/${String(book).padStart(2, '0')}.json`;
      if (!(await a.exists(`${this.rbi8Dir}/fatto.json`)) || !(await a.exists(path))) return undefined;
      data = JSON.parse(await a.read(path));
      if (this.rbi8Cache.size > 4) this.rbi8Cache.delete(this.rbi8Cache.keys().next().value);
      this.rbi8Cache.set(book, data);
    }
    return data[`${c}:${v}`] || null;
  }

  get meetingsPath() {
    return `${dataDir(this.settings)}/meetings.json`;
  }

  /**
   * Midweek meeting schedule of a week (Monday "AAAA-MM-GG"): { id, items } or null.
   * From meetings.json; if missing, asks the providers for it.
   * cachedOnly: only what is already saved (the library home must not download it on its own).
   */
  async meetingWeek(k, cachedOnly) {
    const j = await this.readJson(this.meetingsPath);
    const id = j && j.v === 3 && j.weeks && j.weeks[k];
    const hit = id && j.docs && j.docs[id] ? { id, items: j.docs[id] } : null;
    if (cachedOnly) return hit;
    // Week taken from the EPUB: if an extension has a more complete source, it takes precedence (the EPUB stays as backup).
    const [y, m] = k.split('-').map(Number);
    const fromEpub = hit && [m % 2 ? m : m - 1, m].some((x) => j.pubs?.[`mwb|${y}${String(x).padStart(2, '0')}`]?.src === 'epub');
    if (hit && !(fromEpub && this.has('meetingWeek'))) return hit;
    const r = await this.ask('meetingWeek', k).catch((e) => {
      if (!hit) throw e;
      return null;
    });
    return r || hit;
  }

  /** "La tua risposta" field: the answer saved here, otherwise the one from the JW Library backup. */
  answerBox(docId, tag, label, base) {
    const key = `${docId}|${tag}`;
    const own = this.answers[key];
    const ta = createEl('textarea', { cls: 'lmp-answer', attr: { rows: '2', placeholder: label, 'aria-label': label } });
    ta.value = own ? own.v : (base && base.get(key)) || '';
    const fit = () => {
      if (!ta.offsetWidth) return; // not on the page yet or hidden: the height would come out wrong
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight + 2}px`;
    };
    ta.addEventListener('input', () => {
      fit();
      this.setAnswer(docId, tag, ta.value);
    });
    // On the phone the field often does not have its width yet when it is created (page being
    // mounted, panel opening, rotation): the height is recalculated every time the width changes.
    let lastW = 0;
    const ro = new ResizeObserver(() => {
      if (!ta.isConnected) return ro.disconnect();
      const w = ta.offsetWidth;
      if (w && w !== lastW) {
        lastW = w;
        fit();
      }
    });
    ro.observe(ta);
    window.requestAnimationFrame(fit);
    return ta;
  }

  /** Answer of a field: as in JW Library it applies to the document in all languages (same DocumentId and tag). */
  setAnswer(doc, tag, v) {
    this.answers[`${doc}|${tag}`] = { doc: String(doc), tag, v, t: Date.now() };
    this.requestSave(true);
  }

  async loadUserData() {
    const [shared, local] = await Promise.all([this.readJson(this.userDataPath), this.readJson(this.localUserDataPath)]);
    const merged = this.mergeUserData([local, shared, this.userDataSnapshot()]);
    Object.assign(this, merged);
    this.rebuildMarkIndex();
    this.userDataLoaded = true;
    const st = await this.app.vault.adapter.stat(this.userDataPath).catch(() => null);
    this.userDataSig = st ? `${st.mtime}:${st.size}` : null;
    this.registerInterval(window.setInterval(() => this.checkUserDataFile(), 5000));
    this.registerInterval(window.setInterval(() => this.mergeConflictCopies(), 30000));
    this.mergeConflictCopies();
    // The device copy stays up to date even if the shared file is later overwritten.
    await this.saveUserData(shared, local);
  }

  /** shared/local: content already read from the two files, if known; those already identical are not rewritten. */
  async saveUserData(shared, local) {
    if (!this.userDataLoaded) return;
    const text = JSON.stringify(this.userDataSnapshot());
    // Rewritten only if something changed: fewer syncs and fewer conflicts.
    if (text === this.lastUserDataText) return;
    this.lastUserDataText = text;
    const a = this.app.vault.adapter;
    try {
      const folder = this.userDataPath.split('/').slice(0, -1).join('/');
      if (folder && !(await a.exists(folder))) await a.mkdir(folder);
      // Rewriting an identical file only changes the date, and Syncthing sends it again to all devices.
      if (!shared || JSON.stringify(shared) !== text) {
        this.ownWriteAt = Date.now();
        await a.write(this.userDataPath, text);
      }
      if (!local || JSON.stringify(local) !== text) await a.write(this.localUserDataPath, text);
      const st = await a.stat(this.userDataPath);
      if (st) this.userDataSig = `${st.mtime}:${st.size}`;
    } catch (e) {
      console.warn('[lampada] salvataggio delle evidenziazioni non riuscito', e);
    }
  }

  /**
   * Periodic check: on the phone Obsidian often does not notify when sync
   * replaces a file, so we look at the modification date directly.
   */
  async checkUserDataFile() {
    try {
      const st = await this.app.vault.adapter.stat(this.userDataPath);
      if (!st) return;
      const sig = `${st.mtime}:${st.size}`;
      if (sig === this.userDataSig) return;
      const first = this.userDataSig === undefined;
      this.userDataSig = sig;
      if (!first) await this.onUserDataChanged(true);
    } catch (e) {
      /* file not synced yet */
    }
  }

  /**
   * Syncthing: if two devices change the file before syncing, one version becomes
   * "highlights.sync-conflict-….json" and its changes would disappear. They are merged and the copy is deleted.
   */
  async mergeConflictCopies() {
    if (this.mergingConflicts) return;
    this.mergingConflicts = true;
    try {
      await this.mergePositionCopies().catch((e) => console.warn('[lampada] copie di position.json non unite', e));
      const a = this.app.vault.adapter;
      const path = this.userDataPath;
      const dir = path.slice(0, path.lastIndexOf('/'));
      const prefix = `${path.replace(/\.json$/, '')}.sync-conflict-`;
      // Previous name (evidenziazioni.json and its copies): a device not yet updated may rewrite it.
      const legacy = `${dir}/evidenziazioni.`;
      const list = await a.list(dir).catch(() => null);
      const copies = [];
      for (const f of list ? list.files : []) {
        if (!(f.startsWith(prefix) || f.startsWith(legacy)) || !f.endsWith('.json')) continue;
        const data = await this.readJson(f);
        if (data) copies.push([f, data]); // unreadable = still arriving: retried on the next round
      }
      if (!copies.length) return;
      await this.onUserDataChanged(true, copies.map(([, d]) => d));
      // Only what the shared file now fully contains is deleted (if saving failed, the copy stays).
      const shared = await this.readJson(path);
      const same = (x) => JSON.stringify(this.mergeUserData([shared, x])) === JSON.stringify(this.mergeUserData([shared]));
      for (const [f, d] of copies) if (shared && same(d)) await a.remove(f).catch(() => null);
    } finally {
      this.mergingConflicts = false;
    }
  }

  /** The shared file arrived from another device: merge and update the reader. */
  async onUserDataChanged(force, extra = []) {
    if (!force && Date.now() - (this.ownWriteAt || 0) < 3000) return;
    const shared = await this.readJson(this.userDataPath);
    if (!shared && !extra.length) return;
    const before = JSON.stringify(this.userDataSnapshot());
    const merged = this.mergeUserData([this.userDataSnapshot(), shared, ...extra]);
    Object.assign(this, merged);
    this.rebuildMarkIndex();
    await this.saveUserData(shared);
    if (JSON.stringify(this.userDataSnapshot()) === before) return;
    for (const v of this.views()) {
      if (v.state.mode === 'reader' && v.chapterData) {
        v.chapterNotes = await v.loadChapterNotes(v.chapterData.book, v.chapterData.chapter).catch(() => v.chapterNotes);
        v.decorateVerses();
        v.layoutMarginNotes();
        v.renderPane();
      } else if (v.state.mode === 'books') v.renderBooks();
      else if (v.state.mode === 'chapters') v.navigate({ ...v.getState() }, { push: false });
    }
    for (const v of this.viewsOf(LIB_VIEW_TYPE, 'lib')) if (v instanceof LibraryView) {
      v.applyDocMarks();
      v.renderDocNotes();
    }
  }

  /** What goes into data.json: everything except this device's settings. */
  fileData() {
    return { settings: without(this.settings, DEVICE_SETTINGS), last: this.last, ui: without(this.ui, DEVICE_UI) };
  }

  async dataFileSig() {
    const st = await this.app.vault.adapter.stat(`${this.manifest.dir}/data.json`).catch(() => null);
    return st ? `${st.mtime}:${st.size}` : null;
  }

  /**
   * If data.json changed since we read or wrote it (Syncthing from the other device), its changes are
   * merged with ours instead of being overwritten. true = something changed.
   */
  async mergeExternalData() {
    const sig = await this.dataFileSig();
    if (!sig || sig === this.dataSig) return false;
    const theirs = await this.readJson(`${this.manifest.dir}/data.json`);
    if (!theirs || !theirs.settings) return false; // halfway through the sync: retried at the next save
    this.dataSig = sig;
    const other = { settings: without(theirs.settings, DEVICE_SETTINGS), last: theirs.last || null, ui: without(theirs.ui, DEVICE_UI) };
    const m = mergeData(this.dataBase || {}, this.fileData(), other);
    const changed = JSON.stringify(m) !== JSON.stringify(this.fileData());
    Object.assign(this.settings, m.settings);
    this.last = m.last;
    this.ui = { ...m.ui, ...Object.fromEntries(DEVICE_UI.filter((k) => k in this.ui).map((k) => [k, this.ui[k]])) };
    this.dataBase = JSON.parse(JSON.stringify(other));
    return changed;
  }

  /** Obsidian notifies that data.json changed outside (sync): merge and update the appearance. */
  async onExternalSettingsChange() {
    if (await this.mergeExternalData()) this.restyle();
  }

  /** userData = false: only settings and interface state (data.json), plus user data if it changed. */
  async saveAll(userData = true) {
    await this.mergeExternalData().catch((e) => console.warn('[lampada] data.json dell’altro dispositivo non unito', e));
    const data = this.fileData();
    await this.saveData(data);
    this.dataBase = JSON.parse(JSON.stringify(data));
    this.dataSig = await this.dataFileSig();
    this.app.saveLocalStorage?.(DEVICE_KEY, Object.fromEntries(DEVICE_SETTINGS.map((k) => [k, this.settings[k]])));
    this.app.saveLocalStorage?.(DEVICE_UI_KEY, Object.fromEntries(DEVICE_UI.map((k) => [k, this.ui[k]])));
    // Converting the user data to text is costly (3+ MB, slow on the phone): only if there is something to save.
    if (!userData && !this.userDataDirty) return;
    this.userDataDirty = false;
    await this.saveUserData();
  }

  views() {
    return this.viewsOf(VIEW_TYPE, 'bible').filter((v) => v instanceof BibleView);
  }

  /** Changes the Bible in use (symbol of an index with books) and reloads: the views stay on the same chapter. */
  async setBible(symbol) {
    if (symbol === this.bible.symbol) return;
    this.bible.setSymbol(symbol);
    await this.saveAll(false);
    for (const v of this.views()) v.chapterData = null; // otherwise the text of the previous Bible remains
    await this.refresh();
  }

  async settingsChanged(sourceChanged, rebuildIndex) {
    await this.saveAll(false);
    if (sourceChanged) this.bible.reset();
    if (sourceChanged || rebuildIndex) {
      this.bible
        .ensureLoaded()
        .then(() => this.noteIndex.build())
        .catch(() => {});
    }
    if (sourceChanged) this.library.reset();
    this.restyle();
    for (const v of this.views()) {
      if (sourceChanged) v.navigate({ mode: 'books' }, { push: false });
      else if (v.state.mode === 'reader') v.decorateVerses();
    }
  }

  /**
   * Re-reads publications and indexes from disk (hidden folders too) and updates the open views.
   * To be called after adding or changing files in .lampada/, e.g. from an importer: plugins.lampada.refresh().
   */
  /**
   * Publication language (site code: I, E…): each language has its own library (constants.js, langRoot). The views
   * stay open and redraw on the same page (history remains); highlights of the new language.
   */
  async setPubLang(code) {
    if (code === pubLang(this.settings)) return;
    this.settings.bibleLang = code;
    // It stays in the menus also when another one is chosen.
    this.settings.moreLangs = [...new Set([...(this.settings.moreLangs || []), code])].filter((c) => !MAIN_LANGS.includes(c));
    await this.saveAll(false);
    await this.ensureDataDir();
    this.bible.reset(false);
    this.library.reset();
    this.rbi8Cache = null;
    this.librarySearch.reader = null;
    this.rebuildMarkIndex();
    this.app.workspace.trigger('lampada:publang', code);
    this.markDirection();
    // Without a Bible in that language the views show the panel to download it (noBible).
    await this.bible.ensureLoaded().catch(() => null);
    for (const v of this.views()) {
      v.chapterData = null;
      v.navigate({ mode: v.state.mode, book: v.state.book, chapter: v.state.chapter }, { push: false });
    }
    for (const v of this.viewsOf(LIB_VIEW_TYPE, 'lib')) if (v.navigate) v.navigate({ ...v.state }, { push: false });
    for (const v of this.viewsOf(TODAY_VIEW_TYPE, 'home')) if (v.render) v.render();
    this.noteIndex.build().catch(() => {});
  }

  async refresh() {
    this.bible.reset();
    this.library.reset();
    await this.bible.ensureLoaded();
    for (const v of this.views()) v.navigate({ mode: v.state.mode, book: v.state.book, chapter: v.state.chapter }, { push: false });
    await this.noteIndex.build();
  }

  changeFontSize(delta) {
    this.settings.fontSize = Math.max(13, Math.min(30, this.settings.fontSize + delta));
    this.requestSave();
    this.restyle();
  }

  /** Pinned "Bibbia" tab in the left sidebar, next to Files, Search, Bookmarks. */
  async ensureLeftTab() {
    const ws = this.app.workspace;
    const existing = ws.getLeavesOfType(VIEW_TYPE).filter((l) => this.leafLocation(l) === 'left');
    if (!this.settings.leftTab) {
      if (this.settings.readerLocation !== 'left') existing.forEach((l) => l.detach());
      return;
    }
    if (existing.length) return;
    const leaf = ws.getLeftLeaf(false);
    if (leaf) await leaf.setViewState({ type: VIEW_TYPE, active: false, state: { mode: 'books' } });
  }

  leafLocation(leaf) {
    const ws = this.app.workspace;
    const root = leaf.getRoot();
    if (root === ws.rootSplit) return 'tab';
    return root === ws.leftSplit ? 'left' : 'right';
  }

  /** "Open the verse after quoting it" option: shows it in the reader; on computer and tablet the cursor returns to the note. */
  async openAfterCite(ref, editor) {
    if (!this.settings.openAfterCite) return;
    const noteLeaf = this.app.workspace.getMostRecentLeaf();
    await this.openReader(ref);
    // On the phone you see one tab at a time: going back to the note would hide the reader right away.
    if (Platform.isPhone || !noteLeaf) return;
    this.app.workspace.setActiveLeaf(noteLeaf, { focus: true });
    editor.focus();
  }

  async openReader(ref, location, move) {
    // Without a specific place (tab, sidebar): in the shell.
    if (!location && !move) {
      const s = await this.shellGo('bible', (v) => ref && v.navigate(ref));
      if (s) return s;
    }
    const ws = this.app.workspace;
    const where = location || this.settings.readerLocation;
    // Empty tab in the foreground: the Bible opens there as a new copy (several chapters open together).
    const recent = ws.getMostRecentLeaf();
    if (where === 'tab' && !move && recent && recent.view && recent.view.getViewType() === 'empty') {
      await recent.setViewState({ type: VIEW_TYPE, active: true, state: ref || this.last || { mode: 'books' } });
      await ws.revealLeaf(recent);
      return recent.view;
    }
    const leaves = ws.getLeavesOfType(VIEW_TYPE);
    let leaf = leaves.find((l) => this.leafLocation(l) === where);
    if (!leaf) {
      // Move from the menu: the reader changes place while keeping where you had got to.
      // Otherwise a new one is opened (the pinned tab in the left bar stays where it is).
      const old = move ? leaves.find((l) => this.leafLocation(l) !== 'left' || !this.settings.leftTab) || leaves[0] : null;
      const state = ref || (old && old.view instanceof BibleView ? old.view.getState() : null) || this.last || { mode: 'books' };
      leaf = (where === 'right' && ws.getRightLeaf(false)) || (where === 'left' && ws.getLeftLeaf(false)) || ws.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true, state });
      if (old) old.detach();
      await ws.revealLeaf(leaf);
      return leaf.view;
    }
    await ws.revealLeaf(leaf);
    if (leaf.loadIfDeferred) await leaf.loadIfDeferred();
    const view = leaf.view;
    if (view instanceof BibleView && ref) await view.navigate(ref);
    return view;
  }

  /* ---------------- SCRABB ---------------- */

  async openScrabb(state) {
    const s = await this.shellGo('scrabb', (v) => state && v.setState(state, { history: false }));
    if (s) return s;
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(SCRABB_VIEW_TYPE)[0];
    if (!leaf) {
      leaf = ws.getLeaf('tab');
      await leaf.setViewState({ type: SCRABB_VIEW_TYPE, active: true, state: state || {} });
    } else if (state) await leaf.setViewState({ type: SCRABB_VIEW_TYPE, active: true, state });
    await ws.revealLeaf(leaf);
    if (leaf.loadIfDeferred) await leaf.loadIfDeferred();
    return leaf.view;
  }

  async showInScrabb(path) {
    await this.scrabb.ensure();
    const view = await this.openScrabb();
    if (!(view instanceof ScrabbView)) return;
    // From a card's note: its page opens in the "Cards" tab (even if you were in Map or Timeline).
    const e = this.scrabb.get(path);
    if (e && SCRABB_ALL_LISTS.includes(scrabbListOf(e.tipo))) view.state.tab = 'principi';
    view.select(path, true);
  }

  /** Inserts a link to a card (on the selection, if any): the note will appear in the card under "In my notes". */
  async scrabbLink(editor) {
    await this.scrabb.ensure();
    const sel = editor.getSelection();
    const insert = (name) => editor.replaceSelection(sel ? `[[${name}|${sel}]]` : `[[${name}]]`);
    new ScrabbPickModal(this, { placeholder: sel ? t('Link “{text}” to…', { text: sel.slice(0, 40) }) : t('Link to a SCRABB card…'), allowCreate: true }, (e) => {
      if (e.create) new ScrabbNewModal(this, { name: e.name, tipo: 'principio' }, (f) => insert(f.basename)).open();
      else insert(e.name);
    }).open();
  }

  /**
   * From the selection (a passage of a talk, a note…) a model or an illustration linked to a principle is born:
   * the paragraph gets a ^id and the card quotes it, so you can always get back to the source.
   */
  async scrabbFromSelection(editor, file, tipo) {
    await this.scrabb.ensure();
    const sel = editor.getSelection().trim();
    const line = editor.getCursor('to').line;
    const text = editor.getLine(line);
    let id = (/\s\^([\w-]+)\s*$/.exec(text) || [])[1];
    const versetti = this.bible.plainRe ? this.bible.scanLine(sel.replace(/\n/g, ' '), true).map((h) => this.bible.refLabel(h.ref, h.versesText)) : [];
    const foldedSel = scrabbFold(sel);
    const people =
      tipo === 'modello'
        ? this.scrabb
            .all(['persona', 'luogo'])
            .filter((e) => new RegExp(`(^|[^\\p{L}])${scrabbFold(e.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(foldedSel))
            .map((e) => e.name)
        : [];
    const make = (principle) => {
      if (!id) {
        id = `scrabb-${Math.random().toString(36).slice(2, 8)}`;
        editor.replaceRange(` ^${id}`, { line, ch: text.length });
      }
      const source = `[[${this.app.metadataCache.fileToLinktext(file, '')}#^${id}|${file.basename}]]`;
      const body = `${sel.split('\n').map((l) => `> ${l}`).join('\n')}\n\nFonte: ${source}`;
      new ScrabbNewModal(this, { tipo, links: [principle, ...people], versetti: versetti.join('; '), body }).open();
    };
    const question = tipo === 'illustrazione' ? t('Which principle does this illustration explain?') : t('Which principle does this example show?');
    new ScrabbPickModal(this, { types: SCRABB_TEACHINGS, placeholder: question, allowCreate: true }, async (e) => {
      if (e.create) await this.scrabb.create({ name: e.name, tipo: 'principio' });
      make(e.name);
    }).open();
  }

  /** Inserts an illustration (link + text) into the talk: the card records where and when it was used. */
  async scrabbInsertIllustration(editor) {
    await this.scrabb.ensure();
    const insert = async (name, file) => {
      let text = '';
      if (file) {
        const body = scrabbBody(await this.app.vault.cachedRead(file));
        const sec = body.split(/^#{1,6} .*$/m).map((x) => x.trim()).find(Boolean) || '';
        text = sec.replace(/^Fonte:.*$/gm, '').replace(/^>\s?/gm, '').trim();
      }
      const lines = [`> [!tip] Illustrazione: [[${name}]]`, ...(text ? text.split('\n').map((l) => `> ${l}`) : [])];
      editor.replaceSelection(`${lines.join('\n')}\n`);
    };
    new ScrabbPickModal(this, { types: ['illustrazione'], placeholder: t('Which illustration? (next to it: how many times and when you used it)'), allowCreate: true }, (e) => {
      if (e.create) new ScrabbNewModal(this, { name: e.name, tipo: 'illustrazione' }, (f) => insert(f.basename, null)).open();
      else insert(e.name, e.file);
    }).open();
  }

  /** Insight article of a card: in the library (with highlights and notes), otherwise the file. */
  /** The Insight article of a card, if it is in the library. */
  async insightDoc(e) {
    const f = linkDest(this.app, e.perspicacia, e.path);
    await this.library.ensureLoaded().catch(() => null);
    return (this.library.byFile && this.library.byFile.get(f ? f.basename : String(e.perspicacia).split('/').pop())) || null;
  }

  async openPerspicacia(e) {
    const f = linkDest(this.app, e.perspicacia, e.path);
    const d = await this.insightDoc(e);
    if (d) return this.openLibraryDoc(d);
    if (f && f.disk) return this.openFileRaw(f, 'tab');
    if (f) this.mainAreaLeaf().openFile(f, { active: true });
  }

  /** Download formats: EPUB (Lampada's) and those of the extensions (downloadFormats hook). [{ id, label }] */
  downloadFormats() {
    const out = [{ id: 'epub', label: 'EPUB' }];
    for (const p of this.providers) {
      if (typeof p.downloadFormats !== 'function') continue;
      for (const f of p.downloadFormats() || []) if (f && f.id && !out.some((x) => x.id === f.id)) out.push(f);
    }
    return out;
  }

  /** Preferred format (Settings → Data and backup). Not chosen: the extension's, if any (more complete than the EPUB). */
  downloadFormat() {
    const all = this.downloadFormats();
    const f = this.settings.downloadFormat;
    return all.some((x) => x.id === f) ? f : (all[1] || all[0]).id;
  }

  /**
   * Downloads a publication or an issue: first in the preferred format, then in the others (EPUB from jw.org with confirmation,
   * the others from the extension, downloadPub hook). auto = already confirmed (the issues of a year after the first). { symbol, issue, title, skipped? } or null if in none; errors go up.
   */
  async downloadPub(symbol, issue = '', progress = () => {}, category = '', auto = false) {
    const pref = this.downloadFormat();
    for (const format of [pref, ...this.downloadFormats().map((f) => f.id).filter((id) => id !== pref)]) {
      const r = format === 'epub' ? await this.importFromJw(symbol, issue, progress, category, auto) : await this.ask('downloadPub', { symbol, issue, format, auto }, progress);
      if (!r) continue;
      if (format !== 'epub') await this.refresh();
      return r;
    }
    return null;
  }

  /** Opens a publication or an issue without saving it in the vault (readPub hook): Library state to open, null = not available. */
  async readPub(symbol, issue = '', progress = () => {}) {
    const open = this.library.temp; // already open: nothing to download
    const same = open && open.symbol.toLowerCase() === symbol.toLowerCase() && (open.issues ? issue && open.issues[0].key.startsWith(issue) : !issue);
    const r = !same && (await this.ask('readPub', { symbol, issue }, progress));
    if (!same && !r) return null;
    const p = same ? open : await this.library.openTemp(r);
    return p.issues ? { mode: 'issue', sym: p.symbol, issue: p.issues[0].key } : { mode: 'pub', sym: p.symbol };
  }

  /**
   * New issues once a day (only the list, no downloads): ui.newIssues = { day, list: [{ symbol, issue,
   * title }] }. The Library shows them in "Latest issues", the Download window at the top.
   */
  async checkNewIssues(force = false) {
    const day = new Date().toDateString();
    if (!force && this.ui.newIssues && this.ui.newIssues.day === day) return this.ui.newIssues.list;
    const list = (await findNewIssues(this)).map(({ symbol, issue, title }) => ({ symbol, issue, title }));
    this.ui.newIssues = { day, list };
    this.requestSave();
    this.app.workspace.trigger('lampada:new-issues', list);
    return list;
  }

  /** New issues not yet in the library (those downloaded meanwhile, even from another source, disappear). */
  pendingIssues() {
    const lib = this.library;
    return ((this.ui.newIssues && this.ui.newIssues.list) || []).filter((x) => !(lib.bySym && lib.bySym.get(x.symbol)?.issues?.some((i) => String(i.key).startsWith(x.issue) && hasOwnDocs(i.docs))));
  }

  /**
   * For extensions: publication from jw.org in EPUB ("Download from jw.org" window, works on the phone too), then the
   * library is re-read. null = not available in EPUB; { skipped: true } = already there from another source. Cancelled: error with cancelled.
   * category: id of a library category (e.g. "volantini") for a new publication; ignored if it does not exist.
   */
  async importFromJw(pub, issue = '', progress = () => {}, category = '', auto = false) {
    const info = await epubInfo(this.settings.bibleLang || 'I', pub, issue || '');
    if (!info) return null;
    const r = await importInfo(this, { ...info, category }, progress, auto);
    await this.refresh();
    return r;
  }

  async openLibraryAt(state) {
    if (await this.shellGo('lib', (v) => v.navigate(state))) return;
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(LIB_VIEW_TYPE).find((l) => this.leafLocation(l) === 'tab');
    if (leaf && leaf.view instanceof LibraryView) await leaf.view.navigate(state);
    else {
      leaf = ws.getLeaf('tab');
      await leaf.setViewState({ type: LIB_VIEW_TYPE, active: true, state });
    }
    await ws.revealLeaf(leaf);
  }

  /** The verse in a new Bible tab (the others stay where they are). */
  async openReaderInNewTab(ref) {
    // With the single view: a whole Lampada tab (Bible, Library…), not the reader alone.
    if (this.settings.appShell) return this.openShellTab({ area: 'bible', bible: ref });
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE, active: true, state: ref });
    await this.app.workspace.revealLeaf(leaf);
  }

  /** One more Lampada tab (state like the shell's: { area, bible, lib… }). */
  async openShellTab(state) {
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: APP_VIEW_TYPE, active: true, state });
    await this.app.workspace.revealLeaf(leaf);
    this.lastShellLeaf = leaf;
  }

  /** A library document in a new tab (the others stay where they are). */
  async openLibraryDocInNewTab(d, par) {
    const state = { mode: 'doc', sym: d.pub.symbol, doc: d.id, par: par ?? undefined };
    if (this.settings.appShell) return this.openShellTab({ area: 'lib', lib: state });
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: LIB_VIEW_TYPE, active: true, state });
    await this.app.workspace.revealLeaf(leaf);
  }

  /** Languages of the publications, for a menu drawn by an extension. */
  langMenuItems(menu) {
    return pubLangItems(this, menu);
  }

  /** Document at the paragraph of the note, with the note in the pane. */
  async openDocNote(d, par) {
    const done = await this.shellGo('lib', async (v) => {
      await v.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id, par: par ?? undefined });
      if (par != null) v.openParPane(par);
      else v.openNotesPane();
    });
    if (!done) await this.openLibraryDoc(d, par);
  }

  /** Chapter at the verse of the note, with the note in the pane. */
  async openVerseNote(ref) {
    const done = await this.shellGo('bible', async (v) => {
      await v.navigate(ref);
      v.openNotesOf(ref.verse);
    });
    if (!done) await this.openReader(ref);
  }

  async openLibraryDoc(d, par) {
    if (await this.shellGo('lib', (v) => v.navigate({ mode: 'doc', sym: d.pub.symbol, doc: d.id, par: par ?? undefined }))) return;
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(LIB_VIEW_TYPE).find((l) => this.leafLocation(l) === 'tab');
    const state = { mode: 'doc', sym: d.pub.symbol, doc: d.id, par: par ?? undefined };
    if (leaf && leaf.view instanceof LibraryView) await leaf.view.navigate(state);
    else {
      leaf = ws.getLeaf('tab');
      await leaf.setViewState({ type: LIB_VIEW_TYPE, active: true, state });
    }
    await ws.revealLeaf(leaf);
  }

  /**
   * In the notes of SCRABB cards (e.g. Personaggi Biblici/Davide.md) a button in the header
   * opens the card in the SCRABB view.
   */
  updateScrabbAction(leaf) {
    const view = leaf && leaf.view;
    if (!(view instanceof MarkdownView)) return;
    const path = view.file && view.file.path;
    const isCard = !!(path && this.scrabb && this.scrabb.ready && this.scrabb.get(path));
    if (isCard && !view.lmpScrabbAction) {
      view.lmpScrabbAction = view.addAction('waypoints', t('Open the card in SCRABB'), () => view.file && this.showInScrabb(view.file.path));
      view.lmpScrabbAction.addClass('lmp-scrabb-action');
    }
    if (view.lmpScrabbAction) view.lmpScrabbAction.toggle(isCard);
  }

  /** The chat on the library: in the right sidebar on computer (sources open in the tab next to it). */
  async openLibraryChat() {
    if (await this.shellGo('chat')) return;
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(CHAT_VIEW_TYPE)[0];
    if (!leaf) {
      leaf = Platform.isMobile ? ws.getLeaf('tab') : ws.getRightLeaf(false);
      await leaf.setViewState({ type: CHAT_VIEW_TYPE, active: true });
    }
    await ws.revealLeaf(leaf);
  }

  async openLibrary() {
    if (await this.shellGo('lib')) return;
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(LIB_VIEW_TYPE)[0];
    if (!leaf) {
      leaf = ws.getLeaf('tab');
      await leaf.setViewState({ type: LIB_VIEW_TYPE, active: true, state: this.ui.libLast || { mode: 'home' } });
    }
    await ws.revealLeaf(leaf);
  }

  /** Publications from right to left (Hebrew…): on the body, so windows and popups follow too. */
  markDirection() {
    document.body.toggleClass('lmp-rtl', isRtl(this.settings.bibleLang));
  }

  /** Font, line length, alignment and reading theme (the theme on the whole tab, header included). */
  applyFont(el) {
    const s = this.settings;
    el.style.setProperty('--lmp-font-size', `${s.fontSize}px`);
    // study panel: everything in proportion to the text size (19 = as before)
    el.style.setProperty('--lmp-pane-zoom', (s.fontSize / 19).toFixed(3));
    el.style.setProperty('--lmp-line-height', String(s.lineHeight));
    el.style.setProperty('--lmp-measure', `${MEASURES[s.margins] || 720}px`);
    el.dataset.font = s.fontFamily;
    el.toggleClass('lmp-justify', !!s.justify);
    el.lang = contentLang(this.settings);
    this.markDirection();
    const host = el.parentElement || el;
    for (const t of READING_THEMES) host.toggleClass(`lmp-theme-${t}`, s.readingTheme === t);
  }

  /** After an appearance change: all the reading views. */
  restyle() {
    for (const v of this.views()) v.applyTypography();
    for (const v of this.viewsOf(LIB_VIEW_TYPE, 'lib')) if (v instanceof LibraryView) v.applyTypography();
  }

  /** Last imported JW Library backup (base for export). Computed: jwlBase.path may have an old folder. */
  get jwlBasePath() {
    return normalizePath(`${this.settings.notesFolder}/JW Library/backup-base.jwlibrary`);
  }

  get positionPath() {
    return normalizePath(`${this.settings.notesFolder}/JW Library/position.json`);
  }

  /**
   * How far you have read (Bible and each document), shared between devices: the most recent reading wins.
   * Small separate file: the user data one is large and slow to rewrite at every page.
   */
  async readPositions(extra = []) {
    const newer = (a, b) => (!a ? b : !b ? a : (a.t || 0) >= (b.t || 0) ? a : b);
    // File, conflict copies, memory: with equal time the last one wins.
    let bible = null;
    const docs = {};
    for (const p of [(await this.readJson(this.positionPath)) || {}, ...extra, this.positions || {}]) {
      bible = newer(p.bible, bible);
      for (const [k, v] of Object.entries(p.docs || {})) docs[k] = newer(v, docs[k]);
    }
    this.positions = { bible, docs };
    return this.positions;
  }

  async writePositions(cur) {
    cur.docs = Object.fromEntries(Object.entries(cur.docs).sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).slice(0, 300));
    await this.app.vault.adapter.write(this.positionPath, JSON.stringify(cur));
  }

  /** Conflict copies of position.json (Syncthing): merged (the most recent reading wins) and then deleted. */
  async mergePositionCopies() {
    const a = this.app.vault.adapter;
    const path = this.positionPath;
    const prefix = `${path.replace(/\.json$/, '')}.sync-conflict-`;
    const list = await a.list(path.slice(0, path.lastIndexOf('/'))).catch(() => null);
    const copies = [];
    for (const f of list ? list.files : []) {
      if (!f.startsWith(prefix) || !f.endsWith('.json')) continue;
      const data = await this.readJson(f);
      if (data) copies.push([f, data]); // unreadable = still arriving
    }
    if (!copies.length) return;
    await this.writePositions(await this.readPositions(copies.map(([, d]) => d)));
    for (const [f] of copies) await a.remove(f).catch(() => null);
  }

  /** doc: document id, or null for the Bible. */
  savePosition(doc, place) {
    this.positions = this.positions || { docs: {} };
    const p = { ...place, t: Date.now() };
    if (doc) this.positions.docs[doc] = p;
    else this.positions.bible = p;
    window.clearTimeout(this.positionTimer);
    this.positionTimer = window.setTimeout(async () => {
      try {
        await this.writePositions(await this.readPositions());
      } catch (e) {
        console.warn('[lampada] posizione di lettura non salvata', e);
      }
    }, 2000);
  }

  openSearch(view) {
    new SearchModal(this, (ref) => (view ? view.navigate(ref) : this.openReader(ref))).open();
  }

  async openFileRaw(file, mode, subpath) {
    // In a hidden folder Obsidian cannot open it: document in Lampada, image in the browser.
    if (file.disk) {
      await this.library.ensureLoaded().catch(() => null);
      const d = this.library.byFile && this.library.byFile.get(file.basename);
      const par = /\^p(\d+)/.exec(subpath || '');
      if (d) return this.openLibraryDoc(d, par ? +par[1] : undefined);
      if (file.extension !== 'md') return window.open(fileSrc(this.app, file));
      return new Notice(t('This file only opens inside Lampada'));
    }
    const leaf = this.app.workspace.getLeaf(mode === 'split' ? 'split' : 'tab');
    await leaf.openFile(file, subpath ? { eState: { subpath } } : undefined);
  }

  /* ---------------- labels (JW Library tags) ---------------- */

  /** Name to show: the original JW Library one (with spaces and emoji) if known. */
  tagLabel(tag) {
    return (this.tagNames && this.tagNames[tag]) || String(tag).replace(/-/g, ' ');
  }

  /** Original names of the labels, read once from the imported backup. */
  async loadTagNames() {
    if (this.tagNames || !this.jwlBase) return;
    this.tagNames = {};
    try {
      const imp = new JwlImporter(this);
      const a = this.app.vault.adapter;
      if (!(await a.exists(this.jwlBasePath))) return;
      const entries = await unzipEntries(await a.readBinary(this.jwlBasePath));
      const dbName = Object.keys(entries).find((n) => n.endsWith('.db'));
      const SQL = await imp.loadSqlJs(() => {});
      const db = new SQL.Database(entries[dbName]);
      try {
        const res = db.exec('SELECT Name FROM Tag');
        for (const [name] of res.length ? res[0].values : []) if (name) this.tagNames[jwlTag(name)] = String(name).trim();
      } finally {
        db.close();
      }
    } catch (e) {
      console.warn('[lampada] nomi delle etichette non disponibili', e);
    }
  }

  /** All the notes (JW Library blocks) in the notes folder, with their labels. */
  async collectTaggedNotes() {
    await this.loadTagNames();
    const folder = normalizePath(this.settings.notesFolder);
    const out = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(`${folder}/`)) continue;
      const text = await this.app.vault.cachedRead(f);
      if (!text.includes('<!-- jwl:')) continue;
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter || {};
      const ref = fm.codice && /^\d{8}$/.test(String(fm.codice)) ? parseCode(fm.codice) : null;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const head = /^### (.*)$/.exec(lines[i]);
        if (!head || !/^<!-- jwl:/.test((lines[i + 1] || '').trim())) continue;
        let j = i + 2;
        const body = [];
        while (j < lines.length && !/^#{1,3} /.test(lines[j]) && !/^---\s*$/.test(lines[j])) body.push(lines[j++]);
        const tags = [...new Set([...body.join('\n').matchAll(/(?:^|\s)#(\p{L}[^\s#·,;:!?()[\]]*)/gu)].map((m) => m[1]))];
        if (!tags.length) continue;
        let where = fm.pubblicazione ? `${fm.pubblicazione}${fm.numero ? ` ${fm.numero}` : ''}` : f.basename;
        const linkLine = body.find((l) => /^\*\*.*jwlibrary:\/\/\/finder\?docid=/.test(l));
        if (linkLine) where = `${linkLine.replace(/^\*\*(.*?)\*\*.*$/, '$1')} · ${where}`;
        const snippet = cleanSnippet(
          body
            .filter((l) => l !== linkLine && !/^\s*(#[^\s#]+\s*)+(·.*)?$/.test(l) && !/^\*JW Library ·/.test(l))
            .join(' ')
        ).slice(0, 220);
        out.push({
          path: f.path,
          line: i,
          title: head[1].trim() === 'Nota' ? '' : head[1].trim(),
          snippet,
          tags,
          ref: ref ? { book: ref.book, chapter: ref.chapter, verse: ref.verse } : null,
          where,
          doc: (linkLine && /docid=(\d+)/.exec(linkLine)?.[1]) || null,
          par: linkLine && /&par=(\d+)/.test(linkLine) ? +/&par=(\d+)/.exec(linkLine)[1] : null,
        });
      }
    }
    return out;
  }

  /* ---------------- highlights (JW Library format) ---------------- */

  rebuildMarkIndex() {
    this.marksByCh = new Map();
    this.marksByDoc = new Map();
    // Words change with the language: only the highlights of the chosen language are shown (without lang = base language).
    const l = pubLang(this.settings);
    const base = baseLang(this.settings);
    for (const m of this.marks) {
      if ((m.lang || base) !== l) continue;
      const map = m.doc ? this.marksByDoc : this.marksByCh;
      const k = m.doc ? String(m.doc) : `${m.b}:${m.c}`;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(m);
    }
  }

  /** Highlights of a library document (word ranges per paragraph). */
  marksForDoc(doc) {
    return (this.marksByDoc && this.marksByDoc.get(String(doc))) || [];
  }

  addDocMark(doc, color, ranges) {
    const m = { id: newGuid(), doc: String(doc), ...this.langField(), color, ranges: ranges.map((r) => ({ v: r.v, s: r.s, e: r.e })), src: 'local', mod: true, t: Date.now() };
    this.marks.push(m);
    this.rebuildMarkIndex();
    this.requestSave(true);
    return m;
  }

  cutDocMarks(doc, ranges) {
    this.cutMarksIn(this.marksForDoc(doc), ranges, { doc: String(doc) });
  }

  marksFor(b, c) {
    return (this.marksByCh && this.marksByCh.get(`${b}:${c}`)) || [];
  }

  /** { lang } for highlights in a language other than the base one (words change with the language). */
  langField() {
    const l = pubLang(this.settings);
    return l === baseLang(this.settings) ? {} : { lang: l };
  }

  markColorAt(b, c, v) {
    let color = null;
    for (const m of this.marksFor(b, c)) if (m.ranges.some((r) => r.v === v)) color = m.color;
    return color;
  }

  addMark(b, c, color, ranges) {
    const m = { id: newGuid(), b, c, ...this.langField(), color, ranges: ranges.map((r) => ({ v: r.v, s: r.s, e: r.e })), src: 'local', mod: true, t: Date.now() };
    this.marks.push(m);
    this.rebuildMarkIndex();
    this.requestSave(true);
    return m;
  }

  /** Changes color keeping the same highlight (same id): linked notes stay linked. */
  recolorMark(m, color) {
    if (m.color === color) return;
    Object.assign(m, { color, mod: true, t: Date.now() });
    this.requestSave(true);
  }

  deleteMark(m) {
    const i = this.marks.indexOf(m);
    if (i >= 0) this.marks.splice(i, 1);
    this.markTomb[m.id] = Date.now();
    if (m.src === 'jwl' && !this.deletedJwl.includes(m.id)) this.deletedJwl.push(m.id);
  }

  /** Removes the parts of highlights that fall in the given ranges (as when you highlight over in JW Library). */
  cutMarks(b, c, ranges) {
    this.cutMarksIn(this.marksFor(b, c), ranges, { b, c });
  }

  cutMarksIn(list, ranges, base) {
    for (const m of [...list]) {
      let changed = false;
      const keep = [];
      const extra = [];
      for (const r of m.ranges) {
        const cut = ranges.find((x) => x.v === r.v);
        const end = r.e < 0 ? Infinity : r.e;
        const cEnd = !cut ? -1 : cut.e < 0 ? Infinity : cut.e;
        if (!cut || cEnd < r.s || cut.s > end) {
          keep.push(r);
          continue;
        }
        changed = true;
        if (r.s < cut.s) keep.push({ v: r.v, s: r.s, e: cut.s - 1 });
        if (end > cEnd) extra.push({ v: r.v, s: cEnd + 1, e: r.e });
      }
      if (!changed) continue;
      if (!keep.length && extra.length) keep.push(...extra.splice(0));
      if (keep.length) {
        m.ranges = keep;
        m.mod = true;
        m.t = Date.now();
      } else this.deleteMark(m);
      if (extra.length) this.marks.push({ id: newGuid(), ...base, ...this.langField(), color: m.color, ranges: extra, src: 'local', mod: true, t: Date.now() });
    }
    this.rebuildMarkIndex();
    this.requestSave(true);
  }

  /** place: { book, chapter, verse } (Bible) or { doc, par } (paragraph of a publication). */
  findBookmark(place) {
    const k = bookmarkKey(place);
    return this.bookmarks.find((b) => bookmarkKey(b) === k);
  }

  toggleBookmark(place) {
    const existing = this.findBookmark(place);
    if (existing) {
      this.bookmarks.splice(this.bookmarks.indexOf(existing), 1);
      this.bmTomb[bookmarkKey(place)] = Date.now();
    } else this.bookmarks.push({ ...place, created: Date.now(), t: Date.now() });
    this.requestSave(true);
    new Notice(existing ? t('Bookmark removed') : t('Bookmark added'));
  }

  /** Recently opened (Bible chapters and documents), on this device. */
  addRecent(place) {
    const key = (p) => (p.doc ? `d:${p.doc}` : `${p.book}:${p.chapter}`);
    const list = (this.ui.recent || []).filter((p) => key(p) !== key(place));
    this.ui.recent = [{ ...place, t: Date.now() }, ...list].slice(0, 15);
    this.requestSave();
  }

  /**
   * Bookmarks and recent readings, Bible and publications together. done: called before opening (e.g. to close a window).
   * compact (Bible and Library home): one row per section that scrolls sideways, "All" opens the full list.
   */
  async renderPlaces(el, done, compact, only = '') {
    await this.library.ensureLoaded().catch(() => null);
    await this.bible.ensureLoaded().catch(() => null);
    const lib = this.library;
    const describe = (p) => {
      if (p.doc) {
        const d = lib.byDocId && lib.byDocId.get(String(p.doc));
        return d && { cls: `cat-lib-${d.pub.category}`, icon: 'library-big', title: d.title, sub: d.pub.title, open: () => this.openLibraryDoc(d, p.par) };
      }
      return this.bible.byNum && this.bible.byNum.get(p.book) && {
        cls: `cat-${categoryOf(p.book)}`,
        icon: 'book-open',
        title: this.bible.refLabel(p),
        sub: t('Bible'),
        open: () => this.openReader({ book: p.book, chapter: p.chapter, verse: p.verse }),
      };
    };
    const strip = (title, items, kind) => {
      const head = el.createDiv('lmp-strip-head');
      head.createEl('h4', { cls: 'lmp-section-title', text: title });
      const all = head.createEl('button', { cls: 'lmp-strip-all', text: t('All') });
      all.addEventListener('click', () => new PlacesModal(this, null, kind).open());
      const row = el.createDiv('lmp-strip');
      for (const [, x] of items) {
        const chip = row.createEl('button', { cls: `lmp-chip ${x.cls}`, attr: { 'aria-label': `${x.title} · ${x.sub}` } });
        setIcon(chip.createSpan('lmp-chip-icon'), x.icon);
        chip.createSpan({ cls: 'lmp-chip-text', text: x.title });
        chip.addEventListener('click', () => x.open());
      }
    };
    const section = (title, list, removable, kind) => {
      if (only && only !== kind) return;
      const items = list.map((p) => [p, describe(p)]).filter(([, x]) => x);
      if (!items.length) return;
      if (compact) return strip(title, items, kind);
      el.createEl('h4', { cls: 'lmp-section-title', text: title });
      // Two columns: Bible and publications (one below the other when there is no room)
      const cols = el.createDiv('lmp-places-cols');
      for (const [label, part] of [[t('Bible'), items.filter(([p]) => !p.doc)], [t('Publications'), items.filter(([p]) => p.doc)]]) {
        if (!part.length) continue;
        const col = cols.createDiv('lmp-places-col');
        col.createDiv({ cls: 'lmp-places-col-head', text: label });
        placeRows(col.createDiv('lmp-places'), part, removable);
      }
    };
    const placeRows = (box, items, removable) => {
      for (const [p, x] of items) {
        const row = box.createDiv('lmp-place');
        setIcon(row.createSpan('lmp-place-icon'), x.icon);
        const txt = row.createDiv('lmp-place-text');
        txt.createDiv({ cls: 'lmp-place-title', text: x.title });
        if (p.doc) txt.createDiv({ cls: 'lmp-place-sub', text: x.sub });
        row.addEventListener('click', () => {
          if (done) done();
          x.open();
        });
        if (!removable) continue;
        const del = row.createEl('button', { cls: 'clickable-icon lmp-place-remove', attr: { 'aria-label': t('Remove bookmark') } });
        setIcon(del, 'x');
        del.addEventListener('click', (evt) => {
          evt.stopPropagation();
          this.toggleBookmark(p);
          row.remove();
        });
      }
    };
    section(t('Bookmarks'), [...this.bookmarks].sort((a, b) => (b.created || 0) - (a.created || 0)), true, 'bookmarks');
    section(t('Recently opened'), this.ui.recent || [], false, 'recent');
  }

  /** All the news (CHANGELOG.md). */
  showNews() {
    new NewsModal(this.app, t('What\'s new in Lampada'), newsBetween(CHANGELOG)).open();
  }

  notePath(book, chapter, verse) {
    return normalizePath(`${this.settings.notesFolder}/${book.title} ${chapter}-${verse}.md`);
  }

  /**
   * Notes file of a verse: with the name in the language of the open Bible, otherwise by code ("codice" in the
   * properties, text.js verseCode). As in JW Library the note stays on the verse in every language: "Giovanni 3-16.md"
   * is found also when reading John 3.
   */
  verseNoteFile(book, chapter, verse) {
    return this.bible.getFile(this.notePath(book, chapter, verse)) || this.verseNotesByCode().get(verseCode(book.num, chapter, verse)) || null;
  }

  /** verse code → notes file (notes folder). Rebuilt when those files change. */
  verseNotesByCode() {
    if (!this.verseNoteIdx) {
      const folder = this.settings.notesFolder ? `${normalizePath(this.settings.notesFolder)}/` : '';
      const map = new Map();
      for (const f of this.app.vault.getMarkdownFiles()) {
        if (!f.path.startsWith(folder)) continue;
        const code = this.app.metadataCache.getFileCache(f)?.frontmatter?.codice;
        if (code && !map.has(String(code))) map.set(String(code), f);
      }
      this.verseNoteIdx = map;
    }
    return this.verseNoteIdx;
  }

  async ensureNoteFile(book, chapter, verse, text) {
    const path = this.notePath(book, chapter, verse);
    let file = this.verseNoteFile(book, chapter, verse);
    if (!file) {
      const folder = normalizePath(this.settings.notesFolder);
      if (folder && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
      const label = `${book.title} ${chapter}:${verse}`;
      const content = [
        '---',
        `riferimento: "${label}"`,
        `codice: "${verseCode(book.num, chapter, verse)}"`,
        'tags: [nota-bibbia]',
        '---',
        `> [!quote] [${label}](${jwLibraryUrl({ book: book.num, chapter, verse })})`,
        `> ${text}`,
        '',
        '',
      ].join('\n');
      file = await this.app.vault.create(path, content);
    }
    return file;
  }

  /** Writes (or updates) a JW Library note block in the verse note. */
  async saveJwlNote(ctx, note) {
    await this.writeNoteBlock(await this.ensureNoteFile(ctx.book, ctx.c, ctx.v, ctx.verseText), note);
  }

  /**
   * Note on a paragraph (par; null = on the document) of publication d: in the publication's file in
   * "<note>/JW Library", the same as the JW Library® import. A note that already exists stays in its file.
   */
  async savePubNote(d, note) {
    let file = note.file;
    if (!file) {
      const folder = normalizePath(`${this.settings.notesFolder}/JW Library`);
      const issue = /^\d{6,8}$/.test(d.issue || '') ? formatIssue(d.issue.padEnd(8, '0')) : '';
      const path = `${folder}/${safeFileName(`${d.pub.symbol}${issue ? ` ${issue}` : ''}`)}.md`;
      file = this.app.vault.getAbstractFileByPath(path);
      if (!file) {
        if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
        const fm = ['---', `pubblicazione: "${d.pub.symbol}"`, issue ? `numero: "${issue}"` : null, 'tags: ["jw-library"]', '---'].filter(Boolean);
        file = await this.app.vault.create(path, `${fm.join('\n')}\n# ${d.pub.title}${issue ? ` (${issue})` : ''}\n`);
      }
    }
    const { par } = note;
    const { lang } = this.langField();
    // same line as the import; wtlocale = document language, if not the base one (needed for export)
    const linkLine =
      note.linkLine ||
      `**${d.title}** · [${par ? `¶${par}` : 'Apri'} in JW Library](jwlibrary:///finder?docid=${d.id}${par ? `&par=${par}` : ''}${lang ? `&wtlocale=${lang}` : ''})` +
        (d.file ? ` · [[${d.file}${par ? `#^p${par}` : ''}|${par ? `¶${par}` : 'apri'} nel vault]]` : '');
    await this.writeNoteBlock(file, { ...note, linkLine });
    this.pubNoteIndex = null;
  }

  /** Removes the note `guid` from its file (the linked highlight stays, as in JW Library®). */
  async removeNoteBlock(file, guid) {
    await this.app.vault.process(file, (text) => {
      const parsed = parseNoteFile(text);
      const b = parsed.blocks.find((x) => x.guid === guid);
      if (!b) return text;
      const lines = parsed.lines.slice();
      lines.splice(b.start, b.end - b.start);
      return lines.join('\n').replace(/\n{3,}/g, '\n\n');
    });
    this.pubNoteIndex = null;
  }

  async writeNoteBlock(file, note) {
    const md = formatNoteBlock(note);
    await this.app.vault.process(file, (text) => {
      const parsed = parseNoteFile(text);
      const existing = parsed.blocks.find((b) => b.guid === note.guid);
      if (!existing) return `${text.replace(/\s*$/, '')}\n\n${md}\n`;
      const lines = parsed.lines.slice();
      lines.splice(existing.start, existing.end - existing.start, ...md.split('\n'), '');
      return lines.join('\n');
    });
  }

  async openNote(book, chapter, verse, text) {
    const file = await this.ensureNoteFile(book, chapter, verse, text);
    const existing = this.app.workspace.getLeavesOfType('markdown').find((l) => l.view.file === file);
    if (existing) {
      this.app.workspace.setActiveLeaf(existing, { focus: true });
      return;
    }
    const leaf = this.readerInMainArea() && !Platform.isPhone ? this.app.workspace.getLeaf('split', 'vertical') : this.mainAreaLeaf();
    await leaf.openFile(file, { active: true });
  }

  readerInMainArea() {
    const ws = this.app.workspace;
    const leaf = ws.getLeavesOfType(VIEW_TYPE)[0];
    return !!leaf && leaf.getRoot() === ws.rootSplit;
  }

  /** A new tab in the main area (even if the reader is in the sidebar). */
  mainAreaLeaf() {
    const ws = this.app.workspace;
    const recent = ws.getMostRecentLeaf(ws.rootSplit);
    if (recent && !(recent.view instanceof BibleView)) {
      ws.setActiveLeaf(recent, { focus: false });
      return ws.getLeaf('tab');
    }
    return ws.getLeaf('tab');
  }

  /**
   * JW Library notes on publications (files in "Note Bibbia/JW Library"), per document:
   * { guid, mark, title, content, tags, date, par, file, line }. Rebuilt when those files change.
   */
  async pubNotesFor(doc) {
    if (!this.pubNoteIndex) {
      const folder = normalizePath(`${this.settings.notesFolder}/JW Library`) + '/';
      const map = new Map();
      for (const f of this.app.vault.getMarkdownFiles()) {
        if (!f.path.startsWith(folder)) continue;
        const parsed = parseNoteFile(await this.app.vault.cachedRead(f));
        for (const b of parsed.blocks) {
          const m = /docid=(\d+)(?:&par=(\d+))?/.exec(b.linkLine || '');
          if (!m) continue;
          if (!map.has(m[1])) map.set(m[1], []);
          map.get(m[1]).push({ ...b, par: m[2] ? +m[2] : null, file: f, line: b.start });
        }
      }
      this.pubNoteIndex = map;
    }
    return this.pubNoteIndex.get(String(doc)) || [];
  }

  onPubNoteFileChange(f) {
    const folder = normalizePath(`${this.settings.notesFolder}/JW Library`) + '/';
    // Only the notes (.md): position.json is rewritten while you read, and redrawing the panel would bring it back to the top.
    if (!f || f.extension !== 'md' || !f.path.startsWith(folder) || !this.pubNoteIndex) return;
    this.pubNoteIndex = null;
    window.clearTimeout(this.pubNoteTimer);
    this.pubNoteTimer = window.setTimeout(() => {
      for (const v of this.viewsOf(LIB_VIEW_TYPE, 'lib')) if (v instanceof LibraryView) v.renderDocNotes(true);
    }, 800);
  }

  async openNoteAt(file, line, evt) {
    const ws = this.app.workspace;
    const existing = ws.getLeavesOfType('markdown').find((l) => l.view.file === file);
    if (existing && !(evt && (evt.metaKey || evt.ctrlKey))) {
      ws.setActiveLeaf(existing, { focus: true });
      existing.setEphemeralState({ line });
      return;
    }
    const leaf = this.mainAreaLeaf();
    await leaf.openFile(file, { active: true, eState: { line } });
  }

  openInJwLibrary(ref) {
    window.open(jwLibraryUrl(ref));
  }

  fillTemplate(info) {
    return this.settings.insertTemplate
      .replace(/\{\{link\}\}/g, info.link)
      .replace(/\{\{ref\}\}/g, info.label)
      .replace(/\{\{text\}\}/g, info.text);
  }

  async convertRefs(editor, wholeNote) {
    await this.bible.ensureLoaded();
    let from;
    let to;
    if (wholeNote) {
      from = { line: 0, ch: 0 };
      const last = editor.lastLine();
      to = { line: last, ch: editor.getLine(last).length };
    } else if (editor.somethingSelected()) {
      from = editor.getCursor('from');
      to = editor.getCursor('to');
    } else {
      const line = editor.getCursor().line;
      from = { line, ch: 0 };
      to = { line, ch: editor.getLine(line).length };
    }
    let count = 0;
    let inFm = wholeNote && editor.getLine(0) === '---';
    const out = editor
      .getRange(from, to)
      .split('\n')
      .map((line, i) => {
        if (inFm) {
          if (i > 0 && line.trim() === '---') inFm = false;
          return line;
        }
        const hits = this.bible.scanLine(line, true).filter((h) => h.kind === 'plain');
        for (const h of hits.reverse()) {
          line = line.slice(0, h.start) + this.bible.formatLink(h.ref, h.versesText) + line.slice(h.end);
          count++;
        }
        return line;
      });
    if (!count) {
      new Notice(t('No references to convert.'));
      return;
    }
    editor.replaceRange(out.join('\n'), from, to);
    new Notice(count === 1 ? t('1 reference converted to a link') : t('{n} references converted to links', { n: count }));
  }

  async showNoteRefs(file) {
    await this.bible.ensureLoaded();
    const text = await this.app.vault.cachedRead(file);
    const hits = [];
    for (const line of stripFrontmatter(text).split('\n')) {
      if (/\d:\d|jwlibrary|\[\[/.test(line)) hits.push(...this.bible.scanLine(line, true));
    }
    new NoteRefsModal(this, file, hits).open();
  }

  /* ---------------- Bible links in notes ---------------- */

  setupLinkHandling() {
    for (const type of ['mousedown', 'mouseup', 'click']) {
      this.registerDomEvent(document, type, (evt) => this.onDocPointer(evt), { capture: true });
    }
    // Images in Lampada content: full screen with zoom, instead of opening the file in a tab.
    this.registerDomEvent(document, 'click', (evt) => {
      const img = zoomableImage(evt.target);
      if (!img) return;
      evt.preventDefault();
      evt.stopPropagation();
      openImageViewer(this.app, img.currentSrc || img.src, imageTexts(img));
    }, { capture: true });
    this.registerDomEvent(document, 'mouseover', (evt) => this.onDocHover(evt));
    this.registerDomEvent(document, 'mouseout', (evt) => this.onDocHoverOut(evt));
    this.hoverEl = document.body.createDiv('lmp-hover-card');
    this.hoverEl.hide();
    this.hoverEl.addEventListener('mouseenter', () => window.clearTimeout(this.hoverHideTimer));
    this.hoverEl.addEventListener('mouseleave', () => this.hideHover());
    this.register(() => this.hoverEl.remove());
  }

  /** Recognizes a Bible link under the pointer, in reading mode or live preview. */
  detectBibleLink(target, forClick) {
    if (!(target instanceof HTMLElement) || !this.bible.validCodes) return null;
    // Bible, publication text and the "dig deeper" panel handle their own links.
    if (target.closest('.lmp-view, .lmp-hover-card, .modal-container, .lmp-lib-doc, .lmp-deep')) return null;
    const a = target.closest('a');
    if (a) {
      const href = a.getAttribute('href') || '';
      if (href.startsWith('jwlibrary:')) {
        const codes = codesFromJwUrl(href);
        if (!codes) return null;
        const ref = refFromCodes(codes[0], codes[1]);
        return this.bible.byNum.has(ref.book) ? { kind: 'jw', ref, el: a } : null;
      }
      if (a.hasClass('internal-link')) {
        const ref = this.bible.refFromLinkpath(a.dataset.href || href);
        return ref && ref.chapter ? { kind: 'wiki', ref, el: a } : null;
      }
      return null;
    }
    const span = target.closest('.cm-link, .cm-url, .cm-hmd-internal-link');
    if (!span || !span.closest('.cm-content')) return null;
    const leaf = this.app.workspace.getLeavesOfType('markdown').find((l) => l.view.containerEl.contains(span));
    const view = leaf && leaf.view;
    const cm = view && view.editor && view.editor.cm;
    if (!cm || !cm.posAtDOM) return null;
    if (forClick && view.getState().source) return null; // pure source: let it be edited
    let pos;
    try {
      pos = cm.posAtDOM(span);
    } catch (e) {
      return null;
    }
    const line = cm.state.doc.lineAt(pos);
    const off = pos - line.from;
    const hit = this.bible.scanLine(line.text, false).find((h) => off >= h.start && off < h.end);
    if (!hit) return null;
    if (forClick) {
      // If the cursor is inside the link, the markdown is visible: the user is editing it.
      const head = cm.state.selection.main.head;
      if (head >= line.from + hit.start && head <= line.from + hit.end) return null;
    }
    return { kind: hit.kind, ref: hit.ref, el: span };
  }

  onDocPointer(evt) {
    // Popup opened with a click: closes by tapping outside.
    const pinned = this.hoverInfo && this.hoverInfo.pinned;
    if (evt.type === 'mousedown' && pinned && !this.hoverEl.contains(evt.target) && !this.hoverInfo.el.contains(evt.target)) this.hideHover(true);
    if (evt.button !== 0) return;
    const info = this.detectBibleLink(evt.target, true);
    if (!info) return;
    const mod = evt.metaKey || evt.ctrlKey;
    const set = this.settings.clickAction || 'reader';
    const action = mod ? (set === 'jwlibrary' ? 'reader' : 'jwlibrary') : set;
    // We let Obsidian handle it when the normal behavior matches the wanted one.
    if (action === 'jwlibrary' && (info.kind === 'jw' || (info.kind === 'wiki' && mod))) return;
    evt.preventDefault();
    evt.stopPropagation();
    evt.stopImmediatePropagation();
    if (evt.type !== 'click') return;
    window.clearTimeout(this.hoverShowTimer);
    this.hideHover(true);
    if (action === 'popup') this.showHover({ ...info, pinned: true });
    else if (action === 'jwlibrary') this.openInJwLibrary(info.ref);
    else if (action === 'tab') this.openReaderInNewTab(info.ref);
    else this.openReader(info.ref, action === 'left' || action === 'right' ? action : undefined);
  }

  onDocHover(evt) {
    if (!this.settings.hoverPreview) return;
    const info = this.detectBibleLink(evt.target, false);
    if (!info) return;
    if (this.hoverInfo && this.hoverInfo.el === info.el) {
      window.clearTimeout(this.hoverHideTimer);
      return;
    }
    window.clearTimeout(this.hoverShowTimer);
    this.hoverShowTimer = window.setTimeout(() => this.showHover(info), 350);
  }

  onDocHoverOut(evt) {
    window.clearTimeout(this.hoverShowTimer);
    if (!this.hoverInfo) return;
    const to = evt.relatedTarget;
    if (to instanceof Node && (this.hoverInfo.el.contains(to) || this.hoverEl.contains(to))) return;
    this.hideHover();
  }

  hideHover(now) {
    window.clearTimeout(this.hoverHideTimer);
    if (!now && this.hoverInfo && this.hoverInfo.pinned) return;
    const hide = () => {
      this.hoverEl.hide();
      this.hoverInfo = null;
    };
    if (now) hide();
    else this.hoverHideTimer = window.setTimeout(hide, 200);
  }

  async showHover(info) {
    if (!info.el.isConnected) return;
    this.hoverInfo = info;
    const card = this.hoverEl;
    card.empty();
    const head = card.createDiv('lmp-hover-head');
    head.createSpan({ cls: `lmp-suggest-dot cat-${categoryOf(info.ref.book)}`, text: this.bible.byNum.get(info.ref.book)?.abbr || '' });
    head.createSpan({ cls: 'lmp-hover-ref', text: this.bible.refLabel(info.ref) });
    const body = card.createDiv({ cls: 'lmp-hover-text', text: '…' });
    body.toggleClass('is-noto', this.settings.fontFamily === 'noto');
    const actions = card.createDiv('lmp-hover-actions');
    const act = (label, fn) => {
      const b = actions.createEl('button', { text: label });
      b.addEventListener('click', () => {
        this.hideHover(true);
        fn();
      });
    };
    act(t('Open in Lampada'), () => this.openReader(info.ref));
    act('JW Library®', () => this.openInJwLibrary(info.ref));
    if (info.deep) act(t('Dig deeper'), info.deep);

    const r = info.el.getBoundingClientRect();
    card.show();
    const w = Math.min(380, window.innerWidth - 24);
    card.style.width = `${w}px`;
    card.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - w - 12))}px`;
    const below = r.bottom + 8;
    card.style.top = `${below}px`;

    try {
      const data = await this.bible.getChapter(info.ref.book, info.ref.chapter);
      if (this.hoverInfo !== info) return;
      let verses = this.bible.versesOf(info.ref);
      if (!verses.length) verses = [1, 2, 3].filter((v) => data.verseLines.has(v));
      fillVerses(this, body, data, info.ref, verses, { max: 900 });
    } catch (e) {
      body.setText(t('Text not available.'));
    }
    const h = card.offsetHeight;
    if (below + h > window.innerHeight - 8) card.style.top = `${Math.max(8, r.top - h - 8)}px`;
  }

  insertIntoNote(info) {
    const view = this.lastMarkdownView;
    const stillOpen = view && this.app.workspace.getLeavesOfType('markdown').some((l) => l.view === view);
    if (!stillOpen || !view.editor) {
      new Notice(t('First open a note to insert the verse into.'));
      return;
    }
    view.editor.replaceSelection(this.fillTemplate(info));
    new Notice(t('Inserted into {note}', { note: view.file ? view.file.basename : t('note') }));
  }
}

export { LampadaPlugin, mergeData };
