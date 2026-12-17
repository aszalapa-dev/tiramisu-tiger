(() => {
  'use strict';

  const home = document.body.dataset.home || '';
  // Keep the map shortcut clear of the carousel arrows, contact actions and footer.
  const shortcut = document.querySelector('.floating-actions');
  if (shortcut && 'IntersectionObserver' in window) {
    const visible = new Set();
    const visibility = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      shortcut.hidden = visible.size > 0;
    });
    document.querySelectorAll('.professional, .site-footer, .flavor-controls').forEach(section => visibility.observe(section));
  }

  const menu = document.createElement('dialog');
  const dealerContact = document.getElementById('contact') ? '#contact' : 'revendeurs.html#contact';
  menu.className = 'mobile-menu';
  menu.id = 'mobile-menu';
  menu.setAttribute('aria-label', 'Navigation');
  menu.innerHTML = `
    <div class="menu-heading">
      <a href="${home}#accueil" aria-label="Tiratiti, accueil">
        <img src="assets/logo-tiratiti-r.webp" alt="Tiratiti — Your Homemade Tiramisu" width="768" height="576">
      </a>
      <button type="button" data-close-dialog aria-label="Fermer le menu" autofocus>Fermer <span aria-hidden="true">×</span></button>
    </div>
    <nav class="menu-links" aria-label="Navigation mobile">
      <a class="menu-map" href="${home}#ou-nous-trouver">
        <svg class="icon" aria-hidden="true" viewBox="0 0 32 32"><path d="M26 13c0 8-10 17-10 17S6 21 6 13a10 10 0 0 1 20 0Z"/><circle cx="16" cy="13" r="3"/></svg>
        Où nous trouver
      </a>
      <a href="${home}#histoire">L’histoire</a>
      <a href="${home}#parfums">Les goûts</a>
      <a href="${home}#evenements">Événements</a>
      <a href="${dealerContact}">Devenir revendeur</a>
    </nav>`;

  document.body.append(menu);
  const dialogs = [menu];
  const returnFocus = new WeakMap();
  let scrollLock = null;

  function openDialog(dialog, trigger) {
    if (dialog.open) return;
    const existing = document.querySelector('dialog[open]');
    const restoreTarget = trigger;
    if (existing) existing.close();
    returnFocus.set(dialog, restoreTarget);
    if (scrollLock === null) {
      scrollLock = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
    }
    dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector('[autofocus]')?.focus({ preventScroll: true });
    if (dialog === menu) document.querySelectorAll('[data-menu-toggle]').forEach(button => button.setAttribute('aria-expanded', 'true'));
  }

  for (const dialog of dialogs) {
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-close-dialog]')) dialog.close();
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (dialog === menu) document.querySelectorAll('[data-menu-toggle]').forEach(button => button.setAttribute('aria-expanded', 'false'));

      if (dialogs.some(item => item.open)) return;
      if (scrollLock !== null) {
        document.documentElement.style.overflow = scrollLock;
        scrollLock = null;
      }
      const trigger = returnFocus.get(dialog);
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true });
    });
  }

  for (const dialog of dialogs) dialog.querySelectorAll('a[href]').forEach(link => link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const destination = link.getAttribute('href').startsWith('#') ? document.getElementById(link.hash.slice(1)) : null;
    const focusTarget = destination?.querySelector('h1, h2') || destination;
    if (focusTarget) {
      // Continue keyboard navigation at the chosen section after leaving the menu.
      if (!focusTarget.hasAttribute('tabindex')) {
        focusTarget.setAttribute('tabindex', '-1');
        focusTarget.addEventListener('blur', () => focusTarget.removeAttribute('tabindex'), { once: true });
      }
      returnFocus.set(dialog, focusTarget);
    }
    dialog.close();
  }));
  document.querySelectorAll('[data-menu-toggle]').forEach(button => {
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'mobile-menu');
    button.setAttribute('aria-haspopup', 'dialog');
  });

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-menu-toggle]');
    if (!button) return;
    event.preventDefault();
    openDialog(menu, button);
  });
})();
