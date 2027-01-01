/* A small file of the user next to the highlights, read again every time it is shown or changed and merged with the copies left by
 * sync: { version, [key]: { id: { id, t (last change), del? (deleted), … } } }. */

class SyncedStore {
  /** merge(parts) → data: of each entry the latest change. */
  constructor(plugin, file, key, merge) {
    this.plugin = plugin;
    this.file = file;
    this.key = key;
    this.merge = merge;
    this.data = merge([]);
    this.queue = Promise.resolve();
  }

  get path() {
    return this.plugin.userDataPath.replace(/[^/]+$/, this.file);
  }

  list() {
    return Object.values(this.data[this.key]).filter((p) => !p.del).sort((a, b) => (a.created || 0) - (b.created || 0));
  }

  /** Reads the file and the copies left by sync, together with what is in memory. */
  load() {
    return (this.queue = this.queue.then(() => this.sync()).catch((e) => console.warn(`[lampada] ${this.file}`, e)));
  }

  async sync() {
    const a = this.plugin.app.vault.adapter;
    const dir = this.path.slice(0, this.path.lastIndexOf('/'));
    const prefix = this.path.replace(/\.json$/, '.sync-conflict-');
    const shared = await this.plugin.readJson(this.path);
    // There but not readable (still arriving): it is not written over.
    if (!shared && (await a.exists(this.path))) return;
    const copies = [];
    for (const f of (await a.list(dir).catch(() => null))?.files || []) {
      if (!f.startsWith(prefix)) continue;
      const d = await this.plugin.readJson(f);
      if (d) copies.push([f, d]);
    }
    this.data = this.merge([shared, this.data, ...copies.map(([, d]) => d)]);
    const text = JSON.stringify(this.data);
    if (Object.keys(this.data[this.key]).length && text !== JSON.stringify(shared)) {
      if (!(await a.exists(dir))) await a.mkdir(dir);
      await a.write(this.path, text);
    }
    for (const [f] of copies) await a.remove(f).catch(() => null);
  }
}

export { SyncedStore };
