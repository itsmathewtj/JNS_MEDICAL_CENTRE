(() => {
  'use strict';

  // Backend API. Change BASE_URL here (and PUBLIC_API_BASE_URL in js/main.js) when the backend moves, e.g. to the Back4App URL.
  const ADMIN_API_ENABLED = true;
  const BASE_URL = 'https://describing-closest-awarded-august.trycloudflare.com';
  const TOKEN_KEY = 'jns_admin_jwt';
  const EMAIL_KEY = 'jns_admin_email';
  const EXPIRY_KEY = 'jns_admin_token_expiry';
  const eventSources = new Set();
  const loginUrl = () => new URL('login.html', window.location.href).toString();
  const redirectToLogin = () => {
    if (!window.location.pathname.endsWith('/login.html')) window.location.replace(loginUrl());
  };
  const readToken = () => {
    try { return window.sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
  };
  const clearSession = () => {
    try {
      window.sessionStorage.removeItem(TOKEN_KEY);
      window.sessionStorage.removeItem(EMAIL_KEY);
      window.sessionStorage.removeItem(EXPIRY_KEY);
    } catch { /* Session storage can be unavailable in restricted browser contexts. */ }
    window.JNSAdminUser = null;
    closeEventSources();
  };
  const tokenExpiry = (token) => {
    try {
      const payloadPart = token.split('.')[1];
      if (!payloadPart) return Date.now() + 24 * 60 * 60 * 1000;
      const normalized = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(window.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
      return Number(payload.exp) ? Number(payload.exp) * 1000 : Date.now() + 24 * 60 * 60 * 1000;
    } catch { return Date.now() + 24 * 60 * 60 * 1000; }
  };
  const saveSession = (token, email) => {
    if (!ADMIN_API_ENABLED) throw new Error('Admin sign-in is temporarily unavailable while the frontend is in static mode.');
    if (typeof token !== 'string' || !token.trim()) throw new Error('The login response did not include an authentication token.');
    if (token.trim().split('.').length !== 3) throw new Error('The login response did not contain a valid JWT.');
    const expiry = tokenExpiry(token);
    if (expiry <= Date.now()) throw new Error('The authentication token is already expired. Please sign in again.');
    try {
      window.sessionStorage.setItem(TOKEN_KEY, token);
      window.sessionStorage.setItem(EMAIL_KEY, String(email || 'Admin'));
      window.sessionStorage.setItem(EXPIRY_KEY, String(expiry));
    } catch {
      throw new Error('Secure session storage is unavailable in this browser. Enable session storage and try again.');
    }
    window.JNSAdminUser = { email: String(email || 'Admin') };
  };
  const hasValidSession = () => {
    if (!ADMIN_API_ENABLED) return false;
    const token = readToken();
    if (!token) return false;
    let expiry = 0;
    try { expiry = Number(window.sessionStorage.getItem(EXPIRY_KEY)); } catch { return false; }
    if (!expiry || expiry <= Date.now()) {
      clearSession();
      return false;
    }
    return true;
  };
  const getUserEmail = () => {
    try { return window.sessionStorage.getItem(EMAIL_KEY) || 'Admin'; } catch { return 'Admin'; }
  };
  const normalizePath = (path) => {
    const value = String(path || '').replace(/^\/+/, '');
    return value.startsWith('admin-api/') ? value : `admin-api/${value}`;
  };
  async function request(path, options = {}) {
    if (!ADMIN_API_ENABLED) {
      const error = new Error('Admin API requests are disconnected while the frontend is in static mode. No request was sent.');
      error.code = 'BACKEND_DISCONNECTED';
      throw error;
    }
    const endpoint = normalizePath(path);
    const isLogin = endpoint === 'admin-api/login';
    const token = readToken();
    if (!isLogin && !hasValidSession()) {
      redirectToLogin();
      const error = new Error('Your admin session has expired. Please sign in again.');
      error.status = 401;
      throw error;
    }
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (!isLogin && token) headers.Authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetch(`${BASE_URL}/${endpoint}`, { ...options, headers, credentials: 'omit', cache: 'no-store' });
    } catch (cause) {
      const error = new Error('Could not reach the admin service. Check your connection and try again.');
      error.cause = cause;
      throw error;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new Error(data.error || data.message || `Request failed (${response.status}).`);
      error.status = response.status;
      if (response.status === 401 && !isLogin) {
        clearSession();
        redirectToLogin();
      }
      throw error;
    }
    return response;
  }
  async function json(path, options) { return (await request(path, options)).json(); }
  async function validateSession() {
    if (!hasValidSession()) {
      const error = new Error('Your admin session has expired. Please sign in again.');
      error.status = 401;
      redirectToLogin();
      throw error;
    }
    const session = await json('/admin-api/me');
    if (session.authenticated !== true) {
      clearSession();
      redirectToLogin();
      const error = new Error('Your admin session is no longer valid. Please sign in again.');
      error.status = 401;
      throw error;
    }
    if (session.email) {
      try { window.sessionStorage.setItem(EMAIL_KEY, String(session.email)); } catch { /* Keep the existing in-memory session if storage is unavailable. */ }
      window.JNSAdminUser = { email: String(session.email) };
    }
    if (session.expiresAt) {
      const expiry = Date.parse(session.expiresAt);
      if (Number.isFinite(expiry) && expiry > Date.now()) {
        try { window.sessionStorage.setItem(EXPIRY_KEY, String(expiry)); } catch { /* The server still validates the bearer token. */ }
      }
    }
    return session;
  }
  const closeEventSources = () => {
    eventSources.forEach((source) => source.close());
    eventSources.clear();
  };
  const openEventSource = (path) => {
    if (!ADMIN_API_ENABLED) throw new Error('Admin live updates are disconnected while the frontend is in static mode.');
    // EventSource cannot send headers, so the backend expects the JWT as ?token=
    const url = new URL(`${BASE_URL}/${normalizePath(path)}`);
    url.searchParams.set('token', readToken());
    const source = new EventSource(url.toString(), { withCredentials: false });
    eventSources.add(source);
    return source;
  };
  window.JNSAdminApi = { request, json, saveSession, clearSession, hasValidSession, validateSession, getUserEmail, openEventSource, closeEventSources };
})();
