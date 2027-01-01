// "Download from jw.org" window: shows where each file comes from, asks for confirmation (with the site's terms of use)
// and downloads with a progress bar.
import { Modal, Platform, requestUrl } from 'obsidian';
import { lang, t } from './i18n.js';

// Terms of use in the interface language.
const TERMS = { it: 'it/condizioni-uso', es: 'es/condiciones-de-uso', fr: 'fr/conditions-d-utilisation', pt: 'pt/termos-de-uso', de: 'de/nutzungsbedingungen' };
const termsUrl = () => `https://www.jw.org/${TERMS[lang()] || 'en/terms-of-use'}/`;
const CHUNK = 1e6;
const mb = (n) => `${(n / 1e6).toLocaleString(lang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;

/** On the phone, above 40 MB, not everything is downloaded: only the needed parts are read (Range requests). With `full` it is; `parts` = always only the parts. */
const partial = (info) => !!info.parts || (!info.full && Platform.isMobile && info.size > 40e6);
/** Name to display: the jw.org title may have tags (<em>…</em>). */
const nameOf = (i) => String(i.label || i.title || i.pub || '').replace(/<[^>]*>/g, '');

/** Downloads in chunks (the site answers 206), so the bar really advances. If the site sends everything at once, that's fine too. */
async function fetchWithProgress(url, size, onBytes) {
  if (!size) return (await requestUrl({ url })).arrayBuffer;
  const out = new Uint8Array(size);
  for (let s = 0; s < size; s += CHUNK) {
    const e = Math.min(size, s + CHUNK);
    const r = await requestUrl({ url, headers: { Range: `bytes=${s}-${e - 1}` } });
    if (r.status !== 206) return r.arrayBuffer;
    out.set(new Uint8Array(r.arrayBuffer), s);
    onBytes(e);
  }
  return out.buffer;
}

/**
 * Source for unzipEntries that reads with Range requests (the site answers 206): only the needed entries, in chunks of
 * 1 MB, each retried (a large file is hundreds of requests). onBytes(read so far).
 */
const rangeSource = (url, size, onBytes = () => {}) => {
  let done = 0;
  const piece = async (s, e) => {
    for (let n = 1; ; n++) {
      try {
        const r = await requestUrl({ url, headers: { Range: `bytes=${s}-${e - 1}` } });
        if (r.status !== 206) throw Object.assign(new Error(t('The site doesn’t allow downloading only part of the file.')), { final: true });
        return new Uint8Array(r.arrayBuffer);
      } catch (err) {
        if (err.final || n === 3) throw err;
        await new Promise((ok) => setTimeout(ok, n * 1000));
      }
    }
  };
  return {
    size,
    read: async (from, to) => {
      const end = Math.min(to, size);
      const out = new Uint8Array(end - from);
      for (let s = from; s < end; s += CHUNK) {
        const e = Math.min(end, s + CHUNK);
        out.set(await piece(s, e), s - from);
        onBytes((done += e - s));
      }
      return out;
    },
  };
};

class JwDownloadModal extends Modal {
  constructor(app, infos, each, done, auto) {
    super(app);
    Object.assign(this, { infos, each, done, auto, busy: false, finished: false });
  }

  onOpen() {
    const el = this.contentEl;
    this.titleEl.setText(t('Download from jw.org'));
    const total = this.infos.reduce((s, i) => s + (i.size || 0), 0);
    for (const i of this.infos) {
      const f = el.createDiv('lmp-jw-file');
      f.createDiv({ cls: 'lmp-jw-name', text: `${nameOf(i)}${i.size ? ` · ${mb(i.size)}` : ''}` });
      f.createEl('code', { cls: 'lmp-jw-url', text: i.url });
    }
    const terms = el.createEl('p', { cls: 'lmp-jw-terms', text: t('The file comes straight from jw.org. By downloading it you accept the ') });
    terms.createEl('a', { text: t('jw.org terms of use'), href: termsUrl() });
    terms.appendText('.');
    this.bar = el.createEl('progress', { cls: 'lmp-jw-bar', attr: { max: String(total || 1), value: '0' } });
    this.bar.hide();
    this.status = el.createDiv({ cls: 'lmp-bible-dl-status', attr: { 'aria-live': 'polite' } });
    const row = el.createDiv('modal-button-container');
    this.cancelBtn = row.createEl('button', { text: t('Cancel') });
    this.cancelBtn.addEventListener('click', () => this.close());
    this.okBtn = row.createEl('button', { cls: 'mod-cta', text: total ? t('Download ({size})', { size: mb(total) }) : t('Download') });
    this.okBtn.addEventListener('click', () => this.start(total));
    if (this.auto) this.start(total);
  }

  async start(total) {
    this.busy = true;
    this.okBtn.disabled = this.cancelBtn.disabled = true;
    this.bar.show();
    const say = (t) => this.status.setText(t);
    let before = 0;
    try {
      for (const i of this.infos) {
        let buf = null;
        if (partial(i)) say(t('{name}: reading only the parts needed…', { name: nameOf(i) }));
        else {
          say(t('Downloading {name}…', { name: nameOf(i) }));
          buf = await fetchWithProgress(i.url, i.size, (n) => {
            this.bar.value = before + n;
            const vars = { name: nameOf(i), done: mb(before + n), total: mb(total) };
            say(total ? t('Downloading {name}: {done} of {total}', vars) : t('Downloading {name}: {done}', vars));
          });
        }
        before += i.size || 0;
        this.bar.value = before;
        await this.each(i, buf, say);
      }
      this.finished = true;
      this.done.resolve();
      this.close();
    } catch (e) {
      this.busy = false;
      this.done.reject(e);
      this.close();
    }
  }

  onClose() {
    this.contentEl.empty();
    // Closed without downloading: cancelled (the caller shows no errors).
    if (!this.busy && !this.finished) this.done.reject(Object.assign(new Error(t('Cancelled.')), { cancelled: true }));
  }
}

/**
 * Asks for confirmation and downloads the files from jw.org (infos: [{ url, size, title, pub }]); for each one calls
 * each(info, ArrayBuffer | null, say) — null on the phone above 40 MB: there only the parts are read with Range requests;
 * with `full` (for whoever needs the whole file) the file always arrives.
 * If the user cancels, the error has `cancelled: true`. With `auto` it starts right away (already confirmed, e.g. the files after the first
 * of the same job): the window shows the same address and bar, then closes.
 */
function jwDownload(app, infos, each, { auto = false, full = false } = {}) {
  if (full) infos = infos.map((i) => ({ ...i, full }));
  return new Promise((resolve, reject) => new JwDownloadModal(app, infos, each, { resolve, reject }, auto).open());
}

export { jwDownload, partial, rangeSource };
