(() => {
  'use strict';
  const form = document.querySelector('#dealer-form');
  const fields = document.querySelector('#dealer-fields');
  const button = form.querySelector('button[type="submit"]');
  const status = document.querySelector('#form-status');
  const originalLabel = button.textContent;
  let sending = false;
  let sent = false;

  function showStatus(message, state) {
    status.dataset.state = state;
    status.textContent = message;
    status.focus({ preventScroll: true });
    status.scrollIntoView({ block: 'nearest' });
  }

  form.addEventListener('input', () => {
    if (sending) return;
    sent = false;
    button.disabled = false;
    button.textContent = originalLabel;
    status.textContent = '';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending || sent || !form.reportValidity()) return;
    for (const field of form.querySelectorAll('[required]')) {
      if (!field.value.trim()) {
        showStatus('Merci de remplir les champs obligatoires.', 'error');
        field.focus();
        return;
      }
    }
    const data = new FormData(form);
    for (const [key, value] of data) data.set(key, value.trim());
    sending = true;
    fields.disabled = true;
    button.textContent = 'Envoi en cours…';
    status.textContent = '';
    try {
      const confirmed = await sendRequest(data);
      if (!confirmed) throw new Error('Unconfirmed');
      sent = true;
      form.reset();
      button.disabled = true;
      button.textContent = 'Demande envoyée';
      showStatus('Merci pour votre demande ! Je vous répondrai par e-mail. À bientôt, Timoty', 'success');
    } catch {
      button.textContent = 'Réessayer l’envoi';
      showStatus('Nous n’avons pas pu confirmer l’envoi. Vous pouvez réessayer sans tout retaper ou nous écrire à info@tiratiti.be.', 'error');
    } finally {
      sending = false;
      fields.disabled = false;
    }
  });
  // Bind the submit handler before enabling fields, even if the script loads late.
  if (form.elements.namedItem('access_key').value) {
    fields.disabled = false;
  } else {
    status.textContent = 'Le formulaire est momentanément indisponible. Écrivez-nous à info@tiratiti.be.';
  }

  async function sendRequest(data) {
    if (!data.get('access_key') || data.get('botcheck')) return false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: data,
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal
      });
      return response.ok && (await response.json()).success === true;
    } finally {
      clearTimeout(timeout);
    }
  }
})();
