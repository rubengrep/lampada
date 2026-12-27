/*
 * Publication files, also in hidden folders (.lampada/…): Obsidian doesn't index them, so there they are read from
 * disk with a file list made at startup (scanHidden). Outside hidden folders the vault applies as usual.
 * The functions take and return TFile or DiskFile (same fields used here: path, name, basename, extension, stat).
 */
import { MarkdownRenderer, TFile, parseYaml } from 'obsidian';

const byPath = new Map();
const byName = new Map(); // "name.md" → DiskFile (the first one found)
const byFolder = new Map(); // folder → [DiskFile]

const isHidden = (path) => path.split('/').some((s) => s.startsWith('.'));

class DiskFile {
  constructor(path) {
    this.path = path;
    this.name = path.split('/').pop();
    const i = this.name.lastIndexOf('.');
    this.basename = i > 0 ? this.name.slice(0, i) : this.name;
    this.extension = i > 0 ? this.name.slice(i + 1).toLowerCase() : '';
    // ponytail: mtime 0 until it is read; enough for the caches, because the plugin updates the list when it writes.
    this.stat = { mtime: 0, size: 0 };
    this.disk = true;
    this.meta = null;
  }
}

function addHidden(path) {
  if (byPath.has(path)) return byPath.get(path);
  const f = new DiskFile(path);
  byPath.set(path, f);
  if (!byName.has(f.name)) byName.set(f.name, f);
  const dir = path.split('/').slice(0, -1).join('/');
  if (!byFolder.has(dir)) byFolder.set(dir, []);
  byFolder.get(dir).push(f);
  return f;
}

// Publication opened without saving it (LibraryData.openTemp): its files are only here, in memory, and come before
// those of the vault (where there may be only an extract of the same document).
const temp = new Map(); // path → DiskFile with data (Uint8Array)
const tempByName = new Map();

/** files: [[path, Uint8Array]]. Replaces the previous ones; without arguments removes them. */
function setTemp(files = []) {
  for (const f of temp.values()) if (f.url) URL.revokeObjectURL(f.url);
  temp.clear();
  tempByName.clear();
  for (const [path, data] of files) {
    const f = new DiskFile(path);
    f.data = data;
    temp.set(path, f);
    tempByName.set(f.name, f);
  }
}

const scanned = new Set();

/**
 * Lists all files under root (if it is a hidden folder). A few seconds with tens of thousands of files:
 * with force=false an already listed folder is not reread (e.g. language change, the files haven't changed).
 */
async function scanHidden(app, root, force = true) {
  root = root.replace(/\/$/, '');
  if (!root || !isHidden(root) || (!force && scanned.has(root))) return;
  scanned.add(root);
  for (const p of [...byPath.keys()]) if (p.startsWith(`${root}/`)) byPath.delete(p);
  for (const [k, list] of byName) if (list.path.startsWith(`${root}/`)) byName.delete(k);
  for (const k of [...byFolder.keys()]) if (k === root || k.startsWith(`${root}/`)) byFolder.delete(k);
  const a = app.vault.adapter;
  let level = [root];
  while (level.length) {
    const lists = await Promise.all(level.map((d) => a.list(d).catch(() => ({ files: [], folders: [] }))));
    level = [];
    for (const l of lists) {
      for (const f of l.files) addHidden(f);
      level.push(...l.folders);
    }
  }
}

/** File at path: vault TFile, DiskFile in a hidden folder, or null. */
function fileAt(app, path) {
  if (temp.has(path)) return temp.get(path);
  const f = app.vault.getAbstractFileByPath(path);
  if (f instanceof TFile) return f;
  return byPath.get(path) || null;
}

/** Files (not folders) directly inside a folder. */
function folderFiles(app, path) {
  const f = app.vault.getAbstractFileByPath(path);
  if (f && f.children) return f.children.filter((c) => c instanceof TFile);
  return byFolder.get(path.replace(/\/$/, '')) || [];
}

