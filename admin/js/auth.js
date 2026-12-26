(() => {
  'use strict';
  const form = document.getElementById('loginForm');
  if (!form) return;
  const password = document.getElementById('adminPassword');
  const toggle = document.getElementById('togglePassword');
  const errorBox = document.getElementById('loginError');
  let isSubmitting = false;
  const setLoading = (button, loading) => {
    if (!button) return;
    button.disabled = loading;
    button.classList.toggle('is-loading', loading);
    button.setAttribute('aria-busy', String(loading));
    button.querySelector('span').textContent = loading ? 'Signing in…' : 'Sign in';
  };
  let existingSessionCheck = Promise.resolve(false);
  if (window.JNSAdminApi.hasValidSession()) {
    existingSessionCheck = window.JNSAdminApi.validateSession()
      .then(() => true)
      .catch(() => false);
    existingSessionCheck.then((authenticated) => {
      if (authenticated) window.location.replace('dashboard.html');
    });
  }
  toggle?.addEventListener('click', () => {
    const showing = password.type === 'text';
    password.type = showing ? 'password' : 'text';
    toggle.textContent = showing ? 'Show' : 'Hide';
    toggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!form.reportValidity()) return;
    const button = form.querySelector('[type="submit"]');
    isSubmitting = true;
    setLoading(button, true);
    errorBox.hidden = true;
    try {
      if (await existingSessionCheck) return;
      window.JNSAdminApi.clearSession();
      const email = form.querySelector('#adminEmail').value.trim();
      const result = await window.JNSAdminApi.json('/admin-api/login', { method: 'POST', body: JSON.stringify({ email, password: password.value }) });
      window.JNSAdminApi.saveSession(result.token, result.email || email);
      location.replace('dashboard.html');
    } catch (error) {
      const statusMessage = error.message || (error.status === 429 ? 'Too many login attempts. Please wait and try again.' : error.status === 401 ? 'Email or password is incorrect.' : 'Sign in could not be completed.');
      errorBox.textContent = statusMessage || 'Sign in could not be completed.';
      errorBox.hidden = false;
      isSubmitting = false;
      setLoading(button, false);
    }
  });
})();
