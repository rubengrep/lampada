/*
 * Lampada web: the same Lampada in an HTML page, for computers without Obsidian (repo rubengrep/lampada-web,
 * one release for each version of the plugin, with the same number). With settings.webViewer Lampada puts it in the vault
 * (WEB_FILE) and downloads it again when the plugin version changes: sync carries it, for example, to OneDrive.
 */
import { Notice, Platform, requestUrl } from 'obsidian';
import { t } from './i18n.js';

const WEB_FILE = 'Lampada.html';
const webUrl = (v) => `https://github.com/rubengrep/lampada-web/releases/download/${v}/lampada.html`;

/**
 * Downloads the page of the installed version, if it is missing or of another version (force: anyway).
 * → true if it wrote it. `get` is for the tests.
 */
async function updateWebViewer(plugin, force = false, get = requestUrl) {
  const s = plugin.settings;
  const v = plugin.manifest.version;
  const a = plugin.app.vault.adapter;
  if (!force && s.webVersion === v && (await a.exists(WEB_FILE))) return false;
  const r = await get({ url: webUrl(v), throw: false });
  // The web page of a new version arrives a few hours after the plugin: try again at the next startup.
  if (r.status !== 200) {
    if (force) new Notice(t('The web page for Lampada {v} isn\'t ready yet: try again later.', { v }));
    return false;
  }
  await a.writeBinary(WEB_FILE, r.arrayBuffer);
  s.webVersion = v;
  await plugin.saveAll(false);
  return true;
}

/** At startup, only on the computer: phone and computer would update the same synced file together. */
function autoUpdateWebViewer(plugin) {
  if (!plugin.settings.webViewer || Platform.isMobile || Platform.isWeb) return;
  plugin.app.workspace.onLayoutReady(() =>
    window.setTimeout(() => updateWebViewer(plugin).catch((e) => console.warn('[lampada] pagina web non aggiornata', e)), 6000)
  );
}

/** From the command and the settings: updates at once and says how it went. */
async function updateWebViewerNow(plugin) {
  try {
    if (await updateWebViewer(plugin, true)) new Notice(t('{file} updated (version {v}).', { file: WEB_FILE, v: plugin.manifest.version }));
  } catch (e) {
    new Notice(t('Web page not downloaded: {msg}', { msg: e.message }));
  }
}

export { WEB_FILE, autoUpdateWebViewer, updateWebViewer, updateWebViewerNow };
