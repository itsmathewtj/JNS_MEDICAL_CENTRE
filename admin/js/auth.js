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
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    location.href = 'dashboard.html';
  });
})();
