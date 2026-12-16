(() => {
  'use strict';
  const KEY = 'tiratiti.privacy.v1', VERSION = '2026-11-14.1';
  const MAX_AGE = 180 * 24 * 60 * 60 * 1000;
  const started = new Set();
  let choice = null, dialog, banner, returnFocus;
  function parse(raw) {
    try {
      const value = JSON.parse(raw), now = Date.now();
      return value?.version === VERSION && typeof value.mapbox === 'boolean' &&
        Number.isFinite(value.savedAt) && value.savedAt <= now &&
        Number.isFinite(value.expiresAt) && value.expiresAt > now &&
        value.expiresAt <= value.savedAt + MAX_AGE ? value : null;
    } catch { return null; }
  }
  try { choice = parse(localStorage.getItem(KEY)); if (!choice) localStorage.removeItem(KEY); } catch {}
  function removeMapboxData() {
    // Only Mapbox GL JS event/billing storage; never clear unrelated site data.
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (/^mapbox\.eventData(?::|\.)/.test(key)) keys.push(key);
      }
      keys.forEach(key => localStorage.removeItem(key));
    } catch {}
  }
  function notify() {
    document.dispatchEvent(new CustomEvent('tiratiti-privacy-change', {detail:{mapbox:choice?.mapbox === true}}));
  }
  function revokeRunningService() {
    removeMapboxData();
    // Removing a map alone cannot unload a third-party SDK or its pending requests.
    // Reload with the saved refusal so neither its script nor its storage is accessed again.
    if (started.has('mapbox')) window.location.reload();
  }
  function expire() {
    if (!choice || choice.expiresAt > Date.now()) return;
    choice = null;
    try { localStorage.removeItem(KEY); } catch {}
    if (banner) banner.hidden = false;
    notify();revokeRunningService();
  }
  function has(service) { expire();return service === 'mapbox' && choice?.mapbox === true; }
  function save(allowed) {
    const now = Date.now();
    choice = {version:VERSION,mapbox:allowed === true,savedAt:now,expiresAt:now+MAX_AGE};
    // If storage is disabled, respect the choice in memory for this page only.
    try { localStorage.setItem(KEY,JSON.stringify(choice)); } catch {}
    if (banner) banner.hidden = true;
    dialog?.close();notify();
    if (!choice.mapbox) revokeRunningService();
  }
  function open(trigger) {
    if (!dialog) return;
    returnFocus = trigger || document.activeElement;
    expire();
    dialog.querySelector('#privacy-state').textContent = choice
      ? (choice.mapbox ? 'La carte est actuellement activée.' : 'La carte est actuellement désactivée.')
      : 'À vous de choisir. Le site reste accessible sans la carte.';
    banner.hidden = true;
    if (!dialog.open) dialog.showModal();
  }
  window.TiratitiPrivacy = {has,open,save,markExternalStarted(service){if(has(service))started.add(service);},version:VERSION};
  if (!choice?.mapbox) removeMapboxData();
  addEventListener('storage',event => {
    if (event.key !== KEY && event.key !== null) return;
    choice = event.key === KEY ? parse(event.newValue) : null;
    if (banner) banner.hidden = Boolean(choice) || Boolean(dialog?.open);
    if (choice) dialog?.close();
    notify();if (!choice?.mapbox) revokeRunningService();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)expire();});

  function mount() {
    const explanation = 'La carte est fournie par Mapbox. Avec votre accord, ce service reçoit votre adresse IP et utilise des identifiants enregistrés dans votre navigateur pour afficher et sécuriser la carte, ainsi que compter ses chargements. Des données peuvent être traitées aux États-Unis.';
    const actions = '<button type="button" data-privacy-accept>Afficher la carte</button><button type="button" data-privacy-refuse>Continuer sans la carte</button>';
    banner = document.createElement('section');
    banner.className = 'privacy-banner';banner.setAttribute('aria-label','Carte et cookies');
    banner.hidden = Boolean(choice);
    banner.innerHTML = '<div><h2>Afficher la carte des points de vente ?</h2><p>' + explanation + ' Vous pouvez changer d’avis dans « Gérer mes cookies », en bas du site.</p></div><div class="privacy-banner-controls"><div class="privacy-actions">' + actions + '</div><button class="privacy-details-link" type="button" data-privacy-open>Comprendre mes choix</button><a class="privacy-details-link" href="cookies.html">Politique de cookies</a></div>';
    dialog = document.createElement('dialog');dialog.className = 'privacy-dialog';
    dialog.setAttribute('aria-labelledby','privacy-title');
    dialog.setAttribute('aria-describedby','privacy-intro');
    dialog.innerHTML = '<div class="privacy-heading"><span>LA CARTE &amp; VOS DONNÉES</span><button type="button" data-privacy-close aria-label="Fermer sans modifier mon choix">Plus tard</button></div><h2 id="privacy-title" tabindex="-1" autofocus>Afficher la carte<br>des points de vente ?</h2><p class="privacy-intro" id="privacy-intro">Un clic pour l’autoriser. Elle s’affichera dans la rubrique « Où nous trouver ».</p><p class="privacy-explanation">' + explanation + '</p><p class="privacy-state" id="privacy-state"></p><div class="privacy-actions">' + actions + '</div><p class="privacy-reassurance">Tiratiti n’utilise pas de cookies publicitaires. Vous pouvez changer d’avis dans « Gérer mes cookies », en bas du site.</p><details class="privacy-details"><summary>Quels cookies et quelles données ?</summary><div class="privacy-option"><strong>Votre choix, mémorisé pendant 180 jours</strong><p>Le site enregistre seulement votre décision et sa date dans votre navigateur. Ce stockage indispensable ne sert pas à suivre votre navigation.</p></div><div class="privacy-option"><strong>La carte, uniquement avec votre accord</strong><p>Mapbox utilise un stockage local pour les identifiants techniques de la carte, notamment son comptage et sa facturation. Il reçoit aussi des informations sur votre navigateur et les cartes consultées. Nous ne demandons pas votre position GPS. <a href="confidentialite.html#prestataires">Prestataires et transferts de données</a>.</p></div><p>Si vous retirez votre accord après le chargement de la carte, la page se recharge pour arrêter le service. Cela n’efface pas les données déjà reçues par Mapbox.</p></details><p class="privacy-more"><a href="cookies.html">Politique de cookies</a> · <a href="confidentialite.html">Confidentialité</a></p>';
    document.body.append(banner,dialog);
    document.addEventListener('click',event => {
      const button = event.target.closest('[data-privacy-open],[data-privacy-refuse],[data-privacy-accept],[data-privacy-close]');
      if(!button)return;
      event.preventDefault();
      if(button.hasAttribute('data-privacy-open'))open(button);
      else if(button.hasAttribute('data-privacy-refuse'))save(false);
      else if(button.hasAttribute('data-privacy-accept'))save(true);
      else dialog.close();
    });
    dialog.addEventListener('close',()=>{
      banner.hidden = Boolean(choice);
      returnFocus?.focus?.({preventScroll:true});
    });
    expire();
    // A fresh visit gets a direct choice; existing decisions are never reset.
    // Legal pages stay readable when opened before making a choice.
    if(!choice && !document.body.classList.contains('legal-page')){
      const intro = document.getElementById('brand-intro');
      if (intro && !intro.hidden) {
        banner.hidden = true;
        document.addEventListener('tiratiti-intro-end', () => {
          if (!choice && !dialog.open) open();
        }, {once:true});
      } else open();
    }
  }
  if(document.readyState === 'loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
