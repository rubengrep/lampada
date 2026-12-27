// Fake "obsidian" module to test the plugin in Node, without Obsidian.
// loadPlugin(percorso) returns the exports of main.js (default: ../main.js).
const Module = require('module');
const path = require('path');

// Object that accepts any property or call (HTML elements, settings components…).
// It has no "then": otherwise it would look like a Promise.
function makeFake() {
  const cache = {};
  return new Proxy(function () {}, {
    get: (t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : (cache[k] ??= makeFake())),
    set: (t, k, v) => ((cache[k] = v), true),
    apply: () => makeFake(),
    construct: () => makeFake(),
  });
}

// As in Obsidian, Setting has a then() method: returning it inside a Promise creates an infinite loop.
class Setting {
  constructor() {
    this.settingEl = makeFake();
    this.controlEl = makeFake();
    this.descEl = makeFake();
  }
  then(t) {
    t(this);
    return this;
  }
}
for (const m of ['setName', 'setDesc', 'setHeading', 'setClass', 'setTooltip', 'setDisabled']) Setting.prototype[m] = function () { return this; };
for (const m of ['addSlider', 'addToggle', 'addDropdown', 'addText', 'addTextArea', 'addButton', 'addExtraButton', 'addSearch', 'addColorPicker'])
  Setting.prototype[m] = function (cb) { cb(makeFake()); return this; };

class PluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = makeFake();
  }
}

const noti = {
  Setting,
  PluginSettingTab,
  Platform: { isMobile: false, isPhone: false, isDesktop: true },
  normalizePath: (p) => p,
  // Enough for the tests' frontmatter: "key: value" on each line.
  parseYaml: (s) => Object.fromEntries(s.split('\n').map((l) => l.split(/:\s*/))),
  debounce: (f) => f,
  setIcon: () => {},
  // The tests check the Italian texts.
  getLanguage: () => 'it',
};
const obsidian = new Proxy(noti, { get: (t, k) => (k in t ? t[k] : class {}) });

function loadPlugin(file = path.join(__dirname, '..', 'main.js')) {
  const orig = Module._load;
  Module._load = function (req, ...r) { return req === 'obsidian' ? obsidian : orig.call(this, req, ...r); };
  global.window = global.window || { setInterval: () => 0, setTimeout, clearTimeout };
  return require(path.resolve(file));
}

module.exports = { loadPlugin, makeFake, obsidian };
