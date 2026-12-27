// Single view: one history for Bible, Library, SCRABB and Ask. Back returns to where you were,
// also from one section to another, and the step made on arriving in a section does not count twice.
const assert = require('assert');
const { loadPlugin } = require('./fake-obsidian');
const { LampadaView } = loadPlugin(process.argv[2])._test;

// Fake section: current page, navigate which (like the real ones) sets aside where it was, restore without history.
function fakeSection(area, page, shell) {
  return {
    shellArea: area,
    page,
    containerEl: { toggle() {} },
    getDisplayText: () => page,
    snapshot() {
      return { page: this.page };
    },
    async navigate(p) {
      shell.push(this, this.snapshot());
      this.page = p;
    },
    async restore(s) {
      this.page = s.page;
    },
  };
}

const shell = new LampadaView({}, { ui: {}, requestSave() {} });
shell.leaf = {};
shell.app = { workspace: { requestSaveLayout() {} } };
shell.hostEl = {};
for (const [a, p] of [['lib', 'home'], ['bible', 'Gv 3'], ['scrabb', 'Davide']]) shell.sections.set(a, fakeSection(a, p, shell));
const where = () => `${shell.area}:${shell.current().page}`;

(async () => {
  await shell.show('lib', { push: false });
  await shell.go('lib', (v) => v.navigate('A')); // inside the library
  await shell.go('bible'); // section change
  await shell.go('bible', (v) => v.navigate('Gv 4'));
  await shell.go('lib', (v) => v.navigate('B')); // from the Bible a paragraph of the library
  assert.strictEqual(where(), 'lib:B');
  const back = [];
  while (shell.stack.length) {
    await shell.goBack();
    back.push(where());
  }
  assert.deepStrictEqual(back, ['bible:Gv 4', 'bible:Gv 3', 'lib:A', 'lib:home']);
  await shell.goBack(); // nothing more: stays where it is
  assert.strictEqual(where(), 'lib:home');

  // A section that is not visible does not write to the history.
  shell.push(shell.sections.get('scrabb'), { page: 'x' });
  assert.strictEqual(shell.stack.length, 0);
  console.log('ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