/** Paths of the direct subfolders of a folder. */
function subfolders(app, path) {
  path = path.replace(/\/$/, '');
  const f = app.vault.getAbstractFileByPath(path);
  if (f && f.children) return f.children.filter((c) => c.children).map((c) => c.path);
  return [...byFolder.keys()].filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'));
}

/** .md notes under prefix (also in subfolders). */
function mdFiles(app, prefix) {
  if (!isHidden(prefix)) return app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(prefix));
  return [...byPath.values()].filter((f) => f.extension === 'md' && f.path.startsWith(prefix));
}

function parseMeta(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  let frontmatter = null;
  try {
    frontmatter = m ? parseYaml(m[1]) : null;
  } catch (e) {
    /* unreadable frontmatter */
  }
  const headings = [];
  for (const h of text.matchAll(/^(#{1,6})\s+(.+?)\s*$/gm)) headings.push({ heading: h[2], level: h[1].length });
  return { frontmatter, headings };
}

async function readFile(app, f) {
  if (!f.disk) return app.vault.cachedRead(f);
  const text = f.data ? new TextDecoder().decode(f.data) : await app.vault.adapter.read(f.path);
  if (!f.meta) f.meta = parseMeta(text);
  return text;
}

/** Like metadataCache.getFileCache: for hidden files it exists only after reading them (frontmatter and headings). */
function fileMeta(app, f) {
  return f.disk ? f.meta : app.metadataCache.getFileCache(f);
}

/** Target of a [[name]] or ![[image]] link. In hidden folders it is searched by file name. */
function linkDest(app, link, sourcePath = '') {
  const own = temp.size && (tempByName.get(link.split('/').pop()) || tempByName.get(`${link.split('/').pop()}.md`));
  if (own) return own;
  const dest = app.metadataCache.getFirstLinkpathDest(link, sourcePath);
  if (dest) return dest;
  if (!byPath.size) return null;
  if (byPath.has(link)) return byPath.get(link);
  const name = link.split('/').pop();
  // ponytail: with two files of the same name the first found wins (Obsidian picks the closest to the note).
  return byName.get(name) || byName.get(`${name}.md`) || null;
}

/** Address to put in <img src>. */
function fileSrc(app, f) {
  if (f.data) return (f.url = f.url || URL.createObjectURL(new Blob([f.data], f.extension === 'svg' ? { type: 'image/svg+xml' } : {})));
  return f.disk ? app.vault.adapter.getResourcePath(f.path) : app.vault.getResourcePath(f);
}

const IMAGE = /^(png|jpe?g|gif|webp|svg|avif)$/;

/**
 * MarkdownRenderer.render, plus the ![[…]] images that are in a hidden folder: Obsidian leaves them as an
 * unresolved placeholder, here they become <img>.
 */
async function renderMd(app, md, el, sourcePath, comp) {
  await MarkdownRenderer.render(app, md, el, sourcePath, comp);
  if (!byPath.size && !temp.size) return;
  for (const span of el.querySelectorAll('.internal-embed[src]')) {
    if (span.querySelector('img')) continue;
    const f = linkDest(app, span.getAttribute('src').split('#')[0], sourcePath);
    if (!f || !f.disk || !IMAGE.test(f.extension)) continue;
    span.empty();
    span.addClass('image-embed', 'is-loaded');
    span.createEl('img', { attr: { src: fileSrc(app, f), alt: span.getAttribute('alt') || '', loading: 'lazy' } });
  }
}

/** Writes a binary file also in a hidden folder (the vault can't create files there) and adds it to the list. */
async function writeBinary(app, path, data) {
  const a = app.vault.adapter;
  const dir = path.split('/').slice(0, -1).join('/');
  if (dir && !(await a.exists(dir))) await a.mkdir(dir);
  await a.writeBinary(path, data);
  if (isHidden(path)) addHidden(path);
}

export { setTemp, isHidden, scanHidden, fileAt, folderFiles, subfolders, mdFiles, readFile, fileMeta, linkDest, fileSrc, renderMd, writeBinary, addHidden };
