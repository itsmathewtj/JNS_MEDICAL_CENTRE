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
  window.JNSAdminApi.json('auth/me').then(() => { location.replace('dashboard.html'); }).catch(() => {});
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    if (!form.reportValidity()) return;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const data = await window.JNSAdminApi.json('auth/login', { method: 'POST', body: JSON.stringify({ email: form.email.value.trim(), password: password.value }) });
      if (!data.ok) throw new Error('Sign in failed. Please try again.');
      location.replace('dashboard.html');
    } catch (error) {
      errorBox.textContent = error.message || 'Unable to sign in right now.';
      errorBox.hidden = false;
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });
})();
