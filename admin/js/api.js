(() => {
  'use strict';
  async function request(path, options = {}) {
    if (window.location.protocol === 'file:') {
      throw new Error('Admin sign-in needs the project server. Start it with “vercel dev”, then open http://localhost:3000/admin/login.html. Do not open login.html directly from File Explorer.');
    }
    const response = await fetch(`/api/admin/${path}`, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new Error(data.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return response;
  }
  async function json(path, options) { return (await request(path, options)).json(); }
  window.JNSAdminApi = { request, json };
})();
