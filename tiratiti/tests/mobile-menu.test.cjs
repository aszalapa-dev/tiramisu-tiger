const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const script = read('site-interactions.js');

// Use the markup the shared script actually emits for each page.
function renderMenu(html) {
  const menu = { setAttribute() {}, addEventListener() {}, querySelectorAll: () => [] };
  const document = {
    body: { dataset: { home: html.match(/data-home="([^"]+)"/)?.[1] }, append() {} },
    getElementById: id => html.includes('id="' + id + '"') ? {} : null,
    createElement: () => menu, querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}
  };
  vm.runInNewContext(script, { document });
  return menu.innerHTML;
}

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
