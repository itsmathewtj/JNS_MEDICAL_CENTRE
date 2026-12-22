(() => {
  'use strict';
  const form = document.getElementById('loginForm');
  if (!form) return;
  const errorBox = document.getElementById('loginError');
  const password = document.getElementById('adminPassword');
  const toggle = document.getElementById('togglePassword');
  toggle.addEventListener('click', () => {
    const showing = password.type === 'text';
    password.type = showing ? 'password' : 'text';
    toggle.textContent = showing ? 'Show' : 'Hide';
    toggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });
  fetch('/api/admin/auth/me', { credentials: 'same-origin', cache: 'no-store' })
    .then((response) => { if (response.ok) location.replace('dashboard.html'); })
    .catch(() => {});
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    if (!form.reportValidity()) return;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.classList.add('is-loading');
    submit.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('/api/admin/auth/login', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: String(form.elements.email.value || '').trim(), password: String(form.elements.password.value || '') })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || `Sign in failed (${response.status}).`);
      location.replace('dashboard.html');
    } catch (error) {
      errorBox.textContent = error.message || 'The sign-in service is unavailable. Please try again shortly.';
      errorBox.hidden = false;
      submit.disabled = false;
      submit.classList.remove('is-loading');
      submit.removeAttribute('aria-busy');
    }
  });
})();
