(() => {
  'use strict';
  const API_BASE_URL = location.hostname.endsWith('.vercel.app')
    ? '/api-proxy'
    : 'https://jnsmedicalcenterserver-tlt9mdq7.back4.app';
  const TOKEN_KEY = 'jns-admin-token';
  const EMAIL_KEY = 'jns-admin-email';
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
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    if (!form.reportValidity()) return;
    const submit = form.querySelector('[type="submit"]');
    const email = String(form.elements.email.value || '').trim();
    const currentPassword = String(form.elements.password.value || '');
    submit.disabled = true;
    submit.classList.add('is-loading');
    submit.setAttribute('aria-busy', 'true');
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      let response;
      try {
        response = await fetch(`${API_BASE_URL}/admin-api/login`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: currentPassword }),
          signal: controller.signal
        });
      } finally { window.clearTimeout(timeout); }
      const contentType = response.headers.get('content-type') || '';
      const payload = await response.json().catch(() => ({}));
      if (!contentType.toLowerCase().includes('application/json')) {
        throw new Error(`The sign-in API returned HTTP ${response.status} without JSON. Check the Vercel proxy and backend login route.`);
      }
      if (!response.ok || !payload.token) throw new Error(payload.error || 'Sign in failed. Please try again.');
      sessionStorage.setItem(TOKEN_KEY, payload.token);
      sessionStorage.setItem(EMAIL_KEY, payload.email || email);
      sessionStorage.setItem('jns-admin-token-created-at', String(Date.now()));
      location.replace('dashboard.html');
    } catch (error) {
      errorBox.textContent = error.name === 'AbortError'
        ? 'The sign-in service took too long to respond. Please try again.'
        : error instanceof TypeError || /failed to fetch|networkerror/i.test(error.message || '')
          ? location.hostname.endsWith('.vercel.app')
            ? 'Could not reach the sign-in API through the Vercel proxy. Confirm the proxy deployment and backend availability.'
            : 'The sign-in API is unreachable from this website. The server must allow the browser OPTIONS request for /admin-api/login and permit this website origin.'
          : error.message || 'The sign-in service is unavailable. Please try again shortly.';
      errorBox.hidden = false;
      submit.disabled = false;
      submit.classList.remove('is-loading');
      submit.removeAttribute('aria-busy');
    }
  });
})();
