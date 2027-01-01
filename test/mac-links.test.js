// Links to JW Library® on the Mac: handed to the app as jw.org addresses.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { finderWebUrl, routeMacLinks } = loadPlugin(process.argv[2])._test;

assert.strictEqual(finderWebUrl('jwlibrary:///finder?bible=43003016-43003018'), 'https://www.jw.org/finder?bible=43003016-43003018');
assert.strictEqual(finderWebUrl('jwlibrary://finder?docid=5&par=7&wtlocale=E'), 'https://www.jw.org/finder?docid=5&par=7&wtlocale=E');
assert.strictEqual(finderWebUrl('https://www.jw.org/it'), null);
assert.strictEqual(finderWebUrl(undefined), null);

const opened = [];
const run = [];
let fail = null;
const original = (u) => opened.push(u);
let click = null;
const win = { open: original, addEventListener: (_, f) => (click = f), removeEventListener: (_, f) => f === click && (click = null) };
const undo = routeMacLinks(win, (cmd, args, done) => (run.push([cmd, ...args]), done(fail)));
win.open('https://example.org');
win.open('jwlibrary:///finder?bible=1001001');
assert.deepStrictEqual(opened, ['https://example.org']);
assert.deepStrictEqual(run, [['/usr/bin/open', '-b', 'org.jw.jwlibrary', 'https://www.jw.org/finder?bible=1001001']]);
const evt = (href, defaultPrevented = false) => ({ defaultPrevented, stopped: false, preventDefault() { this.stopped = true; }, target: { closest: () => ({ getAttribute: () => href }) } });
const a = evt('jwlibrary:///finder?docid=5');
click(a);
assert.ok(a.stopped && run[1][3].endsWith('docid=5'), 'anchor of the reading view');
click(evt('jwlibrary:///finder?docid=5', true));
assert.strictEqual(run.length, 2, 'a click already handled is left alone');
fail = new Error('not installed');
win.open('jwlibrary:///finder?bible=1001001');
assert.strictEqual(opened[1], 'https://www.jw.org/finder?bible=1001001', 'no app: the browser');
undo();
assert.ok(win.open === original && click === null);
console.log('OK link a JW Library su Mac');
