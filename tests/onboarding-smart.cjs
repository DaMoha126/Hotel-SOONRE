const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(require.resolve('../onboarding-smart.html'), 'utf8');
const script = fs.readFileSync(require.resolve('../onboarding-smart.js'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/onboarding-smart.html' });
const w = dom.window;
w.eval(script);
const $ = selector => w.document.querySelector(selector);
const $$ = selector => [...w.document.querySelectorAll(selector)];
const input = selector => {
  const element = $(selector);
  assert.ok(element, 'Champ présent : ' + selector);
  element.dispatchEvent(new w.Event('input', { bubbles: true }));
  return element;
};
const change = selector => {
  const element = $(selector);
  assert.ok(element, 'Contrôle présent : ' + selector);
  element.dispatchEvent(new w.Event('change', { bubbles: true }));
  return element;
};
const click = selector => {
  const element = $(selector);
  assert.ok(element, 'Bouton présent : ' + selector);
  element.click();
};

$('[name=hotelName]').value = 'Hôtel Test';
$('[name=city]').value = 'Boromo';
$('input[name=multiBuilding][value=yes]').checked = true;
change('input[name=multiBuilding][value=yes]');
$('#buildingCount').value = '2';
input('#buildingCount');
assert.equal($$('#buildings .subcard').length, 2, 'deux bâtiments sont générés');

click('#next');
assert.equal($('[data-step="1"]').classList.contains('active'), true, 'passage à la structure');
assert.ok(w.localStorage.getItem('soonre:smart-onboarding:v2'), 'brouillon local sauvegardé à la navigation');

$('[data-bname="0"]').value = 'Bâtiment A'; input('[data-bname="0"]');
$('[data-bname="1"]').value = 'Bâtiment B'; input('[data-bname="1"]');
$('[data-brooms="0"]').value = '4'; input('[data-brooms="0"]');
$('[data-brooms="1"]').value = '2'; input('[data-brooms="1"]');

$('input[name=multiTypes][value=yes]').checked = true;
change('input[name=multiTypes][value=yes]');
$('#typeCount').value = '2'; input('#typeCount');
assert.equal($$('#roomTypes .subcard').length, 2, 'deux types de chambres sont générés');

for (const [key, value] of Object.entries({ '0:0': 2, '0:1': 1, '1:0': 2, '1:1': 1 })) {
  $('[data-alloc="' + key + '"]').value = String(value);
  input('[data-alloc="' + key + '"]');
}
$('[data-tname="0"]').value = 'Standard'; input('[data-tname="0"]');
$('[data-trate="0"]').value = '15000'; input('[data-trate="0"]');
$('[data-tname="1"]').value = 'Suite'; input('[data-tname="1"]');
$('[data-trate="1"]').value = '30000'; input('[data-trate="1"]');
assert.match($('#roomCheck').textContent, /4 chambres réparties/);
assert.match($('#roomCheck').textContent, /2 chambres réparties/);

$('[data-alloc="0:0"]').value = '1'; input('[data-alloc="0:0"]');
click('#next');
assert.match($('#errors').textContent, /répartition des types de chambres/i, 'une répartition incomplète est refusée');
$('[data-alloc="0:0"]').value = '2'; input('[data-alloc="0:0"]');

click('#next');
assert.equal($('[data-step="2"]').classList.contains('active'), true, 'passage aux installations');

$('[data-fac="conference"]').checked = true;
change('[data-fac="conference"]');
assert.ok($('#fac-conference [data-fcount]'), 'question sur le nombre de salles');
$('#fac-conference [data-fcount]').value = '2';
change('#fac-conference [data-fcount]');
assert.equal($$('#fac-conference .unit').length, 2, 'deux fiches de salles sont générées');
$('[data-fname="conference:0"]').value = 'Salle Atlas <img src=x onerror=alert(1)>'; input('[data-fname="conference:0"]');
$('[data-fcapacity="conference:0"]').value = '80'; input('[data-fcapacity="conference:0"]');
$('[data-fname="conference:1"]').value = 'Salle Baobab'; input('[data-fname="conference:1"]');

click('#next');
assert.equal($('[data-step="3"]').classList.contains('active'), true, 'passage au récapitulatif');
assert.match($('#review').textContent, /Standard/);
assert.match($('#review').textContent, /Salle Atlas/);
assert.equal($('#review img'), null, 'les noms saisis sont affichés comme texte, sans HTML exécutable');
assert.match($('#review').textContent, /Salle Baobab/);

click('#back');
assert.equal($('[data-step="2"]').classList.contains('active'), true, 'retour aux installations');
assert.equal($$('#fac-conference .unit').length, 2, 'les installations restent présentes après navigation');

console.log('✓ Parcours adaptatif : bâtiments, chambres, types, tarifs, répartition, salles et navigation');
dom.window.close();
