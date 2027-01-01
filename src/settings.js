import { PluginSettingTab, Setting, Notice, Platform } from 'obsidian';
import { WEB_FILE, updateWebViewerNow } from './web.js';
import { DEFAULT_SETTINGS, paneLabel, paneOrder } from './constants.js';
import { JwlExportModal } from './jwl-export.js';
import { JwlImportModal } from './jwl-import.js';
import { AI_DEFAULT_MODEL, openRouter, parsePresets } from './study.js';
import { UI_LANGS, pubLangs, setLang, t } from './i18n.js';
import { LanguageModal } from './bible-epub.js';

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

class BibleSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();
    containerEl.addClass('lmp-settings');
    const toggle = (name, desc, get, set) =>
      new Setting(containerEl).setName(name).setDesc(desc).addToggle((c) => c.setValue(get()).onChange(set));
    const text = (name, desc, key, { placeholder = DEFAULT_SETTINGS[key], clean = (v) => v.trim(), after } = {}) =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((c) =>
        c.setPlaceholder(placeholder || '').setValue(s[key] || '').onChange(async (v) => {
          s[key] = clean(v);
          await (after ? after() : this.plugin.saveAll(false));
        })
      );
    const folder = (v) => v.trim().replace(/\/+$/, '');
    // The marks in the text change right away: the open chapter is redrawn.
    const redraw = async () => {
      await this.plugin.settingsChanged();
      for (const view of this.plugin.views()) {
        if (view.state.mode !== 'reader') continue;
        view.chapterData = null;
        view.navigate({ ...view.getState() }, { push: false });
      }
    };

    /* ---------- Language ---------- */
    new Setting(containerEl)
      .setName(t('Language'))
      .setDesc(t('Language of Lampada’s texts. Commands change at the next start.'))
      .addDropdown((d) =>
        d.addOptions({ auto: t('Same as Obsidian'), ...UI_LANGS }).setValue(s.uiLang || 'auto').onChange(async (v) => {
          s.uiLang = v;
          setLang(v);
          await this.plugin.saveAll(false);
          this.display();
          this.plugin.app.workspace.trigger('lampada:language', v);
        })
      );
    new Setting(containerEl)
      .setName(t('Publication language'))
      .setDesc(t('Each language has its own library, with its own Bible and highlights (answers apply to all of them, as in JW Library®). You can also change it from the Library and the books page.'))
      .addDropdown((d) =>
        d.addOptions(Object.fromEntries(pubLangs(s))).setValue(s.bibleLang || 'I').onChange(async (v) => {
          await this.plugin.setPubLang(v);
          this.display();
        })
      )
      .addButton((b) =>
        b.setButtonText(t('Other languages and favorites…')).onClick(() =>
          new LanguageModal(this.plugin, async (v) => {
            await this.plugin.setPubLang(v);
            this.display();
          }).open()
        )
      );

    new Setting(containerEl)
      .setName(t('What\'s new'))
      .setDesc(t('Installed version: {v}', { v: this.plugin.manifest.version }))
      .addButton((b) => b.setButtonText(t('Show')).onClick(() => this.plugin.showNews()));

    /* ---------- App ---------- */
    new Setting(containerEl).setName(t('Lampada as an app')).setHeading();
    toggle(t('Single view'), t('Bible, Library, SCRABB, and Ask in a single tab, with one Back button. The icons in the left bar change at the next start.'), () => s.appShell !== false, async (v) => {
      s.appShell = v;
      await this.plugin.saveAll(false);
      this.plugin.applyAppMode();
      this.display();
    });
    if (!Platform.isWeb) {
      new Setting(containerEl)
        .setName(t('Lampada web'))
        .setDesc(t('Puts {file} in the vault and updates it with every version. Synced (for example to OneDrive), it opens with a double click in Edge or Chrome on a computer without Obsidian: the same Lampada, with the same data.', { file: WEB_FILE }))
        .addToggle((c) =>
          c.setValue(!!s.webViewer).onChange(async (v) => {
            s.webViewer = v;
            await this.plugin.saveAll(false);
            if (v) await updateWebViewerNow(this.plugin);
          })
        )
        .addButton((b) => b.setButtonText(t('Update now')).onClick(() => updateWebViewerNow(this.plugin)));
    }
    toggle(t('App mode'), t('Hides Obsidian’s bars while you use Lampada. They come back when you open a note or with the ⤢ button.'), () => !!this.plugin.ui.appMode, (v) => this.plugin.toggleAppMode(v));
    if (s.appShell === false) {
      new Setting(containerEl)
        .setName(t('Reader position'))
        .setDesc(t('Where the Bible opens. You can also move it from the reader’s ⋯ menu.'))
        .addDropdown((d) =>
          d.addOptions({ tab: t('Normal tab'), left: t('Left sidebar'), right: t('Right sidebar') }).setValue(s.readerLocation).onChange(async (v) => {
            s.readerLocation = v;
            await this.plugin.settingsChanged();
          })
        );
      toggle(t('Bible tab in the left sidebar'), t('A fixed tab next to Files, Search, and Bookmarks.'), () => s.leftTab, async (v) => {
        s.leftTab = v;
        await this.plugin.settingsChanged();
        await this.plugin.ensureLeftTab();
      });
    }

    /* ---------- Reading ---------- */
    new Setting(containerEl).setName(t('Reading')).setHeading();
    new Setting(containerEl).setDesc(t('Font, size, line spacing, theme, and pages are set from the reader’s Aa panel.'));
    toggle(t('Hide the bars while scrolling'), t('Tablet and phone. Turn it off if scrolling feels jerky.'), () => s.autoHideBars !== false, async (v) => {
      s.autoHideBars = v;
      await this.plugin.saveAll(false);
    });
    toggle(t('Show references (+)'), t('A "+" in the text: tap it to see the references.'), () => s.showRefMarkers, async (v) => {
      s.showRefMarkers = v;
      await redraw();
    });
    if ((this.plugin.bible?.books || []).some((b) => b.versesFile)) {
      toggle(t('Mark verses with study notes'), t('A dot next to the verse number.'), () => s.showStudyMarkers, async (v) => {
        s.showStudyMarkers = v;
        await this.plugin.settingsChanged();
      });
    }
    toggle(t('Mark the most cited verses'), t('A mark in the margin next to verses cited much more often than others.'), () => this.plugin.ui.citeHeat !== false, (v) => {
      this.plugin.ui.citeHeat = v;
      this.plugin.requestSave();
      for (const view of this.plugin.views()) view.layoutCiteHeat();
    });
    toggle(t('Mark verses cited in your notes'), t('The verse number is underlined.'), () => s.showCiteMarkers, async (v) => {
      s.showCiteMarkers = v;
      await this.plugin.settingsChanged();
    });

    /* ---------- Verse panel: order of the sections ---------- */
    new Setting(containerEl).setName(t('Verse panel')).setHeading();
    new Setting(containerEl).setDesc(t('Order of the sections when you tap a verse. The tabs at the top follow the same order.'));
    const order = paneOrder(s);
    const move = async (i, d) => {
      [order[i], order[i + d]] = [order[i + d], order[i]];
      s.paneOrder = order;
      await this.plugin.saveAll(false);
      for (const view of this.plugin.views()) if (view.state.mode === 'reader' && view.paneVisible) view.renderPane();
      this.display();
    };
    order.forEach((k, i) =>
      new Setting(containerEl)
        .setName(`${i + 1}. ${paneLabel(k)}`)
        .setClass('lmp-order-row')
        .addExtraButton((b) => b.setIcon('arrow-up').setTooltip(t('Move up')).setDisabled(i === 0).onClick(() => i > 0 && move(i, -1)))
        .addExtraButton((b) => b.setIcon('arrow-down').setTooltip(t('Move down')).setDisabled(i === order.length - 1).onClick(() => i < order.length - 1 && move(i, 1)))
    );
    if (s.paneOrder)
      new Setting(containerEl).addButton((b) => b.setButtonText(t('Default order')).onClick(async () => {
        delete s.paneOrder;
        await this.plugin.saveAll(false);
        this.display();
      }));

    /* ---------- References in notes ---------- */
    new Setting(containerEl).setName(t('References in notes')).setHeading();
    new Setting(containerEl)
      .setName(t('Clicking a verse in a note'))
      .setDesc(t('What happens when you click a Bible reference in one of your notes (e.g. “Ephesians 4:16”). ⌘/Ctrl-click opens JW Library® (or Lampada, if you choose JW Library® here).'))
      .addDropdown((d) =>
        d.addOptions({
          popup: t('Show the verse in a popup'),
          reader: t('Open in Lampada'),
          tab: t('Open in a new tab'),
          left: t('Open in the left sidebar'),
          right: t('Open in the right sidebar'),
          jwlibrary: t('Open in JW Library®'),
        }).setValue(s.clickAction || 'reader').onChange(async (v) => {
          s.clickAction = v;
          await this.plugin.settingsChanged();
        })
      );
    toggle(t('Preview on hover'), t('Shows the text of the verse.'), () => s.hoverPreview, async (v) => {
      s.hoverPreview = v;
      await this.plugin.settingsChanged();
    });
    toggle(t('Recognize typed references'), t('“Joh 3:16” or “Psalm 23:1-4” even as plain text (short abbreviations with a capital letter).'), () => s.detectPlainRefs, async (v) => {
      s.detectPlainRefs = v;
      await this.plugin.settingsChanged(false, true);
    });
    text(t('Prefix to insert verses'), t('E.g. @joh 3:16 inserts a link or a quote. Empty = off.'), 'suggestTrigger', { after: () => this.plugin.settingsChanged() });
    toggle(t('Full book name'), t('“John 3:16” instead of “Joh 3:16” in the links created.'), () => s.expandBookName, async (v) => {
      s.expandBookName = v;
      await this.plugin.settingsChanged();
    });
    toggle(t('Open the verse after quoting it'), t('It also opens in the reader; the cursor stays in the note.'), () => s.openAfterCite, async (v) => {
      s.openAfterCite = v;
      await this.plugin.saveAll(false);
    });
    new Setting(containerEl)
      .setClass('lmp-setting-wide')
      .setName(t('Insert template'))
      .setDesc(t('Text inserted with "Insert in note". Variables: {{link}}, {{ref}}, {{text}}.'))
      .addTextArea((c) => {
        c.setValue(s.insertTemplate).onChange(async (v) => {
          s.insertTemplate = v;
          await this.plugin.settingsChanged();
        });
        c.inputEl.rows = 3;
        c.inputEl.addClass('lmp-template-input');
      });

    /* ---------- SCRABB ---------- */
    new Setting(containerEl).setName('SCRABB').setHeading();
    text(t('Cards folder'), t('Where new cards are created (one subfolder per type). Cards are recognized anywhere by the “tipo” field.'), 'scrabbFolder', { clean: folder });
    text(t('Trigger'), t('While you type, this plus a few letters (e.g. ++humil) links a card. Empty = off.'), 'scrabbTrigger');

    /* ---------- Artificial intelligence ---------- */
    new Setting(containerEl).setName(t('AI')).setHeading();
    new Setting(containerEl)
      .setName(t('OpenRouter key'))
      .setDesc(t('Optional, for the light bulb and Ask. It stays on this device.'))
      .addText((c) => {
        c.inputEl.type = 'password';
        c.setPlaceholder('sk-or-…').setValue(s.openrouterKey || '').onChange(async (v) => {
          s.openrouterKey = v.trim();
          await this.plugin.saveAll(false);
        });
      });
    text(t('AI model'), t('Name on openrouter.ai/models. Empty = {m}.', { m: AI_DEFAULT_MODEL }), 'aiModel', { placeholder: AI_DEFAULT_MODEL }).addButton((b) =>
      b.setButtonText(t('Test')).onClick(async () => {
        b.setDisabled(true);
        try {
          const json = await openRouter(this.plugin, { messages: [{ role: 'user', content: t('Reply only: ok') }], max_tokens: 5 });
          new Notice(t('It works: {m}', { m: json.model || t('model ready') }));
        } catch (e) {
          new Notice(e.message);
        }
        b.setDisabled(false);
      })
    );
    new Setting(containerEl)
      .setClass('lmp-setting-wide')
      .setName(t('Personal instructions'))
      .setDesc(t('They apply to all answers: ideas, questions, and Ask. E.g. "Short sentences and simple words, I’m 14".'))
      .addTextArea((c) => {
        c.setValue(s.aiInstructions || '').onChange(async (v) => {
          s.aiInstructions = v;
          await this.plugin.saveAll(false);
        });
        c.inputEl.rows = 2;
        c.inputEl.addClass('lmp-template-input');
      });
    this.renderPresets(containerEl.createDiv());
    this.renderChatFolders(containerEl);

    /* ---------- Data and backup ---------- */
    new Setting(containerEl).setName(t('Data and backup')).setHeading();
    text(t('Folder for your notes and data'), t('Notes on verses and, in JW Library/, highlights, bookmarks, answers, and reading position.'), 'notesFolder', { clean: folder, after: () => this.plugin.settingsChanged() });
    const formats = this.plugin.downloadFormats();
    if (formats.length > 1)
      new Setting(containerEl)
        .setName(t('Download format'))
        .setDesc(t('If a publication isn’t available in this format, Lampada tries the other one.'))
        .addDropdown((d) => {
          for (const f of formats) d.addOption(f.id, f.label);
          d.setValue(this.plugin.downloadFormat()).onChange(async (v) => {
            this.plugin.settings.downloadFormat = v;
            await this.plugin.saveSettings();
          });
        });
    new Setting(containerEl)
      .setName(t('Import JW Library® backup'))
      .setDesc(t('Notes, highlights, and bookmarks from a .jwlibrary file.'))
      .addButton((b) => b.setButtonText(t('Import…')).onClick(() => new JwlImportModal(this.plugin).open()));
    new Setting(containerEl)
      .setName(t('Export JW Library® backup'))
      .setDesc(this.plugin.jwlBase ? t('New .jwlibrary with the changes made here, starting from “{name}”.', { name: this.plugin.jwlBase.name }) : t('Available after you import a backup.'))
      .addButton((b) => b.setButtonText(t('Export…')).onClick(() => new JwlExportModal(this.plugin).open()));
    new Setting(containerEl)
      .setName(t('Notes index'))
      .setDesc(t('{ev} highlights, {seg} bookmarks, {note} notes with Bible references.', { ev: this.plugin.marks.length, seg: this.plugin.bookmarks.length, note: this.plugin.noteIndex.byFile.size }))
      .addButton((b) =>
        b.setButtonText(t('Rebuild')).onClick(async () => {
          b.setDisabled(true);
          await this.plugin.noteIndex.build();
          this.display();
        })
      );

    /* ---------- Map credits ---------- */
    containerEl.createEl('p', {
      cls: 'setting-item-description lmp-legal',
      text: t('Maps and places: Leaflet (BSD); OpenBible.info (CC BY 4.0); Wikidata (CC0); Natural Earth (public domain); Open-Meteo (CC BY 4.0); base maps Esri, DARE (CC BY 4.0) and OpenStreetMap (ODbL).'),
    });

    /* ---------- Trademarks ---------- */
    containerEl.createEl('p', {
      cls: 'setting-item-description lmp-legal',
      text: t('JW Library® is a registered trademark owned exclusively by Watch Tower Bible and Tract Society of Pennsylvania. Lampada is an independent project: it is not owned, operated or endorsed by Watch Tower. All rights to the content of the publications remain with their respective owners.'),
    });
    // Attribution required by NOTICE.md (GPL, section 7b): modified versions keep it here.
    const about = containerEl.createEl('p', { cls: 'setting-item-description' });
    about.appendText(`${t('Lampada, © 2026 rubengrep. Free software under the GPL-3.0 license: you can use it, study it, change it, and share it. It comes with no warranty.')} `);
    about.createEl('a', { text: t('Source code and license'), href: 'https://github.com/rubengrep/lampada' });
  }

  /** Quick prompts of the light bulb: an editable list, with the defaults already in it. */
  renderPresets(el) {
    el.empty();
    const s = this.plugin.settings;
    const list = parsePresets(s.aiPresets).map((p) => ({ ...p }));
    const save = async (again) => {
      s.aiPresets = list.filter((p) => p.name.trim());
      await this.plugin.saveAll(false);
      if (again) this.renderPresets(el);
    };
    new Setting(el).setName(t('Quick prompts')).setDesc(t('The items that appear when you tap the light bulb in the "Your answer" field. With {risposta} in the prompt, the item works on the text you wrote in the field, not on the article.'));
    list.forEach((p, i) => {
      const row = new Setting(el).setClass('lmp-setting-wide').setClass('lmp-preset');
      row.addText((c) => c.setPlaceholder(t('Name')).setValue(p.name).onChange((v) => ((p.name = v), save())));
      row.addTextArea((c) => {
        c.setPlaceholder(t('What it should do')).setValue(p.prompt).onChange((v) => ((p.prompt = v), save()));
        c.inputEl.rows = 2;
      });
      row.addExtraButton((b) => b.setIcon('arrow-up').setTooltip(t('Move up')).setDisabled(i === 0).onClick(() => (list.splice(i - 1, 0, ...list.splice(i, 1)), save(true))));
      row.addExtraButton((b) => b.setIcon('trash-2').setTooltip(t('Delete')).onClick(() => (list.splice(i, 1), save(true))));
    });
    new Setting(el)
      .addButton((b) => b.setButtonText(t('Add')).onClick(() => (list.push({ name: t('New'), prompt: '' }), save(true))))
      .addButton((b) =>
        b.setButtonText(t('Restore defaults')).onClick(async () => {
          s.aiPresets = '';
          await this.plugin.saveAll(false);
          this.renderPresets(el);
        })
      );
  }

  /** Note folders that Ask also searches in; the ones that do not exist are visible right away. */
  renderChatFolders(containerEl) {
    const s = this.plugin.settings;
    const folders = new Setting(containerEl)
      .setClass('lmp-setting-wide')
      .setName(t('Folders Ask also searches'))
      .setDesc(t('Besides the publications. One per line, from the vault root (e.g. "Study/Talks"). After a change, press "Update the index" in Ask, from the computer.'));
    const warn = folders.descEl.createDiv({ cls: 'mod-warning' });
    const check = () => {
      const missing = String(s.chatFolders || '')
        .split('\n')
        .map((f) => f.trim().replace(/^\/+|\/+$/g, ''))
        .filter((f) => f && !this.app.vault.getAbstractFileByPath(f));
      warn.setText(missing.length ? t('Not found: {folders}', { folders: missing.join(', ') }) : '');
    };
    folders.addTextArea((c) => {
      c.setPlaceholder(t('Study/Talks\nStudy/Research'))
        .setValue(s.chatFolders || '')
        .onChange(async (v) => {
          s.chatFolders = v;
          await this.plugin.saveAll(false);
          check();
        });
      c.inputEl.rows = 3;
      c.inputEl.addClass('lmp-template-input');
    });
    check();
  }
}

export { BibleSettingTab };
