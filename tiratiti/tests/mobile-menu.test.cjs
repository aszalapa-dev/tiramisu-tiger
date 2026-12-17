const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const script = read('site-interactions.js');

// Use the markup the shared script actually emits for each page.
function renderMenu(html, {shortcut = null, sections = [], IntersectionObserver} = {}) {
  const menu = { setAttribute() {}, addEventListener() {}, querySelectorAll: () => [] };
  const document = {
    body: { dataset: { home: html.match(/data-home="([^"]+)"/)?.[1] }, append() {} },
    getElementById: id => html.includes('id="' + id + '"') ? {} : null,
    createElement: () => menu,
    querySelector: selector => selector === '.floating-actions' ? shortcut : null,
    querySelectorAll: selector => sections.filter(section => selector.includes(section)),
    addEventListener() {}
  };
  vm.runInNewContext(script, { document, window: { IntersectionObserver }, IntersectionObserver });
  return menu.innerHTML;
}

test('the map shortcut stays clear of the carousel, contact options and footer', () => {
  const shortcut = {hidden: false};
  const sections = ['.professional', '.site-footer', '.flavor-controls'];
  const observed = new Set();
  let report;
  class IntersectionObserver {
    constructor(callback) { report = callback; }
    observe(target) { observed.add(target); }
  }
  renderMenu(read('index.html'), {shortcut, sections, IntersectionObserver});
  assert.deepEqual(observed, new Set(sections));
  const [contact, footer, controls] = sections;
  report([{target: controls, isIntersecting: true}]);
  assert.equal(shortcut.hidden, true);
  report([{target: controls, isIntersecting: false}]);
  assert.equal(shortcut.hidden, false);
  report([{target: contact, isIntersecting: true}, {target: footer, isIntersecting: false}]);
  assert.equal(shortcut.hidden, true);
  report([{target: footer, isIntersecting: true}]);
  report([{target: contact, isIntersecting: false}]);
  assert.equal(shortcut.hidden, true);
  report([{target: footer, isIntersecting: false}]);
  assert.equal(shortcut.hidden, false);
});

for (const [file, home, dealer] of [
  ['index.html', '', 'revendeurs.html#contact'],
  ['revendeurs.html', './', '#contact']
]) {
  test(file + ' menu has one store locator followed by the four sections in footer order', () => {
    const menu = renderMenu(read(file));
    const links = [...menu.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
      .map(([,href,content]) => [href,content.replace(/<[^>]+>/g,'').trim()]);
    assert.deepEqual(links, [
      [home + '#accueil', ''],
      [home + '#ou-nous-trouver', 'Où nous trouver'],
      [home + '#histoire', 'L’histoire'],
      [home + '#parfums', 'Les goûts'],
      [home + '#evenements', 'Événements'],
      [dealer, 'Devenir revendeur']
    ]);
    assert.match(menu, /<button[^>]*data-close-dialog[^>]*>\s*Fermer\b/);
    assert.doesNotMatch(menu, /[→›➜]/);
  });
}
