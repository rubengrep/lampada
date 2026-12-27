// Publishes the manifest.json version as a GitHub release, with main.js, manifest.json and styles.css:
// that is where Obsidian (and BRAT) download updates from. The release notes are the version's section in CHANGELOG.md.
// First: raise "version" in manifest.json, add it to versions.json, write "## <version> — <date>" in CHANGELOG.md,
// npm run build, commit.
// Usage: npm run release (npm run release -- --senza-note for a fix with nothing new;
// -- --prova for a pre-release: BRAT does not install it until you promote it with
// gh release edit <versione> --prerelease=false --latest)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim();
const { id, version } = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const versions = JSON.parse(fs.readFileSync(path.join(root, 'versions.json'), 'utf8'));

if (!versions[version]) throw new Error(`versions.json non ha la ${version}`);
const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const sec = log.split(/^## /m).find((s) => s.startsWith(`${version} `) || s.startsWith(`${version}\n`));
const notes = sec && sec.split('\n').slice(1).join('\n').trim();
// --senza-note: a small fix, with no section in CHANGELOG.md (and so without the what's new window).
const noNotes = process.argv.includes('--senza-note');
if (!notes && !noNotes) throw new Error(`CHANGELOG.md non ha la sezione "## ${version}" (per una release senza note: npm run release -- --senza-note)`);
// The what's new notes do not mention the private extensions: forbidden words, one per line, in .parole-private (local only).
const banned = fs.existsSync(path.join(root, '.parole-private')) ? fs.readFileSync(path.join(root, '.parole-private'), 'utf8').split('\n').map((w) => w.trim().toLowerCase()).filter(Boolean) : [];
const found = notes && banned.find((w) => notes.toLowerCase().includes(w));
if (found) throw new Error(`Le novità della ${version} contengono «${found}» (.parole-private)`);
if (run('git', ['status', '--porcelain'])) throw new Error('Ci sono modifiche senza commit');
run('git', ['tag', version]);
run('git', ['push', 'origin', 'HEAD', version]);
const trial = process.argv.includes('--prova');
console.log(run('gh', ['release', 'create', version, 'main.js', 'manifest.json', 'styles.css', '--title', version, '--notes', notes || '', ...(trial ? ['--prerelease'] : [])]));
// Lampada web is done when the release becomes a normal one.
if (trial) process.exit(0);
// Lampada web (rubengrep/lampada-web): the HTML page of the same version, which the plugin puts in the vault (src/web.js).
// If it doesn't start, the automatic check of that repo does it anyway within a few hours.
try {
  run('gh', ['workflow', 'run', 'release.yml', '-R', 'rubengrep/lampada-web']);
  console.log('Lampada web: build avviato');
} catch (e) {
  console.warn(`Lampada web: build non avviato (${e.message.split('\n')[0]})`);
}
