const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const page = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
for (const [file, home, top] of [['index.html', '', '#accueil'], ['revendeurs.html', './', '#haut-de-page']]) {
  const html = page(file);
  const footer = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/)[1];
  const links = [...footer.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)]
    .map(([,href,content]) => [href,content.replace(/<[^>]+>/g,'').trim()]);
  test(file + ' has a labelled return link and a single store locator before the other sections', () => {
    const back = links.find(([,label]) => label.startsWith('Retour en haut'));
    assert.equal(back?.[0], top);
    assert.ok(html.includes('id="' + top.slice(1) + '"'));
    assert.deepEqual(links.filter(([,label]) => label && !label.startsWith('Retour en haut')).slice(0,5), [
      [home + '#ou-nous-trouver', 'Où nous trouver'],
      [home + '#histoire', 'L’histoire'],
      [home + '#parfums', 'Les goûts'],
      [home + '#evenements', 'Événements'],
      ['revendeurs.html#contact', 'Devenir revendeur']
    ]);
    assert.equal(links.filter(([href]) => href === home + '#ou-nous-trouver').length, 1);
    assert.doesNotMatch(footer, /encore une cuillère/i);
  });
  test(file + ' keeps the legal links and cookie controls before the final credit', () => {
    assert.deepEqual(links.slice(-3).map(([href]) => href), ['mentions-legales.html', 'confidentialite.html', 'cookies.html']);
    assert.match(footer, /<button[^>]*data-privacy-open[^>]*>Gérer mes cookies<\/button>[\s\S]*<p class="footer-credit">© 2026 TIRATITI<\/p>/);
  });
}
